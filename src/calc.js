/*
 * Horario: hours calculation.
 *
 * Same rules as the old MRL FRS timesheet (MrlFrsRecord.java / TimesheetGridView.java),
 * generalised to any number of check-in/check-out rows per day (what Odoo returns),
 * plus day types (half/full day leave or WFH), casual leave and core-hours checks.
 *
 * Core rule: only time inside the counting windows (07:30-13:15 and 14:15-18:30) counts
 * as Hours. Time in the office outside those windows is Excess.
 *
 * Times are minutes since midnight. No DOM or network code here.
 */
(function (root) {
  'use strict';

  const DEFAULT_RULES = {
    countFrom: '07:30',            // earliest time that counts (07:45 in the old app)
    morningEnd: '13:15',           // morning counting stops here
    afternoonStart: '14:15',       // afternoon counting starts here
    countUntil: '18:30',           // latest time that counts; also the assumed departure
    coreMorningStart: '09:00',     // core hours: must be present or on leave
    coreMorningEnd: '12:45',
    coreAfternoonStart: '15:00',
    coreAfternoonEnd: '17:00',     // Monday-Thursday
    coreAfternoonEndFriday: '16:00',
    defaultIn: '09:00',            // assumed arrival on days not yet worked
    dailyTarget: '08:00',
    weeklyTarget: '40:00',
    // Half/full day leave or WFH as time ranges (4h each), like the old app. Being ranges rather
    // than flat credits, they merge with Odoo's times: leave already reflected there is never counted twice.
    leaveMorningIn: '09:00',
    leaveMorningOut: '13:00',
    leaveAfternoonIn: '14:30',
    leaveAfternoonOut: '18:30',
    casualMinMinutes: 30,
    casualMaxMinutes: 120,
    casualStepMinutes: 15,
    mergeGapMinutes: 5,            // check-out and check-in this close together count as one
    fullDayLeaveHours: 6,          // fallback only (no leave request read): time_off_hours at or above this = full day
    halfDayLeaveHours: 3,          // ... at or above this = half day; below = casual leave
    countPending: true,            // count time off requested but not yet approved
  };

  const DAY_TYPES = {
    normal: 'Normal day',
    'half-am': 'Half day: morning off',
    'half-pm': 'Half day: afternoon off',
    full: 'Full day off',
  };

  const toMin = (t) => {
    if (t == null || t === '') return null;
    if (typeof t === 'number') return t;
    const [h, m] = String(t).split(':').map(Number);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
  };

  const fmt = (min) => {
    if (min == null) return '';
    const sign = min < 0 ? '-' : '';
    const a = Math.abs(Math.round(min));
    return sign + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0');
  };

  function compileRules(overrides) {
    const merged = { ...DEFAULT_RULES, ...(overrides || {}) };
    const R = {};
    for (const [k, v] of Object.entries(merged)) {
      R[k] = typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v) ? toMin(v) : v;
    }
    return R;
  }

  const coreWindows = (weekday, R) => [
    [R.coreMorningStart, R.coreMorningEnd],
    [R.coreAfternoonStart, weekday === 4 ? R.coreAfternoonEndFriday : R.coreAfternoonEnd],
  ];

  const overlap = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));

  function union(blocks) {
    const sorted = blocks.filter((b) => b && b.in != null && b.out != null && b.out >= b.in)
      .map((b) => [b.in, b.out]).sort((x, y) => x[0] - y[0]);
    const out = [];
    for (const [s, e] of sorted) {
      const last = out[out.length - 1];
      if (last && s <= last[1]) last[1] = Math.max(last[1], e);
      else out.push([s, e]);
    }
    return out;
  }

  function counted(blocks, R) {
    let total = 0;
    for (const [s, e] of union(blocks)) {
      total += overlap(s, e, R.countFrom, R.morningEnd) + overlap(s, e, R.afternoonStart, R.countUntil);
    }
    return total;
  }

  const present = (blocks) => union(blocks).reduce((a, [s, e]) => a + (e - s), 0);

  // Parts of [s, e] not covered by the (sorted, merged) `covered` ranges.
  function uncovered([s, e], covered) {
    const gaps = [];
    let cur = s;
    for (const [a, b] of covered) {
      if (b <= cur) continue;
      if (a >= e) break;
      if (a > cur) gaps.push([cur, Math.min(a, e)]);
      cur = Math.max(cur, b);
      if (cur >= e) break;
    }
    if (cur < e) gaps.push([cur, e]);
    return gaps;
  }

  function casualErrors(c, weekday, R) {
    if (!c || c.in == null || c.out == null) return ['Enter a start and an end time.'];
    const errors = [];
    const len = c.out - c.in;
    if (c.in % R.casualStepMinutes || c.out % R.casualStepMinutes) errors.push(`Use ${R.casualStepMinutes}-minute steps (e.g. 09:00, 09:15).`);
    if (len < R.casualMinMinutes) errors.push(`Minimum is ${fmt(R.casualMinMinutes)}.`);
    if (len > R.casualMaxMinutes) errors.push(`Maximum is ${fmt(R.casualMaxMinutes)} a day.`);
    const core = coreWindows(weekday, R);
    if (!core.some(([s, e]) => c.in >= s && c.out <= e)) {
      errors.push(`Must be within core hours: ${core.map(([s, e]) => fmt(s) + '–' + fmt(e)).join(' or ')}.`);
    }
    return errors;
  }

  // Latest core time you must stay until (or the start of casual leave that covers the end of core hours).
  function departureFloor(day, R) {
    const core = coreWindows(day.weekday, R);
    const end = day.dayType === 'half-pm' ? core[0][1] : core[1][1];
    const c = casualRanges(day).find((x) => x.out >= end && x.in < end);
    return c ? c.in : end;
  }

  /*
   * Odoo time off (hr.leave) for one day, as local ranges { in, out, state, name }.
   * Approved ('validate') leaves count. Requested ones ('confirm', 'validate1') count too when
   * R.countPending is on (flagged as pending), otherwise they are only listed.
   * Odoo uses the counting windows for leave: morning 07:30-13:15, afternoon 14:15-18:30.
   * A half counts as taken when the leave covers more than the casual-leave maximum (2h) of it;
   * both halves = full day; neither = casual leave at its exact times.
   */
  const PENDING_STATES = ['confirm', 'validate1'];

  function classifyLeaves(leaves, R) {
    const half = { am: null, pm: null }; // null = none; true = only pending leaves; false = an approved one
    const mark = (k, pending) => { half[k] = half[k] === null ? pending : half[k] && pending; };
    const exact = [];
    const notCounted = [];
    const names = [];
    for (const l of leaves) {
      const pending = l.state !== 'validate';
      if (pending && !(R.countPending && PENDING_STATES.includes(l.state))) { notCounted.push(l); continue; }
      // Multi-day leaves arrive split per calendar day (e.g. 13:00-24:00 on the first day), so
      // only the part inside the working day decides full / half / casual.
      const from = Math.max(l.in, R.countFrom);
      const to = Math.min(l.out, R.countUntil);
      if (to <= from) continue;
      if (!names.includes(l.name)) names.push(l.name);
      const amCover = overlap(from, to, R.countFrom, R.morningEnd);
      const pmCover = overlap(from, to, R.afternoonStart, R.countUntil);
      const takesAm = amCover > R.casualMaxMinutes;
      const takesPm = pmCover > R.casualMaxMinutes;
      if (takesAm) mark('am', pending);
      if (takesPm) mark('pm', pending);
      if (!takesAm && !takesPm) exact.push({ in: from, out: to, leave: true, odoo: true, pending, name: l.name });
    }
    const am = half.am !== null;
    const pm = half.pm !== null;
    const dayType = am && pm ? 'full' : am ? 'half-am' : pm ? 'half-pm' : 'normal';
    const dayTypePending = (!am || half.am) && (!pm || half.pm) && (am || pm);
    return { dayType, dayTypePending, exact, pending: notCounted, names };
  }

  // Casual-type leave ranges with known times (entered in the planner or from Odoo).
  const casualRanges = (day) => [...(day.casual ? [day.casual] : []), ...day.odooLeaves];

  function leaveBlocks(dayType, R) {
    const am = { in: R.leaveMorningIn, out: R.leaveMorningOut, leave: true };
    const pm = { in: R.leaveAfternoonIn, out: R.leaveAfternoonOut, leave: true };
    return dayType === 'full' ? [am, pm] : dayType === 'half-am' ? [am] : dayType === 'half-pm' ? [pm] : [];
  }

  // Everything that counts towards Hours: presence, leave ranges and casual leave, merged.
  const allBlocks = (day) => [...day.blocks, ...day.leaveBlocks, ...casualRanges(day)];

  // True when Odoo's own (real, not estimated) times already cover this range.
  function inOdooTimes(day, range) {
    const real = union(day.blocks.filter((b) => !b.estIn && !b.estOut && !b.planned));
    return uncovered([range.in, range.out], real).length === 0;
  }

  function finish(day, R) {
    const work = day.blocks;
    if (day.weekend) {
      day.hours = present(work);
      day.excess = 0;
    } else {
      day.hours = counted(allBlocks(day), R);
      day.excess = present(work) - counted(work, R);
    }
    day.gaps = coreGaps(day, R);
    return day;
  }

  /*
   * input: { date, weekday (0=Mon..6=Sun), intervals: [{in, out}] (minutes; out may be null),
   *          isToday, isFuture, timeOffHours, odooHours }
   * override (from the user's planner): { intervals?, dayType?, casual?: {in, out} }
   */
  function buildDay(input, R, override) {
    const ov = override || {};
    const weekend = input.weekday >= 5;
    const planned = Array.isArray(ov.intervals);
    const day = {
      ...input,
      weekend,
      friday: input.weekday === 4,
      kind: 'work',
      dayType: 'normal',
      dayTypeSource: null,
      blocks: [],
      casual: null,
      casualErrors: [],
      leaveBlocks: [],
      odooLeaves: [],
      pendingLeaves: [],
      leaveNames: [],
      dayTypePending: false,
      odooCasual: 0,
      hours: 0,
      excess: 0,
      gaps: [],
      edited: planned || !!ov.dayType || !!ov.casual,
      planned,
    };

    const raw = (planned ? ov.intervals : (input.intervals || []))
      .filter((iv) => iv && iv.in != null).map((iv) => ({ ...iv })).sort((a, b) => a.in - b.in);

    // Day type and leave credit.
    const off = input.timeOffHours || 0;
    if (!weekend) {
      let odoo = Array.isArray(input.leaves) ? classifyLeaves(input.leaves, R) : null;
      // No leave request this day but Odoo still reports time off (e.g. a public holiday):
      // fall back to time_off_hours below.
      if (odoo && odoo.dayType === 'normal' && !odoo.exact.length && !odoo.pending.length && off > 0) odoo = null;
      if (odoo) {
        day.odooLeaves = odoo.exact;
        day.pendingLeaves = odoo.pending;
        day.leaveNames = odoo.names;
      }
      if (ov.dayType) {
        day.dayType = ov.dayType;
        day.dayTypeSource = 'you';
      } else if (odoo) {
        // Exact time off from Odoo; time_off_hours is not needed.
        day.dayType = odoo.dayType;
        day.dayTypePending = odoo.dayTypePending;
        if (odoo.dayType !== 'normal') day.dayTypeSource = 'odoo';
      } else if (off >= R.fullDayLeaveHours) {
        day.dayType = 'full';
        day.dayTypeSource = 'odoo';
      } else if (off >= R.halfDayLeaveHours) {
        day.dayType = raw.some((iv) => iv.in < R.coreMorningEnd) ? 'half-pm' : 'half-am';
        day.dayTypeSource = 'odoo';
      } else if (off > 0) {
        // Approved casual leave: shown for information only. Odoo already includes it in the
        // check-in/check-out times, so adding it again would count it twice.
        day.odooCasual = Math.round(off * 60);
      }
      day.leaveBlocks = leaveBlocks(day.dayType, R);

      if (ov.casual) {
        const c = { in: toMin(ov.casual.in), out: toMin(ov.casual.out) };
        day.casualErrors = casualErrors(c, input.weekday, R);
        day.casualInput = c;
        if (!day.casualErrors.length) day.casual = { ...c, casual: true };
      }
    }

    // Clock events -> blocks. Missing check-outs: still in (today) or assumed 18:30.
    let blocks = raw.map((iv) => {
      if (iv.out != null) return { in: iv.in, out: iv.out, planned };
      const b = { in: iv.in, out: Math.max(iv.in, R.countUntil), estOut: true, planned };
      if (input.isToday) b.open = true;
      return b;
    });
    const merged = [];
    for (const b of blocks) {
      const last = merged[merged.length - 1];
      if (last && b.in - last.out <= R.mergeGapMinutes) {
        if (b.out >= last.out) { last.out = b.out; last.estOut = b.estOut; last.open = b.open; }
      } else {
        merged.push(b);
      }
    }
    blocks = merged;

    // When the day ends if casual leave covers the end of core hours.
    const core = coreWindows(input.weekday, R);
    const endLeave = casualRanges(day).find((x) => x.out >= core[1][1] && x.in < core[1][1]);
    const startLeave = casualRanges(day).find((x) => x.in <= R.defaultIn && x.out > R.defaultIn);
    const estEnd = endLeave ? endLeave.in : R.countUntil;
    const estStart = startLeave ? startLeave.out : R.defaultIn;

    if (!raw.length) {
      if (weekend) { day.kind = 'off'; return finish(day, R); }
      if (day.dayType === 'full') {
        day.kind = 'leave';
      } else if (!input.isToday && !input.isFuture && !planned) {
        if (!day.leaveBlocks.length && !casualRanges(day).length) { day.kind = 'absent'; return finish(day, R); }
      } else if (!planned) {
        // Day not started yet: the old app's standard day, adjusted for half days and casual leave.
        day.kind = 'estimate';
        const est = (a, b) => ({ in: a, out: b, estIn: true, estOut: true });
        if (day.dayType !== 'half-am') blocks.push(est(estStart, R.morningEnd));
        if (day.dayType !== 'half-pm') blocks.push(est(R.afternoonStart, estEnd));
      }
    } else if (input.isToday && !weekend && !planned && day.dayType !== 'half-pm' && day.dayType !== 'full') {
      // Checked out before 14:15 and not back yet: assume back at 14:15.
      const last = blocks[blocks.length - 1];
      if (last && !last.open && last.out < R.afternoonStart) {
        blocks.push({ in: R.afternoonStart, out: estEnd, estIn: true, estOut: true });
      }
    }

    day.blocks = blocks.sort((a, b) => a.in - b.in);
    for (const c of casualRanges(day)) c.inOdoo = inOdooTimes(day, c);
    for (const lb of day.leaveBlocks) lb.inOdoo = inOdooTimes(day, lb);
    return finish(day, R);
  }

  // Core hours not covered by presence, casual leave or a half/full day off.
  function coreGaps(day, R) {
    if (day.weekend || day.kind === 'off' || day.kind === 'absent' || day.dayType === 'full') return [];
    let windows = coreWindows(day.weekday, R);
    if (day.dayType === 'half-am') windows = [windows[1]];
    if (day.dayType === 'half-pm') windows = [windows[0]];
    const covered = union(allBlocks(day));
    return windows.flatMap((w) => uncovered(w, covered));
  }

  const movableEnd = (day) => {
    const last = day.blocks[day.blocks.length - 1];
    return last && last.estOut ? last : null;
  };

  // Earliest end time for `block` in [from, to] that makes check(day) true, or null.
  function earliestEnd(day, block, from, to, check, R) {
    const original = block.out;
    for (let t = Math.max(from, block.in); t <= to; t++) {
      block.out = t;
      finish(day, R);
      if (check(day)) return t;
    }
    block.out = original;
    finish(day, R);
    return null;
  }

  /*
   * inputs: buildDay inputs for one Monday-Sunday week.
   * overrides: { 'YYYY-MM-DD': override } from the planner.
   * nowMinutes: current local time, used for time in progress today.
   */
  function computeWeek(inputs, ruleOverrides, nowMinutes, overrides) {
    const R = compileRules(ruleOverrides);
    const days = inputs.map((d) => buildDay(d, R, overrides && overrides[d.date]));
    const sum = () => days.reduce((a, d) => a + d.hours, 0);

    // Friday: earliest leaving time (not before end of core hours) that brings the week to 40h.
    let fridayLeave = null;
    const fri = days.find((d) => d.friday);
    if (fri && (fri.isToday || fri.isFuture) && fri.dayType !== 'full') {
      const block = movableEnd(fri);
      if (block) {
        const others = sum() - fri.hours;
        const t = earliestEnd(fri, block, departureFloor(fri, R), R.countUntil, (d) => others + d.hours >= R.weeklyTarget, R);
        block.out = t != null ? t : Math.max(R.countUntil, block.in);
        finish(fri, R);
        fridayLeave = block.out;
      }
    }
    const projected = sum();

    let worked = 0;
    let inProgress = 0;
    let todayLeaveAt = null;
    for (const d of days) {
      if (!d.isToday && !d.isFuture) { worked += d.hours; continue; }
      if (!d.isToday) continue;
      // Today: finished blocks, plus leave credit and casual leave.
      const done = d.blocks.filter((b) => !b.estIn && !b.estOut);
      const withLeave = [...done, ...d.leaveBlocks, ...casualRanges(d)];
      worked += d.weekend ? present(done) : counted(withLeave, R);
      const open = d.blocks.find((b) => b.open);
      if (open && nowMinutes != null && nowMinutes > open.in) {
        const now = { in: open.in, out: nowMinutes };
        inProgress = d.weekend
          ? present([...done, now]) - present(done)
          : counted([...withLeave, now], R) - counted(withLeave, R);
      }
      if (d.friday) {
        todayLeaveAt = fridayLeave;
      } else if (!d.weekend && d.dayType !== 'full') {
        const block = movableEnd(d);
        if (block) {
          const original = block.out;
          todayLeaveAt = earliestEnd(d, block, departureFloor(d, R), R.countUntil, (x) => x.hours >= R.dailyTarget, R);
          block.out = original;
          finish(d, R);
        }
      }
    }

    return {
      rules: R,
      days,
      worked,
      inProgress,
      remaining: R.weeklyTarget - worked,
      projected,
      shortfall: Math.max(0, R.weeklyTarget - projected),
      fridayLeave,
      todayLeaveAt,
    };
  }

  const api = { DEFAULT_RULES, DAY_TYPES, compileRules, computeWeek, buildDay, classifyLeaves, casualErrors, coreWindows, leaveBlocks, counted, toMin, fmt };
  root.HorarioCalc = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
