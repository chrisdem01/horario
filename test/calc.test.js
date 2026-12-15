// Run with: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeWeek, buildDay, compileRules, toMin, fmt, fmtDur, casualStarts, casualLengths, weekSummary, isDayDone } = require('../src/calc.js');

const R = compileRules();
// pairs: [['08:00','12:30'], ['13:15', null]] -> one Odoo row each
const iv = (pairs) => pairs.map(([i, o]) => ({ in: toMin(i), out: toMin(o) }));
const day = (pairs, extra = {}) =>
  buildDay({ date: '2026-11-16', weekday: 0, intervals: iv(pairs), isToday: false, isFuture: false, ...extra }, R);
const hrs = (d) => fmt(d.hours);

test('worked example: back from lunch before 14:15', () => {
  const d = day([['08:10', '12:50'], ['13:40', '18:00']]);
  assert.equal(hrs(d), '08:25');
  assert.equal(fmt(d.excess), '00:35');
});

test('counting starts at 07:30, earlier goes to excess', () => {
  const d = day([['07:00', '13:15'], ['14:15', '17:00']]);
  assert.equal(hrs(d), '08:30');
  assert.equal(fmt(d.excess), '00:30');
});

test('no lunch clock events: 13:15-14:15 still not counted', () => {
  assert.equal(hrs(day([['08:00', '18:00']])), '09:00');
});

test('back before 13:15: time until 13:15 counts, 13:15-14:15 does not', () => {
  assert.equal(hrs(day([['08:00', '12:00'], ['12:30', '17:30']])), '08:00');
});

test('lunch out after 14:15 counts the time after 14:15', () => {
  // 09:00-13:15 (4:15) + 14:15-14:45 (0:30) + 15:30-18:30 (3:00)
  assert.equal(hrs(day([['09:00', '14:45'], ['15:30', '18:30']])), '07:45');
});

test('departure capped at 18:30, rest is excess', () => {
  const d = day([['09:00', '13:15'], ['14:15', '19:30']]);
  assert.equal(hrs(d), '08:30');
  assert.equal(fmt(d.excess), '01:00');
});

test('any number of rows per day: breaks are not counted', () => {
  // coffee break 10:00-10:20, lunch 13:00-13:45
  const d = day([['08:00', '10:00'], ['10:20', '13:00'], ['13:45', '18:00']]);
  assert.equal(hrs(d), '08:25');
  assert.equal(d.blocks.length, 3);
});

test('check-out and back in within 5 minutes counts as continuous', () => {
  const d = day([['08:00', '10:00'], ['10:03', '13:15'], ['14:15', '17:00']]);
  assert.equal(d.blocks.length, 2);
  assert.equal(hrs(d), '08:00');
});

test('forgot to check out on a past day: assumed 18:30', () => {
  const d = day([['08:00', null]]);
  assert.equal(hrs(d), '09:30');
  assert.equal(d.blocks[0].estOut, true);
});

test('day not started yet is estimated at 09:00-13:15 + 14:15-18:30 = 8:30', () => {
  const d = day([], { isFuture: true });
  assert.equal(d.kind, 'estimate');
  assert.equal(hrs(d), '08:30');
});

test('past weekday with no rows is absent, 0h', () => {
  const d = day([]);
  assert.equal(d.kind, 'absent');
  assert.equal(d.hours, 0);
});

test('full-day leave counts 8:00', () => {
  const d = day([], { timeOffHours: 8 });
  assert.equal(d.kind, 'leave');
  assert.equal(hrs(d), '08:00');
});

test('half-day leave in the afternoon adds 14:30-18:30', () => {
  const d = day([['08:30', '13:00']], { timeOffHours: 4 });
  assert.equal(hrs(d), '08:30');
});

function week(perDay, todayIndex, now) {
  const full = [...perDay, ...Array(Math.max(0, 7 - perDay.length)).fill([])]; // always Monday to Sunday
  return computeWeek(full.map((p, i) => ({
    date: `2026-11-${16 + i}`, weekday: i, intervals: iv(p),
    isToday: i === todayIndex, isFuture: i > todayIndex,
  })), null, now == null ? null : toMin(now));
}
const empty = () => [[], [], [], [], [], [], []];

test('standard week: Friday leave falls at 16:00', () => {
  const w = week(empty(), 0);
  assert.equal(fmt(w.finishAt), '16:00');
  assert.equal(fmt(w.projected), '42:30'); // the real sum: five estimated days of 8:30
});

test('extra hours earlier in the week: Friday never before 16:00', () => {
  const long = [['08:30', '13:15'], ['14:15', '18:30']]; // 9:00
  const w = week([long, long, long, long, [], [], []], 4);
  assert.equal(fmt(w.finishAt), '16:00');
  assert.equal(fmt(w.worked), '36:00');
  assert.equal(fmt(w.remaining), '04:00');
});

test('short week pushes Friday later, capped at 18:30 with a shortfall', () => {
  const short = [['09:00', '13:15'], ['14:15', '16:00']]; // 6:00
  const w = week([short, short, short, short, [], [], []], 4);
  assert.equal(fmt(w.finishAt), '18:30');
  assert.equal(fmt(w.shortfall), '07:30');
});

test('Friday leave lands between 16:00 and 18:30 when the week is slightly short', () => {
  const d = [['09:00', '13:15'], ['14:15', '18:00']]; // 8:00
  const w = week([d, d, d, d, [], [], []], 3);
  // need 8h Friday: 09:00-13:15 (4:15) + 3:45 from 14:15 -> 18:00
  assert.equal(fmt(w.finishAt), '18:00');
});

test('today, out for lunch: counts the morning and estimates 8h at 17:45', () => {
  const w = week([[['08:00', '12:30']]], 0);
  assert.equal(fmt(w.worked), '04:30');
  assert.equal(fmt(w.todayLeaveAt), '17:45');
});

test('today, still checked in: time in progress shown separately', () => {
  const w = week([[['08:00', null]]], 0, '11:00');
  assert.equal(fmt(w.worked), '00:00');
  assert.equal(fmt(w.inProgress), '03:00');
  // 08:00-13:15 (5:15) + 2:45 from 14:15 -> 17:00
  assert.equal(fmt(w.todayLeaveAt), '17:00');
});

test('today, back from lunch and checked in: leave-at uses the open block', () => {
  const w = week([[['08:00', '12:45'], ['13:30', null]]], 0, '15:00');
  assert.equal(fmt(w.worked), '04:45');
  assert.equal(fmt(w.inProgress), '00:45'); // only 14:15-15:00 counts
  assert.equal(fmt(w.todayLeaveAt), '17:30');
});

// ---- day types, casual leave, core hours, planner

const { casualErrors, computeWeek: cw } = require('../src/calc.js');
const dayOv = (pairs, ov, extra = {}) =>
  buildDay({ date: '2026-11-16', weekday: 0, intervals: iv(pairs), isToday: false, isFuture: false, ...extra }, R, ov);
const c = (a, b) => ({ in: toMin(a), out: toMin(b) });

test('half day (leave or WFH) adds 4h; full day adds 8h', () => {
  assert.equal(hrs(dayOv([['09:00', '13:15']], { dayType: 'half-pm' })), '08:15');
  assert.equal(hrs(dayOv([], { dayType: 'full' })), '08:00');
});

test('future half day estimates only the half being worked', () => {
  const am = dayOv([], { dayType: 'half-am' }, { isFuture: true });
  assert.equal(am.blocks.length, 1);
  assert.equal(fmt(am.blocks[0].in), '14:15');
  assert.equal(hrs(am), '08:15');
});

test('casual leave: 15-minute steps, 30 min to 2h, within core hours', () => {
  assert.deepEqual(casualErrors(c('09:00', '10:00'), 0, R), []);
  assert.deepEqual(casualErrors(c('15:00', '17:00'), 0, R), []);
  assert.match(casualErrors(c('09:00', '09:15'), 0, R).join(), /Minimum/);
  assert.match(casualErrors(c('09:00', '11:15'), 0, R).join(), /Maximum/);
  assert.match(casualErrors(c('09:10', '10:10'), 0, R).join(), /15-minute/);
  assert.match(casualErrors(c('12:30', '13:30'), 0, R).join(), /core hours/);
  assert.match(casualErrors(c('15:00', '17:00'), 4, R).join(), /core hours/); // Friday core ends 16:00
  assert.deepEqual(casualErrors(c('15:00', '16:00'), 4, R), []);
});

test('casual leave in the morning: arrive at 10:00 and still get the hour', () => {
  const d = dayOv([['10:00', '13:15'], ['14:15', '18:30']], { casual: { in: '09:00', out: '10:00' } });
  assert.equal(hrs(d), '08:30');
  assert.deepEqual(d.gaps, []);
});

test('invalid casual leave is not counted and the gap is flagged', () => {
  const d = dayOv([['09:20', '13:15'], ['14:15', '18:30']], { casual: { in: '09:00', out: '09:20' } });
  assert.ok(d.casualErrors.length);
  assert.equal(hrs(d), '08:10');
  assert.deepEqual(d.gaps.map(([a, b]) => fmt(a) + '-' + fmt(b)), ['09:00-09:20']);
});

test('core hours: late arrival and early lunch return are flagged', () => {
  const d = dayOv([['09:30', '12:30'], ['15:15', '18:00']]);
  assert.deepEqual(d.gaps.map(([a, b]) => fmt(a) + '-' + fmt(b)), ['09:00-09:30', '12:30-12:45', '15:00-15:15']);
});

test('leave today at never earlier than end of core hours (17:00)', () => {
  // 07:30-13:15 = 5:45; 8h would be 16:30, but core hours end 17:00
  const w = week([[['07:30', '13:15']]], 0);
  assert.equal(fmt(w.todayLeaveAt), '17:00');
});

test('casual leave at the end of core hours lets you leave earlier', () => {
  const inputs = [0, 1, 2, 3, 4, 5, 6].map((i) => ({
    date: `2026-11-${16 + i}`, weekday: i, intervals: i === 0 ? iv([['07:30', '13:15']]) : [], isToday: i === 0, isFuture: i > 0,
  }));
  const w = cw(inputs, null, null, { '2026-11-16': { casual: { in: '16:00', out: '17:00' } } });
  // 5:45 + casual 1:00 -> need 1:15 after 14:15 = 15:30, but must stay until casual starts (16:00)
  assert.equal(fmt(w.todayLeaveAt), '16:00');
});

test('planner: planned times replace Odoo times and drive Friday', () => {
  const inputs = [0, 1, 2, 3, 4, 5, 6].map((i) => ({
    date: `2026-11-${16 + i}`, weekday: i, intervals: [], isToday: i === 0, isFuture: i > 0,
  }));
  const long = { intervals: iv([['08:00', '13:15'], ['14:15', '18:30']]) }; // 9:30
  const w = cw(inputs, null, null, { '2026-11-16': long, '2026-11-17': long, '2026-11-18': long });
  // 3 x 9:30 + Thu 8:30 = 37:00 -> Friday needs 3:00: 09:00-12:00? no: morning est 09:00-13:15 = 4:15 already, floor 16:00
  assert.equal(fmt(w.finishAt), '16:00');
  assert.equal(w.days[0].edited, true);
});

test('Friday casual leave 15:00-16:00 allows leaving at 15:00', () => {
  const inputs = [0, 1, 2, 3, 4, 5, 6].map((i) => ({
    date: `2026-11-${16 + i}`, weekday: i, intervals: [], isToday: i === 0, isFuture: i > 0,
  }));
  const w = cw(inputs, null, null, { '2026-11-20': { casual: { in: '15:00', out: '16:00' } } });
  assert.equal(fmt(w.finishAt), '15:00');
});

test('approved casual leave in Odoo is not added again (already in check-out times)', () => {
  // left at 16:00 with approved casual 16:00-17:00: Odoo shows check-out 17:00 and time_off_hours 1
  const d = dayOv([['09:00', '13:15'], ['14:15', '17:00']], null, { timeOffHours: 1 });
  assert.equal(d.dayType, 'normal');
  assert.equal(d.odooCasual, 60);
  assert.equal(hrs(d), '07:00');
});

test('casual leave entered in the plugin and already in Odoo times counts once', () => {
  const d = dayOv([['09:00', '13:15'], ['14:15', '17:00']], { casual: { in: '16:00', out: '17:00' } }, { timeOffHours: 1 });
  assert.equal(hrs(d), '07:00');
  assert.equal(d.casual.inOdoo, true);
});

test('half day already reflected in Odoo times counts once', () => {
  // afternoon off approved; Odoo shows an afternoon row 14:30-18:30
  const d = dayOv([['08:30', '13:15'], ['14:30', '18:30']], null,
    { leaves: [{ in: toMin('14:15'), out: toMin('18:30'), state: 'validate', name: 'Annual Leave' }] });
  assert.equal(d.dayType, 'half-pm');
  assert.equal(hrs(d), '08:45');
  assert.equal(d.leaveBlocks[0].inOdoo, true);
});

test('half day from Odoo time_off_hours plus matching times counts once', () => {
  const d = dayOv([['14:30', '18:30']], null, { timeOffHours: 4 });
  assert.equal(d.dayType, 'half-am');
  assert.equal(hrs(d), '08:00');
});

// ---- time off from Odoo (hr.leave)

const L = (a, b, state = 'validate', name = 'Casual Leave') => ({ in: toMin(a), out: toMin(b), state, name });

test('approved casual leave from Odoo counts at its exact time, once', () => {
  // left 16:00 with approved casual 16:00-17:00; Odoo also extended check-out to 17:00
  const d = dayOv([['09:00', '13:15'], ['14:15', '17:00']], null, { timeOffHours: 1, leaves: [L('16:00', '17:00')] });
  assert.equal(d.odooCasual, 0);
  assert.equal(hrs(d), '07:00');
  // same leave, check-out not extended: still 07:00
  const d2 = dayOv([['09:00', '13:15'], ['14:15', '16:00']], null, { timeOffHours: 1, leaves: [L('16:00', '17:00')] });
  assert.equal(hrs(d2), '07:00');
});

test('morning casual leave from Odoo covers a late arrival', () => {
  const d = dayOv([['10:00', '13:15'], ['14:15', '18:30']], null, { leaves: [L('09:00', '10:00')] });
  assert.equal(hrs(d), '08:30');
  assert.deepEqual(d.gaps, []);
});

test('pending (requested) leave counts by default, flagged as pending', () => {
  const d = dayOv([['10:00', '13:15'], ['14:15', '18:30']], null, { leaves: [L('09:00', '10:00', 'confirm')] });
  assert.equal(hrs(d), '08:30');
  assert.equal(d.odooLeaves[0].pending, true);
});

test('pending leave is listed but not counted when "count pending" is off', () => {
  const Roff = compileRules({ countPending: false });
  const d = buildDay({ date: '2026-11-16', weekday: 0, intervals: iv([['10:00', '13:15'], ['14:15', '18:30']]),
    leaves: [L('09:00', '10:00', 'confirm')] }, Roff);
  assert.equal(d.pendingLeaves.length, 1);
  assert.equal(hrs(d), '07:30');
});

test('pending 2-day WFH request (sample from Odoo) counts Thu and Fri as full days', () => {
  globalThis.location = { origin: '' };
  require('../src/odoo.js');
  const O = globalThis.HorarioOdoo;
  const leaves = [{ id: 217375, display_name: 'Working from home (Voluntary): 2 days',
    date_from: '2026-11-19 05:30:00', date_to: '2026-11-20 16:30:00',
    holiday_status_id: [13, 'Working from home (Voluntary)'], state: 'confirm' }];
  const inputs = O.toWeekInputs([], '2026-11-16', 'Europe/Nicosia', leaves).map((d, i) => ({ ...d, isToday: i === 0, isFuture: i > 0 }));
  const w = cw(inputs);
  const [thu, fri] = [w.days[3], w.days[4]];
  assert.equal(thu.dayType, 'full');
  assert.equal(thu.dayTypePending, true);
  assert.equal(fmt(thu.hours), '08:00');
  assert.equal(fri.dayType, 'full');
  // Mon-Wed estimated 8:30 each + 2 x 8:00 = 41:30, so Wednesday (the last open day) can finish earlier
  assert.equal(w.finishDay.weekday, 2);
  assert.equal(fmt(w.finishAt), '17:00');
  assert.equal(fmt(w.projected), '41:30'); // the real sum: Wednesday keeps its normal end in the total
});

test('Odoo full-day and half-day leaves become day types', () => {
  const full = dayOv([], null, { leaves: [L('00:00', '24:00', 'validate', 'Annual Leave')] });
  assert.equal(full.dayType, 'full');
  assert.equal(hrs(full), '08:00');
  const pm = dayOv([['08:30', '13:15']], null, { leaves: [L('13:00', '17:00', 'validate', 'Annual Leave')] });
  assert.equal(pm.dayType, 'half-pm');
  assert.equal(hrs(pm), '08:45');
});

test('approved Friday leave at the end of core hours lets you leave earlier', () => {
  const inputs = [0, 1, 2, 3, 4, 5, 6].map((i) => ({
    date: `2026-11-${16 + i}`, weekday: i, intervals: [], isToday: i === 0, isFuture: i > 0,
    leaves: i === 4 ? [L('15:00', '16:00')] : [],
  }));
  assert.equal(fmt(cw(inputs).finishAt), '15:00');
});

test('hr.leave UTC datetimes are split into local per-day ranges', () => {
  globalThis.location = { origin: '' };
  require('../src/odoo.js');
  const O = globalThis.HorarioOdoo;
  const rows = [];
  const leaves = [
    { date_from: '2026-11-16 14:00:00', date_to: '2026-11-16 15:00:00', state: 'validate', holiday_status_id: [3, 'Casual Leave'] },
    { date_from: '2026-11-18 06:00:00', date_to: '2026-11-19 15:00:00', state: 'validate', holiday_status_id: [1, 'Annual Leave'] },
  ];
  const inputs = O.toWeekInputs(rows, '2026-11-16', 'Europe/Nicosia', leaves);
  assert.deepEqual(inputs[0].leaves.map((l) => [fmt(l.in), fmt(l.out), l.name]), [['16:00', '17:00', 'Casual Leave']]);
  assert.deepEqual(inputs[2].leaves.map((l) => [fmt(l.in), fmt(l.out)]), [['08:00', '24:00']]);
  assert.deepEqual(inputs[3].leaves.map((l) => [fmt(l.in), fmt(l.out)]), [['00:00', '17:00']]);
  assert.equal(inputs[1].leaves.length, 0);
  // no hr.leave access -> falls back to time_off_hours
  assert.equal(O.toWeekInputs(rows, '2026-11-16', 'Europe/Nicosia', null)[0].leaves, undefined);
});

test('multi-day leave over a weekend into next week: partial days, weekend skipped', () => {
  globalThis.location = { origin: '' };
  require('../src/odoo.js');
  const O = globalThis.HorarioOdoo;
  // Thu 19 Nov 13:00 -> Tue 24 Nov 11:00 local (UTC+2)
  const leaves = [{ date_from: '2026-11-19 11:00:00', date_to: '2026-11-24 09:00:00',
    holiday_status_id: [1, 'Annual Leave'], state: 'validate' }];
  const mk = (monday) => O.toWeekInputs([], monday, 'Europe/Nicosia', leaves)
    .map((d) => ({ ...d, isToday: false, isFuture: true }));

  const w1 = cw(mk('2026-11-16'));
  assert.equal(w1.days[3].dayType, 'half-pm'); // Thursday: afternoon only
  assert.equal(w1.days[4].dayType, 'full');    // Friday
  assert.equal(w1.days[5].kind, 'off');        // Saturday not counted
  assert.equal(w1.days[6].hours, 0);           // Sunday not counted

  const w2 = cw(mk('2026-11-23'));
  assert.equal(w2.days[0].dayType, 'full');    // Monday
  assert.equal(w2.days[1].dayType, 'half-am'); // Tuesday: morning only (07:30-11:00)
  assert.equal(w2.days[2].dayType, 'normal');
});

test('public holiday (time off in Odoo, no leave request) still counts', () => {
  const d = dayOv([], null, { timeOffHours: 8, leaves: [] });
  assert.equal(d.dayType, 'full');
  assert.equal(hrs(d), '08:00');
});

test('half-day WFH from Odoo (summer time, UTC+3) is an afternoon off', () => {
  const O = globalThis.HorarioOdoo;
  const leaves = [{ id: 214438, display_name: 'Working from home (Voluntary): 0.5 days',
    date_from: '2026-10-21 11:15:00', date_to: '2026-10-21 15:30:00',
    holiday_status_id: [13, 'Working from home (Voluntary)'], state: 'validate' }];
  const inputs = O.toWeekInputs([], '2026-10-19', 'Europe/Nicosia', leaves);
  assert.deepEqual(inputs[2].leaves.map((l) => [fmt(l.in), fmt(l.out)]), [['14:15', '18:30']]);
  const d = buildDay({ ...inputs[2], intervals: iv([['08:00', '13:15']]) }, R);
  assert.equal(d.dayType, 'half-pm');
  assert.equal(hrs(d), '09:15'); // 08:00-13:15 + afternoon off 4h
});

test('morning half day 07:30-13:15 is a half day, not a full day', () => {
  const d = dayOv([['14:15', '18:30']], null, { leaves: [L('07:30', '13:15', 'validate', 'WFH')] });
  assert.equal(d.dayType, 'half-am');
  assert.equal(hrs(d), '08:15');
});

test('2h casual leave stays casual, not a half day', () => {
  const d = dayOv([['11:00', '13:15'], ['14:15', '18:30']], null, { leaves: [L('09:00', '11:00')] });
  assert.equal(d.dayType, 'normal');
  assert.equal(d.odooLeaves.length, 1);
  assert.equal(hrs(d), '08:30');
});

// ---- planner limits: recorded check-ins and time off from Odoo can't be changed

const ODOO_MORNING_OFF = [L('07:30', '13:15', 'validate', 'Annual Leave')];
const ODOO_AFTERNOON_OFF = [L('14:15', '18:30', 'validate', 'Annual Leave')];

test('planner: check-ins recorded in Odoo cannot be removed', () => {
  const rec = [['08:00', '12:00'], ['13:00', '17:00']];
  const plain = dayOv(rec, null);
  const d = dayOv(rec, { intervals: [] }); // user deleted every row
  assert.equal(hrs(d), hrs(plain));
  assert.equal(d.editIntervals.length, 2);
  assert.ok(d.editIntervals.every((x) => x.inFixed && x.fixed));
});

test('planner: a recorded check-in or check-out cannot be moved', () => {
  const d = dayOv([['08:00', '12:00']], { intervals: [c('09:30', '11:00')] });
  // the recorded 08:00-12:00 stays, so nothing is lost
  assert.equal(fmt(d.blocks[0].in), '08:00');
  assert.equal(fmt(d.blocks[0].out), '12:00');
  assert.equal(hrs(d), '04:00');
});

test('planner: you can still add time and set the check-out of an open check-in', () => {
  const d = dayOv([['08:00', null]], { intervals: [c('08:00', '16:00')] }, { isToday: true });
  assert.equal(d.editIntervals[0].inFixed, true);
  assert.notEqual(d.editIntervals[0].fixed, true);
  assert.equal(fmt(d.blocks[0].out), '16:00');
  const more = dayOv([['08:00', '12:00']], { intervals: [c('08:00', '12:00'), c('13:00', '17:00')] });
  assert.equal(hrs(more), '07:00'); // 4:00 + 13:00-13:15 + 14:15-17:00
});

test('time off from Odoo: day type cannot be changed in the planner', () => {
  const d = dayOv([], { dayType: 'full' }, { leaves: ODOO_MORNING_OFF });
  assert.equal(d.dayType, 'half-am');
  assert.equal(d.dayTypeSource, 'odoo');
  assert.equal(d.leaveLocked, true);
  const none = dayOv([], { dayType: 'normal' }, { leaves: ODOO_MORNING_OFF });
  assert.equal(none.dayType, 'half-am');
  assert.equal(none.edited, false);
});

test('without time off from Odoo the day type is still yours to set', () => {
  const d = dayOv([], { dayType: 'half-am' });
  assert.equal(d.dayType, 'half-am');
  assert.equal(d.leaveLocked, false);
  assert.equal(d.limits, null);
});

test('morning off from Odoo: added times start at 14:15, nothing can be added before', () => {
  const d = dayOv([], { intervals: [c('08:00', '12:00'), c('14:00', '18:00')] }, { leaves: ODOO_MORNING_OFF });
  assert.deepEqual(d.limits, { from: toMin('14:15') });
  const kept = d.editIntervals.filter((x) => x.out > x.in);
  assert.equal(kept.length, 1);
  assert.equal(fmt(kept[0].in), '14:15');
  assert.equal(fmt(kept[0].out), '18:00');
  // 4h morning off + 14:15-18:00 (3:45)
  assert.equal(hrs(d), '07:45');
});

test('afternoon off from Odoo: added times end by 13:15, nothing can be added after', () => {
  const d = dayOv([], { intervals: [c('10:00', '12:00'), c('14:00', '18:00')] }, { leaves: ODOO_AFTERNOON_OFF });
  assert.deepEqual(d.limits, { to: toMin('13:15') });
  // 10:00-12:00 (2h) + afternoon off 14:30-18:30 (4h); the 14:00-18:00 addition is cut to nothing
  assert.equal(hrs(d), '06:00');
  const late = dayOv([], { intervals: [c('08:00', '17:00')] }, { leaves: ODOO_AFTERNOON_OFF });
  assert.equal(fmt(late.editIntervals[0].out), '13:15');
});

test('full day off from Odoo: no times can be added', () => {
  const d = dayOv([], { intervals: [c('09:00', '17:00')] }, { leaves: [L('07:30', '18:30', 'validate', 'Annual Leave')] });
  assert.equal(d.dayType, 'full');
  assert.equal(d.editIntervals.length, 0);
  assert.equal(hrs(d), '08:00');
});

test('pending time off from Odoo locks the day too; switched off, it does not', () => {
  const pending = [L('07:30', '13:15', 'confirm', 'Annual Leave')];
  assert.equal(dayOv([], null, { leaves: pending }).leaveLocked, true);
  const off = buildDay({ date: '2026-11-16', weekday: 0, intervals: [], isToday: false, isFuture: false, leaves: pending },
    compileRules({ countPending: false }), { dayType: 'half-pm' });
  assert.equal(off.leaveLocked, false);
  assert.equal(off.dayType, 'half-pm');
});

test('afternoon off from Odoo: a missing check-out is assumed at 13:15, not 18:30', () => {
  const d = dayOv([['08:00', null]], null, { leaves: ODOO_AFTERNOON_OFF, isToday: true });
  assert.equal(fmt(d.blocks[0].out), '13:15');
});

test('casual leave cannot be added on the part of the day that is time off in Odoo', () => {
  const am = dayOv([], { casual: { in: '10:00', out: '11:00' } }, { leaves: ODOO_MORNING_OFF });
  assert.ok(am.casualErrors.length > 0);
  assert.equal(am.casual, null);
  const pm = dayOv([], { casual: { in: '15:00', out: '16:00' } }, { leaves: ODOO_MORNING_OFF });
  assert.deepEqual(pm.casualErrors, []);
  const full = dayOv([], { casual: { in: '15:00', out: '16:00' } }, { leaves: [L('07:30', '18:30', 'validate', 'Annual Leave')] });
  assert.equal(full.casual, null); // a full day off has no room for casual leave
  assert.ok(full.editNotes.some((n) => /full day off/.test(n)));
});

test('Friday with the afternoon off in Odoo: leaving time stays in the morning', () => {
  const long = [['08:30', '13:15'], ['14:15', '18:30']]; // 9:00 a day
  const inputs = [0, 1, 2, 3, 4, 5, 6].map((i) => ({
    date: `2026-11-${16 + i}`, weekday: i, intervals: i < 4 ? iv(long) : [], isToday: false, isFuture: i >= 4,
    leaves: i === 4 ? ODOO_AFTERNOON_OFF : undefined,
  }));
  const w = computeWeek(inputs, null, null, null);
  assert.ok(w.finishAt <= toMin('13:15'));
});

// ---- planner messages and choices

test('durations are written as hours and minutes, not like a clock time', () => {
  assert.equal(fmtDur(toMin('17:30')), '17h 30m');
  assert.equal(fmtDur(toMin('06:00')), '6h');
  assert.equal(fmtDur(toMin('00:45')), '45m');
  assert.equal(fmtDur(0), '0h');
  assert.equal(fmtDur(-90), '-1h 30m');
});

test('planner says what it moved: morning off pushes an early arrival to 14:15', () => {
  const d = dayOv([], { intervals: [c('08:00', '12:00'), c('14:00', '18:00')] }, { leaves: ODOO_MORNING_OFF });
  assert.equal(d.editNotes.length, 2); // 08:00 and 14:00 both start too early
  assert.match(d.editNotes[0], /morning is time off in Odoo/);
  assert.match(d.editNotes[0], /08:00 was moved to 14:15/);
  assert.match(d.editNotes[1], /14:00 was moved to 14:15/);
});

test('planner says what it moved: afternoon off cuts a late check-out to 13:15', () => {
  const d = dayOv([], { intervals: [c('08:00', '17:00')] }, { leaves: ODOO_AFTERNOON_OFF });
  assert.match(d.editNotes[0], /afternoon is time off in Odoo/);
  assert.match(d.editNotes[0], /17:00 was moved to 13:15/);
});

test('planner says so when a full day off removes the times you added', () => {
  const d = dayOv([], { intervals: [c('09:00', '17:00')] }, { leaves: [L('07:30', '18:30', 'validate', 'Annual Leave')] });
  assert.match(d.editNotes[0], /full day off, so the times you added were removed/);
});

test('no message when nothing had to change', () => {
  assert.deepEqual(dayOv([['08:00', '12:00']], { intervals: [c('08:00', '12:00'), c('13:00', '17:00')] }).editNotes, []);
  assert.deepEqual(dayOv([], { intervals: [c('15:00', '17:00')] }, { leaves: ODOO_MORNING_OFF }).editNotes, []);
});

test('casual leave choices: starts inside core hours, lengths that still fit', () => {
  const starts = casualStarts(0, R).map(fmt);
  assert.equal(starts[0], '09:00');
  assert.ok(starts.includes('12:15') && !starts.includes('12:30')); // 12:15 + 0:30 = 12:45
  assert.ok(starts.includes('16:30') && !starts.includes('16:45'));
  assert.deepEqual(casualLengths(toMin('09:00'), 0, R).map(fmt), ['00:30', '00:45', '01:00', '01:15', '01:30', '01:45', '02:00']);
  assert.deepEqual(casualLengths(toMin('12:00'), 0, R).map(fmt), ['00:30', '00:45']); // must end by 12:45
  assert.deepEqual(casualLengths(toMin('13:00'), 0, R), []);
});

test('casual leave choices on Friday afternoon stop at 16:00', () => {
  const starts = casualStarts(4, R).map(fmt);
  assert.ok(starts.includes('15:30') && !starts.includes('15:45'));
  assert.deepEqual(casualLengths(toMin('15:00'), 4, R).map(fmt), ['00:30', '00:45', '01:00']);
});

test('casual leave choices respect time off from Odoo', () => {
  const am = casualStarts(0, R, { from: toMin('14:15') }).map(fmt);
  assert.equal(am[0], '15:00'); // core afternoon starts at 15:00, after the 14:15 limit
  const pm = casualStarts(0, R, { to: toMin('13:15') }).map(fmt);
  assert.ok(pm.every((x) => x < '13:15'));
  assert.deepEqual(casualStarts(0, R, { none: true }), []);
});

// ---- day types you can choose depend on what you recorded

test('checked in this morning: morning off and full day off are not offered', () => {
  const d = dayOv([['08:00', '12:00']], null);
  assert.deepEqual(d.dayTypeChoices, ['normal', 'half-pm']);
  assert.match(d.dayTypeNote, /Morning off and full day off aren't offered/);
});

test('in the office all day: no leave is offered', () => {
  const d = dayOv([['08:00', '12:00'], ['13:00', '17:00']], null);
  assert.deepEqual(d.dayTypeChoices, ['normal']);
  assert.match(d.dayTypeNote, /morning and this afternoon/);
});

test('only came in the afternoon: afternoon off and full day are not offered, morning off is', () => {
  const d = dayOv([['14:20', '18:00']], null);
  assert.deepEqual(d.dayTypeChoices, ['normal', 'half-am']);
});

test('nothing recorded: every day type is offered', () => {
  assert.deepEqual(dayOv([], null).dayTypeChoices, ['normal', 'half-am', 'half-pm', 'full']);
  assert.equal(dayOv([], null).dayTypeNote, '');
});

test('still checked in today: the afternoon is only ruled out once it has started', () => {
  const open = [['08:00', null]];
  const early = buildDay({ date: '2026-11-16', weekday: 0, intervals: iv(open), isToday: true, isFuture: false }, R, null, toMin('11:00'));
  assert.deepEqual(early.dayTypeChoices, ['normal', 'half-pm']);
  const late = buildDay({ date: '2026-11-16', weekday: 0, intervals: iv(open), isToday: true, isFuture: false }, R, null, toMin('15:00'));
  assert.deepEqual(late.dayTypeChoices, ['normal']);
  // computeWeek passes the current time along
  const inputs = [0, 1, 2, 3, 4, 5, 6].map((i) => ({
    date: `2026-11-${16 + i}`, weekday: i, intervals: i === 0 ? iv(open) : [], isToday: i === 0, isFuture: i > 0,
  }));
  assert.deepEqual(computeWeek(inputs, null, toMin('15:00'), null).days[0].dayTypeChoices, ['normal']);
});

test('a leave chosen earlier is dropped when your check-ins rule it out', () => {
  const d = dayOv([['08:00', '12:00']], { dayType: 'half-am' });
  assert.equal(d.dayType, 'normal');
  assert.equal(d.edited, false);
  assert.match(d.editNotes[0], /Half day: morning off was removed/);
  // a valid choice is kept
  assert.equal(dayOv([['08:00', '12:00']], { dayType: 'half-pm' }).dayType, 'half-pm');
});

test('time off from Odoo is not affected by the check-in rule', () => {
  const d = dayOv([['08:30', '13:15'], ['14:30', '18:30']], null, { leaves: ODOO_AFTERNOON_OFF });
  assert.equal(d.dayType, 'half-pm');
  assert.equal(d.leaveLocked, true);
});

test('weekends offer no leave', () => {
  const d = buildDay({ date: '2026-11-21', weekday: 5, intervals: [], isToday: false, isFuture: true }, R, null);
  assert.deepEqual(d.dayTypeChoices, ['normal']);
});

// ---- the last open day: Friday, or earlier when the days after it are off

const weekFrom = (perDay, todayIndex, overrides, leavesByIndex = {}, now) => computeWeek(perDay.map((p, i) => ({
  date: `2026-11-${16 + i}`, weekday: i, intervals: iv(p),
  isToday: i === todayIndex, isFuture: i > todayIndex, leaves: leavesByIndex[i],
})), null, now == null ? null : toMin(now), overrides);
const eight = [['09:00', '13:15'], ['14:15', '18:00']]; // 8:00

test('Thursday and Friday off (planned): the last open day is Wednesday', () => {
  const w = weekFrom([eight, eight, [], [], [], [], []], 2, {
    '2026-11-19': { dayType: 'full' }, '2026-11-20': { dayType: 'full' },
  });
  assert.equal(w.finishDay.weekday, 2);
  // Mon + Tue 16h, Thu + Fri leave 16h: Wednesday needs 8h = 09:00-13:15 and 14:15-18:00
  assert.equal(fmt(w.finishAt), '18:00');
  assert.equal(fmt(w.projected), '40:30'); // Wednesday keeps its normal end (8:30) in the total
  assert.equal(fmt(w.shortfall), '00:00');
});

test('Thursday and Friday off in Odoo (approved): the last open day is Wednesday', () => {
  const off = [L('07:30', '18:30', 'validate', 'Annual Leave')];
  const w = weekFrom([eight, eight, [], [], [], [], []], 2, null, { 3: off, 4: off });
  assert.equal(w.finishDay.weekday, 2);
  assert.equal(fmt(w.finishAt), '18:00');
});

test('only Friday off: the last open day is Thursday', () => {
  const w = weekFrom([eight, eight, eight, [], [], [], []], 3, { '2026-11-20': { dayType: 'full' } });
  assert.equal(w.finishDay.weekday, 3);
  // 24h done + Friday 8h leave = 32h: Thursday needs 8h
  assert.equal(fmt(w.finishAt), '18:00');
});

test('a half day on Friday still leaves Friday as the last open day', () => {
  const w = weekFrom([eight, eight, eight, eight, [], [], []], 4, { '2026-11-20': { dayType: 'half-pm' } });
  assert.equal(w.finishDay.weekday, 4);
});

test('the last open day never ends before core hours end', () => {
  const long = [['07:30', '13:15'], ['14:15', '18:30']]; // 9:30
  const w = weekFrom([long, long, [], [], [], [], []], 2, {
    '2026-11-19': { dayType: 'full' }, '2026-11-20': { dayType: 'full' },
  });
  // 19h + 16h leave = 35h, Wednesday needs 5h but core hours run to 17:00
  assert.equal(w.finishDay.weekday, 2);
  assert.equal(fmt(w.finishAt), '17:00');
});

test('when it is today, "leave today at" is the weekly-target time, not the 8h time', () => {
  const short = [['09:00', '13:15'], ['14:15', '16:00']]; // 6:00
  const w = weekFrom([short, short, [], [], [], [], []], 2, {
    '2026-11-19': { dayType: 'full' }, '2026-11-20': { dayType: 'full' },
  });
  assert.equal(w.finishDay.weekday, 2);
  assert.equal(w.todayLeaveAt, w.finishAt);
  assert.equal(fmt(w.finishAt), '18:30'); // 12h + 16h = 28h, needs 12h on Wednesday: capped at 18:30
  assert.ok(w.shortfall > 0);
});

test('every weekday off: there is no last open day', () => {
  const off = { dayType: 'full' };
  const w = weekFrom(empty(), 0, { '2026-11-16': off, '2026-11-17': off, '2026-11-18': off, '2026-11-19': off, '2026-11-20': off });
  assert.equal(w.finishDay, null);
  assert.equal(w.finishAt, null);
  assert.equal(w.lastWorkDay, null);
});

test('the last open day has passed: no leaving time, but we know which day it was', () => {
  // Wednesday was the last working day and it is now Thursday (off)
  const w = weekFrom([eight, eight, eight, [], [], [], []], 3, {
    '2026-11-19': { dayType: 'full' }, '2026-11-20': { dayType: 'full' },
  });
  assert.equal(w.finishAt, null);
  assert.equal(w.finishDay, null);
  assert.equal(w.lastWorkDay.weekday, 2);
});

test('a day you planned with fixed times is skipped: the day before gets the leaving time', () => {
  // Friday planned 08:00-17:00 (closed, 8:00), so Thursday is the last day with an end that can move
  const w = weekFrom([eight, eight, eight, [], [], [], []], 3, { '2026-11-20': { intervals: [c('08:00', '17:00')] } });
  assert.equal(w.finishDay.weekday, 3);
  assert.equal(fmt(w.finishAt), '18:00');
  assert.equal(fmt(w.projected), '40:30'); // Thursday keeps its normal end in the total
});

test('weekends are never the last open day', () => {
  const w = weekFrom(empty(), 0, null);
  assert.equal(w.finishDay.weekday, 4);
});

// ---- every open day shows its own earliest finish

test('an open day that is not the last gets the time that reaches 8h', () => {
  const w = weekFrom(empty(), 0, null);
  const mon = w.days[0];
  assert.equal(mon.leaveTarget, 'day');
  assert.equal(fmt(mon.leaveAt), '18:00'); // 09:00-13:15 (4:15) + 14:15-18:00 (3:45)
  // Friday is the last open day and reaches the week
  assert.equal(w.days[4].leaveTarget, 'week');
  assert.equal(w.days[4].leaveAt, w.finishAt);
});

test('the last open day carries the weekly finish time when Thursday and Friday are off', () => {
  const w = weekFrom([eight, eight, [], [], [], [], []], 2, {
    '2026-11-19': { dayType: 'full' }, '2026-11-20': { dayType: 'full' },
  });
  assert.equal(w.days[2].leaveTarget, 'week');
  assert.equal(fmt(w.days[2].leaveAt), '18:00');
  assert.equal(w.days[3].leaveAt, null); // day off
  assert.equal(w.days[4].leaveAt, null);
  assert.equal(w.todayLeaveAt, w.days[2].leaveAt);
});

test('past days, finished days and weekends have no finish suggestion', () => {
  const w = weekFrom([eight, eight, [], [], [], [], []], 2, null);
  assert.equal(w.days[0].leaveAt, null); // past
  assert.equal(w.days[5].leaveAt, null); // weekend
  const fixed = weekFrom([eight, eight, eight, [], [], [], []], 3, { '2026-11-20': { intervals: [c('08:00', '17:00')] } });
  // a drafted day still gets a suggestion, and it keeps the draft end it was given
  assert.equal(fmt(fixed.days[4].leaveAt), '17:00');
  assert.equal(fmt(fixed.days[4].draftEnd), '17:00');
  assert.equal(fixed.days[3].leaveTarget, 'week'); // Thursday is still the last day with an open end
});

test('checking in today: the suggestion follows the open check-in', () => {
  const w = weekFrom([eight, eight, [['08:00', null]], [], [], [], []], 2, null, {}, '10:00');
  const wed = w.days[2];
  assert.equal(wed.leaveTarget, 'day');
  // 08:00-13:15 (5:15) + 2:45 from 14:15 -> 17:00
  assert.equal(fmt(wed.leaveAt), '17:00');
  assert.equal(w.todayLeaveAt, wed.leaveAt);
});

// ---- what the corner button says

test('button: a normal week shows the Friday finish', () => {
  const s = weekSummary(weekFrom(empty(), 0, null));
  assert.equal(s.kind, 'finish');
  assert.equal(s.weekday, 4);
  assert.equal(fmt(s.at), '16:00');
  assert.equal(s.today, false);
});

test('button: with Thursday and Friday off it shows the Wednesday finish', () => {
  const w = weekFrom([eight, eight, [], [], [], [], []], 2, { '2026-11-19': { dayType: 'full' }, '2026-11-20': { dayType: 'full' } });
  const s = weekSummary(w);
  assert.equal(s.kind, 'finish');
  assert.equal(s.weekday, 2);
  assert.equal(s.today, true);
  assert.equal(fmt(s.at), '18:00');
});

test('button: a week that cannot reach 40h says how short it is', () => {
  const short = [['09:00', '13:00']]; // 4h
  const s = weekSummary(weekFrom([short, short, short, [], [], [], []], 3, null));
  assert.equal(s.kind, 'short');
  assert.ok(s.short > 0);
});

test('button: 40h worked is done', () => {
  const s = weekSummary(weekFrom([eight, eight, eight, eight, eight, [], []], 4, null));
  assert.equal(s.kind, 'done');
});

test('button: a plan that reaches 40h with every remaining day off is on track', () => {
  const off = { dayType: 'full' };
  // Mon-Wed 24h, Thursday (today) and Friday are days off: 40h in total, nothing left to adjust
  const w = weekFrom([eight, eight, eight, [], [], [], []], 3, { '2026-11-19': off, '2026-11-20': off });
  assert.equal(w.finishDay, null);
  assert.equal(weekSummary(w).kind, 'ontrack');
});

// ---- drafts end with the day

const doneInput = (pairs, extra = {}) => ({ date: '2026-11-18', weekday: 2, intervals: iv(pairs), isToday: true, isFuture: false, ...extra });

test('a day that is over is finished, with or without check-ins', () => {
  assert.equal(isDayDone(doneInput([['08:00', '17:00']], { isToday: false, isFuture: false }), R, null), true);
  assert.equal(isDayDone(doneInput([], { isToday: false, isFuture: false }), R, null), true);
});

test('a day that has not started is not finished', () => {
  assert.equal(isDayDone(doneInput([], { isToday: false, isFuture: true }), R, toMin('12:00')), false);
});

test('today: checked out for good at or after the time you must stay until', () => {
  assert.equal(isDayDone(doneInput([['08:00', '13:00'], ['14:00', '17:05']]), R, toMin('17:10')), true);
});

test('today: out for lunch, still checked in, or not started are not finished', () => {
  assert.equal(isDayDone(doneInput([['08:00', '12:30']]), R, toMin('13:00')), false); // lunch
  assert.equal(isDayDone(doneInput([['08:00', '12:30'], ['14:00', null]]), R, toMin('15:00')), false); // back in
  assert.equal(isDayDone(doneInput([]), R, toMin('15:00')), false);
});

test('today: left before the stay-until time, finished once the counted day has ended', () => {
  const early = doneInput([['08:00', '12:30'], ['14:00', '16:30']]);
  assert.equal(isDayDone(early, R, toMin('16:45')), false); // could still come back
  assert.equal(isDayDone(early, R, toMin('18:30')), true);
});

test('Friday is finished by 16:00, the end of its core hours', () => {
  const fri = { weekday: 4, date: '2026-11-20' };
  assert.equal(isDayDone(doneInput([['08:00', '13:00'], ['14:00', '16:05']], fri), R, toMin('16:10')), true);
  assert.equal(isDayDone(doneInput([['08:00', '13:00'], ['14:00', '15:30']], fri), R, toMin('15:40')), false);
});

test('with the afternoon off in Odoo, leaving at the end of the morning core hours finishes the day', () => {
  const input = doneInput([['08:00', '12:50']], { leaves: ODOO_AFTERNOON_OFF });
  assert.equal(isDayDone(input, R, toMin('13:00')), true);
});

test('a weekend day today is not treated as finished', () => {
  assert.equal(isDayDone(doneInput([['09:00', '12:00']], { weekday: 5, date: '2026-11-21' }), R, toMin('19:00')), false);
});

// ---- casual leave from Odoo is final

test('Odoo already has casual leave that day: a casual leave from the planner is not added', () => {
  const d = dayOv([['09:00', '13:15'], ['14:15', '16:00']], { casual: { in: '16:00', out: '17:00' } },
    { leaves: [L('10:00', '11:00', 'validate', 'Casual Leave')] });
  assert.equal(d.odooLeaves.length, 1);
  assert.equal(d.casual, null);
  assert.equal(d.casualInput, undefined);
  assert.equal(d.edited, false);
  assert.match(d.editNotes[0], /Odoo already has casual leave on this day/);
});

test('pending casual leave in Odoo also locks the casual leave for the day', () => {
  const d = dayOv([], { casual: { in: '10:00', out: '11:00' } }, { leaves: [L('15:00', '16:00', 'confirm', 'Casual Leave')] });
  assert.equal(d.odooLeaves.length, 1);
  assert.equal(d.casual, null);
});

test('without casual leave in Odoo the planner casual leave still counts', () => {
  const d = dayOv([], { casual: { in: '10:00', out: '11:00' } }, { isFuture: true });
  assert.equal(d.casual.in, toMin('10:00'));
  assert.equal(d.edited, true);
});

// ---- a draft can't change the past once you have checked in today

const todayAt = (pairs, now, ov, extra = {}) => buildDay(
  { date: '2026-11-16', weekday: 0, intervals: iv(pairs), isToday: true, isFuture: false, ...extra }, R, ov, toMin(now));

test('drafted 09:00-17:41, then checked in at 09:58: the check-in stands and stays open', () => {
  const d = todayAt([['09:58', null]], '15:09', { intervals: [c('09:00', '17:41')] });
  assert.equal(d.editIntervals.length, 1);
  const only = d.editIntervals[0];
  assert.equal(fmt(only.in), '09:58');
  assert.equal(only.inFixed, true);
  assert.equal(only.out, null); // open, so the finish time is calculated
  assert.match(d.editNotes[0], /Your draft from 09:00 was replaced by what Odoo recorded/);
  assert.match(d.editNotes[0], /finish time is calculated again/);
  // time before the check-in is not counted as presence
  assert.equal(fmt(d.blocks[0].in), '09:58');
});

test('after that, the last open day still has its finish time', () => {
  // Mon-Wed done, today is Thursday (checked in 09:58, drafted before), Friday is a day off
  const done = (a, b) => [[a, b]];
  const inputs = [0, 1, 2, 3, 4, 5, 6].map((i) => ({
    date: `2026-11-${16 + i}`, weekday: i,
    intervals: i < 3 ? iv([['08:00', '13:15'], ['14:15', '17:00']]) : i === 3 ? iv([['09:58', null]]) : [],
    isToday: i === 3, isFuture: i > 3,
  }));
  const w = computeWeek(inputs, null, toMin('15:09'), {
    '2026-11-19': { intervals: [c('09:00', '17:41')] }, '2026-11-20': { dayType: 'full' },
  });
  assert.equal(w.finishDay.weekday, 3); // Thursday, today: the last open day
  assert.ok(w.finishAt != null);
  assert.equal(w.days[3].leaveAt, w.finishAt);
  assert.equal(w.days[3].leaveTarget, 'week');
});

test('a draft that is entirely in the past is removed once you have checked in', () => {
  const d = todayAt([['09:58', null]], '15:09', { intervals: [c('08:00', '09:00')] });
  assert.equal(d.editIntervals.length, 1);
  assert.match(d.editNotes[0], /08:00–09:00 was removed: that time has passed/);
});

test('a draft that is still ahead stays editable', () => {
  const d = todayAt([['09:58', null]], '15:09', { intervals: [c('16:00', '18:00')] });
  assert.equal(d.editIntervals.length, 2);
  assert.deepEqual(d.editNotes, []);
  const draft = d.editIntervals.find((x) => !x.inFixed);
  assert.equal(fmt(draft.in), '16:00');
});

test('checked out for lunch: only the part of the draft that is ahead stays', () => {
  const d = todayAt([['09:58', '12:30']], '13:00', { intervals: [c('09:00', '17:41')] });
  const draft = d.editIntervals.find((x) => !x.inFixed && !x.fixed);
  assert.equal(fmt(draft.in), '13:00');
  assert.equal(fmt(draft.out), '17:41');
  assert.match(d.editNotes[0], /Your draft now starts at 13:00/);
});

test('an open-ended draft is dropped when you are already checked in', () => {
  const d = todayAt([['09:58', null]], '15:09', { intervals: [{ in: toMin('09:00'), out: null }] });
  assert.equal(d.editIntervals.length, 1);
  assert.equal(d.editIntervals[0].inFixed, true);
});

test('no check-in yet today: your drafted times are left alone', () => {
  const d = todayAt([], '10:00', { intervals: [c('09:00', '17:00')] });
  assert.equal(d.editIntervals.length, 1);
  assert.deepEqual(d.editNotes, []);
  assert.equal(fmt(d.editIntervals[0].in), '09:00');
});

test('other days are not affected', () => {
  const future = buildDay({ date: '2026-11-17', weekday: 1, intervals: [], isToday: false, isFuture: true }, R,
    { intervals: [c('09:00', '17:00')] }, toMin('15:00'));
  assert.deepEqual(future.editNotes, []);
});

// ---- a drafted check-out still gets a finish suggestion

const wed9 = [['08:00', '13:15'], ['14:15', '18:00']]; // 9:00

test('today checked in with a drafted check-out: the finish time is still suggested', () => {
  // Mon 8h, Tue 8h, Wed 9h, today Thu checked in 09:58 with a draft check-out 17:20, Friday off
  const inputs = [0, 1, 2, 3, 4, 5, 6].map((i) => ({
    date: `2026-11-${16 + i}`, weekday: i,
    intervals: i < 2 ? iv(eight) : i === 2 ? iv(wed9) : i === 3 ? iv([['09:58', null]]) : [],
    isToday: i === 3, isFuture: i > 3,
  }));
  const w = computeWeek(inputs, null, toMin('15:21'), { '2026-11-19': { intervals: [c('09:58', '17:20')] }, '2026-11-20': { dayType: 'full' } });
  assert.equal(w.finishDay.weekday, 3);
  assert.equal(w.finishFixed, true);
  assert.equal(fmt(w.finishDraft), '17:20');
  assert.equal(w.finishReaches, true);
  assert.equal(fmt(w.finishAt), '17:58'); // 25:00 + 6:22 + 8:00 leave = 39:22, so 38 minutes more
  // the draft stays as drafted in the totals, so it shows as short
  assert.equal(fmt(w.projected), '39:22');
  assert.equal(fmt(w.shortfall), '00:38');
  assert.equal(fmt(w.days[3].leaveAt), '17:58');
  assert.equal(fmt(w.days[3].draftEnd), '17:20');
  // and the button says when to leave, not just "short"
  const s = weekSummary(w);
  assert.equal(s.kind, 'finish');
  assert.equal(fmt(s.at), '17:58');
});

test('a draft that already reaches the target: the suggestion is not later than the draft', () => {
  const inputs = [0, 1, 2, 3, 4, 5, 6].map((i) => ({
    date: `2026-11-${16 + i}`, weekday: i,
    intervals: i < 3 ? iv(eight) : i === 3 ? iv([['08:00', null]]) : [],
    isToday: i === 3, isFuture: i > 3,
  }));
  const w = computeWeek(inputs, null, toMin('15:00'), { '2026-11-19': { intervals: [c('08:00', '18:00')] }, '2026-11-20': { dayType: 'full' } });
  assert.equal(w.shortfall, 0);
  assert.ok(w.finishAt <= toMin('18:00'));
  assert.equal(w.finishReaches, true);
});

test('a drafted day that is not the last open day still shows its own earliest finish', () => {
  // Wednesday (today) drafted 08:00-17:00, Thursday and Friday estimated: Friday is the last open day
  const w = weekFrom([eight, eight, [['08:00', null]], [], [], [], []], 2, { '2026-11-18': { intervals: [c('08:00', '17:00')] } }, {}, '10:00');
  assert.equal(w.finishDay.weekday, 4);
  assert.equal(w.finishFixed, false);
  assert.equal(w.days[2].leaveTarget, 'day');
  assert.equal(fmt(w.days[2].draftEnd), '17:00');
  assert.ok(w.days[2].leaveAt != null);
});

test('when no day has any end that can change, there is no suggestion', () => {
  const w = weekFrom([eight, eight, eight, eight, eight, [], []], 4, null);
  assert.equal(w.finishAt, null);
  assert.equal(w.finishFixed, false);
});

// ---- no custom times or casual leave on a full day off

test('a full day off you choose yourself: custom times are not added on top', () => {
  const d = dayOv([], { dayType: 'full', intervals: [c('08:00', '17:00')] }, { isFuture: true });
  assert.equal(d.dayType, 'full');
  assert.deepEqual(d.limits, { none: true });
  assert.equal(d.editIntervals.length, 0);
  assert.match(d.editNotes[0], /full day off, so the times you added were removed/);
  assert.equal(hrs(d), '08:00'); // exactly the 8h of the day off, not more
});

test('a full day off you choose yourself: casual leave is not added on top', () => {
  const d = dayOv([], { dayType: 'full', casual: { in: '10:00', out: '11:00' } }, { isFuture: true });
  assert.equal(d.casual, null);
  assert.equal(d.casualInput, undefined);
  assert.equal(hrs(d), '08:00');
  assert.ok(d.editNotes.some((n) => /full day off/.test(n)));
});

test('choosing a full day after drafting times removes the times and says so', () => {
  const inputs = [0, 1, 2, 3, 4, 5, 6].map((i) => ({
    date: `2026-11-${16 + i}`, weekday: i, intervals: [], isToday: i === 0, isFuture: i > 0,
  }));
  const w = computeWeek(inputs, null, null, { '2026-11-17': { dayType: 'full', intervals: [c('09:00', '18:00')] } });
  assert.equal(fmt(w.days[1].hours), '08:00');
});

test('half days still allow extra time, only a full day off does not', () => {
  const half = dayOv([], { dayType: 'half-pm', intervals: [c('08:00', '12:00')] }, { isFuture: true });
  assert.equal(half.limits, null);
  assert.equal(half.editIntervals.length, 1);
});

// ---- new times start and end around casual leave

test('no casual leave: a new time starts at 09:00 and has no fixed end', () => {
  const d = dayOv([], null, { isFuture: true });
  assert.equal(fmt(d.startFrom), '09:00');
  assert.equal(d.startReason, null);
  assert.equal(d.endBy, null);
});

test('casual leave at the start of the day: a new time starts when it ends', () => {
  const d = dayOv([], { casual: { in: '09:00', out: '10:00' } }, { isFuture: true });
  assert.equal(fmt(d.startFrom), '10:00');
  assert.equal(d.startReason, 'casual leave');
  assert.equal(d.endBy, null);
});

test('casual leave at the end of the day: a new time ends when it begins', () => {
  const d = dayOv([], { casual: { in: '16:00', out: '17:00' } }, { isFuture: true });
  assert.equal(fmt(d.endBy), '16:00');
  assert.equal(fmt(d.startFrom), '09:00');
});

test('casual leave from Odoo at the start of the day counts as well', () => {
  const d = dayOv([], null, { isFuture: true, leaves: [L('09:00', '10:30', 'validate', 'Casual Leave')] });
  assert.equal(fmt(d.startFrom), '10:30');
  assert.equal(d.startReason, 'casual leave');
});

test('casual leave in the middle of the day changes nothing', () => {
  const d = dayOv([], { casual: { in: '11:00', out: '12:00' } }, { isFuture: true });
  assert.equal(fmt(d.startFrom), '09:00');
  assert.equal(d.endBy, null);
});

test('a morning off from Odoo: a new time starts at 14:15', () => {
  const d = dayOv([], null, { isFuture: true, leaves: ODOO_MORNING_OFF });
  assert.equal(fmt(d.startFrom), '14:15');
  assert.equal(d.startReason, 'morning off');
});

test('recorded check-in/out keep their seconds, like Odoo (Tue 07:38:50-17:03:10 is 8:24, not 8:25)', () => {
  globalThis.location = { origin: '' };
  require('../src/odoo.js');
  const O = globalThis.HorarioOdoo;
  // Europe/Nicosia is UTC+2 in winter: 05:38:50Z = 07:38:50 local, 15:03:10Z = 17:03:10 local
  const rows = [{ date: '2026-12-08', check_in: '2026-12-08 05:38:50', check_out: '2026-12-08 15:03:10' }];
  const inputs = O.toWeekInputs(rows, '2026-12-07', 'Europe/Nicosia', []).map((d, i) => ({ ...d, isToday: false, isFuture: i > 1 }));
  const tue = cw(inputs).days[1];
  assert.equal(fmtDur(tue.hours), '8h 24m');
  // clock times are cut off, not rounded up
  assert.equal(fmt(inputs[1].intervals[0].in), '07:38');
  assert.equal(fmt(inputs[1].intervals[0].out), '17:03');
});

test('fmt cuts seconds off instead of rounding, and ignores float error', () => {
  assert.equal(fmt(7 * 60 + 38 + 50 / 60), '07:38');
  assert.equal(fmt(459.9999999), '07:40');
  assert.equal(fmt(0), '00:00');
});

// ---- recorded times keep seconds: a time you type still matches the recorded check-in

const withSeconds = (hhmm, sec) => toMin(hhmm) + sec / 60;

test('typing a check-out on a check-in that has seconds keeps it (08:32:40, typed 17:35)', () => {
  const input = { date: '2026-12-10', weekday: 3, intervals: [{ in: withSeconds('08:32', 40), out: null }], isToday: true, isFuture: false };
  const d = buildDay(input, R, { intervals: [c('08:32', '17:35')] }, toMin('17:29'));
  assert.equal(d.editIntervals.length, 1);
  assert.equal(d.editIntervals[0].inFixed, true);
  assert.equal(fmt(d.editIntervals[0].out), '17:35');
  assert.deepEqual(d.editNotes, []);
  assert.equal(d.editIntervals[0].in, withSeconds('08:32', 40)); // the exact recorded time is kept
});

test('a check-in with seconds is not turned into two rows when you edit another field', () => {
  const input = { date: '2026-12-10', weekday: 3, intervals: [{ in: withSeconds('08:32', 40), out: withSeconds('12:00', 15) }], isToday: false, isFuture: false };
  const d = buildDay(input, R, { intervals: [c('08:32', '12:00'), c('13:00', '17:00')] });
  assert.equal(d.editIntervals.length, 2);
  assert.equal(d.editIntervals[0].fixed, true);
  assert.equal(d.editIntervals[0].out, withSeconds('12:00', 15)); // the recorded check-out keeps its seconds
});

test('a drafted time before your check-in is still removed when it does not match any recorded time', () => {
  const input = { date: '2026-12-10', weekday: 3, intervals: [{ in: withSeconds('08:32', 40), out: null }], isToday: true, isFuture: false };
  const d = buildDay(input, R, { intervals: [c('08:00', '12:00')] }, toMin('17:29'));
  assert.equal(d.editIntervals.length, 1);
  assert.match(d.editNotes[0], /08:00–12:00 was removed/);
});

// ---- the week total is the real sum of the plan: the last open day is never cut

const sumOfDays = (w) => w.days.reduce((a, d) => a + d.hours, 0);

test('planning over 40h shows the real sum, not 40h', () => {
  // Mon-Thu drafted 10h each (40h) and Friday estimated: the total is 40h + a full Friday, not 40h
  const long = { intervals: [c('07:30', '18:30')] }; // 10h
  const w = weekFrom(empty(), 0, { '2026-11-16': long, '2026-11-17': long, '2026-11-18': long, '2026-11-19': long }, {});
  assert.equal(fmt(w.projected), '48:30'); // 4 x 10h + Friday 8:30
  assert.equal(fmt(w.days[4].hours), '08:30'); // Friday keeps its normal end
  assert.equal(w.shortfall, 0);
});

test('a little over 40h is shown as it is', () => {
  // Mon-Thu 8:30 each (34h) + Friday 8:30 = 42:30, and one more hour planned on Monday
  const w = weekFrom(empty(), 0, { '2026-11-16': { intervals: [c('07:30', '18:30')] } }, {});
  assert.equal(fmt(w.projected), '44:00'); // 10h + 3 x 8:30 + 8:30
});

test('the total is the sum of the day rows', () => {
  const w = weekFrom([eight, eight, [], [], [], [], []], 2, null);
  assert.equal(w.projected, sumOfDays(w));
});

test('the earliest finish is still suggested, without cutting the day', () => {
  const w = weekFrom(empty(), 0, null);
  assert.equal(fmt(w.finishAt), '16:00');
  assert.equal(fmt(w.days[4].hours), '08:30');
  assert.equal(fmt(w.days[4].leaveAt), '16:00');
  assert.equal(fmt(w.projected), '42:30');
});

test('a short week still reports how short it is, even leaving as late as possible', () => {
  const short = [['09:00', '13:00']]; // 4h
  const w = weekFrom([short, short, short, [], [], [], []], 3, null);
  // 12h + Thursday est 8:30 + Friday est 8:30 = 29h, leaving as late as possible (18:30) on Friday
  assert.ok(w.shortfall > 0);
  assert.equal(w.finishReaches, false);
  assert.equal(fmt(w.projected), '29:00');
  assert.equal(fmt(w.shortfall), '11:00');
});

test('a plan under 40h by only the last day: the shortfall is based on leaving as late as possible', () => {
  // Mon-Thu 8:00 each = 32h, Friday could add up to 8:30: reachable, so no shortfall even though the sum on paper is lower
  const w = weekFrom([eight, eight, eight, eight, [], [], []], 4, null);
  assert.equal(w.shortfall, 0);
  assert.equal(w.finishReaches, true);
});
