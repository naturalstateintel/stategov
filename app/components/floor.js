/* Floor calendars and agenda bill lists: the lane and the blocks behind the Calendar's "6 bills you track" lines.

   Each session day the House and the Senate post the bills they will take up on the floor (the daily calendar of each
   chamber, and a House budget and a Senate budget calendar). scripts/pull/floor.py reads them from arkleg and writes:
     app/data/floor/index.js      window.__FLOOR_IDX__: each day with a calendar, its counts, times and bill keys (always loaded)
     app/data/floor/<session>.js  window.__FLOOR__[<session>]: each day in full, loaded when a day of that session is in view
   Both modes read the same files. A day shows only once the clock has reached it; a day arkleg posted nothing for
   is not in the files at all, so the Calendar shows no floor entry for it.

   The Calendar (surfaces/calendar.js) shows each chamber calendar as an entry on its day: the House calendar and the
   Senate calendar ride on that day's House floor and Senate floor meeting when the record has one, and stand on their
   own otherwise; the budget calendars stand on their own. A committee meeting whose agenda lists its bills (PR #11's
   agenda.items) gets the same count. Which bills the reader tracks comes from SG.lane.track (components/track.js).

   A list is named by a ref: "floor:<date>:<type>" (type H, S, HB or SB) or "agenda:<hearing id>".
   SG.lane.floor (F):
     F.days()             every day with a calendar, up to the clock, oldest first
     F.types(d)           the calendars posted that day, in arkleg's order: [{t, name, n}]
     F.keys(d, t)         the bill keys on one calendar, in order
     F.item(d, t)         one calendar as a Calendar item (kind "floor") for a day with no floor meeting to carry it
     F.list(ref)          the bills on a calendar or agenda: {ref, kind, keys, of, src, ready, ...}, or null when it lists none
     F.count(ref)         {n, of, keys, demo, src}: how many of them the reader tracks (and which), or null
     F.countText(n)       "6 bills you track", "1 bill you track"
     F.whyText(why)       the reason under a tracked bill, in names a person knows: its watch lists
     F.load(session)      a Promise: true once that session's full calendars are in
     F.caption(key, s)    the caption as the calendar printed it, sentence cased
     F.agendaOf(key)      the soonest committee agenda ahead that lists the bill: {hid, d, at, when, committee, text, no, src}, or null
   SG.ui.agendaFlag(key, {inline}) the brass "On agenda Tue 9:00 AM, Senate Judiciary" line for a bill row, or ""
   SG.ui.floorRow(item, o), SG.ui.trackedList(ref), SG.ui.trackedRollup(groups, o), SG.ui.floorTodayCard() */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("floor:", e && e.message); return fallback; }
  };
  const ids = (...xs) => ui.ids(...xs);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const F = ((SG.lane = SG.lane || {}).floor = SG.lane.floor || {});
  const T = () => (SG.lane && SG.lane.track) || null;
  const B = () => (SG.lane && SG.lane.bills) || null;
  const C = () => (SG.lane && SG.lane.college && SG.lane.college.ready && SG.lane.college.ready() ? SG.lane.college : null);
  const IDX = () => window.__FLOOR_IDX__ || { days: {}, sessions: {}, names: {} };
  const today = () => SG.time.ymd(SG.clock.now());

  /* arkleg's order in its Calendars menu; the short names are the page's tabs */
  F.ORDER = ["H", "S", "HB", "SB"];
  F.NAME = { H: "House", S: "Senate", HB: "House budget", SB: "Senate budget" };
  F.LONG = { H: "House calendar", S: "Senate calendar", HB: "House budget calendar", SB: "Senate budget calendar" };
  F.ready = () => !!window.__FLOOR_IDX__;
  F.today = today;
  F.days = () => Object.keys(IDX().days || {}).filter((d) => d <= today()).sort();
  F.day = (d) => (d && d <= today() ? (IDX().days || {})[d] || null : null);
  F.session = (d) => { const x = F.day(d); return x ? x.s : null; };
  F.sessionName = (code) => ((IDX().sessions || {})[code] || code || "").replace(/ Session$/, " session").replace(/ (Regular|Fiscal|Extraordinary|First|Second)\b/g, (m) => m.toLowerCase());
  F.types = (d) => { const x = F.day(d); return x ? F.ORDER.filter((t) => (x.n || {})[t]).map((t) => ({ t, name: F.NAME[t], n: x.n[t] })) : []; };
  F.keys = (d, t) => { const x = F.day(d); const s = x && x.k ? x.k[t] : ""; return s ? s.split(",") : []; };
  F.src = (d, t) => `floor:${d}:${t}`;
  F.url = (d, t) => `https://www.arkleg.state.ar.us/Calendars/${{ H: "House", S: "Senate", HB: "BudgetHouse", SB: "BudgetSenate" }[t]}?date=${d}`;
  F.latest = () => { const ds = F.days(); return ds.length ? ds[ds.length - 1] : null; };
  F.prev = (d) => { const ds = F.days().filter((x) => x < d); return ds.length ? ds[ds.length - 1] : null; };
  F.next = (d) => F.days().find((x) => x > d) || null;
  F.mine = (d, t) => { const ks = F.keys(d, t); const tr = T(); return { n: tr ? tr.count(ks) : 0, of: ks.length }; };

  /* the full calendars, one file per session, loaded once */
  const loading = {};
  F.loaded = (code) => !!(window.__FLOOR__ && window.__FLOOR__[code]);
  F.load = (code) => {
    if (!code) return Promise.resolve(false);
    if (F.loaded(code)) return Promise.resolve(true);
    if (!loading[code]) loading[code] = SG.loadData(`data/floor/${encodeURIComponent(code)}.js`, () => F.loaded(code))
      .then((ok) => { if (!ok) delete loading[code]; return ok; });
    return loading[code];
  };
  F.full = (d) => { const x = F.day(d); const S = x && window.__FLOOR__ && window.__FLOOR__[x.s]; return (S && S.days && S.days[d]) || null; };
  F.caption = (key, code) => {
    const S = window.__FLOOR__ && window.__FLOOR__[code || String(key).split(":")[0]];
    const t = (S && S.captions && S.captions[key]) || "";
    const c = C();
    return t && c && c.niceTitle ? c.niceTitle(t) : t;
  };
  /* where a bill on the calendar opens: its page in the app when the app has its record, else nothing */
  F.route = (key) => {
    const bb = B(); const b = bb ? db(() => bb.get(key), null) : null;
    if (!b || !(bb.shown ? db(() => bb.shown(b), false) : true)) return null;
    return db(() => bb.route(b), null);
  };
  /* arkleg's own bill page: the biennium starts in the odd year ("2025/2026F") */
  F.billUrl = (key) => {
    const [s, id] = String(key).split(":"), y = Number(String(s).slice(0, 4));
    return `https://www.arkleg.state.ar.us/Bills/Detail?id=${encodeURIComponent(id)}&ddBienniumSession=${encodeURIComponent(`${y % 2 ? y : y - 1}/${s}`)}`;
  };
  /* "Thursday, March 13, 2025" */
  const fLong = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const fShort = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
  F.longDay = (d) => (d ? fLong.format(new Date(`${d}T12:00:00Z`)) : "");
  F.shortDay = (d) => (d ? fShort.format(new Date(`${d}T12:00:00Z`)) : "");
  /* "today's Senate calendar" or "the Senate calendar" */
  F.calWords = (d, t) => (d === today() ? `today's ${F.LONG[t]}` : `the ${F.LONG[t]}`);

  /* ---------- a calendar as a Calendar entry ---------- */
  F.CHAMBER = { H: "H", HB: "H", S: "S", SB: "S" };
  F.TITLE = { H: "House floor", S: "Senate floor", HB: "House budget calendar", SB: "Senate budget calendar" };
  F.time = (d, t) => { const x = F.day(d); return (x && x.tm && x.tm[t]) || null; };
  /* "1:30 PM" on day d as an instant on the Chicago clock, or null */
  const atOf = (d, tm) => {
    const m = /^(\d{1,2}):(\d{2})\s*([AP])M$/i.exec(String(tm || "").trim());
    if (!m) return null;
    const h = (+m[1] % 12) + (m[3].toUpperCase() === "P" ? 12 : 0);
    return SG.time.at(d, `${String(h).padStart(2, "0")}:${m[2]}:00`);
  };
  F.item = (d, t) => {
    const src = F.src(d, t), tm = F.time(d, t), at = atOf(d, tm);
    const now = SG.clock.now();
    /* the record gives a start, never an end: a calendar whose time has come reads as begun, like a meeting that met */
    const status = d < today() || (at && SG.time.ms(at) <= now) ? "done" : "upcoming";
    return {
      kind: "floor", ref: src, title: F.TITLE[t], long: F.LONG[t], chamber: F.CHAMBER[t], cids: [], status, where: null,
      posted: { label: tm || "Time not posted", at, unknown: !tm, src: [src] },
      sort: at ? SG.time.ms(at) : Infinity, route: `#/calendar?date=${d}&bills=${encodeURIComponent(src)}`, src: [src], votes: [], list: src,
    };
  };

  /* ---------- the bills on one calendar or agenda ---------- */
  const SESS = () => (((window.__DATA__ || {}).state || {}).session || {}).code || "";
  const norm = (b) => String(b || "").toUpperCase().replace(/\s+/g, "");
  /* an agenda bill's key: its own bill_ref, else its session, else (an older record with no session field) the core
     session; a bill whose session the record does not know (session null) has no key and is never matched by number */
  const agendaKey = (it) => {
    if (it.bill_ref) return String(it.bill_ref).replace(/^bill:/, "");
    if (it.session === null) return null;
    const s = it.session || SESS();
    return s && it.bill ? `${s}:${norm(it.bill)}` : null;
  };
  /* F-122 (B-07): ArkLeg committee agendas end with a DEFERRED BILLS list. The platform marks those items is_deferred, and
     an item moved back onto the live agenda pulled_from_deferred. Only an explicit true counts: a record without the
     fields is an active agenda item, so nothing is ever marked Deferred that the record did not say. */
  const defOf = (it, up) => (!!it && it.is_deferred === true) || (!!up && up.is_deferred === true && !(it && it.is_deferred === false));
  const pulledOf = (it) => !!it && it.pulled_from_deferred === true && it.is_deferred !== true;
  F.isDeferred = (it) => defOf(it);
  /* an agenda's rows in posted order: bills {key, num, cap, h, def, pulled} and lettered items {text} with the bills they name */
  const agendaRows = (h) => {
    const items = (h && h.agenda && h.agenda.items) || [];
    const out = [];
    for (const it of items) {
      if (!it) continue;
      if (it.bill) { out.push({ key: agendaKey(it), num: norm(it.bill), cap: it.caption || "", h: it.section || null, def: defOf(it), pulled: pulledOf(it), src: it.src || null }); continue; }
      if (it.text) out.push({ text: `${it.letter ? `${it.letter}. ` : ""}${it.text}` });
      for (const b of it.bills || []) out.push({ key: agendaKey(b), num: norm(b.bill), cap: "", h: null, def: defOf(b, it), pulled: pulledOf(b), src: b.src || it.src || null });
    }
    return out;
  };
  const tidy = (t) => { const c = C(); return t && c && c.niceTitle ? c.niceTitle(t) : t || ""; };
  F.list = (ref) => {
    const r = String(ref || "");
    let m = /^floor:(\d{4}-\d{2}-\d{2}):(H|S|HB|SB)$/.exec(r);
    if (m) {
      const [, d, t] = m;
      const keys = F.keys(d, t);
      if (!keys.length) return null;
      const code = F.session(d);
      return { ref: r, kind: "floor", d, t, code, keys, of: keys.length, src: [F.src(d, t)], ready: F.loaded(code), title: F.TITLE[t], url: F.url(d, t) };
    }
    m = /^agenda:(.+)$/.exec(r);
    if (!m) return null;
    const h = db(() => SG.db.hearing(m[1]), null);
    const rows = agendaRows(h);
    const bills = rows.filter((x) => x.num);
    if (!bills.length) return null;
    const P = SG.prov || window.__PROV__ || {};
    const src = ids(h.agenda.id, h.src).filter((i) => P[i]);
    const lite = db(() => SG.db.hearings({ date: h.date }), []).find((x) => x.hearing_id === h.hearing_id) || null;
    /* keys: the bills the meeting will take up. A deferred bill stays in rows (the sheet shows it, marked Deferred) and in
       deferred, but never in keys, so it never counts as "on agenda" (the flag, the Bills filter, the Calendar count) */
    const active = new Set(bills.filter((x) => !x.def).map((x) => x.key).filter(Boolean));
    const deferred = [...new Set(bills.filter((x) => x.def).map((x) => x.key).filter((k) => k && !active.has(k)))];
    return {
      ref: r, kind: "agenda", hid: h.hearing_id, d: h.date, rows, keys: [...active], deferred, pulled: [...new Set(bills.filter((x) => x.pulled).map((x) => x.key).filter(Boolean))], of: bills.length,
      src: src.length ? src : ids(h.src), ready: true, title: (lite && (lite.short || lite.title)) || h.title_plain || "Committee meeting",
      route: lite && lite.route, pdf: h.agenda.pdf_url || null,
    };
  };
  F.count = (ref) => {
    const L = F.list(ref), tr = T();
    if (!L || !tr) return null;
    const ws = L.keys.map((k) => tr.why(k)).filter((w) => w.tracked);
    return { ref: L.ref, n: ws.length, of: L.of, keys: ws.map((w) => w.key), demo: ws.some((w) => w.demo), src: ids(L.src, ws.map((w) => w.src)) };
  };
  F.countText = (n) => `${n} ${n === 1 ? "bill" : "bills"} you track`;

  /* ---------- on an upcoming committee agenda (SG-85) ----------
     The same agendas the Calendar counts (F.list("agenda:<hid>")), read once a minute of the clock into one index by bill
     key. A meeting counts while it is ahead: a later day, or today and not yet more than three hours past its posted time
     (a meeting with no recorded end stays "upcoming" in the record, so the clock decides). The soonest meeting wins.
     F.agendaOf(key) -> {hid, d, at, time, committee, text, route, no, src} or null */
  let agIdx = null, agAt = -Infinity, agData = null, agAll = null;
  const agendaIndex = () => {
    const n = SG.clock.now(), data = window.__DATA__ || null;
    if (agIdx && data === agData && Math.abs(n - agAt) < 60e3) return agIdx;
    const idx = new Map(), all = new Map(), d0 = today();
    const hs = db(() => SG.db.hearings({ from: SG.time.at(d0, "00:00:00") }), []) || [];
    for (const h of hs) {
      if (!h || h.status === "done" || h.date < d0) continue;
      const at = h.scheduled && h.scheduled.at ? SG.time.ms(h.scheduled.at) : NaN;
      if (h.date === d0 && Number.isFinite(at) && at < n - 3 * 3600e3) continue;
      const L = db(() => F.list(`agenda:${h.hearing_id}`), null);
      if (!L || !(L.keys.length || L.deferred.length)) continue;
      const rows = L.rows.filter((x) => x.num);
      const sort = Number.isFinite(at) ? at : SG.time.ms(SG.time.at(h.date, "23:59:00"));
      /* every agenda ahead that lists the bill, deferred or not: the bill page's Hearings rows (F.agendasFor) */
      const base = { hid: h.hearing_id, d: h.date, at: Number.isFinite(at) ? h.scheduled.at : null, sort, posted: h.posted_text || null,
        committee: h.short || h.title || "Committee meeting", route: h.route || null, src: L.src };
      [...L.keys.map((k) => [k, false]), ...L.deferred.map((k) => [k, true])].forEach(([k, def]) => {
        const K = String(k).toUpperCase(), pos = rows.findIndex((x) => x.key === k && x.def === def);
        if (!all.has(K)) all.set(K, []);
        all.get(K).push({ ...base, no: pos > -1 ? pos + 1 : null, def, pulled: !def && L.pulled.includes(k), isrc: pos > -1 ? rows[pos].src : null });
      });
      L.keys.forEach((k) => {
        const K = String(k).toUpperCase(), prev = idx.get(K);
        if (prev && prev.sort <= sort) return;
        const pos = rows.findIndex((x) => x.key === k && !x.def);
        idx.set(K, { hid: h.hearing_id, d: h.date, at: Number.isFinite(at) ? h.scheduled.at : null, sort, posted: h.posted_text || null,
          committee: h.short || h.title || "Committee meeting", route: h.route || null, no: pos > -1 ? pos + 1 : null, pulled: L.pulled.includes(k), src: L.src });
      });
    }
    agIdx = idx; agAll = all; agAt = n; agData = data;
    return idx;
  };
  /* "Tue 9:00 AM" this week, "today 9:00 AM", "Tue, Dec 9" further out; a meeting with no posted clock keeps its words */
  const agWhen = (x) => {
    const n = SG.clock.now(), t = x.at ? SG.time.ms(x.at) : SG.time.ms(SG.time.at(x.d, "12:00:00"));
    const day = x.d === today() ? "today" : t - n < 6 * 864e5 ? SG.time.day(t) : SG.time.date(t);
    const tm = x.at ? SG.time.clock(x.at) : x.posted ? x.posted.charAt(0).toLowerCase() + x.posted.slice(1) : "";
    return tm ? `${day}${x.at ? " " : ", "}${tm}` : day;
  };
  F.agendaOf = (key) => {
    const K = String(key || "").replace(/^bill:/, "").toUpperCase();
    if (!K || !SG.db || !SG.db.hearings) return null;
    const x = db(() => agendaIndex().get(K), null);
    if (!x) return null;
    const when = agWhen(x);
    return { ...x, when, text: `On agenda ${when}, ${x.committee}` };
  };
  /* every committee agenda ahead that lists the bill, soonest first, deferred ones included and marked:
     [{hid, d, at, when, committee, route, no, def, pulled, src}] */
  F.agendasFor = (key) => {
    const K = String(key || "").replace(/^bill:/, "").toUpperCase();
    if (!K || !SG.db || !SG.db.hearings) return [];
    db(() => agendaIndex(), null);
    return ((agAll && agAll.get(K)) || []).slice().sort((a, b) => a.sort - b.sort).map((x) => { const P = SG.prov || window.__PROV__ || {}; return { ...x, when: agWhen(x), src: ids(x.src, ids(x.isrc).filter((i) => P[i])) }; });
  };
  /* the record changed under the page (a refreshed bundle, a test): read the agendas again on the next call */
  F.agendaReset = () => { agIdx = null; agAll = null; };
  /* the flag on a bill row: the brass "new" line the floor rows use (fl-why), naming the meeting. o.inline gives a span
     for a row that sits inside inline markup. Returns "" when the bill is on no agenda ahead. */
  const agendaFlag = (a, o = {}) => {
    if (!a) return "";
    const el = o.inline ? "span" : "p";
    const title = `${a.text}${a.no ? `, item ${a.no}` : ""}`;
    return `<${el} class="fl-why fl-agenda${o.cls ? ` ${esc(o.cls)}` : ""}" data-agenda-flag="${esc(a.hid)}" title="${esc(title)}"${tag(a.src)}>` +
      `${ui.icon("calendar", "fl-why-i")}<span>${esc(a.text)}</span></${el}>`;
  };
  ui.agendaFlag = (key, o) => agendaFlag(F.agendaOf(key), o);
  /* F-122: an agenda row's state, a muted editorial mark and never the brass "new" one. "Deferred" when the agenda lists
     the bill under its deferred bills; a quiet "Pulled from deferred" when the record says it moved back onto the agenda.
     Nothing when the record says neither. */
  ui.agendaState = (it, src) => {
    if (!it) return "";
    const s = ids(src);
    const at = s.length ? ` data-src="${esc(s.join(" "))}"` : " data-ui";
    if (it.def) return `<span class="sg-defer" data-agenda-state="deferred"${at}>Deferred</span>`;
    if (it.pulled) return `<span class="sg-defer sg-defer--pulled" data-agenda-state="pulled"${at}>Pulled from deferred</span>`;
    return "";
  };
  /* the reason under a tracked bill: the watch lists it is on, by name. The app's own words for a follow or
     a status ("Watchlist", "Tracking") read as labels, so a bill tracked only that way says so in plain words */
  const PLAIN = { follow: "You follow this bill", status: "You are tracking this bill" };
  F.whyText = (w) => {
    if (!w || !w.tracked) return { text: "", src: [] };
    const named = w.reasons.filter((r) => r.kind === "list");
    if (named.length) return { text: [...new Set(named.map((r) => r.label))].join(" · "), src: ids(named.map((r) => r.src)) };
    const r = w.reasons.find((x) => x.kind === "position") || w.reasons.find((x) => x.kind === "follow") || w.reasons[0];
    return { text: r.kind === "position" ? r.label : PLAIN[r.kind] || r.label, src: ids(r.src) };
  };

  /* ---------- one bill on a calendar or agenda ----------
     item {key, no, h, cap?, num?}: the bill key, its place in the posted order, its section, and on an agenda the caption
     as printed and the number (a bill whose session the record does not know has a number and no key). A bill the reader
     tracks carries a brass rule on its leading edge and the reason in brass text under the caption; nothing else
     changes, so the posted order reads the same either way. o.place prints "Regular bills, item 14" (the Yours list). */
  ui.floorRow = (it, o = {}) => {
    const w = it.key && T() ? T().why(it.key) : { tracked: false, reasons: [], label: "", src: [] };
    const id = it.num || String(it.key).split(":")[1] || it.key;
    const route = it.key ? F.route(it.key) : null;
    const href = allow(route) ? route : null;
    const cap = tidy(it.cap) || (it.key ? F.caption(it.key) || (C() && C().title ? db(() => C().title(it.key), "") : "") : "");
    const src = ids(o.src);
    const num = href
      ? `<a class="fl-no" href="${esc(href)}"${tag(src)}>${esc(id)}</a>`
      : `<span class="fl-no"${tag(src)}>${esc(id)}</span>`;
    const wt = F.whyText(w);
    const why = w.tracked ? `<p class="fl-why"${tag(wt.src)}>${ui.icon("bell", "fl-why-i")}<span>${esc(wt.text)}</span></p>` : "";
    const place = o.place ? `<span class="fl-place"${tag(src)}>${it.h ? `${esc(it.h)}, ` : ""}item ${esc(it.no)}</span>` : "";
    /* a bill the app has no record for keeps its number and caption; the record lives on arkleg */
    const off = route || !it.key ? "" : `<a class="fl-off" href="${esc(F.billUrl(it.key))}" target="_blank" rel="noopener"${tag(src)}>arkleg</a>`;
    /* a deferred bill keeps its reason but not the brass edge: the meeting will not take it up */
    const state = ui.agendaState(it, src);
    return `<li class="fl-row${w.tracked && !it.def ? " fl-row--on" : ""}${it.def ? " fl-row--deferred" : ""}${o.bare ? " fl-row--bare" : ""}" data-item data-ref="bill:${esc(it.key || id)}"${it.def ? ' data-deferred="1"' : ""}>` +
      (o.bare ? "" : `<span class="fl-n" aria-hidden="true"${tag(src)}>${esc(it.no)}</span>`) +
      `<div class="fl-main"><p class="fl-top">${num}${place}${state}${off}</p>` +
      /* the caption is the clerk's posted title, word for word (data-verbatim): its own hyphens ("eighty-five") may break a line */
      (cap ? (href ? `<a class="fl-cap" href="${esc(href)}" data-verbatim${tag(src)}>${esc(cap)}</a>` : `<span class="fl-cap" data-verbatim${tag(src)}>${esc(cap)}</span>`) : "") +
      why + `</div></li>`;
  };
  const textRow = (text, no, src) => `<li class="fl-row fl-row--text"><span class="fl-n" aria-hidden="true"${tag(src)}>${no}</span><div class="fl-main"><span class="fl-cap"${tag(src)}>${esc(text)}</span></div></li>`;

  /* ---------- what the count opens: the bills you track on it, then the whole list in posted order ----------
     The Calendar opens this in its sheet (a dialog on the desk). A floor calendar needs its session's file (F.load);
     until then it says it is opening. */
  F.sheetTitle = (ref) => {
    const L = F.list(ref);
    /* the year only when it is not the clock's ("Senate floor, Tue, Apr 1, 2025") */
    return L ? `${L.title}, ${F.shortDay(L.d)}${L.d.slice(0, 4) !== today().slice(0, 4) ? `, ${L.d.slice(0, 4)}` : ""}` : "Bills";
  };
  ui.trackedList = (ref) => {
    const L = F.list(ref), t0 = T();
    if (!L) return `<p class="fl-wait" data-ui>This meeting lists no bills.</p>`;
    const word = L.kind === "floor" ? "calendar" : "agenda";
    const c = F.count(ref) || { n: 0, of: L.of, demo: false };
    const src = L.src;
    /* "6 bills you track · 68 on the calendar": the card line's number first, the list's size after it */
    const lead = `<p class="fl-lead"><span${tag(src, c.src)}>${c.n ? `<b>${F.countText(c.n)}</b>` : "No bills you track"}</span>` +
      `<span class="fl-of"${tag(src)}> · ${L.of} on the ${word}</span>${c.demo ? " " + ui.flag("demo", { inline: true }) : ""}</p>`;
    /* the record behind the list: arkleg's page or the agenda PDF, and the meeting's own page */
    const links = [
      L.kind === "floor" ? `<a class="fl-pdf" href="${esc(L.url)}" target="_blank" rel="noopener" data-ui>This calendar on arkleg</a>` : "",
      L.kind === "agenda" && L.route && allow(L.route) ? `<a class="fl-pdf" href="${esc(L.route)}" data-ui>Open the meeting</a>` : "",
      L.kind === "agenda" && L.pdf ? `<a class="fl-pdf" href="${esc(L.pdf)}" target="_blank" rel="noopener" data-ui>Agenda PDF</a>` : "",
    ].filter(Boolean).join("");
    const meta = links ? `<p class="fl-links">${links}</p>` : "";
    let rows = [];
    let body = "";
    if (L.kind === "floor") {
      const full = F.full(L.d);
      if (!full || !full[L.t]) return lead + meta + `<p class="fl-wait" data-ui>Opening the calendar.</p>`;
      const cals = full[L.t].cals || [];
      body = cals.map((cal, ci) => {
        let no = 0;
        const secs = (cal.sections || []).map((s) => {
          const lis = (s.items || []).map((k) => {
            no += 1;
            if (typeof k !== "string") return textRow(k.text, no, src);
            rows.push({ key: k, no, h: s.h || cal.title });
            return ui.floorRow({ key: k, no, h: s.h }, { src });
          }).join("");
          return lis ? (s.h ? `<h4 class="fl-h4"${tag(src)}>${esc(s.h)}</h4>` : "") + `<ol class="fl-rows">${lis}</ol>` : "";
        }).join("");
        if (!secs) return "";
        const pdf = cal.pdf ? `<a class="fl-pdf" href="${esc(cal.pdf)}" target="_blank" rel="noopener"${tag(src)}>Calendar PDF</a>` : "";
        return `<section class="fl-cal" aria-labelledby="fl-cal-${ci}"><div class="fl-cal-h"><h3 class="fl-cal-t" id="fl-cal-${ci}"${tag(src)}>${esc(cal.title || F.LONG[L.t])}</h3>` +
          (cal.time ? `<span class="fl-time"${tag(src)}>${esc(cal.time)}</span>` : "") + pdf + `</div>${secs}</section>`;
      }).join("");
    } else {
      let no = 0, h = null;
      const lis = [];
      for (const r of L.rows) {
        no += 1;
        if (r.text) { lis.push(textRow(r.text, no, src)); continue; }
        if (r.h && r.h !== h) { h = r.h; lis.push(`</ol><h4 class="fl-h4"${tag(src)}>${esc(tidy(r.h))}</h4><ol class="fl-rows">`); }
        rows.push({ ...r, no, h: r.h ? tidy(r.h) : null });
        lis.push(ui.floorRow({ ...r, no, h: r.h ? tidy(r.h) : null }, { src }));
      }
      body = `<ol class="fl-rows">${lis.join("")}</ol>`.replace(/<ol class="fl-rows"><\/ol>/g, "");
    }
    const tr = t0 ? rows.filter((x) => x.key && t0.is(x.key)) : [];
    /* a list where every bill is yours needs no second copy of itself */
    const yours = tr.length && tr.length < rows.length
      ? `<section class="fl-sec" aria-labelledby="fl-yours-h"><h3 class="fl-sec-h" id="fl-yours-h" data-ui>Yours on this ${word}</h3>` +
        `<ol class="fl-rows">${tr.map((x) => ui.floorRow(x, { src, place: true })).join("")}</ol></section>`
      : "";
    const order = `<section class="fl-sec"><h3 class="fl-sec-h" data-ui>The ${word}, in order</h3>${body}</section>`;
    return lead + meta + yours + order;
  };

  /* ---------- the Calendar's period rollup: every bill you track that is up in the range, by day, then by meeting ----------
     groups [{d, label, meetings: [{ref, title, time}]}] in date order; o.lead is the sentence ("22 bills you track are up
     this week"), o.n its number. Each meeting heading opens that meeting's own sheet (data-cal-bills). A floor calendar's
     captions come from its session file: the Calendar loads those before it opens this. */
  ui.trackedRollup = (groups, o = {}) => {
    const days = (groups || []).map((g) => {
      const ms = g.meetings.map((m) => {
        const L = F.list(m.ref), c = F.count(m.ref);
        if (!L || !c || !c.n) return "";
        const byKey = new Map((L.rows || []).filter((r) => r.key).map((r) => [r.key, r]));
        const rows = c.keys.map((k) => { const r = byKey.get(k) || {}; return ui.floorRow({ key: k, num: r.num, cap: r.cap, no: "" }, { src: L.src, bare: true }); }).join("");
        return `<section class="fl-ru-m"><button class="fl-ru-h" type="button" data-cal-bills="${esc(m.ref)}" aria-haspopup="dialog" aria-label="${esc(`${m.title}: open its ${L.kind === "floor" ? "calendar" : "agenda"}`)}"${tag(L.src)}>` +
          `<span class="fl-ru-t">${esc(m.title)}</span>${m.time ? `<span class="fl-time">${esc(m.time)}</span>` : ""}` +
          `<span class="fl-ru-c">${esc(F.countText(c.n))}</span>${ui.icon("chev-r", "cal-n-i")}</button><ol class="fl-rows">${rows}</ol></section>`;
      }).join("");
      return ms ? `<section class="fl-sec fl-ru-d"><h3 class="fl-sec-h" data-ui>${esc(g.label)}</h3>${ms}</section>` : "";
    }).join("");
    return `<p class="fl-lead"><span${tag(o.src)}>${esc(o.lead || "")}</span>${o.demo ? " " + ui.flag("demo", { inline: true }) : ""}</p>` + days;
  };

  /* ---------- the Today card: one line a calendar, only on a day a floor calendar lists a bill you track ---------- */
  ui.floorTodayCard = () => {
    if (!can("calendar") || !F.ready() || !T()) return "";
    const d = today();
    const hits = F.types(d).map((x) => ({ ...x, c: F.count(F.src(d, x.t)) })).filter((x) => x.c && x.c.n > 0);
    if (!hits.length) return "";
    /* each line opens that calendar's bills on the Calendar, the same view its count line opens */
    const at = (x) => `#/calendar?bills=${encodeURIComponent(F.src(d, x.t))}`;
    const lines = hits.map((x) => `<li class="fl-tc-i"><a href="${esc(at(x))}"${tag(x.c.src)}><span class="fl-tc-n">${esc(F.TITLE[x.t])}</span><span class="fl-tc-c">${F.countText(x.c.n)}</span></a></li>`).join("");
    const demo = hits.some((x) => x.c.demo);
    return ui.panel({ title: "On the floor today", cls: "fl-tc", flag: demo || undefined, link: { href: "#/calendar", label: "Calendar" },
      body: `<ul class="fl-tc-l">${lines}</ul>` });
  };

  /* ---------- kit entries: real records at the kit's clock ---------- */
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    const sample = () => {
      const d = F.days().slice().reverse().find((x) => F.types(x).length) || null;
      if (!d) return null;
      const t = F.types(d)[0].t;
      return { d, t, keys: F.keys(d, t).slice(0, 4) };
    };
    kit.add({ id: "agenda-marks", group: "Blocks", name: "Agenda marks", frame: "phone",
      helper: "SG.ui.agendaFlag(key) · SG.ui.agendaState(item, src)",
      demo: () => ui.flag("demo") + agendaFlag({ hid: "kit-agenda", text: "On agenda Tue 9:00 AM, Senate Judiciary", no: 1 }) +
        ui.agendaState({ def: true }) + " " + ui.agendaState({ pulled: true }) });
    kit.add({ id: "floor-row", group: "Blocks", name: "Floor calendar row", frame: "phone",
      helper: "SG.ui.floorRow({key, no, h, cap, num}, {src, place}) · the Calendar's count sheet (SG.ui.trackedList) · the reason comes from SG.lane.track.why(key)",
      variants: ["a bill you track: a brass rule and the reason under the caption", "any other bill", "with its place (the Yours list)", "a bill the app has no record for: an arkleg link"],
      demo: () => {
        const s = sample();
        if (!s) return ui.empty({ icon: "list", title: "No floor calendar on the record yet" });
        const x = window.__FLOOR__ && window.__FLOOR__[F.session(s.d)];
        const rows = s.keys.map((k, i) => ui.floorRow({ key: k, no: i + 1, h: null }, { src: F.src(s.d, s.t), place: i === 0 }));
        if (!x) F.load(F.session(s.d));
        return `<ol class="fl-rows">${rows.join("")}</ol>`;
      } });
    kit.add({ id: "floor-card-today", group: "Blocks", name: "On the floor today card", frame: "phone",
      helper: "SG.ui.floorTodayCard() · Today's rail on desktop, under Coming up on the phone",
      variants: ["a floor calendar today lists a bill you track: one line a calendar, how many bills you track, opening them on the Calendar", "otherwise nothing"],
      demo: () => ui.floorTodayCard() || ui.empty({ icon: "list", title: "No floor calendar today lists a bill you track", body: "The card shows only then." }) });
    kit.add({ id: "floor-rollup", group: "Blocks", name: "Bills you track in view (the Calendar's rollup sheet)", frame: "phone",
      helper: "SG.ui.trackedRollup(groups, {lead, demo, src}) · opened by the rollup line beside the Calendar's date range",
      variants: ["a day, each meeting with a bill you track as a heading that opens its own sheet, then those bills with their reasons", "nothing at zero: the Calendar shows no rollup line"],
      demo: () => {
        const d = F.days().slice().reverse().find((x) => F.types(x).some((y) => (F.count(F.src(x, y.t)) || {}).n)) || null;
        if (!d) return ui.empty({ icon: "list", title: "No floor calendar lists a bill you track" });
        if (!F.loaded(F.session(d))) F.load(F.session(d));
        const meetings = F.types(d).map((y) => ({ ref: F.src(d, y.t), title: F.TITLE[y.t], time: F.time(d, y.t) || "" }));
        const n = new Set(meetings.flatMap((m) => (F.count(m.ref) || { keys: [] }).keys)).size;
        return `<div class="fl-sheet">${ui.trackedRollup([{ d, label: F.shortDay(d), meetings }], { lead: `${F.countText(n)}, ${F.shortDay(d)}.`, src: meetings.map((m) => m.ref) })}</div>`;
      } });
  }
})();
