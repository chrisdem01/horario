#!/bin/sh
# Builds dist/horario-chromium.zip (Chrome, Edge, Brave...) and dist/horario-firefox.zip.
set -e
cd "$(dirname "$0")"
VERSION=$(node -p "require('./manifest.json').version")
rm -rf dist && mkdir -p dist/chromium dist/firefox
for target in chromium firefox; do
  cp -R src popup dist/$target/
done
cp manifest.json dist/firefox/manifest.json
# Chromium warns about the Firefox-only key, so drop it there.
node -e "const m=require('./manifest.json'); delete m.browser_specific_settings; require('fs').writeFileSync('dist/chromium/manifest.json', JSON.stringify(m, null, 2) + '\n')"
(cd dist/chromium && zip -qr ../horario-chromium-$VERSION.zip .)
(cd dist/firefox && zip -qr ../horario-firefox-$VERSION.zip .)
echo "Built dist/horario-chromium-$VERSION.zip and dist/horario-firefox-$VERSION.zip"
