#!/usr/bin/env bash
# Mac e Linux: fa partire il gestionale all'accesso dell'utente.
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
if [ "$(uname -s)" = Darwin ]; then
  mkdir -p "$HOME/Library/LaunchAgents"
  PLIST="$HOME/Library/LaunchAgents/it.gestionale.negozio.plist"
  cat > "$PLIST" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>it.gestionale.negozio</string>
  <key>ProgramArguments</key><array><string>/usr/bin/open</string><string>$DIR/Avvia (Mac).command</string></array>
  <key>RunAtLoad</key><true/>
</dict></plist>
XML
else
  mkdir -p "$HOME/.config/autostart"
  cat > "$HOME/.config/autostart/gestionale.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=Gestionale
Exec=bash "$DIR/avvia.sh"
Terminal=true
DESK
fi
echo "Fatto. Il gestionale partirà a ogni accensione."
