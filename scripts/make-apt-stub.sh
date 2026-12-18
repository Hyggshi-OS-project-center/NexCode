#!/usr/bin/env bash
# make-apt-stub.sh — build a tiny "launcher" .deb for the central APT repo.
#
# The real NexCode .deb is ~100 MiB, over GitHub's 100 MiB push limit, so it
# cannot live in apt-repo's gh-pages. Instead apt-repo stores this stub with the
# SAME package name and version. `apt install nexcode-ide` installs the stub, and
# its postinst downloads the real .deb from the GitHub Release, checks it against
# the release's SHA256SUMS.txt, and unpacks it.
#
# Usage: make-apt-stub.sh REAL.deb OUT_DIR RELEASE_BASE_URL
#   RELEASE_BASE_URL e.g. https://github.com/OWNER/REPO/releases/download/v4.1.0
set -euo pipefail

REAL=${1:?real .deb}
OUT=${2:?output dir}
BASE=${3:?release base url}

PKG=$(dpkg-deb -f "$REAL" Package)
VER=$(dpkg-deb -f "$REAL" Version)
ARCH=$(dpkg-deb -f "$REAL" Architecture)
MAINT=$(dpkg-deb -f "$REAL" Maintainer || true)
DEPS=$(dpkg-deb -f "$REAL" Depends || true)
# GitHub turns spaces in asset names into dots.
ORIG=$(basename "$REAL")
ASSET=${ORIG// /.}

W=$(mktemp -d)
trap 'rm -rf "$W"' EXIT
mkdir -p "$W/DEBIAN" "$W/usr/share/doc/$PKG"

{
  echo "Package: $PKG"
  echo "Version: $VER"
  echo "Architecture: $ARCH"
  echo "Maintainer: ${MAINT:-Hyggshi OS <noreply@example.invalid>}"
  echo "Section: devel"
  echo "Priority: optional"
  echo "Depends: ca-certificates, curl${DEPS:+, $DEPS}"
  echo "Description: NexCode IDE (downloads the application from GitHub Releases)"
  echo " This is a small launcher package. When installed it downloads the full"
  echo " application from the GitHub Release for this version, verifies its"
  echo " SHA-256 checksum, and unpacks it. Network access is required to install."
} > "$W/DEBIAN/control"

cat > "$W/usr/share/doc/$PKG/README.Debian" <<EOF
$PKG $VER is installed from:
  $BASE/$ASSET
EOF

# Bake values in with a quoted heredoc + sed so the script body stays literal.
cat > "$W/DEBIAN/postinst" <<'EOS'
#!/bin/sh
set -e
PKG='@PKG@'
BASE='@BASE@'
ASSET='@ASSET@'
ORIG='@ORIG@'
STATE=/var/lib/$PKG
[ "$1" = configure ] || exit 0

T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT

echo "$PKG: downloading $ASSET from GitHub Releases..."
curl -fsSL --retry 5 --retry-delay 3 --retry-all-errors -o "$T/app.deb" "$BASE/$ASSET" \
  || { echo "$PKG: download failed: $BASE/$ASSET" >&2; exit 1; }
curl -fsSL --retry 5 --retry-delay 3 --retry-all-errors -o "$T/SHA256SUMS.txt" "$BASE/SHA256SUMS.txt" \
  || { echo "$PKG: cannot download SHA256SUMS.txt, refusing to install unverified file" >&2; exit 1; }

# SHA256SUMS.txt lists the original file name (it may contain spaces).
WANT=$(awk -v a="$ASSET" -v o="$ORIG" '{h=$1; $1=""; sub(/^ +\*?/,""); if ($0==a || $0==o) {print h; exit}}' "$T/SHA256SUMS.txt")
[ -n "$WANT" ] || { echo "$PKG: $ASSET not listed in SHA256SUMS.txt" >&2; exit 1; }
GOT=$(sha256sum "$T/app.deb" | cut -d' ' -f1)
[ "$WANT" = "$GOT" ] || { echo "$PKG: checksum mismatch (want $WANT, got $GOT)" >&2; exit 1; }

# Remove files of a previous unpack before laying down the new ones.
mkdir -p "$STATE"
if [ -f "$STATE/files.list" ]; then
  while IFS= read -r f; do [ -f "$f" ] || [ -L "$f" ] && rm -f -- "$f"; done < "$STATE/files.list" || true
fi
dpkg-deb -c "$T/app.deb" | awk '{ $1=$2=$3=$4=$5=""; sub(/^ +/,""); print }' \
  | sed -e 's#^\./#/#' -e 's# -> .*##' | grep -v '/$' > "$STATE/files.list.new" || true
dpkg-deb -x "$T/app.deb" /
mv "$STATE/files.list.new" "$STATE/files.list"

# Run the upstream package's own postinst (symlinks, sandbox perms, desktop db).
mkdir -p "$T/ctl"
dpkg-deb -e "$T/app.deb" "$T/ctl"
if [ -x "$T/ctl/postinst" ]; then
  "$T/ctl/postinst" configure "$2" || echo "$PKG: upstream postinst returned non-zero" >&2
fi
exit 0
EOS

cat > "$W/DEBIAN/prerm" <<'EOS'
#!/bin/sh
set -e
PKG='@PKG@'
STATE=/var/lib/$PKG
case "$1" in
  remove|purge)
    if [ -f "$STATE/files.list" ]; then
      while IFS= read -r f; do
        { [ -f "$f" ] || [ -L "$f" ]; } && rm -f -- "$f"
      done < "$STATE/files.list"
      rm -f "$STATE/files.list"
      # drop now-empty app directories
      for d in /opt/*; do [ -d "$d" ] && rmdir "$d" 2>/dev/null || true; done
    fi
    ;;
esac
exit 0
EOS

for f in postinst prerm; do
  sed -i -e "s|@PKG@|$PKG|g" -e "s|@BASE@|$BASE|g" -e "s|@ASSET@|$ASSET|g" -e "s|@ORIG@|$ORIG|g" "$W/DEBIAN/$f"
  chmod 0755 "$W/DEBIAN/$f"
done

mkdir -p "$OUT"
# Same file name pattern the apt-repo expects (pkg_version_arch.deb)
dpkg-deb --root-owner-group -Zxz --build "$W" "$OUT/${PKG}_${VER}_${ARCH}.deb" >/dev/null
echo "$OUT/${PKG}_${VER}_${ARCH}.deb"
