#!/usr/bin/env bash
# Forja shows its window in a native Wayland session without a graphics card, as in many virtual
# machines (#242): there a window that starts hidden is never told to draw. A sway with no screen
# and no XWayland, run as an unprivileged user.
#
# Usage: wayland-window.sh <app executable> <out dir>
set -euo pipefail
app=$1 out=$2

XDG_RUNTIME_DIR=$(mktemp -d)
export XDG_RUNTIME_DIR
export WLR_BACKENDS=headless WLR_RENDERER=pixman WLR_LIBINPUT_NO_DEVICES=1
unset DISPLAY WAYLAND_DISPLAY
cat > "$XDG_RUNTIME_DIR/config" <<EOF
xwayland disable
output HEADLESS-1 mode 1280x800
exec env XDG_SESSION_TYPE=wayland "$app" > "$out/wayland-app.log" 2>&1
EOF
sway -c "$XDG_RUNTIME_DIR/config" > "$out/sway.log" 2>&1 &
sway=$!
trap 'kill "$sway" 2> /dev/null || true; wait "$sway" 2> /dev/null || true' EXIT

for _ in $(seq 60); do
  SWAYSOCK=$(find "$XDG_RUNTIME_DIR" -maxdepth 1 -name 'sway-ipc.*' | head -n 1)
  export SWAYSOCK
  # Only the window of an application has a "pid".
  if [[ -n $SWAYSOCK ]] && swaymsg -t get_tree 2> /dev/null | grep '"pid": [0-9]' > /dev/null; then
    echo "PASS  the window shows in Wayland without a graphics card"
    exit 0
  fi
  sleep 0.5
done
echo "FAIL  no window in Wayland without a graphics card"
tail -n 20 "$out/wayland-app.log" "$out/sway.log" 2> /dev/null || true
exit 1
