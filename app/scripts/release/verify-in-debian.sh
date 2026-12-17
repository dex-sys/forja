#!/usr/bin/env bash
# The AppImage on a clean Debian 13 without Java (S1-12). Runs as root inside debian:13: installs
# what any desktop has (the libraries Electron links to) plus the tools of the check, makes sure
# there is no Java at all, and runs offline-check.sh as an unprivileged user.
#
# Usage, from the repository root:
#   docker run --rm --shm-size=1g --security-opt seccomp=unconfined \
#     -v "$PWD:/repo:ro" -v "<dir with the AppImage and the APK>:/in:ro" -v "<out dir>:/out" \
#     -v "<Node.js 22+ folder>:/node:ro" debian:13 \
#     /repo/app/scripts/release/verify-in-debian.sh /in/Forja.AppImage /in/app.apk <class id> /out
# Docker's default seccomp profile forbids the user namespaces that unshare and Chromium's
# sandbox need; on Ubuntu 24.04 hosts, kernel.apparmor_restrict_unprivileged_userns=0 too.
set -euo pipefail
here=$(dirname "$(realpath "$0")")
appimage=$1 apk=$2 class=$3 out=$4

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends \
  libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libcups2t64 libdbus-1-3 libdrm2 libgbm1 \
  libgtk-3-0t64 libnspr4 libnss3 libpango-1.0-0 libcairo2 libx11-6 libxcb1 libxcomposite1 \
  libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2 libexpat1 libstdc++6 \
  iproute2 nftables > /dev/null

if command -v java > /dev/null || [[ -e /usr/lib/jvm ]]; then
  echo "FAIL  there is a Java on this system: $(command -v java || echo /usr/lib/jvm)"
  exit 1
fi
echo "PASS  Debian $(cat /etc/debian_version), without Java"

useradd --create-home tester
mkdir -p "$out"
chown tester "$out"
runuser -u tester -- env PATH="/node/bin:$PATH" "$here/offline-check.sh" "$appimage" "$apk" "$class" "$out"
