#!/bin/sh
# Rebuilds dist/ so a browser that loaded dist/chromium or dist/firefox runs the code just pulled.
# Called by the other hooks in this folder. Never fails the git command.
cd "$(git rev-parse --show-toplevel)" || exit 0
if ! command -v node >/dev/null 2>&1; then
  echo "Horario: node not found, dist/ was not rebuilt."
  exit 0
fi
if sh build.sh >/dev/null; then
  echo "Horario: dist/ rebuilt ($(node -p "require('./manifest.json').version")). Reload the extension and refresh the Odoo tab."
else
  echo "Horario: build.sh failed, dist/ is out of date."
fi
exit 0
