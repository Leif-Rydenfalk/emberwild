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

mod shots;   // player screenshots: POST /api/shot, GET /api/shots, the /shots-live/ gallery (src/shots.js)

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
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "webm" => "audio/webm",
        "md" => "text/markdown; charset=utf-8",
        "webp" => "image/webp",
        "jpg" | "jpeg" => "image/jpeg",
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
    /// the request line and header lines as received (for proxying /mp)
    head: Vec<String>,
    /// X-Forwarded-For from a proxy in front (tailscale serve / funnel)
    xff: Option<String>,
    /// X-EW-Token: the player's own token (backups are kept per token)
    #[allow(dead_code)]
    token: Option<String>,
    /// Tailscale-User-Login: tailscale serve vouches for a tailnet user (funnel traffic never has it)
    ts_user: bool,
    upgrade: bool,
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
    let (mut xff, mut token, mut ts_user, mut upgrade, mut chunked) = (None, None, false, false, false);
    let mut head = vec![line.trim_end().to_string()];
    loop {
        let mut h = String::new();
        if r.read_line(&mut h).ok()? == 0 {
            return None;
        }
        let h = h.trim_end();
        if h.is_empty() {
            break;
        }
        if head.len() < 100 { head.push(h.to_string()); }
        let lower = h.to_ascii_lowercase();
        if let Some(v) = lower.strip_prefix("x-forwarded-for:") { xff = v.split(',').next().map(|x| x.trim().to_string()); }
        if lower.starts_with("x-ew-token:") { let t: String = h["x-ew-token:".len()..].trim().chars().filter(|c| c.is_ascii_alphanumeric()).take(128).collect(); if t.len() >= 16 { token = Some(t); } }
        if lower.starts_with("tailscale-user-login:") && lower.len() > "tailscale-user-login:".len() + 1 { ts_user = true; }
        if lower.starts_with("upgrade:") && lower.contains("websocket") { upgrade = true; }
        if lower.starts_with("accept-encoding:") && lower.contains("gzip") {
            gzip = true;
        }
        if let Some(v) = lower.strip_prefix("content-length:") {
            len = v.trim().parse().unwrap_or(0);
        }
        // Cloudflare's tunnel forwards some POST bodies (reports, world saves) as Transfer-Encoding: chunked with no
        // Content-Length; reading none of it and answering early made cloudflared hit a reset and return 502
        if lower.starts_with("transfer-encoding:") && lower.contains("chunked") { chunked = true; }
        if lower.starts_with("if-none-match:") {
            inm = Some(h["if-none-match:".len()..].trim().to_string());
        }
        if lower.starts_with("connection:") {
            keep_alive = lower.contains("keep-alive") || (!http10 && !lower.contains("close"));
        }
    }
    if len > 16_000_000 {
        return None;
    }
    let mut body = vec![0u8; len];
    if chunked {
        body.clear();
        loop {
            let mut line = String::new();
            if r.read_line(&mut line).ok()? == 0 { return None; }
            let size = usize::from_str_radix(line.trim().split(';').next().unwrap_or("0"), 16).ok()?;
            if size == 0 { let mut end = String::new(); let _ = r.read_line(&mut end); break; }   // last chunk, then the trailing CRLF
            if body.len() + size > 16_000_000 { return None; }
            let at = body.len(); body.resize(at + size, 0);
            r.read_exact(&mut body[at..]).ok()?;
            let mut crlf = [0u8; 2]; r.read_exact(&mut crlf).ok()?;
        }
    } else if len > 0 {
        r.read_exact(&mut body).ok()?;
    }
    let (path, query) = match target.split_once('?') {
        Some((p, q)) => (p.to_string(), q.to_string()),
        None => (target, String::new()),
    };
    Some(Req { method, path: percent_decode(&path), query, gzip, inm, keep_alive, body, head, xff, token, ts_user, upgrade })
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
///
/// Public safety (the game can be opened to the internet with Tailscale Funnel): every call is rate-limited per
/// client address and size-capped; backups belong to the X-EW-Token that wrote them (saves/<world>/u-<hash>/) and
/// only that token lists or reads them. Requests without a token are refused unless they come from the tailnet,
/// which keeps the older untokened backups (saves/<world>/*.json) - visible to tailnet users only.
fn snapshot_api(root: &Path, req: &Req, who: &Who) -> Option<(&'static str, Vec<u8>)> {
    let ours = matches!(req.path.as_str(), "/api/snapshot" | "/api/snapshots" | "/api/metrics" | "/api/worldsave" | "/api/worldsaves" | "/api/worlds" | "/api/profile" | "/api/profiles" | "/api/profilehist");
    if !ours { return None; }
    let write = req.method == "POST";
    let (bucket, per_min, cap) = match (req.path.as_str(), write) {
        ("/api/metrics", _) => ("metrics", 30, 16_384usize),
        ("/api/snapshot", true) => ("snap", 20, 512 * 1024),
        ("/api/worldsave", true) => ("wsave", 8, 16_000_000),
        ("/api/profile", true) => ("prof", 30, 1_000_000),
        _ => ("read", 60, 0),
    };
    if !allow(bucket, &who.ip, per_min) { return Some(("429 Too Many Requests", b"{}".to_vec())); }
    if write && req.body.len() > cap { return Some(("413 Payload Too Large", b"{}".to_vec())); }
    // no security yet (Leif 2026-11-27): every save, world and profile is shared; any client may read and write.
    // What protects them is history: every write is a new file, thinned but never all deleted.
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    if req.path.starts_with("/api/profile") { return Some(profile_api(root, req, now)); }
    if req.path == "/api/worlds" { return Some(("200 OK", worlds_list(&root.join("saves")).into_bytes())); }
    let world: String = query_param(&req.query, "world").unwrap_or_else(|| "world".into())
        .chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_' || *c == ' ').take(60).collect();
    let wdir = root.join("saves").join(if world.is_empty() { "world".into() } else { world });
    // a stranger cannot fill the disk with world names: new world folders stop at 300
    if write && req.path != "/api/metrics" && !wdir.exists() && fs::read_dir(root.join("saves")).map(|d| d.count()).unwrap_or(0) > 300 { return Some(("507 Insufficient Storage", b"{}".to_vec())); }
    // shared saves: everyone writes saves/<world>/; older per-token folders (u-*) are still read
    let dir = wdir.clone();
    // strangers (not tailnet) get a disk budget: all backups together under EW_SAVES_MAX_MB
    if write && req.path != "/api/metrics" && !who.trusted {
        let max_mb: u64 = std::env::var("EW_SAVES_MAX_MB").ok().and_then(|v| v.parse().ok()).unwrap_or(4096);
        if saves_mb(&root.join("saves")) > max_mb { return Some(("507 Insufficient Storage", b"{}".to_vec())); }
        if req.path == "/api/worldsave" && !allow("wsave-public", &who.ip, 2) { return Some(("429 Too Many Requests", b"{}".to_vec())); }
    }
    // the per-token folders from before saves were shared
    let legacy: Vec<PathBuf> = token_dirs(&wdir);
    if req.method == "POST" && req.path == "/api/snapshot" {
        if req.body.is_empty() || req.body[0] != b'{' { return Some(("400 Bad Request", b"json object expected".to_vec())); }
        fs::create_dir_all(&dir).ok()?;
        fs::write(dir.join(format!("{now}.json")), &req.body).ok()?;
        let mut all: Vec<_> = fs::read_dir(&dir).ok()?.flatten().map(|e| e.path()).filter(|p| p.is_file()).collect();
        all.sort();
        while all.len() > 500 { let _ = fs::remove_file(all.remove(0)); }
        return Some(("200 OK", format!("{{\"saved\":{now}}}").into_bytes()));
    }
    // performance samples from players' browsers: one JSON line per sample, appended to saves/metrics.jsonl
    if req.method == "POST" && req.path == "/api/metrics" {
        if req.body.is_empty() || req.body[0] != b'{' || req.body.contains(&b'\n') { return Some(("400 Bad Request", b"one json object".to_vec())); }
        fs::create_dir_all(root.join("saves")).ok()?;
        let mp = root.join("saves/metrics.jsonl");
        if fs::metadata(&mp).map(|m| m.len() > 16_000_000).unwrap_or(false) { let _ = fs::rename(&mp, root.join("saves/metrics.1.jsonl")); }
        let mut f = fs::OpenOptions::new().create(true).append(true).open(&mp).ok()?;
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
        let list = |d: &Path| -> Vec<(u128, PathBuf, u64)> { fs::read_dir(d).ok().into_iter().flatten().flatten()
            .filter_map(|e| { let p = e.path(); let t: u128 = p.file_stem()?.to_str()?.parse().ok()?; let n = e.metadata().ok()?.len(); Some((t, p, n)) }).collect() };
        let mut all = list(&fdir);
        all.sort_by_key(|a| a.0);
        if req.method == "POST" && req.path == "/api/worldsave" {
            if req.body.is_empty() || req.body[0] != b'{' { return Some(("400 Bad Request", b"json object expected".to_vec())); }
            fs::create_dir_all(&fdir).ok()?;
            fs::write(fdir.join(format!("{now}.json")), &req.body).ok()?;
            all.push((now, fdir.join(format!("{now}.json")), req.body.len() as u64));
            thin(&all, now, 50);
            return Some(("200 OK", format!("{{\"saved\":{now}}}").into_bytes()));
        }
        for l in &legacy { all.extend(list(&l.join("full"))); }
        all.sort_by_key(|a| a.0);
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
        let files = |d: &Path| -> Vec<(u128, PathBuf)> { fs::read_dir(d).ok().into_iter().flatten().flatten()
            .filter_map(|e| { let p = e.path(); if !p.is_file() { return None; } let t: u128 = p.file_stem()?.to_str()?.parse().ok()?; Some((t, p)) }).collect() };
        let mut all = files(&dir);
        for l in &legacy { all.extend(files(l)); }
        all.sort();
        return Some(match all.into_iter().filter(|(t, _)| *t < before).last() {
            Some((_, p)) => ("200 OK", fs::read(p).unwrap_or_default()),
            None => ("404 Not Found", b"{}".to_vec()),
        });
    }
    None
}

/// History thinning (ascending by time): keep the newest `newest`, the first of every hour within 7 days and the
/// first of every day forever - so an overwrite never loses what was there before.
fn thin(all: &[(u128, PathBuf, u64)], now: u128, newest: usize) {
    let (hour, day, week) = (3_600_000u128, 86_400_000u128, 7 * 86_400_000u128);
    let n = all.len();
    let mut seen_h = std::collections::HashSet::new(); let mut seen_d = std::collections::HashSet::new();
    for (i, (t, p, _)) in all.iter().enumerate() {
        let keep = i + newest >= n || seen_d.insert(t / day) || (now.saturating_sub(*t) < week && seen_h.insert(t / hour));
        if !keep { let _ = fs::remove_file(p); }
    }
}
/// timestamped files (<ms>.json) of a folder: (ms, path, bytes), ascending
fn stamped(d: &Path) -> Vec<(u128, PathBuf, u64)> {
    let mut v: Vec<_> = fs::read_dir(d).ok().into_iter().flatten().flatten()
        .filter_map(|e| { let p = e.path(); let t: u128 = p.file_stem()?.to_str()?.parse().ok()?; let m = e.metadata().ok()?; m.is_file().then(|| (t, p, m.len())) }).collect();
    v.sort_by_key(|a| a.0);
    v
}
fn token_dirs(wdir: &Path) -> Vec<PathBuf> {
    fs::read_dir(wdir).ok().into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_dir() && p.file_name().map(|n| n.to_string_lossy().starts_with("u-")).unwrap_or(false)).collect()
}
fn json_str(s: &str) -> String {
    let mut o = String::with_capacity(s.len() + 2); o.push('"');
    for c in s.chars() { match c { '"' => o.push_str("\\\""), '\\' => o.push_str("\\\\"), c if (c as u32) < 0x20 => o.push_str(&format!("\\u{:04x}", c as u32)), c => o.push(c) } }
    o.push('"'); o
}
/// GET /api/worlds: every world stored on the server (shared saves), newest first:
/// [{"name":..,"t":<newest full save ms>,"bytes":..,"n":<versions>}]
fn worlds_list(saves: &Path) -> String {
    let mut out: Vec<(u128, String)> = Vec::new();
    for e in fs::read_dir(saves).ok().into_iter().flatten().flatten() {
        let p = e.path(); if !p.is_dir() { continue; }
        let name = e.file_name().to_string_lossy().to_string(); if name.starts_with('.') { continue; }
        let mut all = stamped(&p.join("full"));
        for l in token_dirs(&p) { all.extend(stamped(&l.join("full"))); }
        all.sort_by_key(|a| a.0);
        if let Some((t, _, b)) = all.last() { out.push((*t, format!("{{\"name\":{},\"t\":{t},\"bytes\":{b},\"n\":{}}}", json_str(&name), all.len()))); }
    }
    out.sort_by(|a, b| b.0.cmp(&a.0));
    format!("[{}]", out.into_iter().map(|x| x.1).collect::<Vec<_>>().join(","))
}
/// a player name as typed (letters, digits, space, - _ . ', at most 32), and its folder key (lower case)
fn profile_name(q: &str) -> Option<(String, String)> {
    let name: String = query_param(q, "name")?.trim().chars().filter(|c| c.is_alphanumeric() || " -_.'".contains(*c)).take(32).collect();
    let name = name.trim().to_string();
    if name.is_empty() { return None; }
    let key: String = name.to_lowercase().chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect();
    Some((name, key))
}
/// Player profiles, shared by every address (no passwords yet): saves/.profiles/<name key>/<ms>.json, each write a
/// new version (newest 200, first per hour for 7 days, first per day forever).
///   GET  /api/profiles                   [{"name":..,"t":..,"bytes":..}] newest first
///   GET  /api/profile?name=N[&t=MS|&before=MS]   the newest version (or exactly t, or the newest before)
///   POST /api/profile?name=N             store a version (JSON object)
///   GET  /api/profilehist?name=N         [{"t":..,"bytes":..}] newest first
fn profile_api(root: &Path, req: &Req, now: u128) -> (&'static str, Vec<u8>) {
    let pdir = root.join("saves").join(".profiles");
    if req.path == "/api/profiles" {
        let mut out: Vec<(u128, String)> = Vec::new();
        for e in fs::read_dir(&pdir).ok().into_iter().flatten().flatten() {
            let p = e.path();
            let name = fs::read_to_string(p.join("name.txt")).unwrap_or_else(|_| e.file_name().to_string_lossy().to_string());
            if let Some((t, _, b)) = stamped(&p).last() { out.push((*t, format!("{{\"name\":{},\"t\":{t},\"bytes\":{b}}}", json_str(name.trim())))); }
        }
        out.sort_by(|a, b| b.0.cmp(&a.0));
        return ("200 OK", format!("[{}]", out.into_iter().map(|x| x.1).collect::<Vec<_>>().join(",")).into_bytes());
    }
    let Some((name, key)) = profile_name(&req.query) else { return ("400 Bad Request", b"{\"error\":\"name required\"}".to_vec()) };
    let dir = pdir.join(&key);
    let mut all = stamped(&dir);
    if req.method == "POST" {
        if req.path != "/api/profile" { return ("405 Method Not Allowed", b"{}".to_vec()); }
        if req.body.is_empty() || req.body[0] != b'{' { return ("400 Bad Request", b"json object expected".to_vec()); }
        let max_mb: u64 = std::env::var("EW_SAVES_MAX_MB").ok().and_then(|v| v.parse().ok()).unwrap_or(4096);
        if saves_mb(&root.join("saves")) > max_mb { return ("507 Insufficient Storage", b"{}".to_vec()); }
        if !dir.exists() && fs::read_dir(&pdir).map(|d| d.count()).unwrap_or(0) >= 1000 { return ("507 Insufficient Storage", b"{}".to_vec()); }
        if fs::create_dir_all(&dir).is_err() { return ("500 Internal Server Error", b"{}".to_vec()); }
        let t = all.last().map(|a| a.0 + 1).unwrap_or(0).max(now);   // two writes in one ms keep both
        if fs::write(dir.join(format!("{t}.json")), &req.body).is_err() { return ("500 Internal Server Error", b"{}".to_vec()); }
        if !dir.join("name.txt").exists() { let _ = fs::write(dir.join("name.txt"), &name); }
        all.push((t, dir.join(format!("{t}.json")), req.body.len() as u64));
        thin(&all, now, 200);
        return ("200 OK", format!("{{\"saved\":{t},\"name\":{}}}", json_str(&name)).into_bytes());
    }
    if req.path == "/api/profilehist" {
        let l: Vec<String> = all.iter().rev().map(|(t, _, n)| format!("{{\"t\":{t},\"bytes\":{n}}}")).collect();
        return ("200 OK", format!("[{}]", l.join(",")).into_bytes());
    }
    let t: Option<u128> = query_param(&req.query, "t").and_then(|v| v.parse().ok());
    let before: Option<u128> = query_param(&req.query, "before").and_then(|v| v.parse().ok());
    let pick = match (t, before) { (Some(w), _) => all.iter().find(|a| a.0 == w), (None, Some(b)) => all.iter().filter(|a| a.0 < b).last(), _ => all.last() };
    match pick { Some((_, p, _)) => ("200 OK", fs::read(p).unwrap_or_default()), None => ("404 Not Found", b"{}".to_vec()) }
}

/// Client error reports: POST /api/errors with one JSON object (no newlines, at most 64 KB) is appended to
/// saves/errors.jsonl as {"st":<server ms>,"ip":"..","r":<body>}. At most 30 reports per minute per address;
/// the file rolls over to errors.1.jsonl at 8 MB so a crash loop cannot fill the disk.
fn errors_api(root: &Path, req: &Req, peer: &str) -> Option<(&'static str, Vec<u8>)> {
    // (peer here is the client address from who(): behind tailscale serve/funnel that is X-Forwarded-For)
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

// ---------------------------------------------------------------- public-safety helpers
/// At most `per_min` requests a minute per (bucket, client address); false = refuse.
fn allow(bucket: &str, ip: &str, per_min: u32) -> bool {
    static RATE: OnceLock<Mutex<HashMap<String, (u128, u32)>>> = OnceLock::new();
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0) / 60_000;
    let Ok(mut m) = RATE.get_or_init(Default::default).lock() else { return false };
    if m.len() > 20_000 { m.clear(); }
    let e = m.entry(format!("{bucket}|{ip}")).or_insert((now, 0));
    if e.0 != now { *e = (now, 0); }
    e.1 += 1;
    e.1 <= per_min
}

/// SHA-256 (FIPS 180-4), for naming a player's backup folder after their token without storing the token.
fn sha256(data: &[u8]) -> [u8; 32] {
    const K: [u32; 64] = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
    let mut h: [u32; 8] = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    let mut msg = data.to_vec();
    let bits = (data.len() as u64) * 8;
    msg.push(0x80);
    while msg.len() % 64 != 56 { msg.push(0); }
    msg.extend_from_slice(&bits.to_be_bytes());
    for chunk in msg.chunks(64) {
        let mut w = [0u32; 64];
        for i in 0..16 { w[i] = u32::from_be_bytes([chunk[i * 4], chunk[i * 4 + 1], chunk[i * 4 + 2], chunk[i * 4 + 3]]); }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let mut v = h;
        for i in 0..64 {
            let s1 = v[4].rotate_right(6) ^ v[4].rotate_right(11) ^ v[4].rotate_right(25);
            let ch = (v[4] & v[5]) ^ (!v[4] & v[6]);
            let t1 = v[7].wrapping_add(s1).wrapping_add(ch).wrapping_add(K[i]).wrapping_add(w[i]);
            let s0 = v[0].rotate_right(2) ^ v[0].rotate_right(13) ^ v[0].rotate_right(22);
            let maj = (v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]);
            let t2 = s0.wrapping_add(maj);
            v = [t1.wrapping_add(t2), v[0], v[1], v[2], v[3].wrapping_add(t1), v[4], v[5], v[6]];
        }
        for i in 0..8 { h[i] = h[i].wrapping_add(v[i]); }
    }
    let mut out = [0u8; 32];
    for i in 0..8 { out[i * 4..i * 4 + 4].copy_from_slice(&h[i].to_be_bytes()); }
    out
}
/// size of saves/ in MB, measured at most once a minute
fn saves_mb(dir: &Path) -> u64 {
    static CACHE: OnceLock<Mutex<(u128, u64)>> = OnceLock::new();
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let Ok(mut c) = CACHE.get_or_init(|| Mutex::new((0, 0))).lock() else { return u64::MAX };
    if now.saturating_sub(c.0) > 60_000 {
        fn walk(p: &Path) -> u64 { fs::read_dir(p).map(|d| d.flatten().map(|e| { let m = e.metadata(); match m { Ok(m) if m.is_dir() => walk(&e.path()), Ok(m) => m.len(), _ => 0 } }).sum()).unwrap_or(0) }
        *c = (now, walk(dir) / 1_000_000);
    }
    c.1
}
#[allow(dead_code)]
fn owner_dir(token: &str) -> String { sha256(format!("emberwild-saves:{token}").as_bytes())[..8].iter().map(|b| format!("{b:02x}")).collect::<String>() }

/// Who is asking: the address the proxy in front saw (X-Forwarded-For) when the connection comes from the proxy
/// (loopback or this host's own tailnet address), else the peer. `trusted` = a tailnet user: a direct tailnet
/// connection, or tailscale serve naming the user. Public-IP and Funnel traffic is never trusted.
struct Who { ip: String, trusted: bool }
fn who(peer: &str, req: &Req) -> Who {
    let proxy = peer == "127.0.0.1" || peer == "::1" || PROXY_IPS.get().map(|v| v.iter().any(|p| p == peer)).unwrap_or(false);
    let ip = if proxy { req.xff.clone().unwrap_or_else(|| peer.to_string()) } else { peer.to_string() };
    // tailnet = 100.64.0.0/10 (CGNAT range tailscale hands out); the public internet is never trusted
    let tailnet = |a: &str| a.parse::<std::net::Ipv4Addr>().map(|v| { let o = v.octets(); o[0] == 100 && (64..128).contains(&o[1]) }).unwrap_or(false) || a.starts_with("fd7a:115c:a1e0:");
    Who { trusted: (!proxy && tailnet(peer)) || (proxy && req.ts_user), ip }
}
static PROXY_IPS: OnceLock<Vec<String>> = OnceLock::new();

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
        let me = who(&peer, &req);
        // the multiplayer server behind the same origin: wss://<host>/mp (no second port, works through Funnel)
        if req.path == "/mp" && req.upgrade {
            if !allow("mp", &me.ip, 20) { let _ = w.write_all(b"HTTP/1.1 429 Too Many Requests\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); return; }
            proxy_ws(r, w, &req, &me);
            return;
        }
        // the game can run from another origin (a local copy on Leif's Mac): /api/* answers cross-origin GET/POST
        let is_api = req.path.starts_with("/api/");
        if is_api && req.method == "OPTIONS" {
            let head = format!("HTTP/1.1 204 No Content\r\n{CORS}Access-Control-Max-Age: 86400\r\nContent-Length: 0\r\nConnection: {}\r\n\r\n", if req.keep_alive { "keep-alive" } else { "close" });
            if w.write_all(head.as_bytes()).is_err() || !req.keep_alive { return; }
            continue;
        }
        let shot = shots::api(&root, &req, &me);
        let api = if shot.is_some() { None } else { errors_api(&root, &req, &me.ip).or_else(|| snapshot_api(&root, &req, &me)) };
        let (status, body, enc, ctype) = if let Some((st, b, ct)) = shot { (st, b, false, ct) } else if let Some((st, b)) = api { (st, b, false, "application/json") } else { match file {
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
        if is_api { head.push_str(CORS); }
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

/// Pass a WebSocket upgrade on /mp through to the multiplayer server (EW_MP_UPSTREAM, default 127.0.0.1:8766)
/// and copy bytes both ways until either side closes. The client's address goes along as X-Forwarded-For.
fn proxy_ws(mut r: BufReader<TcpStream>, mut w: TcpStream, req: &Req, me: &Who) {
    let up_addr = std::env::var("EW_MP_UPSTREAM").unwrap_or_else(|_| "127.0.0.1:8766".into());
    let mut up = match TcpStream::connect(&up_addr) {
        Ok(s) => s,
        Err(_) => { let _ = w.write_all(b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); return; }
    };
    let _ = up.set_nodelay(true);
    let mut head = String::new();
    for (i, h) in req.head.iter().enumerate() {
        let l = h.to_ascii_lowercase();
        if i > 0 && (l.starts_with("x-forwarded-for:") || l.starts_with("x-real-ip:") || l.starts_with("x-ew-trusted:")) { continue; }
        head.push_str(h); head.push_str("\r\n");
    }
    head.push_str(&format!("X-Forwarded-For: {}\r\nX-EW-Trusted: {}\r\n\r\n", me.ip, if me.trusted { 1 } else { 0 }));
    if up.write_all(head.as_bytes()).is_err() { return; }
    let pending = r.buffer().to_vec();
    if !pending.is_empty() && up.write_all(&pending).is_err() { return; }
    let mut client = r.into_inner();
    let _ = client.set_read_timeout(None);
    let (Ok(mut up2), Ok(mut client2)) = (up.try_clone(), client.try_clone()) else { return };
    let t = thread::spawn(move || { let _ = std::io::copy(&mut up2, &mut w); let _ = w.shutdown(std::net::Shutdown::Both); });
    let _ = std::io::copy(&mut client, &mut up);
    let _ = up.shutdown(std::net::Shutdown::Both);
    let _ = client2.shutdown(std::net::Shutdown::Both);
    let _ = t.join();
    eprintln!("ws /mp {} closed", me.ip);
}

const CORS: &str = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, X-EW-Token\r\n";

fn main() {
    let mut args = std::env::args().skip(1);
    let addr = args.next().unwrap_or_else(|| "127.0.0.1:8765".into());
    let root = Arc::new(PathBuf::from(args.next().unwrap_or_else(|| ".".into())));
    let listener = TcpListener::bind(&addr).unwrap_or_else(|e| panic!("bind {addr}: {e}"));
    // our own address counts as a proxy (tailscale serve connects from it); EW_PROXY_IPS adds more
    let mut proxies: Vec<String> = std::env::var("EW_PROXY_IPS").unwrap_or_default().split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
    if let Some((h, _)) = addr.rsplit_once(':') { proxies.push(h.trim_matches(|c| c == '[' || c == ']').to_string()); }
    let _ = PROXY_IPS.set(proxies);
    eprintln!("emberwild-serve on http://{addr}/ from {}", root.display());
    for s in listener.incoming().flatten() {
        let root = root.clone();
        thread::spawn(move || serve(s, root));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sha256_known() {
        let hex = |b: [u8; 32]| b.iter().map(|x| format!("{x:02x}")).collect::<String>();
        assert_eq!(hex(sha256(b"abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert_eq!(hex(sha256(b"")), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
        assert_eq!(hex(sha256(&[b'a'; 1000])), "41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3");
    }
    fn req(method: &str, path: &str, query: &str, body: &[u8]) -> Req {
        Req { method: method.into(), path: path.into(), query: query.into(), gzip: false, inm: None, keep_alive: false, body: body.to_vec(), head: vec![], xff: None, token: None, ts_user: false, upgrade: false }
    }
    #[test]
    fn profile_round_trip_and_history() {
        let root = std::env::temp_dir().join(format!("ew-prof-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let t0 = 1_800_000_000_000u128;
        let (st, b) = profile_api(&root, &req("POST", "/api/profile", "name=Leif", br#"{"inv":[1]}"#), t0);
        assert_eq!(st, "200 OK", "{}", String::from_utf8_lossy(&b));
        profile_api(&root, &req("POST", "/api/profile", "name=leif", br#"{"inv":[2]}"#), t0 + 10);
        // same person whatever the case; the newest wins, older ones stay
        let (_, b) = profile_api(&root, &req("GET", "/api/profile", "name=LEIF", b""), t0 + 20);
        assert_eq!(b, br#"{"inv":[2]}"#);
        let (_, b) = profile_api(&root, &req("GET", "/api/profile", &format!("name=Leif&before={}", t0 + 5), b""), t0 + 20);
        assert_eq!(b, br#"{"inv":[1]}"#, "restore by time");
        let (_, h) = profile_api(&root, &req("GET", "/api/profilehist", "name=Leif", b""), t0 + 20);
        assert_eq!(String::from_utf8_lossy(&h).matches("\"t\"").count(), 2);
        let (_, l) = profile_api(&root, &req("GET", "/api/profiles", "", b""), t0 + 20);
        assert!(String::from_utf8_lossy(&l).contains("\"name\":\"Leif\""), "{}", String::from_utf8_lossy(&l));
        // 300 writes: thinned, never emptied
        for i in 0..300u128 { profile_api(&root, &req("POST", "/api/profile", "name=Leif", br#"{"x":1}"#), t0 + 1000 + i * 60_000); }
        let n = stamped(&root.join("saves/.profiles/leif")).len();
        assert!(n >= 200 && n < 302, "{n}");
        assert_eq!(profile_api(&root, &req("GET", "/api/profile", "name=", b""), t0).0, "400 Bad Request");
        assert_eq!(profile_api(&root, &req("GET", "/api/profile", "name=nobody", b""), t0).0, "404 Not Found");
        // worlds list: shared and legacy per-token folders
        fs::create_dir_all(root.join("saves/My World/full")).unwrap(); fs::write(root.join("saves/My World/full/5.json"), b"{}").unwrap();
        fs::create_dir_all(root.join("saves/Old/u-ab12/full")).unwrap(); fs::write(root.join("saves/Old/u-ab12/full/7.json"), b"{}").unwrap();
        let w = worlds_list(&root.join("saves"));
        assert_eq!(w, r#"[{"name":"Old","t":7,"bytes":2,"n":1},{"name":"My World","t":5,"bytes":2,"n":1}]"#);
        let _ = fs::remove_dir_all(&root);
    }
}
