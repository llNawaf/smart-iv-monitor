#!/usr/bin/env bash
# Starts the Smart IV Monitor: Python backend + dashboard. Ctrl+C stops both cleanly.
#
#   ./start.sh            live mode: Bed 1 reads the ESP32 and the Arduino UNO over USB
#   ./start.sh sim        simulation mode: every bed is simulated (no hardware needed)
#
# First run installs the project-local dependencies (backend/.venv and node_modules).
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$PWD"

MODE="live"
case "${1:-}" in
  ""|live) MODE="live" ;;
  sim|simulation) MODE="simulation" ;;
  *) echo "Usage: ./start.sh [live|sim]"; exit 2 ;;
esac

command -v python3 >/dev/null || { echo "python3 not found. Install Python 3.9+."; exit 1; }
command -v npm >/dev/null || { echo "npm not found. Install Node.js 18+."; exit 1; }

if [ ! -x backend/.venv/bin/python ]; then
  echo "› Creating backend/.venv"
  python3 -m venv backend/.venv
fi
if ! backend/.venv/bin/python -c "import serial, fastapi, uvicorn" 2>/dev/null; then
  echo "› Installing backend requirements"
  backend/.venv/bin/pip install -q -r backend/requirements.txt
fi
if [ ! -d node_modules ]; then
  echo "› Installing dashboard dependencies"
  npm install
fi

# --- Free the ports from an earlier run of THIS project (never touches other programs) --------
project_pids_on_port() {  # pids listening on $1 whose command line or working directory is this project
  for pid in $(lsof -nP -tiTCP:"$1" -sTCP:LISTEN 2>/dev/null); do
    cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' || true)
    cmd=$(ps -o command= -p "$pid" 2>/dev/null || true)
    case "$cwd$cmd" in *"$ROOT"*) echo "$pid" ;; esac
  done
}
for port in 8000 5173; do
  old=$(project_pids_on_port "$port" || true)
  if [ -n "$old" ]; then
    echo "› Stopping the previous project process on port $port (pid $old) so the serial ports are released…"
    kill -TERM $old 2>/dev/null || true
    for _ in $(seq 1 20); do kill -0 $old 2>/dev/null || break; sleep 0.25; done
  fi
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Port $port is used by another program (not this project). See: lsof -nP -iTCP:$port -sTCP:LISTEN"
    exit 1
  fi
done

# --- USB overview (read-only; nothing is reset or killed) ---------------------------------------
if [ "$MODE" = "live" ]; then
  echo "› USB serial devices:"
  backend/.venv/bin/python -m ivmon --list-ports 2>/dev/null | grep -v -E 'Bluetooth|debug-console' | sed 's/^/    /' || true
  for dev in /dev/cu.usbserial-* /dev/cu.usbmodem* /dev/cu.wchusbserial* /dev/cu.SLAB_USBtoUART*; do
    [ -e "$dev" ] || continue
    holders=$(lsof -Fc "$dev" 2>/dev/null | sed -n 's/^c//p' | sort -u | paste -sd, - || true)
    if [ -n "$holders" ]; then
      echo "  ! $dev is held by: $holders. Close the Arduino IDE Serial Monitor (the backend reconnects by itself once it is free)."
    fi
  done
fi

BACKEND_PID=""
VITE_PID=""
# Both servers run as background jobs and the script waits on them, so Ctrl+C (or kill)
# reaches this trap immediately. SIGTERM is used because background jobs of a script
# ignore SIGINT; uvicorn handles SIGTERM as a graceful shutdown (serial ports closed).
cleanup() {
  trap - INT TERM EXIT
  echo; echo "› Stopping dashboard and backend (closing serial ports)…"
  for pid in $VITE_PID $BACKEND_PID; do
    kill -TERM "$pid" 2>/dev/null || true
  done
  for pid in $VITE_PID $BACKEND_PID; do
    wait "$pid" 2>/dev/null || true
  done
  echo "› Stopped."
}
trap cleanup INT TERM EXIT

mkdir -p backend/logs
LOG="backend/logs/backend-$(date +%Y%m%d-%H%M%S).log"
echo "› Starting backend in $MODE mode (log: $LOG)"
(cd backend && exec .venv/bin/python -m ivmon --mode "$MODE") > >(tee "$LOG") 2>&1 &
BACKEND_PID=$!

for _ in $(seq 1 40); do
  curl -s -o /dev/null http://127.0.0.1:8000/api/health && break
  kill -0 "$BACKEND_PID" 2>/dev/null || { echo "Backend failed to start, see $LOG"; exit 1; }
  sleep 0.25
done

echo "› Dashboard: http://127.0.0.1:5173   (backend API: http://127.0.0.1:8000/api/state)"
echo "› Press Ctrl+C to stop both."
node_modules/.bin/vite --strictPort &
VITE_PID=$!
# Return as soon as either server exits; the EXIT trap then stops the other one.
while kill -0 "$BACKEND_PID" 2>/dev/null && kill -0 "$VITE_PID" 2>/dev/null; do
  sleep 1
done
