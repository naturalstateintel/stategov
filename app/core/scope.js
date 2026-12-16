/* What the demo shows right now (Tal, Nov 6: "I don't even want to see local on here right now. Forget local.").
   Classic script, loaded right after core/data.js. It narrows SG.db so no surface shows a city or county record:
   no Local place, no local follows, no local meetings in Today, Calendar, Hearings, search or Ask. The local data,
   components/local.js, surfaces/local.js and styles/local.css stay on disk, unreferenced. To bring Local back, drop
   this script from index.html and restore the Local entries in core/shell.js (PLACES, MENU_PLACES, MENU_TABS, ROOTS,
   UP_NAMES) and the Local script tags. */
(function () {
  "use strict";
  const SG = window.SG;
  const db = SG && SG.db;
  if (!db) return;
  const LOCAL_REF = /^(sq-|place:)/;
  const LOCAL_KIND = { local: 1, "local-item": 1 };
  const wrap = (obj, name, keep) => {
    const fn = obj && obj[name];
    if (typeof fn !== "function") return;
    obj[name] = function () {
      const out = fn.apply(this, arguments);
      return Array.isArray(out) ? out.filter(keep) : out;
    };
  };
  wrap(db, "follows", (f) => !LOCAL_REF.test(String(f && f.ref)));
  wrap(db, "since", (x) => !(x && LOCAL_KIND[x.kind]));
  wrap(db, "next", (x) => !(x && LOCAL_KIND[x.kind]));
  wrap(db, "search", (x) => !(x && LOCAL_KIND[x.type]));
  /* the local records themselves read as empty, so a lane that lists them (Calendar, Hearings, search's scopes) draws nothing */
  if (db.local) {
    const L = db.local;
    ["bodies", "meetings", "items", "threads", "contested"].forEach((k) => { if (typeof L[k] === "function") L[k] = () => []; });
    ["body", "meeting", "bridge"].forEach((k) => { if (typeof L[k] === "function") L[k] = () => null; });
    try { Object.defineProperty(L, "place", { value: null, configurable: true }); } catch (e) { /* a plain value stays */ }
  }
})();

/* AI policy belongs to the active workspace, including a newly claimed membership. */
(function () {
  "use strict";
  const SG = window.SG;
  const account = SG.account;
  let org = account?.org;
  const policyKey = () => org ? "workspace_ai_policy@" + org : "ai_policy";
  const fields = { hideSummaries: "ai_summaries_enabled", blockConnectors: "ai_connectors_enabled" };
  const cached = () => SG.store.get(policyKey(), {}) || {};
  let policy = cached();
  let refreshAfterSave = false;
  let deviceOnly = !org, saving = false, revision = 0;

  const membership = () => {
    const me = SG.workspace?.me();
    return org && me && me.user_id === account.id && me.org && me.org.id === org ? me : null;
  };
  const apply = () => {
    const root = document.documentElement.dataset;
    root.aiSummaries = policy.hideSummaries === true ? "off" : "on";
    root.aiConnectors = policy.blockConnectors === true ? "off" : "on";
    SG.emit("ai-policy");
  };
  const readFields = (settings) => {
    let found = false;
    for (const [name, field] of Object.entries(fields)) {
      if (typeof settings?.[field] !== "boolean") continue;
      policy = { ...policy, [name]: !settings[field] };
      found = true;
    }
    return found;
  };
  const hydrate = async (fromMe = false) => {
    const me = membership();
    if (!me) return;
    if (saving) { refreshAfterSave = true; return; }
    const request = ++revision;
    const settings = me.org.settings || me.org;
    const inline = Object.values(fields).some((field) => typeof settings[field] === "boolean");
    if (fromMe && inline) { readFields(settings); deviceOnly = false; apply(); }
    const response = await SG.platform.get("/org/settings", { timeout: 5000 });
    if (request !== revision) return;
    const routeMissing = response.status === 404 && ["http_404", "Not Found"].includes(response.code);
    deviceOnly = !inline && routeMissing;
    if ((response.ok && readFields(response.body)) || (fromMe && inline)) SG.store.set(policyKey(), policy);
    apply();
  };
  const canEdit = () => !saving && (!org || membership()?.can_admin === true);
  SG.aiPolicy = {
    hideSummaries: () => policy.hideSummaries === true,
    blockConnectors: () => policy.blockConnectors === true,
    canEdit,
    deviceOnly: () => deviceOnly,
    async set(name, value) {
      if (!Object.hasOwn(fields, name) || typeof value !== "boolean" || !canEdit()) return false;
      ++revision;
      if (deviceOnly) {
        policy = { ...cached(), [name]: value };
        SG.store.set(policyKey(), policy);
        apply();
        return true;
      }
      saving = true;
      apply();
      try {
        const response = await SG.platform.patch("/org/settings", { [fields[name]]: !value }, { timeout: 5000 });
        if (!response.ok || response.body?.[fields[name]] !== !value) return false;
        readFields(response.body);
        SG.store.set(policyKey(), policy);
        return true;
      } finally {
        saving = false;
        apply();
        if (refreshAfterSave) { refreshAfterSave = false; hydrate(); }
      }
    },
  };
  let previousMe = membership();
  if (previousMe && !Object.keys(policy).length) readFields(previousMe.org.settings || previousMe.org);
  apply();
  SG.on("workspace", (event) => {
    if (event?.what !== "me") return;
    if (!org && account?.id === SG.account?.id && SG.account?.org) {
      org = SG.account.org;
      deviceOnly = false;
      policy = cached();
    }
    const me = membership();
    // An offline /me read reuses the cached object. Keep a newer settings response.
    const fresh = !!me && me !== previousMe;
    previousMe = me;
    hydrate(fresh);
    apply();
  });
  document.addEventListener("visibilitychange", () => { if (org && !document.hidden) hydrate(); });
  window.addEventListener("online", () => { if (org) hydrate(); });
  const prefix = "sg1:" + (account ? "u:" + account.id + ":" : "");
  window.addEventListener("storage", (e) => {
    if (e.key !== prefix + policyKey() && e.key !== null) return;
    if (!deviceOnly && org) { hydrate(); return; }
    policy = cached();
    apply();
  });
})();
