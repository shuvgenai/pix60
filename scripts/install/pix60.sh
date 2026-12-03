#!/bin/sh
# Everyday commands for Pix60 (Mac / Linux):  pix60.sh start | stop | restart | update | logs | status | open
set -eu

FILE="$HOME/.pix60/docker-compose.yml"
CMD="${1:-status}"

if [ ! -f "$FILE" ]; then
  echo "Pix60 is not installed yet. Run the installer first." >&2
  exit 1
fi

case "$CMD" in
  start) docker compose -f "$FILE" up -d ;;
  stop) docker compose -f "$FILE" stop ;;
  restart) docker compose -f "$FILE" restart ;;
  update)
    docker compose -f "$FILE" pull
    docker compose -f "$FILE" up -d
    ;;
  logs) docker compose -f "$FILE" logs -f --tail 100 ;;
  status) docker compose -f "$FILE" ps ;;
  open)
    PORT="$(sed -n 's/.*:\([0-9][0-9]*\):3000.*/\1/p' "$FILE" | head -n 1)"
    PORT="${PORT:-80}"
    if [ "$PORT" = 80 ]; then URL="http://pix60.localhost"; else URL="http://pix60.localhost:$PORT"; fi
    (command -v open >/dev/null 2>&1 && open "$URL") ||
      (command -v xdg-open >/dev/null 2>&1 && xdg-open "$URL") ||
      echo "Open $URL in your browser."
    ;;
  *)
    echo "Usage: pix60.sh start|stop|restart|update|logs|status|open" >&2
    exit 2
    ;;
esac
