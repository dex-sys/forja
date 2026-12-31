#!/usr/bin/env bash
# The .deb on a clean Debian 13 without Java (S3-09). Runs as root inside debian:13, in a
# container of its own: apt installs the package first and with nothing but what it depends on,
# so a library missing from Depends (scripts/deb-control.mjs) fails here. Then the offline check
# on the installed app, the desktop files, and the removal.
#
# Usage, from the repository root:
#   docker run --rm --shm-size=1g --security-opt seccomp=unconfined \
#     -v "$PWD:/repo:ro" -v "<dir with the .deb and the APK>:/in:ro" -v "<out dir>:/out" \
#     -v "<Node.js 22+ folder>:/node:ro" debian:13 \
#     /repo/app/scripts/release/verify-deb-in-debian.sh /in/forja.deb /in/app.apk <class id> /out
# The seccomp profile, and on Ubuntu hosts the sysctl, as for verify-in-debian.sh.
set -euo pipefail
here=$(dirname "$(realpath "$0")")
deb=$(realpath "$1") apk=$2 class=$3 out=$4

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends "$deb" > /dev/null
echo "PASS  apt installs the package with its Depends alone"

# Only the tools of the check.
apt-get install -y -qq --no-install-recommends iproute2 nftables > /dev/null
if command -v java > /dev/null || [[ -e /usr/lib/jvm ]]; then
  echo "FAIL  there is a Java on this system: $(command -v java || echo /usr/lib/jvm)"
  exit 1
fi
echo "PASS  Debian $(cat /etc/debian_version), without Java"

useradd --create-home tester
mkdir -p "$out"
chown tester "$out"
runuser -u tester -- env PATH="/node/bin:$PATH" "$here/offline-check.sh" /opt/Forja "$apk" "$class" "$out"

dpkg -L forja > "$out/dpkg-L.txt"
dpkg --verify forja
if [[ $(readlink -f /usr/bin/forja) != /opt/Forja/forja ]]; then
  echo "FAIL  /usr/bin/forja does not lead to the app"
  exit 1
fi
special=$(find /opt/Forja -perm /6000)
if [[ -n $special ]]; then
  echo "FAIL  SUID or SGID files: $special"
  exit 1
fi
echo "PASS  /usr/bin/forja, the files of the package, none SUID"

apt-get install -y -qq --no-install-recommends desktop-file-utils appstream apparmor > /dev/null
desktop-file-validate /usr/share/applications/forja.desktop
appstreamcli validate --no-net /usr/share/metainfo/io.github.dex_sys.forja.metainfo.xml
echo "PASS  the menu entry and the AppStream metadata are valid"

apt-get install -y -qq --no-install-recommends sway > /dev/null
runuser -u tester -- "$here/wayland-window.sh" /opt/Forja/forja "$out"

# AppArmor 4 has just arrived, after Forja: the package's trigger puts the profile in /etc, as when
# the system is upgraded. Loading it takes a privilege this container does not have, and that must
# not fail the installation.
profile=/etc/apparmor.d/io.github.dex-sys.forja
if [[ ! -e $profile ]]; then
  echo "FAIL  no AppArmor profile once there is AppArmor 4"
  exit 1
fi
apparmor_parser -Q --skip-kernel-load --skip-cache "$profile"
echo "PASS  the AppArmor profile arrives with AppArmor 4, which accepts it"

# One the user wrote for the AppImage, by the obvious name.
echo "# the user's" > /etc/apparmor.d/forja
apt-get install -y -qq --reinstall "$deb" > /dev/null

apt-get remove -y -qq forja > /dev/null
left=$(find /opt/Forja /usr/bin/forja /usr/share/applications/forja.desktop /usr/share/forja \
  /usr/share/icons/hicolor/512x512/apps/forja.png /usr/share/icons/hicolor/scalable/apps/forja.svg \
  /usr/share/metainfo/io.github.dex_sys.forja.metainfo.xml "$profile" 2> /dev/null || true)
if [[ -n $left ]]; then
  echo "FAIL  left after apt-get remove: $left"
  exit 1
fi
if [[ $(cat /etc/apparmor.d/forja) != "# the user's" ]]; then
  echo "FAIL  the user's AppArmor profile was changed"
  exit 1
fi
echo "PASS  apt-get remove leaves nothing of Forja, and what the user wrote"
