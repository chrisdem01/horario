/*
 * Horario: on-page panel for Odoo.
 * A floating button (or the toolbar icon) opens this week's hours, time left and Friday leaving time.
 * Click a day to plan it: change times, mark half/full day leave or WFH, add casual leave.
 */
(function () {
  'use strict';
  if (window.top !== window || location.pathname.startsWith('/web/login')) return;
  if (globalThis.__horarioLoaded) return;
  globalThis.__horarioLoaded = true;

  const ext = globalThis.browser || globalThis.chrome;
  const VERSION = (ext && ext.runtime && ext.runtime.getManifest) ? ext.runtime.getManifest().version : '';
  console.info(`[Horario] loaded ${VERSION} on ${location.pathname}`);

  const { computeWeek, fmt, toMin, DAY_TYPES, DEFAULT_RULES } = globalThis.HorarioCalc;
  const Odoo = globalThis.HorarioOdoo;
  const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const REFRESH_MS = 5 * 60 * 1000;
  const KEEP_PLANS_DAYS = 60;

  // ---------- storage for planned changes (per browser, per person)
  const store = ext && ext.storage && ext.storage.local;
  let overrides = {};
  let settings = { countPending: true };
  async function loadOverrides() {
    try {
      const r = store ? await store.get('overrides') : {};
      overrides = (r && r.overrides) || {};
      const st = store ? await store.get('settings') : {};
      settings = { ...settings, ...((st && st.settings) || {}) };
      const cutoff = new Date(Date.now() - KEEP_PLANS_DAYS * 86400000).toISOString().slice(0, 10);
      for (const date of Object.keys(overrides)) if (date < cutoff) delete overrides[date];
    } catch (e) { console.warn('[Horario] could not load plans', e); }
  }
  async function saveOverrides() {
    try { if (store) await store.set({ overrides }); } catch (e) { console.warn('[Horario] could not save plans', e); }
  }

  // ---------- DOM
  const host = document.createElement('div');
  host.id = 'horario-root';
  const mount = () => { if (!host.isConnected) (document.body || document.documentElement).appendChild(host); };
  mount();
  setInterval(mount, 2000); // Odoo re-renders the page; put the button back if it gets removed
  const shadow = host.attachShadow({ mode: 'open' });

  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; }
      .wrap {
        --bg: #ffffff; --fg: #1f2328; --muted: #656d76; --line: #d8dee4; --soft: #f6f8fa;
        --accent: #0b6e99; --warn: #b35900; --ok: #1a7f37; --leave-bg: #e6f2fb; --casual-bg: #fff4d6;
        --est: #8c959f; --plan: #8250df;
        font: 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--fg);
      }
      @media (prefers-color-scheme: dark) {
        .wrap { --bg: #1c2128; --fg: #e6edf3; --muted: #9198a1; --line: #3d444d; --soft: #262c36;
                --accent: #4cb3e6; --warn: #f0883e; --ok: #3fb950; --leave-bg: #1b3446; --casual-bg: #3a3018;
                --est: #6e7681; --plan: #a371f7; }
      }
      .fab {
        position: fixed; right: 16px; bottom: 16px; z-index: 2147483646;
        display: flex; align-items: center; gap: 6px; padding: 8px 12px; border-radius: 999px;
        border: 1px solid var(--line); background: var(--bg); color: var(--fg); cursor: pointer;
        box-shadow: 0 2px 8px rgba(0,0,0,.15); font: inherit; font-weight: 600;
      }
      .fab:hover { border-color: var(--accent); }
      .fab .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); }
      .panel {
        position: fixed; right: 16px; bottom: 64px; z-index: 2147483647;
        width: min(660px, calc(100vw - 32px)); max-height: calc(100vh - 96px); overflow: auto;
        background: var(--bg); border: 1px solid var(--line); border-radius: 10px;
        box-shadow: 0 8px 28px rgba(0,0,0,.22); padding: 14px 16px 12px;
      }
      .panel[hidden] { display: none; }
      header { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
      header h2 { font-size: 15px; margin: 0; flex: 1; }
      button { font: inherit; color: var(--fg); }
      button.icon, button.small { border: 1px solid var(--line); background: var(--soft);
                    border-radius: 6px; padding: 3px 8px; cursor: pointer; }
      button.small { padding: 2px 8px; font-size: 12px; }
      button.icon:hover, button.small:hover { border-color: var(--accent); }
      button.link { border: 0; background: none; color: var(--accent); cursor: pointer; padding: 0; font-size: 12px; }
      .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; }
      @media (max-width: 560px) { .cards { grid-template-columns: repeat(2, 1fr); } }
      .card { background: var(--soft); border-radius: 8px; padding: 8px 10px; }
      .card .label { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: .03em; }
      .card .value { font-size: 20px; font-weight: 650; font-variant-numeric: tabular-nums; }
      .card .sub { color: var(--muted); font-size: 11px; }
      .warn { color: var(--warn); } .ok { color: var(--ok); }
      .banner { background: var(--soft); border-left: 3px solid var(--plan); border-radius: 6px; padding: 6px 10px;
                margin-bottom: 10px; display: flex; gap: 8px; align-items: center; font-size: 12px; }
      .banner span { flex: 1; }
      table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
      th, td { padding: 5px 6px; text-align: right; border-bottom: 1px solid var(--line); vertical-align: top; }
      th { color: var(--muted); font-weight: 600; font-size: 11px; }
      th:first-child, td:first-child, td.times, th.times { text-align: left; }
      td:first-child { white-space: nowrap; }
      tr.day { cursor: pointer; }
      tr.day:hover td { background: var(--soft); }
      tr.today td:first-child { box-shadow: inset 3px 0 0 var(--accent); }
      tr.open td { background: var(--soft); border-bottom-color: transparent; }
      tr.weekend td { color: var(--muted); }
      tfoot td { font-weight: 650; border-bottom: none; }
      .blk { display: inline-block; margin: 0 6px 2px 0; white-space: nowrap; }
      .chip { display: inline-block; margin: 0 6px 2px 0; padding: 0 5px; border-radius: 4px; font-size: 12px; white-space: nowrap; }
      .chip.lv { background: var(--leave-bg); }
      .chip.cas { background: var(--casual-bg); }
      .chip.pend { border: 1px dashed var(--line); color: var(--muted); }
      .chip.pendc { outline: 1px dashed var(--plan); outline-offset: -1px; }
      .switch { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); cursor: pointer; }
      .est { color: var(--est); font-style: italic; }
      .tag { font-size: 11px; color: var(--muted); }
      .tag.plan { color: var(--plan); font-weight: 600; }
      .rowwarn { display: block; font-size: 11px; color: var(--warn); margin-top: 2px; }
      tr.editor td { background: var(--soft); text-align: left; padding: 4px 10px 12px; white-space: normal; }
      .ed { display: grid; gap: 10px; }
      .ed .row { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; }
      .ed .row { flex-wrap: nowrap; align-items: flex-start; }
      .ed .lbl { flex: 0 0 92px; color: var(--muted); font-size: 12px; padding-top: 5px; }
      .ed .fields { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; flex: 1; }
      .ed .pair { display: inline-flex; align-items: center; gap: 4px; }
      .ed input[type=time], .ed select {
        font: inherit; color: var(--fg); background: var(--bg); border: 1px solid var(--line);
        border-radius: 6px; padding: 3px 6px; color-scheme: light dark;
      }
      .ed input.bad { border-color: var(--warn); }
      .ed .hint { font-size: 11px; color: var(--muted); }
      .ed .errs { font-size: 12px; color: var(--warn); }
      .legend, .note { color: var(--muted); font-size: 11px; margin-top: 8px; }
      .err { color: var(--warn); padding: 8px 0; }
    </style>
    <div class="wrap">
      <button class="fab" title="Horario: this week's hours"><span class="dot"></span><span class="fab-text">Hours</span></button>
      <section class="panel" hidden>
        <header>
          <button class="icon prev" title="Previous week">‹</button>
          <h2 class="title">This week</h2>
          <button class="icon next" title="Next week">›</button>
          <button class="icon refresh" title="Refresh from Odoo">↻</button>
          <button class="icon close" title="Close">✕</button>
        </header>
        <div class="body"><div class="tag">Loading…</div></div>
      </section>
    </div>`;

  const $ = (sel) => shadow.querySelector(sel);
  const panel = $('.panel');
  const body = $('.body');
  const fabText = $('.fab-text');

  let session = null;
  let currentMonday = null;
  let thisMonday = null;
  let inputs = null;     // calc inputs from Odoo for currentMonday
  let leavesError = null;
  let openDate = null;   // day whose editor is open

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const range = (a, b) => `${fmt(a)}–${fmt(b)}`;

  function prettyDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }

  function blockHtml(b) {
    const t = (v, est) => (est ? `<span class="est">${fmt(v)}</span>` : fmt(v));
    const title = b.open ? 'Still checked in; end is projected' : b.planned ? 'Planned by you' : (b.estIn || b.estOut ? 'Estimated' : '');
    return `<span class="blk" title="${title}">${t(b.in, b.estIn)}–${t(b.out, b.estOut)}${b.open ? ' <span class="tag">now</span>' : ''}</span>`;
  }

  const IN_ODOO = ' <span class="tag" title="Odoo\'s times already cover this, so it is not counted twice">· in Odoo</span>';

  function creditHtml(d) {
    const name = { full: 'Day off', 'half-am': 'Morning off', 'half-pm': 'Afternoon off' }[d.dayType];
    const fromOdoo = d.dayTypeSource === 'odoo' && d.leaveNames.length;
    const label = fromOdoo ? esc(d.leaveNames.join(', ')) : name;
    const pend = fromOdoo && d.dayTypePending;
    const title = fromOdoo ? (pend ? 'Requested in Odoo, not approved yet' : 'Approved in Odoo') : 'Leave or WFH';
    const out = [];
    if (d.leaveBlocks.length) {
      const when = d.dayType === 'full' ? 'full day' : d.dayType === 'half-am' ? 'morning' : 'afternoon';
      const covered = d.leaveBlocks.every((b) => b.inOdoo);
      out.push(`<span class="chip lv${pend ? ' pendc' : ''}" title="${title}: ${d.leaveBlocks.map((b) => range(b.in, b.out)).join(' + ')}">${label} · ${when}${pend ? ' · pending' : ''}${covered ? IN_ODOO : ''}</span>`);
    }
    if (d.casual) out.push(`<span class="chip cas">Casual ${range(d.casual.in, d.casual.out)}${d.casual.inOdoo ? IN_ODOO : ''}</span>`);
    for (const l of d.odooLeaves) {
      out.push(`<span class="chip cas${l.pending ? ' pendc' : ''}" title="${l.pending ? 'Requested in Odoo, not approved yet' : 'Approved in Odoo'}">${esc(l.name)} ${range(l.in, l.out)}${l.pending ? ' · pending' : ''}</span>`);
    }
    for (const l of d.pendingLeaves) out.push(`<span class="chip pend" title="Requested in Odoo; not counted (turn on 'Count pending requests')">Not counted: ${esc(l.name)} ${l.out - l.in >= 1440 ? '' : range(l.in, Math.min(l.out, 1439))}</span>`);
    if (d.odooCasual) out.push(`<span class="chip cas" title="Approved time off in Odoo. Already included in the check-in/check-out times, so not added again.">Approved leave ${fmt(d.odooCasual)} · in Odoo</span>`);
    return out.join('');
  }

  function warningsHtml(d) {
    const w = [];
    if (d.casualErrors.length) w.push('Casual leave not counted: ' + d.casualErrors[0]);
    if (d.gaps.length) w.push('Core hours not covered: ' + d.gaps.map(([a, b]) => range(a, b)).join(', '));
    return w.map((x) => `<span class="rowwarn">⚠ ${esc(x)}</span>`).join('');
  }

  function editorHtml(d, input, R) {
    const ov = overrides[d.date] || {};
    const intervals = Array.isArray(ov.intervals) ? ov.intervals : input.intervals;
    const pairs = intervals.map((iv, i) => `
      <span class="pair">
        <input type="time" data-f="in" data-i="${i}" value="${fmt(iv.in)}" aria-label="Check-in">–<input type="time" data-f="out" data-i="${i}" value="${fmt(iv.out)}" aria-label="Check-out">
        <button class="small" data-act="del" data-i="${i}" title="Remove">✕</button>
      </span>`).join('');
    const autoLabel = d.dayTypeSource === 'odoo' && !ov.dayType ? `From Odoo: ${DAY_TYPES[d.dayType]}` : 'Normal day';
    const opts = [['', autoLabel], ...Object.entries(DAY_TYPES).filter(([k]) => k !== 'normal' || d.dayTypeSource === 'odoo')]
      .map(([k, label]) => `<option value="${k}"${(ov.dayType || '') === k ? ' selected' : ''}>${esc(label)}</option>`).join('');
    const ci = d.casualInput || (ov.casual ? { in: toMin(ov.casual.in), out: toMin(ov.casual.out) } : null);
    const core = globalThis.HorarioCalc.coreWindows(d.weekday, R).map(([a, b]) => range(a, b)).join(' and ');
    return `<tr class="editor" data-date="${d.date}"><td colspan="5"><div class="ed">
      <div class="row"><span class="lbl">Day type</span><div class="fields">
        <select data-f="dayType">${opts}</select>
        <span class="hint">Leave or work from home: morning ${range(R.leaveMorningIn, R.leaveMorningOut)}, afternoon ${range(R.leaveAfternoonIn, R.leaveAfternoonOut)} (4h each)</span></div></div>
      <div class="row"><span class="lbl">Times</span><div class="fields">
        ${pairs || '<span class="hint">No times yet. ' + (d.isFuture || d.isToday ? 'Using a standard day.' : '') + '</span>'}
        <button class="small" data-act="add">+ Add</button>
        <span class="hint">Leave check-out empty to have it calculated.</span></div></div>
      <div class="row"><span class="lbl">Casual leave</span><div class="fields">
        <span class="pair"><input type="time" step="900" data-f="cin" value="${ci ? fmt(ci.in) : ''}" class="${d.casualErrors.length ? 'bad' : ''}" aria-label="Casual leave from">–<input type="time" step="900" data-f="cout" value="${ci ? fmt(ci.out) : ''}" class="${d.casualErrors.length ? 'bad' : ''}" aria-label="Casual leave to"></span>
        ${ov.casual ? '<button class="small" data-act="clear-casual">Clear</button>' : ''}
        <span class="hint">${fmt(R.casualMinMinutes)}–${fmt(R.casualMaxMinutes)} in ${R.casualStepMinutes}-min steps, within ${core}</span></div></div>
      <div class="hint">Approved leave already appears in Odoo's times. Adding it here as well won't count it twice: overlapping time only counts once.</div>
      ${d.casualErrors.length ? `<div class="errs">${d.casualErrors.map(esc).join(' ')}</div>` : ''}
      <div class="row">${d.edited ? '<button class="small" data-act="reset">Reset to Odoo</button>' : ''}<button class="small" data-act="done">Done</button></div>
    </div></td></tr>`;
  }

  function render(week) {
    const R = week.rules;
    const isCurrent = currentMonday === thisMonday;
    $('.title').textContent = isCurrent ? 'This week' : 'Week of ' + prettyDate(currentMonday);
    const editedCount = week.days.filter((d) => d.edited).length;

    const rows = week.days.map((d, i) => {
      if (d.weekend && d.kind === 'off' && openDate !== d.date && !d.edited) return '';
      const cls = ['day', d.isToday ? 'today' : '', d.weekend ? 'weekend' : '', openDate === d.date ? 'open' : ''].join(' ');
      let label = `${DAY_NAMES[d.weekday]} <span class="tag">${prettyDate(d.date)}</span>`;
      if (d.edited) label += ' <span class="tag plan" title="You changed this day">planned</span>';
      const odoo = `<td class="tag">${d.odooHours != null ? fmt(d.odooHours * 60) : ''}</td>`;
      const times = d.kind === 'absent'
        ? '<span class="tag">No check-ins</span>'
        : d.blocks.map(blockHtml).join('') + creditHtml(d);
      const row = `<tr class="${cls}" data-date="${d.date}" title="Click to plan this day"><td>${label}</td>
        <td class="times">${times}${warningsHtml(d)}</td>
        <td>${fmt(d.hours)}</td><td>${d.excess ? fmt(d.excess) : ''}</td>${odoo}</tr>`;
      return row + (openDate === d.date ? editorHtml(d, inputs[i], R) : '');
    }).join('');

    const projectedCls = week.projected < R.weeklyTarget ? 'warn' : 'ok';
    let fridayCard = '—';
    let fridaySub = '';
    const fri = week.days.find((d) => d.friday);
    if (week.fridayLeave != null) {
      fridayCard = fmt(week.fridayLeave);
      fridaySub = week.shortfall > 0 ? `<span class="warn">still ${fmt(week.shortfall)} short</span>` : 'to reach ' + fmt(R.weeklyTarget);
    } else if (fri && fri.dayType === 'full') fridaySub = 'day off';
    else if (fri && !fri.isFuture && !fri.isToday) fridaySub = 'Friday has passed';
    else if (fri && fri.planned) fridaySub = 'set by your plan';

    const today = week.days.find((d) => d.isToday);
    const fourth = week.todayLeaveAt != null
      ? `<div class="card"><div class="label">Leave today at</div><div class="value">${fmt(week.todayLeaveAt)}</div><div class="sub">${today && today.friday ? 'to reach ' + fmt(R.weeklyTarget) : 'for ' + fmt(R.dailyTarget) + ' today'}</div></div>`
      : `<div class="card"><div class="label">Projected week</div><div class="value ${projectedCls}">${fmt(week.projected)}</div><div class="sub">incl. estimates</div></div>`;

    body.innerHTML = `
      ${editedCount ? `<div class="banner"><span>Includes your planned changes on ${editedCount} day${editedCount > 1 ? 's' : ''}. Odoo is not changed.</span><button class="small" data-act="reset-week">Reset week</button></div>` : ''}
      <div class="cards">
        <div class="card"><div class="label">Worked so far</div><div class="value">${fmt(week.worked)}</div><div class="sub">${week.inProgress ? '+ ' + fmt(week.inProgress) + ' in progress' : 'finished blocks'}</div></div>
        <div class="card"><div class="label">Left to ${fmt(R.weeklyTarget)}</div><div class="value ${week.remaining > 0 ? '' : 'ok'}">${fmt(Math.max(0, week.remaining))}</div><div class="sub">${week.remaining < 0 ? fmt(-week.remaining) + ' over' : '&nbsp;'}</div></div>
        <div class="card"><div class="label">Friday leave</div><div class="value">${fridayCard}</div><div class="sub">${fridaySub || '&nbsp;'}</div></div>
        ${fourth}
      </div>
      <table>
        <thead><tr><th>Day</th><th class="times">Times <span class="tag">(click a day to plan it)</span></th><th>Hours</th><th>Excess</th><th title="total_hours_worked from Odoo, for comparison">Odoo</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><td>Week</td><td class="tag">projected, incl. estimates and plans</td><td class="${projectedCls}">${fmt(week.projected)}</td><td>${fmt(week.days.reduce((a, d) => a + d.excess, 0))}</td><td></td></tr></tfoot>
      </table>
      ${leavesError ? `<div class="legend warn">${esc(leavesError)}</div>` : ''}
      <div class="legend"><span class="est">09:00</span> estimated &nbsp; <span class="chip lv">leave / WFH</span> <span class="chip cas">casual leave</span> <span class="chip lv pendc">requested, not approved</span>
        &nbsp; <label class="switch"><input type="checkbox" data-f="countPending"${settings.countPending ? ' checked' : ''}> Count pending requests</label></div>
      <div class="note">Counts ${range(R.countFrom, R.morningEnd)} and ${range(R.afternoonStart, R.countUntil)}; ${range(R.morningEnd, R.afternoonStart)} never counts. Time in the office outside these windows is Excess.
        Core hours ${range(R.coreMorningStart, R.coreMorningEnd)} and ${range(R.coreAfternoonStart, R.coreAfternoonEnd)} (Friday until ${fmt(R.coreAfternoonEndFriday)}).</div>`;

    if (isCurrent) fabText.textContent = week.remaining > 0 ? `${fmt(week.remaining)} left` : 'Week done';
  }

  function recompute() {
    if (!inputs) return;
    render(computeWeek(inputs, { countPending: settings.countPending }, Odoo.nowMinutes(session.tz), overrides));
  }

  async function load(monday) {
    try {
      if (!session) {
        await loadOverrides();
        session = await Odoo.getSession();
        thisMonday = Odoo.mondayOf(Odoo.todayISO(session.tz));
      }
      const target = monday || currentMonday || thisMonday;
      if (target !== currentMonday) openDate = null;
      currentMonday = target;
      const [rows, leaves] = await Promise.all([
        Odoo.fetchWeek(session, currentMonday),
        Odoo.fetchLeaves(session, currentMonday).catch((e) => { console.warn('[Horario] time off', e); return null; }),
      ]);
      leavesError = leaves ? null : 'Could not read your time off from Odoo; using time-off hours only.';
      inputs = Odoo.toWeekInputs(rows, currentMonday, session.tz, leaves);
      recompute();
    } catch (e) {
      console.warn('[Horario]', e);
      body.innerHTML = `<div class="err">${esc(e.message || e)}</div>`;
      fabText.textContent = 'Hours';
    }
  }

  // ---------- planner editing
  function readEditor(ed) {
    const date = ed.dataset.date;
    const ov = { ...(overrides[date] || {}) };
    const get = (f) => [...ed.querySelectorAll(`[data-f="${f}"]`)];
    const ins = get('in');
    const outs = get('out');
    return { date, ov, ins, outs, get };
  }

  function intervalsFromEditor(ins, outs) {
    return ins.map((el, i) => ({ in: toMin(el.value), out: toMin(outs[i].value) })).filter((iv) => iv.in != null);
  }

  function commit(date, ov) {
    const clean = {};
    if (Array.isArray(ov.intervals)) clean.intervals = ov.intervals;
    if (ov.dayType) clean.dayType = ov.dayType;
    if (ov.casual) clean.casual = ov.casual;
    if (Object.keys(clean).length) overrides[date] = clean; else delete overrides[date];
    saveOverrides();
    recompute();
  }

  body.addEventListener('change', (e) => {
    if (e.target.dataset.f === 'countPending') {
      settings.countPending = e.target.checked;
      try { if (store) store.set({ settings }); } catch (_) { /* not critical */ }
      recompute();
      return;
    }
    const ed = e.target.closest('tr.editor');
    if (!ed) return;
    const { date, ov, ins, outs } = readEditor(ed);
    const f = e.target.dataset.f;
    if (f === 'in' || f === 'out') ov.intervals = intervalsFromEditor(ins, outs);
    if (f === 'dayType') { if (e.target.value) ov.dayType = e.target.value; else delete ov.dayType; }
    if (f === 'cin' || f === 'cout') {
      const a = ed.querySelector('[data-f="cin"]').value;
      const b = ed.querySelector('[data-f="cout"]').value;
      if (a || b) ov.casual = { in: a, out: b }; else delete ov.casual;
    }
    commit(date, ov);
  });

  body.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (btn) {
      e.stopPropagation();
      const act = btn.dataset.act;
      if (act === 'reset-week') {
        for (const d of inputs) delete overrides[d.date];
        saveOverrides(); recompute(); return;
      }
      const ed = btn.closest('tr.editor');
      if (!ed) return;
      const { date, ov, ins, outs } = readEditor(ed);
      if (act === 'done') { openDate = null; recompute(); return; }
      if (act === 'reset') { delete overrides[date]; saveOverrides(); recompute(); return; }
      if (act === 'clear-casual') { delete ov.casual; commit(date, ov); return; }
      const list = intervalsFromEditor(ins, outs);
      if (act === 'add') {
        const last = list[list.length - 1];
        list.push({ in: last && last.out != null ? Math.min(last.out + 60, 23 * 60) : toMin(DEFAULT_RULES.defaultIn), out: null });
      }
      if (act === 'del') list.splice(Number(btn.dataset.i), 1);
      ov.intervals = list;
      commit(date, ov);
      return;
    }
    const row = e.target.closest('tr.day');
    if (row) {
      openDate = openDate === row.dataset.date ? null : row.dataset.date;
      recompute();
    }
  });

  function toggle(open) {
    panel.hidden = open == null ? !panel.hidden : !open;
    if (!panel.hidden) load();
  }

  $('.fab').addEventListener('click', () => toggle());
  $('.close').addEventListener('click', () => toggle(false));
  $('.refresh').addEventListener('click', () => load());
  $('.prev').addEventListener('click', () => load(Odoo.addDays(currentMonday, -7)));
  $('.next').addEventListener('click', () => load(Odoo.addDays(currentMonday, 7)));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') panel.hidden = true; });

  // Keep typing inside the panel away from Odoo. Events from the shadow DOM reach Odoo's
  // window listeners with the panel's host <div> as target, so Odoo doesn't see an input
  // being typed in: list/kanban views then treat the keys as "type to search" and open the
  // search bar, and single-key hotkeys can fire.
  for (const type of ['keydown', 'keypress', 'keyup']) {
    shadow.addEventListener(type, (e) => {
      if (type === 'keydown' && e.key === 'Escape' && !e.target.closest('input, select')) panel.hidden = true;
      e.stopPropagation();
    });
  }

  if (ext && ext.runtime && ext.runtime.onMessage) {
    ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg && msg.type === 'horario:toggle') {
        mount();
        toggle(true);
        sendResponse({ ok: true, version: VERSION });
      }
    });
  }

  load(null);
  setInterval(() => { if (session && currentMonday === thisMonday && !openDate) load(thisMonday); }, REFRESH_MS);
})();
