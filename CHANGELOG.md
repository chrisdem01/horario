# Changelog

All notable changes to Horario. Each version has a section here; its text becomes the GitHub release notes.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions: [Semantic Versioning](https://semver.org/).

## [Unreleased]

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
