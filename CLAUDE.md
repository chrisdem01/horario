# Horario

Browser extension (Manifest V3, Chromium + Firefox) that adds an hours panel to Marlow's Odoo. It recreates the rules of the old MRL FRS Vaadin timesheet app on top of Odoo attendance and time-off data. See README.md for the user-facing rules.

## Layout

- `src/calc.js`: all rules, pure functions, no DOM or network. `DEFAULT_RULES` holds every time and limit. Tested by `test/calc.test.js`.
- `src/odoo.js`: Odoo JSON-RPC from the content script, and conversion of Odoo rows into per-day calc inputs.
- `src/panel.js`: floating button and panel (shadow DOM), planner editor, saved plans/settings in `storage.local`.
- `popup/`: toolbar popup that opens the panel or explains what is blocking it.
- `build.sh`: builds `dist/` and the two zips. Chromium manifest drops `browser_specific_settings`.

## Rules (decided with the users; don't change without asking)

- Hours = time inside 07:30–13:15 and 14:15–18:30. 13:15–14:15 never counts. Presence outside the windows is Excess.
- Weekly target 40h, daily 8h. The weekly finish time is on the last open day: the last weekday that is not a full day off (leave or WFH, planned or from Odoo) and still has an end that can change. Usually Friday. If no day has an estimated end left, it is the last day with a drafted check-out; that draft stays as drafted in the totals, and the suggestion says when to leave to reach the target. It is the earliest time reaching 40h, never before core end. That time is only a suggestion: the week total is the real sum of the plan, so the finish day keeps its normal end in the totals and is never cut to 40h.
- Core hours 09:00–12:45 and 15:00–17:00 (Friday 15:00–16:00). "Leave at" times never before core end unless leave covers it.
- Casual leave: 15-minute steps, 0:30–2:00, one continuous block per day, inside core hours.
- Half/full day leave or WFH are time ranges (09:00–13:00, 14:30–18:30), merged with presence. No 8h cap per day: early office time plus a half day WFH can exceed 8h.
- Planner locks: check-ins/check-outs recorded in Odoo can't be changed or removed. Time off from Odoo can't be changed; new times start at 14:15 after a morning off, end by 13:15 after an afternoon off, and can't be added on any full day off (from Odoo or chosen in the planner; a full day counts exactly 8h, so no custom times or casual leave on top). Casual leave from Odoo can't be changed and blocks adding another that day (one casual block per day). Finished days (over, or checked out for good today) can't be planned. Today, once checked in, a draft can't change time that has already passed: the recorded check-in stands and stays open (so the finish time is still calculated), and only drafts still ahead stay.
- Leave of any kind must never be counted twice: everything is merged as time ranges before counting.

## Odoo data (learned from real responses)

- Attendance: `weekly.attendance` `web_search_read`. One row per check-in/check-out pair, so a day has zero or many rows; match rows by `date`.
- Time off: `hr.leave` `search_read`. `date_from`/`date_to` are UTC; convert with the user's tz (Cyprus is UTC+3 in summer, UTC+2 in winter). Odoo uses the counting windows: full day 07:30–18:30, half days 07:30–13:15 / 14:15–18:30. Multi-day leaves span weekends and weeks; split per local day.
- States: `validate` = approved; `confirm`, `validate1` = pending (counted when "Count pending requests" is on); `refuse`, `cancel` ignored.
- `time_off_hours` on attendance is only a fallback (e.g. public holidays without a leave request).
- Odoo hosts: `odoo.marlow-navigation.com`, `marlow-navigation.odoo.com` (listed in `manifest.json` and `popup/popup.js`).

## Privacy and identity

- All requests run in the user's own Odoo tab with their own session. The user id comes from `/web/session/get_session_info`. Never hardcode a uid, company id, cookie or anyone's data, and never paste curl commands containing `session_id` into the repo.

## Working on it

- `.githooks/` rebuilds `dist/` after pull, rebase and branch switch (enabled per clone with `npm run hooks`). Hooks must never fail the git command.
- Run `npm test` after any change to rules; add a test for every rule or Odoo data case.
- Typing in the shadow DOM must not leak to Odoo: key events are stopped at the shadow root.
- Every user-visible change gets a line under `## [Unreleased]` in CHANGELOG.md, under the heading that matches it (`Breaking` = major, `Added`/`Changed`/`Removed` = minor, anything else = patch). The heading decides the next version, so choose it carefully.
- Releases are automatic on merge to `main` (`.github/workflows/auto-release.yml` + `scripts/release.js`); see RELEASING.md. Don't bump `manifest.json` version, tag, or build release zips by hand in pull requests. When asked to "make a release", get the change merged to `main` with changelog entries; `node scripts/release.js --dry-run` shows what will be released.
- Firefox is signed on addons.mozilla.org (unlisted) by `scripts/sign-firefox.sh` in the release workflow, which also publishes `updates.json`. Keep `gecko.update_url` in `manifest.json`; never upload versions to AMO by hand.
- Chrome: the release workflow uploads the Chromium zip to the Chrome Web Store (unlisted) with `scripts/publish-chrome.sh`. Keep PRIVACY.md true whenever the extension starts reading or storing something new.
