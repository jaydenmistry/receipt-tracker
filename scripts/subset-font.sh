#!/usr/bin/env bash
# Make public/fonts/sf-pro.woff2 from Apple's SF-Pro.ttf: a Latin subset
# (~100 KB instead of 6 MB) that keeps the weight and optical-size axes and
# the number features (tabular figures, fractions).
#   scripts/subset-font.sh ~/SF_Pro/SF-Pro.ttf
# Needs fonttools + brotli: uses pyftsubset if installed, else a throwaway venv,
# else a throwaway python:3.12-slim container.
# The output is gitignored: SF Pro can't be redistributed, so copy it to the
# server checkout by hand.
set -euo pipefail
src="${1:?usage: $0 path/to/SF-Pro.ttf}"
out="$(cd "$(dirname "$0")/.." && pwd)/public/fonts/sf-pro.woff2"
unicodes="U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2190-2199,U+21A9-21AA,U+2212,U+2215,U+2248,U+2260,U+2264-2265,U+FEFF,U+FFFD"
features="tnum,pnum,case,ss01,ss02,ss03,ss05,ss06,ss07,ss08,cv01,cv02,cv03,cv04,cv05,cv06,cv07,cv08,cv09,cv10,cv11,zero,frac,sups,subs"
args=(--unicodes="$unicodes" --layout-features+="$features" --drop-tables+=trak,bsln,MERG,meta --flavor=woff2)
mkdir -p "$(dirname "$out")"

pyft="$(command -v pyftsubset || true)"
if [[ -z "$pyft" ]]; then
  venv="$(mktemp -d)/fontenv"
  if python3 -m venv "$venv" 2>/dev/null && "$venv/bin/pip" -q install fonttools brotli; then
    pyft="$venv/bin/pyftsubset"
  fi
fi
if [[ -n "$pyft" ]]; then
  "$pyft" "$src" "${args[@]}" --output-file="$out" 2> >(grep -v WARNING >&2)
elif command -v docker >/dev/null; then
  # No pyftsubset and no python3-venv (e.g. a server): a throwaway Python container.
  srcdir="$(cd "$(dirname "$src")" && pwd)"
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e PIP_DISABLE_PIP_VERSION_CHECK=1 -v "$srcdir:/in:ro" -v "$(dirname "$out"):/out" python:3.12-slim \
    sh -c 'pip -q install --no-warn-script-location --user fonttools brotli >/dev/null && /tmp/.local/bin/pyftsubset "/in/$0" "$@"' \
    "$(basename "$src")" "${args[@]}" --output-file="/out/$(basename "$out")" 2> >(grep -v WARNING >&2)
else
  echo "need pyftsubset, python3-venv, or docker" >&2
  exit 1
fi
echo "wrote $out ($(du -h "$out" | cut -f1))"
