//! Player screenshots (src/shots.js): what the player sees on their own machine, with the frame data.
//!   POST /api/shot        body = one JSON line of metadata, "\n", then a WebP or JPEG (at most 600 KB in all)
//!                         -> saves/shots/YYYY-MM-DD/<HHMMSS-mmm>-<ver>-<ua>.<webp|jpg> + .json sidecar, and one line in
//!                            saves/shots/index.jsonl (rolls over to index.1.jsonl at 8 MB)
//!   GET  /api/shots?n=N   the newest N index lines (text, one JSON object per line, newest first; at most 500)
//!   POST /api/report      the same body from the Report panel (Ctrl+B): meta carries text, tags and the state, the
//!                         image may be empty -> saves/reports/ (same layout, its own index.jsonl); at most 4 MB. A meta
//!                         line that starts {"dumpBytes":N, has the last N bytes of the body be the full repro dump
//!                         (gzip JSON, or plain JSON where the browser has no CompressionStream), stored beside the
//!                         picture as <name>.dump.json.gz / .dump.json; the index line names it ("dump")
//!   GET  /api/reports?n=N the newest reports, like /api/shots
//!   GET  /shots-live/     the gallery page (shots and reports, newest first, with the metadata and the report text);
//!                         images load from /saves/shots/... and /saves/reports/...
//! Safety: 12 shots a minute per client address, 240 a minute in all, image magic checked, the folder kept under
//! EW_SHOTS_MAX_MB (default 1500: the oldest days go first). Dates are UTC.
use std::fs;
use std::io::Write;
use std::path::Path;

use crate::{allow, json_str, query_param, Req, Who};

pub const CAP: usize = 600 * 1024;
/// reports carry the repro dump (src/shots.js dump(): blocks around the player, sections, console, frame times)
pub const REPORT_CAP: usize = 4 * 1024 * 1024;

/// a report's dump size: the meta line must start {"dumpBytes":N (the client puts it first)
fn dump_bytes(meta: &str) -> Option<usize> {
    let r = meta.strip_prefix("{\"dumpBytes\":")?;
    let d: String = r.chars().take_while(|c| c.is_ascii_digit()).take(9).collect();
    d.parse().ok()
}

/// (y, m, d, hh, mm, ss, ms) for unix ms, UTC (Hinnant's civil_from_days)
pub fn civil(ms: u128) -> (i64, u32, u32, u32, u32, u32, u32) {
    let secs = (ms / 1000) as i64; let days = secs.div_euclid(86_400); let sod = secs.rem_euclid(86_400) as u32;
    let z = days + 719_468; let era = z.div_euclid(146_097); let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32; let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    (y, m, d, sod / 3600, sod / 60 % 60, sod % 60, (ms % 1000) as u32)
}

/// a short name for the browser: mac-chrome, iphone-safari, linux-headless, ...
pub fn ua_short(ua: &str) -> String {
    let os = if ua.contains("iPhone") { "iphone" } else if ua.contains("iPad") { "ipad" } else if ua.contains("Android") { "android" }
        else if ua.contains("Mac OS X") || ua.contains("Macintosh") { "mac" } else if ua.contains("Windows") { "win" } else if ua.contains("Linux") { "linux" } else { "other" };
    let br = if ua.contains("HeadlessChrome") { "headless" } else if ua.contains("Edg/") { "edge" } else if ua.contains("Firefox/") { "firefox" }
        else if ua.contains("CriOS") || ua.contains("Chrome/") { "chrome" } else if ua.contains("Safari/") { "safari" } else { "web" };
    format!("{os}-{br}")
}

/// the value of a top-level string field in a flat JSON object ("ver":"v0.61.2"), cleaned for a file name
fn field(json: &str, key: &str) -> Option<String> {
    let k = format!("\"{key}\":\"");
    let i = json.find(&k)? + k.len();
    let v: String = json[i..].chars().take_while(|c| *c != '"').filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-')).take(24).collect();
    let v = v.trim_start_matches('.').to_string();   // never a hidden or climbing name
    (!v.is_empty()).then_some(v)
}

fn now_ms() -> u128 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0) }

/// the folder size in MB, walked at most once a minute
fn dir_mb(dir: &Path, now: u128) -> u64 {
    use std::sync::{Mutex, OnceLock};
    static CACHE: OnceLock<Mutex<std::collections::HashMap<std::path::PathBuf, (u128, u64)>>> = OnceLock::new();
    let Ok(mut m) = CACHE.get_or_init(Default::default).lock() else { return 0 };
    let c = m.entry(dir.to_path_buf()).or_insert((0, 0));
    if now.saturating_sub(c.0) > 60_000 {
        fn walk(p: &Path) -> u64 { fs::read_dir(p).map(|d| d.flatten().map(|e| match e.metadata() { Ok(m) if m.is_dir() => walk(&e.path()), Ok(m) => m.len(), _ => 0 }).sum()).unwrap_or(0) }
        *c = (now, walk(dir) / 1_000_000);
    }
    c.1
}

/// store one shot (or report: `report` allows a bigger meta line and no image); returns (status, json body).
/// `ua` is the request's User-Agent header.
pub fn store(shots: &Path, body: &[u8], ua: &str, trusted: bool, now: u128, report: bool) -> (&'static str, Vec<u8>) {
    if body.len() > if report { REPORT_CAP } else { CAP } { return ("413 Payload Too Large", b"{}".to_vec()); }
    let Some(nl) = body.iter().take(if report { 131_072 } else { 16_384 }).position(|b| *b == b'\n') else { return ("400 Bad Request", b"{\"error\":\"meta line\"}".to_vec()) };
    let (meta, mut img) = (&body[..nl], &body[nl + 1..]);
    let Ok(meta) = std::str::from_utf8(meta) else { return ("400 Bad Request", b"{\"error\":\"meta utf8\"}".to_vec()) };
    let meta = meta.trim();
    if !meta.starts_with('{') || !meta.ends_with('}') || meta.chars().any(|c| (c as u32) < 0x20) { return ("400 Bad Request", b"{\"error\":\"meta json\"}".to_vec()); }
    // the repro dump rides at the end of a report's body
    let mut dump: &[u8] = &[];
    if report { if let Some(n) = dump_bytes(meta) {
        if n > img.len() { return ("400 Bad Request", b"{\"error\":\"dump size\"}".to_vec()); }
        (img, dump) = img.split_at(img.len() - n);
        if !dump.is_empty() && !(dump.len() > 2 && dump[..2] == [0x1f, 0x8b]) && dump[0] != b'{' { return ("415 Unsupported Media Type", b"{\"error\":\"dump gzip or json\"}".to_vec()); }
    } }
    let ext = if report && img.is_empty() { "" } else if img.len() > 12 && &img[..4] == b"RIFF" && &img[8..12] == b"WEBP" { "webp" } else if img.len() > 3 && img[..3] == [0xff, 0xd8, 0xff] { "jpg" } else { return ("415 Unsupported Media Type", b"{\"error\":\"webp or jpeg\"}".to_vec()) };
    // keep the folder bounded: drop the oldest day while over the budget
    let max_mb: u64 = std::env::var("EW_SHOTS_MAX_MB").ok().and_then(|v| v.parse().ok()).unwrap_or(1500);
    if dir_mb(shots, now) > max_mb {
        let mut days: Vec<_> = fs::read_dir(shots).into_iter().flatten().flatten().filter(|e| e.path().is_dir()).map(|e| e.file_name().to_string_lossy().to_string()).collect();
        days.sort();
        if days.len() > 1 { let _ = fs::remove_dir_all(shots.join(&days[0])); } else { return ("507 Insufficient Storage", b"{}".to_vec()); }
    }
    let (y, mo, d, hh, mi, ss, ms) = civil(now);
    let day = format!("{y:04}-{mo:02}-{d:02}");
    let ver = field(meta, "ver").unwrap_or_else(|| "dev".into());
    let uas = ua_short(if ua.is_empty() { meta } else { ua });
    let name = format!("{hh:02}{mi:02}{ss:02}-{ms:03}-{ver}-{uas}");
    let ddir = shots.join(&day);
    if fs::create_dir_all(&ddir).is_err() { return ("500 Internal Server Error", b"{}".to_vec()); }
    let file = if ext.is_empty() { String::new() } else { format!("{day}/{name}.{ext}") };
    if !file.is_empty() && fs::write(shots.join(&file), img).is_err() { return ("500 Internal Server Error", b"{}".to_vec()); }
    let dfile = if dump.is_empty() { String::new() } else { format!("{day}/{name}.dump.json{}", if dump[0] == 0x1f { ".gz" } else { "" }) };
    if !dfile.is_empty() && fs::write(shots.join(&dfile), dump).is_err() { return ("500 Internal Server Error", b"{}".to_vec()); }
    let kind = if report { "reports" } else { "shots" };
    let dline = if dfile.is_empty() { String::new() } else { format!(",\"dump\":{},\"dumpBytes\":{}", json_str(&dfile), dump.len()) };
    let line = format!("{{\"st\":{now},\"dir\":\"{kind}\",\"file\":{},\"bytes\":{},\"uas\":{},\"tailnet\":{trusted}{dline},\"m\":{meta}}}", json_str(&file), img.len(), json_str(&uas));
    let _ = fs::write(ddir.join(format!("{name}.json")), format!("{line}\n"));
    let idx = shots.join("index.jsonl");
    if fs::metadata(&idx).map(|m| m.len() > 8_000_000).unwrap_or(false) { let _ = fs::rename(&idx, shots.join("index.1.jsonl")); }
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(&idx) { let _ = f.write_all(format!("{line}\n").as_bytes()); }
    ("200 OK", format!("{{\"ok\":true,\"file\":{},\"dump\":{}}}", json_str(&file), json_str(&dfile)).into_bytes())
}

/// the newest n index lines, newest first (the current index, then the rolled-over one)
pub fn newest(shots: &Path, n: usize) -> Vec<String> {
    let mut out = Vec::new();
    for f in ["index.jsonl", "index.1.jsonl"] {
        if out.len() >= n { break; }
        let Ok(s) = fs::read_to_string(shots.join(f)) else { continue };
        for l in s.lines().rev() { if out.len() >= n { break; } if l.starts_with('{') { out.push(l.to_string()); } }
    }
    out
}

/// /api/shot, /api/shots and /shots-live/: (status, body, content type)
pub fn api(root: &Path, req: &Req, who: &Who) -> Option<(&'static str, Vec<u8>, &'static str)> {
    let shots = root.join("saves/shots");
    match (req.method.as_str(), req.path.as_str()) {
        ("POST", "/api/shot") => {
            if !allow("shot", &who.ip, 12) || !allow("shot-all", "*", 240) { return Some(("429 Too Many Requests", b"{}".to_vec(), "application/json")); }
            let ua = req.head.iter().find_map(|h| h.get(..11).filter(|p| p.eq_ignore_ascii_case("user-agent:")).map(|_| h[11..].trim().to_string())).unwrap_or_default();
            let (st, b) = store(&shots, &req.body, &ua, who.trusted, now_ms(), false);
            Some((st, b, "application/json"))
        }
        ("POST", "/api/report") => {
            if !allow("report", &who.ip, 6) || !allow("report-all", "*", 120) { return Some(("429 Too Many Requests", b"{}".to_vec(), "application/json")); }
            let ua = req.head.iter().find_map(|h| h.get(..11).filter(|p| p.eq_ignore_ascii_case("user-agent:")).map(|_| h[11..].trim().to_string())).unwrap_or_default();
            let (st, b) = store(&root.join("saves/reports"), &req.body, &ua, who.trusted, now_ms(), true);
            if st.starts_with('2') { eprintln!("report stored: {}", String::from_utf8_lossy(&b)); }
            Some((st, b, "application/json"))
        }
        (_, "/api/shot" | "/api/report") => Some(("405 Method Not Allowed", b"POST only".to_vec(), "text/plain")),
        ("GET" | "HEAD", "/api/shots" | "/api/reports") => {
            if !allow("read", &who.ip, 60) { return Some(("429 Too Many Requests", b"{}".to_vec(), "application/json")); }
            let n = query_param(&req.query, "n").and_then(|v| v.parse().ok()).unwrap_or(60usize).clamp(1, 500);
            let dir = if req.path == "/api/reports" { root.join("saves/reports") } else { shots };
            let mut b = newest(&dir, n).join("\n"); b.push('\n');
            Some(("200 OK", b.into_bytes(), "application/x-ndjson; charset=utf-8"))
        }
        ("GET" | "HEAD", "/shots-live" | "/shots-live/" | "/shots-live/index.html") => Some(("200 OK", GALLERY.as_bytes().to_vec(), "text/html; charset=utf-8")),
        _ => None,
    }
}

const GALLERY: &str = r##"<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Player Shots</title><style>
:root{--bg:#141210;--fg:#e9e2d4;--mut:#9c927f;--card:#1f1b17;--line:#3a332b;--acc:#e0a050}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.4 system-ui,sans-serif}
header{padding:14px 16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap;border-bottom:1px solid var(--line)}
h1{font-size:18px;margin:0;font-weight:600}header span{color:var(--mut)}select,input{background:var(--card);color:var(--fg);border:1px solid var(--line);border-radius:6px;padding:4px 6px}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,420px),1fr));gap:14px;padding:16px}
figure{margin:0;background:var(--card);border:1px solid var(--line);border-radius:8px;overflow:hidden}
figure img{display:block;width:100%;height:auto;background:#000;cursor:zoom-in}
figcaption{padding:8px 10px;font-size:12.5px;color:var(--mut)}figcaption b{color:var(--fg);font-weight:600}
.r{display:inline-block;padding:0 6px;border-radius:4px;background:var(--line);color:var(--fg);margin-right:6px}.r.spike{background:#7a2e1e}.r.f8{background:#2e5a7a}.r.report{background:#7a5a1e}.r.manual{background:#2e7a4a}
.rep{padding:8px 10px;border-bottom:1px solid var(--line);background:#2a2116}.rep .tags{color:var(--acc);font-size:12px;text-transform:uppercase;letter-spacing:.06em}.rep .txt{white-space:pre-wrap;font-size:15px;margin-top:2px}
code{font-size:11.5px;word-break:break-word}
</style></head><body><header><h1>Player Shots</h1><span id="sum">loading</span>
<label>show <select id="n"><option>30</option><option selected>60</option><option>150</option><option>500</option></select></label>
<label>filter <input id="f" placeholder="ver, mac, spike..." size="16"></label></header><main id="g"></main>
<script>
const $=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const n=document.getElementById('n'),f=document.getElementById('f'),g=document.getElementById('g'),sum=document.getElementById('sum');
let rows=[];
const lines=t=>t.split('\n').map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean);
async function load(){try{const [a,b]=await Promise.all(['shots','reports'].map(k=>fetch('../api/'+k+'?n='+n.value,{cache:'no-store'}).then(r=>r.text())));rows=[...lines(a),...lines(b).map(r=>(r.dir='reports',r))].sort((x,y)=>y.st-x.st).slice(0,+n.value);draw()}catch(e){sum.textContent='could not load: '+e}}
function draw(){const q=f.value.trim().toLowerCase();g.textContent='';let k=0;
for(const r of rows){const m=r.m||{};const hay=(r.file+' '+r.uas+' '+(m.ver||'')+' '+(m.reason||'')+' '+(m.text||'')+' '+(m.tags||[]).join(' ')).toLowerCase();if(q&&!hay.includes(q))continue;k++;
const fig=$('figure');if(r.file){const a=$('a');a.href='../saves/'+(r.dir||'shots')+'/'+r.file;a.target='_blank';const im=$('img');im.loading='lazy';im.src=a.href;im.alt=r.file;a.append(im);fig.append(a)}
if(m.reason==='report'){const q=$('div','rep');q.append($('div','tags',(m.tags||[]).join(' · ')||'report'),$('div','txt',m.text||'(no text)'));if(r.dump){const a=$('a',null,'repro dump ('+Math.round(r.dumpBytes/1024)+' KB): node tools/replay-report.mjs');a.href='../saves/reports/'+r.dump;a.style.color='var(--acc)';a.style.fontSize='12px';q.append(a)}fig.append(q)}
const c=$('figcaption'),h=$('div');h.append($('span','r '+(m.reason||''),m.reason||'?'),$('b',null,new Date(r.st).toLocaleString()+'  '),document.createTextNode((m.ver||'')+'  '+r.uas+'  '+Math.round(r.bytes/1024)+' KB'));c.append(h);
const line=(s)=>c.append($('div',null,s));
line(`fps ${m.fps??'?'}  p50 ${m.p50??'?'} p95 ${m.p95??'?'} p99 ${m.p99??'?'} ms  miss ${m.miss??'?'}  gpu ${m.gpuP50??'?'} ms  calls ${m.calls??'?'}`);
line(`pos ${(m.pos||[]).join(', ')}  dim ${m.dim??'?'}  time ${m.tod??'?'}  tier ${m.tier??'-'} aq ${m.aq??'-'} fx ${m.fx??'-'} rd ${m.rd??'-'}  ${m.cw}x${m.ch} dpr ${m.dpr}`);
if(m.spike)line(`spike ${m.spike.ms} ms: `+(m.spike.top||[]).map(x=>x.join(' ')).join(', '));
if(m.state&&m.state.errors&&m.state.errors.length)line('errors: '+m.state.errors.slice(-3).map(e=>e.kind+' '+e.msg).join(' | '));
if(m.causes&&Object.keys(m.causes).length)line('causes: '+Object.entries(m.causes).map(([a,b])=>a+' '+b).join(', '));
const d=$('details');d.append($('summary',null,'all metadata'),$('code',null,JSON.stringify(m)));c.append(d);fig.append(c);g.append(fig)}
sum.textContent=k+' of '+rows.length+' shots and reports, newest first (times local, files UTC)'}
n.onchange=load;f.oninput=draw;load();setInterval(()=>{if(!document.hidden)load()},30000);
</script></body></html>"##;

#[cfg(test)]
mod tests {
    use super::*;
    fn tmp(tag: &str) -> std::path::PathBuf { let d = std::env::temp_dir().join(format!("ew-shots-{tag}-{}", std::process::id())); let _ = fs::remove_dir_all(&d); d }
    fn webp(n: usize) -> Vec<u8> { let mut v = b"RIFF\0\0\0\0WEBPVP8 ".to_vec(); v.resize(n, 7); v }
    #[test]
    fn civil_dates() {
        assert_eq!(civil(0), (1970, 1, 1, 0, 0, 0, 0));
        assert_eq!(civil(1_764_419_696_123), (2025, 11, 29, 12, 34, 56, 123));
        assert_eq!(civil(951_782_400_000).1, 2); // 2000-02-29
        assert_eq!(civil(951_782_400_000).2, 29);
    }
    #[test]
    fn ua_names() {
        assert_eq!(ua_short("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"), "mac-chrome");
        assert_eq!(ua_short("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1"), "iphone-safari");
        assert_eq!(ua_short("Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 HeadlessChrome/131.0 Safari/537.36"), "linux-headless");
    }
    #[test]
    fn store_index_and_refusals() {
        let d = tmp("store"); let t = 1_764_419_696_123u128;
        let mut body = br#"{"ver":"v0.61.2","reason":"sample","fps":59.8}"#.to_vec(); body.push(b'\n'); body.extend(webp(5000));
        let (st, b) = store(&d, &body, "Mozilla/5.0 (Macintosh; Mac OS X 10_15) Chrome/131", false, t, false);
        assert_eq!(st, "200 OK", "{}", String::from_utf8_lossy(&b));
        let f = d.join("2025-11-29/123456-123-v0.61.2-mac-chrome.webp");
        assert_eq!(fs::read(&f).unwrap().len(), 5000);
        let side = fs::read_to_string(d.join("2025-11-29/123456-123-v0.61.2-mac-chrome.json")).unwrap();
        assert!(side.contains("\"m\":{\"ver\":\"v0.61.2\"") && side.contains("\"bytes\":5000"), "{side}");
        // jpeg too, newest first in the index
        let mut j = br#"{"ver":"../../etc","reason":"f8"}"#.to_vec(); j.push(b'\n'); j.extend([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
        assert_eq!(store(&d, &j, "", true, t + 1000, false).0, "200 OK");
        let top = newest(&d, 10); assert_eq!(top.len(), 2);
        assert!(top[0].contains("\"reason\":\"f8\"") && top[0].contains("123457-123-etc-other-web.jpg"), "{}", top[0]);
        // refusals: too big, no meta line, not an image, broken meta
        let mut big = b"{}\n".to_vec(); big.extend(webp(CAP)); assert_eq!(store(&d, &big, "", false, t, false).0, "413 Payload Too Large");
        assert_eq!(store(&d, &webp(100), "", false, t, false).0, "400 Bad Request");
        assert_eq!(store(&d, b"{}\n<html>xxxxxxxxxxxx", "", false, t, false).0, "415 Unsupported Media Type");
        let mut bad = b"[1,2]\n".to_vec(); bad.extend(webp(100)); assert_eq!(store(&d, &bad, "", false, t, false).0, "400 Bad Request");
        // reports: text and state in the meta, the image may be missing
        let r = tmp("report");
        let mut rb = br#"{"ver":"v1","reason":"report","text":"trees float","tags":["bug","rendering"],"state":{"errors":[]}}"#.to_vec(); rb.push(b'\n');
        assert_eq!(store(&r, &rb, "", false, t, true).0, "200 OK");
        assert_eq!(store(&r, &rb, "", false, t, false).0, "415 Unsupported Media Type", "a shot needs its image");
        rb.extend(webp(900)); assert_eq!(store(&r, &rb, "", false, t + 5, true).0, "200 OK");
        let top = newest(&r, 5); assert_eq!(top.len(), 2);
        assert!(top[0].contains("\"dir\":\"reports\"") && top[0].contains("trees float") && top[0].contains(".webp"), "{}", top[0]);
        assert!(top[1].contains("\"file\":\"\""), "{}", top[1]);
        // the repro dump: the last dumpBytes bytes, gzip or json, stored beside the picture; reports may be up to 4 MB
        let gz = { let mut v = vec![0x1f, 0x8b, 8, 0]; v.resize(2_000_000, 1); v };
        let mut db = format!("{{\"dumpBytes\":{},\"ver\":\"v2\",\"reason\":\"report\"}}\n", gz.len()).into_bytes(); db.extend(webp(700)); db.extend(&gz);
        let (st, b) = store(&r, &db, "", false, t + 9, true); assert_eq!(st, "200 OK", "{}", String::from_utf8_lossy(&b));
        let top = newest(&r, 1); assert!(top[0].contains(".dump.json.gz\"") && top[0].contains("\"dumpBytes\":2000000") && top[0].contains("\"bytes\":700"), "{}", top[0]);
        let df = top[0].split("\"dump\":\"").nth(1).unwrap().split('"').next().unwrap();
        assert_eq!(fs::read(r.join(df)).unwrap(), gz);
        let img = top[0].split("\"file\":\"").nth(1).unwrap().split('"').next().unwrap(); assert_eq!(fs::read(r.join(img)).unwrap().len(), 700);
        let mut js = br#"{"dumpBytes":9,"reason":"report"}"#.to_vec(); js.push(b'\n'); js.extend(b"{\"a\":[1]}"); assert_eq!(store(&r, &js, "", false, t + 11, true).0, "200 OK", "plain json dump, no picture");
        assert!(newest(&r, 1)[0].contains(".dump.json\"") && newest(&r, 1)[0].contains("\"file\":\"\""));
        let mut bad = br#"{"dumpBytes":99999,"reason":"report"}"#.to_vec(); bad.push(b'\n'); bad.extend(webp(50)); assert_eq!(store(&r, &bad, "", false, t, true).0, "400 Bad Request");
        let mut big = b"{\"reason\":\"report\"}\n".to_vec(); big.extend(webp(REPORT_CAP)); assert_eq!(store(&r, &big, "", false, t, true).0, "413 Payload Too Large");
        let mut ok3 = b"{\"reason\":\"report\"}\n".to_vec(); ok3.extend(webp(3_000_000)); assert_eq!(store(&r, &ok3, "", false, t + 13, true).0, "200 OK", "3 MB report");
        let mut sh = b"{}\n".to_vec(); sh.extend(webp(CAP)); assert_eq!(store(&d, &sh, "", false, t, false).0, "413 Payload Too Large", "shots keep 600 KB");
        let _ = fs::remove_dir_all(&d); let _ = fs::remove_dir_all(&r);
    }
}
