#!/usr/bin/env bash
# The end-to-end tests without network (S1-11, RNF-16): the whole suite inside a network
# namespace of its own, with the guard of the release check (release/guard.sh). Only the two
# loopback ports Playwright drives the app through (DevTools and Node's inspector) may carry a
# packet; any other, local or out, fails the run and is listed with its destination.
# Playwright and the app run as the user, not as root.
#
# Usage: e2e-offline.sh [arguments for `playwright test`], after the build (see app/README.md).
# Needs: unshare (util-linux), ip (iproute2), nft (nftables).
set -euo pipefail

devtools=9222 inspector=9229
here=$(dirname "$(realpath "$0")")
app=$(dirname "$here")

if [[ ${FORJA_E2E_INSIDE:-} != 1 ]]; then
  FORJA_E2E_INSIDE=1 FORJA_UID=$(id -u) FORJA_GID=$(id -g) \
    exec unshare --map-root-user --net "$(realpath "$0")" "$@"
fi

# shellcheck source=release/guard.sh
. "$here/release/guard.sh"
guard_up "$devtools" "$inspector"

cd "$app"
mkdir -p e2e/out
status=0
FORJA_E2E_PORTS=$devtools,$inspector \
  unshare --user --map-user="$FORJA_UID" --map-group="$FORJA_GID" \
  node_modules/.bin/playwright test -c e2e/playwright.config.ts "$@" || status=$?

guard_report e2e/out/network.txt
if [[ $guard_outside == 0 && $guard_local == 0 ]]; then
  echo "PASS  no connection attempted: 0 packets out, 0 local besides Playwright's two ports"
else
  echo "FAIL  connections attempted: $guard_outside packets out, $guard_local local, to:"
  # Address . protocol . port of each attempt.
  grep -oE '[0-9a-f:.]+ \. (tcp|udp) \. [0-9]+' e2e/out/network.txt | sed 's/^/        /' || true
  status=1
fi
exit $status
