/* Reports: the lane behind #/reports, #/reports/<id> and #/report-branding (surfaces/reports.js).

   A report is built from one scope, a watch list, or from all of them, and is one of
   three kinds:
     snapshot  what moved since a day: each bill's stage dates and amendments after that day, and where it stands now
     final     the end of a session: each bill's outcome, its Act number, its act date, when it takes effect and whether
               it carries an emergency clause (and in which section)
     list      the full list: every bill in the scope, where it stands, its sponsor and its text (the old list Export)

   Every field comes from a record, and each one says which:
     outcome, Act number, act date   the Legislature's bill record (app/data/college.js, derived:college-stages, or the
                                     replay's own record for the current session): the day the act was numbered
     emergency clause, effective     the bill's own text as passed (app/data/billtext/facts.js, derived:bill-facts,
                                     built by scripts/build_bill_facts.py): the EMERGENCY CLAUSE or EFFECTIVE DATE
                                     section and the day it names
     general effective date          derived:general-effective: the 91st day after sine die, set by the Attorney
                                     General's opinion; known for the 2025 Regular Session only
   A field the record does not hold reads Unknown. Nothing is guessed.

   Report scopes are watch lists. The sample branding and default executive statement follow the reader's seat.

   Kept on this device (SG.store, documented in docs/DATA-CONTRACT.md), and on the reader's account when signed in
   (SG.sync family "reports": group sg1-report-brand, and one group sg1-rpt-<id> per saved report):
     report_brand    {name, logo, logoUrl, accent, header, footer, statement, at}   the organization's report branding
     saved_reports   [{id, created, at, kind, scope, scopes, session, since, group, listOrder, once, cols, summary, statement, notes, impact, newRel, send}]
                     scope is "all", "every" or one watch list's id; scopes, when set, is two or more list ids (scope "all")
                     every report the reader built, saved as they work; notes are {billKey: text}, one report's own.
                     impact is {billKey: text} too: the weekly report's "Impact" line under a bill. newRel: the weekly
                     report's newly filed section shows only the bills whose titles match a list's goals.
                     send is a weekly report's email schedule {on, day, at, to, title}, read by the platform's org
                     mail worker, which emails the report every week from StateGov on behalf of the organization

   The weekly report's "Newly filed this week" section reads the whole session's catalog (SG.lane.bills, built from
   search_bills), not only the bills on a list: every bill whose filing day falls in the report's seven days.

   Output: the page prints as the report (window.print, a letter page); R.mail gives the same report as an email body
   with inline styles for a mailer (Copy for your mailer, Download .html). Nothing is sent from this file; a weekly
   report with send.on is emailed by the platform (org mail), on the day and time its owner picked. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const esc = (s) => SG.esc(s);
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("reports:", e && e.message); return fallback; }
  };
  const ids = (...xs) => ui.ids(...xs);
  const R = ((SG.lane = SG.lane || {}).reports = SG.lane.reports || {});
  const C = () => SG.lane && SG.lane.college;
  const B = () => SG.lane && SG.lane.bills;
  const today = () => SG.time.ymd(SG.clock.now());
  const clean = (s, max) => String(s == null ? "" : s).replace(/[ \t]+/g, " ").trim().slice(0, max);

  /* the provenance of what the reader sets here */
  (function (P) {
    if (!P["setting:report"]) P["setting:report"] = { kind: "setting", title: "Your report branding, saved reports and notes",
      note: "What you type on Report branding and on a report (statement, notes, columns). Signed in, it is kept on your account; signed out, in this browser." };
    if (!P["setting:brief-sent"]) P["setting:brief-sent"] = { kind: "setting", title: "The day you last marked a brief sent",
      note: "Mark brief sent on a brief keeps the day for that watch list in this browser. The next brief covers what changed after it; with none marked, the last seven days." };
    if (!P["demo:brief-sent"]) P["demo:brief-sent"] = { kind: "demo", title: "The sample account's last brief: seven days before today",
      note: "Signed out, StateGov shows a brief as sent seven days before today, so the sample has a week to cover. Mark brief sent replaces it." };
  })(window.__PROV__ = window.__PROV__ || {});

  /* ---------- dates ---------- */
  /* a record day as "Mar 6, 2025": a report always names the year */
  R.date = (d) => (d ? `${C().short(d)}, ${String(d).slice(0, 4)}` : "");
  R.today = today;
  R.weekAgo = () => SG.time.ymd(SG.clock.now() - 7 * 864e5);

  /* ---------- tokens: a report is paper in both themes; its colors and type are tokens (tokens.css, --rp-*) ---------- */
  let tokCache = null;
  R.tok = () => {
    if (tokCache) return tokCache;
    const cs = getComputedStyle(document.documentElement);
    const g = (n) => cs.getPropertyValue(`--rp-${n}`).trim();
    tokCache = { paper: g("paper"), mat: g("mat"), ink: g("ink"), ink2: g("ink2"), ink3: g("ink3"), rule: g("rule"), ruleStrong: g("rule-strong"),
      law: g("law"), died: g("died"), accent: g("accent-default"), sample: g("accent-sample"), serif: g("serif"), sans: g("mail-font"), mailSerif: g("mail-serif"),
      frameMat: g("frame-mat"), frameInk: g("frame-ink"), frameInk2: g("frame-ink2"), frameFont: g("frame-font"), frameBody: g("frame-body") };
    return tokCache;
  };

  /* ---------- the seat's words ---------- */
  R.seat = () => db(() => SG.lane.onboarding.prefs().seat, "") || "lobbyist";
  /* one: a scope's noun; all: every scope at once; stmt: the default executive statement */
  R.words = () => {
    const seat = R.seat();
    if (seat === "lobbyist") return { firm: true, one: "Watch list", all: "All watch lists",
      stmt: "This report covers the bills we follow for you and where each one landed. Reply with any question about how a bill or a new law affects your business." };
    if (seat === "organization") return { org: true, one: "Watch list", all: "All watch lists",
      stmt: "This report covers the bills on our watch list and where each one landed. Write to our office with any question about how a bill or a new law affects you." };
    return { one: "Watch list", all: "All watch lists",
      stmt: "This report covers the bills we follow and where each one landed. Write with any question about how a bill or a new law affects you." };
  };

  /* ---------- the accent: one color, readable on white ---------- */
  const HEXC = /^#[0-9a-f]{6}$/i;
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  /* contrast of a color against white paper; text in the accent needs 4.5:1 */
  R.contrast = (hex) => (HEXC.test(hex || "") ? 1.05 / (lum(hex) + 0.05) : 0);
  R.readable = (hex) => R.contrast(hex) >= 4.5;

  /* ---------- branding ---------- */
  const firm = () => db(() => SG.db.team.firm, null);
  const org = () => db(() => window.__COLLEGE__.org, null);
  R.sample = () => !SG.account;
  /* the sample account's branding (Demo): the sample organization or firm, a made-up mark, the seat's statement */
  const sampleBrand = () => {
    const w = R.words(), o = w.org ? org() || {} : null, f = firm() || {};
    const name = (o ? o.name : f.name) || "Your organization";
    return {
      name, logo: o ? "media/demo/report-mark.svg" : "", logoUrl: "", accent: R.tok().sample,
      header: o ? "Office of Government Relations" : "Government Affairs",
      footer: o ? `Prepared by the Office of Government Relations, ${o.short || o.name || "our office"}. Reply to this email with questions.`
        : `Prepared by ${f.name || "our office"}. Reply to this email with questions.`,
      statement: w.stmt, src: ids((o || f).src),
    };
  };
  const blankBrand = () => ({ name: (SG.account && SG.account.firm) || "", logo: "", logoUrl: "", accent: R.tok().accent, header: "", footer: "", statement: "" });
  const brandRaw = () => { const v = SG.store.get("report_brand", null); return v && typeof v === "object" && !Array.isArray(v) ? v : null; };
  /* {name, logo, logoUrl, accent, header, footer, statement, src, demo, saved} */
  R.brand = () => {
    const saved = brandRaw();
    if (saved) {
      const b = { ...blankBrand(), ...saved };
      if (!HEXC.test(b.accent)) b.accent = R.tok().accent;
      return { ...b, src: ["setting:report"], demo: false, saved: true };
    }
    return R.sample() ? { ...sampleBrand(), demo: true, saved: false } : { ...blankBrand(), src: ["setting:report"], demo: false, saved: false };
  };
  R.FIELDS = { name: 120, logoUrl: 500, header: 140, footer: 280, statement: 1400 };
  R.saveBrand = (patch, o = {}) => {
    const cur = R.brand();
    const next = { name: cur.name, logo: cur.logo, logoUrl: cur.logoUrl, accent: cur.accent, header: cur.header, footer: cur.footer, statement: cur.statement, ...patch, at: new Date().toISOString() };
    for (const k in R.FIELDS) next[k] = k === "statement" ? String(next[k] || "").slice(0, R.FIELDS[k]) : clean(next[k], R.FIELDS[k]);
    if (!HEXC.test(next.accent || "")) next.accent = R.tok().accent;
    if (next.logoUrl && !/^https:\/\//i.test(next.logoUrl)) next.logoUrl = "";
    if (next.logo && !/^(data:image\/(png|webp|jpeg);base64,|media\/)/.test(next.logo)) next.logo = "";
    SG.store.set("report_brand", next);
    if (!o.quiet) SG.emit("reports", { what: "brand" });
    else SG.emit("reports", { what: "brand", quiet: true });
    return R.brand();
  };
  R.resetBrand = () => { SG.store.set("report_brand", null); SG.emit("reports", { what: "brand" }); };
  /* an uploaded logo, kept as a small image inside the branding: no taller than 132 px (three times its printed
     height), and small enough (R.LOGO_MAX characters) that the branding fits on the reader's account */
  R.LOGO_MAX = 40000;
  R.readLogo = (file) => new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject(new Error("Pick an image file: PNG, JPG or SVG."));
    if (file.size > 4 * 1024 * 1024) return reject(new Error("That image is over 4 MB. Pick a smaller one."));
    const fr = new FileReader();
    fr.onerror = () => reject(new Error("That file could not be read."));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("That image could not be opened."));
      img.onload = () => {
        const w0 = img.naturalWidth || 400, h0 = img.naturalHeight || 100;
        let s = Math.min(1, 132 / h0, 720 / w0), out = "";
        for (let i = 0; i < 6; i++) {
          const cv = document.createElement("canvas");
          cv.width = Math.max(1, Math.round(w0 * s)); cv.height = Math.max(1, Math.round(h0 * s));
          cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
          out = cv.toDataURL("image/png");
          if (out.length > R.LOGO_MAX) { const wp = cv.toDataURL("image/webp", 0.9); if (/^data:image\/webp/.test(wp) && wp.length < out.length) out = wp; }
          if (out.length <= R.LOGO_MAX || cv.height <= 44) break;
          s *= 0.8;
        }
        if (out.length > R.LOGO_MAX) return reject(new Error("That logo has too much detail to keep. Try a simpler PNG or SVG."));
        resolve(out);
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });

  /* ---------- sessions ---------- */
  const sessOf = (k) => C().key(k).split(":")[0];
  const ORD = ["", "First", "Second", "Third", "Fourth", "Fifth"];
  /* data/sessions.json as the app sees it (app/data/sessions.js): every session the builds know, the live one marked */
  const known = () => { const x = window.__SESSIONS__; return x && Array.isArray(x.sessions) ? x.sessions : []; };
  R.sessName = (code) => {
    if (!code || code === "all") return "All sessions";
    const s = known().find((x) => x.code === code) || db(() => B().session(code), null) || ((db(() => C().sessions(), []) || []).find((x) => x.code === code));
    if (s && s.name) return s.name;
    const m = String(code).match(/^(\d{4})(R|F|S(\d*))$/);
    if (!m) return code;
    return m[2] === "R" ? `${m[1]} Regular Session` : m[2] === "F" ? `${m[1]} Fiscal Session` : `${m[1]} ${ORD[+m[3] || 1] || ""} Extraordinary Session`.replace(/ {2}/g, " ");
  };
  /* the session a new report starts on. Live (Present): the session data/sessions.json marks "live", the newest when
     more than one is. The replay (Past) stays on its own day's session, since a later session did not exist yet. With
     no live session, or no list, the session the record is in. Never an older session picked to fill the page. */
  R.live = () => known().filter((x) => x.live).map((x) => x.code).sort((a, b) => Number(b.slice(0, 4)) - Number(a.slice(0, 4)) || (a < b ? 1 : -1))[0] || "";
  R.current = () => R.live() || db(() => window.__DATA__.state.session.code, "") || db(() => B().CORE_SESSION, "") || "";
  const catalog = () => db(() => B().sessions().map((s) => s.code), []) || [];
  /* every session a report can name for a scope: the current one first, then newest first */
  R.sessionOpts = (scope) => { /* a scope string, a list of list ids, or a report (its picked lists) */
    const cat = catalog(), cur = R.current();
    const have = {};
    R.keysOf(scope).forEach((k) => { const s = sessOf(k); have[s] = (have[s] || 0) + 1; });
    const codes = [...new Set([cur, ...cat, ...Object.keys(have)].filter(Boolean))];
    const rank = (c) => (c === cur ? -1 : cat.includes(c) ? cat.indexOf(c) : 50);
    return codes.sort((a, b) => Number(b.slice(0, 4)) - Number(a.slice(0, 4)) || rank(a) - rank(b) || (a < b ? 1 : -1))
      .map((code) => ({ value: code, label: R.sessName(code), n: have[code] || 0 }));
  };

  /* ---------- scopes: what a report is about ---------- */
  /* W57A: a report's scope is watch lists (the one kind of list), one, some (W105D) or all of them; there are no client scopes */
  R.scopes = () => {
    const c = C(), out = [];
    /* a report covers every bill on the list, the past sessions' too (core/sg.js) */
    for (const l of c.lists()) out.push({ id: l.id, name: l.name, keys: l.keys.concat(l.past || []), src: ids(l.src), mine: !!l.mine });
    /* W106F: watch lists read A to Z everywhere a report names them (the picker, Group by and the title) */
    return out.sort((a, b) => R.alpha(a.name, b.name));
  };
  R.scope = (id) => (id && id !== "all" && id !== "every" ? R.scopes().find((s) => s.id === id) || null : null);
  /* "every": every bill StateGov tracks, on a list or not. For a past session that is the bills the desk follows, not
     every bill filed, so the words never call it the whole session */
  R.EVERY = "Every bill StateGov tracks";
  const every = () => db(() => Object.keys(window.__COLLEGE__.bills || {}).filter((k) => C().bill(k)), []) || [];
  /* W105D (#103): a report can cover any set of watch lists. scope stays one string ("all", "every" or one list's id)
     so a saved report from before reads as it did, and the platform's weekly mail (which reads scope) never breaks;
     two or more lists, fewer than all, ride in scopes: [listId, ...] beside scope "all". A reader without this field
     (an older tab, the platform) reads such a report as all watch lists: more bills, never fewer, and nothing lost. */
  R.pick = (v) => {
    if (!v || typeof v !== "object") return null;
    if (v.scope === "every") return null;
    if (Array.isArray(v.scopes) && v.scopes.length) return v.scopes.slice();
    return v.scope && v.scope !== "all" ? [v.scope] : null;
  };
  /* the lists a report covers, as list records: [] for all of them or every bill */
  R.picked = (v) => { const p = R.pick(v); if (!p) return []; const by = new Map(R.scopes().map((s) => [s.id, s])); return p.map((id) => by.get(id)).filter(Boolean); };
  R.keysOf = (id) => {
    if (Array.isArray(id)) { const by = new Map(R.scopes().map((s) => [s.id, s])); return [...new Set(id.flatMap((x) => (by.get(x) || { keys: [] }).keys))]; }
    if (id && typeof id === "object") { const p = R.pick(id); return p && p.length > 1 ? R.keysOf(p) : R.keysOf(p ? p[0] : id.scope); }
    return id === "every" ? every() : id && id !== "all" ? (R.scope(id) || { keys: [] }).keys : [...new Set(R.scopes().flatMap((s) => s.keys))];
  };
  /* the patch a set of picked list ids makes: one list is the old single scope, all of them is "all" */
  R.scopePatch = (ids0) => {
    if (ids0 === "every") return { scope: "every", scopes: [] };
    const all = R.scopes().map((s) => s.id), want = new Set(Array.isArray(ids0) ? ids0 : []);
    const ids = all.filter((id) => want.has(id));
    if (!ids.length || ids.length === all.length) return { scope: "all", scopes: [] };
    if (ids.length === 1) return { scope: ids[0], scopes: [] };
    return { scope: "all", scopes: ids };
  };
  /* what a report covers, said short for the picker and the reader's own pages: "All watch lists", one list's name,
     "3 of 5 watch lists" */
  R.scopeSummary = (v) => {
    if (v && v.scope === "every") return R.EVERY;
    const p = R.picked(v), n = R.scopes().length;
    if (!p.length || (p.length > 1 && p.length >= n)) return R.words().all;
    return p.length === 1 ? p[0].name : `${p.length} of ${n} watch lists`;
  };
  /* the same on paper, for a reader who never sees the picker: the lists by name, up to three */
  R.scopeName = (v) => {
    if (v && v.scope === "every") return R.EVERY;
    const p = R.picked(v), n = R.scopes().length;
    if (!p.length || (p.length > 1 && p.length >= n)) return R.words().all;
    if (p.length === 1) return p[0].name;
    if (p.length > 3) return `${p.length} watch lists`;
    return `${p.slice(0, -1).map((x) => x.name).join(", ")} and ${p[p.length - 1].name}`;
  };
  /* the key a brief's last-sent day is kept under: the scope as before, or the picked lists together */
  R.sentKey = (v) => {
    if (!v || typeof v !== "object") return v || "all";
    const p = R.pick(v);
    return p && p.length > 1 ? p.slice().sort().join("+") : v.scope || "all";
  };

  /* ---------- the kinds, columns and grouping ---------- */
  /* weekly: the last seven days on a list, always counted back from the day it is opened, so a saved one is next week's too */
  R.KINDS = [{ value: "brief", label: "Brief" }, { value: "final", label: "End of session" }, { value: "weekly", label: "Weekly" }, { value: "snapshot", label: "Snapshot" }, { value: "list", label: "Full list" }];
  R.moving = (kind) => kind === "snapshot" || kind === "weekly" || kind === "brief";
  R.kindLabel = (k) => (R.KINDS.find((x) => x.value === k) || R.KINDS[0]).label;
  /* the columns a reader can show; final-only columns describe an act */
  R.COLS = [
    { id: "status", label: "Status" },
    { id: "act", label: "Act" },
    { id: "actDate", label: "Act date" },
    { id: "effective", label: "Effective date" },
    { id: "ec", label: "Emergency clause" },
    { id: "when", label: "Date" },
    { id: "session", label: "Session" },
    { id: "sponsor", label: "Sponsor" },
    { id: "position", label: "Our position" },
    { id: "priority", label: "Priority" },
    { id: "threshold", label: "Votes needed" },
  ];
  const COL = (id, label) => ({ ...R.COLS.find((c) => c.id === id), ...(label ? { label } : {}) });
  /* the columns a reader can add. An end-of-session report's own columns come with each section */
  const PICK = { brief: ["status", "sponsor", "position", "priority", "threshold"], final: ["sponsor", "position", "priority", "threshold"], weekly: ["status", "sponsor", "position", "priority", "threshold"], snapshot: ["status", "sponsor", "position", "priority", "threshold"], list: ["status", "session", "sponsor", "position", "priority", "threshold"] };
  R.colsFor = (kind) => (PICK[kind] || PICK.list).map((id) => COL(id));
  /* W105D: every kind shows the sponsor unless the reader turns it off. A brief and an end of session report had it off,
     so a report built from those starts read as if no bill had a sponsor */
  const DEF_COLS = { brief: ["status", "sponsor"], snapshot: ["status", "sponsor"], weekly: ["status", "sponsor"], final: ["sponsor"], list: ["status", "sponsor"] };
  R.GROUPS = (kind) => (kind === "final" || kind === "weekly" || kind === "brief" ? [{ value: "sections", label: "Sections" }, { value: "scope", label: R.words().one }]
    : [{ value: "none", label: "No groups" }, ...(kind !== "snapshot" ? [{ value: "outcome", label: "Outcome" }] : []),
      { value: "scope", label: R.words().one }, { value: "position", label: "Our position" }, { value: "priority", label: "Priority" }]);
  /* priority (SG-86): which bills a report holds, and their order. A new report sorts by priority; a saved one keeps its own */
  R.PRI_FILTER = [{ value: "all", label: "Any priority" }, { value: "action", label: "Needs action" }, { value: "top", label: "Top" }, { value: "high", label: "High" }, { value: "watch", label: "Watch" }, { value: "set", label: "Any set priority" }, { value: "none", label: "No priority" }];
  /* Needs action: a Top or High priority, or a bill on an upcoming committee agenda. The agenda test is
     SG.lane.floor.agendaOf, the same one the On agenda flag and the Bills filter read, so the three never disagree */
  R.onAgenda = (k) => { const F = SG.lane && SG.lane.floor; return !!(F && typeof F.agendaOf === "function" && db(() => F.agendaOf(C().key(k)), null)); };
  R.needsAction = (r) => r.cells.priority.v === "top" || r.cells.priority.v === "high" || R.onAgenda(r.k);
  R.priKeep = (pri, r) => (pri === "action" ? R.needsAction(r) : pri === "set" ? !r.cells.priority.none : pri === "none" ? r.cells.priority.none : r.cells.priority.v === pri);
  R.SORTS = [{ value: "default", label: "Default order" }, { value: "priority", label: "Priority" }, { value: "alpha", label: "Alphabetical" }];
  /* A to Z, ignoring case and accents; numbers in order ("List 2" before "List 10") */
  R.alpha = (a, b) => String(a == null ? "" : a).localeCompare(String(b == null ? "" : b), "en", { sensitivity: "base", numeric: true });
  /* the sections a reader can tick on and off */
  R.SECTIONS = (kind) => (kind === "final" ? [
    { id: "facts", label: "Session facts", on: true },
    { id: "ec", label: "Acts with emergency clauses or effective dates", on: true },
    { id: "general", label: "Acts without emergency clauses", on: true },
    { id: "other", label: "Other acts", on: true },
    { id: "res", label: "Resolutions", on: true },
    { id: "notlaw", label: "Bills that did not become law", on: false },
  ] : kind === "weekly" ? [
    { id: "new", label: "Newly filed this week", on: true },
    { id: "moved", label: "Moved this week", on: true },
    { id: "still", label: "No movement this week", on: true },
  ] : kind === "brief" ? [
    { id: "decision", label: "Needs decision", on: true },
    { id: "changed", label: "Changed since last sent", on: true },
    { id: "next", label: "Next week", on: true },
    { id: "still", label: "Unchanged, as one line", on: true },
    { id: "drafts", label: "Draft room", on: true },
  ] : []);
  R.secOn = (v, id) => { const x = R.SECTIONS(v.kind).find((s) => s.id === id); return !!x && (v.secs[id] != null ? !!v.secs[id] : !!x.on); };
  R.secPatch = (v, id) => ({ secs: { ...v.secs, [id]: !R.secOn(v, id) } });
  /* leave a bill out of the report, or put it back */
  R.DROP_MAX = 1500;
  R.dropPatch = (v, k, out) => {
    const key = C().key(k), d = v.drop.filter((x) => x !== key);
    if (out) d.push(key);
    return { drop: d.slice(-R.DROP_MAX) };
  };

  /* ---------- a report: a draft until the reader changes it, then saved ---------- */
  const SAVED = "saved_reports";
  const ID_RE = /^rpt-[a-z0-9]{1,40}$/;
  const KEEP = ["name", "committee", "member", "edition", "id", "created", "at", "kind", "scope", "scopes", "session", "since", "group", "listOrder", "once", "cols", "summary", "statement", "notes", "noteScope", "impact", "newRel", "secs", "drop", "send", "look", "pri", "sort"];
  const DEF = { kind: "final", scope: "all", scopes: [], session: "", since: "", group: "", cols: {}, summary: false, statement: null, notes: {}, impact: {}, newRel: false, secs: {}, drop: [], look: "", pri: "all", sort: "default" };
  const pack = (r) => KEEP.reduce((o, k) => { if (r[k] !== undefined) o[k] = r[k]; return o; }, {});
  const savedRaw = () => { const v = SG.store.get(SAVED, []); return Array.isArray(v) ? v.filter((r) => r && ID_RE.test(r.id || "")) : []; };
  /* the reader's reports, the one changed last first */
  R.saved = () => savedRaw().sort((a, b) => (String(b.at || "") > String(a.at || "") ? 1 : -1));
  R.get = (id) => savedRaw().find((r) => r.id === id) || null;
  /* a report and its notes ride on the account as one group, whose copy holds about 64,000 characters */
  R.MAX_DOC = 60000;
  const newId = () => `rpt-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const writeAll = (all, o = {}) => { SG.store.set(SAVED, all.slice(0, 200)); SG.emit("reports", { what: "saved", quiet: !!o.quiet }); };
  /* save a report (a draft gets its id here); null when it is too large to keep */
  R.save = (rep, o = {}) => {
    const now = new Date().toISOString();
    const r = pack({ ...rep, at: now });
    if (!r.id) { r.id = newId(); r.created = now; }
    if (JSON.stringify(r).length > R.MAX_DOC) return null;
    const all = savedRaw(), i = all.findIndex((x) => x.id === r.id);
    if (i < 0 && all.length >= 200) return null;
    if (i > -1) all[i] = r; else all.unshift(r);
    writeAll(all, o);
    return R.get(r.id)?.at === now ? r : null;
  };
  // A dated copy is independent of the live report and its email schedule. Store only
  // the printable text, with the original list access checks, never executable markup.
  R.saveEdition = async (m) => {
    const v = m.v, account = SG.account;
    if (!SG.canWrite() && v.member && !v.lost && v.committee && !v.scopes?.length && C().assigned(C().list(v.scope))) {
      if (SG.lane.desk?.pending()) throw new Error("Wait for the report to load.");
      const res = await SG.platform.post("/org/saved-reports/edition", { list_id: v.scope, content: R.plain(m), count: m.included });
      if (!res.ok || !res.body?.id) throw new Error(res.status === 413 ? "Export a PDF instead. This copy did not fit." : "The report could not be saved.");
      if (account !== SG.account) throw new Error("Reopen the report in the original workspace.");
      await SG.workspace.pull();
      if (account !== SG.account || !R.get(res.body.id)) throw new Error("Copy saved. Refresh Saved reports to open it.");
      return res.body.doc;
    }
    if (!SG.canWrite() || v.lost || (v.committee && !SG.lane.desk?.live())) throw new Error("Wait for the report to load.");
    const lists = R.pick(v) || R.scopes().filter((s) => !v.committee || C().list(s.id)?.scope !== "private").map((s) => s.id);
    if (lists.length > 50 || lists.some((id) => !C().list(id) || C().list(id).scope === "private"))
      throw new Error("Choose up to 50 team lists to save a dated copy. You can also export a PDF.");
    const day = today(), date = R.date(day), body = R.plain(m);
    const raw = new Blob([body]);
    if (raw.size > 3000000) throw new Error("This report is too long to store. Export a PDF instead.");
    const edition = { date, count: m.included };
    if (/^data:image\/(png|webp|jpeg);base64,/.test(m.brand.logo)) edition.logo = m.brand.logo;
    if (window.CompressionStream && window.DecompressionStream) {
      const bytes = new Uint8Array(await new Response(raw.stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
      if (bytes.length > 44000) throw new Error("This report is too long to store. Export a PDF instead.");
      edition.gzip = btoa(String.fromCharCode(...bytes));
    } else edition.text = body;
    if (account !== SG.account || !SG.canWrite()) throw new Error("Reopen the report in the original workspace.");
    const labelDate = v.committee ? "Week ending " + R.date(SG.lane.desk.week(day).to) : date;
    const name = [m.title, v.committee ? "Committee" : m.kicker, labelDate].filter(Boolean).join(" · ");
    if (edition.logo && JSON.stringify(edition).length > R.MAX_DOC - 1500) delete edition.logo;
    const result = R.save({ name, kind: v.kind, scope: v.scope, scopes: lists, edition });
    if (!result) throw new Error("The copy did not fit in Saved reports. Export a PDF instead.");
    return result;
  };
  R.editionText = async (edition) => {
    if (typeof edition.text === "string") return edition.text;
    const bytes = Uint8Array.from(atob(edition.gzip), (x) => x.charCodeAt(0));
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return new Blob(chunks).text();
      size += value.length;
      if (size > 3000000) { await reader.cancel(); throw new Error("Invalid report size"); }
      chunks.push(value);
    }
  };
  R.duplicate = (id) => { const r = R.get(id); return r ? R.save({ ...r, id: undefined, created: undefined }) : null; };
  R.remove = (id) => { const all = savedRaw(), r = all.find((x) => x.id === id); if (r) writeAll(all.filter((x) => x.id !== id)); return r || null; };
  R.restore = (r) => { if (r && ID_RE.test(r.id || "") && !R.get(r.id)) { const all = savedRaw(); all.push(r); writeAll(all); } };

  /* a weekly report's email schedule: off by default; Friday at 4:00 PM Central; up to 50 addresses */
  R.SEND_DEF = { on: false, day: 5, at: "16:00", to: [] };
  R.SEND_MAX = 50;
  R.EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  R.sendNorm = (raw) => {
    const x = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const day = Number(x.day), at = String(x.at || "");
    const to = Array.isArray(x.to) ? [...new Set(x.to.map((e) => String(e || "").trim().toLowerCase()).filter((e) => e.length <= 160 && R.EMAIL_RE.test(e)))].slice(0, R.SEND_MAX) : [];
    const out = { on: !!x.on, day: Number.isInteger(day) && day >= 1 && day <= 7 ? day : 5, at: /^([01]\d|2[0-3]):[0-5]\d$/.test(at) ? at : "16:00", to };
    if (typeof x.title === "string" && x.title.trim()) out.title = x.title.trim().slice(0, 160);
    return out;
  };
  /* the addresses in what the reader typed: [good], [not an address] */
  R.sendParse = (text) => {
    const bits = String(text || "").split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean);
    return { good: bits.filter((e) => R.EMAIL_RE.test(e)), bad: bits.filter((e) => !R.EMAIL_RE.test(e)) };
  };
  R.DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  R.clock = (at) => { const [h, m] = String(at).split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")}\u00a0${h < 12 ? "AM" : "PM"}`; };

  /* ---------- the brief's watermark: the day a brief was last marked sent, one per scope ---------- */
  const SENT = "brief_last_sent";
  const sentAll = () => { const x = SG.store.get(SENT, {}); return x && typeof x === "object" && !Array.isArray(x) ? x : {}; };
  /* {d, at, src, set|demo|none}: the reader's own mark, else the sample's week-old one, else none (the last seven days) */
  R.lastSent = (scope) => {
    const x = sentAll()[scope || "all"];
    if (x && /^\d{4}-\d{2}-\d{2}$/.test(x.d || "")) return { d: x.d, at: x.at || "", src: ["setting:brief-sent"], set: true };
    return R.sample() ? { d: R.weekAgo(), src: ["demo:brief-sent"], demo: true } : { d: R.weekAgo(), src: ["setting:brief-sent"], none: true };
  };
  R.markSent = (scope) => {
    const all = sentAll();
    all[scope || "all"] = { d: today(), at: new Date().toISOString() };
    SG.store.set(SENT, all);
    SG.emit("reports", { what: "sent", quiet: true });
    return R.lastSent(scope);
  };
  /* how far back a brief reaches: since it was last sent, the last seven days, or a day the reader picks */
  R.LOOK = [{ value: "last", label: "Last sent" }, { value: "7", label: "Last 7 days" }, { value: "custom", label: "Pick a day" }];

  /* a report with every field set: unknown kinds, scopes and groups fall back; the session starts at the current one */
  R.norm = (raw) => {
    const v = { ...DEF, ...(raw || {}) };
    v.committee = v.kind === "weekly" && v.committee === true;
    if (!R.KINDS.some((k) => k.value === v.kind)) v.kind = "final";
    if (typeof v.scope !== "string" || !v.scope) v.scope = "all";
    /* picked lists: the ones still here, in the lists' own order; one left is the single scope, none left is lost */
    const asked = v.scope !== "every" && Array.isArray(v.scopes) ? v.scopes.filter((x) => typeof x === "string") : [];
    v.scopes = [];
    let lostPick = false;
    if (asked.length) {
      const have = R.scopes().map((s) => s.id).filter((id) => asked.includes(id));
      if (!have.length) lostPick = true;
      else if (have.length === 1) v.scope = have[0];
      else { v.scope = "all"; v.scopes = have; }
    }
    v.lost = lostPick || (v.scope !== "all" && v.scope !== "every" && !R.scope(v.scope));
    const specific = !v.lost && v.scope !== "all" && v.scope !== "every";
    if (v.lost || (v.noteScope && v.noteScope !== "all" && v.noteScope !== v.scope)) v.notes = {};
    v.noteScope = specific && v.noteScope !== "all" ? v.scope : "all";
    if (v.lost) v.scope = "all";
    if (v.kind === "weekly" || !/^\d{4}-\d{2}-\d{2}$/.test(v.since || "")) v.since = R.weekAgo();
    if (v.committee) {
      const k = SG.lane.desk;
      if (k?.live()) {
        v.session = k.session();
        v.since = k.shiftWeek(k.week(today()), -1).to;
      }
    }
    if (v.kind === "brief") {
      v.look = R.LOOK.some((x) => x.value === v.look) ? v.look : "last";
      if (v.look === "last") v.since = R.lastSent(R.sentKey(v)).d;
      else if (v.look === "7") v.since = R.weekAgo();
      if (v.since > today()) v.since = today();
    }
    /* a weekly report covers the whole list; an end-of-session report one session */
    if (!v.session || (v.session === "all" && v.kind === "final")) v.session = v.kind === "weekly" || v.kind === "brief" ? "all" : R.current();
    if (!C().SORT_MODES.some((mode) => mode.value === v.listOrder)) v.listOrder = "az";
    if (!v.group || !R.GROUPS(v.kind).some((g) => g.value === v.group)) v.group = R.GROUPS(v.kind)[0].value === "sections" ? "sections" : v.kind === "final" ? "outcome" : "none";
    const allowed = R.colsFor(v.kind).map((c) => c.id);
    v.cols = v.cols && typeof v.cols === "object" ? v.cols : {};
    v.colsOn = (Array.isArray(v.cols[v.kind]) ? v.cols[v.kind] : DEF_COLS[v.kind]).filter((c) => allowed.includes(c));
    v.notes = v.notes && typeof v.notes === "object" && !Array.isArray(v.notes) ? v.notes : {};
    v.impact = v.impact && typeof v.impact === "object" && !Array.isArray(v.impact) ? v.impact : {};
    v.newRel = v.newRel === true;
    v.secs = v.secs && typeof v.secs === "object" && !Array.isArray(v.secs) ? v.secs : {};
    v.send = R.sendNorm(v.send);
    if (!R.PRI_FILTER.some((x) => x.value === v.pri)) v.pri = "all";
    if (!R.SORTS.some((x) => x.value === v.sort)) v.sort = "default";
    v.drop = Array.isArray(v.drop) ? v.drop.filter((x) => typeof x === "string" && /^\d{4}[A-Z][A-Z0-9]{0,3}:[A-Z]{1,4}\d{1,5}$/.test(x)) : [];
    return v;
  };
  /* a new report: from a list page, the list and a kind; else the reader's defaults */
  R.draft = (o = {}) => R.norm({ kind: o.kind, scope: o.scope || "all", session: /^(all|\d{4}[A-Z][A-Z0-9]{0,3})$/.test(o.session || "") ? o.session : "", since: o.since,
    member: !!o.member, committee: o.committee || o.member, pri: o.pri, secs: o.secs, group: o.kind === "list" ? "position" : "",
    cols: o.kind === "list" ? { list: ["status", "sponsor", "position", "priority"] } : {},
    look: o.kind === "brief" && /^\d{4}-\d{2}-\d{2}$/.test(o.since || "") ? "custom" : "", sort: "priority" });
  /* the patch that turns a column on or off, in the column order */
  R.colsPatch = (v, id) => {
    const on = v.colsOn.includes(id) ? v.colsOn.filter((c) => c !== id) : R.colsFor(v.kind).map((c) => c.id).filter((c) => c === id || v.colsOn.includes(c));
    return { cols: { ...v.cols, [v.kind]: on } };
  };
  /* the statement on this report: the reader's own edit, else the branding's, else the seat's default */
  R.statement = (v, brand) => (v.statement != null ? { text: v.statement, src: ["setting:report"], demo: false }
    : brand.statement ? { text: brand.statement, src: brand.src, demo: brand.demo } : { text: R.words().stmt, src: [], demo: false, def: true });
  R.NOTE_MAX = 600;
  R.notePatch = (v, k, text) => {
    const key = C().key(k), t = String(text || "").trim().slice(0, R.NOTE_MAX), notes = { ...v.notes };
    if (t) notes[key] = t; else delete notes[key];
    return { notes };
  };
  /* the Impact line under a bill on a weekly report: what it means for the reader's institutions */
  R.impactPatch = (v, k, text) => {
    const key = C().key(k), t = String(text || "").trim().slice(0, R.NOTE_MAX), impact = { ...v.impact };
    if (t) impact[key] = t; else delete impact[key];
    return { impact };
  };

  /* ---------- newly filed: every bill in the session's catalog filed in the report's seven days ---------- */
  /* [key]: filed after since, through today, in the session (or any session), the record's own filing day */
  R.filings = (since, session) => (db(() => B().all(), []) || [])
    .filter((b) => b.filed > since && b.filed <= today() && (session === "all" || !session || b.session === session))
    .map((b) => b.key);
  /* the lists whose goals say what they are for: a reader's own list's goals, or a sample list's rule */
  const goalLists = (allowIds) => (db(() => C().lists(), []) || [])
    .filter((l) => !allowIds || allowIds.has(l.id))
    .map((l) => ({ l, goals: [...(l.goals || []), ...(l.rule_text ? [l.rule_text] : [])] }))
    .filter((x) => x.goals.length);
  R.canRelate = (allowIds) => goalLists(allowIds).length > 0;
  /* why a bill is likely relevant: [{list, words}], each list whose goals share words with the bill's title (the same
     reading the list's suggestions use, components/college.js). A starting point, not a reading of the bill. */
  R.relevance = (k, memo, allowIds) => {
    const key = C().key(k), out = [];
    const reads = memo && memo.reads ? memo.reads : goalLists(allowIds).map((x) => ({ l: x.l, rd: x.goals.map((g) => db(() => C().readGoal(g, x.l.mute), null)).filter(Boolean) }));
    if (memo && !memo.reads) memo.reads = reads;
    for (const x of reads) {
      const words = [];
      /* a goal counts when it names the bill, or its title has a two-word phrase or two different words from that goal;
         one shared word alone ("tax", "education") is too loose to call a bill likely relevant */
      x.rd.forEach((rd) => {
        if (rd.named.includes(key)) { words.push("its number"); return; }
        const hit = rd.terms.filter((t) => !t.off && t.keys.includes(key) && !(t.part && rd.terms.some((y) => y.bi && y.keys.includes(key) && y.t.split(" ").includes(t.t))));
        if (hit.some((t) => t.bi) || hit.length >= 2) hit.sort((p, q) => q.bi - p.bi).forEach((t) => words.push(`\u201c${t.label}\u201d`));
      });
      if (words.length) out.push({ list: x.l, words: [...new Set(words)].slice(0, 2) });
    }
    return out;
  };

  /* a short name for a saved report: its kind, what it covers and when */
  R.label = (raw) => {
    const v = R.norm(raw);
    const what0 = v.name || R.scopeSummary(v);
    if (v.edition) return { kind: "Dated copy", what: what0, when: v.edition.date, text: what0 };
    const when = v.committee && SG.lane.desk?.live() ? SG.lane.desk.weekLabel(SG.lane.desk.week(today())) : v.kind === "snapshot" || v.kind === "brief" ? `since ${R.date(v.since)}` : v.kind === "weekly" ? "the last seven days" : R.sessName(v.session);
    return { kind: R.kindLabel(v.kind), what: what0, name: R.scopeName(v), when, text: `${R.kindLabel(v.kind)}: ${what0}, ${when}` };
  };

  /* ---------- the bill's own text: emergency clause and effective date ---------- */
  const FACTS = () => window.__BILLFACTS__ || {};
  /* the general effective date of a session's acts (91 days after sine die), where an official source has set it */
  R.GENERAL = { "2025R": "2025-08-05" };
  R.facts = (k) => FACTS()[C().key(k)] || null;
  const factSrc = (k) => ids(C().ref(k), "derived:bill-facts");
  const sentence = (s) => { const t = String(s || "").trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; };
  /* {text, d, how, src, unknown}: when an act takes effect, or null for a bill that is not an act */
  R.effective = (k) => {
    const st = C().stages(k);
    if (!st.act) return null;
    const f = R.facts(k);
    if (!f) return { text: "Unknown", src: ids(C().ref(k)), unknown: true };
    if (f.ec) {
      if (f.ec.on === "approval") return { text: `On approval, ${R.date(st.act.d)}`, d: st.act.d, how: `${f.ec.sec}, emergency clause`, src: factSrc(k), approval: true };
      if (f.ec.on) return { text: R.date(f.ec.on), d: f.ec.on, how: `${f.ec.sec}, emergency clause`, src: factSrc(k) };
      return { text: "Unknown", how: `${f.ec.sec}, emergency clause`, src: factSrc(k), unknown: true };
    }
    if (f.eff) {
      if (f.eff.on) return { text: R.date(f.eff.on), d: f.eff.on, how: `${f.eff.sec}, effective date`, src: factSrc(k) };
      return { text: "See the act", how: `${f.eff.sec}: ${sentence(f.eff.words)}`, src: factSrc(k), words: true };
    }
    const g = R.GENERAL[sessOf(k)];
    if (g) return { text: R.date(g), d: g, how: "General effective date", src: ids(factSrc(k), "derived:general-effective"), general: true };
    return { text: "Unknown", src: factSrc(k), unknown: true };
  };
  /* {text, sec, src}: whether an act carries an emergency clause, or null for a bill that is not an act */
  R.ec = (k) => {
    if (!C().stages(k).act) return null;
    const f = R.facts(k);
    if (!f) return { text: "Unknown", src: ids(C().ref(k)), unknown: true };
    return f.ec ? { text: "Yes", sec: f.ec.sec, src: factSrc(k), yes: true } : { text: "No", src: factSrc(k) };
  };
  /* the bill's full title from its text, for the summary line; else none */
  R.summary = (k) => { const f = R.facts(k); return f && f.title ? { text: C().niceTitle(sentence(f.title)), src: factSrc(k) } : null; };
  /* an act's number: the record's, or the one in the act's own name ("Act 12"); null when the record has none yet */
  R.actNumber = (act) => (act ? act.n || (String(act.text || "").match(/^Act\s+(\d+)/) || [])[1] || null : null);

  /* ---------- outcome and movement ---------- */
  const CH = { H: "House", S: "Senate" };
  const chambers = (k) => { const b = C().bill(k); const a = b && b.chamber === "S" ? "S" : "H"; return [CH[a], CH[a === "S" ? "H" : "S"]]; };
  /* {group: law|died|open, text, src} */
  R.outcome = (k) => {
    const r = C().railOf(k), st = r.st;
    if (st.act) return { group: "law", text: "Became law", src: st.act.src };
    if (st.end) return { group: "died", text: st.end.text, d: st.end.d, src: st.end.src };
    return { group: "open", text: r.cap ? r.cap.text : "No action in the record yet", src: r.src };
  };
  /* where a bill stands now, in words, for a snapshot */
  R.standing = (k) => { const r = C().railOf(k); return { text: r.cap ? r.cap.text : "No action in the record yet", src: r.src, tone: r.cap ? r.cap.tone : "" }; };
  const MOVE = {
    filed: () => "Filed", committee: (a) => `Sent to a ${a} committee`, first: (a) => `Passed the ${a}`,
    committee2: (a, z) => `Sent to a ${z} committee`, second: (a, z) => `Passed the ${z}`, governor: () => "Sent to the Governor",
  };
  /* what moved after a day, through today: [{d, text, src}], newest first */
  R.moves = (k, since) => {
    const st = C().stages(k), [a, z] = chambers(k), out = [];
    for (const col of Object.keys(MOVE)) if (st[col] && st[col].d > since) out.push({ d: st[col].d, text: MOVE[col](a, z), src: st[col].src, rank: 1, ...(col === "filed" ? { filed: true } : {}) });
    /* a bill the stage record does not hold yet (a new filing): its filing day from the session's catalog */
    const bb = C().bill(k);
    if (!st.filed && bb && bb.filed && bb.filed > since && bb.filed <= today()) out.push({ d: bb.filed, text: "Filed", src: ids(C().ref(k)), rank: 1, filed: true });
    if (st.act && st.act.d > since) { const n = R.actNumber(st.act); out.push({ d: st.act.d, text: n ? `Became Act ${n}` : "Became law", src: st.act.src, rank: 3, law: true }); }
    if (st.end && st.end.d > since) out.push({ d: st.end.d, text: st.end.text, src: st.end.src, rank: 3 });
    C().amendmentsOf(k).forEach((am) => {
      if (am.d <= since) return;
      const num = String(am.des).replace(/^[A-Z]+/, "");
      out.push({ d: am.d, text: `${am.chamber} amendment ${num} filed${am.status && am.status !== "Filed" ? ` (${am.status.toLowerCase()})` : ""}`, src: ids(am.src), rank: 2, amend: true });
    });
    return out.sort((x, y) => (x.d < y.d ? 1 : x.d > y.d ? -1 : y.rank - x.rank));
  };

  /* the bill's sponsor (W105D). The lane's own answer first (C.sponsor: the bill record, its lead sponsor, the college
     record); then whatever the record carries: a sponsor list's primary, the primary sponsor, and for a bill a committee
     filed, filed_by. null only when the record names nobody */
  const who = (x) => (typeof x === "string" ? x.trim() : x && typeof x === "object" ? String(x.display_name || x.full_name || x.name || "").trim() : "");
  R.sponsor = (k) => {
    const c = C(), sp = db(() => c.sponsor(k), null);
    /* a member's name arrives bound with no-break spaces; a report's narrow Sponsor column wraps it between words */
    if (sp && sp.text) return { ...sp, text: String(sp.text).replace(/\u00a0/g, " ").replace(/^(Rep\.|Sen\.) /, "$1\u00a0") };
    const b = db(() => c.bill(k), null) || {}, info = db(() => c.info(k), null) || {};
    const list = Array.isArray(b.sponsors) ? b.sponsors : [];
    const lead = list.find((x) => x && typeof x === "object" && (x.sponsor_type === "primary" || x.primary)) || list[0];
    const text = who(b.sponsor) || who(b.lead_sponsor) || who(b.primary_sponsor) || who(lead) || who(b.filed_by) || who(info.sponsor) || who(info.filed_by);
    return text ? { text, src: ids(c.ref(k)) } : null;
  };

  /* W105D (#104): Position and Priority set from the report. The stances a report offers, then Clear; the write goes
     through the Bills lane (B.setMine merges into the bill's review, so its note, sections and marked lines stay;
     B.setPriority), which saves to the organization and tells every page (bills:review) */
  R.STANCES = ["Support", "Oppose", "Neutral", "Monitor", "Amend"];
  R.canSet = () => { const BB = B(); try { return !!(BB && BB.setMine && BB.setPriority && SG.canWrite() && BB.canWrite()); } catch (e) { return false; } };
  R.setPosition = (k, action) => {
    const BB = B(), b = C().bill(k);
    if (!b || !R.canSet()) return null;
    return BB.setMine(b, { action: action && R.STANCES.concat(BB.ACTIONS || []).includes(action) && action !== "No action" ? action : null });
  };
  R.setPriority = (k, v) => {
    const BB = B(), b = C().bill(k);
    if (!b || !R.canSet()) return false;
    BB.setPriority(b, BB.PRI_RANK && BB.PRI_RANK[v] ? v : "");
    return true;
  };

  /* our position on a bill: the reader's own review (Bills), never a teammate's */
  R.position = (k) => {
    const b = C().bill(k), BB = B();
    const m = b && BB ? db(() => BB.mine(b), null) : null;
    return m && m.action && m.action !== "No action" ? { text: m.action, src: ["setting:bill-review"] } : { text: "No position set", src: ["setting:bill-review"], none: true };
  };

  /* the organization's priority on a bill (Bills): Top, High or Watch; none is a blank cell and sorts last */
  R.priority = (k) => {
    const b = C().bill(k), BB = B();
    const p = b && BB && BB.priority ? db(() => BB.priority(b), "") : "";
    return p ? { text: BB.priorityLabel(p), v: p, rank: BB.PRI_RANK[p], src: ["setting:bill-priority"] } : { text: "", v: "", rank: 4, none: true };
  };

  /* Votes needed: the House and Senate votes an Arkansas bill needs to pass, by the Count page's rule
     (SG.lane.count.billThreshold), and the separate two-thirds roll call when it carries an emergency clause.
     "51 / 18", "75 / 27 (3/4)", "51 / 18 (carve-out)", each with " · EC 67 / 24" when it declares an emergency.
     null when the count lane is not loaded or the bill is not an Arkansas bill */
  R.threshold = (k) => {
    const L = SG.lane && SG.lane.count;
    if (!L || typeof L.billThreshold !== "function") return null;
    const key = C().key(k);
    const rec = db(() => B().get(key), null) || { ...(C().bill(k) || {}), key };
    const t = db(() => L.billThreshold(rec), null);
    if (!t || !t.pass || !Number.isInteger(t.pass.H) || !Number.isInteger(t.pass.S)) return null;
    const pass = `${t.pass.H} / ${t.pass.S}${t.kind === "three-fourths" ? " (3/4)" : t.carve ? " (carve-out)" : ""}`;
    const ec = t.ec ? `EC ${t.ec.H} / ${t.ec.S}` : "";
    return { text: ec ? `${pass} · ${ec}` : pass, pass, ec, kind: t.kind, carve: !!t.carve, how: t.pass.label, src: ids(t.pass.src, t.ec ? t.ec.src : null, C().ref(k)) };
  };

  /* a draft's tracked stakeholder positions in one line, opposition first so it is never missed: "3 stances · 1 oppose · 1 support". null when no position is tracked */
  const STANCE_WORDS = [["oppose", "oppose"], ["support", "support"], ["conditional", "support with changes"], ["neutral", "neutral"], ["monitoring", "monitoring"]];
  R.stanceSum = (t) => {
    if (!t || !t.total) return null;
    const n = (k) => Number(t[k]) || 0;
    const parts = STANCE_WORDS.filter(([k]) => n(k)).map(([k, w]) => `${n(k)} ${w}`);
    const lead = STANCE_WORDS.map(([k]) => k).find((k) => n(k) && k !== "neutral" && k !== "monitoring") || "";
    return { total: t.total, oppose: n("oppose"), support: n("support"), conditional: n("conditional"), neutral: n("neutral"), monitoring: n("monitoring"),
      lead, text: [`${t.total} ${t.total === 1 ? "stance" : "stances"}`, ...parts].join(" · ") };
  };

  /* ---------- links: a recipient has no login, so a report links directly to the official ArkLeg PDF ---------- */
  /* the official PDF on arkleg.state.ar.us (act PDF when enacted, else bill FTPDocument PDF; never Bills/Detail). */
  R.publicUrl = (k) => {
    const c = C(), key = c.key(k);
    const own = c.actPdf(key) || c.pdf(key);
    if (own) return own;
    const [s, id] = key.split(":");
    if (!/^\d{4}(?:R|F|S\d+)$/.test(s || "") || !/^[A-Z]{1,4}\d{1,5}$/.test(id || "")) return "";
    return `https://www.arkleg.state.ar.us/Home/FTPDocument?path=${encodeURIComponent(`/Bills/${s}/Public/${id}.pdf`)}`;
  };

  R.draftRoom = () => [];
  /* one draft as a plain line, for the email and the clipboard */
  R.draftLine = (x) => [`Rev ${x.rev}`, x.catches, x.stances ? x.stances.text : "", x.release ? `${x.release.text} ${x.release.who}${x.release.whoDemo && !x.demo ? " (Demo)" : ""}` : "", x.release ? x.release.ahead : ""].filter(Boolean).join(", ");

  /* ---------- the brief's proof under each bill: next week's calendar, review answers, clips ---------- */
  const mmss = (ms) => { const t = Math.max(1, Math.round((Number(ms) || 0) / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
  /* {key: [{d, text, floor, route, src}]}: the bills on a committee agenda or floor calendar from today through seven days
     out, read from the posted agendas (SG.db hearings); a bill from another session never matches the core one */
  R.upcoming = () => {
    const now = SG.clock.now(), out = new Map();
    const core = db(() => window.__DATA__.state.session.code, "");
    const hs = db(() => SG.db.hearings({ from: new Date(now - 864e5).toISOString(), to: new Date(now + 8 * 864e5).toISOString() }), []) || [];
    for (const h of hs) {
      if (h.status !== "upcoming" || !h.date || h.date < today()) continue;
      const full = db(() => SG.db.hearing(h.hearing_id), null);
      if (!full) continue;
      const bills = new Set((full.bills_record || []).map((x) => `${core}:${String(x).toUpperCase()}`));
      for (const it of (full.agenda && full.agenda.items) || []) {
        if (!it || !it.bill) continue;
        if (it.bill_ref) bills.add(C().key(it.bill_ref));
        else if (!it.session || it.session === core) bills.add(`${core}:${String(it.bill).toUpperCase()}`);
      }
      const at = [h.title, C().short(h.date), h.when_label].filter(Boolean).join(", ");
      for (const key of bills) {
        if (!out.has(key)) out.set(key, []);
        out.get(key).push({ d: h.date, text: at, floor: /floor/i.test(h.title || ""), route: h.route, src: ids(h.src, h.when_src, (h.scheduled || {}).src) });
      }
    }
    return out;
  };
  /* review answers on a bill: expert feedback (SG.lane.feedback) and Send for review (the college desk), with who is
     still to answer. {text, asked, waiting, src} or null */
  R.review = (k, sends) => {
    if (!can("feedback")) return null;
    const key = C().key(k), F = SG.lane && SG.lane.feedback, tally = new Map(), src = [];
    let asked = 0, waiting = 0;
    const add = (label) => tally.set(label, (tally.get(label) || 0) + 1);
    for (const r of (F ? db(() => F.forBill(key), []) : []) || []) {
      const c = db(() => F.counts(r), null);
      if (!c) continue;
      asked += c.asked; if (!r.closed) waiting += c.asked - c.answered;
      F.STANCES.forEach((x) => { for (let i = 0; i < (c.stances[x.value] || 0); i++) add(x.label); });
      src.push(db(() => F.src(r), null));
    }
    for (const s of (sends || db(() => C().sends(), []) || []).filter((x) => (x.keys || []).includes(key))) {
      asked++;
      const a = s.answers && s.answers[key];
      if (a && a.a) add(a.a); else waiting++;
      src.push(s.src);
    }
    if (!asked) return null;
    const parts = [...tally.entries()].map(([l, x]) => `${x} ${l}`);
    if (waiting) parts.push(`${waiting} waiting`);
    return { text: parts.join(", "), asked, waiting, answered: asked - waiting, src: ids(...src.filter(Boolean)) };
  };
  /* the clips on a bill: the reader's own saved clips first, then the record's moments; {href, len, where, d, src} */
  const clipIndex = () => {
    const by = new Map();
    if (!can("clips")) return by;
    const push = (ref, x) => { if (!by.has(ref)) by.set(ref, []); if (!by.get(ref).some((y) => y.id === x.id)) by.get(ref).push(x); };
    const one = (m, cut, src) => ({ id: m.id, href: `#/clip/${encodeURIComponent(String(m.id).replace(/^moment:/, ""))}`, len: mmss(cut || m.dur_ms), where: m.hearing_title || "", d: String(m.at || "").slice(0, 10), src: ids(src || m.src) });
    for (const x of db(() => SG.lane.team.clips(), []) || []) if (x && x.moment) for (const ref of x.moment.bills || []) push(ref, one(x.moment, x.cut, x.src));
    const all = db(() => SG.db.moments({}), []) || [];
    for (const m of (db(() => SG.db.clipOrder(all), null) || all)) if (!m.procedural) for (const ref of m.bills || []) push(ref, one(m));
    return by;
  };
  R.BRIEF_STMT = "Here is what changed on the bills we follow since our last update: what needs a decision, what moved, and what is on next week's calendar.";

  /* ---------- the model: what any output draws ---------- */
  const actN = (k) => { const n = R.actNumber(C().stages(k).act); return n ? Number(n) : Infinity; };
  const byId = (x, y) => x.id.localeCompare(y.id, "en", { numeric: true });
  const OUT_GROUPS = [{ id: "law", name: "Became law" }, { id: "died", name: "Did not pass" }, { id: "open", name: "No final action in the record" }];

  /* a resolution: HR, SR, HJR, SJR, HCR, SCR, HMR, SMR */
  R.isRes = (k) => { const b = C().bill(k) || {}; return !!b.resolution || /^[HS][JCM]?R\d/.test(C().key(k).split(":")[1] || ""); };
  /* the day a session adjourned sine die: data/sessions.json, else the day the record shows bills "Died at sine die" */
  const SINE = {};
  R.sineDie = (code) => {
    const s = known().find((x) => x.code === code) || {};
    if (s.adjourned) return { d: s.adjourned, src: ["derived:session-dates"] };
    if (SINE[code] !== undefined) return SINE[code];
    const by = {};
    for (const k of every()) {
      if (sessOf(k) !== code) continue;
      const e = db(() => C().stages(k).end, null);
      if (e && /sine die/i.test(e.text || "") && e.d) (by[e.d] = by[e.d] || []).push(k);
    }
    const top = Object.entries(by).sort((a, b) => b[1].length - a[1].length)[0];
    return (SINE[code] = top ? { d: top[0], src: ids(...top[1].slice(0, 3).map((k) => C().ref(k))), n: top[1].length } : null);
  };
  /* the last day anything happened to a bill */
  const lastDay = (k) => Object.values(C().stages(k) || {}).map((x) => (x && typeof x === "object" ? x.d : x)).filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d || "")).sort().pop() || "";

  const draftWords = (x) => (x.rows.some((d) => d.stances) ? "your drafts, stakeholder positions and guest releases in StateGov" : "your drafts and guest releases in StateGov");

  // Only shared desk reviews. No personal annotations, client notes or draft decisions.
  const reviewLines = (desk, key, own) => {
    const bill = desk.bill(key), labels = { support: "Support", oppose: "Oppose", monitor: "Monitor", amend: "Amend", neutral: "Neutral", refer: "Refer" };
    return Object.entries(bill.reviews || {}).filter(([id]) => !own || id === desk.me()?.userId)
      .map(([, r]) => {
        const sections = (r.sections || []).map(id => desk.sectionName(id)).filter(Boolean);
        const what = [labels[r.recommendation], r.status === "needs_discussion" ? "Discuss" : "",
          sections.length ? "Proposed for " + sections.join(", ") : "", (r.note || "").trim()].filter(Boolean);
        if (!what.length && r.status === "reviewed") what.push("No recommendation");
        if (!what.length) return "";
        const day = r.at && desk.centralDay(r.at);
        return [r.by?.name || "Reviewer", day ? R.date(day) : "", ...what].filter(Boolean).join(" · ");
      }).filter(Boolean);
  };
  R.model = (raw) => {
    const v = raw && raw.colsOn ? raw : R.norm(raw);
    const c = C(), brand = R.brand(), w = R.words();
    const scopes = R.scopes();
    const picked = R.picked(v);
    const scope = picked.length === 1 ? picked[0] : null;
    const isEvery = v.scope === "every";
    /* two or more lists, fewer than all: the report's own set */
    const some = picked.length > 1 && picked.length < scopes.length ? picked : null;
    const sessions = R.sessionOpts(v);
    const session = v.kind === "final" && v.session === "all" ? R.current() : v.session;
    const sessName = R.sessName(session);
    const desk = SG.lane.desk;
    const committeeLists = v.committee && !R.pick(v) && v.scope !== "every"
      ? scopes.filter((s) => c.list(s.id)?.scope !== "private").map((s) => s.id) : null;
    const reportLists = new Set(committeeLists || R.pick(v) || scopes.map((s) => s.id));
    const all = v.committee && (v.lost || !desk?.live()) ? [] : R.keysOf(committeeLists || v);
    const keys = session === "all" ? all : all.filter((k) => sessOf(k) === session);
    const scopeName = R.scopeName(v);
    const scopeOn = scope ? "on this watch list" : isEvery ? "that StateGov tracks" : some ? "on these watch lists" : "on your watch lists";
    const moving = R.moving(v.kind);
    const dropped = new Set(v.drop);
    const billNotes = v.committee ? v.notes : SG.store.clientNotes.forScope(v.noteScope, v.notes);

    const row = (k) => {
      const b = c.bill(k) || {};
      const sp = R.sponsor(k);
      const out = R.outcome(k), eff = R.effective(k), ec = R.ec(k), act = c.stages(k).act, an = R.actNumber(act);
      const status = moving || out.group === "open" ? R.standing(k) : { text: out.text, src: out.src, tone: out.group };
      const actUrl = act ? c.actPdf(k) : null;
      const day = out.d || (act && act.d) || lastDay(k);
      return {
        k, key: c.key(k), id: b.id || c.key(k).split(":")[1], title: c.title(k), src: ids(c.ref(k)), left: dropped.has(c.key(k)), res: R.isRes(k),
        app: c.route(k), pub: R.publicUrl(k), pdf: act ? actUrl || c.pdf(k) : c.pdf(k), pdfLabel: act && actUrl ? "Act text (PDF)" : "Bill text (PDF)",
        recommendations: v.committee ? reviewLines(desk, c.key(k), v.member) : [],
        summary: v.summary ? R.summary(k) : null, note: billNotes[c.ref(k)] || "", impact: v.kind === "weekly" ? v.impact[c.key(k)] || "" : "", out,
        moves: moving ? R.moves(k, v.since) : [],
        cells: {
          status,
          act: act ? (an ? { text: String(an), full: `Act ${an}`, href: actUrl, src: act.src } : { text: "Unknown", full: "", src: act.src, unknown: true }) : null,
          actDate: act ? { text: R.date(act.d), src: act.src } : null,
          effective: eff, ec: ec ? { ...ec, text: ec.yes ? `Yes, ${ec.sec}` : ec.text } : null,
          when: day ? { text: R.date(day), src: out.src || ids(c.ref(k)) } : null,
          session: { text: R.sessName(sessOf(k)), src: ids(c.ref(k)) },
          sponsor: sp ? { text: sp.text, src: sp.src } : null,
          position: R.position(k),
          ...(v.committee ? {
            decision: { text: B().deskStance(b) || "No position", src: desk.CALL_SRC },
            referral: desk.sectionStatus(c.key(k)) || { text: "No referral", src: desk.CALL_SRC },
          } : {}),
          priority: R.priority(k),
          threshold: v.colsOn.includes("threshold") ? R.threshold(k) : null,
        },
      };
    };
    let rows = keys.map(row);
    const lastMove = (r) => (r.moves[0] ? r.moves[0].d : "");
    if (v.kind === "snapshot") rows = rows.filter((r) => r.moves.length);
    if (moving) rows.sort((x, y) => (lastMove(x) < lastMove(y) ? 1 : lastMove(x) > lastMove(y) ? -1 : byId(x, y)));
    else if (v.kind === "final") rows.sort((x, y) => actN(x.k) - actN(y.k) || byId(x, y));
    else rows.sort(byId);
    const preN = rows.length;
    if (v.pri !== "all") rows = rows.filter((r) => R.priKeep(v.pri, r));
    /* the priority filter, not the list, left the report empty */
    const priOut = !!preN && !rows.length;
    if (v.sort === "priority") rows.sort((x, y) => x.cells.priority.rank - y.cells.priority.rank);
    /* Alphabetical: by the title the page shows (the plain caption where there is one), then by number */
    else if (v.sort === "alpha") {
      const shown = (r) => db(() => SG.db.plainCaption(c.bill(r.k)), "") || r.title;
      rows.sort((x, y) => R.alpha(shown(x), shown(y)) || byId(x, y));
    }
    /* what the report holds: a bill the reader left out stays on screen, greyed, and nowhere else */
    const inn = rows.filter((r) => !r.left);

    const extra = R.colsFor(v.kind).filter((x) => v.colsOn.includes(x.id) && !(v.committee && x.id === "position"));
    if (v.committee) extra.push({ id: "decision", label: "Committee position" }, { id: "referral", label: "Section referral" });
    const sec = (id, name, list, cols, o = {}) => ({ id, name, rows: list, n: list.filter((r) => !r.left).length, cols: [...cols, ...extra.filter((x) => !cols.some((y) => y.id === x.id))], pre: o.pre || [], intro: o.intro || "", src: o.src, none: o.none || "" });
    const facts = R.facts;
    const general = R.GENERAL[session];
    const sine = v.kind === "final" ? R.sineDie(session) : null;
    let groups, factRows = [], fresh = [], freshAll = 0, brief = null, briefN = null, drafts = null, draftsAll = [];
    /* a bill that moved: any step since the cutoff. The weekly report lists a bill filed this week under Newly filed, so
       there it counts as moved only for a step past its filing; the tally and the Moved section count the same bills */
    let moved = (r) => r.moves.length > 0;
    /* When filtered to one or a subset of watch lists, keep Newly filed within those lists so bills on other lists never leak in */
    const scopedIds = scope ? new Set([scope.id]) : some ? new Set(some.map((s) => s.id)) : null;
    const canRel = v.kind === "weekly" && !v.committee && !scopedIds && R.canRelate();
    if (v.kind === "final") {
      const law = rows.filter((r) => r.out.group === "law");
      const read = (r) => facts(r.k);
      groups = [
        R.secOn(v, "ec") && sec("ec", "Acts with emergency clauses or effective dates", law.filter((r) => { const f = read(r); return f && (f.ec || f.eff); }), [COL("effective")], { pre: [COL("act")] }),
        R.secOn(v, "general") && sec("general", "Acts without emergency clauses", law.filter((r) => { const f = read(r); return f && !f.ec && !f.eff; }), [COL("actDate")], { pre: [COL("act")],
          intro: general ? `In effect 91 days after the session adjourned sine die, on ${R.date(general)}.` : "In effect 91 days after the session adjourns sine die." }),
        R.secOn(v, "other") && sec("other", "Other acts", law.filter((r) => !read(r)), [COL("actDate")], { pre: [COL("act")] }),
        R.secOn(v, "res") && sec("res", "Resolutions", rows.filter((r) => r.res && r.out.group !== "law"), [COL("status", "Action"), COL("when")]),
        R.secOn(v, "notlaw") && sec("notlaw", "Bills that did not become law", rows.filter((r) => !r.res && r.out.group !== "law"), [COL("status")]),
      ].filter(Boolean);
      if (R.secOn(v, "facts") && rows.length) {
        const sm = known().find((x) => x.code === session) || {};
        const nb = inn.filter((r) => !r.res).length, nl = inn.filter((r) => r.out.group === "law").length, nr = inn.filter((r) => r.res).length;
        factRows = [
          sm.convened && { label: "Convened", text: R.date(sm.convened), src: ["derived:session-dates"] },
          sine && { label: "Adjourned sine die", text: R.date(sine.d), src: sine.src },
          general && { label: "Acts without an emergency clause take effect", text: R.date(general), src: ["derived:general-effective"] },
          { label: isEvery ? "Bills StateGov tracks" : `Bills ${scopeOn}`, text: nb.toLocaleString("en-US"), src: ids(...inn.slice(0, 40).map((r) => r.src).flat()) },
          { label: "Became Acts", text: nl.toLocaleString("en-US"), src: ["derived:college-stages"] },
          nr && { label: "Resolutions", text: nr.toLocaleString("en-US"), src: ["derived:college-stages"] },
        ].filter(Boolean);
      }
    } else if (v.kind === "weekly") {
      const isNew = R.secOn(v, "new");
      if (isNew) {
        const memo = {};
        const keysNew = scopedIds || v.committee
          ? keys.filter((k) => { const b = c.bill(k); return !!b && b.filed > v.since && b.filed <= today(); })
          : R.filings(v.since, session);
        /* newest filing first, then by number */
        fresh = keysNew.map((k) => ({ ...row(k), filed: (c.bill(k) || {}).filed || "",
          lists: c.listsOf(k).filter((l) => reportLists.has(l.id)),
          rel: canRel ? R.relevance(k, memo) : [] }))
          .sort((x, y) => (x.filed < y.filed ? 1 : x.filed > y.filed ? -1 : byId(x, y)));
        if (v.pri !== "all") fresh = fresh.filter((r) => R.priKeep(v.pri, r));
        freshAll = fresh.length;
        if (v.newRel && canRel) fresh = fresh.filter((r) => r.rel.length || r.lists.length);
      }
      const freshKeys = new Set(fresh.map((r) => r.key));
      moved = (r) => r.moves.length > 0 && (!freshKeys.has(r.key) || r.moves.some((x) => !x.filed));
      const sessWords = session === "all" ? "" : ` in the ${sessName}`;
      const span = `from ${R.date(v.committee && desk?.live() ? desk.week(today()).from : v.since)} through ${R.date(today())}`;
      groups = [
        isNew && sec("new", "Newly filed this week", fresh, [], {
          intro: freshAll ? (scopedIds || v.committee
            ? `${v.pri === "all" ? "Bills" : "Bills matching the priority filter"} ${scopeOn} filed${sessWords} ${span}.`
            : `${v.pri === "all" ? "Every bill filed" : "Filings matching the priority filter"}${sessWords} ${span}, on a list or not.${v.newRel && canRel ? " Only the ones whose titles match a list's goals, and any already on a list." : ""}`) : "",
          none: !freshAll ? (scopedIds || v.committee
            ? (v.pri === "all" ? `No bills ${scopeOn} were filed${sessWords} ${span}.` : `No filings ${scopeOn} matched the priority filter ${span}.`)
            : (v.pri === "all" ? `No bills were filed${sessWords} ${span}.` : `No filings matched the priority filter ${span}.`))
            : !fresh.length ? `${freshAll.toLocaleString("en-US")} ${freshAll === 1 ? "bill was" : "bills were"} filed${sessWords} ${span}. None of their titles match a list's goals.` : "" }),
        R.secOn(v, "moved") && sec("moved", "Moved this week", rows.filter(moved), []),
        R.secOn(v, "still") && sec("still", "No movement this week", rows.filter((r) => !r.moves.length), []),
      ].filter(Boolean);
      groups.forEach((g) => { g.cols = extra; });
    } else if (v.kind === "brief") {
      const up = R.upcoming(), sends = db(() => C().sends(), []) || [], clips = clipIndex();
      rows.forEach((r) => { r.next = up.get(r.key) || []; r.review = R.review(r.k, sends); r.clips = (clips.get(`bill:${r.key}`) || []).slice(0, 2); r.brief = true; });
      /* only a bill still open can need a decision; each bill sits in one bucket, the first that holds it: a decision, a change, next week's calendar, else unchanged */
      const needs = (r) => r.out.group === "open" && r.cells.position.none && ((r.review && (r.review.waiting || r.review.answered)) || r.next.some((x) => x.floor));
      const dec = rows.filter(needs), taken = new Set(dec.map((r) => r.key));
      const chg = rows.filter((r) => !taken.has(r.key) && r.moves.length); chg.forEach((r) => taken.add(r.key));
      const nxt = rows.filter((r) => !taken.has(r.key) && r.next.length); nxt.forEach((r) => taken.add(r.key));
      const rest = rows.filter((r) => !taken.has(r.key));
      groups = [
        R.secOn(v, "decision") && sec("decision", "Needs decision", dec, [], { none: dec.length ? "" : "No bill waits on a decision." }),
        R.secOn(v, "changed") && sec("changed", `Changed since ${R.date(v.since)}`, chg, [], { none: chg.length ? "" : `No other bill changed since ${R.date(v.since)}.` }),
        R.secOn(v, "next") && sec("next", "Next week", nxt, [], { none: nxt.length ? "" : "No other bill is on a posted agenda or calendar for the next seven days." }),
      ].filter(Boolean);
      groups.forEach((g) => { g.cols = extra; });
      if (R.secOn(v, "still")) {
        const inStill = rest.filter((r) => !r.left);
        brief = { rows: rest, n: inStill.length, text: `${inStill.length.toLocaleString("en-US")} ${inStill.length === 1 ? "bill" : "bills"} unchanged since ${R.date(v.since)}`,
          src: ids("derived:college-stages", ...inStill.slice(0, 30).map((r) => r.src)) };
      }
      draftsAll = R.draftRoom();
      if (R.secOn(v, "drafts") && draftsAll.length) drafts = { rows: draftsAll, n: draftsAll.length, src: ids(...draftsAll.map((x) => x.src)) };
      briefN = { dec: dec.filter((r) => !r.left).length, chg: chg.filter((r) => !r.left).length, nxt: nxt.filter((r) => !r.left).length, still: rest.filter((r) => !r.left).length };
    } else {
      const cols = extra;
      if (v.group === "outcome") groups = OUT_GROUPS.map((g) => ({ name: g.name, tone: g.id, rows: rows.filter((r) => r.out.group === g.id) }));
      else if (v.group === "priority") groups = [{ v: "top", name: "Top priority" }, { v: "high", name: "High priority" }, { v: "watch", name: "Watch" }, { v: "", name: "No priority" }].map((p) => ({ name: p.name, rows: rows.filter((r) => r.cells.priority.v === p.v) }));
      else if (v.group === "position") groups = [...B().ACTIONS.filter((a) => a !== "No action"), "No position set"].map((p) => ({ name: p, rows: rows.filter((r) => r.cells.position.text === p) }));
      else groups = [{ name: "", rows }];
      groups.forEach((g) => { g.n = g.rows.filter((r) => !r.left).length; g.pre = []; g.intro = ""; g.cols = g.tone === "law" ? cols.filter((x) => x.id !== "status") : cols; });
    }
    // Group the enabled sections, keeping their columns and bill order. Count each bill
    // once per section even when it belongs to several lists.
    const onLists = new Map();
    if (v.group === "scope") {
      if (brief) groups.push(sec("still", `Unchanged since ${R.date(v.since)}`, brief.rows, []));
      const ordered = c.sortedLists(v.listOrder).filter((l) => reportLists.has(l.id));
      const membership = new Map();
      for (const list of ordered) {
        for (const key of new Set([...list.keys, ...(list.past || [])])) {
          if (!membership.has(key)) membership.set(key, []);
          membership.get(key).push(list);
        }
      }
      // Weekly filings and Every bill can include bills outside the selected lists.
      const other = { name: "Not on a watch list" };
      const buckets = new Map([...ordered, other].map((list) => [list, new Map()]));
      const seen = new Set();
      for (const section of groups) {
        for (const row of section.rows) {
          const lists = membership.get(row.key) || [other];
          if (lists.length > 1) onLists.set(row.key, lists.map((l) => l.name));
          if (v.once === true && seen.has(row.key)) continue;
          seen.add(row.key);
          for (const list of lists) {
            const bucket = buckets.get(list);
            if (!bucket.has(section)) bucket.set(section, {
              ...section, listName: list.name, name: [list.name, section.name].filter(Boolean).join(" · "),
              src: ids(list.src, section.src), rows: [], n: 0, intro: "",
            });
            const group = bucket.get(section);
            group.rows.push(row);
            if (!row.left) group.n++;
            if (v.once === true) break;
          }
        }
      }
      if (seen.size) groups = [...buckets.values()].flatMap((bucket) => [...bucket.values()]);
    }
    // A brief shares counts for unchanged bills, never their notes or review details.
    // Keep the bill links available only in the editor's expandable summary.
    const unchanged = brief;
    if (brief && v.group === "scope") {
      for (const g of groups.filter((g) => g.id === "still")) {
        g.unchanged = { rows: g.rows, n: g.n, src: g.src, text: g.name + " (" + g.n + ")" };
        g.rows = [];
      }
      brief = null;
    }
    const multi = inn.filter((r) => onLists.has(r.key)).length;
    groups = groups.filter((g) => g.rows.length || g.none || g.unchanged?.n);
    if (v.kind === "brief" && !rows.length) groups = [];

    const law = inn.filter((r) => r.out.group === "law");
    const died = inn.filter((r) => r.out.group === "died").length, open = inn.filter((r) => r.out.group === "open").length;
    const movedN = inn.filter(moved).length;
    const tally = v.kind === "final" ? [] : briefN ? [
      { n: briefN.dec, label: briefN.dec === 1 ? "needs a decision" : "need a decision", tone: "" },
      { n: briefN.chg, label: "changed", tone: "" },
      { n: briefN.nxt, label: "on next week's calendar", tone: "" },
      { n: briefN.still, label: "unchanged", tone: "" },
    ].filter((t, i) => i === 0 || t.n) : moving ? [
      { n: movedN, label: movedN === 1 ? "bill moved" : "bills moved", tone: "" },
      ...(v.kind === "snapshot" ? [{ n: multi, label: "on more than one list", tone: "", multi: true }] : []),
      { n: inn.reduce((a, r) => a + r.moves.filter((m) => m.law).length, 0), label: "became law", tone: "law" },
      { n: inn.reduce((a, r) => a + r.moves.filter((m) => m.amend).length, 0), label: "amendments filed", tone: "" },
      ...(v.kind === "weekly" && R.secOn(v, "new") ? [{ n: fresh.filter((r) => !r.left).length, label: "newly filed", tone: "", fresh: true }] : []),
      ...(v.kind === "weekly" ? [{ n: inn.length, label: `on the ${scope ? "watch list" : "watch lists"}`, tone: "", all: true }] : []),
    ].filter((t, i) => i === 0 || t.n) : [
      { n: inn.length, label: inn.length === 1 ? "bill" : "bills", tone: "" },
      { n: multi, label: "on more than one list", tone: "", multi: true },
      { n: law.length, label: "became law", tone: "law" },
      { n: died, label: "did not pass", tone: "died" },
      { n: open, label: "still open", tone: "" },
    ].filter((t, i) => i === 0 || t.n);

    const kicker = v.member ? "Weekly member report" : v.committee ? "Weekly committee report" : v.kind === "brief" ? "Since last sent" : v.kind === "final" ? "End of session report" : v.kind === "weekly" ? "Weekly report" : v.kind === "snapshot" ? "Snapshot" : "Full list";
    const title = v.name || (v.kind === "brief" ? scopeName : v.kind === "final" ? sessName : v.kind === "weekly" ? scopeName : v.kind === "snapshot" ? `Changes since ${R.date(v.since)}` : scopeName);
    const sub = v.committee && desk?.live() ? [desk.weekLabel(desk.week(today())), sessName, `Prepared ${R.date(today())}`] : v.kind === "brief" ? [`Since ${R.date(v.since)}`, session === "all" ? "" : sessName, `Prepared ${R.date(today())}`].filter(Boolean) : v.kind === "weekly" ? [`${R.date(v.since)} to ${R.date(today())}`, session === "all" ? "" : sessName].filter(Boolean)
      : [v.kind === "list" ? "" : scopeName, v.kind === "final" ? "" : session === "all" ? (v.kind === "list" ? "All sessions" : "") : sessName, `Prepared ${R.date(today())}`].filter(Boolean);
    const stmt = v.committee && v.statement == null && !brand.statement ? { text: "", src: [], demo: false } : v.kind === "brief" && v.statement == null && !(brand.saved && brand.statement) ? { text: R.BRIEF_STMT, src: [], demo: false, def: true } : R.statement(v, brand);

    /* said plainly, above the bills: a session with no acts yet, a quiet week, and nothing to show */
    const notice = v.kind === "final" && inn.length && !law.length ? `No bill ${scopeOn} has become an act in the ${sessName} yet.`
      : v.committee ? "" : v.kind === "weekly" && inn.length && !movedN ? `Nothing ${scopeOn} moved in the last seven days.`
      : briefN && inn.length && !briefN.dec && !briefN.chg && !briefN.nxt ? `Nothing ${scopeOn} changed since ${R.date(v.since)}, and none is on next week's calendar.` : "";
    const empty = rows.length ? "" : priOut ? (v.pri === "action" ? `No bill ${scopeOn} needs action.` : `No bill ${scopeOn} has this priority.`) : v.kind === "brief" ? `No bills ${scopeOn} yet.` : v.kind === "snapshot" ? `No bill ${scopeOn} has changed since ${R.date(v.since)}.`
      : session !== "all" && session === R.live() ? `No bill ${scopeOn} has been filed for the ${sessName} yet.`
      : `No bills ${scopeOn}${session === "all" ? "" : ` are from the ${sessName}`}.`;

    const shown = groups.filter((g) => g.n || g.none);
    const cols = [...new Map(shown.flatMap((g) => [...g.pre, ...g.cols]).map((x) => [x.id, x])).values()];
    const srcs = [[v.kind === "final" ? "Status, Act numbers and act dates" : moving ? "Stage dates, amendments and status" : "Status and sponsors", "the Arkansas Legislature's bill records (arkleg.state.ar.us)"]];
    if (shown.some((g) => g.id === "ec" || g.id === "general")) srcs.push(["Emergency clauses and effective dates", "each act's own text as passed"]);
    if (shown.some((g) => g.id === "general") && general) srcs.push(["General effective date", "Arkansas Attorney General Opinion No. 2025-032 (91 days after the session adjourned)"]);
    if (factRows.some((f) => f.label === "Adjourned sine die") && sine && !sine.src.includes("derived:session-dates")) srcs.push(["Sine die", `the day the record shows ${sine.n} bills died at sine die`]);
    const notes = [];
    if (shown.some((g) => g.pre.some((x) => x.id === "act") && g.rows.some((r) => !r.left && r.cells.act && r.cells.act.unknown))) notes.push("Act Unknown: the bill became law and the record has not given it a number yet.");
    if (cols.some((x) => x.id === "actDate")) notes.push("Act date is the date the Legislature records for the act, the day it was signed or became law without a signature.");
    if (shown.some((g) => g.cols.some((x) => x.id === "effective") && g.rows.some((r) => !r.left && r.cells.effective && r.cells.effective.approval))) notes.push("On approval: the act took effect the day the Governor signed it, under its emergency clause.");
    if (shown.some((g) => g.cols.some((x) => x.id === "threshold") && g.rows.some((r) => !r.left && r.cells.threshold))) notes.push("Votes needed: House / Senate votes to pass (Ark. Const. art. 5, \u00a7 22; three-fourths for an appropriation under art. 5, \u00a7 39). EC: the separate two-thirds roll call for an emergency clause.");
    if (shown.some((g) => g.id === "new") && v.newRel && canRel) notes.push("Newly filed shows the bills whose titles share words with the goals of a watch list, and any already on one. It is a starting point, not a reading of each bill.");
    if (v.kind === "brief") {
      const pr = shown.flatMap((g) => g.rows.filter((r) => !r.left));
      if (pr.some((r) => r.next.length)) srcs.push(["Next week", "the committee agendas and floor calendars the Legislature posted"]);
      if (pr.some((r) => r.review)) srcs.push(["Review", "the answers your reviewers gave in StateGov"]);
      if (pr.some((r) => r.clips.length)) srcs.push(["Clips", "the chambers' hearing video"]);
      if (drafts) srcs.push(["Draft room", draftWords(drafts)]);
    }
    if (shown.some((g) => g.id === "new")) srcs.push(["Newly filed", scopedIds ? `bills ${scopeOn} filed in these seven days, and the day each was filed` : "every bill in the Legislature's record filed in these seven days, and the day it was filed"]);
    /* an empty report explains nothing it does not show */
    if (!inn.length && !fresh.some((r) => !r.left)) { notes.length = 0; srcs.length = 1; if (drafts) srcs.push(["Draft room", draftWords(drafts)]); }

    // A bill can appear in several sections. Count it once, including the brief's unchanged bills.
    const displayed = new Map(groups.flatMap(g => g.rows).concat(unchanged?.rows || []).map(r => [r.key, r]));
    const left = [...displayed.values()].filter(r => r.left).length;
    return { v, s: v, kind: v.kind, brief, drafts, draftsAll: draftsAll.length, lastSent: v.kind === "brief" ? R.lastSent(R.sentKey(v)) : null, session, sessName, sessions, scope, scopes, some, scopeName, scopeSummary: R.scopeSummary(v), isEvery, keys, rows, inn, groups, fresh, freshAll, canRel, facts: factRows, tally, cols, kicker, title, sub, statement: stmt, brand, srcs, notes, notice, empty, priOut, words: w,
      included: displayed.size - left, left, onLists, multi,
      demo: !!(brand.demo || (scope ? !scope.mine : some ? some.some((x) => !x.mine) : !isEvery && scopes.some((x) => !x.mine))) };
  };

  /* ---------- the email: the same report with inline styles, in a 640 px column ---------- */
  /* style="" text from {property: value}; a font stack's quotes become single quotes inside the attribute */
  const st = (o) => Object.entries(o).filter(([, v]) => v != null && v !== "").map(([k, v]) => `${k}:${String(v).replace(/"/g, "'")}`).join(";");
  /* ---------- the organization's email frame (platform /api/org/email-layout) ----------
     An organization can have its own frame for report emails: a colored column on the left with the firm name, its
     people and its logo, the report on the right, and a bar with the address and a link. The platform keeps it
     (stateleg-v2 email_layout.py) and draws the same frame around the Constant Contact draft; keep the two in step.
     Most organizations have none, and the email stays one column. */
  let layout = null;
  const HEX6 = /^#[0-9a-fA-F]{6}$/, HTTPS = /^https:\/\/[^\s"'<>\\]{1,490}$/;
  R.layout = () => layout;
  R.loadLayout = async () => {
    const P = SG.platform;
    const was = JSON.stringify(layout);
    if (!P || typeof P.signedIn !== "function" || !P.signedIn()) layout = null;
    else {
      const r = await P.get("/org/email-layout");
      const l = r && r.ok && r.body && r.body.layout;
      layout = l && l.kind === "sidebar" && HEX6.test(l.color) && HEX6.test(l.accent) ? l : null;
    }
    return JSON.stringify(layout) !== was;
  };
  R.mailHead = "<style>@media only screen and (max-width:620px){.sg-outer{padding:0!important}.sg-wrap{width:100%!important;max-width:100%!important}" +
    ".sg-side,.sg-main{display:block!important;width:auto!important}.sg-main{padding:24px 20px!important}}</style>";
  R.mailFrame = (l, inner) => {
    const T = R.tok();
    const url = (u) => (typeof u === "string" && HTTPS.test(u) ? u : "");
    const txt = { "font-family": T.frameFont, color: T.frameInk };
    const sub = st({ "font-family": T.frameFont, color: T.frameInk2, "font-size": "12px", "line-height": "17px" });
    const side = [];
    if (l.firm && l.firm.length) side.push(`<div style="${st({ ...txt, "font-size": "22px", "font-weight": "bold", "line-height": "28px", "letter-spacing": ".5px" })}">${l.firm.map(esc).join("<br>")}</div>` +
      `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td width="70" style="${st({ "border-bottom": `3px solid ${l.accent}`, "font-size": "1px", "line-height": "1px", "padding-top": "12px" })}">&nbsp;</td></tr></table>`);
    for (const p of l.people || []) {
      const photo = url(p.photo) ? `<img src="${esc(p.photo)}" width="120" height="120" alt="${esc(p.name)}" style="display:block;margin:0 auto 10px;width:120px;height:120px;border:0">` : "";
      side.push(`<div style="padding-top:30px">${photo}<div style="${st({ ...txt, "font-size": "14px", "font-weight": "bold", "line-height": "19px" })}">${esc(p.name)}</div>` +
        (p.title ? `<div style="${sub}">${esc(p.title)}</div>` : "") + (p.phone ? `<div style="${sub}">${esc(p.phone)}</div>` : "") + `</div>`);
    }
    if (l.logo && url(l.logo.src)) side.push(`<div style="padding-top:40px"><img src="${esc(l.logo.src)}" width="110" alt="${esc(l.logo.alt || "")}" style="display:block;margin:0 auto;width:110px;height:auto;border:0"></div>`);
    const bits = l.footer ? [esc(l.footer)] : [];
    if (l.link && url(l.link.href)) bits.push(`<a href="${esc(l.link.href)}" style="${st({ color: T.frameInk, "text-decoration": "none" })}">${esc(l.link.text || l.link.href)}</a>`);
    const foot = bits.length ? `<tr><td colspan="2" align="center" style="${st({ background: l.color, padding: "12px 24px", ...txt, "font-size": "13px", "line-height": "18px" })}">${bits.join("&nbsp;&nbsp;|&nbsp;&nbsp;")}</td></tr>` : "";
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="${st({ background: T.frameMat })}"><tr><td class="sg-outer" align="center" style="padding:24px 12px">` +
      `<table class="sg-wrap" role="presentation" width="800" cellpadding="0" cellspacing="0" border="0" style="${st({ width: "100%", "max-width": "800px", background: T.paper })}">` +
      `<tr><td class="sg-side" width="210" valign="top" align="center" style="${st({ background: l.color, padding: "36px 16px 28px 16px" })}">${side.join("")}</td>` +
      `<td class="sg-main" valign="top" style="${st({ padding: "36px 40px 28px 40px", "font-family": T.frameBody })}">${inner}</td></tr>${foot}</table></td></tr></table>`;
  };

  R.mail = (m) => {
    const T = R.tok(), b = m.brand, l = R.layout();
    const acc = l ? l.color : HEXC.test(b.accent) ? b.accent : T.accent;
    const accText = R.readable(acc) ? acc : T.ink;
    const sans = T.sans, serif = T.mailSerif;
    const P = (o) => ` style="${st(o)}"`;
    const base = { "font-family": sans, color: T.ink, "-webkit-text-size-adjust": "100%" };
    const small = { "font-family": sans, "font-size": "13px", "line-height": "19px", color: T.ink2, margin: "0" };
    const link = { color: accText, "text-decoration": "underline" };
    const head = (b.logoUrl
      ? `<img src="${esc(b.logoUrl)}" alt="${esc(b.name)}" height="44"${P({ display: "block", height: "44px", width: "auto", border: "0", "margin-bottom": "18px" })}>`
      : (b.name ? `<p${P({ "font-family": serif, "font-size": "20px", "line-height": "26px", "font-weight": "bold", color: T.ink, margin: "0 0 14px" })}>${esc(b.name)}</p>` : "")) +
      (b.header ? `<p${P({ "font-family": sans, "font-size": "12px", "line-height": "16px", "letter-spacing": "0.08em", "text-transform": "uppercase", color: accText, margin: "0" })}>${esc(b.header)}</p>` : "");
    const rule = (c, h) => `<div${P({ "border-top": `${h || 1}px solid ${c}`, height: "0", "line-height": "0", "font-size": "0", margin: "0" })}>&nbsp;</div>`;
    const title = `<p${P({ "font-family": sans, "font-size": "12px", "line-height": "16px", "letter-spacing": "0.08em", "text-transform": "uppercase", color: T.ink3, margin: "28px 0 6px" })}>${esc(m.kicker)}</p>` +
      `<h1${P({ "font-family": serif, "font-size": "32px", "line-height": "38px", "font-weight": "normal", color: T.ink, margin: "0 0 8px" })}>${esc(m.title)}</h1>` +
      `<p${P(small)}>${esc(m.sub.join("  ·  "))}</p>`;
    const stmt = m.statement.text.trim() ? m.statement.text.trim().split(/\n\s*\n/).map((p) => `<p${P({ "font-family": serif, "font-size": "17px", "line-height": "27px", color: T.ink, margin: "0 0 14px" })}>${esc(p).replace(/\n/g, "<br>")}</p>`).join("") : "";
    const moving = R.moving(m.kind);
    const tally = m.inn.length && m.tally.length ? m.tally.map((t) => `<td valign="top"${P({ "padding-right": "28px" })}><p${P({ "font-family": serif, "font-size": "28px", "line-height": "32px", color: t.tone === "law" ? T.law : t.tone === "died" ? T.died : T.ink, margin: "0" })}>${t.n}</p>` +
      `<p${P({ ...small, "font-size": "12px", "line-height": "16px", color: T.ink3 })}>${esc(t.label)}</p></td>`).join("") : "";
    const LAB = { status: "Now", actDate: "Act date", effective: "Effective", ec: "Emergency clause", when: "Date", session: "Session", sponsor: "Sponsor", position: "Our position", priority: "Priority", threshold: "Votes needed" };
    const meta = (r, cols) => {
      const parts = cols.map((c) => {
        const v = r.cells[c.id];
        if (!v || !v.text) return "";
        if (c.id === "status" && !moving && c.label === "Status") return "";
        if (c.id === "act") return "";
        const val = c.id === "effective" && v.how && !v.general ? `${v.text} (${v.how})` : c.id === "effective" && v.general ? `${v.text} (general effective date)` : v.text;
        return `<span${P({ color: T.ink3 })}>${esc(c.id === "status" && c.label !== "Status" ? c.label : LAB[c.id]).replace(/ /g, "&nbsp;")}</span>&nbsp;${esc(val)}`;
      }).filter(Boolean);
      return parts.length ? `<p${P({ ...small, margin: "6px 0 0" })}>${parts.join(`<span${P({ color: T.ink3 })}>&nbsp;&nbsp;·&nbsp;&nbsp;</span>`)}</p>` : "";
    };
    const bill = (r, cols) => {
      const act = cols.some((c) => c.id === "act") && r.cells.act ? r.cells.act.full || "Act number not yet in the record" : "";
      const status = !moving && cols.some((c) => c.id === "status" && c.label === "Status") ? r.cells.status : null;
      const tone = status && status.tone === "law" ? T.law : status && status.tone === "died" ? T.died : T.ink2;
      const top = `<p${P({ "font-family": sans, "font-size": "14px", "line-height": "20px", margin: "0 0 4px", color: T.ink })}>` +
        `<a href="${esc(r.pub)}"${P({ ...link, "font-weight": "bold" })}>${esc(r.id)}</a>` +
        (act ? `<span${P({ color: T.ink3 })}>&nbsp;&nbsp;·&nbsp;&nbsp;</span>` + (r.cells.act.href && !r.cells.act.unknown ? `<a href="${esc(r.cells.act.href)}"${P({ ...link, "font-weight": "bold" })}>${esc(act)}</a>` : `<span${P(r.cells.act.unknown ? { color: T.ink3, "font-style": "italic" } : { "font-weight": "bold" })}>${esc(act)}</span>`) : "") +
        (status ? `<span${P({ color: T.ink3 })}>&nbsp;&nbsp;·&nbsp;&nbsp;</span><span${P({ color: tone })}>${esc(status.text)}</span>` : "") + `</p>`;
      const name = `<p${P({ "font-family": serif, "font-size": "17px", "line-height": "24px", color: T.ink, margin: "0" })}>${esc(r.title)}</p>`;
      const sum = r.summary ? `<p${P({ ...small, margin: "6px 0 0" })}>${esc(r.summary.text)}</p>` : "";
      const moves = r.moves.length ? `<p${P({ ...small, margin: "6px 0 0", color: T.ink })}>${r.moves.map((x) => `<span${P({ color: T.ink3 })}>${esc(C().short(x.d))}</span>&nbsp;${esc(x.text)}`).join("<br>")}</p>` : "";
      const note = !r.note ? "" : r.brief
        ? `<ul${P({ margin: "8px 0 0", padding: "0 0 0 20px" })}><li${P({ "font-family": sans, "font-size": "14px", "line-height": "21px", color: T.ink, margin: "0" })}><b${P({ color: accText })}>Takeaway</b>&nbsp;&nbsp;${esc(r.note)}</li></ul>`
        : `<p${P({ "font-family": serif, "font-size": "15px", "line-height": "22px", "font-style": "italic", color: T.ink, margin: "8px 0 0", "padding-left": "12px", "border-left": `2px solid ${acc}` })}>${esc(r.note)}</p>`;
      /* a brief's proof: next week's calendar, the review answers and the clips, as plain words (a recipient has no login) */
      const proof = !r.brief ? "" : [
        ...r.next.map((x) => ["Next", x.text]),
        r.review ? ["Review", r.review.text] : null,
        r.clips.length ? ["Clips", r.clips.map((x) => `Clip \u00b7 ${x.len}, ${x.where}, ${R.date(x.d)}`).join("; ")] : null,
      ].filter(Boolean).map(([k, t]) => `<p${P({ ...small, margin: "6px 0 0" })}><span${P({ color: T.ink3 })}>${esc(k)}</span>&nbsp;&nbsp;${esc(t)}</p>`).join("");
      const impact = r.impact ? `<p${P({ "font-family": sans, "font-size": "14px", "line-height": "21px", color: T.ink, margin: "8px 0 0", "padding-left": "12px", "border-left": `2px solid ${acc}` })}><b${P({ color: accText })}>Impact</b>&nbsp;&nbsp;${esc(r.impact)}</p>` : "";
      const lists = !m.scope && r.lists && r.lists.length ? `<p${P({ ...small, "font-size": "12px", margin: "6px 0 0", color: T.ink3 })}>Already on ${esc(r.lists.map((l) => l.name).join(", "))}</p>` : "";
      const pdf = r.pdf ? `<p${P({ ...small, "font-size": "12px", margin: "6px 0 0" })}><a href="${esc(r.pdf)}"${P({ color: T.ink2, "text-decoration": "underline" })}>${esc(r.pdfLabel)}</a></p>` : "";
      return `<tr><td${P({ padding: "16px 0", "border-bottom": `1px solid ${T.rule}` })}>${top}${name}${sum}${(r.recommendations || []).map(x => `<p${P(small)}><b>Reviewer</b> ${esc(x)}</p>`).join("")}${moves}${meta(r, cols)}${proof}${lists}${impact}${note}${pdf}</td></tr>`;
    };
    const hTag = m.kind === "brief" ? "h2" : "p";
    const groups = m.groups.filter((g) => g.n || g.none).map((g) => (g.name ? `<tr><td${P({ padding: "28px 0 8px", "border-bottom": `2px solid ${T.ruleStrong}` })}><${hTag}${P({ "font-family": serif, "font-size": "20px", "line-height": "26px", "font-weight": "normal", color: T.ink, margin: "0" })}>${esc(g.name)}<span${P({ "font-family": sans, "font-size": "13px", color: T.ink3 })}>&nbsp;&nbsp;${g.n}</span></${hTag}>` +
      (g.intro && g.n ? `<p${P({ ...small, margin: "6px 0 0" })}>${esc(g.intro)}</p>` : "") + (g.none && !g.n ? `<p${P({ ...small, margin: "6px 0 0" })}>${esc(g.none)}</p>` : "") + `</td></tr>` : `<tr><td${P({ "border-bottom": `2px solid ${T.ruleStrong}`, "font-size": "0", "line-height": "0", padding: "16px 0 0" })}>&nbsp;</td></tr>`) +
      g.rows.filter((r) => !r.left).map((r) => bill(r, [...g.pre, ...g.cols])).join("")).join("");
    const facts = m.facts.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${P({ "border-collapse": "collapse", margin: "22px 0 0" })}>` +
      `<tr><td colspan="2"${P({ padding: "0 0 8px", "border-bottom": `2px solid ${T.ruleStrong}` })}><p${P({ "font-family": serif, "font-size": "20px", "line-height": "26px", color: T.ink, margin: "0" })}>Session facts</p></td></tr>` +
      m.facts.map((f) => `<tr><td valign="top"${P({ ...small, padding: "8px 16px 8px 0", "border-bottom": `1px solid ${T.rule}`, color: T.ink2 })}>${esc(f.label)}</td><td valign="top"${P({ ...small, padding: "8px 0", "border-bottom": `1px solid ${T.rule}`, color: T.ink, "font-weight": "bold", "white-space": "nowrap" })}>${esc(f.text)}</td></tr>`).join("") + `</table>` : "";
    /* the Draft room as plain words: a recipient has no login, so no links into the app */
    const drafts = m.drafts && m.drafts.n ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${P({ "border-collapse": "collapse", margin: "8px 0 0" })}>` +
      `<tr><td${P({ padding: "28px 0 8px", "border-bottom": `2px solid ${T.ruleStrong}` })}><${hTag}${P({ "font-family": serif, "font-size": "20px", "line-height": "26px", "font-weight": "normal", color: T.ink, margin: "0" })}>Draft room<span${P({ "font-family": sans, "font-size": "13px", color: T.ink3 })}>&nbsp;&nbsp;${m.drafts.n}</span></${hTag}></td></tr>` +
      m.drafts.rows.map((x) => `<tr><td${P({ padding: "14px 0", "border-bottom": `1px solid ${T.rule}` })}>` +
        (x.bill ? `<p${P({ "font-family": sans, "font-size": "14px", "line-height": "20px", "font-weight": "bold", color: T.ink, margin: "0" })}>${esc(x.bill)}${x.demo ? `<span${P({ "font-weight": "normal", color: T.ink3 })}>&nbsp;&nbsp;Demo</span>` : ""}</p>` : "") +
        `<p${P({ "font-family": serif, "font-size": "17px", "line-height": "24px", color: T.ink, margin: "0" })}>${esc(x.title)}${!x.bill && x.demo ? `<span${P({ "font-family": sans, "font-size": "13px", color: T.ink3 })}>&nbsp;&nbsp;Demo</span>` : ""}</p>` +
        `<p${P({ ...small, margin: "6px 0 0" })}>${esc(R.draftLine({ ...x, stances: null }))}</p>` +
        (x.stances ? `<p${P({ ...small, margin: "4px 0 0", color: x.stances.oppose ? T.died : T.ink2, ...(x.stances.oppose ? { "font-weight": "bold" } : {}) })}>${esc(x.stances.text)}</p>` : "") + `</td></tr>`).join("") + `</table>` : "";
    const plain = (t) => `<tr><td${P({ padding: "20px 0 4px" })}><p${P({ ...small, "font-size": "14px", "line-height": "21px", color: T.ink })}>${esc(t)}</p></td></tr>`;
    const foot = `<div${P({ margin: "28px 0 0" })}>${rule(T.rule)}</div>` +
      m.notes.map((n) => `<p${P({ ...small, "font-size": "12px", "line-height": "17px", color: T.ink3, margin: "12px 0 0" })}>${esc(n)}</p>`).join("") +
      `<p${P({ ...small, "font-size": "12px", "line-height": "17px", color: T.ink3, margin: "12px 0 0" })}>Sources: ${m.srcs.map(([a, x]) => `${esc(a)}: ${esc(x)}.`).join(" ")} Bill numbers link to each bill's official PDF on arkleg.state.ar.us.</p>` +
      (b.footer ? `<p${P({ ...small, margin: "16px 0 0", color: T.ink2 })}>${esc(b.footer)}</p>` : "");
    const report = title + (stmt ? `<div${P({ margin: "24px 0 0" })}>${stmt}</div>` : "") +
      (tally ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${P({ margin: "18px 0 0" })}><tr>${tally}</tr></table>` : "") + facts +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${P({ "border-collapse": "collapse" })}>${m.notice ? plain(m.notice) : ""}${groups}${m.empty ? plain(m.empty) : ""}` +
      (m.brief && m.brief.n ? `<tr><td${P({ padding: "16px 0 0" })}><p${P({ ...small, "font-size": "14px", "line-height": "21px", color: T.ink2 })}>${esc(m.brief.text)}.</p></td></tr>` : "") + `</table>` + drafts + foot;
    const body = l ? R.mailFrame(l, report) : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${P({ background: T.mat, "border-collapse": "collapse" })}><tr><td class="sg-outer" align="center"${P({ padding: "24px 12px" })}>` +
      `<table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0"${P({ width: "100%", "max-width": "640px", background: T.paper, "border-collapse": "collapse", "border-top": `4px solid ${acc}` })}><tr><td class="sg-main"${P({ ...base, padding: "36px 40px 40px" })}>` +
      head + report + `</td></tr></table></td></tr></table>`;
    return { body, doc: `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(`${m.kicker}: ${m.title}`)}</title>${R.mailHead}</head>` +
      `<body${P({ margin: "0", padding: "0", background: l ? T.frameMat : T.mat })}><main aria-label="Report email">${body}</main></body></html>\n` };
  };
  /* the same report as plain text, for the clipboard's text/plain and any mailer that drops the HTML */
  R.plain = (m) => {
    const L = [], b = m.brand, line = (t) => L.push(String(t == null ? "" : t));
    if (b.name) line(b.name);
    if (b.header) line(b.header);
    if (L.length) line("");
    line(m.kicker.toUpperCase()); line(m.title); line(m.sub.join(", "));
    if (m.statement.text.trim()) { line(""); m.statement.text.trim().split(/\n\s*\n/).forEach((p, i) => { if (i) line(""); line(p.replace(/\s*\n\s*/g, " ")); }); }
    if (m.inn.length && m.tally.length) { line(""); line(m.tally.map((t) => `${t.n} ${t.label}`).join(", ")); }
    if (m.facts.length) { line(""); line("SESSION FACTS"); m.facts.forEach(f => line(f.label + ": " + f.text)); }
    if (m.notice) { line(""); line(m.notice); }
    for (const g of m.groups.filter((x) => x.n || x.none)) {
      line(""); line(g.name ? `${g.name.toUpperCase()} (${g.n})` : "");
      if (g.none && !g.n) line(g.none);
      for (const r of g.rows.filter((x) => !x.left)) {
        line(""); line(`- ${r.id}: ${r.title}`);
        const st = r.cells.status;
        if (st && st.text) line(`  Where it stands: ${st.text}`);
        for (const col of [...g.pre, ...g.cols].filter(col => col.id !== "status")) {
          const value = r.cells[col.id];
          if (value?.text) line(`  ${col.label}: ${value.full || value.text}`);
        }
        r.moves.forEach((x) => line(`  ${C().short(x.d)}: ${x.text}`));
        if (r.brief) {
          r.next.forEach((x) => line(`  Next: ${x.text}`));
          if (r.review) line(`  Review: ${r.review.text}`);
          if (r.clips.length) line(`  Clips: ${r.clips.map((x) => `Clip \u00b7 ${x.len}, ${x.where}, ${R.date(x.d)}`).join("; ")}`);
        }
        for (const review of r.recommendations || []) line("  Reviewer: " + review);
        if (r.summary?.text) line(`  Summary: ${r.summary.text}`);
        if (r.impact) line(`  Impact: ${r.impact}`);
        if (r.note) line(`  ${r.brief ? "Takeaway" : "Note"}: ${r.note}`);
        line(`  ${r.pub}`);
      }
    }
    if (m.empty) { line(""); line(m.empty); }
    if (m.brief && m.brief.n) { line(""); line(`${m.brief.text}.`); }
    if (m.drafts && m.drafts.n) {
      line(""); line(`DRAFT ROOM (${m.drafts.n})`);
      for (const x of m.drafts.rows) { line(""); line(`- ${[x.bill, x.title].filter(Boolean).join(": ")}${x.demo ? " (Demo)" : ""}`); line(`  ${R.draftLine(x)}`); }
    }
    line(""); m.notes.forEach((x) => line(x));
    line(`Sources: ${m.srcs.map(([a, x]) => `${a}: ${x}.`).join(" ")} Bill numbers link to each bill's official PDF on arkleg.state.ar.us.`);
    if (b.footer) { line(""); line(b.footer); }
    return L.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  };
  // Embed the saved mark without fetching the email logo or linking Word to an external image.
  const wordLogo = async (src) => {
    if (!/^data:image\/(png|webp|jpeg);base64,/.test(src)) return null;
    try {
      const img = new Image();
      img.src = src;
      await img.decode();
      const width = img.naturalWidth, height = img.naturalHeight;
      if (!width || !height || width > 4096 || height > 4096) return null;
      const cv = document.createElement("canvas");
      cv.width = width; cv.height = height;
      cv.getContext("2d").drawImage(img, 0, 0);
      const png = await new Promise((resolve) => cv.toBlob(resolve, "image/png"));
      return { width, height, bytes: new Uint8Array(await png.arrayBuffer()) };
    } catch { return null; } // A damaged mark should not prevent the document download.
  };
  // Use the same scoped rows and section order as the printed report.
  R.word = async (m) => {
    const blocks = [];
    const section = (id, title = "") => blocks.push({ id, title });
    if (m.statement.text.trim()) section("Executive statement", m.statement.text.trim());
    for (const f of m.facts) section(f.label, f.text);
    if (m.notice || m.empty) section(m.kicker, m.notice || m.empty);
    const standard = R.COLS.filter(c => (!m.v?.committee || c.id !== "position") && ["session", "status", "sponsor", "priority", "position"].includes(c.id));
    for (const g of m.groups.filter(g => g.n || g.none)) {
      if (g.name) section(g.unchanged?.text || g.name, g.none || g.intro);
      const fields = new Map([...standard, ...g.pre, ...g.cols].map(c => [c.id, c.label]));
      for (const r of g.rows.filter(r => !r.left)) {
        const details = [];
        for (const [id, label] of fields) {
          const value = r.cells[id];
          const text = value?.full || value?.text || (id === "priority" ? "Not set" : id === "sponsor" ? "Not listed" : "");
          if (text) details.push(label + ": " + text);
        }
        blocks.push({ id: r.id, url: r.pdf || r.pub, stage: details.join("  |  "), title: r.title });
        for (const review of r.recommendations || []) section("Reviewer", review);
        if (r.summary) section("Summary", r.summary.text);
        for (const move of r.moves) section(R.date(move.d), move.text);
        if (r.brief) {
          for (const x of r.next) section("Next", x.text);
          if (r.review) section("Review", r.review.text);
          for (const x of r.clips) section("Clip", [x.len, x.where, R.date(x.d)].join(", "));
        }
        if (r.impact) section("Impact", r.impact);
        if (r.note) section(r.brief ? "Takeaway" : "Note", r.note);
      }
    }
    if (m.brief?.n) section("Unchanged", m.brief.text);
    if (m.drafts?.n) {
      section("Draft room");
      for (const d of m.drafts.rows) section([d.bill, d.title].filter(Boolean).join(": "), R.draftLine(d));
    }
    section("Sources", m.srcs.map(([label, source]) => label + ": " + source + ".").join(" "));
    if (m.brand.footer) section(m.brand.name, m.brand.footer);
    return C().docxBlob(m.title, [m.brand.name, m.kicker, ...m.sub].filter(Boolean).join("  ·  "), blocks, await wordLogo(m.brand.logo));
  };
  R.fileName = (m, ext = "html") => `${[m.kind === "brief" ? "brief" : m.kind === "final" ? "end-of-session" : m.kind === "weekly" ? "weekly" : m.kind === "snapshot" ? "snapshot" : "full-list", m.scope ? m.scope.name : m.isEvery ? "every-bill" : m.some ? `${m.some.length} lists` : "all",
    m.kind === "weekly" || m.kind === "brief" ? today() : m.kind === "snapshot" ? m.v.since : m.session].join(" ")}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + `.${ext}`;

  /* ---------- the reader's account: branding and every saved report ride along (core/sync.js) ---------- */
  const BRAND_G = "sg1-report-brand";
  const RPT_G = /^sg1-(rpt-[a-z0-9]{1,40})$/;
  const register = () => {
    if (!SG.sync || typeof SG.sync.family !== "function") return false;
    SG.sync.family({
      name: "reports", event: "reports",
      test: (id) => id === BRAND_G || RPT_G.test(id),
      read: () => {
        const out = {}, b = brandRaw();
        if (b) out[BRAND_G] = b;
        for (const r of savedRaw()) out[`sg1-${r.id}`] = r;
        return out;
      },
      write: (map) => {
        SG.store.set("report_brand", map[BRAND_G] && typeof map[BRAND_G] === "object" ? map[BRAND_G] : null);
        SG.store.set(SAVED, Object.entries(map).filter(([id, r]) => RPT_G.test(id) && r && ID_RE.test(r.id || "")).map(([, r]) => r));
      },
      label: (id, doc) => (id === BRAND_G ? "Report branding" : `Report: ${db(() => R.label(doc).text, "Saved report")}`),
      emit: () => SG.emit("reports", { what: "sync", from: "sync" }),
    });
    return true;
  };
  if (!register()) document.addEventListener("DOMContentLoaded", register, { once: true });
})();
