/* Search lane: one field over the whole record.
   SG.shell.palette(q, {host, still}) is registered here, so Cmd-K, "/", the top bar field and the
   phone search circle all open this palette. The #/search page (surfaces/search.js) reuses the same rows.
   (The lane keeps its earlier name, SG.lane.ask, and its ask-* classes.)

   SG.lane.ask
     .search(q, {scope})         -> {q, scope, groups:[{id, label, labelSrc, flag, rows, note}], note, empty}
     .said(q, {limit})           -> transcript hits {total, hearings, hits:[{hearing, seg, at, route, src, ranges}]}
     .directory({limit})         -> legislators with confirmed moments, most moments first
     .scopes
   SG.ui helpers (kit entries below): askScopes, askRow, askResults.
   Rules kept here: transcript lines are never attributed to a speaker and never carry data-quote; quotes
   come only from confirmed speakers' moments; team notes show only in the Team group, marked Demo. */
(function () {
  "use strict";
  const SG = window.SG;
  if (!SG) return;
  const ui = (SG.ui = SG.ui || {});
  const lane = ((SG.lane = SG.lane || {}).ask = SG.lane.ask || {});
  const esc = (s) => SG.esc(s);
  const P = () => SG.prov || window.__PROV__ || {};
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("ask:", e && e.message); return fallback; }
  };
  const I = (name) => ui.icon(name);
  const enc = encodeURIComponent;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  /* entitlements: a row, action or scope that leads into a feature walled off for this org never shows */
  const ACT_KEY = { count: "whip", watch: "watch", clip: "clips", people: "people", committees: "committees" };
  const KIND_KEY = { bill: "bills", person: "people", committee: "committees", hearing: "hearings", said: "hearings", moment: "watch",
    watchlist: "watch_lists", note: "team", mate: "team" };
  /* a computed route names its feature too, so a row still hides before SG.features.routeAllowed loads */
  const ROUTE_KEY = [[/^#\/clips?\b/, "clips"], [/^#\/count\b/, "whip"], [/^#\/(watch|onair|catchup)\b/, "watch"],
    [/^#\/(feedback|reviews)\b/, "feedback"], [/^#\/(reports?|report-branding|session-report)\b/, "reports"], [/^#\/connect\b/, "connect_ai"],
    [/^#\/amendment(s|-alerts)\b/, "amendments"], [/^#\/(lists?|progress)\b/, "watch_lists"], [/^#\/calendar\b/, "calendar"], [/^#\/hearings?\b/, "hearings"],
    [/^#\/(alerts|inbox)\b/, "alerts"], [/^#\/team\b/, "team"], [/^#\/(people|legislator)\b/, "people"], [/^#\/committees?\b/, "committees"], [/^#\/bills?\b/, "bills"]];
  const routeCan = (h) => { const hit = h ? ROUTE_KEY.find(([re]) => re.test(String(h))) : null; return !hit || can(hit[1]); };
  const SCOPE_KEY = { bills: "bills", people: "people", committees: "committees", said: "hearings" };
  const rowOk = (r) => !!r && (!r.act || !ACT_KEY[r.act] || can(ACT_KEY[r.act])) && (!KIND_KEY[r.kind] || can(KIND_KEY[r.kind])) &&
    (!r.scope || !SCOPE_KEY[r.scope] || can(SCOPE_KEY[r.scope])) && (r.external || (allow(r.route) && routeCan(r.route)));

  /* ---------- provenance ---------- */
  const ids = (...xs) => {
    const out = [], seen = new Set(), p = P();
    const walk = (x) => {
      if (x == null || x === false) return;
      if (Array.isArray(x)) { x.forEach(walk); return; }
      if (typeof x === "object") { if (x.src) walk(x.src); return; }
      for (const id of String(x).split(/\s+/)) if (id && !seen.has(id) && p[id]) { seen.add(id); out.push(id); }
    };
    xs.forEach(walk);
    return out;
  };
  const kindOf = (id) => (P()[id] || {}).kind;
  const kindIn = (list) => (list.some((i) => kindOf(i) === "generated") ? "generated" : list.some((i) => kindOf(i) === "demo") ? "demo" : null);
  const noGen = (list) => list.filter((i) => kindOf(i) !== "generated");
  const attr = (list) => (list.length ? ` data-src="${esc(list.join(" "))}"` : "");
  /* data-src when the words come from the record, data-ui when they are the interface's own */
  const tag = (...xs) => { const l = ids(...xs); return l.length ? attr(l) : " data-ui"; };
  const srcOnly = (...xs) => attr(ids(...xs));
  const rawIds = (x) => [].concat(x || []).flatMap((v) => String(v).split(/\s+/)).filter(Boolean);

  /* ---------- time ---------- */
  const TZ = "America/Chicago";
  const fMD = new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric" });
  const noon = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d || "")) ? `${d}T12:00:00-05:00` : d);
  const md = (d) => fMD.format(new Date(SG.time.ms(noon(d))));
  const now = () => SG.clock.now();
  const past = (at) => at != null && at !== "" && SG.clock.isPast(at);
  const today = (d) => SG.time.ymd(noon(d)) === SG.time.ymd(now());
  const dayLabel = (d) => (today(d) ? "Today" : SG.time.date(noon(d)));
  const clock = (at) => SG.time.clock(at);
  const minute = () => Math.floor(now() / 60000);
  const t0 = (hid) => (hid ? `derived:t0-${String(hid).slice(0, 8)}` : null);

  /* ---------- text matching ---------- */
  const STOP = new Set(("a an and are as at be but by can could did do does for from had has have how i if in into is it its me my of on or our " +
    "so than that the their them then there these they this those to us was we were what when where which who whom whose why will with would you your " +
    "about any many much say said says show some tell").split(" "));
  /* curly apostrophes become straight ones, one character for one, so match offsets stay on the original text */
  const apos = (s) => String(s == null ? "" : s).replace(/[‘’ʼ]/g, "'");
  const words = (s) => apos(s).toLowerCase().replace(/[^a-z0-9$%.']+/g, " ").split(" ").map((w) => w.replace(/^[.'$]+|[.']+$/g, "")).filter(Boolean);
  const stem = (w) => (w.length > 4 && /(ss|x|z|ch|sh)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && /[^s']s$/.test(w) ? w.slice(0, -1) : w);
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const wordPat = (w) => (/^\d/.test(w) ? `(?<![\\w.])${reEsc(w)}(?![\\w])` : `\\b${reEsc(stem(w))}[\\w']*`);
  const BILL_PRE = { hb: "house bill", sb: "senate bill", hjr: "house joint resolution", sjr: "senate joint resolution", hr: "house resolution",
    sr: "senate resolution", hcr: "house concurrent resolution", scr: "senate concurrent resolution", hmr: "house memorial resolution", smr: "senate memorial resolution" };
  const LONG = Object.fromEntries(Object.entries(BILL_PRE).map(([k, v]) => [v, k]));
  const billIn = (q) => {
    const s = String(q || "");
    let m = s.match(/\b(hjr|sjr|hcr|scr|hmr|smr|hb|sb|hr|sr)\s*\.?\s*0*(\d{1,4})\b/i);
    if (m) return { pre: m[1].toLowerCase(), num: m[2], raw: m[0], label: m[1].toUpperCase() + m[2] };
    m = s.match(/\b(house|senate)\s+(joint\s+resolution|concurrent\s+resolution|memorial\s+resolution|resolution|bill)\s+(?:no\.?\s*)?0*(\d{1,4})\b/i);
    const pre = m ? LONG[`${m[1]} ${m[2]}`.toLowerCase().replace(/\s+/g, " ")] : null;
    return pre ? { pre, num: m[3], raw: m[0], label: pre.toUpperCase() + m[3] } : null;
  };
  const billPat = (b) => `\\b${BILL_PRE[b.pre].replace(/ /g, "\\s+")}\\s+(?:no\\.?\\s*)?${b.num}\\b|\\b${b.pre.split("").join("\\.?\\s?")}\\.?\\s*${b.num}\\b`;
  const merge = (rs) => {
    const s = rs.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), out = [];
    for (const r of s) { const l = out[out.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else out.push([r[0], r[1]]); }
    return out;
  };
  const scan = (re, s, into) => {
    re.lastIndex = 0;
    let m, n = 0;
    while ((m = re.exec(s))) {
      if (!m[0].length) { re.lastIndex++; continue; }
      into.push([m.index, m.index + m[0].length]);
      if (++n > 40) break;
    }
    return n;
  };
  /* where the most different query words sit within one snippet's width */
  const densest = (per, span = 110) => {
    const all = per.flatMap((l, t) => l.map((r) => [r[0], t])).sort((x, y) => x[0] - y[0]);
    let at = all.length ? all[0][0] : null, most = 0;
    for (let i = 0; i < all.length; i++) {
      const seen = new Set();
      for (let j = i; j < all.length && all[j][0] < all[i][0] + span; j++) seen.add(all[j][1]);
      if (seen.size > most) { most = seen.size; at = all[i][0]; }
    }
    return at;
  };
  /* every word must appear (prefix match, light plural folding); a bill number must appear as the bill */
  const matcher = (q) => {
    const raw0 = String(q == null ? "" : q).trim().slice(0, 120).replace(/\bjbc\b/gi, "joint budget");
    /* a session code before the words ("2025R:SB545", "2025R HB1026", "2025r endowment") searches that session's bills,
       Past sessions or not: a bill named with its session opens whatever session it is from (core/sg.js) */
    const sm = raw0.match(/^\s*(20\d\d(?:R|F|S\d?))\b\s*:?\s*/i);
    const ses = sm && sm[0].length < raw0.length ? sm[1].toUpperCase() : null;
    const raw = ses ? raw0.slice(sm[0].length) : raw0;
    const bill = billIn(raw);
    const all = words(bill ? raw.replace(bill.raw, " ") : raw);
    let terms = all.filter((w) => !STOP.has(w));
    if (!terms.length && !bill) terms = all;
    terms = [...new Set(terms)].slice(0, 8);
    const res = terms.map((w) => new RegExp(wordPat(w), "gi"));
    const billRe = bill ? new RegExp(billPat(bill), "gi") : null;
    const phrase = terms.length > 1 ? new RegExp(`\\b${terms.map(reEsc).join("[\\W_]+")}`, "i") : null;
    /* a whole-word hit for each term (its plural or possessive too): "pay" is not found in "paying" (OWN-O17) */
    const exactRes = terms.map((w) => (/^\d/.test(w) ? new RegExp(wordPat(w), "i") : new RegExp(`\\b(?:${reEsc(w)}|${reEsc(stem(w))})(?:s|es|'s)?\\b`, "i")));
    const empty = !bill && !terms.length;
    const test = (text) => {
      if (empty || text == null) return null;
      const s = apos(text);
      if (!s) return null;
      const ranges = [], per = [];
      let score = 1, hits = 0;
      if (billRe) { const r = []; const n = scan(billRe, s, r); if (!n) return null; score += 2; hits += n; per.push(r); ranges.push(...r); }
      for (const re of res) { const r = []; const n = scan(re, s, r); if (!n) return null; hits += n; per.push(r); ranges.push(...r); }
      const ph = phrase ? s.match(phrase) : null;
      if (ph) score += 2;
      score += Math.min(hits, 20) * 0.02;
      return { score, ranges: merge(ranges), focus: ph ? ph.index : per.length > 1 ? densest(per) : null, phrase: !!ph, exact: exactRes.every((re) => re.test(s)) };
    };
    const ranges = (text) => {
      const s = apos(text), rs = [];
      if (billRe) scan(billRe, s, rs);
      res.forEach((re) => scan(re, s, rs));
      return merge(rs);
    };
    return { q: raw0, bill, ses, terms, empty, test, ranges };
  };
  const hit = (M, title, rest) => {
    const t = M.test(title);
    if (t) return { score: t.score + 3, inTitle: true };
    const a = M.test(`${title} ${rest || ""}`);
    return a ? { score: a.score, inTitle: false } : null;
  };
  /* words with decimals open ("3.7" never reads "37" at 13 px): kit-ui's SG.ui.prose */
  const pe = (x) => (typeof ui.prose === "function" ? ui.prose(x) : esc(x));
  const marked = (s, rs) => {
    let out = "", i = 0;
    for (const [a, b] of rs) { if (b <= i) continue; const x = Math.max(a, i); out += pe(s.slice(i, x)) + `<mark class="ask-hit">${pe(s.slice(x, b))}</mark>`; i = b; }
    return out + pe(s.slice(i));
  };
  const hl = (M, text) => {
    const s = String(text == null ? "" : text);
    if (!M || M.empty) return esc(s);
    return marked(s, M.ranges(s));
  };
  /* a window of the text around the first match, cut on word edges, matches marked */
  const snip = (text, ranges, o = {}) => {
    const s = String(text || ""), len = o.len || 150, lead = o.lead || 48;
    const at = o.focus != null ? (ranges || []).find((r) => r[1] > o.focus) : null;
    const r0 = at || (ranges && ranges.length ? ranges[0] : [0, 0]);
    let start = Math.max(0, r0[0] - lead);
    if (start > 0) { const sp = s.indexOf(" ", start); if (sp >= 0 && sp < r0[0]) start = sp + 1; }
    /* rule 23: a transcript line starts on a sentence when one starts close enough before the match; else the cut shows "…" */
    let onSentence = false;
    if (o.sentence && start > 0) {
      const from = Math.max(0, r0[0] - lead - 64);
      let best = -1;
      const re = /[.?!]["\u201D]?\s+(?=[A-Z])/g;
      re.lastIndex = from;
      for (let m; (m = re.exec(s)) && m.index + m[0].length <= r0[0];) best = m.index + m[0].length;
      if (best >= 0) { start = best; onSentence = true; }
      else if (r0[0] - lead - 64 <= 0) start = 0;
    }
    let end = Math.min(s.length, start + len);
    if (o.sentence) end = Math.max(end, Math.min(s.length, r0[1] + 24));
    if (end < s.length) { const sp = s.lastIndexOf(" ", end); if (sp > r0[1]) end = sp; }
    const inside = (ranges || []).filter(([a, b]) => b > start && a < end).map(([a, b]) => [Math.max(a, start) - start, Math.min(b, end) - start]);
    if (o.out) o.out.start = start;
    return (start > 0 && !onSentence ? "…" : "") + marked(s.slice(start, end), inside) + (end < s.length ? "…" : "");
  };

  /* ---------- the record, gathered once a minute ---------- */
  let segCache = { key: null, list: [], set: new Set() };
  const pastSegs = () => {
    const key = Math.floor(now() / 1000);
    if (segCache.key === key) return segCache;
    const list = [], set = new Set();
    for (const h of db(() => SG.db.hearings(), []) || []) {
      if (!h || h.status === "upcoming") continue;
      const tx = db(() => SG.db.transcript(h.hearing_id), null);
      if (!tx || !tx.segments) continue;
      for (const s of tx.segments) if (s && !s.future && !s.partial && s.text && past(s.at)) { list.push({ h, s }); set.add(s.id); }
    }
    segCache = { key, list, set };
    return segCache;
  };
  const confirmed = (m) => m && m.speaker && m.speaker.display_name && /^confirmed/i.test(m.speaker_status || "") && past(m.ends_at || m.at);
  let dirCache = { key: null, list: [] };
  /* OWN-O3: what the people list ranks, in words a person says; the directory counts this week's confirmed moments
     (the record's moments run Mon, May 4 to the clock) */
  lane.MOST = "Most quoted this week";
  lane.directory = (o = {}) => {
    const key = minute();
    if (dirCache.key !== key) {
      const list = [];
      for (const p of db(() => SG.db.people(), []) || []) {
        const ms = (db(() => SG.db.moments({ speaker: p.legislator_id, pastOnly: true }), []) || []).filter(confirmed);
        if (ms.length) list.push({ person: p, moments: ms, latest: ms[ms.length - 1] });
      }
      list.sort((a, b) => b.moments.length - a.moments.length || SG.time.ms(b.latest.at) - SG.time.ms(a.latest.at));
      dirCache = { key, list };
    }
    return o.limit ? dirCache.list.slice(0, o.limit) : dirCache.list;
  };
  let idxCache = { key: null, v: null };
  const index = () => {
    const key = `${minute()}:${SG.hidingPast() ? "live" : "all"}`;
    if (idxCache.key === key && idxCache.v) return idxCache.v;
    const hearings = (db(() => SG.db.hearings(), []) || []).filter(Boolean);
    const byCommittee = new Map();
    for (const h of hearings) for (const c of h.committees || []) { if (!byCommittee.has(c.id)) byCommittee.set(c.id, []); byCommittee.get(c.id).push(h); }
    const items = [];
    for (const ml of db(() => SG.db.local.meetings(), []) || []) {
      const m = db(() => SG.db.local.meeting(ml.id), null);
      /* a journal is written after its meeting: while that meeting is ahead, its items stay out */
      if (!m || (m.future && m.items_from === "journal")) continue;
      for (const it of m.items || []) if (it && it.kind !== "housekeeping" && !it.withheld) items.push({ it, m });
    }
    const team = db(() => SG.db.team, {}) || {};
    const dir = new Map(lane.directory().map((d) => [d.person.id, d]));
    idxCache = { key, v: {
      hearings, byCommittee, items, dir,
      /* the day's record is one session's: none of its bills while Past sessions hides that session (core/sg.js) */
      bills: SG.hidesSession(db(() => SG.db.session.code, "")) ? [] : db(() => SG.db.bills(), []) || [],
      people: db(() => SG.db.people(), []) || [],
      committees: db(() => SG.db.committees(), []) || [],
      moments: (db(() => SG.db.moments({ pastOnly: true }), []) || []).filter(confirmed),
      bodies: db(() => SG.db.local.bodies(), []) || [],
      threads: db(() => SG.db.local.threads(), []) || [],
      notes: (Array.isArray(team.notes) ? team.notes : []).filter((n) => n && past(n.at)),
      mates: Array.isArray(team.teammates) ? team.teammates : [],
    } };
    return idxCache.v;
  };
  const followed = (ref) => { const l = ref ? db(() => SG.db.followLevel(ref), null) : null; return l === "All" || l === "Major"; };
  const mateOf = (id) => (index().mates || []).find((t) => t.id === id) || null;

  const titleOf = (ref) => {
    const t = db(() => SG.db.title(ref), null);
    return t && t !== ref ? t : null;
  };

  /* ---------- rows: one shape for every kind ---------- */
  const R = {};
  const part = (text, src) => (text ? { text, src } : null);
  /* rule 35: a moment's one time, from data's phrasebook (the minute of its key quote), never m.at formatted here */
  const momentAt = (m, o) => (SG.say && m ? db(() => SG.say("moment-time", m, Object.assign({ cls: "sg-time" }, o || {})), "") : "");
  /* one wording per fact (rule 15): a bill on the floor now reads "On the Senate floor since 9:11 AM" */
  const nbt = (t) => String(t || "").replace(/(\d) (AM|PM)\b/g, "$1\u00a0$2");
  /* the phrasebook's no-break form when it is loaded (a time keeps its AM and the word before it, a dot keeps a short part);
     every SG.say text this lane prints goes through it (rule 58, kits request: ask-phone "Recommended HB1001 ·" / "Tue 10:31 AM") */
  const nbp = (t) => (SG.say && SG.say.nb ? SG.say.nb(String(t || "")) : nbt(t));
  const stText = (st, b) => {
    if (!(st && st.stage === "on_floor")) return st && st.text;
    /* data's status line (SG.say status, rule 49) first; the old rebuild only if the phrasebook has none */
    const said = b && SG.say && SG.say.text ? db(() => SG.say.text("status", b.ref || b.id), "") : "";
    if (said) return nbp(said);
    return st.at && /\snow$/.test(String(st.text || "")) ? nbp(`${String(st.text).replace(/\s+now$/, "")} since ${clock(st.at)}`) : st.text;
  };
  R.bill = (b, o = {}) => {
    const st0 = b.status || {};
    const st = { ...st0, text: stText(st0, b) };
    const sub = o.twinOf ? [part(`Same text as ${o.twinOf.label}`, [b.twin && b.twin.src, o.twinOf.src]), part(st.text, st.src)]
      /* rule 26: "Sponsor in the House" / "Sponsor in the Senate", never "Lead sponsor" */
      : o.sponsor && b.lead_sponsor ? [part(`Sponsor in the ${/^S/i.test(String(b.label || "")) ? "Senate" : "House"}, ${b.lead_sponsor.display_name}`, b.lead_sponsor.src), part(st.text, st.src)]
      : [part(b.title_plain, b.src), part(st.text, st.src)];
    /* OWN-O64 (rule 43): the 32 px row tile is too small for numerals, so the words lead with the roll call, unless the status
       line already gives that score. Rule 67: in the result's one wording, "Passed House 79-17" (data's SG.say result, the
       vote as its source), the bill's last roll call the clock has passed; kit-ui's "House 79-17" only if data has none */
    const key = String(b.label || b.ref || "").replace(/\s+/g, "");
    const res = SG.say && SG.say.of ? db(() => {
      const shown = (SG.db.votes({ bill: key }) || []).filter((x) => !(ui.landingHeld && ui.landingHeld(x.id)) && SG.say.of("result", x.id));
      return shown.length ? SG.say.of("result", shown[shown.length - 1].id) : null;
    }, null) : null;
    const tally = res ? "" : typeof ui.billTally === "function" ? db(() => ui.billTally(key), "") : "";
    const words = res ? res.text : String(tally || "").replace(/<[^>]*>/g, "").trim();
    const score = words.match(/\d+-\d+/);
    /* its words, not its span: .sg-tally is a grid block in components.css and would drop the score onto its own line;
       kept whole (ask-nw) so the dot after it stays on its line */
    if (words && score && !String(st.text || "").includes(score[0])) {
      sub.unshift(res ? { html: SG.say("result", res.key.replace(/^result:/, ""), { cls: "ask-nw" }), src: res.src }
        : { html: `<span class="ask-nw">${esc(words)}</span>`, src: (String(tally).match(/data-src="([^"]*)"/) || [])[1] || null });
    }
    return { kind: "bill", ref: b.ref, route: b.route, title: b.label, titleHtml: o.M ? hl(o.M, b.label) : null, titleSrc: b.src, plate: (String(b.label || "").match(/^[A-Z]{1,3}(?=\s?\d)/) || [null])[0],
      sub: sub.filter(Boolean), src: ids(b.src, st.src, o.sponsor && b.lead_sponsor ? b.lead_sponsor.src : null, o.twinOf && b.twin ? b.twin.src : null) };
  };
  /* a bill from the Bills catalog (SG.lane.bills, window.__BILLS__) that the day's record does not hold: its title, where it
     stands and its session, since one number can name a bill in more than one session (2027R SB4 and 2026F SB4) */
  R.catBill = (b, o = {}) => {
    const C = SG.lane.bills;
    const st = db(() => C.stage(b), null);
    const s = db(() => C.session(b.session), null);
    /* a closed session's bill carries its session beside the number ("2025 Regular"), where a phone row still shows it */
    const m = /^(\d{4})(R|F|S\d*)$/.exec(String(b.session || ""));
    const other = !!m && b.session !== SG.liveSession();
    return { kind: "bill", ref: C.ref(b), route: C.route(b), title: b.id, titleHtml: o.M ? hl(o.M, b.id) : null, titleSrc: b.src,
      chip: other ? `${m[1]} ${m[2] === "R" ? "Regular" : m[2] === "F" ? "Fiscal" : "Extraordinary"}` : null,
      sub: [part(C.title(b), b.src), st ? part(st.text, st.src) : null, other ? null : part(s && s.short, b.src)].filter(Boolean), src: ids(b.src) };
  };
  R.person = (p, o = {}) => {
    const d = o.dir || index().dir.get(p.id);
    const n = d ? d.moments.length : 0;
    /* rule 67: data's own count of speeches ("1 speech", "3 speeches", READY say-speeches); the local words only if it is absent */
    const sp = n && SG.say && SG.say.of ? db(() => SG.say.of("speeches", d.moments, { of: p.id }), null) : null;
    return { kind: "person", ref: p.id, route: p.route, title: p.display_name, titleHtml: o.M ? hl(o.M, p.display_name) : null, titleSrc: p.src,
      portrait: p.portrait, sub: [part(p.district_label, p.src)].filter(Boolean),
      count: n ? (sp && sp.text ? { text: sp.text, src: ids(sp.src), html: db(() => SG.say("speeches", d.moments, { of: p.id }), "") } : { text: n === 1 ? "1 speech" : `${n} speeches`, src: d.moments.map((m) => m.id) }) : null, src: ids(p.src) };
  };
  const hearingState = (hs) => {
    const live = hs.find((h) => h.status === "live");
    if (live) return part("Meeting now", live.src);
    const next = hs.filter((h) => h.status === "upcoming").sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
    if (next) {
      const when = next.posted_text || "time not posted";
      return part(`Meets ${today(next.date) ? "today" : SG.time.date(noon(next.date))}, ${when}`, [next.scheduled && next.scheduled.src, next.src]);
    }
    const last = hs.filter((h) => h.status === "done").sort((a, b) => SG.time.ms(b.started_at || noon(b.date)) - SG.time.ms(a.started_at || noon(a.date)))[0];
    /* a meeting that ended today reads as the record has it ("met until 8:37 AM"), never a posted start as if it were the call to order */
    if (last && SG.say && SG.say.of) { const sd = db(() => SG.say.of("met", last), null); if (sd && sd.text) return part(nbp(sd.text), ids(sd.src, last.src)); }
    if (last && today(last.date) && last.met_label) return part(nbp(String(last.met_label).replace(/^m/, "M")), ids(last.met_src, last.src));
    if (last) return part(today(last.date) ? "Met today" : `Met ${SG.time.date(noon(last.date))}`, last.src);
    return null;
  };
  R.committee = (c, o = {}) => {
    const hs = index().byCommittee.get(c.id) || [];
    const st = hearingState(hs);
    /* one short committee name (rule 26): c.short ("Senate Revenue & Tax"), the long name only when there is no short one */
    const cn = c.short || c.name;
    return { kind: "committee", ref: c.id, route: c.route, title: cn, titleHtml: o.M ? hl(o.M, cn) : null, titleSrc: c.src,
      sub: [part(`${c.chamber_name} committee`, c.src), st].filter(Boolean), src: ids(c.src, st && st.src) };
  };
  R.hearing = (h, o = {}) => {
    const sub = h.status === "live" ? part(`Live since ${clock(h.started_at)}`, h.src)
      : h.status === "done" ? part(`${dayLabel(h.date)} · ${clock(h.started_at || (h.scheduled && h.scheduled.at) || noon(h.date))}`, h.src)
      : part(`${dayLabel(h.date)} · ${h.posted_text || "time not posted"}`, [h.scheduled && h.scheduled.src, h.src]);
    return { kind: "hearing", ref: `hearing:${h.hearing_id}`, route: h.route, title: h.title, titleHtml: o.M ? hl(o.M, h.title) : null, titleSrc: h.src,
      sub: [sub], live: h.status === "live" ? { text: "Live", src: h.src } : null, src: ids(h.src) };
  };
  /* a verbatim window of an excerpt around the first match; the ellipses sit outside the quote */
  const qwin = (M, text) => {
    /* an excerpt that ends on an elision ("...") shows one ellipsis after the words instead */
    const full = String(text || "");
    const s0 = full.replace(/^\s*(?:\.\s?\.\s?\.|\u2026)\s*/, "");
    /* an excerpt that starts a sentence needs no leading ellipsis either */
    const lead = /^\s*(?:\.\s?\.\s?\.|\u2026)\s*/.test(full) && !/^[A-Z]/.test(s0);
    const s = full.replace(/^\s*(?:\.\s?\.\s?\.|\u2026)\s*/, "").replace(/\s*(?:\.\s?\.\s?\.|\u2026)\s*$/, "");
    /* a cut that lands on a full stop needs no trailing ellipsis: the quoted sentence is whole */
    const post = /(?:\.\s?\.\s?\.|\u2026)\s*$/.test(full) && !/[.?!]["\u201D]?$/.test(s);
    const rs = M && !M.empty ? M.ranges(s) : [];
    if (!rs.length || rs[0][0] < 56) return { pre: lead, post, text: s, html: M ? marked(s, rs) : pe(s) };
    let start = Math.max(0, rs[0][0] - 36);
    const sp = s.indexOf(" ", start);
    if (sp >= 0 && sp < rs[0][0]) start = sp + 1;
    const w = s.slice(start);
    return { pre: true, post, text: w, html: marked(w, rs.filter(([, b]) => b > start).map(([a, b]) => [Math.max(a, start) - start, b - start])) };
  };
  R.moment = (m, o = {}) => {
    const sp = m.speaker || {};
    const qw = qwin(o.M, m.excerpt);
    return { kind: "moment", ref: m.id, route: m.route, title: sp.display_name, titleHtml: o.M ? hl(o.M, sp.display_name) : null, titleSrc: m.speaker_src,
      portrait: sp.portrait, quote: qw.text, quoteHtml: qw.html, quotePre: qw.pre, quotePost: qw.post, quoteSrc: noGen(ids(m.id, m.caption_src, m.speaker_src)),
      at: m.at, atHtml: momentAt(m), atSrc: ids(m.id, t0(m.hearing_id)), src: noGen(ids(m.id, m.caption_src, m.speaker_src)), ent: m };
  };
  /* a hearing's room as the row's icon: its latest still at or before the words, never one ahead of the clock */
  const roomThumb = (h, at) => {
    const id = String((h && (h.hearing_id || h.id)) || "").replace(/^hearing:/, "").slice(0, 8);
    const list = id ? (db(() => SG.db.stills(id), []) || []).filter((x) => x && x.file && (!x.at || past(x.at))) : [];
    if (!list.length) return null;
    const t = at ? SG.time.ms(at) : Infinity;
    const before = list.filter((x) => !x.at || SG.time.ms(x.at) <= t);
    const st = before.length ? before[before.length - 1] : list[0];
    return { file: st.file, src: st.src };
  };
  R.said = (x) => {
    const h = x.hearing, s = x.seg, cut = {};
    const html = snip(s.text, x.ranges, { focus: x.focus, lead: 40, sentence: true, out: cut });
    /* a transcript row's time is the time of the words it shows (FC35 to FC37): a window that opens the segment keeps
       its start; a window cut from inside it prints the segment's span from the record ("Mon 5:43 to 5:48 PM"), since
       segments carry no word timing and an estimate is not exact. at stays the start, for order and the duplicate check */
    const t = SG.time.ms(s.at), dur = (Number(s.end_ms) || 0) - (Number(s.start_ms) || 0);
    let span = "";
    if (cut.start > 0 && dur > 0 && Number.isFinite(t)) {
      const a = SG.time.when(t), b = SG.time.clock(t + dur);
      if (SG.time.clock(t) !== b) span = `${a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a} to ${b}`;
    }
    const atSrc = ids(s.src, t0(h.hearing_id));
    return { kind: "said", ref: s.id, route: s.route, title: h.short || h.title, titleSrc: h.src, snip: html, snipSrc: s.src,
      at: s.at, atHtml: span ? ui.time(s.at, { src: atSrc, text: span }) : "", atSrc, src: ids(s.src, h.src), room: roomThumb(h, s.at) };
  };
  R.body = (b, o = {}) => {
    const n = b.next || null;
    const tt = n && n.time_text && !/not posted/i.test(n.time_text) ? `, ${n.time_text}` : "";
    return { kind: "local", ref: b.ref, route: b.route, title: b.name, titleHtml: o.M ? hl(o.M, b.name) : null, titleSrc: b.src,
      sub: [part(b.government, b.src), n && n.date ? part(`Next ${md(n.date)}${tt}`, n.src) : null].filter(Boolean), src: ids(b.src) };
  };
  R.item = ({ it, m }, o = {}) => {
    const decided = !m.future && it.decided_title;
    const title = decided ? it.decided_title : it.title;
    const tsrc = ids(decided ? it.decided_title_src : it.title_src, it.src);
    const out = it.outcome && !m.future && it.outcome.status !== "see_source" && it.outcome.label ? part(it.outcome.label, it.outcome.src) : null;
    return { kind: "item", ref: `sq-item:${it.id}`, route: it.route, title, titleHtml: o.M ? hl(o.M, title) : null, titleSrc: tsrc,
      sub: [part(m.body, m.src), part(m.future ? `Agenda for ${md(m.date)}` : md(m.date), m.src), out].filter(Boolean), src: ids(tsrc, m.src, out && out.src) };
  };
  R.topic = (t, o = {}) => {
    const steps = (t.steps || []).filter((s) => !s.future && past(noon(s.date)));
    const last = steps[steps.length - 1] || null;
    const meetings = new Set(steps.map((s) => s.meeting)).size;
    return { kind: "topic", ref: t.id, route: last ? `#/local/item/${last.item}` : "#/local", title: t.title, titleHtml: o.M ? hl(o.M, t.title) : null, titleSrc: t.src,
      sub: [meetings ? part(`${meetings} meetings`, t.src) : null, last ? part(last.outcome ? `${last.outcome}, ${md(last.date)}` : md(last.date), last.src) : null].filter(Boolean),
      src: ids(t.src, last && last.src) };
  };
  R.note = (n, o = {}) => {
    const mate = mateOf(n.by) || {};
    const on = titleOf(n.on) || "";
    return { kind: "note", ref: n.id, route: db(() => SG.db.route(n.on), null) || "#/team", title: `${mate.name || "Teammate"} on ${on}`, titleSrc: [n.by, n.on],
      snip: o.M ? hl(o.M, n.text) : esc(n.text), snipSrc: n.src || n.id, initials: mate.initials, initialsSrc: mate.src, at: n.at, atSrc: n.src || n.id,
      src: ids(n.src || n.id, n.by, n.on) };
  };
  R.mate = (t, o = {}) => ({ kind: "mate", ref: t.id, route: "#/team", title: t.name, titleHtml: o.M ? hl(o.M, t.name) : null, titleSrc: t.src,
    sub: [part(SG.lane && SG.lane.team && SG.lane.team.roleLine ? SG.lane.team.roleLine(t) : [t.role, t.covers].filter(Boolean).join(" · "), t.src)].filter(Boolean), initials: t.initials, initialsSrc: t.src, src: ids(t.src) });
  R.watchlist = (l, o = {}) => {
    const goal = l.mine ? (l.goals && l.goals[0]) || "" : l.rule_text || "";
    const n = (l.keys || []).length;
    const cnt = `${n} ${n === 1 ? "bill" : "bills"}`;
    return {
      kind: "watchlist", ref: `list:${l.id}`, route: `#/list/${enc(l.id)}`,
      title: l.name, titleHtml: o.M ? hl(o.M, l.name) : null, titleSrc: l.src,
      sub: [part(cnt, l.src), goal ? part(goal, l.src) : null].filter(Boolean),
      src: ids(l.src),
    };
  };
  const countChamber = (b) => (b.live && b.live.chamber) || (b.status && b.status.awaiting) || (b.status && b.status.chamber) || b.chamber;
  const A = {};
  A.count = (b) => {
    const c = db(() => SG.db.count(b.label, countChamber(b)), null);
    if (!c || !c.route) return null;
    /* a count already running reads as Bill, Team and the rail name it (bill.js L.started: the team count or a ref in count_add) */
    const B = SG.lane && SG.lane.bill, add = db(() => SG.store.get("count_add", []), []) || [];
    if ((B && c.ref === B.TEAM_COUNT) || add.includes(c.ref) || add.includes(b.ref))
      return { kind: "action", act: "count", ref: c.ref, route: c.route, title: "View count", titleSrc: b.src,
        sub: [part(`${c.bill || b.label} ${c.chamber_name} count`, ids(c.bill_ref || b.src, c.src))].filter(Boolean), src: ids(b.src, c.src) };
    return { kind: "action", act: "count", ref: c.ref, route: c.route, title: `Start a count on ${b.label}`, titleSrc: b.src,
      sub: [part(`${c.chamber_name} vote`, c.src)].filter(Boolean), src: ids(b.src, c.src) };
  };
  A.watch = (b) => (b.live && b.live.route ? { kind: "action", act: "watch", ref: b.ref, route: b.live.route, title: `Watch ${b.label}`, titleSrc: b.src,
    sub: [part(`${b.live.chamber_name} floor`, b.live.src)].filter(Boolean), src: ids(b.src, b.live.src) } : null);
  /* rule 57: the verb a person says, then what it follows ("Follow" / "Rep. Les Eaves"), as Clip names its moment */
  A.follow = (row) => ({ kind: "action", act: "follow", ref: row.ref, route: row.route, title: "Follow", titleSrc: null,
    sub: [part(row.title, row.titleSrc)].filter(Boolean), src: ids(row.titleSrc) });
  A.clip = (m) => ({ kind: "action", act: "clip", ref: m.id, route: `#/clip/${String(m.id).replace(/^moment:/, "")}`, title: "Clip this moment",
    sub: [part((m.speaker || {}).display_name, m.speaker_src), momentAt(m) ? { text: SG.say.text("moment-time", m), html: momentAt(m), src: ids(m.id, t0(m.hearing_id)) } : null].filter(Boolean), src: noGen(ids(m.id, m.speaker_src)) });
  /* the two directories (surfaces/directory.js), offered when the words name them ("people", "legislators", "committees") */
  A.people = () => ({ kind: "action", act: "people", route: "#/people", title: "All people", sub: [], src: [] });
  A.committees = () => ({ kind: "action", act: "committees", route: "#/committees", title: "All committees", sub: [], src: [] });
  const PLACE_WORDS = { people: /^(people|persons?|legislators?|lawmakers?|members?|senators?|representatives?|reps?|directory|roster)$/, committees: /^(committees?|subcommittees?|chairs?|chairmen|chairwomen)$/ };
  const placeActs = (q) => {
    const w = String(q || "").trim().toLowerCase();
    if (w.length < 3) return [];
    return Object.keys(PLACE_WORDS).filter((k) => PLACE_WORDS[k].test(w) || (w.length >= 4 && k.startsWith(w))).map((k) => A[k]());
  };

  /* ---------- search ---------- */
  const SCOPES = [{ id: "all", label: "All" }, { id: "bills", label: "Bills" }, { id: "people", label: "People" },
    { id: "committees", label: "Committees" }, { id: "said", label: "Said in hearings" }, { id: "local", label: "Local" }];
  /* Local is off for now (Tal, Nov 6, core/scope.js): its scope chip is hidden while its records read empty */
  const scopeOn = (id) => !SCOPE_KEY[id] || can(SCOPE_KEY[id]);
  Object.defineProperty(lane, "scopes", { configurable: true, enumerable: true,
    get: () => SCOPES.filter((s) => (s.id !== "local" || ((SG.db && SG.db.local && SG.db.local.bodies && SG.db.local.bodies()) || []).length) && scopeOn(s.id)) });
  const LIMIT = { watchlists: 5, bills: 3, people: 4, committees: 3, hearings: 3, moments: 3, said: 3, local: 4, team: 3 };
  const ORDER = ["watchlists", "bills", "people", "committees", "hearings", "moments", "said", "local", "team"];
  const LABEL = { watchlists: "Watch lists", bills: "Bills", people: "People", committees: "Committees", hearings: "Hearings", moments: "Moments", said: "Said in hearings",
    local: "Local", team: "Team" };
  lane.said = (q, o = {}) => {
    const M = q && typeof q === "object" && q.test ? q : matcher(q);
    const out = { total: 0, hearings: 0, hits: [] };
    if (M.empty || (!M.bill && M.terms.join("").length < 3)) return out;
    const hs = new Set();
    for (const { h, s } of pastSegs().list) {
      const m = M.test(s.text);
      if (!m) continue;
      out.hits.push({ hearing: h, seg: s, at: s.at, route: s.route, src: ids(s.src), score: m.score, ranges: m.ranges, focus: m.focus, rank: m.phrase ? 2 : m.exact ? 1 : 0 });
    }
    /* phrase matches first; when the words appear as a phrase anywhere, a line that only shares a word's stem is dropped
       ("teacher pay" never lists a line that matched "paying", OWN-O17) */
    if (out.hits.some((x) => x.rank === 2)) out.hits = out.hits.filter((x) => x.rank > 0);
    for (const x of out.hits) hs.add(x.hearing.hearing_id);
    out.hits.sort((a, b) => b.rank - a.rank || b.score - a.score || SG.time.ms(b.at) - SG.time.ms(a.at));
    out.total = out.hits.length;
    out.hearings = hs.size;
    if (o.limit) out.hits = out.hits.slice(0, o.limit);
    return out;
  };
  const byScore = (a, b) => b.score - a.score || (b.at || 0) - (a.at || 0);
  /* everything the query finds, scored; title matches outrank matches elsewhere */
  const collect = (M, X) => {
    const F = { watchlists: [], bills: [], people: [], committees: [], hearings: [], moments: [], said: null, bodies: [], items: [], topics: [], notes: [], mates: [], jump: null, miss: null };
    const add = (list, row, h, extra = {}) => list.push({ row, score: h.score, inTitle: h.inTitle, ref: row.ref, followed: followed(row.ref), ...extra });
    const C = SG.lane && SG.lane.college;
    const wls = C && typeof C.alphaLists === "function" ? db(() => C.alphaLists(), []) : [];
    for (const l of wls) {
      const h = hit(M, l.name, `${(l.goals || []).join(" ")} ${l.rule_text || ""}`);
      if (h) add(F.watchlists, R.watchlist(l, { M }), { ...h, score: h.score + (h.inTitle ? 1.5 : 0) }, { ent: l });
    }
    /* a session named in the words that is not the day's record's: none of the record's rows (2025R:HB1001 is never
       the 2026 extraordinary session's HB1001) */
    const recOff = !!M.ses && M.ses !== db(() => SG.db.session.code, "");
    if (M.bill) {
      F.jump = recOff ? null : X.bills.find((b) => String(b.label).toUpperCase() === M.bill.label) || null;
      if (!F.jump) F.miss = M.ses ? `${M.ses} ${M.bill.label}` : M.bill.label;
    }
    for (const b of recOff ? [] : X.bills) {
      const h = b === F.jump ? { score: 50, inTitle: true } : hit(M, `${b.label} ${b.title_plain || ""}`, `${b.subtitle || ""} ${(b.lead_sponsor || {}).display_name || ""}`);
      if (!h) continue;
      const bySponsor = !h.inTitle && b.lead_sponsor && !!M.test(b.lead_sponsor.display_name);
      add(F.bills, R.bill(b, { sponsor: bySponsor, M }), h, { ent: b });
    }
    /* a number the day's record does not hold may still be a filed bill (a 2027R pre-file): the catalog's bills of that
       number, newest filed first, instead of "No bill SB4 in this record" */
    /* the catalog less a session Past sessions hides (core/sg.js) */
    const CB = SG.lane && SG.lane.bills;
    /* the whole catalog (the 2025 regular session's bills too, components/bills.js); a named session searches its own
       bills even while Past sessions hides it; else the sessions Past sessions keeps, and F.past counts what it hides */
    const every = () => db(() => (CB.catalog ? CB.catalog() : CB.all()), []) || [];
    const pool = () => (M.ses ? every().filter((b) => b.session === M.ses) : db(() => (CB.searchable ? CB.searchable() : CB.now()), []) || []);
    const hidden = () => (!M.ses && SG.hidingPast() ? every().filter((b) => SG.hidesSession(b.session)) : []);
    F.past = 0;
    if (M.bill && !F.jump && CB && CB.all) {
      const cat = pool().filter((b) => String(b.id).toUpperCase() === M.bill.label)
        .sort((a, b) => String(b.filed || "").localeCompare(String(a.filed || "")));
      F.past = hidden().filter((b) => String(b.id).toUpperCase() === M.bill.label).length;
      /* kept out of Following, so the rows stay in filing order and Enter opens the newest */
      cat.forEach((b, i) => add(F.bills, R.catBill(b, { M }), { score: 50 - i, inTitle: true }, { ent: b, cat: true, followed: false }));
      if (cat.length) F.miss = null;
    }
    /* words find the catalog's bills by title or sponsor too ("endowment" finds 2027R SB4); a bill the day's record already
       listed stays one row, and the best 50 are kept so a common word cannot fill the Bills scope with the whole session */
    if (!M.bill && M.terms.join("").replace(/[^a-z]/gi, "").length >= 3 && CB && CB.all) {
      const have = new Set(F.bills.map((x) => x.ref));
      const hits = [];
      for (const b of pool()) {
        if (have.has(CB.ref(b))) continue;
        const h = hit(M, CB.title(b), b.sponsor || "");
        if (h) hits.push({ b, h, at: Date.parse(b.filed) || 0 });
      }
      for (const b of hidden()) if (hit(M, CB.title(b), b.sponsor || "")) F.past++;
      hits.sort((a, b) => b.h.score - a.h.score || b.at - a.at).slice(0, 50)
        .forEach((x) => add(F.bills, R.catBill(x.b, { M }), x.h, { ent: x.b, cat: true, followed: false, at: x.at }));
    }
    if (F.jump && F.jump.twin_ref) {
      const t = X.bills.find((b) => b.ref === F.jump.twin_ref);
      if (t && !F.bills.some((x) => x.ent === t)) add(F.bills, R.bill(t, { twinOf: F.jump }), { score: 40, inTitle: false }, { ent: t, twin: true });
    }
    for (const p of X.people) { const h = hit(M, p.display_name, `${p.name || ""} ${p.district_label || ""}`); if (h) add(F.people, R.person(p, { M }), h, { ent: p, n: (X.dir.get(p.id) || { moments: [] }).moments.length }); }
    for (const c of X.committees) { const h = hit(M, c.name, `${c.name_record || ""} ${c.chamber_name || ""}`); if (h) add(F.committees, R.committee(c, { M }), h, { ent: c }); }
    for (const hr of X.hearings) {
      const h = hit(M, hr.title, `${hr.short || ""} ${hr.location || ""} ${(hr.committees || []).map((c) => c.name).join(" ")} ${dayLabel(hr.date)}`);
      if (h) add(F.hearings, R.hearing(hr, { M }), h, { ent: hr, at: SG.time.ms(hr.started_at || noon(hr.date)) + (hr.status === "live" ? 1e13 : 0) });
    }
    for (const m of X.moments) {
      let h = hit(M, m.speaker.display_name, `${m.excerpt || ""} ${m.hearing_title || ""}`);
      if (!h && F.jump && (m.bills || []).includes(F.jump.ref)) h = { score: 3, inTitle: false };
      if (h) add(F.moments, R.moment(m, { M }), h, { ent: m, at: SG.time.ms(m.at), fol: (m.bills || []).some(followed) ? 0.5 : 0 });
    }
    /* OWN-O4: a moment on a bill you follow ranks first among like matches ("tucker": his 9:13 AM SB1 line before the
       9:06 AM gallery welcome); the group's own rank keeps the plain score */
    F.moments.sort((a, b) => b.score + b.fol - (a.score + a.fol) || (b.at || 0) - (a.at || 0));
    const shownCaps = new Set(F.moments.flatMap((x) => rawIds(x.ent.caption_src)));
    const said = lane.said(M);
    /* a line that reads the same as one already listed (same room, same minute, same words) is one row and one count:
       two rows that look identical tell the reader nothing (critic, ask-said) */
    const once = new Set();
    said.hits = said.hits.filter((x) => !shownCaps.has(x.seg.id)).filter((x) => {
      const r = db(() => R.said(x), null);
      const k = r ? `${r.title}|${Math.floor((db(() => SG.time.ms(r.at), 0) || 0) / 6e4)}|${String(r.snip || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().toLowerCase()}` : x.seg.id;
      if (once.has(k)) return false;
      once.add(k);
      return true;
    });
    said.total = said.hits.length;
    F.said = said;
    for (const b of X.bodies) { const h = hit(M, b.name, `${b.government || ""} ${b.kind || ""}`); if (h) add(F.bodies, R.body(b, { M }), h, { ent: b }); }
    for (const x of X.items) {
      const t = !x.m.future && x.it.decided_title ? x.it.decided_title : x.it.title;
      const h = hit(M, t, `${x.it.title_as_posted || ""} ${x.it.title || ""} ${x.m.body || ""}`);
      if (h) add(F.items, R.item(x, { M }), h, { ent: x.it, at: SG.time.ms(noon(x.m.date)) });
    }
    for (const t of X.threads) {
      const h = hit(M, t.title, `${t.about || ""} ${t.link || ""} ${(t.steps || []).map((s) => s.item_title).join(" ")}`);
      if (h) add(F.topics, R.topic(t, { M }), h, { ent: t });
    }
    for (const n of X.notes) {
      const mate = mateOf(n.by) || {};
      const h = hit(M, `${mate.name || ""} on ${titleOf(n.on) || ""}`, n.text);
      if (h) add(F.notes, R.note(n, { M }), h, { ent: n, at: SG.time.ms(n.at) });
    }
    for (const t of X.mates) { const h = hit(M, t.name, `${t.role || ""} ${t.covers || ""}`); if (h) add(F.mates, R.mate(t, { M }), h, { ent: t }); }
    ["watchlists", "bills", "committees", "bodies", "items", "topics", "notes", "mates"].forEach((k) => F[k].sort(byScore));
    F.people.sort((a, b) => b.score - a.score || b.n - a.n);
    F.hearings.sort(byScore);
    return F;
  };
  const pin = (row) => ({ ...row, src: ids(row.src, "demo:follows") });
  const group = (id, label, rows, o = {}) => ({ id, label, rows: rows.filter(rowOk), ...o });
  const saidRows = (F, limit) => F.said.hits.slice(0, limit).map(R.said);
  /* rule 49: the transcript end mark, quiet, at the end of the group's head line ("Moments · Uncorrected transcript") */
  /* the dot is its own item in the head, so the head's gap sits on both sides of it (r6: a wide gap before, a hairline after) */
  const mach = () => (typeof ui.machineLabel === "function" ? `<span class="ask-dot" aria-hidden="true">\u00b7</span>${ui.machineLabel({})}` : "");
  const actionsFor = (M, F, scope) => {
    const out = [];
    /* a catalog bill has no count or floor video, and its follow lives on the Bills page (B.toggleFollow): no actions */
    const b0 = F.bills.find((x) => !x.cat);
    const top = F.jump || (b0 && b0.inTitle ? b0.ent : null);
    if (scope === "bills") {
      for (const x of F.bills) { if (x.cat) continue; out.push(A.count(x.ent)); if (x.ent.live) out.push(A.watch(x.ent)); }
      return out.filter(Boolean).slice(0, 4);
    }
    if (top) { out.push(A.count(top)); out.push(A.watch(top)); }
    const cand = [...F.people, ...F.committees, ...F.bodies, ...F.bills].filter((x) => x.inTitle && !x.followed && !x.twin && !x.cat).sort((a, b) => b.score - a.score)[0];
    if (cand) out.push(A.follow(cand.row));
    if (F.moments[0] && scope !== "local") out.push(A.clip(F.moments[0].ent));
    return placeActs(M.q).concat(out.filter(Boolean)).slice(0, 3);
  };
  /* a group whose rows all share a kind carries one flag in its header instead of one per row */
  const autoFlag = (g) => {
    if (g.flag || g.rows.length < 2) return g;
    const ks = g.rows.map((r) => kindIn(ids(r.src)));
    if (ks[0] && ks.every((k) => k === ks[0])) g.flag = ks[0];
    return g;
  };
  const searchAll = (M, F) => {
    const pinned = [];
    /* rule 66: a followed record sits under Following whenever it matches ("HB1001" keeps SB1 there, not under Bills) */
    const keep = (list) => list.filter((x) => { if (x.followed) { pinned.push(x); return false; } return true; });
    if (F.jump) F.jumpRow = F.bills.find((x) => x.ent === F.jump);
    const bills = keep(F.bills), people = keep(F.people), committees = keep(F.committees), bodies = keep(F.bodies);
    pinned.sort((a, b) => (b === F.jumpRow) - (a === F.jumpRow) || b.score - a.score);
    const local = [...bodies, ...F.items, ...F.topics].sort(byScore);
    const pools = { watchlists: F.watchlists, bills, people, committees, hearings: F.hearings, moments: F.moments, local, team: [...F.notes, ...F.mates].sort(byScore) };
    const G = {};
    for (const k of ORDER) {
      if (k === "said") {
        const rows = saidRows(F, LIMIT.said);
        if (F.said.total > LIMIT.said) rows.push({ kind: "more", scope: "said", route: `#/search?scope=said&s=${enc(M.q)}`, title: `See all ${F.said.total} transcript lines`, titleSrc: F.said.hits.map((x) => x.src), src: [] });
        G.said = { top: F.said.hits[0] ? F.said.hits[0].score : 0, g: group("said", LABEL.said, rows, { aside: mach() }) };
        continue;
      }
      const list = pools[k] || [];
      G[k] = { top: list[0] ? list[0].score : 0, g: group(k, LABEL[k], list.slice(0, LIMIT[k]).map((x) => x.row), k === "team" ? { flag: "demo" } : k === "moments" ? { aside: mach() } : {}) };
    }
    const lead = ORDER.filter((k) => G[k].g.rows.length).sort((a, b) => G[b].top - G[a].top || ORDER.indexOf(a) - ORDER.indexOf(b))[0];
    const out = [];
    /* the follows are the viewer's own picks of real records: no Demo flag (rule 66, as the sidebar's Following) */
    if (pinned.length) out.push(group("pinned", "Following", pinned.map((x) => pin(x.row))));
    const acts = actionsFor(M, F, "all");
    /* a word that names a directory ("people", "committees") opens it first */
    const place = acts.some((x) => x.act === "people" || x.act === "committees");
    if (place) out.push(group("actions", "Actions", acts));
    if (lead) out.push(G[lead].g);
    if (acts.length && !place) out.push(group("actions", "Actions", acts));
    for (const k of ORDER) if (k !== lead && G[k].g.rows.length) out.push(G[k].g);
    return out;
  };
  const searchScoped = (M, F, scope) => {
    const pinned = (list) => list.filter((x) => x.followed).map((x) => pin(x.row));
    const rest = (list) => list.filter((x) => !x.followed).map((x) => x.row);
    if (scope === "bills") {
      const jumpFirst = F.bills.slice().sort((a, b) => (b.ent === F.jump) - (a.ent === F.jump) || b.score - a.score);
      return [group("pinned", "Following", pinned(jumpFirst)), group("bills", "Bills", rest(jumpFirst)), group("actions", "Actions", actionsFor(M, F, "bills"))];
    }
    if (scope === "people") return [group("pinned", "Following", pinned(F.people)), group("people", "People", rest(F.people).slice(0, 30)), group("moments", "Moments", F.moments.slice(0, 10).map((x) => x.row), { aside: mach() })];
    if (scope === "committees") return [group("pinned", "Following", pinned(F.committees)), group("committees", "Committees", rest(F.committees)), group("hearings", "Hearings", F.hearings.slice(0, 12).map((x) => x.row))];
    if (scope === "said") {
      const rows = saidRows(F, 40);
      return [group("moments", "Moments", F.moments.slice(0, 10).map((x) => x.row), { aside: mach() }),
        group("said", LABEL.said, rows, { aside: mach(), note: F.said.total > 40 ? `Showing 40 of ${F.said.total}. Add a word to narrow it.` : null })];
    }
    if (scope === "local") return [group("pinned", "Following", pinned(F.bodies)), group("bodies", "Local bodies", rest(F.bodies)),
      group("topics", "Topics", F.topics.map((x) => x.row)), group("items", "Agenda items", F.items.slice(0, 30).map((x) => x.row))];
    return [];
  };
  /* a followed bill of a session Past sessions hides stays out, as on Today ("bill:HB1001" is the day's record's) */
  const hiddenFollow = (f) => {
    const p = String(f.ref || "").replace(/^bill:/, "").split(":");
    return f.type === "bill" && SG.hidesSession(p.length > 1 ? p[0] : db(() => SG.db.session.code, ""));
  };
  const followRows = (X) => (db(() => SG.db.follows(), []) || []).filter((f) => f && !hiddenFollow(f)).map((f) => {
    const b = X.bills.find((x) => x.ref === f.ref);
    if (b) return pin(R.bill(b));
    const c = X.committees.find((x) => x.id === f.ref);
    if (c) return pin(R.committee(c));
    const bo = X.bodies.find((x) => x.ref === f.ref);
    if (bo) return pin(R.body(bo));
    const p = X.people.find((x) => x.id === f.ref);
    if (p) return pin(R.person(p));
    return { kind: f.type === "sq-body" ? "local" : f.type || "bill", ref: f.ref, route: f.route, title: f.name, titleSrc: f.src, sub: [], src: ids(f.src) };
  });
  /* recent searches live in this viewer's browser; a new viewer sees three seeded ones, marked Demo */
  const RECENT = "ask:recent", SEED = [];
  lane.recent = () => {
    const v = SG.store ? SG.store.get(RECENT, null) : null;
    return Array.isArray(v) ? { list: v.filter((x) => typeof x === "string" && x.trim()).slice(0, 5), seeded: false } : { list: SEED.slice(), seeded: true };
  };
  lane.remember = (q) => {
    const t = String(q || "").trim().slice(0, 80);
    if (t.length < 2 || !SG.store) return;
    const cur = lane.recent();
    SG.store.set(RECENT, [t, ...(cur.seeded ? [] : cur.list).filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 5));
  };
  lane.forget = () => { if (SG.store) SG.store.set(RECENT, []); };
  R.recent = (q) => ({ kind: "recent", route: `#/search?s=${enc(q)}`, title: q, fill: q, src: [] });
  const recentGroup = () => {
    const r = lane.recent();
    return group("recent", "Recent", r.list.map(R.recent), r.seeded ? { flag: "demo" }
      : { aside: `<button class="ask-clear" type="button" data-ask-clear data-ui>Clear</button>` });
  };
  const liveBill = (X) => X.bills.find((b) => b.live) || X.bills.find((b) => followed(b.ref)) || X.bills[0] || null;
  const emptyGroups = (scope, X) => {
    if (scope === "all") {
      const G = [recentGroup()];
      G.push(group("pinned", "Following", followRows(X).slice(0, 4)));
      const b = liveBill(X);
      if (b) G.push(group("actions", "Actions", [A.count(b), A.watch(b)]));
      G.push(group("most", lane.MOST, lane.directory({ limit: 5 }).map((d) => R.person(d.person, { dir: d }))));
      return G;
    }
    if (scope === "bills") {
      /* the day's record hidden by Past sessions: the live session's newest filed bills instead */
      const CB = SG.lane && SG.lane.bills;
      if (!X.bills.length && SG.hidingPast() && CB && CB.now) {
        const cat = (db(() => CB.now(), []) || []).slice().sort((a, b) => String(b.filed || "").localeCompare(String(a.filed || ""))).slice(0, 20);
        return [group("bills", "Bills", cat.map((b) => R.catBill(b, {})))];
      }
      return [group("pinned", "Following", X.bills.filter((b) => followed(b.ref)).map((b) => pin(R.bill(b)))),
        group("bills", "Bills", X.bills.filter((b) => !followed(b.ref)).map((b) => R.bill(b))),
        group("actions", "Actions", X.bills.flatMap((b) => [A.count(b), b.live ? A.watch(b) : null]))];
    }
    if (scope === "people") return [group("actions", "Actions", [A.people()]), group("most", lane.MOST, lane.directory().map((d) => R.person(d.person, { dir: d })))];
    if (scope === "committees") {
      const rank = (h) => (h.status === "live" ? 0 : h.status === "upcoming" ? 1 : 2);
      const hs = X.hearings.slice().sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 ? 0 : SG.time.ms(b.started_at || noon(b.date)) - SG.time.ms(a.started_at || noon(a.date))));
      return [group("actions", "Actions", [A.committees()]), group("committees", "Committees", X.committees.map((c) => R.committee(c))), group("hearings", "Hearings", hs.map((h) => R.hearing(h)))];
    }
    if (scope === "said") {
      const ms = X.moments.slice().sort((a, b) => SG.time.ms(b.at) - SG.time.ms(a.at)).slice(0, 5);
      const withTx = new Set(pastSegs().list.map((x) => x.h.hearing_id));
      const hs = X.hearings.filter((h) => withTx.has(h.hearing_id)).sort((a, b) => SG.time.ms(b.started_at || noon(b.date)) - SG.time.ms(a.started_at || noon(a.date)));
      return [group("moments", "Latest moments", ms.map((m) => R.moment(m)), { aside: mach() }), group("hearings", "Hearings with transcripts", hs.map((h) => R.hearing(h)))];
    }
    if (scope === "local") return [group("bodies", "Local bodies", X.bodies.map((b) => R.body(b))), group("topics", "Topics", X.threads.map((t) => R.topic(t)))];
    return [];
  };
  const draftGroups = () => [];
  lane.search = (q, o = {}) => {
    const scope = SCOPES.some((s) => s.id === o.scope) && scopeOn(o.scope) ? o.scope : "all";
    const M = matcher(q);
    const X = index();
    if (M.empty) return { q: "", scope, groups: emptyGroups(scope, X).map(autoFlag).filter((g) => g.rows.length) };
    const F = collect(M, X);
    const groups = (scope === "all" ? [...searchAll(M, F), ...draftGroups(M.q)] : searchScoped(M, F, scope)).map(autoFlag).filter((g) => g.rows.length || g.note);
    const res = { q: M.q, scope, groups };
    const ln = SG.hidingPast() && (((window.__SESSIONS__ || {}).sessions || []).find((x) => x.code === SG.liveSession()) || {}).name;
    if (F.miss) {
      res.note = ln ? `No ${F.miss} in the ${ln}. Turn on Past sessions in Settings to search older bills.` : `No bill ${F.miss} in this record.`;
    }
    if (!groups.length && !F.miss) res.empty = `No matches for “${M.q}”.`;
    /* matches in the sessions Past sessions hides: the page offers Search past sessions (surfaces/search.js) */
    if (ln && F.past && (scope === "all" || scope === "bills")) {
      res.past = F.past;
      res.pastNote = F.miss ? `No ${F.miss} in the ${ln}.` : !groups.length ? `No matches for “${M.q}” in the ${ln}.` : `${F.past} ${F.past === 1 ? "bill" : "bills"} in past sessions.`;
    }
    return res;
  };
  lane.rows = (q, o = {}) => lane.search(q, o).groups.filter((g) => g.id !== "actions").flatMap((g) => g.rows).filter((r) => r.kind !== "more").slice(0, o.limit || 5);

  /* ---------- Related: the whole record searched by meaning ----------
     The platform's /search/global (stateleg-v2) matches what the words mean across every bill and its text, agendas and
     exhibits, and every hearing's transcript and moments on file, not only the day's. Every hit is a real record with a
     verbatim excerpt. A moment's own title is written by a model and can name a person, so its row shows the hearing's
     name instead; no transcript line or clip names a speaker. A member named in the words ("what did Tucker say about
     prisons") searches that member's reviewed lines only, and only when the server says it applied that filter. Nothing
     shows when the platform is out of reach or slow. */
  const MEDIA_API = (window.SG_CONFIG && typeof window.SG_CONFIG.mediaApi === "string" ? window.SG_CONFIG.mediaApi : "").replace(/\/+$/, "");
  lane.MEDIA_API = MEDIA_API;
  const REL_TYPES = { all: "bills,agendas,transcripts,moments", bills: "bills", said: "transcripts,moments", people: "transcripts,moments", committees: "agendas" };
  const relPut = (id, rec) => { const p = (window.__PROV__ = window.__PROV__ || {}); if (!p[id]) p[id] = rec; return id; };
  const pulledAt = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const TOOL = "platform-api GET /api/search/global";
  /* the record's all-caps names in title case ("JUDICIARY COMMITTEE- SENATE AND HOUSE": "Judiciary Committee - Senate and House") */
  const SMALL_W = new Set("a an and as at by for in of on or the to with".split(" "));
  const KEEP_UP = new Set("alc jbc peer ii iii iv uams uapb ualr asu uca dhs ade dfa".split(" "));
  const tidy = (t) => {
    const s = String(t || "").replace(/\s*-+\s*/g, " - ").replace(/\s+/g, " ").trim();
    if (s !== s.toUpperCase()) return s;
    return s.toLowerCase().split(" ").map((w, i) => {
      const [, pre, core, post] = /^([^a-z0-9]*)(.*?)([^a-z0-9]*)$/.exec(w);
      return pre + (KEEP_UP.has(core) ? core.toUpperCase() : i && SMALL_W.has(core) ? core : core.charAt(0).toUpperCase() + core.slice(1)) + post;
    }).join(" ");
  };
  lane.tidy = tidy;
  const fMDY = new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric", year: "numeric" });
  const dayText = (d) => fMDY.format(new Date(SG.time.ms(noon(d))));
  /* words that only carry the question ("what did ... say about"), dropped once a member is named */
  const ASKING = new Set("say said says saying talk talked talking speak spoke mention mentioned sen rep senator representative".split(" "));
  /* a member named in the words: the full name (with or without the title), or a last name only one member has, right
     after "Sen." or "Rep." or right before "said" or "say" ("does English language instruction qualify" names no one);
     the other content words are the search */
  const BEFORE_NAME = new Set("sen rep senator representative".split(" "));
  const AFTER_NAME = new Set("say said says saying talk talked talking speak spoke mention mentioned".split(" "));
  const speakerIn = (q) => {
    const ws = words(q);
    const low = ` ${ws.join(" ")} `;
    const people = (index().people || []).filter((p) => p && p.legislator_id && p.last_name);
    const full = people.filter((p) => [p.display_name, p.full_name, p.plain_name, p.name].some((x) => { const n = words(x || "").join(" "); return n && low.includes(` ${n} `); }));
    const named = (p) => {
      const n = words(p.last_name);
      return n.length > 0 && ws.some((w, i) => n.every((x, k) => ws[i + k] === x) && (BEFORE_NAME.has(ws[i - 1]) || AFTER_NAME.has(ws[i + n.length])));
    };
    const last = people.filter(named);
    const person = full.length === 1 ? full[0] : last.length === 1 ? last[0] : null;
    if (!person) return null;
    const name = new Set([person.display_name, person.full_name, person.plain_name, person.name, person.last_name].flatMap((x) => words(x || "")));
    const rest = ws.filter((w) => !name.has(w) && !ASKING.has(w) && !STOP.has(w));
    return rest.length ? { person, q: rest.join(" ") } : null;
  };
  lane.speakerIn = speakerIn;
  const excerpt = (text, M, o = {}) => {
    const s = String(text || "").replace(/\s+/g, " ").trim();
    return snip(s, M && !M.empty ? M.ranges(s) : [], { len: o.len || 170, lead: 40, sentence: !!o.sentence });
  };
  /* bill text as the PDF extracts it, less the page furniture: the stricken/underlined notice, the drafting stamp
     ("*CRH083* 04-07-2025 11:17:13 CRH083"), the page header, "As Engrossed: S2/25/25" and the margin line numbers, which show up
     as small integers counting up by one, a line's width apart */
  const billSnip = (t) => {
    const s = String(t || "").replace(/\s+/g, " ")
      .replace(/Stricken language would be deleted from and underlined language would be added to (?:present )?law\.?/gi, " ")
      .replace(/\*[A-Z0-9]{3,}\*(?:\s+\d{2}-\d{2}-\d{4}\s+\d{2}:\d{2}:\d{2}\s+[A-Z0-9]+)?/g, " ")
      .replace(/As Engrossed:(?:\s+[HS]\d{1,2}\/\d{1,2}\/\d{2,4})+/g, " ")
      .replace(/\bAct \d+ of the (?:Regular|Fiscal|Extraordinary) Session\b/g, " ")
      .replace(/\bState of Arkansas\s+\d+(?:st|nd|rd|th)\s+General Assembly\s+A Bill\b(?:\s+(?:Regular|Fiscal|Extraordinary) Session, \d{4}\b)?/g, " ");
    const nums = [...s.matchAll(/(^|\s)(\d{1,2})(?=\s|$)/g)].map((m) => ({ at: m.index + m[1].length, n: +m[2], len: m[2].length }));
    const drop = new Set();
    nums.forEach((x, i) => { const y = nums[i + 1]; if (y && y.n === x.n + 1 && x.n >= 1 && y.n <= 36 && y.at - x.at >= 25) { drop.add(i); drop.add(i + 1); } });
    let out = "", from = 0;
    nums.forEach((x, i) => { if (drop.has(i)) { out += s.slice(from, x.at); from = x.at + x.len; } });
    return (out + s.slice(from)).replace(/\s+/g, " ").trim();
  };
  lane.billSnip = billSnip;
  const relRow = async (h, M) => {
    const c = h.cite || {};
    const day = String(h.date || c.hearing_date || c.meeting_date || "").slice(0, 10);
    /* a record dated after the replay's clock has not happened yet */
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day > SG.time.ymd(now())) return null;
    if (h.type === "bill") {
      const BC = SG.lane && SG.lane.bills;
      const key = `${c.session_code}:${c.bill_id}`;
      const b = BC && BC.get ? BC.get(key) : null;
      if (!b || !b.filed || b.filed > SG.time.ymd(now()) || SG.hidesSession(b.session)) return null;
      const row = R.catBill(b, { M });
      const also = b.session === BC.CORE_SESSION ? [`bill:${b.id}`] : [];
      if (!h.snippet) return { ...row, chip: "Bill", also };
      const text = billSnip(h.snippet);
      const sid = relPut(`platform-text:${b.key}`, { kind: "record", title: `${b.id} (${b.session}) bill text, as the StateGov platform's search returns it`, tool: TOOL, url: b.pdf || undefined, pulled_at: pulledAt() });
      const line = BC.hasText(b) && SG.db && SG.db.textLine ? await SG.db.textLine(b.key, text).catch(() => null) : null;
      const pg = /^(\d+)-(\d+)$/.exec(line || "");
      return { ...row, also, route: line ? `${BC.route(b)}?text=latest&full=1&line=${enc(line)}` : BC.readRoute(b), sub: [], snip: excerpt(text, M), snipSrc: sid, verbatimSnip: true,
        src: ids(b.src, sid), chip: "Bill text", count: pg ? { text: `Page ${pg[1]}, line ${pg[2]}`, src: sid } : null };
    }
    if (h.type === "agenda") {
      const url = c.document_url || c.agenda_pdf_url || "";
      if (!/^https:\/\//.test(url)) return null;
      const label = tidy(c.document_label || h.title || "Agenda");
      const id = relPut(`platform-agenda:${String(h.id || "").replace(/^[a-z]+:/, "")}`, { kind: "record", title: `${label}, ${tidy(c.committee || "")}, ${day}`, tool: TOOL, url, pulled_at: pulledAt() });
      return { kind: "agenda", ref: h.id, route: url, external: true, title: label, titleSrc: id, snip: excerpt(h.snippet, M), snipSrc: id,
        atHtml: day ? `<span${attr([id])}>${esc(dayText(day))}</span>` : "", src: [id], chip: c.agenda_kind === "document" ? "Exhibit" : "Agenda" };
    }
    const sameDay = false;
    if (h.type === "transcript") {
      const hid = c.hearing_id, local = `seg:${hid}:${c.segment_idx}`;
      /* a line the day's record holds opens as the word search shows it */
      if (pastSegs().set.has(local)) {
        const x = pastSegs().list.find((y) => y.s.id === local);
        if (x) { const r = R.said({ hearing: x.h, seg: x.s, ranges: M.ranges(x.s.text), focus: null }); return { ...r, snip: excerpt(x.s.text, M, { sentence: true }), chip: "Said" }; }
      }
      if (sameDay) return null;
      const name = tidy(h.title) || "Hearing";
      const id = relPut(`media-seg:${hid}:${c.segment_idx}`, { kind: "record", title: `${name}, ${day}: automatic transcript, passage ${c.segment_idx}`, tool: "media-api GET /api/modules/media/hearings/{id}/transcript",
        url: `${MEDIA_API}/hearings/${hid}/transcript`, pulled_at: pulledAt() });
      return { kind: "said", ref: local, route: `#/hearing/${hid}?t=${Math.floor((Number(c.start_ms) || 0) / 1000)}&seg=${c.segment_idx}`, title: name, titleSrc: id,
        snip: excerpt(h.snippet, M, { sentence: true }), snipSrc: id, atHtml: day ? `<span${attr([id])}>${esc(dayText(day))}</span>` : "", src: [id], chip: "Said" };
    }
    if (h.type === "moment") {
      if (sameDay) return null;
      const hid = c.hearing_id;
      const id = relPut(`media-moment:${c.moment_id}`, { kind: "record", title: `Moment ${c.moment_id} of hearing ${hid}, ${day}: automatic transcript`, tool: "media-api GET /api/modules/media/hearings/{id}/moments",
        url: `${MEDIA_API}/hearings/${hid}/moments`, pulled_at: pulledAt() });
      return { kind: "moment", ref: h.id, route: `#/hearing/${hid}?t=${Math.floor((Number(c.start_ms) || 0) / 1000)}&seg=${c.seg_start_idx}`, title: tidy(c.hearing_title) || "Hearing", titleSrc: id,
        snip: excerpt(h.snippet, M, { sentence: true }), snipSrc: id, atHtml: day ? `<span${attr([id])}>${esc(dayText(day))}</span>` : "", src: [id], chip: "Moment" };
    }
    return null;
  };
  const relCache = new Map();
  /* -> {rows, speaker} or null. o.scope picks the kinds, o.limit the rows, o.skip the refs other groups already show */
  lane.related = async (q, o = {}) => {
    const PL = SG.platform;
    const scope = o.scope || "all";
    const raw = String(q || "").trim().slice(0, 200);
    if (!PL || typeof PL.get !== "function" || !PL.available || !PL.available()) return null;
    if (raw.length < 3 || /^[a-z]{1,4}\s*\.?\s*\d+$/i.test(raw) || !REL_TYPES[scope]) return null;
    const sp = speakerIn(raw);
    if (scope === "people" && !sp) return null;
    const limit = o.limit || 5;
    const p = new URLSearchParams({ q: sp ? sp.q : raw, types: sp ? "transcripts" : REL_TYPES[scope], limit: String(Math.min(30, limit + 10)), budget_ms: "2000" });
    if (sp) p.set("speaker", sp.person.legislator_id);
    const key = p.toString();
    let body = relCache.get(key);
    if (!body) {
      const r = await PL.get(`/search/global?${key}`, { anonymous: true, timeout: 2500 });
      if (!r.ok || !r.body || !Array.isArray(r.body.hits)) return null;
      /* a server that ignored the speaker filter would put other voices under "Said by" */
      if (sp && r.body.speaker !== sp.person.legislator_id) return null;
      body = r.body;
      relCache.set(key, body);
      if (relCache.size > 40) relCache.delete(relCache.keys().next().value);
    }
    const M = matcher(sp ? sp.q : raw);
    const skip = o.skip || new Set();
    const rows = [];
    for (const h of body.hits) {
      const row = await relRow(h, M).catch(() => null);
      if (!row || !rowOk(row) || skip.has(row.ref) || (row.also || []).some((x) => skip.has(x)) || rows.some((x) => x.ref === row.ref)) continue;
      rows.push(row);
      if (rows.length >= limit) break;
    }
    return { rows, speaker: sp ? sp.person : null };
  };
  /* the group: "Related", or "Said by <member>" when the words named one */
  ui.askRelated = (res, o = {}) => {
    if (!res || !res.rows || !res.rows.length) return "";
    const id = o.id || "ask", box = o.box !== false, hid = `${id}-gr`;
    const said = res.rows.some((r) => r.kind === "said" || r.kind === "moment");
    const sp = res.speaker;
    const label = sp ? `<span${tag(sp.src)}>Said by ${esc(sp.display_name || sp.name)}</span>` : `<span data-ui>Related</span>`;
    const rows = res.rows.map((r, i) => ui.askRow(r, { box, id: `${id}-r${i}`, sel: false }).replace('data-key="', 'data-key="rel:')).join("");
    return `<div class="ask-grp ask-grp--related"${box ? ` role="group" aria-labelledby="${hid}"` : ""}><div class="sg-pal-h ask-h" id="${hid}">${label}${said ? mach() : ""}</div>${rows}</div>`;
  };
  /* draws the group into a result list once the platform answers: under the word matches, or first when the words
     matched nothing. Returns a function that cancels a pending draw */
  lane.relatedInto = (list, q, o = {}) => {
    let live = true;
    const t = setTimeout(async () => {
      const shown = () => new Set([...list.querySelectorAll(".ask-opt[data-ref]")].map((el) => el.getAttribute("data-ref")));
      const res = await lane.related(q, { scope: o.scope, limit: o.limit, skip: shown() }).catch(() => null);
      if (!live || !list.isConnected || !res) return;
      const now0 = shown();
      res.rows = res.rows.filter((r) => !now0.has(r.ref));
      const lb = list.querySelector(".ask-lb");
      if (!lb || !res.rows.length) return;
      const empty = list.querySelector(".ask-empty");
      lb.insertAdjacentHTML(empty ? "afterbegin" : "beforeend", ui.askRelated(res, { id: o.id, box: o.box }));
      if (empty) empty.remove();
      if (o.done) o.done(!!empty);
    }, o.wait == null ? 300 : o.wait);
    return () => { live = false; clearTimeout(t); };
  };

  /* ---------- SG.ui helpers ---------- */
  const KIND_ICON = { agenda: "doc", watchlist: "list", bill: "doc", person: "person", committee: "hearings", hearing: "record", moment: "play", said: "record", local: "rooms",
    item: "list", topic: "list", note: "team", mate: "team", more: "chev-r", recent: "clock", draft: "draft" };
  const ACT_ICON = { count: "count", follow: "bell", clip: "clip", watch: "play", people: "person", committees: "committee", drafts: "draft", hopper: "doc" };
  ui.askScopes = (cur = "all", o = {}) =>
    `<div class="ask-scopes" role="radiogroup" aria-label="Search in"${o.id ? ` id="${esc(o.id)}-scopes"` : ""}>` +
    lane.scopes.map((s) => ui.chip(s.label, { on: s.id === cur, href: `#/search?scope=${s.id}`, attrs: `role="radio" aria-checked="${s.id === cur}" data-ask-scope="${s.id}"` })).join("") + `</div>`;

  ui.askRow = (r, o = {}) => {
    if (!rowOk(r)) return "";
    const box = o.box !== false;
    const src = ids(r.src);
    const need = r.flag || kindIn(src);
    const own = need && need !== o.scoped ? need : null;
    const key = `${r.kind}:${r.act || ""}:${r.ref || r.route || r.title}`;
    const a = [
      `class="sg-pal-i ask-opt ask-opt--${r.kind}${r.act ? ` ask-opt--${r.act}` : ""}"`,
      box ? `role="option" id="${esc(o.id || "")}" tabindex="-1" aria-selected="${o.sel ? "true" : "false"}"` : "",
      `href="${esc(r.route || "#/search")}"`,
      r.external ? `target="_blank" rel="noopener"` : "",
      src.length ? attr(src).trim() : "data-ui",
      own ? "data-mark-scope" : "",
      r.act ? `data-ask-act="${esc(r.act)}"` : "",
      r.ref ? `data-ref="${esc(r.ref)}"` : "",
      r.scope ? `data-ask-scope="${esc(r.scope)}"` : "",
      r.fill ? `data-ask-q="${esc(r.fill)}"` : "",
      `data-key="${esc(key)}"`,
    ].filter(Boolean).join(" ");
    const po = r.portrait && (r.portrait.thumb || r.portrait.file) ? r.portrait : null;
    /* rule 43: a bill row leads with its lamp tile (kit-ui's SG.ui.billTile), never an "HB" text plate */
    const lamp = r.kind === "bill" && typeof ui.billTile === "function" ? ui.billTile(String(r.title || "").replace(/\s+/g, "")) : "";
    const pic = lamp ? lamp
      : po ? `<img src="${esc(po.thumb || po.file)}" alt="" decoding="async"${srcOnly(po.src)}>`
      : r.room && r.room.file ? `<img class="ask-room" src="${esc(r.room.file)}" alt="" decoding="async"${srcOnly(r.room.src)}>`
      : r.initials ? `<span class="ask-ini"${tag(r.initialsSrc)}>${esc(r.initials)}</span>`
      : r.plate ? `<span class="ask-plate" aria-hidden="true">${esc(r.plate)}</span>`
      : I((r.act && ACT_ICON[r.act]) || KIND_ICON[r.kind] || "search");
    const title = `<span class="sg-pal-t ask-t"${tag(r.titleSrc)}>${r.titleHtml || esc(r.title)}</span>`;
    let line = "";
    if (r.quote) line = `<span class="ask-snip ask-snip--q">${r.quotePre ? `<span class="ask-el" aria-hidden="true">\u2026</span>` : ""}<span data-quote${srcOnly(r.quoteSrc)}>${r.quoteHtml || esc(r.quote)}</span>${r.quotePost ? `<span class="ask-el" aria-hidden="true">\u2026</span>` : ""}</span>`;
    else if (r.snip) line = `<span class="ask-snip"${r.verbatimSnip ? " data-verbatim" : ""}${tag(r.snipSrc)}>${r.snip}</span>`;
    /* the record line may take two lines rather than cut the fact that matters (OWN-O16); the dot stays with the part before it */
    /* rule 58: data's no-break rule (SG.say.nb): a short part after a dot joins it ("HB1001 · Tue 10:31 AM" wraps as one piece) */
    else if (r.sub && r.sub.length) line = `<span class="sg-pal-s ask-s">${r.sub.map((p, i) => {
      /* rule 58: "Recommended HB1001", "Senate floor" and "House floor" each stay whole, so a 360 line breaks only at a dot */
      const sh = i > 0 && !p.html && String(p.text || "").length <= 12;
      return (i ? `<span aria-hidden="true">${sh ? "\u00a0·\u00a0" : "\u00a0· "}</span>` : "") +
        `<span${tag(p.src)}>${p.html || esc(sh ? nbp(p.text).replace(/ /g, "\u00a0") : nbp(p.text).replace(/\b(Recommended|Senate|House) (?=(?:HB|SB|HJR|SJR|HR|SR)\d|floor\b)/g, "$1\u00a0"))}</span>`;
    }).join("")}</span>`;
    const meta = [];
    if (r.live) meta.push(`<span class="ask-live"${tag(r.live.src)}>${ui.dot()}<span>${esc(r.live.text)}</span></span>`);
    else if (r.atHtml) meta.push(r.atHtml);
    else if (r.at) meta.push(ui.time(r.at, { src: r.atSrc }));
    /* data's own count carries its data-say (speeches:<person>), so phrasecheck compares it across surfaces */
    if (r.count) meta.push(r.count.html ? `<span class="ask-n">${r.count.html}</span>` : `<span class="ask-n"${tag(r.count.src)}>${esc(r.count.text)}</span>`);
    if (r.chip) meta.push(`<span class="ask-k" data-ui>${esc(r.chip)}</span>`);
    if (own) meta.push(ui.flag(own));
    if (box) meta.push(`<span class="ask-go" aria-hidden="true">${ui.kbd("↵")}</span>`);
    return `<a ${a}><span class="sg-pal-ic ask-ic${lamp ? " ask-ic--tile" : ""}">${pic}</span><span class="ask-tx">${title}${line}</span>${meta.length ? `<span class="ask-m">${meta.join("")}</span>` : ""}</a>`;
  };

  ui.askResults = (res, o = {}) => {
    if (!res) return "";
    const box = o.box !== false, id = o.id || "ask";
    let n = 0;
    /* a row that says "now" is the replay's now: the first group holding one carries the replay label
       (shown where the palette covers the shell's own label: the full-screen phone search) */
    const groups = (res.groups || []).map((g, gi) => {
      if (!g.rows.length && !g.note) return "";
      const hid = `${id}-g${gi}`;
      const head = o.heads === false ? "" : `<div class="sg-pal-h ask-h" id="${hid}"><span${g.labelSrc ? tag(g.labelSrc) : " data-ui"}>${esc(g.label)}</span>${g.flag ? ui.flag(g.flag) : ""}${g.aside || ""}</div>`;
      const rows = g.rows.map((r) => { const i = n++; return ui.askRow(r, { box, id: `${id}-o${i}`, sel: box && i === (o.sel || 0), scoped: g.flag || null }); }).join("");
      return `<div class="ask-grp ask-grp--${esc(g.id)}"${box ? ` role="group" aria-labelledby="${hid}"` : ""}${g.flag ? " data-mark-scope" : ""}>${head}${rows}${g.note ? `<p class="ask-note" data-ui>${esc(g.note)}</p>` : ""}</div>`;
    }).join("");
    const past = o.past && res.past ? `<div class="ask-note ask-note--top" data-ask-pastbar data-ui><span>${esc(res.pastNote)}</span> ` +
      `${ui.button("Search past sessions", { kind: "secondary", size: "s", icon: "search", attrs: "data-ask-past" })}</div>` : "";
    return (past || (res.note ? `<p class="ask-note ask-note--top" data-ui>${esc(res.note)}</p>` : "")) +
      (res.empty && !past ? `<p class="sg-pal-empty ask-empty" data-ui>${esc(res.empty)}</p>` : "") +
      `<div class="ask-lb"${box ? ` id="${id}-lb" role="listbox" aria-label="Results"` : ""}>${groups}</div>`;
  };

  /* ---------- the palette ---------- */
  let palN = 0;
  const palInner = (q, o) => {
    const id = `ask-pal-${++palN}`;
    const k = ui.kbd;
    return { id, html:
      `<div class="sg-pal-in ask-in"><label class="sg-pal-f ask-in-f">${I("search")}<input type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="${id}-lb" aria-label="Search the record" ` +
      `enterkeyhint="go" inputmode="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Search the record" value="${esc(q)}">` +
      `${k("esc")}</label><button class="sg-pal-x" type="button" data-close aria-label="Close search">${I("x")}</button></div>` +
      `<div class="ask-bar">${ui.askScopes(o.scope || "all", { id })}</div>` +
      `<div class="sg-pal-list ask-list" id="${id}-list"></div>` +
      `<div class="sg-pal-foot ask-foot" data-ui><span>${k("↑")}${k("↓")} move</span><span>${k("↵")} open</span><span>${k("esc")} close</span></div>` };
  };
  /* a scope row that scrolls sideways keeps the chosen chip in view, clear of the edge fade */
  const showChip = (sc) => {
    const on = sc && sc.querySelector('[aria-checked="true"]');
    if (!on || sc.scrollWidth <= sc.clientWidth) return;
    const r = on.getBoundingClientRect(), b = sc.getBoundingClientRect(), pad = Math.min(48, b.width / 6);
    if (r.right > b.right - pad) sc.scrollLeft += r.right - b.right + pad;
    else if (r.left < b.left + pad) sc.scrollLeft -= b.left + pad - r.left;
  };
  lane.showChip = showChip;
  const control = (panel, id, o = {}) => {
    const input = panel.querySelector("input");
    const list = panel.querySelector(".ask-list");
    const bar = panel.querySelector(".ask-bar");
    let scope = o.scope || "all", sel = 0, drawn = scope;
    const opts = () => [...list.querySelectorAll('.ask-opt[role="option"]')];
    const mark = (scroll) => {
      const os = opts();
      if (!os.length) { input.removeAttribute("aria-activedescendant"); return; }
      sel = Math.max(0, Math.min(sel, os.length - 1));
      os.forEach((el, i) => el.setAttribute("aria-selected", String(i === sel)));
      input.setAttribute("aria-activedescendant", os[sel].id);
      if (scroll) os[sel].scrollIntoView({ block: "nearest" });
    };
    const draw = (d = {}) => {
      const before = d.keep ? (opts()[sel] || { dataset: {} }).dataset.key : null;
      const top = list.scrollTop;
      const res = lane.search(input.value, { scope });
      list.innerHTML = ui.askResults(res, { box: true, id, sel: -1 });
      if (drawn !== scope) {
        const was = bar.firstElementChild ? bar.firstElementChild.scrollLeft : 0;
        bar.innerHTML = ui.askScopes(scope, { id });
        drawn = scope;
        if (bar.firstElementChild) { bar.firstElementChild.scrollLeft = was; showChip(bar.firstElementChild); }
      }
      const os = opts();
      sel = 0;
      if (before) { const i = os.findIndex((el) => el.dataset.key === before); if (i >= 0) sel = i; list.scrollTop = top; } else list.scrollTop = 0;
      mark(false);
      textGroup();
      relGroup();
    };
    /* Related: the record searched by meaning, a moment after the typing stops; a reply to an older query is dropped */
    let relStop = () => {};
    const relGroup = () => {
      relStop();
      if (o.still || !lane.relatedInto) return;
      relStop = lane.relatedInto(list, input.value, { scope, id, limit: scope === "all" ? 5 : 20, done: (lead) => { if (lead) sel = 0; mark(false); } });
    };
    /* "Has anyone filed this?": bills whose own text holds the words, as one more group once the text search answers
       (SG.db.searchText, the app's shipped bill text); a reply to an older query is dropped */
    let textN = 0;
    const textGroup = () => {
      const q = input.value.trim(), n = ++textN;
      if (o.still || !can("bills") || q.length < 3 || /^[a-z]{1,4}\s*\d+$/i.test(q) || (scope !== "all" && scope !== "bills")) return;
      if (!SG.db || typeof SG.db.searchText !== "function" || typeof ui.billTextHit !== "function") return;
      SG.db.searchText(q, { limit: scope === "bills" ? 8 : 3, web: false }).then((r) => {
        if (n !== textN || !list.isConnected || !r || !r.hits.length) return;
        const lb = list.querySelector(".ask-lb");
        if (!lb) return;
        const B = SG.lane && SG.lane.bills;
        const at = opts().length;
        const del = (p) => p.map(([x, k]) => (k === "del" ? `<del>${esc(x)}</del>` : k === "hit" ? `<mark class="ask-hit">${esc(x)}</mark>` : esc(x))).join("");
        const rows = r.hits.map((h, i) => {
          const first = h.lines[0] && h.lines[0].at, pg = /^(\d+)-(\d+)$/.exec(first || "");
          const route = B && B.hasText(h.b) && first ? `${B.route(h.b)}?text=latest&full=1&line=${encodeURIComponent(first)}` : B ? B.route(h.b) : "#/bills";
          const row = { kind: "bill", ref: `bill:${h.b.key}`, route, title: h.b.id, titleSrc: h.b.src, src: ids(h.b.src, h.src),
            snip: h.lines.map((l) => del(l.parts)).join(" "), snipSrc: h.src, verbatimSnip: true,
            count: pg ? { text: `Page ${pg[1]}, line ${pg[2]}`, src: h.src } : null };
          return ui.askRow(row, { box: true, id: `${id}-o${at + i}`, sel: false }).replace('data-key="bill:', 'data-key="text:');
        }).join("");
        const hid = `${id}-gt`;
        lb.insertAdjacentHTML("beforeend", `<div class="ask-grp ask-grp--text" role="group" aria-labelledby="${hid}"><div class="sg-pal-h ask-h" id="${hid}"><span data-ui>In the bill text</span></div>${rows}</div>`);
        const empty = list.querySelector(".ask-empty");
        if (empty) empty.remove();
        mark(false);
      });
    };
    const go = (href) => {
      if (!href) return;
      if (/^https:\/\//.test(href)) { window.open(href, "_blank", "noopener"); return; }
      if (!o.still) lane.remember(input.value);
      if (ui.closeLayers) ui.closeLayers(true);
      SG.go(href);
    };
    const setScope = (s) => { if (!SCOPES.some((x) => x.id === s) || !scopeOn(s)) return; scope = s; draw(); try { input.focus({ preventScroll: true }); } catch (e) { /* gone */ } };
    const activate = (el) => {
      const sc = el.getAttribute("data-ask-scope");
      if (sc) { setScope(sc); return; }
      const fill = el.getAttribute("data-ask-q");
      if (fill != null) { input.value = fill; draw(); try { input.focus({ preventScroll: true }); } catch (e) { /* gone */ } return; }
      const act = el.getAttribute("data-ask-act"), ref = el.getAttribute("data-ref");
      if (act === "follow" && SG.actions && SG.actions.follow) {
        if (window.SG.native && SG.native.haptic) SG.native.haptic("light");
        SG.actions.follow(ref, "All", { from: el });
        return;
      }
      if (act === "clip" && can("clips") && SG.actions && SG.actions.clip) { SG.actions.clip(ref, { from: el }); return; }
      go(el.getAttribute("href"));
    };
    if (!o.still) {
      input.addEventListener("input", () => draw());
      input.addEventListener("keydown", (e) => {
        if (e.isComposing) return;
        const os = opts();
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          if (!os.length) return;
          e.preventDefault();
          sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + os.length) % os.length;
          mark(true);
        } else if (e.key === "Enter") {
          e.preventDefault();
          const el = os[sel];
          if (el) activate(el); else if (input.value.trim()) go(`#/search?s=${enc(input.value.trim())}`);
        }
      });
      list.addEventListener("mousemove", (e) => {
        const el = e.target.closest('.ask-opt[role="option"]');
        if (!el) return;
        const i = opts().indexOf(el);
        if (i >= 0 && i !== sel) { sel = i; mark(false); }
      });
      panel.addEventListener("click", (e) => {
        const t = e.target;
        if (!t || !t.closest) return;
        const sc = t.closest("[data-ask-scope]");
        if (sc && panel.contains(sc)) { e.preventDefault(); e.stopPropagation(); if (sc.classList.contains("ask-opt")) activate(sc); else setScope(sc.getAttribute("data-ask-scope")); return; }
        if (t.closest("[data-ask-clear]")) { e.preventDefault(); lane.forget(); draw(); try { input.focus({ preventScroll: true }); } catch (x) { /* gone */ } return; }
        if (t.closest("[data-act], [data-close]")) return;
        const opt = t.closest(".ask-opt");
        if (opt) { e.preventDefault(); activate(opt); return; }
        const a = t.closest('a[href^="#/"]');
        if (a) { e.preventDefault(); go(a.getAttribute("href")); }
      });
      bar.addEventListener("keydown", (e) => {
        if (e.key !== " ") return;
        const sc = e.target.closest && e.target.closest("[data-ask-scope]");
        if (sc) { e.preventDefault(); setScope(sc.getAttribute("data-ask-scope")); }
      });
    }
    return { draw, input, setScope };
  };
  const palette = (q = "", o = {}) => {
    const host = o.host || null;
    const desk = SG.shell && typeof SG.shell.isDesk === "function" ? SG.shell.isDesk(host) : true;
    const inner = palInner(q, { desk, scope: o.scope });
    if (o.still) {
      /* the component sheet: drawn at rest, no listeners, no focus, no motion */
      const layer = SG.h(`<div class="sg-layer sg-layer--pal ask-layer" data-layer="pal" data-still><div class="sg-veil"></div>` +
        `<div class="sg-pal sg-glass ask-pal" role="dialog" aria-modal="true" aria-label="Search" tabindex="-1">${inner.html}</div></div>`);
      (host || document.body).appendChild(layer);
      const panel = layer.lastElementChild;
      control(panel, inner.id, { still: true, scope: o.scope }).draw();
      return { type: "pal", layer, panel, host, still: true, data: {} };
    }
    /* a lane layer on the shell's stack: the shell keeps focus, Esc, Tab, the veil and the motion */
    const rec = ui.layer("pal", `<div class="sg-pal sg-glass ask-pal" role="dialog" aria-modal="true" aria-label="Search" tabindex="-1">${inner.html}</div>`,
      { focus: "input", host: o.host });
    if (!rec || !rec.panel) return rec;
    rec.layer.classList.add("ask-layer");
    const c = control(rec.panel, inner.id, { scope: o.scope });
    c.draw();
    const offs = [
      SG.on("tick", (e) => { if (e && Math.floor(e.now / 60000) !== Math.floor(e.prev / 60000)) c.draw({ keep: true }); }),
      SG.on("follows", () => c.draw({ keep: true })),
    ];
    const prev = rec.onClose;
    rec.onClose = () => { offs.forEach((f) => f()); if (prev) prev(); };
    return rec;
  };
  if (SG.shell) SG.shell.palette = palette;
  lane.palette = palette;
  lane.control = control;

  /* ---------- component sheet ---------- */
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    const page = (html) => `<div class="ask-kit">${html}</div>`;
    const box = (html) => `<div class="sg-pal sg-glass ask-pal ask-pal--kit"><div class="sg-pal-list ask-list">${html}</div></div>`;
    const rowsFor = (q, scope) => lane.search(q, { scope }).groups;
    kit.add({ id: "ask-scopes", group: "Blocks", name: "Search scopes", frame: "phone",
      helper: "SG.ui.askScopes(scope, {id}) · chips that switch what one field searches",
      variants: ["All", "Bills", "People", "Committees", "Said in hearings", "Local", "scrolls sideways on the phone"],
      demo: () => page(ui.askScopes("all") + ui.askScopes("said")) });
    kit.add({ id: "ask-row", group: "Blocks", name: "Search result rows", frame: "phone",
      helper: "SG.ui.askRow(row, {box, id, sel, scoped}) · one row shape for every kind, an option in the palette and a link on the page",
      variants: ["bill", "person with portrait and moments", "committee with its next meeting", "hearing, live", "moment with a verbatim quote", "said: a transcript line with its time, never attributed",
        "local body", "agenda item with its outcome", "topic, generated", "team note, demo", "action: count, follow, clip, watch", "more"],
      demo: () => {
        const pick = (q, scope, gid, n) => { const g = rowsFor(q, scope).find((x) => x.id === gid); return g ? g.rows.slice(0, n) : []; };
        const rows = [...pick("HB1001", "all", "pinned", 1), ...pick("eaves", "all", "people", 1), ...pick("eaves", "all", "moments", 1), ...pick("eaves", "all", "said", 1),
          ...pick("revenue", "committees", "pinned", 1), ...pick("main street", "local", "items", 1), ...pick("", "local", "topics", 1),
          ...pick("roll call", "all", "team", 1), ...pick("HB1001", "all", "actions", 2)];
        return box(`<div class="ask-lb">${rows.map((r, i) => ui.askRow(r, { box: true, id: `kit-ask-o${i}`, sel: i === 0 })).join("")}</div>`);
      } });
    kit.add({ id: "ask-related", group: "Blocks", name: "Related hearing records", frame: "phone",
      helper: "SG.ui.askRelated({rows}, {box, id})",
      variants: ["Hearing moment", "Transcript passage"],
      demo: (host, { theme }) => {
        const groups = rowsFor("general revenue", "said");
        const rows = groups.filter((g) => g.id === "moments" || g.id === "said").flatMap((g) => g.rows.slice(0, 1));
        return box(ui.askRelated({ rows }, { box: false, id: `kit-ask-related-${theme}` }));
      } });
    kit.add({ id: "ask-results", group: "Blocks", name: "Grouped results", frame: "phone",
      helper: "SG.ui.askResults(res, {box, id, sel}) · res from SG.lane.ask.search(q, {scope})",
      variants: ["typed eaves: People, Actions, Bills, Moments, Said in hearings", "pinned: Following, every matched follow, no Demo flag", "Team group only, marked Demo", "no bill by that number", "no matches"],
      demo: () => box(ui.askResults(lane.search("eaves"), { box: true, id: "kit-ask-r" })) + box(ui.askResults(lane.search("SB 9999"), { box: true, id: "kit-ask-n" })) });
  }
})();
