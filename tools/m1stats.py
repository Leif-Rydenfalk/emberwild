#!/usr/bin/env python3
"""Leif's Mac performance rows (saves/metrics.jsonl) per version: fps, frame times, CPU/GPU/sub-phase breakdowns,
   draw calls, triangles, LOD forest/cull stats, and Rust/WASM telemetry.
   Usage: python3 tools/m1stats.py [version ...]   (default: the last two versions seen)"""
import json, sys, time, os

rows = []
for f in ("saves/metrics.1.jsonl", "saves/metrics.jsonl"):
    if not os.path.exists(f):
        continue
    with open(f) as fh:
        for l in fh:
            try:
                d = json.loads(l)
            except ValueError:
                continue
            ua = d.get("ua", "")
            if "Macintosh" in ua and "Headless" not in ua:
                rows.append(d)

by = {}
for r in rows:
    by.setdefault(r.get("ver", "?"), []).append(r)

want = sys.argv[1:] or [v for v, _ in sorted(by.items(), key=lambda kv: kv[1][-1].get("t", 0))[-2:]]


def med(vals):
    vals = [v for v in vals if isinstance(v, (int, float))]
    if not vals:
        return None
    vals.sort()
    return vals[len(vals) // 2]


def fmt_num(v):
    if v is None:
        return "-"
    if isinstance(v, float):
        return f"{v:.2f}" if abs(v) < 10 else f"{v:.1f}"
    return str(v)


def print_dict_meds(r, key, label=None, limit=12, digits=1):
    names = {n for x in r for n in (x.get(key) or {}) if isinstance((x.get(key) or {}).get(n), (int, float))}
    if not names:
        return
    m = sorted(((med([x[key][n] for x in r if n in (x.get(key) or {})]), n) for n in names), key=lambda kv: kv[0] if kv[0] is not None else -1, reverse=True)
    m = [(a, n) for a, n in m if a is not None]
    if not m:
        return
    print(f"  {label or key}: " + ", ".join(f"{n} {a:.{digits}f}" for a, n in m[:limit]))


for v in want:
    r = by.get(v, [])
    if not r:
        print(v, "no Mac rows")
        continue
    gl = next((x.get("gl") for x in reversed(r) if isinstance(x.get("gl"), dict) and x["gl"].get("rend")), None)
    gl_tag = f" [{gl['rend']}]" if gl else ""
    print(f"== {v}: {len(r)} rows, {time.strftime('%m-%d %H:%M', time.gmtime(r[0]['t']/1000))} .. {time.strftime('%m-%d %H:%M', time.gmtime(r[-1]['t']/1000))} UTC{gl_tag}")

    line1 = ("fps", "p50", "p90", "p95", "p99", "miss", "jank", "long", "gpuP50")
    line2 = ("cpuP50", "cpuP95", "gpuBound", "cpuBound", "calls", "tris", "heapMB", "secMs", "genMs", "meshMs", "workers")
    print("  frame: " + "  ".join(f"{k} {fmt_num(med([x.get(k) for x in r]))}" for k in line1))
    print("  work:  " + "  ".join(f"{k} {fmt_num(med([x.get(k) for x in r]))}" for k in line2))

    for key, lim, dig in (
        ("cpu", 12, 2),
        ("gpuBy", 12, 2),
        ("renBy", 10, 2),
        ("fldBy", 10, 2),
        ("entBy", 10, 2),
        ("voxBy", 10, 2),
        ("tickBy", 10, 2),
        ("trisBy", 10, 0),
        ("callsBy", 10, 0),
        ("trisScene", 8, 0),
    ):
        print_dict_meds(r, key, limit=lim, digits=dig)

    # LOD & FarForest stats
    lods = [x.get("lod") for x in r if isinstance(x.get("lod"), dict)]
    if lods:
        forests = [l.get("forest") for l in lods if isinstance(l.get("forest"), dict)]
        f_parts = []
        if forests:
            for k in ("trees", "tris", "sent", "draws", "libQuads", "libPct", "full", "compacts", "evicted", "f4Lod", "wasmMs"):
                mv = med([f.get(k) for f in forests])
                if mv is not None:
                    f_parts.append(f"{k} {fmt_num(mv)}")
        rc = med([l.get("runClip") for l in lods])
        if rc is not None:
            f_parts.append(f"runClip {rc:.3f}")
        if f_parts:
            print("  lod/forest: " + ", ".join(f_parts))

    # Entity, field, and Rust/WASM stats
    for key in ("entStats", "fldStats", "wasm"):
        vals = [x.get(key) for x in r if isinstance(x.get(key), dict)]
        if not vals:
            continue
        keys = sorted({k for d in vals for k in d})
        parts = []
        for k in keys:
            vs = [d.get(k) for d in vals if d.get(k) is not None]
            if not vs:
                continue
            if all(isinstance(z, bool) for z in vs):
                parts.append(f"{k}={vs[-1]}")
            elif all(isinstance(z, (int, float)) for z in vs):
                parts.append(f"{k} {fmt_num(med(vs))}")
        if parts:
            print(f"  {key}: " + ", ".join(parts))

    g = (r[-1].get("engine") or {}).get("gen") or {}
    if g:
        print("  gen cache:", g.get("cache"), "split:", g.get("split"))
    rd = (r[-1].get("engine") or {}).get("ready") or {}
    if rd:
        print("  ready ms:", {k: rd.get(k) for k in ("total", "wait", "work", "main")})
