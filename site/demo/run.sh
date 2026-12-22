#!/bin/sh
# Start the demo hive on 127.0.0.1:7790 with made-up projects. A fake kiro-cli stands in for the real one,
# so nothing is spent and no real project is touched. Stop it with: kill $(cat /tmp/hive-demo/pid)
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-/tmp/hive-demo}
python3 "$HERE/seed.py" "$OUT"
mkdir -p "$OUT/cfg"
BIN="${HIVE_BIN:-$HERE/../../tools/swarm/bin/swarm}"
[ -x "$BIN" ] || (cd "$HERE/../../tools/swarm" && go build -o bin/swarm .)
XDG_CONFIG_HOME="$OUT/cfg" SWARM_NOTIFY_DB=hive_demo SWARM_KIRO_BIN="$HERE/fake-kiro" SWARM_RUNNER=kiro \
  setsid nohup "$BIN" --root "$OUT/root" --addr 127.0.0.1:7790 > "$OUT/hive.log" 2>&1 &
echo $! > "$OUT/pid"
sleep 4
echo "demo hive: http://127.0.0.1:7790 (log $OUT/hive.log)"
