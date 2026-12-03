#!/bin/sh
# Installs (or updates) Pix60 with Docker and opens it in your browser.
#   curl -fsSL https://pix60.com/install.sh | sh
#   sh install.sh --port 8080 --public --image myimage:tag --no-open
set -eu

IMAGE="${PIX60_IMAGE:-ghcr.io/shuvgenai/pix60:latest}" # one constant: the registry/image to pull
PORT=80
BIND=127.0.0.1
OPEN=1

while [ $# -gt 0 ]; do
  case "$1" in
    --image) IMAGE="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --public) BIND=0.0.0.0; shift ;;
    --no-open) OPEN=0; shift ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

DIR="$HOME/.pix60"
FILE="$DIR/docker-compose.yml"
PULL_FILE="$DIR/docker-compose.pull.yml"

port_free() {
  # Free when nothing answers on the port.
  if command -v nc >/dev/null 2>&1; then
    ! nc -z 127.0.0.1 "$1" >/dev/null 2>&1
  elif command -v bash >/dev/null 2>&1; then
    ! bash -c "exec 3<>/dev/tcp/127.0.0.1/$1" 2>/dev/null
  else
    return 0
  fi
}

pick_port() {
  for p in "$PORT" 8080 3000; do
    if port_free "$p"; then echo "$p"; return 0; fi
  done
  echo "Ports $PORT, 8080 and 3000 are all in use. Free one, or run again with --port <free port>." >&2
  return 1
}

app_url() {
  if [ "$1" = 80 ]; then echo "http://pix60.localhost"; else echo "http://pix60.localhost:$1"; fi
}

# write_compose <file> <port>
write_compose() {
  # --public: tell the app it is network-facing, so it locks itself until an admin password is set.
  # Default (127.0.0.1): tell the app it is local-only. Without PIX60_LOCAL_ONLY the app treats every request as public.
  PUBLIC_ENV="    environment:
      PIX60_LOCAL_ONLY: \"1\"
"
  if [ "$BIND" = "0.0.0.0" ]; then PUBLIC_ENV="    environment:
      PIX60_PUBLIC: \"1\"
"; fi
  cat >"$1" <<EOF
services:
  pix60:
    image: $IMAGE
    container_name: pix60
    ports:
      - "$BIND:$2:3000"
${PUBLIC_ENV}    volumes:
      - pix60-data:/app/data
    shm_size: 1gb
    restart: unless-stopped
volumes:
  pix60-data:
EOF
}

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is not installed. Pix60 runs inside Docker so you do not have to install anything else."
  case "$(uname -s)" in
    Darwin) echo "Install it with:  brew install --cask docker   (then start Docker once and run this again)" ;;
    *) echo "Install it with:  curl -fsSL https://get.docker.com | sh   (then run this again)" ;;
  esac
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker is installed but not running. Start Docker, then run this installer again."
  exit 1
fi

mkdir -p "$DIR"

# 1) Download FIRST, so a failed download never takes a working Pix60 offline.
write_compose "$PULL_FILE" "$PORT"
if ! docker image inspect "$IMAGE" >/dev/null 2>&1 || echo "$IMAGE" | grep -q '/'; then
  echo "Downloading $IMAGE (first time takes a few minutes)..."
  if ! docker compose -f "$PULL_FILE" pull; then
    rm -f "$PULL_FILE"
    echo "Could not download $IMAGE. Pix60 was left as it was. Check your internet connection." >&2
    exit 1
  fi
fi

# 2) Only now stop the old copy (on an update it owns the port), pick a port, start the new one.
if [ -f "$FILE" ]; then docker compose -f "$FILE" down >/dev/null 2>&1 || true; fi
USE_PORT="$(pick_port)"
[ "$USE_PORT" = "$PORT" ] || echo "Port $PORT is busy, using $USE_PORT instead."
write_compose "$FILE" "$USE_PORT"
rm -f "$PULL_FILE"
docker compose -f "$FILE" up -d

printf "Starting Pix60"
i=0
OK=0
while [ $i -lt 60 ]; do
  if curl -fsS "http://127.0.0.1:$USE_PORT/api/health" >/dev/null 2>&1; then OK=1; break; fi
  printf "."; sleep 1; i=$((i + 1))
done
echo
if [ "$OK" != 1 ]; then
  echo "Pix60 did not start in time. See: docker compose -f $FILE logs" >&2
  exit 1
fi

URL="$(app_url "$USE_PORT")"
echo "Pix60 is running: $URL"
echo "Next: open Settings and paste your API keys."
if [ "$BIND" = "0.0.0.0" ]; then
  echo "WARNING: Pix60 is reachable from your network. Open Settings and set an admin password now."
fi
if [ "$OPEN" = 1 ]; then
  (command -v open >/dev/null 2>&1 && open "$URL/dashboard/settings") ||
    (command -v xdg-open >/dev/null 2>&1 && xdg-open "$URL/dashboard/settings") || true
fi
