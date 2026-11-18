# Releasing Horario

Everyone with push access follows this procedure. Releases are built and published automatically by GitHub Actions when a version tag is pushed, so nobody uploads zips by hand.

## While working

- Make changes on a branch and open a pull request to `main`. The CI workflow runs the tests on every push and pull request.
- Every change that users would notice gets a line under `## [Unreleased]` in `CHANGELOG.md`, in one of these groups:
  - `### Added`: new features
  - `### Changed`: changes to existing behaviour
  - `### Fixed`: bug fixes
  - `### Removed`: removed features
- Write the line for colleagues who use the extension, not for developers: what they will see differently.

## Choosing the version number

Versions are `MAJOR.MINOR.PATCH` ([Semantic Versioning](https://semver.org/)):

| Change | Bump | Example |
|---|---|---|
| Only bug fixes | PATCH | 1.6.1 → 1.6.2 |
| New features, or changed behaviour that stays compatible | MINOR | 1.6.2 → 1.7.0 |
| A big change people must adjust to (e.g. rules change, data reset) | MAJOR | 1.7.0 → 2.0.0 |

## Making a release

1. Make sure `main` is up to date and the tests pass:
   ```sh
   git checkout main && git pull
   npm test
   ```
2. Set the new version in `manifest.json` (`"version"`). This is the only place the version is stored.
3. In `CHANGELOG.md`, rename `## [Unreleased]` to `## [X.Y.Z] - YYYY-MM-DD` and add a new empty `## [Unreleased]` above it.
4. Commit, tag and push:
   ```sh
   git commit -am "Release vX.Y.Z"
   git tag vX.Y.Z
   git push origin main vX.Y.Z
   ```
5. GitHub Actions (`.github/workflows/release.yml`) then:
   - checks that the tag matches `manifest.json` and that `CHANGELOG.md` has a section for that version;
   - runs the tests;
   - builds `horario-chromium-X.Y.Z.zip` and `horario-firefox-X.Y.Z.zip`;
   - publishes a GitHub release `vX.Y.Z` with both zips attached and that version's changelog section as the notes.

   If any check fails, no release is published. Fix the problem, delete the tag (`git tag -d vX.Y.Z && git push origin :refs/tags/vX.Y.Z`) and tag again.
6. Check the release on the repository's **Releases** page, then let colleagues know.

## Rules

- Never reuse or move a version tag once its release is published. Make a new version instead.
- Never edit an old changelog section to describe new changes.
- Do not commit `dist/`; release zips are built by GitHub Actions.
- Firefox needs a signed add-on for permanent installs: upload the Firefox zip to addons.mozilla.org as **unlisted** after each release (see README).

## Downloading an older version

Every release stays on the **Releases** page with its zips. To install an older version, download its zip and load it as described in the README.
