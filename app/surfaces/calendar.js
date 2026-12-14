/* #/calendar: the Legislature's schedule on the clock, times exactly as posted (none when none is posted,
   the agenda's own adjournment wording).

   Mine or All. Mine is the reader's calendar: the committees they sit on (SG.member, set in Settings), the
   committees they follow, and any meeting whose agenda carries a bill they follow or keep on a watch list, each
   with a short reason ("Your committee", "Following", "HB1001 on agenda"). A signed-in reader who connects their
   Outlook or Google calendar sees its events here too, marked "Your calendar" and seen only by them.

   Day, Week or Month, with previous, next and Today, on one sticky bar (B) with one Show menu (All meetings, Mine,
   House, Senate, Joint and local). It opens on the current week and moves with the clock; it never asks for a date range.
   Day and Week are day groups of rows on one raised list each; a row opens to its facts and its way in, and today
   carries a now line at the clock. Saturday and Sunday show only when something is posted on them. Month is a
   grid (dots on a phone). The rail holds Next, what is the reader's ahead, and calendar sync.

   Floor calendars and agendas: each chamber's floor calendar is an entry on its day (components/floor.js), on the House
   floor or Senate floor meeting when the record has one. A floor calendar, or a committee meeting whose agenda lists
   its bills, carries one quiet line when the reader tracks any of them ("6 bills you track", SG.lane.track); the line
   opens a sheet (a dialog on the desk) with those bills, then the whole list in posted order. No line at zero, and none
   when an agenda lists no bills. The bills themselves never print in the calendar's cards. By the date range, one line
   rolls the view up ("22 bills you track are up this week": distinct bills over every count line in view); it opens a
   sheet of those bills by day and meeting, and each meeting opens its own sheet.

   ?view=day|week|month, ?scope=mine|all, ?date=YYYY-MM-DD and ?connect=1 open the page that way; ?bills=<ref> opens
   one list's sheet ("floor:2025-04-01:S", "agenda:<hearing id>"), and the old #/floor links land there. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("calendar:", e && e.message); return fallback; }
  };
  const ids = (...xs) => ui.ids(...xs);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  /* a cross-feature link the reader's plan walls off reads as plain text */
  const linkOr = (href, attrs, inner) => (allow(href) ? `<a href="${esc(href)}"${attrs}>${inner}</a>` : `<span${attrs}>${inner}</span>`);
  const demoReason = (reason) => ids(reason.src).some((id) => SG.prov[id].kind === "demo");
  const CLOCK = "derived:clock-calibration";
  const MEMBER = "setting:member";
  const EXT = "setting:your-calendar";
  const FEED = "setting:calendar-feed";
  const FOLLOWS = "setting:follows";
  const FLOW_KEY = "sg1:calendar_oauth_flow";
  const ICS_ADDS_KEY = "calendar_ics_adds";
  const NUDGE_DISMISS_KEY = "calendar_sync_nudge_dismissed";
  const icsEsc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
  const icsUtc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const buildIcs = (it, dayYmd) => {
    const uid = `${String(it.ref || it.hid || it.title || "event").replace(/[^a-zA-Z0-9._-]/g, "-")}@stategov.io`;
    const stamp = icsUtc(Date.now());
    const p = it.posted || {};
    const ymd = String(dayYmd || (p.at ? SG.time.ymd(p.at) : SG.time.ymd(SG.clock.now()))).replace(/-/g, "");
    let dtLines = [];
    if (p.at && !p.unknown) {
      const startMs = SG.time.ms(p.at);
      const endMs = it.win && it.win.endAt ? SG.time.ms(it.win.endAt) : startMs + 60 * 60 * 1000;
      dtLines = [`DTSTART:${icsUtc(startMs)}`, `DTEND:${icsUtc(Math.max(endMs, startMs + 15 * 60 * 1000))}`];
    } else {
      const nextYmd = L() && L().addDays ? L().addDays(dayYmd || SG.time.ymd(SG.clock.now()), 1).replace(/-/g, "") : ymd;
      dtLines = [`DTSTART;VALUE=DATE:${ymd}`, `DTEND;VALUE=DATE:${nextYmd}`];
    }
    const route = it.route ? `https://app.stategov.io/${String(it.route).replace(/^\/+/, "")}` : "";
    const desc = [it.long && it.long !== it.title ? it.long : "", route].filter(Boolean).join("\n");
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//StateGov//Calendar//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      `UID:${uid}`,
      `DTSTAMP:${stamp}`,
      ...dtLines,
      `SUMMARY:${icsEsc(it.title || "StateGov meeting")}`,
      it.where ? `LOCATION:${icsEsc(it.where)}` : "",
      desc ? `DESCRIPTION:${icsEsc(desc)}` : "",
      route ? `URL:${route}` : "",
      "END:VEVENT",
      "END:VCALENDAR",
    ].filter(Boolean);
    return lines.join("\r\n") + "\r\n";
  };
  const downloadIcs = (it, dayYmd) => {
    const content = buildIcs(it, dayYmd);
    const slug = String(it.title || "meeting").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "meeting";
    const filename = `${dayYmd || "event"}-${slug}.ics`;
    try {
      const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { /* download blocked in headless/restricted context */ }
    const adds = (Number(SG.store.get(ICS_ADDS_KEY, 0)) || 0) + 1;
    SG.store.set(ICS_ADDS_KEY, adds);
    return adds;
  };
  const cleanWhenLabel = (it) => {
    const p = (it && it.posted) || {};
    const raw = String(p.label || "").trim();
    if (!p.unknown && raw && !/^time not posted$/i.test(raw)) return { text: raw, subtle: false };
    return { text: it && it.kind === "floor" ? "All day" : "TBA", subtle: true };
  };
  const flowKeep = (v) => { try { sessionStorage.setItem(FLOW_KEY, v); } catch (e) { /* storage blocked: the return will not complete */ } };
  const flowTake = () => { try { const v = sessionStorage.getItem(FLOW_KEY); sessionStorage.removeItem(FLOW_KEY); return v; } catch (e) { return null; } };
  /* the reader's own settings, cited where the page draws them (provcheck reads window.__PROV__ live) */
  const own = (id, title) => { if (SG.prov && !SG.prov[id]) SG.prov[id] = { kind: "setting", title }; };
  own(EXT, "Your own calendar, read from the address you gave");
  own(FEED, "Your private calendar link");
  own(FOLLOWS, "What you follow");

  /* the chamber filter: House, Senate, or everything else ("Other": joint committees and the local boards); kept on this device */
  const WHO = [{ value: "all", label: "All" }, { value: "H", label: "House" }, { value: "S", label: "Senate" }, { value: "other", label: "Other" }];
  const whoOf = (it) => ((it.kind === "hearing" || it.kind === "floor") && (it.chamber === "H" || it.chamber === "S") ? it.chamber : "other");
  /* floor calendars (entries) and the bill lists behind the count line: components/floor.js and components/track.js */
  const FL = () => (SG.lane && SG.lane.floor) || null;
  const FLOOR = () => (FL() && FL().ready() ? FL() : null);
  const countMemo = new Map();
  /* the count line's numbers for an item: a floor calendar it carries, else its agenda's bill list; null when it lists none */
  const countOf = (it) => {
    const ref = it.list || (it.kind === "hearing" && it.hid ? `agenda:${it.hid}` : null);
    if (!ref || !FL()) return null;
    if (!countMemo.has(ref)) countMemo.set(ref, db(() => FL().count(ref), null));
    return countMemo.get(ref);
  };
  /* W106K-A: the reader's own scope reads "Tracked", the word Bills uses (the stored value stays "mine") */
  const SCOPE = [{ value: "mine", label: "Tracked" }, { value: "all", label: "All" }];
  const VIEW = [{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }];
  const SESS = () => (((window.__DATA__ || {}).state || {}).session || {}).code || "";
  const fMonth = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "long", year: "numeric" });
  const fShort = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" });

  /* ---------- why a meeting is the reader's ---------- */
  /* a committee's subject without its chamber words: "Judiciary Committee, Senate and House" and "JUDICIARY
     COMMITTEE- HOUSE" both read "judiciary", so a joint meeting filed under one chamber's committee still finds
     the member of the other chamber's */
  const subject = (s) => String(s || "").toLowerCase()
    .replace(/\b(senate and house|house and senate)\b/g, " ")
    .replace(/\b(senate|house|committees?|joint|meeting|the|of)\b/g, " ")
    .replace(/[^a-z]+/g, " ").replace(/\s+/g, " ").trim();
  const bothChambers = (s) => /\b(senate and house|house and senate)\b/i.test(String(s || ""));

  const context = () => {
    const m = SG.member ? SG.member() : null;
    const mine = new Map(((m && m.committees) || []).map((c) => [c.committee_id, c]));
    const fol = new Set((db(() => SG.db.follows(), []) || []).map((f) => f.ref));
    const C = SG.lane && SG.lane.college;
    const listed = new Map();
    for (const l of db(() => (C && C.lists ? C.lists() : []), []) || []) for (const k of l.keys || []) if (!listed.has(k)) listed.set(k, l);
    const folSrc = SG.account ? FOLLOWS : "demo:follows";
    return { m, mine, fol, listed, folSrc, sess: SESS(), anyBill: [...fol].some((r) => /^bill:/.test(r)) || listed.size > 0 };
  };

  /* the bills a meeting lists: the record's bills and its agenda's bill rows. A bill on the agenda's deferred list (F-122,
     is_deferred) is not one the meeting will take up, so it never gives the meeting an "on agenda" reason */
  const billMemo = new Map();
  const billsOf = (hid) => {
    if (!hid) return [];
    if (billMemo.has(hid)) return billMemo.get(hid);
    const h = db(() => SG.db.hearing(hid), null);
    const nb = (b) => String(b).toUpperCase().replace(/\s+/g, "");
    const items = ((h && h.agenda && h.agenda.items) || []).filter((x) => x && x.bill);
    const live = new Set(items.filter((x) => x.is_deferred !== true).map((x) => nb(x.bill)));
    const parked = new Set(items.filter((x) => x.is_deferred === true).map((x) => nb(x.bill)).filter((b) => !live.has(b)));
    const out = [...new Set([...((h && h.bills_record) || []), ...live].filter(Boolean).map(nb))].filter((b) => !parked.has(b));
    billMemo.set(hid, out);
    return out;
  };

  /* the reasons, strongest first: [{ text, src, kind }] */
  const reasonsOf = (it, cx) => {
    if (it.kind === "ext") return [{ text: "Your calendar", src: [EXT], kind: "ext" }];
    if (it.kind === "floor") {
      /* a floor calendar standing on its own: the member's chamber, then the count */
      const out = cx.m && it.chamber === cx.m.chamber ? [{ text: "Your chamber", src: [MEMBER, cx.m.src, it.src], kind: "member" }] : [];
      const c = countOf(it);
      if (c && c.n) out.push({ text: FL().countText(c.n), src: c.src, kind: "bill", count: c });
      return out;
    }
    if (it.kind !== "hearing") return [];
    const out = [];
    const cids = it.cids || [];
    let yours = cids.map((c) => cx.mine.get(c)).find(Boolean);
    if (!yours && cx.mine.size && bothChambers(it.long || it.title)) {
      const subj = subject(it.long || it.title);
      if (subj.length >= 5) yours = [...cx.mine.values()].find((c) => { const cs = subject(c.name); return cs === subj || cs.startsWith(subj + " "); });
    }
    if (yours) out.push({ text: yours.role === "chair" ? "You chair it" : "Your committee", src: [MEMBER, yours.src, cids.map((c) => `committee:${c}`)], kind: "member" });
    /* a meeting of the member's whole chamber (a floor session, a caucus, an organizational meeting) */
    else if (cx.m && !cids.length && it.chamber && it.chamber === cx.m.chamber) out.push({ text: "Your chamber", src: [MEMBER, cx.m.src, it.src], kind: "member" });
    const fc = cids.find((c) => cx.fol.has(`committee:${c}`));
    if (fc && !yours) out.push({ text: "Following", src: [`committee:${fc}`, cx.folSrc], kind: "follow" });
    /* the bills on its floor calendar or agenda the reader tracks; a meeting with no bill list keeps the older reason,
       from the record's bills and what the reader follows */
    const c = countOf(it);
    if (c) { if (c.n) out.push({ text: FL().countText(c.n), src: c.src, kind: "bill", count: c }); }
    else if (cx.anyBill) {
      const hits = billsOf(it.hid).filter((b) => cx.fol.has(`bill:${cx.sess}:${b}`) || cx.listed.has(`${cx.sess}:${b}`));
      if (hits.length) {
        const b = hits[0];
        const src = [`bill:${cx.sess}:${b}`, cx.fol.has(`bill:${cx.sess}:${b}`) ? cx.folSrc : (cx.listed.get(`${cx.sess}:${b}`) || {}).src, it.src];
        out.push({ text: hits.length > 1 ? `${b} and ${hits.length - 1} more on agenda` : `${b} on agenda`, src, kind: "bill" });
      }
    }
    return out;
  };

  /* ---------- the reader's own calendar (platform-api /me/calendar/external) ---------- */
  const extState = { key: "", at: 0, data: null, busy: false };
  /* the one-click connect's ticket already sent to /complete, so a second render of the return does not spend it twice */
  let ticketSent = "";
  const extFetch = (from, to, onDone) => {
    const P = SG.platform;
    if (!P || !P.signedIn()) return;
    const key = `${from}~${to}`;
    if (extState.busy || (extState.key === key && Date.now() - extState.at < 10 * 60e3)) return;
    extState.busy = true;
    P.get(`/me/calendar/external?from=${from}&to=${to}`).then((r) => {
      extState.busy = false;
      extState.key = key; extState.at = Date.now();
      extState.data = r && r.ok ? r.body : { connected: false, failed: true };
      onDone();
    });
  };
  /* one event as a calendar item on each day it covers */
  const extItems = (d) => {
    const x = extState.data;
    if (!x || !x.connected || !Array.isArray(x.events)) return [];
    const out = [];
    const n = SG.clock.now();
    for (const e of x.events) {
      if (!e || !e.start) continue;
      const allDay = !!e.all_day;
      const s0 = /^\d{4}-\d{2}-\d{2}$/.test(e.start) ? e.start : SG.time.ymd(e.start);
      /* platform-api gives an all-day event's end as its last day (inclusive); a timed end is an instant */
      const e0 = e.end ? (/^\d{4}-\d{2}-\d{2}$/.test(e.end) ? e.end : SG.time.ymd(SG.time.ms(e.end) - 1)) : s0;
      if (d.ymd < s0 || d.ymd > (e0 < s0 ? s0 : e0)) continue;
      const startsToday = !allDay && s0 === d.ymd;
      const at = startsToday ? e.start : null;
      const endMs = e.end && !/^\d{4}-\d{2}-\d{2}$/.test(e.end) ? SG.time.ms(e.end) : Date.parse(SG.time.at(d.ymd, "23:59:59"));
      /* a timed event that has started and not ended is on now, as a meeting is; an all-day event is never "on now" */
      const startMs = allDay ? NaN : SG.time.ms(e.start);
      out.push({
        kind: "ext", ref: `ext:${e.id || e.start}:${d.ymd}`, title: String(e.title || "Busy"), where: e.location ? String(e.location) : "",
        status: endMs <= n ? "done" : startMs <= n ? "live" : "upcoming",
        posted: { label: allDay ? "All day" : startsToday ? SG.time.clock(e.start) : "Earlier", at, unknown: false, src: [EXT] },
        sort: at ? SG.time.ms(at) : -1, route: null, src: [EXT], votes: [], ends: !allDay && e.end && SG.time.ymd(e.end) === d.ymd ? SG.time.clock(e.end) : "",
      });
    }
    return out;
  };
  const L = () => SG.lane && SG.lane.hearing;

  SG.surface("calendar", {
    routes: ["/calendar"],
    render(route, root) {
      const H = L();
      /* a pushed page: Back in the phone header (history first, else #/today) */
      if (SG.shell && SG.shell.back) SG.shell.back("#/today");
      if (!H) {
        root.innerHTML = ui.empty({ icon: "calendar", title: "Calendar", body: "The calendar did not load." });
        return { title: "Calendar", tab: "calendar" };
      }
      const q = route.query || {};
      const WL = SG.lane && SG.lane.weekline && SG.lane.weekline.mount ? SG.lane.weekline : null;
      // The router reuses #view. A completed request belongs to this calendar visit only.
      let mounted = true;
      const current = () => mounted && root.isConnected;
      let sel = null;
      let last = "";
      let railNode = null;
      let who = SG.store.get("calendar_who", "all");
      if (!WHO.some((w) => w.value === who)) who = "all";
      const pick = (list, v, d) => (list.some((x) => x.value === v) ? v : d);
      if (q.view) SG.store.set("calendar_view", pick(VIEW, q.view, "week"));
      if (q.scope) SG.store.set("calendar_scope", pick(SCOPE, q.scope, "all"));
      let view = pick(VIEW, SG.store.get("calendar_view", "week"), "week");
      /* Month on a desktop can drop Saturday and Sunday, so the five working days take the width (kept on this device) */
      let noWeekends = SG.store.get("calendar_no_weekends", false) === true;
      const desk = () => !!(SG.shell && SG.shell.isDesk && SG.shell.isDesk(root));
      /* a reader who has said who they are opens on their own calendar; anyone else on everything */
      let scope = pick(SCOPE, SG.store.get("calendar_scope", SG.member && SG.member() ? "mine" : "all"), "all");
      /* W105B: My tracked bills only: the meetings whose agenda or floor calendar carries a bill you track (one tap, kept on
         this device; ?tracked=1 or ?tracked=0 from a link wins) */
      if (q.tracked === "1" || q.tracked === "0") SG.store.set("calendar_tracked_only", q.tracked === "1");
      let trackedOnly = SG.store.get("calendar_tracked_only", false) === true;
      const hasTracked = (it) => (it.why || []).some((r) => r.kind === "bill");
      /* the day the view is anchored on; null follows the clock (Today) */
      let anchor = /^\d{4}-\d{2}-\d{2}$/.test(q.date || "") ? q.date : null;
      /* ?bills= with no date opens on the list's own day */
      if (!anchor && q.bills && FL()) { const L0 = db(() => FL().list(String(q.bills)), null); if (L0 && L0.d && L0.d !== SG.time.ymd(SG.clock.now())) anchor = L0.d; }
      if (anchor) sel = anchor;

      /* FC20, FC21 (rule 9): an empty day says only what the records cover. The five local boards list every meeting
         through May 31 (SG.db.local.place.src); the state record holds the session's rooms through its last day only, so
         a later day's state schedule is not known, never "Nothing posted". The day's own head already names the date. */
      const stateHs = db(() => SG.db.hearings({}), []) || [];
      const stateLast = stateHs.map((h) => h.date).sort().pop() || "";
      const unknownDay = (x) => !x.today && !x.items.length && x.ymd > stateLast;
      const localPlace = db(() => SG.db.local.place, null);
      /* one empty line, the same on every day of the view: Mine says "Nothing of yours posted.", a chamber names its
         chamber, and anything else says "Nothing posted." A day past the state record with nothing on it is not known. */
      const none = (d, cls) => {
        const raw = d.raw || [];
        if (!raw.length && d.ymd > stateLast) {
          return (localPlace && scope === "all" ? `<p class="${cls}"${tag(localPlace)}>No local meetings posted.</p>` : "") + `<p class="${cls}">${ui.unknown("State schedule unknown", { src: ids(stateHs) })}</p>`;
        }
        const text = trackedOnly && raw.length ? "None with a bill you track."
          : scope === "mine" ? "Nothing of yours posted."
          : who !== "all" ? `Nothing posted for ${who === "H" ? "the House" : who === "S" ? "the Senate" : "joint committees or local boards"}.`
          : "Nothing posted.";
        const src = raw.length ? raw.map((x) => x.src) : [localPlace, stateHs.filter((h) => h.date === d.ymd)];
        return `<p class="${cls}"${tag(...src)}>${esc(text)}</p>`;
      };

      /* what is up and what is awaited, from the live and next records */
      const extraFor = (it, next) => {
        if (it.kind !== "hearing") return "";
        if (it.status === "live") {
          const v = H.view(it.hid);
          const n = v ? H.nowOf(v) : null;
          if (n && n.kind === "bill") return `<span class="hearing-cal-now"${tag(n.src, n.titleSrc)}>${esc(n.bill)} is up${n.title ? ` · ${esc(n.title)}` : ""}</span>`;
          if (n && n.kind === "last") return `<span class="hearing-cal-now"${tag(n.ch.src)}>${H.chTitle ? H.chTitle(n.ch) : esc(n.ch.title)}</span>`;
          return "";
        }
        if (it.status === "upcoming") {
          const x = next.find((y) => y.ref === it.ref);
          return x && x.awaiting ? x.awaiting.map((a) => `<span class="hearing-cal-await"${tag(a.src)}>${esc(a.text)}</span>`).join("") : "";
        }
        return "";
      };
      /* ---------- the days in view ---------- */
      const dayMemo = new Map();
      let memoDay = "";
      const dayItems = (d) => {
        /* a day other than today does not change while the page is open; today is read fresh each paint */
        if (!d.today && dayMemo.has(d.ymd)) return dayMemo.get(d.ymd);
        const v = withFloor(d, db(() => H.day(d), []) || []);
        if (!d.today) dayMemo.set(d.ymd, v);
        return v;
      };
      /* the day's floor calendars: the House and Senate calendars ride on that chamber's floor meeting when the record
         has one; every other calendar is an entry of its own */
      const withFloor = (d, v) => {
        const f = FLOOR();
        const types = f ? db(() => f.types(d.ymd), []) : [];
        if (!types.length) return v;
        const out = v.map((x) => ({ ...x }));
        for (const x of types) {
          const ch = f.CHAMBER[x.t];
          const host = x.t.length === 1 ? out.find((it) => it.kind === "hearing" && it.chamber === ch && !(it.cids || []).length && /\bfloor\b/i.test(it.title || "") && !it.list) : null;
          if (host) host.list = f.src(d.ymd, x.t);
          else out.push(f.item(d.ymd, x.t));
        }
        return out.sort((a, b) => a.sort - b.sort || String(a.title).localeCompare(String(b.title)));
      };
      const rangeOf = (today) => {
        const at = anchor || today;
        if (view === "day") return [H.dayOf(at)];
        if (view === "month") return H.month(at);
        return H.week({ anchor: at, weekend: true });
      };
      const build = (o = {}) => {
        /* a tick keeps the counts; anything else (a list, a follow, a position) reads them again */
        if (!o.tick) countMemo.clear();
        const n = SG.clock.now();
        const today = SG.time.ymd(n);
        if (today !== memoDay) { dayMemo.clear(); memoDay = today; }
        const cx = context();
        const signed = !!(SG.account && SG.platform && SG.platform.signedIn());
        const range = rangeOf(today);
        const showExt = signed && scope === "mine";
        if (showExt) extFetch(range[0].ymd, range[range.length - 1].ymd, () => { if (current()) paint(build()); });
        /* W106K-A: the range's fresh exhibits from the platform (GET /calendar/meetings), asked once per range; the
           bundled exhibits stand until an answer brings more */
        if (SG.exhibits && SG.exhibits.loadCalendar) SG.exhibits.loadCalendar(range[0].ymd, range[range.length - 1].ymd);
        let days = range.map((d) => {
          const base = dayItems(d).map((it) => ({ ...it, why: reasonsOf(it, cx) }));
          const raw = [...base, ...(showExt ? extItems(d).map((it) => ({ ...it, why: reasonsOf(it, cx) })) : [])].sort((a, b) => a.sort - b.sort || String(a.title).localeCompare(String(b.title)));
          const scoped0 = scope === "mine" ? raw.filter((it) => it.why.length) : raw;
          const scoped = trackedOnly ? scoped0.filter(hasTracked) : scoped0;
          const items0 = who === "all" ? scoped0 : scoped0.filter((it) => it.kind === "ext" || whoOf(it) === who);
          const items = who === "all" ? scoped : scoped.filter((it) => it.kind === "ext" || whoOf(it) === who);
          return { ...d, raw, all: scoped, any: base.length > 0, items, mineN: items0.filter(hasTracked).length };
        });
        /* Saturday and Sunday only when something is posted on them */
        if (view === "week") days = days.filter((d) => d.dow !== 0 && d.dow !== 6 || d.items.length || d.today);
        if (view !== "month" && (!sel || !days.some((d) => d.ymd === sel))) sel = (days.find((d) => d.today) || days[0]).ymd;
        const next = db(() => SG.db.next({ hours: 24 }), []) || [];
        /* a floor calendar's full file loads once one of its days is in view (its sources and its sheet need it) */
        const f = FLOOR();
        if (f) for (const code of new Set(days.flatMap((d) => d.items.filter((x) => x.list).map((x) => f.session(d.ymd))))) if (code && !f.loaded(code)) f.load(code).then((ok) => { if (ok && current()) paint(build()); });
        const key = [SG.time.clock(n), sel, who, scope, trackedOnly, view, anchor, extState.at, cx.m ? cx.m.legislator_id : "", days.map((d) => d.items.map((x) => x.status + x.votes.length + x.why.map((r) => r.text).join()).join("")).join("|")].join("~");
        /* Counts and following reasons can both come from the sample account. */
        const demo = days.some((d) => d.items.some((x) => x.why.some(demoReason)));
        return { n, today, days, next, key, cx, signed, demo, roll: rollOf(days, today) };
      };

      /* the range's rollup: every distinct bill the reader tracks on a count line in view (a month counts its own days
         only), grouped by day and then by meeting for its sheet; null at zero */
      const rollOf = (days, today) => {
        const keys = new Set(), groups = [], src = [];
        let demo = false;
        for (const d of days) {
          if (view === "month" && !d.inMonth) continue;
          const meetings = [];
          for (const it of d.items) {
            const r = it.why.find((x) => x.count);
            if (!r) continue;
            r.count.keys.forEach((k) => keys.add(k));
            src.push(...r.count.src);
            demo = demo || r.count.demo;
            const time = it.posted && !it.posted.unknown && it.posted.at ? SG.time.clock(it.posted.at) : "";
            meetings.push({ ref: r.count.ref, title: it.title, time });
          }
          if (meetings.length) groups.push({ d: d.ymd, label: d.today ? `Today, ${SG.time.date(d.noon).replace(/^[A-Za-z]+, /, "")}` : SG.time.date(d.noon), meetings });
        }
        if (!keys.size) return null;
        const last = days[days.length - 1].ymd, first = days[0].ymd;
        const when = view === "day" ? (days[0].today ? "today" : "that day") : view === "month" ? (today.slice(0, 7) === (days.find((d) => d.inMonth) || days[0]).ymd.slice(0, 7) ? "this month" : "that month")
          : (first <= today && today <= last ? "this week" : "that week");
        const past = last < today;
        const n = keys.size;
        return { n, groups, demo, src: ids(src), lead: `${n} ${n === 1 ? "bill" : "bills"} you track ${past ? (n === 1 ? "was" : "were") : n === 1 ? "is" : "are"} up ${when}` };
      };

      /* ---------- month ---------- */
      const MAX_CELL = 3;
      /* a month cell reads "10a ALC Medicaid": the time without its minutes on the hour, and the name without the parent
         body's long prefix or the words every committee carries; the full name rides in the title */
      const compactTime = (clock) => String(clock || "").replace(/:00(?=\s|\u202f|\u00a0|$)/, "").replace(/[\s\u202f\u00a0]*([AP])\.?M\.?$/i, (m, x) => x.toLowerCase());
      const cellName = (t) => String(t || "")
        .replace(/^(?:Arkansas\s+)?Legislative Council,?\s*|^ALC,\s*/i, "ALC ")
        .replace(/^Legislative Joint Auditing,?\s*/i, "Audit ")
        .replace(/^House\s+/i, "H. ").replace(/^Senate\s+/i, "S. ").replace(/^Joint\s+/i, "Jt. ")
        .replace(/\s+(?:Study\s+)?(?:Sub)?committee$/i, "").replace(/\s+Oversight$/i, "").replace(/\s+/g, " ").trim() || String(t || "");
      const cellItem = (it, index) => {
        const time = it.posted && !it.posted.unknown && it.posted.at ? SG.time.clock(it.posted.at) : "";
        const src = it.kind === "ext" ? [EXT] : it.src;
        /* one line on the phone's print, two on the desktop's: the short time and the short name; the full name rides in the title */
        const inner = `${time ? `<span class="cal-mi-t"${tag(it.posted.src || src)}>${esc(compactTime(time))}</span>` : ""}<span class="cal-mi-n" title="${esc(it.title)}"${tag(src)}>${esc(cellName(it.title))}</span>`;
        const attrs = ` class="cal-mi" data-kind="${esc(it.kind)}" data-status="${esc(it.status || "upcoming")}"${it.why && it.why.length ? ` data-why="${esc(it.why[0].kind)}"` : ""}`;
        const item = it.route && allow(it.route) ? `<a${attrs} href="${esc(it.route)}">${inner}</a>` : `<span${attrs}>${inner}</span>`;
        return `<li${index >= MAX_CELL ? ' class="cal-print-item"' : ""}>${item}</li>`;
      };
      const monthGrid = (s) => {
        const five = noWeekends && desk();
        const head = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].slice(0, five ? 5 : 7).map((w) => `<span class="cal-m-w" data-ui>${w}</span>`).join("");
        const cells = s.days.filter((d) => !five || (d.dow !== 0 && d.dow !== 6)).map((d) => {
          const more = d.items.length - MAX_CELL;
          return `<div class="cal-m-c"${d.inMonth ? "" : " data-out"}${d.today ? " data-today" : ""}${d.past ? " data-past" : ""}>` +
            `<button class="cal-m-d" type="button" data-cal-day="${esc(d.ymd)}" aria-label="${esc(SG.time.date(d.noon))}"${tag(CLOCK)}>${esc(String(+d.ymd.slice(8)))}</button>` +
            (d.items.length ? `<ol class="cal-m-l">${d.items.map(cellItem).join("")}</ol>` : "") +
            (d.items.length ? `<span class="cal-m-dots" aria-hidden="true">${d.items.slice(0, 6).map((x) => `<i${x.why && x.why.length ? " data-why" : ""}></i>`).join("")}</span>` : "") +
            (more > 0 ? `<button class="cal-m-more" type="button" data-cal-day="${esc(d.ymd)}"${tag(d.items.slice(MAX_CELL).map((x) => (x.kind === "ext" ? EXT : x.src)))}>${more} more</button>` : "") + `</div>`;
        }).join("");
        const corrected = s.days.flatMap(day => {
          const items = day.items.filter(it => {
            if (it.kind !== "hearing") return false;
            return SG.db.editorialRows(hearingTarget(it)).length;
          });
          return items.length ? [group({ ...day, items }, s)] : [];
        });
        const mBar = `<div class="cal-m-bar"><span class="cal-wkend">${ui.switch({ label: "Hide weekends", on: noWeekends, manual: true, attrs: "data-cal-weekends" })}</span></div>`;
        return mBar + `<div class="cal-month${five ? " cal-month--five" : ""}" role="group" aria-label="Month">${head}${cells}</div>` +
          (corrected.length ? `<div class="cal-list">${corrected.join("")}</div>` : "");
      };
      /* ---------- header ---------- */
      const rangeText = (s) => {
        if (view === "day") return SG.time.date(s.days[0].noon);
        if (view === "month") { const mid = s.days.find((d) => d.inMonth) || s.days[0]; return fMonth.format(new Date(mid.noon)); }
        const a = s.days[0], b = s.days[s.days.length - 1];
        const fa = fShort.format(new Date(a.noon)), fb = fShort.format(new Date(b.noon));
        return a.ymd.slice(0, 7) === b.ymd.slice(0, 7) ? `${fa} to ${fb.replace(/^[A-Za-z]+ /, "")}` : `${fa} to ${fb}`;
      };
      const unit = () => (view === "day" ? "day" : view === "month" ? "month" : "week");
      const isNow = (s) => (view === "day" ? s.days[0].today : view === "month" ? s.today.slice(0, 7) === (anchor || s.today).slice(0, 7) : s.days.some((d) => d.today) || H.mondayOf(anchor || s.today) === H.mondayOf(s.today));
      /* the one sticky bar (B): Previous, Next, Today and the range, then Day, Week or Month and two menus, Mine or All
         and the chamber, each kept on its own so Mine and House stand together */
      const SHOW = [{ value: "all", label: "All meetings" }, { value: "mine", label: "Tracked" }];
      const CHAMBER = [{ value: "all", label: "All chambers" }, { value: "H", label: "House" }, { value: "S", label: "Senate" }, { value: "other", label: "Joint and local" }];
      /* the meetings in view under a scope and a chamber (the chamber menu's spoken counts) */
      const inView = (s, sc, ch) => s.days.reduce((t, x) => t + (sc === "mine" ? x.raw.filter((it) => it.why.length) : x.raw).filter((it) => it.kind !== "ext" && (ch === "all" || whoOf(it) === ch)).length, 0);
      /* the shared styled select (.bl-sel): its own chevron, no OS arrow */
      const menu = (k, name, opts, cls) => `<span class="bl-sel cal-sel${cls ? ` ${cls}` : ""}"><select data-cal-show="${k}" aria-label="${esc(name)}" data-ui>${opts}</select>${ui.icon("chev", "bl-sel-i")}</span>`;
      const mqPhone = typeof matchMedia === "function" ? matchMedia("(max-width: 719px)") : { matches: false, addEventListener() {}, removeEventListener() {} };
      const isPhone = () => !!mqPhone.matches;
      const mobFilterCount = () => (trackedOnly ? 1 : 0) + (scope === "mine" ? 1 : 0) + (who !== "all" ? 1 : 0);
      const header = (s) => {
        const phone = isPhone();
        const viewSeg = `<span class="cal-view">${ui.seg(VIEW, view, { name: "cal-view", aria: "Show a day, week or month", attrs: "data-cal-view" })}</span>`;
        const bar = `<nav class="cal-bar" aria-label="Calendar range" data-ui>` +
          `<span class="cal-bar-nav">` +
          ui.button(`Previous ${unit()}`, { kind: "secondary", size: "s", icon: "back", iconOnly: true, attrs: 'data-cal-go="-1"' }) +
          ui.button(`Next ${unit()}`, { kind: "secondary", size: "s", icon: "chev-r", iconOnly: true, attrs: 'data-cal-go="1"' }) +
          ui.button("Today", { kind: "secondary", size: "s", attrs: `data-cal-go="0"${isNow(s) ? ' aria-current="date"' : ""}` }) +
          `</span>` +
          `<span class="cal-range"${tag(CLOCK)}>${esc(rangeText(s))}</span>` +
          (phone ? "" : viewSeg +
            '<span class="cal-filters">' + menu("scope", "Whose meetings", SHOW.map((o) => `<option value="${o.value}"${scope === o.value ? " selected" : ""}>${esc(o.label)}</option>`).join("")) +
            menu("who", "Which chamber", CHAMBER.map((o) => {
              const n = inView(s, scope, o.value);
              return `<option value="${o.value}"${who === o.value ? " selected" : ""} aria-label="${esc(`${o.label}: ${n} in view`)}">${esc(o.label)}</option>`;
            }).join("")) + "</span>" +
            menu("both", "Which meetings", SHOW.map((g) => `<optgroup label="${esc(g.label)}">${CHAMBER.map((o) => {
              const v = `${g.value}|${o.value}`, n = inView(s, g.value, o.value);
              const label = g.value === "all" ? (o.value === "all" ? "All meetings" : o.label) : o.value === "all" ? "Tracked" : `Tracked, ${o.value === "other" ? "joint and local" : o.label}`;
              return `<option value="${esc(v)}"${scope === g.value && who === o.value ? " selected" : ""} aria-label="${esc(`${label}: ${n} in view`)}">${esc(label)}</option>`;
            }).join("")}</optgroup>`).join(""), "cal-sel--both")) +
          `</nav>`;
        return phone ? bar + `<div class="cal-mob-view" data-ui>${viewSeg}</div>` : bar;
      };

      /* ---------- B's rows: one row a meeting, opening to its facts and its way in ---------- */
      let conflictFocus = "";
      const conflictsFor = (items) => {
        const hearings = items.filter(it => it.kind === "hearing" && it.where && it.posted?.at);
        const groups = [];
        for (const first of hearings) {
          const at = SG.time.ms(first.posted.at);
          const members = hearings.filter(it => {
            const delta = SG.time.ms(it.posted.at) - at;
            return delta >= 0 && delta <= 3600000;
          });
          const rooms = new Set(members.map(it => it.where));
          if (new Set(members.filter(it => it.why.length).map(it => it.where)).size < 2 || groups.some(g => members.every(it => g.members.includes(it)))) continue;
          groups.push({ first, members, rooms });
        }
        return groups;
      };
      const open = new Set();
      const parentOf = (t) => { const m = String(t || "").match(/^(ALC|Legislative Council|Legislative Joint Auditing),\s+(.+)$/); return m ? { parent: m[1] === "ALC" ? "Legislative Council" : m[1], name: m[2] } : null; };
      const shortName = (t) => { const m = parentOf(t); return m ? m.name : t; };
      const chamberName = (it) => (it.kind === "ext" ? "" : whoOf(it) === "H" ? "House" : whoOf(it) === "S" ? "Senate" : it.kind === "local" ? "Local" : "Joint");
      const editorial = SG.lane.bill.editorial;
      const hearingTargets = new Map(), readDays = new Set();
      const hearingTarget = it => {
        if (!hearingTargets.has(it.ref)) hearingTargets.set(it.ref, SG.db.editorialTarget(it.ref, it));
        const target = hearingTargets.get(it.ref);
        target.status = it.status;
        return target;
      };
      const readDay = day => {
        if (readDays.has(day.ymd)) return;
        const targets = day.raw.filter(it => it.kind === "hearing").map(hearingTarget).filter(t => t.id);
        if (!targets.length) return;
        readDays.add(day.ymd);
        SG.db.readEditorial("/hearings?on_date=" + day.ymd + "&jurisdiction=AR&limit=200", targets).then(changed => {
          if (changed && current()) paint(build());
        });
      };
      const rowHtml = (it, s, overlaps = [], dayYmd = "") => {
        const p = it.posted || {};
        const ext = it.kind === "ext";
        const done = it.status === "done", live = it.status === "live";
        const src = ext ? [EXT] : it.src;
        const met = it.kind === "hearing" && !done && !live ? "" : it.kind === "hearing" ? SG.say("met", it.ref, { short: true }) : "";
        const wl = cleanWhenLabel(it);
        const when = wl.subtle ? `<span class="cal-r-np"${tag(p.src || src)}>${esc(wl.text)}</span>` : `<b${tag(p.src || src)}>${esc(wl.text)}</b>`;
        const subBits = [it.sub ? `<span${tag(src)}>${esc(it.sub)}</span>` : "", it.where ? `<span${tag(src)}>${esc(it.where)}</span>` : "", ext && it.ends ? `<span${tag(EXT)}>Until ${esc(it.ends)}</span>` : ""].filter(Boolean);
        /* "ALC, Review" reads "Review" over "Legislative Council · Room A, MAC" (B): the parent body moves to the sub line */
        const pm = ext ? null : parentOf(it.title);
        const name = pm ? pm.name : it.title;
        if (pm) subBits.unshift(`<span${tag(src)}>${esc(pm.parent)}</span>`);
        const reasons = (it.why || []).filter((r) => !r.count);
        /* plain meta on the sub line, no pills on content (DIRECTION.md): the chamber unless the room already names it,
           and On video once a hearing has its recording */
        const ch = chamberName(it);
        if (ch && !`${it.where || ""} ${name}`.toLowerCase().includes(ch.toLowerCase())) subBits.push(`<span data-ui>${esc(ch)}</span>`);
        if (done && it.kind === "hearing" && it.win) subBits.push(`<span${tag(it.src)}>On video</span>`);
        const tags = [
          overlaps.length ? `<span${tag(it.src, overlaps.map(x => x.src))}>Overlaps ${esc([...new Set(overlaps.map(x => x.where))].join(", "))}</span>` : "",
          live ? `<span class="cal-r-live">${ui.dot()}On now</span>` : "",
          ...reasons.map((r) => `<span class="cal-r-why"${tag(r.src)}>${r.kind === "bill" ? `<i class="tk" role="img" aria-label="Tracked"></i>` : ""}${esc(r.text)}</span>`),
        ].filter(Boolean).join("");
        const c = (it.why || []).find((r) => r.count);
        const extra = ext ? "" : extraFor(it, s.next);
        const facts = [
          live && met ? `<dt data-ui>Met</dt><dd>${met}</dd>` : "",
          it.where ? `<dt data-ui>Room</dt><dd${tag(src)}>${esc(it.where)}</dd>` : "",
          p.full ? `<dt data-ui>Posted</dt><dd${tag(p.src)}>${esc(p.full)}</dd>` : "",
          it.long && it.long !== it.title ? `<dt data-ui>Full name</dt><dd${tag(src)}>${esc(it.long)}</dd>` : "",
        ].filter(Boolean).join("");
        const votes = (it.votes || []).map((e) => linkOr(e.route || "#/today", ` class="cal-r-vote"${tag(e.src)}`, esc(e.title))).join("");
        const icsData = `data-cal-ics="${esc(it.ref)}" data-cal-ics-day="${esc(dayYmd)}"`;
        const acts = [
          c ? `<button class="cal-n" type="button" data-cal-bills="${esc(c.count.ref)}" aria-haspopup="dialog" aria-label="${esc(`${c.text}: show them`)}"${tag(c.src)}><i class="tk" aria-hidden="true"></i><span>${esc(c.text)}</span>${ui.icon("chev-r", "cal-n-i")}</button>` : "",
          !ext ? ui.button("Add to calendar", { kind: "quiet", size: "s", icon: "calendar", attrs: icsData }) : "",
          it.route && !ext && allow(it.route) && (!live || can("watch")) ? ui.button(live ? "Watch" : done && it.kind === "hearing" ? "Open hearing" : "Open the meeting", { kind: live ? "spruce" : done ? "primary" : "secondary", size: "s", href: it.route }) : "",
        ].filter(Boolean).join("");
        /* W106J: a meeting with exhibits posted carries one compact mark (the file icon and the count) that opens the
           meeting on its exhibits */
        const exN = it.kind === "hearing" && it.hid && SG.exhibits ? (db(() => SG.exhibits.of(SG.db.hearing(it.hid), SG.exhibits.live ? SG.exhibits.live("hearing", it.hid) : null), []) || []).length : 0;
        const exHref = exN ? `#/hearing/${encodeURIComponent(it.hid)}?tab=exhibits` : "";
        const exMark = exN && allow(exHref) ? `<a class="cal-r-ex" href="${esc(exHref)}" aria-label="${esc(`${exN} ${exN === 1 ? "exhibit" : "exhibits"} for ${name}`)}"${tag(it.src)}>${ui.icon("doc")}<span>${exN}<span class="cal-r-exw"> ${exN === 1 ? "exhibit" : "exhibits"}</span></span></a>` : "";
        const quickIcs = !ext ? `<button class="cal-r-ics" type="button" ${icsData} title="Add to calendar" aria-label="${esc(`Add ${name} to calendar`)}" data-ui>${ui.icon("calendar")}</button>` : "";
        const CV = SG.lane && SG.lane.coverage;
        const liveWatchOn = !!(CV && typeof CV.liveAlertsOn === "function" && CV.liveAlertsOn());
        const hasTrackedHit = !!(c || reasons.some((r) => r.kind === "bill"));
        const watchMark = it.kind === "hearing" && (it.status === "upcoming" || it.status === "live") && hasTrackedHit
          ? `<span class="cv-row-watch" data-cv-row-watch${liveWatchOn ? "" : " hidden"} title="Live alerts active" data-ui><span class="cv-row-watch-dot" aria-hidden="true"></span><span class="cv-row-watch-t">Watching</span></span>`
          : "";
        const coverPill = CV && it.kind === "hearing" && (it.status === "upcoming" || it.status === "live")
          ? CV.pillHtml({ hearing_key: it.hid || it.ref, committee_name: it.title || name, meeting_date: dayYmd || it.date })
          : "";
        const isOpen = open.has(it.ref);
        const id = `cal-x-${String(it.ref).replace(/[^a-zA-Z0-9_-]/g, "")}`;
        return `<div class="cal-r" data-status="${esc(it.status || "upcoming")}" data-kind="${esc(it.kind)}"${reasons.length ? ` data-why="${esc(reasons[0].kind)}"` : ""}${isOpen ? " data-open" : ""} data-ref="${esc(it.ref)}" data-item>` +
          `<div class="cal-r-head"><button class="cal-r-b" type="button" data-cal-row="${esc(it.ref)}" aria-expanded="${isOpen}" aria-controls="${esc(id)}">` +
          `<span class="cal-r-t">${when}${done && met ? `<span>${met}</span>` : ""}</span>` +
          `<span class="cal-r-n"><b${tag(src)}>${esc(name)}</b>${subBits.length ? `<span>${subBits.join(" · ")}</span>` : ""}${extra ? `<span class="cal-r-up">${extra}</span>` : ""}</span>` +
          `<span class="cal-r-tags">${tags}${c ? `<span class="cal-r-why"${tag(c.src)}><i class="tk" role="img" aria-label="Tracked"></i>${esc(c.text)}</span>` : ""}${watchMark}</span>` +
          `${ui.icon("chev", "cal-r-chev")}</button>${coverPill}${exMark}${quickIcs}</div>` +
          (it.kind === "hearing" ? editorial.block(hearingTarget(it)) : "") +
          `<div class="cal-r-x" id="${esc(id)}"${isOpen ? "" : " hidden"}>` +
          (facts ? `<dl class="cal-r-facts">${facts}</dl>` : "") + (votes ? `<div class="cal-r-votes">${votes}</div>` : "") +
          (acts ? `<div class="cal-r-acts">${acts}</div>` : "") + `</div></div>`;
      };
      const nowRow = (s) => `<div class="cal-now" role="separator" aria-label="Now"><span${tag(CLOCK)}>${esc(SG.time.clock(s.n))}</span></div>`;
      const group = (d, s) => {
        const head = `<h2>${d.today ? `<span class="cal-g-tk" data-ui>Today</span>` : ""}<span${tag(CLOCK)}>${esc(SG.time.date(d.noon))}</span></h2>`;
        if (!d.items.length) {
          return `<section class="cal-g cal-g--empty" data-cal-group="${esc(d.ymd)}"${d.today ? " data-today" : ""}><div class="cal-g-h">${head}</div>${none(d, "cal-g-none")}${d.today ? `<div class="cal-rows">${nowRow(s)}</div>` : ""}</section>`;
        }
        const groups = conflictsFor(d.items);
        const active = groups.find(g => g.first.ref === conflictFocus);
        const items = active ? active.members : d.items;
        const n = items.filter(it => it.kind !== "ext").length;
        const renderRow = it => rowHtml(it, s, (active ? [active] : groups)
          .filter(g => g.members.includes(it)).flatMap(g => g.members.filter(x => x.where !== it.where)), d.ymd);
        const strip = (active ? [active] : groups).map(g =>
          `<button class="cal-conflict" type="button" data-cal-conflict="${esc(g.first.ref)}" aria-pressed="${!!active}"${tag(g.members.map(it => [it.src, it.posted.src]))}>${active ? "Show all" : `Conflict · ${esc(g.first.posted.label)} (${g.rooms.size} rooms)`}</button>`).join("");
        let rows = "";
        if (d.today) {
          /* what has met, then the day's meetings with no posted time in a quiet band, then the now line and what is ahead */
          const untimed = (x) => x.status === "upcoming" && (!x.posted || x.posted.unknown || !x.posted.at);
          const before = items.filter((x) => x.status !== "upcoming"), loose = items.filter(untimed), after = items.filter((x) => x.status === "upcoming" && !untimed(x));
          rows = before.map(renderRow).join("") + loose.map(renderRow).join("") + nowRow(s) + after.map(renderRow).join("");
        } else rows = items.map(renderRow).join("");
        return `<section class="cal-g" data-cal-group="${esc(d.ymd)}"${d.today ? " data-today" : ""}><div class="cal-g-h">${head}<span${tag(d.items.map((x) => x.src))}>${n ? esc(n === 1 ? "1 meeting" : `${n} meetings`) : ""}</span></div>${strip}<div class="cal-rows">${rows}</div></section>`;
      };

      /* ---------- the rail: Next, what is yours ahead, and calendar sync ---------- */
      const inFmt = (ms) => { const m = Math.max(0, Math.round(ms / 60e3)); const h = Math.floor(m / 60); return h >= 48 ? `${Math.round(h / 24)} days` : h ? `${h} hr${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`; };
      const railDays = (s) => {
        if (view !== "day") return s.days;
        const wk = H.week({ anchor: anchor || s.today, weekend: true });
        return wk.map((d) => {
          const base = dayItems(d).map((it) => ({ ...it, why: reasonsOf(it, s.cx) }));
          const scoped = scope === "mine" ? base.filter((it) => it.why.length) : base;
          const items = who === "all" ? scoped : scoped.filter((it) => whoOf(it) === who);
          return { ...d, raw: base, items };
        });
      };
      const rail = (s) => {
        const srcDays = railDays(s);
        const ahead = srcDays.flatMap((d) => d.items.filter((x) => x.kind !== "ext" && x.status === "upcoming").map((x) => ({ ...x, d })));
        const nx = ahead.find((x) => x.posted && x.posted.at && SG.time.ms(x.posted.at) > s.n) || null;
        const nxWhen = nx ? cleanWhenLabel(nx) : null;
        const next = nx ? `<div class="cal-rl-now"><span class="cal-rl-k" data-ui>Next · in ${esc(inFmt(SG.time.ms(nx.posted.at) - s.n))}</span>` +
          `${nx.route && allow(nx.route) ? `<a class="cal-rl-t" href="${esc(nx.route)}"${tag(nx.src)}>${esc(shortName(nx.title))}</a>` : `<span class="cal-rl-t"${tag(nx.src)}>${esc(shortName(nx.title))}</span>`}` +
          `<span class="cal-rl-s"${tag(nx.posted.src, nx.src)}>${esc([(parentOf(nx.title) || {}).parent, [SG.time.date(nx.d.noon), nxWhen && !nxWhen.subtle ? nxWhen.text : ""].filter(Boolean).join(", "), nx.where].filter(Boolean).join(" · "))}</span></div>` : "";
        const seenRefs = new Set(nx ? [nx.ref] : []);
        const mine = srcDays.flatMap((d) => d.raw.filter((x) => x.kind !== "ext" && x.status === "upcoming" && (x.why || []).length).map((x) => ({ ...x, d })))
          .filter((x) => { if (seenRefs.has(x.ref)) return false; seenRefs.add(x.ref); return true; })
          .slice(0, 5);
        /* The shell mounts this list outside the page's mark scope. */
        const firstDemo = mine.find((x) => demoReason(x.why[0]));
        const list = mine.length ? `<ul class="cal-rl-l"${firstDemo ? " data-mark-scope" : ""}>${mine.map((x) => {
          const xw = cleanWhenLabel(x);
          return `<li><button type="button" data-cal-day="${esc(x.d.ymd)}"><span><b${tag(x.src)}>${esc(shortName(x.title))}</b><span${tag(x.why[0].src)}>${esc(x.why[0].text)}</span>${x === firstDemo ? ` ${ui.flag("demo", { inline: true })}` : ""}</span>` +
            `<time${tag(CLOCK, x.posted.src)}>${esc(SG.time.date(x.d.noon).replace(/^([A-Za-z]+), /, "$1, "))}${xw.subtle ? "" : `<br>${esc(xw.text)}`}</time></button></li>`;
        }).join("")}</ul>` : "";
        /* calendar sync lives in the page header's one button, never twice */
        return next || list ? `<div class="cal-rl-card">${next}${list}</div>` : "";
      };
      /* the header's one sync control, with its state once any sync link is on: "Calendar sync · On" */
      const syncOn = (s) => !!(s.signed && ((extState.data && extState.data.connected) || SG.store.get("calendar_feed_url", "") || SG.store.get("calendar_push_on", false)));
      /* the kicker (B): a count only, the meetings posted in view with the scope and chamber applied (a month counts its own days) */
      const kicker = (s, focusedItems) => {
        const its = focusedItems || s.days.filter((d) => view !== "month" || d.inMonth).flatMap((d) => d.items.filter((x) => x.kind !== "ext"));
        return `<span class="pg-kick-n"${tag(CLOCK, its.map((x) => x.src))}>${esc(its.length === 1 ? "1 meeting" : `${its.length} meetings`)}</span>`;
      };
      /* the header's facts: what you track in view, and the Demo note on the counts */
      const facts = (s) => [
        s.roll ? `<button class="cal-n cal-roll" type="button" data-cal-roll aria-haspopup="dialog" aria-label="${esc(`${s.roll.lead}: show them`)}"${tag(s.roll.src)}><span>${esc(s.roll.lead)}</span>${ui.icon("chev-r", "cal-n-i")}</button>` : "",
        s.demo ? ui.flag("demo", { inline: true }) : "",
      ];
      /* quiet one-line sync prompt after the user adds single events a couple of times */
      const syncNudge = (s) => {
        const adds = Number(SG.store.get(ICS_ADDS_KEY, 0)) || 0;
        if (adds < 2 || syncOn(s) || SG.store.get(NUDGE_DISMISS_KEY, false) === true) return "";
        return `<div class="cal-nudge" data-cal-nudge data-ui>` +
          `<span class="cal-nudge-t">Sync your whole StateGov calendar automatically.</span>` +
          `<span class="cal-nudge-a">${ui.button("Calendar sync", { kind: "secondary", size: "s", icon: "calendar", attrs: "data-cal-connect" })}` +
          `<button class="cal-nudge-x" type="button" data-cal-nudge-dismiss aria-label="Dismiss">${ui.icon("x")}</button></span></div>`;
      };
      const safeTag = (...xs) => {
        const P = SG.prov || window.__PROV__ || {};
        const l = ids(...xs).filter((i) => P[i]);
        return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui";
      };
      /* W109-C: always-visible quiet Floor calendars strip at the top of #/calendar */
      const floorStrip = (s) => {
        const phone = isPhone();
        const f = FLOOR();
        const winDays = s.days.filter((d) => view !== "month" || d.inMonth);
        const tally = (want) => {
          const postedKeys = new Set();
          const trackedKeys = new Set();
          const src = [];
          let ref = null;
          let postedN = 0;
          let demo = false;
          if (f) {
            for (const d of winDays) {
              for (const x of db(() => f.types(d.ymd), []) || []) {
                if (!want.includes(x.t)) continue;
                const r = f.src(d.ymd, x.t);
                if (!ref || x.t.length === 1) ref = r;
                postedN += x.n || 0;
                (db(() => f.keys(d.ymd, x.t), []) || []).forEach((k) => postedKeys.add(k));
                const c = db(() => f.count(r), null);
                if (c) {
                  (c.keys || []).forEach((k) => trackedKeys.add(k));
                  if (c.demo) demo = true;
                  if (c.src) src.push(...c.src);
                }
                src.push(r);
              }
            }
          }
          return { posted: postedKeys.size || postedN, tracked: trackedKeys.size, ref, src, demo };
        };
        const house = tally(["H", "HB"]);
        const senate = tally(["S", "SB"]);
        const totalPosted = house.posted + senate.posted;
        const totalTracked = house.tracked + senate.tracked;
        const chItem = (label, ch) => {
          const val = ch.posted > 0
            ? (ch.tracked > 0 ? `${ch.posted} posted · ${ch.tracked} tracked` : `${ch.posted} posted`)
            : "0";
          const inner = `<span class="cal-floor-ch-n" data-ui>${esc(label)}</span><span class="cal-floor-ch-v${ch.tracked > 0 ? " is-active" : ""}"${safeTag(ch.src.length ? ch.src : [CLOCK])}>${esc(val)}</span>`;
          return ch.ref
            ? `<button class="cal-floor-ch cal-floor-ch--btn" type="button" data-cal-bills="${esc(ch.ref)}" aria-haspopup="dialog">${inner}</button>`
            : `<span class="cal-floor-ch">${inner}</span>`;
        };
        const statusText = totalPosted === 0
          ? "No House or Senate floor calendars posted for this window"
          : totalTracked > 0
            ? `${totalTracked} tracked ${totalTracked === 1 ? "bill" : "bills"} on floor calendars in this window`
            : "Floor calendars posted. No tracked bills in this window";
        const statusSrc = totalPosted > 0 ? [...house.src, ...senate.src] : [CLOCK];
        const billsLink = allow("#/bills") ? `<a class="cal-floor-link" href="#/bills" data-ui>Bills</a>` : "";
        const trackBtn = !phone
          ? `<button class="cal-floor-tgl" type="button" data-cal-floor-tracked aria-pressed="${trackedOnly}" data-ui>${trackedOnly ? "Tracked only · On" : "Tracked only"}</button>`
          : "";
        return `<section class="cal-floor" data-cal-floor aria-label="Floor calendars">` +
          `<div class="cal-floor-main">` +
          `<div class="cal-floor-top">` +
          `<span class="cal-floor-k" data-ui>Floor calendars</span>` +
          `<span class="cal-floor-chs">${chItem("House Floor", house)}${chItem("Senate Floor", senate)}</span>` +
          `</div>` +
          `<p class="cal-floor-st"${safeTag(statusSrc)}>${esc(statusText)}</p>` +
          `</div>` +
          `<div class="cal-floor-acts">${trackBtn}${billsLink}</div>` +
          `</section>`;
      };
      /* Mine / Tracked empty state: speak directly to watch lists, tracked bills, followed committees, and House & Senate floor calendars */
      const mineEmpty = (s) => {
        const noConfig = scope === "mine" && !s.cx.m && !s.cx.fol.size && !s.cx.listed.size;
        const noMatches = (scope === "mine" || trackedOnly) && s.days.every((d) => !d.items.length);
        if (!noConfig && !noMatches) return "";
        const msg = noConfig
          ? "Add bills to watch lists, follow committees, or set your seat to see tracked bills, hearings, and House & Senate floor calendars here."
          : "No meetings in this window match your watch lists, tracked bills, followed committees, or House & Senate floor calendars.";
        const acts = [
          can("watch_lists") && allow("#/lists") ? ui.button("Watch lists", { kind: "secondary", size: "s", icon: "list", href: "#/lists" }) : "",
          allow("#/bills") ? ui.button("Browse bills", { kind: "secondary", size: "s", href: "#/bills" }) : "",
          SG.account && !s.cx.m ? ui.button("Who you are", { kind: "secondary", size: "s", icon: "person", attrs: "data-cal-member" }) : "",
          !noConfig ? ui.button("Show all meetings", { kind: "quiet", size: "s", attrs: "data-cal-show-all" }) : "",
        ].filter(Boolean).join("");
        return `<div class="cal-note" data-cal-mine-empty data-ui><p>${esc(msg)}</p><div class="cal-note-acts">${acts}</div></div>`;
      };

      /* a day's name on the week line goes to that day's group in the list below */
      let jumpT = 0;
      const onDay = (ymd) => {
        if (conflictFocus) { conflictFocus = ""; paint(build()); }
        const g = root.querySelector(`.cal-g[data-cal-group="${CSS.escape(String(ymd))}"]`);
        if (!g || !g.getClientRects().length) return;
        const calm = (ui.motion ? +ui.motion("dur-2") || 0 : 0) <= 0 || matchMedia("(prefers-reduced-motion: reduce)").matches;
        g.setAttribute("tabindex", "-1");
        g.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
        g.focus({ preventScroll: true });
        clearTimeout(jumpT);
        root.querySelectorAll(".cal-g.wl-jump").forEach((n) => n.classList.remove("wl-jump"));
        g.classList.add("wl-jump");
        jumpT = setTimeout(() => { g.classList.remove("wl-jump"); jumpT = 0; }, 900);
      };

      let lastState = null;
      let barRO = null;
      const paint = (s) => {
        last = s.key;
        s.days.forEach(readDay);
        /* a redraw keeps the day group the week line put focus on */
        const ae = document.activeElement;
        const held = ae && ae.matches && ae.matches(".cal-g[data-cal-group]") && root.contains(ae) ? ae.getAttribute("data-cal-group") : null;
        let rangeFocus = "";
        if (root.contains(ae) && ae.closest(".cal-bar")) {
          if (ae.hasAttribute("data-cal-go")) rangeFocus = `[data-cal-go="${ae.dataset.calGo}"]`;
          if (ae.hasAttribute("data-cal-view")) rangeFocus = `[data-cal-view][data-val="${ae.dataset.val}"]`;
          if (ae.hasAttribute("data-cal-show")) rangeFocus = `[data-cal-show="${ae.dataset.calShow}"]`;
        }
        let body = "";
        const cols = `repeat(${s.days.length}, minmax(0, 1fr))`;
        const focusedDay = view !== "month" && conflictFocus && s.days.find(d => d.items.some(it => it.ref === conflictFocus));
        const focused = focusedDay && conflictsFor(focusedDay.items).find(g => g.first.ref === conflictFocus);
        if (!focused) conflictFocus = "";
        if (view === "month") body = monthGrid(s);
        else body = (view === "week" ? `<div class="hearing-cal-wl" data-wl-slot hidden></div>` : "") + `<div class="cal-list">${(focused ? [focusedDay] : s.days).map((d) => group(d, s)).join("")}</div>`;
        const CV = SG.lane && SG.lane.coverage;
        const liveAlertsPill = CV && typeof CV.statusPillHtml === "function" ? CV.statusPillHtml() : "";
        const phone = isPhone();
        const fCount = mobFilterCount();
        const mobOptsBtn = phone
          ? `<button class="sg-btn sg-btn--secondary sg-btn--s cal-mob-opts" type="button" data-cal-mob-opts aria-haspopup="dialog" data-ui>` +
            `${ui.icon("settings")}<span>Filters</span>${fCount ? ` <span class="cal-mob-badge">${fCount}</span><span class="vh"> active</span>` : `<span class="vh"> and options</span>`}</button>`
          : "";
        const deskActs = phone ? "" :
          (ui.scanToggle ? ui.scanToggle(trackedOnly, s.days.filter((d) => view !== "month" || d.inMonth).reduce((t, d) => t + d.mineN, 0), "data-cal-tracked") : "") +
          ui.button("Print", { kind: "quiet", size: "s", icon: "doc", attrs: "data-cal-print" }) +
          ui.button(syncOn(s) ? "Calendar sync · On" : "Calendar sync", { kind: "secondary", size: "s", icon: "calendar", cls: "cal-connect", attrs: `data-cal-connect data-on="${syncOn(s)}"` });
        root.innerHTML = ui.page({
          title: "Calendar", kicker: kicker(s, focused?.members), wide: true, cls: "cal-pg", attrs: `data-view="${view}" data-scope="${scope}" data-sel="${esc(sel || "")}"${s.demo ? " data-mark-scope" : ""}`,
          facts: facts(s),
          actions: liveAlertsPill + mobOptsBtn + deskActs,
          body: header(s) + floorStrip(s) + syncNudge(s) + mineEmpty(s) + body,
        });
        if (ui.syncSegs) ui.syncSegs(root);
        lastState = s;
        /* Month takes the full width: the rail stands down so seven (or five) columns read whole */
        if (SG.shell && SG.shell.rail) { railNode = SG.shell.rail(view === "month" ? "" : rail(s)); if (railNode) railNode.onclick = onClick; }
        /* the sticky bar's height, for the day groups' scroll margin on the phone, kept as the bar wraps or the shell resizes */
        const bar = root.querySelector(".cal-bar"), pg = root.querySelector(".cal-pg");
        if (barRO) barRO.disconnect();
        if (bar && pg && typeof ResizeObserver === "function") {
          barRO = new ResizeObserver(() => pg.style.setProperty("--cal-bar-h", `${bar.offsetHeight}px`));
          barRO.observe(bar);
        }
        /* the week line (components/weekline.js) draws the current Monday to Friday over everything posted, so it
           stands over this week's list only, on All, with no weekend beside it */
        const slot = root.querySelector("[data-wl-slot]");
        const wlFits = view === "week" && scope === "all" && s.days.length === 5 && s.days.some((d) => d.today);
        if (WL && slot && wlFits) {
          slot.hidden = false;
          try { WL.mount(slot, { who, cols, onDay }); }
          catch (error) {
            // The day groups and header actions still work if the optional week overview fails to mount.
            WL.unmount();
            slot.hidden = true;
            console.warn("Calendar week overview unavailable", error);
          }
        } else if (WL) WL.unmount();
        if (rangeFocus) root.querySelector(rangeFocus)?.focus({ preventScroll: true });
        if (held) {
          const g = root.querySelector(`.cal-g[data-cal-group="${CSS.escape(held)}"]`);
          if (g) { g.setAttribute("tabindex", "-1"); g.focus({ preventScroll: true }); }
        }
      };

      /* ---------- connect your calendar ---------- */
      /* ret: the provider's return with an error ({ code, provider }); the dialog opens on that step with the error */
      const connect = (from, ret) => {
        const P = SG.platform;
        const asNow = SG.shell && SG.shell.isDesk && SG.shell.isDesk() ? "dialog" : "sheet";
        if (!SG.account || !P || !P.signedIn()) {
          const r = ui.sheet(`<div class="cal-cx"><p class="cal-cx-lead" data-ui>Sign in to add your meetings to Outlook or Google.</p>` +
            (SG.auth && SG.auth.available() ? ui.button("Sign in", { kind: "primary", attrs: "data-cal-signin" }) : "") + `</div>`, { title: "Calendar sync", from, as: asNow });
          if (r && r.panel) r.panel.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("[data-cal-signin]")) SG.auth.enter().catch(() => {}); });
          return;
        }
        const st = {
          feed: null,
          push: null,
          url: SG.store.get("calendar_feed_url", null),
          ext: null,
          how: ret && ret.provider === "google" ? "google" : "outlook",
          pushScope: "tracked",
          err: "",
          pushErr: "",
          extErr: "",
          busy: false,
          pushBusy: false,
          busyId: "",
          busyAct: "",
          oauthErr: "",
          opening: false,
          pasteOpen: false,
          linkOpen: false,
        };
        const webcal = (u) => String(u).replace(/^https?:\/\//i, "webcal://");
        const ERR = {
          not_https: "Use the link that starts with https.",
          blocked_address: "That link is not allowed.",
          unreachable: "That link did not answer. Check it and try again.",
          not_a_calendar: "That link is not a calendar.",
          too_large: "That calendar is too big to show here.",
        };
        /* the one-click connect: the providers by name, and the short codes the callback returns */
        const PROV = { outlook: "Outlook", google: "Google" };
        const OERR = {
          denied: "Sign-in was canceled.",
          expired: "That took too long. Try again.",
          no_calendar_access: "Allow access to your calendar to connect it.",
          not_configured: "That calendar cannot connect right now.",
          max_calendars_reached: "You can connect up to 5 calendars.",
          offline: "You are offline. Try again.",
        };
        const oerrOf = (code) => OERR[code] || "That did not connect. Try again.";
        if (ret) st.oauthErr = oerrOf(ret.code);
        /* not in the phone apps yet: their in-app browser cannot hand the sign-in back to the app's own session
           (native/App.js needs openAuthSessionAsync first), so the apps keep the paste steps */
        const oauthOn = (x, k) => !(SG.native && SG.native.available) && !!(x && Array.isArray(x.oauth) && x.oauth.includes(k));
        const pushProviders = () => {
          const src = st.push || st.ext;
          return ["outlook", "google"].filter((k) => oauthOn(src, k));
        };
        const pushConns = () => {
          const p = st.push;
          if (!p) return [];
          if (Array.isArray(p.connections)) return p.connections;
          return p.connected ? [p] : [];
        };
        const extConns = () => {
          const x = st.ext;
          if (!x || !x.connected) return [];
          if (Array.isArray(x.connections)) return x.connections;
          return x.provider ? [{ id: "", provider: x.provider, account: x.account || "", error: x.error || null }] : [];
        };
        const maxConns = () => (st.push && typeof st.push.max_connections === "number" ? st.push.max_connections : 5);
        const orderedProviders = (provs, existing) => {
          const have = new Set(existing.map((c) => c.provider));
          const missing = provs.filter((k) => !have.has(k));
          const present = provs.filter((k) => have.has(k));
          return [...missing, ...present];
        };
        const ago = (iso) => {
          if (!iso) return "";
          const ms = Date.now() - Date.parse(iso);
          if (!Number.isFinite(ms) || ms < 0) return "";
          const mins = Math.floor(ms / 60000);
          if (mins < 1) return "Synced just now";
          if (mins < 60) return `Synced ${mins}m ago`;
          const hrs = Math.floor(mins / 60);
          if (hrs < 24) return `Synced ${hrs}h ago`;
          return `Synced ${Math.floor(hrs / 24)}d ago`;
        };
        /* where to find the link, in each calendar's own menu words; the button opens that settings page in a new tab */
        const HOW = {
          outlook: {
            open: { label: "Open Outlook settings", href: "https://outlook.office.com/mail/options/calendar/SharedCalendars" },
            steps: ["Under Publish a calendar, pick your calendar and Can view all details, then Publish.", "Copy the link that ends in .ics and paste it below."],
          },
          google: {
            open: { label: "Open Google Calendar settings", href: "https://calendar.google.com/calendar/r/settings" },
            steps: ["Pick your calendar on the left, then scroll to Integrate calendar.", "Copy the Secret address in iCal format and paste it below."],
          },
        };
        /* the calendar by its maker's name, never its host name: the connected provider first, else the pasted link's host */
        const calName = (x) => {
          if (x && PROV[x.provider]) return PROV[x.provider];
          const host = (x && x.host) || "";
          return /outlook|office|live\.com|hotmail/i.test(host) ? "Outlook" : /google/i.test(host) ? "Google" : /icloud|apple/i.test(host) ? "Apple" : "";
        };
        const feedOn = () => !!(st.url || (st.feed && st.feed.active));
        const pushOn = () => !!(st.push && st.push.enabled);
        const outValue = () => {
          if (st.push == null) return "";
          const active = pushConns().filter((c) => c.enabled);
          if (active.length >= 2) return `${active.length} calendars`;
          if (active.length === 1) return PROV[active[0].provider] || "On";
          if (pushOn()) return PROV[st.push.provider] || "On";
          if (st.feed == null) return "";
          if (feedOn()) return "On";
          return "Off";
        };
        const extValue = () => {
          if (st.ext == null) return "";
          if (!st.ext.connected) return "Off";
          const list = extConns();
          if (list.length >= 2) return `${list.length} calendars`;
          return calName(st.ext) || "On";
        };

        /* the first view: two crisp rows, navigating inside one dialog so no second blurred modal stacks behind it */
        const rows = () => `<div class="cal-cx-list">` +
          ui.settingsRow({ icon: "calendar", label: "Add StateGov to your calendar", value: outValue(), valueSrc: FEED, attrs: 'data-cx-open="feed"' }) +
          ui.settingsRow({ icon: "person", label: "Show my calendar here", value: extValue(), valueSrc: EXT, attrs: 'data-cx-open="ext"' }) +
          `</div>`;
        const feedLinkHtml = () => {
          const err = st.err ? `<p class="sg-form-err" data-ui>${esc(st.err)}</p>` : "";
          if (st.url) {
            return `<div class="cal-cx-acts">` +
              ui.button("Add to Outlook", { kind: "secondary", size: "s", href: `https://outlook.office.com/calendar/0/addfromweb?url=${encodeURIComponent(st.url)}&name=${encodeURIComponent("StateGov")}`, attrs: 'target="_blank" rel="noopener"' }) +
              ui.button("Add to Google", { kind: "secondary", size: "s", href: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal(st.url))}`, attrs: 'target="_blank" rel="noopener"' }) +
              ui.button("Copy link", { kind: "secondary", size: "s", icon: "copy", attrs: "data-cx=copy" }) + `</div>` +
              err +
              `<div class="cal-cx-acts">${ui.button("Reset link", { kind: "secondary", size: "s", attrs: 'data-cx=rotate title="The old link stops working"' })}${ui.button("Disconnect link", { kind: "secondary", size: "s", attrs: "data-cx=revoke" })}</div>`;
          }
          if (st.feed && st.feed.active) {
            return err +
              `<div class="cal-cx-acts">${ui.button("Reset link", { kind: "secondary", size: "s", attrs: 'data-cx=rotate title="The old link stops working"' })}${ui.button("Disconnect link", { kind: "secondary", size: "s", attrs: "data-cx=revoke" })}</div>`;
          }
          return err +
            `<div class="cal-cx-acts">${ui.button("Make my link", { kind: pushProviders().length ? "secondary" : "primary", size: "s", attrs: "data-cx=rotate" })}</div>`;
        };
        const feedPart = () => {
          if (st.feed == null && st.push == null) return `<p class="cal-cx-quiet" data-ui>Checking your calendar.</p>`;
          const p = st.push;
          const provs = pushProviders();
          const conns = pushConns();
          const cap = maxConns();
          const hasCounts = p && typeof p.tracked_count === "number" && typeof p.all_count === "number";
          const scopeOpts = [
            { value: "tracked", label: hasCounts ? `Tracked (${p.tracked_count})` : "Tracked" },
            { value: "all", label: hasCounts ? `All meetings (${p.all_count})` : "All meetings" },
          ];
          const scopeHint = st.pushScope === "all"
            ? "Every posted legislative hearing."
            : hasCounts && p.tracked_count === 0
              ? "Watch lists, committees, and queued recaps · none upcoming yet."
              : "Watch lists, committees, and queued recaps.";
          const scopeSeg = `<div class="cal-cx-scope"><span class="sg-form-l" data-ui>Meetings to sync</span>` +
            ui.seg(scopeOpts, st.pushScope, { name: "cal-push-scope", aria: "Meetings to sync", wide: true, attrs: "data-cx-push-scope" }) +
            `<p class="cal-cx-quiet" data-ui>${esc(scopeHint)}</p></div>`;
          const perr = st.pushErr || (pane === "feed" ? st.oauthErr : "");
          const errHtml = perr ? `<p class="sg-form-err" data-ui>${esc(perr)}</p>` : "";
          const renderCal = (c) => {
            const nm = PROV[c.provider] || "Calendar";
            const cid = c.id || "";
            const idAttr = cid ? ` data-cx-id="${esc(cid)}"` : "";
            const busyThis = st.pushBusy && (st.busyId === cid || st.busyId === "all");
            const pausingThis = st.pushBusy && st.busyId === cid && st.busyAct === "push-off";
            const removingThis = st.pushBusy && st.busyId === cid && st.busyAct === "oauth-rm";
            const reauth = c.last_push_error === "reconnect" && PROV[c.provider];
            let statusLine = "";
            let warn = "";
            let acts = "";
            if (c.enabled) {
              const count = Number(c.event_count || 0);
              const metaBits = [
                "StateGov calendar",
                count === 1 ? "1 meeting" : `${count} meetings`,
                ago(c.last_pushed_at),
              ].filter(Boolean).join(" · ");
              statusLine = `<p class="cal-cx-quiet"${tag(FEED)}>${esc(metaBits)}</p>`;
              warn = reauth
                ? `<p class="cal-cx-err" data-ui>${esc(`Sign in to ${nm} again to keep syncing.`)}</p>`
                : c.last_push_error
                  ? `<p class="cal-cx-err" data-ui>Last sync failed. Try syncing now.</p>`
                  : "";
              acts = (reauth
                ? ui.button(st.opening ? "Opening" : `Reconnect`, { kind: "primary", size: "s", icon: "calendar", attrs: `data-cx=oauth-push data-cx-prov="${c.provider}"${c.can_read ? ' data-cx-upgrade="1"' : ""}` })
                : ui.button(busyThis && st.busyAct === "push-sync" ? "Syncing" : "Sync now", { kind: "secondary", size: "s", icon: "calendar", attrs: `data-cx=push-sync${idAttr}` })) +
                ui.button(pausingThis ? "Pausing" : "Pause", { kind: "quiet", size: "s", attrs: `data-cx=push-off${idAttr}` }) +
                ui.button(removingThis ? "Removing" : "Remove", { kind: "quiet", size: "s", attrs: `${cid ? `data-cx=oauth-rm${idAttr}` : "data-cx=unlink"}` });
            } else if (c.can_write) {
              statusLine = `<p class="cal-cx-quiet" data-ui>Auto-updates paused</p>`;
              acts = ui.button(busyThis && st.busyAct === "push-on" ? "Syncing" : "Resume", { kind: "primary", size: "s", icon: "calendar", attrs: `data-cx=push-on${idAttr}` }) +
                ui.button(removingThis ? "Removing" : "Remove", { kind: "quiet", size: "s", attrs: `${cid ? `data-cx=oauth-rm${idAttr}` : "data-cx=unlink"}` });
            } else {
              statusLine = `<p class="cal-cx-quiet" data-ui>Connected read-only</p>`;
              acts = (provs.includes(c.provider)
                ? ui.button(st.opening ? "Opening" : "Enable auto-updates", { kind: "primary", size: "s", icon: "calendar", attrs: `data-cx=oauth-push data-cx-prov="${c.provider}" data-cx-upgrade="1"` })
                : "") +
                ui.button(removingThis ? "Removing" : "Remove", { kind: "quiet", size: "s", attrs: `${cid ? `data-cx=oauth-rm${idAttr}` : "data-cx=unlink"}` });
            }
            return `<div class="cal-cx-cal" data-cx-cal="${esc(cid || c.provider)}">` +
              `<div class="cal-cx-cal-h">` +
              `<p class="cal-cx-cal-n"><strong${tag(FEED)}>${esc(nm)}</strong>${c.account ? `<span class="cal-cx-cal-em" data-ui>${esc(c.account)}</span>` : ""}</p>` +
              statusLine + warn +
              `</div><div class="cal-cx-cal-acts">${acts}</div></div>`;
          };
          let liveHtml = "";
          if (conns.length) {
            const addProvs = orderedProviders(provs, conns);
            const addBlock = addProvs.length && conns.length < cap
              ? `<div class="cal-cx-add"><span class="sg-form-l" data-ui>Add another calendar</span><div class="cal-cx-acts">` +
                addProvs.map((k) => ui.button(st.opening ? "Opening" : `Add ${PROV[k]}`, { kind: "secondary", size: "s", icon: "calendar", attrs: `data-cx=oauth-push data-cx-prov="${k}"` })).join("") +
                `</div></div>`
              : conns.length >= cap
                ? `<p class="cal-cx-quiet" data-ui>${esc(`${cap} calendars connected.`)}</p>`
                : "";
            liveHtml = `<div class="cal-cx-live">` +
              `<div class="cal-cx-cals">${conns.map(renderCal).join("")}</div>` +
              errHtml + scopeSeg + addBlock + `</div>`;
          } else if (provs.length) {
            liveHtml = `<div class="cal-cx-live">` +
              scopeSeg + errHtml +
              `<div class="cal-cx-acts">` +
              provs.map((k, idx) => ui.button(st.opening ? "Opening" : `Sync with ${PROV[k]}`, { kind: idx === 0 ? "primary" : "secondary", size: "s", icon: "calendar", attrs: `data-cx=oauth-push data-cx-prov="${k}"` })).join("") +
              `</div></div>`;
          }
          if (!liveHtml) return scopeSeg + feedLinkHtml();
          const showOpen = st.linkOpen || feedOn();
          return liveHtml +
            `<details class="cal-cx-more" data-cx-link-more${showOpen ? " open" : ""}><summary data-ui><span>Or subscribe with a calendar link</span>${ui.icon("chev")}</summary>` +
            `<div class="cal-cx-more-b">${feedLinkHtml()}</div></details>`;
        };
        const extPart = () => {
          const x = st.ext;
          if (x == null) return `<p class="cal-cx-quiet" data-ui>Checking.</p>`;
          const oerr = st.oauthErr ? `<p class="sg-form-err" data-ui>${esc(st.oauthErr)}</p>` : "";
          const connectBtn = (k, label, kind) => ui.button(st.opening ? "Opening" : label, { kind, size: "s", icon: "calendar", attrs: `data-cx=oauth data-cx-prov="${k}"` });
          if (x.connected) {
            const list = extConns();
            if (list.length) {
              const provs = ["outlook", "google"].filter((k) => oauthOn(x, k));
              const idSet = new Set([...list, ...pushConns()].map((c) => c.id || `${c.provider}:${c.account || ""}`));
              const totalCount = idSet.size;
              const cap = maxConns();
              const addProvs = orderedProviders(provs, list);
              const rowsHtml = list.map((c) => {
                const nm = PROV[c.provider] || calName(x) || "Calendar";
                const again = c.error === "reconnect" && PROV[c.provider] ? c.provider : "";
                const alsoPush = !!(c.id && pushConns().some((p) => p.id === c.id && p.enabled));
                const removingThis = st.pushBusy && st.busyId === (c.id || "") && st.busyAct === "oauth-rm";
                const warn = again
                  ? `<p class="cal-cx-err" data-ui>${esc(`Sign in to ${PROV[again]} again to keep showing it.`)}</p>`
                  : c.error
                    ? `<p class="cal-cx-err" data-ui>It did not answer last time.</p>`
                    : `<p class="cal-cx-quiet" data-ui>${alsoPush ? "Showing events here · Syncing StateGov" : "Showing events here"}</p>`;
                const rmAttr = c.id ? `data-cx=oauth-rm data-cx-id="${esc(c.id)}"` : "data-cx=unlink";
                return `<div class="cal-cx-cal" data-cx-ext-cal="${esc(c.id || c.provider)}">` +
                  `<div class="cal-cx-cal-h">` +
                  `<p class="cal-cx-cal-n"><strong${tag(EXT)}>${esc(nm)}</strong>${c.account ? `<span class="cal-cx-cal-em" data-ui>${esc(c.account)}</span>` : ""}</p>` +
                  warn + `</div><div class="cal-cx-cal-acts">` +
                  (again && oauthOn(x, again) ? connectBtn(again, "Reconnect", "primary") : "") +
                  ui.button(removingThis ? "Removing" : "Remove", { kind: again ? "quiet" : "secondary", size: "s", attrs: rmAttr }) +
                  `</div></div>`;
              }).join("");
              const addBlock = addProvs.length && totalCount < cap
                ? `<div class="cal-cx-add"><span class="sg-form-l" data-ui>Add another calendar</span><div class="cal-cx-acts">` +
                  addProvs.map((k) => connectBtn(k, `Add ${PROV[k]}`, "secondary")).join("") +
                  `</div></div>`
                : "";
              return `<div class="cal-cx-cals">${rowsHtml}</div>${oerr}${addBlock}`;
            }
            const nm = calName(x);
            return `<p class="cal-cx-on"><span data-ui>Showing your </span><span${tag(EXT)}>${esc(nm ? `${nm} calendar` : "calendar")}</span><span data-ui> here.</span></p>` +
              (x.error ? `<p class="cal-cx-err" data-ui>It did not answer last time.</p>` : "") +
              oerr +
              `<div class="cal-cx-acts">${ui.button("Disconnect", { kind: "secondary", size: "s", attrs: "data-cx=unlink-link" })}</div>`;
          }
          const seg = ui.seg([{ value: "outlook", label: "Outlook" }, { value: "google", label: "Google" }], st.how, { name: "cal-how", aria: "Where your calendar lives", wide: true, attrs: "data-cx-how" });
          const how = ui.button(HOW[st.how].open.label, { kind: "secondary", size: "s", icon: "settings", href: HOW[st.how].open.href, attrs: 'target="_blank" rel="noopener" data-cx-settings' }) +
            `<ol class="cal-cx-steps">${HOW[st.how].steps.map((t) => `<li data-ui>${esc(t)}</li>`).join("")}</ol>`;
          const form = `<form class="sg-form cal-cx-form" data-cx-form>` +
            `<label class="sg-form-l" for="cal-cx-url" data-ui>Calendar link</label>` +
            `<input class="sg-input" id="cal-cx-url" name="url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://" required>` +
            (st.extErr ? `<p class="sg-form-err" data-ui>${esc(st.extErr)}</p>` : "") +
            ui.button(st.busy ? "Checking" : "Show it here", { kind: st.how && oauthOn(x, st.how) ? "secondary" : "primary", size: "s", type: "submit" }) + `</form>`;
          /* no one-click connect for this calendar: the paste steps, as they were */
          if (!oauthOn(x, st.how)) return `<div class="cal-cx-how">${seg}${how}</div>${oerr}${form}`;
          return `<div class="cal-cx-how">${seg}${connectBtn(st.how, `Connect ${PROV[st.how]}`, "primary")}</div>${oerr}` +
            `<details class="cal-cx-more" data-cx-more${st.pasteOpen ? " open" : ""}><summary data-ui><span>Or paste a calendar link</span>${ui.icon("chev")}</summary>` +
            `<div class="cal-cx-more-b">${how}${form}</div></details>`;
        };
        const PART = { feed: feedPart, ext: extPart };
        const TITLE = { main: "Calendar sync", feed: "Add StateGov to your calendar", ext: "Show my calendar here" };
        let pane = ret ? (ret.push ? "feed" : "ext") : "main";

        const rec = ui.sheet(`<div class="cal-cx" data-cx-main></div>`, { title: TITLE[pane], from, as: asNow });
        const main = rec && rec.panel && rec.panel.querySelector("[data-cx-main]");
        if (!main) return;
        const headTitle = rec.panel.querySelector(".sg-sheet-t");
        const draw = () => {
          if (!main.isConnected) return;
          if (headTitle) headTitle.textContent = TITLE[pane] || TITLE.main;
          if (pane === "main") { main.innerHTML = rows(); return; }
          const back = `<button class="cal-cx-back" type="button" data-cx-back data-ui>${ui.icon("back")}<span>Calendar sync</span></button>`;
          main.innerHTML = back + `<div class="cal-cx-pane" data-cx-step="${pane}">${PART[pane]()}</div>`;
          if (ui.syncSegs) ui.syncSegs(main);
        };
        draw();
        const reread = () => { extState.key = ""; if (current()) paint(build()); };
        const t = SG.time.ymd(SG.clock.now());
        const refreshStatus = async () => {
          const [pr, er] = await Promise.all([
            P.get("/me/calendar/push"),
            P.get(`/me/calendar/external?from=${t}&to=${t}`),
          ]);
          const prevOn = !!SG.store.get("calendar_push_on", false);
          if (pr.ok && pr.body) {
            st.push = pr.body;
            SG.store.set("calendar_push_on", !!st.push.enabled);
            if (st.push.scope) st.pushScope = st.push.scope === "all" ? "all" : "tracked";
          } else if (st.push == null) {
            st.push = { connected: false, enabled: false, connections: [], oauth: [] };
          }
          if (er.ok && er.body) st.ext = er.body;
          else if (st.ext == null) st.ext = { connected: false };
          draw();
          if (prevOn !== !!SG.store.get("calendar_push_on", false)) reread();
        };
        P.get("/me/calendar/feed").then((r) => {
          st.feed = r.ok && r.body ? r.body : { active: false };
          if (st.feed.active && st.feed.scope && !(st.push && st.push.connected)) st.pushScope = st.feed.scope === "all" ? "all" : "tracked";
          if (!st.feed.active && st.url) { st.url = null; SG.store.set("calendar_feed_url", null); reread(); }
          draw();
        });
        refreshStatus();

        main.addEventListener("submit", async (e) => {
          const f = e.target.closest && e.target.closest("[data-cx-form]");
          if (!f || st.busy) return;
          e.preventDefault();
          const url = String(new FormData(f).get("url") || "").trim();
          if (!url) return;
          st.busy = true; st.extErr = ""; draw();
          const res = await P.put("/me/calendar/external", { url });
          st.busy = false;
          if (res.ok) { st.ext = { connected: true, host: (res.body || {}).host || "", error: null }; draw(); reread(); ui.toast("Your calendar shows here now", { icon: "check", from }); }
          else { st.extErr = ERR[res.code] || (res.code === "offline" ? "You are offline. Try again." : "That did not work. Try again."); draw(); }
        });
        /* the paste and link disclosures keep their state across redraws */
        main.addEventListener("toggle", (e) => {
          if (e.target.matches && e.target.matches("[data-cx-more]")) st.pasteOpen = e.target.open;
          if (e.target.matches && e.target.matches("[data-cx-link-more]")) st.linkOpen = e.target.open;
        }, true);
        main.addEventListener("click", async (e) => {
          const openBtn = e.target.closest && e.target.closest("[data-cx-open]");
          if (openBtn && main.contains(openBtn)) {
            e.preventDefault();
            st.oauthErr = ""; st.pushErr = "";
            pane = openBtn.getAttribute("data-cx-open") === "ext" ? "ext" : "feed";
            draw();
            return;
          }
          const backBtn = e.target.closest && e.target.closest("[data-cx-back]");
          if (backBtn && main.contains(backBtn)) {
            e.preventDefault();
            st.oauthErr = ""; st.pushErr = "";
            pane = "main";
            draw();
            return;
          }
          const hw = e.target.closest && e.target.closest("[data-cx-how]");
          if (hw) { e.preventDefault(); st.how = hw.getAttribute("data-val") === "google" ? "google" : "outlook"; st.oauthErr = ""; draw(); return; }
          const ps = e.target.closest && e.target.closest("[data-cx-push-scope]");
          if (ps) {
            e.preventDefault();
            if (st.pushBusy) return;
            const nextScope = ps.getAttribute("data-val") === "all" ? "all" : "tracked";
            if (nextScope === st.pushScope) return;
            const prevScope = st.pushScope;
            st.pushScope = nextScope;
            st.pushErr = "";
            if (st.push && st.push.connected && pushConns().some((c) => c.can_write)) {
              st.pushBusy = true; st.busyId = "all"; st.busyAct = "scope"; draw();
              const res = await P.put("/me/calendar/push", { scope: nextScope });
              st.pushBusy = false; st.busyId = ""; st.busyAct = "";
              if (res.ok && res.body) {
                st.push = res.body;
                if (st.push.scope) st.pushScope = st.push.scope === "all" ? "all" : "tracked";
                ui.toast("Calendar scope updated", { icon: "check", from });
              } else {
                st.pushScope = prevScope;
                st.pushErr = "Could not update scope. Try again.";
              }
            }
            draw();
            return;
          }
          const b = e.target.closest && e.target.closest("[data-cx]");
          if (!b || !main.contains(b)) return;
          const a = b.getAttribute("data-cx");
          const cid = b.getAttribute("data-cx-id") || "";
          e.preventDefault();
          if (a === "oauth" || a === "oauth-push") {
            const k = b.getAttribute("data-cx-prov");
            if (st.opening || !PROV[k]) return;
            st.opening = true; st.oauthErr = ""; st.pushErr = ""; draw();
            const upgrade = b.getAttribute("data-cx-upgrade") === "1";
            const hasWriteForProv = pushConns().some((c) => c.provider === k && c.can_write);
            const payload = a === "oauth-push"
              ? { mode: k === "google" && !upgrade ? "push" : "both", scope: st.pushScope }
              : hasWriteForProv
                ? { mode: "both", scope: st.pushScope }
                : {};
            const res = await P.post(`/me/calendar/oauth/${k}/start`, payload);
            const url = res.ok && res.body && typeof res.body.url === "string" ? res.body.url : "";
            const flow = res.ok && res.body && typeof res.body.flow === "string" ? res.body.flow : "";
            if (!url || !flow) {
              st.opening = false;
              const msg = (res.code && OERR[res.code]) || "That did not open. Try again.";
              if (a === "oauth-push") st.pushErr = msg; else st.oauthErr = msg;
              draw();
              return;
            }
            flowKeep(flow);
            location.assign(url);
            return;
          }
          if (a === "push-sync") {
            if (st.pushBusy) return;
            st.pushBusy = true; st.busyId = cid || "all"; st.busyAct = "push-sync"; st.pushErr = ""; draw();
            const res = await P.post("/me/calendar/push/sync", cid ? { connection_id: cid } : {});
            st.pushBusy = false; st.busyId = ""; st.busyAct = "";
            if (res.ok && res.body) {
              st.push = res.body;
              const sres = res.body.sync || {};
              ui.toast(sres.synced ? "Calendar is up to date" : "Sync did not finish. Try again.", { icon: sres.synced ? "check" : "info", from });
            } else {
              st.pushErr = res.code === "offline" ? "You are offline. Try again." : "Sync did not finish. Try again.";
            }
            draw();
            return;
          }
          if (a === "push-on" || a === "push-off") {
            if (st.pushBusy) return;
            st.pushBusy = true; st.busyId = cid || "all"; st.busyAct = a; st.pushErr = ""; draw();
            const want = a === "push-on";
            const body = { enabled: want, scope: st.pushScope };
            if (cid) body.connection_id = cid;
            const res = await P.put("/me/calendar/push", body);
            st.pushBusy = false; st.busyId = ""; st.busyAct = "";
            if (res.ok && res.body) {
              st.push = res.body;
              SG.store.set("calendar_push_on", !!st.push.enabled);
              ui.toast(want ? "Auto-updates resumed" : "Auto-updates paused", { icon: "check", from });
              reread();
            } else {
              st.pushErr = "Could not update sync. Try again.";
            }
            draw();
            return;
          }
          if (a === "oauth-rm" && cid) {
            if (st.pushBusy) return;
            st.pushBusy = true; st.busyId = cid; st.busyAct = "oauth-rm"; st.pushErr = ""; st.oauthErr = ""; draw();
            try {
              const res = await P.del(`/me/calendar/oauth/${encodeURIComponent(cid)}`);
              if (res.ok || res.status === 404) {
                extState.data = null;
                await refreshStatus();
                reread();
                ui.toast("Calendar removed", { icon: "check", from });
              } else {
                const msg = "Could not remove calendar. Try again.";
                if (pane === "feed") st.pushErr = msg; else st.oauthErr = msg;
              }
            } finally {
              st.pushBusy = false; st.busyId = ""; st.busyAct = "";
              draw();
            }
            return;
          }
          if (a === "copy" && st.url) {
            const ok = navigator.clipboard && navigator.clipboard.writeText ? await navigator.clipboard.writeText(st.url).then(() => true, () => false) : false;
            ui.toast(ok ? "Link copied" : "Copying is blocked here. Press and hold the button to copy.", { icon: "link", from: b, near: b });
            return;
          }
          if (a === "rotate") {
            if (st.busy) return;
            st.busy = true; st.err = ""; draw();
            const res = await P.post("/me/calendar/feed", { scope: st.pushScope });
            st.busy = false;
            if (res.ok && res.body && res.body.url) { st.url = res.body.url; st.feed = { active: true, created_at: res.body.created_at, scope: res.body.scope || st.pushScope }; SG.store.set("calendar_feed_url", st.url); reread(); }
            else st.err = res.code === "offline" ? "You are offline. Try again." : "The link did not save. Try again.";
            draw();
            return;
          }
          if (a === "revoke") {
            if (st.busy) return;
            st.busy = true; st.err = ""; draw();
            const res = await P.del("/me/calendar/feed");
            st.busy = false;
            if (res.ok || res.status === 404) { st.url = null; st.feed = { active: false }; SG.store.set("calendar_feed_url", null); reread(); ui.toast("Disconnected", { icon: "check", from }); }
            else st.err = "That did not disconnect. Try again.";
            draw();
            return;
          }
          if (a === "unlink-link") {
            if (st.busy) return;
            st.busy = true; draw();
            const res = await P.del("/me/calendar/external?link_only=1");
            st.busy = false;
            if (res.ok || res.status === 404) {
              extState.data = null;
              await refreshStatus();
              reread();
              ui.toast("Disconnected", { icon: "check", from });
            }
            draw();
            return;
          }
          if (a === "unlink") {
            if (st.busy) return;
            st.busy = true; draw();
            const res = await P.del("/me/calendar/external");
            st.busy = false;
            if (res.ok || res.status === 404) {
              st.ext = { connected: false, oauth: st.ext && st.ext.oauth };
              st.push = { connected: false, enabled: false, connections: [], oauth: (st.push && st.push.oauth) || (st.ext && st.ext.oauth) || [] };
              SG.store.set("calendar_push_on", false);
              extState.data = null;
              reread();
            }
            draw();
          }
        });
      };

      /* ---------- the bills behind a count line ---------- */
      const openBills = (ref, from) => {
        const f = FL();
        const L0 = f ? db(() => f.list(ref), null) : null;
        if (!L0) return;
        const open = () => {
          const L = f.list(ref);
          ui.sheet(`<div class="fl-sheet" data-mark-scope>${ui.trackedList(ref)}</div>`, { title: f.sheetTitle(ref), titleSrc: L.src, label: "Bills", from,
            as: SG.shell && SG.shell.isDesk && SG.shell.isDesk() ? "dialog" : "sheet" });
        };
        /* a floor calendar opens once its session's file is in, so the sheet is measured with its rows */
        if (L0.kind === "floor" && !L0.ready) f.load(L0.code).then(() => { if (current()) open(); });
        else open();
      };

      /* the rollup's sheet: the range's bills by day and meeting; a meeting heading opens that meeting's sheet over it */
      const openRoll = (from) => {
        const f = FL(), s = build({ tick: true });
        if (!f || !s.roll) return;
        const codes = [...new Set(s.roll.groups.flatMap((g) => g.meetings.map((m) => /^floor:/.test(m.ref) ? f.session(g.d) : null)).filter((c) => c && !f.loaded(c)))];
        Promise.all(codes.map((c) => f.load(c))).then(() => {
          if (!current()) return;
          const r = ui.sheet(`<div class="fl-sheet" data-mark-scope>${ui.trackedRollup(s.roll.groups, { lead: `${s.roll.lead}.`, demo: s.roll.demo, src: s.roll.src })}</div>`,
            { title: `Bills you track, ${rangeText(s)}`, titleSrc: [CLOCK], label: "Bills you track", from, as: SG.shell && SG.shell.isDesk && SG.shell.isDesk() ? "dialog" : "sheet" });
          if (r && r.panel) r.panel.addEventListener("click", (e) => {
            const b = e.target.closest && e.target.closest("[data-cal-bills]");
            if (b) { e.preventDefault(); openBills(b.getAttribute("data-cal-bills"), b); }
          });
        });
      };

      const openMobOptions = (from) => {
        const s0 = lastState || build({ tick: true });
        const trackedN = s0.days.filter((d) => view !== "month" || d.inMonth).reduce((t, d) => t + d.mineN, 0);
        const body = `<div class="cal-opts-sheet" data-cal-opts-sheet>` +
          `<div class="cal-opts-row">${ui.switch({ label: trackedN ? `My tracked bills only (${trackedN})` : "My tracked bills only", on: trackedOnly, manual: true, attrs: "data-cal-opt-tracked" })}</div>` +
          `<div class="cal-opts-grp"><span class="sg-form-l" data-ui>Whose meetings</span>` +
          ui.seg(SHOW, scope, { name: "cal-opt-scope", aria: "Whose meetings", attrs: "data-cal-opt-scope" }) + `</div>` +
          `<div class="cal-opts-grp"><span class="sg-form-l" data-ui>Chamber</span>` +
          ui.seg(WHO, who, { name: "cal-opt-who", aria: "Which chamber", attrs: "data-cal-opt-who" }) + `</div>` +
          `<div class="cal-opts-links">` +
          ui.button(syncOn(s0) ? "Calendar sync · On" : "Calendar sync", { kind: "secondary", icon: "calendar", attrs: "data-cal-opt-connect" }) +
          ui.button("Print schedule", { kind: "secondary", icon: "doc", attrs: "data-cal-opt-print" }) +
          `</div>` +
          `<div class="cal-opts-foot">${ui.button("Done", { kind: "primary", attrs: "data-cal-opt-done" })}</div>` +
          `</div>`;
        const rec = ui.sheet(body, { title: "Calendar filters & options", from, as: "sheet" });
        const panel = rec && rec.panel;
        if (!panel) return;
        if (ui.syncSegs) ui.syncSegs(panel);
        panel.addEventListener("click", (ev) => {
          const el = ev.target && ev.target.closest ? ev.target.closest("[data-cal-opt-tracked],[data-cal-opt-scope],[data-cal-opt-who],[data-cal-opt-connect],[data-cal-opt-print],[data-cal-opt-done]") : null;
          if (!el) return;
          if (el.hasAttribute("data-cal-opt-tracked")) {
            trackedOnly = !trackedOnly;
            SG.store.set("calendar_tracked_only", trackedOnly);
            el.setAttribute("aria-checked", String(trackedOnly));
            paint(build());
            return;
          }
          if (el.hasAttribute("data-cal-opt-scope")) {
            scope = pick(SCOPE, el.getAttribute("data-val"), "all");
            SG.store.set("calendar_scope", scope);
            el.parentNode.querySelectorAll("button").forEach((btn) => {
              const on = String(btn === el);
              if (btn.getAttribute("aria-pressed") !== on) btn.setAttribute("aria-pressed", on);
            });
            if (ui.syncSegs) ui.syncSegs(el.closest(".sg-seg"));
            paint(build());
            return;
          }
          if (el.hasAttribute("data-cal-opt-who")) {
            who = WHO.some((w) => w.value === el.getAttribute("data-val")) ? el.getAttribute("data-val") : "all";
            SG.store.set("calendar_who", who);
            el.parentNode.querySelectorAll("button").forEach((btn) => {
              const on = String(btn === el);
              if (btn.getAttribute("aria-pressed") !== on) btn.setAttribute("aria-pressed", on);
            });
            if (ui.syncSegs) ui.syncSegs(el.closest(".sg-seg"));
            paint(build());
            return;
          }
          if (el.hasAttribute("data-cal-opt-connect")) {
            ui.closeLayer(rec);
            setTimeout(() => connect(from), 80);
            return;
          }
          if (el.hasAttribute("data-cal-opt-print")) {
            ui.closeLayer(rec);
            setTimeout(() => window.print(), 80);
            return;
          }
          if (el.hasAttribute("data-cal-opt-done")) {
            ui.closeLayer(rec);
          }
        });
      };

      /* ---------- events ---------- */
      const go = (dir) => {
        const today = SG.time.ymd(SG.clock.now());
        if (!dir) { anchor = null; sel = today; return; }
        const at = anchor || (view === "week" && sel ? sel : today);
        if (view === "day") anchor = H.addDays(at, dir);
        else if (view === "week") anchor = H.addDays(H.mondayOf(at), 7 * dir);
        else { const first = at.slice(0, 8) + "01"; anchor = dir > 0 ? H.addDays(first, 32).slice(0, 8) + "01" : H.addDays(first, -1).slice(0, 8) + "01"; }
        /* back to the clock's own week, month or day: the anchor lets go, so the page moves with the clock again */
        if (view === "day" ? anchor === today : view === "week" ? H.mondayOf(anchor) === H.mondayOf(today) : anchor.slice(0, 7) === today.slice(0, 7)) anchor = null;
        sel = view === "week" && !anchor ? today : anchor;
      };
      const onClick = (e) => {
        const t = e.target && e.target.closest ? e.target : null;
        if (!t) return;
        if (editorial.click(e, root, ref => hearingTargets.get(ref))) return;
        const hit = (sel_) => { const x = t.closest(sel_); return x && (root.contains(x) || (railNode && railNode.contains(x))) ? x : null; };
        let b;
        if ((b = hit("[data-cal-conflict]"))) {
          const ref = b.dataset.calConflict;
          conflictFocus = conflictFocus === ref ? "" : ref;
          paint(build());
          root.querySelector(`[data-cal-conflict="${CSS.escape(ref)}"]`)?.focus();
          return;
        }
        if ((b = hit("[data-cal-mob-opts]"))) {
          e.preventDefault();
          openMobOptions(b);
          return;
        }
        if ((b = hit("[data-cal-tracked], [data-cal-floor-tracked]"))) {
          e.preventDefault();
          const fromFloor = b.hasAttribute("data-cal-floor-tracked");
          trackedOnly = !trackedOnly;
          SG.store.set("calendar_tracked_only", trackedOnly);
          paint(build());
          root.querySelector(fromFloor ? "[data-cal-floor-tracked]" : "[data-cal-tracked]")?.focus({ preventScroll: true });
          return;
        }
        if (hit("[data-cal-show-all]")) {
          e.preventDefault();
          scope = "all";
          trackedOnly = false;
          SG.store.set("calendar_scope", scope);
          SG.store.set("calendar_tracked_only", trackedOnly);
          paint(build());
          return;
        }
        if ((b = hit("[data-cal-weekends]"))) {
          e.preventDefault();
          noWeekends = !noWeekends;
          SG.store.set("calendar_no_weekends", noWeekends);
          paint(build());
          root.querySelector("[data-cal-weekends]")?.focus({ preventScroll: true });
          return;
        }
        if ((b = hit("[data-cal-view][data-val]"))) {
          e.preventDefault();
          const v = pick(VIEW, b.getAttribute("data-val"), "week");
          /* the new view keeps the day in hand: the week or month of the day picked, or that day */
          if (v !== view && sel && view === "week") anchor = sel === SG.time.ymd(SG.clock.now()) ? anchor : sel;
          view = v;
          SG.store.set("calendar_view", view);
        } else if ((b = hit("[data-cal-go]"))) {
          e.preventDefault();
          go(+b.getAttribute("data-cal-go"));
        } else if ((b = hit("[data-cal-day]"))) {
          e.preventDefault();
          anchor = b.getAttribute("data-cal-day");
          sel = anchor;
          view = "day";
          SG.store.set("calendar_view", view);
          if (anchor === SG.time.ymd(SG.clock.now())) anchor = null;
        } else if ((b = hit("[data-cal-roll]"))) {
          e.preventDefault();
          openRoll(b);
          return;
        } else if ((b = hit("[data-cal-bills]"))) {
          e.preventDefault();
          openBills(b.getAttribute("data-cal-bills"), b);
          return;
        } else if (hit("[data-cal-print]")) {
          window.print();
          return;
        } else if ((b = hit("[data-cal-ics]"))) {
          e.preventDefault();
          const ref = b.getAttribute("data-cal-ics");
          const dayYmd = b.getAttribute("data-cal-ics-day") || "";
          const s0 = lastState || build({ tick: true });
          const found = s0.days.flatMap((d) => d.items.map((it) => ({ it, ymd: d.ymd }))).find((x) => x.it.ref === ref && (!dayYmd || x.ymd === dayYmd));
          if (found) {
            const adds = downloadIcs(found.it, found.ymd);
            if (ui.toast) ui.toast("Added to calendar", { icon: "calendar", from: b });
            if (adds === 2 && !syncOn(s0) && SG.store.get(NUDGE_DISMISS_KEY, false) !== true) paint(build({ tick: true }));
          }
          return;
        } else if (hit("[data-cal-nudge-dismiss]")) {
          e.preventDefault();
          SG.store.set(NUDGE_DISMISS_KEY, true);
          root.querySelector("[data-cal-nudge]")?.remove();
          return;
        } else if ((b = hit("[data-cal-connect]"))) {
          e.preventDefault();
          connect(b);
          return;
        } else if ((b = hit("[data-cal-member]"))) {
          e.preventDefault();
          if (SG.member && SG.member.pick) SG.member.pick(b, () => paint(build()));
          return;
        } else if ((b = hit("[data-cal-row]"))) {
          e.preventDefault();
          const ref = b.getAttribute("data-cal-row"), row = b.closest(".cal-r"), x = row && row.querySelector(".cal-r-x");
          const on = !open.has(ref);
          if (on) open.add(ref); else open.delete(ref);
          b.setAttribute("aria-expanded", String(on));
          if (row) row.toggleAttribute("data-open", on);
          if (x) x.hidden = !on;
          return;
        } else return;
        paint(build());
      };
      const onShow = (e) => {
        const t = e.target;
        if (!t || !t.matches || !t.matches("[data-cal-show]")) return;
        const k = t.getAttribute("data-cal-show"), v = t.value;
        if (k === "both") {
          const [a, b] = String(v).split("|");
          scope = pick(SCOPE, a, "all"); SG.store.set("calendar_scope", scope);
          who = WHO.some((w) => w.value === b) ? b : "all"; SG.store.set("calendar_who", who);
        } else if (k === "scope") { scope = pick(SCOPE, v, "all"); SG.store.set("calendar_scope", scope); }
        else { who = WHO.some((w) => w.value === v) ? v : "all"; SG.store.set("calendar_who", who); }
        paint(build());
      };
      root.addEventListener("click", onClick);
      root.addEventListener("change", onShow);
      paint(build());
      /* hydrate Calendar sync · On once per mount on a fresh device or after remote changes */
      if (SG.account && SG.platform && SG.platform.signedIn && SG.platform.signedIn()) {
        SG.platform.get("/me/calendar/push").then((r) => {
          if (!r || !r.ok || !r.body) return;
          const prevOn = !!SG.store.get("calendar_push_on", false);
          const nextOn = !!r.body.enabled;
          if (prevOn !== nextOn) {
            SG.store.set("calendar_push_on", nextOn);
            if (current()) paint(build());
          }
        }).catch(() => {});
      }
      /* back from Microsoft or Google (?cal=done|error, ticket, code, provider): those words leave the address so a reload
         does not repeat them. A ticket completes under this reader's session with the flow ID kept at start; a
         connection says so in a toast, an error opens the step with it */
      const ret = q.cal === "done" || q.cal === "error" ? { cal: q.cal, code: String(q.code || ""), provider: String(q.provider || ""), ticket: String(q.ticket || ""), push: q.push === "1" } : null;
      if (ret) {
        const [path, qs] = location.hash.split("?");
        const keep = new URLSearchParams(qs || "");
        ["connect", "cal", "code", "provider", "ticket", "push"].forEach((k) => keep.delete(k));
        try { history.replaceState(history.state, "", location.pathname + location.search + path + (keep.toString() ? `?${keep}` : "")); } catch (_) {}
      }
      if (ret && ret.cal === "done") {
        if (ret.ticket && ret.ticket !== ticketSent) {
          ticketSent = ret.ticket;
          setTimeout(async () => {
            const P = SG.platform;
            const signed = !!(P && P.signedIn && P.signedIn());
            const flow = signed ? flowTake() : "";
            const res = signed ? await P.post("/me/calendar/oauth/complete", { ticket: ret.ticket, flow: typeof flow === "string" ? flow : "" }) : { ok: false, code: "bad_ticket" };
            if (res.ok) {
              extState.key = ""; extState.at = 0;
              const body = res.body || {};
              if (body.push_enabled) SG.store.set("calendar_push_on", true);
              const provName = body.provider === "outlook" ? "Outlook" : body.provider === "google" ? "Google" : "your calendar";
              const msg = body.push_enabled ? `StateGov calendar synced to ${provName}` : "Your calendar shows here now";
              ui.toast(msg, { icon: "check" });
              if (current()) paint(build());
              return;
            }
            const b = current() && (root.querySelector("[data-cal-connect]") || root.querySelector("[data-cal-mob-opts]"));
            if (b) connect(b, { cal: "error", code: res.code || "", provider: ret.provider, push: ret.push });
          }, 0);
        }
      } else if (q.connect || (ret && ret.cal === "error")) setTimeout(() => { const b = current() && (root.querySelector("[data-cal-connect]") || root.querySelector("[data-cal-mob-opts]")); if (b) connect(b, ret); }, 0);
      if (q.bills) setTimeout(() => { if (current()) openBills(String(q.bills), root.querySelector(`[data-cal-bills="${CSS.escape(String(q.bills))}"]`)); }, 0);
      /* OWN-O36: the phone opens today at the current meeting (the now line), not the top of the day. Runs a frame after
         SG.render restores the scroll, and only on a fresh open (a restored scroll is left where it was) */
      const openAtNow = () => {
        const sc = document.querySelector("[data-scroll-root]");
        if (!sc || !current() || sc.scrollTop > 2 || (SG.shell && SG.shell.isDesk && SG.shell.isDesk(root))) return;
        const at = root.querySelector(".cal-now");
        if (!at || !at.getClientRects().length) return;
        const ph = document.querySelector(".sg-phead");
        const bar = ph && ph.getClientRects().length ? ph.getBoundingClientRect().bottom - sc.getBoundingClientRect().top : 0;
        /* a now line already in the top half of the window needs no jump: the week's dates and the filters stay in view */
        if (at.getBoundingClientRect().top - sc.getBoundingClientRect().top < sc.clientHeight / 2) return;
        const toolbar = root.querySelector(".cal-bar");
        const pinned = toolbar && getComputedStyle(toolbar).position === "sticky" ? toolbar.offsetHeight : 0;
        /* the day's own heading lands just under the sticky bar when the now line is near it, so no sliver of the day
           before peeks under the bar; deep in a long day the now line itself lands there */
        const day = at.closest(".cal-g");
        const to = day && at.getBoundingClientRect().top - day.getBoundingClientRect().top < sc.clientHeight * 0.4 ? day : at;
        const gap = parseFloat(getComputedStyle(root).getPropertyValue("--s-3")) || 12;
        const dy = to.getBoundingClientRect().top - sc.getBoundingClientRect().top - Math.max(0, bar) - pinned - gap;
        /* with the week line on the page the top of the phone screen is the week's shape: where the now line already
           stands on the first screen, clear of the tab bar, the page stays at the top; later in the day it goes to now as before */
        const wl = root.querySelector("[data-wl-slot]:not([hidden]) [data-wl]");
        if (wl && at.getBoundingClientRect().top - sc.getBoundingClientRect().top < sc.clientHeight * 0.7) return;
        /* a short week that cannot scroll that far stays at the top: a part scroll would leave a sliver of the day before
           under the bar */
        if (dy > 0 && sc.scrollTop + dy <= sc.scrollHeight - sc.clientHeight + 1) sc.scrollTop += dy;
      };
      requestAnimationFrame(() => requestAnimationFrame(openAtNow));
      const repaint = () => { if (current()) paint(build()); };
      if (mqPhone.addEventListener) mqPhone.addEventListener("change", repaint);
      else if (mqPhone.addListener) mqPhone.addListener(repaint);
      const offs = [
        () => {
          if (mqPhone.removeEventListener) mqPhone.removeEventListener("change", repaint);
          else if (mqPhone.removeListener) mqPhone.removeListener(repaint);
        },
        SG.on("tick", () => { const s = build({ tick: true }); if (s.key !== last) paint(s); }),
        SG.on("member", repaint),
        SG.on("follows", repaint),
        SG.on("college", repaint),
        /* a position, a status or a client tag changes a count */
        SG.on("bills:review", repaint),
        SG.on("seat", repaint),
        SG.on("exhibits", repaint),
      ];
      if (SG.member && SG.member.ready) SG.member.ready().then(repaint);
      return { title: "Calendar", tab: "calendar", cleanup: () => { mounted = false; clearTimeout(jumpT); if (barRO) barRO.disconnect(); offs.forEach((f) => f()); root.removeEventListener("click", onClick); root.removeEventListener("change", onShow); if (WL) WL.unmount(); if (SG.shell && SG.shell.rail) SG.shell.rail(null); } };
    },
  });

  /* the floor calendars live on the Calendar now: an old #/floor link (?date=, ?cal=) opens that day's calendar sheet */
  SG.surface("floor", {
    routes: ["/floor"],
    render(route) {
      const q = route.query || {}, f = FLOOR();
      const t0 = SG.time.ymd(SG.clock.now());
      const d = /^\d{4}-\d{2}-\d{2}$/.test(q.date || "") ? q.date : f && f.day(t0) ? t0 : (f && f.latest()) || t0;
      const types = f ? f.types(d).map((x) => x.t) : [];
      const t = types.includes(q.cal) ? q.cal : types[0];
      location.replace(t ? `#/calendar?date=${d}&bills=${encodeURIComponent(`floor:${d}:${t}`)}` : `#/calendar?date=${d}`);
      return { title: "Calendar", tab: "calendar" };
    },
  });
})();
