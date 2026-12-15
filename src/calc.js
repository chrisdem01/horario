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

  // Clock times keep seconds internally (recorded check-ins), but show whole minutes, cut off like a clock:
  // 07:38:50 reads 07:38. The tiny epsilon stops 459.99999 (float error) from reading a minute early.
  const fmt = (min) => {
    if (min == null) return '';
    const sign = min < 0 ? '-' : '';
    const a = Math.floor(Math.abs(min) + 1e-6);
    return sign + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0');
  };

  // Durations are written "6h 19m" so they can't be mistaken for a clock time ("06:19").
  const fmtDur = (min) => {
    if (min == null) return '';
    const sign = min < 0 ? '-' : '';
    const a = Math.abs(Math.round(min));
    const h = Math.floor(a / 60);
    const m = a % 60;
    return sign + (h === 0 && m ? '' : h + 'h') + (h && m ? ' ' : '') + (m ? m + 'm' : '');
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

  // Recorded check-ins keep their seconds, but the planner shows and reads whole minutes (07:38:50 reads 07:38).
  // Two times are "the same" when they read the same minute, so a time you typed still matches the recorded one.
  const sameMinute = (a, b) => Math.floor(a + 1e-6) === Math.floor(b + 1e-6);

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

  /*
   * The times shown in the planner for one day, with what the user may not touch.
   *  - Check-ins recorded in Odoo can't be removed or moved (`inFixed`); a recorded check-out can't
   *    be changed either (`fixed`). A check-in with no check-out yet can still get its check-out.
   *  - Time off from Odoo (`limits`) closes part of the day: a morning off means new times start at
   *    14:15, an afternoon off means they end by 13:15, a full day off means none can be added.
   */
  function sanitizeIntervals(list, recorded, limits, ctx) {
    let out = (list || []).filter((iv) => iv && iv.in != null).map((iv) => ({ in: iv.in, out: iv.out == null ? null : iv.out }));
    for (const r of recorded || []) {
      if (!r || r.in == null) continue;
      let t = out.find((iv) => sameMinute(iv.in, r.in) && !iv.inFixed);
      if (!t) { t = { in: r.in, out: r.out == null ? null : r.out }; out.push(t); }
      t.in = r.in; // keep the exact recorded time (with its seconds), not the whole minute you see
      t.inFixed = true;
      if (r.out != null) { t.out = r.out; t.fixed = true; }
    }
    const notes = [];
    const withNotes = (list) => { list.notes = notes; return list; };

    // Today, once you have checked in: a draft can't change time that has already passed, because Odoo now
    // shows what happened. A draft that started before now is replaced by what was recorded, and your open
    // check-in stays open so the finish time is calculated from it; one that is entirely in the past is removed;
    // only the part ahead stays.
    if (ctx && ctx.isToday && ctx.now != null && (recorded || []).some((r) => r && r.in != null)) {
      const now = ctx.now;
      const open = out.find((iv) => iv.inFixed && iv.out == null);
      const keep = [];
      for (const iv of out) {
        if (iv.inFixed || iv.fixed || iv.in >= now) { keep.push(iv); continue; }
        if (iv.out != null && iv.out <= now) {
          notes.push(`Your draft for ${fmt(iv.in)}–${fmt(iv.out)} was removed: that time has passed and Odoo shows what happened.`);
        } else if (open) {
          notes.push(`Your draft from ${fmt(iv.in)} was replaced by what Odoo recorded. Your finish time is calculated again from your check-in.`);
        } else {
          notes.push(`Your draft now starts at ${fmt(now)}: the earlier part has passed.`);
          iv.in = now;
          keep.push(iv);
        }
      }
      out = keep;
    }

    if (limits) {
      const said = new Set();
      const moved = (from, to, why) => {
        const msg = `${why} ${fmt(from)} was moved to ${fmt(to)}.`;
        if (!said.has(msg)) { said.add(msg); notes.push(msg); }
      };
      const morning = 'The morning is time off in Odoo, so';
      const afternoon = 'The afternoon is time off in Odoo, so';
      for (const iv of out) {
        if (iv.fixed) continue;
        if (!iv.inFixed) {
          if (limits.from != null && iv.in < limits.from) { moved(iv.in, limits.from, morning); iv.in = limits.from; }
          if (limits.to != null && iv.in > limits.to) { moved(iv.in, limits.to, afternoon); iv.in = limits.to; }
        }
        if (iv.out != null) {
          if (limits.to != null && iv.out > limits.to) { moved(iv.out, limits.to, afternoon); iv.out = limits.to; }
          if (iv.out < iv.in) iv.out = iv.in;
        }
      }
      if (limits.none) {
        const kept = out.filter((iv) => iv.inFixed);
        if (kept.length < out.length) notes.push('This is a full day off, so the times you added were removed.');
        return withNotes(kept);
      }
    }
    return withNotes(out);
  }

  // The casual leave choices that are allowed, so the planner can offer only valid ones:
  // start times inside core hours, and for a start, the lengths that still fit in the same core window.
  function casualStarts(weekday, R, limits) {
    const out = [];
    for (const [s, e] of coreWindows(weekday, R)) {
      for (let t = s; t + R.casualMinMinutes <= e; t += R.casualStepMinutes) {
        if (limits && (limits.none
          || (limits.from != null && t < limits.from)
          || (limits.to != null && t + R.casualMinMinutes > limits.to))) continue;
        out.push(t);
      }
    }
    return out;
  }

  function casualLengths(start, weekday, R, limits) {
    const win = coreWindows(weekday, R).find(([s, e]) => start >= s && start < e);
    if (!win) return [];
    const out = [];
    for (let len = R.casualMinMinutes; len <= R.casualMaxMinutes; len += R.casualStepMinutes) {
      const end = start + len;
      if (end > win[1] || (limits && limits.to != null && end > limits.to)) break;
      out.push(len);
    }
    return out;
  }

  // Which halves of the day you were really in the office, from your recorded check-ins.
  // A check-in with no check-out counts until now (today) or until the end of the day (earlier days).
  function presenceByHalf(intervals, R, isToday, now) {
    let am = false;
    let pm = false;
    for (const iv of intervals || []) {
      if (!iv || iv.in == null) continue;
      const end = iv.out != null ? iv.out
        : Math.max(iv.in + 1, isToday ? (now == null ? 0 : now) : R.countUntil);
      if (overlap(iv.in, end, R.countFrom, R.morningEnd) > 0) am = true;
      if (overlap(iv.in, end, R.afternoonStart, R.countUntil) > 0) pm = true;
    }
    return { am, pm };
  }

  // Day types you can still choose: you can't take the morning off if you were in the office in the morning.
  function dayTypeChoices(seen) {
    const out = ['normal'];
    if (!seen.am) out.push('half-am');
    if (!seen.pm) out.push('half-pm');
    if (!seen.am && !seen.pm) out.push('full');
    return out;
  }

  function dayTypeReason(seen) {
    if (seen.am && seen.pm) return "Time off isn't available: you were in the office this morning and this afternoon.";
    if (seen.am) return "Morning off and full day off aren't offered: you were in the office this morning.";
    if (seen.pm) return "Afternoon off and full day off aren't offered: you were in the office this afternoon.";
    return '';
  }

  function casualErrors(c, weekday, R, limits) {
    if (!c || c.in == null || c.out == null) return ['Enter a start and an end time.'];
    const errors = [];
    if (limits && limits.none) errors.push("This is a full day off, so casual leave can't be added.");
    if (limits && limits.from != null && c.in < limits.from) errors.push(`The morning is already time off in Odoo. Start at ${fmt(limits.from)} or later.`);
    if (limits && limits.to != null && c.out > limits.to) errors.push(`The afternoon is already time off in Odoo. End by ${fmt(limits.to)}.`);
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
   *          isToday, isFuture, timeOffHours }
   * override (from the user's planner): { intervals?, dayType?, casual?: {in, out} }
   */
  function buildDay(input, R, override, now) {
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
      edited: false,
      planned,
      leaveLocked: false,   // day type comes from Odoo time off: the planner can't change it
      limits: null,         // part of the day closed by that time off
      editIntervals: [],    // times for the planner, with `inFixed` / `fixed` for recorded ones
      editNotes: [],
      dayTypeChoices: ['normal'], // day types the planner may offer, from what you recorded
      dayTypeNote: '',            // why some are missing
      leaveAt: null,              // earliest finish for this day (open days only)
      leaveTarget: null,          // 'week' (reaches 40h) on the last open day, 'day' (reaches 8h) on the others
      draftEnd: null,             // your drafted check-out on this day, if any (leaveAt is the time that would reach the target)
      startFrom: null,            // where a new time on this day begins (after casual leave or a morning off)
      startReason: null,          // 'casual leave' or 'morning off' when startFrom is later than the usual 09:00
      endBy: null,                // when a casual leave at the end of the day begins, so a new time ends there
    };

    // Day type and leave credit.
    const off = input.timeOffHours || 0;
    let ignoredDayType = null;
    let ignoredCasual = null; // 'full' or 'odoo': why a casual leave from the planner was dropped
    if (!weekend) {
      const seen = presenceByHalf(input.intervals, R, input.isToday, now);
      day.dayTypeChoices = dayTypeChoices(seen);
      day.dayTypeNote = dayTypeReason(seen);
      let odoo = Array.isArray(input.leaves) ? classifyLeaves(input.leaves, R) : null;
      // No leave request this day but Odoo still reports time off (e.g. a public holiday):
      // fall back to time_off_hours below.
      if (odoo && odoo.dayType === 'normal' && !odoo.exact.length && !odoo.pending.length && off > 0) odoo = null;
      if (odoo) {
        day.odooLeaves = odoo.exact;
        day.pendingLeaves = odoo.pending;
        day.leaveNames = odoo.names;
      }
      // The day type Odoo gives (null when Odoo has no half/full day off). The planner can't change it.
      let odooType = null;
      if (odoo) {
        // Exact time off from Odoo; time_off_hours is not needed.
        if (odoo.dayType !== 'normal') { odooType = odoo.dayType; day.dayTypePending = odoo.dayTypePending; }
      } else if (off >= R.fullDayLeaveHours) {
        odooType = 'full';
      } else if (off >= R.halfDayLeaveHours) {
        odooType = (input.intervals || []).some((iv) => iv && iv.in != null && iv.in < R.coreMorningEnd) ? 'half-pm' : 'half-am';
      } else if (off > 0) {
        // Approved casual leave: shown for information only. Odoo already includes it in the
        // check-in/check-out times, so adding it again would count it twice.
        day.odooCasual = Math.round(off * 60);
      }
      if (odooType) {
        day.dayType = odooType;
        day.dayTypeSource = 'odoo';
        day.leaveLocked = true;
        day.limits = odooType === 'half-am' ? { from: R.afternoonStart }
          : odooType === 'half-pm' ? { to: R.morningEnd }
          : { none: true };
      } else if (ov.dayType && day.dayTypeChoices.includes(ov.dayType)) {
        day.dayType = ov.dayType;
        day.dayTypeSource = 'you';
        // A full day off already counts 8h: custom times or casual leave on top would add up wrongly.
        if (ov.dayType === 'full') day.limits = { none: true };
      } else if (ov.dayType) {
        ignoredDayType = ov.dayType; // chosen earlier, but your check-ins now rule it out
      }
      day.leaveBlocks = leaveBlocks(day.dayType, R);

      if (ov.casual && day.dayType === 'full') {
        ignoredCasual = 'full'; // a full day off has no room for casual leave
      } else if (ov.casual && day.odooLeaves.length) {
        ignoredCasual = 'odoo'; // one casual leave a day, and Odoo already has it
      } else if (ov.casual) {
        const c = { in: toMin(ov.casual.in), out: toMin(ov.casual.out) };
        day.casualErrors = casualErrors(c, input.weekday, R, day.limits);
        day.casualInput = c;
        if (!day.casualErrors.length) day.casual = { ...c, casual: true };
      }
    }

    day.edited = planned || (!!ov.casual && !ignoredCasual) || day.dayTypeSource === 'you';

    // Check-ins from Odoo always stay; time off from Odoo closes part of the day for added times.
    day.editIntervals = sanitizeIntervals(planned ? ov.intervals : input.intervals, input.intervals, day.limits, { isToday: input.isToday, now });
    day.editNotes = [...day.editIntervals.notes]; // what was moved or removed, to tell the user
    if (ignoredCasual) day.editNotes.push(ignoredCasual === 'full' ? 'Casual leave was removed: this is a full day off.' : 'Casual leave was removed: Odoo already has casual leave on this day.');
    if (ignoredDayType) day.editNotes.push(`${DAY_TYPES[ignoredDayType]} was removed. ${day.dayTypeNote}`);
    const raw = day.editIntervals.map((iv) => ({ ...iv })).sort((a, b) => a.in - b.in);

    // Clock events -> blocks. Missing check-outs: still in (today) or assumed 18:30
    // (or 13:15 when the afternoon is time off).
    const latestEnd = day.limits && day.limits.to != null ? Math.min(R.countUntil, day.limits.to) : R.countUntil;
    let blocks = raw.map((iv) => {
      const blockPlanned = planned && !iv.fixed;
      if (iv.out != null) return { in: iv.in, out: iv.out, planned: blockPlanned };
      const b = { in: iv.in, out: Math.max(iv.in, latestEnd), estOut: true, planned: blockPlanned };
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
    // Where a new time on this day should begin and end, so the planner can pre-fill it: after a casual leave or a
    // morning off at the start of the day, and when a casual leave at the end of the day begins.
    const leaveFrom = day.limits && day.limits.from != null ? day.limits.from : null;
    day.startFrom = Math.max(estStart, leaveFrom == null ? 0 : leaveFrom);
    day.startReason = day.startFrom === R.defaultIn ? null : (leaveFrom != null && leaveFrom >= estStart ? 'morning off' : 'casual leave');
    day.endBy = endLeave ? endLeave.in : null;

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

  // The last end that is only a draft (you typed or filled in a check-out): it is kept as drafted in the
  // totals, but we can still tell you the earliest time that would reach the target.
  const draftEnd = (day) => {
    const last = day.blocks[day.blocks.length - 1];
    return last && !last.estOut && last.planned ? last : null;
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
    const days = inputs.map((d) => buildDay(d, R, overrides && overrides[d.date], nowMinutes));
    const sum = () => days.reduce((a, d) => a + d.hours, 0);
    // Latest you can leave: 18:30, or 13:15 when the afternoon is time off in Odoo.
    const latestOf = (d) => (d.limits && d.limits.to != null ? Math.min(R.countUntil, d.limits.to) : R.countUntil);

    // The last day you can still shape: the last weekday that is not a full day off (leave, WFH or
    // planned) and still has an end that can move. Usually Friday; if Thursday and Friday are planned
    // off, it is Wednesday. On that day, the earliest leaving time (not before the end of core hours)
    // that brings the week to 40h.
    const isWorkDay = (d) => d.weekday <= 4 && d.dayType !== 'full';
    const lastWorkDay = [...days].reverse().find(isWorkDay) || null;
    const openDay = (d) => isWorkDay(d) && (d.isToday || d.isFuture);
    let finishDay = [...days].reverse().find((d) => openDay(d) && movableEnd(d)) || null;
    // No day with an open end left, but the last open day has a drafted check-out: it is still the finish day.
    // Its time is a suggestion; the draft stays as drafted in the totals, so a short draft shows as short.
    const finishFixed = !finishDay;
    if (finishFixed) finishDay = [...days].reverse().find((d) => openDay(d) && draftEnd(d)) || null;
    let finishAt = null;
    let finishReaches = false; // leaving at finishAt (or later) reaches the weekly target
    let finishDraft = null;    // the drafted check-out, when the finish day has one
    let reachTotal = null;     // the week total if you leave as early as the target allows (or as late as possible)
    if (finishDay) {
      const block = finishFixed ? draftEnd(finishDay) : movableEnd(finishDay);
      const original = block.out;
      const others = sum() - finishDay.hours;
      const t = earliestEnd(finishDay, block, departureFloor(finishDay, R), latestOf(finishDay), (d) => others + d.hours >= R.weeklyTarget, R);
      finishReaches = t != null;
      finishAt = t != null ? t : Math.max(latestOf(finishDay), block.in);
      if (finishFixed) {
        finishDraft = original;
        block.out = original;
        finish(finishDay, R);
        reachTotal = sum(); // your draft as drafted
      } else {
        block.out = finishAt;
        finish(finishDay, R);
        reachTotal = others + finishDay.hours;
        // The day keeps its normal end in the plan, so the week total is the real sum of what you planned.
        // The earliest finish is only a suggestion: it never cuts the day in the totals.
        block.out = original;
        finish(finishDay, R);
      }
    }
    const projected = sum();
    const shortfall = Math.max(0, R.weeklyTarget - (reachTotal == null ? projected : reachTotal));

    // Every open day gets its own earliest finish: the last open day reaches the weekly target,
    // the others reach the daily 8h. An empty check-out in the planner is calculated to this time.
    for (const d of days) {
      if (d.weekday > 4 || !(d.isToday || d.isFuture) || d.dayType === 'full') continue;
      if (d === finishDay) { d.leaveAt = finishAt; d.leaveTarget = 'week'; d.draftEnd = finishDraft; continue; }
      const block = movableEnd(d) || draftEnd(d);
      if (!block) continue;
      const original = block.out;
      d.draftEnd = block.estOut ? null : original;
      d.leaveAt = earliestEnd(d, block, departureFloor(d, R), latestOf(d), (x) => x.hours >= R.dailyTarget, R);
      d.leaveTarget = d.leaveAt != null ? 'day' : null;
      block.out = original;
      finish(d, R);
    }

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
      todayLeaveAt = d.leaveAt; // the last open day reaches the weekly target, the others the daily 8h
    }

    return {
      rules: R,
      days,
      worked,
      inProgress,
      remaining: R.weeklyTarget - worked,
      projected,
      shortfall,
      finishDay,
      finishAt,
      finishReaches,
      finishFixed: finishFixed && !!finishDay,
      finishDraft,
      lastWorkDay,
      todayLeaveAt,
    };
  }

  // A day is finished when what really happened is final, so a draft on it no longer means anything:
  // the day is over, or today you checked out for good (every check-in has a check-out, and the last one is
  // at or after the time you have to stay until, or the counted day has ended at 18:30).
  function isDayDone(input, R, now) {
    if (!input.isToday && !input.isFuture) return true;
    if (!input.isToday || input.weekday > 4) return false;
    const recorded = (input.intervals || []).filter((iv) => iv && iv.in != null);
    if (!recorded.length || recorded.some((iv) => iv.out == null)) return false;
    const lastOut = Math.max(...recorded.map((iv) => iv.out));
    const day = buildDay(input, R, null, now); // what Odoo shows, without any draft
    return lastOut >= departureFloor(day, R) || (now != null && now >= R.countUntil);
  }

  // What the corner button says about the week, in one of four states:
  // done (40h worked), short (the plan can't reach 40h), finish (the earliest finish on the last open day),
  // or ontrack (the plan reaches 40h but no day is left to adjust).
  function weekSummary(week) {
    if (week.remaining <= 0) return { kind: 'done' };
    if (week.shortfall > 0 && !(week.finishAt != null && week.finishDay && week.finishReaches)) return { kind: 'short', short: week.shortfall };
    if (week.finishAt != null && week.finishDay) {
      return { kind: 'finish', at: week.finishAt, weekday: week.finishDay.weekday, today: !!week.finishDay.isToday };
    }
    return { kind: 'ontrack' };
  }

  const api = { isDayDone, weekSummary, DEFAULT_RULES, DAY_TYPES, compileRules, computeWeek, buildDay, classifyLeaves, sanitizeIntervals, presenceByHalf, dayTypeChoices, casualErrors, casualStarts, casualLengths, coreWindows, leaveBlocks, counted, toMin, fmt, fmtDur };
  root.HorarioCalc = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
