#!/usr/bin/env sh
# Build a throwaway brain from the example journals, dated so the last one is today.
#   scripts/demo.sh [home]          (default: /tmp/sb-demo)
#   then: SB_HOME=/tmp/sb-demo sb ingest && SB_HOME=/tmp/sb-demo sb web
# Set SB_DEMO_PROVIDER=none to stay offline (explicit syntax only, no model call).
set -eu
home=${1:-/tmp/sb-demo}
src=$(cd "$(dirname "$0")/../examples/vault/journal" && pwd)
sb=${SB:-sb}
rm -rf "$home"
SB_HOME="$home" "$sb" init >/dev/null
if [ -n "${SB_DEMO_PROVIDER:-}" ]; then
  sed -i.bak "s/^kind = .*/kind = \"$SB_DEMO_PROVIDER\"/" "$home/config.toml" && rm -f "$home/config.toml.bak"
fi
files=$(ls "$src" | sort)
count=$(echo "$files" | wc -l)
i=$((count - 1))
for f in $files; do
  # GNU date first, then BSD date (macOS).
  day=$(date -d "-$i day" +%F 2>/dev/null || date -v-"$i"d +%F)
  cp "$src/$f" "$home/vault/journal/$day.md"
  i=$((i - 1))
done
echo "Demo brain ready in $home ($count journals). Next:"
echo "  SB_HOME=$home $sb ingest && SB_HOME=$home $sb dash"
