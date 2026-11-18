#!/usr/bin/env node
/*
 * Prepares a release from CHANGELOG.md. Used by .github/workflows/auto-release.yml; see RELEASING.md.
 *
 *   node scripts/release.js            # bump version, update manifest.json + CHANGELOG.md, print version
 *   node scripts/release.js --dry-run  # only print what would be released
 *
 * Prints nothing (and changes nothing) when "## [Unreleased]" has no entries.
 * Version bump from the Unreleased headings:
 *   ### Breaking                         -> major
 *   ### Added / ### Changed / ### Removed -> minor
 *   anything else (### Fixed, ...)       -> patch
 * Writes the release notes to notes.md.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const changelogPath = path.join(root, 'CHANGELOG.md');
const manifestPath = path.join(root, 'manifest.json');
const dryRun = process.argv.includes('--dry-run');

const changelog = fs.readFileSync(changelogPath, 'utf8');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

const start = changelog.indexOf('## [Unreleased]');
if (start < 0) throw new Error('CHANGELOG.md has no "## [Unreleased]" section');
const bodyStart = changelog.indexOf('\n', start) + 1;
const next = changelog.indexOf('\n## [', bodyStart);
const bodyEnd = next < 0 ? changelog.length : next + 1;
const notes = changelog.slice(bodyStart, bodyEnd).trim();

if (!/^\s*[-*] /m.test(notes)) process.exit(0); // nothing to release

const headings = [...notes.matchAll(/^###\s+(.+)$/gm)].map((m) => m[1].trim().toLowerCase());
const bump = headings.includes('breaking') ? 'major'
  : headings.some((h) => ['added', 'changed', 'removed'].includes(h)) ? 'minor'
  : 'patch';

const [major, minor, patch] = manifest.version.split('.').map(Number);
const version = bump === 'major' ? `${major + 1}.0.0`
  : bump === 'minor' ? `${major}.${minor + 1}.0`
  : `${major}.${minor}.${patch + 1}`;

if (dryRun) {
  console.log(`${manifest.version} -> ${version} (${bump})\n\n${notes}`);
  process.exit(0);
}

const date = new Date().toISOString().slice(0, 10);
const updated = changelog.slice(0, bodyStart) + `\n## [${version}] - ${date}\n\n` + notes + '\n\n' + changelog.slice(bodyEnd).replace(/^\n+/, '');
fs.writeFileSync(changelogPath, updated);
manifest.version = version;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
fs.writeFileSync(path.join(root, 'notes.md'), notes + '\n');
console.log(version);
