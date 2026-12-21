# Horario: Odoo hours

A browser extension for Chromium browsers (Chrome, Edge, Brave) and Firefox. It adds a small button to Odoo that shows:

- hours worked so far this week
- time left to 40h
- the earliest time you can finish on your last open day (Friday, or earlier when the days after it are off)
- the earliest time you can finish today to make 8h

The button itself shows the finish time (for example "Finish Fri 12:45"). A purple dot and "draft" mean the number includes changes you made in the planner.

It uses the same rules as the old MRL FRS timesheet app:

| Rule | Value |
|---|---|
| Counted time | 07:30–13:15 and 14:15–18:30. 13:15–14:15 never counts. Time outside these windows is *Excess*. |
| Core hours | 09:00–12:45 and 15:00–17:00 (Friday 15:00–16:00). Any time not covered is flagged. |
| Earliest finish today | when you reach 8h, but not before core hours end |
| Week total | The real sum of your plan: estimated days count their normal end, so a plain week shows 42h 30m. The last open day is never cut to reach 40h. |
| Last open day | Friday, or the last earlier weekday that isn't a full day off. The earliest time that brings the week to 40h, not before core hours end (16:00 on Friday) |
| Half day leave / WFH | 4h (09:00–13:00 or 14:30–18:30), merged with check-in times so it never counts twice |
| Full day leave / WFH | 8h |
| Time off from Odoo | approved and pending requests are read with their exact times; pending ones can be switched off |
| Casual leave | 15-minute steps, 0:30–2:00 a day, within core hours |
| Days not worked yet | estimated at 09:00–13:15 and 14:15–18:30 |

The rules are in `src/calc.js` (`DEFAULT_RULES`).

## Planning

Click any day in the panel to change it. Changes are saved only in your browser; Odoo is never changed.
- **Earliest finish:** every open day shows the earliest time you can leave. On the last open day it reaches 40h for the week, on the others 8h. An empty check-out is calculated to this time. If you drafted a check-out, the suggestion is shown next to it ("your draft leaves at 17:20") and your draft stays as drafted in the totals; "Use 17:00" fills it in as a draft that then stays fixed.
- **Times:** add check-in/check-out times. Leave a check-out empty and it is calculated. When you add a time on a day with casual leave at the start or end of the day, the new time is pre-filled around it: it starts when a casual leave at the start ends, and ends where a casual leave at the end begins. Once you have checked in today, a draft can't change time that has already passed: your check-in stands and the finish time is calculated from it. Only the check-out and anything still ahead stay editable. Times you checked in and out at in Odoo are locked: they can't be changed or removed. A check-in that is still open can get its check-out.
- **Day type:** set a half or full day of leave or WFH, unless Odoo already has time off that day. A full day off counts exactly 8h, so no custom times or casual leave can be added to it. Only possible choices are listed: if you checked in this morning you can't take the morning off, and the same for the afternoon. Time off from Odoo is locked, and new times stay in the part of the day you work: after a morning off they start at 14:15, after an afternoon off they end by 13:15, and on a full day off none can be added.
- **Casual leave:** choose a start time and a length. Only valid choices are offered, and it can't be placed on a part of the day that is already time off in Odoo. If Odoo already has casual leave that day it is locked, because a day has one casual leave.

Days that are finished can't be planned: what Odoo recorded can't be changed there.

Approved time off from Odoo is final: the day is tinted green with a lock and an "Approved" label. A full approved day has nothing left to plan. Requested leave that is not approved yet keeps a dashed outline.

Your changes are marked "draft": they are only on your screen and never reach Odoo. Durations are written like `6h 19m`, clock times like `17:00`.

Drafts are saved as you go. Each change shows a message that says what changed (for example "Thu 10 Dec: casual leave 15:30–16:30 added"). Messages stack, can be dismissed with ✕ or "Clear all", and fade out by themselves. Undo, on the latest message and in the banner, takes back the last change (press it again to go further back). "Reset to Odoo" in the day's editor discards that day's draft, and "Reset week" in the banner discards the whole week. Resets can be undone too. Drafts are removed automatically once a day is finished: when it is over, or when Odoo has your final check-out today.

## Privacy

The extension runs only on `odoo.marlow-navigation.com` and `marlow-navigation.odoo.com`. It reads your own `weekly.attendance` records using the Odoo login already in your browser. Your planned changes are stored only in your browser's extension storage. Nothing is sent anywhere else.

## Install

Download the zips for the version you want from the repository's **Releases** page. Each release lists what changed in that version. To build them yourself, run `./build.sh`, which creates `dist/horario-chromium-<version>.zip` and `dist/horario-firefox-<version>.zip`.

**Chrome / Edge / Brave**
- Install it from the Chrome Web Store (it is unlisted: ask for the link). Chrome then updates it by itself. Edge and Brave can install Chrome Web Store extensions too.
- Or load it unpacked, for development: unzip `horario-chromium-*.zip` (or use `dist/chromium`), open `chrome://extensions` (or `edge://extensions`), turn on **Developer mode**, click **Load unpacked** and pick that folder.

**Firefox**
- To try it: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and pick `dist/firefox/manifest.json`. It is removed when Firefox restarts.
- To install it permanently: download `horario-firefox-<version>.xpi` from the latest release on the **Releases** page and open it in Firefox (or drag it onto a Firefox window), then confirm. It is signed by addons.mozilla.org as an unlisted add-on.
- Updates are automatic: Firefox checks for new versions about once a day and installs them. To check now, open `about:addons`, click the gear icon and choose **Check for Updates**. Versions 1.13.0 and earlier can't update themselves: install the `.xpi` once by hand to switch to automatic updates.

## Development

```sh
npm test       # rule tests (Node 18+)
./build.sh     # package for both browsers into dist/
npm run hooks  # once per clone: rebuild dist/ after every pull, rebase or branch switch
```

Your browser runs the copy in `dist/`, not the source, so after pulling you must rebuild it. `npm run hooks` points git at `.githooks/`, which runs `./build.sh` after `git pull`, `git rebase` and branch switches. Then reload the extension in the browser and refresh the Odoo tab.

To see the panel without an Odoo account, open `preview/index.html` in a browser. It runs the real code against sample data for the current week.

- What changed in each version: [CHANGELOG.md](CHANGELOG.md)
- What data it reads (it stays in your browser): [PRIVACY.md](PRIVACY.md)
- How to publish a new version: [RELEASING.md](RELEASING.md)
