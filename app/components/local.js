/* Local: local government inside StateGov (once a separate app). Lane data, the SG.ui.local* helpers and their kit entries.
   Reads SG.db.local only. Writes follows only, through SG.actions.follow and SG.db.follow: boards as
   sq-body refs, items as sq-item refs (follows left in the old lane store "local_item_follows" move
   there once), so Saved, Team and the toasts see the same state.
     SG.lane.local.index()          every detail meeting and item, cached per day
     SG.lane.local.week({body})     the Monday-start week around the clock
     SG.lane.local.lead({body})     the hero: one honest sentence about this week
     SG.lane.local.decided({body})  decided items, failed and split first, then newest
     SG.lane.local.pending({body})  held meetings whose outcomes are not posted yet
     SG.lane.local.state(item)      upcoming | pending | passed | failed | tabled | reading | see
     SG.lane.local.title(item)      {text, src}: the decided title after a decision, else the question
     SG.lane.local.members()        Map slug -> {slug, name, seats, votes}
     SG.lane.local.ics(meeting)     an .ics calendar file as text; no end time is invented
   Helpers (each has a kit entry): localGlyph, localChips, localWeek, localLead, localMeetRow,
   localItemRow, localVerdict, localRoll, localMoney, localSources, localPlace, localBoards,
   localThread, localTakePart, localSince. */
(function () {
  "use strict";
  const SG = (window.SG = window.SG || {});
  const ui = (SG.ui = SG.ui || {});
  const esc = (s) => SG.esc(s);
  const P = () => SG.prov || window.__PROV__ || {};
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("local:", e && e.message); return fallback; }
  };
  const L = ((SG.lane = SG.lane || {}).local = SG.lane.local || {});

  const CLOCK = "derived:clock-calibration";
  const TIMING = "derived:local-minutes-timing";
  const TZ = "America/Chicago";
  const ids = (...xs) => ui.ids(...xs);
  const srcA = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : ""; };
  const tagA = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const kindOfId = (i) => (P()[i] || {}).kind;
  const isGen = (...xs) => ids(...xs).some((i) => kindOfId(i) === "generated");
  const genFlag = (...xs) => (isGen(...xs) ? ui.genMark() : "");
  const rec = (...xs) => ids(...xs).filter((i) => kindOfId(i) !== "generated");
  const fl = (it, k) => !!(it && it.flags && it.flags[k]);
  const now = () => (SG.clock && SG.clock.now ? SG.clock.now() : Date.now());
  const ms = (x) => SG.time.ms(x);
  const noon = (d) => `${d}T12:00:00-05:00`;
  const atOf = (m) => (m ? m.starts_at || (m.date ? noon(m.date) : null) : null);
  const RAW = () => ((window.__DATA__ || {}).local || {});
  const PUBLIC = (u) => typeof u === "string" && /^https:\/\//.test(u) && !/substrate|\/api\/|mcp\.stategov|localhost|127\.0\.0\.1/.test(u);
  const NUM = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const F = (o) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, ...o });
  const fWeekday = F({ weekday: "long" }), fMonth = F({ month: "long", year: "numeric" }), fMD = F({ month: "short", day: "numeric" });
  const fDayN = F({ day: "numeric" }), fLongDate = F({ month: "long", day: "numeric", year: "numeric" });
  const weekday = (x) => fWeekday.format(new Date(ms(x)));
  const md = (x) => fMD.format(new Date(ms(x)));
  L.md = md;
  L.monthOf = (x) => fMonth.format(new Date(ms(x)));
  L.longDate = (x) => fLongDate.format(new Date(ms(x)));
  /* typography: a clock time keeps its AM or PM on its line ("5:30 PM" never breaks) */
  const clk = (t) => String(SG.time.clock(t)).replace(/(\d)[ \u202f]([AP]M)\b/g, "$1\u00a0$2");
  L.clk = clk;
  /* a short last word stays with the word before it (typography rule), through the kit's keep */
  L.keep = (t) => { const x = String(t == null ? "" : t).replace(/(\d)[ \u202f]([AP]M)\b/g, "$1\u00a0$2"); return SG.ui && SG.ui.keep ? SG.ui.keep(x) : x; };
  /* rule 49: one date format ("Tue, May 19" and "Tue, May 19, 4:00 PM", SG.time.date and dateTime), and "Next" as a
     label (label style, no colon) before the step. Rule 52: month and day, and a time and its AM or PM, never break */
  const whole = (t) => String(t).replace(/([A-Z][a-z]{2}) (\d)/g, "$1\u00a0$2").replace(/(\d)[ \u202f]([AP]M)\b/g, "$1\u00a0$2");
  /* a date in the one format, with its year only when it is not the replay's year ("Thu, Apr 16"; "Tue, Nov 18, 2025") */
  L.date = (d) => { const iso = /T/.test(String(d)) ? d : noon(d); const y = String(d).slice(0, 4), ry = SG.time.ymd(SG.clock.now()).slice(0, 4); return whole(y === ry ? SG.time.date(iso) : SG.time.long(iso)); };
  /* no starts_at: a posted clock joins the date with a comma (the one date-with-time form, "Thu, May 7, 5:30 PM");
     " · " stays only before words ("Thu, May 7 · Time not posted") */
  L.when = (m) => {
    if (m.starts_at) return whole(SG.time.dateTime(m.starts_at));
    const t = String(m.time_note || m.time_text || "Time not posted").replace(/\.$/, "").trim();
    const isClock = /^\d{1,2}:\d{2}[\s\u00a0\u202f]?[AP]M$/i.test(t);
    return whole(`${SG.time.date(noon(m.date))}${isClock ? ", " : " \u00b7 "}${t.replace(/ /g, "\u00a0")}`);
  };
  /* rule 49: "Next" is a label (SG.say.label), and a timed meeting's date prints through SG.say date ("Thu, May 7, 5:30 PM") */
  const nextK = () => `<span class="local-next-k" data-ui>${esc((SG.say && SG.say.label && SG.say.label("next")) || "Next")}</span>`;
  L.nextHtml = (m, o = {}) => (m.starts_at && SG.say && SG.say.of
    ? `${nextK()} ${SG.say("date", m.starts_at, { time: true, src: ui.ids(m.src, m.time_src) })}`
    /* no posted clock: the date after the label, and the gap on its own quiet line, so no line ends on a dot (rule 28) */
    : m.date && !/^\d{1,2}:\d{2}[\s\u00a0\u202f]?[AP]M$/i.test(String(m.time_note || m.time_text || "").trim())
      ? `${nextK()} <span${o.src === false ? "" : ` data-src="${esc(ui.ids(m.src, m.time_src).join(" "))}"`}>${esc(L.date(m.date))}</span><span class="local-next-post">${ui.unknown(String(m.time_note || m.time_text || "Time not posted").replace(/\.$/, ""), { src: ui.ids(m.src).join(" ") })}</span>`
      : `${nextK()} <span${o.src === false ? "" : ` data-src="${esc(ui.ids(m.src, m.time_src).join(" "))}"`}>${esc(L.when(m))}</span>`);
  L.clockOf = (m) => (m && m.starts_at ? clk(m.starts_at) : null);
  L.public = PUBLIC;
  L.CLOCK = CLOCK;

  /* ---------- bodies: short names, glyph shapes, member nouns ---------- */
  const SHORT = { council: "City Council", planning: "Planning Commission", utility: "City Corporation", "quorum court": "Quorum Court", "school board": "School board" };
  const SHAPE = { council: "city", planning: "plan", utility: "water", "quorum court": "county", "school board": "schools" };
  const NOUN = { council: ["council member", "council members"], planning: ["commissioner", "commissioners"], utility: ["director", "directors"], "quorum court": ["justice", "justices"], "school board": ["board member", "board members"] };
  const LEVEL = { city: "City", plan: "City", county: "County", schools: "Schools", water: "Water and sewer" };
  const kindOf = (x) => {
    if (!x) return "";
    if (typeof x === "string") return SHORT[x] ? x : (L.body(x) || {}).kind || "";
    if (x.kind && SHORT[x.kind]) return x.kind;
    if (x.body_kind) return x.body_kind;
    if (x._m) return kindOf(x._m);
    const b = x.body_id ? L.body(x.body_id) : null;
    return b ? b.kind : "";
  };
  L.kindOf = kindOf;
  L.short = (x, mid) => { const k = kindOf(x); const s = SHORT[k] || (x && (x.name || x.body)) || ""; return mid && k === "school board" ? "school board" : s; };
  L.noun = (x, many) => { const n = NOUN[kindOf(x)] || ["member", "members"]; return many ? n[1] : n[0]; };
  L.level = (x) => LEVEL[SHAPE[kindOf(x)]] || "";

  /* ---------- the index: every detail meeting with its items, rebuilt when the day turns ---------- */
  let IDX = null;
  L.index = () => {
    const n = now();
    const lite = db(() => SG.db.local.meetings({}), []) || [];
    const key = `${SG.time.ymd(n)}|${lite.filter((m) => atOf(m) && ms(atOf(m)) <= n).length}|${lite.length}`;
    if (IDX && IDX.key === key) return IDX;
    const bodies = db(() => SG.db.local.bodies(), []) || [];
    const full = new Map();
    for (const b of bodies) { const f = db(() => SG.db.local.body(b.id), null); if (f) full.set(b.id, f); }
    const meetings = lite.map((m) => { const f = db(() => SG.db.local.meeting(m.id), null); return f ? Object.assign(f, { lite: m }) : null; }).filter(Boolean);
    const mById = new Map(meetings.map((m) => [m.id, m]));
    const items = new Map();
    for (const m of meetings) for (const it of m.items || []) { it._m = m; items.set(it.id, it); }
    const all = [];
    for (const f of full.values()) for (const m of f.meetings || []) all.push(mById.get(m.id) || Object.assign({}, m, { lite: m, items: null, body_kind: f.kind }));
    all.sort((a, b) => ms(atOf(b)) - ms(atOf(a)));
    IDX = { key, bodies, full, meetings, mById, items, all };
    return IDX;
  };
  L.body = (x) => {
    if (!x) return null;
    const I = L.index();
    if (I.full.has(x)) return I.full.get(x);
    for (const b of I.full.values()) if (b.slug === x || b.ref === x) return b;
    const r = db(() => SG.db.local.body(x), null);
    return r ? I.full.get(r.id) || r : null;
  };
  L.meeting = (id) => { const I = L.index(); return I.mById.get(id) || I.all.find((m) => m.id === id) || null; };
  L.item = (id) => L.index().items.get(id) || null;
  L.bodyRef = (b) => (b ? b.ref || `sq-body:${b.id}` : null);
  L.following = (b) => { const l = b ? db(() => SG.db.followLevel(L.bodyRef(b)), null) : null; return l === "All" || l === "Major"; };

  /* ---------- items: state, title, order, reason, tile ---------- */
  L.state = (it) => {
    if (!it) return "none";
    if (it.future) return "upcoming";
    const o = it.outcome;
    if (!o) return "pending";
    if (o.status === "failed") return "failed";
    if (o.status === "tabled") return "tabled";
    if (/^Read for/i.test(o.label || "") || (o.stage && o.stage !== "decision" && o.status !== "see_source")) return "reading";
    if (o.status === "passed") return "passed";
    return "see";
  };
  const DECIDED = { passed: 1, failed: 1, tabled: 1 };
  /* rule 40 / OWN-E45: a decided row prints the agenda's own wording (record_title, sq-item src) with its recorded
     result beside it, so it needs no Generated mark, whenever that wording reads whole in a three-line row (90
     characters, the 360 row). A longer posting (most run 98 to 403 characters of "Consideration of an Ordinance...")
     would be cut mid-sentence (rule 28), so those rows keep the plain decided title with its one inline mark */
  const RECORD_MAX = 90;
  L.recordTitle = (it) => {
    const r = it && it.record_title ? String(it.record_title).trim().replace(/\.$/, "") : "";
    return r && r.length <= RECORD_MAX ? r : "";
  };
  L.title = (it) => {
    const plain = (t) => String(t).replace(/\s*\?+\s*$/, "");
    const decided = !!DECIDED[L.state(it)];
    /* a decided title taken from the minutes (London Walkway's Baldwin Shell) already is the record's words */
    const genDecided = decided && it.decided_title && isGen(it.decided_title_src);
    const rt = decided && (!it.decided_title || genDecided) ? L.recordTitle(it) : "";
    if (rt) return { text: L.said(rt), src: ids(ids(it.src).filter((i) => !/^gen:/.test(i)), it.record_title_src) };
    if (it.decided_title && decided) return { text: L.said(plain(it.decided_title)), src: ids(it.src, it.decided_title_src) };
    return { text: L.said(plain(it.title || it.title_as_posted || "Untitled item")), src: ids(it.src, it.title_src) };
  };
  const dayOf = (it) => (it && it.outcome && it.outcome.decided_on) || (it && it._m && it._m.date) || "";
  const split = (it) => fl(it, "split") || fl(it, "contested");
  /* newest meeting first; inside one meeting, failed and split votes lead, then agenda order */
  /* FC24: newest meeting first; inside one meeting failed and split votes lead, then every other recorded vote
     (passed, failed or tabled), then agenda order, so "Votes first" is true */
  const voted = (it) => (DECIDED[L.state(it)] ? 1 : 0);
  L.order = (list) => list.slice().sort((a, b) =>
    (dayOf(b) < dayOf(a) ? -1 : dayOf(b) > dayOf(a) ? 1 : 0) ||
    (fl(b, "failed") - fl(a, "failed")) || (split(b) - split(a)) || (voted(b) - voted(a)) || ((a.agenda_order || 0) - (b.agenda_order || 0)));
  const tallyOf = (o) => (o && Number.isFinite(o.yes) && Number.isFinite(o.no) ? `${o.yes}-${o.no}` : null);
  L.tally = tallyOf;
  const VK = { unanimous: "Unanimous", voice: "Voice vote" };
  L.voteKind = (o) => (o && VK[o.vote_kind]) || null;
  /* how a staffer says what the record printed: whole dollars without ".00"; a result the record
     leaves to the minutes ("See the minutes.") is left out, never explained on screen (rule 40) */
  /* FC27 to FC32: school initials stay as posted (RHS, RJHS, ASBA), since no pulled record names the schools; RSD is
     the board's own district, which its body record spells out */
  const SPELL = [[/\bRSD\b/g, "Russellville School District"], [/\bReimburse Arkansas Valley Alliance\b/g, "Reimburse the Arkansas Valley Alliance"]];
  L.said = (t) => {
    let s = String(t == null ? "" : t).replace(/(\$\d[\d,]*)\.00(?!\d)/g, "$1");
    for (const [re, to] of SPELL) s = s.replace(re, to);
    return /^see the minutes\.?$/i.test(s.trim()) ? "" : s;
  };
  /* an item whose title names a private person (a vendor disclosure): kept on its meeting, left out of showcases */
  L.namesPerson = (it) => /\bdisclosure with\b/i.test(String((it && (it.title_as_posted || it.title)) || ""));
  L.cash = (it) => {
    const money = ((it && it.money) || []).filter((x) => x && x.as_written);
    /* rule 40: say what the others are: the second amount itself, or how many more amounts */
    if (!money.length) return null;
    const first = L.said(money[0].as_written);
    /* OWN-O10 (r6): a second figure never stands bare beside the first ("$3,500 and $1,750" read as two prices); the
       row says how many more amounts there are, and the item page lists each one with the agenda's own words around it */
    /* the record labels a second figure the agenda prints once per department ("$1,750 per department"): the row
       says it in those words, four words in all; any other second figure is counted, never left bare */
    if (money.length === 2 && money[1].label) return `${first}, ${L.said(money[1].label)}`;
    return money.length > 2 ? `${first} and ${money.length - 1} more amounts` : money.length === 2 ? `${first} and one more amount` : first;
  };
  /* the labelled second figure alone ("$1,750 per department"), for a row whose title already states the first */
  const cashRest = (it) => { const m = ((it && it.money) || []).filter((x) => x && x.as_written);
    return m.length === 2 && m[1].label ? { text: L.said(m[1].label), src: ids(m[1].label_src) } : null; };
  /* the money words' sources: the item record, plus the derived label when the row says it */
  const cashSrc = (it) => { const m = ((it && it.money) || []).filter((x) => x && x.as_written);
    return ids(rec(it.src), m.length === 2 && m[1].label ? m[1].label_src : null); };
  /* the title already states the lead amount ("Spend $3,500 on a weather camera"): rule 66, said once */
  const leadNamed = (it, cash) => {
    const lead = cash && (String(cash).match(/^\$\d{1,3}(?:,\d{3})*(?:\.\d+)?/) || [])[0];
    return !!lead && String(L.title(it).text || "").replace(/\.00\b/g, "").includes(lead.replace(/\.00$/, ""));
  };
  L.reason = (it) => {
    const o = it.outcome || {}, st = L.state(it), cash = L.cash(it);
    if (st === "failed") return { text: String(o.label || "Failed").replace(/\s+on a motion.*$/i, ""), src: o.src };
    /* an upcoming item whose title states its amount shows only that figure, in the title (OWN-O10); the item page
       carries every amount as printed */
    if (st === "upcoming") return !cash ? null : !leadNamed(it, cash) ? { text: cash, src: cashSrc(it) } : cashRest(it);
    if (st === "pending") return { text: L.after(it._m || {}) || !(it._m && it._m.minutes_url) ? "Outcome not posted\u00a0yet" : "No vote recorded", src: ids(rec(it.src), it._m && it._m.src) };
    if (st === "passed") {
      const t = tallyOf(o);
      /* the title already names the lead amount ("Voted to spend $26,912.50 on ..."): the reason is the vote alone,
         four words that never cut at 360 (rule 40, rule 28); the item page carries every amount */
      const named = leadNamed(it, cash), rest = named ? cashRest(it) : null, c = named ? (rest && rest.text) : cash;
      return { text: [t ? `Passed ${t}` : o.vote_kind === "unanimous" ? "Passed unanimously" : "Passed", c].filter(Boolean).join(", "), src: ids(o.src, rest ? rest.src : c ? cashSrc(it) : null) };
    }
    if (split(it)) return { text: tallyOf(o) ? `Split, ${tallyOf(o)}` : "Split vote", src: o.src };
    if (cash) return { text: cash, src: cashSrc(it) };
    if (st === "tabled") return { text: "Tabled", src: o.src };
    if (st === "reading") {
      const m = String(o.label || "").match(/^Read for the (\w+) of (\w+) readings/i);
      return { text: m ? `${cap(m[1])} of ${m[2]} readings` : "Reading", src: o.src };
    }
    if (o.vote_kind && o.vote_kind !== "tally" && VK[o.vote_kind]) return { text: VK[o.vote_kind], src: o.src };
    return null;
  };
  /* every local row is its meeting's walnut date block; the outcome reads in words beside it */
  /* an upcoming agenda whose posting date the record does not have (the data note says so) */
  /* the minutes' motion, verbatim, up to where it states the result (the verdict says the result once):
     whole sentences when there are any, else the clause with an ellipsis */
  L.motionOnly = (t) => {
    const s = String(t || "").trim();
    const hit = s.search(/\b(carried|motion (passed|carried|failed)|(and )?passed unanimously|and (passed|failed)|the vote was|yea:|voice (roll call )?vote|roll call vote)/i);
    if (hit < 0) return s;
    const head = s.slice(0, hit);
    const stop = head.lastIndexOf(". ");
    if (stop > 0) return head.slice(0, stop + 1).trim();
    const clause = head.replace(/[\s,;]+(and|with)?\s*$/i, "").trim();
    return clause.length > 12 ? `${clause}...` : "";
  };
  /* the record has the agenda but not the day it went up, so it may not have been public at the current time */
  /* rule 57 (round 5): a missing posting date is never announced on screen ("exact or absent"). The record's note
     ("The record has no agenda posting date...") rides behind the agenda's source mark: L.postSrc gives the ids a
     future agenda's count or row cites, so Sources carries it. */
  L.postSrc = (m) => (postUnknown(m) ? ui.ids(m.src, ...(m.notes_src ? [m.notes_src] : []), ...(m.posting_src ? [m.posting_src] : [])) : ui.ids(m && m.src));
  L.postNote = () => "";
  /* data's posting-note (READY 00:30): posting_unknown rides list rows and full records alike; list rows carry no
     `future`, so the flag alone decides */
  const postUnknown = (m) => !!(m && (m.posting_unknown || (m.future && (m.posting_tag || (m.notes || []).some((t) => /no agenda posting date/i.test(String(t)))))));
  L.postUnknown = postUnknown;
  L.tile = (it) => ({ kind: "date", tone: "walnut", at: noon(dayOf(it)), src: it._m && it._m.src });

  /* ---------- lists ---------- */
  const bodyId = (x) => { const b = x ? L.body(x) : null; return b ? b.id : null; };
  L.decided = (o = {}) => {
    const b = bodyId(o.body);
    return L.order([...L.index().items.values()].filter((it) => fl(it, "decided") && !fl(it, "housekeeping") && !it.future && (!b || it._m.body_id === b)));
  };
  L.pending = (o = {}) => {
    const b = bodyId(o.body);
    return L.index().meetings.filter((m) => !m.future && (!b || m.body_id === b))
      .map((m) => ({ m, items: (m.items || []).filter((it) => !it.future && !it.outcome) }))
      .filter((x) => x.items.length).sort((a, c) => (a.m.date < c.m.date ? 1 : -1));
  };
  const ahead = (m, n) => (m.starts_at ? ms(m.starts_at) > n : m.date >= SG.time.ymd(n));
  L.upcoming = (o = {}) => {
    const b = bodyId(o.body), n = now();
    return L.index().all.filter((m) => (!b || m.body_id === b) && ahead(m, n)).sort((a, c) => ms(atOf(a)) - ms(atOf(c)));
  };
  L.past = (o = {}) => {
    const b = bodyId(o.body), n = now();
    return L.index().all.filter((m) => (!b || m.body_id === b) && !ahead(m, n));
  };
  L.since = () => {
    const at = SG.clock && SG.clock.lastChecked != null ? SG.clock.lastChecked : null;
    const list = (db(() => SG.db.since(), []) || []).filter((x) => x && x.kind === "local");
    return { at, list, refs: new Set(list.map((x) => x.ref)) };
  };
  L.week = (o = {}) => {
    const n = now(), today = SG.time.ymd(n), b = bodyId(o.body);
    const i = Math.max(0, ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(SG.time.day(n)));
    const base = ms(noon(today)) - i * 864e5;
    const all = L.index().all;
    const days = [];
    for (let k = 0; k < 7; k++) {
      const t = base + k * 864e5, ymd = SG.time.ymd(t);
      days.push({ ymd, ms: t, today: ymd === today, past: ymd < today, meetings: all.filter((m) => m.date === ymd && (!b || m.body_id === b)).sort((x, y) => ms(atOf(x)) - ms(atOf(y))) });
    }
    return { days, from: days[0].ymd, to: days[6].ymd, today, body: b };
  };
  /* the top items of a meeting: housekeeping never leads; the record's own lead order first */
  L.top = (m, n = 3) => ((m && m.items) || []).filter((it) => !fl(it, "housekeeping"))
    .sort((a, b) => ((a.lead || 99) - (b.lead || 99)) || ((a.agenda_order || 0) - (b.agenda_order || 0))).slice(0, n);
  L.votesIn = (m) => ((m && m.items) || []).filter((it) => it.kind === "vote" && !fl(it, "housekeeping")).length;

  /* ---------- names for meetings ---------- */
  /* rule 58 (r5w2): a printed name or title keeps its last word with the word before it ("called meeting", "a backhoe") */
  L.keepLast = (t) => String(t == null ? "" : t).replace(/ (\S+)$/, "\u00a0$1").replace(/ (&|of|and)\u00a0(\S+)$/, "\u00a0$1\u00a0$2");
  L.meetingName = (m) => {
    const k = kindOf(m), t = String((m && m.title) || "");
    if (k === "school board") return /work session/i.test(t) ? "School board work session" : /called/i.test(t) ? "School board called meeting" : "School board regular meeting";
    if (k === "council") return /special/i.test(t) ? "City Council special called meeting" : "City Council meeting";
    if (k === "utility") return "City Corporation board meeting";
    return `${L.short(m)} meeting`;
  };
  L.timeText = (m) => (m.starts_at ? clk(m.starts_at) : m.time_note || m.time_text || "Time not posted");

  /* ---------- the hero: this week in one honest sentence ---------- */
  const andList = (xs) => (xs.length < 2 ? xs.join("") : xs.length === 2 ? `${xs[0]} and ${xs[1]}` : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  L.lead = (o = {}) => {
    const b = o.body ? L.body(o.body) : null;
    const week = L.week({ body: b && b.id });
    const n = now(), today = week.today;
    const next = L.upcoming({ body: b && b.id });
    const thisWeek = next.filter((m) => m.date <= week.to);
    const tonight = thisWeek.filter((m) => m.date === today);
    const later = thisWeek.filter((m) => m.date > today);
    const src = ids(CLOCK, thisWeek.map((m) => [m.src, m.time_src]), b && b.src);
    let h1, say, shared = false;
    const sh = (m) => L.short(m);
    if (tonight.length) {
      const m = tonight[0];
      h1 = tonight.length > 1 ? `${NUM[tonight.length] || tonight.length} meetings tonight` : m.starts_at ? `Tonight: ${sh(m)} at\u00a0${clk(m.starts_at)}` : `${sh(m)} meets tonight`;
      /* the rows under the week name each board and place, so the line says only what they cannot (rule 66) */
      say = later.length ? `${plural(later.length, "more meeting")} later this week.` : "";
      shared = tonight.length === 1 && !later.length && !!m.starts_at;
    } else if (later.length) {
      const days = [...new Set(later.map((m) => m.date))];
      const one = days.length === 1 ? weekday(noon(days[0])) : null;
      if (b) h1 = `${sh(b)} meets ${one || "this week"}`;
      else h1 = later.length === 1 ? `${sh(later[0])} meets ${one}` : `${NUM[later.length] || later.length} meetings ${one || "this week"}`;
      const times = [...new Set(later.map((m) => L.timeText(m)))];
      /* rule 66 (r6): one statement of a fact per screen. When every meeting this week shares one day and one posted time,
         the headline says them once ("Two meetings Thursday at 5:30 PM"); the strip and the rows below then name only the
         bodies and places. Otherwise each row says its own day and time and the line under the headline never restates them */
      if (one && times.length === 1 && later.every((m) => m.starts_at)) { h1 += ` at\u00a0${times[0]}`; shared = true; }
      say = "Nothing tonight.";
    } else {
      h1 = b ? `No ${L.short(b, true)} meeting this week` : "No meetings this week";
      const m = next[0];
      /* the Next row under the week carries the day, time and place (rule 49: "Next" is that row's label) */
      say = m ? "" : "No future meeting is posted.";
      if (m) src.push(...ids(m.src, m.time_src));
    }
    const rows = thisWeek.length ? thisWeek : next.slice(0, b ? 1 : 2);
    return { b, week, h1: { text: h1, src }, say: { text: say, src: ids(src) }, rows, rowsLabel: thisWeek.length ? "Coming up" : "Next", tonight, next, shared };
  };

  /* ---------- after-clock minutes: the votes stay, the documents approved after the clock do not link ---------- */
  let AFTER = null;
  L.afterClock = () => {
    if (AFTER) return AFTER;
    const urls = new Set(), meetings = new Map();
    for (const m of RAW().meetings || []) if (m.minutes_after_clock) { meetings.set(m.id, m); if (m.minutes_url) urls.add(m.minutes_url); }
    for (const it of L.index().items.values()) if (meetings.has(it.meeting_id) && it.outcome && it.outcome.minutes_url) urls.add(it.outcome.minutes_url);
    AFTER = { urls, meetings };
    return AFTER;
  };
  L.after = (m) => (m ? L.afterClock().meetings.get(m.id || m) || null : null);
  L.docs = (x) => ((x && x.docs) || []).filter((d) => d && PUBLIC(d.url) && !L.afterClock().urls.has(d.url));
  L.meetingDocs = (m) => {
    const out = [];
    if (PUBLIC(m.agenda_url)) out.push({ kind: m.agenda_label ? "agenda_packet" : "agenda", title: m.agenda_label || "Agenda", url: m.agenda_url, note: null });
    if (PUBLIC(m.minutes_url) && !L.afterClock().urls.has(m.minutes_url)) out.push({ kind: "minutes", title: m.minutes_label || "Minutes", url: m.minutes_url, note: null });
    if (PUBLIC(m.video_url)) out.push({ kind: "video", title: "Meeting video", url: m.video_url, note: null });
    return out;
  };

  /* how a body's minutes have reached the record, from its own past meetings: a pattern, never a promise */
  L.pendingNote = (m) => {
    const I = L.index(), name = L.meetingName(m);
    const prior = I.meetings.filter((x) => x.body_id === m.body_id && x.date < m.date && x.minutes_on_agenda_of && L.meetingName(x) === name).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 2);
    const nextM = L.upcoming({ body: m.body_id })[0] || null;
    const src = ids(TIMING, m.src, prior.map((x) => x.src), nextM && nextM.src);
    const atNext = prior.length && prior.every((x) => { const after = I.all.filter((y) => y.body_id === x.body_id && y.date > x.date).sort((a, b) => (a.date < b.date ? -1 : 1))[0]; return after && after.date === x.minutes_on_agenda_of; });
    if (atNext) {
      /* rule 49: no "Next meeting:" label in running text; the date joins the sentence */
      /* OWN-O41, rule 61: the fact, with its basis (its last meetings' minutes) behind the source mark */
      const nx = nextM ? `, ${L.date(nextM.date)}` : "";
      return { text: `Minutes expected at the next meeting${nx}.`, src };
    }
    /* exact or absent (rule 40): no method sentence when the record has no pattern; the label alone says it */
    return { text: "", src: ids(m.src) };
  };

  /* ---------- members, from rosters and named roll calls ---------- */
  const slug = (name) => String(name || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  L.slug = slug;
  let MEM = null;
  /* Keller (provenance): a member is one name on one board. Two rosters that print the same name are two people
     unless the record ties them, so nothing joins them. The id is the name's slug ("jeff-terry"); a name that sits
     on more than one board adds the board's short name ("justin-keller-city-council"), so each page shows one seat. */
  L.members = () => {
    const I = L.index();
    if (MEM && MEM.key === I.key) return MEM.map;
    const byKey = new Map();
    const get = (name, b) => {
      const k = `${b ? b.id : ""}|${slug(name)}`;
      if (!byKey.has(k)) byKey.set(k, { slug: slug(name), name, body: b || null, seats: [], votes: [] });
      return byKey.get(k);
    };
    for (const b of I.full.values()) for (const r of b.roster || []) get(r.name, b).seats.push({ body: b, role: r.role || null, seat: r.seat || null, src: ids(b.roster_src, b.src) });
    for (const it of I.items.values()) for (const v of it.roll_call || []) if (v && v.name) get(v.name, L.body(it._m && it._m.body_id)).votes.push({ item: it, position: v.position });
    const names = new Map();
    for (const p of byKey.values()) names.set(p.slug, (names.get(p.slug) || 0) + 1);
    const map = new Map();
    for (const p of byKey.values()) {
      p.votes.sort((a, b) => (dayOf(b.item) < dayOf(a.item) ? -1 : dayOf(b.item) > dayOf(a.item) ? 1 : (a.item.agenda_order || 0) - (b.item.agenda_order || 0)));
      p.id = names.get(p.slug) > 1 && p.body ? `${p.slug}-${slug(L.short(p.body))}` : p.slug;
      map.set(p.id, p);
    }
    MEM = { key: I.key, map, byKey };
    return map;
  };
  /* by id, or by name on one board: L.member("jeff-terry"), L.member("Justin Keller", board) */
  L.member = (s, b) => {
    const map = L.members();
    if (b) return MEM.byKey.get(`${b.id}|${slug(s)}`) || null;
    return map.get(String(s || "")) || map.get(slug(s)) || null;
  };
  L.memberId = (name, b) => { const p = L.member(name, b); return p ? p.id : slug(name); };
  L.initials = (name) => String(name || "").split(/\s+/).filter(Boolean).map((w) => w[0]).filter((c) => /[A-Za-z]/.test(c)).slice(0, 2).join("").toUpperCase();
  L.seatOn = (name, b) => { const p = b ? L.member(name, b) : null; return (p && p.seats.find((x) => x.body.id === b.id)) || null; };

  /* ---------- item follows: the shared follow store (SG.db.follow with an sq-item: ref) ---------- */
  const IF_KEY = "local_item_follows";
  const itemRef = (id) => `sq-item:${id}`;
  /* one-time move of follows kept in the old lane store into SG.db.follow, so Saved and Team list them */
  const migrate = () => {
    const old = SG.store.get(IF_KEY, null);
    if (!Array.isArray(old) || !old.length || !(SG.db && SG.db.follow)) return;
    for (const id of old) if (typeof id === "string" && !SG.db.followLevel(itemRef(id))) SG.db.follow(itemRef(id), "All");
    SG.store.set(IF_KEY, []);
  };
  L.itemRef = itemRef;
  L.itemFollowed = (id) => { migrate(); const lv = SG.db && SG.db.followLevel ? SG.db.followLevel(itemRef(id)) : null; return lv === "All" || lv === "Major"; };
  L.itemFollows = () => { migrate(); return ((SG.db && SG.db.follows && SG.db.follows()) || []).filter((f) => /^sq-item:/.test(f.ref)).map((f) => f.ref.slice(8)); };
  /* SG.db.follow holds the state (it emits "follows", so Saved, Team and this page repaint); the toast
     says "this item" because an item's full title is too long for a toast */
  L.followItem = (id, on, o = {}) => {
    migrate();
    if (!(SG.db && SG.db.follow)) return false;
    const ref = itemRef(id);
    const prev = SG.db.followLevel(ref);
    SG.db.follow(ref, on ? "All" : "Off");
    if (ui.toast) ui.toast(on ? "Following this item" : "Stopped following this item", { icon: on ? "bell" : "less", src: [ref], from: o.from, near: o.from && o.from.closest ? o.from.closest("section, .local-acts") || o.from : undefined, undo: () => SG.db.follow(ref, prev) });
    if (SG.emit) SG.emit("action", { act: "follow", ref, level: on ? "All" : "Off", prev });
    return !!on;
  };

  /* ---------- calendar, directions ---------- */
  L.directions = (loc) => (loc ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(/russellville/i.test(loc) ? loc : `${loc}, Russellville, Arkansas`)}` : null);
  L.ics = (m) => {
    const e = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
    const utc = (t) => new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//StateGov//Local//EN", "CALSCALE:GREGORIAN", "BEGIN:VEVENT", `UID:${m.id}@app.stategov.io`, `DTSTAMP:${utc(Date.now())}`];
    if (m.starts_at) lines.push(`DTSTART:${utc(ms(m.starts_at))}`);
    else lines.push(`DTSTART;VALUE=DATE:${m.date.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${SG.time.ymd(ms(noon(m.date)) + 864e5).replace(/-/g, "")}`);
    lines.push(`SUMMARY:${e(L.meetingName(m))}`);
    if (m.location) lines.push(`LOCATION:${e(m.location)}`);
    const desc = [m.starts_at ? null : m.time_note || "Time not posted", PUBLIC(m.agenda_url) ? `Agenda: ${m.agenda_url}` : null].filter(Boolean).join("\n");
    if (desc) lines.push(`DESCRIPTION:${e(desc)}`);
    lines.push("END:VEVENT", "END:VCALENDAR");
    return lines.join("\r\n") + "\r\n";
  };

  /* ================================ helpers ================================ */

  /* one mark per board that a stranger reads, drawn filled (never a hollow box or ring): city hall for
     the council, a house for planning, a gavel for the quorum court, a mortarboard for the school board,
     a drop for water and sewer, the capitol dome for the state */
  const GLYPH = {
    city: '<path d="M8 1.4 14.8 5.3v1.1H1.2V5.3Z"/><path d="M2.5 7.3h1.7v5.3H2.5Zm3.1 0h1.7v5.3H5.6Zm3.1 0h1.7v5.3H8.7Zm3.1 0h1.7v5.3h-1.7Z"/><path d="M1.2 13.2h13.6v1.6H1.2Z"/>',
    plan: '<path d="M8 1.6 14.4 7v7.4H9.8v-4.2H6.2v4.2H1.6V7Z"/>',
    county: '<path d="M6.1 1.3 10.6 5.8 8.4 8 3.9 3.5Z"/><path d="M8.9 6.7 10 5.6l4.9 4.9-1.1 1.1Z"/><path d="M1.4 12.9h7.4v1.8H1.4Z"/>',
    schools: '<path d="M8 2.2 15.6 5.8 8 9.4.4 5.8Z"/><path d="M3.6 7.6 8 9.7l4.4-2.1v3.1c0 1.2-2 2.4-4.4 2.4s-4.4-1.2-4.4-2.4Z"/><path d="M13.6 6.6h.9v4.6h-.9Z"/>',
    water: '<path d="M8 1.5C8 1.5 3 7.1 3 10.2a5 5 0 0 0 10 0C13 7.1 8 1.5 8 1.5Z"/>',
    state: '<path d="M7.5.8h1v2h-1Z"/><path d="M4.1 7.2a3.9 3.9 0 0 1 7.8 0Z"/><path d="M3.2 7.8h9.6v1.3H3.2Z"/><path d="M4 9.6h1.5v3.3H4Zm3.25 0h1.5v3.3h-1.5Zm3.25 0H12v3.3h-1.5Z"/><path d="M1.8 13.3h12.4v1.5H1.8Z"/>',
  };
  ui.localGlyph = (kind, o = {}) => {
    const shape = SHAPE[kind] || (GLYPH[kind] ? kind : SHAPE[kindOf(kind)] || "city");
    const a11y = o.label ? ` role="img" aria-label="${esc(o.label)}"` : ' aria-hidden="true"';
    return `<svg class="local-glyph${o.cls ? " " + esc(o.cls) : ""}" viewBox="0 0 16 16" data-shape="${shape}"${a11y} focusable="false">${GLYPH[shape]}</svg>`;
  };
  const PIN = '<svg class="local-pin" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 1.4a4.6 4.6 0 0 0-4.6 4.6c0 3.5 4.6 8.6 4.6 8.6s4.6-5.1 4.6-8.6A4.6 4.6 0 0 0 8 1.4Zm0 6.3a1.7 1.7 0 1 1 0-3.4 1.7 1.7 0 0 1 0 3.4Z"/></svg>';
  ui.localPin = () => PIN;

  /* S6: narrow to one board; the chip names the board and carries its glyph */
  ui.localChips = (sel, o = {}) => {
    const I = L.index(), cur = sel ? L.body(sel) : null;
    const base = o.base || "#/local";
    const chip = (href, label, on, glyph, src) => on && href === base
      ? `<span class="sg-chip sg-chip--on local-chip" aria-current="true"${tagA(src)}${src ? "" : " data-ui"}>${glyph || ""}<span>${esc(label)}</span></span>`
      : `<a class="sg-chip${on ? " sg-chip--on" : ""} local-chip" href="${esc(on ? base : href)}"${on ? ` aria-current="true" title="Show all boards"` : ""}${tagA(src)}${src ? "" : " data-ui"}>${glyph || ""}<span>${esc(label)}</span></a>`;
    return `<nav class="local-chips" aria-label="Boards">${chip(base, "All boards", !cur, "", null)}` +
      I.bodies.map((b) => chip(`#/local?body=${encodeURIComponent(b.slug)}`, L.short(b), !!cur && cur.id === b.id, ui.localGlyph(b.kind), b.src)).join("") + `</nav>`;
  };

  /* S3 and S4: the week as seven days; today is the filled ink tile, past days read quieter by weight, each meeting is its glyph */
  ui.localWeek = (week, o = {}) => {
    const w = week || L.week(o);
    const day = (d) => {
      /* meetings at the same time share one time label: the glyphs sit side by side above it */
      const groups = new Map();
      for (const m of d.meetings) {
        const k = m.starts_at ? SG.time.clock(m.starts_at).replace(/:00(?= )/, "") : "Time not posted";
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(m);
      }
      /* the posted time sits under the day on one line ("5:30 PM", a no-break space); the rows below name the meetings */
      /* o.times false (the hero, rule 66): the rows under the strip say each day and time, so a meeting day carries one
         glyph per meeting and no time */
      if (o.times === false) {
        const gl = d.meetings.length ? `<span class="local-mark-g local-mark-g--glyphs"${srcA(...d.meetings.map((m) => m.src))}>${d.meetings.map((m) => ui.localGlyph(kindOf(m))).join("")}</span>` : "";
        return dayLi(d, gl);
      }
      const marks = [...groups].map(([t, ms]) => {
        const c = t.match(/^(.*)\s(AM|PM)$/);
        const inner = c ? `<span class="local-mark-c">${esc(c[1])}</span>\u00a0<span class="local-mark-ap">${c[2]}</span>` : esc(t);
        return `<span class="local-mark-g"><span class="local-mark-t${c ? "" : " local-mark-t--none"}"${srcA(...ms.map((m) => [m.src, m.time_src]).flat())}>${inner}</span></span>`;
      }).join("");
      return dayLi(d, marks);
    };
    const dayLi = (d, marks) => {
      const name = weekday(d.ms);
      const aria = `${name}, ${md(d.ms)}${d.today ? ", today" : ""}${d.meetings.length ? `: ${plural(d.meetings.length, "meeting")}` : ""}`;
      return `<li class="local-day"${d.today ? " data-today" : ""}${d.past ? " data-past" : ""}${d.meetings.length ? " data-has" : ""} aria-label="${esc(aria)}">` +
        `<span class="local-day-w" data-src="${CLOCK}" aria-hidden="true"><span class="local-day-long">${esc(SG.time.day(d.ms))}</span><span class="local-day-short">${esc(name.charAt(0))}</span></span>` +
        `<span class="local-day-n" data-src="${CLOCK}" aria-hidden="true">${esc(fDayN.format(new Date(d.ms)))}</span>` +
        `<span class="local-day-m">${marks}</span></li>`;
    };
    return `<ol class="local-week" aria-label="This week, ${esc(md(w.days[0].ms))} to ${esc(md(w.days[6].ms))}">${w.days.map(day).join("")}</ol>`;
  };

  /* S4 and S15: one meeting as a row: when, which board, where, directions, how many items */
  ui.localMeetRow = (m, o = {}) => {
    const href = m.detail === false || (m.lite && m.lite.detail === false) ? m.route : `#/local/meeting/${m.id}`;
    const n = now(), today = SG.time.ymd(n);
    /* rule 26: local dates read "Thu, May 7" (with the time beside them), so every Next carries its date */
    const when = m.date === today ? "Tonight" : `${SG.time.day(noon(m.date))}, ${md(noon(m.date))}`.replace(/ /g, "\u00a0");
    /* rule 49: the date and time read as one ("Thu, May 7, 5:30 PM"); the time stacks under the date. An unknown time
       ("Time not posted") goes with the place in the main column, so the date column keeps one width (OWN-O42) */
    const time = m.starts_at ? `<span class="vh">, </span><time class="local-mrow-c" datetime="${esc(new Date(ms(m.starts_at)).toISOString())}">${esc(clk(m.starts_at))}</time>` : "";
    const noTime = m.starts_at ? "" : `<span class="local-mrow-p">${ui.unknown(String(m.time_note || m.time_text || "Time not posted").replace(/\.$/, ""), { src: m.src })}</span>`;
    const journalOnly = !!(m.future && m.items_from === "journal");
    const count = journalOnly ? null : m.items ? m.items.length : m.counts ? m.counts.items : null;
    const nItems = count != null && m.detail !== false
      ? `<span class="local-mrow-n"${tagA(L.postSrc(m))}>${esc(m.future ? `${count}\u00a0agenda ${count === 1 ? "item" : "items"}` : plural(count, "item"))}</span>`
      : m.future && (journalOnly || m.detail === false) ? `<span class="local-mrow-n">${ui.unknown("Agenda not posted", { src: m.src })}</span>` : "";
    const place = m.location ? `<span class="local-mrow-p"${srcA(m.src)}>${PIN}<span>${esc(m.location).replace(/ (\S+)$/, "\u00a0$1")}</span></span>` : `<span class="local-mrow-p">${ui.unknown("Place not posted", { src: m.src })}</span>`;
    const dir = m.location && o.directions !== false && m.date >= today ? `<a class="local-dir" href="${esc(L.directions(m.location))}" target="_blank" rel="noopener noreferrer" data-ui>Directions${ui.icon("chev-r")}</a>` : "";
    const here = (() => { try { return typeof location !== "undefined" && decodeURIComponent(location.hash.split("?")[0]) === href; } catch (e) { return false; } })();
    /* o.facts: the meeting's own page already says the board, day and time above it; keep the place, the count and directions */
    if (o.facts) {
      /* o.count false: the page's agenda section already counts the items (rule 57, said once) */
      /* rule 58 (r5w2): Directions follows the place it leads to, so it never wraps alone after the count */
      /* o.place false: the page's Take part step already gives the place and Directions (rule 56, said once) */
      return `<div class="local-mrow local-mrow--facts${o.glass ? " local-mrow--glass" : ""}"${srcA(m.src)}>${o.place === false ? "" : place}${dir}` +
        `${o.count === false ? "" : nItems}</div>`;
    }
    const nameIn = `${ui.localGlyph(kindOf(m))}<span>${esc(L.keepLast(o.name ? L.meetingName(m) : L.short(m)))}</span>`;
    /* in the hero the name is the board's, so it opens the board; the day and time open the meeting */
    const bd0 = o.glass && !o.name && !here ? L.body(m.body_id) : null;
    /* on the board's own page its name would link to itself (no self-links); there the name opens the meeting */
    const bdHref = bd0 && (bd0.route || `#/local/${bd0.slug}`);
    const bd = bd0 && !(() => { try { return typeof location !== "undefined" && decodeURIComponent(location.hash.split("?")[0]) === bdHref; } catch (e) { return false; } })() ? bd0 : null;
    /* o.when false (rule 66): the hero's headline already says the shared day and time, so the row names the board and
       place only, and its name opens the meeting */
    if (o.when === false) {
      return `<div class="local-mrow local-mrow--nowhen${o.glass ? " local-mrow--glass" : ""}"${here ? "" : ` data-href="${esc(href)}"`}${srcA(m.src, m.time_src)}>` +
        `<span class="local-mrow-main">${here ? `<span class="local-mrow-name"${tagA(m.src)}>${nameIn}</span>` : `<a class="local-mrow-name" href="${esc(href)}"${tagA(m.src)}>${nameIn}</a>`}${noTime}${place}</span>` +
        `<span class="local-mrow-side">${nItems}${dir}</span></div>`;
    }
    const whenIn = `<b${tagA(m.src, CLOCK)}>${esc(when)}</b>${time}`;
    return `<div class="local-mrow${o.glass ? " local-mrow--glass" : ""}"${here ? "" : ` data-href="${esc(href)}"`}${srcA(m.src, m.time_src)}>` +
      (bd ? `<a class="local-mrow-when" href="${esc(href)}"${tagA(m.src)}>${whenIn}</a>` : `<span class="local-mrow-when">${whenIn}</span>`) +
      `<span class="local-mrow-main">${here ? `<span class="local-mrow-name"${tagA(m.src)}>${nameIn}</span>` : bd ? `<a class="local-mrow-name" href="${esc(bd.route || `#/local/${bd.slug}`)}"${tagA(bd.src)}>${nameIn}</a>` : `<a class="local-mrow-name" href="${esc(href)}"${tagA(m.src)}>${nameIn}</a>`}` +
      `${noTime}${place}</span>` +
      `<span class="local-mrow-side">${nItems}${dir}</span></div>`;
  };

  /* S1 to S4: the walnut hero; the place pill opens the switcher */
  ui.localLead = (view, o = {}) => {
    const v = view || L.lead(o);
    const place = o.place === undefined ? db(() => SG.db.local.place, null) : o.place;
    const pill = place
      ? `<button class="local-pill" type="button" data-act="local-place" aria-haspopup="dialog"${tagA(place.src)}>${PIN}<span>${esc(place.name)} · ${esc(place.county)}</span>${ui.icon("chev")}</button>`
      : `<button class="local-pill" type="button" data-act="local-place" aria-haspopup="dialog" data-ui>${PIN}<span>Add a place</span>${ui.icon("chev")}</button>`;
    const w = v.week;
    /* rule 56: narrowed to one board, the phone bar already names it ("School board"), so the scope line says the board
       only on desktop, where the top bar carries no title; the phone line reads "This week · May 4 to May 10" */
    /* r6: narrowed to one board, the headline already names it ("No school board meeting this week"), so the scope line
       carries the week only, at every width */
    const kick = `This week · ${md(w.days[0].ms)} to ${md(w.days[6].ms)}`;
    /* rule 68 (r6): on the home view the headline is the card's, not the page's: an h2, so the desktop top bar keeps the
       page name ("Local", rule 27) and the phone bar keeps its large title. Narrowed to a board, the h1 names the page */
    const hx = v.b ? "h1" : "h2";
    return `<section class="local-lead sg-field sg-field--walnut" aria-label="This week in ${esc(place ? place.name : "your place")}">` +
      `<div class="local-lead-top">${pill}</div>` +
      `<p class="local-kick"${tagA(CLOCK)}>${esc(kick)}</p>` +
      `<${hx} class="local-h1"${tagA(v.h1.src)}>${esc(L.keep(v.h1.text))}</${hx}>` +
      (v.say.text ? `<p class="local-say"${tagA(v.say.src)}>${esc(v.say.text)}</p>` : "") +
      ui.localWeek(w, { times: !v.rows.length }) +
      (v.rows.length ? `<div class="local-next"><p class="local-next-h" data-ui>${esc(v.rowsLabel)}</p>${v.rows.map((m) => ui.localMeetRow(m, { glass: true, when: !v.shared })).join("")}</div>` : "") +
      `</section>`;
  };

  /* S7: a decided or upcoming item as a feed row; the kicker carries the board glyph */
  /* inside one meeting every date tile says the same day, so the tile carries the item number */
  const tileFor = (it, o) => {
    const t = L.tile(it);
    if (!o.numbered || !t || t.kind !== "date") return t;
    const n = it.number;
    return n ? { kind: "date", tone: t.tone, month: "Item", day: String(n), src: ui.ids(it.src).filter((i) => !/^gen:/.test(i)).join(" ") || t.src } : t;
  };
  ui.localItemRow = (it, o = {}) => {
    const m = it._m || {}, t = L.title(it), r = L.reason(it);
    const html = ui.row({
      kicker: { text: o.kick === false ? "" : o.kick || L.short(m), tick: "walnut", src: m.src },
      href: it.route || `#/local/item/${it.id}`,
      title: { ...t, text: L.keepLast(t.text) }, src: ids(t.src, it.outcome && it.outcome.src),
      reason: r, tile: tileFor(it, o), isNew: !!o.isNew,
      /* a long posted title stops at three lines (kit-ui's clamp; the full title stays in its title attribute). A rewritten
         (generated) title is written short and shows whole, so its quiet end mark is never cut (rule 49) */
      clamp: isGen(t.src) ? undefined : 3,
      /* the Generated mark belongs to the rewritten title, not to the vote beside it: ui.row puts it after the title */
      titleFlag: isGen(t.src) ? "generated" : undefined,
    });
    let out = html.replace('<i class="sg-tick sg-tick--walnut" aria-hidden="true"></i>', ui.localGlyph(kindOf(m), { cls: "local-glyph--kick" }));
    /* rules 40 and 49: one placement for the Generated mark, the quiet end mark after the rewritten title's last word,
       at every width (never a leading chip) */
    /* the mark keeps the title's last word with it (never alone on a line: "preservation Generated"); only that one word,
       so a long last pair ("historic preservation") can still break before it and never runs past the column at 360 */
    if (isGen(t.src)) {
      const f = ` ${ui.flag("generated")}</h3>`, i = out.indexOf(f);
      if (i >= 0) {
        const head = out.slice(0, i), j = Math.max(head.lastIndexOf(" "), head.lastIndexOf("\u00a0"), head.lastIndexOf(">"));
        /* r6w2 (rule 58, local-scrolled@360): when the last two words are long ("historic preservation"), they plus the
           mark outrun a 360 column, so the pair is bound as one unit and the mark may take the next line on its own;
           the title's last line then always holds two words */
        const k = j > 0 && head[j] !== ">" ? Math.max(head.lastIndexOf(" ", j - 1), head.lastIndexOf(">", j - 1)) : -1;
        const pair = k >= 0 ? head.slice(k + 1, j) + " " + head.slice(j + 1) : "";
        if (pair.length > 16 && !/[<>]/.test(pair)) out = head.slice(0, k) + (head[k] === ">" ? ">" : " ") + `<span class="local-nw">${pair}</span> ${ui.genMark()}</h3>` + out.slice(i + f.length);
        else out = head.slice(0, j) + (head[j] === ">" ? ">" : " ") + `<span class="local-nw">${head.slice(j + 1)} ${ui.genMark()}</span></h3>` + out.slice(i + f.length);
      }
    }
    /* rule 58: a rewritten title shows whole at every width, its end mark with it. The row title's base two-line stop cut
       "Voted to spend $26,912.50 on the Spring Stipend for..." at 360, so the title takes kit-ui's clamp variant with no
       line count (--clamp:none) and wraps to its whole length */
    if (isGen(t.src)) out = out.replace('<h3 class="sg-row-h"', '<h3 class="sg-row-h sg-row-h--clamp local-row-h" style="--clamp:none"');
    /* rule 58: on the phone a posted title shows whole too (no three-line stop and ellipsis at 390 or 360: local.css sets
       --local-clamp to none there); the desktop column keeps the three-line stop, the full title in its title attribute */
    /* r6: rule 58 holds on desktop too: a posted title runs to its whole length, never stopped at three lines */
    else out = out.replace('<h3 class="sg-row-h sg-row-h--clamp" style="--clamp:3"', '<h3 class="sg-row-h sg-row-h--clamp local-row-h" style="--clamp:none"');
    /* in a feed of many boards the kicker is the board, one tap away (not on the board's own page: no self-links) */
    const bd = !o.numbered && !o.kick && o.kick !== false && o.board !== false ? L.body(m.body_id) : null;
    if (bd) out = wrapSpan(out, '<span class="sg-kind"', `<a class="local-kick-a" href="${esc(bd.route || `#/local/${bd.slug}`)}"${tagA(bd.src)}>`, "</a>");
    return out;
  };
  /* wrap the first span that starts with head (and its nested spans) in a link */
  const wrapSpan = (html, head, open, close) => {
    const i = html.indexOf(head);
    if (i < 0) return html;
    const re = /<span\b|<\/span>/g;
    re.lastIndex = i + 5;
    let depth = 1, mm;
    while ((mm = re.exec(html))) {
      depth += mm[0] === "</span>" ? -1 : 1;
      if (!depth) { const end = mm.index + 7; return html.slice(0, i) + open + html.slice(i, end) + close + html.slice(end); }
    }
    return html;
  };

  /* S10 and S11: the outcome in display type, or the honest state when there is none */
  const SEAL = {
    passed: ui.icon("check"), failed: ui.icon("x"), tabled: ui.icon("pause"), reading: ui.icon("doc"),
    see: ui.icon("doc"), pending: ui.icon("clock"), upcoming: ui.icon("calendar"),
  };
  ui.localVerdict = (it, o = {}) => {
    const st = L.state(it), out = it.outcome || {}, m = it._m || {};
    const after = L.after(m);
    let label, kind = [], date = "", extra = "";
    if (st === "upcoming") {
      label = it.kind === "vote" ? "Up for a vote" : "On the agenda";
      /* rule 57 (one date per item): o.date false when the page's head already names the meeting and its day */
      date = o.date === false ? "" : m.starts_at ? whole(SG.time.dateTime(m.starts_at)) : L.date(m.date);
    } else if (st === "pending") {
      label = "Outcome not posted\u00a0yet";
      const note = L.pendingNote(m);
      extra = note.text ? `<p class="local-verdict-n"${tagA(note.src)}>${esc(note.text)}</p>` : "";
      date = o.date === false ? "" : `Met ${L.date(m.date)}`;
    } else {
      label = L.said(out.label || cap(out.status || "See the record")) || "See the minutes";
      if (VK[out.vote_kind]) kind.push(VK[out.vote_kind]);
      if (Number.isFinite(out.abstain)) kind.push(`${out.abstain} abstained`);
      if (Number.isFinite(out.absent)) kind.push(`${out.absent} absent`);
      date = out.decided_on && (o.date !== false || out.decided_on !== m.date) ? `Decided ${L.date(out.decided_on)}` : o.date === false ? "" : `Met ${L.date(m.date)}`;
      /* o.motion false: the page's headline already states the decision in the record's words (rule 49, said once) */
      const motion = o.motion === false ? "" : L.motionOnly(out.motion_as_written);
      if (motion) extra += `<div class="local-motion"><p class="local-motion-k" data-ui>Motion</p><p class="local-motion-q"${tagA(out.src)}>${esc(motion)}</p></div>`;
      /* rule 61 (r5w2): the fact, never why the link is missing; the timing basis sits behind the source mark */
      if (after) extra += `<p class="local-verdict-n"${tagA(TIMING, m.src)}>${esc("Minutes not approved yet.")}</p>`;
    }
    return `<section class="local-verdict sg-field sg-field--walnut" data-state="${st}"${srcA(out.src, m.src)}>` +
      `<div class="local-verdict-top"><span class="local-seal" aria-hidden="true">${SEAL[st] || SEAL.see}</span>` +
      `<div class="local-verdict-t"><p class="local-verdict-l"${tagA(st === "pending" || st === "upcoming" ? null : out.src)}>${esc(label)}</p>` +
      (kind.length ? `<p class="local-verdict-k"${tagA(out.src, st === "upcoming" ? m.src : null)}>${esc(kind.join(" · "))}</p>` : "") + `</div></div>` +
      (date ? `<p class="local-verdict-d"${tagA(out.decided_on ? out.src : m.src)}>${esc(date)}</p>` : "") + extra + `</section>`;
  };

  /* S10: how each member voted, only on a recorded pass or fail */
  const POS = { yes: ["Yes", "check"], no: ["No", "x"], abstain: ["Abstained", null], absent: ["Absent", null], present: ["Present", null], recused: ["Recused", null], not_voting: ["Not voting", null], excused: ["Excused", null] };
  ui.localRoll = (it, o = {}) => {
    if (!it) return "";
    const st = L.state(it), out = it.outcome || {}, m = it._m || {};
    if (!it.roll_call || !it.roll_call.length || (st !== "passed" && st !== "failed")) return "";
    const b = L.body(m.body_id);
    const cells = it.roll_call.map((v) => {
      const p = POS[v.position] || [cap(String(v.position || "Not recorded").replace(/_/g, " ")), null];
      const seat = L.seatOn(v.name, b);
      return `<li class="local-voter" data-pos="${esc(v.position || "none")}"><a class="local-voter-a" href="#/local/member/${esc(L.memberId(v.name, b))}"${tagA(out.src)}>` +
        `<span class="local-ini" aria-hidden="true">${esc(L.initials(v.name))}</span>` +
        `<span class="local-voter-t"><span class="local-voter-n">${esc(v.name)}</span>${seat && seat.seat ? `<span class="local-voter-s"${tagA(seat.src)}>${esc(seat.seat)}</span>` : ""}</span>` +
        `<span class="local-pos">${p[1] ? ui.icon(p[1]) : ""}<span>${esc(p[0])}</span></span></a></li>`;
    }).join("");
    return `<section class="local-roll" aria-label="Roll call"${srcA(out.src)}><h2 class="sg-sec local-h2" data-ui>How each ${esc(L.noun(m))} voted</h2>` +
      `<ul class="local-voters">${cells}</ul></section>`;
  };

  /* S8: every amount as the record prints it; never added up */
  ui.localMoney = (it, o = {}) => {
    const money = ((it && it.money) || []).filter((x) => x && x.as_written);
    if (!money.length) return "";
    const src = rec(it.src);
    /* the record clips context mid-word; show whole words only */
    const whole = (c) => String(c).replace(/^(?:\u2026|\.\.\.)\S*\s+/, "\u2026").replace(/\s+\S*(?:\u2026|\.\.\.)$/, "\u2026");
    return `<section class="local-money"${srcA(src)}><h2 class="sg-sec local-h2" data-ui>${money.length > 1 ? "Amounts as printed" : "Amount as printed"}</h2><ul class="local-amts">` +
      money.map((x) => `<li class="local-amt"><span class="local-amt-n"${tagA(src)}>${esc(x.as_written)}</span>${x.context ? `<span class="local-amt-c"${tagA(src)}>${esc(whole(x.context))}</span>` : ""}</li>`).join("") +
      `</ul></section>`;
  };

  /* S13: the documents behind a fact, with the receipts the record has */
  const DOCK = { agenda: "Agenda", minutes: "Minutes", video: "Video", agenda_packet: "Board packet" };
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
  ui.localSources = (x, o = {}) => {
    const isMeeting = !!(x && (x.items || x.lite) && !x.meeting_id);
    const m = isMeeting ? x : (x && x._m) || {};
    const docs = isMeeting ? L.meetingDocs(m) : L.docs(x);
    const recId = rec(x && x.src)[0] || rec(m.src)[0] || null;
    const after = L.after(m);
    /* FC25, FC26 (rule 57): an agenda with no posting date carries the record's posting note behind its own source
       mark and in All sources; nothing new prints */
    const post = postUnknown(m) ? m.posting_src || null : null;
    const rows = docs.map((d) => `<a class="local-srow" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer"${srcA(recId, /^agenda/.test(d.kind || "") ? post : null)}>` +
      `<span class="local-srow-k">${esc(DOCK[d.kind] || cap(d.kind || "Source"))}</span><span class="local-srow-t">${esc(d.title || DOCK[d.kind] || "Document")}</span>` +
      `<span class="local-srow-u">${esc(hostOf(d.url))}${d.note ? ` · ${esc(d.note)}` : ""}</span>${ui.icon("link")}</a>`).join("");
    const afterRow = after ? `<div class="local-srow local-srow--off"${tagA(TIMING, m.src)}><span class="local-srow-k">Minutes</span><span class="local-srow-t">Not approved yet</span><span class="local-srow-u">Not linked</span></div>` : "";
    const ids2 = ids(x && x.src, x && x.title_src, x && x.outcome && x.outcome.src, m.src, m.time_src, post, after ? TIMING : null);
    return `<section class="local-srcs"${srcA(recId, post)}><h2 class="sg-sec local-h2" data-ui>Source</h2>` +
      (rows || afterRow ? `<div class="local-srows">${rows}${afterRow}</div>` : `<p class="local-quiet">${ui.unknown("No public document is linked for this", { src: recId })}</p>`) +
      ui.button("All sources", { kind: "quiet", size: "s", icon: "sources", attrs: `data-act="sources" data-ids="${esc(ids2.join(" "))}"` }) + `</section>`;
  };

  /* S1 and S2: the place switcher, a popover on desktop and a sheet on the phone */
  ui.localPlace = (o = {}) => {
    const town = db(() => SG.lane.onboarding.town(), null) || db(() => SG.db.local.place, null);
    const cur = o.place !== undefined ? o.place : db(() => SG.lane.onboarding.current().place, town);
    const src = town && town.src;
    const head = cur
      ? `<div class="local-place-cur"${tagA(src)}>${PIN}<span class="local-place-t"><b>${esc(cur.name)}</b><span>${esc(cur.county || "")}, Arkansas · ${esc(cur.zip || "")}</span></span>${ui.icon("check", "local-place-ok")}</div>`
      : `<div class="local-place-cur" data-ui>${PIN}<span class="local-place-t"><b>No place yet</b><span>Add a town to see its meetings</span></span></div>`;
    return `<div class="local-place">${head}` +
      `<form class="local-zip" data-local-zip novalidate><label class="local-zip-l" for="local-zip-in" data-ui>ZIP code</label>` +
      `<span class="local-zip-row"><input class="local-zip-in" id="local-zip-in" name="zip" inputmode="numeric" autocomplete="postal-code" maxlength="5" aria-describedby="local-zip-out">` +
      ui.button("Check", { kind: "secondary", size: "s", type: "submit" }) + `</span>` +
      `<span class="local-zip-out" id="local-zip-out" role="status" data-ui></span></form>` +
      (cur ? ui.button(`Remove ${cur.name}`, { kind: "quiet", size: "s", icon: "x", act: "local-place-off" })
        : town ? ui.button(`Add ${town.name}`, { kind: "primary", size: "s", icon: "plus", act: "local-place-on" }) : "") + `</div>`;
  };

  /* S20: follow a board, or every board in town */
  ui.localBoards = (o = {}) => {
    const I = L.index();
    const rows = I.bodies.filter((b) => !o.except || b.id !== o.except).map((b) => {
      const f = L.body(b.id) || b, on = L.following(f), nx = L.upcoming({ body: b.id })[0];

      return `<li class="local-board" data-ref="${esc(L.bodyRef(f))}"><a class="local-board-a" href="${esc(f.route || `#/local/${f.slug}`)}"${tagA(f.src)}>${ui.localGlyph(f.kind)}` +
        `<span class="local-board-t"><span class="local-board-n">${esc(L.keepLast(f.name || L.short(f)).replace(/School District/, "School\u00a0District"))}</span><span class="local-board-s"${tagA(nx && nx.src, nx && nx.time_src)}>${nx ? L.nextHtml(nx, { src: false }) : "No date posted"}</span>${nx ? L.postNote(nx, { cls: "local-next-post" }) : ""}</span></a>` +
        `<button class="local-follow" type="button" data-act="follow" data-val="${on ? "Off" : "All"}" aria-pressed="${on}" aria-label="${esc(`${on ? "Stop following" : "Follow"} ${f.name}`)}"${tagA(f.src)}>${ui.icon(on ? "check" : "plus")}<span>${on ? "Following" : "Follow"}</span></button></li>`;
    }).join("");
    /* the button names what it acts on: the listed boards you do not follow yet */
    const listed = I.bodies.filter((b) => !o.except || b.id !== o.except);
    const todo = listed.filter((b) => !L.following(L.body(b.id) || b));
    const label = todo.length === listed.length ? `Follow all ${plural(todo.length, "board")}` : `Follow ${todo.length} more ${todo.length === 1 ? "board" : "boards"}`;
    return `<ul class="local-boards">${rows}</ul>` +
      (!todo.length ? `<p class="local-quiet" data-ui>You follow every board here.</p>` : ui.button(label, { kind: "secondary", size: "s", icon: "plus", act: "local-follow-all", attrs: `data-ids="${esc(todo.map((b) => b.id).join(" "))}"`, src: todo.map((b) => (L.body(b.id) || b).src) }));
  };

  /* S12: the same matter across meetings; threads are written by the lane, so they carry the flag */
  ui.localThread = (th, o = {}) => {
    if (!th) return "";
    const steps = (th.steps || []).map((s) => {
      const href = s.in_detail && s.item ? `#/local/item/${s.item}` : null;
      const t = esc(s.item_title || s.meeting_title || "Item");
      const here = o.item && s.item === o.item;
      return `<li class="local-step"${here ? ' aria-current="step"' : ""}${srcA(s.src)}><span class="local-step-d">${esc(L.date(s.date))}</span>` +
        `<span class="local-step-b">${ui.localGlyph(kindOf(s.body ? { kind: (L.body(s.body) || {}).kind } : null) || "city")}<span>${esc(s.body ? L.short(L.body(s.body) || { name: s.body }) : "")}</span></span>` +
        `${href && !here ? `<a class="local-step-t" href="${esc(href)}">${t}</a>` : `<span class="local-step-t">${t}</span>`}` +
        `${s.outcome ? `<span class="local-step-o">${esc(L.said(s.outcome))}</span>` : s.future ? `<span class="local-step-o">Upcoming</span>` : ""}</li>`;
    }).join("");
    return `<div class="local-thread"${srcA(th.src)} data-mark-scope><p class="local-thread-h"><b>${esc(th.title || "Same matter")}</b>${genFlag(th.src)}</p>` +
      (th.about ? `<p class="local-quiet">${esc(th.about)}</p>` : "") + `<ol class="local-steps">${steps}</ol></div>`;
  };

  /* S14: how to take part, from what the record holds; the sign-up rules are not in it */
  ui.localTakePart = (it, o = {}) => {
    const m = (it && it._m) || it || {};
    if (!m || m.future === false || !L.upcoming({}).some((x) => x.id === m.id)) return "";
    const noAgenda = m.detail === false || m.items_from === "journal" || !(m.items || []).length;
    const pc = noAgenda ? null : (m.items || []).find((x) => /public comment|public hearing/i.test(`${x.title_as_posted || ""} ${x.title || ""}`));
    /* OWN-O46: only real steps are numbered; what the record lacks is one plain note under them */
    /* rule 66 (r6): the page's head already says the meeting's day and time (the item's meeting line, the meeting's
       hero), so the step names the place only; a time or place the record lacks is one plain note under the steps */
    /* o.place false: the meeting's own hero already gives the place and Directions, so Take part keeps what it adds */
    const steps = o.place === false ? [] : [`<span${tagA(m.src)}>Go to the meeting${m.location ? ` at ${esc(m.location)}` : ""}.</span>`];
    if (pc) steps.push(`<span${tagA(rec(pc.src))}>The agenda lists ${esc((pc.title_as_posted || pc.title || "").toLowerCase())}${pc.number ? ` as item ${esc(pc.number)}` : ""}.</span>`);
    /* OWN-O41, rule 61: facts only. A missing public comment item is said; how to sign up is not in the record, so
       nothing is said about it (exact or absent) */
    const gaps = [m.starts_at || o.place === false ? null : "Time not posted.", m.location || o.place === false ? null : "Place not posted.", pc ? null : noAgenda ? "Agenda not posted." : "No public comment item on the agenda."].filter(Boolean);
    const list = steps.length > 1
      ? `<ol class="local-take-l">${steps.map((x, i) => `<li class="local-take-i"><span class="local-take-n" aria-hidden="true">${i + 1}</span>${x}</li>`).join("")}</ol>`
      : steps.length ? `<p class="local-take-one">${steps[0]}</p>` : "";
    const dir = m.location && o.place !== false ? `<a class="local-dir local-dir--paper" href="${esc(L.directions(m.location))}" target="_blank" rel="noopener noreferrer" data-ui>Directions${ui.icon("chev-r")}</a>` : "";
    return `<section class="local-take"${srcA(m.src)}><h2 class="sg-sec local-h2" data-ui>Take part</h2>${list}` +
      (gaps.length ? `<p class="local-take-gap">${gaps.map((g) => ui.unknown(g, { src: L.postSrc(m) })).join(" ")}</p>` : "") + `${dir}</section>`;
  };

  /* S5: what changed since you last checked, by Today's own rule */
  ui.localSince = (info, o = {}) => {
    const s = info || L.since();
    if (s.at == null) return "";
    /* rule 58: the day keeps its time ("Tue 8:40 AM" never splits as "Tue" / "8:40 AM." at 360) */
    const when = String(SG.time.when(s.at)).replace(/ /g, "\u00a0");
    /* the last visit is the demo user's own setting (FC-34): cite it, not the clock */
    const lc = (SG.db.clock && SG.db.clock.last_checked_src) || [CLOCK];
    if (!s.list.length) return `<p class="local-since"${tagA(lc)}>${ui.icon("clock")}<span>No local meetings since you checked ${esc(when)}.</span></p>`;
    return `<p class="local-since" data-new${tagA(lc, s.list.map((x) => x.src))}>${ui.icon("clock")}<span>${esc(`${s.list.length} new since you checked ${when}`)}</span></p>`;
  };

  /* ---------- the master sheet: every helper with real records ---------- */
  const box = (inner, w = "390px") => `<div style="display:grid;gap:var(--s-3);width:min(100%,${w})">${inner}</div>`;
  const field = (inner, w = "390px") => `<div class="sg-field sg-field--walnut" style="border-radius:var(--r-card);padding:var(--s-5);width:min(100%,${w})">${inner}</div>`;
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    const anyItem = (f) => [...L.index().items.values()].find(f) || null;
    [
      { id: "local-glyph", group: "Atoms", name: "Level glyph", helper: "SG.ui.localGlyph · SG.ui.localPin",
        variants: ["city hall for the council", "house for planning", "gavel for the quorum court", "mortarboard for the school board", "drop for water and sewer", "capitol dome for the state", "place pin"],
        demo: () => `<div style="display:flex;gap:var(--s-4);align-items:center;font-size:var(--t-15)">${["council", "planning", "quorum court", "school board", "utility", "state"].map((k) => ui.localGlyph(k, { label: k })).join("")}<span style="width:var(--icon);height:var(--icon);display:inline-grid">${ui.localPin()}</span></div>` },
      { id: "local-chips", group: "Blocks", name: "Board chips", helper: "SG.ui.localChips",
        variants: ["all boards", "one board picked"],
        demo: () => box(ui.localChips(null) + ui.localChips("pope-county-quorum-court"), "640px") },
      { id: "local-week", group: "Blocks", name: "Week strip", helper: "SG.ui.localWeek",
        variants: ["today a filled ink tile", "past days quieter by weight", "a glyph per meeting"],
        demo: () => field(ui.localWeek(L.week({})), "640px") },
      { id: "local-lead", group: "Blocks", name: "Local hero", helper: "SG.ui.localLead · SG.lane.local.lead",
        variants: ["this week", "one board picked", "no meeting this week"],
        demo: () => box(ui.localLead(L.lead({})) + ui.localLead(L.lead({ body: "russellville-city-council" })), "720px") },
      { id: "local-meetrow", group: "Blocks", name: "Meeting row", helper: "SG.ui.localMeetRow",
        variants: ["glass on the field", "paper", "place not posted", "time not posted"],
        demo: () => { const up = L.upcoming({}); return box(field(up.slice(0, 2).map((m) => ui.localMeetRow(m, { glass: true })).join(""), "100%") + up.slice(-1).map((m) => ui.localMeetRow(m, { name: true })).join(""), "640px"); } },
      { id: "local-itemrow", group: "Blocks", name: "Local item row", helper: "SG.ui.localItemRow",
        variants: ["failed first", "split with tally", "unanimous check", "upcoming with money", "generated title"],
        demo: () => box(`<div class="sg-feed" data-mark-scope>${L.decided({}).slice(0, 3).map((it) => ui.localItemRow(it)).join("")}${(anyItem((it) => it.future && it.money && it.money.length) ? [anyItem((it) => it.future && it.money && it.money.length)] : []).map((it) => ui.localItemRow(it)).join("")}</div>`, "640px") },
      { id: "local-verdict", group: "Blocks", name: "Outcome", helper: "SG.ui.localVerdict",
        variants: ["passed by roll call", "failed", "outcome not posted yet", "up for a vote"],
        demo: () => box([anyItem((it) => it.roll_call && L.state(it) === "passed"), anyItem((it) => L.state(it) === "pending" && !fl(it, "housekeeping")), anyItem((it) => it.future && it.kind === "vote")].filter(Boolean).map((it) => ui.localVerdict(it)).join(""), "560px") },
      { id: "local-roll", group: "Blocks", name: "Roll-call grid", helper: "SG.ui.localRoll",
        variants: ["split school board vote", "unanimous quorum court vote"],
        demo: () => box(ui.localRoll(L.item("a5d5273e-40e3-482a-8211-593a60870d26") || anyItem((it) => it.roll_call)), "640px") },
      { id: "local-money", group: "Blocks", name: "Amounts as printed", helper: "SG.ui.localMoney",
        variants: ["one amount", "several amounts, never added up"],
        demo: () => box(ui.localMoney(anyItem((it) => it.money && it.money.length > 1) || anyItem((it) => it.money && it.money.length)), "560px") },
      { id: "local-sources", group: "Blocks", name: "Local source card", helper: "SG.ui.localSources",
        variants: ["agenda and minutes", "minutes after the clock, not linked", "board packet page"],
        demo: () => box(ui.localSources(L.item("54488ef6-47bb-47b8-985c-878d0089122a") || anyItem((it) => it.docs && it.docs.length)), "560px") },
      { id: "local-place", group: "Blocks", name: "Place switcher", helper: "SG.ui.localPlace",
        variants: ["current place", "zip check", "no place"],
        demo: () => box(ui.localPlace() + ui.localPlace({ place: null }), "360px") },
      { id: "local-boards", group: "Blocks", name: "Board follows", helper: "SG.ui.localBoards",
        variants: ["following", "not following", "follow all"],
        demo: () => box(ui.localBoards(), "360px") },
      { id: "local-thread", group: "Blocks", name: "Same matter", helper: "SG.ui.localThread",
        variants: ["steps across meetings, generated"],
        demo: () => box(ui.localThread((db(() => SG.db.local.threads(), []) || [])[0]), "560px") },
      { id: "local-take", group: "Blocks", name: "Take part", helper: "SG.ui.localTakePart",
        variants: ["public comment on the agenda", "no public comment item"],
        demo: () => box(ui.localTakePart(L.upcoming({}).find((m) => kindOf(m) === "school board") || L.upcoming({})[0]), "560px") },
      { id: "local-since", group: "Blocks", name: "Since you checked", helper: "SG.ui.localSince",
        variants: ["nothing new", "new meetings"],
        demo: () => box(ui.localSince() + ui.localSince({ at: SG.clock ? SG.clock.lastChecked : Date.now(), list: [{ src: CLOCK }] }), "560px") },
    ].forEach((e) => kit.add(e));
  }
})();
