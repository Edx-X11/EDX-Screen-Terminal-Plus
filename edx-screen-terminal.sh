#!/bin/sh
# E_DX SCREEN TERMINAL PLUS - Linux, OpenBSD, FreeBSD and macOS launcher.
#   ./edx-screen-terminal.sh                 (asks for the server folder, or run it inside one)
#   ./edx-screen-terminal.sh /srv/minecraft  (that server)
HERE=$(cd "$(dirname "$0")" && pwd)
if [ -x "$HERE/node/bin/node" ]; then NODE="$HERE/node/bin/node"; else NODE=$(command -v node || true); fi
if [ -z "$NODE" ]; then
  echo "Node.js wasn't found. Install it first:"
  echo "  Debian/Ubuntu: sudo apt install nodejs     Arch: sudo pacman -S nodejs"
  echo "  Fedora: sudo dnf install nodejs            OpenBSD: doas pkg_add node"
  exit 1
fi
exec "$NODE" "$HERE/bin/edx-terminal.js" "$@"
