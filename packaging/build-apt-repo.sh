#!/usr/bin/env bash
# Build a signed apt repository (flat "stable/main" layout) from release .deb files, ready to host on GitHub Pages.
#   bash packaging/build-apt-repo.sh <debs-dir> <out-dir> <gpg-key-id>
# Needs: dpkg-dev (dpkg-scanpackages), gzip, gpg, sha256sum. The signing key must already be in the gpg keyring
# (GNUPGHOME). If it has a passphrase, put it in GPG_PASSPHRASE. APT_UNSIGNED=1 skips signing (tests only).
set -euo pipefail
SRC="$1"; OUT="$2"; KEY="${3:-}"
SUITE=stable; COMP=main
command -v dpkg-scanpackages >/dev/null || { echo "dpkg-dev is required (sudo apt-get install dpkg-dev)"; exit 1; }
[ -n "$KEY" ] || [ "${APT_UNSIGNED:-}" = 1 ] || { echo "a gpg key id is required (or APT_UNSIGNED=1 for tests)"; exit 1; }
rm -rf "$OUT"; mkdir -p "$OUT/pool/$COMP/p/postern"
n=0; for f in "$SRC"/Postern-*-linux-*.deb "$SRC"/postern-lite_*.deb; do [ -f "$f" ] || continue
  dpkg-deb -I "$f" >/dev/null && dpkg-deb --fsys-tarfile "$f" | tar -t >/dev/null   # never publish a damaged package
  cp "$f" "$OUT/pool/$COMP/p/postern/"; n=$((n+1)); done
[ "$n" -gt 0 ] || { echo "no .deb files found in $SRC"; exit 1; }
cd "$OUT"
ARCHES=""
for a in amd64 arm64; do
  d="dists/$SUITE/$COMP/binary-$a"; mkdir -p "$d"
  # scan the whole pool, keep this architecture's stanzas (our file names are not the <name>_<ver>_<arch>.deb form scanpackages filters on)
  dpkg-scanpackages -m pool 2>/dev/null | awk -v a="$a" 'BEGIN{RS=""; ORS="\n\n"} $0 ~ ("(^|\n)Architecture: " a "(\n|$)")' > "$d/Packages"
  [ -s "$d/Packages" ] || echo "note: no $a packages"
  gzip -9nk "$d/Packages"; ARCHES="$ARCHES $a"
done
R="dists/$SUITE/Release"
{
  echo "Origin: Postern"; echo "Label: Postern"; echo "Suite: $SUITE"; echo "Codename: $SUITE"
  echo "Date: $(LC_ALL=C date -u '+%a, %d %b %Y %H:%M:%S UTC')"
  echo "Architectures:$ARCHES"; echo "Components: $COMP"; echo "Description: Postern API tester (desktop app)"
  echo "SHA256:"
  (cd "dists/$SUITE" && find "$COMP" -type f | LC_ALL=C sort | while read -r p; do printf ' %s %16d %s\n' "$(sha256sum "$p" | cut -d' ' -f1)" "$(stat -c %s "$p")" "$p"; done)
} > "$R"
if [ -n "$KEY" ]; then
  G=(gpg --batch --yes --pinentry-mode loopback --local-user "$KEY"); [ -n "${GPG_PASSPHRASE:-}" ] && G+=(--passphrase "$GPG_PASSPHRASE")
  "${G[@]}" --clearsign -o "dists/$SUITE/InRelease" "$R"
  "${G[@]}" -abs -o "dists/$SUITE/Release.gpg" "$R"
  gpg --batch --export "$KEY" > postern.gpg; gpg --batch --armor --export "$KEY" > postern.asc
fi
cat > index.html <<'H'
<!doctype html><meta charset="utf-8"><title>Postern apt repository</title>
<h1>Postern apt repository</h1>
<pre>curl -fsSL https://infrahomeserver-max.github.io/postern/postern.gpg | sudo tee /usr/share/keyrings/postern.gpg &gt;/dev/null
echo "deb [signed-by=/usr/share/keyrings/postern.gpg] https://infrahomeserver-max.github.io/postern stable main" | sudo tee /etc/apt/sources.list.d/postern.list
sudo apt update &amp;&amp; sudo apt install postern</pre>
H
touch .nojekyll
echo "apt repository built in $OUT ($n package files)"
