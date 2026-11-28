#!/usr/bin/env bash
# Read-only smoke for the A1 map release. Requires curl, jq and sha256sum.
set -euo pipefail
origin=${1:?Usage: smoke-regional-maps.sh ORIGIN [--local-no-routing]}
mode=${2:-}
case "$origin" in https://*) ;; http://127.0.0.1:*) ;; *) exit 2 ;; esac
case "$mode" in
  '') ;;
  --local-no-routing) [[ "$origin" == http://127.0.0.1:* ]] ;;
  *) exit 2 ;;
esac
release=20261124-kyiv-zhytomyr-lviv-rzeszow-z13
base="${origin%/}/app/assets/vector-tiles/$release"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
get() {
  curl --silent --show-error --fail --max-time 15 -D "$tmp/headers" -o "$tmp/body" "$1"
}
verify_sha() {
  printf '%s  %s\n' "$1" "$tmp/body" | sha256sum -c --status -
}
get "${origin%/}/readyz"
if [[ -z "$mode" ]]; then get "${origin%/}/readyz/routing"; fi
get "${origin%/}/app/"
grep -Fq "data-vector-tile-release=\"$release\"" "$tmp/body"
get "$base/coverage.json"
grep -Eiq '^content-type: application/json' "$tmp/headers"
verify_sha 870ebc3a85e8501bb33758c2c517637677f62d76e4fada8118e01ec93925265d
jq -e --arg id "$release" '.release==$id and .minZoom==8 and .maxZoom==13 and (.roads|length)==1907' "$tmp/body" >/dev/null
check_tile() {
  get "$base/$1.pbf"
  grep -Eiq '^content-type: application/vnd.mapbox-vector-tile' "$tmp/headers"
  grep -Eiq '^content-encoding: gzip' "$tmp/headers"
  grep -Eiq '^cache-control: public, max-age=86400, immutable' "$tmp/headers"
  verify_sha "$2"
}
check_tile 13/4790/2762 a594231522e955f6b4fcbee1ced785795270e9f0d7847bd5024d6bbad7305e56
check_tile 13/4642/2783 04ae373bc0c84d57ce543600e539c0c5696984231c25d1eda5e4da3730c9bdea
get "$base/glyphs/NotoSansRegular/0-255.pbf"
grep -Eiq '^content-type: application/x-protobuf' "$tmp/headers"
verify_sha 62c6d49b15fa836eb6aa45e259c7ca6762f44b011b09e47776efbe4a6db1b397
status=$(curl --silent --show-error --max-time 15 -o /dev/null -w '%{http_code}' "$base/13/0/0.pbf")
[[ "$status" == 404 ]]
printf 'Verified %s (Kyiv, Lviv, coverage and glyph)\n' "$release"
