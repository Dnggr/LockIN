#!/usr/bin/env bash
# Fetches the newest published installer into downloads/, for the checks that start from it.
# Usage: bash scripts/get-published.sh LockIN-Setup.exe|LockIN.deb|LockIN.apk
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f "downloads/$1" ] && exit 0
mkdir -p downloads
curl -fsSL --retry 3 -o "downloads/$1" "https://github.com/Dnggr/LockIN/releases/latest/download/$1"
