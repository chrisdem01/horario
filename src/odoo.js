/*
 * Horario: Odoo data access.
 *
 * Runs as a content script on the Odoo site, so requests go out with the user's own
 * Odoo session. No credentials are stored or sent anywhere else.
 */
(function (root) {
  'use strict';

  // Firefox content scripts need the page's fetch to send the page's origin and cookies.
  const pageFetch = (typeof content !== 'undefined' && content && typeof content.fetch === 'function')
    ? (...args) => content.fetch(...args)
    : (...args) => fetch(...args);

  async function rpc(path, params) {
    const res = await pageFetch(location.origin + path, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'call', id: Date.now(), params }),
    });
    if (!res.ok) throw new Error(`Odoo returned HTTP ${res.status}`);
    const json = await res.json();
    if (json.error) {
      throw new Error((json.error.data && json.error.data.message) || json.error.message || 'Odoo error');
    }
    return json.result;
  }

  async function getSession() {
    const info = await rpc('/web/session/get_session_info', {});
    if (!info || !info.uid) throw new Error('Not logged in to Odoo.');
    const context = info.user_context || {};
    return { uid: info.uid, tz: context.tz || 'Europe/Nicosia', context, name: info.name || '' };
  }

  // ---- date helpers (all on plain YYYY-MM-DD strings, done in UTC to avoid DST surprises)
  const isoToUTC = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const utcToISO = (ms) => new Date(ms).toISOString().slice(0, 10);
  const addDays = (iso, n) => utcToISO(isoToUTC(iso) + n * 86400000);
  const weekdayOf = (iso) => (new Date(isoToUTC(iso)).getUTCDay() + 6) % 7; // 0 = Monday

  function todayISO(tz) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(new Date());
  }

  const mondayOf = (iso) => addDays(iso, -weekdayOf(iso));

  // Odoo values can be UTC datetimes, float hours, or "HH:MM" strings depending on the field.
  function toLocalMinutes(value, tz) {
    if (value == null || value === false || value === '') return null;
    if (typeof value === 'number') return Math.round(value * 60);
    const s = String(value);
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s)) {
      const d = new Date(s.replace(' ', 'T').replace(/Z?$/, 'Z'));
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(d);
      const get = (t) => Number(parts.find((p) => p.type === t).value);
      return get('hour') * 60 + get('minute'); // seconds dropped, as the old app did
    }
    if (/^\d{1,2}:\d{2}/.test(s)) {
      const [h, m] = s.split(':').map(Number);
      return h * 60 + m;
    }
    return null;
  }

  // UTC datetime string -> { date: 'YYYY-MM-DD', min } in the user's time zone.
  function toLocalDateTime(value, tz) {
    if (!value) return null;
    const d = new Date(String(value).replace(' ', 'T').replace(/Z?$/, 'Z'));
    if (isNaN(d)) return null;
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(d);
    const get = (t) => parts.find((p) => p.type === t).value;
    return { date: `${get('year')}-${get('month')}-${get('day')}`, min: Number(get('hour')) * 60 + Number(get('minute')) };
  }

  // The logged-in user's time off overlapping this week (any state except cancelled/refused).
  async function fetchLeaves(session, mondayISO) {
    const from = addDays(mondayISO, -1) + ' 00:00:00';
    const to = addDays(mondayISO, 8) + ' 00:00:00';
    return rpc('/web/dataset/call_kw/hr.leave/search_read', {
      model: 'hr.leave',
      method: 'search_read',
      args: [],
      kwargs: {
        context: { ...session.context },
        domain: ['&', '&', '&',
          ['user_id', '=', session.uid],
          ['date_from', '<', to],
          ['date_to', '>', from],
          ['state', 'not in', ['cancel', 'refuse']]],
        fields: ['display_name', 'date_from', 'date_to', 'holiday_status_id', 'state'],
      },
    });
  }

  // Split leaves into per-day local time ranges.
  function leavesByDay(leaves, tz) {
    const out = {};
    for (const l of leaves || []) {
      const a = toLocalDateTime(l.date_from, tz);
      const b = toLocalDateTime(l.date_to, tz);
      if (!a || !b) continue;
      const name = Array.isArray(l.holiday_status_id) ? l.holiday_status_id[1] : (l.display_name || 'Time off');
      for (let d = a.date; d <= b.date; d = addDays(d, 1)) {
        const range = { in: d === a.date ? a.min : 0, out: d === b.date ? b.min : 24 * 60, state: l.state, name };
        if (range.out > range.in) (out[d] = out[d] || []).push(range);
      }
    }
    return out;
  }

  async function fetchWeek(session, mondayISO) {
    const sunday = addDays(mondayISO, 6);
    const result = await rpc('/web/dataset/call_kw/weekly.attendance/web_search_read', {
      model: 'weekly.attendance',
      method: 'web_search_read',
      args: [],
      kwargs: {
        specification: {
          date: {}, day: {}, check_in: {}, check_out: {},
          total_hours_worked: {}, in_work_hours: {}, time_off_hours: {}, is_absent: {},
        },
        offset: 0,
        order: 'date ASC',
        limit: 500,
        context: { ...session.context, bin_size: true },
        domain: ['&', '&',
          ['employee_id.user_id.id', '=', session.uid],
          ['date', '<=', sunday],
          ['date', '>', addDays(mondayISO, -1)]],
      },
    });
    return Array.isArray(result) ? result : (result && result.records) || [];
  }

  // Turn Odoo rows into one calc input per day, Monday to Sunday.
  // Each check-out/check-in creates a new row, so a day can have zero or many rows: match on date.
  // `leaves`: hr.leave records, or null if they couldn't be read (then time_off_hours is used instead).
  function toWeekInputs(rows, mondayISO, tz, leaves) {
    const today = todayISO(tz);
    const leaveDays = leaves ? leavesByDay(leaves, tz) : null;
    const out = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(mondayISO, i);
      const dayRows = rows.filter((r) => String(r.date).slice(0, 10) === date);
      out.push({
        date,
        weekday: i,
        intervals: dayRows.map((r) => ({ in: toLocalMinutes(r.check_in, tz), out: toLocalMinutes(r.check_out, tz) })),
        isToday: date === today,
        isFuture: date > today,
        timeOffHours: Math.max(0, ...dayRows.map((r) => Number(r.time_off_hours) || 0)),
        leaves: leaveDays ? (leaveDays[date] || []) : undefined,
        odooHours: dayRows.length ? dayRows.reduce((a, r) => a + (Number(r.total_hours_worked) || 0), 0) : null,
      });
    }
    return out;
  }

  function nowMinutes(tz) {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date());
    const get = (t) => Number(parts.find((p) => p.type === t).value);
    return get('hour') * 60 + get('minute');
  }

  root.HorarioOdoo = { getSession, fetchWeek, fetchLeaves, toWeekInputs, toLocalDateTime, todayISO, nowMinutes, mondayOf, addDays, toLocalMinutes };
})(typeof globalThis !== 'undefined' ? globalThis : this);
