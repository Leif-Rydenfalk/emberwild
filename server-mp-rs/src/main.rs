mod json;
mod net_sim;
mod world;
mod ws;

use std::env;
use std::io::BufReader;
use std::net::{Shutdown, TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, RwLock};
use std::thread;
use std::time::{Duration, Instant};

use world::{MetricsSnapshot, ServerEvent, WorldEngine, GEN_VERSION, PROTO, TICK_MS};
use ws::{
    read_http_request, read_ws_message, write_http_response, write_ws_upgrade_response,
    ClientMailbox, WsMessage, MAX_PAYLOAD, OP_CLOSE, OP_PONG,
};

struct Config {
    host: String,
    port: u16,
    world: String,
    seed: String,
    ops: Vec<String>,
    test_bad_net: bool,
    target: String,
}

fn parse_args() -> Config {
    let args: Vec<String> = env::args().collect();
    let get_arg = |flag: &str| -> Option<String> {
        args.iter()
            .position(|a| a == flag)
            .and_then(|i| args.get(i + 1).cloned())
    };
    let host = get_arg("--host")
        .or_else(|| env::var("EW_MP_HOST").ok())
        .unwrap_or_else(|| "127.0.0.1".into());
    let port: u16 = get_arg("--port")
        .or_else(|| env::var("EW_MP_PORT").ok())
        .and_then(|s| s.parse().ok())
        .unwrap_or(8768);
    let world = get_arg("--world")
        .or_else(|| env::var("EW_MP_WORLD").ok())
        .unwrap_or_else(|| "shared".into());
    let seed = get_arg("--seed")
        .or_else(|| env::var("EW_MP_SEED").ok())
        .unwrap_or_else(|| "20261127".into());
    let ops_str = get_arg("--ops")
        .or_else(|| env::var("EW_MP_OPS").ok())
        .unwrap_or_else(|| "Leif".into());
    let ops: Vec<String> = ops_str
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    let test_bad_net = args.iter().any(|a| a == "--test-bad-net");
    let target = get_arg("--target").unwrap_or_else(|| format!("{}:{}", host, port));

    Config {
        host,
        port,
        world,
        seed,
        ops,
        test_bad_net,
        target,
    }
}

fn handle_tcp_connection(
    stream: TcpStream,
    conn_id: u64,
    tx: mpsc::Sender<ServerEvent>,
    metrics: Arc<RwLock<MetricsSnapshot>>,
    server_started: Instant,
) {
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let peer = stream
        .peer_addr()
        .map(|a| a.ip().to_string())
        .unwrap_or_else(|_| "unknown".into());

    let write_stream = match stream.try_clone() {
        Ok(s) => s,
        Err(_) => return,
    };
    let mut reader = BufReader::new(stream);
    let req = match read_http_request(&mut reader) {
        Ok(Some(r)) => r,
        _ => return,
    };

    // Route WebSocket upgrade on /mp, /mp/, or /
    let ok_ws_path = req.path == "/mp" || req.path == "/mp/" || req.path == "/";
    if req.is_ws_upgrade() && ok_ws_path {
        let key = match req.header("sec-websocket-key") {
            Some(k) => k,
            None => return,
        };
        let mut w_upgrade = write_stream;
        if write_ws_upgrade_response(&mut w_upgrade, key).is_err() {
            return;
        }

        // Resolve real client IP behind local reverse proxy (server/src/main.rs X-Forwarded-For)
        let remote = if (peer == "127.0.0.1" || peer == "::1")
            && req.header("x-forwarded-for").is_some()
        {
            req.header("x-forwarded-for")
                .unwrap()
                .split(',')
                .next()
                .unwrap_or(&peer)
                .trim()
                .to_string()
        } else {
            peer
        };

        let _ = reader.get_ref().set_read_timeout(Some(Duration::from_secs(60)));
        let mailbox = ClientMailbox::new();
        let bytes_in = Arc::new(AtomicU64::new(0));

        // Dedicated non-blocking writer thread per client (slow client NEVER stalls 20 Hz loop!)
        let mb_writer = Arc::clone(&mailbox);
        thread::spawn(move || {
            mb_writer.run_writer_loop(w_upgrade);
        });

        if tx
            .send(ServerEvent::Connected {
                conn_id,
                remote,
                mailbox: Arc::clone(&mailbox),
                bytes_in: Arc::clone(&bytes_in),
            })
            .is_err()
        {
            mailbox.close();
            return;
        }

        // WS reader loop
        loop {
            match read_ws_message(&mut reader, true, MAX_PAYLOAD) {
                Ok(Some((msg, wire_n))) => {
                    bytes_in.fetch_add(wire_n as u64, Ordering::Relaxed);
                    match msg {
                        WsMessage::Text(text) => {
                            if tx.send(ServerEvent::Text { conn_id, text }).is_err() {
                                break;
                            }
                        }
                        WsMessage::Binary(data) => {
                            if tx.send(ServerEvent::Binary { conn_id, data }).is_err() {
                                break;
                            }
                        }
                        WsMessage::Ping(payload) => {
                            mailbox.push_reliable(OP_PONG, payload);
                        }
                        WsMessage::Pong(payload) => {
                            let received_us = server_started.elapsed().as_micros() as u64;
                            let _ = tx.send(ServerEvent::WsPong {
                                conn_id,
                                payload,
                                received_us,
                            });
                        }
                        WsMessage::Close(code, _) => {
                            mailbox.push_reliable(OP_CLOSE, code.to_be_bytes().to_vec());
                            break;
                        }
                    }
                    if mailbox.is_closed() {
                        break;
                    }
                }
                Ok(None) | Err(_) => break,
            }
        }

        mailbox.close();
        let _ = reader.get_ref().shutdown(Shutdown::Both);
        let _ = tx.send(ServerEvent::Disconnected { conn_id });
        return;
    }

    // Route HTTP endpoints: /health, /metrics, /status, /
    let mut w = write_stream;
    if req.method == "GET" {
        if let Ok(m) = metrics.read() {
            match req.path.as_str() {
                "/health" => {
                    let body = m.to_health_json();
                    let _ = write_http_response(&mut w, "200 OK", "application/json", body.as_bytes());
                    return;
                }
                "/metrics" => {
                    let wants_prom = req.query.contains("format=prom")
                        || req
                            .header("accept")
                            .map(|a| a.contains("text/plain"))
                            .unwrap_or(false);
                    if wants_prom {
                        let body = m.to_prometheus();
                        let _ = write_http_response(
                            &mut w,
                            "200 OK",
                            "text/plain; version=0.0.4",
                            body.as_bytes(),
                        );
                    } else {
                        let body = m.to_status_json();
                        let _ = write_http_response(
                            &mut w,
                            "200 OK",
                            "application/json",
                            body.as_bytes(),
                        );
                    }
                    return;
                }
                "/status" | "/" => {
                    let body = m.to_status_json();
                    let _ = write_http_response(&mut w, "200 OK", "application/json", body.as_bytes());
                    return;
                }
                _ => {}
            }
        }
    }

    let _ = write_http_response(
        &mut w,
        "404 Not Found",
        "application/json",
        br#"{"error":"not found"}"#,
    );
}

fn main() {
    let cfg = parse_args();

    if cfg.test_bad_net {
        match net_sim::run_bad_net_suite(&cfg.target) {
            Ok(()) => std::process::exit(0),
            Err(e) => {
                eprintln!("[FAIL] {}", e);
                std::process::exit(1);
            }
        }
    }

    let bind_addr = format!("{}:{}", cfg.host, cfg.port);
    let listener = TcpListener::bind(&bind_addr).unwrap_or_else(|e| {
        eprintln!("[mp-rs] failed to bind {}: {}", bind_addr, e);
        std::process::exit(1);
    });

    let mut engine = WorldEngine::new(
        cfg.world.clone(),
        cfg.seed.clone(),
        cfg.host.clone(),
        cfg.port,
        cfg.ops.clone(),
    );
    let shared_metrics = Arc::clone(&engine.shared_metrics);
    let server_started = engine.started_at;
    let (tx, rx) = mpsc::channel::<ServerEvent>();

    println!(
        "[mp-rs] emberwild-mp-rs listening on ws://{}/mp (health: http://{}/health, metrics: http://{}/metrics) | world={} seed={} proto={} genVersion={}",
        bind_addr, bind_addr, bind_addr, cfg.world, cfg.seed, PROTO, GEN_VERSION
    );

    // TCP accept thread
    let tx_accept = tx.clone();
    let metrics_accept = Arc::clone(&shared_metrics);
    thread::spawn(move || {
        let mut next_conn_id: u64 = 1;
        for incoming in listener.incoming() {
            match incoming {
                Ok(stream) => {
                    let cid = next_conn_id;
                    next_conn_id += 1;
                    let tx_c = tx_accept.clone();
                    let m_c = Arc::clone(&metrics_accept);
                    thread::spawn(move || {
                        handle_tcp_connection(stream, cid, tx_c, m_c, server_started);
                    });
                }
                Err(e) => {
                    eprintln!("[mp-rs] accept error: {}", e);
                    thread::sleep(Duration::from_millis(10));
                }
            }
        }
    });

    // Authoritative 20 Hz simulation loop (50 ms tick) with low-latency event wakeup
    let tick_dur = Duration::from_millis(TICK_MS);
    let mut next_tick = Instant::now() + tick_dur;

    loop {
        loop {
            let now = Instant::now();
            if now >= next_tick {
                break;
            }
            let wait = next_tick - now;
            match rx.recv_timeout(wait) {
                Ok(ev) => {
                    engine.handle_event(ev);
                    // Drain any immediately queued events without blocking
                    let mut drained = 0;
                    while drained < 256 {
                        match rx.try_recv() {
                            Ok(ev2) => {
                                engine.handle_event(ev2);
                                drained += 1;
                            }
                            Err(_) => break,
                        }
                    }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => break,
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
        }

        engine.step_tick();

        next_tick += tick_dur;
        let now = Instant::now();
        if next_tick + Duration::from_millis(500) < now {
            // Far behind: snap forward instead of spiral-of-death catchup
            next_tick = now + tick_dur;
        }
    }
}
