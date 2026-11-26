//! emberwild-serve: a small static file server for the game.
//! HTTP/1.1 keep-alive, one thread per connection, serves `file.gz` when the client accepts gzip,
//! long-lived caching for versioned URLs (`?v=`) and fonts, no caching for pages and mods (hot reload).
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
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
    keep_alive: bool,
}

fn read_req(r: &mut BufReader<TcpStream>) -> Option<Req> {
    let mut line = String::new();
    if r.read_line(&mut line).ok()? == 0 {
        return None;
    }
    let mut it = line.split_whitespace();
    let method = it.next()?.to_string();
    let target = it.next()?.to_string();
    let http10 = it.next().map(|v| v == "HTTP/1.0").unwrap_or(false);
    let (mut gzip, mut keep_alive) = (false, !http10);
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
        if lower.starts_with("connection:") {
            keep_alive = lower.contains("keep-alive") || (!http10 && !lower.contains("close"));
        }
    }
    let (path, query) = match target.split_once('?') {
        Some((p, q)) => (p.to_string(), q.to_string()),
        None => (target, String::new()),
    };
    Some(Req { method, path: percent_decode(&path), query, gzip, keep_alive })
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

fn cache_control(path: &str, query: &str) -> &'static str {
    if query.contains("v=") || path.contains("/fonts/") || path.ends_with("three.module.js") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    }
}

fn serve(stream: TcpStream, root: Arc<PathBuf>) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(30)));
    let _ = stream.set_nodelay(true);
    let peer = stream.peer_addr().map(|a| a.ip().to_string()).unwrap_or_default();
    let mut w = match stream.try_clone() { Ok(s) => s, Err(_) => return };
    let mut r = BufReader::new(stream);
    while let Some(req) = read_req(&mut r) {
        let file = resolve(&root, &req.path);
        let (status, body, enc, ctype) = match file {
            Some(f) if f.is_file() => {
                let gz = PathBuf::from(format!("{}.gz", f.display()));
                let gz_fresh = req.gzip && gz.is_file() && {
                    let m = |p: &Path| fs::metadata(p).and_then(|m| m.modified()).ok();
                    m(&gz) >= m(&f)
                };
                let src = if gz_fresh { &gz } else { &f };
                match fs::read(src) {
                    Ok(b) => ("200 OK", b, gz_fresh, content_type(&f)),
                    Err(_) => ("500 Internal Server Error", b"read error".to_vec(), false, "text/plain"),
                }
            }
            Some(_) => ("404 Not Found", b"not found".to_vec(), false, "text/plain"),
            None => ("403 Forbidden", b"forbidden".to_vec(), false, "text/plain"),
        };
        let mut head = format!(
            "HTTP/1.1 {status}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nCache-Control: {}\r\nVary: Accept-Encoding\r\nConnection: {}\r\n",
            body.len(),
            cache_control(&req.path, &req.query),
            if req.keep_alive { "keep-alive" } else { "close" }
        );
        if enc {
            head.push_str("Content-Encoding: gzip\r\n");
        }
        head.push_str("\r\n");
        eprintln!("{peer} {} {} {} {}{}", req.method, req.path, &status[..3], body.len(), if enc { " gz" } else { "" });
        if w.write_all(head.as_bytes()).is_err() {
            return;
        }
        if req.method != "HEAD" && w.write_all(&body).is_err() {
            return;
        }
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
