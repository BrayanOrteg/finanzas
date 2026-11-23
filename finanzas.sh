#!/usr/bin/env bash
# ------------------------------------------------------------------
#  Finanzas · control del servidor local
#
#  Uso:  ./finanzas.sh <comando>
#
#  Comandos:
#    install    Instala dependencias (pnpm install)
#    start      Levanta el servidor de DESARROLLO en segundo plano
#    stop       Detiene el servidor (desarrollo o producción)
#    restart    Reinicia el servidor de desarrollo
#    status     Muestra si el servidor está arriba y con qué URL
#    logs       Muestra el log del servidor (logs 200 = últimas 200 líneas)
#    prod       Compila y levanta el servidor de PRODUCCIÓN
#    seed       Carga datos de ejemplo (borra lo anterior)
#    reset      Borra todos los datos y deja la app vacía
#    bot        Levanta el bot de Telegram
#    ip         Muestra la IP local para abrir la app desde el celular
#    help       Muestra esta ayuda
# ------------------------------------------------------------------

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

RUN_DIR="$ROOT/run"
DEV_PID="$RUN_DIR/dev.pid"
DEV_LOG="$RUN_DIR/dev.log"
PROD_PID="$RUN_DIR/prod.pid"
PROD_LOG="$RUN_DIR/prod.log"
PORT="${FINANZAS_PORT:-3000}"

mkdir -p "$RUN_DIR"

C_BOLD=$'\033[1m'; C_DIM=$'\033[2m'; C_GREEN=$'\033[32m'
C_RED=$'\033[31m'; C_YELLOW=$'\033[33m'; C_CYAN=$'\033[36m'; C_OFF=$'\033[0m'

ok()   { echo "${C_GREEN}✔${C_OFF} $*"; }
warn() { echo "${C_YELLOW}!${C_OFF} $*"; }
err()  { echo "${C_RED}✘${C_OFF} $*" >&2; }
info() { echo "${C_CYAN}›${C_OFF} $*"; }

# IP local para el celular
local_ip() {
  if command -v ip >/dev/null 2>&1; then
    # 1) Interfaz de la ruta por defecto (la WiFi/LAN real).
    local iface ip
    iface="$(ip route get 1.1.1.1 2>/dev/null | grep -oP 'dev \K\S+' | head -1)"
    if [[ -n "$iface" ]]; then
      ip="$(ip -4 addr show dev "$iface" scope global 2>/dev/null \
        | grep -oP 'inet \K[\d.]+' | head -1)"
      if [[ -n "$ip" ]]; then
        echo "$ip"
        return 0
      fi
    fi
    # 2) Respaldo: primera IP global, evitando rangos de Docker.
    ip -4 addr show scope global 2>/dev/null \
      | grep -oP 'inet \K[\d.]+' \
      | grep -v '^127\.' \
      | grep -vE '^172\.(1[6-9]|2[0-9]|3[01])\.' \
      | head -1
  fi
}

is_running() { # $1 = pid file
  local file="$1"
  [[ -f "$file" ]] || return 1
  local pid; pid="$(cat "$file" 2>/dev/null || true)"
  [[ -n "$pid" ]] || return 1
  kill -0 "$pid" 2>/dev/null
}

port_ready() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:$PORT/" 2>/dev/null
  else
    (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null
  fi
}

kill_tree() { # $1 = pid
  local pid="$1"
  kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    kill -0 "$pid" 2>/dev/null || return 0
    sleep 0.5
  done
  kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
}

# Red de seguridad: mata procesos de Next que pertenezcan a ESTE proyecto
cleanup_orphans() {
  local pid cwd
  for pid in $(pgrep -f "next-server|next dev" 2>/dev/null || true); do
    cwd="$(readlink -f "/proc/$pid/cwd" 2>/dev/null || true)"
    if [[ "$cwd" == "$ROOT" ]]; then
      kill -TERM "$pid" 2>/dev/null || true
    fi
  done
  pkill -f "$ROOT/node_modules/.pnpm/next@" 2>/dev/null || true
  pkill -f "$ROOT/.next/dev/build/chunks" 2>/dev/null || true
}

cmd_install() {
  info "Instalando dependencias…"
  pnpm install
  ok "Dependencias listas"
}

cmd_start() {
  if is_running "$DEV_PID"; then
    warn "El servidor ya está corriendo (PID $(cat "$DEV_PID"))"
    show_urls
    return 0
  fi

  info "Levantando servidor de desarrollo…"
  : > "$DEV_LOG"
  # setsid crea su propio grupo de procesos: al detenerlo se cae todo el árbol.
  setsid bash -c "echo \$\$ > '$DEV_PID'; exec pnpm dev:lan --port ${PORT}" > "$DEV_LOG" 2>&1 < /dev/null &

  for _ in $(seq 1 40); do
    if port_ready; then
      ok "Servidor listo"
      show_urls
      info "Log: ${C_DIM}$DEV_LOG${C_OFF}"
      return 0
    fi
    sleep 0.5
  done

  err "El servidor no respondió a tiempo. Últimas líneas del log:"
  tail -n 20 "$DEV_LOG" >&2
  return 1
}

cmd_stop() {
  local stopped=0
  for pair in "$DEV_PID:desarrollo" "$PROD_PID:producción"; do
    local file="${pair%%:*}" label="${pair##*:}"
    if is_running "$file"; then
      local pid; pid="$(cat "$file")"
      info "Deteniendo servidor de $label (PID $pid)…"
      kill_tree "$pid"
      rm -f "$file"
      stopped=1
    fi
  done
  cleanup_orphans
  rm -f "$DEV_PID" "$PROD_PID"

  if [[ "$stopped" == "1" ]]; then
    ok "Servidor detenido"
  else
    warn "No había ningún servidor corriendo"
  fi
}

cmd_restart() {
  cmd_stop
  sleep 1
  cmd_start
}

cmd_status() {
  if is_running "$DEV_PID"; then
    ok "Servidor de DESARROLLO activo (PID $(cat "$DEV_PID"))"
    show_urls
  elif is_running "$PROD_PID"; then
    ok "Servidor de PRODUCCIÓN activo (PID $(cat "$PROD_PID"))"
    show_urls
  else
    warn "El servidor está apagado"
    info "Levántalo con: ${C_BOLD}./finanzas.sh start${C_OFF}"
  fi
}

show_urls() {
  echo
  echo "  ${C_BOLD}En este computador:${C_OFF}  http://localhost:$PORT"
  echo "  ${C_BOLD}Desde el celular:${C_OFF}    http://$(local_ip):$PORT  ${C_DIM}(misma WiFi)${C_OFF}"
}

cmd_logs() {
  local n="${1:-100}"
  if [[ -f "$DEV_LOG" ]]; then
    tail -n "$n" "$DEV_LOG"
  elif [[ -f "$PROD_LOG" ]]; then
    tail -n "$n" "$PROD_LOG"
  else
    warn "No hay logs todavía"
  fi
}

cmd_prod() {
  if is_running "$PROD_PID"; then
    warn "El servidor de producción ya está corriendo"
    show_urls
    return 0
  fi
  info "Compilando para producción…"
  pnpm build
  info "Levantando servidor de producción…"
  : > "$PROD_LOG"
  setsid bash -c "echo \$\$ > '$PROD_PID'; exec pnpm start:lan --port ${PORT}" > "$PROD_LOG" 2>&1 < /dev/null &
  for _ in $(seq 1 40); do
    if port_ready; then
      ok "Servidor de producción listo"
      show_urls
      return 0
    fi
    sleep 0.5
  done
  err "El servidor no respondió a tiempo"
  tail -n 20 "$PROD_LOG" >&2
  return 1
}

cmd_seed()   { pnpm seed;   ok "Datos de ejemplo cargados"; }
cmd_reset()  { pnpm reset;  ok "Datos borrados"; }
cmd_bot()    { info "Bot de Telegram (Ctrl+C para salir)"; pnpm bot; }
cmd_ip()     { echo "$(local_ip)"; }

cmd_help() {
  cat <<'EOF'
Finanzas · control del servidor local

Uso:  ./finanzas.sh <comando>

Comandos:
  install    Instala dependencias (pnpm install)
  start      Levanta el servidor de DESARROLLO en segundo plano
  stop       Detiene el servidor (desarrollo o producción)
  restart    Reinicia el servidor de desarrollo
  status     Muestra si el servidor está arriba y con qué URL
  logs       Muestra el log del servidor (logs 200 = últimas 200 líneas)
  prod       Compila y levanta el servidor de PRODUCCIÓN
  seed       Carga datos de ejemplo (borra lo anterior)
  reset      Borra todos los datos y deja la app vacía
  bot        Levanta el bot de Telegram
  ip         Muestra la IP local para abrir la app desde el celular
  help       Muestra esta ayuda
EOF
}

case "${1:-help}" in
  install) cmd_install ;;
  start)   cmd_start ;;
  stop)    cmd_stop ;;
  restart) cmd_restart ;;
  status)  cmd_status ;;
  logs)    cmd_logs "${2:-100}" ;;
  prod)    cmd_prod ;;
  seed)    cmd_seed ;;
  reset)   cmd_reset ;;
  bot)     cmd_bot ;;
  ip)      cmd_ip ;;
  help|-h|--help) cmd_help ;;
  *)
    err "Comando desconocido: $1"
    echo
    cmd_help
    exit 1
    ;;
esac
