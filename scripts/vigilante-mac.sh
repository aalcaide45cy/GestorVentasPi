#!/bin/bash
# Vigilante del Mac: lo lanza launchd al iniciar sesión y cada minuto. Arregla lo que un corte de luz puede dejar parado:
#  1. PostgreSQL: tras un apagado brusco queda el bloqueo postmaster.pid. Si macOS ha dado ese mismo número de proceso a otro programa (o el
#     fichero quedó vacío), PostgreSQL cree que ya hay otro en marcha y no arranca nunca. Se aparta el bloqueo (no se borra) y launchd lo arranca.
#  2. Tailscale: si está cerrado o desconectado, se abre y se conecta; si el Funnel no publica la aplicación, se vuelve a publicar.
# La aplicación no necesita nada: launchd la mantiene en marcha y se reconecta sola a la base de datos.
# Si todo está bien no hace ni anota nada. Las variables GV_* solo se cambian en las pruebas.
export PATH="/opt/homebrew/opt/postgresql@16/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
DATOS="${GV_DATOS:-/opt/homebrew/var/postgresql@16}"
PUERTO_BD="${GV_PUERTO_BD:-5432}"
PUERTO_APP="${GV_PUERTO_APP:-3000}"
TS="${GV_TAILSCALE:-/Applications/Tailscale.app/Contents/MacOS/Tailscale}"
REGISTRO="${GV_REGISTRO:-$HOME/Library/Logs/gestorventas-vigilante.log}"
APARTADOS="${GV_APARTADOS:-$HOME/Library/Logs/gestorventas-bloqueos}"

anotar() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$REGISTRO"; }

# Procesos postgres principales que usan ESTA carpeta de datos
servidores() { pgrep -f "postgres -D $DATOS\$" | sort; }

# 0 si el bloqueo es falso: está vacío o dañado, o su número lo usa un programa que no es PostgreSQL.
# Si el número no lo usa nadie, PostgreSQL lo limpia él mismo al arrancar y no hay que tocarlo.
bloqueo_falso() {
  local pid programa
  [ -f "$1" ] || return 1
  pid="$(head -1 "$1" | tr -d '[:space:]-')"
  case "$pid" in ''|*[!0-9]*) return 0 ;; esac
  programa="$(ps -p "$pid" -o comm= 2>/dev/null)"
  [ -n "$programa" ] || return 1
  case "$programa" in *postgres*) return 1 ;; esac
  return 0
}

vigilar_bd() {
  local antes despues f
  pg_isready -q -d postgres -h 127.0.0.1 -p "$PUERTO_BD" -t 3
  [ $? -eq 2 ] || return 0 # responde, o está arrancando o recuperándose
  bloqueo_falso "$DATOS/postmaster.pid" || bloqueo_falso "/tmp/.s.PGSQL.$PUERTO_BD.lock" || return 0
  # launchd lo intenta cada 10 s y falla al momento; si un mismo proceso sigue vivo 3 s después, es un servidor de verdad: no se toca nada
  antes="$(servidores)"; sleep 3; despues="$(servidores)"
  if [ -n "$antes" ] && [ -n "$(comm -12 <(echo "$antes") <(echo "$despues"))" ]; then return 0; fi
  mkdir -p "$APARTADOS"
  for f in "$DATOS/postmaster.pid" "/tmp/.s.PGSQL.$PUERTO_BD.lock"; do
    if bloqueo_falso "$f"; then
      mv "$f" "$APARTADOS/$(basename "$f").$(date +%Y%m%d_%H%M%S)" && anotar "Base de datos: apartado un bloqueo falso ($f)"
    fi
  done
  for _ in $(seq 1 20); do
    if pg_isready -q -d postgres -h 127.0.0.1 -p "$PUERTO_BD" -t 1; then anotar "Base de datos: en marcha de nuevo"; return 0; fi
    sleep 1
  done
  anotar "Base de datos: todavía no responde; se volverá a mirar en un minuto"
}

estado_ts() { "$TS" status --json 2>/dev/null | sed -n 's/^ *"BackendState": *"\([A-Za-z]*\)".*/\1/p' | head -1; }

vigilar_tailscale() {
  local estado
  [ -x "$TS" ] || return 0
  estado="$(estado_ts)"
  if [ "$estado" != "Running" ]; then
    sleep 10 # recién encendido tarda unos segundos en conectarse
    estado="$(estado_ts)"
  fi
  case "$estado" in
    Running) ;;
    Starting) return 0 ;;
    NeedsLogin) anotar "Tailscale: pide iniciar sesión; hay que hacerlo a mano"; return 0 ;;
    Stopped) anotar "Tailscale: estaba desconectado; se conecta"; "$TS" up --timeout 20s >> "$REGISTRO" 2>&1; return 0 ;;
    *) anotar "Tailscale: no estaba abierto (${estado:-sin respuesta}); se abre"; open -gja Tailscale; return 0 ;;
  esac
  if ! "$TS" funnel status 2>/dev/null | grep -q "proxy http://127.0.0.1:$PUERTO_APP"; then
    anotar "Funnel: no publicaba el puerto $PUERTO_APP; se vuelve a publicar"
    "$TS" funnel --bg "$PUERTO_APP" < /dev/null >> "$REGISTRO" 2>&1
  fi
}

vigilar_bd
[ -n "$GV_SOLO_BD" ] || vigilar_tailscale
