# Releasing Horario

Releases are automatic. When a pull request is merged into `main` and `CHANGELOG.md` has entries under `## [Unreleased]`, GitHub Actions publishes a new version. Nobody bumps versions, tags or uploads zips by hand.

## What you do: write the changelog entry

Every pull request with a change users would notice adds lines under `## [Unreleased]` in `CHANGELOG.md`, under one of these headings:

| Heading | Use for | Version bump |
|---|---|---|
| `### Breaking` | a big change people must adjust to (rules change, saved plans reset) | major: 1.7.0 → 2.0.0 |
| `### Added` | new features | minor: 1.7.0 → 1.8.0 |
| `### Changed` | changed behaviour | minor |
| `### Removed` | removed features | minor |
| `### Fixed` | bug fixes | patch: 1.7.0 → 1.7.1 |
| any other (e.g. `### Accessibility`) | | patch |

The biggest bump among the headings wins. Write each line for colleagues who use the extension: what they will see differently.

Pull requests with no user-visible change (tests, docs, refactoring) don't add changelog lines, and merging them doesn't make a release.

## What happens on merge

`.github/workflows/auto-release.yml` runs on every push to `main`:

1. `scripts/release.js` reads `## [Unreleased]`. If it is empty, it stops: no release.
2. It picks the next version from the headings (table above), sets it in `manifest.json`, and renames the Unreleased entries to `## [X.Y.Z] - date` (leaving a new empty `## [Unreleased]`).
3. The tests run and both zips are built. If the tests fail, nothing is published.
4. It commits "Release vX.Y.Z" to `main`, tags `vX.Y.Z`, and publishes a GitHub release with `horario-chromium-X.Y.Z.zip`, `horario-firefox-X.Y.Z.zip` and that version's changelog as the notes.
5. `scripts/sign-firefox.sh` uploads the Firefox build to addons.mozilla.org as an **unlisted** version, waits for the signed `.xpi`, and adds `horario-firefox-X.Y.Z.xpi` and `updates.json` to the release. Installed Firefox copies read `updates.json` from the latest release (the `update_url` in `manifest.json`) and update themselves.
6. `scripts/publish-chrome.sh` uploads `horario-chromium-X.Y.Z.zip` to the Chrome Web Store and submits it for review. When Google approves it (usually within a few days), Chrome updates installed copies.

After merging, run `git pull`: `main` now has the release commit.

To see what the next release would be before merging, run `node scripts/release.js --dry-run`.

## Several pull requests in one release

Every merge with changelog entries makes its own release. To ship several changes as one version, merge them into a branch first and open one pull request from it to `main`.

## Manual release (fallback)

If the automatic release ever can't be used, `.github/workflows/release.yml` still publishes a release for a hand-pushed tag:

1. Set `"version"` in `manifest.json`.
2. In `CHANGELOG.md`, rename `## [Unreleased]` to `## [X.Y.Z] - YYYY-MM-DD` and add a new empty `## [Unreleased]` above it.
3. `git commit -am "Release vX.Y.Z" && git tag vX.Y.Z && git push origin main vX.Y.Z`

It checks that the tag matches `manifest.json` and that the changelog has notes for that version.

## Firefox signing

Signing needs an addons.mozilla.org API key, stored as two repository secrets:

1. Sign in at https://addons.mozilla.org/developers/addon/api/key/ with the account that owns the Horario add-on and generate credentials.
2. In the GitHub repository, open **Settings → Secrets and variables → Actions** and add `AMO_JWT_ISSUER` (the JWT issuer) and `AMO_JWT_SECRET` (the JWT secret).

Without them the release is still published, with a warning, but Firefox doesn't get the new version. To sign a release afterwards (missing secrets, or signing failed), run the **Sign Firefox add-on** workflow from the Actions tab with its version. If addons.mozilla.org already has that version, download the signed file from the Developer Hub instead and upload it and a matching `updates.json` to the release by hand.

`update_url` points at `releases/latest/download/updates.json`, so Firefox can only fetch it while the repository is public.

## Chrome Web Store

The extension is in the Chrome Web Store as **unlisted**: only people with the link can find it. The first version was submitted by hand in the Developer Dashboard. After that, the release workflow uploads each version. It needs five repository secrets:

| Secret | Where it comes from |
|---|---|
| `CWS_EXTENSION_ID` | The item's ID in the Developer Dashboard (also the end of its store URL) |
| `CWS_PUBLISHER_ID` | Developer Dashboard, Account page: the publisher ID |
| `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET` | A Google Cloud OAuth client (see below) |
| `CWS_REFRESH_TOKEN` | Made once with that client (see below) |

To make the OAuth client and refresh token:

1. In https://console.cloud.google.com create a project (or pick one) and enable the **Chrome Web Store API**.
2. Under **Google Auth Platform**, set up the consent screen as **External** and add your Google account as a test user. Then, under **Audience**, click **Publish app**: while the app is in "Testing", refresh tokens expire after 7 days.
3. Under **Clients**, create an OAuth client of type **Web application** with the authorized redirect URI `https://developers.google.com/oauthplayground`. Its client ID and secret are `CWS_CLIENT_ID` and `CWS_CLIENT_SECRET`.
4. Open https://developers.google.com/oauthplayground, click the gear icon, tick **Use your own OAuth credentials** and enter the client ID and secret. In step 1, enter the scope `https://www.googleapis.com/auth/chromewebstore`, click **Authorize APIs** and sign in with the account that owns the store item. In step 2, click **Exchange authorization code for tokens**. The refresh token is `CWS_REFRESH_TOKEN`.

Without the secrets the release is still published, with a warning. To upload a release afterwards, run the **Publish to Chrome Web Store** workflow from the Actions tab with its version. The store only takes a version higher than the one it has, and can refuse a new upload while the previous one is still in review: run the workflow again once that review is done.

## Rules

- Don't edit `"version"` in `manifest.json` in pull requests; the release workflow sets it.
- Never reuse or move a version tag once its release is published. Make a new version instead.
- Never edit an old changelog section to describe new changes.
- Do not commit `dist/`; release zips are built by GitHub Actions.
- If `main` is ever protected with required reviews, the workflow can't push its release commit; allow GitHub Actions to bypass the rule or switch to the manual release.
- Don't upload Firefox versions to addons.mozilla.org by hand: the release workflow does it, and a version number can only be uploaded once.
- Don't upload Chrome versions to the Chrome Web Store by hand either: the release workflow does it.

## Downloading an older version

Every release stays on the **Releases** page with its zips. To install an older version, download its zip and load it as described in the README.
