/* SG.features: which parts of StateGov this reader may open (the entitlements engine).
   A declarative registry of feature keys, each with its routes and its default for a signed-in reader, the plan presets
   a package names, and one pure resolver that turns the account's metadata into a plain map { key: true|false }.

   Signed out (the sample account, the demo) every feature is on, so the sales demo and every QA suite see the whole app.
   Signed in, the reader starts from their plan (or the GA default set), then:
     1. the organization's and the server's grants (features, tags, products) turn keys on;
     2. the organization's denies turn keys off;
     3. the reader's own grants turn keys on (a pilot seat inside an organization that lacks the feature);
     4. the reader's own denies turn keys off;
     5. the server's denies turn keys off last (billing revocation wins).

   Where the metadata comes from: Clerk publicMetadata on the organization and the user (core/auth.js and signin.html
   keep the allowlisted fields on SG.account.meta), and GET /me (core/workspace.js calls SG.features.syncFromMe), cached
   per account as workspace_entitlements, which sign-out and an organization change purge with the rest of the copy.
   The map resolves synchronously when this file loads, before the shell or the router draw, so a gated place never
   shows for a frame.

     SG.can(key)                        true when the feature is on (an unknown key is on)
     SG.features.resolve({signedIn, orgMeta, userMeta, serverMeta})   the pure resolver
     SG.features.all() / list()         the active map / the keys that are on
     SG.features.routeFeatures(hash)    the keys a route needs ("/watch/member/1" needs watch and clips)
     SG.features.routeFeature(hash)     the first of them, or null
     SG.features.routeAllowed(hash)     true when every key the route needs is on
     SG.features.syncFromMe(me)         takes the server's entitlements from GET /me; emits "features" on a change
     SG.features.info()                 { plan, source, enabled, org } for Settings' account view: the plan named (or null),
                                        where the answer comes from (sample, default, clerk-org, clerk-user, d20), the keys
                                        that are on, and the organization id ("" for none)
     SG.features.rememberReturn(hash) / upgradeReturn() / clearReturn()   the screen a reader left for the plans
                                        (sessionStorage sg:upgrade_return), so checkout can bring them back
     SG.features.planLabel(plan)        a plan's display name ("free" is "Free", "all_access" is "All access")
     SG.features.tier()                 the reader's tier: "sample" (signed out), "free", "pro", "enterprise", "all_access",
                                        or "community" (the open-source edition)
     SG.features.limits()               { maxWatchLists }: server limit, or 2 on Free and Infinity elsewhere
     SG.features.upgradeStream(key)     "pro" or "enterprise": the plan that unlocks a locked key; null when it is on or pilot-only
     SG.features.isPilot(key)           true for the Draft room, which no plan sells and no nag ever names
     SG.features.isCommercialGate(key)  true when a Free or Pro reader (hosted edition) lacks a key a paid plan unlocks
     SG.features.redirectFor(hash)      where a route this reader may not open goes: "#/upgrade?stream=&from=" for a paid
                                        feature, "#/today" (silently) for the Draft room, a deny or the community edition

   The three tiers (Free, Pro, Enterprise). A signed-in reader with no plan named is Enterprise inside a Clerk organization
   and Free on their own. Legacy plans keep everything they had: firm, tracking and core are Enterprise. Signed out, a
   local or preview host may show any tier with ?tier=free|pro|enterprise (never on stategov.io). */
(function () {
  "use strict";
  const root = typeof window !== "undefined" ? window : globalThis;
  const SG = (root.SG = root.SG || {});
  const F = (SG.features = SG.features || {});

  /* the registry, in the sidebar's order. default: on for a signed-in reader with no plan named */
  const REGISTRY = [
    { key: "watch", default: true, label: "Watch", routes: ["/watch", "/watch/:id", "/onair", "/catchup"] },
    { key: "calendar", default: true, label: "Calendar", routes: ["/calendar"] },
    { key: "hearings", default: true, label: "Hearings", routes: ["/hearings", "/hearing/:id"] },
    { key: "alerts", default: true, label: "Alerts", routes: ["/alerts", "/inbox"] },
    { key: "alerts_email", default: true, label: "Email alerts", routes: [] },
    { key: "alerts_sms", default: true, label: "SMS alerts", routes: [] },
    { key: "bills", default: true, label: "Bills", routes: ["/bills", "/bill/:id", "/desk"] },
    { key: "amendments", default: true, label: "Amendments", routes: ["/amendments", "/amendment-alerts"] },
    { key: "people", default: true, label: "People", routes: ["/people", "/legislator/:id"] },
    { key: "committees", default: true, label: "Committees", routes: ["/committees", "/committee/:id"] },
    { key: "watch_lists", default: true, label: "Watch lists", routes: ["/lists", "/list/:id", "/progress", "/following"] },
    { key: "team", default: true, label: "Team", routes: ["/team"] },
    { key: "public_tracker", default: true, label: "Public tracker", routes: [] },
    { key: "reports", default: true, label: "Reports", routes: ["/reports", "/reports/:id", "/report", "/report/:id", "/report-branding"] },
    { key: "feedback", default: true, label: "Feedback", routes: ["/feedback", "/feedback/:id", "/reviews", "/reviews/:id", "/guest/:token"] },
    { key: "clips", default: true, label: "Clips", routes: ["/clip", "/clip/:id", "/clips", "/watch/member/:id"] },
    { key: "whip", default: true, label: "Count", routes: ["/count", "/count/:id"] },
    { key: "connect_ai", default: true, label: "Connect your AI", routes: ["/connect"] },
  ];
  const KEYS = REGISTRY.map((f) => f.key);
  const GA = KEYS.filter((k) => REGISTRY.find((f) => f.key === k).default);
  /* routes no feature gates */
  const CORE = ["/today", "/search", "/ask", "/settings", "/security", "/changelog", "/onboarding", "/open", "/upgrade", "/plans"];

  /* the three tiers. Free: following the record, with alerts in the app. Pro: Free plus email and SMS alerts, a personal
     Count, Clips, Connect your AI and unlimited watch lists. Enterprise: every GA feature (the shared team Count). The Draft room is in no tier: a pilot grant only */
  const FREE = ["watch", "calendar", "hearings", "alerts", "bills", "amendments", "people", "committees", "watch_lists"];
  const PRO = FREE.concat(["clips", "connect_ai", "alerts_email", "alerts_sms", "whip"]);
  const LEGACY = GA.filter(key => key !== "public_tracker");
  const PLANS = {
    free: FREE,
    pro: PRO,
    enterprise: GA.slice(),
    tracking: LEGACY,
    core: LEGACY,
    all_access: KEYS.slice(),
  };
  /* Legacy packages retain their Enterprise tier. Tracking and Core take the public portal as an add-on. */
  const PLAN_ALIAS = { firm: "enterprise", tracking: "enterprise", core: "enterprise", beta: "all_access", all: "all_access", solo: "free", builder: "pro" };
  const TIERS = ["free", "pro", "enterprise", "all_access"];
  const PREVIEW_TIERS = ["free", "pro", "enterprise"];
  /* the plan that unlocks each paid feature. */
  const STREAM = { public_tracker: "enterprise", clips: "pro", connect_ai: "pro", alerts_email: "pro", alerts_sms: "pro", whip: "pro", watch_lists_limit: "pro", team: "enterprise", reports: "enterprise", feedback: "enterprise" };
  const PILOT = [];
  const MAX_FREE_LISTS = 2;

  const ALIAS = {
    clip: "clips", count: "whip", whip_count: "whip", mcp: "connect_ai", ai: "connect_ai", connect: "connect_ai",
    review: "feedback", reviews: "feedback", lists: "watch_lists", watchlists: "watch_lists", watch_list: "watch_lists",
    brief: "reports", briefs: "reports", report: "reports", amendment_alerts: "amendments", inbox: "alerts", video: "watch",
    email_alerts: "alerts_email", sms_alerts: "alerts_sms", text_alerts: "alerts_sms",
  };
  /* a product (D20 billing) names one or more features */
  const PRODUCT_MAP = {
    mcp: ["connect_ai"], firm: ["whip", "feedback", "team", "reports"], clips: ["clips"], whip: ["whip"],
    watch: ["watch"], all_access: KEYS.slice(), all: KEYS.slice(),
  };

  const norm = (s) => String(s == null ? "" : s).trim().toLowerCase().replace(/[\s-]+/g, "_");
  const WILD = (s) => s === "*" || s === "all";
  /* a feature key from any spelling, or null for a word no feature answers to */
  const keyOf = (s) => { const n = norm(s); const k = ALIAS[n] || n; return KEYS.includes(k) ? k : null; };
  const normPlan = (s) => { const n = norm(s); if (!n) return ""; return PLAN_ALIAS[n] || n; };
  /* a list from an array, a comma-separated string or a boolean map ({ clips: true }: the true keys) */
  const listOf = (v) => {
    if (v == null || v === false) return [];
    if (Array.isArray(v)) return v.flatMap(listOf);
    if (typeof v === "string") return v.split(",").map((x) => x.trim()).filter(Boolean);
    if (typeof v === "object") return Object.keys(v).filter((k) => v[k] === true || v[k] === "true" || v[k] === 1);
    return [];
  };
  const featureKeys = (v) => {
    const out = [];
    for (const s of listOf(v)) { if (WILD(norm(s))) return KEYS.slice(); const k = keyOf(s); if (k) out.push(k); }
    return out;
  };
  const productKeys = (v) => {
    const out = [];
    for (const s of listOf(v)) {
      const n = norm(s);
      if (WILD(n)) return KEYS.slice();
      if (PRODUCT_MAP[n]) out.push(...PRODUCT_MAP[n]);
      else { const k = keyOf(n); if (k) out.push(k); }
    }
    return out;
  };
  const grantsOf = (m) => (m ? [...featureKeys(m.features), ...featureKeys(m.tags), ...productKeys(m.products)] : []);
  const deniesOf = (m) => (m ? featureKeys(m.deny) : []);

  /* runtime config overrides (window.SG_CONFIG.features), applied after resolution so open-source builds can disable modules */
  const applyConfigOverrides = (out) => {
    const cfgF = root.SG_CONFIG && root.SG_CONFIG.features;
    if (cfgF && typeof cfgF === "object") {
      Object.keys(cfgF).forEach((raw) => {
        const k = keyOf(raw);
        if (k && typeof cfgF[raw] === "boolean") out[k] = cfgF[raw];
      });
    }
    return out;
  };
  const editionOf = (o) => norm(o && o.edition != null ? o.edition : root.SG_CONFIG && root.SG_CONFIG.edition) || "hosted";
  const previewOf = (o) => { const t = normPlan(o && o.tier); return PREVIEW_TIERS.includes(t) ? t : ""; };
  /* the plan named for this reader: the server's, then the organization's, then the user's */
  const namedPlan = (o) => {
    const org = o.orgMeta || null, user = o.userMeta || null, server = o.serverMeta || null;
    return norm(server && server.plan) || norm(org && org.plan) || norm(user && user.plan);
  };
  const hasOrgOf = (o) => !!(o.hasOrg || o.orgMeta);
  /* the pure tier: the same inputs always give the same answer */
  F.tierOf = (o = {}) => {
    if (!o.signedIn) return editionOf(o) === "community" ? "sample" : previewOf(o) || "sample";
    if (editionOf(o) === "community") return "community";
    const plan = normPlan(namedPlan(o));
    if (TIERS.includes(plan)) return plan;
    if (o.serverMeta && norm(o.serverMeta.mode) === "strict") return "enterprise";
    return hasOrgOf(o) ? "enterprise" : "free";
  };
  /* the pure resolver: the same inputs always give the same map */
  F.resolve = (o = {}) => {
    const out = {};
    const preview = !o.signedIn && editionOf(o) !== "community" ? previewOf(o) : "";
    if (!o.signedIn && !preview) { KEYS.forEach((k) => { out[k] = true; }); return applyConfigOverrides(out); }
    if (preview) { KEYS.forEach((k) => { out[k] = PLANS[preview].includes(k); }); return applyConfigOverrides(out); }
    const org = o.orgMeta || null, user = o.userMeta || null, server = o.serverMeta || null;
    const plan = namedPlan(o);
    const tier = F.tierOf(o);
    const preset = Object.hasOwn(PLANS, plan) ? PLANS[plan] : PLANS[normPlan(plan)];
    const base = Array.isArray(preset) ? preset : server && norm(server.mode) === "strict" ? [] : tier === "community" ? GA : PLANS[tier] || GA;
    KEYS.forEach((k) => { out[k] = base.includes(k); });
    const on = (list) => list.forEach((k) => { out[k] = true; });
    const off = (list) => list.forEach((k) => { out[k] = false; });
    on(grantsOf(org)); on(grantsOf(server));
    off(deniesOf(org));
    on(grantsOf(user));
    off(deniesOf(user));
    off(deniesOf(server));
    return applyConfigOverrides(out);
  };
  F.limitsOf = (tier) => ({ maxWatchLists: tier === "free" ? MAX_FREE_LISTS : Infinity });

  /* ---------- routes ---------- */
  const PATTERNS = [];
  REGISTRY.forEach((f) => f.routes.forEach((r) => PATTERNS.push({ re: new RegExp("^" + r.replace(/:[a-z_]+/gi, "[^/?]+") + "$"), key: f.key, r })));
  /* routes the registry does not spell out, matched by their first segment (the sub-pages of a feature) */
  const FIRST = {
    watch: ["watch"], onair: ["watch"], catchup: ["watch"], calendar: ["calendar"], hearings: ["hearings"], hearing: ["hearings"],
    alerts: ["alerts"], inbox: ["alerts"], bills: ["bills"], bill: ["bills"], desk: ["bills"], amendments: ["amendments"],
    "amendment-alerts": ["amendments"], people: ["people"],
    legislator: ["people"], committees: ["committees"], committee: ["committees"], lists: ["watch_lists"], list: ["watch_lists"],
    progress: ["watch_lists"], following: ["watch_lists"], team: ["team"], reports: ["reports"], report: ["reports"],
    "report-branding": ["reports"], "session-report": ["reports"], feedback: ["feedback"], reviews: ["feedback"], guest: ["feedback"],
    clip: ["clips"], clips: ["clips"], count: ["whip"], connect: ["connect_ai"],
  };
  /* sub-pages that need a second feature: a member's clips under Watch, the amendments under Bills, Team's clips */
  const SPECIAL = [
    [/^\/watch\/(member|m|clip)(\/|$)/, ["watch", "clips"]],
    [/^\/bills\/amendments(\/|$)/, ["amendments"]],
    [/^\/team\/clips(\/|$)/, ["team", "clips"]],
  ];
  const pathOf = (h) => {
    let p = String(h == null ? "" : h).trim();
    const i = p.indexOf("#");
    if (i >= 0) p = p.slice(i + 1);
    p = p.split("?")[0].split("#")[0];
    if (!p) return "/today";
    return p.charAt(0) === "/" ? p : "/" + p;
  };
  F.routeFeatures = (h) => {
    const p = pathOf(h);
    for (const [re, keys] of SPECIAL) if (re.test(p)) return keys.slice();
    for (const x of PATTERNS) if (x.re.test(p)) return [x.key];
    const first = p.split("/")[1] || "";
    return FIRST[first] ? FIRST[first].slice() : [];
  };
  F.routeFeature = (h) => F.routeFeatures(h)[0] || null;

  /* ---------- the active map ---------- */
  let active = F.resolve({ signedIn: false });
  let activeTier = "sample";
  F.can = (key) => { const k = keyOf(key); return k ? active[k] !== false : true; };
  F.has = F.can;
  SG.can = F.can;
  // Staff distribute section referrals outside the app. Leave existing feedback and access intact.
  SG.sectionDelivery = () => !!SG.account?.org && listOf(SG.account.meta?.org?.tags).includes("section_distribution");
  F.all = () => ({ ...active });
  F.list = () => Object.keys(active).filter((k) => active[k]);
  const isCommunity = () => editionOf({}) === "community";
  const PLAN_ROUTE = /^\/(upgrade|plans)(\/|$)/;
  F.routeAllowed = (h) => (isCommunity() && PLAN_ROUTE.test(pathOf(h)) ? false : F.routeFeatures(h).every((k) => F.can(k)));

  /* ---------- tiers, limits and upgrade streams ---------- */
  F.tier = () => activeTier;
  F.limits = () => {
    if (account() && !isCommunity() && server?.limits && "maxWatchLists" in server.limits) {
      return { maxWatchLists: server.limits.maxWatchLists === null ? Infinity : Number(server.limits.maxWatchLists) };
    }
    return F.limitsOf(activeTier);
  };
  F.isPilot = (key) => PILOT.includes(keyOf(key));
  /* the plan a key belongs to, whatever this reader has: "pro", "enterprise" or null (the upgrade page's hero) */
  F.streamOf = (key) => {
    const n = norm(key);
    if (n === "watch_lists_limit" || n === "watch_lists") return "pro";
    const k = keyOf(key);
    return k && !F.isPilot(k) ? STREAM[k] || null : null;
  };
  F.upgradeStream = (key) => {
    const n = norm(key);
    if (n === "watch_lists_limit") return F.limits().maxWatchLists === Infinity ? null : "pro";
    const k = keyOf(key);
    if (!k || F.isPilot(k) || F.can(k)) return null;
    return STREAM[k] || null;
  };
  /* a locked key a paid plan sells, for a Free or Pro reader (signed in, or a local ?tier= preview) of the hosted edition.
     Anything else that is off (a pilot key, an administrator's deny, a strict server answer) stays out of sight */
  F.isCommercialGate = (key) => {
    if (isCommunity() || (activeTier !== "free" && activeTier !== "pro")) return false;
    return !!F.upgradeStream(key);
  };
  F.upgradeHref = (key, stream) => {
    const k = norm(key) === "watch_lists_limit" ? "watch_lists" : keyOf(key) || norm(key);
    const s = stream || F.upgradeStream(key) || F.streamOf(key) || "pro";
    return `#/upgrade?stream=${encodeURIComponent(s)}&from=${encodeURIComponent(k || "plans")}`;
  };
  /* where a route this reader may not open goes, or null when it may */
  F.redirectFor = (h) => {
    if (F.routeAllowed(h)) return null;
    const blocked = F.routeFeatures(h).filter((k) => !F.can(k));
    if (!blocked.length || blocked.some((k) => F.isPilot(k) || !F.isCommercialGate(k))) return "#/today";
    return F.upgradeHref(blocked[0]);
  };

  /* a tier preview: signed out, on a local or preview host (never stategov.io), ?tier=free|pro|enterprise in the page's
     query or the hash's query. Kept for this tab, so moving around the app keeps it; ?tier=sample ends it */
  const PREVIEW_KEY = "sg1:tier_preview";
  const previewHost = () => {
    try {
      const h = String(root.location.hostname || "").toLowerCase().replace(/\.$/, "");
      const wall = String((root.SG_CONFIG && root.SG_CONFIG.authWallHost) || "").toLowerCase();
      return !(wall && h === wall) && !/(^|\.)stategov\.io$/.test(h);
    } catch (e) { return false; }
  };
  const previewTier = () => {
    if (account() || isCommunity() || !previewHost()) return "";
    let want = null;
    try {
      const qs = new URLSearchParams(root.location.search || "");
      const hq = String(root.location.hash || "").split("?")[1] || "";
      want = qs.get("tier") || new URLSearchParams(hq).get("tier");
    } catch (e) { want = null; }
    try {
      const ss = root.sessionStorage;
      if (want != null) {
        const t = previewOf({ tier: want });
        if (t) ss.setItem(PREVIEW_KEY, t); else ss.removeItem(PREVIEW_KEY);
        return t;
      }
      return previewOf({ tier: ss.getItem(PREVIEW_KEY) });
    } catch (e) { return want != null ? previewOf({ tier: want }) : ""; }
  };
  let previewTierCache = "";
  F.preview = () => previewTierCache;

  /* the server's entitlements from GET /me, kept in one plain shape */
  const STORE = "workspace_entitlements";
  const sorted = (v) => [...new Set(listOf(v).map((x) => String(x).trim()).filter(Boolean))].sort();
  const serverOf = (me) => {
    if (!me || typeof me !== "object") return null;
    const e = (me.entitlements && typeof me.entitlements === "object" ? me.entitlements : null)
      || (me.org && typeof me.org === "object" && me.org.entitlements && typeof me.org.entitlements === "object" ? me.org.entitlements : null)
      || me;
    const out = {};
    const cap = e.limits?.maxWatchLists;
    if (cap === null || (Number.isInteger(cap) && cap >= 0)) out.limits = { maxWatchLists: cap };
    if (e.plan != null && String(e.plan).trim()) out.plan = String(e.plan).trim();
    if (e.mode != null && String(e.mode).trim()) out.mode = String(e.mode).trim();
    ["features", "tags", "products", "deny"].forEach((k) => { const l = sorted(e[k]); if (l.length) out[k] = l; });
    return Object.keys(out).length ? out : null;
  };
  F.serverOf = serverOf;
  function account() { return SG.account || null; }
  const metaOf = (a) => (a && a.meta) || {};
  const cachedServer = () => {
    const a = account();
    if (!a || !SG.store) return null;
    const c = SG.store.get(STORE, null);
    return c && typeof c === "object" && c.org === (a.org || "") ? serverOf(c.server) : null;
  };
  let server = null;
  const recompute = () => {
    const a = account(), m = metaOf(a);
    previewTierCache = a ? "" : previewTier();
    const o = { signedIn: !!a, hasOrg: !!(a && a.org), orgMeta: m.org || null, userMeta: m.user || null, serverMeta: a ? server : null, tier: previewTierCache };
    active = F.resolve(o);
    activeTier = F.tierOf(o);
    return active;
  };
  /* the diagnostics Settings shows: the source is the one the plan is read from (server, then organization, then user),
     or with no plan the first that grants or denies anything */
  const hasMeta = (m) => !!(m && typeof m === "object" && Object.keys(m).length);
  F.info = () => {
    const a = account(), m = metaOf(a);
    const org = m.org || null, user = m.user || null, srv = a ? server : null;
    const pick = (k) => (srv && srv[k]) || (org && org[k]) || (user && user[k]);
    const plan = a ? normPlan(pick("plan")) || null : null;
    let source = "sample";
    if (a) {
      const from = plan
        ? [[srv, "d20"], [org, "clerk-org"], [user, "clerk-user"]].find(([x]) => x && normPlan(x.plan))
        : [[srv, "d20"], [org, "clerk-org"], [user, "clerk-user"]].find(([x]) => hasMeta(x));
      source = from ? from[1] : "default";
    }
    return { plan, source, enabled: F.list(), org: (a && a.org) || "", tier: activeTier };
  };
  const PLAN_LABEL = { free: "Free", pro: "Pro", enterprise: "Enterprise", all_access: "All access", community: "Community", sample: "Sample" };
  F.planLabel = (p) => {
    const n = normPlan(p);
    if (!n) return "";
    if (PLAN_LABEL[n]) return PLAN_LABEL[n];
    const t = n.replace(/_+/g, " ").trim();
    return t.charAt(0).toUpperCase() + t.slice(1);
  };
  F.syncFromMe = (me) => {
    const a = account();
    const next = me ? serverOf(me) : null;
    const oldCap = F.limits().maxWatchLists;
    server = next;
    if (a && SG.store) SG.store.set(STORE, next ? { org: a.org || "", server: next } : null);
    const was = JSON.stringify(active), wasTier = activeTier;
    recompute();
    const changed = KEYS.filter((k) => JSON.parse(was)[k] !== active[k]);
    if ((changed.length || wasTier !== activeTier || oldCap !== F.limits().maxWatchLists) && typeof SG.emit === "function") SG.emit("features", { map: F.all(), changed, tier: activeTier });
    return F.all();
  };

  /* the screen a reader left for the plans (W101A): kept per tab in sessionStorage (sg:upgrade_return), so the way back
     survives Stripe checkout's full page round trip. Only an app route counts; the plans page, sign-in and checkout
     returns never do, and a partner code never rides along.
       SG.features.rememberReturn(hash)   keep hash (true when kept)
       SG.features.upgradeReturn()        the kept hash, or ""
       SG.features.clearReturn()          forget it */
  const RETURN_KEY = "sg:upgrade_return";
  const returnable = (h) => typeof h === "string" && h.length <= 300 && /^#\/[a-z]/i.test(h) && !/^#\/(?:upgrade|plans|signin)(?:[/?]|$)/i.test(h);
  const cleanReturn = (h) => {
    const [path, qs] = String(h || "").split("?");
    if (!qs) return path;
    const q = new URLSearchParams(qs);
    ["ref", "code", "checkout", "plan"].forEach((k) => q.delete(k));
    return path + (q.toString() ? "?" + q : "");
  };
  F.rememberReturn = (hash) => {
    const h = cleanReturn(hash);
    if (!returnable(h)) return false;
    try { root.sessionStorage.setItem(RETURN_KEY, h); return true; } catch (e) { return false; }
  };
  F.upgradeReturn = () => {
    try { const h = root.sessionStorage.getItem(RETURN_KEY); return returnable(h) ? h : ""; } catch (e) { return ""; }
  };
  F.clearReturn = () => { try { root.sessionStorage.removeItem(RETURN_KEY); } catch (e) { /* storage unavailable */ } };

  F.KEYS = KEYS.slice();
  F.GA = GA.slice();
  F.CORE = CORE.slice();
  F.PLANS = Object.assign({}, PLANS, { firm: PLANS.enterprise, beta: PLANS.all_access, solo: PLANS.free, builder: PLANS.pro });
  F.PLAN_ALIAS = Object.assign({}, PLAN_ALIAS);
  F.STREAMS = Object.assign({}, STREAM);
  F.TIERS = TIERS.slice();
  F.PRODUCT_MAP = PRODUCT_MAP;
  F.ALIAS = ALIAS;
  F.REGISTRY = REGISTRY.map((f) => ({ ...f, routes: f.routes.slice() }));
  F.norm = norm;
  F.keyOf = keyOf;

  /* boot: the account kept on this device and its last answer from GET /me, before anything draws */
  server = cachedServer();
  recompute();
})();
