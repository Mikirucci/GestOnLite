#!/usr/bin/env bash
# Avvia il gestionale su Mac e Linux. La prima volta, se Node.js manca, lo scarica nella cartella "runtime".
set -e
cd "$(dirname "$0")"

ok() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' 2>/dev/null; }

NODE=""
if [ -x runtime/bin/node ] && ok runtime/bin/node; then NODE=runtime/bin/node
elif command -v node >/dev/null && ok node; then NODE=node
else
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) P=darwin-arm64 ;;
    Darwin-x86_64) P=darwin-x64 ;;
    Linux-x86_64) P=linux-x64 ;;
    Linux-aarch64) P=linux-arm64 ;;
    *) echo "Computer non riconosciuto: installa Node.js 24 da nodejs.org"; exit 1 ;;
  esac
  echo "Prima installazione: scarico Node.js (serve internet solo questa volta)..."
  BASE=https://nodejs.org/dist/latest-v24.x
  TMP="$(mktemp -d)"
  LINE="$(curl -fsSL "$BASE/SHASUMS256.txt" | grep -- "-$P.tar.gz\$")"
  FILE="${LINE##* }"
  curl -fL "$BASE/$FILE" -o "$TMP/$FILE"
  if command -v sha256sum >/dev/null; then SUM="$(sha256sum "$TMP/$FILE")"; else SUM="$(shasum -a 256 "$TMP/$FILE")"; fi
  [ "${SUM%% *}" = "${LINE%% *}" ] || { echo "Download danneggiato, riprova."; exit 1; }
  mkdir -p runtime
  tar -xzf "$TMP/$FILE" -C runtime --strip-components=1
  rm -rf "$TMP"
  NODE=runtime/bin/node
fi
exec "$NODE" app/server.js
