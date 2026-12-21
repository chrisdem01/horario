#!/bin/sh
# Signs dist/firefox on addons.mozilla.org (unlisted) and adds the signed .xpi and updates.json
# to the GitHub release vVERSION. Firefox reads updates.json (manifest.json's update_url) and
# installs new versions by itself.
#
# Usage: sh scripts/sign-firefox.sh VERSION   (after sh build.sh, with the release already created)
# Needs AMO_JWT_ISSUER and AMO_JWT_SECRET (addons.mozilla.org API key) and GH_TOKEN.
set -e
cd "$(dirname "$0")/.."
VERSION="$1"
if [ -z "$VERSION" ]; then echo "Usage: sh scripts/sign-firefox.sh VERSION" >&2; exit 1; fi
if [ -z "$AMO_JWT_ISSUER" ] || [ -z "$AMO_JWT_SECRET" ]; then
  echo "::warning::AMO_JWT_ISSUER/AMO_JWT_SECRET are not set: the Firefox add-on was not signed and Firefox will not update to $VERSION."
  exit 0
fi

rm -rf dist/signed
npx --yes web-ext@8 sign \
  --channel=unlisted \
  --source-dir=dist/firefox \
  --artifacts-dir=dist/signed \
  --api-key="$AMO_JWT_ISSUER" \
  --api-secret="$AMO_JWT_SECRET" \
  --approval-timeout=900000

SIGNED=$(ls dist/signed/*.xpi | head -1)
XPI="dist/horario-firefox-$VERSION.xpi"
mv "$SIGNED" "$XPI"

REPO="${GITHUB_REPOSITORY:-chrisdem01/horario}"
HASH=$(sha256sum "$XPI" | cut -d' ' -f1)
ID=$(node -p "require('./manifest.json').browser_specific_settings.gecko.id")
node -e '
const [id, version, link, hash] = process.argv.slice(1);
const updates = { addons: { [id]: { updates: [{ version, update_link: link, update_hash: "sha256:" + hash }] } } };
require("fs").writeFileSync("dist/updates.json", JSON.stringify(updates, null, 2) + "\n");
' "$ID" "$VERSION" "https://github.com/$REPO/releases/download/v$VERSION/horario-firefox-$VERSION.xpi" "$HASH"

gh release upload "v$VERSION" "$XPI" dist/updates.json --clobber
echo "Signed $XPI and published updates.json for $VERSION"
