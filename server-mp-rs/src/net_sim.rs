use std::collections::{BTreeMap, HashMap, VecDeque};
use std::io::{self, Read, Write};
use std::net::{Shutdown, SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use crate::json::{parse_json, JsonVal};
use crate::world::{
    decode_snap, encode_move, DecodedSnapEnt, MoveInput, MF_GROUND, MSG_MOVE, MSG_SNAP, PROTO,
};
use crate::ws::{
    encode_ws_frame, read_raw_frame, read_ws_message, ws_client_connect, WsMessage, MAX_PAYLOAD,
    OP_BIN, OP_CLOSE, OP_PONG, OP_TEXT,
};

#[derive(Debug, Clone, Copy)]
#[allow(dead_code)]
pub struct NetProfile {
    pub name: &'static str,
    pub rtt_ms: u64,
    pub jitter_ms: u64,
    pub drop_pct: f64,
    pub burst_stall_ms: u64,
    pub burst_every_ms: u64,
}

impl NetProfile {
    pub fn clean_lan() -> Self {
        Self {
            name: "Clean LAN",
            rtt_ms: 0,
            jitter_ms: 0,
            drop_pct: 0.0,
            burst_stall_ms: 0,
            burst_every_ms: 0,
        }
    }

    pub fn transatlantic_wifi() -> Self {
        Self {
            name: "Transatlantic Wi-Fi",
            rtt_ms: 180,
            jitter_ms: 45,
            drop_pct: 3.0,
            burst_stall_ms: 0,
            burst_every_ms: 0,
        }
    }

    pub fn severe_mobile_3g() -> Self {
        Self {
            name: "Severe Mobile 3G",
            rtt_ms: 360,
            jitter_ms: 130,
            drop_pct: 14.0,
            burst_stall_ms: 900,
            burst_every_ms: 2100,
        }
    }
}

struct XorShift64(u64);
impl XorShift64 {
    fn new(seed: u64) -> Self {
        Self(if seed == 0 { 0xDEADBEEF_CAFEBABE } else { seed })
    }
    fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }
    fn next_f64(&mut self) -> f64 {
        (self.next_u64() >> 11) as f64 / ((1u64 << 53) as f64)
    }
}

pub struct ProxyStats {
    pub frames_c2s: AtomicU64,
    pub frames_s2c: AtomicU64,
    pub dropped_moves: AtomicU64,
    pub tcp_retransmits: AtomicU64,
    pub burst_stalls: AtomicU64,
}

impl ProxyStats {
    fn new() -> Arc<Self> {
        Arc::new(Self {
            frames_c2s: AtomicU64::new(0),
            frames_s2c: AtomicU64::new(0),
            dropped_moves: AtomicU64::new(0),
            tcp_retransmits: AtomicU64::new(0),
            burst_stalls: AtomicU64::new(0),
        })
    }
}

/// Real TCP/WebSocket Network Impairment Proxy:
/// Accepts a client WS connection on an ephemeral localhost port, forwards to target server,
/// and applies realistic latency, ±jitter, packet drops (dropping MOVE frames & injecting TCP
/// retransmit stalls on reliable frames), periodic burst stalls, and optional hard socket severing.
pub struct ImpairmentProxy {
    pub listen_addr: SocketAddr,
    pub stats: Arc<ProxyStats>,
    pub severed: Arc<AtomicBool>,
    streams: Arc<Mutex<Vec<TcpStream>>>,
}

impl ImpairmentProxy {
    pub fn start(target_addr: String, profile: NetProfile, seed: u64) -> io::Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0")?;
        let listen_addr = listener.local_addr()?;
        let stats = ProxyStats::new();
        let severed = Arc::new(AtomicBool::new(false));
        let streams: Arc<Mutex<Vec<TcpStream>>> = Arc::new(Mutex::new(Vec::new()));

        let stats_c = Arc::clone(&stats);
        let sev_c = Arc::clone(&severed);
        let streams_c = Arc::clone(&streams);

        thread::spawn(move || {
            if let Ok((client_stream, _)) = listener.accept() {
                let _ = client_stream.set_nodelay(true);
                if let Ok(server_stream) = TcpStream::connect(&target_addr) {
                    let _ = server_stream.set_nodelay(true);
                    if let (Ok(c_clone), Ok(s_clone)) =
                        (client_stream.try_clone(), server_stream.try_clone())
                    {
                        let mut g = streams_c.lock().unwrap();
                        g.push(c_clone);
                        g.push(s_clone);
                    }
                    run_proxy_bridge(client_stream, server_stream, profile, seed, stats_c, sev_c);
                }
            }
        });

        Ok(Self {
            listen_addr,
            stats,
            severed,
            streams,
        })
    }

    pub fn sever(&self) {
        self.severed.store(true, Ordering::SeqCst);
        if let Ok(g) = self.streams.lock() {
            for s in g.iter() {
                let _ = s.shutdown(Shutdown::Both);
            }
        }
    }
}

fn read_http_block(stream: &mut TcpStream) -> io::Result<Vec<u8>> {
    let mut buf = Vec::with_capacity(512);
    let mut b = [0u8; 1];
    while buf.len() < 8192 {
        stream.read_exact(&mut b)?;
        buf.push(b[0]);
        if buf.len() >= 4 && &buf[buf.len() - 4..] == b"\r\n\r\n" {
            return Ok(buf);
        }
    }
    Err(io::Error::new(io::ErrorKind::InvalidData, "http header too large"))
}

fn run_proxy_bridge(
    mut client: TcpStream,
    mut server: TcpStream,
    profile: NetProfile,
    seed: u64,
    stats: Arc<ProxyStats>,
    severed: Arc<AtomicBool>,
) {
    // 1. Forward HTTP WebSocket upgrade request + 101 response
    let req_bytes = match read_http_block(&mut client) {
        Ok(b) => b,
        Err(_) => return,
    };
    if profile.rtt_ms > 0 {
        thread::sleep(Duration::from_millis(profile.rtt_ms / 2));
    }
    if server.write_all(&req_bytes).is_err() || server.flush().is_err() {
        return;
    }
    let resp_bytes = match read_http_block(&mut server) {
        Ok(b) => b,
        Err(_) => return,
    };
    if profile.rtt_ms > 0 {
        thread::sleep(Duration::from_millis(profile.rtt_ms / 2));
    }
    if client.write_all(&resp_bytes).is_err() || client.flush().is_err() {
        return;
    }

    // 2. Bidirectional RFC 6455 frame-aware impairment channels
    let c_read = match client.try_clone() {
        Ok(s) => s,
        Err(_) => return,
    };
    let s_write = match server.try_clone() {
        Ok(s) => s,
        Err(_) => return,
    };

    let stats_up = Arc::clone(&stats);
    let sev_up = Arc::clone(&severed);
    let t_up = thread::spawn(move || {
        proxy_one_way(c_read, s_write, true, profile, seed ^ 0x1111, stats_up, sev_up);
    });

    proxy_one_way(server, client, false, profile, seed ^ 0x2222, stats, severed);
    let _ = t_up.join();
}

struct ScheduledFrame {
    deliver_at: Instant,
    wire: Vec<u8>,
}

fn proxy_one_way(
    mut reader: TcpStream,
    mut writer: TcpStream,
    client_to_server: bool,
    profile: NetProfile,
    seed: u64,
    stats: Arc<ProxyStats>,
    severed: Arc<AtomicBool>,
) {
    let queue: Arc<(Mutex<(VecDeque<ScheduledFrame>, bool)>, Condvar)> =
        Arc::new((Mutex::new((VecDeque::new(), false)), Condvar::new()));

    let q_tx = Arc::clone(&queue);
    let sev_tx = Arc::clone(&severed);
    let writer_thread = thread::spawn(move || {
        let (lock, cv) = &*q_tx;
        loop {
            let item = {
                let mut g = lock.lock().unwrap();
                loop {
                    if sev_tx.load(Ordering::Relaxed) {
                        return;
                    }
                    if let Some(front) = g.0.front() {
                        let now = Instant::now();
                        if front.deliver_at <= now {
                            break g.0.pop_front();
                        }
                        let wait = front.deliver_at - now;
                        let (ng, _) = cv.wait_timeout(g, wait).unwrap();
                        g = ng;
                    } else if g.1 {
                        return;
                    } else {
                        g = cv.wait(g).unwrap();
                    }
                }
            };
            if let Some(sf) = item {
                if sev_tx.load(Ordering::Relaxed) {
                    return;
                }
                if writer.write_all(&sf.wire).is_err() {
                    let _ = writer.shutdown(Shutdown::Both);
                    return;
                }
            }
        }
    });

    let mut rng = XorShift64::new(seed);
    let started = Instant::now();
    let mut last_deliver = Instant::now();
    let mut next_burst_ms = if profile.burst_stall_ms > 0 && profile.burst_every_ms > 0 {
        profile.burst_every_ms / 2 + (rng.next_u64() % profile.burst_every_ms.max(1))
    } else {
        u64::MAX
    };
    let mut burst_until: Option<Instant> = None;

    let half_rtt = (profile.rtt_ms as f64) / 2.0;
    let half_jit = (profile.jitter_ms as f64) / 2.0;

    loop {
        if severed.load(Ordering::Relaxed) {
            break;
        }
        let frame = match read_raw_frame(&mut reader, client_to_server, MAX_PAYLOAD) {
            Ok(Some(f)) => f,
            _ => break,
        };
        if client_to_server {
            stats.frames_c2s.fetch_add(1, Ordering::Relaxed);
        } else {
            stats.frames_s2c.fetch_add(1, Ordering::Relaxed);
        }

        let now = Instant::now();
        let elapsed_ms = started.elapsed().as_millis() as u64;

        // Trigger periodic mobile-3G burst stall
        if elapsed_ms >= next_burst_ms && profile.burst_stall_ms > 0 {
            burst_until = Some(now + Duration::from_millis(profile.burst_stall_ms));
            next_burst_ms = elapsed_ms + profile.burst_every_ms;
            stats.burst_stalls.fetch_add(1, Ordering::Relaxed);
        }

        // Packet drop simulation
        let is_drop_event = profile.drop_pct > 0.0 && (rng.next_f64() * 100.0) < profile.drop_pct;
        if is_drop_event {
            // Drop unreliable client MOVE frames directly (tests sequence-gap & prediction recovery!)
            if client_to_server && frame.op == OP_BIN && frame.payload.first() == Some(&MSG_MOVE) {
                stats.dropped_moves.fetch_add(1, Ordering::Relaxed);
                continue;
            }
            // For reliable frames (edits, join, ping, snap over TCP), inject realistic TCP retransmit stall!
            stats.tcp_retransmits.fetch_add(1, Ordering::Relaxed);
        }

        let jit_offset = if half_jit > 0.0 {
            (rng.next_f64() * 2.0 - 1.0) * half_jit
        } else {
            0.0
        };
        let mut delay_ms = (half_rtt + jit_offset).max(0.0);
        if is_drop_event {
            delay_ms += (profile.rtt_ms as f64).max(120.0);
        }

        let mut deliver_at = now + Duration::from_micros((delay_ms * 1000.0) as u64);
        if let Some(bu) = burst_until {
            if now < bu && deliver_at < bu {
                deliver_at = bu;
            }
        }
        // Preserve in-order TCP byte-stream delivery
        if deliver_at < last_deliver {
            deliver_at = last_deliver;
        }
        last_deliver = deliver_at;

        let mask = if client_to_server {
            let m = rng.next_u64().to_be_bytes();
            Some([m[0], m[1], m[2], m[3]])
        } else {
            None
        };
        let wire = encode_ws_frame(frame.op, &frame.payload, mask);

        let (lock, cv) = &*queue;
        {
            let mut g = lock.lock().unwrap();
            g.0.push_back(ScheduledFrame { deliver_at, wire });
            cv.notify_one();
        }
    }

    let (lock, cv) = &*queue;
    {
        let mut g = lock.lock().unwrap();
        g.1 = true;
        cv.notify_all();
    }
    let _ = writer_thread.join();
}

// ---------- Simulated Emberwild Client ----------
pub struct ClientShared {
    pub welcome_received: bool,
    pub resumed: bool,
    pub missed_edits: u64,
    pub resume_token: String,
    pub player_id: u32,
    pub last_edit_seq: u64,
    pub last_ack_seq: u16,
    pub server_tick: u64,
    pub pos: [f64; 3],
    pub blocks: BTreeMap<(u8, i32, i32, i32), u16>,
    pub snap_state: HashMap<u32, DecodedSnapEnt>,
    pub snaps_received: u64,
    pub snap_decode_errors: u64,
    pub corrections: u64,
    pub last_correction_why: Option<String>,
    pub chat_received: u64,
    pub pongs_received: u64,
    pub rtt_samples: Vec<f64>,
    pub closed: bool,
    pub server_reported_hash: Option<String>,
}

impl ClientShared {
    fn new() -> Self {
        Self {
            welcome_received: false,
            resumed: false,
            missed_edits: 0,
            resume_token: String::new(),
            player_id: 0,
            last_edit_seq: 0,
            last_ack_seq: 0,
            server_tick: 0,
            pos: [0.5, 128.0, 0.5],
            blocks: BTreeMap::new(),
            snap_state: HashMap::new(),
            snaps_received: 0,
            snap_decode_errors: 0,
            corrections: 0,
            last_correction_why: None,
            chat_received: 0,
            pongs_received: 0,
            rtt_samples: Vec::new(),
            closed: false,
            server_reported_hash: None,
        }
    }

    pub fn world_hash_hex(&self) -> String {
        let mut h: u64 = 0xcbf29ce484222325;
        for (&(dim, x, y, z), &b) in &self.blocks {
            let mut mix = |bytes: &[u8]| {
                for &byte in bytes {
                    h ^= byte as u64;
                    h = h.wrapping_mul(0x100000001b3);
                }
            };
            mix(&[dim]);
            mix(&x.to_le_bytes());
            mix(&y.to_le_bytes());
            mix(&z.to_le_bytes());
            mix(&b.to_le_bytes());
        }
        format!("{:016x}", h)
    }
}

#[allow(dead_code)]
pub struct SimClient {
    pub name: String,
    pub token: String,
    pub seq: u16,
    pub shared: Arc<Mutex<ClientShared>>,
    writer: Arc<Mutex<TcpStream>>,
    started: Instant,
    mask_rng: u64,
}

impl SimClient {
    pub fn connect(
        addr: &str,
        name: &str,
        token: &str,
        resume_token: Option<&str>,
        last_edit_seq: u64,
        existing_blocks: Option<BTreeMap<(u8, i32, i32, i32), u16>>,
    ) -> io::Result<Self> {
        let stream = ws_client_connect(addr, "/mp")?;
        let mut reader = stream.try_clone()?;
        let writer = Arc::new(Mutex::new(stream));

        let mut initial = ClientShared::new();
        if let Some(b) = existing_blocks {
            initial.blocks = b;
        }
        initial.last_edit_seq = last_edit_seq;
        let shared = Arc::new(Mutex::new(initial));
        let started = Instant::now();

        let sh_rx = Arc::clone(&shared);
        let wr_rx = Arc::clone(&writer);
        let st_rx = started;
        thread::spawn(move || {
            let mut mask_seed: u64 = 0x517C_C1B7_2722_0A95;
            loop {
                match read_ws_message(&mut reader, false, MAX_PAYLOAD) {
                    Ok(Some((msg, _))) => match msg {
                        WsMessage::Ping(p) => {
                            mask_seed = mask_seed.wrapping_mul(6364136223846793005).wrapping_add(1);
                            let mb = mask_seed.to_be_bytes();
                            let frame = encode_ws_frame(OP_PONG, &p, Some([mb[0], mb[1], mb[2], mb[3]]));
                            if let Ok(mut w) = wr_rx.lock() {
                                let _ = w.write_all(&frame);
                            }
                        }
                        WsMessage::Pong(_) => {}
                        WsMessage::Close(_, _) => {
                            sh_rx.lock().unwrap().closed = true;
                            break;
                        }
                        WsMessage::Binary(data) => {
                            if data.first() == Some(&MSG_SNAP) {
                                let mut g = sh_rx.lock().unwrap();
                                match decode_snap(&data, &mut g.snap_state) {
                                    Ok(_) => g.snaps_received += 1,
                                    Err(_) => g.snap_decode_errors += 1,
                                }
                            }
                        }
                        WsMessage::Text(txt) => {
                            if let Ok(v) = parse_json(&txt) {
                                let t = v.get("t").and_then(|x| x.as_str()).unwrap_or("");
                                let mut send_ack = false;
                                {
                                    let mut g = sh_rx.lock().unwrap();
                                    match t {
                                        "welcome" => {
                                            g.welcome_received = true;
                                            g.resumed = v.get("resumed").and_then(|x| x.as_bool()).unwrap_or(false);
                                            g.missed_edits = v.get("missedEdits").and_then(|x| x.as_u64()).unwrap_or(0);
                                            g.resume_token = v.get("resumeToken").and_then(|x| x.as_str()).unwrap_or("").to_string();
                                            g.player_id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0) as u32;
                                            g.server_tick = v.get("ticks").and_then(|x| x.as_u64()).unwrap_or(0);
                                            if let Some(pos) = v.get("player").and_then(|p| p.get("pos")).and_then(|a| a.as_arr()) {
                                                if pos.len() == 3 {
                                                    g.pos = [
                                                        pos[0].as_f64().unwrap_or(0.5),
                                                        pos[1].as_f64().unwrap_or(128.0),
                                                        pos[2].as_f64().unwrap_or(0.5),
                                                    ];
                                                }
                                            }
                                        }
                                        "edits" | "set" => {
                                            let dim = v.get("dim").and_then(|x| x.as_u64()).unwrap_or(0) as u8;
                                            if let Some(eseq) = v.get("editSeq").and_then(|x| x.as_u64()) {
                                                if eseq > g.last_edit_seq {
                                                    g.last_edit_seq = eseq;
                                                }
                                            }
                                            if let Some(arr) = v.get("list").and_then(|x| x.as_arr()) {
                                                let mut i = 0;
                                                while i + 3 < arr.len() {
                                                    if let (Some(x), Some(y), Some(z), Some(b)) = (
                                                        arr[i].as_i64(),
                                                        arr[i + 1].as_i64(),
                                                        arr[i + 2].as_i64(),
                                                        arr[i + 3].as_u64(),
                                                    ) {
                                                        g.blocks.insert((dim, x as i32, y as i32, z as i32), b as u16);
                                                    }
                                                    i += 4;
                                                }
                                            }
                                        }
                                        "pos" => {
                                            if let (Some(x), Some(y), Some(z)) = (
                                                v.get("x").and_then(|n| n.as_f64()),
                                                v.get("y").and_then(|n| n.as_f64()),
                                                v.get("z").and_then(|n| n.as_f64()),
                                            ) {
                                                g.pos = [x, y, z];
                                            }
                                            let tp = v.get("tp").and_then(|n| n.as_u64()).unwrap_or(0);
                                            if tp == 0 {
                                                g.corrections += 1;
                                                g.last_correction_why = v
                                                    .get("why")
                                                    .and_then(|s| s.as_str())
                                                    .map(|s| s.to_string());
                                            }
                                            send_ack = true;
                                        }
                                        "state" => {
                                            if let Some(tk) = v.get("tick").and_then(|n| n.as_u64()) {
                                                g.server_tick = tk;
                                            }
                                            if let Some(aq) = v.get("ackSeq").and_then(|n| n.as_u64()) {
                                                g.last_ack_seq = aq as u16;
                                            }
                                        }
                                        "pong" => {
                                            g.pongs_received += 1;
                                            if let Some(c_ms) = v.get("c").and_then(|n| n.as_f64()) {
                                                let now_ms = st_rx.elapsed().as_secs_f64() * 1000.0;
                                                let rtt = (now_ms - c_ms).max(0.0);
                                                g.rtt_samples.push(rtt);
                                            }
                                        }
                                        "chat" => {
                                            g.chat_received += 1;
                                        }
                                        "world_hash" => {
                                            g.server_reported_hash = v
                                                .get("hash")
                                                .and_then(|s| s.as_str())
                                                .map(|s| s.to_string());
                                        }
                                        _ => {}
                                    }
                                }
                                if send_ack {
                                    mask_seed = mask_seed.wrapping_mul(6364136223846793005).wrapping_add(1);
                                    let mb = mask_seed.to_be_bytes();
                                    let ack = r#"{"t":"ack"}"#;
                                    let frame = encode_ws_frame(OP_TEXT, ack.as_bytes(), Some([mb[0], mb[1], mb[2], mb[3]]));
                                    if let Ok(mut w) = wr_rx.lock() {
                                        let _ = w.write_all(&frame);
                                    }
                                }
                            }
                        }
                    },
                    _ => {
                        sh_rx.lock().unwrap().closed = true;
                        break;
                    }
                }
            }
        });

        let mut client = Self {
            name: name.to_string(),
            token: token.to_string(),
            seq: 0,
            shared,
            writer,
            started,
            mask_rng: 0xABCD_1234_5678_90EF,
        };

        let mut fields = vec![
            ("t", JsonVal::Str("join".into())),
            ("proto", JsonVal::Num(PROTO as f64)),
            ("name", JsonVal::Str(name.to_string())),
            ("token", JsonVal::Str(token.to_string())),
            ("rd", JsonVal::Num(8.0)),
            ("lastEditSeq", JsonVal::Num(last_edit_seq as f64)),
        ];
        if let Some(rt) = resume_token {
            fields.push(("resumeToken", JsonVal::Str(rt.to_string())));
        }
        client.send_json(JsonVal::obj(fields))?;
        Ok(client)
    }

    fn next_mask(&mut self) -> [u8; 4] {
        self.mask_rng = self
            .mask_rng
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        let b = self.mask_rng.to_be_bytes();
        [b[0], b[1], b[2], b[3]]
    }

    pub fn send_json(&mut self, val: JsonVal) -> io::Result<()> {
        let s = val.to_json_string();
        let frame = encode_ws_frame(OP_TEXT, s.as_bytes(), Some(self.next_mask()));
        let mut w = self.writer.lock().unwrap();
        w.write_all(&frame)
    }

    pub fn send_move(&mut self, x: f32, y: f32, z: f32, yaw: f64, pitch: f64, flags: u8) -> io::Result<()> {
        self.seq = self.seq.wrapping_add(1);
        let raw = encode_move(&MoveInput {
            seq: self.seq,
            x,
            y,
            z,
            yaw,
            pitch,
            flags,
            sel: 0,
        });
        let frame = encode_ws_frame(OP_BIN, &raw, Some(self.next_mask()));
        let mut w = self.writer.lock().unwrap();
        w.write_all(&frame)
    }

    pub fn send_block(&mut self, dim: u8, x: i32, y: i32, z: i32, b: u16) -> io::Result<()> {
        self.send_json(JsonVal::obj(vec![
            ("t", JsonVal::Str("block".into())),
            ("dim", JsonVal::Num(dim as f64)),
            ("x", JsonVal::Num(x as f64)),
            ("y", JsonVal::Num(y as f64)),
            ("z", JsonVal::Num(z as f64)),
            ("b", JsonVal::Num(b as f64)),
        ]))
    }

    pub fn send_ping(&mut self) -> io::Result<()> {
        let c_ms = self.started.elapsed().as_secs_f64() * 1000.0;
        let last_rtt = self
            .shared
            .lock()
            .unwrap()
            .rtt_samples
            .last()
            .copied();
        let mut fields = vec![
            ("t", JsonVal::Str("ping".into())),
            ("c", JsonVal::Num(c_ms)),
        ];
        if let Some(r) = last_rtt {
            fields.push(("rtt", JsonVal::Num(r)));
        }
        self.send_json(JsonVal::obj(fields))
    }

    pub fn request_world_hash(&mut self) -> io::Result<()> {
        self.send_json(JsonVal::obj(vec![("t", JsonVal::Str("world_hash".into()))]))
    }

    pub fn wait_welcome(&self, timeout_ms: u64) -> bool {
        let deadline = Instant::now() + Duration::from_millis(timeout_ms);
        while Instant::now() < deadline {
            if self.shared.lock().unwrap().welcome_received {
                return true;
            }
            thread::sleep(Duration::from_millis(10));
        }
        false
    }

    pub fn close(&mut self) {
        let frame = encode_ws_frame(OP_CLOSE, &1000u16.to_be_bytes(), Some(self.next_mask()));
        if let Ok(mut w) = self.writer.lock() {
            let _ = w.write_all(&frame);
            let _ = w.shutdown(Shutdown::Both);
        }
    }
}

fn calc_rtt_stats(samples: &[f64]) -> (f64, f64, f64) {
    if samples.is_empty() {
        return (0.0, 0.0, 0.0);
    }
    let avg = samples.iter().sum::<f64>() / samples.len() as f64;
    let mut jitter = 0.0;
    for w in samples.windows(2) {
        let diff = (w[1] - w[0]).abs();
        jitter += (diff - jitter) / 16.0;
    }
    let mut sorted = samples.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let p95 = sorted[((sorted.len() as f64 * 0.95).floor() as usize).min(sorted.len() - 1)];
    (avg, jitter, p95)
}

fn fetch_http_json(addr: &str, path: &str) -> io::Result<String> {
    let mut stream = TcpStream::connect(addr)?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let req = format!("GET {} HTTP/1.1\r\nHost: {}\r\nConnection: close\r\n\r\n", path, addr);
    stream.write_all(req.as_bytes())?;
    let mut resp = String::new();
    stream.read_to_string(&mut resp)?;
    if let Some((_, body)) = resp.split_once("\r\n\r\n") {
        Ok(body.to_string())
    } else {
        Ok(resp)
    }
}

fn wait_for_convergence(clients: &[SimClient], expected_min_seq: u64, timeout_ms: u64) -> (bool, String) {
    let deadline = Instant::now() + Duration::from_millis(timeout_ms);
    while Instant::now() < deadline {
        let states: Vec<(u64, String, usize)> = clients
            .iter()
            .map(|c| {
                let g = c.shared.lock().unwrap();
                (g.last_edit_seq, g.world_hash_hex(), g.blocks.len())
            })
            .collect();
        if !states.is_empty()
            && states.iter().all(|(seq, _, _)| *seq >= expected_min_seq)
            && states.iter().all(|(_, h, _)| *h == states[0].1)
        {
            return (true, states[0].1.clone());
        }
        thread::sleep(Duration::from_millis(25));
    }
    let summary: Vec<String> = clients
        .iter()
        .map(|c| {
            let g = c.shared.lock().unwrap();
            format!("{}(seq={},n={},h={})", c.name, g.last_edit_seq, g.blocks.len(), g.world_hash_hex())
        })
        .collect();
    (false, summary.join(" | "))
}

pub fn run_bad_net_suite(target_addr: &str) -> Result<(), String> {
    println!("==================================================================");
    println!("  Emberwild Rust MP Server — Bad-Internet Stress & Convergence Suite");
    println!("  Target: ws://{}/mp", target_addr);
    println!("==================================================================");

    let mut all_pass = true;
    let mut scenario_reports: Vec<JsonVal> = Vec::new();

    // Verify server is up via /health
    let health = fetch_http_json(target_addr, "/health")
        .map_err(|e| format!("Target server /health unreachable at {}: {}", target_addr, e))?;
    println!("[health] {}", health);

    // ------------------------------------------------------------------
    // SCENARIO 1: Clean LAN (0ms latency, 0ms jitter, 0% drop) + Anti-cheat check
    // ------------------------------------------------------------------
    println!("\n--- Scenario 1: Clean LAN (0ms RTT, 0ms jitter, 0% drop) ---");
    {
        let profile = NetProfile::clean_lan();
        let mut proxies = Vec::new();
        let mut clients = Vec::new();
        for i in 0..4 {
            let p = ImpairmentProxy::start(target_addr.to_string(), profile, 100 + i as u64)
                .map_err(|e| e.to_string())?;
            let c = SimClient::connect(
                &p.listen_addr.to_string(),
                &format!("LAN_{}", i),
                &format!("tok_lan_{}", i),
                None,
                0,
                None,
            )
            .map_err(|e| e.to_string())?;
            assert!(c.wait_welcome(5000), "LAN client welcome timeout");
            proxies.push(p);
            clients.push(c);
        }

        let base_seq = clients[0].shared.lock().unwrap().last_edit_seq;
        // 50 ticks (2.5s) of 20 Hz movement + 40 block edits + pings
        for step in 0..50 {
            for (i, c) in clients.iter_mut().enumerate() {
                let dir = (i as f64) * std::f64::consts::FRAC_PI_2;
                let dist = (step as f64 + 1.0) * 0.28;
                let x = (0.5 + dir.cos() * dist) as f32;
                let z = (0.5 + dir.sin() * dist) as f32;
                let angle = dir;
                let _ = c.send_move(x, 128.0, z, angle, 0.0, MF_GROUND);
                if step % 5 == 0 {
                    let _ = c.send_block(0, 10 + i as i32, 128, step as i32, (1 + (step % 15)) as u16);
                }
                if step % 10 == 0 {
                    let _ = c.send_ping();
                }
            }
            thread::sleep(Duration::from_millis(50));
        }

        // Anti-cheat teleport verification on client 0: attempt illegal 500-block jump
        let _ = clients[0].send_move(500.0, 128.0, 500.0, 0.0, 0.0, MF_GROUND);
        thread::sleep(Duration::from_millis(250));

        let expected_seq = base_seq + 40;
        let (converged, hash_info) = wait_for_convergence(&clients, expected_seq, 4000);
        let _ = clients[0].request_world_hash();
        thread::sleep(Duration::from_millis(150));

        let srv_hash = clients[0]
            .shared
            .lock()
            .unwrap()
            .server_reported_hash
            .clone()
            .unwrap_or_default();
        let hash_matches_server = converged && srv_hash == hash_info;
        let anticheat_rejected = clients[0].shared.lock().unwrap().corrections >= 1;
        let all_rtts: Vec<f64> = clients
            .iter()
            .flat_map(|c| c.shared.lock().unwrap().rtt_samples.clone())
            .collect();
        let (avg_rtt, jitter, p95_rtt) = calc_rtt_stats(&all_rtts);
        let total_snaps: u64 = clients.iter().map(|c| c.shared.lock().unwrap().snaps_received).sum();
        let snap_errs: u64 = clients.iter().map(|c| c.shared.lock().unwrap().snap_decode_errors).sum();
        let pass = hash_matches_server && anticheat_rejected && snap_errs == 0 && total_snaps > 20;
        all_pass &= pass;

        println!(
            "  PASS={} | avgRTT={:.2}ms p95RTT={:.2}ms jitter={:.2}ms | snaps={} snapErrs={} | anticheat_rejected={} | converged_with_server={} (hash={})",
            pass, avg_rtt, p95_rtt, jitter, total_snaps, snap_errs, anticheat_rejected, hash_matches_server, hash_info
        );
        scenario_reports.push(JsonVal::obj(vec![
            ("scenario", JsonVal::Str("1_clean_lan".into())),
            ("pass", JsonVal::Bool(pass)),
            ("avgRttMs", JsonVal::Num((avg_rtt * 100.0).round() / 100.0)),
            ("p95RttMs", JsonVal::Num((p95_rtt * 100.0).round() / 100.0)),
            ("jitterMs", JsonVal::Num((jitter * 100.0).round() / 100.0)),
            ("snapsDecoded", JsonVal::Num(total_snaps as f64)),
            ("snapErrors", JsonVal::Num(snap_errs as f64)),
            ("anticheatRejectedTeleport", JsonVal::Bool(anticheat_rejected)),
            ("stateConverged100Pct", JsonVal::Bool(hash_matches_server)),
        ]));

        for c in &mut clients {
            c.close();
        }
        thread::sleep(Duration::from_millis(150));
    }

    // ------------------------------------------------------------------
    // SCENARIO 2: Transatlantic Wi-Fi (180ms ± 45ms jitter, 3% drop)
    // ------------------------------------------------------------------
    println!("\n--- Scenario 2: Transatlantic Wi-Fi (180ms ± 45ms jitter, 3% drop) ---");
    {
        let profile = NetProfile::transatlantic_wifi();
        let mut proxies = Vec::new();
        let mut clients = Vec::new();
        for i in 0..4 {
            let p = ImpairmentProxy::start(target_addr.to_string(), profile, 200 + i as u64)
                .map_err(|e| e.to_string())?;
            let c = SimClient::connect(
                &p.listen_addr.to_string(),
                &format!("WiFi_{}", i),
                &format!("tok_wifi_{}", i),
                None,
                0,
                None,
            )
            .map_err(|e| e.to_string())?;
            assert!(c.wait_welcome(6000), "WiFi client welcome timeout");
            proxies.push(p);
            clients.push(c);
        }

        let start_seq = clients[0].shared.lock().unwrap().last_edit_seq;
        for step in 0..80 {
            for (i, c) in clients.iter_mut().enumerate() {
                let dir = (i as f64) * std::f64::consts::FRAC_PI_2 + 0.3;
                let dist = (step as f64 + 1.0) * 0.25;
                let x = (0.5 + dir.cos() * dist) as f32;
                let z = (0.5 + dir.sin() * dist) as f32;
                let _ = c.send_move(x, 128.0, z, 0.5, 0.0, MF_GROUND);
                if step % 8 == 0 {
                    let _ = c.send_block(0, 100 + i as i32, 128, step as i32, (20 + (step % 10)) as u16);
                }
                if step % 10 == 0 {
                    let _ = c.send_ping();
                }
            }
            thread::sleep(Duration::from_millis(50));
        }

        let expected_seq = start_seq + 40;
        let (converged, hash_info) = wait_for_convergence(&clients, expected_seq, 6000);
        let _ = clients[0].request_world_hash();
        thread::sleep(Duration::from_millis(450));
        let srv_hash = clients[0]
            .shared
            .lock()
            .unwrap()
            .server_reported_hash
            .clone()
            .unwrap_or_default();
        let hash_matches_server = converged && srv_hash == hash_info;

        let all_rtts: Vec<f64> = clients
            .iter()
            .flat_map(|c| c.shared.lock().unwrap().rtt_samples.clone())
            .collect();
        let (avg_rtt, jitter, p95_rtt) = calc_rtt_stats(&all_rtts);
        let dropped_moves: u64 = proxies.iter().map(|p| p.stats.dropped_moves.load(Ordering::Relaxed)).sum();
        let tcp_retx: u64 = proxies.iter().map(|p| p.stats.tcp_retransmits.load(Ordering::Relaxed)).sum();
        let false_kicks: u64 = clients.iter().map(|c| c.shared.lock().unwrap().corrections).sum();
        let total_snaps: u64 = clients.iter().map(|c| c.shared.lock().unwrap().snaps_received).sum();
        let snap_errs: u64 = clients.iter().map(|c| c.shared.lock().unwrap().snap_decode_errors).sum();
        let pass = hash_matches_server && snap_errs == 0 && false_kicks == 0 && avg_rtt >= 130.0;
        all_pass &= pass;

        println!(
            "  PASS={} | avgRTT={:.2}ms p95RTT={:.2}ms jitter={:.2}ms | droppedMoves={} tcpRetx={} | falseCorrections={} | snaps={} snapErrs={} | converged={} (hash={})",
            pass, avg_rtt, p95_rtt, jitter, dropped_moves, tcp_retx, false_kicks, total_snaps, snap_errs, hash_matches_server, hash_info
        );
        scenario_reports.push(JsonVal::obj(vec![
            ("scenario", JsonVal::Str("2_transatlantic_wifi".into())),
            ("pass", JsonVal::Bool(pass)),
            ("avgRttMs", JsonVal::Num((avg_rtt * 100.0).round() / 100.0)),
            ("p95RttMs", JsonVal::Num((p95_rtt * 100.0).round() / 100.0)),
            ("jitterMs", JsonVal::Num((jitter * 100.0).round() / 100.0)),
            ("droppedMoves", JsonVal::Num(dropped_moves as f64)),
            ("tcpRetransmits", JsonVal::Num(tcp_retx as f64)),
            ("falseCorrections", JsonVal::Num(false_kicks as f64)),
            ("snapsDecoded", JsonVal::Num(total_snaps as f64)),
            ("snapErrors", JsonVal::Num(snap_errs as f64)),
            ("stateConverged100Pct", JsonVal::Bool(hash_matches_server)),
        ]));

        for c in &mut clients {
            c.close();
        }
        thread::sleep(Duration::from_millis(200));
    }

    // ------------------------------------------------------------------
    // SCENARIO 3: Severe Bad Internet / Mobile 3G (360ms ± 130ms, 14% drop + 900ms burst stalls)
    //             running CONCURRENTLY with a Clean LAN Canary client!
    // ------------------------------------------------------------------
    println!("\n--- Scenario 3: Severe Mobile 3G (360ms ± 130ms, 14% drop + 900ms stalls) + Clean LAN Canary ---");
    {
        let p3g = NetProfile::severe_mobile_3g();
        let plan = NetProfile::clean_lan();
        let mut proxies = Vec::new();
        let mut clients = Vec::new();

        // Clients 0..3 on Severe Mobile 3G
        for i in 0..3 {
            let p = ImpairmentProxy::start(target_addr.to_string(), p3g, 300 + i as u64)
                .map_err(|e| e.to_string())?;
            let c = SimClient::connect(
                &p.listen_addr.to_string(),
                &format!("Mobile3G_{}", i),
                &format!("tok_3g_{}", i),
                None,
                0,
                None,
            )
            .map_err(|e| e.to_string())?;
            assert!(c.wait_welcome(8000), "3G client welcome timeout");
            proxies.push(p);
            clients.push(c);
        }
        // Client 3 on Clean LAN (proves slow 3G clients NEVER stall LAN players!)
        let canary_proxy = ImpairmentProxy::start(target_addr.to_string(), plan, 399)
            .map_err(|e| e.to_string())?;
        let canary = SimClient::connect(
            &canary_proxy.listen_addr.to_string(),
            "LAN_Canary",
            "tok_canary",
            None,
            0,
            None,
        )
        .map_err(|e| e.to_string())?;
        assert!(canary.wait_welcome(5000), "Canary welcome timeout");
        proxies.push(canary_proxy);
        clients.push(canary);

        let start_seq = clients[3].shared.lock().unwrap().last_edit_seq;
        // 110 ticks (5.5s) of concurrent movement, edits, and pings through 900ms burst stalls
        for step in 0..110 {
            for (i, c) in clients.iter_mut().enumerate() {
                let dir = (i as f64) * std::f64::consts::FRAC_PI_2 + 0.7;
                let dist = (step as f64 + 1.0) * 0.22;
                let x = (0.5 + dir.cos() * dist) as f32;
                let z = (0.5 + dir.sin() * dist) as f32;
                let _ = c.send_move(x, 128.0, z, 1.0, 0.0, MF_GROUND);
                if step % 10 == 0 {
                    let _ = c.send_block(0, 200 + i as i32, 128, step as i32, (40 + (step % 20)) as u16);
                }
                if step % 12 == 0 {
                    let _ = c.send_ping();
                }
            }
            thread::sleep(Duration::from_millis(50));
        }

        let expected_seq = start_seq + 44;
        let (converged, hash_info) = wait_for_convergence(&clients, expected_seq, 10_000);
        let _ = clients[3].request_world_hash();
        thread::sleep(Duration::from_millis(200));
        let srv_hash = clients[3]
            .shared
            .lock()
            .unwrap()
            .server_reported_hash
            .clone()
            .unwrap_or_default();
        let hash_matches_server = converged && srv_hash == hash_info;

        let rtts_3g: Vec<f64> = clients[0..3]
            .iter()
            .flat_map(|c| c.shared.lock().unwrap().rtt_samples.clone())
            .collect();
        let (avg_rtt_3g, jitter_3g, p95_rtt_3g) = calc_rtt_stats(&rtts_3g);

        let rtts_canary = clients[3].shared.lock().unwrap().rtt_samples.clone();
        let (avg_rtt_canary, jitter_canary, p95_rtt_canary) = calc_rtt_stats(&rtts_canary);
        let canary_snaps = clients[3].shared.lock().unwrap().snaps_received;

        let dropped_moves: u64 = proxies[0..3].iter().map(|p| p.stats.dropped_moves.load(Ordering::Relaxed)).sum();
        let tcp_retx: u64 = proxies[0..3].iter().map(|p| p.stats.tcp_retransmits.load(Ordering::Relaxed)).sum();
        let burst_stalls: u64 = proxies[0..3].iter().map(|p| p.stats.burst_stalls.load(Ordering::Relaxed)).sum();
        let false_kicks: u64 = clients.iter().map(|c| c.shared.lock().unwrap().corrections).sum();
        let snap_errs: u64 = clients.iter().map(|c| c.shared.lock().unwrap().snap_decode_errors).sum();
        let total_snaps_3g: u64 = clients[0..3].iter().map(|c| c.shared.lock().unwrap().snaps_received).sum();

        let lan_isolated = avg_rtt_canary < 20.0 && canary_snaps >= 20;
        let pass = hash_matches_server
            && snap_errs == 0
            && false_kicks == 0
            && dropped_moves > 0
            && burst_stalls > 0
            && lan_isolated;
        all_pass &= pass;

        println!(
            "  PASS={} | 3G avgRTT={:.2}ms p95={:.2}ms jitter={:.2}ms | droppedMoves={} tcpRetx={} burstStalls(900ms)={}",
            pass, avg_rtt_3g, p95_rtt_3g, jitter_3g, dropped_moves, tcp_retx, burst_stalls
        );
        println!(
            "  LAN Canary isolation: avgRTT={:.2}ms p95={:.2}ms jitter={:.2}ms snaps={} (isolated={}) | 3G snaps={} snapErrs={} falseCorr={} | converged={}",
            avg_rtt_canary, p95_rtt_canary, jitter_canary, canary_snaps, lan_isolated, total_snaps_3g, snap_errs, false_kicks, hash_matches_server
        );
        scenario_reports.push(JsonVal::obj(vec![
            ("scenario", JsonVal::Str("3_severe_mobile_3g_and_lan_canary".into())),
            ("pass", JsonVal::Bool(pass)),
            ("mobile3gAvgRttMs", JsonVal::Num((avg_rtt_3g * 100.0).round() / 100.0)),
            ("mobile3gP95RttMs", JsonVal::Num((p95_rtt_3g * 100.0).round() / 100.0)),
            ("mobile3gJitterMs", JsonVal::Num((jitter_3g * 100.0).round() / 100.0)),
            ("droppedMoves", JsonVal::Num(dropped_moves as f64)),
            ("tcpRetransmits", JsonVal::Num(tcp_retx as f64)),
            ("burstStalls900ms", JsonVal::Num(burst_stalls as f64)),
            ("lanCanaryAvgRttMs", JsonVal::Num((avg_rtt_canary * 100.0).round() / 100.0)),
            ("lanCanarySnaps", JsonVal::Num(canary_snaps as f64)),
            ("lanIsolatedFrom3gStalls", JsonVal::Bool(lan_isolated)),
            ("falseCorrections", JsonVal::Num(false_kicks as f64)),
            ("snapErrors", JsonVal::Num(snap_errs as f64)),
            ("stateConverged100Pct", JsonVal::Bool(hash_matches_server)),
        ]));

        for c in &mut clients {
            c.close();
        }
        thread::sleep(Duration::from_millis(250));
    }

    // ------------------------------------------------------------------
    // SCENARIO 4: Hard Disconnect & Reconnect Catch-Up via resumeToken
    // ------------------------------------------------------------------
    println!("\n--- Scenario 4: Hard Disconnect & Reconnect Catch-Up (resumeToken + editSeq) ---");
    {
        let p_a = ImpairmentProxy::start(target_addr.to_string(), NetProfile::clean_lan(), 401)
            .map_err(|e| e.to_string())?;
        let p_b = ImpairmentProxy::start(target_addr.to_string(), NetProfile::transatlantic_wifi(), 402)
            .map_err(|e| e.to_string())?;
        let p_c = ImpairmentProxy::start(target_addr.to_string(), NetProfile::clean_lan(), 403)
            .map_err(|e| e.to_string())?;

        let mut clients = vec![
            SimClient::connect(&p_a.listen_addr.to_string(), "BuilderA", "tok_rec_a", None, 0, None)
                .map_err(|e| e.to_string())?,
            SimClient::connect(&p_b.listen_addr.to_string(), "BuilderB", "tok_rec_b", None, 0, None)
                .map_err(|e| e.to_string())?,
            SimClient::connect(&p_c.listen_addr.to_string(), "DropperC", "tok_rec_c", None, 0, None)
                .map_err(|e| e.to_string())?,
        ];
        for c in &clients {
            assert!(c.wait_welcome(5000), "Scenario 4 welcome timeout");
        }

        // Walk DropperC smoothly 20 steps from spawn (0.5, 128, 0.5) to (6.5, 128.0, -3.5)
        for s_idx in 1..=20 {
            let f = s_idx as f32 / 20.0;
            let _ = clients[2].send_move(0.5 + 6.0 * f, 128.0, 0.5 - 4.0 * f, 1.2, 0.0, MF_GROUND);
            thread::sleep(Duration::from_millis(25));
        }
        thread::sleep(Duration::from_millis(120));

        // Initial 15 edits while all 3 are online
        let seq0 = clients[0].shared.lock().unwrap().last_edit_seq;
        for i in 0..15 {
            let _ = clients[0].send_block(0, 300 + i, 128, 0, (10 + i) as u16);
        }
        let (init_conv, _) = wait_for_convergence(&clients, seq0 + 15, 5000);
        assert!(init_conv, "Scenario 4 initial convergence failed");

        // Snapshot DropperC state right before brutal socket drop
        let (c_resume_token, c_last_seq, c_saved_blocks) = {
            let g = clients[2].shared.lock().unwrap();
            (g.resume_token.clone(), g.last_edit_seq, g.blocks.clone())
        };

        // BRUTAL HARD DISCONNECT mid-flight!
        p_c.sever();
        clients.pop(); // drop old dead SimClient C
        thread::sleep(Duration::from_millis(120));

        // While DropperC is disconnected, BuilderA (LAN) & BuilderB (Transatlantic Wi-Fi)
        // execute 60 rapid block edits INCLUDING overwrites on identical coordinates to test strict ordering!
        for i in 0..30 {
            let _ = clients[0].send_block(0, 400 + i, 128, 1, (50 + i) as u16);
            let _ = clients[1].send_block(0, 400 + i, 128, 2, (80 + i) as u16);
            // Overwrite same coordinate twice to ensure exact monotonic editSeq ordering
            if i % 3 == 0 {
                let _ = clients[0].send_block(0, 300, 128, 0, (200 + i) as u16);
            }
            thread::sleep(Duration::from_millis(15));
        }

        let expected_after = c_last_seq + 70;
        let (ab_conv, _) = wait_for_convergence(&clients, expected_after, 6000);
        assert!(ab_conv, "Scenario 4 A+B convergence failed");

        // Reconnect DropperC over a fresh proxy using its resumeToken + lastEditSeq!
        let p_c2 = ImpairmentProxy::start(target_addr.to_string(), NetProfile::transatlantic_wifi(), 404)
            .map_err(|e| e.to_string())?;
        let c_reconnected = SimClient::connect(
            &p_c2.listen_addr.to_string(),
            "DropperC",
            "tok_rec_c",
            Some(&c_resume_token),
            c_last_seq,
            Some(c_saved_blocks),
        )
        .map_err(|e| e.to_string())?;
        assert!(c_reconnected.wait_welcome(6000), "DropperC reconnect welcome timeout");
        clients.push(c_reconnected);

        let (final_conv, final_hash) = wait_for_convergence(&clients, expected_after, 6000);
        let _ = clients[0].request_world_hash();
        thread::sleep(Duration::from_millis(200));

        let srv_hash = clients[0]
            .shared
            .lock()
            .unwrap()
            .server_reported_hash
            .clone()
            .unwrap_or_default();
        let (c_resumed, c_missed, c_pos, c_blocks_n) = {
            let g = clients[2].shared.lock().unwrap();
            (g.resumed, g.missed_edits, g.pos, g.blocks.len())
        };
        let pos_restored = (c_pos[0] - 6.5).abs() < 0.1 && (c_pos[2] - (-3.5)).abs() < 0.1;
        let hash_matches_server = final_conv && srv_hash == final_hash;
        let pass = hash_matches_server && c_resumed && c_missed >= 70 && pos_restored;
        all_pass &= pass;

        println!(
            "  PASS={} | resumed={} missedEditsReplayed={} posRestored={} ({:.2},{:.2},{:.2}) | blocks={} | converged100Pct={} (clientHash={} serverHash={})",
            pass, c_resumed, c_missed, pos_restored, c_pos[0], c_pos[1], c_pos[2], c_blocks_n, hash_matches_server, final_hash, srv_hash
        );
        scenario_reports.push(JsonVal::obj(vec![
            ("scenario", JsonVal::Str("4_hard_disconnect_reconnect_catchup".into())),
            ("pass", JsonVal::Bool(pass)),
            ("resumed", JsonVal::Bool(c_resumed)),
            ("missedEditsReplayed", JsonVal::Num(c_missed as f64)),
            ("positionRestored", JsonVal::Bool(pos_restored)),
            ("totalBlocksConverged", JsonVal::Num(c_blocks_n as f64)),
            ("worldHash", JsonVal::Str(final_hash)),
            ("stateConverged100Pct", JsonVal::Bool(hash_matches_server)),
        ]));

        for c in &mut clients {
            c.close();
        }
        thread::sleep(Duration::from_millis(200));
    }

    // Fetch final server /metrics snapshot
    let metrics_raw = fetch_http_json(target_addr, "/metrics").unwrap_or_else(|_| "{}".into());
    println!("\n--- Final Live Server /metrics ---");
    println!("{}", metrics_raw);

    let summary = JsonVal::obj(vec![
        ("allPass", JsonVal::Bool(all_pass)),
        ("target", JsonVal::Str(target_addr.into())),
        ("scenarios", JsonVal::Arr(scenario_reports)),
    ]);
    println!("\n--- Suite JSON Summary ---");
    println!("{}", summary.to_json_string());

    if all_pass {
        println!("\n[PASS] ALL 4 BAD-INTERNET & RECONNECT SCENARIOS PASSED 100%!");
        Ok(())
    } else {
        Err("One or more bad-internet scenarios failed".into())
    }
}
