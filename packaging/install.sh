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
# The output uses the timestamped-log style of docs/CLI_STYLE.md (colours and a live line only on a terminal).
set -euo pipefail
REPO="${POSTERN_REPO:-infrahomeserver-max/postern}"
TAG=""; PURGE=0; APT=0
for a in "$@"; do case "$a" in --purge|--fresh) PURGE=1 ;; --apt) APT=1 ;; -h|--help) sed -n '2,9p' "$0"; exit 0 ;; *) TAG="$a" ;; esac; done

# >>> scripts/ui.sh (identical to the file in the repo; tests/cli-style.test.mjs checks)
# Terminal output style for scripts (the "timestamped log"): one event per line, a clock time, a coloured symbol, the message, how long it took.
# Sourced by scripts/apply-update.sh and embedded verbatim in packaging/install.sh (tests/cli-style.test.mjs keeps the two identical). See docs/CLI_STYLE.md.
#
#   12:41:07  ●  Checking the clone                       a step starts
#   12:41:08  ✔  on main · clean · in sync with GitHub    1s      something finished, and how long it took
#             ━━━━━━━╸━━━━━━━━━━━━  35%  7/20 serde         a live progress line while a command runs
#   12:41:30  ✖  the build failed                          something went wrong (the last output lines follow)
#
# Colours and live lines only on a terminal (NO_COLOR=1 turns the colours off); in a pipe or a log it prints plain lines.
# A percentage is shown only when it is a real count. Otherwise a short piece moves along the line and the usual time is shown.
if [[ -t 1 ]]; then TTY=1; else TTY=0; fi
if (( TTY )) && [[ -z ${NO_COLOR:-} ]]; then
  C_B=$'\e[1m'; C_G=$'\e[92m'; C_C=$'\e[96m'; C_Y=$'\e[93m'; C_M=$'\e[95m'; C_R=$'\e[91m'; C_E=$'\e[90m'; C_0=$'\e[0m'
else C_B=""; C_G=""; C_C=""; C_Y=""; C_M=""; C_R=""; C_E=""; C_0=""; fi
COLS=$(tput cols 2>/dev/null || echo 80); [[ $COLS =~ ^[0-9]+$ ]] || COLS=80; (( COLS > 78 )) && COLS=78; (( COLS < 56 )) && COLS=56
GIT_COLOR=never; [[ -n $C_B ]] && GIT_COLOR=always   # for `git diff --stat --color="$GIT_COLOR"`: coloured +/- only when we are
IND="             "   # 13 columns: the time (8), two spaces, the symbol, two spaces. Everything under an event lines up with its message.
UI_T0=$SECONDS; UI_LOG=""
UI_NAME=${UI_NAME:-postern}   # set it before sourcing to keep this project's "usual time" files apart
TIMES_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/$UI_NAME-scripts"; mkdir -p "$TIMES_DIR" 2>/dev/null || true

ui_dur() { local s=$1; if (( s >= 3600 )); then printf '%dh %02dm' $(( s / 3600 )) $(( s % 3600 / 60 )); elif (( s >= 60 )); then printf '%dm %02ds' $(( s / 60 )) $(( s % 60 )); else printf '%ds' "$s"; fi; }
ui_rule() { local i; printf '%s' "$C_E"; for (( i = 0; i < COLS; i++ )); do printf '─'; done; printf '%s\n' "$C_0"; }
ui_bar() { # ui_bar PERCENT [WIDTH]: a thin line, the finished part bright with a small head
  local p=$1 w=${2:-20} f i a="" b=""; (( p > 100 )) && p=100; f=$(( p * w / 100 ))
  for (( i = 0; i < f; i++ )); do a+="━"; done; if (( f < w )); then a+="╸"; i=$(( f + 1 )); fi; for (( ; i < w; i++ )); do b+="━"; done
  printf '%s%s%s%s%s%s' "$C_C" "$a" "$C_0" "$C_E" "$b" "$C_0"
}
ui_marquee() { # ui_marquee TICK [WIDTH]: a short bright piece moving along the line, for work whose size is not known
  local t=$1 w=${2:-20} k=4 i pre="" blk="" post="" pos; pos=$(( t % (2 * (w - k)) )); (( pos > w - k )) && pos=$(( 2 * (w - k) - pos ))
  for (( i = 0; i < w; i++ )); do if (( i < pos )); then pre+="━"; elif (( i < pos + k )); then blk+="━"; else post+="━"; fi; done
  printf '%s%s%s%s%s%s%s%s%s' "$C_E" "$pre" "$C_0" "$C_C" "$blk" "$C_0" "$C_E" "$post" "$C_0"
}

# ui_ev SYMBOL COLOUR MESSAGE [DURATION]: the one line every event is printed with
ui_ev() { printf '%s%s%s  %s%s%s  %s' "$C_E" "$(date +%H:%M:%S)" "$C_0" "$2" "$1" "$C_0" "$3"; [[ -n ${4:-} ]] && printf '   %s%s%s' "$C_E" "$4" "$C_0"; printf '\n'; }
ui_head() { # ui_head "Title" "what it does"
  printf '\n%s%s%s' "$C_B" "$1" "$C_0"; [[ -n ${2:-} ]] && printf '  %s·  %s%s' "$C_E" "$2" "$C_0"; printf '\n'; ui_rule
}
ui_total() { :; }
ui_step() { ui_ev "●" "$C_C" "$C_B$1$C_0"; }
ui_ok() { ui_ev "✔" "$C_G" "$*"; }
ui_info() { ui_ev "·" "$C_E" "$*"; }
ui_warn() { ui_ev "!" "$C_Y" "$*"; }
ui_line() { printf '%s%s\n' "$IND" "$*"; }
ui_done() { # the last event: a rule, what happened, how long it all took
  ui_rule; ui_ev "✔" "$C_G" "$C_G$C_B$*$C_0" "total $(ui_dur $(( SECONDS - UI_T0 )))"
}
say() { ui_info "$*"; }
die() { local m="$*"; ui_ev "✖" "$C_R" "$C_R${m//$'\n'/$'\n'$IND}$C_0" >&2; exit 1; }

# ui_live LABEL PERCENT DETAIL ELAPSED_SECONDS TICK: the progress line under an event. PERCENT empty: the size is not known.
ui_live() {
  local label=$1 p=$2 detail=$3 e=$4 t=${5:-0} room=$(( COLS - 13 - 20 - 6 - 9 ))
  (( room < 8 )) && room=8; detail=${detail:0:room}
  if (( TTY )); then
    if [[ -n $p ]]; then printf '\r\e[K%s%s %s%3d%%%s  %s%s%s  %s%s%s' "$IND" "$(ui_bar "$p")" "$C_B" "$p" "$C_0" "$C_E" "$detail" "$C_0" "$C_E" "$(ui_dur "$e")" "$C_0"
    else printf '\r\e[K%s%s       %s%s%s  %s%s%s' "$IND" "$(ui_marquee "$t")" "$C_E" "$detail" "$C_0" "$C_E" "$(ui_dur "$e")" "$C_0"; fi
  elif (( e % 60 < 2 )); then printf '%s%s: %s%s elapsed\n' "$IND" "$label" "${p:+$p% · }" "$(ui_dur "$e")"; fi
}
ui_live_end() { (( TTY )) && printf '\r\e[K'; return 0; }
# ui_wait SECONDS LABEL PERCENT DETAIL T0: sleep while redrawing every second so the clock and the line keep moving
ui_wait() { local i; for (( i = 0; i < $1; i++ )); do ui_live "$2" "$3" "$4" $(( SECONDS - $5 )) $(( SECONDS * 2 )); sleep 1; done; }
ui_finished() { ui_live_end; ui_ev "✔" "$C_G" "$1" "$(ui_dur "$2")"; }

# ui_run LABEL KEY ESTIMATE command...   runs a command under a live line. The output goes to $UI_LOG; a failure shows its last lines.
# cargo reports "n/total" units while it builds: that is the real percentage. With only one unit to build there is nothing to count,
# so the line moves and shows the usual time (the last time this KEY took, else ESTIMATE seconds).
ui_run() {
  local label=$1 key=$2 est=$3; shift 3
  local hist="$TIMES_DIR/$key" t0=$SECONDS rc=0 pid e p det m n tot name usual=""
  [[ -s $hist ]] && usual=$(cat "$hist" 2>/dev/null || true); [[ $usual =~ ^[0-9]+$ ]] || usual=$est
  UI_LOG=$(mktemp)
  CARGO_TERM_PROGRESS_WHEN=always CARGO_TERM_PROGRESS_WIDTH=100 CARGO_TERM_COLOR=never "$@" >"$UI_LOG" 2>&1 & pid=$!
  while kill -0 "$pid" 2>/dev/null; do
    e=$(( SECONDS - t0 )); p=""; det="usually $(ui_dur "$usual")"
    m=$(tail -c 700 "$UI_LOG" 2>/dev/null | tr '\r' '\n' | grep -oE '[0-9]+/[0-9]+: *[^ ]*' | tail -1 || true)
    if [[ -n $m ]]; then n=${m%%/*}; tot=${m#*/}; tot=${tot%%:*}; name=${m#*: }; name=${name# }
      if (( tot > 3 )); then p=$(( n * 100 / tot )); det="$n/$tot  ${name%%(*}"; fi; fi
    (( TTY )) && ui_live "$label" "$p" "$det" "$e" $(( SECONDS * 3 ))
    (( TTY )) && sleep 0.3 || sleep 1
  done
  wait "$pid" && rc=0 || rc=$?
  e=$(( SECONDS - t0 ))
  tr '\r' '\n' <"$UI_LOG" | grep -v '^ *Building \[' >"$UI_LOG.t" 2>/dev/null; mv -f "$UI_LOG.t" "$UI_LOG"
  if (( rc == 0 )); then echo "$e" >"$hist" 2>/dev/null || true; ui_finished "$label" "$e"
  else ui_live_end; ui_ev "✖" "$C_R" "$label  (failed after $(ui_dur "$e"))"; tail -n 25 "$UI_LOG" | sed "s/^/$IND$C_E/; s/\$/$C_0/"; fi
  return "$rc"
}

# ui_size BYTES: 1536 -> "1.5 KB"
ui_size() { awk -v b="${1:-0}" 'BEGIN { s = b + 0; split("B KB MB GB", u, " "); i = 1; while (s >= 1024 && i < 4) { s /= 1024; i++ } printf (i == 1 ? "%d %s" : "%.1f %s"), s, u[i] }'; }
# ui_download URL FILE LABEL: a download under a live line. The percentage is real (bytes received of the size the server reports); with no size it shows the moving piece.
# POSTERN_LIMIT_RATE (for example 200k) slows it down, for trying the display.
ui_download() {
  local url=$1 out=$2 label=$3 t0=$SECONDS total=0 pid size=0 p det e lim=() rc=0
  [[ -n ${POSTERN_LIMIT_RATE:-} ]] && lim=(--limit-rate "$POSTERN_LIMIT_RATE")
  total=$(curl -fsSLI "$url" 2>/dev/null | tr -d '\r' | awk 'tolower($1)=="content-length:" { v = $2 } END { print v + 0 }' || true); [[ $total =~ ^[0-9]+$ ]] || total=0
  curl -fL --retry 3 -sS ${lim[@]+"${lim[@]}"} -o "$out" "$url" & pid=$!
  while kill -0 "$pid" 2>/dev/null; do
    size=$({ wc -c <"$out"; } 2>/dev/null | tr -d ' ' || true); [[ $size =~ ^[0-9]+$ ]] || size=0; e=$(( SECONDS - t0 )); p=""; det=$(ui_size "$size")
    if (( total > 0 )); then p=$(( size * 100 / total )); (( p > 100 )) && p=100; det="$(ui_size "$size") / $(ui_size "$total")"; fi
    (( e > 0 && size > 0 )) && det+="  $(ui_size $(( size / e )))/s"
    (( TTY )) && ui_live "$label" "$p" "$det" "$e" $(( SECONDS * 3 ))
    (( TTY )) && sleep 0.3 || sleep 1
  done
  wait "$pid" || rc=$?; e=$(( SECONDS - t0 ))
  if (( rc != 0 )); then ui_live_end; die "The download failed. Check your connection and try again."; fi
  ui_finished "$label  $(ui_size "$(wc -c <"$out" | tr -d ' ')")" "$e"
}
# <<< scripts/ui.sh

command -v curl >/dev/null || { UI_NAME=postern; die "curl is required (sudo apt install curl)"; }
latest_tag() { curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest" | sed 's#.*/##'; }
need_tag() { case "$TAG" in v[0-9]*) ;; *) die "No published release found. Check https://github.com/$REPO/releases or pass a tag: bash install.sh v0.2.0" ;; esac; }
sha_of() { if command -v sha256sum >/dev/null; then sha256sum "$1" | awk '{print $1}'; else shasum -a 256 "$1" | awk '{print $1}'; fi; }
wipe_data() { ui_warn "--purge: deleting your Postern data"; rm -rf "$HOME/.local/share/postern" "$HOME/.config/Postern" "$HOME/.config/postern"; }

# ---- macOS and Linux without dpkg: install the app for this user, no sudo ----
if [ "$(uname -s)" = Darwin ] || ! command -v dpkg >/dev/null; then
  OS="$(uname -s)"; M="$(uname -m)"
  ui_head "Postern installer" "$OS $M"
  ui_step "Finding the release"
  if [ -z "$TAG" ]; then TAG="$(latest_tag)"; fi
  need_tag
  VER="${TAG#v}"; U="https://github.com/$REPO/releases/download/$TAG"
  case "$M" in arm64|aarch64) A=arm64; AI=arm64 ;; x86_64|amd64) A=x64; AI=x86_64 ;; *) die "Unsupported CPU: $M" ;; esac
  if [ "$OS" = Darwin ]; then F="Postern-$VER-macos-$A.dmg"; elif [ "$OS" = Linux ]; then F="Postern-$VER-linux-$AI.AppImage"; else die "Unsupported system: $OS. On Windows use install.ps1."; fi
  ui_ok "$C_M$TAG$C_0 · $F"
  D="$(mktemp -d)"; trap 'rm -rf "$D"; [ -n "${MNT:-}" ] && hdiutil detach "$MNT" -quiet 2>/dev/null || true' EXIT; cd "$D"
  ui_step "Downloading"
  curl -fsSLO "$U/SHA256SUMS" || die "Could not download the checksum list from $U"
  ui_download "$U/$F" "$F" "$F"
  ui_step "Verifying"
  WANT="$(awk -v f="$F" '$2==f || $2=="*"f {print $1}' SHA256SUMS)"; GOT="$(sha_of "$F")"
  [ -n "$WANT" ] && [ "$WANT" = "$GOT" ] || die "Checksum check FAILED for $F. Nothing was installed."
  ui_ok "checksum matches"
  if [ "$OS" = Darwin ]; then
    ui_step "Installing into /Applications"
    pkill -x Postern 2>/dev/null || true
    if [ "$PURGE" = 1 ]; then ui_warn "--purge: deleting your Postern data"; rm -rf "$HOME/Library/Application Support/Postern"; fi
    MNT="$(hdiutil attach "$F" -nobrowse -readonly | awk -F'\t' '/\/Volumes\//{print $NF}' | tail -1)"
    [ -d "$MNT/Postern.app" ] || die "Postern.app was not found in the disk image"
    DEST=/Applications; [ -w /Applications ] || { DEST="$HOME/Applications"; mkdir -p "$DEST"; }
    rm -rf "$DEST/Postern.app"; cp -R "$MNT/Postern.app" "$DEST/"
    xattr -dr com.apple.quarantine "$DEST/Postern.app" 2>/dev/null || true
    ui_ok "Postern.app copied to $DEST"
    ui_done "Postern $VER is installed"
    ui_line "Open it from Launchpad, or run:  ${C_C}open -a Postern${C_0}"
  else
    ui_step "Installing for this user"
    pkill -x postern 2>/dev/null || true
    if [ "$PURGE" = 1 ]; then wipe_data; fi
    mkdir -p "$HOME/.local/opt/postern" "$HOME/.local/bin" "$HOME/.local/share/applications"
    cp "$F" "$HOME/.local/opt/postern/Postern.AppImage"; chmod +x "$HOME/.local/opt/postern/Postern.AppImage"
    ln -sf "$HOME/.local/opt/postern/Postern.AppImage" "$HOME/.local/bin/postern"
    printf '[Desktop Entry]\nType=Application\nName=Postern\nComment=Self-hosted API tester\nExec=%s --no-sandbox\nCategories=Development;\nTerminal=false\n' "$HOME/.local/opt/postern/Postern.AppImage" > "$HOME/.local/share/applications/postern.desktop"
    ui_ok "installed in ~/.local/opt/postern"
    case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) ui_warn "add \$HOME/.local/bin to your PATH to use the 'postern' command" ;; esac
    command -v fusermount >/dev/null || ui_warn "AppImages need FUSE (Ubuntu: sudo apt install libfuse2)"
    ui_done "Postern $VER is installed"
    ui_line "Start it from your apps menu, or run:  ${C_C}postern${C_0}"
  fi
  exit 0
fi

# ---- Debian / Ubuntu ----
SUDO=""; [ "$(id -u)" = 0 ] || { command -v sudo >/dev/null || die "Run as root or install sudo"; SUDO="sudo"; }
ARCH="$(dpkg --print-architecture)"            # amd64 or arm64
case "$ARCH" in amd64|arm64) ;; *) die "Unsupported CPU architecture: $ARCH" ;; esac
ui_head "Postern installer" "Debian/Ubuntu $ARCH"
if [ "$APT" = 1 ]; then   # install from the signed apt repository (published on GitHub Pages by each release)
  APT_URL="https://${REPO%%/*}.github.io/${REPO##*/}"
  ui_step "Adding the Postern apt repository"
  [ -z "$SUDO" ] || { ui_info "your password may be asked (sudo)"; $SUDO -v; }
  curl -fsSL "$APT_URL/postern.gpg" | $SUDO tee /usr/share/keyrings/postern.gpg >/dev/null || die "Could not fetch the repository key from $APT_URL.
The repository may not be enabled yet: use the plain installer (without --apt)."
  echo "deb [signed-by=/usr/share/keyrings/postern.gpg] $APT_URL stable main" | $SUDO tee /etc/apt/sources.list.d/postern.list >/dev/null
  ui_run "Reading the repository" apt-update 20 $SUDO apt-get update -o Dir::Etc::sourcelist=/etc/apt/sources.list.d/postern.list -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=0 || die "apt could not read the repository."
  if [ "$PURGE" = 1 ]; then pkill -x postern 2>/dev/null || true; $SUDO apt-get remove -y postern postern-lite >/dev/null 2>&1 || true; wipe_data; fi
  ui_step "Installing"
  ui_run "Installing Postern" apt-install 40 $SUDO apt-get install -y postern || die "apt could not install Postern (output above)."
  ui_done "$(dpkg-query -W -f='Postern ${Version}' postern) is installed"
  ui_line "Future updates:  ${C_C}sudo apt update && sudo apt upgrade${C_0}"
  exit 0
fi
ui_step "Finding the release"
if [ -z "$TAG" ]; then TAG="$(latest_tag)"; fi
need_tag
VER="${TAG#v}"; DEB="Postern-$VER-linux-$ARCH.deb"
ui_ok "$C_M$TAG$C_0 · $DEB"
D="$(mktemp -d)"; chmod 755 "$D"   # apt's sandbox user (_apt) must be able to read the package
trap 'rm -rf "$D"' EXIT; cd "$D"
ui_step "Downloading"
curl -fsSLO "https://github.com/$REPO/releases/download/$TAG/SHA256SUMS" || die "Could not download the checksum list for $TAG."
ui_download "https://github.com/$REPO/releases/download/$TAG/$DEB" "$DEB" "$DEB"
ui_step "Verifying"
sha256sum -c SHA256SUMS --ignore-missing 2>&1 | grep -F "$DEB" | grep -q ': OK' || die "Checksum check FAILED for $DEB. Nothing was installed."
ui_ok "checksum matches"
dpkg-deb --fsys-tarfile "$DEB" | tar -t >/dev/null || die "$DEB is corrupt. Nothing was installed."
ui_ok "package is intact"
ui_step "Installing"
[ -z "$SUDO" ] || { ui_info "your password may be asked (sudo)"; $SUDO -v; }
pkill -x postern 2>/dev/null || true
OLD=""; for pkg in postern postern-lite; do dpkg -s "$pkg" >/dev/null 2>&1 && OLD="$OLD $pkg"; done
if [ -n "$OLD" ]; then ui_run "Removing the older Postern" apt-remove 5 $SUDO apt-get remove -y $OLD || die "apt could not remove the older Postern (output above)."; fi
if [ "$PURGE" = 1 ]; then wipe_data; else ui_info "your data is kept"; fi
ui_run "Installing Postern" apt-install 40 $SUDO apt-get install -y "./$DEB" || die "apt could not install the package (output above)."
ui_done "$(dpkg-query -W -f='Postern ${Version}' postern) is installed"
ui_line "Start it from the app menu, or run:  ${C_C}postern${C_0}"
