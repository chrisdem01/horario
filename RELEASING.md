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

## Rules

- Don't edit `"version"` in `manifest.json` in pull requests; the release workflow sets it.
- Never reuse or move a version tag once its release is published. Make a new version instead.
- Never edit an old changelog section to describe new changes.
- Do not commit `dist/`; release zips are built by GitHub Actions.
- If `main` is ever protected with required reviews, the workflow can't push its release commit; allow GitHub Actions to bypass the rule or switch to the manual release.
- Firefox needs a signed add-on for permanent installs: upload the Firefox zip to addons.mozilla.org as **unlisted** after each release (see README).

## Downloading an older version

Every release stays on the **Releases** page with its zips. To install an older version, download its zip and load it as described in the README.
