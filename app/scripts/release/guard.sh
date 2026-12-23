# The guard of the checks without network (S1-12, S1-11), sourced by them inside
# `unshare --map-root-user --net`. Loopback is up and a dummy interface takes the IPv4 and IPv6
# default routes, so that any attempt to reach the outside leaves a packet, which nftables counts
# and drops. Local TCP or UDP traffic is counted too, except on the ports the check itself uses.

# guard_up <port>...
guard_up() {
  local ports
  ports=$(IFS=,; echo "$*")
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
    oifname "lo" tcp dport { $ports } accept
    oifname "lo" tcp sport { $ports } accept
    meta l4proto { tcp, udp } update @seen4 { ip daddr . meta l4proto . th dport }
    meta l4proto { tcp, udp } update @seen6 { ip6 daddr . meta l4proto . th dport }
    oifname "lo" meta l4proto { tcp, udp } counter name local drop
    meta l4proto { tcp, udp } counter name outside drop
  }
}
NFT
}

# guard_report <file>: writes the counters and destinations to <file>, and leaves the packets
# counted in $guard_outside and $guard_local.
guard_report() {
  local counts
  counts=$(nft list counters table inet guard)
  { echo "$counts"; nft list set inet guard seen4; nft list set inet guard seen6; } > "$1"
  guard_outside=$(awk '$1 == "counter" && $2 == "outside" { getline; print $2 }' <<< "$counts")
  guard_local=$(awk '$1 == "counter" && $2 == "local" { getline; print $2 }' <<< "$counts")
}
