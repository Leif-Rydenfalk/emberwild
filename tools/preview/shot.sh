#!/bin/sh
# A still of a preview page with software GL, for when debian cannot run tools/gfxshot.mjs.
#   tools/preview/shot.sh "castle.html?id=4101&a=0.7" out.png [WxH]
root=$(cd "$(dirname "$0")/../.." && pwd); port=$((20000 + $$ % 20000))
python3 -m http.server $port --bind 127.0.0.1 --directory "$root" >/dev/null 2>&1 & srv=$!
sleep 1
timeout 200 nice -n 5 chromium --headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader --virtual-time-budget=30000 --screenshot="$(realpath -m "$2")" --window-size="$(echo "${3:-1200x800}" | tr x ,)" "http://127.0.0.1:$port/tools/preview/$1" 2>&1 | grep -iE 'written|Uncaught|CONSOLE'
kill $srv 2>/dev/null; true
