#!/bin/sh
# Installs (or updates) Pix60 WITHOUT Docker: downloads it, builds it, adds the pix60 command, starts it.
#   curl -fsSL https://pix60.com/install-native.sh | sh
#   sh install-native.sh --dir ~/Apps/Pix60 --port 3001 --no-start
set -eu

REPO="${PIX60_REPO:-shuvgenai/pix60}" # one constant: where releases come from
REF="main"                            # branch or tag, e.g. v0.1.0
DIR="$HOME/Pix60"
SOURCE=""                             # local .tar.gz instead of downloading (tests, offline)
PORT=3000
NO_INSTALL=0
NO_START=0

# Names that belong to the USER and are never overwritten or deleted on an update.
is_kept() { case "$1" in data | node_modules | .next) return 0 ;; *) return 1 ;; esac; }

# node_ok v22.11.0 -> success when major >= 22
node_ok() {
  major="${1#v}"
  major="${major%%.*}"
  case "$major" in '' | *[!0-9]*) return 1 ;; esac
  [ "$major" -ge 22 ]
}

tarball_url() { echo "https://codeload.github.com/$1/tar.gz/$2"; }

# expand_release <tarball> <dir>: replace the code in <dir>, keep the user's folders.
expand_release() {
  _tar="$1"
  _dir="$2"
  _tmp="$(mktemp -d)"
  if ! tar -xzf "$_tar" -C "$_tmp" 2>/dev/null; then
    rm -rf "$_tmp"
    echo "Could not unpack $_tar." >&2
    return 1
  fi
  _top="$(find "$_tmp" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
  if [ -z "$_top" ]; then
    rm -rf "$_tmp"
    echo "The download did not contain a Pix60 folder." >&2
    return 1
  fi
  mkdir -p "$_dir"
  for f in "$_dir"/* "$_dir"/.[!.]* "$_dir"/..?*; do
    [ -e "$f" ] || continue
    is_kept "$(basename "$f")" && continue
    rm -rf "$f"
  done
  for f in "$_top"/* "$_top"/.[!.]* "$_top"/..?*; do
    [ -e "$f" ] || continue
    is_kept "$(basename "$f")" && continue
    cp -R "$f" "$_dir"/
  done
  rm -rf "$_tmp"
}

main() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --repo) REPO="$2"; shift 2 ;;
      --ref) REF="$2"; shift 2 ;;
      --dir) DIR="$2"; shift 2 ;;
      --source) SOURCE="$2"; shift 2 ;;
      --port) PORT="$2"; shift 2 ;;
      --no-install) NO_INSTALL=1; shift ;;
      --no-start) NO_START=1; shift ;;
      *) echo "Unknown option: $1" >&2; exit 2 ;;
    esac
  done

  echo "Pix60 installer (no Docker)"

  NODE_V=""
  if command -v node >/dev/null 2>&1; then NODE_V="$(node -v)"; fi
  if ! node_ok "$NODE_V"; then
    if [ -n "$NODE_V" ]; then echo "Pix60 needs Node.js 22 or newer (you have $NODE_V)."; else echo "Pix60 needs Node.js 22 or newer (it is not installed)."; fi
    if [ "$(uname -s)" = "Darwin" ] && command -v brew >/dev/null 2>&1; then
      printf "Install Node 22 now with Homebrew? (y/n) "
      read -r a </dev/tty || a=n
      if [ "$a" = "y" ]; then
        brew install node@22 && brew link --overwrite --force node@22
        echo "Node installed. Open a NEW terminal and run this installer again."
      fi
    else
      echo "Install Node.js 22+ from https://nodejs.org (Linux: https://github.com/nodesource/distributions), then run this again."
    fi
    exit 1
  fi

  # Stop a running copy before replacing its files.
  if [ -f "$DIR/bin/pix60.mjs" ]; then node "$DIR/bin/pix60.mjs" stop >/dev/null 2>&1 || true; fi

  TARBALL="$SOURCE"
  if [ -z "$TARBALL" ]; then
    TARBALL="$(mktemp)"
    URL="$(tarball_url "$REPO" "$REF")"
    echo "Downloading $URL ..."
    if ! curl -fsSL -o "$TARBALL" "$URL"; then
      rm -f "$TARBALL"
      echo "Could not download Pix60 from $URL. Check your internet connection (and that the repository is public)." >&2
      exit 1
    fi
  fi

  echo "Installing into $DIR ..."
  expand_release "$TARBALL" "$DIR" || exit 1
  [ -n "$SOURCE" ] || rm -f "$TARBALL"
  if [ "$NO_INSTALL" = 1 ]; then echo "Unpacked. Next:  cd \"$DIR\" && node bin/pix60.mjs install"; return 0; fi

  cd "$DIR"
  node bin/pix60.mjs install
  if [ "$NO_START" != 1 ]; then node bin/pix60.mjs start --port "$PORT"; fi
}

# Sourcing with PIX60_SOURCE_ONLY=1 (used by the tests) loads the functions without installing.
if [ "${PIX60_SOURCE_ONLY:-0}" != 1 ]; then main "$@"; fi
