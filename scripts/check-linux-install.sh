#!/usr/bin/env bash
# Clean-install check: installs the built .deb into a fresh Ubuntu 24.04 container under Xvfb
# and checks the app renders the login screen. Needs Docker and `npm run dist:linux` first.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="$(node -p "require('./package.json').version")"
DEB="LockIN-${VERSION}-amd64.deb"
[ -f "release/${DEB}" ] || { echo "FAIL: release/${DEB} not found; run npm run dist:linux" >&2; exit 1; }

NAME="lockin-install-check-$$"
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT

# --network host: the debugging port stays on the container's 127.0.0.1, which is the host's.
docker run -d --init --name "$NAME" --network host -v "$PWD/release:/release:ro" ubuntu:24.04 bash -c "
  set -e
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y /release/${DEB} xvfb
  exec xvfb-run -a lockin --no-sandbox --remote-debugging-port=9222
" >/dev/null

if node scripts/check-linux-install.mjs; then
  exit 0
fi
echo "--- container log ---" >&2
docker logs --tail 40 "$NAME" >&2 || true
exit 1
