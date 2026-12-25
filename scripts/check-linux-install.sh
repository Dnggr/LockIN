#!/usr/bin/env bash
# Clean-install check: installs the built .deb into a fresh Ubuntu 24.04 container under Xvfb
# and checks the app starts without an account and keeps a note. Needs Docker and `npm run dist:linux` first.
# CDP_PORT (default 9222) is the remote-debugging port; --network host shares it with the host.
set -euo pipefail
cd "$(dirname "$0")/.."

CDP_PORT="${CDP_PORT:-9222}"
export CDP_PORT
VERSION="$(node -p "require('./package.json').version")"
DEB="LockIN-${VERSION}-amd64.deb"
[ -f "release/${DEB}" ] || { echo "FAIL: release/${DEB} not found; run npm run dist:linux" >&2; exit 1; }

command -v ss >/dev/null 2>&1 || { echo "ss not found. Install iproute2." >&2; exit 1; }
if ss -ltn | awk '{print $4}' | grep -Eq "[:.]${CDP_PORT}\$"; then
  echo "Port ${CDP_PORT} is in use. Close the program using it or set CDP_PORT." >&2
  exit 1
fi

NAME="lockin-install-check-$$"
CHECK_PID=""
cleanup() {
  [ -n "$CHECK_PID" ] && kill "$CHECK_PID" 2>/dev/null || true
  docker rm -f "$NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# --network host: the debugging port stays on the container's 127.0.0.1, which is the host's.
docker run -d --init --name "$NAME" --network host -v "$PWD/release:/release:ro" ubuntu:24.04 bash -c "
  set -e
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y /release/${DEB} xvfb
  exec xvfb-run -a lockin --no-sandbox --remote-debugging-port=${CDP_PORT}
" >/dev/null

node scripts/check-linux-install.mjs &
CHECK_PID=$!

while kill -0 "$CHECK_PID" 2>/dev/null; do
  if [ "$(docker inspect -f '{{.State.Running}}' "$NAME" 2>/dev/null || echo false)" != "true" ]; then
    kill "$CHECK_PID" 2>/dev/null || true
    wait "$CHECK_PID" 2>/dev/null || true
    echo "FAIL: the container stopped before the check finished" >&2
    echo "--- container log ---" >&2
    docker logs --tail 40 "$NAME" >&2 || true
    exit 1
  fi
  sleep 2
done

if wait "$CHECK_PID"; then
  CHECK_PID=""
  exit 0
fi
CHECK_PID=""
echo "--- container log ---" >&2
docker logs --tail 40 "$NAME" >&2 || true
exit 1
