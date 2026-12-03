# summarise stream.mjs js rows per phase: python3 ssumm.py run.log
import sys,json,statistics as S
for line in open(sys.argv[1]):
    if not line.startswith('js '): continue
    name,_,js=line[3:].partition(' ')
    try: o=json.loads(js)
    except Exception as e: print(name,'unparsable (truncated?)',len(js)); continue
    print(f"== {name} tp {o.get('tpMs')} rd {o.get('rd')}/{o.get('rdCur')} fps {o.get('fps')} ft {o.get('ft')} lt {o.get('lt')} top {o.get('ltTop')} holes {o.get('holes')} errs {o.get('errs')} climb {o.get('climbFrames')}")
    if o.get('leadS'): l=[x for x in o['leadS'] if x!='never']; print('   lead s: n',len(o['leadS']),'never',o['leadS'].count('never'),'min',min(l) if l else None,'median',S.median(l) if l else None)
    ph=None; acc={}
    for r in o['rows']:
        if r in('stand','fly'): ph=r; acc[ph]=[]; continue
        acc[ph].append(r.split(' '))
    for ph,rows in acc.items():
        if not rows: continue
        sp=[int(r[4]) for r in rows]; fps=[int(r[5]) for r in rows]; und=[int(r[6]) for r in rows]; run=[int(r[8]) for r in rows]
        out=[r[9].split('/') for r in rows]; na=sum(int(r[10].split('/')[0]) for r in rows); nb=sum(int(r[10].split('/')[1]) for r in rows)
        cols=[r[11].split('/') for r in rows]; holes=[int(r[13]) for r in rows]
        sh=[int(x[1]) for x in out if x[1]!='-']
        print(f"   {ph}: n{len(rows)} spd md {S.median(sp)} fps md {S.median(fps)} min {min(fps)} under-not-ready {sum(u!=3 for u in und)}/{len(und)} run md {S.median(run)} min {min(run)} jobs-ahead% md {S.median(sh) if sh else '-'} new a/b {na}/{nb} beyond max {max(int(c[2]) for c in cols)} ready min {min(int(c[1]) for c in cols)} holes md {S.median(holes)} max {max(holes)} end pos {rows[-1][1:4]}")
