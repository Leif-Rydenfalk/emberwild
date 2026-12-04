#!/bin/bash
# Publish the shared emberwild tree every 20 min when the boot smoke passes (Leif: delivery first). Path-scoped commits.
cd ~/dev/emberwild || exit 1
S=$HOME/dev/emberwild/_iter/autopub; mkdir -p "$S"   # logs and boot shots (git-ignored); was a session's /tmp scratch
n=$(ls -d _iter/v0.53.* 2>/dev/null | sed 's/.*v0\.53\.//' | sort -n | tail -1); n=${n:-135}   # continue after the newest build
for round in $(seq 1 4000); do
  find "$S" -maxdepth 1 -name 'boot-v*' -mmin +720 -exec rm -rf {} + 2>/dev/null   # keep the disk bounded
  if [ "${NOSLEEP:-0}" = 1 ]; then NOSLEEP=0; else sleep 1200; fi
  # build when the tree has uncommitted changes OR commits changed the game since the last release (committed work used to
  # sit unreleased: the pile duplication fix and the far-view fix, 2026-12-03)
  git fetch -q origin main 2>/dev/null && git merge --ff-only origin/main >/dev/null 2>&1 || true
  last=$(cat "$S/last-head" 2>/dev/null)
  if ! git status --porcelain -uall -- src server/src server-mp assets style.css index.html blog | grep -q . && [ -n "$last" ] && git diff --quiet "$last" HEAD -- src assets style.css index.html core/src vendor mods blog 2>/dev/null; then continue; fi
  built_head=$(git rev-parse HEAD)
  ok=0; for try in 1 2 3; do SMOKE_WORKER_MS=400000 nice -n 10 npm run smoke > $S/autopub-smoke.log 2>&1 && { ok=1; break; }; echo "$(date +%T) smoke try $try failed (load $(cut -d" " -f1 /proc/loadavg))"; sleep 120; done; [ $ok = 1 ] || { echo "$(date +%T) smoke failed 3 times, skipped"; continue; }
  n=$((n+1)); V=v0.53.$n
  V=$V nice -n 19 npm run iter > /dev/null 2>&1 && SMOKE_WORKER_MS=400000 timeout 600 node test/smoke.mjs --dist-only _iter/$V/dist 2>&1 | tail -1 | grep -q "SMOKE OK" || { echo "$(date +%T) $V dist smoke failed"; continue; }
  echo $V > _iter/$V/version.txt
  # boot gate: the candidate must reach play in real Chrome on debian's GPU before it goes live (v0.53.37 shipped a boot crash)
  # $S/no-debian exists: debian is overloaded (dev-36 2026-12-04), start no renders there; glcheck is the gate instead
  rm -f "$S/boot-$V.log"
  if [ ! -e "$S/no-debian" ]; then
  DEBSHOT_LOCK=\$HOME/ewshot/.gate timeout 900 node tools/debshot.mjs $HOME/dev/emberwild/tools/autopub-bootspec.json $S/boot-$V https://play.ce-net.com/_iter/$V/ > $S/boot-$V.log 2>&1
  grep -q "^playing" $S/boot-$V.log || DEBSHOT_LOCK=\$HOME/ewshot/.gate timeout 900 node tools/debshot.mjs $HOME/dev/emberwild/tools/autopub-bootspec.json $S/boot-$V https://play.ce-net.com/_iter/$V/ > $S/boot-$V.log 2>&1
  fi
  # debian unreachable (its key paused 2026-11-29): fall back to the static shader check (glcheck parses every variant)
  if [ -e "$S/no-debian" ] || { ! timeout 20 ssh -o BatchMode=yes -o ConnectTimeout=8 debian-ts true 2>/dev/null && ! timeout 20 ssh -o BatchMode=yes -o ConnectTimeout=8 debian true 2>/dev/null; }; then
    if timeout 300 nice -n 19 node tools/glcheck.mjs . > $S/autopub-glcheck.log 2>&1 && grep -q "ALL OK" $S/autopub-glcheck.log; then echo "playing (debian down: glcheck ALL OK + node smoke + dist smoke)" > $S/boot-$V.log; else echo "$(date +%T) $V failed glcheck (debian down)"; continue; fi
  fi
  if ! grep -q "^playing" $S/boot-$V.log || grep -q "PAGEERROR\|UNCAUGHT\|shader error" $S/boot-$V.log; then echo "$(date +%T) $V failed the boot gate: $(grep -m1 'PAGEERROR\|UNCAUGHT\|shader error\|did not' $S/boot-$V.log | cut -c1-200)"; continue; fi
  ln -sfn _iter/$V emberwild
  echo "$built_head" > "$S/last-head"
  git status --porcelain -uall -- src test server/src server-mp assets style.css index.html bench vendor tools core/src | grep -v "^ D\|^D " | awk '{print $2}' > $S/autopub-paths.txt
  [ -s $S/autopub-paths.txt ] && git add --pathspec-from-file=$S/autopub-paths.txt && git commit -q -m "$V: builders' work in progress (auto-publish, smoke passed)

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>" >/dev/null 2>&1
  git -c http.version=HTTP/1.1 push -q origin main >/dev/null 2>&1
  [ -x "$HOME/.local/bin/net-verify" ] && "$HOME/.local/bin/net-verify" run --suite "$HOME/dev/emberwild/net-verify.json" --commit >/dev/null 2>&1 || true
  echo "$(date +%T) published $V"
done
