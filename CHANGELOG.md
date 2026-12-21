# Changelog

All notable changes to Horario. Each version has a section here; its text becomes the GitHub release notes.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions: [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.14.0] - 2026-12-21

### Added

- The extension has its own icon (a clock with an hours arc) in the toolbar and on the extensions page.
- Firefox: the add-on now updates itself. Install the signed `.xpi` from the release page once; after that Firefox installs new versions automatically.

## [1.13.0] - 2026-12-15

### Changed
- The week total is now the real sum of your plan. Before, the last open day was cut at the earliest finish, so a plan a little over 40h (up to 2h 30m over) was shown as exactly 40h. Now the last day keeps its normal end in the total, for example 42h 30m for a plain week or 44h with a 10h Monday. The earliest finish is still suggested: on the last open day's row ("earliest finish 16:00"), on the finish card, in the day's editor and on the corner button. The shortfall warnings work as before, and are based on leaving as late as possible.

## [1.12.1] - 2026-12-10

### Fixed
- A check-out you type for today is kept again. Since 1.12.0, recorded check-ins keep their seconds, so a time you typed (for example 17:35 after a check-in at 08:32:40) no longer matched the recorded check-in. The planner then removed it with "Your draft … was replaced by what Odoo recorded". Typed times now match the recorded check-in by minute, and the recorded time keeps its seconds.

## [1.12.0] - 2026-12-10

### Changed
- Hours now count the exact seconds of your recorded check-ins and check-outs, like Odoo does, instead of cutting them to whole minutes first. For example 07:38:50–17:03:10 is 8h 24m in both (the plugin showed 8h 25m before). Times are still shown as whole minutes, cut off like a clock (07:38:50 shows as 07:38).

## [1.11.0] - 2026-12-01

### Changed
- Planner: when you add a time on a day with casual leave at the start or the end of the day, the new time is pre-filled around it. After a casual leave at the start (for example 09:00–10:00) the new time starts at 10:00; with a casual leave at the end (for example 16:00–17:00) the new time ends at 16:00. This also applies to casual leave from Odoo, and after a morning off the new time starts at 14:15. The "Using a standard day" note says where the day starts and ends in these cases.

## [1.10.0] - 2026-11-30

### Added
- Undo for drafts. Drafts are still saved as you go, and every change now shows a short message that says exactly what changed, for example "Thu 10 Dec: casual leave 15:30–16:30 added" or "Wed 9 Dec: check-out set to 17:00". Messages stack when changes follow one another (up to four), each can be dismissed with ✕, "Clear all" removes them, and they disappear by themselves after a few seconds. Undo takes back the latest change; press it again to go further back (up to 20 changes while the panel is open). The banner also has an Undo while there is something to undo.
- Resetting a day or the whole week can be undone too, so a reset is never a one-way door. The reset itself stays in the day's editor ("Reset to Odoo", after "Done") and in the banner ("Reset week"), not on the row, so it can't be clicked by mistake.

## [1.9.2] - 2026-11-30

### Fixed
- Friday core hours are 15:00–16:00 again. The Friday change in 1.9.1 (core hours to 17:00 and leaving at 16:00 counting as covered when the week reaches 40h) was not a valid rule and is removed. Casual leave on Friday can again only be placed until 16:00 (latest start 15:30), and the note under the table says "Friday until 16:00" again. The fix for full days off from 1.9.1 stays.

## [1.9.1] - 2026-11-30

### Fixed
- A full day off (leave or WFH you choose in the planner) no longer accepts custom times or casual leave, because they were added on top of the 8h of the day and the total came out too high. If you already drafted times or casual leave on that day, they are removed with a message when you choose the full day off. Half days still allow extra time.
- Friday core hours are 15:00–17:00 like the other days, not 15:00–16:00. You can now choose casual leave on Friday until 17:00 (latest start 16:30). Leaving at 16:00 on Friday still counts as covering core hours when the week reaches 40h; if it doesn't, 16:00–17:00 is flagged as not covered. The earliest Friday finish time is unchanged (never before 16:00).

## [1.9.0] - 2026-11-26

### Changed
- A day with a drafted check-out still gets its finish time: the card shows the earliest time to leave and your draft next to it (for example "to reach 40h · draft 17:20"), the corner button says when to leave instead of "17m short", the day's row says "Your draft leaves at 17:20: 17m short of 40h. Leave at 17:37 or later", and "Use 17:37" fills it in. Your draft stays as drafted in the totals.
- Planner: casual leave from Odoo (approved or pending) is locked: it shows as a label with a lock, and no other casual leave can be added that day, because a day has one casual leave. Days that are finished can't be opened in the planner any more, since what Odoo recorded can't be changed there.
- Your changes in the planner are now called "draft" instead of "what-if": a "draft" tag on the day, "draft" with a purple dot on the corner button, and "Draft: only on your screen, not in Odoo" as the explanation. The warning now says "The week adds up to …" instead of "The plan adds up to …".

### Fixed
- A draft for today no longer changes time that has already passed once you have checked in. If you drafted 09:00–17:41 and then checked in at 09:58, the day shows your recorded check-in, and the finish time is calculated again from it, instead of a separate draft that counted the time before you arrived. A draft that is entirely in the past is removed, and only the part still ahead is kept. A message in the day's editor says what changed.

## [1.8.0] - 2026-11-26

### Added
- Planner: each open day shows its own "Earliest finish" in its editor, so you don't need to type a check-out to find it out. The last open day shows the time that reaches 40h for the week, the other days the time that reaches 8h. Leaving the check-out empty uses this time, or press "Use 17:00" to fill it in as a what-if. That time then stays fixed and no longer follows your other days. When the last open day is not Friday, its row is tagged "finish day".
- A warning on the last open day when the week can't reach 40h even if you leave as late as possible, for example "11h short of 40h, even leaving at 18:30". When no day is left to adjust (every remaining day is fixed, or the week is over), the warning goes on the last working day and says what the plan adds up to, for example "The plan adds up to 39h 19m, 41m short of 40h".
- The finish-time card follows the last open day. If you plan Thursday and Friday as WFH or leave, it shows "Finish Wednesday at" with the time you can leave to reach 40h. Days off in Odoo count too, and so do days you planned with fixed times.

### Changed
- What-ifs are removed once a day is finished, so what Odoo recorded is what you see. A day is finished when it is over, or when you have checked out for good today (every check-in has a check-out, and the last one is at or after the time you must stay until, or the counted day has ended at 18:30). Earlier days are cleaned up everywhere, not only on the week you are looking at.
- The corner button now shows when you can finish (for example "Finish Fri 12:45") instead of a countdown of hours. It is the same number as the finish card and includes approved leave ahead. When you are planning, a purple dot and "what-if" show that the number includes your changes. It says "41m short" when the plan can't reach 40h, "On track" when a fixed plan reaches it, and "Week done" at 40h.

## [1.7.0] - 2026-11-18

### Added
- Approved time off from Odoo is shown as final: the day is tinted green with a lock and an "Approved" label, apart from days still open to plan. A full approved day has nothing left to plan, so it can't be opened. Requested (pending) leave keeps its dashed look and stays marked as not final.
- Planner: when a time is moved or removed because of time off in Odoo, a message says what changed and why (for example "08:00 was moved to 14:15").
- "Left to 40h" also shows what is left when today's open check-in is counted.
- A "This week" button when you are looking at another week, a loading skeleton instead of plain text, and a "Try again" button when Odoo can't be reached.

### Changed
- Cards renamed so "leave" only means time off: "Friday leave" is now "Finish Friday at" and "Leave today at" is now "Earliest finish today". The four cards always stay in the same places.
- Durations are written like "6h 19m" and clock times like "17:00", so the two can't be mixed up.
- Planner: times you checked in at (and checked out at) in Odoo can no longer be changed or removed, and show a lock. You can still add more time, and set the check-out of a check-in that is still open.
- Planner: time off from Odoo (approved or pending) is locked and shown as a label with a lock instead of a greyed-out list. New times stay in the part of the day you are working: after a morning off they start at 14:15, after an afternoon off they end by 13:15, and on a full day off none can be added.
- Planner: only day types that are possible are offered. If you checked in this morning, morning off and full day off are not listed (and likewise for the afternoon); if you were in both halves, no leave is offered and the planner says why. A leave you chose earlier is removed, with a message, if your check-ins now rule it out. Weekends no longer show day type or casual leave.
- Planner: casual leave is chosen with a start time and a length that only offers valid choices (15-minute steps, 30 minutes to 2 hours, inside core hours and outside time off). It is added with "+ Add casual leave".
- Planner: explanations are in small (i) tooltips that float over the panel instead of pushing the rows down, and the rest is under "How leave is counted".
- Planner: "Done" is now the main button and comes first; "Reset to Odoo" is a secondary button after it.
- Your changes in the planner are called "what-if" to make clear Odoo is not changed.
- "Count pending requests" moved above the table. Small text is a little larger and estimated times are easier to read.
- A check-in with no check-out on a day with the afternoon off is now assumed to end at 13:15 instead of 18:30.

### Fixed
- Planner: typing a time no longer stops after the first digit. The panel used to redraw after every digit and take focus away from the field. Times are now saved when you leave the field or press Enter.

### Accessibility
- Days are real buttons: reachable with Tab, opened with Enter or Space, and focus stays where you were after the panel redraws. The panel is announced as a dialog, closes with Esc and returns focus to the button, and has a visible focus ring.

## [1.6.1] - 2026-11-18

### Fixed
- Typing times in the planner no longer opens Odoo's search bar. On list and kanban screens, Odoo treated those key presses as "type to search".

## [1.6.0] - 2026-11-17

### Added
- Runs on `marlow-navigation.odoo.com` as well as `odoo.marlow-navigation.com`.

## [1.5.2] - 2026-11-16

### Changed
- Half and full days from Odoo time off are now recognised by how much of the morning (07:30–13:15) and afternoon (14:15–18:30) they cover, instead of by length. A morning half day is no longer at risk of counting as a full day, and 2h of casual leave stays casual.

## [1.5.1] - 2026-11-16

### Fixed
- Leave spanning several days: a first or last day that is only partly taken now counts as a half day, not a full day. Weekends inside the leave are not counted.
- Public holidays (time off in Odoo without a leave request) count again.

## [1.5.0] - 2026-11-16

### Added
- Pending time-off requests (not yet approved) count by default and are marked "pending".
- "Count pending requests" switch to see the week with approved time off only.

### Changed
- A full or half day of leave shows as one label instead of one per half.

## [1.4.0] - 2026-11-16

### Added
- Reads your time off from Odoo (`hr.leave`) with exact times, so leave counts at the right time and is never counted twice.
- Pending requests shown separately from approved ones.

## [1.3.0] - 2026-11-16

### Changed
- Half and full days are time ranges (09:00–13:00, 14:30–18:30) instead of flat +4h/+8h, so leave already in Odoo's times is not counted twice.
- Odoo time-off hours under 3h are shown for information only, since approved leave is already in the check-out times.

## [1.2.0] - 2026-11-16

### Added
- Planner: click a day to change times, mark half or full day leave/WFH, or add casual leave (15-minute steps, 0:30–2:00, within core hours).
- Warnings when core hours (09:00–12:45, 15:00–17:00, Friday until 16:00) aren't covered.

### Changed
- "Leave today at" and "Friday leave" are never earlier than the end of core hours.

## [1.1.0] - 2026-11-16

### Added
- Toolbar button that opens the panel or explains what is stopping it (tab needs reloading, site access not granted).

### Changed
- Any number of check-in/check-out rows per day, not just four.

## [1.0.0] - 2026-11-16

### Added
- First version: hours worked, time left to 40h, Friday leaving time and "leave today at" on Odoo, using the old FRS timesheet rules (counting from 07:30).
