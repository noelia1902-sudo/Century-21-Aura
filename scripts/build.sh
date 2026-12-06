#!/bin/sh
# Build de Vercel: copia el dashboard y los scripts a dist/ y publica version.json
set -e
rm -rf dist && mkdir -p dist
cp -r dashboard/* dist/
cp tampermonkey/*.user.js tampermonkey/bookmarklet.txt dist/
V=$(grep -m1 -oE '@version +[0-9.]+' tampermonkey/c21-aura.user.js | awk '{print $2}')
L=$(grep -m1 -oE '@version +[0-9.]+' tampermonkey/c21-aura-loader.user.js | awk '{print $2}')
# La constante VERSION del extractor debe coincidir con @version
grep -q "const VERSION = '$V'" tampermonkey/c21-aura.user.js || { echo "VERSION no coincide con @version ($V)"; exit 1; }
printf '{"version":"%s","loader":"%s","built":"%s"}\n' "$V" "$L" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > dist/version.json
echo "Extractor v$V · cargador v$L"
