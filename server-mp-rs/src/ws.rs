use std::collections::{HashMap, VecDeque};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::sync::{Arc, Condvar, Mutex};
use std::sync::atomic::{AtomicU64, Ordering};

pub const WS_GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
pub const MAX_PAYLOAD: usize = 1 << 20; // 1 MiB, matching server-mp/lib/ws.js

pub const OP_CONT: u8 = 0;
pub const OP_TEXT: u8 = 1;
pub const OP_BIN: u8 = 2;
pub const OP_CLOSE: u8 = 8;
pub const OP_PING: u8 = 9;
pub const OP_PONG: u8 = 10;

// ---------- Pure std Rust SHA-1 (RFC 3174) ----------
pub fn sha1(data: &[u8]) -> [u8; 20] {
    let mut h: [u32; 5] = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0];
    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut msg = Vec::with_capacity(((data.len() + 9 + 63) / 64) * 64);
    msg.extend_from_slice(data);
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    let mut w = [0u32; 80];
    for chunk in msg.chunks_exact(64) {
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let (mut a, mut b, mut c, mut d, mut e) = (h[0], h[1], h[2], h[3], h[4]);
        for i in 0..80 {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A827999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1u32),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDCu32),
                _ => (b ^ c ^ d, 0xCA62C1D6u32),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(w[i]);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }
        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
    }
    let mut out = [0u8; 20];
    for (i, word) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

pub fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((n >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(n & 63) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

pub fn ws_accept_key(client_key: &str) -> String {
    let mut buf = Vec::with_capacity(client_key.len() + WS_GUID.len());
    buf.extend_from_slice(client_key.as_bytes());
    buf.extend_from_slice(WS_GUID.as_bytes());
    base64_encode(&sha1(&buf))
}

// ---------- HTTP Request Parser ----------
#[derive(Debug, Clone)]
pub struct HttpReq {
    pub method: String,
    pub path: String,
    pub query: String,
    pub headers: HashMap<String, String>,
}

impl HttpReq {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.get(&name.to_ascii_lowercase()).map(|s| s.as_str())
    }

    pub fn is_ws_upgrade(&self) -> bool {
        self.header("upgrade")
            .map(|v| v.eq_ignore_ascii_case("websocket"))
            .unwrap_or(false)
            && self.header("sec-websocket-key").is_some()
            && self.header("sec-websocket-version") == Some("13")
    }
}

pub fn read_http_request(reader: &mut BufReader<TcpStream>) -> io::Result<Option<HttpReq>> {
    let mut line = String::new();
    let n = reader.read_line(&mut line)?;
    if n == 0 {
        return Ok(None);
    }
    let req_line = line.trim_end_matches(&['\r', '\n'][..]);
    let mut parts = req_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let raw_target = parts.next().unwrap_or("/");
    let (path, query) = match raw_target.split_once('?') {
        Some((p, q)) => (p.to_string(), q.to_string()),
        None => (raw_target.to_string(), String::new()),
    };

    let mut headers = HashMap::new();
    let mut header_count = 0;
    loop {
        line.clear();
        let m = reader.read_line(&mut line)?;
        if m == 0 {
            break;
        }
        let trimmed = line.trim_end_matches(&['\r', '\n'][..]);
        if trimmed.is_empty() {
            break;
        }
        header_count += 1;
        if header_count > 128 {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "too many headers"));
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }
    Ok(Some(HttpReq {
        method,
        path,
        query,
        headers,
    }))
}

pub fn write_http_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
) -> io::Result<()> {
    let header = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        status,
        content_type,
        body.len()
    );
    stream.write_all(header.as_bytes())?;
    stream.write_all(body)?;
    stream.flush()
}

pub fn write_ws_upgrade_response(stream: &mut TcpStream, client_key: &str) -> io::Result<()> {
    let accept = ws_accept_key(client_key);
    let resp = format!(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {}\r\n\r\n",
        accept
    );
    stream.write_all(resp.as_bytes())?;
    stream.flush()
}

// ---------- RFC 6455 Framing ----------
#[derive(Debug, Clone)]
pub struct RawWsFrame {
    pub fin: bool,
    pub op: u8,
    pub payload: Vec<u8>,
    pub wire_bytes: usize,
}

#[derive(Debug, Clone)]
pub enum WsMessage {
    Text(String),
    Binary(Vec<u8>),
    Ping(Vec<u8>),
    Pong(Vec<u8>),
    Close(u16, #[allow(dead_code)] String),
}

pub fn read_raw_frame<R: Read>(
    r: &mut R,
    require_masked: bool,
    max_payload: usize,
) -> io::Result<Option<RawWsFrame>> {
    let mut head = [0u8; 2];
    match r.read_exact(&mut head) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(e) => return Err(e),
    }
    let fin = (head[0] & 0x80) != 0;
    if (head[0] & 0x70) != 0 {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "reserved bits set"));
    }
    let op = head[0] & 0x0f;
    let masked = (head[1] & 0x80) != 0;
    if require_masked && !masked {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "client frame must be masked"));
    }
    let mut wire_bytes = 2usize;
    let len_code = head[1] & 0x7f;
    let payload_len: usize = if len_code < 126 {
        len_code as usize
    } else if len_code == 126 {
        let mut ext = [0u8; 2];
        r.read_exact(&mut ext)?;
        wire_bytes += 2;
        u16::from_be_bytes(ext) as usize
    } else {
        let mut ext = [0u8; 8];
        r.read_exact(&mut ext)?;
        wire_bytes += 8;
        let v = u64::from_be_bytes(ext);
        if v > max_payload as u64 {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "payload too large"));
        }
        v as usize
    };

    if payload_len > max_payload {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "payload too large"));
    }
    if op >= 8 && (!fin || payload_len > 125) {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "bad control frame"));
    }

    let mask = if masked {
        let mut m = [0u8; 4];
        r.read_exact(&mut m)?;
        wire_bytes += 4;
        Some(m)
    } else {
        None
    };

    let mut payload = vec![0u8; payload_len];
    if payload_len > 0 {
        r.read_exact(&mut payload)?;
        wire_bytes += payload_len;
    }
    if let Some(m) = mask {
        for (i, b) in payload.iter_mut().enumerate() {
            *b ^= m[i & 3];
        }
    }

    Ok(Some(RawWsFrame {
        fin,
        op,
        payload,
        wire_bytes,
    }))
}

pub fn read_ws_message<R: Read>(
    r: &mut R,
    require_masked: bool,
    max_payload: usize,
) -> io::Result<Option<(WsMessage, usize)>> {
    let mut frag_buf: Option<(u8, Vec<u8>)> = None;
    let mut total_wire = 0usize;

    loop {
        let frame = match read_raw_frame(r, require_masked, max_payload)? {
            Some(f) => f,
            None => return Ok(None),
        };
        total_wire += frame.wire_bytes;
        if frame.op >= 8 {
            let msg = match frame.op {
                OP_CLOSE => {
                    let code = if frame.payload.len() >= 2 {
                        u16::from_be_bytes([frame.payload[0], frame.payload[1]])
                    } else {
                        1005
                    };
                    let reason = if frame.payload.len() > 2 {
                        String::from_utf8_lossy(&frame.payload[2..]).to_string()
                    } else {
                        String::new()
                    };
                    WsMessage::Close(code, reason)
                }
                OP_PING => WsMessage::Ping(frame.payload),
                OP_PONG => WsMessage::Pong(frame.payload),
                _ => continue,
            };
            return Ok(Some((msg, total_wire)));
        }

        if frame.op == OP_CONT {
            if let Some((_, ref mut buf)) = frag_buf {
                if buf.len() + frame.payload.len() > max_payload {
                    return Err(io::Error::new(io::ErrorKind::InvalidData, "fragmented message too large"));
                }
                buf.extend_from_slice(&frame.payload);
            } else {
                return Err(io::Error::new(io::ErrorKind::InvalidData, "unexpected continuation"));
            }
        } else {
            if frag_buf.is_some() {
                return Err(io::Error::new(io::ErrorKind::InvalidData, "interleaved fragmented message"));
            }
            if frame.fin {
                let msg = if frame.op == OP_BIN {
                    WsMessage::Binary(frame.payload)
                } else {
                    let s = String::from_utf8(frame.payload)
                        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "invalid utf8 text"))?;
                    WsMessage::Text(s)
                };
                return Ok(Some((msg, total_wire)));
            }
            frag_buf = Some((frame.op, frame.payload));
        }

        if frame.fin {
            if let Some((op, buf)) = frag_buf.take() {
                let msg = if op == OP_BIN {
                    WsMessage::Binary(buf)
                } else {
                    let s = String::from_utf8(buf)
                        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "invalid utf8 text"))?;
                    WsMessage::Text(s)
                };
                return Ok(Some((msg, total_wire)));
            }
        }
    }
}

pub fn encode_ws_frame(op: u8, payload: &[u8], mask: Option<[u8; 4]>) -> Vec<u8> {
    let n = payload.len();
    let mask_bit = if mask.is_some() { 0x80u8 } else { 0u8 };
    let mut out = Vec::with_capacity(n + 14);
    out.push(0x80 | (op & 0x0f));
    if n < 126 {
        out.push(mask_bit | (n as u8));
    } else if n < 65536 {
        out.push(mask_bit | 126);
        out.extend_from_slice(&(n as u16).to_be_bytes());
    } else {
        out.push(mask_bit | 127);
        out.extend_from_slice(&(n as u64).to_be_bytes());
    }
    if let Some(m) = mask {
        out.extend_from_slice(&m);
        for (i, &b) in payload.iter().enumerate() {
            out.push(b ^ m[i & 3]);
        }
    } else {
        out.extend_from_slice(payload);
    }
    out
}

// ---------- Client-side WS handshake (used by net_sim & tests) ----------
pub fn ws_client_connect(addr: &str, path: &str) -> io::Result<TcpStream> {
    let mut stream = TcpStream::connect(addr)?;
    let _ = stream.set_nodelay(true);
    let key = "dGhlIHNhbXBsZSBub25jZQ==";
    let req = format!(
        "GET {} HTTP/1.1\r\nHost: {}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {}\r\nSec-WebSocket-Version: 13\r\n\r\n",
        path, addr, key
    );
    stream.write_all(req.as_bytes())?;
    stream.flush()?;

    // Read HTTP 101 headers byte-by-byte until \r\n\r\n so we don't lose buffered WS frames
    let mut resp = Vec::with_capacity(256);
    let mut byte = [0u8; 1];
    while resp.len() < 4096 {
        stream.read_exact(&mut byte)?;
        resp.push(byte[0]);
        if resp.len() >= 4 && &resp[resp.len() - 4..] == b"\r\n\r\n" {
            break;
        }
    }
    let header_str = String::from_utf8_lossy(&resp);
    if !header_str.starts_with("HTTP/1.1 101") {
        return Err(io::Error::new(
            io::ErrorKind::ConnectionRefused,
            format!("ws upgrade failed: {}", header_str.lines().next().unwrap_or("")),
        ));
    }
    Ok(stream)
}

// ---------- Prioritized Non-Blocking Outbound Mailbox (Drop-Oldest Snapshot Backpressure) ----------
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QuantEnt {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub yaw: u8,
    pub pitch: i8,
    pub hp: u16,
    pub flags: u8,
    pub n: u8,
}

#[derive(Debug, Clone)]
pub struct OutFrame {
    pub op: u8,
    pub payload: Vec<u8>,
}

pub struct MailboxInner {
    pub reliable: VecDeque<OutFrame>,
    pub reliable_bytes: usize,
    pub pending_snap: Option<Vec<u8>>,
    pub pending_snap_base: Option<HashMap<u32, QuantEnt>>,
    pub committed_base: HashMap<u32, QuantEnt>,
    pub closed: bool,
}

pub struct ClientMailbox {
    pub inner: Mutex<MailboxInner>,
    pub cv: Condvar,
    pub bytes_out: AtomicU64,
    pub msgs_out: AtomicU64,
    pub dropped_snaps: AtomicU64,
    pub backpressure_events: AtomicU64,
}

const MAX_RELIABLE_FRAMES: usize = 2048;
const MAX_RELIABLE_BYTES: usize = 4 * 1024 * 1024;

impl ClientMailbox {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            inner: Mutex::new(MailboxInner {
                reliable: VecDeque::with_capacity(64),
                reliable_bytes: 0,
                pending_snap: None,
                pending_snap_base: None,
                committed_base: HashMap::new(),
                closed: false,
            }),
            cv: Condvar::new(),
            bytes_out: AtomicU64::new(0),
            msgs_out: AtomicU64::new(0),
            dropped_snaps: AtomicU64::new(0),
            backpressure_events: AtomicU64::new(0),
        })
    }

    pub fn push_text(&self, text: String) -> bool {
        self.push_reliable(OP_TEXT, text.into_bytes())
    }

    pub fn push_reliable(&self, op: u8, payload: Vec<u8>) -> bool {
        let mut g = self.inner.lock().unwrap();
        if g.closed {
            return false;
        }
        if g.reliable.len() >= MAX_RELIABLE_FRAMES || g.reliable_bytes + payload.len() > MAX_RELIABLE_BYTES {
            // Hard backpressure cap: mark closed so dead/stalled client reconnects cleanly with resumeToken
            self.backpressure_events.fetch_add(1, Ordering::Relaxed);
            g.closed = true;
            self.cv.notify_all();
            return false;
        }
        g.reliable_bytes += payload.len();
        g.reliable.push_back(OutFrame { op, payload });
        self.cv.notify_one();
        true
    }

    /// Build a delta-compressed SNAP against `committed_base` (the last snapshot actually committed
    /// to the TCP stream) and place it into the drop-oldest `pending_snap` slot. If an older
    /// unsent snapshot is still waiting because this client is slow/congested, it is dropped
    /// cleanly without corrupting the delta baseline!
    pub fn enqueue_snap_with<F>(&self, build_fn: F) -> bool
    where
        F: FnOnce(&HashMap<u32, QuantEnt>) -> Option<(Vec<u8>, HashMap<u32, QuantEnt>)>,
    {
        let mut g = self.inner.lock().unwrap();
        if g.closed {
            return false;
        }
        let had_pending = g.pending_snap.is_some();
        if let Some((bytes, next_base)) = build_fn(&g.committed_base) {
            if had_pending {
                self.dropped_snaps.fetch_add(1, Ordering::Relaxed);
            }
            g.pending_snap = Some(bytes);
            g.pending_snap_base = Some(next_base);
            self.cv.notify_one();
            true
        } else {
            false
        }
    }

    pub fn reset_snap_baseline(&self) {
        let mut g = self.inner.lock().unwrap();
        g.committed_base.clear();
        g.pending_snap = None;
        g.pending_snap_base = None;
    }

    pub fn close(&self) {
        let mut g = self.inner.lock().unwrap();
        g.closed = true;
        self.cv.notify_all();
    }

    pub fn is_closed(&self) -> bool {
        self.inner.lock().unwrap().closed
    }

    pub fn queue_depth(&self) -> usize {
        let g = self.inner.lock().unwrap();
        g.reliable.len() + if g.pending_snap.is_some() { 1 } else { 0 }
    }

    /// Dedicated writer loop per client: drains reliable frames first, then latest snapshot.
    /// Runs in its own thread so slow TCP writes NEVER stall the 20 Hz simulation loop.
    pub fn run_writer_loop(self: Arc<Self>, mut stream: TcpStream) {
        let _ = stream.set_nodelay(true);
        let _ = stream.set_write_timeout(Some(std::time::Duration::from_secs(6)));

        let mut batch_buf: Vec<u8> = Vec::with_capacity(4096);
        loop {
            batch_buf.clear();
            let mut frames_count = 0u64;
            {
                let mut g = self.inner.lock().unwrap();
                while !g.closed && g.reliable.is_empty() && g.pending_snap.is_none() {
                    g = self.cv.wait(g).unwrap();
                }
                if g.closed && g.reliable.is_empty() {
                    break;
                }
                // Drain reliable queue into a single coalesced buffer (like cork/uncork writev!)
                while let Some(f) = g.reliable.pop_front() {
                    g.reliable_bytes = g.reliable_bytes.saturating_sub(f.payload.len());
                    let enc = encode_ws_frame(f.op, &f.payload, None);
                    batch_buf.extend_from_slice(&enc);
                    frames_count += 1;
                    if batch_buf.len() >= 32768 {
                        break;
                    }
                }
                // If reliable queue is drained, pop the latest snapshot and atomically commit its baseline
                if g.reliable.is_empty() {
                    if let Some(snap_bytes) = g.pending_snap.take() {
                        if let Some(next_base) = g.pending_snap_base.take() {
                            g.committed_base = next_base;
                        }
                        let enc = encode_ws_frame(OP_BIN, &snap_bytes, None);
                        batch_buf.extend_from_slice(&enc);
                        frames_count += 1;
                    }
                }
            }

            if !batch_buf.is_empty() {
                if let Err(_) = stream.write_all(&batch_buf) {
                    self.close();
                    let _ = stream.shutdown(std::net::Shutdown::Both);
                    break;
                }
                self.bytes_out.fetch_add(batch_buf.len() as u64, Ordering::Relaxed);
                self.msgs_out.fetch_add(frames_count, Ordering::Relaxed);
            }
        }
    }
}
