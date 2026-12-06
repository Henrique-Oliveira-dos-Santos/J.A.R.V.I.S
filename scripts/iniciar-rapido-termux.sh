#!/data/data/com.termux/files/usr/bin/bash
# J.A.R.V.I.S. Quick Start — Termux / Android
# FreeLLMAPI remains an independent installation.

set -Eeuo pipefail

APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
FREELLMAPI_DIR="${FREELLMAPI_DIR:-$HOME/freellmapi}"
LOG_DIR="$FREELLMAPI_DIR"
LOG_FILE="$LOG_DIR/saida.log"
STATE_DIR="${XDG_RUNTIME_DIR:-${TMPDIR:-$HOME/.cache}}"
PID_FILE="$STATE_DIR/jarvis-freellmapi.pid"

# Cores somente quando a saída é um terminal.
if [[ -t 1 && "${TERM:-dumb}" != "dumb" ]]; then
  GREEN='\033[1;32m'; CYAN='\033[1;36m'; YELLOW='\033[1;33m'
  RED='\033[1;31m'; RESET='\033[0m'
else
  GREEN=''; CYAN=''; YELLOW=''; RED=''; RESET=''
fi

line() { printf '%b\n' "${CYAN}────────────────────────────────────────────${RESET}"; }
info() { printf '%b\n' "${CYAN}  ◈${RESET} $*"; }
ok()   { printf '%b\n' "${GREEN}  ✓${RESET} $*"; }
warn() { printf '%b\n' "${YELLOW}  !${RESET} $*"; }
fail() { printf '%b\n' "${RED}  ✗${RESET} $*" >&2; exit 1; }

on_error() {
  local code=$?
  printf '\n%b\n' "${RED}Falha na inicialização (código $code).${RESET}" >&2
  printf 'Verifique o log do FreeLLMAPI: %s\n' "$LOG_FILE" >&2
  exit "$code"
}
trap on_error ERR

clear 2>/dev/null || true
line
printf '%b\n' "${GREEN}  J.A.R.V.I.S. — QUICK START${RESET}"
printf '%b\n' "  HENRIQUE OLIVEIRA DOS SANTOS • TERMUX / ANDROID"
line
printf '\n'

command -v npm >/dev/null 2>&1 || fail "npm não encontrado. Instale Node.js no Termux."
[[ -d "$APP_DIR" ]] || fail "Pasta do J.A.R.V.I.S. não encontrada: $APP_DIR"
[[ -f "$APP_DIR/package.json" ]] || fail "package.json não encontrado em $APP_DIR"
[[ -d "$FREELLMAPI_DIR" ]] || fail "FreeLLMAPI não encontrado em $FREELLMAPI_DIR. Instale-o separadamente ou defina FREELLMAPI_DIR."

termux-wake-lock 2>/dev/null || warn "Não foi possível ativar o wake-lock; continuando."

# Evita iniciar outra instância gerenciada por este script.
mkdir -p "$STATE_DIR"
if [[ -s "$PID_FILE" ]]; then
  read -r existing_pid < "$PID_FILE" || true
  if [[ "${existing_pid:-}" =~ ^[0-9]+$ ]] && kill -0 "$existing_pid" 2>/dev/null; then
    warn "FreeLLMAPI já está em execução (PID $existing_pid)."
  else
    rm -f "$PID_FILE"
  fi
fi

if [[ ! -s "$PID_FILE" ]]; then
  info "Iniciando FreeLLMAPI..."
  [[ -f "$FREELLMAPI_DIR/package.json" ]] || fail "package.json do FreeLLMAPI não encontrado."
  (
    cd "$FREELLMAPI_DIR"
    nohup npm run dev >> "$LOG_FILE" 2>&1 </dev/null &
    echo $! > "$PID_FILE"
  )
  ok "Processo do FreeLLMAPI iniciado."
else
  ok "Usando a instância existente do FreeLLMAPI."
fi

info "Aguardando o FreeLLMAPI iniciar (8 segundos)..."
sleep 8

read -r api_pid < "$PID_FILE" || true
if [[ ! "${api_pid:-}" =~ ^[0-9]+$ ]] || ! kill -0 "$api_pid" 2>/dev/null; then
  rm -f "$PID_FILE"
  fail "O processo do FreeLLMAPI encerrou durante a inicialização. Consulte $LOG_FILE"
fi
ok "FreeLLMAPI continua em execução."
printf '  Log: %s\n' "$LOG_FILE"

printf '\n'
info "Iniciando J.A.R.V.I.S...."
line
cd "$APP_DIR"
npm start
