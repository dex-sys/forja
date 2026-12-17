#!/usr/bin/env bash
# Zero network (S1-12, RNF-16): the packaged app opens an APK and shows code without any network,
# and the engine runs on the bundled JRE. Headless; runs as an unprivileged user.
#
# unshare -rn gives the app a network namespace of its own. Inside it, loopback is up and a dummy
# interface takes the IPv4 and IPv6 default routes, so that any attempt to reach the outside
# leaves a packet, which nftables counts and drops. Local TCP or UDP traffic other than the
# DevTools port this check drives the app through (DNS to a local resolver, say) is counted too.
# The check fails if a counter is not zero.
#
# Usage: offline-check.sh <Forja.AppImage> <file.apk> <class id> <out dir>
# Needs: unshare (util-linux), ip (iproute2), nft (nftables), Node.js 22+ as `node` or $NODE.
set -euo pipefail

port=9222
here=$(dirname "$(realpath "$0")")

if [[ ${FORJA_OFFLINE_INSIDE:-} != 1 ]]; then
  appimage=$(realpath "$1") apk=$(realpath "$2") class=$3 out=$(realpath -m "$4")
  mkdir -p "$out"
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  # Extracted, the AppImage needs no FUSE.
  (cd "$work" && "$appimage" --appimage-extract > /dev/null)
  FORJA_OFFLINE_INSIDE=1 FORJA_UID=$(id -u) FORJA_GID=$(id -g) unshare --map-root-user --net \
    "$0" "$work/squashfs-root" "$apk" "$class" "$out"
  exit
fi

# --- Inside the namespace -------------------------------------------------------------------
root=$1 apk=$2 class=$3 out=$4
ip link set lo up
ip link add guard0 type dummy
ip link set guard0 up
ip addr add 192.0.2.1/24 dev guard0
ip route add default via 192.0.2.2 dev guard0
ip -6 addr add 2001:db8::1/64 dev guard0 nodad
ip -6 route add default via 2001:db8::2 dev guard0
nft -f - <<NFT
table inet guard {
  counter outside {}
  counter local {}
  # Where each attempt went, for the report.
  set seen4 { type ipv4_addr . inet_proto . inet_service; flags dynamic; }
  set seen6 { type ipv6_addr . inet_proto . inet_service; flags dynamic; }
  chain output {
    type filter hook output priority 0; policy accept;
    oifname "lo" tcp dport $port accept
    oifname "lo" tcp sport $port accept
    meta l4proto { tcp, udp } update @seen4 { ip daddr . meta l4proto . th dport }
    meta l4proto { tcp, udp } update @seen6 { ip6 daddr . meta l4proto . th dport }
    oifname "lo" meta l4proto { tcp, udp } counter name local drop
    meta l4proto { tcp, udp } counter name outside drop
  }
}
NFT

# The app runs as the user, not as this namespace's root (Electron refuses root, and keeps its
# sandbox): a nested user namespace maps the user back, in the same network namespace.
# Files of this namespace's root are the user's: the nested namespace shows them as theirs.
home=$(mktemp -d)
unshare --user --map-user="$FORJA_UID" --map-group="$FORJA_GID" \
  env HOME="$home" XDG_CONFIG_HOME="$home/.config" "$root/AppRun" --ozone-platform=headless \
  --remote-debugging-port=$port "$apk" > "$out/app.log" 2>&1 &
app=$!

status=0
"${NODE:-node}" "$here/drive.mjs" "$port" "$class" "$out" || status=1

# The engine's JVM: the one bundled in the AppImage, not one from the system.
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

kill "$app" 2> /dev/null || true
wait "$app" 2> /dev/null || true

counts=$(nft list counters table inet guard)
{ echo "$counts"; nft list set inet guard seen4; nft list set inet guard seen6; } > "$out/counters.txt"
packets() { awk -v name="$1" '$1 == "counter" && $2 == name { getline; print $2 }' <<< "$counts"; }
outside=$(packets outside) local_=$(packets local)
if [[ $outside == 0 && $local_ == 0 ]]; then
  echo "PASS  no connection attempted: 0 packets out, 0 local besides DevTools"
else
  echo "FAIL  connections attempted: $outside packets out, $local_ local (see counters.txt)"
  status=1
fi
exit $status
