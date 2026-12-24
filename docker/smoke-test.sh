#!/usr/bin/env bash
# Proves that an image works the way the install guide says. Needs Docker, curl and nothing else.
#   docker/smoke-test.sh thiccassets:dev
set -euo pipefail

image="$1"
name="thiccassets-smoke-$$"
data="$(mktemp -d)"
jar="$data.cookies"
port="${SMOKE_PORT:-18080}"
url="http://localhost:$port"

finish() {
  status=$?
  [ "$status" -eq 0 ] || { echo "--- container log"; docker logs --tail 40 "$name" || true; }
  docker rm -f "$name" >/dev/null 2>&1 || true
  # The files belong to the container's user, so a container has to give them back first.
  docker run --rm --entrypoint chown -v "$data:/data" "$image" -R "$(id -u):$(id -g)" /data || true
  rm -rf "$data" "$jar" "$data.file" "$data.tar.gz"
  exit "$status"
}
trap finish EXIT

step() { echo "* $*"; }
fail() { echo "FAILED: $*" >&2; exit 1; }
expect() { [ "$2" = "$3" ] || fail "$1: expected \"$3\", got \"$2\""; }

run() {
  docker run -d --name "$name" -p "$port:8080" -v "$data:/data" "$@" >/dev/null
  for _ in $(seq 60); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' "$name")" = healthy ] && return
    [ "$(docker inspect -f '{{.State.Running}}' "$name")" = true ] || fail "the container stopped"
    sleep 1
  done
  fail "the container did not become healthy"
}
# Asked inside the container, because the folder is closed to whoever runs this script.
owner() { docker exec "$name" stat -c %u:%g /data/thiccassets.sqlite; }
api() { curl -fsS -b "$jar" -c "$jar" -H "Origin: $url" -H 'Content-Type: application/json' "$@"; }

# What a downloaded file begins with. It arrives whole first: stopping curl after a few bytes
# makes it fail whenever the rest is still on its way.
begins_with() { head -c 12 "$data.file" | grep -q "$1"; }

label() { docker inspect -f "{{index .Config.Labels \"$1\"}}" "$name"; }

hardened=(--read-only --tmpfs /tmp --security-opt no-new-privileges --cap-drop ALL
  --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add SETGID --cap-add SETUID)

step "a fresh start, locked down the way docker-compose.yml does it"
run "${hardened[@]}" -e PUID=1234 -e PGID=1235 -e TZ=Australia/Sydney "$image"
expect "user of the main process" "$(docker exec "$name" sh -c 'stat -c %u:%g /proc/1')" 1234:1235
expect "root powers left" "$(docker exec "$name" sh -c 'grep CapEff /proc/1/status | tr -d "[:space:]"')" CapEff:0000000000000000
expect "owner of the database" "$(owner)" 1234:1235
curl -fsS "$url/" | grep -q ThiccASSets || fail "the interface is missing"

step "what Unraid reads to show a logo and a WebUI link"
expect "WebUI link" "$(label net.unraid.docker.webui)" "http://[IP]:[PORT:8080]/"
icon="$(label net.unraid.docker.icon)"
curl -fsS -o "$data.file" "$url/${icon##*/}"
begins_with PNG || fail "the logo is not a PNG: $icon"

step "setting up, then a backup from the command line"
created="$(api "$url/api/v1/setup" -d '{
  "account": {"name": "Alex", "email": "alex@example.com", "password": "correct horse battery"},
  "household": {"name": "Peach Street", "currency": "AUD", "timeZone": "Australia/Sydney",
    "dateFormat": "dd/MM/yyyy", "timeFormat": "12h", "measurementSystem": "metric"}}')"
household="$(grep -o '"id":"[^"]*"' <<<"$created" | cut -d'"' -f4)"
asset="$(api "$url/api/v1/households/$household/assets" -d '{"name": "Drill"}' | cut -d'"' -f4)"
photo="$(curl -fsS -b "$jar" -H "Origin: $url" -H 'Content-Type: application/octet-stream' \
  "$url/api/v1/households/$household/assets/$asset/files?kind=photo&name=IMG_1.HEIC" \
  --data-binary "@$(dirname "$0")/../test/fixtures/photo.heic" | cut -d'"' -f4)"
# An iPhone photo, turned into one that every browser can show.
picture() {
  api -o "$data.file" "$url/api/v1/households/$household/files/$photo/thumb" && begins_with WEBP
}
picture || fail "the photo was not converted"
docker exec "$name" thiccassets backup
backup="$(docker exec "$name" thiccassets backups | awk 'NR == 1 { print $1 }')"
docker exec "$name" thiccassets reset-link alex@example.com | grep -q /reset/ || fail "no reset link"

step "a replaced container keeps the data and the sign-in"
api "$url/api/v1/households/$household/people" -d '{"name": "Added later"}' >/dev/null
docker stop -t 10 "$name" >/dev/null
expect "exit code when stopped" "$(docker inspect -f '{{.State.ExitCode}}' "$name")" 0
docker rm "$name" >/dev/null
run "${hardened[@]}" -e PUID=1234 -e PGID=1235 "$image"
api "$url/api/v1/households/$household/people" | grep -q "Added later" || fail "the data is gone"

step "a restore brings back the older data"
docker exec "$name" thiccassets restore "$backup"
docker restart -t 10 "$name" >/dev/null
for _ in $(seq 30); do curl -fsS "$url/healthz" >/dev/null 2>&1 && break; sleep 1; done
rm -f "$jar"
api "$url/api/v1/session" -d '{"email": "alex@example.com", "password": "correct horse battery"}'
people="$(api "$url/api/v1/households/$household/people")"
grep -q Alex <<<"$people" || fail "the restored data is not there"
grep -q "Added later" <<<"$people" && fail "the restore changed nothing"
picture || fail "the photo is not there"

step "a downloaded backup comes back in through the browser's way"
token="$(api "$url/api/v1/admin/backups/$backup/download" -d '{"password": "correct horse battery"}' | cut -d'"' -f4)"
api -o "$data.tar.gz" "$url/api/v1/admin/backup-downloads/$token"
docker exec "$name" rm "/data/backups/$backup"
curl -fsS -b "$jar" -H "Origin: $url" -H 'Content-Type: application/gzip' "$url/api/v1/admin/backups/upload" \
  --data-binary "@$data.tar.gz" | grep -q '"kind":"uploaded"' || fail "the upload was refused"

step "a folder that belonged to somebody else, then a container that never has root"
docker rm -f "$name" >/dev/null
run -e PUID=4321 -e PGID=4321 "$image"
expect "new owner of the database" "$(owner)" 4321:4321
docker rm -f "$name" >/dev/null
run --user 4321:4321 --cap-drop ALL "$image"

step "refusing to run as root"
if docker run --rm -e PUID=0 "$image" 2>/dev/null; then fail "it ran as root"; fi
echo "The image works."
