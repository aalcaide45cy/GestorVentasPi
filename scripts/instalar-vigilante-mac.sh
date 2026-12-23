#!/bin/bash
# Instala (o actualiza) el vigilante del Mac: copia vigilante-mac.sh a la carpeta personal y lo deja en launchd, al iniciar sesión y cada minuto.
# Para quitarlo: launchctl bootout gui/$(id -u)/es.gestorventas.vigilante y borrar el .plist.
set -e
ETIQUETA=es.gestorventas.vigilante
GUION="$HOME/gestorventas-vigilante.sh"
PLIST="$HOME/Library/LaunchAgents/$ETIQUETA.plist"
SALIDA="$HOME/Library/Logs/gestorventas-vigilante.log"
install -m 755 "$(dirname "$0")/vigilante-mac.sh" "$GUION"
cat > "$PLIST" <<FIN
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>$ETIQUETA</string>
<key>ProgramArguments</key><array><string>/bin/bash</string><string>$GUION</string></array>
<key>RunAtLoad</key><true/><key>StartInterval</key><integer>60</integer>
<key>StandardOutPath</key><string>$SALIDA</string>
<key>StandardErrorPath</key><string>$SALIDA</string>
</dict></plist>
FIN
plutil -lint "$PLIST" > /dev/null
launchctl bootout "gui/$(id -u)/$ETIQUETA" 2>/dev/null || true
sleep 1
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Vigilante instalado. Registro: $SALIDA"
