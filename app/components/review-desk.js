/* SG.lane.desk (K): an organization's review desk, live. A signed-in member of a Clerk organization reads and writes the
   organization's desk through the platform (stateleg-v2, /api/org/review): the section list, every member's own review
   of a bill, and the organization's calls (its position with a basis, its referral to sections). Replaces earlier bill desk's
   review desk (F-3 in docs/specs/one-product-parity.md).

   Routing: content-based auto-routing rules (K.routingRules, K.matchRoutes) send a bill to a section or an analyst by
   its subject, the Arkansas Code title it touches, or a keyword in its title. They are the default way a desk splits
   its bills. Last-digit lanes (ten lanes, by the bill number's last digit) are dormant: they show only when the
   organization turns on digit_lanes (K.digitLanesEnabled), in its desk config or its Clerk feature list.

   The Bills lane (components/bills.js) asks K first: while K.live() and a bill is in the desk's session, the review, the
   teammates' reviews and the lane come from here; every other bill, and a signed-out demo seat, keep the device and
   Demo paths. Marked lines stay on the device.

   Writes are optimistic: the change shows at once, a review saves after a short pause (typing a note is one save), and the
   save state ("Saving", "Saved", "Not saved") shows beside the review. Each member writes only their own review row, so
   two reviewers saving at once never overwrite each other. Admin writes (lanes, sections, session, the organization's
   calls) need the organization's admin role; the server checks it, the app only hides what a member cannot change.

   Events: "desk" when the desk loads or changes (surfaces repaint), "desk:save" with {key} when a save state moves. */
(function () {
  "use strict";
  const SG = window.SG;
  const K = ((SG.lane = SG.lane || {}).desk = SG.lane.desk || {});
  const P = () => SG.platform || null;
  const B = () => (SG.lane && SG.lane.bills) || null;
  const emit = (ev, x) => { if (SG.emit) SG.emit(ev, x); };

  /* provenance: the desk's own words, and every bill it lists, resolve like the rest of the app's sources */
  const own = (id, v) => { if (SG.prov && !SG.prov[id]) SG.prov[id] = v; };
  K.SRC = "setting:org-review";
  K.CALL_SRC = "setting:org-review-call";
  own(K.SRC, { kind: "setting", title: "Your organization's review desk", note: "Reviews, assignments and sections from your organization's members." });
  own(K.CALL_SRC, { kind: "setting", title: "Your organization's position and referral", note: "Position and referral from your organization's admin." });

  /* ---------- state ---------- */
  let phase = "idle"; // idle | loading | ready | none | error
  let view = null; // {configured, config: {session, billTypes, lanes, sections}, bills, me}
  let queue = []; // catalog records for the desk session's bills
  let members = null;
  let loadedAt = 0;
  const saves = {}; // key -> {state, timer, body}

  K.mode = () => {
    const p = P();
    if (!p || !p.signedIn()) return "demo";
    if (phase === "ready") return "live";
    if (phase === "none") return "none";
    if (phase === "error") return "error";
    return "loading";
  };
  K.live = () => K.mode() === "live";
  K.pending = () => K.mode() === "loading";
  K.me = () => (K.live() ? view.me : null);
  K.admin = () => { const m = K.me(); return !!m && /(^|:)(admin|owner)$/.test(String(m.role || "")); };
  /* an organization viewer reads the desk and changes none of it */
  K.viewer = () => { const m = K.me(); return (!!m && /(^|:)viewer$/.test(String(m.role || ""))) || !SG.canWrite(); };
  K.configured = () => !!(view && view.configured);
  K.config = () => (view ? view.config : null);
  K.session = () => (view ? view.config.session : null);
  K.sections = () => (view ? view.config.sections || [] : []);
  K.sectionName = (id) => { const s = K.sections().find((x) => x.id === id); return s ? s.name : ""; };
  K.lanes = () => (view ? view.config.lanes || [] : []);
  K.lane = (digit) => K.lanes().find((l) => l.digit === digit) || null;
  /* a lane's reviewer, or null while the lane is open (the server keeps "[Reviewer]" as an open lane's label) */
  K.reviewer = (digit) => { const l = K.lane(digit); return l && l.reviewer && l.reviewer.userId ? { userId: l.reviewer.userId, name: l.reviewer.label } : null; };
  K.digitsOf = (userId) => K.lanes().filter((l) => l.reviewer && l.reviewer.userId === userId).map((l) => l.digit);
  /* a bill on the desk: one of the desk session's bills */
  K.covers = (b) => !!b && K.live() && b.session === K.session();
  K.records = () => (K.live() ? queue.filter((b) => !(SG.isHiddenBill && SG.isHiddenBill(b))) : []);
  K.bill = (key) => (view && view.bills[key]) || { reviews: {} };
  K.mine = (key) => { const m = K.me(); return m ? K.bill(key).reviews[m.userId] || null : null; };
  /* teammates' reviews of a bill, newest first; an untouched row (unread, no call, no note) is left out */
  K.others = (key) => {
    const m = K.me();
    return Object.entries(K.bill(key).reviews || {})
      .filter(([uid, r]) => (!m || uid !== m.userId) && (r.recommendation !== "none" || r.status !== "unread" || r.note))
      .map(([uid, r]) => ({ userId: uid, ...r }))
      .sort((x, y) => String(y.at || "").localeCompare(String(x.at || "")));
  };
  K.position = (key) => K.bill(key).position || null;
  K.referral = (key) => K.bill(key).referral || null;
  /* W106H: "Done marking up" (W106E): {done, reopened, newAmendments, completedAt, completedBy}, or null. A newer
     amendment filed after the mark reopens the bill (the service reads reopened at read time) */
  K.markup = (key) => K.bill(key).markup || null;
  K.name = (userId) => {
    const l = K.lanes().find((x) => x.reviewer && x.reviewer.userId === userId);
    if (l) return l.reviewer.label;
    for (const b of Object.values((view && view.bills) || {})) { const r = (b.reviews || {})[userId]; if (r && r.by) return r.by.name; }
    const p = (members || []).find((x) => x.userId === userId);
    return p ? p.name : "";
  };

  /* ---------- the desk session's bills as catalog records (the shape components/bills.js reads) ---------- */
  const noon = (d) => `${d}T12:00:00-05:00`;
  const TYPE = /^([HS])([A-Z]*?)(\d+)$/;
  const stateOf = (q) => {
    const t = `${q.disposition || ""} ${(q.latestAction && q.latestAction.text) || ""}`.toLowerCase();
    if (/\bact \d+|became law|signed by the governor|notification that .* is now act/.test(t)) return "law";
    if (/died|failed|withdrawn|vetoed/.test(t)) return "dead";
    return "open";
  };
  const record = (q) => {
    const m = TYPE.exec(String(q.billId || ""));
    if (!m || !q.filedOn) return null;
    const key = `${q.session}:${q.billId}`, src = `bill:${key}`;
    own(src, { kind: "record", title: `${q.billId} (${q.session}) bill record, from the platform`, tool: "org_review_queue", args: { session: q.session } });
    const title = String(q.title || "");
    const type = m[2] || "B";
    return {
      key, session: q.session, id: q.billId, chamber: m[1], type, number: +m[3], title,
      filed: q.filedOn, last_at: q.latestAction ? noon(q.latestAction.date) : null, stage: q.latestAction ? q.latestAction.text : "",
      state: stateOf(q), sponsor: q.sponsor || "", approp: /\bappropriation\b/i.test(title), resolution: /R$/.test(type),
      versions: 0, amendments: 0, pdf: null, src, live: true,
    };
  };

  /* the Bills lane reads the desk's bills beside its own; a desk bill opens whatever the clock says, since it is
     today's record */
  const wrap = () => {
    const BB = B();
    if (!BB || BB.__desk) return;
    BB.__desk = true;
    const get0 = BB.get, all0 = BB.all, shown0 = BB.shown;
    const by = () => { const m = new Map(); K.records().forEach((b) => m.set(b.key, b)); return m; };
    let idx = null, idxOf = null;
    const index = () => { if (idxOf !== queue) { idx = by(); idxOf = queue; } return idx; };
    BB.get = (k) => {
      const s = String(k || "").replace(/^bill:/, "");
      return (K.live() && index().get(s)) || get0(s);
    };
    BB.all = () => {
      const base = all0();
      if (!K.live() || !queue.length) return base;
      const have = new Set(base.map((b) => b.key));
      return base.concat(queue.filter((b) => !have.has(b.key)));
    };
    BB.shown = (b) => (b && b.live ? true : shown0 ? shown0(b) : all0().includes(b));
  };

  /* ---------- loading ---------- */
  let loading = null;
  K.load = () => {
    const p = P();
    if (!p || !p.signedIn()) { phase = "idle"; return Promise.resolve(false); }
    if (loading) return loading;
    const first = phase === "idle";
    if (first) phase = "loading";
    loading = (async () => {
      const r = await p.get("/org/review");
      if (!r.ok) {
        phase = r.status === 403 && r.code === "no_organization" ? "none" : view ? "ready" : "error";
        return false;
      }
      view = r.body;
      const q = await p.get(`/org/review/queue?session=${encodeURIComponent(view.config.session)}`);
      if (q.ok && q.body && Array.isArray(q.body.bills)) queue = q.body.bills.map(record).filter(Boolean);
      phase = "ready";
      loadedAt = Date.now();
      return true;
    })().catch(() => { if (!view) phase = "error"; return false; }).finally(() => {
      loading = null;
      emit("desk", { what: "load" });
      emit("bills:review", { ref: null });
      /* a bill page or the Bills place drawn before the desk came in draws again with it */
      if (first && /^#\/(bill\/|bills)/.test(location.hash || "") && typeof SG.render === "function") {
        const a = document.activeElement;
        if (!(a && /^(TEXTAREA|INPUT|SELECT)$/.test(a.tagName))) SG.render();
      }
    });
    return loading;
  };
  /* teammates keep working: back on the tab after a minute, read the desk again (never while a save waits) */
  const fresh = () => {
    if (phase !== "ready" || Date.now() - loadedAt < 60000 || Object.values(saves).some((s) => s.timer || s.body || s.inflight)) return;
    K.load();
  };

  /* ---------- your review: one save per pause ---------- */
  const SAVE_MS = 700;
  const path = (key, what) => { const [s, b] = key.split(":"); return `/org/review/bills/${encodeURIComponent(s)}/${encodeURIComponent(b)}/${what}`; };
  K.saveState = (key) => (saves[key] ? saves[key].state : "");
  const setState = (key, state) => { (saves[key] = saves[key] || {}).state = state; emit("desk:save", { key, state }); };
  const putBill = (key, bill) => { if (view) view.bills[key] = bill; };
  const flush = async (key) => {
    const s = saves[key];
    if (!s || !s.body) return;
    /* one save per review at a time, so an older write can never land after a newer one */
    if (s.inflight) { clearTimeout(s.timer); s.timer = setTimeout(() => flush(key), SAVE_MS); return; }
    const body = s.body;
    s.body = null; s.timer = null; s.inflight = true;
    setState(key, "saving");
    const r = await P().put(path(key, "review"), body);
    s.inflight = false;
    if (r.ok && r.body && r.body.bill) {
      /* a later edit already waiting keeps its optimistic copy; only the server's teammates and stamps come in */
      if (!s.body) putBill(key, r.body.bill);
      else { const me = K.me(), mine = K.mine(key); putBill(key, { ...r.body.bill, reviews: { ...r.body.bill.reviews, [me.userId]: mine } }); }
      setState(key, s.body ? "saving" : "saved");
    } else {
      s.body = { ...body, ...(s.body || {}) };
      setState(key, "failed");
    }
  };
  /* body: the review's fields as the server names them (status, recommendation, note, sections, referKind) */
  K.saveReview = (key, body) => {
    const me = K.me();
    if (!me) return null;
    const bill = K.bill(key), prev = bill.reviews[me.userId] || { status: "unread", recommendation: "none", note: "", by: { userId: me.userId, name: me.name } };
    const next = { ...prev, ...body, at: new Date().toISOString() };
    putBill(key, { ...bill, reviews: { ...bill.reviews, [me.userId]: next } });
    const s = (saves[key] = saves[key] || {});
    s.body = { ...(s.body || {}), ...body };
    clearTimeout(s.timer);
    s.timer = setTimeout(() => flush(key), SAVE_MS);
    setState(key, "pending");
    return next;
  };
  K.retry = (key) => { const s = saves[key]; if (s && s.body) { clearTimeout(s.timer); flush(key); } };
  /* leaving the page with a save waiting: send it now */
  const flushAll = () => Object.keys(saves).forEach((k) => { const s = saves[k]; if (s.timer) { clearTimeout(s.timer); flush(k); } });

  /* ---------- admin writes: answered with the whole desk or the one bill ---------- */
  const took = (r) => {
    if (r.ok && r.body) {
      if (r.body.config) { view = r.body; emit("desk", { what: "config" }); }
      else if (r.body.bill && r.body.key) { putBill(r.body.key, r.body.bill); emit("desk", { what: "bill", key: r.body.key }); }
    }
    return r;
  };
  K.setPosition = async (key, position, basis) => took(await P().put(path(key, "position"), position ? { position, basis } : { position: null }));
  K.setReferral = async (key, o) => took(await P().put(path(key, "referral"), { sections: o.sections || [], kind: o.kind || "comment", respondBy: o.respondBy || null }));
  /* done true marks the bill "Done marking up" for the organization; false reopens it. Drawn at once, put back on a refusal */
  K.setMarkup = async (key, done) => {
    const was = K.bill(key);
    putBill(key, { ...was, markup: done ? { done: true, reopened: false, newAmendments: 0, completedAt: new Date().toISOString(), completedBy: (K.me() || {}).userId || null } : null });
    emit("desk", { what: "bill", key });
    const r = took(await P().put(path(key, "markup"), { done: !!done }));
    if (!r.ok) { putBill(key, was); emit("desk", { what: "bill", key }); }
    return r;
  };
  K.setSections = async (list) => took(await P().put("/org/review/sections", { sections: list }));
  K.setLane = async (digit, userId) => took(await P().put(`/org/review/lanes/${digit}`, { userId: userId || null }));
  K.setSession = async (session) => {
    const r = took(await P().put("/org/review/config", { session }));
    if (r.ok) await K.load();
    return r;
  };
  K.members = async () => {
    if (members) return members;
    const r = await P().get("/org/review/members");
    if (r.ok && r.body && Array.isArray(r.body.members)) members = r.body.members;
    return members;
  };
  /* a section id from a name: a lowercase slug, kept unique against the list */
  K.slug = (name, taken = []) => {
    const base = String(name || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "section";
    let id = base, n = 2;
    while (taken.includes(id)) id = `${base}-${n++}`;
    return id;
  };

  /* ---------- last-digit lanes: dormant unless the organization turns them on ----------
     SG.can answers true for a key the registry does not know, so the flag is read here, explicitly, and is off unless
     one of these says on: the platform's desk config (config.digitLanes or config.features), the organization's Clerk
     publicMetadata features or tags (SG.account.meta.org), or a deploy's SG_CONFIG.features. */
  const DIGIT_FLAG = "digit_lanes";
  const flagIn = (l) => (Array.isArray(l) ? l : typeof l === "string" ? l.split(",") : []).some((x) => String(x).trim().toLowerCase().replace(/[\s-]+/g, "_") === DIGIT_FLAG);
  K.digitLanesEnabled = () => {
    const c = view && view.config;
    if (c && (c.digitLanes === true || c[DIGIT_FLAG] === true || c.digit_lanes_enabled === true || flagIn(c.features))) return true;
    const org = SG.account && SG.account.meta && SG.account.meta.org;
    if (org && (flagIn(org.features) || flagIn(org.tags))) return true;
    const cfg = window.SG_CONFIG && window.SG_CONFIG.features;
    return !!(cfg && cfg[DIGIT_FLAG] === true);
  };

  /* ---------- content-based auto-routing rules ----------
     A rule: { id, matchType: "subject" | "code_title" | "keyword", matchValue, targetType: "section" | "analyst",
     targetName }. Kept on this account's device under desk_routing_rules until the platform holds them (stateleg-v2 B-15),
     in the same shape the platform will take. K.matchRoutes(bill) checks every rule, in the order they were added:
       subject     the bill's canonical subjects (SG.subjects.of), matched by slug ("taxation") or label
       code_title  the Arkansas Code titles the bill touches (SG.db.codeCitations), "26" or "Title 26"
       keyword     a whole word or phrase, any case, in the bill's title, subtitle or summary */
  const ROUTES_KEY = "desk_routing_rules";
  K.ROUTES_SRC = "setting:desk-routing";
  own(K.ROUTES_SRC, { kind: "setting", title: "Your desk's auto-routing rules", note: "Rules set on the review desk: a subject, Arkansas Code title or keyword routes a bill to a section or an analyst." });
  K.MATCH_TYPES = [{ value: "subject", label: "Subject" }, { value: "code_title", label: "Arkansas Code Title" }, { value: "keyword", label: "Keyword" }];
  K.TARGET_TYPES = [{ value: "section", label: "Section" }, { value: "analyst", label: "Analyst" }];
  K.CODE_TITLES = 28;
  const subjectsList = () => (SG.subjects && SG.subjects.list ? SG.subjects.list() : []);
  const squash = (v) => String(v == null ? "" : v).trim().replace(/\s+/g, " ");
  const subjectSlug = (v) => {
    const n = (x) => String(x || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
    const want = n(v);
    const hit = subjectsList().find((s) => n(s.slug) === want || n(s.label) === want);
    return hit ? hit.slug : null;
  };
  const codeTitle = (v) => {
    const m = /^(?:title\s*)?0*(\d{1,2})$/i.exec(squash(v));
    return m && +m[1] >= 1 && +m[1] <= K.CODE_TITLES ? String(+m[1]) : null;
  };
  /* a rule in its stored shape, or null when it cannot match anything */
  const cleanRule = (r) => {
    if (!r || typeof r !== "object") return null;
    const matchType = K.MATCH_TYPES.some((x) => x.value === r.matchType) ? r.matchType : null;
    const targetType = K.TARGET_TYPES.some((x) => x.value === r.targetType) ? r.targetType : null;
    const targetName = squash(r.targetName).slice(0, 80);
    if (!matchType || !targetType || !targetName) return null;
    const matchValue = matchType === "subject" ? subjectSlug(r.matchValue) : matchType === "code_title" ? codeTitle(r.matchValue) : squash(r.matchValue).slice(0, 80) || null;
    if (!matchValue) return null;
    return { id: String(r.id || ""), matchType, matchValue, targetType, targetName };
  };
  const sameRule = (a, b) => a.matchType === b.matchType && a.targetType === b.targetType &&
    a.matchValue.toLowerCase() === b.matchValue.toLowerCase() && a.targetName.toLowerCase() === b.targetName.toLowerCase();
  const readRules = () => {
    const raw = SG.store.get(ROUTES_KEY, []);
    return (Array.isArray(raw) ? raw : []).map(cleanRule).filter((r) => r && r.id);
  };
  let routeCache = new Map();
  const writeRules = (list) => {
    SG.store.set(ROUTES_KEY, list);
    routeCache = new Map();
    emit("desk:routes", { count: list.length });
  };
  K.routingRules = () => readRules();
  K.findRoutingRule = (rule) => { const c = cleanRule(rule); return c ? readRules().find((x) => sameRule(x, c)) || null : null; };
  /* the new rule with its id; null when it cannot match anything or the same rule is already on the list */
  K.addRoutingRule = (rule) => {
    const c = cleanRule(rule);
    if (!c) return null;
    const list = readRules();
    if (list.some((x) => sameRule(x, c))) return null;
    c.id = `rt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    writeRules([...list, c]);
    return c;
  };
  /* { rule, index } for an undo, or null when no rule has the id */
  K.removeRoutingRule = (id) => {
    const list = readRules(), index = list.findIndex((x) => x.id === id);
    if (index < 0) return null;
    const [rule] = list.splice(index, 1);
    writeRules(list);
    return { rule, index };
  };
  K.restoreRoutingRule = (rule, index) => {
    const c = cleanRule(rule), list = readRules();
    if (!c || !c.id || list.some((x) => x.id === c.id || sameRule(x, c))) return null;
    list.splice(Math.max(0, Math.min(list.length, index == null ? list.length : index)), 0, c);
    writeRules(list);
    return c;
  };
  K.subjectLabel = (slug) => { const s = subjectsList().find((x) => x.slug === slug); return s ? s.label : String(slug || ""); };
  K.ruleValueText = (r) => (r.matchType === "subject" ? K.subjectLabel(r.matchValue) : r.matchType === "code_title" ? `Title ${r.matchValue}` : `"${r.matchValue}"`);
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const wordRe = (kw) => new RegExp(`(?<![\\p{L}\\p{N}])${kw.split(" ").map(reEsc).join("\\s+")}(?![\\p{L}\\p{N}])`, "iu");
  const textOf = (b) => [b.title, b.subtitle, b.summary, b.title_official].filter((x) => typeof x === "string" && x).join("\n");
  const titlesOf = (b) => {
    if (!SG.db || typeof SG.db.codeCitations !== "function") return [];
    try { return [...new Set(SG.db.codeCitations(b).map((c) => String(c.title).replace(/^0+/, "")))]; } catch (e) { return []; }
  };
  const ruleHits = (r, b) => {
    if (r.matchType === "subject") return !!(SG.subjects && SG.subjects.of(b).includes(r.matchValue));
    if (r.matchType === "code_title") return titlesOf(b).includes(r.matchValue);
    return wordRe(r.matchValue).test(textOf(b));
  };
  /* the rules a bill matches, in rule order, as { id, matchType, matchValue, targetType, targetName } */
  K.matchRoutes = (b, rules) => (b ? (rules || readRules()).filter((r) => ruleHits(r, b)) : []);
  /* the bills a rule matches among a list (the bills the app has loaded when none is given), kept until a rule changes
     or the list grows */
  K.routeBills = (rule, bills) => {
    const list = bills || (B() && B().now ? B().now() : []);
    const sig = `${rule.matchType}|${rule.matchValue}|${list.length}|${list[0] ? list[0].key : ""}`;
    if (!routeCache.has(sig)) routeCache.set(sig, list.filter((b) => ruleHits(rule, b)));
    return routeCache.get(sig);
  };
  /* every target a bill is routed to, names without repeats in rule order */
  K.routeTargets = (b, rules) => [...new Set(K.matchRoutes(b, rules).map((r) => r.targetName))];

  /* ---------- the desk's weeks: the committee meets on Friday, so a week runs Saturday through Friday ---------- */
  const DAY = 864e5;
  const ymdMs = (d) => Date.parse(`${String(d).slice(0, 10)}T00:00:00Z`);
  const msYmd = (ms) => new Date(ms).toISOString().slice(0, 10);
  K.week = (ymd) => {
    const ms = ymdMs(ymd);
    if (Number.isNaN(ms)) return null;
    const from = ms - ((new Date(ms).getUTCDay() + 1) % 7) * DAY;
    return { from: msYmd(from), to: msYmd(from + 6 * DAY) };
  };
  K.shiftWeek = (w, n) => { const from = ymdMs(w.from) + n * 7 * DAY; return { from: msYmd(from), to: msYmd(from + 6 * DAY) }; };
  K.inWeek = (d, w) => !!d && String(d).slice(0, 10) >= w.from && String(d).slice(0, 10) <= w.to;
  /* a stamp's calendar day in Central, the desk's working clock */
  const central = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" });
  K.centralDay = (iso) => { const t = Date.parse(iso || ""); return Number.isNaN(t) ? null : central.format(new Date(t)); };
  /* every week a desk bill was filed or referred in, newest first */
  K.weeks = () => {
    const set = new Map();
    const add = (d) => { const w = d && K.week(d); if (w) set.set(w.from, w); };
    K.records().forEach((b) => {
      add(b.filed);
      const d = K.bill(b.key);
      if (d.referral?.sections?.length) add(K.centralDay(d.referral.at));
      else for (const r of Object.values(d.reviews || {})) if (r.sections?.length) add(K.centralDay(r.at));
    });
    return [...set.keys()].sort().reverse().map((k) => set.get(k));
  };
  /* the week a page opens on: this week when it has bills, else the latest week up to today */
  K.openingWeek = () => {
    const today = K.centralDay(new Date().toISOString());
    const now = K.week(today), all = K.weeks();
    if (all.some((w) => w.from === now.from)) return now;
    return all.find((w) => w.from <= today) || all[all.length - 1] || now;
  };

  /* ---------- the section sheet (earlier bill desk's Friday pull for staff) ----------
     A referral decides where a bill goes. Until a bill has one, a reviewer's Refer pick shows under that section,
     marked Proposed. A bill shows in the week it was filed and in the week it was referred (Central time), so an older
     bill referred this week is not missed. Bills for comment come first in a section. */
  const BILL = /^([A-Z]+)(\d+)$/;
  const billOrder = (a, b) => {
    const x = BILL.exec(a) || [a, a, 0], y = BILL.exec(b) || [b, b, 0];
    return x[1].localeCompare(y[1]) || +x[2] - +y[2];
  };
  const live = (ids) => (ids || []).map((id) => K.sections().find((x) => x.id === id)).filter(Boolean);
  // One status for list rows and meeting papers. An adopted referral supersedes proposals.
  K.sectionStatus = (key) => {
    if (!K.live() || !key || !key.startsWith(K.session() + ":")) return null;
    const d = K.bill(key), to = live(d.referral?.sections);
    const names = to.length ? to.map((s) => s.name) : [...new Set(Object.values(d.reviews || {})
      .filter((r) => r.sections?.length).flatMap((r) => live(r.sections).map((s) => s.name)))];
    if (!names.length) return null;
    return { text: (to.length ? "Referred to " : "Proposed for ") + names.join(", "), src: to.length ? K.CALL_SRC : K.SRC };
  };
  const strongest = (a, b) => (a === "comment" || b === "comment" ? "comment" : "information");
  K.billLink = (session, id) => {
    const m = /^(\d{4})(R|F|S\d+)$/.exec(String(session || ""));
    if (!m || !BILL.test(String(id || ""))) return null;
    const y = +m[1], bi = y % 2 ? y : y - 1;
    return `https://www.arkleg.state.ar.us/Bills/Detail?ddBienniumSession=${bi}%2F${session}&id=${id}`;
  };
  K.sheet = (w) => {
    const groups = new Map();
    let noReferral = 0, proposedOnly = 0;
    K.records().forEach((b) => {
      const d = K.bill(b.key), rf = d.referral || null, to = live(rf && rf.sections);
      const filedIn = K.inWeek(b.filed, w), referredIn = to.length > 0 && K.inWeek(K.centralDay(rf.at), w);
      const proposedIn = (r) => r.sections?.length && K.inWeek(K.centralDay(r.at), w);
      if (!filedIn && !referredIn && (to.length || !Object.values(d.reviews || {}).some(proposedIn))) return;
      const picks = new Map();
      if (!to.length) {
        Object.values(d.reviews || {}).forEach((r) => {
          if (!r.sections?.length || (!filedIn && !proposedIn(r))) return;
          const kind = r.referKind === "information" ? "information" : "comment";
          live(r.sections).forEach((s) => {
            const p = picks.get(s.id) || { s, by: [], kind };
            p.by.push((r.by && r.by.name) || "A member");
            p.kind = strongest(p.kind, kind);
            picks.set(s.id, p);
          });
        });
      }
      if (filedIn && !to.length && (b.resolution || !b.approp)) { noReferral += 1; if (picks.size) proposedOnly += 1; }
      const place = (s, status, kind, by, date) => {
        const respondBy = kind === "comment" ? date || null : null;
        const g = groups.get(s.id) || { id: s.id, name: s.name, bills: [], respondBy: null, proposed: 0 };
        g.bills.push({ key: b.key, id: b.id, session: b.session, title: b.title, src: b.src, link: K.billLink(b.session, b.id), status, kind, by, respondBy });
        if (status === "proposed") g.proposed += 1;
        if (respondBy && (!g.respondBy || respondBy < g.respondBy)) g.respondBy = respondBy;
        groups.set(s.id, g);
      };
      to.forEach((s) => place(s, "referred", rf.kind === "information" ? "information" : "comment", (rf.by && rf.by.name) || "", rf.respondBy));
      picks.forEach((p) => place(p.s, "proposed", p.kind, [...new Set(p.by)].sort().join(", "), null));
    });
    const sections = [...groups.values()]
      .map((g) => ({ ...g, bills: g.bills.sort((x, y) => (x.kind === "information") - (y.kind === "information") || billOrder(x.id, y.id)) }))
      .sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: "base" }));
    return { week: w, session: K.session(), sections, noReferral, proposedOnly };
  };
  /* "2027 Regular Session" */
  K.sessionPlain = (code) => {
    const m = /^(\d{4})(R|F|S(\d*))$/.exec(String(code || ""));
    if (!m) return String(code || "");
    return `${m[1]} ${m[2] === "R" ? "Regular Session" : m[2] === "F" ? "Fiscal Session" : `Extraordinary Session${m[3] && m[3] !== "1" ? ` ${m[3]}` : ""}`}`;
  };
  const longDay = (ymd) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${ymd}T12:00:00Z`));
  const monthDay = (ymd) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric" }).format(new Date(`${ymd}T12:00:00Z`));
  K.longDay = longDay;
  /* One message per section, ready to paste: bills for comment first with the reply date, then the bills sent for
     information, which need no reply. Nothing here sends it. */
  K.sectionEmail = (sec, session, asker, fallbackBy) => {
    const all = sec.bills.filter((x) => x.status === "referred").sort((x, y) => billOrder(x.id, y.id));
    const comment = all.filter((x) => x.kind === "comment"), info = all.filter((x) => x.kind === "information");
    const n = (k) => (k === 1 ? "1 bill" : `${k} bills`), these = (k) => (k === 1 ? "this bill" : "these bills");
    const lines = (l) => l.map((x) => `${x.id}: ${String(x.title || "Untitled bill").replace(/\.$/, "")}\n${x.link || "Find this bill on arkleg.state.ar.us."}`);
    const who = asker || "The review committee", sess = K.sessionPlain(session), hi = `${sec.name} members,`;
    if (!comment.length) {
      return { subject: `${sec.name}: ${n(info.length)} for information`,
        body: [hi, `${who} sends you ${these(info.length)} from the ${sess}. For your information, no response needed.`, ...lines(info)].join("\n\n") };
    }
    const by = sec.respondBy || fallbackBy || null;
    return {
      subject: `${sec.name}: ${n(comment.length)} for comment${by ? ` by ${monthDay(by)}` : ""}${info.length ? `, ${info.length} for information` : ""}`,
      body: [hi, `${who} asks for your comments on ${these(comment.length)} from the ${sess}.`, ...lines(comment),
        by ? `Please reply with your comments by ${longDay(by)}.` : "Please reply with your comments as soon as you can.",
        ...(info.length ? ["For your information, no response needed:", ...lines(info)] : [])].join("\n\n"),
    };
  };
  K.emailText = (e) => `Subject: ${e.subject}\n\n${e.body}`;
  /* a spreadsheet never reads a cell as a formula */
  const csvField = (v) => {
    const s = String(v == null ? "" : v), safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  K.weekLabel = (w) => `${monthDay(w.from)} to ${monthDay(w.to)}, ${w.to.slice(0, 4)}`;
  K.sheetCsv = (sh) => {
    const wk = K.weekLabel(sh.week);
    const rows = sh.sections.flatMap((s) => s.bills.map((x) => [x.id, x.title, s.name, x.kind === "information" ? "For information" : "For comment",
      x.by, x.status === "referred" ? "Referred" : "Proposed", x.respondBy || "", wk]));
    return [["Bill", "Title", "Section", "Type", "Referred or proposed by", "Status", "Reply by", "Week"], ...rows].map((r) => r.map(csvField).join(",")).join("\r\n");
  };

  wrap();
  if (P() && P().signedIn()) K.load();
  window.addEventListener("focus", fresh);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushAll(); else fresh(); });
  window.addEventListener("pagehide", flushAll);
})();
