//! emberwild-serve: a small static file server for the game.
//! HTTP/1.1 keep-alive, one thread per connection, serves `file.gz` when the client accepts gzip,
//! long-lived caching for versioned URLs (`?v=`) and fonts, no caching for pages and mods (hot reload).
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::Duration;

fn content_type(p: &Path) -> &'static str {
    match p.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "map" => "application/json",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "woff2" => "font/woff2",
        "otf" => "font/otf",
        "ttf" => "font/ttf",
        "wasm" => "application/wasm",
        "ogg" => "audio/ogg",
        "webm" => "audio/webm",
        "md" => "text/markdown; charset=utf-8",
        _ => "application/octet-stream",
    }
}

/// Maps a URL path to a file under root, refusing anything that climbs out of it.
fn resolve(root: &Path, url_path: &str) -> Option<PathBuf> {
    let mut p = root.to_path_buf();
    for part in Path::new(url_path.trim_start_matches('/')).components() {
        match part {
            Component::Normal(s) => p.push(s),
            Component::CurDir => {}
            _ => return None,
        }
    }
    if p.is_dir() {
        p.push("index.html");
    }
    Some(p)
}

struct Req {
    method: String,
    path: String,
    query: String,
    gzip: bool,
    /// If-None-Match: the ETag the browser already holds
    inm: Option<String>,
    keep_alive: bool,
    body: Vec<u8>,
}

fn read_req(r: &mut BufReader<TcpStream>) -> Option<Req> {
    let mut line = String::new();
    if r.read_line(&mut line).ok()? == 0 {
        return None;
    }
    let mut it = line.split_whitespace();
    let method = it.next()?.to_string();
    let mut target = it.next()?.to_string();
    // absolute-form targets ("GET http://host:port/path", sent through some proxies/VPNs) become origin-form
    if let Some(rest) = target.strip_prefix("http://").or_else(|| target.strip_prefix("https://")) {
        target = rest.find('/').map(|i| rest[i..].to_string()).unwrap_or_else(|| "/".to_string());
    }
    let http10 = it.next().map(|v| v == "HTTP/1.0").unwrap_or(false);
    let (mut gzip, mut keep_alive, mut len, mut inm) = (false, !http10, 0usize, None);
    loop {
        let mut h = String::new();
        if r.read_line(&mut h).ok()? == 0 {
            return None;
        }
        let h = h.trim_end();
        if h.is_empty() {
            break;
        }
        let lower = h.to_ascii_lowercase();
        if lower.starts_with("accept-encoding:") && lower.contains("gzip") {
            gzip = true;
        }
        if let Some(v) = lower.strip_prefix("content-length:") {
            len = v.trim().parse().unwrap_or(0);
        }
        if lower.starts_with("if-none-match:") {
            inm = Some(h["if-none-match:".len()..].trim().to_string());
        }
        if lower.starts_with("connection:") {
            keep_alive = lower.contains("keep-alive") || (!http10 && !lower.contains("close"));
        }
    }
    if len > 2_000_000 {
        return None;
    }
    let mut body = vec![0u8; len];
    if len > 0 {
        r.read_exact(&mut body).ok()?;
    }
    let (path, query) = match target.split_once('?') {
        Some((p, q)) => (p.to_string(), q.to_string()),
        None => (target, String::new()),
    };
    Some(Req { method, path: percent_decode(&path), query, gzip, inm, keep_alive, body })
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// esbuild's shared chunks carry a content hash in the name (dist/chunk-ABCD1234.js): safe to cache forever
fn hashed_chunk(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or("");
    let stem = name.strip_suffix(".js").or_else(|| name.strip_suffix(".js.map")).unwrap_or("");
    stem.strip_prefix("chunk-").map(|h| h.len() == 8 && h.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())).unwrap_or(false)
}

fn cache_control(path: &str, query: &str) -> &'static str {
    if query.contains("v=") || path.contains("/fonts/") || path.ends_with("three.module.js") || hashed_chunk(path) {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    }
}

/// Inventory snapshots: POST /api/snapshot stores the JSON body under <root>/saves/<world>/<unix-ms>.json
/// (the last 500 per world are kept); GET /api/snapshots?world=W&before=MS returns the newest one before MS.
fn snapshot_api(root: &Path, req: &Req) -> Option<(&'static str, Vec<u8>)> {
    let world: String = query_param(&req.query, "world").unwrap_or_else(|| "world".into())
        .chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_' || *c == ' ').take(60).collect();
    let dir = root.join("saves").join(if world.is_empty() { "world".into() } else { world });
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    if req.method == "POST" && req.path == "/api/snapshot" {
        if req.body.is_empty() || req.body[0] != b'{' { return Some(("400 Bad Request", b"json object expected".to_vec())); }
        fs::create_dir_all(&dir).ok()?;
        fs::write(dir.join(format!("{now}.json")), &req.body).ok()?;
        let mut all: Vec<_> = fs::read_dir(&dir).ok()?.flatten().map(|e| e.path()).collect();
        all.sort();
        while all.len() > 500 { let _ = fs::remove_file(all.remove(0)); }
        return Some(("200 OK", format!("{{\"saved\":{now}}}").into_bytes()));
    }
    // performance samples from players' browsers: one JSON line per sample, appended to saves/metrics.jsonl
    if req.method == "POST" && req.path == "/api/metrics" {
        if req.body.is_empty() || req.body[0] != b'{' || req.body.contains(&b'\n') { return Some(("400 Bad Request", b"one json object".to_vec())); }
        fs::create_dir_all(root.join("saves")).ok()?;
        let mut f = fs::OpenOptions::new().create(true).append(true).open(root.join("saves/metrics.jsonl")).ok()?;
        std::io::Write::write_all(&mut f, &[&req.body[..], b"\n"].concat()).ok()?;
        return Some(("200 OK", b"{}".to_vec()));
    }
    // World register (the player's places): POST /api/worldsave stores the whole save (meta with every chest,
    // homes, spawn, flags; player edits; the full sections around the player's places) under
    // saves/<world>/full/<ms>.json. Kept: the newest 50, the first of every hour for 7 days, the first of every
    // day forever - never all deleted. GET /api/worldsaves lists them (newest first), GET /api/worldsave?t=MS
    // returns one (no t: the newest).
    if req.path == "/api/worldsave" || req.path == "/api/worldsaves" {
        let fdir = dir.join("full");
        let mut all: Vec<(u128, PathBuf, u64)> = fs::read_dir(&fdir).ok().into_iter().flatten().flatten()
            .filter_map(|e| { let p = e.path(); let t: u128 = p.file_stem()?.to_str()?.parse().ok()?; let n = e.metadata().ok()?.len(); Some((t, p, n)) }).collect();
        all.sort_by_key(|a| a.0);
        if req.method == "POST" && req.path == "/api/worldsave" {
            if req.body.is_empty() || req.body[0] != b'{' { return Some(("400 Bad Request", b"json object expected".to_vec())); }
            fs::create_dir_all(&fdir).ok()?;
            fs::write(fdir.join(format!("{now}.json")), &req.body).ok()?;
            all.push((now, fdir.join(format!("{now}.json")), req.body.len() as u64));
            // thin: keep newest 50, first per hour within 7 days, first per day forever
            let (hour, day, week) = (3_600_000u128, 86_400_000u128, 7 * 86_400_000u128);
            let n = all.len();
            let mut seen_h = std::collections::HashSet::new(); let mut seen_d = std::collections::HashSet::new();
            for (i, (t, p, _)) in all.iter().enumerate() {
                let keep = i + 50 >= n || seen_d.insert(t / day) || (now.saturating_sub(*t) < week && seen_h.insert(t / hour));
                if !keep { let _ = fs::remove_file(p); }
            }
            return Some(("200 OK", format!("{{\"saved\":{now}}}").into_bytes()));
        }
        if req.path == "/api/worldsaves" {
            let list: Vec<String> = all.iter().rev().map(|(t, _, n)| format!("{{\"t\":{t},\"bytes\":{n}}}")).collect();
            return Some(("200 OK", format!("[{}]", list.join(",")).into_bytes()));
        }
        let want: Option<u128> = query_param(&req.query, "t").and_then(|v| v.parse().ok());
        let pick = match want { Some(w) => all.iter().find(|a| a.0 == w), None => all.last() };
        return Some(match pick { Some((_, p, _)) => ("200 OK", fs::read(p).unwrap_or_default()), None => ("404 Not Found", b"{}".to_vec()) });
    }
    if req.path == "/api/snapshots" {
        let before: u128 = query_param(&req.query, "before").and_then(|v| v.parse().ok()).unwrap_or(u128::MAX);
        let mut all: Vec<(u128, PathBuf)> = fs::read_dir(&dir).ok().into_iter().flatten().flatten()
            .filter_map(|e| { let p = e.path(); let t: u128 = p.file_stem()?.to_str()?.parse().ok()?; Some((t, p)) }).collect();
        all.sort();
        return Some(match all.into_iter().filter(|(t, _)| *t < before).last() {
            Some((_, p)) => ("200 OK", fs::read(p).unwrap_or_default()),
            None => ("404 Not Found", b"{}".to_vec()),
        });
    }
    None
}

/// Client error reports: POST /api/errors with one JSON object (no newlines, at most 64 KB) is appended to
/// saves/errors.jsonl as {"st":<server ms>,"ip":"..","r":<body>}. At most 30 reports per minute per address;
/// the file rolls over to errors.1.jsonl at 8 MB so a crash loop cannot fill the disk.
fn errors_api(root: &Path, req: &Req, peer: &str) -> Option<(&'static str, Vec<u8>)> {
    if req.path != "/api/errors" { return None; }
    if req.method != "POST" { return Some(("405 Method Not Allowed", b"POST only".to_vec())); }
    if req.body.is_empty() || req.body[0] != b'{' || req.body.contains(&b'\n') || req.body.len() > 65_536 {
        return Some(("400 Bad Request", b"one json object".to_vec()));
    }
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    {
        static RATE: OnceLock<Mutex<HashMap<String, (u128, u32)>>> = OnceLock::new();
        let mut m = RATE.get_or_init(Default::default).lock().ok()?;
        if m.len() > 4096 { m.clear(); }
        let e = m.entry(peer.to_string()).or_insert((now / 60_000, 0));
        if e.0 != now / 60_000 { *e = (now / 60_000, 0); }
        e.1 += 1;
        if e.1 > 30 { return Some(("429 Too Many Requests", b"{}".to_vec())); }
    }
    let dir = root.join("saves");
    fs::create_dir_all(&dir).ok()?;
    let path = dir.join("errors.jsonl");
    if fs::metadata(&path).map(|m| m.len() > 8_000_000).unwrap_or(false) { let _ = fs::rename(&path, dir.join("errors.1.jsonl")); }
    let ip: String = peer.chars().filter(|c| c.is_ascii_hexdigit() || *c == '.' || *c == ':').collect();
    let mut line = format!("{{\"st\":{now},\"ip\":\"{ip}\",\"r\":").into_bytes();
    line.extend_from_slice(&req.body);
    line.extend_from_slice(b"}\n");
    let mut f = fs::OpenOptions::new().create(true).append(true).open(&path).ok()?;
    f.write_all(&line).ok()?;
    Some(("200 OK", b"{}".to_vec()))
}

fn query_param(q: &str, key: &str) -> Option<String> {
    q.split('&').find_map(|kv| { let (k, v) = kv.split_once('=')?; (k == key).then(|| percent_decode(v)) })
}

extern "C" {
    fn setsockopt(fd: i32, level: i32, name: i32, val: *const u8, len: u32) -> i32;
}

/// Ask for BBR congestion control on this connection. Leif's path loses ~10% of packets, which makes cubic
/// halve its window again and again; BBR paces by measured bandwidth instead. Works only when the kernel has
/// tcp_bbr loaded and lists it in net.ipv4.tcp_allowed_congestion_control; otherwise the default stays.
fn try_bbr(stream: &TcpStream) -> bool {
    use std::os::fd::AsRawFd;
    const IPPROTO_TCP: i32 = 6;
    const TCP_CONGESTION: i32 = 13;
    unsafe { setsockopt(stream.as_raw_fd(), IPPROTO_TCP, TCP_CONGESTION, b"bbr".as_ptr(), 3) == 0 }
}

fn serve(stream: TcpStream, root: Arc<PathBuf>) {
    {
        static ONCE: OnceLock<()> = OnceLock::new();
        let ok = try_bbr(&stream);
        ONCE.get_or_init(|| eprintln!("congestion control: {}", if ok { "bbr" } else { "default (bbr not available)" }));
    }
    let _ = stream.set_read_timeout(Some(Duration::from_secs(30)));
    let _ = stream.set_nodelay(true);
    let peer = stream.peer_addr().map(|a| a.ip().to_string()).unwrap_or_default();
    let mut w = match stream.try_clone() { Ok(s) => s, Err(_) => return };
    let mut r = BufReader::new(stream);
    while let Some(req) = read_req(&mut r) {
        // a folder asked for without its trailing slash: send the browser to the slashed address, otherwise
        // every relative URL in the page resolves one level too high
        if !req.path.ends_with('/') && root.join(req.path.trim_start_matches('/')).is_dir() {
            let loc = if req.query.is_empty() { format!("{}/", req.path) } else { format!("{}/?{}", req.path, req.query) };
            let head = format!("HTTP/1.1 301 Moved Permanently\r\nLocation: {loc}\r\nContent-Length: 0\r\nConnection: {}\r\n\r\n", if req.keep_alive { "keep-alive" } else { "close" });
            if w.write_all(head.as_bytes()).is_err() || !req.keep_alive { return; }
            continue;
        }
        let file = resolve(&root, &req.path);
        let mut etag: Option<String> = None;
        let t0 = std::time::Instant::now();
        let api = errors_api(&root, &req, &peer).or_else(|| snapshot_api(&root, &req));
        let (status, body, enc, ctype) = if let Some((st, b)) = api { (st, b, false, "application/json") } else { match file {
            Some(f) if f.is_file() => {
                let gz = PathBuf::from(format!("{}.gz", f.display()));
                let gz_fresh = req.gzip && gz.is_file() && {
                    let m = |p: &Path| fs::metadata(p).and_then(|m| m.modified()).ok();
                    m(&gz) >= m(&f)
                };
                let src = if gz_fresh { &gz } else { &f };
                // validator: mtime + size of the bytes we would send. "no-cache" files (pages, workers, wasm, mods)
                // are then revalidated with a 304 instead of sent again; on Leif's link (RTT ~0.3-0.9 s, ~10%
                // loss, ~16 KB/s per connection) re-sending six worker copies cost tens of seconds per boot
                etag = fs::metadata(src).ok().map(|m| {
                    let t = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_nanos()).unwrap_or(0);
                    format!("\"{:x}-{:x}{}\"", t, m.len(), if gz_fresh { "g" } else { "" })
                });
                if etag.is_some() && req.inm.as_deref().map(|v| v.split(',').any(|x| x.trim() == etag.as_deref().unwrap())).unwrap_or(false) {
                    ("304 Not Modified", Vec::new(), gz_fresh, content_type(&f))
                } else {
                    match fs::read(src) {
                        Ok(b) => ("200 OK", b, gz_fresh, content_type(&f)),
                        Err(_) => ("500 Internal Server Error", b"read error".to_vec(), false, "text/plain"),
                    }
                }
            }
            Some(_) => ("404 Not Found", b"not found".to_vec(), false, "text/plain"),
            None => ("403 Forbidden", b"forbidden".to_vec(), false, "text/plain"),
        } };
        let mut head = format!(
            "HTTP/1.1 {status}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nCache-Control: {}\r\nVary: Accept-Encoding\r\nConnection: {}\r\n",
            body.len(),
            // errors are never cached: a 404 on a hashed chunk would otherwise stick as "immutable"
            if status.starts_with('2') || status.starts_with('3') { cache_control(&req.path, &req.query) } else { "no-store".into() },
            if req.keep_alive { "keep-alive" } else { "close" }
        );
        if enc {
            head.push_str("Content-Encoding: gzip\r\n");
        }
        if let Some(e) = &etag {
            head.push_str(&format!("ETag: {e}\r\n"));
        }
        head.push_str("\r\n");
        if w.write_all(head.as_bytes()).is_err() {
            return;
        }
        if req.method != "HEAD" && w.write_all(&body).is_err() {
            return;
        }
        // unix ms, then ms spent writing (for big files ~ the transfer time once the socket buffer is full)
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
        eprintln!("{now} {peer} {} {} {} {}{} {}ms", req.method, req.path, &status[..3], body.len(), if enc { " gz" } else { "" }, t0.elapsed().as_millis());
        if !req.keep_alive {
            return;
        }
    }
    let _ = r.get_mut().read(&mut [0u8; 0]);
}

fn main() {
    let mut args = std::env::args().skip(1);
    let addr = args.next().unwrap_or_else(|| "127.0.0.1:8765".into());
    let root = Arc::new(PathBuf::from(args.next().unwrap_or_else(|| ".".into())));
    let listener = TcpListener::bind(&addr).unwrap_or_else(|e| panic!("bind {addr}: {e}"));
    eprintln!("emberwild-serve on http://{addr}/ from {}", root.display());
    for s in listener.incoming().flatten() {
        let root = root.clone();
        thread::spawn(move || serve(s, root));
    }
}
