#!/bin/sh
# Builds dist/horario-chromium.zip (Chrome, Edge, Brave...) and dist/horario-firefox.zip.
#
# dist/chromium and dist/firefox are updated in place (their contents are replaced, the folders
# themselves are kept), so a browser that loaded one with "Load unpacked" keeps pointing at it.
# Rebuild, then reload the extension and refresh the Odoo tab.
set -e
cd "$(dirname "$0")"
VERSION=$(node -p "require('./manifest.json').version")
mkdir -p dist/chromium dist/firefox
rm -f dist/*.zip
for target in chromium firefox; do
  find dist/$target -mindepth 1 -maxdepth 1 -exec rm -rf {} +
  cp -R src popup icons dist/$target/
done
cp manifest.json dist/firefox/manifest.json
# Chromium warns about the Firefox-only key, so drop it there.
node -e "const m=require('./manifest.json'); delete m.browser_specific_settings; require('fs').writeFileSync('dist/chromium/manifest.json', JSON.stringify(m, null, 2) + '\n')"
(cd dist/chromium && zip -qr ../horario-chromium-$VERSION.zip .)
(cd dist/firefox && zip -qr ../horario-firefox-$VERSION.zip .)
echo "Built dist/horario-chromium-$VERSION.zip and dist/horario-firefox-$VERSION.zip"
