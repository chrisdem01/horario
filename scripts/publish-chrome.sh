#!/bin/sh
# Uploads dist/horario-chromium-VERSION.zip to the Chrome Web Store and submits it for review.
# Once Google approves it, Chrome updates installed copies by itself.
#
# Usage: sh scripts/publish-chrome.sh VERSION   (after sh build.sh)
# Needs CWS_EXTENSION_ID, CWS_PUBLISHER_ID, CWS_CLIENT_ID, CWS_CLIENT_SECRET and CWS_REFRESH_TOKEN.
set -e
cd "$(dirname "$0")/.."
VERSION="$1"
if [ -z "$VERSION" ]; then echo "Usage: sh scripts/publish-chrome.sh VERSION" >&2; exit 1; fi
for v in CWS_EXTENSION_ID CWS_PUBLISHER_ID CWS_CLIENT_ID CWS_CLIENT_SECRET CWS_REFRESH_TOKEN; do
  eval "val=\${$v}"
  if [ -z "$val" ]; then
    echo "::warning::$v is not set: $VERSION was not uploaded to the Chrome Web Store."
    exit 0
  fi
done

ZIP="dist/horario-chromium-$VERSION.zip"
EXTENSION_ID="$CWS_EXTENSION_ID" PUBLISHER_ID="$CWS_PUBLISHER_ID" \
CLIENT_ID="$CWS_CLIENT_ID" CLIENT_SECRET="$CWS_CLIENT_SECRET" REFRESH_TOKEN="$CWS_REFRESH_TOKEN" \
  npx --yes chrome-webstore-upload-cli@4 --source "$ZIP" --max-await-in-progress 600
echo "Uploaded $ZIP to the Chrome Web Store and submitted it for review"
