#!/bin/sh
# Runs the backend and nginx. If either one dies the container exits, so Docker restarts it.

node dist/index.js &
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
