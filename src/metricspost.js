// /api/metrics posts that always fit: the server takes 16 KB a sample (server/src/main.rs snapshot_api, 413 above),
// and a long session's sample (perf.js mboot.wboot per worker, spikes, the audio report's census) grew past it
// (errors.jsonl v0.53.100-134: "413 /api/metrics", the sample lost). Over the cap the largest top-level fields are
// dropped, biggest first, and named in `trimmed`, so the rest of the sample still lands.
export const METRICS_CAP = 16384;
export function fitMetrics(s, cap = METRICS_CAP - 512) {
  let body = JSON.stringify(s);
  if (body.length <= cap || !s || typeof s !== 'object') return body;
  const o = { ...s }, sizes = Object.keys(o).map(k => [k, JSON.stringify(o[k])?.length ?? 0]).sort((a, b) => b[1] - a[1]);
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
