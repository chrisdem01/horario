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
  const DAY_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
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
        --est: #6e7781; --plan: #8250df; --final: #116329; --final-bg: #eaf5ec; --on-accent: #ffffff;
        font: 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--fg);
      }
      @media (prefers-color-scheme: dark) {
        .wrap { --bg: #1c2128; --fg: #e6edf3; --muted: #9198a1; --line: #3d444d; --soft: #262c36;
                --accent: #4cb3e6; --warn: #f0883e; --ok: #3fb950; --leave-bg: #1b3446; --casual-bg: #3a3018;
                --est: #8b949e; --plan: #a371f7; --final: #3fb950; --final-bg: #172a1e; --on-accent: #0d1117; }
      }
      .fab {
        position: fixed; right: 16px; bottom: 16px; z-index: 2147483646;
        display: flex; align-items: center; gap: 6px; padding: 8px 12px; border-radius: 999px;
        border: 1px solid var(--line); background: var(--bg); color: var(--fg); cursor: pointer;
        box-shadow: 0 2px 8px rgba(0,0,0,.15); font: inherit; font-weight: 600;
      }
      .fab:hover { border-color: var(--accent); }
      .fab .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); }
      .fab .dot.plan { background: var(--plan); }
      .fab-tag { font-size: 12px; font-weight: 600; color: var(--plan); }
      .fab-tag[hidden] { display: none; }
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
      button.small.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); font-weight: 600; }
      button.small.primary:hover { filter: brightness(1.1); }
      .ed .row.actions { gap: 8px; align-items: center; }
      button.icon:hover, button.small:hover { border-color: var(--accent); }
      button.link { border: 0; background: none; color: var(--accent); cursor: pointer; padding: 0; font-size: 12px; }
      .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; }
      @media (max-width: 560px) { .cards { grid-template-columns: repeat(2, 1fr); } }
      .card { background: var(--soft); border-radius: 8px; padding: 8px 10px; }
      .card .label { color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: .03em; }
      .card .value { font-size: 20px; font-weight: 650; font-variant-numeric: tabular-nums; }
      .card .sub { color: var(--muted); font-size: 12px; }
      .warn { color: var(--warn); } .ok { color: var(--ok); }
      .banner { background: var(--soft); border-left: 3px solid var(--plan); border-radius: 6px; padding: 6px 10px;
                margin-bottom: 10px; display: flex; gap: 8px; align-items: center; font-size: 12px; }
      .banner span { flex: 1; }
      table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
      th, td { padding: 5px 6px; text-align: right; border-bottom: 1px solid var(--line); vertical-align: top; }
      th { color: var(--muted); font-weight: 600; font-size: 12px; }
      th:first-child, td:first-child, td.times, th.times { text-align: left; }
      td:first-child { white-space: nowrap; }
      td:nth-child(3), td:nth-child(4) { white-space: nowrap; }
      tr.day { cursor: pointer; }
      tr.day:hover td { background: var(--soft); }
      /* Approved time off in Odoo is final: tinted and marked, apart from days still open to plan. */
      tr.final td { background: var(--final-bg); }
      tr.final:hover td { background: var(--final-bg); }
      tr.final td:first-child { box-shadow: inset 3px 0 0 var(--final); }
      tr.final.static { cursor: default; }
      .tag.final { color: var(--final); font-weight: 600; margin-left: 4px; }
      .daybtn.static { cursor: default; }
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
      .tag { font-size: 12px; color: var(--muted); }
      .tag.plan { color: var(--plan); font-weight: 600; }
      .rowwarn { display: block; font-size: 12px; color: var(--warn); margin-top: 2px; }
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
      .ed input[readonly], .ed select:disabled { opacity: .65; cursor: not-allowed; }
      button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .panel:focus { outline: none; }
      .daybtn { background: none; border: 0; padding: 0; font: inherit; color: inherit; cursor: pointer;
                text-align: left; display: inline-flex; align-items: center; gap: 4px; }
      .daybtn .chev { color: var(--muted); font-size: 10px; width: 10px; }
      .lockrow { display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px; border-radius: 6px;
                 border: 1px solid var(--line); background: var(--leave-bg); }
      .lock { flex: none; color: var(--muted); }
      .tag .lock { margin-right: 3px; vertical-align: -1px; }
      .notice { font-size: 12px; border-left: 3px solid var(--accent); background: var(--bg); padding: 4px 8px; border-radius: 4px; }
      .notice:empty { display: none; }
      .suggest { font-size: 15px; font-weight: 650; font-variant-numeric: tabular-nums; color: var(--accent); }
      .toasts { position: sticky; bottom: 0; margin-top: 10px; display: flex; flex-direction: column; gap: 6px; }
      .toasts:empty { display: none; }
      .toast { display: flex; align-items: center; gap: 8px; padding: 6px 8px 6px 10px; border-radius: 8px;
               background: var(--fg); color: var(--bg); font-size: 12px; box-shadow: 0 4px 12px rgba(0,0,0,.25); }
      .toast-text { flex: 1; }
      .toast .small { background: transparent; color: inherit; border-color: currentColor; }
      .toast .x { border-color: transparent; padding: 0 6px; }
      .toasts-clear { align-self: flex-end; background: var(--bg); border-radius: 6px; padding: 1px 6px; }
      .tag.finishchip { color: var(--accent); font-weight: 600; }
      .toolbar { display: flex; flex-wrap: wrap; gap: 4px 16px; justify-content: flex-end; margin: -4px 0 6px; }
      /* Explanations float over the content instead of pushing it down. */
      .tip { position: relative; display: inline-flex; align-items: center; justify-content: center; flex: none;
             width: 16px; height: 16px; border-radius: 50%; border: 1px solid var(--line); color: var(--muted);
             font-size: 11px; font-weight: 700; font-style: normal; cursor: help; }
      .tip:hover, .tip:focus-visible { border-color: var(--accent); color: var(--accent); }
      .tip:hover::after, .tip:focus-visible::after {
        content: attr(data-tip); position: absolute; top: calc(100% + 6px); left: -6px; z-index: 10;
        width: max-content; max-width: 200px; padding: 6px 8px; border-radius: 6px;
        background: var(--fg); color: var(--bg); font-size: 12px; font-weight: 400; line-height: 1.4;
        text-align: left; white-space: normal; box-shadow: 0 4px 12px rgba(0,0,0,.25); }
      .tip.tip-r:hover::after, .tip.tip-r:focus-visible::after { left: auto; right: -6px; }
      .ed label.sel { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--muted); }
      .why summary { cursor: pointer; color: var(--muted); font-size: 12px; }
      .why p { margin: 4px 0 0; font-size: 12px; color: var(--muted); }
      .skel { background: var(--soft); border-radius: 8px; }
      .skel.card { height: 62px; }
      .skel.line { height: 22px; margin: 8px 0; }
      @media (prefers-reduced-motion: no-preference) { .skel { animation: pulse 1.4s ease-in-out infinite; } }
      @keyframes pulse { 50% { opacity: .5; } }
      .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
      .ed .hint { font-size: 12px; color: var(--muted); }
      .ed .errs { font-size: 12px; color: var(--warn); }
      .legend, .note { color: var(--muted); font-size: 12px; margin-top: 8px; }
      .err { color: var(--warn); padding: 8px 0; }
    </style>
    <div class="wrap">
      <button class="fab" title="Horario: this week's hours" aria-haspopup="dialog" aria-expanded="false"><span class="dot"></span><span class="fab-text">Hours</span><span class="fab-tag" hidden>draft</span></button>
      <section class="panel" hidden role="dialog" aria-label="Horario: this week's hours" tabindex="-1">
        <header>
          <button class="icon prev" title="Previous week" aria-label="Previous week">‹</button>
          <h2 class="title">This week</h2>
          <button class="small today" title="Back to this week" hidden>This week</button>
          <button class="icon next" title="Next week" aria-label="Next week">›</button>
          <button class="icon refresh" title="Refresh from Odoo" aria-label="Refresh from Odoo">↻</button>
          <button class="icon close" title="Close" aria-label="Close">✕</button>
        </header>
        <div class="body" aria-busy="true"></div>
        <div class="toasts" role="status" aria-live="polite"></div>
      </section>
    </div>`;

  const $ = (sel) => shadow.querySelector(sel);
  const panel = $('.panel');
  const body = $('.body');
  const fabText = $('.fab-text');
  const fabTag = $('.fab-tag');
  const toastsEl = $('.toasts');

  let session = null;
  let currentMonday = null;
  let thisMonday = null;
  let inputs = null;     // calc inputs from Odoo for currentMonday
  let leavesError = null;
  let openDate = null;   // day whose editor is open
  let notice = null;     // { date, msgs }: what the planner just moved or removed
  let casualOpenDate = null; // day whose casual leave pickers are showing
  let lastWeek = null;   // last computed week, for the planner's choices

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const range = (a, b) => `${fmt(a)}–${fmt(b)}`;

  function prettyDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }

  function blockHtml(b) {
    const t = (v, est) => (est ? `<span class="est">${fmt(v)}</span>` : fmt(v));
    const title = b.open ? 'Still checked in; end is projected' : b.planned ? 'Draft: added by you' : (b.estIn || b.estOut ? 'Estimated' : '');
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
      out.push(`<span class="chip lv${pend ? ' pendc' : ''}" title="${title}: ${d.leaveBlocks.map((b) => range(b.in, b.out)).join(' + ')}">${fromOdoo && !pend ? LOCK : ''}${label} · ${when}${pend ? ' · pending' : ''}${covered ? IN_ODOO : ''}</span>`);
    }
    if (d.casual) out.push(`<span class="chip cas">Casual ${range(d.casual.in, d.casual.out)}${d.casual.inOdoo ? IN_ODOO : ''}</span>`);
    for (const l of d.odooLeaves) {
      out.push(`<span class="chip cas${l.pending ? ' pendc' : ''}" title="${l.pending ? 'Requested in Odoo, not approved yet' : 'Approved in Odoo'}">${esc(l.name)} ${range(l.in, l.out)}${l.pending ? ' · pending' : ''}</span>`);
    }
    for (const l of d.pendingLeaves) out.push(`<span class="chip pend" title="Requested in Odoo; not counted (turn on 'Count pending requests')">Not counted: ${esc(l.name)} ${l.out - l.in >= 1440 ? '' : range(l.in, Math.min(l.out, 1439))}</span>`);
    if (d.odooCasual) out.push(`<span class="chip cas" title="Approved time off in Odoo. Already included in the check-in/check-out times, so not added again.">Approved leave ${fmt(d.odooCasual)} · in Odoo</span>`);
    return out.join('');
  }

  // The last open day keeps its normal end in the week total (the total is the real sum of your plan). This chip
  // on its row says when you could leave and still reach the target.
  function finishChipHtml(d, week) {
    if (!week.finishDay || week.finishDay.date !== d.date || week.finishAt == null || !week.finishReaches || week.finishFixed) return '';
    return ` <span class="tag finishchip" title="You can leave at ${fmt(week.finishAt)} and still reach ${dur(week.rules.weeklyTarget)}. The week total counts the full day.">earliest finish ${fmt(week.finishAt)}</span>`;
  }

  // On the finish day (the last open day): the week is short of 40h. If every remaining day is fixed or the
  // week is over, there is no finish day to calculate, so the warning goes on the last working day instead.
  function finishWarningHtml(d, week) {
    const target = week.finishDay || week.lastWorkDay;
    if (!target || target.date !== d.date || !(week.shortfall > 0)) return '';
    const short = `${esc(dur(week.shortfall))} short of ${esc(dur(week.rules.weeklyTarget))}`; // e.g. "41m short of 40h"
    if (week.finishAt != null && week.finishFixed && week.finishReaches) {
      return `<span class="rowwarn">⚠ Your draft leaves at ${esc(fmt(week.finishDraft))}: ${short}. Leave at ${esc(fmt(week.finishAt))} or later.</span>`;
    }
    return week.finishAt != null
      ? `<span class="rowwarn">⚠ ${short}, even leaving at ${esc(fmt(week.finishAt))}.</span>`
      : `<span class="rowwarn">⚠ The week adds up to ${esc(dur(week.projected))}, ${short}.</span>`;
  }

  function warningsHtml(d) {
    const w = [];
    if (d.casualErrors.length) w.push('Casual leave not counted: ' + d.casualErrors[0]);
    if (d.gaps.length) w.push('Core hours not covered: ' + d.gaps.map(([a, b]) => range(a, b)).join(', '));
    return w.map((x) => `<span class="rowwarn">⚠ ${esc(x)}</span>`).join('');
  }

  const LOCK = '<svg class="lock" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M8 1a3 3 0 0 0-3 3v2H4a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-1V4a3 3 0 0 0-3-3Zm-1.5 3a1.5 1.5 0 0 1 3 0v2h-3V4Z"/></svg>';
  const tip = (text, cls = '') => `<span class="tip${cls}" tabindex="0" role="note" aria-label="${esc(text)}" data-tip="${esc(text)}">i</span>`;
  const OFF_LABEL = { full: 'Full day off', 'half-am': 'Morning off', 'half-pm': 'Afternoon off' };
  const SKELETON = `<div class="cards">${'<div class="card skel"></div>'.repeat(4)}</div>${'<div class="skel line"></div>'.repeat(5)}`;
  const dur = (m) => globalThis.HorarioCalc.fmtDur(m);

  function casualFieldsHtml(d, R, ov) {
    const C = globalThis.HorarioCalc;
    const L = d.limits || {};
    if (L.none) return '<span class="hint">Full day off: no casual leave.</span>';
    if (d.odooLeaves.length) {
      // Casual leave from Odoo is final, and a day has one casual block: nothing to edit or add.
      return d.odooLeaves.map((l) => `<span class="lockrow">${LOCK}<span class="sr-only">Locked: </span><span><b>${esc(l.name)}</b> · ${range(l.in, l.out)}${l.pending ? ' · pending' : ' · approved'}</span></span>`).join(' ')
        + '<span class="hint">From Odoo. A day has one casual leave, so no more can be added.</span>';
    }
    const stored = d.casualInput || (ov.casual ? { in: toMin(ov.casual.in), out: toMin(ov.casual.out) } : null);
    if (!stored && casualOpenDate !== d.date) {
      return '<button class="small" data-act="open-casual">+ Add casual leave</button>';
    }
    const core = C.coreWindows(d.weekday, R).map(([x, y]) => range(x, y)).join(' and ');
    const startVal = stored && stored.in != null ? stored.in : null;
    const starts = C.casualStarts(d.weekday, R, d.limits);
    if (startVal != null && !starts.includes(startVal)) { starts.push(startVal); starts.sort((x, y) => x - y); }
    const lens = startVal != null ? C.casualLengths(startVal, d.weekday, R, d.limits) : [];
    const lenVal = stored && stored.in != null && stored.out != null ? stored.out - stored.in : null;
    if (lenVal != null && lenVal > 0 && !lens.includes(lenVal)) { lens.push(lenVal); lens.sort((x, y) => x - y); }
    const startOpts = ['<option value="">Choose…</option>'].concat(starts.map((t) => `<option value="${fmt(t)}"${t === startVal ? ' selected' : ''}>${fmt(t)}</option>`)).join('');
    const lenOpts = lens.map((m) => `<option value="${m}"${m === lenVal ? ' selected' : ''}>${dur(m)}</option>`).join('');
    return `<label class="sel">From <select data-f="cstart">${startOpts}</select></label>
      <label class="sel">For <select data-f="clen"${startVal == null ? ' disabled' : ''}>${lenOpts || '<option value="">—</option>'}</select></label>
      <button class="small" data-act="clear-casual">${ov.casual ? 'Clear' : 'Cancel'}</button>
      ${tip(`${dur(R.casualMinMinutes)} to ${dur(R.casualMaxMinutes)} a day, within ${core}`)}`;
  }

  // The earliest finish for an open day, so you don't have to type a check-out to find it out.
  function finishRowHtml(d, R, week) {
    if (d.leaveAt == null) return '';
    const isWeek = d.leaveTarget === 'week';
    const short = isWeek && week.shortfall > 0 && !week.finishReaches;
    const why = (isWeek ? `to reach ${dur(R.weeklyTarget)} this week` : `to reach ${dur(R.dailyTarget)} ${d.isToday ? 'today' : 'this day'}`)
      + (d.draftEnd != null && d.draftEnd !== d.leaveAt ? ` · your draft leaves at ${fmt(d.draftEnd)}` : '');
    return `<div class="row"><span class="lbl">Earliest finish</span><div class="fields">
        <span class="suggest">${fmt(d.leaveAt)}</span>
        <button class="small" data-act="use-leave" title="Fill in this check-out as a draft. It then stays fixed.">Use ${fmt(d.leaveAt)}</button>
        <span class="hint">${short ? `<span class="warn">still ${dur(week.shortfall)} short even then</span>` : esc(why)}</span>
        ${tip('Leave the check-out empty and it is calculated to this time. It updates when you change other days.')}</div></div>`;
  }

  // "Using a standard day" with its real start and end when casual leave or a morning off is at the edge of the day.
  function standardDayText(d) {
    const from = d.startReason ? ` from ${fmt(d.startFrom)} (after your ${d.startReason})` : '';
    const until = d.endBy != null ? ` until ${fmt(d.endBy)} (when your casual leave starts)` : '';
    return `Using a standard day${from}${until}.`;
  }

  function editorHtml(d, input, R, week) {
    const ov = overrides[d.date] || {};
    const L = d.limits || {};
    const minAttr = (v) => (v != null ? ` min="${fmt(v)}"` : '');
    const maxAttr = (v) => (v != null ? ` max="${fmt(v)}"` : '');
    const pairs = d.editIntervals.map((iv, i) => `
      <span class="pair">
        <input type="time" data-f="in" data-i="${i}" value="${fmt(iv.in)}"${iv.inFixed ? ' readonly' : minAttr(L.from) + maxAttr(L.to)} aria-label="Check-in">–<input type="time" data-f="out" data-i="${i}" value="${fmt(iv.out)}"${iv.fixed ? ' readonly' : minAttr(iv.in) + maxAttr(L.to)} aria-label="Check-out">
        ${iv.inFixed ? '<span class="tag" title="Recorded in Odoo. It cannot be changed or removed here.">' + LOCK + 'recorded<span class="sr-only">. Locked: it cannot be changed or removed here.</span></span>' : '<button class="small" data-act="del" data-i="' + i + '" title="Remove" aria-label="Remove this time">✕</button>'}
      </span>`).join('');
    const dayTypeField = d.leaveLocked
      ? `<span class="lockrow" title="Time off from Odoo cannot be changed here.">${LOCK}<span class="sr-only">Locked: </span><span><b>${esc(d.leaveNames.length ? d.leaveNames.join(', ') : 'Time off')}</b> · ${OFF_LABEL[d.dayType]}${d.dayTypePending ? ' · pending' : ''}</span></span>
        <span class="hint">From Odoo. It cannot be changed here.</span>`
      : d.dayTypeChoices.length === 1
        // Nothing to choose: you were in the office both halves of the day.
        ? `<span>Normal day</span><span class="hint">${esc(d.dayTypeNote)}</span>`
        : `<select data-f="dayType" aria-label="Day type">${d.dayTypeChoices
          .map((k) => `<option value="${k === 'normal' ? '' : k}"${(ov.dayType || '') === (k === 'normal' ? '' : k) ? ' selected' : ''}>${esc(DAY_TYPES[k])}</option>`).join('')}</select>
        ${d.dayTypeNote ? `<span class="hint">${esc(d.dayTypeNote)}</span>` : ''}
        ${tip(`Leave or work from home counts as morning ${range(R.leaveMorningIn, R.leaveMorningOut)} or afternoon ${range(R.leaveAfternoonIn, R.leaveAfternoonOut)} (4h each)`)}`;
    const timesHint = L.none ? '<span class="hint">Full day off: no times can be added.</span>'
      : L.from != null ? `<span class="hint">The morning is time off in Odoo. New times start at ${fmt(L.from)} or later.</span>`
      : L.to != null ? `<span class="hint">The afternoon is time off in Odoo. New times end by ${fmt(L.to)}.</span>`
      : tip('Check-out is optional. If empty, it is calculated.');
    return `<tr class="editor" data-date="${d.date}"><td colspan="4"><div class="ed">
      ${d.weekend ? '' : `<div class="row"><span class="lbl">Day type</span><div class="fields">${dayTypeField}</div></div>`}
      <div class="row"><span class="lbl">Times</span><div class="fields">
        ${pairs || '<span class="hint">No times yet. ' + (!L.none && (d.isFuture || d.isToday) ? standardDayText(d) : '') + '</span>'}
        ${L.none ? '' : '<button class="small" data-act="add">+ Add</button>'}
        ${timesHint}</div></div>
      ${finishRowHtml(d, R, week)}
      ${d.weekend ? '' : `<div class="row"><span class="lbl">Casual leave</span><div class="fields">${casualFieldsHtml(d, R, ov)}</div></div>`}
      <div class="notice" role="status" aria-live="polite">${notice && notice.date === d.date ? 'ℹ ' + notice.msgs.map(esc).join(' ') : ''}</div>
      ${d.casualErrors.length ? `<div class="errs">${d.casualErrors.map(esc).join(' ')}</div>` : ''}
      <details class="why"><summary>How leave is counted</summary><p>Approved leave already appears in Odoo's times. Adding it here as well won't count it twice: overlapping time only counts once.</p></details>
      <div class="row actions"><button class="small primary" data-act="done">Done</button>${d.edited ? '<button class="small" data-act="reset">Reset to Odoo</button>' : ''}</div>
    </div></td></tr>`;
  }

  function render(week) {
    lastWeek = week;
    const R = week.rules;
    const isCurrent = currentMonday === thisMonday;
    $('.title').textContent = isCurrent ? 'This week' : 'Week of ' + prettyDate(currentMonday);
    $('.today').hidden = isCurrent;
    body.removeAttribute('aria-busy');
    const editedCount = week.days.filter((d) => d.edited).length;

    const nowMin = Odoo.nowMinutes(session.tz);
    let plannable = 0;
    const rows = week.days.map((d, i) => {
      if (d.weekend && d.kind === 'off' && openDate !== d.date && !d.edited) return '';
      // Final = approved time off from Odoo. A full approved day has nothing left to plan.
      const final = d.leaveLocked && !d.dayTypePending;
      // Nothing to plan on a finished day (what Odoo recorded is the truth) or on a full approved day.
      const finished = globalThis.HorarioCalc.isDayDone(inputs[i], R, nowMin);
      const noPlan = finished || (final && d.dayType === 'full' && !d.edited);
      if (noPlan && openDate === d.date) openDate = null;
      if (!noPlan && !(d.weekend && d.kind === 'off')) plannable++;
      const cls = ['day', d.isToday ? 'today' : '', d.weekend ? 'weekend' : '', openDate === d.date ? 'open' : '', final ? 'final' : '', noPlan ? 'static' : ''].join(' ');
      const dayText = `${DAY_NAMES[d.weekday]} <span class="tag">${prettyDate(d.date)}</span>`;
      let label = noPlan
        ? `<span class="daybtn static"><span class="chev" aria-hidden="true"></span><span>${dayText}</span></span>`
        : `<button type="button" class="daybtn" aria-expanded="${openDate === d.date}" title="Plan this day"><span class="chev" aria-hidden="true">${openDate === d.date ? '▾' : '▸'}</span><span>${dayText}</span></button>`;
      if (final) label += ` <span class="tag final" title="Approved in Odoo. This time off is final and can't be changed here.">${LOCK}Approved</span>`;
      if (week.finishDay && week.finishDay.date === d.date && d.weekday < 4) label += ' <span class="tag" title="The last day you can still adjust. Its finish time brings the week to 40h.">finish day</span>';
      if (d.edited) label += ` <span class="tag plan" title="Draft: only on your screen, not in Odoo.">draft</span>`;
      const times = d.kind === 'absent'
        ? '<span class="tag">No check-ins</span>'
        : d.blocks.map(blockHtml).join('') + creditHtml(d);
      const row = `<tr class="${cls}" data-date="${d.date}" ${noPlan ? ` data-noplan="1" title="${finished ? 'This day is finished. What Odoo recorded can\'t be changed here.' : 'Approved in Odoo. Nothing left to plan.'}"` : ' title="Click to plan this day"'}><td>${label}</td>
        <td class="times">${times}${finishChipHtml(d, week)}${warningsHtml(d)}${finishWarningHtml(d, week)}</td>
        <td>${dur(d.hours)}</td><td>${d.excess ? dur(d.excess) : ''}</td></tr>`;
      return row + (openDate === d.date ? editorHtml(d, inputs[i], R, week) : '');
    }).join('');

    const projectedCls = week.projected < R.weeklyTarget ? 'warn' : 'ok';
    // "Finish Friday at" is the usual case. When the days after it are off or fixed, the card moves to the
    // last day you can still shape (for example Wednesday when Thursday and Friday are WFH).
    const fin = week.finishDay;
    const lastDay = fin || week.lastWorkDay;
    const finishLabel = lastDay ? `Finish ${DAY_FULL[lastDay.weekday]} at` : 'Finish the week at';
    let finishCard = '—';
    let finishSub = '';
    let finishTitle = '';
    if (week.finishAt != null) {
      finishCard = fmt(week.finishAt);
      finishSub = week.shortfall > 0 && !week.finishReaches ? `<span class="warn">still ${dur(week.shortfall)} short</span>`
        : 'to reach ' + dur(R.weeklyTarget) + (week.finishFixed ? ` · draft ${fmt(week.finishDraft)}` : '');
      if (week.finishFixed && week.shortfall > 0) finishTitle = `Your draft leaves at ${fmt(week.finishDraft)}, which is ${dur(week.shortfall)} short of ${dur(R.weeklyTarget)}. Leave at ${fmt(week.finishAt)} or later to reach it.`;
      const after = week.days.filter((d) => d.weekday <= 4 && d.weekday > fin.weekday).map((d) => DAY_FULL[d.weekday]);
      if (after.length && !finishTitle) finishTitle = `${after.join(' and ')} ${after.length > 1 ? 'are' : 'is'} off or fixed, so ${DAY_FULL[fin.weekday]} is the last day left to adjust.`;
    } else if (!lastDay) finishSub = 'every day is off';
    else if (!lastDay.isFuture && !lastDay.isToday) finishSub = `${DAY_FULL[lastDay.weekday]} has passed`;
    else if (lastDay.planned) finishSub = 'set by your draft';

    // Always four cards in the same places, so each position means one thing.
    const today = week.days.find((d) => d.isToday);
    let todayCard = '—';
    let todaySub = 'done for today';
    if (week.todayLeaveAt != null) {
      todayCard = fmt(week.todayLeaveAt);
      todaySub = today && fin && today.date === fin.date ? 'to reach ' + dur(R.weeklyTarget) : 'for ' + dur(R.dailyTarget) + ' today';
    } else if (!isCurrent) todaySub = 'this week only';
    else if (today && today.weekend) todaySub = 'weekend';
    else if (today && today.dayType === 'full') todaySub = 'day off';

    // "Left" counts finished blocks only (the old app's rule). Show what it would be with today's open block too.
    const leftLive = Math.max(0, week.remaining - week.inProgress);
    const leftSub = week.remaining < 0 ? dur(-week.remaining) + ' over'
      : week.inProgress ? dur(leftLive) + ' counting time in progress' : '&nbsp;';

    body.innerHTML = `
      ${editedCount ? `<div class="banner"><span>Includes your draft changes on ${editedCount} day${editedCount > 1 ? 's' : ''}. Odoo is not changed.</span>${undoStack.length ? '<button class="small" data-act="undo">Undo</button>' : ''}<button class="small" data-act="reset-week">Reset week</button></div>` : ''}
      <div class="cards">
        <div class="card"><div class="label">Worked so far</div><div class="value">${dur(week.worked)}</div><div class="sub">${week.inProgress ? '+ ' + dur(week.inProgress) + ' in progress' : 'finished blocks'}</div></div>
        <div class="card"><div class="label">Left to ${dur(R.weeklyTarget)}</div><div class="value ${week.remaining > 0 ? '' : 'ok'}">${dur(Math.max(0, week.remaining))}</div><div class="sub">${leftSub}</div></div>
        <div class="card"${finishTitle ? ` title="${esc(finishTitle)}"` : ''}><div class="label">${finishLabel}</div><div class="value">${finishCard}</div><div class="sub">${finishSub || '&nbsp;'}</div></div>
        <div class="card"><div class="label">Earliest finish today</div><div class="value">${todayCard}</div><div class="sub">${todaySub}</div></div>
      </div>
      <div class="toolbar">
        <label class="switch"><input type="checkbox" data-f="countPending"${settings.countPending ? ' checked' : ''}> Count pending requests</label>
      </div>
      <table>
        <caption class="sr-only">Hours for each day of the week. Select a day to plan it.</caption>
        <thead><tr><th scope="col">Day</th><th scope="col" class="times">Times${plannable ? ' <span class="tag">(click a day to plan it)</span>' : ''}</th><th scope="col">Hours</th><th scope="col" title="Time in the office outside the counted windows">Excess</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><td>Week</td><td class="tag">total, incl. estimates and drafts</td><td class="${projectedCls}">${dur(week.projected)}</td><td>${dur(week.days.reduce((a, d) => a + d.excess, 0))}</td></tr></tfoot>
      </table>
      ${leavesError ? `<div class="legend warn">${esc(leavesError)}</div>` : ''}
      <div class="legend"><span class="est">09:00</span> estimated &nbsp; <span class="chip lv">leave / WFH</span> <span class="chip cas">casual leave</span> <span class="chip lv pendc">requested, not approved</span> <span class="chip lv">${LOCK}approved in Odoo · final</span></div>
      <div class="note">Counts ${range(R.countFrom, R.morningEnd)} and ${range(R.afternoonStart, R.countUntil)}; ${range(R.morningEnd, R.afternoonStart)} never counts. Time in the office outside these windows is Excess.
        Core hours ${range(R.coreMorningStart, R.coreMorningEnd)} and ${range(R.coreAfternoonStart, R.coreAfternoonEnd)} (Friday until ${fmt(R.coreAfternoonEndFriday)}).</div>`;

    if (isCurrent) {
      // The button answers "when can I finish?", the same number as the finish card, and flags your drafts.
      const sum = globalThis.HorarioCalc.weekSummary(week);
      const hasDraft = editedCount > 0;
      const text = sum.kind === 'done' ? 'Week done'
        : sum.kind === 'short' ? `${dur(sum.short)} short`
        : sum.kind === 'finish' ? `Finish ${sum.today ? 'today' : DAY_NAMES[sum.weekday]} ${fmt(sum.at)}`
        : 'On track';
      const meaning = sum.kind === 'done' ? `You have reached ${dur(R.weeklyTarget)} this week.`
        : sum.kind === 'short' ? `The week can't reach ${dur(R.weeklyTarget)}.`
        : sum.kind === 'finish' ? `The earliest time you can finish to reach ${dur(R.weeklyTarget)} this week.`
        : `The week reaches ${dur(R.weeklyTarget)} and no day is left to adjust.`;
      fabText.textContent = text;
      fabTag.hidden = !hasDraft;
      shadow.querySelector('.fab .dot').classList.toggle('plan', hasDraft);
      const fab = $('.fab');
      fab.title = `Horario: ${meaning}${hasDraft ? ' This includes your draft changes, not only what is in Odoo.' : ''}`;
      fab.setAttribute('aria-label', `Horario: ${text}${hasDraft ? ', includes draft changes' : ''}`);
    }
  }

  function recompute() {
    if (!inputs) return;
    redrawPending = false;
    render(computeWeek(inputs, { countPending: settings.countPending }, Odoo.nowMinutes(session.tz), overrides));
  }

  // Drafts are for days that are still open. Once a day is finished (over, or checked out for good today),
  // what Odoo recorded is the truth, so its draft is removed. Earlier days are cleared everywhere, not only on screen.
  function pruneFinishedPlans() {
    const C = globalThis.HorarioCalc;
    const R = C.compileRules({ countPending: settings.countPending });
    const today = Odoo.todayISO(session.tz);
    const now = Odoo.nowMinutes(session.tz);
    const finished = new Set(Object.keys(overrides).filter((date) => date < today));
    for (const d of inputs || []) if (overrides[d.date] && C.isDayDone(d, R, now)) finished.add(d.date);
    let changed = false;
    for (const date of finished) {
      delete overrides[date];
      changed = true;
      if (openDate === date) { openDate = null; notice = null; casualOpenDate = null; }
    }
    // Today's draft that your check-ins have overtaken: keep the corrected times and say what changed.
    if (inputs && Object.keys(overrides).length) {
      const week = C.computeWeek(inputs, { countPending: settings.countPending }, now, overrides);
      for (const day of week.days) {
        const ov = overrides[day.date];
        if (day.isToday && ov && Array.isArray(ov.intervals) && day.editNotes.length) {
          // If nothing of the draft is left, only what Odoo recorded, don't keep an empty draft (it would mark the day as a draft).
          const recorded = (inputs.find((i) => i.date === day.date) || {}).intervals || [];
          const onlyRecorded = day.editIntervals.every((iv) => iv.inFixed && recorded.some((r) => r && Math.floor(r.in + 1e-6) === Math.floor(iv.in + 1e-6) && (r.out == null ? null : r.out) === (iv.out == null ? null : iv.out)));
          if (onlyRecorded) {
            delete ov.intervals;
            if (!Object.keys(ov).length) delete overrides[day.date];
          } else {
            ov.intervals = day.editIntervals.map((iv) => ({ in: iv.in, out: iv.out }));
          }
          notice = { date: day.date, msgs: day.editNotes };
          changed = true;
        }
      }
    }
    if (changed) saveOverrides();
  }

  async function load(monday) {
    try {
      if (!session) {
        await loadOverrides();
        session = await Odoo.getSession();
        thisMonday = Odoo.mondayOf(Odoo.todayISO(session.tz));
      }
      const target = monday || currentMonday || thisMonday;
      if (target !== currentMonday) { openDate = null; notice = null; casualOpenDate = null; }
      if (!inputs || target !== currentMonday) { body.innerHTML = SKELETON; body.setAttribute('aria-busy', 'true'); }
      currentMonday = target;
      const [rows, leaves] = await Promise.all([
        Odoo.fetchWeek(session, currentMonday),
        Odoo.fetchLeaves(session, currentMonday).catch((e) => { console.warn('[Horario] time off', e); return null; }),
      ]);
      leavesError = leaves ? null : 'Could not read your time off from Odoo; using time-off hours only.';
      inputs = Odoo.toWeekInputs(rows, currentMonday, session.tz, leaves);
      pruneFinishedPlans();
      recompute();
    } catch (e) {
      console.warn('[Horario]', e);
      body.removeAttribute('aria-busy');
      body.innerHTML = `<div class="err" role="alert">${esc(e.message || e)}<div><button class="small" data-act="retry">Try again</button></div></div>`;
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

  // A redraw replaces the editor's inputs. Doing that while the user is mid-click would swallow the click.
  let pointerDown = false;
  let redrawPending = false;

  // Drafts are saved as you go. Each change keeps what the day looked like before, so the last changes can be undone,
  // and says what it changed in a short message. Messages stack, can be dismissed, and expire by themselves.
  const undoStack = [];  // { id, before, text }
  let toasts = [];       // { id, text, entryId, timer }
  let nextId = 1;
  const clone = (x) => (x == null ? null : JSON.parse(JSON.stringify(x)));

  function renderToasts() {
    const top = undoStack.length ? undoStack[undoStack.length - 1].id : null; // only the latest change can be undone
    toastsEl.innerHTML = (toasts.length > 1 ? '<button type="button" class="link toasts-clear" data-toast="clear">Clear all</button>' : '')
      + toasts.map((t) => `<div class="toast"><span class="toast-text">${esc(t.text)}</span>${t.entryId != null && t.entryId === top ? '<button type="button" class="small" data-toast="undo">Undo</button>' : ''}<button type="button" class="small x" data-toast="dismiss" data-id="${t.id}" aria-label="Dismiss this message">✕</button></div>`).join('');
  }
  function removeToast(id, render = true) {
    const i = toasts.findIndex((t) => t.id === id);
    if (i < 0) return;
    clearTimeout(toasts[i].timer);
    toasts.splice(i, 1);
    if (render) renderToasts();
  }
  function clearToasts() { toasts.forEach((t) => clearTimeout(t.timer)); toasts = []; renderToasts(); }
  function addToast(text, entryId = null) {
    const t = { id: nextId++, text, entryId };
    t.timer = setTimeout(() => removeToast(t.id), 10000);
    toasts.push(t);
    while (toasts.length > 4) removeToast(toasts[0].id, false);
    renderToasts();
  }
  function pushUndo(before, text) {
    const entry = { id: nextId++, before, text };
    undoStack.push(entry);
    if (undoStack.length > 20) undoStack.shift();
    addToast(text, entry.id);
  }
  function undo() {
    const entry = undoStack.pop();
    if (!entry) return;
    for (const [date, prev] of Object.entries(entry.before)) { if (prev == null) delete overrides[date]; else overrides[date] = prev; }
    toasts.filter((t) => t.entryId === entry.id).forEach((t) => removeToast(t.id, false));
    notice = null;
    saveOverrides();
    recompute();
    addToast(`Undone: ${entry.text}`);
  }
  toastsEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-toast]');
    if (!b) return;
    if (b.dataset.toast === 'undo') undo();
    else if (b.dataset.toast === 'dismiss') removeToast(Number(b.dataset.id));
    else if (b.dataset.toast === 'clear') clearToasts();
  });

  // A short, specific description of what changed on a day, e.g. "Thu 10 Dec: casual leave 10:00–11:00 added".
  function dayLabel(date) {
    const day = lastWeek && lastWeek.days.find((x) => x.date === date);
    return day ? `${DAY_NAMES[day.weekday]} ${prettyDate(date)}` : prettyDate(date);
  }
  function describeChange(date, prev, next, prevIntervals) {
    const label = dayLabel(date);
    if (!next) return `${label}: draft cleared`;
    const a = prev || {};
    const parts = [];
    if ((a.dayType || '') !== (next.dayType || '')) parts.push(next.dayType ? `set to ${DAY_TYPES[next.dayType]}` : 'back to a normal day');
    const pc = a.casual;
    const nc = next.casual;
    if (!pc && nc) parts.push(`casual leave ${nc.in}–${nc.out} added`);
    else if (pc && !nc) parts.push('casual leave removed');
    else if (pc && nc && (pc.in !== nc.in || pc.out !== nc.out)) parts.push(`casual leave changed to ${nc.in}–${nc.out}`);
    if (Array.isArray(next.intervals)) {
      const minute = (x) => (x == null ? '' : Math.floor(x + 1e-6)); // times with seconds read as whole minutes
      const key = (iv) => `${minute(iv.in)}-${minute(iv.out)}`;
      const text = (iv) => (iv.out == null ? `${fmt(iv.in)}–…` : range(iv.in, iv.out));
      const before = (prevIntervals || []).map(key);
      const after = next.intervals.map(key);
      const added = next.intervals.filter((iv) => !before.includes(key(iv)));
      const removed = (prevIntervals || []).filter((iv) => !after.includes(key(iv)));
      if (added.length === 1 && removed.length === 1) {
        const x = added[0];
        const y = removed[0];
        if (minute(x.in) === minute(y.in)) parts.push(x.out == null ? 'check-out cleared' : `check-out set to ${fmt(x.out)}`);
        else if (minute(x.out) === minute(y.out)) parts.push(`check-in set to ${fmt(x.in)}`);
        else parts.push(`time changed to ${text(x)}`);
      } else {
        for (const iv of added) parts.push(`time ${text(iv)} added`);
        for (const iv of removed) parts.push(`time ${text(iv)} removed`);
      }
    }
    return `${label}: ${parts.length ? parts.join(', ') : 'draft updated'}`;
  }

  function resetDay(date) {
    if (!overrides[date]) return;
    const before = { [date]: clone(overrides[date]) };
    delete overrides[date];
    notice = null;
    if (casualOpenDate === date) casualOpenDate = null;
    saveOverrides();
    recompute();
    pushUndo(before, `${dayLabel(date)}: reset to Odoo`);
  }

  function commit(date, ov, deferRedraw, message) {
    const prev = clone(overrides[date]);
    const shown = lastWeek && lastWeek.days.find((x) => x.date === date);
    const prevIntervals = shown ? shown.editIntervals.map((iv) => ({ in: iv.in, out: iv.out })) : [];
    if (notice && notice.date === date) notice = null;
    const clean = {};
    if (Array.isArray(ov.intervals)) clean.intervals = ov.intervals;
    if (ov.dayType) clean.dayType = ov.dayType;
    if (ov.casual) clean.casual = ov.casual;
    if (Object.keys(clean).length) overrides[date] = clean; else delete overrides[date];
    // If the planner had to move or drop a time, say so and keep the corrected times.
    if ((clean.intervals || clean.dayType || clean.casual) && inputs && session) {
      const day = computeWeek(inputs, { countPending: settings.countPending }, Odoo.nowMinutes(session.tz), overrides).days.find((x) => x.date === date);
      if (day && day.editNotes.length) {
        if (clean.intervals) overrides[date].intervals = day.editIntervals.map((iv) => ({ in: iv.in, out: iv.out }));
        if (clean.dayType && day.dayTypeSource !== 'you') delete overrides[date].dayType; // ruled out by your check-ins
        if (clean.casual && !day.casualInput) delete overrides[date].casual; // Odoo already has casual leave that day
        if (!Object.keys(overrides[date]).length) delete overrides[date];
        notice = { date, msgs: day.editNotes };
      }
    }
    if (JSON.stringify(prev) !== JSON.stringify(overrides[date] == null ? null : overrides[date])) {
      pushUndo({ [date]: prev }, message || describeChange(date, prev, overrides[date] == null ? null : overrides[date], prevIntervals));
    }
    saveOverrides();
    if (deferRedraw) redrawPending = true; else recompute();
  }

  const isTime = (el) => !!(el && el.matches && el.matches('input[type="time"]'));

  // Where focus should land after a redraw: the control the user moved to.
  function focusSelector(el) {
    if (!el || !el.dataset) return null;
    const idx = el.dataset.i != null ? `[data-i="${el.dataset.i}"]` : '';
    if (el.dataset.f) return `tr.editor [data-f="${el.dataset.f}"]${idx}`;
    if (el.dataset.act) return `tr.editor [data-act="${el.dataset.act}"]${idx}`;
    return null;
  }

  body.addEventListener('change', (e) => {
    // Time fields are saved when you leave them (see focusout). Chrome reports a change after every
    // digit (typing "1" gives 01:xx), and redrawing then would take focus away before you finish typing.
    if (isTime(e.target)) return;
    if (e.target.dataset.f === 'countPending') {
      settings.countPending = e.target.checked;
      try { if (store) store.set({ settings }); } catch (_) { /* not critical */ }
      recompute();
      return;
    }
    const ed = e.target.closest('tr.editor');
    if (!ed) return;
    if (e.target.readOnly || e.target.disabled) return; // time off from Odoo is locked
    const { date, ov } = readEditor(ed);
    const f = e.target.dataset.f;
    if (f === 'dayType') { if (e.target.value) ov.dayType = e.target.value; else delete ov.dayType; }
    if (f === 'cstart' || f === 'clen') {
      // Only valid choices are offered; keep the length if it still fits after a new start.
      const C = globalThis.HorarioCalc;
      const day = lastWeek && lastWeek.days.find((x) => x.date === date);
      const start = ed.querySelector('[data-f="cstart"]').value;
      if (!start || !day) { delete ov.casual; } else {
        const st = toMin(start);
        const lens = C.casualLengths(st, day.weekday, lastWeek.rules, day.limits);
        let len = Number(ed.querySelector('[data-f="clen"]').value) || 60;
        if (!lens.includes(len)) len = lens.length ? (len > lens[lens.length - 1] ? lens[lens.length - 1] : lens[0]) : 0;
        if (len) ov.casual = { in: fmt(st), out: fmt(st + len) }; else delete ov.casual;
      }
      casualOpenDate = date;
    }
    commit(date, ov);
    if (f === 'cstart' || f === 'clen') { const t = body.querySelector(`tr.editor [data-f="${f}"]`); if (t) t.focus(); }
  });

  body.addEventListener('focusout', (e) => {
    const el = e.target;
    if (!isTime(el) || el.readOnly || el.disabled || el.value === el.defaultValue) return;
    const ed = el.closest('tr.editor');
    if (!ed) return;
    const { date, ov, ins, outs } = readEditor(ed);
    const f = el.dataset.f;
    if (f === 'in' || f === 'out') ov.intervals = intervalsFromEditor(ins, outs);
    const next = e.relatedTarget && ed.contains(e.relatedTarget) ? focusSelector(e.relatedTarget) : null;
    commit(date, ov, pointerDown);
    if (next && !redrawPending) { const t = body.querySelector(next); if (t) t.focus(); }
  });

  // Open a tooltip towards the side that has room, so it is never cut off by the panel edge.
  const placeTip = (e) => {
    const t = e.target.closest && e.target.closest('.tip');
    if (!t) return;
    t.classList.toggle('tip-r', t.getBoundingClientRect().left + 210 > panel.getBoundingClientRect().right);
  };
  body.addEventListener('mouseover', placeTip);
  body.addEventListener('focusin', placeTip);

  // Enter in a time field finishes the edit.
  body.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && isTime(e.target)) e.target.blur();
  });

  // If a redraw was held back because the pointer was down, do it once the click is over.
  body.addEventListener('pointerdown', () => { pointerDown = true; });
  for (const type of ['pointerup', 'pointercancel']) {
    window.addEventListener(type, () => {
      pointerDown = false;
      setTimeout(() => { if (redrawPending) recompute(); }, 60);
    }, true);
  }

  const focusDay = (date) => { const b = body.querySelector(`tr.day[data-date="${date}"] .daybtn`); if (b) b.focus(); };

  body.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (btn) {
      e.stopPropagation();
      const act = btn.dataset.act;
      if (act === 'retry') { load(); return; }
      if (act === 'undo') { undo(); return; }
      if (act === 'open-casual') {
        casualOpenDate = btn.closest('tr.editor').dataset.date; recompute();
        const t = body.querySelector('tr.editor [data-f="cstart"]'); if (t) t.focus(); return;
      }
      if (act === 'reset-week') {
        const before = {};
        for (const d of inputs) if (overrides[d.date]) { before[d.date] = clone(overrides[d.date]); delete overrides[d.date]; }
        if (!Object.keys(before).length) return;
        notice = null;
        saveOverrides(); recompute();
        const n = Object.keys(before).length;
        pushUndo(before, `Week reset to Odoo (${n} day${n > 1 ? 's' : ''})`); return;
      }
      const ed = btn.closest('tr.editor');
      if (!ed) return;
      const { date, ov, ins, outs } = readEditor(ed);
      if (act === 'done') { openDate = null; notice = null; casualOpenDate = null; recompute(); focusDay(date); return; }
      if (act === 'reset') { resetDay(date); focusDay(date); return; }
      if (act === 'clear-casual') {
        delete ov.casual; casualOpenDate = null; commit(date, ov);
        const t = body.querySelector('tr.editor [data-act="open-casual"]'); if (t) t.focus(); return;
      }
      if (act === 'use-leave') {
        // Turn the calculated finish into a fixed check-out (a draft): the open or estimated end gets this time.
        const day = lastWeek && lastWeek.days.find((x) => x.date === date);
        const last = day && day.blocks[day.blocks.length - 1]; // leaveAt exists only when this end can change
        if (!day || day.leaveAt == null || !last) return;
        const t = day.leaveAt;
        const wasFinishDay = lastWeek.finishDay && lastWeek.finishDay.date === date;
        ov.intervals = day.blocks.map((b) => ({ in: b.in, out: b === last ? t : b.out }));
        commit(date, ov, false, `${dayLabel(date)}: check-out set to ${fmt(t)}`);
        // Say where the finish time is now, only if it really moved to another day.
        const movedTo = wasFinishDay && lastWeek.finishDay && lastWeek.finishDay.date !== date ? lastWeek.finishDay : null;
        notice = { date, msgs: [`Check-out set to ${fmt(t)}. It no longer follows your other days; "Reset to Odoo" makes it automatic again.${movedTo ? ` The finish time now follows ${DAY_FULL[movedTo.weekday]}.` : ''}`] };
        recompute();
        const next = body.querySelector('tr.editor [data-act="done"]'); if (next) next.focus();
        return;
      }
      const list = intervalsFromEditor(ins, outs);
      if (act === 'add') {
        // Pre-fill around casual leave: start after one at the beginning of the day, end where one at the end begins.
        const last = list[list.length - 1];
        const shown = lastWeek && lastWeek.days.find((x) => x.date === date);
        const inAt = last && last.out != null ? Math.min(last.out + 60, 23 * 60) : (shown && shown.startFrom != null ? shown.startFrom : toMin(DEFAULT_RULES.defaultIn));
        const outAt = shown && shown.endBy != null && shown.endBy > inAt ? shown.endBy : null;
        list.push({ in: inAt, out: outAt });
      }
      if (act === 'del') {
        const i = Number(btn.dataset.i);
        if (ins[i] && ins[i].readOnly) return; // a time recorded in Odoo cannot be removed
        list.splice(i, 1);
      }
      ov.intervals = list;
      commit(date, ov);
      if (act === 'add') { const all = body.querySelectorAll('tr.editor [data-f="in"]'); if (all.length) all[all.length - 1].focus(); }
      if (act === 'del') { const t = body.querySelector('tr.editor [data-act="add"]'); if (t) t.focus(); }
      return;
    }
    const row = e.target.closest('tr.day');
    if (row && !row.dataset.noplan) {
      const date = row.dataset.date;
      openDate = openDate === date ? null : date;
      if (notice && notice.date !== date) notice = null; // a message about this day stays until you press Done
      casualOpenDate = null;
      recompute();
      if (e.target.closest('.daybtn')) focusDay(date); // keep the keyboard user's place after the redraw
    }
  });

  function toggle(open) {
    panel.hidden = open == null ? !panel.hidden : !open;
    $('.fab').setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) { load(); panel.focus(); } else { clearToasts(); $('.fab').focus(); }
  }

  $('.fab').addEventListener('click', () => toggle());
  $('.close').addEventListener('click', () => toggle(false));
  $('.refresh').addEventListener('click', () => load());
  $('.today').addEventListener('click', () => load(thisMonday));
  $('.prev').addEventListener('click', () => load(Odoo.addDays(currentMonday, -7)));
  $('.next').addEventListener('click', () => load(Odoo.addDays(currentMonday, 7)));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) toggle(false); });

  // Keep typing inside the panel away from Odoo. Events from the shadow DOM reach Odoo's
  // window listeners with the panel's host <div> as target, so Odoo doesn't see an input
  // being typed in: list/kanban views then treat the keys as "type to search" and open the
  // search bar, and single-key hotkeys can fire.
  for (const type of ['keydown', 'keypress', 'keyup']) {
    shadow.addEventListener(type, (e) => {
      if (type === 'keydown' && e.key === 'Escape' && !e.target.closest('input, select') && !panel.hidden) toggle(false);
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

  body.innerHTML = SKELETON;
  load(null);
  setInterval(() => { if (session && currentMonday === thisMonday && !openDate) load(thisMonday); }, REFRESH_MS);
})();
