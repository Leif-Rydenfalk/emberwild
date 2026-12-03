#!/usr/bin/env python3
"""Leif's Mac performance rows (saves/metrics.jsonl) per version: fps, frame times, CPU phases, GPU passes.
   python3 tools/m1stats.py [version ...]   (default: the last two versions seen)"""
import json, sys, time, os
rows = []
for f in ("saves/metrics.1.jsonl", "saves/metrics.jsonl"):
    if not os.path.exists(f): continue
    for l in open(f):
        try: d = json.loads(l)
        except ValueError: continue
        ua = d.get("ua", "")
        if "Macintosh" in ua and "Headless" not in ua: rows.append(d)
by = {}
for r in rows: by.setdefault(r["ver"], []).append(r)
want = sys.argv[1:] or [v for v, _ in sorted(by.items(), key=lambda kv: kv[1][-1]["t"])[-2:]]
med = lambda v: sorted(v)[len(v) // 2] if v else None
for v in want:
    r = by.get(v, [])
    if not r: print(v, "no Mac rows"); continue
    print(f"== {v}: {len(r)} rows, {time.strftime('%m-%d %H:%M', time.gmtime(r[0]['t']/1000))} .. {time.strftime('%m-%d %H:%M', time.gmtime(r[-1]['t']/1000))} UTC")
    print("  " + "  ".join(f"{k} {med([x[k] for x in r if isinstance(x.get(k), (int, float))])}" for k in ("fps", "p50", "p95", "miss", "gpuP50", "heapMB", "secMs", "genMs", "meshMs", "workers")))
    for key in ("cpu", "gpuBy"):
        names = {n for x in r for n in (x.get(key) or {})}
        m = sorted(((med([x[key][n] for x in r if n in (x.get(key) or {})]), n) for n in names), reverse=True)
        print(f"  {key}: " + ", ".join(f"{n} {a:.1f}" for a, n in m[:12]))
    g = (r[-1].get("engine") or {}).get("gen") or {}
    print("  gen cache:", g.get("cache"), "split:", g.get("split"))
    rd = (r[-1].get("engine") or {}).get("ready") or {}
    print("  ready ms:", {k: rd.get(k) for k in ("total", "wait", "work", "main")})
