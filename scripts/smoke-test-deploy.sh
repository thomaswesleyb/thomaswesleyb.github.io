#!/usr/bin/env bash
# Checks a deployed site the way a crawler sees it: every sitemap URL returns 200 with its own
# pre-rendered page (identified by its canonical link), and unknown URLs return a noindex 404.
# Retries while the GitHub Pages CDN still serves the previous deployment.
# Usage: scripts/smoke-test-deploy.sh https://thomaswesleyb.github.io
set -euo pipefail

readonly BASE_URL="${1:?Usage: $0 <base-url>}"
readonly ATTEMPTS=10
readonly RETRY_SECONDS=20
readonly MISSING_PATH="/__smoke-test-missing-page"

body_file="$(mktemp)"
trap 'rm -f "$body_file"' EXIT

fetch() {
  curl --silent --show-error --max-time 30 --output "$body_file" --write-out '%{http_code}' \
    -H 'Cache-Control: no-cache' "$1"
}

check_once() {
  local failures=0 status url sitemap

  status="$(fetch "$BASE_URL/sitemap.xml")"
  if [[ "$status" != 200 ]]; then
    echo "  sitemap.xml returned $status"
    return 1
  fi
  sitemap="$(grep -o '<loc>[^<]*</loc>' "$body_file" | sed -e 's|<loc>||' -e 's|</loc>||')"

  while read -r url; do
    status="$(fetch "$url")"
    if [[ "$status" != 200 ]]; then
      echo "  $url returned $status, expected 200"
      failures=$((failures + 1))
    elif ! grep -qF "<link rel=\"canonical\" href=\"$url\"" "$body_file"; then
      echo "  $url returned 200 but not its pre-rendered page (canonical missing)"
      failures=$((failures + 1))
    fi
  done <<<"$sitemap"

  status="$(fetch "$BASE_URL$MISSING_PATH")"
  if [[ "$status" != 404 ]] || ! grep -q 'noindex' "$body_file"; then
    echo "  $MISSING_PATH returned $status; expected 404 with a noindex page"
    failures=$((failures + 1))
  fi

  ((failures == 0))
}

for attempt in $(seq 1 "$ATTEMPTS"); do
  echo "Smoke test attempt $attempt/$ATTEMPTS against $BASE_URL"
  if check_once; then
    echo "Smoke test passed"
    exit 0
  fi
  if ((attempt < ATTEMPTS)); then sleep "$RETRY_SECONDS"; fi
done

echo "Smoke test failed after $ATTEMPTS attempts" >&2
exit 1
