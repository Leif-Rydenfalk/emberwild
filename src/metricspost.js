// /api/metrics posts that always fit: the server takes 16 KB a sample (server/src/main.rs snapshot_api, 413 above),
// and a long session's sample (perf.js mboot.wboot per worker, spikes, the audio report's census) grew past it
// (errors.jsonl v0.53.100-134: "413 /api/metrics", the sample lost). Over the cap the largest top-level fields are
// dropped, biggest first, and named in `trimmed`, so the rest of the sample still lands.
export const METRICS_CAP = 16384;
// Core FPS / CPU / GPU / WASM breakdown fields kept last when trimming under 16 KB so optimization telemetry never drops
const KEEP_LAST = new Set([
  't', 'ver', 'ua', 'cores', 'dpr', 'ratio', 'w', 'h', 'fps', 'p50', 'p90', 'p95', 'p99',
  'miss', 'long', 'jank', 'cpuP50', 'cpuP95', 'gpuBound', 'cpuBound', 'cpu',
  'renBy', 'fldBy', 'entBy', 'voxBy', 'gpuP50', 'gpuBy', 'calls', 'tris',
  'trisBy', 'callsBy', 'trisScene', 'entStats', 'fldStats', 'wasm', 'gl',
]);
export function fitMetrics(s, cap = METRICS_CAP - 512) {
  let body = JSON.stringify(s);
  if (body.length <= cap || !s || typeof s !== 'object') return body;
  const o = { ...s };
  const sizes = Object.keys(o)
    .map(k => [k, JSON.stringify(o[k])?.length ?? 0, KEEP_LAST.has(k) ? 1 : 0])
    .sort((a, b) => a[2] - b[2] || b[1] - a[1]);
  o.trimmed = [];
  for (const [k] of sizes) {
    delete o[k]; o.trimmed.push(k);
    body = JSON.stringify(o); if (body.length <= cap) break;
  }
  return body;
}
export function postMetrics(s) {
  try { globalThis.fetch?.('/api/metrics', { method: 'POST', body: fitMetrics(s), keepalive: true })?.catch?.(() => {}); } catch {}
}
