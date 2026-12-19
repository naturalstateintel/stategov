/* College desk: the lane and blocks behind Amendments (#/amendments), Progress (#/progress), Watch lists (#/lists,
   #/list/<id>), outside reviews (#/reviews, #/guest/<id>), the Today card and the bill page's version, amendments,
   send and share block. Brought over from the retired app's college desks, in this app's own components.

   SG.lane.college (C) reads window.__COLLEGE__ (scripts/build_college.py): real ArkLeg records for the 2025 Regular and
   2026 Fiscal sessions (every amendment with its official PDF, each bill's stage dates read from its action history, the
   text it is on) and the Demo desk: a fictional university system, its watch lists (title rules over real bills),
   fictional outside reviewers, their requests and answers, and a teammate share. The Demo desk never emails anyone.
   Signed in, Send for review is real: one bill to any email addresses through the platform API (api/reviews.py), each
   person's own no-login link to review.html, their comments back on #/reviews and the bill page. The service emails the
   link only when its REVIEW_EMAIL_ENABLED flag is on; otherwise the reader copies each link.

   The clock gates everything: an amendment, a stage date or a text shows once its day has come (Past never shows a day
   after the data set was built). A step the record does not show is blank ("Not yet"), never zero.

   Kept on this device (SG.store, documented in docs/DATA-CONTRACT.md):
     college_lists   {listId: {add: [key], rm: [key]}}   bills you added to or took off a watch list
     my_lists        [{id, name, goals, bills, dismissed, mute, keywords, at}]   your own watch lists: goals, bills, skipped suggestions, ignored
                     words, and keywords (SG-87: the account matches new filings against them, core/sync.js)
     list_alerts     {listId: {mode, stages, campuses}}  alert settings per watch list
     list_seen       {listId: ms}                        when you last looked at a list (changed-since markers)
     review_sends    [send]                              review requests you sent (Demo reviewers)
     review_answers  {sendId: {opened, answers, at}}     what a guest opened and answered on this device
     shares          [share]                             bills and moments you sent to a teammate
     amend_view      {range, list, tri}                  the Amendments page's last view (list: all, mine or a list id; tri: hide drops Cosmetic) */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const esc = (s) => SG.esc(s);
  /* an amendment's status as a 6px status dot in its tone: adopted yea, rejected or failed nay, withdrawn muted */
  const stDot = (st) => { const t = String(st || "").toLowerCase(); return "sg-status-dot cd-st-dot" + (/adopt/.test(t) ? " sg-status-dot--yea" : /reject|fail|tabled/.test(t) ? " sg-status-dot--nay" : /withdr/.test(t) ? " sg-status-dot--muted" : ""); };
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("college:", e && e.message); return fallback; }
  };
  const ids = (...xs) => ui.ids(...xs);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const C = ((SG.lane = SG.lane || {}).college = SG.lane.college || {});
  const EMPTY = { sessions: [], lists: [], bills: {}, extra: [], more: [], amendments: [], campuses: [], org: null, demo: { reviewers: [], sends: [], shares: [], answers: [] } };
  const D = () => window.__COLLEGE__ || EMPTY;
  const B = () => (SG.lane && SG.lane.bills) || null;
  const today = () => SG.time.ymd(SG.clock.now());
  const seen = (d) => !!d && String(d).slice(0, 10) <= today();
  const noon = (d) => SG.time.at(String(d).slice(0, 10), "12:00:00");
  const fShort = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  /* a record day ("2025-04-14") as "Apr 14": the day itself, never shifted by a time zone */
  C.short = (d) => (d ? fShort.format(new Date(`${String(d).slice(0, 10)}T12:00:00Z`)) : "");
  C.day = (d) => (d ? SG.time.date(noon(d)) : "");
  C.subjectDiscovery = () => SG.subjects.counts(B().now()).sort((a, b) => b.count - a.count).slice(0, 5);
  C.ready = () => !!window.__COLLEGE__;

  /* ---------- the catalog: 2025 bills ride beside the Bills place's own rows ---------- */
  let extraBy = null;
  const extraOf = (k) => {
    /* "more": the closed sessions' other cached bills, catalog rows only, so a list that names one shows it */
    if (!extraBy) { extraBy = new Map(); [...(D().extra || []), ...(D().more || [])].forEach((b) => extraBy.set(b.key, b)); }
    return extraBy.get(String(k || "").replace(/^bill:/, "")) || null;
  };
  {
    const BB = B();
    if (BB && !BB.__college) {
      BB.__college = true;
      const get0 = BB.get, sess0 = BB.session;
      BB.get = (k) => get0(k) || extraOf(k);
      BB.session = (code) => sess0(code) || (D().sessions || []).find((s) => s.code === code) || null;
      /* a bill page opens once the bill's filing day has come (the 2025 bills are not in the Bills place's list) */
      BB.shown = (b) => !!b && !!b.filed && b.filed <= today();
    }
  }
  C.bill = (k) => { const BB = B(); return BB ? BB.get(String(k || "").replace(/^bill:/, "")) : null; };
  C.ref = (k) => `bill:${String(k).replace(/^bill:/, "")}`;
  C.key = (ref) => String(ref || "").replace(/^bill:/, "");
  C.info = (k) => (D().bills || {})[C.key(k)] || null;
  C.route = (k) => { const b = C.bill(k), BB = B(); return b && BB ? BB.route(b) : "#/bills"; };
  /* where a row sends you: the bill's text in the app (the reader, with your markup), or its page when the text is not built */
  C.readRoute = (k) => { const b = C.bill(k), BB = B(); return b && BB ? BB.readRoute(b) : "#/bills"; };
  /* markup opens the reader with Markup expanded when the bill has text, else the bill page's review controls */
  /* W106O: from names the watch list the link sits on ("&from=list:<id>"), so the reader's Back and Done marking up
     return to that list */
  C.markupRoute = (k, from) => {
    const b = C.bill(k), BB = B();
    if (!b || !BB) return "#/bills";
    return (BB.hasText(b) ? `${BB.route(b)}?text=latest&full=1&markup=1` : `${BB.route(b)}?markup=1`) + (from ? `&from=list:${encodeURIComponent(from)}` : "");
  };
  /* one amendment's address in StateGov: the Amendments page on its list (else every bill) and its range, its row in
     focus and its reader open. A plain click on a row's Read button opens the reader in place; this is the new-tab link */
  C.amendHref = (a, listId) => `#/bills/amendments?list=${encodeURIComponent(listId || "all")}&range=${C.inRange(a.d, "30") ? "30" : "all"}&focus=${encodeURIComponent(a.id)}&read=1`;
  /* any session code, so a new session reads right the day it opens: "2027R" is "2027 regular", "2026S1" "2026 extraordinary" */
  C.sessionShort = (code) => {
    const m = String(code || "").match(/^(\d{4})(R|F|S\d*)$/);
    return m ? `${m[1]} ${m[2] === "R" ? "regular" : m[2] === "F" ? "fiscal" : "extraordinary"}` : code;
  };
  /* "2025 regular" and so on: one session word per bill */
  /* titles arrive in sentence case, which lowercases agency and campus names; put the proper nouns back.
     An appropriation title's subject ("An act for the <agency> appropriation") is a name, so it is title-cased whole;
     campus and institution names are fixed anywhere they appear. Display only: the record keeps its own text. */
  const SMALL = new Set(["of", "the", "and", "for", "at", "&", "in", "on", "to", "a", "an"]);
  const cap = (w) => w.split("-").map((p) => (p ? p[0].toUpperCase() + p.slice(1) : p)).join("-");
  const titleCase = (t) => t.split(" ").map((w, i) => (i && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : cap(w))).join(" ");
  const NAMES = ["university of arkansas for medical sciences", "university of arkansas", "university of central arkansas", "arkansas state university", "arkansas tech university",
    "henderson state university", "southern arkansas university", "northwest arkansas community college", "east arkansas community college", "national park college",
    "phillips community college", "cossatot community college", "black river technical college", "arkansas northeastern college", "ozarka college", "southeast arkansas college",
    "south arkansas college", "pulaski technical college", "north arkansas college", "division of agriculture", "division of higher education", "little rock", "pine bluff", "fort smith",
    "student-athlete publicity rights act", "interactive gaming act", "rich mountain", "mountain home", "hope-texarkana", "three rivers", "mid-south", "fayetteville", "monticello", "jonesboro", "batesville", "morrilton", "russellville", "newport", "beebe"];
  const NAME_RE = new RegExp(`\\b(${NAMES.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "gi");
  const tcache = new Map();
  C.niceTitle = (t) => {
    if (!t) return "";
    if (tcache.has(t)) return tcache.get(t);
    let out = t.replace(/^(An act for the )(.+?)( (?:re)?appropriation\b)/, (m, a, x, z) => a + titleCase(x) + z);
    out = out.replace(NAME_RE, (m) => titleCase(m.toLowerCase()));
    tcache.set(t, out);
    return out;
  };
  C.title = (k) => { const b = C.bill(k); return C.niceTitle((b && b.title) || ""); };
  /* W106F: a title the record keeps in capitals ("AN ACT TO AMEND THE ARKANSAS CODE") reads in sentence case on
     Progress. A short word with no vowel, or one of the usual acronyms, keeps its capitals; Arkansas and the names
     niceTitle knows keep theirs. A title in mixed case is left as it is */
  const ACRO = new Set(["USA", "AR", "ADE", "ADH", "DHS", "DFA", "DOE", "UAMS", "UALR", "UCA", "ASU", "ATU", "EMS", "EMT", "LLC", "PFAS", "HIV", "DNA", "ATV", "CPA", "FOIA", "GED", "STEM", "AI", "K", "U.S.", "PK", "TV", "CDL", "RV", "PBM", "SNAP", "TANF", "WIC", "EV", "GIS", "HVAC", "IRS", "IV", "LP", "NCAA", "NIL", "OTC", "PTSD", "RN", "LPN", "SUV", "VA", "ZIP"]);
  const shouting = (t) => { const L = t.replace(/[^A-Za-z]/g, ""); return L.length >= 8 && L.replace(/[^A-Z]/g, "").length / L.length > 0.85; };
  C.readableTitle = (t) => {
    if (!t || !shouting(t)) return C.niceTitle(t || "");
    let out = t.toLowerCase().replace(/[A-Za-z][A-Za-z'.]*/g, (w) => {
      const up = w.toUpperCase();
      return (ACRO.has(up) || (w.length >= 2 && w.length <= 4 && !/[aeiouy]/i.test(w))) ? up : w;
    });
    out = out.replace(/(^|[.!?]\s+)([a-z])/g, (m, p, x) => p + x.toUpperCase()).replace(/\barkansas\b/g, "Arkansas");
    return C.niceTitle(out);
  };
  C.sponsor = (k) => {
    const b = C.bill(k), BB = B();
    if (!b) return null;
    const s = BB && BB.sponsor ? db(() => BB.sponsor(b), null) : null;
    return s || (C.info(k) && C.info(k).sponsor ? { text: C.info(k).sponsor, src: ids(C.ref(k)) } : null);
  };
  /* SG-71: a bill's sponsors and co-sponsors as rectangular portraits with their names (SG.people.sponsorChips), lead
     sponsors first and the co-sponsors folded after o.max (default 3) into "+N co-sponsors". "" when no sponsor is a
     member of record (a committee as sponsor), so the caller keeps the record's words. */
  C.sponsorChips = (k, o = {}) => {
    const PN = SG.people && typeof SG.people.sponsorsOf === "function" ? SG.people : null;
    if (!PN) return "";
    const key = C.key(k), b = C.bill(key);
    let sp = db(() => PN.sponsorsOf(key), null);
    if ((!sp || !(sp.lead.length || sp.co.length)) && b) sp = db(() => PN.sponsorsOf(b), null);
    if (!sp || !(sp.lead.length || sp.co.length)) return "";
    const more = sp.co.length - (o.max == null ? 3 : o.max);
    return PN.sponsorChips(sp, { max: o.max == null ? 3 : o.max, moreWord: more === 1 ? "co-sponsor" : "co-sponsors", moreHref: o.moreHref || C.route(key), cls: o.cls });
  };
  C.stage = (k) => { const b = C.bill(k), BB = B(); return b && BB ? db(() => BB.stage(b), null) : null; };
  const directPdf = (u) => (typeof u === "string" && /^https:\/\/(?:www\.)?arkleg\.state\.ar\.us\//i.test(u) && !/\/Bills\/Detail/i.test(u) ? u : null);
  C.billPdf = (k) => {
    const key = C.key(k), [s, id] = key.split(":");
    if (!/^\d{4}(?:R|F|S\d+)$/.test(s || "") || !/^[A-Z]{1,4}\d{1,5}$/.test(id || "")) return null;
    return `https://www.arkleg.state.ar.us/Home/FTPDocument?path=${encodeURIComponent(`/Bills/${s}/Public/${id}.pdf`)}`;
  };
  C.pdf = (k) => { const b = C.bill(k); return directPdf(b && b.pdf) || C.billPdf(k); };
  /* W106H: a bill the platform hid stays stored on its list and is never drawn (SG.isHiddenBill) */
  const visible = (k) => { const b = C.bill(k); return !!b && !!b.filed && b.filed <= today() && !(SG.isHiddenBill && SG.isHiddenBill(k)); };

  /* ---------- amendments ---------- */
  const AM_PDF = (key, des) => { const [s, id] = key.split(":"); return `https://www.arkleg.state.ar.us/Home/FTPDocument?path=%2FAMEND%2F${s}%2FPublic%2F${id}-${des}.pdf`; };
  const STATUS_WORD = { adopted: "Adopted", filed: "Filed", withdrawn: "Withdrawn", rejected: "Rejected" };
  let amCache = { at: null, list: [] };
  C.amendments = () => {
    const t = today();
    if (amCache.at === t) return amCache.list;
    const list = (D().amendments || []).filter((a) => a[2] && a[2] <= t).map(([key, des, d, st, metadata]) => {
      const b = C.bill(key);
      /* the record's status is today's; in Past it shows only once the bill's last action is behind the clock */
      const sure = !b || !b.last_at || SG.clock.isPast(b.last_at);
      return { text: metadata?.text, lines: metadata?.lines, has_text: metadata?.has_text, triage: metadata?.triage || null, id: `amend:${key}:${des}`, key, des, d, status: sure ? STATUS_WORD[st] || "Filed" : "Filed", chamber: des.charAt(0) === "S" ? "Senate" : "House",
        pdf: AM_PDF(key, des), src: C.ref(key) };
    });
    amCache = { at: t, list };
    return list;
  };
  C.amendmentsOf = (k) => C.amendments().filter((a) => a.key === C.key(k));

  /* ---------- W79C: amendment triage ----------
     The platform (W79A) sends triage {level, label, reasons, summary_line, operation_count} on an amendment and on its
     text. Without it, the amendment's own text is read with the same safe-fail rules: cosponsor-only or a spelling fix is
     Cosmetic, renumbering or a cross-reference cleanup is Technical, and anything else, an edit the rules do not know
     included, is Substantive. No triage and no text: null, never a guess. */
  const TRI = { substantive: "Substantive", technical: "Technical", cosmetic: "Cosmetic" };
  const triSeen = new Map();
  const triNorm = (t) => {
    if (!t || typeof t !== "object") return null;
    const level = String(t.level || "").toLowerCase();
    if (!TRI[level]) return null;
    const reasons = (Array.isArray(t.reasons) ? t.reasons : []).map((r) => String(r == null ? "" : r).replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 6);
    const label = typeof t.label === "string" && t.label.trim() ? t.label.trim() : TRI[level];
    const n = Number(t.operation_count);
    return { level, label, reasons, summary_line: typeof t.summary_line === "string" && t.summary_line.trim() ? t.summary_line.trim() : triLine(label, reasons),
      operation_count: Number.isFinite(n) && n >= 0 ? Math.floor(n) : null };
  };
  const triLine = (label, reasons) => {
    const rs = reasons.map((r) => r.charAt(0).toLowerCase() + r.slice(1));
    return rs.length ? `${label}: ${rs.length > 2 ? `${rs.slice(0, -1).join(", ")}, and ${rs[rs.length - 1]}` : rs.join(" and ")}.` : `${label}.`;
  };
  /* the text of a record: its text, else its lines joined */
  const triText = (x) => {
    if (typeof x === "string") return x;
    if (!x || typeof x !== "object") return "";
    if (typeof x.text === "string" && x.text.trim()) return x.text;
    return Array.isArray(x.lines) ? x.lines.map((l) => Array.isArray(l?.t) ? l.t.map((p) => (Array.isArray(p) ? p[0] : p) || "").join("") : typeof l === "string" ? l : l?.text ?? l?.t ?? "").join("\n") : "";
  };
  const QUOTED = /["“”]([^"“”]{1,200})["“”]/g;
  const EDIT = /\b(delete|deleting|strike|striking|insert|inserting|substitute|substituting|replace|replacing|add|adding)\b/g;
  /* the part of an amendment that says what it changes: the caption, the clerk's stamp and the "Amend ... as engrossed" head go */
  const triBody = (text) => text.split(/\r\n?|\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l &&
    !/^(and|by:.*|amendment no\.?.*|\d{2}\/\d{2}\/\d{4}.*|stricken language would be deleted.*)$/i.test(l)).join("\n");
  const triEdits = (s) => (s.toLowerCase().match(EDIT) || []).length;
  /* two short words a letter or two apart: a spelling fix */
  const triNear = (a, b) => {
    a = a.toLowerCase(); b = b.toLowerCase();
    if (a === b || /\s/.test(a) || /\s/.test(b) || Math.abs(a.length - b.length) > 2 || a.length > 30) return false;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length] <= 2;
  };
  C.triageClassify = (input) => {
    const raw = triText(input);
    if (!raw || !raw.trim()) return null;
    const body = triBody(raw), low = body.toLowerCase();
    if (!low.trim()) return null;
    const quoted = [...body.matchAll(QUOTED)].map((m) => m[1].trim()).filter(Boolean);
    const sub = [];
    const hit = (re, why) => { if (re.test(low) && !sub.includes(why)) sub.push(why); };
    hit(/\b(strike|delete)\s+(out\s+)?(everything|all)\s+(after|following)\s+the\s+enacting\s+clause|\bstrike[- ]all\b|\bin\s+lieu\s+thereof\b.*\bentire\b/, "Strike-all rewrite");
    hit(/\$\s?\d|\bappropriat|\bdollars?\b|\bfunds?\s+(transfer|reallocat)/, "Dollar or appropriation change");
    hit(/\bemergency\s+(clause|is\s+(hereby\s+)?declared|exists)\b/, "Emergency clause");
    hit(/\beffective\s+(date|on|upon|january|february|march|april|may|june|july|august|september|october|november|december)\b|\b(shall\s+)?(become|becomes|take|takes)\s+effect\b/, "Effective date change");
    hit(/\barkansas\s+code\b|\ba\.?\s?c\.?\s?a\.?\s*§|§\s*\d|\b\d{1,2}-\d{1,3}-\d{3,4}\b/, "Arkansas Code citation");
    if (quoted.some((q) => /\b(shall|may|must|not|no|never|shall not|may not)\b/i.test(q))) { if (!sub.includes("Negation or modal change")) sub.push("Negation or modal change"); }
    hit(/\b(insert|add|adding|inserting)\s+(the\s+following\s+)?(a\s+)?new\s+section\b|\b(delete|strike|deleting|striking)\s+section\s+\d|\bnew\s+section\s+\d/, "Section added or removed");
    const n = triEdits(body);
    const tech = [], cos = [];
    const lines = body.split("\n");
    const coLines = lines.filter((l) => /\bco-?sponsors?\b/i.test(l));
    if (coLines.length) {
      const rest = lines.filter((l) => !/\bco-?sponsors?\b/i.test(l) && !/^(amend\b.*\bas\s+(originally\s+)?(introduced|engrossed)\b.*|section\s+\d+\.?\s*amend\b.*)$/i.test(l)).join("\n");
      if (!triEdits(rest) && !sub.length) cos.push("Cosponsor only");
    }
    if (!cos.length && !sub.length && /\b(spelling|misspell|typographical|typo)\b/.test(low)) cos.push("Spelling fix");
    if (!cos.length && !sub.length && quoted.length >= 2 && quoted.length % 2 === 0) {
      let all = true;
      for (let i = 0; i < quoted.length; i += 2) if (!triNear(quoted[i], quoted[i + 1])) { all = false; break; }
      if (all) cos.push("Spelling fix");
    }
    if (/\brenumber|\bredesignat/.test(low)) tech.push("Renumbering");
    if (/\bcross[- ]?references?\b|\bconforming\b|\btechnical\s+correction/.test(low)) tech.push("Cross-reference cleanup");
    let level, reasons;
    if (sub.length) { level = "substantive"; reasons = sub; }
    else if (cos.length) { level = "cosmetic"; reasons = cos; }
    else if (tech.length) {
      /* a technical amendment may only renumber and fix references: any other edit stays substantive */
      const other = lines.filter((l) => !/\brenumber|\bredesignat|\bcross[- ]?reference|\bconforming\b|\btechnical\s+correction/i.test(l) &&
        !/^(amend\b.*\bas\s+(originally\s+)?(introduced|engrossed)\b.*|section\s+\d+\.?\s*amend\b.*)$/i.test(l)).join("\n");
      if (triEdits(other)) { level = "substantive"; reasons = ["Unrecognized edit"]; } else { level = "technical"; reasons = tech; }
    } else { level = "substantive"; reasons = ["Unrecognized edit"]; }
    return { level, label: TRI[level], reasons, summary_line: triLine(TRI[level], reasons), operation_count: n };
  };
  /* SG.lane.college.triageOf(amendment, text?): the platform's triage wins, then one read in the reader, then the text */
  C.triageOf = (a, textOpt) => {
    const own = a && triNorm(a.triage);
    if (own) return own;
    if (a && a.id && triSeen.has(a.id)) return triSeen.get(a.id);
    const fromOpt = textOpt != null ? (triNorm(textOpt && textOpt.triage) || C.triageClassify(textOpt)) : null;
    if (fromOpt) return fromOpt;
    return a ? C.triageClassify(a) : null;
  };
  /* the reader's fetch: keep what it says so the rows show it too */
  C.triageKeep = (a, t) => {
    const n = triNorm(t);
    if (!a || !a.id || !n) return null;
    triSeen.set(a.id, n);
    document.querySelectorAll(`[data-tri-slot="${typeof CSS !== "undefined" && CSS.escape ? CSS.escape(a.id) : a.id}"]`).forEach((el) => { el.innerHTML = ui.amendTriagePill(n, { compact: true, src: a.src }); el.setAttribute("data-tri-level", n.level); });
    return n;
  };
  C.RANGES = [{ value: "today", label: "Today", days: 0 }, { value: "7", label: "7 days", days: 7 }, { value: "30", label: "30 days", days: 30 }, { value: "all", label: "All", days: null }];
  const fromDay = (days) => SG.time.ymd(SG.clock.now() - days * 864e5);
  C.inRange = (d, range) => {
    const r = C.RANGES.find((x) => x.value === range) || C.RANGES[3];
    if (r.days == null) return true;
    if (r.days === 0) return d === today();
    return d >= fromDay(r.days);
  };
  C.latestAmendment = () => C.amendments()[0] || null;

  /* ---------- watch lists: the reader's own (kept on this device) first, then the Demo lists (title rules over real
     bills, plus what you added or took off) ----------
     Your own list: {id, name, goals: [text], bills: [key], dismissed: [key], mute: [term], at}, stored under my_lists.
     It carries mine: true and the setting:college source; it never carries the Demo mark. */
  const edits = () => { const v = SG.store.get("college_lists", {}); return v && typeof v === "object" ? v : {}; };
  const mineRaw = () => { const v = SG.store.get("my_lists", []); return Array.isArray(v) ? v.filter((l) => l && typeof l.id === "string") : []; };
  const mineSave = (all, key) => { SG.store.set("my_lists", all); SG.emit("college", { what: "lists", key: key || null }); };
  const clean = (s, max) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, max);
  /* SG-87 keywords: words or phrases the platform matches new filings against (a topic follow, core/sync.js); commas
     or new lines split them, at most 20 of 80 characters, each once whatever its case */
  const keywordsOf = (text, saved = []) => {
    // Reusing a saved phrase (including when editing a different chip)
    // must not apply the new-entry limit to legacy subscriptions.
    const existing = new Set(Array.isArray(saved) ? saved : []);
    const out = [], seen = new Set();
    for (const t of (Array.isArray(text) ? text : String(text || "").split(/[,\n;]+/))) {
      const term = String(t ?? "").trim();
      const k = existing.has(term) ? term : clean(term, 80);
      if (k && !seen.has(k.toLowerCase())) { seen.add(k.toLowerCase()); out.push(k); }
    }
    return out.slice(0, 20);
  };
  C.keywordsOf = keywordsOf;
  /* W98C: a Team list's leads, the people told when a bill is added to it. Members by their account (uid) or anyone by
     email; kept on the list itself, so they sync with it to every teammate (core/sync.js sends the whole list) */
  const LEAD_EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
  const leadsOf = (v) => {
    const out = [], seen = new Set();
    for (const p of Array.isArray(v) ? v : []) {
      const email = String((p && p.email) || "").trim().toLowerCase().slice(0, 160);
      if (!LEAD_EMAIL.test(email) || seen.has(email)) continue;
      seen.add(email);
      const uid = /^[A-Za-z0-9_]{1,80}$/.test(String((p && p.uid) || "")) ? String(p.uid) : "";
      out.push({ email, name: clean(p.name, 80), ...(uid && { uid }) });
    }
    return out.slice(0, 20);
  };
  /* W106F: the notes left on a list's bills when they were added, by bill key: { text, at, by } */
  const NOTE_MAX = 1000;
  C.NOTE_MAX = NOTE_MAX;
  const notesOf = (v) => {
    const out = {};
    if (!v || typeof v !== "object" || Array.isArray(v)) return out;
    for (const [k, n] of Object.entries(v)) {
      const text = n && typeof n.text === "string" ? n.text.trim() : "";
      if (text) out[k] = { text, at: Number(n.at) || null, by: clean(n.by, 80) };
    }
    return out;
  };
  const goalsOf = (text) => (Array.isArray(text) ? text : String(text || "").split(/\n+/)).map((g) => clean(g, 280)).filter(Boolean).slice(0, 8);
  /* a bill of a session Past sessions hides (core/sg.js) stays on its list, in the list's past and out of its keys */
  const hid = (k) => { const b = C.bill(k); return !!b && SG.hidesSession(b.session); };
  /* W54A: the sample lists are a university system's (the organization seat) and ride along on the firm's sample desk.
     A legislator, a reporter or one person keeps only their own lists, so no university list reaches #/lists, Today's
     amendment count, a bill's lists or the sidebar for them */
  C.samples = () => db(() => { const id = SG.lane.onboarding ? SG.lane.onboarding.current().id : ((SG.store.get("seat", null) || {}).id || "lobbyist"); return id === "lobbyist" || id === "organization"; }, true);
  C.lists = () => {
    const ed = edits(), scoped = C.scoped();
    const own = mineRaw().map((l) => {
      const shown = [...new Set((l.bills || []).map(C.key))].filter(visible), keys = shown.filter((k) => !hid(k));
      /* a list carried over from the earlier app (core/sync.js) also holds follows that are not bills: its keep */
      const also = l.carried && Array.isArray(l.keep) ? l.keep.filter((i) => i && i.type !== "bill") : [];
      return { id: l.id, name: clean(l.name, 80) || "Untitled list", goals: goalsOf(l.goals), keys, past: shown.filter(hid), added: keys, dismissed: l.dismissed || [], mute: l.mute || [], keywords: keywordsOf(l.keywords || [], l.keywords), keywordJurisdiction: l.keywordJurisdiction, leads: leadsOf(l.leads), notes: notesOf(l.notes), at: l.at || null, mine: true, lastRemoved: l.lastRemoved || null, carried: !!l.carried, also, scope: scoped ? (SG.sync?.isTeamList(l) ? "team" : "private") : null, src: "setting:college" };
    });
    return own.concat((C.samples() ? D().lists || [] : []).map((l) => {
      const e = ed[l.id] || {};
      const rm = new Set(e.rm || []);
      const shown = [...new Set([...(l.bills || []), ...(e.add || [])])].filter((k) => !rm.has(k) && visible(k)), keys = shown.filter((k) => !hid(k));
      return { ...l, keys, past: shown.filter(hid), lastRemoved: e.lastRemoved || null, added: (e.add || []).filter((k) => keys.includes(k)), notes: notesOf(e.notes) };
    }));
  };
  /* sorting for watch lists: true A to Z (case-insensitive, natural numbers), latest movement, or active bills first */
  const nameColl = typeof Intl !== "undefined" && Intl.Collator ? new Intl.Collator("en-US", { sensitivity: "base", numeric: true }) : null;
  const byName = (a, b) => (nameColl ? nameColl.compare(a.name || "", b.name || "") : String(a.name || "").toLowerCase().localeCompare(String(b.name || "").toLowerCase())) || String(a.id || "").localeCompare(String(b.id || ""));
  /* Latest movement is the default (P2-2): the list that moved last leads, not the one that sorts first by name */
  C.SORT_MODES = [
    { value: "moved", label: "Latest movement", short: "Moved" },
    { value: "az", label: "A to Z", short: "A-Z" },
    { value: "active", label: "Active bills", short: "Active" },
  ];
  C.sortMode = () => {
    const v = SG.store.get("list_sort", "moved");
    return C.SORT_MODES.some((m) => m.value === v) ? v : "moved";
  };
  C.setSortMode = (mode) => {
    if (!C.SORT_MODES.some((m) => m.value === mode)) return;
    SG.store.set("list_sort", mode);
    SG.emit("college", { what: "sort", mode });
  };
  C.listLastMoved = (l) => {
    if (!l || !l.keys || !l.keys.length) return "";
    let best = "";
    for (const k of l.keys) {
      const d = C.lastMoved(k);
      if (d && d > best) best = d;
    }
    return best;
  };
  C.listActiveCount = (l) => {
    if (!l || !l.keys || !l.keys.length) return 0;
    let n = 0;
    for (const k of l.keys) {
      const st = C.stages(k);
      if (!st.act && !st.end) n++;
    }
    return n;
  };
  C.alphaLists = (ls) => [...(ls || C.lists())].sort(byName);
  C.sortedLists = (mode, ls) => {
    const list = [...(ls || C.lists())];
    const m = mode || C.sortMode();
    if (m === "moved") {
      const mv = new Map(list.map((l) => [l.id, C.listLastMoved(l)]));
      return list.sort((a, b) => String(mv.get(b.id) || "").localeCompare(String(mv.get(a.id) || "")) || byName(a, b));
    }
    if (m === "active") {
      const ac = new Map(list.map((l) => [l.id, C.listActiveCount(l)]));
      return list.sort((a, b) => (ac.get(b.id) > 0 ? 1 : 0) - (ac.get(a.id) > 0 ? 1 : 0) || (ac.get(b.id) - ac.get(a.id)) || (b.keys.length - a.keys.length) || byName(a, b));
    }
    return list.sort(byName);
  };
  C.list = (id) => C.lists().find((l) => l.id === id) || null;
  C.listsOf = (k) => { const key = C.key(k); return C.alphaLists().filter((l) => l.keys.includes(key) || l.past.includes(key)); };
  C.isMine = (id) => mineRaw().some((l) => l.id === id);
  /* W78D: in an organization each of your lists is Team (the organization's, every member sees it) or Private (on your
     own account, only you see it). A viewer makes and edits Private lists; Team lists stay read-only for them */
  C.scoped = () => db(() => !!(SG.workspace && SG.workspace.isOrg()), false);
  C.assigned = (l) => !!(l?.mine && l.scope === "team" && !SG.canWrite() && SG.workspace?.canMarkup?.() && SG.sync?.assigned?.(l.id));
  C.canEditList = (l) => !!l && ((C.scoped() && l.scope === "private") || SG.canWrite());
  C.canMakeList = () => SG.canWrite() || C.scoped();
  C.teamLists = () => C.alphaLists().filter((l) => l.scope === "team");
  /* a private list into Team lists (core/sync.js); -> the Team list's id, or null */
  C.promoteList = async (id) => {
    const r = SG.sync && SG.sync.promote ? await SG.sync.promote(id) : null;
    return r && r.ok ? r.id : null;
  };
  /* the organization's live public trackers (admins publish one per Team list); read once per visit */
  let trackers = null, trackersAt = 0;
  C.trackers = () => trackers || [];
  C.trackerOf = (id) => C.trackers().find((t) => t.watch_list_id === id) || null;
  C.loadTrackers = async (force) => {
    if (!C.scoped() || !SG.can?.("public_tracker") || !SG.platform) return C.trackers();
    if (!force && trackersAt && Date.now() - trackersAt < 60e3) return C.trackers();
    trackersAt = Date.now();
    const r = await SG.platform.get("/org/public-trackers");
    const next = r.ok && r.body && Array.isArray(r.body.trackers) ? r.body.trackers : trackers || [];
    const moved = JSON.stringify(next) !== JSON.stringify(trackers || []);
    trackers = next;
    if (moved) SG.emit("college", { what: "trackers" });
    return trackers;
  };
  C.setTrackers = (list) => { trackers = list; trackersAt = Date.now(); SG.emit("college", { what: "trackers" }); };
  /* the Demo mark rides only where a sample list shows */
  C.anyDemo = (ls) => (ls || C.lists()).some((l) => !l.mine);
  /* the Free plan keeps two watch lists of the reader's own (core/features.js limits); every other plan has no cap */
  C.listCap = () => {
    const F = SG.features;
    const m = db(() => (F && typeof F.limits === "function" ? F.limits().maxWatchLists : Infinity), Infinity);
    return typeof m === "number" && Number.isFinite(m) && m >= 0 ? m : Infinity;
  };
  C.mineCount = () => mineRaw().length;
  C.atCap = () => C.mineCount() >= C.listCap();
  /* "1 of 2 free watch lists", or "" with no cap */
  C.capNote = () => { const cap = C.listCap(); return cap === Infinity ? "" : `${Math.min(C.mineCount(), cap)} of ${cap} free watch lists`; };
  C.UPGRADE_LISTS = "#/upgrade?stream=pro&from=watch_lists";
  /* at the cap, a new list opens the Pro offer instead (true); under it, nothing happens (false) */
  C.capGate = (from) => {
    if (!C.atCap()) return false;
    const opened = typeof ui.openUpgradeModal === "function" ? ui.openUpgradeModal("watch_lists_limit", { from, note: C.capNote() }) : null;
    if (!opened) SG.go(C.UPGRADE_LISTS);
    return true;
  };
  /* a new list: a name, the goals (one per line) and, from a bill page, its first bill; returns its id, or null at the
     Free plan's cap (the Pro offer opens instead) */
  C.createList = (o = {}) => {
    if (C.capGate(o.from)) return null;
    const all = mineRaw();
    const batch = Array.isArray(o.keys);
    /* Keep a reviewed private choice even before this reader joins a team.
       An unsynced device list without a scope would otherwise move to the team. */
    const scope = !C.scoped() ? (batch ? "private" : null) : o.scope === "private" || !SG.canWrite() ? "private" : "team";
    const suffix = batch ? `start-${o.creationKey}` : Date.now().toString(36);
    const baseId = `${scope === "private" ? "priv" : "my"}-${suffix}`;
    const id = batch ? SG.sync.newDraftId(baseId) : baseId;
    const first = batch ? [...new Set(o.keys.map(C.key))] : o.key && C.bill(o.key) ? [C.key(o.key)] : [];
    if (batch && (!/^[a-f0-9]{64}$/.test(o.creationKey) || all.some(l => l.id === id) || first.some(k => !C.bill(k)))) return null;
    /* A reviewed list is one edit. Stage its alert choice before the first lists event. */
    const previous = batch && (SG.store.get("list_alerts", {}) || {});
    if (batch) {
      const setting = o.alerts === true ? ALERT_DEF : { mode: "off", stages: [], campuses: [] };
      SG.store.set("list_alerts", { ...previous, [id]: setting });
      if (SG.store.get("list_alerts", {})?.[id]?.mode !== setting.mode) return null;
    }
    all.unshift({ id, name: clean(o.name, 80) || "Untitled list", goals: goalsOf(o.goals), bills: first, dismissed: [], mute: [], at: Date.now(), ...(scope && { scope }),
      ...(scope === "team" && { teamOwner: SG.workspace.tenant() }) });
    mineSave(all, first[0]);
    if (batch && !C.isMine(id)) { SG.store.set("list_alerts", previous); return null; }
    return id;
  };
  C.updateList = (id, patch = {}) => {
    const all = mineRaw(), l = all.find((x) => x.id === id);
    if (!l) return false;
    if (patch.name != null) l.name = clean(patch.name, 80) || l.name;
    if (patch.goals != null) { l.goals = goalsOf(patch.goals); l.mute = []; }
    mineSave(all);
    return true;
  };
  /* a Team list's leads: who may have them, who they are, and the write */
  C.canLead = (l) => !!l && !!l.mine && C.scoped() && l.scope === "team" && SG.canWrite();
  C.setLeads = (id, people) => {
    const all = mineRaw(), l = all.find((x) => x.id === id);
    if (!l) return false;
    const next = leadsOf(people);
    if (JSON.stringify(next) === JSON.stringify(leadsOf(l.leads))) return true;
    if (next.length) l.leads = next; else delete l.leads;
    mineSave(all);
    return true;
  };
  C.setKeywords = (id, text) => {
    const all = mineRaw(), l = all.find((x) => x.id === id);
    if (!l) return false;
    const current = keywordsOf(l.keywords || [], l.keywords);
    if (text === current.join(", ")) return true;
    const next = keywordsOf(text, current);
    if (JSON.stringify(next) === JSON.stringify(current)) return true;
    if (next.length) l.keywords = next;
    else {
      delete l.keywords;
      delete l.keywordJurisdiction;
      delete l.keywordExclusions;
    }
    mineSave(all);
    return true;
  };
  /* a deleted list: a whole copy (and its alert setting) stays on this device for 30 days, at most 20, newest first, so
     Undo and Recently deleted bring it back exactly. Signed in, bringing it back writes its group again (core/sync.js) */
  const REMOVED = "my_lists_removed", KEEP_MS = 30 * 864e5;
  /* each copy remembers the workspace it was deleted from (an organization, or the reader's own lists), and comes back
     only there: restoring it elsewhere would write one organization's list into another */
  const here = () => (SG.workspace && SG.workspace.tenant && SG.workspace.tenant()) || "user";
  const removedAll = () => {
    const v = SG.store.get(REMOVED, []), now = Date.now();
    return Array.isArray(v) ? v.filter((r) => r && r.list && typeof r.list.id === "string" && now - (r.at || 0) < KEEP_MS) : [];
  };
  const removedRaw = () => removedAll().filter((r) => r.ws === here());
  C.removedLists = () => removedRaw().filter((r) => !mineRaw().some((l) => l.id === r.list.id))
    .map((r) => ({ id: r.list.id, name: clean(r.list.name, 80) || "Untitled list", bills: [...new Set(r.list.bills || [])].length, at: r.at }));
  C.deleteList = (id) => {
    const all = mineRaw(), l = all.find((x) => x.id === id);
    if (!l) return false;
    const al = (SG.store.get("list_alerts", {}) || {})[id] || null;
    const ws = here();
    SG.store.set(REMOVED, [{ list: l, alerts: al, at: Date.now(), ws }, ...removedAll().filter((r) => !(r.list.id === id && r.ws === ws))].slice(0, 20));
    mineSave(all.filter((x) => x.id !== id));
    return true;
  };
  C.restoreList = (id) => {
    const r = removedRaw().find((x) => x.list.id === id);
    if (!r || mineRaw().some((l) => l.id === id)) return false;
    if (r.alerts) { const la = SG.store.get("list_alerts", {}) || {}; la[id] = r.alerts; SG.store.set("list_alerts", la); }
    SG.store.set(REMOVED, removedAll().filter((x) => x !== r && !(x.list.id === id && x.ws === r.ws)));
    const restored = { ...r.list };
    delete restored.confirmed;
    delete restored.submitted;
    if (r.undoToken) restored.undoToken = r.undoToken;
    mineSave([restored, ...mineRaw()].sort((a, b) => (b.at || 0) - (a.at || 0)));
    return true;
  };
  /* Not relevant: the bill leaves this list's suggestions for good (Show hidden brings them back) */
  C.dismiss = (id, k) => { const all = mineRaw(), l = all.find((x) => x.id === id); if (!l) return; l.dismissed = [...new Set([...(l.dismissed || []), C.key(k)])]; mineSave(all, C.key(k)); };
  C.undismiss = (id) => { const all = mineRaw(), l = all.find((x) => x.id === id); if (!l) return; l.dismissed = []; mineSave(all); };
  /* a word the goal reader picked that the reader does not mean (tap it in Reads as): matching skips it on this list */
  C.muteTerm = (id, t) => { const all = mineRaw(), l = all.find((x) => x.id === id); if (!l) return; const m = new Set(l.mute || []); if (m.has(t)) m.delete(t); else m.add(t); l.mute = [...m]; mineSave(all); };
  /* idempotent membership change; lastRemoved lives on the list document itself so recovery syncs across devices and teammates */
  const recordMembership = (list, key, wanted) => {
    if (!wanted) list.lastRemoved = key;
    else if (list.lastRemoved && C.key(list.lastRemoved) === key) delete list.lastRemoved;
  };
  C.setMembership = (id, k, wanted) => {
    const key = C.key(k);
    const mine = mineRaw(), m = mine.find((x) => x.id === id);
    if (m) {
      const on = (m.bills || []).some((x) => C.key(x) === key);
      if (on === wanted) return false;
      m.bills = on ? m.bills.filter((x) => C.key(x) !== key) : [...(m.bills || []), key];
      landed = on ? null : { key, at: Date.now(), list: id };
      recordMembership(m, key, wanted);
      mineSave(mine, key);
      return true;
    }
    const ed = edits(), l = (D().lists || []).find((x) => x.id === id);
    if (!l) return false;
    const e = ed[id] || { add: [], rm: [] };
    const on = C.listsOf(key).some((x) => x.id === id);
    if (on === wanted) return false;
    landed = on ? null : { key, at: Date.now(), list: id };
    if (on) { e.add = (e.add || []).filter((x) => x !== key); if ((l.bills || []).includes(key)) e.rm = [...new Set([...(e.rm || []), key])]; }
    else { e.rm = (e.rm || []).filter((x) => x !== key); if (!(l.bills || []).includes(key)) e.add = [...new Set([...(e.add || []), key])]; }
    ed[id] = e;
    recordMembership(e, key, wanted);
    SG.store.set("college_lists", ed);
    SG.emit("college", { what: "lists", key });
    return true;
  };
  /* W106F: Leave a note, when a bill is added to a list. The note is kept on the list itself by bill, so it syncs with the
     list to every teammate (core/sync.js sends the whole list) and shows on the bill's row there; the list's report
     starts with it when that bill has no report note yet. A second note on the same bill goes under the first: nothing
     is replaced. -> true when kept */
  C.listNote = (id, k) => { const l = C.list(id), n = l && l.notes && l.notes[C.key(k)]; return n ? n.text : ""; };
  C.addListNote = (id, k, text) => {
    const key = C.key(k), t = String(text == null ? "" : text).trim().slice(0, NOTE_MAX);
    if (!t) return false;
    const by = clean((SG.account && (SG.account.name || SG.account.email)) || "", 80);
    const put = (holder) => {
      const was = holder.notes && typeof holder.notes === "object" && !Array.isArray(holder.notes) ? holder.notes : {};
      const prev = was[key] && typeof was[key].text === "string" ? was[key].text.trim() : "";
      holder.notes = { ...was, [key]: { text: prev && prev !== t ? `${prev}\n\n${t}` : t, at: Date.now(), by } };
    };
    const all = mineRaw(), m = all.find((x) => x.id === id);
    if (m) { put(m); mineSave(all, key); }
    else {
      if (!(D().lists || []).some((x) => x.id === id)) return false;
      const ed = edits(), e = ed[id] || { add: [], rm: [] };
      put(e); ed[id] = e;
      SG.store.set("college_lists", ed);
      SG.emit("college", { what: "lists", key });
    }
    try { if (SG.store.clientNotes && SG.store.clientNotes.remember) SG.store.clientNotes.remember(id, { [key]: t }); } catch (x) { /* the list keeps it */ }
    return true;
  };
  C.toggleList = (id, k) => {
    const own = mineRaw().find((l) => l.id === id);
    const key = C.key(k);
    const wanted = own ? !(own.bills || []).some((b) => C.key(b) === key) : !C.listsOf(key).some((x) => x.id === id);
    return C.setMembership(id, k, wanted) && wanted;
  };
  const followed = (ref) => { const v = db(() => SG.db.followLevel(ref), null); return v === "All" || v === "Major"; };
  /* tracked: on a watch list, followed, or marked Tracking */
  C.tracked = (k) => {
    const key = C.key(k), b = C.bill(key), BB = B();
    return C.listsOf(key).length > 0 || followed(C.ref(key)) || (!!b && !!BB && db(() => BB.status(b), "New") === "Tracking");
  };
  C.isOrg = () => db(() => SG.lane.onboarding.prefs().seat === "organization", false);
  /* the word for the lists: Watch lists for every seat (W57A) */
  C.noun = () => "Watch lists";

  /* ---------- goals that read back, and the bills they point at ----------
     Runs in the browser over the bill record the app ships (the Bills place's sessions and the 2025 bills beside them),
     so it costs nothing and works offline. A goal reads as the words a bill title would use: two-word phrases first,
     then single words, each kept only when some title has it and it is not in every eighth title. A bill number in a
     goal ("HB1001") names that bill, newest session first. Each suggestion says why: the goal it came from and the
     words it matched, or the sponsor it shares with bills already on the list. */
  const STOP = new Set(("a an and the of to for in on or by with from at as is are be been was were this that these those it its into than then such any all " +
    "each every other per upon under over within without about after before between through during against among also more most only plus " +
    "act acts amend amended amending amendment amendments law laws code arkansas state concerning regarding relating related provide provides " +
    "providing create creates creating established establish establishes certain purpose purposes general assembly section sections title " +
    "bill bills new make makes made require requires required authorize authorizes allow allows we us our i my me want watch track tracking " +
    "follow following anything everything things thing affecting affect affects impact impacts around like what which who whom whose how " +
    "do does did not no can could should would will may might must shall some your their them they there here where when why " +
    "keep eye eyes look looking see find change changes changing goal goals stuff matter matters issue issues").split(/\s+/));
  const stem = (w) => {
    if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
    if (w.length > 4 && /(x|ch|sh|ss|z)es$/.test(w)) return w.slice(0, -2);
    if (w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
    return w;
  };
  const toks = (text) => String(text || "").toLowerCase().replace(/[’']/g, "").split(/[^a-z0-9-]+/).flatMap((w) => w.split("-"))
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !STOP.has(w)).map((o) => ({ s: stem(o), o }));
  const NUM = /\b([HS])\.?\s*(B|JR|R|CR|MR)\.?\s*-?\s*(\d{1,4})\b/gi;
  /* W106H: words that turn up in every policy area (the platform's watch_terms.py GENERIC_TERMS). A goal's lone generic
     word ("exemptions") suggests a bill only beside one of the goal's specific words; a goal of generic words alone keeps
     them as written. A phrase is never generic */
  const GENERIC = new Set(("act acts agency agencies amendment amendments board boards code commission commissions credit credits department " +
    "departments exempt exemption exemptions fee fees fund funds funding grant grants information law laws office offices procedure procedures " +
    "process program programs provision provisions regulation regulations report reports requirement requirements rule rules service services " +
    "standard standards state tax taxes use").split(" "));
  const generic = (x) => !x.bi && (GENERIC.has(String(x.label || "").toLowerCase()) || GENERIC.has(x.t));
  C.isGenericTerm = generic;
  let idx = null;
  SG.on("desk", () => { idx = null; });
  const index = () => {
    const t = today(), BB = B();
    const at = `${t}:${SG.hidingPast() ? SG.liveSession() : ""}`;
    if (idx && idx.at === at) return idx;
    const rows = [], have = new Set();
    const add = (b) => {
      if (!b || !b.key || have.has(b.key) || !b.filed || b.filed > t || SG.hidesSession(b.session) || SG.isHiddenBill?.(b.key)) return;
      have.add(b.key);
      const s = toks(b.title).map((x) => x.s);
      rows.push({ key: b.key, b, set: new Set(s), bi: new Set(s.slice(1).map((w, i) => `${s[i]} ${w}`)) });
    };
    (BB ? db(() => BB.now(), []) : []).forEach(add);
    (D().extra || []).forEach(add);
    const df = new Map();
    rows.forEach((r) => new Set([...r.set, ...r.bi]).forEach((w) => df.set(w, (df.get(w) || 0) + 1)));
    idx = { at, rows, df, n: rows.length, cap: Math.max(25, Math.round(rows.length * 0.12)) };
    return idx;
  };
  /* C.readGoal(text, mute): {named: [key], terms: [{t, label, n, bi, wt, keys}], miss: [word]} */
  C.readGoal = (text, mute) => {
    // A whole-line rule. Don't turn qualifiers or exclusions into unconditional matches.
    const digit = /^(?:hey,?\s+)?(?:(?:add|suggest|track|include)\s+)?(?:(?:all|every|each|any)\s+)?bills?\s+(?:(?:that|which)\s+)?(?:ends?|ending)\s+(?:in|with)\s+(?:the\s+digit\s+)?([0-9])[.!]?$/i.exec(String(text).trim());
    if (digit) return { digit: digit[1], named: [], terms: [], miss: [] };
    const I = index(), off = new Set(mute || []), named = [];
    for (const m of String(text || "").matchAll(NUM)) {
      const id = `${m[1]}${m[2]}${Number(m[3])}`.toUpperCase();
      const hit = I.rows.filter((r) => r.b.id === id).sort((a, b) => String(b.b.session).localeCompare(String(a.b.session)))[0];
      if (hit && !named.includes(hit.key)) named.push(hit.key);
    }
    const t = toks(String(text || "").replace(NUM, " "));
    const terms = [], inBi = new Set(), seenT = new Set();
    const keysOf = (term, bi) => I.rows.filter((r) => (bi ? r.bi : r.set).has(term)).map((r) => r.key);
    for (let i = 0; i + 1 < t.length; i++) {
      const g = `${t[i].s} ${t[i + 1].s}`, n = I.df.get(g) || 0;
      if (!n || n > I.cap || seenT.has(g)) continue;
      seenT.add(g); inBi.add(t[i].s); inBi.add(t[i + 1].s);
      terms.push({ t: g, label: `${t[i].o} ${t[i + 1].o}`, n, bi: true, wt: 2 * Math.log(1 + I.n / n), off: off.has(g), keys: keysOf(g, true) });
    }
    t.forEach((x) => {
      if (seenT.has(x.s)) return;
      seenT.add(x.s);
      const n = I.df.get(x.s) || 0;
      if (n && n <= I.cap) terms.push({ t: x.s, label: x.o, n, bi: false, wt: Math.log(1 + I.n / n), off: off.has(x.s), part: inBi.has(x.s), keys: keysOf(x.s, false) });
    });
    const miss = t.filter((x) => !(I.df.get(x.s) || 0)).map((x) => x.o);
    return { named, terms, miss: [...new Set(miss)] };
  };
  const sessRank = (s) => String(s || "");
  /* C.suggest(id): [{key, why: [text], goal}] for one of your lists, most specific first, up to 40 unless exact rules match more */
  C.suggest = (id) => {
    const l = C.list(id);
    if (!l || !l.mine) return [];
    const I = index(), have = new Set(l.keys), gone = new Set(l.dismissed || []);
    const out = new Map();
    /* tier: 0 named by number, 1 a phrase or two of the goal's words in the title (or two goals agree), 2 one word alone.
       A lone word ("rules", "rural") is the weakest read, so it never outranks a bill that matched more of the goal. */
    const hit = (k, rank, why, goal, tier) => {
      if (have.has(k) || gone.has(k)) return;
      const r = out.get(k) || { key: k, rank: Infinity, tier: 2, why: [], goal, n: 0 };
      r.rank = Math.min(r.rank, rank) - (r.n ? 0.5 : 0);
      r.tier = Math.min(r.tier, tier, r.n ? 1 : 2);
      r.n++;
      if (why && !r.why.includes(why) && r.why.length < 2) r.why.push(why);
      out.set(k, r);
    };
    const quote = (xs) => xs.map((x) => `“${x.label}”`).join(" and ");
    const session = SG.liveSession?.() || SG.lane.reports?.current?.() || B()?.CORE_SESSION;
    let exact = false;
    l.goals.forEach((g, gi) => {
      const rd = C.readGoal(g, l.mute);
      if (rd.digit != null) {
        exact = true;
        for (const { b, key } of I.rows) {
          if (b.session === session && /^[HS](?:B|JR)\d+$/.test(b.id) && b.id.endsWith(rd.digit))
            hit(key, -2, (b.resolution ? "Resolution" : "Bill") + " number ends in " + rd.digit, gi, 0);
        }
        return;
      }
      rd.named.forEach((k) => hit(k, -1, `Named in goal ${gi + 1}`, gi, 0));
      const terms = rd.terms.filter((x) => !x.off);
      if (!terms.length) return;
      // A missing subject still qualifies the goal. "Funding for rural hospitals"
      // must not suggest a county tax bill just because it mentions "funding".
      const specific = terms.some(x => !generic(x)) || rd.miss.some(label =>
        !/^(protect|monitor|support|oppose|preserve|prioritize|legislation|proposals?)$/.test(label) &&
        !generic({ label, t: stem(label) }));
      const got = [];
      I.rows.forEach((r) => {
        let s = 0;
        const m = terms.filter((x) => (x.bi ? r.bi : r.set).has(x.t));
        if (specific && m.every(generic)) return;
        m.forEach((x) => { s += x.wt; });
        /* a resolution (a day of recognition) rarely moves policy: it ranks below a bill with the same words */
        if (s > 0 && !rd.named.includes(r.key)) {
          /* a word inside a phrase that also matched is the phrase, said once */
          const say = m.filter((x) => !(!x.bi && m.some((y) => y.bi && y.t.split(" ").includes(x.t)))).sort((a, b) => b.wt - a.wt);
          got.push({ key: r.key, s: s * (r.b.resolution ? 0.6 : 1), res: r.b.resolution ? 1 : 0, cov: say.length, strong: say.length >= 2 || say.some((x) => x.bi), say, sess: sessRank(r.b.session) });
        }
      });
      const top = Math.max(0, ...got.map((x) => x.s));
      /* among lone-word matches, a word several bills share ("water", 10 bills) is more likely the goal's subject than a
         word one bill happens to use ("rural", 1 bill), so the shared word leads there; bills before resolutions */
      const weak = (a, b) => a.res - b.res || b.say[0].n - a.say[0].n;
      got.filter((x) => x.s >= top * 0.35)
        .sort((a, b) => b.strong - a.strong || b.cov - a.cov || (a.strong ? 0 : weak(a, b)) || b.s - a.s || b.sess.localeCompare(a.sess) || b.key.localeCompare(a.key))
        /* each goal's best read keeps a place near the top, even when it is one word */
        .forEach((x, i) => hit(x.key, i, `Title says ${quote(x.say.slice(0, 2))}, goal ${gi + 1}`, gi, x.strong || i === 0 ? 1 : 2));
    });
    /* a sponsor behind two or more bills on the list: their other bills */
    const by = new Map();
    l.keys.forEach((k) => { const b = C.bill(k), s = b && b.sponsor; if (s) by.set(s, (by.get(s) || 0) + 1); });
    const lead = [...by.entries()].filter(([, n]) => n >= 2);
    if (!exact && !C.assigned(l) && lead.length) {
      const rows = I.rows.filter((r) => lead.some(([s]) => s === r.b.sponsor)).sort((a, b) => sessRank(b.b.session).localeCompare(sessRank(a.b.session)) || b.key.localeCompare(a.key));
      rows.slice(0, 12).forEach((r, i) => hit(r.key, 3 + i, `Sponsor of ${by.get(r.b.sponsor)} bills on this list`, null, 1));
    }
    const limit = exact ? Math.max(40, [...out.values()].filter((r) => r.tier === 0).length) : 40;
    return [...out.values()].filter(r => !C.assigned(l) || r.key.startsWith(session + ":")).sort((a, b) => a.tier - b.tier || a.rank - b.rank || sessRank((C.bill(b.key) || {}).session).localeCompare(sessRank((C.bill(a.key) || {}).session)) || b.key.localeCompare(a.key)).slice(0, limit);
  };

  /* ---------- Ask your own AI: the list as a prompt for Claude or ChatGPT, opened in the reader's own account ----------
     StateGov pays for no model here: the reader's subscription does the reading. The prompt carries the goals and each
     bill's number, title, where it stands and its official text link, so the answer can cite the text. */
  C.aiPrompt = (id, o = {}) => {
    const l = C.list(id);
    if (!l) return "";
    const max = o.max || 60;
    const order = [...l.keys].sort((a, b) => String(C.lastMoved(b) || "").localeCompare(String(C.lastMoved(a) || "")));
    const lines = [`I follow Arkansas legislation. My watch list "${l.name}" has ${l.keys.length} ${l.keys.length === 1 ? "bill" : "bills"}.`];
    if (l.goals && l.goals.length) { lines.push("", "What this list is for:"); l.goals.forEach((g, i) => lines.push(l.goals.length > 1 ? `${i + 1}. ${g}` : g)); }
    if (order.length) {
      lines.push("", "The bills (number, session, title, where it stands, official text):");
      order.slice(0, max).forEach((k) => {
        const b = C.bill(k), r = C.railOf(k);
        if (!b) return;
        lines.push(`- ${b.id}, ${C.sessionShort(b.session)}: ${C.title(k)} ${r.cap ? `${r.cap.text}.` : "Filed."}${b.pdf ? ` Text: ${b.pdf}` : ""}`);
      });
      if (order.length > max) lines.push(`- and ${order.length - max} more on the list`);
    }
    lines.push("", "Read the bill texts at those links, then tell me:",
      "1. Which bills matter most for what this list is for, and why.",
      "2. What each of those would change, in plain English.",
      "3. What I should do next, and who I should talk to.",
      order.length ? "4. Any bill I am missing that fits these goals." : "4. Which Arkansas bills fit these goals.",
      "Quote the bill text when you make a claim, and say so when the text does not settle a question.");
    return lines.join("\n");
  };
  /* the links carry a shorter prompt (a long address can fail); Copy prompt carries every bill */
  C.aiLinks = (id) => {
    const p = C.aiPrompt(id, { max: 20 }), q = encodeURIComponent(p);
    return { claude: `https://claude.ai/new?q=${q}`, chatgpt: `https://chatgpt.com/?q=${q}` };
  };

  /* ---------- per-list alerts (kept on this device) ---------- */
  C.ALERT_STAGES = [
    { value: "hearings", label: "Hearings and agendas", word: "hearings" }, { value: "amend", label: "Amendments", word: "amendments" }, { value: "votes", label: "Floor votes", word: "votes" },
    { value: "final", label: "Final outcome", word: "outcome" }, { value: "new", label: "New filings", word: "new filings" },
  ];
  const ALERT_DEF = { mode: "stages", stages: ["amend", "votes", "final"], campuses: [] };
  C.alerts = (id) => { const all = SG.store.get("list_alerts", {}) || {}; return { ...ALERT_DEF, ...(all[id] || {}) }; };
  C.setAlerts = (id, v) => { const all = SG.store.get("list_alerts", {}) || {}; all[id] = { ...C.alerts(id), ...v }; SG.store.set("list_alerts", all); SG.emit("college", { what: "alerts", id }); };
  C.alertText = (id) => C.describeAlerts(C.alerts(id), false);
  C.describeAlerts = (a, fullLabel = true) => {
    if (a.mode === "off") return "Alerts off";
    const stages = C.ALERT_STAGES.filter((x) => a.stages.includes(x.value));
    const words = stages.map(x => fullLabel && stages.length === 1 ? x.label : x.word);
    const list = words.length ? words.join(", ") : "No stages";
    const base = a.mode === "all" ? "Every update" : list[0].toUpperCase() + list.slice(1);
    return a.campuses.length ? `${base}, ${a.campuses.length === 1 ? a.campuses[0] : `${a.campuses.length} campus names`}` : base;
  };
  /* the alerts a new list starts with (amendments, votes, final action); a card or a header names alerts only when they differ */
  C.alertsDefault = (id) => {
    const al = C.alerts(id);
    return al.mode === ALERT_DEF.mode && !al.campuses.length && al.stages.slice().sort().join() === ALERT_DEF.stages.slice().sort().join();
  };
  C.campuses = () => D().campuses || [];
  const word = (n) => new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
  C.campusHits = (id, names) => {
    const l = C.list(id);
    if (!l || !names.length) return l ? l.keys : [];
    return l.keys.filter((k) => names.some((n) => word(n).test(C.title(k))));
  };

  /* ---------- changed since you last looked ---------- */
  C.seenAt = (id) => { const v = (SG.store.get("list_seen", {}) || {})[id]; return Number.isFinite(v) && v <= SG.clock.now() ? v : SG.clock.lastChecked; };
  C.markSeen = (id) => { const all = SG.store.get("list_seen", {}) || {}; all[id] = SG.clock.now(); SG.store.set("list_seen", all); SG.emit("college", { what: "seen", id }); };
  /* the last day the record shows this bill moved, by the clock: a stage, an amendment or its last action */
  C.lastMoved = (k) => {
    const st = C.stages(k), days = Object.values(st).map((x) => x && x.d).filter(Boolean);
    C.amendmentsOf(k).forEach((a) => days.push(a.d));
    const b = C.bill(k);
    if (b && b.last_at && SG.clock.isPast(b.last_at)) days.push(SG.time.ymd(b.last_at));
    else if (b && b.filed && seen(b.filed)) days.push(b.filed);
    return days.sort().pop() || null;
  };
  C.changed = (id, k) => { const d = C.lastMoved(k); return !!d && d > SG.time.ymd(C.seenAt(id)); };

  /* ---------- stages and the text you are on ---------- */
  C.COLS = [
    { key: "filed", label: "Filed", short: "1", word: "Filed" }, { key: "committee", label: "Committee", short: "2", word: "Committee" }, { key: "first", label: "First chamber", short: "3", word: "First chamber" },
    { key: "committee2", label: "Second committee", short: "4", word: "Second committee" }, { key: "second", label: "Second chamber", short: "5", word: "Second chamber" }, { key: "governor", label: "Governor", short: "6", word: "Governor" }, { key: "act", label: "Act", short: "Status", word: "Status" },
  ];
  const CORE_STOP = { filed: "filed", committee: "committee_A", first: "passed_A", committee2: "committee_Z", second: "passed_Z", governor: "to_governor", act: "enacted" };
  C.stages = (k) => {
    const key = C.key(k), inf = C.info(key), out = {};
    if (inf && inf.replay) {
      const b = C.bill(key), BB = B(), m = b && BB ? BB.model(b) : null, L = SG.lane && SG.lane.bill;
      const stops = m && L ? db(() => L.stops(m), []) : [];
      const a = (m && m.bill.chamber) === "S" ? "S" : "H", z = a === "S" ? "H" : "S";
      for (const [col, st] of Object.entries(CORE_STOP)) {
        const s = stops.find((x) => x.stage === st.replace("_A", "_" + a).replace("_Z", "_" + z) && x.state === "done" && x.at);
        if (s) out[col] = { d: SG.time.ymd(s.at), src: ids(s.src), text: col === "act" ? s.name : null };
      }
      return out;
    }
    if (!inf) {
      /* 2027 pre-filed bills and any catalog bill without college stage history still know their filing date */
      const b = C.bill(key);
      if (b && b.filed && seen(b.filed)) out.filed = { d: b.filed, src: ids(b.src || C.ref(key)) };
      return out;
    }
    const src = ids(C.ref(key), "derived:college-stages");
    for (const c of C.COLS) {
      const v = inf.stages[c.key];
      if (!v) continue;
      if (c.key === "act") { if (seen(v.d)) out.act = { d: v.d, n: v.n, text: `Act ${v.n}`, src }; continue; }
      if (seen(v)) out[c.key] = { d: v, src };
    }
    const end = inf.stages.end;
    if (end && seen(end.d)) out.end = { d: end.d, text: end.text, src };
    return out;
  };
  /* a record day as "Apr 14", with its year when it is not the clock's year, so May 5, 2025 never reads as yesterday */
  C.yr = (d) => `${C.short(d)}${String(d).slice(0, 4) !== String(today()).slice(0, 4) ? `, ${String(d).slice(0, 4)}` : ""}`;

  /* ---------- the stage rail: the desk's mark ----------
     One stop per stage, the same seven the Progress table has. Each stop has one state: on (reached), now (where the
     bill stands: the one ringed stop), off (not reached), past (skipped on the way to an end), act (became an act) or
     stop (died or withdrawn). C.railOf gives the states; ui.collegeRail draws them in a row, a card, the bill page and
     every Progress cell, so a bill's path reads the same everywhere. */
  const NOW_WORD = { filed: "Filed", committee: "In committee", first: "Passed first chamber", committee2: "In second committee", second: "Passed second chamber", governor: "Sent to the governor" };
  C.railOf = (k) => {
    const st = C.stages(k);
    let li = -1; C.COLS.forEach((c, i) => { if (st[c.key]) li = i; });
    const ended = !!(st.act || st.end);
    const stops = C.COLS.map((c, i) => {
      const v = st[c.key] || null;
      let s;
      if (c.key === "act") s = v ? "act" : st.end ? "stop" : "off";
      else if (!v) s = ended ? "off past" : "off";
      else s = i === li && !ended ? "now" : "on";
      return { c, i, v, s };
    });
    const src = ids(...stops.filter((x) => x.v).map((x) => x.v.src), st.end && st.end.src);
    /* where it stands, in words: "Act 122, Apr 29", "Died in committee, May 5, 2025", "In second committee, Apr 14" */
    let cap = null;
    if (st.act) cap = { text: `${st.act.text || "Act"}, ${C.yr(st.act.d)}`, tone: "act" };
    else if (st.end) cap = { text: `${st.end.text}, ${C.yr(st.end.d)}`, tone: "stop" };
    else if (li >= 0) cap = { text: `${NOW_WORD[C.COLS[li].key]}, ${C.yr(st[C.COLS[li].key].d)}`, tone: "" };
    return { st, li, stops, src, cap };
  };
  /* the stage the bill had reached on a day (an amendment's filing day): the last stop dated on or before it */
  C.railAt = (r, d) => { let hi = 0; r.stops.forEach((x) => { if (x.v && x.c.key !== "act" && x.v.d <= d) hi = x.i; }); return hi; };
  const HIT_WORD = { filed: "before committee", committee: "in committee", first: "after the first chamber", committee2: "in second committee", second: "after both chambers", governor: "with the governor" };
  /* the caption's second line under an amendment: what became of the bill, never a line that opens on a dot */
  const thenLine = (r) => !r.cap ? "" : r.cap.tone === "act" ? `Became ${r.cap.text}` : r.cap.tone === "stop" ? r.cap.text : `Now ${r.cap.text.charAt(0).toLowerCase()}${r.cap.text.slice(1)}`;
  /* one stop's classes and its track; every rail and every Progress cell draws its stops with this */
  C.stopCls = (x, hit) => `cd-rs ${x.s.split(" ").map((w) => `cd-rs--${w}`).join(" ")}${hit ? " cd-rs--hit" : ""}`;
  const TK = `<i class="cd-tk" aria-hidden="true"></i>`;
  /* rows that have lit their amendment stop once this session; a repaint never replays it */
  const litOnce = new Set();
  /* while Add to a list is open, a row drawn behind it saves its light for when the viewer can see it */
  let addOpen = false;
  const layerOpen = () => addOpen;
  /* a page holds its repaint while Add to a list is open, so the row moves when the viewer can see it */
  C.addOpen = layerOpen;
  /* SG.ui.collegeRail(key, o): the rail with its caption. o.at (an amendment's day) rings the stop the bill had reached that
     day and says so; o.id lights that stop once, the first time the row is drawn; o.now false keeps only the Amended words (the bill page, where the strip says the rest); o.cap false drops the words; o.size
     "row" (default) or "card". Returns "" when the record shows no stage yet. */
  ui.collegeRail = (k, o = {}) => {
    const r = C.railOf(k);
    if (r.li < 0 && !r.st.end) return "";
    const hit = o.at ? C.railAt(r, o.at) : -1;
    let lit = false;
    if (hit >= 0 && o.id && !litOnce.has(o.id) && !layerOpen()) { litOnce.add(o.id); lit = true; }
    const track = `<span class="cd-rail-t" aria-hidden="true">${r.stops.map((x) => `<i class="${C.stopCls(x, x.i === hit)}">${TK}</i>`).join("")}</span>`;
    const now = r.cap ? `<span class="cd-rail-now${r.cap.tone ? ` cd-rail-now--${r.cap.tone}` : ""}">${esc(r.cap.text)}</span>` : "";
    const words = o.cap === false ? "" : hit >= 0
      ? `<span class="cd-rail-c cd-rail-c--two"${tag(r.src, o.src)}><span class="cd-rail-hit">Amended ${esc(HIT_WORD[C.COLS[hit].key])}</span>${r.cap && o.now !== false ? `<span class="cd-rail-now${r.cap.tone ? ` cd-rail-now--${r.cap.tone}` : ""}">${esc(thenLine(r))}</span>` : ""}</span>`
      : `<span class="cd-rail-c"${tag(r.src)}>${now}</span>`;
    const aria = `Where it stands: ${r.cap ? r.cap.text : "filed"}`;
    return `<span class="cd-rail cd-rail--${o.size || "row"}${lit ? " cd-rail--lit" : ""}"${tag(r.src)} role="group" aria-label="${esc(aria)}">${track}${words}</span>`;
  };
  /* SG.ui.collegeRailCounts(list, o): one rail for a whole watch list, how many of its bills reached each stop, the acts
     in the yea tone; then how they ended in words. o.head: the list page's larger rail. */
  ui.collegeRailCounts = (l, o = {}) => {
    if (!l || !l.keys.length) return "";
    const n = C.COLS.map(() => 0);
    let died = 0;
    for (const k of l.keys) {
      const st = C.stages(k);
      C.COLS.forEach((c, i) => { if (st[c.key]) n[i]++; });
      if (!st.act && st.end) died++;
    }
    const open = l.keys.length - n[6] - died;
    /* a stop no bill reached while a later one has bills is skipped, not unreached: it draws as past, never a gap */
    const later = (i) => n.slice(i + 1).some((x) => x > 0);
    const stops = C.COLS.map((c, i) => ({ c, i, s: c.key === "act" ? (n[i] ? "act" : "off") : n[i] ? "on" : later(i) ? "off past" : "off" }));
    const src = ids(l.keys.map(C.ref).slice(0, 30), "derived:college-stages");
    /* a card labels its two ends, "30 filed" and "19 acts"; the list page's head names every stage over its count */
    const HEAD = { filed: "Filed", committee: "Committee", first: "1st chamber", committee2: "2nd committee", second: "2nd chamber", governor: "Governor", act: "Acts" };
    /* the phone's head has about 47px a stop: the same stages in short words */
    const SHORT = { filed: "Filed", committee: "Cmte", first: "1st", committee2: "Cmte 2", second: "2nd", governor: "Gov", act: "Acts" };
    const lab = (x) => o.head ? `<span class="cd-rail-w"><span class="cd-rail-wl">${esc(HEAD[x.c.key])}</span><span class="cd-rail-ws" aria-hidden="true">${esc(SHORT[x.c.key])}</span></span><span class="cd-rail-v">${n[x.i]}</span>`
      : x.c.key === "act" ? esc(`${n[6]} ${n[6] === 1 ? "act" : "acts"}`) : x.i === 0 ? esc(`${n[0]} filed`) : "";
    const aria = C.COLS.map((c, i) => `${c.word === "Status" ? "Became law" : c.word}: ${n[i]}`).join(", ");
    const words = [{ n: n[6], cls: "act", w: `${n[6]} became ${n[6] === 1 ? "an act" : "acts"}` }, { n: died, cls: "stop", w: `${died} died` }, { n: open, cls: "open", w: `${open} still open` }].filter((x) => x.n);
    return `<span class="cd-rail cd-rail--card${o.head ? " cd-rail--head" : ""}"${tag(src)} role="group" aria-label="${esc(`How far the bills got. ${aria}`)}">` +
      `<span class="cd-rail-t" aria-hidden="true">${stops.map((x) => `<i class="${C.stopCls(x)}">${TK}<span class="cd-rail-n${x.c.key === "act" ? " cd-rail-n--act" : ""}">${lab(x)}</span></i>`).join("")}</span>` +
      `<span class="cd-lc-words">${words.map((x, i) => `${i ? `<span class="cd-dot" aria-hidden="true">·</span>` : ""}<span class="cd-lc-w cd-lc-w--${x.cls}">${esc(x.w)}</span>`).join("")}</span></span>`;
  };
  /* a bill you just put on a list: its row shows the landing once (a brass rule on its leading edge that fades) */
  let landed = null;
  /* lists whose Suggested block shows every suggestion, not the first three (this visit only) */
  const sugMore = new Set();
  C.sugOpen = (id) => sugMore.has(id);
  C.landedKey = (k) => (landed && landed.key === C.key(k) && Date.now() - landed.at < 2400 ? landed : null);

  C.version = (k) => {
    const key = C.key(k), inf = C.info(key);
    const ams = C.amendmentsOf(key);
    const adopted = ams.filter((a) => a.status === "Adopted").length;
    if (!inf || inf.replay) return null;
    const vs = (inf.versions || []).filter((v) => seen(v[1]));
    const cur = vs[vs.length - 1];
    if (!cur) return null;
    let [label, d] = cur;
    const act = C.stages(key).act;
    /* once the record shows the act, the text you are on is the act, named by its number */
    if (act && act.n) { label = `Act ${act.n}`; d = act.d; }
    const words = /^Act /.test(label) ? label : label === "As filed" ? "As filed" : label === "Act" ? "Act" : "Amended text";
    return { label: words, d, n: ams.length, adopted, count: vs.length, src: ids(C.ref(key)) };
  };
  C.actPdf = (k) => {
    const key = C.key(k), inf = C.info(key), st = C.stages(key);
    if (!st.act || !st.act.n) return null;
    if (inf && inf.act_pdf) return inf.act_pdf;
    const s = key.split(":")[0], y = parseInt(s, 10) || 2025, bi = y % 2 ? y : y - 1;
    return `https://www.arkleg.state.ar.us/Acts/FTPDocument?path=%2FACTS%2F${s}%2FPublic%2F&file=${st.act.n}.pdf&ddBienniumSession=${bi}%2F${s}`;
  };

  /* ---------- outside reviews and shares (Demo people; nothing is emailed) ---------- */
  C.ANSWERS = ["No concerns", "Concerns", "Needs an amendment", "Does not affect us"];
  C.reviewers = () => (D().demo.reviewers || []);
  C.reviewer = (id) => C.reviewers().find((r) => r.id === id) || null;
  const mate = (id) => db(() => [SG.db.team.me, ...(SG.db.team.teammates || [])].find((m) => m && m.id === id), null);
  C.mate = mate;
  C.mates = () => db(() => (SG.db.team.teammates || []).filter((m) => m.id !== (SG.db.team.me || {}).id), []);
  const H = 36e5;
  /* demo clocks: a steady per-id minute offset so seeded times do not all share the replay start's minute */
  const jit = (id, lo = 3, span = 47) => { let h = 7; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return (lo + (h % span)) * 6e4; };
  const answersAll = () => { const v = SG.store.get("review_answers", {}); return v && typeof v === "object" ? v : {}; };
  C.sends = () => {
    const base = SG.clock.start, now = SG.clock.now();
    const seeds = (D().demo.sends || []).map((s) => {
      const at = base - s.sent_ago_h * H - jit(s.id);
      const opened = s.opened_ago_h == null ? null : Math.max(at + 4 * 6e4, base - s.opened_ago_h * H - jit(s.id + "o", 2, 40));
      const answered = s.answered_ago_h == null ? null : Math.max((opened || at) + 6 * 6e4, base - s.answered_ago_h * H - jit(s.id + "a", 2, 40));
      return { id: s.id, to: s.to, by: s.by, at, due: at + s.due_in_h * H, note: s.note, keys: s.bills,
        opened: opened == null ? null : Math.min(opened, base), answered: answered == null ? null : Math.min(answered, base),
        answers: { ...(s.answers || {}) }, src: s.src, seed: true };
    });
    const mine = (SG.store.get("review_sends", []) || []).filter((s) => s && s.at <= now).map((s) => ({ ...s, answers: {}, opened: null, answered: null, src: "demo:college-sends" }));
    const local = answersAll();
    return [...mine.reverse(), ...seeds].filter((s) => s.at <= now).map((s) => {
      const l = local[s.id] || {};
      const answers = { ...s.answers };
      for (const [k, v] of Object.entries(l.answers || {})) answers[k] = { ...(answers[k] || {}), ...v };
      const keys = (s.keys || []).filter((k) => visible(k));
      const n = keys.filter((k) => answers[k] && answers[k].a).length;
      const opened = l.opened && l.opened <= now ? (s.opened ? Math.min(s.opened, l.opened) : l.opened) : s.opened;
      const answered = l.at && l.at <= now ? l.at : s.answered;
      const revoked = l.revoked && l.revoked <= now ? l.revoked : null;
      const rv = C.reviewer(s.to) || (s.to ? { id: "", name: s.name || s.to, office: s.name ? s.to : "", initials: String(s.name || s.to).slice(0, 1).toUpperCase(), src: "demo:college-sends" } : null);
      return { ...s, keys, answers, opened, answered: n ? answered : null, n, revoked, reviewer: rv, from: mate(s.by) };
    });
  };
  C.send = (id) => C.sends().find((s) => s.id === id) || null;
  C.sendsFor = (k) => C.sends().filter((s) => s.keys.includes(C.key(k)));
  C.sendState = (s) => {
    const now = SG.clock.now();
    if (s.n && s.n >= s.keys.length) return { text: "Answered", tone: "done", at: s.answered };
    if (s.n) return { text: `Answered ${s.n} of ${s.keys.length}`, tone: "part", at: s.answered };
    if (s.due < now) return { text: s.opened ? "Opened, past due" : "Not opened, past due", tone: "late", at: s.opened };
    if (s.opened) return { text: "Opened", tone: "open", at: s.opened };
    return { text: "Not opened yet", tone: "new", at: null };
  };
  C.newSend = (o) => {
    const all = SG.store.get("review_sends", []) || [];
    const me = db(() => SG.db.team.me, {}) || {};
    const at = SG.clock.now();
    /* due: "YYYY-MM-DD" (5 PM) or the Share dialog's "YYYY-MM-DDTHH:MM"; a typed address keeps the person's name */
    const [day, hm] = String(o.due || "").split("T");
    const due = day ? SG.time.ms(SG.time.at(day, /^\d\d:\d\d$/.test(hm || "") ? `${hm}:00` : "17:00:00")) : 0;
    const s = { id: `s-${Date.now().toString(36)}${o.n ? `-${o.n}` : ""}`, to: o.to, by: me.id, at, due: due || at + 72 * H, note: o.note || "", keys: o.keys };
    if (o.name) s.name = o.name;
    all.push(s);
    SG.store.set("review_sends", all);
    SG.emit("college", { what: "sends" });
    return s;
  };
  C.open = (id) => {
    const all = answersAll(), l = all[id] || {};
    if (!l.opened) { l.opened = SG.clock.now(); all[id] = l; SG.store.set("review_answers", all); SG.emit("college", { what: "sends" }); }
  };
  /* Revoke from the Share dialog: the guest page closes for that send */
  C.revokeSend = (id) => {
    const all = answersAll(), l = all[id] || {};
    l.revoked = SG.clock.now(); all[id] = l;
    SG.store.set("review_answers", all);
    SG.emit("college", { what: "sends" });
  };
  C.answer = (id, key, patch) => {
    const all = answersAll(), l = all[id] || { answers: {} };
    l.answers = l.answers || {};
    l.answers[key] = { ...(l.answers[key] || {}), ...patch };
    l.at = SG.clock.now();
    all[id] = l;
    SG.store.set("review_answers", all);
    SG.emit("college", { what: "sends" });
  };
  /* ---------- bill reviews for a signed-in reader: real links, real comments (platform API, api/reviews.py) ----------
     A signed-in reader sends one bill to any email address. Each person gets their own link to review.html, which
     shows the bill's text with its line numbers and needs no account; their comments come back here (#/reviews and
     the bill page). When the server's email is off, the reader copies each link and sends it themselves. Signed out,
     the sample account keeps the Demo reviewers above. */
  const PF = () => SG.platform || null;
  C.live = () => { const p = PF(); return !!(p && typeof p.signedIn === "function" && p.signedIn()); };
  /* state: idle (not asked yet), loading, ok, none (the service has no review routes: hide), err (could not reach it) */
  const RV = { items: [], email: null, state: "idle", code: null, at: 0 };
  C.rv = () => RV;
  /* account dates run on the real clock, not the replay's (SG.ui.accountDate) */
  const accountDate = (iso) => SG.ui.accountDate(iso);
  C.accountDate = accountDate;
  C.rvDay = (iso) => accountDate(iso) || "";
  C.rvWhen = (iso) => { const d = accountDate(iso); return d ? `${d}, ${SG.time.clock(iso)}` : ""; };
  C.rvKey = (r) => `${r.bill.session_code}:${r.bill.bill_id}`;
  const prov = () => SG.prov || (window.__PROV__ = window.__PROV__ || {});
  const putSrc = (id, rec) => { prov()[id] = rec; return id; };
  C.rvSrc = (r) => `review:${r.id}`;
  C.rvCommentSrc = (c) => `review-comment:${c.id}`;
  const register = (r) => {
    const at = new Date().toISOString();
    putSrc(C.rvSrc(r), { kind: "account", title: `Your review request for ${r.bill.bill_id}, sent ${SG.time.long(r.created_at)}, kept in your StateGov account`, tool: "platform-api /me/reviews", pulled_at: at });
    (r.comments || []).forEach((c) => putSrc(C.rvCommentSrc(c), { kind: "comment", title: `A comment on ${r.bill.bill_id} from ${c.reviewer_name || c.recipient_email}, written on the review page you sent. The reviewer's words, not the record.`, tool: "platform-api /me/reviews", pulled_at: at }));
  };
  C.loadReviews = async (force) => {
    if (!C.live()) return RV;
    if (RV.state === "loading" || (!force && RV.state !== "idle")) return RV;
    RV.state = "loading";
    /* in an organization, every request sent in it and its answers; otherwise the reader's own */
    const r = await PF().get(db(() => SG.workspace.isOrg(), false) ? "/org/reviews?limit=100" : "/me/reviews?limit=100");
    if (r.ok && r.body) {
      RV.items = Array.isArray(r.body.reviews) ? r.body.reviews : [];
      RV.items.forEach(register);
      RV.email = !!r.body.email_enabled;
      RV.state = "ok"; RV.code = null;
    } else {
      /* a 404 with no code of ours: this service does not have review routes yet, so the feature hides */
      RV.state = r.status === 404 ? "none" : "err"; RV.code = r.code;
    }
    RV.at = Date.now();
    SG.emit("college", { what: "reviews" });
    return RV;
  };
  /* ask again when a page draws and the last answer is a minute old, so new comments show without a reload */
  C.freshen = () => { if (C.live() && (RV.state === "idle" || ((RV.state === "ok" || RV.state === "err") && Date.now() - RV.at > 6e4))) C.loadReviews(true); };
  C.liveFor = (k) => RV.items.filter((r) => C.rvKey(r) === C.key(k));
  /* the reader can send when signed in and the service has not said it has no review routes */
  C.canSend = () => !SG.sectionDelivery?.() && (!C.live() || RV.state !== "none");
  const EMAIL = /^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$/;
  C.parseEmails = (text) => {
    const seen = new Set(), ok = [], bad = [];
    String(text || "").split(/[\s,;]+/).map((x) => x.trim().replace(/^<|>$/g, "")).filter(Boolean).forEach((x) => {
      const e = x.toLowerCase();
      if (!EMAIL.test(e)) { bad.push(x); return; }
      if (!seen.has(e)) { seen.add(e); ok.push(e); }
    });
    return { ok, bad };
  };
  /* the sections and the answer-by day ride in the request's question line, in words the invitation email reads
     plainly and the review page reads back out (core/review-page.js): "Look at sections 3 and 5. Please answer by
     Fri, Nov 20." The service has no field of its own for either. */
  C.parseSections = (text) => {
    const raw = String(text || "").replace(/\b(?:sections?|secs?)\b\.?|§/gi, " ").split(/[\s,;&]+|\band\b/i).map((x) => x.trim()).filter(Boolean);
    const ok = [], bad = [];
    raw.forEach((x) => { if (/^[0-9]{1,4}[A-Za-z]?$/.test(x)) { const v = x.toUpperCase(); if (!ok.includes(v)) ok.push(v); } else bad.push(x); });
    return { ok: ok.slice(0, 12), bad };
  };
  C.reviewQuestion = (sections, due) => {
    const list = (xs) => (xs.length < 2 ? xs[0] : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
    const parts = [];
    if (sections && sections.length) parts.push(`Look at ${sections.length === 1 ? "section" : "sections"} ${list(sections)}.`);
    if (due) parts.push(`Please answer by ${fWd.format(new Date(`${due}T12:00:00Z`))}.`);
    return parts.join(" ");
  };
  C.liveSend = async (key, emails, note, ask) => {
    const [session, id] = String(C.key(key)).split(":");
    const me = db(() => SG.account, null) || {};
    const question = ask ? C.reviewQuestion(ask.sections, ask.due) : "";
    const r = await PF().post("/reviews", { bill_id: id, session_code: session, recipients: emails.map((email) => ({ email })), note: note || null, question: question || null, sender_name: me.name || null });
    if (r.ok && r.body) {
      register(r.body);
      RV.items = [r.body, ...RV.items.filter((x) => x.id !== r.body.id)];
      if (RV.state !== "ok") RV.state = "ok";
      RV.email = !!r.body.email_sent;
      SG.emit("college", { what: "reviews" });
    }
    return r;
  };
  C.sendError = (r) => {
    if (r.code === "offline") return "No connection. Try again.";
    if (r.status === 401) return "Your sign-in ended. Sign in again to send.";
    if (r.status === 404 && r.code !== "bill_not_found") return "Sending for review is not available right now.";
    const d = r.body && r.body.detail;
    if (d && d.code === "bad_email" && Array.isArray(d.emails)) return `Check ${d.emails.length === 1 ? "this address" : "these addresses"}: ${d.emails.join(", ")}`;
    if (d && d.message) return d.message;
    return "That did not send. Try again.";
  };
  C.markReviewSeen = (id) => PF().post(`/me/reviews/${encodeURIComponent(id)}/seen`);
  /* open the bill's text at a printed line: go to the reader, then bring the line into view once it is drawn */
  C.openLine = (key, at) => {
    SG.go(C.readRoute(key));
    let n = 0;
    const tick = () => {
      const el = document.querySelector(`[data-ln="${CSS.escape(at)}"]`);
      if (el) {
        try { el.scrollIntoView({ block: "center" }); } catch (e) { el.scrollIntoView(); }
        el.setAttribute("data-hit", ""); setTimeout(() => el.removeAttribute("data-hit"), 1600);
        return;
      }
      if (++n < 40) setTimeout(tick, 100);
    };
    setTimeout(tick, 100);
  };

  /* ---------- mail the platform sends by hand: a share, a bill added to a list, a report sent now ---------- */
  /* What the mail service did, one status per address. Only "sent" left StateGov: dry_run is the service's test mode,
     and held, walled, suppressed, killed, failed and duplicate never went out. A count from the service alone is
     believed only when it says its mail is live. */
  const MAIL_WHY = { dry_run: "test mode", held: "on hold", walled: "blocked for this organization", suppressed: "unsubscribed or bounced", killed: "email is paused",
    failed: "failed", duplicate: "already sent today", plan_unknown: "plan not confirmed" };
  C.mailOutcome = (body) => {
    const b = body && typeof body === "object" ? body : {};
    const rs = Array.isArray(b.results) ? b.results.filter((x) => x && x.email) : null;
    const live = !b.mode || b.mode === "live";
    const sentTo = rs ? rs.filter((x) => x.status === "sent").map((x) => String(x.email)) : [];
    const not = rs ? rs.filter((x) => x.status !== "sent").map((x) => ({ email: String(x.email), status: String(x.status || ""), why: MAIL_WHY[x.status] || "not sent" })) : [];
    const sent = rs ? sentTo.length : live ? Math.max(0, Number(b.sent_count) || 0) : 0;
    return { sent, sentTo, not, total: rs ? rs.length : sent, mode: String(b.mode || ""), test: b.mode === "dry_run" || (not.length > 0 && not.every((x) => x.status === "dry_run")) };
  };
  /* the addresses a send did not reach and why, short enough for a toast: "pat@example.org (on hold) and 2 more" */
  C.mailNot = (o) => {
    const xs = (o && o.not) || [];
    if (!xs.length) return "";
    return `${xs[0].email} (${xs[0].why})${xs.length > 1 ? ` and ${xs.length - 1} more` : ""}`;
  };
  /* a refused send in the service's own words, else by its status */
  C.mailError = (r, fallback) => {
    const d = r && r.body && r.body.detail;
    if (d && typeof d.message === "string" && d.message.trim()) return d.message.trim();
    return !r || r.status === 0 ? "No connection. Try again." : r.status === 401 ? "Sign in again, then send."
      : r.status === 403 ? "Your role cannot send this." : r.status === 404 ? "Sending is not available on this server yet."
        : r.status === 429 ? "Too many sends just now. Try again in a few minutes." : fallback || "Could not send. Try again.";
  };

  /* W98C: in an organization a share is the service's record (POST and GET /org/shares): it emails the teammate and
     every member's devices read the same history. Kept in memory per organization; the sample account keeps its own */
  let orgSh = { key: "", at: 0, rows: new Map() };
  const orgKey = () => db(() => SG.workspace.tenant(), "") || "";
  const myUid = () => db(() => SG.workspace.me().user_id, "") || "";
  const myEmail = () => String((SG.account && SG.account.email) || "").trim().toLowerCase();
  const orgShBox = () => { const k = orgKey(); if (orgSh.key !== k) orgSh = { key: k, at: 0, rows: new Map() }; return orgSh; };
  const orgShare = (r) => ({ id: String(r.id), org: true, from: `u:${r.sender_user_id || ""}`, fromName: clean(r.sender_name, 80) || "A teammate",
    to: r.recipient_user_id ? `u:${r.recipient_user_id}` : String(r.recipient_email || "").toLowerCase(), name: clean(r.recipient_name, 80),
    email: String(r.recipient_email || "").toLowerCase(), ref: String(r.ref || ""), note: String(r.note || ""), at: Date.parse(r.created_at) || Date.now(),
    mail: String(r.mail_status || ""), src: "setting:college" });
  const orgShKeep = (rows) => {
    const box = orgShBox();
    let moved = false;
    (Array.isArray(rows) ? rows : []).forEach((r) => {
      if (!r || !r.id || !r.ref) return;
      const next = orgShare(r), was = box.rows.get(next.id);
      if (!was || was.mail !== next.mail) { box.rows.set(next.id, next); moved = true; }
    });
    if (moved) SG.emit("college", { what: "shares" });
    return moved;
  };
  C.orgShares = () => (C.scoped() ? [...orgShBox().rows.values()].sort((a, b) => b.at - a.at) : []);
  /* the organization's shares, or one item's (ref); the whole list is asked for at most once a minute */
  C.loadOrgShares = async (o = {}) => {
    if (!C.scoped() || !SG.platform) return [];
    const box = orgShBox();
    if (!o.ref && !o.force && box.at && Date.now() - box.at < 60e3) return C.orgShares();
    if (!o.ref) box.at = Date.now();
    const r = await SG.platform.get(`/org/shares${o.ref ? `?ref=${encodeURIComponent(o.ref)}` : ""}`);
    /* a failed read waits out the same minute, so a page that redraws often never hammers the service */
    if (r.ok && r.body) orgShKeep(r.body.shares);
    return C.orgShares();
  };
  /* one ref for a bill however it was written ("bill:2027r:sb11"), as the service keeps it */
  const shareRef = (ref) => (/^bill:/i.test(ref) ? `bill:${String(ref).slice(5).toUpperCase()}` : String(ref));
  C.shares = () => {
    if (C.scoped()) return C.orgShares();
    const base = SG.clock.start, now = SG.clock.now();
    const seeds = (D().demo.shares || []).map((s) => ({ ...s, at: base - s.ago_h * H - jit(s.id || s.ref) }));
    const mine = (SG.store.get("shares", []) || []).map((s) => ({ ...s, src: "demo:college-sends" }));
    return [...mine.reverse(), ...seeds].filter((s) => s.at <= now);
  };
  C.sharesToMe = () => {
    if (C.scoped()) { const uid = `u:${myUid()}`, em = myEmail(); return C.orgShares().filter((s) => s.from !== uid && (s.to === uid || (!!em && s.email === em))); }
    const me = db(() => SG.db.team.me.id, null);
    return C.shares().filter((s) => s.to === me);
  };
  C.newShare = (o) => {
    const all = SG.store.get("shares", []) || [];
    const me = db(() => SG.db.team.me, {}) || {};
    const sh = { id: `sh-${Date.now().toString(36)}${all.length}`, from: me.id, to: o.to, ref: o.ref, note: o.note || "", at: SG.clock.now() };
    if (o.name) sh.name = o.name;
    all.push(sh);
    SG.store.set("shares", all);
    SG.emit("college", { what: "shares" });
  };
  C.refTitle = (ref) => {
    if (/^bill:/.test(ref)) { const b = C.bill(ref); return b ? b.id : ref; }
    return db(() => SG.db.title(ref), null) || "this moment";
  };
  C.refRoute = (ref) => (/^bill:/.test(ref) ? C.route(ref) : db(() => SG.db.route(ref), null) || "#/today");

  /* ---------- the organization: a university system (Demo) for the organization seat ---------- */
  let firm0;
  const ORG_ROLES = {
    "demo:teammate-nadia": { role: "Director of state relations", covers: "Watch lists and outside reviews" },
    "demo:teammate-owen": { role: "Budget liaison", covers: "Appropriations and the fiscal session" },
    "demo:teammate-june": { role: "Policy analyst", covers: "Higher ed policy, health workforce and athletics" },
    "demo:teammate-grant": { role: "Campus liaison", covers: "Campus offices and outside reviewers" },
  };
  C.applySeat = () => {
    const t = db(() => SG.db.team, null), o = D().org;
    if (!t || !o || SG.account) return; /* a signed-in reader keeps their own firm and name */
    if (firm0 === undefined) firm0 = t.firm;
    try { t.firm = C.isOrg() ? { id: o.id, name: o.name, short: o.short, src: o.src } : firm0; } catch (e) { /* read only */ }
    /* the same Demo people, with university jobs in the organization seat */
    for (const m of [t.me, ...(t.teammates || [])]) {
      if (!m || !ORG_ROLES[m.id]) continue;
      if (!m.firmRole) m.firmRole = { role: m.role, covers: m.covers };
      const v = C.isOrg() ? ORG_ROLES[m.id] : m.firmRole;
      try { m.role = v.role; m.covers = v.covers; } catch (e) { /* read only */ }
    }
  };
  C.applySeat();
  SG.on("seat", () => { C.applySeat(); SG.emit("college", { what: "seat" }); });

  /* ---------- downloads: a PDF and a Word file, written here, no service ---------- */
  const save = (blob, name) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };
  /* the rows a list export prints: number, where it stands, sponsor, title, the official bill or act PDF */
  C.exportRows = (keys) => keys.map((k) => {
    const b = C.bill(k), st = C.stage(k), sp = C.sponsor(k), v = C.version(k);
    return { id: b ? b.id : C.key(k), session: C.sessionShort(C.key(k).split(":")[0]), stage: st ? st.text : "", sponsor: sp ? sp.text : "",
      title: C.title(k), url: C.actPdf(k) || C.pdf(k) || "", amend: v ? v.n : 0 };
  });
  const ascii = (s) => String(s || "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7e]/g, " ");
  const wrap = (s, max) => {
    const out = []; let line = "";
    for (const w of ascii(s).split(/\s+/)) {
      if (!w) continue;
      if ((line + " " + w).trim().length > max) { if (line) out.push(line); line = w; } else line = (line + " " + w).trim();
    }
    if (line) out.push(line);
    return out;
  };
  C.pdfBlob = (title, sub, rows) => {
    const W = 612, Hh = 792, M = 54;
    const pdfS = (s) => ascii(s).replace(/[\\()]/g, "\\$&");
    const pages = []; let ops = [], annots = [], y = Hh - M;
    const flush = () => { pages.push({ ops, annots }); ops = []; annots = []; y = Hh - M; };
    const text = (x, yy, size, font, s) => ops.push(`BT /${font} ${size} Tf ${x} ${yy} Td (${pdfS(s)}) Tj ET`);
    text(M, y, 18, "F2", title); y -= 20;
    text(M, y, 10, "F1", sub); y -= 22;
    for (const r of rows) {
      const lines = wrap(r.title, 100);
      const need = 14 + lines.length * 11 + 10;
      if (y - need < M) flush();
      const head = `${r.id}`;
      const hw = Math.min(62, head.length * 6.6);
      if (r.url) ops.push("q 0.06 0.26 0.46 rg 0.06 0.26 0.46 RG");
      text(M, y, 11, "F2", head);
      if (r.url) {
        ops.push(`0.6 w ${M} ${y - 1.5} m ${M + hw} ${y - 1.5} l S Q`);
        annots.push({ rect: [M - 1, y - 3, M + hw, y + 11], url: r.url });
      }
      text(M + 64, y, 9, "F1", [r.session, r.stage, r.sponsor, r.amend ? `${r.amend} ${r.amend === 1 ? "amendment" : "amendments"}` : ""].filter(Boolean).join("  |  "));
      y -= 13;
      for (const l of lines) { text(M + 64, y, 9, "F1", l); y -= 11; }
      y -= 8;
      ops.push(`0.85 G ${M} ${y + 4} m ${W - M} ${y + 4} l S`);
    }
    flush();
    if (!pages[pages.length - 1].ops.length && pages.length > 1) pages.pop();
    const objs = [];
    const add = (s) => { objs.push(s); return objs.length; };
    const cat = add(""), pagesId = add(""), f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"),
      f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const kids = [];
    pages.forEach((p, i) => {
      const foot = `BT /F1 8 Tf ${M} 30 Td (${pdfS(`Page ${i + 1} of ${pages.length}. From the Arkansas State Legislature's public record.`)}) Tj ET`;
      const body = [...p.ops, foot].join("\n");
      const cs = add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
      const an = p.annots.map((a) => add(`<< /Type /Annot /Subtype /Link /Rect [${a.rect.map((n) => n.toFixed(1)).join(" ")}] /Border [0 0 0] /A << /S /URI /URI (${pdfS(a.url)}) >> >>`));
      kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${Hh}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${cs} 0 R${an.length ? ` /Annots [${an.map((n) => `${n} 0 R`).join(" ")}]` : ""} >>`));
    });
    objs[cat - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((n) => `${n} 0 R`).join(" ")}] /Count ${kids.length} >>`;
    let out = "%PDF-1.4\n";
    const off = [];
    objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const x = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R >>\nstartxref\n${x}\n%%EOF\n`;
    return new Blob([out], { type: "application/pdf" });
  };
  /* a Word file: a store-only zip (no compression) of the document and optional embedded logo */
  const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = crcT[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const zip = (files) => {
    const enc = new TextEncoder(), parts = [], central = []; let off = 0;
    const u16 = (n) => [n & 255, (n >>> 8) & 255], u32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
    for (const [name, text] of files) {
      const nb = enc.encode(name), data = typeof text === "string" ? enc.encode(text) : text, crc = crc32(data);
      const head = [...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(33), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0)];
      parts.push(new Uint8Array(head), nb, data);
      central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(33), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nb);
      off += head.length + nb.length + data.length;
    }
    const cl = central.reduce((a, b) => a + b.length, 0);
    const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cl), ...u32(off), ...u16(0)]);
    return new Blob([...parts, ...central, end], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  };
  const x = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  C.docxBlob = (title, sub, rows, logo) => {
    const rels = [];
    const run = (t, o = {}) => `<w:r><w:rPr>${o.b ? "<w:b/>" : ""}${o.link ? '<w:color w:val="1F4E79"/><w:u w:val="single"/>' : ""}${o.sz ? `<w:sz w:val="${o.sz}"/>` : ""}${o.grey ? '<w:color w:val="595959"/>' : ""}</w:rPr><w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
    const p = (inner, o = {}) => `<w:p><w:pPr>${o.space ? `<w:spacing w:before="${o.space}"/>` : ""}${o.keep ? "<w:keepNext/>" : ""}</w:pPr>${inner}</w:p>`;
    const body = [p(run(title, { b: true, sz: 36 })), p(run(sub, { grey: true, sz: 20 }))];
    if (logo) {
      const scale = Math.min(44 / logo.height, 240 / logo.width) * 9525; // EMUs per CSS px
      const size = `cx="${Math.round(logo.width * scale)}" cy="${Math.round(logo.height * scale)}"`;
      rels.push('<Relationship Id="rLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/>');
      body.unshift(p('<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">' +
        `<wp:extent ${size}/><wp:docPr id="1" name="Organization logo"/>` +
        '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
        '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="logo.png"/><pic:cNvPicPr/></pic:nvPicPr>' +
        '<pic:blipFill><a:blip r:embed="rLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
        `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
        '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>', { keep: true }));
    }
    for (const r of rows) {
      let num = run(r.id, { b: true, link: !!r.url, sz: 22 });
      if (r.url) { const id = `rId${rels.length + 10}`; rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${x(r.url)}" TargetMode="External"/>`); num = `<w:hyperlink r:id="${id}">${num}</w:hyperlink>`; }
      body.push(p(num + run(`   ${[r.session, r.stage, r.sponsor, r.amend ? `${r.amend} ${r.amend === 1 ? "amendment" : "amendments"}` : ""].filter(Boolean).join("  |  ")}`, { grey: true, sz: 18 }), { space: 200, keep: true }));
      body.push(p(run(r.title, { sz: 20 })));
    }
    const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    return zip([
      ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
      ["_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
      ["word/_rels/document.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`],
      ["word/document.xml", doc],
      ...(logo ? [["word/media/logo.png", logo.bytes]] : []),
    ]);
  };
  C.exportList = (id, kind, keys) => {
    const l = C.list(id);
    const ks = keys || (l ? l.keys : []);
    const org = (D().org || {}).name || "";
    const title = l ? l.name : "Bills";
    const sub = `${org} watch list (Demo list, real bills). ${ks.length} ${ks.length === 1 ? "bill" : "bills"}, as of ${SG.time.long(SG.clock.now())}.`;
    const rows = C.exportRows(ks);
    const name = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${today()}`;
    if (kind === "docx") save(C.docxBlob(title, sub, rows), `${name}.docx`);
    else save(C.pdfBlob(title, sub, rows), `${name}.pdf`);
    return `${name}.${kind === "docx" ? "docx" : "pdf"}`;
  };

  /* ================= blocks ================= */
  const flag = () => ui.flag("demo");
  const chipList = (ls) => ls.map((l) => `<a class="cd-chip" href="#/list/${esc(l.id)}"${tag(l.src)}>${esc(l.name)}</a>`).join("");

  /* one amendment: bill number, the amendment and its chamber, the title on one line, the day, status and lists; its
     actions are the PDF, its link in StateGov and Add to a list */
  ui.collegeAmendRow = (a, o = {}) => {
    const b = C.bill(a.key);
    const ls = C.listsOf(a.key);
    const on = ls.length > 0 || (o.flagged != null ? o.flagged : C.tracked(a.key));
    /* on a list's own page its chip would link to itself; show only the other lists */
    const chipsOf = o.except ? ls.filter((x) => x.id !== o.except) : ls;
    /* the rail rings the stage the bill had reached the day this amendment was filed; a watch-list row lights it once */
    const rail = ui.collegeRail(a.key, { at: a.d, id: on && o.lit !== false ? a.id : null, src: a.src });
    const land = C.landedKey(a.key);
    const amName = `${b ? b.id + " " : ""}${a.chamber} amendment ${a.des.replace(/^[HS]/, "")}`;
    /* o.group: the row sits in one bill's group (#/amendments); a later amendment to the same bill (o.cont) drops the
       title and the list button the group's first row already carries */
    const el = o.group ? "div" : "article", cont = !!(o.group && o.cont);
    const native = C.hasAmendText(a);
    const emptyAction = '<span class="cd-am-ic cd-am-ic--none" aria-hidden="true"></span>';
    const readAction = native ? ui.amendmentReadButton(a) : a.pdf ? ui.button("", { kind: "quiet", size: "s", icon: "read", href: C.amendRoute(a) || C.amendHref(a, o.except || (ls[0] && ls[0].id)), cls: "cd-am-ic", aria: `Read ${amName}`, attrs: `title="Read the amendment" data-cd="am-read" data-amid="${esc(a.id)}" aria-haspopup="dialog"${tag(a.src)}` }) : emptyAction;
    // A native reader carries its PDF link. PDF-only rows also link straight to the source.
    const pdfAction = native && o.group ? "" : a.pdf ? ui.button("", { kind: "quiet", size: "s", icon: "doc-out", href: a.pdf, cls: "cd-am-ic", aria: `${amName} PDF on arkleg.state.ar.us, opens in a new tab`, attrs: `title="Amendment PDF on arkleg.state.ar.us" target="_blank" rel="noopener"${tag(a.src)}` }) : emptyAction;
    return `<${el} class="cd-am${on ? " cd-am--on" : ""}${cont ? " cd-am--cont" : ""}${land ? " cd-landed" : ""}" data-item data-ref="${esc(a.src)}" data-amid="${esc(a.id)}">` +
      `<div class="cd-am-main"><div class="cd-am-top"><a class="cd-am-no${cont ? " cd-vh" : ""}" href="${esc(C.readRoute(a.key))}"${tag(a.src)}>${esc(b ? b.id : a.key)}</a>` +
      `<span class="cd-am-des"${tag(a.src)}>${esc(a.chamber)} amendment ${esc(a.des.replace(/^[HS]/, ""))}</span>` +
      (on && o.bell !== false ? `<span class="cd-am-flag" data-ui>${ui.icon("bell")}<span>Watch list</span></span>` : "") + `</div>` +
      (cont ? "" : `<a class="cd-am-t" href="${esc(C.readRoute(a.key))}"${tag(a.src)}>${esc(C.title(a.key))}</a>`) +
      `<p class="cd-am-meta"><span${tag(a.src)}>${esc(C.day(a.d))}</span><span class="cd-dot" aria-hidden="true">·</span><span class="${stDot(a.status)}"${tag(a.src)}>${esc(a.status)}</span>${ui.amendTriageSlot(a)}` +
      (o.session ? `<span class="cd-dot" aria-hidden="true">·</span><span${tag(a.src)}>${esc(C.sessionShort(a.key.split(":")[0]))}</span>` : "") +
      (chipsOf.length && can("watch_lists") ? `<span class="cd-dot" aria-hidden="true">·</span><span class="cd-chips cd-am-chips"${o.noFlag ? "" : " data-mark-scope"}>${chipList(chipsOf)}${o.noFlag ? "" : flag()}</span>` : "") +
      `</p></div>` +
      (rail ? `<div class="cd-am-rail">${rail}</div>` : "") +
      `<div class="cd-am-acts">` +
      readAction + pdfAction +
      /* on a list's own page, "On 1 list" says nothing: the button counts the other lists, or offers Add to a list */
      (cont || !can("watch_lists") ? "" : o.except
        ? ui.button(chipsOf.length ? `On ${chipsOf.length} more ${chipsOf.length === 1 ? "list" : "lists"}` : "Another list", { kind: "quiet", size: "s", icon: "plus", attrs: `data-cd="add-list" data-key="${esc(a.key)}" aria-haspopup="dialog"` })
        : ui.button(ls.length ? `On ${ls.length} ${ls.length === 1 ? "list" : "lists"}` : "Add to a list", { kind: "quiet", size: "s", icon: ls.length ? "check" : "plus", attrs: `data-cd="add-list" data-key="${esc(a.key)}" aria-haspopup="dialog"` })) + `</div></${el}>`;
  };
  /* ---------- W56C: triage on a watch list ----------
     Priority is the organization's Top, High or Watch (components/bills.js bill_priority); position is the reader's
     stance on the bill (B.mine().action). On agenda is a bill on a committee agenda ahead that the meeting will take up;
     a bill listed only under an agenda's deferred bills (F-122) is not on agenda and reads Deferred instead. */
  C.POSITIONS = ["Support", "Oppose", "Neutral", "Monitor", "Amend"];
  /* W106O: a bill's markup on the organization's desk (SG.lane.bills.markupInfo): done with who and when, reopened by
     newer amendments, or still to mark up; null where there is no desk. markupLeft: how many of a list's bills still
     need it */
  C.markupOf = (k) => { const b = C.bill(k), BB = B(); return b && BB && typeof BB.markupInfo === "function" ? db(() => BB.markupInfo(b), null) : null; };
  C.markupLeft = (lid) => { const l = C.list(lid); return l ? l.keys.filter((k) => { const m = C.markupOf(k); return !!m && m.state !== "done"; }).length : 0; };
  /* who sends a bill for outside review: an editor or an admin any bill, a team leader a bill on the desk (the service
     checks it is on a list they were given) */
  C.canAsk = (k) => {
    const b = C.bill(k), BB = B(), F = SG.lane && SG.lane.feedback;
    if (!b || !BB || !F || typeof F.openAsk !== "function" || !can("feedback") || !C.canSend()) return false;
    return SG.canWrite() || !!db(() => BB.canMark() && BB.onDesk(b), false);
  };
  /* comments on a bill: the team's open threads (components/marks.js) and, signed in, outside reviewers' (components/
     feedback.js). The sample account's made-up reviewers are left out: a row carries no Demo mark to say so */
  C.commentCount = (k) => {
    const b = C.bill(k), BB = B(), MK = SG.lane && SG.lane.marks, F = SG.lane && SG.lane.feedback;
    if (!b || !BB) return 0;
    return (MK && typeof MK.count === "function" ? db(() => MK.count(BB.ref(b)), 0) : 0) + (C.live() && F && typeof F.billComments === "function" ? (db(() => F.billComments(b.key), []) || []).length : 0);
  };
  /* outside review on a bill, signed in: how many people were asked and how many answered, or null when nobody was */
  C.reviewStatus = (k) => {
    if (!C.live()) return null;
    const rs = C.liveFor(C.key(k));
    let asked = 0, answered = 0;
    rs.forEach((r) => { const who = new Set((r.comments || []).map((c) => String(c.recipient_id))); (r.recipients || []).forEach((x) => { asked++; if (who.has(String(x.id))) answered++; }); });
    return asked ? { asked, answered } : null;
  };
  C.priorityOf = (k) => { const b = C.bill(k), BB = B(); return b && BB && BB.priority ? db(() => BB.priority(b), "") : ""; };
  C.positionOf = (k) => { const b = C.bill(k), BB = B(); const m = b && BB && BB.mine ? db(() => BB.mine(b), null) : null; return m && m.action && m.action !== "No action" ? m.action : ""; };
  const FL = () => (SG.lane && SG.lane.floor) || null;
  C.onAgenda = (k) => { const F = FL(); return !!(F && typeof F.agendaOf === "function" && db(() => F.agendaOf(C.key(k)), null)); };
  C.deferredOf = (k) => { const F = FL(); if (!F || typeof F.agendasFor !== "function") return null; const xs = db(() => F.agendasFor(C.key(k)), []) || []; return xs.length && xs.every((x) => x.def) ? xs[0] : null; };
  C.deferredFlag = (k) => { const d = C.deferredOf(k); return d ? `<span class="sg-defer cd-defer" data-agenda-state="deferred" title="${esc(`Deferred on ${d.committee}, ${d.when}`)}"${tag(d.src)}>Deferred</span>` : ""; };
  /* the bills in the loaded record a keyword finds by number, title or sponsor, newest session first (memo per word) */
  let kwMemo = { at: null, m: new Map() };
  C.keywordHits = (kw) => {
    const w = String(kw || "").trim().toLowerCase();
    if (!w) return [];
    const t = today();
    if (kwMemo.at !== t) kwMemo = { at: t, m: new Map() };
    if (kwMemo.m.has(w)) return kwMemo.m.get(w);
    const by = new Map();
    const put = (b) => { if (b && b.key && visible(b.key) && !SG.hidesSession(b.session) && !by.has(b.key)) by.set(b.key, b); };
    const BB = B();
    (BB ? db(() => BB.all(), []) : []).forEach(put);
    (D().extra || []).forEach(put);
    const out = [...by.values()].filter((b) => `${b.id} ${C.title(b.key)} ${b.title || ""}`.toLowerCase().includes(w))
      .sort((a, b2) => String(b2.session || "").localeCompare(String(a.session || ""))).map((b) => b.key);
    kwMemo.m.set(w, out);
    return out;
  };
  C.addKeyword = (id, kw) => { const l = C.list(id); if (!l || !l.mine) return false; return C.setKeywords(id, [...l.keywords, ...String(kw || "").split(/[,\n;]+/)]); };
  C.removeKeyword = (id, kw) => { const l = C.list(id); if (!l || !l.mine) return false; const w = String(kw || "").toLowerCase(); return C.setKeywords(id, l.keywords.filter((x) => x.toLowerCase() !== w)); };
  /* one bill's triage menu: a popover by its button on a desk, a sheet on a phone. Each pick saves at once and closes */
  /* o.only "pri" or "pos": the row's quick switcher, that one group alone */
  C.openTriage = (lid, key, from, o = {}) => {
    const l = C.list(lid), b = C.bill(key), BB = B();
    if (!l || !b || !BB) return null;
    const pri = C.priorityOf(key), pos = C.positionOf(key), canPri = BB.canPriority ? BB.canPriority() : true, canPos = BB.canPosition ? BB.canPosition(b) : true;
    const attrs = `data-list="${esc(lid)}" data-key="${esc(b.key)}"`;
    const radio = (cd, v, label, on, dis) => `<button class="cd-tri-i" role="menuitemradio" type="button" aria-checked="${on}" data-cd="${cd}" data-val="${esc(v)}" ${attrs}${dis ? ' aria-disabled="true" disabled' : ""} data-ui>` +
      (on ? ui.icon("check") : "") + `<span>${esc(label)}</span></button>`;
    const grp = (label, items) => `<div class="cd-tri-g" role="group" aria-label="${esc(label)}"><p class="cd-tri-k" data-ui>${esc(label)}</p><div class="cd-tri-row">${items}</div></div>`;
    const F = SG.lane && SG.lane.feedback;
    const item = (cd, icon, label) => `<button class="sg-menu-i" role="menuitem" type="button" data-cd="${cd}" ${attrs} data-ui>${ui.icon(icon)}<span>${esc(label)}</span></button>`;
    const desk = window.innerWidth >= 1024;
    const priG = grp("Priority", [...BB.PRIORITIES.map((p) => radio("tri-pri", p.value, p.label, pri === p.value, !canPri)), radio("tri-pri", "", "None", !pri, !canPri)].join(""));
    const posG = grp("Position", [...C.POSITIONS.map((p) => radio("tri-pos", p, p, pos === p, !canPos)), radio("tri-pos", "", "None", !pos, !canPos)].join(""));
    const what = o.only === "pri" ? `Priority for ${b.id}` : o.only === "pos" ? `Position on ${b.id}` : `Triage ${b.id}`;
    const html = `<div class="sg-menu${desk ? "" : " sg-menu--sheet"} cd-tri${o.only ? " cd-tri--one" : ""}" role="menu" aria-label="${esc(what)}">` +
      (o.only === "pri" ? priG : o.only === "pos" ? posG : priG + posG +
      `<div class="sg-menu-sep" role="separator"></div>` +
      (F && typeof F.openAsk === "function" && C.canSend() && can("feedback") ? item("tri-ask", "share", "Ask for review") : "") +
      item("tri-remove", "x", `Remove from ${l.name}`)) + `</div>`;
    if (desk && from && ui.popover) return ui.popover(from, html, { label: what });
    return ui.sheet(html, { title: `${b.id} · ${C.sessionShort(b.session)}`, titleSrc: b.src, label: what, from, as: "sheet" });
  };
  /* Send for review on a list: the one review composer (components/feedback.js) asks about one bill, so the list offers
     its bills, highest priority and most recently moved first; the whole list still goes by link */
  C.openListAsk = (lid, from) => {
    const l = C.list(lid), F = SG.lane && SG.lane.feedback;
    if (!l || !F || typeof F.openAsk !== "function") return null;
    const keys = [...l.keys].sort((a, b2) => ((B() && B().PRI_RANK[C.priorityOf(a)]) || 4) - ((B() && B().PRI_RANK[C.priorityOf(b2)]) || 4) ||
      String(C.lastMoved(b2) || "").localeCompare(String(C.lastMoved(a) || "")));
    if (keys.length === 1) return F.openAsk(keys[0], from);
    const row = (k) => {
      const b = C.bill(k), pri = C.priorityOf(k);
      return `<button type="button" class="cd-la-i" data-cd="tri-ask" data-list="${esc(lid)}" data-key="${esc(k)}"${tag(b && b.src)}>` +
        `<span class="cd-la-no">${esc(b ? b.id : k)}</span><span class="cd-la-t">${esc(C.title(k))}</span>` +
        (pri ? `<span class="cd-pri cd-pri--${esc(pri)}" data-src="setting:bill-priority">${esc(B().priorityLabel(pri))}</span>` : "") + `</button>`;
    };
    const SHOW = 40;
    const html = `<p class="cd-sh-lede"${tag(l.src)}>Pick a bill to ask reviewers about</p>` +
      `<div class="cd-la sg-list">${keys.slice(0, SHOW).map(row).join("")}</div>` +
      (keys.length > SHOW ? `<p class="cd-sh-p" data-ui>${keys.length - SHOW} more on the list. Filter the list, then ask from a bill's row.</p>` : "") +
      (l.mine ? "" : `<p class="cd-sh-foot">${flag()}</p>`) +
      (can("feedback") && C.canSend() ? `<div class="cd-sh-acts cd-sh-acts--foot"><span></span>${ui.button(keys.length > 12 ? "Send the top 12 together" : `Send all ${keys.length} together`, { kind: "secondary", size: "s", icon: "share", attrs: `data-cd="send" data-list="${esc(lid)}" data-keys="${esc(keys.slice(0, 12).join(","))}" aria-haspopup="dialog"` })}</div>` : "");
    return sheet(html, "Send for review", from);
  };
  /* one bill on a watch list: same anatomy as an amendment row (id, title, session, small dot stage track with status line,
     and inline icon actions: read, markup, Another list / On N more lists, and remove) */
  ui.collegeBillRow = (k, o = {}) => {
    const key = C.key(k);
    const b = C.bill(key);
    const l = o.list || null;
    const ls = C.listsOf(key);
    const chipsOf = l ? ls.filter((x) => x.id !== l.id) : ls;
    const ch = l ? C.changed(l.id, key) : false;
    const am = C.amendmentsOf(key);
    const sp = db(() => C.sponsor(key), null);
    const rail = ui.collegeRail(key);
    const land = C.landedKey(key);
    const bid = b ? b.id : key;
    const sess = b && b.session ? C.sessionShort(b.session) : "";
    const pageHref = C.route(key);
    const markupHref = C.markupRoute(key, l ? l.id : "");
    /* SG-71: members of record show as portraits on their own line; a committee as sponsor keeps its words in the meta */
    const chips = C.sponsorChips(key, { max: 2, cls: "cd-am-by" });
    /* your stance and note on the bill, set on its page or carried in from a pasted sheet */
    const mine = b && B() && B().mine ? db(() => B().mine(b), null) : null;
    const mtag = db(() => B().onDesk(b), false) ? tag(B().deskSrc()) : ' data-src="setting:bill-review"';
    const myNote = mine ? String(mine.note || "").trim() : "";
    /* W56C: on a list the row carries its triage on the number line: the organization's priority as a quiet tag, its
       position as a status dot with words, and Deferred (F-122) when the only agenda ahead lists it as deferred */
    const tri = !!(l && o.triage !== false);
    const pri = tri && b ? C.priorityOf(key) : "";
    const pos = mine && mine.action && mine.action !== "No action" ? mine.action : "";
    /* W106O: the markup the bill still needs, or who finished it and when; then Priority and Position, each a quick
       switcher for whoever may set it (a tap opens its choices, a pick saves) and plain words for everyone else */
    const mu = tri ? C.markupOf(key) : null;
    const muWho = mu && mu.state === "done" ? [mu.by, mu.when].filter(Boolean).join(" · ") : "";
    const muChip = !mu ? "" : mu.state === "done"
      ? `<span class="cd-mu cd-mu--done" data-cd-markup="done"${tag(mu.src)}>${ui.icon("check")}<span>Done${muWho ? ` · ${esc(muWho)}` : ""}</span></span>`
      : mu.state === "reopened"
        ? `<span class="cd-mu cd-mu--reopened" data-cd-markup="reopened"${tag(mu.src)}>Reopened · ${mu.n} new ${mu.n === 1 ? "amendment" : "amendments"}</span>`
        : `<span class="cd-mu cd-mu--open" data-cd-markup="open"${tag(mu.src)}>Needs markup</span>`;
    const canPri = tri && !!b && db(() => B().canPriority(), false), canPos = tri && !!b && db(() => B().canPosition(b), false);
    const quick = (cd, cls, label, what, src) => `<button type="button" class="${cls} cd-qk" data-cd="${cd}" data-list="${esc(l.id)}" data-key="${esc(key)}" aria-haspopup="menu" aria-label="${esc(what)}" title="${esc(what)}"${src}>` +
      `<span>${esc(label)}</span>${ui.icon("chev", "cd-qk-i")}</button>`;
    const priWord = pri ? B().priorityLabel(pri) : "";
    const priChip = !tri ? "" : canPri
      ? quick("quick-pri", pri ? `cd-pri cd-pri--${esc(pri)}` : "cd-qk--unset", pri ? priWord : "Priority", pri ? `Priority: ${priWord}. Change` : `Set a priority for ${bid}`, pri ? ' data-src="setting:bill-priority"' : " data-ui")
      : pri ? `<span class="cd-pri cd-pri--${esc(pri)}" title="Priority: ${esc(priWord)}" data-src="setting:bill-priority">${esc(priWord)}</span>` : "";
    /* with no position of your own, the organization's decided one, else the latest teammate's with their name: an
       admin reads a team leader's call on the row */
    const team = tri && !pos && b && db(() => B().onDesk(b), false) ? db(() => {
      const ds = B().deskStance(b);
      if (ds) return { pos: ds, who: "", src: tag(B().deskSrc()) };
      const o = B().others(b).find((x) => B().STANCES.includes(x.action));
      return o ? { pos: o.action, who: (o.mate && o.mate.name) || "", src: tag(o.src) } : null;
    }, null) : null;
    const teamChip = team ? `<span class="cd-pos cd-pos--${esc(team.pos.toLowerCase())}" data-cd-teampos title="${esc(`Position: ${team.pos}${team.who ? `, ${team.who}` : ""}`)}"${team.src}>${esc(team.pos)}${team.who ? `<span class="cd-pos-by">${esc(team.who)}</span>` : ""}</span>` : "";
    const posChip = !tri ? "" : canPos
      ? quick("quick-pos", pos ? `cd-pos cd-pos--${esc(pos.toLowerCase())}` : "cd-qk--unset", pos || "Position", pos ? `Position: ${pos}. Change` : `Set a position on ${bid}`, pos ? mtag : " data-ui")
      : pos ? `<span class="cd-pos cd-pos--${esc(pos.toLowerCase())}" title="Position: ${esc(pos)}"${mtag}>${esc(pos)}</span>` : "";
    const referral = tri && b ? SG.lane.desk?.sectionStatus?.(b.key) : null;
    const sectionTag = referral ? '<span class="cd-referral"' + tag(referral.src) + '>' + esc(referral.text) + '</span>' : "";
    const triTop = tri ? muChip + priChip + teamChip + posChip + sectionTag + (!C.onAgenda(key) ? C.deferredFlag(key) : "") : "";
    /* comments on the bill and where its outside review stands, for the lead and for whoever checks on the lead */
    const nCm = tri ? C.commentCount(key) : 0;
    const rvS = tri ? C.reviewStatus(key) : null;
    const canAsk = !!l && C.canAsk(key);
    const myLine = mine && ((!tri && mine.action) || myNote)
      ? `<p class="cd-am-mine">${!tri && mine.action ? `<span class="cd-am-st"${mtag}>${esc(mine.action)}</span>` : ""}${myNote ? `<span class="cd-am-note"${mtag}>${esc(myNote)}</span>` : ""}</p>` : "";
    /* W106F: the note left on this list when the bill was added */
    const ln = l && l.notes ? l.notes[key] : null;
    const listNote = ln ? `<p class="cd-am-lnote" data-cd-list-note><span class="cd-am-lnote-k" data-ui>Note</span><span class="cd-am-lnote-t" data-src="setting:college">${esc(ln.text)}</span>${ln.by ? `<span class="cd-am-lnote-by" data-src="setting:college">${esc(ln.by)}</span>` : ""}</p>` : "";
    const meta = [
      sess ? `<span${tag(b && b.src)}>${esc(sess)}</span>` : "",
      !chips && sp && sp.text ? `<span${tag(sp.src || (b && b.src))}>${esc(sp.text)}</span>` : "",
      am.length ? `<span${tag(am.map((a) => a.src))}>${am.length} ${am.length === 1 ? "amendment" : "amendments"}</span>` : "",
      nCm ? `<a class="cd-am-cm" href="${esc(markupHref)}" data-cd-comments="${nCm}" data-src="setting:bill-review">${ui.icon("comment")}${nCm} ${nCm === 1 ? "comment" : "comments"}</a>` : "",
      rvS ? `<a class="cd-am-rv${rvS.answered >= rvS.asked ? " cd-am-rv--done" : ""}" href="#/reviews" data-cd-review="${rvS.answered}/${rvS.asked}"${tag(C.liveFor(key).map((r) => C.rvSrc(r)))}>${rvS.answered >= rvS.asked ? "Review answered" : rvS.answered ? `Review: ${rvS.answered} of ${rvS.asked} answered` : "Review sent"}</a>` : "",
      /* chips to sample lists carry one quiet inline Demo mark for the group, as the bill page's lists row does */
      chipsOf.length ? (C.anyDemo(chipsOf)
        ? `<span class="cd-chips cd-am-chips" data-mark-scope>${chipList(chipsOf)}${ui.flag("demo", { inline: true })}</span>`
        : `<span class="cd-chips cd-am-chips">${chipList(chipsOf)}</span>`) : "",
    ].filter(Boolean);
    return `<article class="cd-am cd-am--on${land ? " cd-landed" : ""}" data-item data-bill-key="${esc(key)}"${tag(b && b.src)}>` +
      `<div class="cd-am-main"><div class="cd-am-top"><a class="cd-am-no" href="${esc(pageHref)}"${tag(b && b.src)}>${ch ? `<i class="cd-chg" aria-hidden="true"></i><span class="cd-vh" data-ui>Changed since you last looked: </span>` : ""}${esc(bid)}</a>${triTop}</div>` +
      `<a class="cd-am-t" href="${esc(pageHref)}"${tag(b && b.src)}>${esc(C.title(key))}</a>` +
      /* SG-85: on a committee agenda ahead (components/floor.js) */
      (ui.agendaFlag ? db(() => ui.agendaFlag(key), "") : "") +
      myLine + listNote + (meta.length ? `<p class="cd-am-meta">${meta.join(`<span class="cd-dot" aria-hidden="true">·</span>`)}</p>` : "") + chips + `</div>` +
      `<div class="cd-am-rail">${rail || `<span class="cd-rail-c" data-ui>No stage in the record yet</span>`}</div>` +
      `<div class="cd-am-acts">` +
      /* W106O: one way in: Mark up opens the text with Comments beside it, to read and to mark up. It leads the row
         while the bill still needs its markup and steps back once it is done */
      ui.button("Mark up", { kind: mu && mu.state !== "done" ? "primary" : "secondary", size: "s", icon: "amend", href: markupHref, cls: "cd-am-mk", aria: `Mark up ${bid}`, attrs: `title="Read and mark up ${esc(bid)}"${tag(b && b.src)}` }) +
      (canAsk ? ui.button("Send for review", { kind: "quiet", size: "s", icon: "share", cls: "cd-am-ask", attrs: `data-cd="row-ask" data-key="${esc(key)}" aria-haspopup="dialog" aria-label="Send for review: ${esc(bid)}"` }) : "") +
      (!C.canMakeList() ? "" : ui.button(chipsOf.length ? `On ${chipsOf.length} more ${chipsOf.length === 1 ? "list" : "lists"}` : "Another list", { kind: "quiet", size: "s", icon: "plus", attrs: `data-cd="add-list" data-key="${esc(key)}" aria-haspopup="dialog"` })) +
      /* W78D: one bill from a private list into a Team list, without promoting the whole list */
      (l && l.scope === "private" && SG.canWrite() && C.teamLists().length ? ui.button("Copy to Team list", { kind: "quiet", size: "s", icon: "copy", attrs: `data-cd="copy-team" data-key="${esc(key)}" aria-haspopup="dialog"` }) : "") +
      (tri && SG.canWrite() ? ui.button("", { kind: "quiet", size: "s", icon: "more", cls: "cd-am-ic cd-am-tri", aria: `Triage ${bid}: priority, position, remove`, attrs: `title="Priority, position and more" data-cd="triage" data-list="${esc(l.id)}" data-key="${esc(key)}" aria-haspopup="menu"` }) : "") +
      (l && C.canEditList(l) ? ui.button("", { kind: "quiet", size: "s", icon: "x", cls: "cd-am-ic", aria: `Remove ${bid} from ${l.name}`, attrs: `title="Remove from ${esc(l.name)}" data-cd="remove-bill" data-list="${esc(l.id)}" data-key="${esc(key)}" aria-haspopup="dialog"` }) : "") +
      `</div></article>`;
  };

  /* ---------- the amendment reader (Tal, Nov 13) ----------
     An amendment's PDF lives on arkleg.state.ar.us, which will not show in a frame but lets any site fetch it. The reader
     fetches it and draws each page with pdf.js (core/vendor/pdfjs, loaded the first time a reader opens): a canvas, so the
     strike and underline marks in quoted law read as printed, with pdf.js's text layer over it, so the words select, copy
     and read aloud. Pages are cropped to the printed text, drawn as they near the view, and Zoom doubles them on a phone.
     If pdf.js or the fetch fails (the phone app's offline copy, a dropped connection), the reader offers the PDF itself. */
  const PDFJS = "core/vendor/pdfjs/";
  let pdfLib = null;
  const loadPdf = () => pdfLib || (pdfLib = import(new URL(`${PDFJS}pdf.min.js`, document.baseURI).href).then((m) => {
    m.GlobalWorkerOptions.workerSrc = new URL(`${PDFJS}pdf.worker.min.js`, document.baseURI).href;
    return m;
  }, (e) => { pdfLib = null; throw e; }));
  C.amendById = (id) => C.amendments().find((x) => x.id === id) || null;
  /* the version diff that covers an amendment, when the bill's text is built: the first diff into a version posted on or
     after the amendment's filed day and on or before the clock (the same rule as the alerts' Changed lines) */
  const BTX = () => window.__BILLTEXT__ || {};
  const amendText = (a) => {
    const b = C.bill(a.key);
    return BTX()[a.key] || (b && BTX()[b.id] && BTX()[b.id].versions && b.session === db(() => B().CORE_SESSION, "") ? BTX()[b.id] : null);
  };
  C.amendDiff = (a) => {
    const t = a && amendText(a), b = a && C.bill(a.key);
    if (!t || !(t.diffs || []).length || !b) return null;
    const vs = db(() => window.__DATA__.state.bills[b.id].versions, []) || [];
    const day = (doc) => String((vs.find((v) => v.doc_id === doc) || {}).filed_date || "");
    const now = today(), prov = window.__PROV__ || {};
    return t.diffs.filter((d) => prov[d.src] && day(d.to) >= a.d && day(d.to) <= now).sort((x, y) => day(x.to).localeCompare(day(y.to)))[0] || null;
  };
  /* Read: an amendment whose changes are in the built text opens the bill's reader on that version with Show changes on;
     any other opens its PDF in the amendment reader below. o.pdf skips the text; o.replace (a ?read=1 deep link) swaps
     the address so Back does not land on the redirect again */
  C.amendRoute = (a) => {
    const d = C.amendDiff(a), b = C.bill(a.key), BB = B();
    return d && b && BB ? `${BB.route(b)}?text=${encodeURIComponent(d.to)}&diff=1&full=1` : null;
  };
  const amendmentLines = (record) => {
    const plain = (value) => typeof value === "string" ? value : "";
    const lines = Array.isArray(record?.lines) ? record.lines.map((line, i) => {
      const parts = Array.isArray(line?.t) ? line.t.map(([text, kind]) => [plain(text), kind])
        : [[plain(line?.text ?? line?.t ?? line), line?.kind || line?.type]];
      // The API supplies printed line numbers per page. Its caption rows have no number.
      const number = line && typeof line === "object" && "n" in line ? line.n : i + 1;
      return { number, parts };
    }) : [];
    const raw = plain(record?.text);
    const norm = (str) => str.replace(/\s+/g, " ").trim();
    const parsedLines = lines.map((line) => norm(line.parts.map(([t]) => t).join(""))).filter(Boolean);
    const rawLines = raw.split(/\r\n?|\n/).map(norm).filter((s) =>
      s && !/\d{2}\/\d{2}\/\d{4}\s+\d{1,2}:\d{2}:\d{2}\s*[AP]M/i.test(s) &&
      !/^stricken language would be deleted from and underlined language/i.test(s)
    );
    /* S2/S5: require exact line-for-line match against raw text (catches altered digits and dropped duplicates) */
    const truncated = !!(rawLines.length && parsedLines.length && (
      parsedLines.length !== rawLines.length || parsedLines.some((pl, i) => pl !== rawLines[i])
    ));
    if (parsedLines.length && !truncated) return lines;
    return raw.trim() ? raw.split(/\r\n?|\n/).map((text, i) => ({ number: i + 1, parts: [[text]] })) : [];
  };
  /* S4: match query across the full concatenated line and map highlight ranges back into formatted spans */
  const renderLineParts = (parts, queryRe) => {
    const full = parts.map(([t]) => t).join("");
    const hits = [];
    if (queryRe) {
      queryRe.lastIndex = 0;
      let m;
      while ((m = queryRe.exec(full))) {
        if (!m[0].length) { queryRe.lastIndex++; continue; }
        hits.push([m.index, m.index + m[0].length]);
      }
    }
    let pos = 0;
    return parts.map(([text, kind]) => {
      const start = pos;
      const end = pos + text.length;
      pos = end;
      let value = "";
      if (!hits.length) {
        value = esc(text);
      } else {
        let cur = start;
        for (const [hs, he] of hits) {
          if (he <= start || hs >= end) continue;
          const a = Math.max(hs, start);
          const b = Math.min(he, end);
          if (a > cur) value += esc(text.slice(cur - start, a - start));
          value += `<mark>${esc(text.slice(a - start, b - start))}</mark>`;
          cur = b;
        }
        if (cur < end) value += esc(text.slice(cur - start));
      }
      if (["ins", "add"].includes(kind)) return `<ins>${value}</ins>`;
      if (["del", "strike", "remove"].includes(kind)) return `<del>${value}</del>`;
      return value;
    }).join("");
  };
  C.hasAmendText = (a) => !!(can("amendments") && (a.has_text === true || amendmentLines(a).length));
  ui.amendmentReadButton = (a, o = {}) => ui.button("Read", { kind: "quiet", icon: "read", cls: "am-text-read",
    aria: `Read ${a.key.split(":")[1]} ${a.chamber} amendment ${a.des.slice(1)}`,
    attrs: `data-cd="am-read" data-amid="${esc(a.id)}" aria-haspopup="dialog"${o.attrs ? ` ${o.attrs}` : ""}${tag(a.src)}` });
  /* SG.ui.amendTriagePill(triage, {showReason, compact, src}): Substantive, Technical or Cosmetic, with its real reasons;
     generic "Unrecognized edit" fallback stays silent so the badge reads cleanly without boilerplate */
  ui.amendTriagePill = (t, o = {}) => {
    const n = t && TRI[t.level] ? t : null;
    if (!n) return "";
    const reasons = (Array.isArray(n.reasons) ? n.reasons : []).filter((r) => r && !/^unrecognized edit$/i.test(String(r).trim()));
    const shown = o.showReason === false ? [] : o.compact ? reasons.slice(0, 1) : reasons;
    const tip = reasons.length ? (n.summary_line || triLine(n.label || TRI[n.level], reasons)) : (n.label || TRI[n.level]);
    return `<span class="am-tri am-tri--${esc(n.level)}" data-tri="${esc(n.level)}" title="${esc(tip)}"${tag(o.src)}>` +
      `<span class="am-tri-l">${esc(n.label || TRI[n.level])}</span>` +
      (shown.length ? `<span class="am-tri-r">${esc(shown.join(", "))}</span>` : "") +
      (o.compact && reasons.length > shown.length ? `<span class="am-tri-more" title="${esc(reasons.slice(shown.length).join(", "))}">+${reasons.length - shown.length}</span>` : "") + `</span>`;
  };
  /* a row's place for the pill: filled now when the triage is known, or by the reader once it has read the text */
  ui.amendTriageSlot = (a, o = {}) => {
    const t = C.triageOf(a);
    return `<span class="am-tri-slot" data-tri-slot="${esc(a.id)}"${t ? ` data-tri-level="${esc(t.level)}"` : ""}>${t ? ui.amendTriagePill(t, { compact: true, src: a.src, ...o }) : ""}</span>`;
  };
  /* W106I: shared Official PDF fetcher for the amendment workspace (same CORS-safe ArkLeg fetch as review-page.js) */
  const CORS_PDF = /^(www\.)?arkleg\.state\.ar\.us$/i;
  const PDF_MAX = 60 * 1024 * 1024;
  const fetchPdfBuf = async (url) => {
    let host = "";
    try { const u = new URL(url); host = u.protocol === "https:" ? u.hostname : ""; } catch (e) { host = ""; }
    if (!CORS_PDF.test(host)) return null;
    try {
      const r = await fetch(url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" });
      if (!r.ok || +(r.headers.get("content-length") || 0) > PDF_MAX) return null;
      const buf = await r.arrayBuffer();
      if (buf.byteLength < 5 || buf.byteLength > PDF_MAX || String.fromCharCode(...new Uint8Array(buf, 0, 5)) !== "%PDF-") return null;
      return buf;
    } catch (e) { return null; }
  };
  /* W106I: only show a separate triage summary sentence when the server supplied real prose distinct from the pill */
  const triSummaryLine = (tri) => {
    if (!tri || !tri.summary_line) return "";
    const s = String(tri.summary_line).trim();
    if (!s || /unrecognized edit/i.test(s)) return "";
    const auto = triLine(tri.label || TRI[tri.level], tri.reasons || []);
    if (s.toLowerCase() === auto.toLowerCase()) return "";
    return s;
  };
  ui.amendmentReader = async (a, from) => {
    if (!C.hasAmendText(a)) return;
    const [session, billId] = a.key.split(":");
    const title = `${billId} · ${a.chamber} Amendment ${a.des.slice(1)}`;
    const BB = B(), bill = C.bill(a.key);
    const pdfBtn = (label) => a.pdf ? ui.button(label, { href: a.pdf, kind: "quiet", size: "s", icon: "doc-out",
      attrs: `target="_blank" rel="noopener"${tag(a.src)}` }) : "";
    const markupCtl = () => (BB && bill && typeof BB.markupHTML === "function" ? BB.markupHTML(bill) : "");
    const viewSeg = a.pdf ? `<div class="sg-seg am-ws-views" role="group" aria-label="Document view" data-am-views>` +
      `<button type="button" data-am-view="pdf" aria-pressed="false" data-ui>Official PDF</button>` +
      `<button type="button" data-am-view="text" aria-pressed="true" data-ui>Line text</button></div>` : "";
    const html = `<div class="am-text am-ws" data-doc-ws data-am-ws-view="text" data-mark-scope>` +
      `<div class="am-text-bar am-ws-bar">` +
        `<div class="am-text-meta am-ws-meta">` +
          `<span class="${stDot(a.status)}"${tag(a.src)}>${esc(a.status)}</span>` +
          `<span class="cd-dot" aria-hidden="true">·</span>` +
          `<time datetime="${esc(a.d)}"${tag(a.src)}>${/^filed$/i.test(String(a.status || "").trim()) ? esc(C.day(a.d)) : `Filed ${esc(C.day(a.d))}`}</time>` +
          `<span class="am-ws-tri-slot" data-am-tri-slot></span>` +
        `</div>` +
        `<div class="am-text-acts am-ws-acts">${viewSeg}${ui.button("Copy text", { kind: "quiet", size: "s", attrs: "data-am-copy disabled data-ui" })}${pdfBtn("Official PDF")}<span class="am-ws-done" data-am-done>${markupCtl()}</span></div>` +
      `</div>` +
      `<div class="am-ws-body" data-am-body aria-busy="true"><div class="am-ws-doc"><p class="am-ws-wait" data-ui>Loading amendment text</p></div></div>` +
    `</div>`;
    from?.focus({ preventScroll: true });
    let pdfView = null, unbindBill = null, offRev = null;
    const restoreFocus = () => {
      if (pdfView) { pdfView.destroy(); pdfView = null; }
      if (unbindBill) { unbindBill(); unbindBill = null; }
      if (offRev) { try { offRev(); } catch (e) { /* gone */ } offRev = null; }
      if (from && from.isConnected) return;
      const escId = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(a.id) : a.id.replace(/["\\]/g, "\\$&");
      const next = document.querySelector(`[data-cd="am-read"][data-amid="${escId}"]`);
      if (next) next.focus({ preventScroll: true });
    };
    const sheet = ui.sheet(html, { title, titleSrc: a.src, from, dialog: true, onClose: restoreFocus });
    const ws = sheet.panel.querySelector(".am-ws");
    const body = sheet.panel.querySelector("[data-am-body]");
    const button = sheet.panel.querySelector("[data-am-copy]");
    const triSlot = sheet.panel.querySelector("[data-am-tri-slot]");
    const doneHost = sheet.panel.querySelector("[data-am-done]");
    const repaintDone = () => { if (doneHost) doneHost.innerHTML = markupCtl(); };
    if (BB && bill && typeof BB.bind === "function") {
      unbindBill = BB.bind(sheet.panel, bill, repaintDone);
      offRev = SG.on("bills:review", repaintDone);
    }
    let lines = amendmentLines(a), res = null;
    if (!lines.length) lines = amendmentLines(res = await SG.platform.amendmentText(session, billId, a.des[0], a.des.slice(1)));
    if (!body.isConnected) return;
    body.removeAttribute("aria-busy");
    /* W79C + W106I: platform triage wins; pill sits cleanly in the bar, never duplicating "Unrecognized edit" */
    const tri = C.triageOf(a, res && (res.triage || res.text || res.lines) ? res : null);
    if (tri && res) C.triageKeep(a, tri);
    const triProse = triSummaryLine(tri);
    if (tri && triSlot) triSlot.innerHTML = ui.amendTriagePill(tri, { compact: true, src: a.src });
    const triBanner = tri && triProse ? `<div class="am-tri-strip" data-am-tri><p class="am-tri-sum"${tag(a.src)}>${esc(triProse)}</p></div>` : "";
    if (!lines.length) {
      body.innerHTML = `<div class="am-ws-doc"><div class="am-ws-empty">${triBanner}<p data-ui>Amendment text unavailable.</p>${pdfBtn("Open official PDF")}</div></div>`;
      return;
    }
    /* W106H + W106I: amendment markup. Whoever may mark up the bill comments on any line or on the whole amendment
       (version "amend:<des>"), syncing with the organization's marks and listing under the bill's Comments panel */
    const MK = SG.lane && SG.lane.marks, ver = `amend:${a.des}`;
    const W = SG.workspace, inOrg = (() => { try { return !!(W && W.isOrg() && W.canMarkup()); } catch (e) { return false; } })();
    const canMark = !!(MK && inOrg && MK.canWrite());
    const lineText = (n) => { const l = lines.find((x) => String(x.number) === String(n)); return l ? l.parts.map(([t]) => t).join("").replace(/\s+/g, " ").trim() : ""; };
    const threads = () => (MK ? MK.threads(a.key).filter((t) => (t.ver || "latest") === ver) : []);
    body.innerHTML = `<div class="am-ws-grid">` +
      `<div class="am-ws-doc">` +
        `<div class="am-ws-text-pane" data-am-pane="text">` +
          triBanner +
          `<div class="am-ws-find"><input type="search" class="sg-input" aria-label="Find in amendment" placeholder="Find in amendment"></div>` +
          `<div class="doc-page am-ws-paper"><div class="doc-lines${canMark ? " am-mk-on" : ""}" data-verbatim${tag(a.src)}></div></div>` +
        `</div>` +
        (a.pdf ? `<div class="am-ws-pdf-pane" data-am-pane="pdf" hidden><div class="am-ws-pdf-box sg-pdf" data-am-pdf-box role="region" aria-label="${esc(`Official PDF of ${title}`)}"></div></div>` : "") +
      `</div>` +
      `<aside class="am-ws-rail" aria-label="Markup and comments">` +
        `<div class="am-ws-rail-h"><h3 class="am-ws-rail-t" data-ui>Markup</h3><span class="am-ws-rail-n" data-am-mk-count hidden></span>` +
        (canMark ? ui.button("Add comment", { kind: "secondary", size: "s", icon: "plus", attrs: 'data-am-mk="doc"' }) : "") + `</div>` +
        `<section class="am-mk" data-am-marks aria-label="Comments on this amendment"></section>` +
      `</aside>` +
    `</div>`;
    const input = body.querySelector("input"), page = body.querySelector(".doc-lines"), marksBox = body.querySelector("[data-am-marks]");
    const countEl = body.querySelector("[data-am-mk-count]");
    const textPane = body.querySelector('[data-am-pane="text"]'), pdfPane = body.querySelector('[data-am-pane="pdf"]'), pdfBox = body.querySelector("[data-am-pdf-box]");
    let composing = null, pdfState = "idle";
    const loadInlinePdf = () => {
      if (!pdfBox || !a.pdf || pdfState === "loading" || pdfState === "ok") return;
      pdfState = "loading";
      pdfBox.setAttribute("aria-busy", "true");
      pdfBox.innerHTML = `<div class="sg-pdf-pg sg-pdf-pg--wait" aria-hidden="true"></div>`;
      const failPdf = () => {
        if (!pdfBox.isConnected) return;
        pdfState = "error";
        pdfBox.removeAttribute("aria-busy");
        pdfBox.innerHTML = `<div class="cd-rd-fail">${ui.icon("doc", "cd-rd-fail-i")}<p class="cd-rd-fail-t" data-ui>Official PDF did not load inline</p>` +
          ui.button("Open official PDF", { kind: "secondary", icon: "doc-out", href: a.pdf, attrs: 'target="_blank" rel="noopener"' }) + `</div>`;
      };
      fetchPdfBuf(a.pdf).then((buf) => {
        if (!pdfBox.isConnected) return;
        if (!buf || !SG.pdfPages) { failPdf(); return; }
        if (pdfView) pdfView.destroy();
        pdfView = SG.pdfPages(pdfBox, { data: buf.slice(0) }, { label: title, max: 1.6 });
        pdfView.ready.then(() => {
          if (!pdfBox.isConnected) return;
          pdfState = "ok";
          pdfBox.removeAttribute("aria-busy");
        }, () => failPdf());
      });
    };
    const setWsView = (v) => {
      if (!a.pdf || (v !== "pdf" && v !== "text")) return;
      ws.setAttribute("data-am-ws-view", v);
      ws.querySelectorAll("[data-am-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.getAttribute("data-am-view") === v)));
      if (textPane) textPane.hidden = v !== "text";
      if (pdfPane) pdfPane.hidden = v !== "pdf";
      if (v === "pdf") loadInlinePdf();
    };
    ws.addEventListener("click", (e) => {
      const vw = e.target && e.target.closest ? e.target.closest("[data-am-view]") : null;
      if (vw) setWsView(vw.getAttribute("data-am-view"));
    });
    const drawMarks = () => {
      if (!marksBox) return;
      const ts = threads();
      if (countEl) { countEl.textContent = String(ts.length); countEl.hidden = !ts.length; }
      const on = new Set(ts.filter((t) => !t.done && t.a && t.a[0] !== "doc").map((t) => String(t.a[0])));
      page.querySelectorAll(".doc-ln").forEach((l) => l.classList.toggle("mk-cm", on.has(l.getAttribute("data-n"))));
      const isDoc = composing === "doc";
      const quotePreview = !isDoc && composing != null ? lineText(composing) : "";
      const form = composing == null ? "" : `<form class="am-mk-new" data-am-mk-new>` +
        `<label class="am-mk-k" for="am-mk-ta" data-ui>${isDoc ? "Document comment" : `Line ${esc(composing)}`}</label>` +
        (quotePreview ? `<blockquote class="am-mk-q" data-verbatim>${esc(quotePreview.slice(0, 180))}</blockquote>` : "") +
        `<textarea class="mk-ta" id="am-mk-ta" rows="3" maxlength="2000" placeholder="Add a comment" aria-label="${isDoc ? "Comment on this amendment" : `Comment on line ${esc(composing)}`}"></textarea>` +
        `<div class="mk-form-b">${ui.button("Cancel", { kind: "quiet", size: "s", attrs: "data-am-mk-cancel" })}${ui.button("Comment", { kind: "primary", size: "s", type: "submit" })}</div></form>`;
      const list = ts.map((t) => {
        const at = t.a && t.a[0];
        const isDocAt = !at || at === "doc";
        const where = isDocAt ? `<span class="am-mk-tag" data-ui>Document</span>`
          : `<button type="button" class="am-mk-go" data-am-mk-go="${esc(at)}" data-ui>Line ${esc(at)}</button>`;
        return `<li class="am-mk-i" data-am-mk-at="${esc(at || "doc")}"><p class="am-mk-m">${where}` +
          `<span class="am-mk-w" data-src="setting:bill-review">${esc(t.mine ? "You" : (t.by && t.by.name) || "A member")}${t.at ? ` · ${esc(MK.when(t.at))}` : ""}</span>` +
          (t.mine ? `<button type="button" class="mk-ib" data-am-mk-x="${esc(t.id)}" aria-label="Remove comment" title="Remove">${ui.icon("x")}</button>` : "") + `</p>` +
          (t.q && !isDocAt ? `<blockquote class="am-mk-q am-mk-q--saved" data-verbatim>${esc(String(t.q).slice(0, 140))}</blockquote>` : "") +
          `<p class="am-mk-b" data-src="setting:bill-review">${esc(t.text || "")}</p></li>`;
      }).join("");
      const empty = !form && !list ? `<p class="am-mk-empty" data-ui>${canMark ? "Click any line number or Add comment." : "No comments yet."}</p>` : "";
      marksBox.innerHTML = form + (list ? `<ol class="am-mk-l">${list}</ol>` : "") + empty;
      const ta = marksBox.querySelector("#am-mk-ta");
      if (ta) ta.focus({ preventScroll: false });
    };
    const draw = () => {
      const query = input.value.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const queryRe = query ? new RegExp(query, "ig") : null;
      page.innerHTML = lines.map(({ number, parts }) =>
        `<div class="doc-ln" data-n="${esc(number ?? "")}">` +
        (canMark && number != null && number !== "" ? `<button type="button" class="am-mk-n" data-am-mk="${esc(number)}" aria-label="Comment on line ${esc(number)}" title="Comment on line ${esc(number)}"></button>` : "") +
        `${renderLineParts(parts, queryRe)}</div>`
      ).join("");
      drawMarks();
    };
    draw();
    input.addEventListener("input", draw);
    if (marksBox) {
      body.addEventListener("click", (e) => {
        const t = e.target && e.target.closest ? e.target : null;
        if (!t) return;
        const n = t.closest("[data-am-mk]");
        if (n && canMark) { composing = n.getAttribute("data-am-mk"); drawMarks(); return; }
        if (t.closest("[data-am-mk-cancel]")) { e.preventDefault(); composing = null; drawMarks(); return; }
        const go = t.closest("[data-am-mk-go]");
        if (go) {
          setWsView("text");
          const l = page.querySelector(`.doc-ln[data-n="${CSS.escape(go.getAttribute("data-am-mk-go"))}"]`);
          if (l) l.scrollIntoView({ block: "center" });
          return;
        }
        const x = t.closest("[data-am-mk-x]");
        if (x) { MK.remove(x.getAttribute("data-am-mk-x")); drawMarks(); }
      });
      body.addEventListener("submit", (e) => {
        const f = e.target && e.target.closest ? e.target.closest("[data-am-mk-new]") : null;
        if (!f || composing == null) return;
        e.preventDefault();
        const text = String(f.querySelector("textarea").value || "").trim();
        if (!text) return;
        const isDoc = composing === "doc";
        const q = isDoc ? "" : lineText(composing).slice(0, 1000);
        MK.add({ kind: "cm", bill: a.key, ver, a: [String(composing), 0], b: [String(composing), q.length], q, text });
        composing = null;
        drawMarks();
        ui.toast("Comment added", { icon: "check", from: marksBox });
      });
    }
    button.disabled = false;
    const text = lines.map(line => line.parts.map(([part]) => part).join("")).join("\n");
    button.addEventListener("click", async () => {
      button.textContent = await copy(text) ? "Copied" : "Copy failed";
    });
  };
  C.readAmend = (id, from, o = {}) => {
    const a = C.amendById(id);
    if (!a) return null;
    if (!o.pdf && C.hasAmendText(a)) return ui.amendmentReader(a, from);
    if (!o.pdf) {
      const to = C.amendRoute(a);
      if (to) { if (o.replace) location.replace(to); else SG.go(to); return null; }
      const b = C.bill(a.key), BB = B();
      if (b && BB && !amendText(a) && db(() => BB.hasText(b), false)) {
        BB.loadText(b).then(() => C.readAmend(id, from, { pdf: !C.amendRoute(a), replace: o.replace }), () => C.readAmend(id, from, { pdf: true }));
        return null;
      }
    }
    const b = C.bill(a.key), BB = B();
    const name = `${b ? b.id + " · " : ""}${a.chamber} Amendment ${a.des.replace(/^[HS]/, "")}`;
    const markupCtl = () => (BB && b && typeof BB.markupHTML === "function" ? BB.markupHTML(b) : "");
    const MK = SG.lane && SG.lane.marks, ver = `amend:${a.des}`;
    const W = SG.workspace, inOrg = (() => { try { return !!(W && W.isOrg() && W.canMarkup()); } catch (e) { return false; } })();
    const canMark = !!(MK && inOrg && MK.canWrite());
    const html = `<div class="cd-rd am-ws" data-doc-ws data-rd-state="load" aria-busy="true" data-mark-scope>` +
      `<div class="cd-rd-bar am-ws-bar"><p class="cd-rd-meta am-ws-meta"><span${tag(a.src)}>${esc(C.day(a.d))}</span><span class="cd-dot" aria-hidden="true">·</span><span${tag(a.src)}>${esc(a.status)}</span>` +
      `<span class="cd-dot" aria-hidden="true">·</span><a class="cd-rd-bill" href="${esc(C.readRoute(a.key))}"${tag(a.src)}>${esc(C.title(a.key))}</a></p>` +
      `<span class="cd-rd-tools am-ws-acts">${ui.button("Zoom", { kind: "quiet", size: "s", attrs: 'data-rd-zoom aria-pressed="false" disabled' })}` +
      ui.button("Official PDF", { kind: "quiet", size: "s", icon: "doc-out", href: a.pdf, aria: `${name} PDF on arkleg.state.ar.us, opens in a new tab`, attrs: `title="Amendment PDF on arkleg.state.ar.us" target="_blank" rel="noopener"${tag(a.src)}` }) +
      `<span class="am-ws-done" data-am-done>${markupCtl()}</span></span></div>` +
      `<div class="am-ws-body"><div class="am-ws-grid">` +
        `<div class="am-ws-doc"><div class="cd-rd-pages sg-pdf-tl" data-rd-pages><div class="cd-rd-pg cd-rd-pg--wait" aria-hidden="true"></div></div></div>` +
        `<aside class="am-ws-rail" aria-label="Markup and comments">` +
          `<div class="am-ws-rail-h"><h3 class="am-ws-rail-t" data-ui>Markup</h3><span class="am-ws-rail-n" data-am-mk-count hidden></span>` +
          (canMark ? ui.button("Add comment", { kind: "secondary", size: "s", icon: "plus", attrs: 'data-am-mk="doc"' }) : "") + `</div>` +
          `<section class="am-mk" data-am-marks aria-label="Comments on this amendment"></section>` +
        `</aside>` +
      `</div></div></div>`;
    let alive = true, doc = null, io = null, unbindBill = null, offRev = null;
    /* Safari and a tap leave focus where it was; Close hands focus back to whatever had it, so give it to the Read button */
    try { if (from && from.focus) from.focus({ preventScroll: true }); } catch (e) { /* gone */ }
    const rec = ui.sheet(html, { title: name, titleSrc: a.src, label: name, from, dialog: true, onClose: () => {
      alive = false; if (io) io.disconnect(); if (doc) doc.destroy();
      if (unbindBill) { unbindBill(); unbindBill = null; }
      if (offRev) { try { offRev(); } catch (e) { /* gone */ } offRev = null; }
    } });
    const root = rec && rec.panel && rec.panel.querySelector(".cd-rd");
    if (!root) return rec;
    const doneHost = root.querySelector("[data-am-done]");
    const repaintDone = () => { if (doneHost) doneHost.innerHTML = markupCtl(); };
    if (BB && b && typeof BB.bind === "function") {
      unbindBill = BB.bind(rec.panel, b, repaintDone);
      offRev = SG.on("bills:review", repaintDone);
    }
    const marksBox = root.querySelector("[data-am-marks]"), countEl = root.querySelector("[data-am-mk-count]");
    if (marksBox && MK) {
      let composing = false;
      const threads = () => MK.threads(a.key).filter((t) => (t.ver || "latest") === ver);
      const drawMarks = () => {
        const ts = threads();
        if (countEl) { countEl.textContent = String(ts.length); countEl.hidden = !ts.length; }
        const form = !composing ? "" : `<form class="am-mk-new" data-am-mk-new><label class="am-mk-k" for="am-mk-ta" data-ui>Document comment</label>` +
          `<textarea class="mk-ta" id="am-mk-ta" rows="3" maxlength="2000" placeholder="Add a comment" aria-label="Comment on this amendment"></textarea>` +
          `<div class="mk-form-b">${ui.button("Cancel", { kind: "quiet", size: "s", attrs: "data-am-mk-cancel" })}${ui.button("Comment", { kind: "primary", size: "s", type: "submit" })}</div></form>`;
        const list = ts.map((t) => {
          const at = t.a && t.a[0];
          const where = !at || at === "doc" ? `<span class="am-mk-tag" data-ui>Document</span>` : `<span class="am-mk-tag" data-ui>Line ${esc(at)}</span>`;
          return `<li class="am-mk-i"><p class="am-mk-m">${where}` +
            `<span class="am-mk-w" data-src="setting:bill-review">${esc(t.mine ? "You" : (t.by && t.by.name) || "A member")}${t.at ? ` · ${esc(MK.when(t.at))}` : ""}</span>` +
            (t.mine ? `<button type="button" class="mk-ib" data-am-mk-x="${esc(t.id)}" aria-label="Remove comment" title="Remove">${ui.icon("x")}</button>` : "") + `</p>` +
            `<p class="am-mk-b" data-src="setting:bill-review">${esc(t.text || "")}</p></li>`;
        }).join("");
        marksBox.innerHTML = form + (list ? `<ol class="am-mk-l">${list}</ol>` : "") + (!form && !list ? `<p class="am-mk-empty" data-ui>${canMark ? "Add a comment on this amendment." : "No comments yet."}</p>` : "");
        const ta = marksBox.querySelector("#am-mk-ta");
        if (ta) ta.focus({ preventScroll: false });
      };
      drawMarks();
      root.addEventListener("click", (e) => {
        const t = e.target && e.target.closest ? e.target : null;
        if (!t) return;
        if (t.closest('[data-am-mk="doc"]') && canMark) { composing = true; drawMarks(); return; }
        if (t.closest("[data-am-mk-cancel]")) { e.preventDefault(); composing = false; drawMarks(); return; }
        const x = t.closest("[data-am-mk-x]");
        if (x) { MK.remove(x.getAttribute("data-am-mk-x")); drawMarks(); }
      });
      root.addEventListener("submit", (e) => {
        const f = e.target && e.target.closest ? e.target.closest("[data-am-mk-new]") : null;
        if (!f || !composing) return;
        e.preventDefault();
        const text = String(f.querySelector("textarea").value || "").trim();
        if (!text) return;
        MK.add({ kind: "cm", bill: a.key, ver, a: ["doc", 0], b: ["doc", 0], q: "", text });
        composing = false;
        drawMarks();
        ui.toast("Comment added", { icon: "check", from: marksBox });
      });
    }
    const box = root.querySelector("[data-rd-pages]"), zoomBtn = root.querySelector("[data-rd-zoom]");
    const fail = () => {
      if (!alive) return;
      root.setAttribute("data-rd-state", "fail"); root.removeAttribute("aria-busy");
      box.innerHTML = `<div class="cd-rd-fail">${ui.icon("doc", "cd-rd-fail-i")}<p class="cd-rd-fail-t">The amendment did not load here</p>` +
        ui.button("Open the PDF", { kind: "secondary", icon: "doc-out", href: a.pdf, attrs: 'target="_blank" rel="noopener"' }) + `</div>`;
    };
    let pdf = null, crop = null, zoom = 1, pages = [];
    /* the printed text's left and right edges on page 1, with a little paper either side: every page keeps that crop and
       that scale, so the type is one size throughout; a page whose text runs wider scrolls sideways */
    const edges = (tc, w) => {
      let x0 = w, x1 = 0;
      for (const it of tc.items) { if (!it.str || !it.str.trim() || !it.transform) continue; x0 = Math.min(x0, it.transform[4]); x1 = Math.max(x1, it.transform[4] + (it.width || 0)); }
      return x1 > x0 ? [Math.max(0, x0 - 14), Math.min(w, x1 + 14)] : [0, w];
    };
    const scaleOf = () => {
      const cs = getComputedStyle(box), w = Math.max(240, box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 1);
      return Math.min(1.6, w / (crop[1] - crop[0])) * zoom;
    };
    const size = (p) => {
      const s = scaleOf(), [x0, x1] = p.crop || crop;
      p.el.style.setProperty("--scale-factor", String(s));
      p.el.style.width = `${Math.round((x1 - x0) * s)}px`;
      p.el.style.height = `${Math.round(p.h * s)}px`;
      return s;
    };
    /* a page drawn at one zoom must not land after the reader moved to the other: each draw has a turn number */
    const draw = async (p) => {
      if (p.drawn || !alive) return;
      p.drawn = true;
      const turn = (p.turn = (p.turn || 0) + 1), live = () => alive && p.turn === turn;
      try {
        const page = p.page || (p.page = await doc.getPage(p.n));
        const tc = p.tc || (p.tc = await page.getTextContent());
        const [cx0, cx1] = edges(tc, p.w);
        p.crop = [Math.min(crop[0], cx0), Math.max(crop[1], cx1)];
        const s = size(p), vp = page.getViewport({ scale: s });
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const cv = document.createElement("canvas");
        cv.width = Math.floor(vp.width * dpr); cv.height = Math.floor(vp.height * dpr);
        cv.style.width = `${Math.floor(vp.width)}px`; cv.style.height = `${Math.floor(vp.height)}px`;
        cv.setAttribute("aria-hidden", "true");
        await page.render({ canvasContext: cv.getContext("2d"), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
        if (!live()) return;
        const tl = document.createElement("div");
        tl.className = "textLayer";
        await new pdf.TextLayer({ textContentSource: tc, container: tl, viewport: vp }).render();
        if (!live()) return;
        const inner = document.createElement("div");
        inner.className = "cd-rd-pg-in";
        inner.style.cssText = `left:${Math.round(-p.crop[0] * s)}px;width:${Math.floor(vp.width)}px;height:${Math.floor(vp.height)}px`;
        inner.append(cv, tl);
        p.el.replaceChildren(inner);
        p.el.classList.remove("cd-rd-pg--wait");
      } catch (e) {
        if (p.turn !== turn) return;
        p.drawn = false;
        if (p.n === 1) fail();
      }
    };
    const redraw = () => {
      for (const p of pages) { p.drawn = false; p.turn = (p.turn || 0) + 1; p.el.replaceChildren(); p.el.classList.add("cd-rd-pg--wait"); size(p); }
      if (io) { io.disconnect(); pages.forEach((p) => io.observe(p.el)); }
    };
    (async () => {
      try {
        pdf = await loadPdf();
        if (!alive) return;
        doc = await pdf.getDocument({ url: a.pdf, isEvalSupported: false, enableXfa: false }).promise;
        if (!alive) { doc.destroy(); return; }
        const first = await doc.getPage(1), v1 = first.getViewport({ scale: 1 });
        const tc1 = await first.getTextContent();
        crop = edges(tc1, v1.width);
        box.replaceChildren();
        pages = Array.from({ length: doc.numPages }, (_, i) => {
          const el = document.createElement("div");
          el.className = "cd-rd-pg cd-rd-pg--wait";
          el.setAttribute("role", "group");
          el.setAttribute("aria-label", `Page ${i + 1} of ${doc.numPages}`);
          box.appendChild(el);
          return { n: i + 1, el, w: v1.width, h: v1.height, page: i === 0 ? first : null, tc: i === 0 ? tc1 : null };
        });
        pages.forEach(size);
        await draw(pages[0]);
        if (!alive || root.getAttribute("data-rd-state") === "fail") return;
        root.setAttribute("data-rd-state", "ready"); root.removeAttribute("aria-busy");
        if (zoomBtn) zoomBtn.disabled = false;
        if (pages.length > 1 && "IntersectionObserver" in window) {
          io = new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { const p = pages.find((q) => q.el === x.target); if (p) draw(p); } }), { rootMargin: "600px 0px" });
          pages.slice(1).forEach((p) => io.observe(p.el));
        } else pages.slice(1).forEach(draw);
      } catch (e) { fail(); }
    })();
    if (zoomBtn) zoomBtn.addEventListener("click", () => {
      if (!crop) return;
      zoom = zoom === 1 ? 2 : 1;
      zoomBtn.setAttribute("aria-pressed", String(zoom !== 1));
      root.toggleAttribute("data-rd-zoom", zoom !== 1);
      redraw();
      if (!io) pages.forEach(draw);
    });
    return rec;
  };

  /* the Today card: amendments across all bills, today, 7 days and 30 days */
  ui.collegeTodayCard = () => {
    if (!C.ready() || !can("amendments")) return "";
    const all = C.amendments();
    const counts = C.RANGES.slice(0, 3).map((r) => {
      const xs = all.filter((a) => C.inRange(a.d, r.value));
      return { r, n: xs.length, on: xs.filter((a) => C.tracked(a.key)).length, src: ids(xs.slice(0, 40).map((a) => a.src)) };
    });
    const n30 = counts[2];
    const top = all.filter((a) => C.inRange(a.d, "30") && C.tracked(a.key)).slice(0, 3);
    const last = C.latestAmendment();
    const amName = (a) => `${a.chamber} amendment ${a.des.replace(/^[HS]/, "")}`;
    const rows = top.length ? `<div class="cd-tc-rows">${top.map((a) => `<a class="cd-tc-row" href="${esc(C.readRoute(a.key))}"${tag(a.src)}><span class="cd-tc-no">${esc((C.bill(a.key) || {}).id || "")} <span class="cd-tc-am">${esc(amName(a))}</span></span><span class="cd-tc-tt">${esc(C.title(a.key))}</span>` +
      `${ui.collegeRail(a.key, { at: a.d, src: a.src })}</a>`).join("")}</div>` : "";
    const lead = n30.on
      ? `<p class="cd-tc-lead"><span${tag(n30.src)}>${n30.on} on your lists</span><span data-ui> in the last 30 days</span></p>`
      : `<p class="cd-tc-lead"><span data-ui>None on your lists in 30 days</span></p>`;
    /* one sentence, not a scoreboard: "59 amendments filed across all bills in 30 days, none this week" */
    const [c0, c7] = counts;
    const counts3 = `<p class="cd-tc-cnt"><a href="#/bills/amendments?range=${n30.r.value}"${n30.n ? tag(n30.src, c7.src) : " data-ui"}>${n30.n} ${n30.n === 1 ? "amendment" : "amendments"} filed across all bills in 30 days, ${c7.n ? `${c7.n} this week` : "none this week"}${c0.n ? `, ${c0.n} today` : ""}.</a></p>`;
    const body = n30.n
      ? lead + rows + counts3
      : `<p class="cd-tc-none">${last ? `<span data-ui>None in 30 days. The last was filed </span><span${tag(last.src)}>${esc(C.day(last.d))}</span><span data-ui>.</span>` : `<span data-ui>No amendments in the record yet.</span>`}</p>` + counts3;
    return ui.panel({ title: "Amendments", cls: "cd-tc", link: { href: "#/bills/amendments", label: "All" }, body });
  };

  /* the progress matrix: number, sponsor, one line, the date of each stage; o.sort {col, dir}; head buttons sort */
  ui.collegeMatrix = (keys, o = {}) => {
    const s = o.sort || { col: "id", dir: 1 };
    const rows = keys.map((k) => ({ k, b: C.bill(k), st: C.stages(k), sp: C.sponsor(k) })).filter((r) => r.b);
    const num = (r) => [r.b.session, r.b.chamber === "S" ? 1 : 0, r.b.number || 0];
    const cmp = (a, b2) => {
      let va, vb;
      if (s.col === "id") { va = num(a); vb = num(b2); return (va[0] < vb[0] ? -1 : va[0] > vb[0] ? 1 : va[1] - vb[1] || va[2] - vb[2]) * s.dir; }
      if (s.col === "sponsor") { va = (a.sp && a.sp.text) || "~"; vb = (b2.sp && b2.sp.text) || "~"; return va.localeCompare(vb) * s.dir; }
      va = (a.st[s.col] || {}).d || ""; vb = (b2.st[s.col] || {}).d || "";
      if (!va && !vb) return 0;
      if (!va) return 1;
      if (!vb) return -1;
      return (va < vb ? -1 : va > vb ? 1 : 0) * s.dir;
    };
    rows.sort(cmp);
    const th = (col, label, cls = "", short) => {
      const on = s.col === col;
      const lab = short ? `<span class="cd-mx-long">${esc(label)}</span><span class="cd-mx-short" aria-hidden="true">${esc(short)}</span>` : esc(label);
      return `<th scope="col" class="${cls}"${on ? ` aria-sort="${s.dir > 0 ? "ascending" : "descending"}"` : ""}><button type="button" class="cd-mx-sort" data-cd="sort" data-col="${col}" data-ui>${lab}${on ? ui.icon(s.dir > 0 ? "chev" : "arrow-up", "cd-mx-dir") : ""}</button></th>`;
    };
    /* each stage cell is one stretch of a track: filled once the bill reached it, a ring where it stands now,
       the act in the yea tone, a stop mark where it died. The date sits under the stretch; a step not reached
       reads "Not yet" to a screen reader and shows only the empty track. */
    /* each stage cell is one stop of the rail (C.railOf, the same stops every rail draws): filled once the bill reached
       it, a ring where it stands now, the act in the yea tone, a stop mark where it died. The date sits under the stop; a
       step not reached reads "Not yet" to a screen reader and shows only the empty track. */
    /* one date format in every cell (P1-17): month and day; the session line under the bill number carries the year,
       and the full date is the cell's tooltip */
    const dt = (d) => `<span title="${esc(db(() => SG.time.long(`${d}T12:00:00`), C.yr(d)))}">${esc(C.short(d))}</span>`;
    const yrP = dt;
    const cell = (r, x) => {
      const v = x.v, c = x.c, cls = `cd-mx-d cd-mx-st ${C.stopCls(x)}`;
      if (c.key === "act") {
        if (v) return `<td class="${cls}">${TK}<a href="${esc(C.actPdf(r.k) || "#")}" target="_blank" rel="noopener"${tag(v.src)}>${esc(v.text || "Act")}</a><span class="cd-mx-sub"${tag(v.src)}>${yrP(v.d)}</span></td>`;
        if (r.st.end) return `<td class="${cls}">${TK}<span class="cd-mx-endt"${tag(r.st.end.src)}>${esc(r.st.end.text)}</span><span class="cd-mx-sub"${tag(r.st.end.src)}>${yrP(r.st.end.d)}</span></td>`;
        /* the phone hides the stage dates, so the last column names where the bill stands and when */
        const at = r.li >= 0 ? C.COLS[r.li] : null, atv = at ? r.st[at.key] : null;
        return `<td class="${cls}">${TK}<span class="cd-vh" data-ui>Not yet</span>` +
          (atv ? `<span class="cd-mx-ph"${tag(atv.src)}>${esc(at.word)}<span class="cd-mx-sub">${esc(C.short(atv.d))}</span></span>` : "") + `</td>`;
      }
      if (!v) return `<td class="${cls}">${TK}<span class="cd-vh" data-ui>Not yet</span></td>`;
      return `<td class="${cls}">${TK}<span class="cd-mx-dt"${tag(v.src)}>${dt(v.d)}</span>${x.s === "now" ? `<span class="cd-vh" data-ui>, where it stands now</span>` : ""}</td>`;
    };
    const body = rows.map((r) => {
      const ch = o.list && C.changed(o.list, r.k);
      const rail = C.railOf(r.k);
      r.li = rail.li;
      return `<tr${ch ? ' class="cd-mx-ch"' : ""}><th scope="row" class="cd-mx-id"><a href="${esc(C.readRoute(r.k))}"${tag(r.b.src)}>${ch ? `<i class="cd-chg" aria-hidden="true"></i>` : ""}${esc(r.b.id)}</a>` +
        `<span class="cd-mx-sub"${tag(r.b.src)}>${esc(C.sessionShort(r.b.session))}</span>${ch ? `<span class="cd-vh" data-ui>Changed since you last looked</span>` : ""}` +
        /* the phone hides the stage columns: the title and where the bill stands, in words, sit under the number */
        `<span class="cd-mx-ph-t"${tag(r.b.src)}>${esc(C.readableTitle(r.b.title || ""))}</span>` +
        `<span class="cd-mx-ph-r">${ui.collegeRail(r.k) || ""}</span></th>` +
        `<td class="cd-mx-sp">${r.sp ? `<span${tag(r.sp.src)}>${esc(r.sp.text)}</span>` : `<span data-ui>Not in the record</span>`}</td>` +
        `<td class="cd-mx-t"><span${tag(r.b.src)} title="${esc(C.readableTitle(r.b.title || ""))}">${esc(C.readableTitle(r.b.title || ""))}</span></td>` +
        rail.stops.map((x) => cell(r, x)).join("") + `</tr>`;
    }).join("");
    return `<p class="cd-mx-key" data-ui>${C.COLS.filter((c) => c.key !== "act").map((c) => `<span><span class="cd-mx-kn">${esc(c.short)}</span> ${esc(c.word)}</span>`).join(`<span class="cd-dot" aria-hidden="true">·</span>`)}</p>` +
      `<div class="cd-mx-wrap" data-cd-mx><table class="cd-mx"><caption class="cd-vh" data-ui>Progress of each bill, the date of each stage</caption><thead><tr>` +
      th("id", "Bill", "cd-mx-id") + th("sponsor", "Sponsor", "cd-mx-sp") + `<th scope="col" class="cd-mx-t" data-ui>What it does</th>` +
      C.COLS.map((c) => th(c.key, c.label, "cd-mx-d", c.short)).join("") + `</tr></thead><tbody>${body}</tbody></table></div>`;
  };

  /* a watch list as a card: name, Demo, bills, amendments in 30 days, alerts */
  ui.collegeListCard = (l) => {
    const am = C.amendments().filter((a) => l.keys.includes(a.key) && C.inRange(a.d, "30"));
    const ch = l.keys.filter((k) => C.changed(l.id, k)).length;
        const alOn = !C.alertsDefault(l.id);
    /* the list's rail: how many of its bills reached each stage, then how they ended */
    const bar = ui.collegeRailCounts(l);
    /* your own list says what it is for and how many suggestions wait */
    const sug = l.mine ? C.suggest(l.id).length : 0;
    const goal = l.mine && l.goals.length ? `<span class="cd-lc-g" data-src="setting:college">${esc(l.goals[0])}${l.goals.length > 1 ? ` <span class="cd-lc-gn">+${l.goals.length - 1}</span>` : ""}</span>` : "";
    const sugLine = sug ? `<span class="cd-lc-sug" data-src="setting:college">${ui.icon("plus")}<span>${sug} suggested</span></span>` : "";
    return `<a class="cd-lc${l.mine ? " cd-lc--mine" : ""}" href="#/list/${esc(l.id)}"${tag(l.src)}><span class="cd-lc-h"><span class="cd-lc-n">${esc(l.name)}</span>${ui.icon("chev-r", "cd-lc-chev")}</span>` + goal +
      `<span class="cd-lc-meta"><span${tag(l.keys.map(C.ref).slice(0, 30), l.src)}>${l.keys.length} ${l.keys.length === 1 ? "bill" : "bills"}</span>` +
      `<span class="cd-dot" aria-hidden="true">·</span><span${am.length ? tag(am.map((a) => a.src).slice(0, 30)) : " data-ui"}>${am.length} ${am.length === 1 ? "amendment" : "amendments"} in 30 days</span></span>` + bar +
      /* the alert line shows only when it differs from the default (amendments, votes, final action), so six cards never repeat one line */
      ((alOn || ch) ? `<span class="cd-lc-foot">${alOn ? `<span class="cd-lc-al" data-src="setting:college">${ui.icon(C.alerts(l.id).mode === "off" ? "less" : "bell")}<span>${esc(C.alertText(l.id))}</span></span>` : ""}` +
      (ch ? `<span class="cd-lc-ch" data-ui><i class="cd-chg" aria-hidden="true"></i>${ch} changed since you looked</span>` : "") + `</span>` : "") + sugLine + `</a>`;
  };

  /* the sidebar's lists block for every seat (W57A: the firm too; there are no clients). o.mine: only the reader's
     own lists, for a seat the organization's sample lists are not meant for (a legislator, a reporter, one person) */
  ui.collegeSide = (cur, o = {}) => {
    if (!can("watch_lists")) return "";
    const mode = C.sortMode();
    const sorted = C.sortedLists(mode, o.mine ? C.lists().filter((l) => l.mine) : null);
    const rows = sorted.map((l) => `<a class="sg-nav-i sg-nav-i--sub" href="#/list/${esc(l.id)}" data-client="list:${esc(l.id)}"${cur === `list:${l.id}` ? ' aria-current="page"' : ""}${tag(l.src)}>` +
      `<span>${esc(l.name)}</span><span class="sg-nav-n"${tag(l.keys.map(C.ref).slice(0, 20), l.src)} aria-label="${l.keys.length} bills">${l.keys.length}</span></a>`).join("");
    const sortCtl = sorted.length >= 2
      ? `<label class="cd-side-sort"><span class="cd-vh" data-ui>Sort watch lists</span><select class="cd-side-sort-s" data-cd-sort="side" aria-label="Sort watch lists" title="Sort watch lists" data-ui>` +
        C.SORT_MODES.map((m) => `<option value="${esc(m.value)}"${m.value === mode ? " selected" : ""}>${esc(m.short)}</option>`).join("") +
        `</select>${ui.icon("chev", "cd-side-sort-i")}</label>`
      : "";
    /* the Demo mark only while a sample list shows; New watch list closes the block for anyone who can add one */
    return `<div data-mark-scope><h2 class="sg-side-h sg-side-h--flag"><a class="cd-side-h" href="#/lists" data-ui>Watch lists</a>${C.anyDemo(sorted) ? flag() : ""}${sortCtl}</h2><nav class="sg-nav" aria-label="Watch lists">${rows}` +
      (C.canMakeList() ? `<button class="sg-nav-i sg-nav-i--quiet" type="button" data-cd="new-list" aria-haspopup="dialog" data-ui>${ui.icon("plus")}<span>New watch list</span>` +
      `${C.atCap() ? `<b class="sg-nav-lock" data-ui>${ui.icon("lock")}<span>Pro</span></b>` : ""}</button>` : "") + "</nav></div>";
  };

  /* one outside review request: who, what, when, where it stands, the answers */
  ui.collegeSendRow = (s, o = {}) => {
    const st = C.sendState(s), r = s.reviewer || {}, f = s.from || {}, meId = db(() => SG.db.team.me.id, null);
    const ans = s.keys.map((k) => {
      const a = s.answers[k], b = C.bill(k);
      return `<li class="cd-sr-b${a && a.a ? ` cd-rcard cd-rcard--line cd-rcard--${esc(a.a.toLowerCase().replace(/[^a-z]+/g, "-"))}` : ""}"><a class="cd-sr-no" href="${esc(C.readRoute(k))}"${tag(C.ref(k))}>${esc(b ? b.id : k)}</a>` +
        (a && a.a ? `<span class="cd-ans cd-ans--${esc(a.a.toLowerCase().replace(/[^a-z]+/g, "-"))}"${tag(s.src)}>${esc(a.a)}</span>${a.c ? `<span class="cd-sr-c"${tag(s.src)}>${esc(a.c)}</span>` : ""}` : `<span class="cd-sr-wait" data-ui>No answer yet</span>`) + `</li>`;
    }).join("");
    return `<article class="cd-sr" data-mark-scope${tag(s.src)}><header class="cd-sr-h">${ui.initials({ id: r.id, initials: r.initials, src: s.src })}` +
      `<div class="cd-sr-who"><p class="cd-sr-n"><span${tag(s.src)}>${esc(r.name || "")}</span>${flag()}</p><p class="cd-sr-o"${tag(s.src)}>${esc(r.office || "")}</p></div>` +
      `<span class="cd-st cd-st--${st.tone}"${tag(s.src)}>${esc(st.text)}</span></header>` +
      /* one line, three facts: "Owen sent May 1 · due May 8 · opened May 1" */
      `<p class="cd-sr-meta"><span${tag(s.src)}>${esc(meId && f.id === meId ? "You" : String(f.name || "You").split(" ")[0])} sent ${esc(C.short(SG.time.ymd(s.at)))}</span><span class="cd-dot" aria-hidden="true">·</span><span${tag(s.src)}>due ${esc(C.short(SG.time.ymd(s.due)))}</span>` +
      (s.opened ? `<span class="cd-dot" aria-hidden="true">·</span><span${tag(s.src)}>opened ${esc(C.short(SG.time.ymd(s.opened)))}</span>` : "") + `</p>` +
      (s.note && !o.short ? `<p class="cd-sr-note"${tag(s.src)}>${esc(s.note)}</p>` : "") +
      `<ul class="cd-sr-list">${ans}</ul>` +
      `<div class="cd-sr-acts">${ui.button("Open review page", { kind: "quiet", size: "s", icon: "link", href: `#/guest/${encodeURIComponent(s.id)}` })}` +
      ui.button("Copy link", { kind: "quiet", size: "s", icon: "share", attrs: `data-cd="copy-guest" data-send="${esc(s.id)}"` }) + `</div></article>`;
  };

  /* the bill page block: the text it is on, its amendments, its lists, outside reviews and the two sends */
  /* the bill page's stage strip, under the title: where the bill went, one stretch of track per stage with its day,
     the act in the yea tone, a stop mark where it died */
  ui.collegeBillStrip = (b) => {
    if (!C.ready() || !b) return "";
    const key = b.key || (b.session && b.id ? `${b.session}:${b.id}` : null);
    if (!key) return "";
    const r = C.railOf(key), st = r.st;
    const strip = r.li >= 0 || st.end ? `<ol class="cd-bs" aria-label="Where the bill went">${r.stops.map((x) => {
      const v = x.v, c = x.c, cls = `cd-bs-i ${C.stopCls(x)}`;
      if (c.key === "act") {
        if (v) return `<li class="${cls}">${TK}<span class="cd-bs-w"${tag(v.src)}>${esc(v.text || "Act")}</span><span class="cd-bs-d"${tag(v.src)}>${esc(C.short(v.d))}</span></li>`;
        if (st.end) return `<li class="${cls}">${TK}<span class="cd-bs-w"${tag(st.end.src)}>${esc(st.end.text)}</span><span class="cd-bs-d"${tag(st.end.src)}>${esc(C.short(st.end.d))}</span></li>`;
        return `<li class="${cls}">${TK}<span class="cd-bs-w" data-ui>Act</span><span class="cd-bs-d" data-ui>Not yet</span></li>`;
      }
      if (!v) return `<li class="${cls}">${TK}<span class="cd-bs-w" data-ui>${esc(c.word)}</span><span class="cd-bs-d" data-ui>${st.end || st.act ? "No date" : "Not yet"}</span></li>`;
      const now = x.s === "now";
      return `<li class="${cls}"${now ? ' aria-current="step"' : ""}>${TK}<span class="cd-bs-w" data-ui>${esc(c.word)}</span><span class="cd-bs-d"${tag(v.src)}>${esc(C.short(v.d))}</span></li>`;
    }).join("")}</ol>` : "";
    return strip;
  };
  /* reusable Watch lists controls for Bills rows, preview pane, bill page header and text reader */
  ui.collegeRowAddBtn = (k) => {
    if (!C.ready() || !k || !can("watch_lists")) return "";
    const key = C.key(k), b = C.bill(key), ls = C.listsOf(key);
    const label = ls.length ? `${ls.length} ${ls.length === 1 ? "list" : "lists"}` : "List";
    const names = ls.map((l) => l.name).join(", ");
    const bid = b ? b.id : key;
    const aria = ls.length ? `${label}, manage watch lists for ${bid} (on ${names})` : `${label}, add ${bid} to a watch list`;
    return `<button type="button" class="bl-row-add${ls.length ? " bl-row-add--on" : ""}" data-cd="add-list" data-key="${esc(key)}" aria-haspopup="dialog" aria-label="${esc(aria)}" title="${esc(ls.length ? `On: ${names}` : "Add to a list")}"${ls.length ? tag(ls.map((l) => l.src)) : " data-ui"}>` +
      `${ui.icon(ls.length ? "check" : "plus")}<span>${esc(label)}</span></button>`;
  };
  ui.collegeBillHeadBtn = (k, o = {}) => {
    if (!C.ready() || !k || !can("watch_lists")) return "";
    const key = C.key(k), ls = C.listsOf(key);
    const label = ls.length ? `On ${ls.length} ${ls.length === 1 ? "list" : "lists"}` : "Add to a list";
    return ui.button(label, {
      kind: ls.length ? "secondary" : (o.kind || "secondary"),
      size: o.size != null ? o.size : "s",
      icon: ls.length ? "check" : "plus",
      cls: o.cls || "",
      attrs: `data-cd="add-list" data-key="${esc(key)}" aria-haspopup="dialog"`,
    });
  };
  ui.collegeBillListsRow = (k, o = {}) => {
    if (!C.ready() || !k || !can("watch_lists")) return "";
    const key = C.key(k), ls = C.listsOf(key);
    const cls = o.cls ? ` ${o.cls}` : "";
    const heading = C.isOrg() || SG.account ? "Watch lists" : "Lists";
    /* o.prop: a row of the bill page's review inspector: the label, the lists, then Add */
    if (o.prop) {
      return `<span class="bi-k" data-ui>Watch lists</span><span class="bi-v cd-bl cd-bl--prop" data-mark-scope>` +
        (ls.length ? `${chipList(ls)}${C.anyDemo(ls) ? flag({ inline: true }) : ""}` : "") +
        ui.button("Add", { kind: "quiet", size: "s", icon: "plus", cls: "bi-add", aria: "Add to a list", attrs: `data-cd="add-list" data-key="${esc(key)}" aria-haspopup="dialog" title="Add to a list"` }) + `</span>`;
    }
    return `<div class="cd-bl${cls}" data-mark-scope><span class="cd-bl-l" data-ui>${esc(heading)}</span>` +
      (ls.length ? `<span class="cd-chips">${chipList(ls)}${C.anyDemo(ls) ? flag({ inline: true }) : ""}</span>` : `<span class="cd-bl-none" data-ui>Not on a list</span>`) +
      ui.button("Add to a list", { kind: "quiet", size: "s", icon: ls.length ? "list" : "plus", attrs: `data-cd="add-list" data-key="${esc(key)}" aria-haspopup="dialog"` }) + `</div>`;
  };
  /* o.part splits it for the bill page's tabs: "acts" (Send for review and Share with a teammate, the page's primary
     actions), "amend" (the version and its amendments) and "review" (the watch lists and the outside reviews) */
  ui.collegeBillBlock = (b, o = {}) => {
    if (!C.ready() || !b) return "";
    const key = b.key || (b.session && b.id ? `${b.session}:${b.id}` : null);
    if (!key) return "";
    const v = C.version(key);
    const ams = C.amendmentsOf(key);
    const ls = C.listsOf(key);
    const sends = C.sendsFor(key);
    const ref = C.ref(key);
    /* an act's version line only repeats the strip and the facts ("Act 80", "0 amendments"), so an act with no amendments skips it */
    const vline = v && !(/^Act\b/.test(v.label) && !v.n)
      ? `<p class="cd-bv"><span class="cd-bv-l" data-ui>Current version</span><span class="cd-bv-v"${tag(v.src)}>${esc(v.label)}</span><span class="cd-dot" aria-hidden="true">·</span><span${tag(v.src)}>${esc(C.day(v.d))}</span>` +
        `<span class="cd-dot" aria-hidden="true">·</span><span${tag(v.src)}>${v.n} ${v.n === 1 ? "amendment" : "amendments"}${v.n ? `, ${v.adopted} adopted` : ""}</span></p>`
      : "";
    const amList = ams.length ? `<ul class="cd-ba">${ams.slice().reverse().map((a) => `<li class="cd-ba-i"><span class="cd-ba-d"${tag(a.src)}>${esc(a.chamber)} amendment ${esc(a.des.replace(/^[HS]/, ""))}</span>` +
      `<span class="cd-ba-m"><span${tag(a.src)}>${esc(C.day(a.d))} · ${esc(a.status)}</span>${ui.amendTriageSlot(a)}<span class="cd-dot" aria-hidden="true">·</span>${C.hasAmendText(a) ? ui.amendmentReadButton(a) : `<a class="cd-pdf" href="${esc(a.pdf)}" target="_blank" rel="noopener" aria-label="${esc(`${a.des} amendment PDF`)}"${tag(a.src)}>Amendment PDF</a>`}</span>${ui.collegeRail(key, { at: a.d, src: a.src, now: false })}</li>`).join("")}</ul>` : "";
    const lists = ui.collegeBillListsRow(key);
    const live = C.live();
    if (live) C.freshen();
    const head = o.part === "acts" && !o.small;
    const actsIn = `${C.canSend() && can("feedback") && (SG.canWrite() || C.canAsk(key)) ? ui.button("Send for review", { kind: head ? "primary" : "secondary", size: head ? "" : "s", icon: "share", attrs: `data-cd="send" data-keys="${esc(key)}" aria-haspopup="dialog"` }) : ""}` +
      (can("team") ? ui.button("Share with a teammate", { kind: "secondary", size: head ? "" : "s", icon: "team", attrs: `data-cd="share" data-ref="${esc(ref)}" aria-haspopup="dialog"` }) : "");
    const acts = actsIn ? `<div class="cd-bacts${head ? " cd-bacts--head" : ""}">${actsIn}</div>` : "";
    if (o.part === "acts") return acts;
    const rev = !can("feedback") ? "" : sends.length ? `<div class="cd-brev"><h3 class="cd-h3" data-ui>Outside reviews</h3>${sends.map((s) => {
      const a = s.answers[key], st = C.sendState(s), r = s.reviewer || {};
      /* an answer is a card in its answer's tone, with a rule on its leading edge and the reviewer's face, so Concerns is
         the first thing the eye lands on */
      if (a && a.a) {
        const tone = a.a.toLowerCase().replace(/[^a-z]+/g, "-");
        return `<div class="cd-rcard cd-rcard--${esc(tone)}" data-mark-scope>${ui.initials({ id: r.id, initials: r.initials, src: s.src })}` +
          `<div class="cd-rcard-b"><p class="cd-rcard-h"><span class="cd-ans cd-ans--${esc(tone)}"${tag(s.src)}>${esc(a.a)}</span></p>` +
          (a.c ? `<p class="cd-rcard-c"${tag(s.src)}>${esc(a.c)}</p>` : "") +
          `<p class="cd-rcard-w"><span${tag(s.src)}>${esc(r.name || "")}, ${esc(r.office || "")}</span>${flag()}</p></div></div>`;
      }
      return `<p class="cd-brev-i" data-mark-scope><span${tag(s.src)}>${esc(r.name || "")}, ${esc(r.office || "")}</span>${flag()}<span class="cd-dot" aria-hidden="true">·</span><span${tag(s.src)}>${esc(st.text)}</span></p>`;
    }).join("")}<a class="cd-link" href="#/reviews" data-ui>All outside reviews</a></div>` : live ? ui.collegeLiveReviews(key) : "";
    if (o.part === "amend") return vline || amList ? `<section class="bill-sec cd-bill" aria-labelledby="cd-bill-am-h"><div class="bill-sec-h"><h2 class="sg-sec" id="cd-bill-am-h" data-ui>Version and amendments</h2></div>` + vline + amList + `</section>` : "";
    /* "outside": the outside reviews alone, for the bill page's review inspector (its watch lists are a property row there) */
    if (o.part === "outside") return rev ? `<div class="bi-outside">${rev}</div>` : "";
    if (o.part === "review") return !lists && !rev ? "" : `<section class="bill-sec cd-bill" aria-labelledby="cd-bill-h"><div class="bill-sec-h"><h2 class="sg-sec" id="cd-bill-h" data-ui>Watch lists and reviews</h2></div>` + lists + rev + `</section>`;
    if (!vline && !amList && !lists && !acts && !rev) return "";
    return `<section class="bill-sec cd-bill" aria-labelledby="cd-bill-h"><div class="bill-sec-h"><h2 class="sg-sec" id="cd-bill-h" data-ui>${vline || amList ? "Version and amendments" : "Watch lists and reviews"}</h2></div>` +
      vline + amList + lists + acts + rev + `</section>`;
  };

  /* one comment that came back: who, where in the bill (a link to that printed line), when, and their words */
  ui.collegeComment = (r, c) => {
    const src = C.rvCommentSrc(c), k = C.rvKey(r);
    const at = c.anchor === "line" && c.page != null && c.line != null ? `${c.page}-${c.line}` : null;
    const sec = c.anchor === "section" && c.section ? String(c.section) : null;
    const words = at ? `Page ${c.page}, line ${c.line}${c.section ? ` · Section ${c.section}` : ""}` : sec ? `Section ${sec}` : c.where;
    const base = C.bill(k) ? C.route(k) : "";
    const where = base && at
      ? `<a class="cd-rvc-at" href="${esc(`${base}?read=1&line=${at}`)}" data-cd="rv-line" data-key="${esc(k)}" data-at="${esc(at)}"${tag(src)}>${esc(words)}</a>`
      : base && sec ? `<a class="cd-rvc-at" href="${esc(`${base}?read=1&section=${encodeURIComponent(sec)}`)}"${tag(src)}>${esc(words)}</a>`
      : `<span${tag(src)}>${esc(words)}</span>`;
    return `<li class="cd-rvc${c.seen ? "" : " cd-rvc--new"}"><p class="cd-rvc-m"><b${tag(src)}>${esc(c.reviewer_name || c.recipient_email || "A reviewer")}</b>` +
      `<span class="cd-dot" aria-hidden="true">·</span>${where}<span class="cd-dot" aria-hidden="true">·</span><span${tag(src)}>${esc(C.rvWhen(c.created_at))}</span>` +
      (c.seen ? "" : `<span class="cd-rvc-new" data-ui>New</span>`) + `</p>` +
      (c.quote ? `<blockquote class="cd-rvc-q" data-verbatim${tag(src)}>${esc(c.quote)}</blockquote>` : "") +
      /* an answer from the review page leads with its verdict, "Stance: Concerns" (components/feedback.js reads the same) */
      (() => {
        const F = SG.lane && SG.lane.feedback, x = F && F.parse ? F.parse(c.body) : { stance: null, comment: c.body };
        return (x.stance ? `<p class="cd-rvc-b"><b${tag(src)}>${esc(F.stanceLabel(x.stance))}</b></p>` : "") +
          (x.comment ? `<p class="cd-rvc-b"${tag(src)}>${esc(x.comment)}</p>` : "");
      })() + `</li>`;
  };
  /* the bill page, signed in: what came back on this bill from the people it was sent to */
  ui.collegeLiveReviews = (key, o = {}) => {
    if (!can("feedback")) return "";
    if (!o.reviews && RV.state !== "ok") return "";
    const rs = o.reviews || C.liveFor(key);
    if (!rs.length) return "";
    const all = rs.flatMap((r) => (r.comments || []).map((c) => ({ r, c }))).sort((a, b) => String(b.c.created_at).localeCompare(String(a.c.created_at)));
    const people = rs.reduce((n, r) => n + r.recipients.length, 0);
    const head = `<h3 class="cd-h3" data-ui>Reviews</h3>`;
    const body = all.length
      ? `<ul class="cd-rvcs">${all.slice(0, 4).map(({ r, c }) => ui.collegeComment(r, c)).join("")}</ul>` + (all.length > 4 ? `<p class="cd-brev-i" data-ui>and ${all.length - 4} more</p>` : "")
      : `<p class="cd-brev-i"><span${tag(...rs.map(C.rvSrc))}>Links for ${people} ${people === 1 ? "person" : "people"}. No comments yet.</span></p>`;
    return `<div class="cd-brev">${head}${body}<a class="cd-link" href="#/reviews" data-ui>All reviews</a></div>`;
  };

  /* the Team page's desk sections: what teammates shared with you, outside reviews, and (organization, phone) watch lists.
     sec is the Team lane's section frame (SG.lane.team.sec) */
  ui.collegeTeam = (sec) => {
    if (!C.ready() || typeof sec !== "function") return { shared: "", reviews: "", lists: "" };
    if (C.scoped()) C.loadOrgShares();
    const sh = C.sharesToMe().slice(0, 3);
    const shared = sh.length ? sec("Shared with you", `<div class="cd-shs">${sh.map((x) => {
      const f = x.org ? { id: x.from, name: x.fromName, initials: initialsOf(x.fromName), src: x.src } : mate(x.from) || {};
      return `<a class="cd-sh" href="${esc(C.refRoute(x.ref))}"${tag(x.src)}>${ui.initials(f)}<span class="cd-sh-b"><span class="cd-sh-t"><b${tag(f.src)}>${esc(f.name || "")}</b> <span data-ui>shared</span> <b${tag(x.ref)}>${esc(C.refTitle(x.ref))}</b></span>` +
        (x.note ? `<span class="cd-sh-n"${tag(x.src)}>${esc(x.note)}</span>` : "") + `<span class="cd-sh-w"${tag(x.src)}>${esc(SG.time.when(x.at))}</span></span></a>`;
    }).join("")}</div>`, { key: "shared", flag: sh.some((x) => !x.org) ? "demo" : null }) : "";
    const ss = C.sends();
    const reviews = ss.length && can("feedback") ? sec("Outside reviews", `<div class="cd-srs">${ss.slice(0, 2).map((x) => ui.collegeSendRow(x, { short: true })).join("")}</div>`,
      { key: "reviews", flag: "demo", aside: `<a class="pg-sec-link" href="#/reviews" data-ui>All outside reviews</a>` }) : "";
    const lists = C.isOrg() && can("watch_lists") ? sec("Watch lists", `<div class="cd-lcs">${C.lists().map((l) => ui.collegeListCard(l)).join("")}</div>`,
      { key: "lists", cls: "tm-phone-only", flag: "demo", aside: `<a class="pg-sec-link" href="#/lists" data-ui>All</a>` }) : "";
    return { shared, reviews, lists };
  };

  /* ================= sheets ================= */
  const sheet = (html, title, from, o = {}) => ui.sheet(`<div class="cd-sheet" data-mark-scope>${html}</div>`, { title, from, dialog: true, ...o });
  const toast = (t, from) => { if (ui.toast) ui.toast(t, { from }); };

  /* W106F: Leave a note, in the sheets that add a bill to a list; empty adds the bill with no note (C.addListNote) */
  const noteField = () => `<label class="cd-fl cd-add-note"><span class="cd-h3" data-ui>Leave a note <span class="cd-add-note-o">Optional</span></span>` +
    `<textarea class="sg-textarea cd-add-note-in" rows="2" maxlength="${NOTE_MAX}" data-cd-add-note data-ui></textarea></label>`;
  /* Watch lists picker: true A-to-Z order, quick filter for long rosters, toggle on or off with Undo on removal. */
  /* o.team: only the Team lists, to copy one bill from a private list into one (W78D) */
  /* o.track (W106M): the bill page's Tracked button on a bill a watch list keeps tracked. The sheet leads with Just me
     (the reader's own tracking) and lists every watch list it is on, so taking it off a list is one tap here */
  C.openAddToList = (key, from, o = {}) => {
    const k = C.key(key);
    const b = C.bill(k);
    if (!b) return null;
    const bid = b.id;
    const sess = b.session ? C.sessionShort(b.session) : "";
    const fromIsRow = !!(from && from.classList && from.classList.contains("bl-row-add"));
    let q = "";
    const onIt = (l) => l.keys.includes(k) || l.past.includes(k);
    const pool = () => C.alphaLists().filter((l) => (o.team ? l.scope === "team" : C.canEditList(l) || (o.track && onIt(l))));
    const BB = () => { const x = B(); return x && typeof x.get === "function" ? x : null; };
    const meRow = () => {
      const bl = BB(), bb = bl ? db(() => bl.get(k), null) : null;
      if (!o.track || !bb) return "";
      const on = !!db(() => bl.trackedByMe(bb), false), ro = !db(() => bl.canWrite(), true);
      return `<div class="cd-pick cd-pick--me" role="group" aria-label="Your tracking"><button type="button" class="cd-pick-i" data-cd-track-me aria-pressed="${on}"${ro ? ' aria-disabled="true"' : ""} data-src="setting:bill-track">` +
        `<span class="cd-pick-box">${on ? ui.icon("check") : ""}</span><span class="cd-pick-t" data-ui>Just me</span><span class="cd-pick-n" data-ui>${on ? "Tracking" : "Track"}</span></button></div>`;
    };
    const match = (l, query) => {
      if (!query) return true;
      const hay = `${l.name} ${(l.goals || []).join(" ")} ${l.rule_text || ""}`.toLowerCase();
      return query.split(/\s+/).every((w) => hay.includes(w));
    };
    const bodyHtml = () => {
      const all = pool();
      if (!all.length) return `<p class="cd-sh-p" data-ui>No watch lists yet. Make one for this bill: name it and say what it is for.</p>`;
      const query = q.trim().toLowerCase();
      const vis = all.filter((l) => match(l, query));
      if (!vis.length) return `<p class="cd-sh-p" data-ui>No watch lists match "${esc(q.trim())}".</p>`;
      return `${o.track ? `<h3 class="cd-h3 cd-pick-h" data-ui>Watch lists</h3>` : ""}<div class="cd-pick" role="group" aria-label="Watch lists">${vis.map((l) => {
        const on = onIt(l), ro = !o.team && !C.canEditList(l);
        return `<button type="button" class="cd-pick-i" data-cd="list-add" data-list="${esc(l.id)}" data-key="${esc(k)}" aria-pressed="${on}"${ro ? ' aria-disabled="true"' : ""}${tag(l.src)}>` +
          `<span class="cd-pick-box">${on ? ui.icon("check") : ""}</span>` +
          `<span class="cd-pick-t">${esc(l.name)}</span>` +
          `<span class="cd-pick-n" data-ui>${on ? "On list" : "Add"}</span></button>`;
      }).join("")}</div>`;
    };
    const footHtml = () => {
      const all = pool();
      const demo = C.anyDemo(all);
      return `${demo ? `<p class="cd-sh-foot">${flag()}</p>` : ""}` +
        `<div class="cd-sh-bar">` +
        (!o.team && C.canMakeList() ? ui.button("New watch list", { kind: all.length ? "quiet" : "fill", size: "s", icon: "plus", attrs: `data-cd="new-list" data-key="${esc(k)}" aria-haspopup="dialog"` }) : "") +
        (all.length ? ui.button("Done", { kind: "fill", size: "s", attrs: 'data-cd="sheet-close"' }) : "") +
        `</div>`;
    };
    const all0 = pool();
    const filterBox = all0.length >= 6
      ? `<label class="cd-sh-search">${ui.icon("search", "cd-sh-search-i")}<input type="search" class="cd-sh-search-in" data-cd-list-filter placeholder="Filter watch lists" aria-label="Filter watch lists" autocomplete="off"></label>`
      : "";
    const html = `<p class="cd-sh-lede"${tag(C.ref(k))}>${esc(bid)}${sess ? ` (${esc(sess)})` : ""}: ${esc(C.title(k))}</p>` +
      (o.track ? `<div data-cd-pick-me>${meRow()}</div>` : "") +
      (all0.length && !o.track ? noteField() : "") +
      filterBox + `<div class="cd-pick-wrap" data-cd-pick-body>${bodyHtml()}</div>` +
      `<div class="cd-sh-acts cd-sh-acts--foot" data-cd-pick-foot>${footHtml()}</div>`;
    const rec = sheet(html, o.team ? "Copy to Team list" : o.track ? "Tracked" : "Add to a list", from, all0.length >= 6 ? { focus: "[data-cd-list-filter]" } : {});
    addOpen = true;
    const sh = rec && rec.panel && rec.panel.querySelector(".cd-sheet");
    const repaint = (focusId) => {
      if (!sh) return;
      const body = sh.querySelector("[data-cd-pick-body]");
      const foot = sh.querySelector("[data-cd-pick-foot]");
      const keepId = focusId || (body && body.contains(document.activeElement) && document.activeElement.getAttribute("data-list"));
      if (body) body.innerHTML = bodyHtml();
      if (foot) foot.innerHTML = footHtml();
      const meBox = sh.querySelector("[data-cd-pick-me]");
      if (meBox) meBox.innerHTML = meRow();
      if (keepId) {
        const btn = sh.querySelector(`[data-cd="list-add"][data-list="${CSS.escape(keepId)}"]`);
        if (btn) { try { btn.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
      }
    };
    const onInput = (e) => {
      if (e.target && e.target.hasAttribute("data-cd-list-filter")) { q = e.target.value; repaint(); }
    };
    if (sh) sh.addEventListener("input", onInput);
    /* Just me: the reader's own tracking, on or off; a watch list keeps the bill tracked either way */
    const onMe = (e) => {
      const t = e.target && e.target.closest ? e.target.closest("[data-cd-track-me]") : null;
      if (!t || t.getAttribute("aria-disabled") === "true") return;
      e.preventDefault();
      const bl = BB(), bb = bl ? db(() => bl.get(k), null) : null;
      if (!bb) return;
      bl.setTracked(bb, !bl.trackedByMe(bb));
      repaint();
      const again = sh.querySelector("[data-cd-track-me]");
      if (again) { try { again.focus({ preventScroll: true }); } catch (x) { /* gone */ } }
    };
    if (sh && o.track) sh.addEventListener("click", onMe);
    const offs = o.track ? [SG.on("follows", () => repaint()), SG.on("bills:review", () => repaint())] : [];
    const off = SG.on("college", () => repaint());
    const prev = rec.onClose;
    rec.onClose = () => {
      const restore = from && (document.activeElement === from || !document.activeElement || document.activeElement === document.body);
      off();
      offs.forEach((f) => { try { f(); } catch (x) { /* gone */ } });
      if (sh) { sh.removeEventListener("input", onInput); sh.removeEventListener("click", onMe); }
      addOpen = false;
      if (prev) prev();
      if (landed && landed.key === k) { landed.at = Date.now(); SG.emit("college", { what: "landed", key: landed.key }); }
      else SG.emit("college", { what: "lists", key: k });
      if (restore && (!from.isConnected || document.activeElement === document.body)) {
        const sel = `${fromIsRow ? ".bl-row-add" : ""}[data-cd="add-list"][data-key="${CSS.escape(k)}"]`;
        const fresh = document.querySelector(`#view ${sel}`) || document.querySelector(`#view [data-cd="add-list"][data-key="${CSS.escape(k)}"]`);
        if (fresh) { try { fresh.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
      }
    };
    return rec;
  };

  /* Add bills from a watch list page: search all visible bills, filter by session, add without leaving the list.
     Add-only: bills already on the list show On list (disabled) so nothing can be removed by accident while adding. */
  C.openAddBills = (id, from) => {
    const l0 = C.list(id);
    if (!l0) return null;
    const catalog = (() => {
      const by = new Map();
      /* less a session Past sessions hides (core/sg.js) */
      const put = (b) => { if (b && b.key && visible(b.key) && !SG.hidesSession(b.session) && !by.has(b.key)) by.set(b.key, b); };
      const BB = B();
      (BB ? db(() => BB.all(), []) : []).forEach(put);
      (D().extra || []).forEach(put);
      return [...by.values()].sort((a, b2) =>
        String(b2.session || "").localeCompare(String(a.session || "")) ||
        String(b2.filed || "").localeCompare(String(a.filed || "")) ||
        (a.chamber === b2.chamber ? 0 : a.chamber === "H" ? -1 : 1) ||
        (a.number || 0) - (b2.number || 0)
      );
    })();
    const sessions = [...new Set(catalog.map((b) => b.session).filter(Boolean))].sort().reverse();
    let q = "", sess = "all", limit = 30;
    const matchBill = (b, words) => {
      if (!words.length) return true;
      const sp = C.sponsor(b.key);
      const hay = `${b.id} ${b.id.replace(/^([A-Z]+)/, "$1 ")} ${C.title(b.key)} ${sp ? sp.text : ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    };
    const bodyHtml = () => {
      const cur = C.list(id);
      if (!cur) return `<p class="cd-sh-p" data-ui>This list was deleted.</p>`;
      const have = new Set(cur.keys.concat(cur.past));
      const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const hits = catalog.filter((b) => (sess === "all" || b.session === sess) && matchBill(b, words));
      if (!hits.length) return `<p class="cd-sh-p" data-ui>No bills match. Try a bill number, title word or sponsor.</p>`;
      const show = hits.slice(0, limit);
      return `<div class="cd-pick cd-ab-list" role="group" aria-label="Bills">${show.map((b) => {
        const sp = C.sponsor(b.key);
        const on = have.has(b.key);
        const meta = [C.sessionShort(b.session), sp ? sp.text : ""].filter(Boolean).join(" · ");
        return `<div class="cd-ab-row${on ? " cd-ab-row--on" : ""}"${tag(b.src)}>` +
          `<div class="cd-ab-info"><span class="cd-ab-top"><b class="cd-ab-no">${esc(b.id)}</b><span class="cd-ab-meta">${esc(meta)}</span></span>` +
          `<span class="cd-ab-title">${esc(C.title(b.key))}</span></div>` +
          (on
            ? `<span class="cd-ab-on" data-ui>${ui.icon("check")}<span>On list</span></span>`
            : ui.button("Add", { kind: "secondary", size: "s", icon: "plus", attrs: `data-cd="list-add" data-list="${esc(id)}" data-key="${esc(b.key)}" aria-label="Add ${esc(b.id)} to ${esc(cur.name)}"` })) +
          `</div>`;
      }).join("")}</div>` +
      (hits.length > show.length ? `<button type="button" class="cdl-showall" data-cd-ab-more="1" data-ui>Show ${Math.min(30, hits.length - show.length)} more (${hits.length} total)</button>` : "");
    };
    const sessHtml = () => sessions.length > 1
      ? `<div class="cd-ab-sess" role="group" aria-label="Session">` +
        [{ v: "all", l: "All sessions" }, ...sessions.map((s) => ({ v: s, l: C.sessionShort(s) }))].map((x) =>
          `<button type="button" class="cdl-chip" data-cd-ab-sess="${esc(x.v)}" aria-pressed="${sess === x.v}" data-ui>${esc(x.l)}</button>`
        ).join("") + `</div>`
      : "";
    const footHtml = () => `<div class="cd-sh-bar"><span></span>${ui.button("Done", { kind: "fill", size: "s", attrs: 'data-cd="sheet-close"' })}</div>`;
    const html = `<p class="cd-sh-lede"${tag(l0.src)}>${esc(l0.name)}</p>` +
      `<label class="cd-sh-search">${ui.icon("search", "cd-sh-search-i")}<input type="search" class="cd-sh-search-in" data-cd-bill-filter placeholder="Search by bill number, title or sponsor" aria-label="Search bills to add" autocomplete="off"></label>` +
      `<div data-cd-ab-sess-wrap>${sessHtml()}</div>` + noteField() +
      `<div class="cd-pick-wrap" data-cd-ab-body>${bodyHtml()}</div>` +
      `<div class="cd-sh-acts cd-sh-acts--foot" data-cd-ab-foot>${footHtml()}</div>`;
    const rec = sheet(html, "Add bills", from, { focus: "[data-cd-bill-filter]" });
    addOpen = true;
    const sh = rec && rec.panel && rec.panel.querySelector(".cd-sheet");
    const repaint = (focusKey) => {
      if (!sh) return;
      const sb = sh.querySelector("[data-cd-ab-sess-wrap]");
      const bd = sh.querySelector("[data-cd-ab-body]");
      const ft = sh.querySelector("[data-cd-ab-foot]");
      if (sb) sb.innerHTML = sessHtml();
      if (bd) bd.innerHTML = bodyHtml();
      if (ft) ft.innerHTML = footHtml();
      if (focusKey) {
        const btn = sh.querySelector(`[data-cd="list-add"][data-key="${CSS.escape(focusKey)}"]`);
        if (btn) { try { btn.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
      }
    };
    const onInput = (e) => {
      if (e.target && e.target.hasAttribute("data-cd-bill-filter")) { q = e.target.value; limit = 30; repaint(); }
    };
    const onClick = (e) => {
      const sBtn = e.target && e.target.closest ? e.target.closest("[data-cd-ab-sess]") : null;
      if (sBtn && sh && sh.contains(sBtn)) { e.preventDefault(); sess = sBtn.getAttribute("data-cd-ab-sess"); limit = 30; repaint(); return; }
      const moreBtn = e.target && e.target.closest ? e.target.closest("[data-cd-ab-more]") : null;
      if (moreBtn && sh && sh.contains(moreBtn)) { e.preventDefault(); limit += 30; repaint(); return; }
    };
    if (sh) { sh.addEventListener("input", onInput); sh.addEventListener("click", onClick); }
    const off = SG.on("college", () => repaint());
    const prev = rec.onClose;
    rec.onClose = () => {
      off();
      if (sh) { sh.removeEventListener("input", onInput); sh.removeEventListener("click", onClick); }
      addOpen = false;
      if (prev) prev();
      SG.emit("college", { what: "lists", id });
    };
    return rec;
  };

  /* Alerts for one list: every update, chosen stages, or off; optionally only bills that name a campus */
  C.openAlerts = (id, from) => {
    const l = C.list(id);
    if (!l) return null;
    const paint = () => {
      const a = C.alerts(id);
      const hits = C.campusHits(id, a.campuses);
      /* amendments on: who hears about them, and how (components/amend-alerts.js). W106F: the line counts the people the
         routing sheet lists (AA.people: you, the organization's members, the people added), with you said once as You */
      const AA = SG.lane.amendAlerts;
      const amOn = a.mode === "all" || (a.mode === "stages" && a.stages.includes("amend"));
      const route = AA && amOn ? `<h3 class="cd-h3" data-ui>Who gets amendment alerts</h3><p class="cd-al-hit" data-cd-al-route data-src="setting:college">${esc(AA.routeLine(id))}</p>` +
        ui.button("Who gets alerts", { kind: "secondary", size: "s", icon: "team", attrs: `data-aa-route="${esc(id)}" aria-haspopup="dialog"` }) : "";
      const stages = a.mode === "stages" ? `<div class="cd-al-st" role="group" aria-label="Stages">${C.ALERT_STAGES.map((s) => {
        const on = a.stages.includes(s.value);
        return `<button type="button" class="cd-pick-i" data-cd="al-stage" data-list="${esc(id)}" data-val="${s.value}" aria-pressed="${on}" data-ui><span class="cd-pick-box">${on ? ui.icon("check") : ""}</span><span class="cd-pick-t">${esc(s.label)}</span></button>`;
      }).join("")}</div>` : "";
      /* campus names belong to the sample university system; your own list has none */
      const camp = a.mode === "off" || l.mine || !C.campuses().length ? "" : `<h3 class="cd-h3" data-ui>Only bills that name a campus</h3>` +
        `<div class="cd-camp" role="group" aria-label="Campus names">${C.campuses().map((n) => ui.chip(n, { on: a.campuses.includes(n), attrs: `role="button" tabindex="0" data-cd="al-camp" data-list="${esc(id)}" data-val="${esc(n)}" aria-pressed="${a.campuses.includes(n)}"`, src: null })).join("")}</div>` +
        (a.campuses.length ? `<p class="cd-al-hit"${tag(hits.map(C.ref).slice(0, 30), l.src)}>${hits.length} of ${l.keys.length} bills on this list name ${a.campuses.length === 1 ? esc(a.campuses[0]) : "one of these"}.</p>` : "");
      /* your own list: the keywords new filings are matched against (SG-87), saved when the field is left */
      const kw = l.mine ? `<label class="cd-fl cd-al-kw"><span class="cd-h3" data-ui>Keywords${l.keywordJurisdiction ? " · " + esc(l.keywordJurisdiction) : ""}</span>` +
        `<input class="sg-input" type="text" data-cd-keywords data-list="${esc(id)}" value="${esc((C.list(id) || l).keywords.join(", "))}" placeholder="broadband, rural hospitals" maxlength="1200" autocomplete="off" spellcheck="false" data-src="setting:college"></label>` : "";
      return `<p class="cd-sh-lede"${tag(l.src)}>${esc(l.name)}</p>` +
        ui.seg([{ value: "all", label: "Every update" }, { value: "stages", label: "Some stages" }, { value: "off", label: "Off" }], a.mode, { name: "cd-al-mode", aria: "Alert level", wide: true, attrs: `data-cd="al-mode" data-list="${esc(id)}"` }) +
        stages + kw + camp + route + (l.mine ? "" : `<p class="cd-sh-foot">${flag()}</p>`);
    };
    const rec = sheet(paint(), "Alerts", from);
    /* keywords save when the field is left or Enter is pressed; a repaint keeps what is typed */
    const saveKw = (el) => { if (el && el.matches && el.matches("[data-cd-keywords]")) C.setKeywords(el.getAttribute("data-list"), el.value); };
    const onKwChange = (e) => saveKw(e.target);
    const onKwKey = (e) => { if (e.key === "Enter" && e.target && e.target.matches && e.target.matches("[data-cd-keywords]")) { e.preventDefault(); saveKw(e.target); } };
    if (rec && rec.panel) { rec.panel.addEventListener("change", onKwChange); rec.panel.addEventListener("keydown", onKwKey); }
    const repaint = () => {
      const body = rec && rec.panel && rec.panel.querySelector(".cd-sheet");
      if (!body) return;
      const kw = body.querySelector("[data-cd-keywords]");
      if (kw) saveKw(kw);
      body.innerHTML = paint();
    };
    /* the who-hears line follows the routing and the organization's members, which answer after the sheet opens */
    const offs = [SG.on("college", (p) => { if (p && p.what === "alerts") repaint(); }),
      SG.on("amend-alerts", (p) => { if (p && p.what === "routing") repaint(); }),
      SG.on("workspace", (p) => { if (p && p.what === "members") repaint(); })];
    if (C.scoped() && SG.workspace && SG.workspace.loadMembers) Promise.resolve(SG.workspace.loadMembers()).catch(() => null);
    const off = () => offs.forEach((o) => { try { o(); } catch (x) { /* gone */ } });
    const prev = rec.onClose; rec.onClose = () => { const kw = rec.panel && rec.panel.querySelector("[data-cd-keywords]"); if (kw) saveKw(kw); off(); if (prev) prev(); };
    return rec;
  };

  /* ---------- Send for review and Share with a teammate: the one Share dialog (SG.share.open) ----------
     The sample account sends to the fictional Demo reviewers and teammates (their addresses are example.org and
     example.com placeholders, so the dialog can show them as people); nothing leaves the browser. Signed in, a send
     posts one bill to the review service, which makes each person their own review.html link. */
  const fWd = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  const demoEmail = (name, host) => `${String(name || "reviewer").toLowerCase().normalize("NFD").replace(/[^a-z\s-]/g, "").trim().split(/[\s-]+/).filter(Boolean).join(".") || "reviewer"}@${host}`;
  C.reviewerEmail = (r) => (r && r.email) || demoEmail(r && r.name, "example.org");
  C.mateEmail = (m) => (m && m.email) || demoEmail(m && m.name, "example.com");
  /* Answer by: the first Friday at least two days out, at 5 PM, as "YYYY-MM-DDTHH:MM" */
  C.defaultDue = () => {
    const now = SG.clock.now(), dowOf = (ms) => new Date(SG.time.ymd(ms) + "T12:00:00Z").getUTCDay();
    let f = 2; while (dowOf(now + f * 864e5) !== 5) f++;
    return `${SG.time.ymd(now + f * 864e5)}T17:00`;
  };
  const isoOf = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : "");
  /* the sample account's Demo mark, at the top of a Share dialog it opens */
  C.shareFlag = (share) => {
    const root = share && share.el && share.el.querySelector(".share");
    if (!root || root.querySelector(".cd-share-flag")) return;
    root.insertAdjacentHTML("afterbegin", `<p class="cd-share-flag">${flag()}</p>`);
  };
  /* who a send went to, for the toast: one person by name, else a count */
  C.sentTo = (p) => { const xs = (p && p.people) || []; return xs.length === 1 ? xs[0].name || xs[0].email : `${xs.length} people`; };
  /* after a share opens: click group chips, fill the note, focus a control */
  C.sharePrefill = (share, o = {}) => {
    const el = share && share.el;
    if (!el) return;
    (o.groups || []).forEach((g) => { const b = el.querySelector(`[data-share-group="${CSS.escape(g)}"]`); if (b) b.click(); });
    const n = el.querySelector("[data-share-f=\"note\"]");
    if (n && o.note) n.value = o.note;
    if (o.focus !== false) { const f = el.querySelector(o.focus || "[data-share-f=\"people\"]"); if (f) { try { f.focus({ preventScroll: true }); } catch (e) { /* gone */ } } }
  };
  const billsTitle = (ks, verb) => (ks.length === 1 ? `${verb} ${(C.bill(ks[0]) || {}).id || ks[0]}` : `${verb} ${ks.length} bills`);
  const sendRow = (s) => {
    const r = s.reviewer || {};
    const status = s.revoked ? "revoked" : s.n ? "answered" : s.opened ? "opened" : "sent";
    return { id: s.id, name: r.name || s.name || s.to, email: r.id ? C.reviewerEmail(r) : s.to, org: r.office || "", status,
      at: isoOf(s.revoked || s.answered || s.opened || s.at), sentAt: isoOf(s.at), due: isoOf(s.due) };
  };
  /* Send for review on the sample account: one send per person, each with these bills */
  C.openSend = (keys, from, listId) => {
    if (SG.sectionDelivery?.()) return;
    const ks = keys.filter((k) => C.bill(k));
    if (!ks.length) { toast("Pick a bill to send first.", from); return null; }
    const byEmail = new Map(C.reviewers().map((r) => [C.reviewerEmail(r), r]));
    const rows = () => C.sends().filter((s) => s.keys.some((k) => ks.includes(k))).map(sendRow);
    const share = SG.share.open({
      kind: "review", title: billsTitle(ks, "Send"), from,
      suggest: () => [{ id: "reviewers", label: "Outside reviewers", people: C.reviewers().map((r) => ({ email: C.reviewerEmail(r), name: r.name, org: r.office || "" })) }],
      access: [{ value: "answer", label: "Can answer" }],
      options: { due: C.defaultDue() },
      recipients: rows,
      toast: (p) => `Sent to ${C.sentTo(p)}`,
      onSend: (p) => { p.people.forEach((x, i) => { const r = byEmail.get(x.email); C.newSend({ to: r ? r.id : x.email, name: r ? "" : x.name, note: p.note, due: p.due, keys: ks, n: i }); }); },
      onRevoke: (row) => C.revokeSend(row.id),
      hideCopyLink: true,
      copyLink: (row) => (row ? C.guestUrl(row.id) : ""),
    });
    C.shareFlag(share);
    if (share && share.el) share.el.setAttribute("data-cd-send", listId || "");
    return share;
  };
  /* Send for review, signed in: one bill to any email addresses. From a list, a Bill field picks which one */
  const liveRows = (key) => C.liveFor(key).flatMap((r) => (r.recipients || []).map((x) => {
    const said = (r.comments || []).some((c) => c.recipient_email && x.email && c.recipient_email.toLowerCase() === x.email.toLowerCase());
    return { id: `${r.id}:${x.id}`, review: r.id, recipient: x.id, link: x.link, name: x.name || "", email: x.email, org: "",
      status: x.status && x.status !== "open" ? "revoked" : said ? "answered" : x.opened_at ? "opened" : "sent",
      at: x.opened_at || r.created_at, sentAt: r.created_at };
  }));
  C.openLiveSend = (keys, from) => {
    const ks = keys.filter((k) => C.bill(k));
    if (!ks.length) { toast("Pick a bill to send first.", from); return null; }
    let key = ks[0];
    /* the dialog shows a thrown message by Send and stays open */
    const fail = (msg) => { throw new Error(msg); };
    /* the service says whether it emailed the links; when it did not, each row's menu copies that person's link */
    let emailed = true;
    const share = SG.share.open({
      kind: "review", title: ks.length === 1 ? billsTitle(ks, "Send") : "Send for review", from,
      toast: (p) => (emailed ? `Sent to ${C.sentTo(p)}` : `Links ready for ${C.sentTo(p)}`),
      access: [{ value: "answer", label: "Can answer" }],
      options: { due: C.defaultDue(), sections: true },
      recipients: () => liveRows(key),
      onSend: async (p) => {
        if (p.people.length > 20) fail("Send to 20 people or fewer at a time.");
        const secs = C.parseSections((p.sections || []).join(", "));
        if (secs.bad.length) fail(`Write section numbers like 3, 5. Check: ${secs.bad.slice(0, 3).join(", ")}`);
        const r = await C.liveSend(key, p.people.map((x) => x.email), p.note, { sections: secs.ok, due: String(p.due || "").slice(0, 10) });
        if (!r.ok || !r.body) fail(C.sendError(r));
        emailed = !!r.body.email_sent;
      },
      onRevoke: (row) => C.closeLink(row.review, row.recipient),
      /* each reviewer has their own link (the row menu copies it); the footer opens the page they will see */
      hideCopyLink: true,
      copyLink: (row) => (row ? row.link : ""),
      preview: () => {
        const F = SG.lane && SG.lane.feedback, q = (sel) => share && share.el && share.el.querySelector(sel);
        if (!F || !F.openPreview) return;
        const d = q('[data-share-o="due-d"]'), n = q('[data-share-f="note"]'), sx = q('[data-share-o="sections-t"]');
        const secs = C.parseSections(sx ? sx.value : "").ok;
        F.openPreview(key, { due: d && d.value ? d.value : "", note: n ? n.value : "", focus: secs.length ? { sections: secs } : null });
      },
    });
    if (share && share.el && ks.length > 1) {
      const view = share.el.querySelector("[data-share-view=\"send\"]");
      const opts = ks.slice(0, 40).map((k) => `<option value="${esc(k)}"${tag(C.ref(k))}>${esc(`${(C.bill(k) || {}).id || k}: ${C.title(k)}`)}</option>`).join("");
      if (view) view.insertAdjacentHTML("afterbegin", `<div class="cd-share-bill"><label class="sg-form-l" for="cd-share-bill">Bill</label><select class="sg-input share-select" id="cd-share-bill" data-cd-share-bill>${opts}</select></div>`);
      const sel = share.el.querySelector("[data-cd-share-bill]");
      if (sel) sel.addEventListener("change", () => { key = sel.value; share.refresh(); });
    }
    return share;
  };
  /* revoke one person's review link (the row menu's Revoke, and Revoke link on #/reviews); it cannot be undone */
  C.closeLink = (id, rid, from) => PF().del(`/me/reviews/${encodeURIComponent(id)}${rid ? `?recipient_id=${encodeURIComponent(rid)}` : ""}`).then((r) => {
    if (r.error === "feature_not_entitled") return r;
    if (!r.ok) { toast(r.code === "offline" ? "No connection. Try again." : "That link was not revoked. Try again.", from); return r; }
    if (r.body) { register(r.body); RV.items = RV.items.map((x) => (x.id === id ? r.body : x)); }
    SG.emit("college", { what: "reviews" });
    toast("Link revoked", from);
    return r;
  });

  /* Share with a teammate: a bill or a moment.
     W98C (issue 92): in an organization the share is real. POST /org/shares emails each teammate and records the share
     for the whole organization; the toast says what the mail service did, never more. Nobody starts picked there, since
     Send now reaches inboxes. The sample account keeps its device-only shares, with the Teammates group picked. */
  const initialsOf = (n) => String(n || "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
  const orgMates = () => db(() => (SG.workspace.members() || []).filter((m) => m && m.user_id && m.email && m.user_id !== myUid())
    .map((m) => ({ uid: String(m.user_id), name: clean(m.name, 80) || String(m.email), email: String(m.email).trim().toLowerCase(), role: clean(m.role, 20).replace(/^org:/, "") })), []);
  C.orgMates = orgMates;
  const SHARE_MAIL = { sent: "emailed", dry_run: "unsent", held: "held" };
  const openOrgShare = (ref0, from) => {
    const ref = shareRef(ref0), ms = orgMates(), title = C.refTitle(ref0);
    const byEmail = new Map(ms.map((m) => [m.email, m]));
    const team = ms.map((m) => ({ email: m.email, name: m.name, org: m.role ? m.role[0].toUpperCase() + m.role.slice(1) : "" }));
    const meId = `u:${myUid()}`;
    const rows = () => C.orgShares().filter((x) => x.ref === ref).map((x) => ({ id: x.id, name: x.name || (byEmail.get(x.email) || {}).name || x.email, email: x.email,
      org: x.from === meId ? x.email : `From ${x.fromName}`, status: SHARE_MAIL[x.mail] || "unsent", at: isoOf(x.at), sentAt: isoOf(x.at), noLink: true }));
    let said = "";
    const share = SG.share.open({
      kind: "bill", title: `Share ${title}`, from,
      suggest: () => (team.length ? [{ id: "team", label: "Teammates", people: team }] : []),
      directory: () => team,
      people: [],
      submitLabel: "Share and email",
      toast: () => said,
      recipients: rows,
      onSend: async (p) => {
        const b = /^bill:/.test(ref) ? C.bill(ref) : null;
        const r = await SG.platform.post("/org/shares", { ref, bill_title: b ? C.title(b.key) : title,
          recipients: p.people.map((x) => { const m = byEmail.get(String(x.email).toLowerCase()); return { email: x.email, name: x.name || (m ? m.name : "") || null, user_id: m ? m.uid : null }; }),
          note: p.note || null });
        if (r.error === "feature_not_entitled") return { error: "Sharing by email is not part of this plan." };
        if (!r.ok) return { error: C.mailError(r, "Could not share. Try again.") };
        const body = r.body || {}, out = C.mailOutcome(body), kept = Array.isArray(body.shares) ? body.shares : [];
        /* nothing recorded and nothing mailed: not a share */
        if (!kept.length && !out.sent) return { error: out.not.length ? `Not shared with ${C.mailNot(out)}.` : "Could not share. Try again." };
        orgShKeep(kept);
        const who = C.sentTo(p);
        said = out.sent === p.people.length ? `Emailed ${who}`
          : out.sent ? `Emailed ${out.sent} of ${p.people.length}. Not emailed: ${C.mailNot(out)}`
            : out.test ? `Shared in StateGov with ${who}. Email is in test mode, so none was sent`
              : `Shared in StateGov with ${who}. Email not sent: ${C.mailNot(out) || "on hold"}`;
      },
      copyLink: () => (/^bill:/.test(ref) ? new URL(C.readRoute(ref.slice(5)), location.href).href : location.href),
    });
    /* the organization's own history of this item, from every teammate and device */
    C.loadOrgShares({ ref }).then(() => {
      if (!share || !share.el || !share.el.isConnected) return;
      const typed = share.el.querySelector("[data-share-f=people]");
      if (rows().length && !share.people().length && !(typed && typed.value) && !share.el.querySelector("[data-share-view=shared]:not([hidden])")) share.view("shared");
      else share.refresh();
    });
    return share;
  };
  C.openShare = (ref, from) => {
    if (C.scoped() && SG.platform && SG.platform.signedIn()) {
      /* the members answer once per visit: a first open waits for them, so the Teammates group is whole */
      if (orgMates().length) return openOrgShare(ref, from);
      const W = SG.workspace;
      Promise.resolve(W && W.loadMembers ? W.loadMembers() : null).catch(() => null).then(() => openOrgShare(ref, from));
      return null;
    }
    const ms = C.mates();
    const byEmail = new Map(ms.map((m) => [C.mateEmail(m), m]));
    const meId = db(() => SG.db.team.me.id, null);
    const rows = () => C.shares().filter((s) => s.ref === ref && s.from === meId).map((s) => {
      const m = mate(s.to);
      return { id: s.id || `${s.to}:${s.at}`, name: m ? m.name : s.name || s.to, email: m ? C.mateEmail(m) : s.to, org: m ? m.role || m.campus || "" : "", src: m ? ids(m.src) : [], status: "sent", at: isoOf(s.at), sentAt: isoOf(s.at) };
    });
    const team = ms.map((m) => ({ email: C.mateEmail(m), name: m.name, org: m.role || m.campus || "", src: ids(m.src) }));
    const share = SG.share.open({
      kind: "bill", title: `Share ${C.refTitle(ref)}`, from,
      suggest: () => (ms.length ? [{ id: "team", label: "Teammates", people: team }] : []),
      people: rows().length ? [] : team,
      toast: (p) => `Shared with ${C.sentTo(p)}`,
      access: [{ value: "view", label: "Can view" }],
      recipients: rows,
      onSend: (p) => { p.people.forEach((x) => { const m = byEmail.get(x.email); C.newShare({ to: m ? m.id : x.email, name: m ? "" : x.name, ref, note: p.note }); }); },
      copyLink: () => (/^bill:/.test(ref) ? new URL(C.readRoute(ref.slice(5)), location.href).href : location.href),
    });
    C.shareFlag(share);
    return share;
  };

  C.openExport = (id, from, keys) => {
    const l = C.list(id), n = keys ? keys.length : l ? l.keys.length : 0;
    const html = `<p class="cd-sh-lede"${tag(l && l.src)}>${esc(l ? l.name : "Bills")}, ${n} ${n === 1 ? "bill" : "bills"}</p>` +
      (l && l.mine ? "" : `<p class="cd-sh-foot">${flag()}</p>`) +
      `<div class="cd-sh-acts cd-sh-acts--two">${ui.button("PDF", { kind: "primary", icon: "doc", attrs: `data-cd="export-go" data-kind="pdf" data-list="${esc(id || "")}"${keys ? ` data-keys="${esc(keys.join(","))}"` : ""}` })}` +
      ui.button("Word", { kind: "secondary", icon: "doc", attrs: `data-cd="export-go" data-kind="docx" data-list="${esc(id || "")}"${keys ? ` data-keys="${esc(keys.join(","))}"` : ""}` }) + `</div>`;
    return sheet(html, "Export", from);
  };

  /* New watch list, and Edit for one of yours: a name and what it is for, one goal per line */
  const GOAL_HINT = "One goal per line, in your own words. For example:\nWater and wastewater rules for rural utilities\nChanges to the income tax\nHB1001 and anything like it";
  const listForm = (l) => `<label class="cd-fl"><span class="cd-h3" data-ui>Name</span><input class="sg-input" type="text" data-cd-name maxlength="80" autocomplete="off" value="${esc(l ? l.name : "")}" placeholder="An issue, a coalition or a session"></label>` +
    `<label class="cd-fl"><span class="cd-h3" data-ui>What it is for</span><textarea class="sg-textarea" data-cd-goals rows="4" placeholder="${esc(GOAL_HINT)}">${esc(l ? l.goals.join("\n") : "")}</textarea></label>`;
  /* W78D: Team | Private, where a new list is kept in an organization. A viewer's lists are Private: Team shows, locked */
  C.scopePicker = () => (!C.scoped() ? "" : `<div class="cd-fl cd-scope"><span class="cd-h3" data-ui>Who sees it</span>` +
    ui.seg([{ value: "team", label: "Team", attrs: SG.canWrite() ? "" : 'disabled title="Viewers make Private lists"' }, { value: "private", label: "Private" }],
      SG.canWrite() ? "team" : "private", { name: "cd-scope", aria: "Who sees it", attrs: 'data-cd="scope-pick"' }) + `</div>`);
  C.pickedScope = (el) => { const s = el && el.closest("form, .cd-sheet"); const b = s && s.querySelector('[data-seg="cd-scope"] [aria-pressed="true"]'); return b ? b.getAttribute("data-val") : null; };
  C.openNewList = (from, key) => {
    const b = key ? C.bill(key) : null;
    const html = (b ? `<p class="cd-sh-lede"${tag(C.ref(key))}>Starts with ${esc(b.id)}: ${esc(C.title(key))}</p>` : "") + listForm(null) + C.scopePicker() +
      `<div class="cd-sh-acts cd-sh-acts--foot">${ui.button("Make the list", { kind: "fill", icon: "plus", attrs: `data-cd="new-list-go"${key ? ` data-key="${esc(key)}"` : ""}` })}</div>`;
    return sheet(html, "New watch list", from, { focus: "[data-cd-name]" });
  };
  C.canPublicTracker = (l) => !!(l && SG.can?.("public_tracker") && SG.canAdmin() && (!C.scoped() || l.scope === "team"));
  /* a list's menu (right-click, long press, the context-menu key, or More on its page): Open, Rename, goals, Public tracker, Delete.
     Delete never acts from the menu; it asks first */
  C.openListMenu = (id, from) => {
    const l = C.list(id);
    const canEdit = !!(l && l.mine && C.canEditList(l));
    const canTrack = C.canPublicTracker(l);
    if (!l || (!canEdit && !canTrack)) return null;
    const it = (cd, icon, label, extra = "") => `<button class="sg-menu-i" role="menuitem" type="button" data-cd="${cd}" data-list="${esc(id)}"${extra} data-ui>${ui.icon(icon)}<span>${esc(label)}</span></button>`;
    const desk = window.innerWidth >= 1024;
    const trLabel = C.trackerOf(id)?.enabled ? "Public tracker: live" : "Public tracker";
    const trackerItem = canTrack ? it("public-tracker", "link", trLabel, ' data-public-tracker aria-haspopup="dialog"') : "";
    const items = canEdit
      ? it("menu-open", "list", "Open") + it("menu-rename", "doc", "Rename") + it("edit-list", "amend", l.goals.length ? "Edit goals" : "Add goals") +
        (C.canLead(l) ? it("edit-leads", "team", "Team Leaders") : "") +
        trackerItem +
        (l.scope === "private" && SG.canWrite() ? it("promote", "share", "Promote to Team") : "") +
        `<div class="sg-menu-sep" role="separator"></div>` + it("list-del", "x", "Delete")
      : trackerItem;
    const html = `<div class="sg-menu${desk ? "" : " sg-menu--sheet"} cd-lmenu" role="menu" aria-label="${esc(l.name)}">${items}</div>`;
    if (desk && from && ui.popover) return ui.popover(from, html, { label: l.name });
    return ui.sheet(html, { title: l.name, titleSrc: l.src, label: l.name, from, as: "sheet" });
  };
  C.openRename = (id, from) => {
    const l = C.list(id);
    if (!l || !l.mine) return null;
    const html = `<label class="cd-fl"><span class="cd-h3" data-ui>Name</span><input class="sg-input" type="text" data-cd-name maxlength="80" autocomplete="off" value="${esc(l.name)}"></label>` +
      `<div class="cd-sh-acts cd-sh-acts--foot"><span></span>${ui.button("Save", { kind: "fill", icon: "check", attrs: `data-cd="rename-go" data-list="${esc(id)}"` })}</div>`;
    return sheet(html, "Rename watch list", from, { focus: "[data-cd-name]" });
  };
  /* Delete asks first, names the list and what goes with it, and says how to get it back */
  C.openDelete = (id, from) => {
    const l = C.list(id);
    if (!l || !l.mine) return null;
    const what = [`${l.keys.length} ${l.keys.length === 1 ? "bill" : "bills"}`, l.goals.length ? (l.goals.length === 1 ? "its goal" : "its goals") : "", "its alert setting"].filter(Boolean);
    const html = `<p class="cd-sh-lede" data-src="setting:college">Delete ${esc(l.name)}?</p>` +
      `<p class="cd-sh-p" data-ui>The list goes with ${esc(what.slice(0, -1).join(", "))}${what.length > 1 ? " and " : ""}${esc(what[what.length - 1])}. The bills stay in StateGov. You can undo right away, or bring the list back from Recently deleted on Watch lists for 30 days.</p>` +
      `<div class="cd-sh-acts cd-sh-acts--foot">${ui.button("Keep it", { kind: "quiet", size: "s", attrs: 'data-cd="sheet-close"' })}` +
      `${ui.button("Delete list", { kind: "fill", icon: "x", attrs: `data-cd="list-del-go" data-list="${esc(id)}"` })}</div>`;
    return sheet(html, "Delete watch list", from, { focus: '[data-cd="sheet-close"]' });
  };
  /* Invite state belongs to this visit, never to the shared alert addresses. */
  const invites = new Map();
  let inviteToast;
  const notifyInvite = (message, icon) => {
    inviteToast?.close();
    inviteToast = ui.toast(message, { icon });
  };
  const inviteKey = (id, email) => JSON.stringify([SG.account?.org, id, email]);
  const inviteText = {
    already_member: "Already on team",
    invited: "Invite sent", already_invited: "Invite pending",
    seat_limit_reached: "Seat limit reached", paid_org_required: "Paid plan required to invite",
    restricted_user: "Removed from team", unverified_email: "Email not verified",
    role_conflict: "Role managed in Team",
  };
  const canInvite = (l) => C.canLead(l) && SG.canAdmin() && SG.account?.org && SG.account.org === SG.workspace.me()?.org?.id;
  const leadStatus = (l, m) => {
    const status = invites.get(inviteKey(l.id, m.email));
    if ((m.uid && status !== "already_member") || (C.assigned(l) && m.email === myEmail())) return "";
    return ui.chip(status === "sending" ? "Sending" : inviteText[status] || "Not on team", { attrs: "data-lead-status" });
  };
  const inviteButton = (l, m) => {
    if (m.uid || !canInvite(l) || ["sending", "invited", "already_invited"].includes(invites.get(inviteKey(l.id, m.email)))) return "";
    return ui.button("Send invite", { kind: "quiet", size: "s", aria: "Send invite to " + m.email,
      attrs: `data-cd="invite-lead" data-list="${esc(l.id)}" data-email="${esc(m.email)}"` });
  };
  // Order cancellation after any provision already sent for this address.
  const leadWrites = new Map();
  const writeLead = (key, send) => {
    const request = (leadWrites.get(key) || Promise.resolve()).then(send).catch(() => null);
    leadWrites.set(key, request);
    return request.finally(() => { if (leadWrites.get(key) === request) leadWrites.delete(key); });
  };
  const removeLead = (id, email) => {
    const key = inviteKey(id, email), account = SG.account;
    invites.delete(key);
    writeLead(key, () => {
      if (account !== SG.account || SG.auth.stale() || !canInvite(C.list(id))) return;
      return SG.platform.del(`/org/lists/${encodeURIComponent(id)}/leads/${encodeURIComponent(email)}`, { timeout: 15000 });
    });
  };
  const inviteLead = async (id, email, savedMessage) => {
    const key = inviteKey(id, email), account = SG.account;
    const current = () => {
      const l = C.list(id);
      return account === SG.account && !SG.auth.stale() && canInvite(l) && l.leads.some(x => x.email === email && !x.uid);
    };
    if (!current() || invites.get(key) === "sending") return;
    invites.set(key, "sending");
    const repaint = () => SG.emit("college", { what: "invite", id });
    repaint();
    try {
      const saved = await SG.sync.saveTeamList(id);
      if (!current()) return;
      if (!saved) { notifyInvite("Invite unavailable", "again"); return; }
      const r = await writeLead(key, () => current() && SG.platform.post(
        `/org/lists/${encodeURIComponent(id)}/leads/provision`, { email }, { timeout: 15000 }));
      if (!current()) return;
      if (!r) { notifyInvite("Invite unavailable", "again"); return; }
      const guard = r.body?.status || r.body?.error || r.body?.detail?.status || r.body?.detail?.error || r.code;
      if (["seat_limit_reached", "paid_org_required", "restricted_user", "unverified_email", "role_conflict"].includes(guard)) {
        invites.set(key, guard);
        notifyInvite(inviteText[guard], "lock");
        return;
      }
      const result = r.ok && r.body;
      if (!result || result.email?.toLowerCase() !== email || result.list_id !== id) {
        if (savedMessage && (r.status === 404 || (r.ok && !result?.status))) notifyInvite(savedMessage, "check");
        else notifyInvite("Invite unavailable", "again");
        return;
      }
      const { status, user_id, name } = result;
      if (!Object.hasOwn(inviteText, status)) { notifyInvite("Invite unavailable", "again"); return; }
      invites.set(key, status);
      if (status === "already_member" && user_id) {
        C.setLeads(id, C.list(id).leads.map(x => x.email === email ? { ...x, uid: user_id, name: name || x.name } : x));
      }
      notifyInvite(inviteText[status], "check");
    } finally {
      if (invites.get(key) === "sending") invites.delete(key);
      repaint();
    }
  };
  /* W98C (issue 90): a Team list's leads, in its Edit sheet. Each member is a tick box; anyone else goes in by email.
     picked: the emails ticked so far, kept when the members arrive after the sheet opened */
  const leadRows = (l, picked) => {
    const me = myEmail() ? [{ uid: myUid(), name: (SG.account && SG.account.name) || myEmail(), email: myEmail(), me: true }] : [];
    const known = me.concat(orgMates());
    const on = picked || new Set(l.leads.map((x) => x.email));
    const outside = l.leads.filter((x) => !known.some((m) => m.email === x.email));
    const row = (m) => `<div class="cd-lead-row"><label class="cd-lead"><input type="checkbox" data-cd-lead value="${esc(m.email)}" data-name="${esc(m.name || "")}"${m.uid ? ` data-uid="${esc(m.uid)}"` : ""}${on.has(m.email) ? " checked" : ""}>` +
      `<span class="cd-lead-t"><span class="cd-lead-n" data-src="setting:college">${esc(m.name || m.email)}${m.me ? ` <span class="cd-lead-you" data-ui>You</span>` : ""}</span>` +
      (m.name && m.name !== m.email ? `<span class="cd-lead-e" data-src="setting:college">${esc(m.email)}</span>` : "") + leadStatus(l, m) + `</span></label>` + inviteButton(l, m) + `</div>`;
    return known.concat(outside).map(row).join("");
  };
  const leadsField = (l) => (!C.canLead(l) ? "" : `<fieldset class="cd-fl cd-leads" data-cd-leads><legend class="cd-h3" title="Emailed when a bill is added to this list" data-ui>Team Leaders</legend>` +
    `<div class="cd-leads-l" data-cd-leads-l>${leadRows(l)}</div>` +
    `<label class="cd-leads-add"><span class="cd-vh" data-ui>Add a Team Leader by email</span><input class="sg-input" type="text" inputmode="email" autocomplete="off" spellcheck="false" data-cd-lead-add placeholder="Add a Team Leader by email" aria-describedby="cd-leads-err"></label>` +
    `<p class="cd-leads-err" id="cd-leads-err" role="alert" data-cd-leads-err data-ui hidden></p></fieldset>`);
  /* the leads the sheet holds: the ticked rows and any address typed. -> { people } or { error } */
  C.pickedLeads = (sheetEl) => {
    const people = [...sheetEl.querySelectorAll("[data-cd-lead]:checked")].map((x) => ({ email: x.value, name: x.getAttribute("data-name") || "", uid: x.getAttribute("data-uid") || "" }));
    const typed = String((sheetEl.querySelector("[data-cd-lead-add]") || {}).value || "").split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    const bad = typed.find((x) => !LEAD_EMAIL.test(x));
    if (bad) return { error: `${bad} is not an email address.` };
    for (const email of typed) {
      if (people.some(x => x.email === email)) continue;
      const m = email === myEmail() ? { uid: myUid(), name: SG.account.name } : orgMates().find(x => x.email === email);
      people.push({ email, name: m?.name || "", uid: m?.uid || "" });
    }
    if (people.length > 20) return { error: "Choose up to 20 Team Leaders." };
    return { people };
  };
  C.leadSummary = (l) => {
    const lead = m => `<span class="cdl-leads-n" data-src="setting:college">${esc(m.name || m.email)}</span>` + leadStatus(l, m) + inviteButton(l, m);
    return l.leads.length <= 2 ? l.leads.map(lead).join(" and ") : lead(l.leads[0]) + `<span data-src="setting:college">and ${l.leads.length - 1} more</span>`;
  };
  C.openEditList = (id, from, o = {}) => {
    const l = C.list(id);
    if (!l || !l.mine) return null;
    inviteToast?.close();
    const html = listForm(l) + leadsField(l) +
      `<div class="cd-sh-acts cd-sh-acts--foot">${ui.button("Delete list", { kind: "quiet", size: "s", icon: "x", attrs: `data-cd="list-del" data-list="${esc(id)}"` })}` +
      `${ui.button("Save", { kind: "fill", icon: "check", attrs: `data-cd="edit-list-go" data-list="${esc(id)}"` })}</div>`;
    const refreshRows = () => {
      const box = rec?.panel?.isConnected && rec.panel.querySelector("[data-cd-leads-l]");
      if (!box) return;
      const picked = new Set([...box.querySelectorAll("[data-cd-lead]:checked")].map(x => x.value));
      box.innerHTML = leadRows(C.list(id) || l, picked);
    };
    const off = SG.on("college", p => { if (p?.what === "invite" && p.id === id) refreshRows(); });
    const rec = sheet(html, "Edit watch list", from, { onClose: off, focus: o.leads && C.canLead(l) ? "[data-cd-lead], [data-cd-lead-add]" : "[data-cd-goals]" });
    /* a refused address clears as soon as it is edited */
    const typed = rec && rec.panel ? rec.panel.querySelector("[data-cd-lead-add]") : null;
    if (typed) typed.addEventListener("input", () => { const err = rec.panel.querySelector("[data-cd-leads-err]"); err.hidden = true; err.textContent = ""; typed.removeAttribute("aria-invalid"); });
    /* the organization's members answer once per visit: a sheet opened before them fills in when they arrive */
    if (C.canLead(l) && SG.workspace && SG.workspace.loadMembers) {
      const had = orgMates().length;
      Promise.resolve(SG.workspace.loadMembers()).catch(() => null).then(() => {
        if (orgMates().length !== had) refreshRows();
      });
    }
    return rec;
  };
  /* W98C (issue 90): a bill added to a Team list tells the list's leads by email, and the service adds the people the
     list's alerts already email (/org/alert-routing), which is who hears when no lead is set. It never tells the person
     who added the bill. Fired after the add and never waited on: the add stands whatever the mail does.
     o.toast: the "Added" toast, which gains "notified 2 leads" while it is still up. -> a promise of the outcome, or null */
  const ORIGINS = ["manual", "suggestion", "ai", "system", "import"];
  C.notifyAdded = (l, k, o = {}) => {
    if (!l || !l.mine || !C.scoped() || l.scope !== "team" || !SG.canWrite() || !SG.platform || !SG.platform.signedIn()) return null;
    const key = C.key(k), b = C.bill(key);
    if (!b) return null;
    const leads = l.leads || [];
    /* o.note: the note left with the add (W106F), for the email once the service reads it */
    return SG.platform.post(`/org/lists/${encodeURIComponent(l.id)}/notify-added`, { list_name: l.name, bill_ref: C.ref(key), bill_id: b.id, bill_title: C.title(key) || null,
      recipients: leads.map((x) => ({ email: x.email, name: x.name || null, user_id: x.uid || null })), ...(o.note ? { note: String(o.note).slice(0, NOTE_MAX) } : {}),
      /* W106H: who put the bill on the list (W106E): a person ("manual") or a person taking a suggestion ("suggestion");
         an add the app makes by itself ("ai", "system", "import") emails nobody */
      origin: ORIGINS.includes(o.origin) ? o.origin : "manual" }).then((r) => {
      const out = r && r.ok ? C.mailOutcome(r.body) : { sent: 0, not: [] };
      if (out.sent > 0) {
        const word = leads.length && out.sent <= leads.length ? (out.sent === 1 ? "Team Leader" : "Team Leaders") : out.sent === 1 ? "person" : "people";
        const el = o.toast && o.toast.el && o.toast.el.isConnected ? o.toast.el.querySelector("span") : null;
        if (el) el.textContent = `${el.textContent} · notified ${out.sent} ${word}`;
        else if (ui.toast) ui.toast(`Notified ${out.sent} ${word} of ${l.name}`, { icon: "bell" });
      }
      return out;
    }).catch(() => ({ sent: 0, not: [] }));
  };
  /* Ask your AI: open the list in Claude or ChatGPT with the prompt filled in, or copy the prompt for anything else */
  C.openAsk = (id, from) => {
    const l = C.list(id);
    if (!l) return null;
    const a = C.aiLinks(id), p = C.aiPrompt(id);
    const ext = (label, href) => ui.button(label, { kind: "secondary", icon: "link", href, cls: "cd-ai-go", attrs: 'target="_blank" rel="noopener"' });
    const html = `<p class="cd-sh-lede"${tag(l.src)}>${esc(l.name)}</p>` +
      `<div class="cd-sh-acts cd-sh-acts--two">${ext("Open in Claude", a.claude)}${ext("Open in ChatGPT", a.chatgpt)}</div>` +
      `<details class="cd-ai-p"><summary data-ui>See the prompt</summary><pre class="cd-ai-pre"${tag(l.keys.slice(0, 40).map(C.ref), l.src)}>${esc(p)}</pre></details>` +
      `<div class="cd-sh-acts cd-sh-acts--foot">${ui.button("Copy prompt", { kind: "quiet", size: "s", icon: "doc", attrs: `data-cd="ask-copy" data-list="${esc(id)}"` })}</div>`;
    return sheet(html, "Ask your AI about this list", from);
  };

  /* ================= a list row's menu: right-click, the context-menu key, or a long press on a phone ================= */
  const listRow = (el) => {
    const a = el && el.closest ? el.closest('a.sg-nav-i[href^="#/list/"], a.cd-lc[href^="#/list/"], a.cdl-lr[href^="#/list/"]') : null;
    if (!a) return null;
    let id = a.getAttribute("href").slice(7);
    try { id = decodeURIComponent(id); } catch (x) { /* as written */ }
    return C.isMine(id) ? { a, id } : null;
  };
  /* a phone browser may send its own contextmenu on a long press: one menu either way, and the tap after it does nothing */
  document.addEventListener("contextmenu", (e) => {
    const r = listRow(e.target);
    if (!r) return;
    e.preventDefault();
    if (pressed && Date.now() - pressed < 800) return;
    if (press) { unpress(); pressed = Date.now(); }
    C.openListMenu(r.id, r.a);
  });
  let press = null, pressed = 0;
  const unpress = () => { if (press) { clearTimeout(press.timer); press = null; } };
  document.addEventListener("touchstart", (e) => {
    const r = e.touches.length === 1 ? listRow(e.target) : null;
    unpress();
    if (!r) return;
    const t0 = e.touches[0];
    press = { x: t0.clientX, y: t0.clientY, timer: setTimeout(() => { press = null; pressed = Date.now(); C.openListMenu(r.id, r.a); }, 500) };
  }, { passive: true });
  document.addEventListener("touchmove", (e) => { if (press && e.touches[0] && Math.hypot(e.touches[0].clientX - press.x, e.touches[0].clientY - press.y) > 10) unpress(); }, { passive: true });
  document.addEventListener("touchend", unpress, { passive: true });
  document.addEventListener("touchcancel", unpress, { passive: true });
  /* the tap that ends a long press neither opens the list nor closes the menu it just opened */
  document.addEventListener("click", (e) => { if (pressed && Date.now() - pressed < 800) { e.preventDefault(); e.stopPropagation(); pressed = 0; } }, true);

  /* ================= one click handler for every college control ================= */
  const pick = (el, sel) => { const g = el.closest(".cd-pick"); if (g) g.querySelectorAll(sel).forEach((b) => b.setAttribute("aria-checked", String(b === el))); };
  const fromSheet = (el, sel) => { const s = el.closest(".cd-sheet"); return s ? s.querySelector(sel) : null; };
  const copy = (text) => { try { if (navigator.clipboard) return navigator.clipboard.writeText(text).then(() => true, () => false); } catch (e) { /* none */ } return Promise.resolve(false); };
  C.guestUrl = (id) => { const u = new URL(location.href); u.hash = `#/guest/${encodeURIComponent(id)}`; return u.href; };
  document.addEventListener("click", (e) => {
    const t = e.target && e.target.closest ? e.target.closest("[data-cd]") : null;
    if (!t) return;
    const act = t.getAttribute("data-cd");
    const top = ui.topLayer ? ui.topLayer() : null;
    switch (act) {
      case "add-list": e.preventDefault(); C.openAddToList(t.getAttribute("data-key"), t); break;
      case "copy-team": e.preventDefault(); C.openAddToList(t.getAttribute("data-key"), t, { team: true }); break;
      case "scope-pick": {
        e.preventDefault();
        if (t.disabled) break;
        t.closest("[data-seg]").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === t)));
        break;
      }
      /* a private list into Team lists: the new Team list opens, marked as just landed */
      case "promote": {
        e.preventDefault();
        const id = t.getAttribute("data-list"), l = C.list(id);
        if (!l || l.scope !== "private" || !SG.canWrite() || t.getAttribute("aria-busy") === "true") break;
        if (top && t.closest(".cd-lmenu")) ui.closeLayer(top, true);
        t.setAttribute("aria-busy", "true");
        C.promoteList(id).then((nid) => {
          t.removeAttribute("aria-busy");
          if (!nid) { toast(`Could not promote ${l.name}. It is still a Private list.`, t); return; }
          const off = SG.on("route", () => { off(); requestAnimationFrame(() => toast("Promoted to Team lists", null)); });
          SG.go(`#/list/${encodeURIComponent(nid)}`);
        });
        break;
      }
      case "add-bills": e.preventDefault(); C.openAddBills(t.getAttribute("data-list"), t); break;
      /* Read opens the amendment over the page the reader is on; a new-tab click follows the link to the Amendments page */
      case "am-read": if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) break; e.preventDefault(); C.readAmend(t.getAttribute("data-amid"), t); break;
      case "assigned-accept":
      case "assigned-dismiss": {
        e.preventDefault();
        const id = t.dataset.list, key = t.dataset.key, l = C.list(id);
        if (!C.assigned(l) || t.disabled) break;
        const decision = t.dataset.cd === "assigned-accept" ? "accept" : "dismiss";
        t.disabled = true;
        const account = SG.account;
        SG.platform.post("/follows/groups/" + encodeURIComponent(id) + "/suggestions", { key, decision }).then(async r => {
          if (account !== SG.account) return;
          if (r.ok || r.status === 409) await SG.sync.pull();
          if (account !== SG.account) return;
          if (r.ok) toast(decision === "accept" ? "Added to " + l.name : "Suggestion dismissed", t);
          else toast(r.status === 409 ? "This match changed. Check the list again." : "Could not save this decision.", t);
        }).catch(() => toast("Could not save this decision.", t)).finally(() => { t.disabled = false; });
        break;
      }
      case "list-add": {
        e.preventDefault();
        const lid = t.getAttribute("data-list"), key = t.getAttribute("data-key"), l = C.list(lid), b = C.bill(key);
        if (!l || t.getAttribute("aria-disabled") === "true") break;
        const on = l.keys.includes(C.key(key)) || l.past.includes(C.key(key));
        /* Leave a note (W106F): the sheet's note goes with an add, never with a removal */
        const box = t.closest(".cd-sheet"), nf = box && box.querySelector("[data-cd-add-note]");
        const note = !on && nf ? nf.value.trim().slice(0, NOTE_MAX) : "";
        if (C.setMembership(lid, key, !on)) {
          const bid = b ? b.id : key;
          if (on) {
            if (ui.toast) ui.toast(`Removed ${bid} from ${l.name}`, { from: t, undo: () => { if (C.setMembership(lid, key, true)) toast(`Added ${bid} back to ${l.name}`, t); } });
          } else {
            const noted = !!note && C.addListNote(lid, key, note);
            const tb = ui.toast ? ui.toast(`Added ${bid} to ${l.name}${noted ? " with a note" : ""}`, { from: t }) : null;
            if (!(l.lastRemoved && C.key(l.lastRemoved) === C.key(key))) C.notifyAdded(l, key, { toast: tb, note: noted ? note : "", origin: t.getAttribute("data-origin") === "suggestion" ? "suggestion" : "manual" });
            /* Add bills adds many bills to one list: each note is for one bill, so the field empties after it is used */
            if (noted && box.querySelector("[data-cd-ab-body]")) nf.value = "";
          }
        }
        break;
      }
      case "remove-bill": {
        e.preventDefault();
        const lid = t.getAttribute("data-list"), key = t.getAttribute("data-key"), l = C.list(lid);
        if (!l || !(l.keys.includes(C.key(key)) || l.past.includes(C.key(key)))) break;
        const b = C.bill(key);
        const bid = b ? b.id : key, sess = b && b.session ? C.sessionShort(b.session) : "";
        const html = `<p class="cd-sh-lede"${tag(l.src, b && b.src)}>Remove ${esc(bid)}${sess ? ` (${esc(sess)})` : ""} from ${esc(l.name)}?</p>` +
          `<div class="cd-sh-acts cd-sh-acts--two">${ui.button("Keep bill", { kind: "secondary", attrs: 'data-cd="sheet-close"' })}` +
          ui.button("Remove bill", { kind: "fill", attrs: `data-cd="confirm-remove" data-list="${esc(lid)}" data-key="${esc(key)}"` }) + `</div>`;
        sheet(html, "Remove bill", t, { focus: '[data-cd="sheet-close"]' });
        break;
      }
      case "confirm-remove": {
        e.preventDefault();
        const lid = t.getAttribute("data-list"), key = t.getAttribute("data-key"), l = C.list(lid), b = C.bill(key);
        if (top) ui.closeLayer(top);
        if (l && C.setMembership(lid, key, false)) toast(`Removed ${b ? b.id : key} from ${l.name}`, t);
        break;
      }
      case "sort-mode": {
        e.preventDefault();
        C.setSortMode(t.getAttribute("data-val"));
        break;
      }
      /* your own lists: make, edit, delete; suggestions: hide, show more, bring back; Reads as: drop a word; Ask your AI */
      case "new-list": { e.preventDefault(); const key = t.getAttribute("data-key"); if (top && t.closest(".cd-sheet")) ui.closeLayer(top, true); if (C.capGate(t)) break; C.openNewList(t, key); break; }
      case "new-list-go": {
        if (C.atCap()) { if (top) ui.closeLayer(top, true); C.capGate(t); break; }
        const name = fromSheet(t, "[data-cd-name]"), goals = fromSheet(t, "[data-cd-goals]"), key = t.getAttribute("data-key");
        if (!name || !name.value.trim()) { if (name) { name.setAttribute("aria-invalid", "true"); try { name.focus(); } catch (x) { /* gone */ } } toast("Name the list first.", t); break; }
        const id = C.createList({ name: name.value, goals: goals ? goals.value : "", key, scope: C.pickedScope(t) });
        if (!id) break;
        if (top) ui.closeLayer(top);
        const l = C.list(id);
        if (key) toast(`Made ${l ? l.name : "the list"} with ${(C.bill(key) || {}).id || "this bill"}`, t);
        else SG.go(`#/list/${encodeURIComponent(id)}`);
        break;
      }
      case "edit-list": { e.preventDefault(); if (top && t.closest(".cd-lmenu")) ui.closeLayer(top, true); C.openEditList(t.getAttribute("data-list"), t); break; }
      case "edit-leads": { e.preventDefault(); if (top && t.closest(".cd-lmenu")) ui.closeLayer(top, true); C.openEditList(t.getAttribute("data-list"), t, { leads: true }); break; }
      case "invite-lead": e.preventDefault(); inviteLead(t.dataset.list, t.dataset.email); break;
      case "edit-list-go": {
        const name = fromSheet(t, "[data-cd-name]"), goals = fromSheet(t, "[data-cd-goals]");
        const lid = t.getAttribute("data-list"), box = fromSheet(t, "[data-cd-leads]");
        const picked = box ? C.pickedLeads(box) : null;
        if (picked && picked.error) {
          const err = box.querySelector("[data-cd-leads-err]"), add = box.querySelector("[data-cd-lead-add]");
          err.textContent = picked.error; err.hidden = false;
          add.setAttribute("aria-invalid", "true"); add.focus();
          break;
        }
        const previous = picked ? C.list(lid)?.leads || [] : [];
        const was = previous.map(x => x.email);
        C.updateList(lid, { name: name ? name.value : null, goals: goals ? goals.value : null });
        if (picked) C.setLeads(lid, picked.people);
        if (top) ui.closeLayer(top);
        const now = picked ? C.list(lid) : null;
        if (canInvite(now)) for (const lead of previous) {
          if (now.leads.some(x => x.email === lead.email)) continue;
          if (lead.uid) invites.delete(inviteKey(lid, lead.email));
          else removeLead(lid, lead.email);
        }
        const added = now?.leads.filter(x => !x.uid && !was.includes(x.email)) || [];
        const changed = now && JSON.stringify(now.leads.map(x => x.email)) !== JSON.stringify(was);
        const saved = !changed ? "Saved" : !now.leads.length ? "Saved · no Team Leaders"
          : `Saved · ${now.leads.length} ${now.leads.length === 1 ? "Team Leader" : "Team Leaders"}`;
        if (added.length && canInvite(now)) {
          for (const x of added) inviteLead(lid, x.email, saved);
        } else if (added.length) notifyInvite("Not on team", "team");
        else toast(saved, t);
        break;
      }
      /* a list's menu and what it opens; Delete asks first, then offers Undo */
      case "list-menu": e.preventDefault(); C.openListMenu(t.getAttribute("data-list"), t); break;
      case "public-tracker": {
        e.preventDefault();
        const id = t.getAttribute("data-list"), opener = (top && top.prev) || t;
        if (top) ui.closeLayer(top, true);
        if (typeof C.openPublicTracker === "function") C.openPublicTracker(id, opener);
        break;
      }
      case "menu-open": { const id = t.getAttribute("data-list"); if (top) ui.closeLayer(top, true); SG.go(`#/list/${encodeURIComponent(id)}`); break; }
      case "menu-rename": { const id = t.getAttribute("data-list"); if (top) ui.closeLayer(top, true); C.openRename(id, t); break; }
      case "rename-go": {
        const name = fromSheet(t, "[data-cd-name]");
        if (!name || !name.value.trim()) { if (name) { name.setAttribute("aria-invalid", "true"); try { name.focus(); } catch (x) { /* gone */ } } toast("Name the list first.", t); break; }
        C.updateList(t.getAttribute("data-list"), { name: name.value });
        if (top) ui.closeLayer(top);
        toast("Renamed", t);
        break;
      }
      case "sheet-close": if (top) ui.closeLayer(top); break;
      case "list-del": { const id = t.getAttribute("data-list"); if (top) ui.closeLayer(top, true); C.openDelete(id, t); break; }
      case "list-del-go": {
        const id = t.getAttribute("data-list"), l = C.list(id);
        if (top) ui.closeLayer(top);
        if (!C.deleteList(id)) break;
        const r = SG.parse ? SG.parse() : null;
        if (r && r.params && r.params.id === id) SG.go("#/lists");
        if (ui.toast) ui.toast(`Deleted ${l ? l.name : "the list"}`, { icon: "x", from: t, undo: () => { if (C.restoreList(id)) ui.toast(`${l ? l.name : "The list"} is back`, { from: t }); } });
        break;
      }
      case "list-restore": { const id = t.getAttribute("data-list"); if (C.restoreList(id)) { const l = C.list(id); toast(`${l ? l.name : "The list"} is back`, t); } break; }
      case "sug-hide": C.dismiss(t.getAttribute("data-list"), t.getAttribute("data-key")); toast("Hidden. It won't be suggested again.", t); break;
      case "sug-more": sugMore.add(t.getAttribute("data-list")); SG.emit("college", { what: "suggest" }); break;
      case "sug-reset": C.undismiss(t.getAttribute("data-list")); toast("Hidden suggestions are back", t); break;
      case "mute-term": C.muteTerm(t.getAttribute("data-list"), t.getAttribute("data-term")); break;
      case "ask-ai": e.preventDefault(); C.openAsk(t.getAttribute("data-list"), t); break;
      case "ask-copy": copy(C.aiPrompt(t.getAttribute("data-list"))).then((ok) => toast(ok ? "Prompt copied. Paste it into any assistant." : "Open See the prompt and copy it from there", t)); break;
      case "alerts": e.preventDefault(); C.openAlerts(t.getAttribute("data-list"), t); break;
      case "al-mode": C.setAlerts(t.getAttribute("data-list"), { mode: t.getAttribute("data-val") }); break;
      case "al-stage": { const id = t.getAttribute("data-list"), v = t.getAttribute("data-val"), a = C.alerts(id); C.setAlerts(id, { stages: a.stages.includes(v) ? a.stages.filter((x) => x !== v) : [...a.stages, v] }); break; }
      case "al-camp": { const id = t.getAttribute("data-list"), v = t.getAttribute("data-val"), a = C.alerts(id); C.setAlerts(id, { campuses: a.campuses.includes(v) ? a.campuses.filter((x) => x !== v) : [...a.campuses, v] }); break; }
      case "send": {
        e.preventDefault();
        /* a list's Send for review always goes through the one review composer (feedback.js, F.openAsk: one dialog, one
           store), picking the bill first; only the picker's own "Send together" footer sends the bills as one pack */
        const foot = !!t.closest(".cd-sh-acts--foot"), FB = SG.lane && SG.lane.feedback;
        if (!foot && t.getAttribute("data-list") && C.openListAsk(t.getAttribute("data-list"), t)) break;
        const one = String(t.getAttribute("data-keys") || "").split(",").filter(Boolean);
        if (!foot && !t.getAttribute("data-list") && one.length === 1 && FB && typeof FB.openAsk === "function") { FB.openAsk(one[0], t); break; }
        if (top && t.closest(".cd-sh-acts--foot")) ui.closeLayer(top, true);
        const ks = String(t.getAttribute("data-keys") || "").split(",").filter(Boolean);
        if (C.live()) C.openLiveSend(ks, t); else C.openSend(ks, t, t.getAttribute("data-list"));
        break;
      }
      case "rv-copy": { copy(t.getAttribute("data-link") || "").then((ok) => toast(ok ? "Review link copied" : "Could not copy. Press and hold the link to copy it.", t)); break; }
      /* revoke a link: the first press asks, the second revokes it for good. The person sees one plain line after that */
      case "rv-close": {
        if (t.getAttribute("data-armed") !== "1") {
          t.setAttribute("data-armed", "1");
          const l = t.querySelector("span"); if (l) l.textContent = "Revoke? This can't be undone";
          setTimeout(() => { if (t.isConnected && t.getAttribute("data-armed") === "1") { t.removeAttribute("data-armed"); if (l) l.textContent = "Revoke link"; } }, 4000);
          break;
        }
        t.removeAttribute("data-armed"); t.disabled = true;
        C.closeLink(t.getAttribute("data-review"), t.getAttribute("data-recipient"), t).then(() => { t.disabled = false; });
        break;
      }
      case "rv-line": { e.preventDefault(); C.openLine(t.getAttribute("data-key"), t.getAttribute("data-at")); break; }
      case "share": e.preventDefault(); C.openShare(t.getAttribute("data-ref"), t); break;
      case "export": e.preventDefault(); C.openExport(t.getAttribute("data-list"), t, t.getAttribute("data-keys") ? t.getAttribute("data-keys").split(",") : null); break;
      case "export-go": {
        const name = C.exportList(t.getAttribute("data-list") || null, t.getAttribute("data-kind"), t.getAttribute("data-keys") ? t.getAttribute("data-keys").split(",") : null);
        if (top) ui.closeLayer(top);
        toast(`Saved ${name}`, t);
        break;
      }
      case "copy-guest": { const id = t.getAttribute("data-send"); copy(C.guestUrl(id)).then((ok) => toast(ok ? "Guest link copied" : "Open the guest page to see what they see", t)); break; }
      case "seen": C.markSeen(t.getAttribute("data-list")); toast("Marked as seen", t); break;
      /* W56C: a row's triage menu and its picks; Remove here is one click, and the list's Add back receipt (and the
         toast's Undo) bring the bill back */
      case "triage": e.preventDefault(); C.openTriage(t.getAttribute("data-list"), t.getAttribute("data-key"), t); break;
      /* W106O: a row's Priority and Position switchers, and its own Send for review */
      case "quick-pri": case "quick-pos": e.preventDefault(); C.openTriage(t.getAttribute("data-list"), t.getAttribute("data-key"), t, { only: act === "quick-pri" ? "pri" : "pos" }); break;
      case "row-ask": {
        e.preventDefault();
        const F = SG.lane && SG.lane.feedback;
        if (F && typeof F.openAsk === "function") F.openAsk(t.getAttribute("data-key"), t);
        break;
      }
      case "tri-pri": case "tri-pos": {
        e.preventDefault();
        if (t.getAttribute("aria-disabled") === "true") break;
        const b = C.bill(t.getAttribute("data-key")), v = t.getAttribute("data-val") || "", BB = B();
        if (!b || !BB) break;
        if (top) ui.closeLayer(top, true);
        if (act === "tri-pri") { BB.setPriority(b, v); toast(v ? `${b.id}: ${BB.priorityLabel(v)} priority` : `${b.id}: no priority`, t); }
        else { BB.setMine(b, { action: v || null }); toast(v ? `${b.id}: ${v}` : `${b.id}: no position`, t); }
        break;
      }
      case "tri-ask": {
        e.preventDefault();
        const F = SG.lane && SG.lane.feedback, key = t.getAttribute("data-key");
        if (top) ui.closeLayer(top, true);
        if (F && typeof F.openAsk === "function") F.openAsk(key, document.querySelector(`[data-cd="triage"][data-key="${CSS.escape(C.key(key))}"]`) || null);
        break;
      }
      case "tri-remove": {
        e.preventDefault();
        const lid = t.getAttribute("data-list"), key = t.getAttribute("data-key"), l = C.list(lid), b = C.bill(key);
        if (top) ui.closeLayer(top, true);
        if (!l || !C.setMembership(lid, key, false)) break;
        if (ui.toast) ui.toast(`Removed ${b ? b.id : key} from ${l.name}`, { icon: "x", from: t, undo: () => { if (C.setMembership(lid, key, true)) toast(`${b ? b.id : key} is back on ${l.name}`, t); } });
        break;
      }
      case "kw-del": {
        e.preventDefault();
        const lid = t.getAttribute("data-list"), w = t.getAttribute("data-term");
        if (C.removeKeyword(lid, w)) toast(`Removed keyword ${w}`, t);
        break;
      }
      default: break;
    }
  });
  /* W56C: + Add keyword on a list's rail. Enter or Add saves; the field clears and keeps focus for the next word */
  document.addEventListener("submit", (e) => {
    const f = e.target && e.target.matches && e.target.matches("[data-cd-kw-form]") ? e.target : null;
    if (!f) return;
    e.preventDefault();
    const inp = f.querySelector("input"), id = f.getAttribute("data-list"), l = C.list(id);
    const words = keywordsOf(inp ? inp.value : "");
    if (!l || !words.length) { if (inp) inp.focus(); return; }
    if (l.keywords.length + words.length > 20) { toast("A list keeps up to 20 keywords", f); return; }
    const before = l.keywords.length;
    C.addKeyword(id, words.join(","));
    const added = (C.list(id) || l).keywords.length - before;
    const hits = l.keywordJurisdiction ? null : C.keywordHits(words[0]).length;
    toast(added ? `Added ${words.length === 1 ? words[0] : `${words.length} keywords`}${words.length === 1 && hits !== null ? `, ${hits} ${hits === 1 ? "bill matches" : "bills match"}` : ""}` : "Already a keyword", f);
    requestAnimationFrame(() => { const n = [...document.querySelectorAll(`[data-cd-kw-form][data-list="${CSS.escape(id)}"] input`)].find((x) => x.offsetParent); if (n) { n.value = ""; try { n.focus({ preventScroll: true }); } catch (x) { /* gone */ } } });
  });
  /* the Send to field drops its error border when the reader goes back into it, so it never shows the error border and
     the focus ring together; the error line stays until they type */
  document.addEventListener("focusin", (e) => {
    const to = e.target && e.target.matches && e.target.matches("[data-cd-to]") ? e.target : null;
    if (to && to.getAttribute("aria-invalid") === "true") to.removeAttribute("aria-invalid");
  });
  document.addEventListener("input", (e) => {
    const to = e.target && e.target.matches && e.target.matches("[data-cd-to]") ? e.target : null;
    const err = to && to.closest(".cd-sheet") ? to.closest(".cd-sheet").querySelector("[data-cd-err]") : null;
    if (err && !err.hidden) { err.textContent = ""; err.hidden = true; }
  });
  document.addEventListener("change", (e) => {
    const sel = e.target && e.target.matches && e.target.matches("[data-cd-sort]") ? e.target : null;
    if (sel) C.setSortMode(sel.value);
  });
  /* chips act as buttons in the alerts sheet: Enter and Space too */
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const t = e.target && e.target.closest ? e.target.closest('[data-cd="al-camp"]') : null;
    if (t) { e.preventDefault(); t.click(); }
  });

  /* ---------- kit entries: real records at the kit's clock ---------- */
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    const am = () => C.amendments().filter((a) => C.inRange(a.d, "30")).slice(0, 3);
    kit.add({ id: "college-rail", group: "Blocks", name: "Stage rail", frame: "phone",
      helper: "SG.ui.collegeRail(key, {at, id, now, cap}) · SG.ui.collegeRailCounts(list, {head}) · SG.lane.college.railOf(key) · the desk's mark: amendment rows, list rows, list cards, the Today card, the bill page strip and every Progress cell draw the same stops",
      variants: ["became an act: the last stop in the yea tone", "died or withdrawn: a stop mark in slate", "still moving: the one ringed stop is where it stands", "an amendment: the stop the bill had reached the day it was filed, ringed and named", "a watch list: how many bills reached each stop"],
      demo: () => {
        const ks = ["2026F:HB1018", "2025R:HB1026", "2025R:HB1164"].filter((k) => C.bill(k));
        const a = C.amendments().find((x) => x.key === "2026F:HB1018") || C.amendments()[0];
        const l = C.list("policy") || C.lists()[0];
        return `<div class="cd-kit-rails">${ks.map((k) => `<p class="cd-kit-rail"><b>${esc((C.bill(k) || {}).id || k)}</b>${ui.collegeRail(k)}</p>`).join("")}` +
          (a ? `<p class="cd-kit-rail"><b>${esc((C.bill(a.key) || {}).id || "")}</b>${ui.collegeRail(a.key, { at: a.d, src: a.src })}</p>` : "") +
          (l ? `<div class="cd-lc">${ui.collegeRailCounts(l)}</div>` : "") + `</div>`;
      } });
    kit.add({ id: "college-amend-row", group: "Blocks", name: "Amendment row", frame: "phone",
      helper: "SG.ui.collegeAmendRow(amendment, {session}) · SG.lane.college.amendments() · #/bills/amendments",
      variants: ["on a watch list: first in the list, its rail lights the stage the bill had reached", "everything else", "PDF and Add to a list", "just added: a brass rule on its leading edge"],
      demo: () => `<div class="cd-ams">${am().map((a) => ui.collegeAmendRow(a, { session: true })).join("")}</div>` });
    kit.add({ id: "college-amend-triage", group: "Blocks", name: "Amendment triage", frame: "phone", after: "college-amend-row",
      helper: "SG.ui.amendTriagePill(triage, {showReason, compact, src}) · SG.ui.amendTriageSlot(amendment) · SG.lane.college.triageOf(amendment, text) · amendment rows, the bill page, alerts and the reader",
      variants: ["Substantive: the one loud pill, with its reasons", "Technical: renumbering or a cross-reference cleanup", "Cosmetic: cosponsor only or a spelling fix", "no triage and no text: nothing shows"],
      demo: () => `<div class="cd-ams" style="display:grid;gap:12px">${[
        { level: "substantive", label: "Substantive", reasons: ["Strike-all rewrite", "Dollar or appropriation change"] },
        { level: "technical", label: "Technical", reasons: ["Renumbering"] },
        { level: "cosmetic", label: "Cosmetic", reasons: ["Cosponsor only"] },
      ].map((t) => `<div>${ui.amendTriagePill(t)}</div><div>${ui.amendTriagePill(t, { compact: true })}</div>`).join("")}</div>` });
    kit.add({ id: "college-amend-reader", group: "Blocks", name: "Amendment reader", frame: "phone",
      helper: "SG.ui.amendmentReadButton(amendment, {attrs}) · SG.ui.amendmentReader(amendment, from) · amendment rows, the bill page and Amendments open the filed text in place",
      variants: ["Read: opens the filed text in a sheet, with Find in amendment and Copy text", "added lines underlined, struck lines crossed out", "Official PDF beside it when the record has one", "no text on record: the row keeps its Amendment PDF link"],
      demo: (host) => {
        const real = C.amendments().find((x) => C.hasAmendText(x));
        let sample = real;
        if (!sample) {
          const P = (window.__PROV__ = SG.prov = SG.prov || window.__PROV__ || {});
          P["demo:amend-reader"] = P["demo:amend-reader"] || { kind: "demo", title: "Sample amendment text for the component sheet" };
          sample = {
            id: "demo:amend:sample", key: "2026F:Sample", chamber: "House", des: "H1",
            d: "2026-04-16", status: "Demo sample", pdf: "", src: "demo:amend-reader",
            lines: [
              { n: 1, t: [["Demo sample: delete "], ['"two percent (2%)"', "del"], [" and substitute "], ['"four percent (4%)"', "ins"], ["."]] },
              { n: 2, t: [["Appropriately renumber the remaining sections of the bill."]] },
            ],
          };
        }
        const label = real ? `${(C.bill(real.key) || {}).id || ""} ${real.des}`.trim() : `Sample ${sample.des}`;
        host.innerHTML = `<p class="cd-kit-rail"><b${tag(sample.src)}>${esc(label)}</b>${real ? "" : ui.flag("demo", { inline: true })}${ui.amendmentReadButton(sample)}</p>`;
        const btn = host.querySelector('[data-cd="am-read"]');
        if (btn) btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); ui.amendmentReader(sample, btn); });
        return undefined;
      } });
    kit.add({ id: "college-today", group: "Blocks", name: "Amendments card", frame: "phone",
      helper: "SG.ui.collegeTodayCard() · Today's rail on desktop, under Coming up on the phone",
      variants: ["today, 7 days, 30 days, with how many are on your lists", "none in 30 days: the last day one was filed"],
      demo: () => ui.collegeTodayCard() });
    kit.add({ id: "college-matrix", group: "Blocks", name: "Progress matrix", frame: "phone",
      helper: "SG.ui.collegeMatrix(keys, {sort, list}) · #/progress · the first column stays put as it scrolls",
      variants: ["sortable by bill, sponsor or any stage", "Not yet for a step the record does not show", "the act links its PDF"],
      demo: () => { const l = C.list("approp"); return l ? ui.collegeMatrix(l.keys.slice(0, 5)) : ""; } });
    kit.add({ id: "college-list-card", group: "Blocks", name: "Watch list card", frame: "phone",
      helper: "SG.ui.collegeListCard(list) · #/lists · Team on the phone",
      variants: ["bills and amendments in 30 days", "the list rail: how many bills reached each stage", "how the bills came out: acts, died, still open", "alert setting", "changed since you last looked"],
      demo: () => `<div class="cd-lcs">${C.lists().slice(0, 2).map((l) => ui.collegeListCard(l)).join("")}</div>` });
    kit.add({ id: "college-send-row", group: "Blocks", name: "Outside review", frame: "phone",
      helper: "SG.ui.collegeSendRow(send) · #/reviews · guest page #/guest/<id>",
      variants: ["answered", "answered in part", "not opened yet"],
      demo: () => C.sends().slice(0, 2).map((s) => ui.collegeSendRow(s)).join("") });
    kit.add({ id: "college-bill", group: "Blocks", name: "Bill version and amendments", frame: "phone",
      helper: "SG.ui.collegeBillBlock(bill) · SG.ui.collegeBillRow(key, opts) · SG.ui.collegeRowAddBtn(key) · SG.ui.collegeBillHeadBtn(key) · SG.ui.collegeBillListsRow(key) · on bill rows, headers and the bill page",
      variants: ["the text it is on and the amendment count", "amendment PDFs", "lists, Send for review, Share with a teammate", "outside reviews"],
      demo: () => { const b = C.bill("2025R:SB545"); return b ? `<div class="bill">${ui.collegeBillBlock(b)}</div>` : ""; } });
    kit.add({ id: "college-bill-strip", group: "Blocks", name: "Bill stage strip", frame: "phone",
      helper: "SG.ui.collegeBillStrip(bill) · under the bill page header",
      variants: ["each stage with its date", "a stage the record does not show", "the Act in green", "died or withdrawn in slate"],
      demo: () => ["2026F:SB42", "2025R:HB1026"].map((k) => C.bill(k)).filter(Boolean).map((b) => `<div class="bill">${ui.collegeBillStrip(b)}</div>`).join("") });
    kit.add({ id: "college-side", group: "Shell", name: "Watch lists in the sidebar", frame: "phone",
      helper: "SG.ui.collegeSide(current) · the sidebar group every seat sees: its watch lists and New watch list",
      variants: ["each list with its bill count", "the current list marked", "the Demo mark on the group"],
      demo: () => `<nav class="sg-side" style="position:static;width:260px">${ui.collegeSide("list:approp")}</nav>` });
    kit.add({ id: "college-team", group: "Blocks", name: "Team: shared, reviews and lists", frame: "phone",
      helper: "SG.ui.collegeTeam(section) · returns {shared, reviews, lists} for the Team page",
      variants: ["shared with you, with the teammate's note", "outside reviews, newest first", "watch list cards for a university seat"],
      demo: () => { const d = ui.collegeTeam((t, body) => `<section><h2 class="sg-sec" data-ui>${t}</h2>${body}</section>`) || {}; return (d.shared || "") + (d.reviews || ""); } });
  }

  /* the shell paints its sidebar before this file loads: every seat's Watch lists block (with New watch list, even
     before the first list) appears once the desk is ready. A stored seat other than the firm's (a university, a
     legislator, a reporter, one person) and a signed-in reader also repaint what reads their seat or their lists. */
  if (C.isOrg() || db(() => SG.lane.onboarding.current().id !== "lobbyist", false)) SG.emit("college", { what: "seat" });
  else if (SG.account) SG.emit("college", { what: "lists" });
  else SG.emit("college", { what: "ready" });
})();
