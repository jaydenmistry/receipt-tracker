#!/usr/bin/env bash
# Make public/fonts/sf-pro.woff2 from Apple's SF-Pro.ttf: a Latin subset
# (~100 KB instead of 6 MB) that keeps the weight and optical-size axes and
# the number features (tabular figures, fractions).
#   scripts/subset-font.sh ~/SF_Pro/SF-Pro.ttf
# Needs fonttools + brotli; a throwaway venv is created if pyftsubset is missing.
# The output is gitignored: SF Pro can't be redistributed, so copy it to the
# server checkout by hand.
set -euo pipefail
src="${1:?usage: $0 path/to/SF-Pro.ttf}"
out="$(cd "$(dirname "$0")/.." && pwd)/public/fonts/sf-pro.woff2"
pyft="$(command -v pyftsubset || true)"
if [[ -z "$pyft" ]]; then
  venv="$(mktemp -d)/fontenv"
  python3 -m venv "$venv" && "$venv/bin/pip" -q install fonttools brotli
  pyft="$venv/bin/pyftsubset"
fi
mkdir -p "$(dirname "$out")"
"$pyft" "$src" \
  --unicodes="U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2190-2199,U+21A9-21AA,U+2212,U+2215,U+2248,U+2260,U+2264-2265,U+FEFF,U+FFFD" \
  --layout-features+=tnum,pnum,case,ss01,ss02,ss03,ss05,ss06,ss07,ss08,cv01,cv02,cv03,cv04,cv05,cv06,cv07,cv08,cv09,cv10,cv11,zero,frac,sups,subs \
  --drop-tables+=trak,bsln,MERG,meta \
  --flavor=woff2 --output-file="$out" 2> >(grep -v WARNING >&2)
echo "wrote $out ($(du -h "$out" | cut -f1))"
