# Horario: Odoo hours

A browser extension for Chromium browsers (Chrome, Edge, Brave) and Firefox. It adds a small button to Odoo that shows:

- hours worked so far this week
- time left to 40h
- the time you can leave on Friday
- the time to leave today to make 8h

It uses the same rules as the old MRL FRS timesheet app:

| Rule | Value |
|---|---|
| Counted time | 07:30–13:15 and 14:15–18:30. 13:15–14:15 never counts. Time outside these windows is *Excess*. |
| Core hours | 09:00–12:45 and 15:00–17:00 (Friday 15:00–16:00). Any time not covered is flagged. |
| Leave today at | when you reach 8h, but not before core hours end |
| Friday | earliest time that brings the week to 40h, not before 16:00 |
| Half day leave / WFH | 4h (09:00–13:00 or 14:30–18:30), merged with check-in times so it never counts twice |
| Full day leave / WFH | 8h |
| Time off from Odoo | approved and pending requests are read with their exact times; pending ones can be switched off |
| Casual leave | 15-minute steps, 0:30–2:00 a day, within core hours |
| Days not worked yet | estimated at 09:00–13:15 and 14:15–18:30 |

The rules are in `src/calc.js` (`DEFAULT_RULES`).

## Planning

Click any day in the panel to change it. Changes are saved only in your browser; Odoo is never changed.
- **Times:** edit or add check-in/check-out times. Leave a check-out empty and it is calculated.
- **Day type:** set a half or full day of leave or WFH.
- **Casual leave:** add a casual leave range.

"Reset to Odoo" undoes one day; "Reset week" undoes the whole week.

## Privacy

The extension runs only on `odoo.marlow-navigation.com` and `marlow-navigation.odoo.com`. It reads your own `weekly.attendance` records using the Odoo login already in your browser. Your planned changes are stored only in your browser's extension storage. Nothing is sent anywhere else.

## Install

Download the zips for the version you want from the repository's **Releases** page. Each release lists what changed in that version. To build them yourself, run `./build.sh`, which creates `dist/horario-chromium-<version>.zip` and `dist/horario-firefox-<version>.zip`.

**Chrome / Edge / Brave**
1. Unzip `horario-chromium-*.zip` into a folder you'll keep.
2. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and pick that folder.

**Firefox**
- To try it: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and pick `dist/firefox/manifest.json`. It is removed when Firefox restarts.
- To install it permanently: release Firefox only installs signed add-ons. Upload `horario-firefox-*.zip` to addons.mozilla.org as an **unlisted** add-on. It's free and private, and you get back a signed `.xpi` that anyone can install.

## Development

```sh
npm test       # rule tests (Node 18+)
./build.sh     # package for both browsers into dist/
```

- What changed in each version: [CHANGELOG.md](CHANGELOG.md)
- How to publish a new version: [RELEASING.md](RELEASING.md)
