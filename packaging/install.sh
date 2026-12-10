#!/usr/bin/env bash
# Install, upgrade or cleanly reinstall Postern on Debian/Ubuntu from a published release.
#   curl -fsSL https://github.com/infrahomeserver-max/postern/releases/latest/download/install.sh | bash
#   curl -fsSL https://github.com/infrahomeserver-max/postern/releases/latest/download/install.sh | bash -s -- --purge
#   Works on Debian/Ubuntu (.deb), other Linux (AppImage, no sudo) and macOS (.app). Windows: install.ps1.
#   bash install.sh [tag] [--purge]
#     tag      release to install (default: latest published)
#     --purge  also delete your Postern data (accounts, collections, mocks) for a first-run clean install
#     --apt    add the signed Postern apt repository and install from it, so `sudo apt update && sudo apt upgrade` keeps Postern current
# Downloads into a throw-away folder, verifies the SHA-256 checksum, removes any older Postern, installs, done.
set -euo pipefail
REPO="${POSTERN_REPO:-infrahomeserver-max/postern}"
TAG=""; PURGE=0; APT=0
for a in "$@"; do case "$a" in --purge|--fresh) PURGE=1 ;; --apt) APT=1 ;; -h|--help) sed -n '2,9p' "$0"; exit 0 ;; *) TAG="$a" ;; esac; done
command -v curl >/dev/null || { echo "curl is required (sudo apt install curl)"; exit 1; }
# ---- macOS and Linux without dpkg: install the app for this user, no sudo ----
if [ "$(uname -s)" = Darwin ] || ! command -v dpkg >/dev/null; then
  OS="$(uname -s)"; M="$(uname -m)"
  if [ -z "$TAG" ]; then TAG="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest" | sed 's#.*/##')"; fi
  case "$TAG" in v[0-9]*) ;; *) echo "No published release found. Check https://github.com/$REPO/releases"; exit 1 ;; esac
  VER="${TAG#v}"; U="https://github.com/$REPO/releases/download/$TAG"
  case "$M" in arm64|aarch64) A=arm64; AI=arm64 ;; x86_64|amd64) A=x64; AI=x86_64 ;; *) echo "Unsupported CPU: $M"; exit 1 ;; esac
  if [ "$OS" = Darwin ]; then F="Postern-$VER-macos-$A.dmg"; elif [ "$OS" = Linux ]; then F="Postern-$VER-linux-$AI.AppImage"; else echo "Unsupported system: $OS. On Windows use install.ps1."; exit 1; fi
  D="$(mktemp -d)"; trap 'rm -rf "$D"; [ -n "${MNT:-}" ] && hdiutil detach "$MNT" -quiet 2>/dev/null || true' EXIT; cd "$D"
  echo "==> Downloading Postern $TAG ($F)"
  curl -fsSLO "$U/SHA256SUMS"; curl -fL --retry 3 -# -o "$F" "$U/$F"
  echo "==> Verifying checksum"
  WANT="$(awk -v f="$F" '$2==f || $2=="*"f {print $1}' SHA256SUMS)"
  if command -v sha256sum >/dev/null; then GOT="$(sha256sum "$F" | awk '{print $1}')"; else GOT="$(shasum -a 256 "$F" | awk '{print $1}')"; fi
  [ -n "$WANT" ] && [ "$WANT" = "$GOT" ] || { echo "Checksum check FAILED for $F - not installing."; exit 1; }
  echo "    checksum matches"
  if [ "$OS" = Darwin ]; then
    echo "==> Installing into /Applications"
    pkill -x Postern 2>/dev/null || true
    [ "$PURGE" = 1 ] && rm -rf "$HOME/Library/Application Support/Postern"
    MNT="$(hdiutil attach "$F" -nobrowse -readonly | awk -F'\t' '/\/Volumes\//{print $NF}' | tail -1)"
    [ -d "$MNT/Postern.app" ] || { echo "Postern.app not found in the disk image"; exit 1; }
    DEST=/Applications; [ -w /Applications ] || { DEST="$HOME/Applications"; mkdir -p "$DEST"; }
    rm -rf "$DEST/Postern.app"; cp -R "$MNT/Postern.app" "$DEST/"
    xattr -dr com.apple.quarantine "$DEST/Postern.app" 2>/dev/null || true
    echo "Done. Postern $VER is in $DEST. Open it from Launchpad, or: open -a Postern"
  else
    echo "==> Installing for this user"
    pkill -x postern 2>/dev/null || true
    [ "$PURGE" = 1 ] && rm -rf "$HOME/.local/share/postern" "$HOME/.config/Postern" "$HOME/.config/postern"
    mkdir -p "$HOME/.local/opt/postern" "$HOME/.local/bin" "$HOME/.local/share/applications"
    cp "$F" "$HOME/.local/opt/postern/Postern.AppImage"; chmod +x "$HOME/.local/opt/postern/Postern.AppImage"
    ln -sf "$HOME/.local/opt/postern/Postern.AppImage" "$HOME/.local/bin/postern"
    printf '[Desktop Entry]\nType=Application\nName=Postern\nComment=Self-hosted API tester\nExec=%s --no-sandbox\nCategories=Development;\nTerminal=false\n' "$HOME/.local/opt/postern/Postern.AppImage" > "$HOME/.local/share/applications/postern.desktop"
    echo "Done. Postern $VER installed. Start it from your apps menu or run: postern"
    case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) echo "Note: add \$HOME/.local/bin to your PATH to use the 'postern' command." ;; esac
    command -v fusermount >/dev/null || echo "Note: AppImages need FUSE (Ubuntu: sudo apt install libfuse2)."
  fi
  exit 0
fi
SUDO=""; [ "$(id -u)" = 0 ] || { command -v sudo >/dev/null || { echo "Run as root or install sudo"; exit 1; }; SUDO="sudo"; }
ARCH="$(dpkg --print-architecture)"            # amd64 or arm64
case "$ARCH" in amd64|arm64) ;; *) echo "Unsupported CPU architecture: $ARCH"; exit 1 ;; esac
if [ "$APT" != 1 ]; then
if [ -z "$TAG" ]; then TAG="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest" | sed 's#.*/##')"; fi
case "$TAG" in v[0-9]*) ;; *) echo "No published release found. Check https://github.com/$REPO/releases or pass a tag: bash install.sh v0.0.3"; exit 1 ;; esac
fi
VER="${TAG#v}"; DEB="Postern-$VER-linux-$ARCH.deb"
D="$(mktemp -d)"; chmod 755 "$D"   # apt's sandbox user (_apt) must be able to read the package
trap 'rm -rf "$D"' EXIT; cd "$D"
# ---- pretty output: colours and a live progress bar only on a real terminal ----
if [ -t 2 ]; then B=$'\033[1m'; G=$'\033[32m'; C=$'\033[36m'; Y=$'\033[33m'; R=$'\033[31m'; Z=$'\033[0m'; TTY=1; else B=; G=; C=; Y=; R=; Z=; TTY=0; fi
step() { printf '%s==>%s %s%s%s\n' "$C" "$Z" "$B" "$*" "$Z" >&2; }
ok()   { printf '    %s✓%s %s\n' "$G" "$Z" "$*" >&2; }
human() { awk -v b="$1" 'BEGIN{ s=b+0; split("B KB MB GB",u," "); i=1; while (s>=1024 && i<4) { s/=1024; i++ } printf (i==1 ? "%d %s" : "%.1f %s"), s, u[i] }'; }
clock() { awk -v t="$1" 'BEGIN{ t=int(t); if (t<0) t=0; printf "%d:%02d", t/60, t%60 }'; }
# download <url> <file>:  ██████████░░░░░░░░░░  48%  24.6 MB / 51.2 MB  4.1 MB/s  ETA 0:06
# The bar fills the terminal width, moves in 1/8-cell steps, and the speed/ETA are smoothed.
case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in *UTF-8*|*utf8*|*UTF8*) FULL='█'; EMPTY='░'; PART=(' ' '▏' '▎' '▍' '▌' '▋' '▊' '▉');; *) FULL='#'; EMPTY='-'; PART=(' ' '#' '#' '#' '#' '#' '#' '#');; esac
rep() { local i out=''; for ((i=0;i<$2;i++)); do out+="$1"; done; printf '%s' "$out"; }
draw_bar() {  # draw_bar <percent-x100> <width>   (percent*100 so we get sub-cell precision)
  local p="$1" w="$2" units full rem
  units=$(( p * w * 8 / 10000 )); full=$(( units / 8 )); rem=$(( units % 8 ))
  [ "$full" -ge "$w" ] && { printf '%s' "$(rep "$FULL" "$w")"; return; }
  printf '%s%s%s' "$(rep "$FULL" "$full")" "$([ "$rem" -gt 0 ] && printf '%s' "${PART[$rem]}" || printf '%s' "$EMPTY")" "$(rep "$EMPTY" $((w-full-1)))"
}
download() {
  local url="$1" out="$2" total=0 pid start now size pct p100 spd=0 inst eta cols width n=0 spin='|/-\' lim=() last_s=0 last_t
  [ -n "${POSTERN_LIMIT_RATE:-}" ] && lim=(--limit-rate "$POSTERN_LIMIT_RATE")
  total="$(curl -fsSLI "$url" 2>/dev/null | tr -d '\r' | awk 'tolower($1)=="content-length:"{v=$2} END{print v+0}')"
  if [ "$TTY" != 1 ]; then curl -fL --retry 3 -sS "${lim[@]}" -o "$out" "$url"; ok "downloaded $(human "$(stat -c %s "$out")")"; return; fi
  start=$(date +%s.%N); last_t=$start
  curl -fL --retry 3 -sS "${lim[@]}" -o "$out" "$url" & pid=$!
  trap 'kill $pid 2>/dev/null; printf "\033[?25h\n" >&2; exit 130' INT TERM
  printf '\033[?25l' >&2   # hide the cursor while the bar is live
  while kill -0 "$pid" 2>/dev/null; do
    size=$(stat -c %s "$out" 2>/dev/null || echo 0); now=$(date +%s.%N); n=$((n+1))
    # smoothed speed: blend the last tick's rate into a running average
    inst=$(awk -v s="$size" -v ls="$last_s" -v a="$last_t" -v b="$now" 'BEGIN{ d=b-a; printf "%d", (d>0 ? (s-ls)/d : 0) }')
    spd=$(awk -v o="$spd" -v i="$inst" 'BEGIN{ printf "%d", (o==0 ? i : o*0.85 + i*0.15) }'); last_s=$size; last_t=$now
    cols=$(tput cols 2>/dev/null || echo 80)
    if [ "$total" -gt 0 ]; then
      # 4 indent + [ ] + "100%  999.9 MB / 999.9 MB  999.9 MB/s  ETA 99:59" ~ 56 columns of text
      width=$(( cols - 60 )); [ "$width" -lt 16 ] && width=16; [ "$width" -gt 60 ] && width=60
      p100=$(( size * 10000 / total )); [ "$p100" -gt 10000 ] && p100=10000; pct=$(( p100 / 100 ))
      eta="--:--"; [ "$spd" -gt 0 ] && eta="$(clock "$(awk -v t="$total" -v s="$size" -v v="$spd" 'BEGIN{ printf "%d", (t-s)/v }')")"
      printf '\r    %s%s%s %3d%%  %s / %s  %s/s  ETA %s\033[K' "$G" "$(draw_bar "$p100" "$width")" "$Z" "$pct" "$(human "$size")" "$(human "$total")" "$(human "$spd")" "$eta" >&2
    else
      printf '\r    %s %s downloaded  %s/s\033[K' "${spin:$((n%4)):1}" "$(human "$size")" "$(human "$spd")" >&2
    fi
    sleep 0.1
  done
  printf '\033[?25h' >&2
  wait "$pid" || { printf '\n' >&2; echo "${R}Download failed.${Z} Check your connection and try again." >&2; exit 1; }
  trap - INT TERM
  size=$(stat -c %s "$out"); now=$(date +%s.%N)
  printf '\r    %s%s%s 100%%  %s in %ss  (%s/s)\033[K\n' "$G" "$(rep "$FULL" "${width:-30}")" "$Z" "$(human "$size")" "$(awk -v a="$start" -v b="$now" 'BEGIN{printf "%.1f", b-a}')" "$(human "$(awk -v s="$size" -v a="$start" -v b="$now" 'BEGIN{ d=b-a; printf "%d", (d>0 ? s/d : s) }')")" >&2
}

if [ "$APT" = 1 ]; then   # install from the signed apt repository (published on GitHub Pages by each release)
  APT_URL="https://${REPO%%/*}.github.io/${REPO##*/}"
  printf '%s==>%s %sAdding the Postern apt repository%s\n' "$C" "$Z" "$B" "$Z" >&2
  curl -fsSL "$APT_URL/postern.gpg" | $SUDO tee /usr/share/keyrings/postern.gpg >/dev/null || { echo "${R}Could not fetch the repository key from $APT_URL.${Z} The repository may not be enabled yet; use the plain installer (without --apt)."; exit 1; }
  echo "deb [signed-by=/usr/share/keyrings/postern.gpg] $APT_URL stable main" | $SUDO tee /etc/apt/sources.list.d/postern.list >/dev/null
  $SUDO apt-get update -o Dir::Etc::sourcelist=/etc/apt/sources.list.d/postern.list -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=0 >/dev/null
  if [ "$PURGE" = 1 ]; then pkill -x postern 2>/dev/null || true; $SUDO apt-get remove -y postern postern-lite >/dev/null 2>&1 || true; echo "    ${Y}--purge:${Z} deleting your Postern data" >&2; rm -rf "$HOME/.local/share/postern" "$HOME/.config/Postern" "$HOME/.config/postern"; fi
  printf '%s==>%s %sInstalling%s\n' "$C" "$Z" "$B" "$Z" >&2
  $SUDO apt-get install -y postern
  echo "    ${G}✓${Z} Installed $(dpkg-query -W -f='${Package} ${Version}' postern). Future updates: sudo apt update && sudo apt upgrade" >&2
  exit 0
fi
step "Downloading Postern $TAG ($ARCH)"
curl -fsSLO "https://github.com/$REPO/releases/download/$TAG/SHA256SUMS"
download "https://github.com/$REPO/releases/download/$TAG/$DEB" "$DEB"
step "Verifying checksum"
sha256sum -c SHA256SUMS --ignore-missing 2>&1 | grep -F "$DEB" | grep -q ': OK' || { echo "${R}Checksum check FAILED for $DEB - not installing.${Z}"; exit 1; }
ok "checksum matches"
dpkg-deb --fsys-tarfile "$DEB" | tar -t >/dev/null || { echo "${R}$DEB is corrupt - not installing.${Z}"; exit 1; }
ok "package is intact"
step "Removing any older Postern (your data is kept unless --purge)"
pkill -x postern 2>/dev/null || true
$SUDO apt-get remove -y postern postern-lite >/dev/null 2>&1 || true
if [ "$PURGE" = 1 ]; then echo "    ${Y}--purge:${Z} deleting your Postern data" >&2; rm -rf "$HOME/.local/share/postern" "$HOME/.config/Postern" "$HOME/.config/postern"; fi
step "Installing"
$SUDO apt-get install -y "./$DEB"
ok "Installed $(dpkg-query -W -f='${Package} ${Version}' postern)"
echo "Start it from the app menu, or run:  postern"
