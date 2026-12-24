#!/usr/bin/env bash
# Zero network (S1-12, RNF-16): the packaged app opens an APK and shows code without any network,
# and the engine runs on the bundled JRE. Headless; runs as an unprivileged user.
#
# unshare -rn gives the app a network namespace of its own. Inside it, loopback is up and a dummy
# interface takes the IPv4 and IPv6 default routes, so that any attempt to reach the outside
# leaves a packet, which nftables counts and drops. Local TCP or UDP traffic other than the
# DevTools port this check drives the app through (DNS to a local resolver, say) is counted too.
# The counters cover the app from launch until FORJA_OFFLINE_IDLE seconds (30 by default) after
# the code shows, idle, so that deferred work is watched too. The check fails if one is not zero.
#
# It also checks the sandbox (RNF-17): every renderer runs in a user namespace of its own, no
# process of the app has --no-sandbox, and the app refuses to start when given it.
#
# Usage: offline-check.sh <Forja.AppImage | app folder> <file.apk> <class id> <out dir>
# The folder is the installed app (/opt/Forja, from the .deb): it has no AppRun.
# Needs: unshare (util-linux), ip (iproute2), nft (nftables), Node.js 22+ as `node` or $NODE.
set -euo pipefail

port=9222
idle=${FORJA_OFFLINE_IDLE:-30}
here=$(dirname "$(realpath "$0")")

if [[ ${FORJA_OFFLINE_INSIDE:-} != 1 ]]; then
  packaged=$(realpath "$1") apk=$(realpath "$2") class=$3 out=$(realpath -m "$4")
  mkdir -p "$out"
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  if [[ -d $packaged ]]; then
    root=$packaged
  else
    # Extracted, the AppImage needs no FUSE.
    (cd "$work" && "$packaged" --appimage-extract > /dev/null)
    root=$work/squashfs-root
  fi
  FORJA_OFFLINE_INSIDE=1 FORJA_OFFLINE_IDLE=$idle FORJA_UID=$(id -u) FORJA_GID=$(id -g) \
    unshare --map-root-user --net \
    "$0" "$root" "$apk" "$class" "$out"
  exit
fi

# --- Inside the namespace -------------------------------------------------------------------
root=$1 apk=$2 class=$3 out=$4
launcher=$root/AppRun
[[ -e $launcher ]] || launcher=$root/forja
# shellcheck source=guard.sh
. "$here/guard.sh"
guard_up "$port"

# The app runs as the user, not as this namespace's root (Electron refuses root, and keeps its
# sandbox): a nested user namespace maps the user back, in the same network namespace.
# Files of this namespace's root are the user's: the nested namespace shows them as theirs.
as_user() {
  local home
  home=$(mktemp -d)
  unshare --user --map-user="$FORJA_UID" --map-group="$FORJA_GID" \
    env HOME="$home" XDG_CONFIG_HOME="$home/.config" "$@"
}
as_user "$launcher" --ozone-platform=headless --remote-debugging-port=$port "$apk" \
  > "$out/app.log" 2>&1 &
app=$!

status=0
"${NODE:-node}" "$here/drive.mjs" "$port" "$class" "$out" || status=1
sleep "$idle"

# The sandbox: Chromium's renderers each in a user namespace of their own, none of the app's
# processes started with --no-sandbox.
browser_ns='' renderers=0 confined=0 unsandboxed=0 renderer_ns=()
for proc in /proc/[0-9]*; do
  [[ $(readlink "$proc/exe" 2> /dev/null) == "$root/forja" ]] || continue
  args=$(tr '\0' ' ' < "$proc/cmdline" 2> /dev/null) || continue
  [[ $args == *--no-sandbox* ]] && unsandboxed=$((unsandboxed + 1))
  if [[ $args != *--type=* ]]; then
    browser_ns=$(readlink "$proc/ns/user")
  elif [[ $args == *--type=renderer* ]]; then
    renderers=$((renderers + 1))
    renderer_ns+=("$(readlink "$proc/ns/user")")
  fi
done
for ns in "${renderer_ns[@]}"; do
  [[ -n $browser_ns && $ns != "$browser_ns" ]] && confined=$((confined + 1))
done
if ((renderers > 0 && confined == renderers && unsandboxed == 0)); then
  echo "PASS  the renderers run sandboxed  ($renderers, each in its own user namespace)"
else
  echo "FAIL  the renderers do not all run sandboxed  ($confined of $renderers confined;" \
    "$unsandboxed processes with --no-sandbox)"
  status=1
fi

# The engine's JVM: the one bundled in the package, not one from the system.
engine=none
for proc in /proc/[0-9]*; do
  if tr '\0' ' ' < "$proc/cmdline" 2> /dev/null | grep -q 'forja.server.Main'; then
    engine=$(readlink "$proc/exe" || echo unreadable)
  fi
done
if [[ $engine == "$root/resources/engine/jre/bin/java" ]]; then
  echo "PASS  the engine runs on the bundled JRE"
else
  echo "FAIL  the engine runs on $engine, not on the bundled JRE"
  status=1
fi

# $app is only the shell that launched it: the app itself is found by its executable. It closes its
# engine as it quits.
for proc in /proc/[0-9]*; do
  [[ $(readlink "$proc/exe" 2> /dev/null) == "$root/forja" ]] || continue
  [[ $(tr '\0' ' ' < "$proc/cmdline" 2> /dev/null) == *--type=* ]] && continue
  kill "${proc#/proc/}" 2> /dev/null || true
done
wait "$app" 2> /dev/null || true

# Given --no-sandbox (as the AppImage's launcher adds it where user namespaces are restricted),
# the app refuses to start, and says why.
refused=0
as_user timeout 30 "$launcher" --ozone-platform=headless --no-sandbox \
  > "$out/no-sandbox.log" 2>&1 || refused=$?
if ((refused != 0 && refused != 124)) && grep -q 'needs the Chromium sandbox' "$out/no-sandbox.log"; then
  echo "PASS  given --no-sandbox, the app refuses to start  (exit $refused)"
else
  echo "FAIL  given --no-sandbox, the app did not refuse to start  (exit $refused; see no-sandbox.log)"
  status=1
fi

guard_report "$out/counters.txt"
outside=$guard_outside local_=$guard_local
if [[ $outside == 0 && $local_ == 0 ]]; then
  echo "PASS  no connection attempted: 0 packets out, 0 local besides DevTools  (launch to ${idle} s idle)"
else
  echo "FAIL  connections attempted: $outside packets out, $local_ local (see counters.txt)"
  status=1
fi
exit $status
