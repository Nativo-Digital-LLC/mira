#!/bin/sh
# Runs the backend and nginx. If either one dies the container exits, so Docker restarts it.

# The backend does not need root. Volumes from earlier versions belong to root, so they change hands here.
DATA=${DATA_DIR:-/app/data}
RUN_AS=""
if [ "$(id -u)" = 0 ]; then
  mkdir -p "$DATA"
  chown -R node:node "$DATA" 2>/dev/null
  if su-exec node sh -c 'touch "$1/.write-test" && rm "$1/.write-test" && { [ ! -e "$1/ups.db" ] || [ -w "$1/ups.db" ]; }' _ "$DATA" 2>/dev/null; then
    RUN_AS="su-exec node"
  else
    # Some network volumes do not allow it. Protecting the machines matters more
    echo "[entrypoint] El usuario node no puede escribir en $DATA: Mira se ejecuta como root" >&2
  fi
fi

$RUN_AS node dist/index.js &
NODE_PID=$!
nginx -g "daemon off;" &
NGINX_PID=$!

stop() {
  trap '' TERM INT
  kill -TERM "$NODE_PID" "$NGINX_PID" 2>/dev/null
  wait "$NODE_PID" "$NGINX_PID"
  exit "$1"
}
trap 'stop 0' TERM INT

while kill -0 "$NODE_PID" 2>/dev/null && kill -0 "$NGINX_PID" 2>/dev/null; do
  sleep 2 &
  wait $!
done
echo "[entrypoint] A process stopped unexpectedly" >&2
stop 1
