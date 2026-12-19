/* SG.sync: a signed-in reader's watch lists, follows and alert levels, kept on their account so they are the same on
   every computer and phone they sign in on. The device copy (SG.store: my_lists, list_alerts, follows, alerts) stays
   the one the app reads and writes, and works offline; this file copies it to the StateGov platform (SG.platform,
   /follows) and brings the account's copy back.

   How each thing is kept on the account (one follow group each, in /follows):
   - a watch list: group "my-<id>" (its own id), its bills as bill follows, its goals, dismissed suggestions and skipped
     words in the group's own fields, and the list itself as the group's app copy (app_state). Its keywords (SG-87) go
     as one topic follow labeled "List keywords" (terms: the keywords, exclude_terms: the skipped words), so the
     service's topic matcher finds new filings for the list; goals stay in the app
   - follows: group "sg1-follows" holds what is followed at All, "sg1-follows-major" what is followed at Major (bills,
     committees, hearings and members the service knows). The whole follow map, Off and local follows included, and the
     Settings alert level ride as the app copy of sg1-follows, so they come back exactly
   - alert levels: each list's alert setting, and the Following level, on /follows/groups/{id}/alerts
   - carried-over lists: the earlier StateGov app's watch lists were copied onto the account as groups whose id is the
     old list's id (a UUID; stateleg-v2 follows_carry_over.py). Each one reads as a watch list of its own under that id,
     marked carried: its bills are the list's bills; its committees, hearings, members and topics ride along untouched
     in the list's keep and go back on every write, so nothing on the group is ever dropped. The committees, hearings
     and members it holds are also followed once, at All, so they show in Following; turning one Off there takes it
     off the carried group too

   Reading and writing: the account copy is read when the app opens signed in, when the tab comes back into view and
   when the device comes back online. Every change is written through a moment later. When both changed, the account
   wins; a change made here wins only when the account copy has not moved since this device last read it. The first
   time an account is used on this device, whatever this device already kept is uploaded (lists and follows the
   account does not have yet are added, never dropped).

   Other lanes keep their own documents on the account the same way, through S.family (reports: the report branding and
   each saved report, components/reports.js). A family's group holds no follows, only the app copy {v: 1, doc}, and
   follows the same rules as a list: the account wins unless only this device changed it.
   A family marked scope: "user" is the reader's own whatever workspace they work in (alerts opened and done,
   core/alert-state.js): it stays on their own account even when the other families move to an organization. Its
   write() may merge what the account sent with this device's copy; whatever differs is written back.

   In an organization (core/workspace.js says so, from GET /me), a watch list is one of two kinds, kept on the device
   list as scope: "team" or "private" (never in the list's app copy):
   - Team: the organization's (scope=org), the same for every member. Only confirmed team ownership
     in this workspace permits a shared write. A write the reader's role cannot make is put back to the organization's copy.
   - Private: the reader's own (scope=user), lists they kept on their own account before the organization included.
     Any member, a viewer too, makes and edits these; a new one's id starts "priv-" so it never meets an organization
     id. A private group under an id the organization already uses is left on the account, unread.
   S.promote(id) moves a private list into the organization (POST /follows/groups/{id}/promote); the copy gets a new
   id ("list-..."). Follows and the Settings alert level stay the reader's own (scope=user). The families' documents
   are the organization's too, kept by core/workspace.js, so they are not written here.

   Signed out, nothing here runs. Groups that belong to the retired apps are never read or written. */
(function () {
  "use strict";
  const SG = window.SG;
  const S = (SG.sync = {});
  // Server grants never travel in editable list documents or across accounts.
  let assignments = new Set(), reader = "", starts = {};
  const identity = () => JSON.stringify([SG.workspace?.me?.()?.org?.id, SG.workspace?.me?.()?.user_id]);
  S.assigned = (id) => reader === identity() && assignments.has(id);
  S.sessionStart = (code) => starts[code] || null;
  const STATE = "sync_state";
  const FOLLOW = "sg1-follows", MAJOR = "sg1-follows-major";
  const GROUP_RE = /^[A-Za-z0-9_.:-]{1,100}$/;
  const CARRIED_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const isCarried = (id) => typeof id === "string" && CARRIED_RE.test(id);
  // Assigned Team lists can have a short service id. Only the server can mark one assigned.
  const isList = (id, assigned = S.assigned(id)) => typeof id === "string" && GROUP_RE.test(id) &&
    (/^(my|priv|list)-/.test(id) || CARRIED_RE.test(id) || (assigned && /^[A-Za-z0-9_]/.test(id) && !id.startsWith("sg1-") && !(id in Object.prototype)));
  /* S.family({name, event, test(id), read() -> {groupId: doc}, write({groupId: doc}), label(id, doc), emit()}) */
  const fams = [];
  const famOf = (id) => fams.find((f) => f.test(id)) || null;
  const P = () => SG.platform;
  /* the organization's workspace, when the reader works in one (core/workspace.js) */
  const org = () => !!(SG.workspace && SG.workspace.isOrg());
  const ours = (id) => isList(id) || id === FOLLOW || id === MAJOR || (!org() && GROUP_RE.test(id || "") && !!famOf(id));
  const active = () => (org() ? [] : fams);
  /* a list's own path: the organization's when in one, unless the list is the reader's private one */
  const lp = (id, rest, priv) => `/follows/groups/${encodeURIComponent(id)}${rest || ""}${org() && !priv ? "?scope=org" : ""}`;
  const guided = id => /^(my|priv)-start-/.test(id);
  const personalId = id => /^priv-/.test(id);
  S.isTeamList = l => !!l && l.scope === "team" && !personalId(l.id) && org() &&
    !!l.teamOwner && l.teamOwner === SG.workspace.tenant();
  const isPriv = l => !S.isTeamList(l);
  // Group documents never grant ownership. Only the active workspace and
  // an explicit choice here or a scoped server read may bind a team list.
  const validOwner = who => {
    const a = SG.account, m = SG.workspace?.me?.();
    return who === identity() && !!a?.id && a.id === m?.user_id &&
      (a.org || null) === (m.org?.id || null) && !SG.auth?.stale?.();
  };
  function scopedApi(who) {
    const call = method => async (...args) => {
      if (!validOwner(who)) throw new Error("Workspace changed before sync");
      const r = await P()[method](...args);
      if (!validOwner(who)) throw new Error("Workspace changed during sync");
      return r;
    };
    return { get:call("get"), put:call("put"), del:call("del"), post:call("post") };
  }
  const REFUSED = "refused";
  const on = () => !!(P() && typeof P().signedIn === "function" && P().signedIn());
  const LEVELS = ["All", "Major", "Off"];

  /* app stage names on a list's alert setting, and the service's (workers/list_alerts.py STAGE_EVENTS) */
  const TO_STAGE = { hearings: "hearing", amend: "amended", votes: "floor_vote", final: "final", new: "new_filing" };
  const FROM_STAGE = Object.fromEntries(Object.entries(TO_STAGE).map(([a, b]) => [b, a]));
  /* Major, as Settings says it: an amendment, a committee adding or dropping a bill (its agenda), a roll call, the outcome */
  S.MAJOR_STAGES = ["amended", "hearing", "floor_vote", "final"];

  /* ---------- small helpers ---------- */
  const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys)
    : v && typeof v === "object" ? Object.keys(v).sort().reduce((o, k) => { if (v[k] !== undefined) o[k] = sortKeys(v[k]); return o; }, {}) : v);
  /* one string per value whatever its key order (the service stores the app copy as jsonb, which reorders keys) */
  const canon = (v) => JSON.stringify(sortKeys(v === undefined ? null : v));
  const texts = (xs, n, len) => (Array.isArray(xs) ? xs : []).filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim().slice(0, len)).slice(0, n);
  /* one record per workspace: the reader's own, or the organization's */
  const skey = () => (org() ? `${STATE}@${SG.workspace.tenant()}` : STATE);
  const state = () => { const v = SG.store.get(skey(), null); return v && typeof v === "object" && v.v === 1 ? v : { v: 1, init: false, docs: {}, seen: {}, alerts: {} }; };
  const keep = (st) => SG.store.set(skey(), st);
  /* the ids last written or read as private lists, so a delete goes to the reader's own account */
  const privs = (st) => (st.priv && typeof st.priv === "object" ? st.priv : (st.priv = {}));

  /* ---------- the device copy ---------- */
  const lists = () => { const v = SG.store.get("my_lists", []); return Array.isArray(v) ? v.filter((l) => l && isList(l.id)) : []; };
  const wsHere = () => (org() && SG.workspace.tenant()) || "user";
  /* a list absent from my_lists is only deleted on the account when this device recorded an explicit delete in
     my_lists_removed (components/college.js deleteList), never when my_lists was cleared or purged from cache */
  const deletedHere = (id) => {
    const v = SG.store.get("my_lists_removed", []), ws = wsHere();
    return Array.isArray(v) && v.some((r) => r && r.list && r.list.id === id && r.ws === ws);
  };
  const followMap = () => { const v = SG.store.get("follows", {}); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; };
  const listAlerts = () => { const v = SG.store.get("list_alerts", {}); return v && typeof v === "object" ? v : {}; };
  const level = () => { const v = SG.store.get("alerts", "Major"); return LEVELS.includes(v) ? v : "Major"; };
  const ALERT_DEF = { mode: "stages", stages: ["amend", "votes", "final"], campuses: [] };

  /* ---------- device copy to the account's ---------- */
  /* a bill key "2025R:HB1225" or a ref "bill:2026S1:SB1" as a bill follow */
  const billItem = (k) => {
    const m = String(k || "").replace(/^bill:/, "").match(/^([0-9]{4}[A-Z0-9]{1,4}):([A-Z]{1,4}\d{1,6})$/i);
    return m ? { type: "bill", bill: m[2].toUpperCase(), session_code: m[1] } : null;
  };
  const hearings = () => (((window.__DATA__ || {}).state || {}).hearings || []);
  const refItem = (ref) => {
    const r = String(ref || "");
    let m;
    if (/^bill:/.test(r)) return billItem(r);
    if ((m = r.match(/^committee:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i))) return { type: "committee", committee_id: m[1] };
    if ((m = r.match(/^hearing:(.+)$/))) {
      const h = hearings().find((x) => x.hearing_id === m[1]);
      const id = h && (h.platform_meeting_id || h.arkleg_meeting_id);
      return id ? { type: "hearing", meeting_id: String(id) } : null;
    }
    if (/^leg:/.test(r)) {
      let p = null;
      try { p = SG.db.resolve(r); } catch (e) { p = null; }
      return p && p.slug ? { type: "legislator", legislator: String(p.slug).slice(0, 120) } : null;
    }
    return null; /* local follows and anything the service has no record of stay in the app copy only */
  };
  /* the list's scope is where it is kept, not part of it */
  const listDoc = (l) => { const { scope, teamOwner, confirmed, submitted, undoToken, ...list } = l; return { v: 1, list }; };
  /* the list's keywords as one topic follow; its label is its key on the service, so the same row updates as they change */
  const KW_LABEL = "List keywords";
  const isKw = (i) => !!i && i.type === "topic" && i.label === KW_LABEL;
  // The editor limits new input to 80 characters. A saved subscription can
  // contain longer phrases and a group replacement must send them intact.
  const keywordTerms = terms => texts(terms, 20);
  const kwItem = (l) => {
    const terms = keywordTerms(l.keywords);
    if (!terms.length) return [];
    return [{ type: "topic", label: KW_LABEL, terms,
      ...(l.keywordJurisdiction && { jurisdiction:l.keywordJurisdiction }),
      exclude_terms: l.keywordExclusions || texts(l.mute, 20, 120) }];
  };
  /* a carried list's follows the app has no place for go back exactly as they came */
  const kept = (l) => (Array.isArray(l.keep) ? l.keep.filter((i) => i && typeof i === "object" && typeof i.type === "string" && !isKw(i)) : []);
  const listBody = (l) => ({
    ...(l.undoToken && { restore_token:l.undoToken }),
    label: String(l.name || "Untitled list").slice(0, 200),
    items: kwItem(l).concat([...new Set(l.bills || [])].map(billItem).filter(Boolean), kept(l)),
    goals: texts(l.goals, 8, 280),
    dismissed: texts(l.dismissed, 500, 64),
    muted_terms: texts(l.mute, 50, 120),
    app_state: listDoc(l),
  });
  // The service identifies a topic by lowercased label (or joined terms).
  // Do not let a keyword edit collapse two different subscriptions.
  const fitsGroup = body => {
    if (body.items.length > 500) return false;
    const topics = body.items.filter(i => i.type === "topic")
      .map(i => (i.label?.trim() || (i.terms || []).join(" ")).toLowerCase());
    return topics.length === new Set(topics).size;
  };
  const followDoc = () => ({ v: 1, follows: followMap(), level: level() });
  const followItems = (lv) => Object.entries(followMap()).filter(([, v]) => v === lv).map(([ref]) => refItem(ref)).filter(Boolean).slice(0, 500);
  const toAlerts = (a) => {
    const x = { ...ALERT_DEF, ...(a || {}) };
    let mode = ["all", "stages", "off"].includes(x.mode) ? x.mode : "stages";
    const stages = mode === "stages" ? [...new Set((x.stages || []).map((s) => TO_STAGE[s]).filter(Boolean))] : [];
    if (mode === "stages" && !stages.length) mode = "off"; /* no stage picked alerts on nothing, which the service calls off */
    const campuses = mode === "off" ? [] : texts(x.campuses, 60, 120);
    return { mode, stages, campuses, excluded: campuses.length ? texts(x.excluded, 60, 120) : [] };
  };
  const levelAlerts = (lv) => (lv === "Off" ? { mode: "off", stages: [], campuses: [], excluded: [] }
    : lv === "All" ? { mode: "all", stages: [], campuses: [], excluded: [] } : { mode: "stages", stages: S.MAJOR_STAGES.slice(), campuses: [], excluded: [] });
  /* the Following groups' alerts: the Settings level, and never more than the follow's own level */
  const followAlerts = (gid) => levelAlerts(level() === "Off" ? "Off" : gid === MAJOR || level() === "Major" ? "Major" : "All");
  const sameAlerts = (a, b) => canon(normAlerts(a)) === canon(normAlerts(b));
  const normAlerts = (a) => (a ? { mode: a.mode, stages: (a.stages || []).slice().sort(), campuses: (a.campuses || []).slice().sort(),
    ...(a.excluded?.length && { excluded:a.excluded.slice().sort() }) } : null);

  /* ---------- the account's copy to the device ---------- */
  const fromAlerts = (a) => ({ mode: a.mode, stages: (a.stages || []).map((s) => FROM_STAGE[s]).filter(Boolean), campuses: (a.campuses || []).slice(),
    ...(a.excluded?.length && { excluded:a.excluded.slice() }) });
  S.fromAlerts = fromAlerts;
  /* one follow as the account returns it, as the account takes it back (nothing the app cannot show is changed) */
  const followIn = (i) => {
    const o = { type: i.type, label: i.label || null, jurisdiction: i.jurisdiction || "AR" };
    if (i.type === "bill") { o.bill = i.bill; if (i.session_code) o.session_code = i.session_code; }
    else if (i.type === "committee") o.committee_id = i.committee_id;
    else if (i.type === "hearing") o.meeting_id = i.meeting_id;
    else if (i.type === "topic") { if (Array.isArray(i.terms) && i.terms.length) o.terms = i.terms; if (Array.isArray(i.exclude_terms) && i.exclude_terms.length) o.exclude_terms = i.exclude_terms; }
    else if (i.type === "legislator") o.legislator = i.legislator;
    return o;
  };
  /* only a bill the app writes back the same way is shown as one of the list's bills; any other rides in keep */
  const shownBill = (i) => i.type === "bill" && !!i.bill && !!i.session_code && (i.jurisdiction || "AR") === "AR" && !!billItem(`${i.session_code}:${i.bill}`);
  // The matcher uses the subscription row's jurisdiction. The embedded
  // document may predate it. Omitted jurisdiction means Arkansas on write.
  function readKeywords(l, items) {
    const keyword = items.find(isKw);
    delete l.keywordExclusions;
    delete l.keywordJurisdiction;
    if (!keyword) { delete l.keywords; return; }
    if (keyword.jurisdiction && keyword.jurisdiction !== "AR") l.keywordJurisdiction = keyword.jurisdiction;
    // PostgreSQL stores normalized terms. Retain the reader's capitalization
    // only when the matching subscription still has exactly those terms.
    const normalized = terms => canon((Array.isArray(terms) ? terms : []).map(t => String(t).toLowerCase()));
    if (normalized(l.keywords) !== normalized(keyword.terms)) l.keywords = keyword.terms || [];
    if (normalized(texts(l.mute, 20, 120)) !== normalized(keyword.exclude_terms))
      l.keywordExclusions = keyword.exclude_terms || [];
  }
  /* a carried group the app has never written: a list of its own, nothing on it dropped */
  const carriedFrom = (g) => {
    const items = g.items || [];
    /* a topic it watched reads as a goal, so the list suggests bills the same way */
    const topics = items.filter((i) => i.type === "topic" && !isKw(i)).map((i) => i.label || (i.terms || []).join(" "));
    const goals = (g.goals || []).length ? g.goals : texts(topics, 8, 280);
    const at = items.map((i) => Date.parse(i.created_at)).filter(Number.isFinite).sort((a, b) => a - b)[0] || Date.parse(g.updated_at) || 0;
    return { id: g.id, name: g.label || "Untitled list", goals, dismissed: g.dismissed || [], mute: g.muted_terms || [], at, carried: true };
  };
  /* the ref Following knows a carried committee, hearing or member by; null when the app has no record of it */
  const carriedRef = (i) => {
    const known = (r) => { try { return SG.db.resolve(r) ? SG.db.ref(r) : null; } catch (e) { return null; } };
    if (!i) return null;
    if (i.type === "committee" && i.committee_id) return known(`committee:${i.committee_id}`);
    if (i.type === "legislator" && i.legislator) return known(`leg:${i.legislator}`);
    if (i.type === "hearing" && i.meeting_id) {
      const h = hearings().find((x) => String(x.platform_meeting_id || "") === String(i.meeting_id) || String(x.arkleg_meeting_id || "") === String(i.meeting_id));
      return h ? known(`hearing:${h.hearing_id}`) : null;
    }
    return null;
  };
  S.carriedRef = carriedRef;
  const descriptionOf = (g) => {
    const a = g.app_state && g.app_state.list;
    /* a promoted list carries its private source's app copy under the source's id */
    if (a && (a.id === g.id || /^list-/.test(g.id))) {
      const { scope, teamOwner, confirmed, submitted, undoToken, ...l } = a;
      // Legacy writers can change group fields without updating app_state.
      // An empty array (or a cleared label) is an edit, not an absent field.
      if (g.label !== undefined) l.name = g.label || "Untitled list";
      if (Array.isArray(g.goals)) l.goals = g.goals;
      if (Array.isArray(g.dismissed)) l.dismissed = g.dismissed;
      if (Array.isArray(g.muted_terms)) l.mute = g.muted_terms;
      return { ...l, id: g.id };
    }
    if (isCarried(g.id)) return carriedFrom(g);
    /* a group with no app copy (written by hand): rebuilt from its fields */
    // Subscriptions can be restored before their group. Reading the same
    // partial group twice must yield the same document, even after reload.
    return { id: g.id, name: g.label || "Untitled list", goals: g.goals || [], dismissed: g.dismissed || [], mute: g.muted_terms || [], at: Date.parse(g.updated_at) || 0 };
  };
  const listOf = g => {
    const list = descriptionOf(g);
    if (!Array.isArray(g.items)) return list;
    // Promotion changes the group ID, not which rows are authoritative.
    // Guided review separately checks the embedded bills against the rows.
    if (!guided(g.id) || !list.bills) list.bills = subscribed(g);
    readKeywords(list, g.items);
    const keep = g.items.filter(i => !shownBill(i) && !isKw(i)).map(followIn);
    if (keep.length) list.keep = keep;
    else delete list.keep;
    return list;
  };
  const listFrom = g => ({ ...listOf(g), confirmed: true, scope: g.scope,
    ...(g.scope === "team" && { teamOwner: SG.workspace.tenant() }) });
  const followsFrom = (g, major) => {
    const d = g && g.app_state;
    if (d && d.follows && typeof d.follows === "object") return { follows: d.follows, level: LEVELS.includes(d.level) ? d.level : null };
    const m = {};
    const add = (grp, lv) => (grp && grp.items || []).forEach((i) => {
      if (i.type === "bill" && i.bill && i.session_code) m[`bill:${i.session_code}:${i.bill}`] = lv;
      else if (i.type === "committee" && i.committee_id) m[`committee:${i.committee_id}`] = lv;
    });
    add(g, "All"); add(major, "Major");
    return { follows: m, level: null };
  };

  /* ---------- status, for Settings ---------- */
  let status = { state: "idle", at: null, code: null };
  const say = (st, code) => { status = { state: st, at: Date.now(), code: code || null }; SG.emit("sync", status); };
  S.status = () => ({ ...status, on: on() });

  /* ---------- one call at a time ---------- */
  let chain = Promise.resolve();
  const queue = (fn, who = identity()) => {
    const run = () => who === identity() && fn();
    return (chain = chain.then(run, run).catch(e => { console.warn("sync:", e && e.message); }));
  };
  let applying = false;
  const emitLists = (key) => { applying = true; try { SG.emit("college", { what: "lists", key: key || null, from: "sync" }); } finally { applying = false; } };
  const emitAlerts = (id) => { applying = true; try { SG.emit("college", { what: "alerts", id, from: "sync" }); } finally { applying = false; } };
  const emitFollows = () => { applying = true; try { SG.emit("follows", { ref: null, level: null, from: "sync" }); } finally { applying = false; } };

  const fail = (r) => say(r.status === 0 ? "offline" : r.status === 404 ? "unavailable" : r.status === 401 ? "signed-out" : "error", r.code);
  /* the groups this file keeps: in an organization, its lists (scope=org, Team), the reader's own lists (Private) and
     their follows (scope=user) */
  // Never interpret a row revision as a date in the list description.
  const versionOf = g => g.updated_at || g.subscription_revision;
  const groupsNow = async (verifyOwner = false) => {
    const api = scopedApi(identity());
    const r = await api.get(org() ? "/follows?scope=user" : "/follows");
    if (r.ok && (verifyOwner || r.body?.owner) && r.body?.owner !== "user:" + SG.account.id) return { r: {status:409, code:"owner_changed"} };
    if (r.ok && r.body && Array.isArray(r.body.hidden_bills) && SG.setHiddenBills) SG.setHiddenBills(r.body.hidden_bills);
    if (!r.ok || !r.body || !Array.isArray(r.body.groups)) return { r };
    if (!org()) return { r, dates: r.body.session_starts, groups: r.body.groups.map(g => ({ ...g, scope:"private" })) };
    const o = await api.get("/follows?scope=org");
    if (o.ok && (verifyOwner || o.body?.owner) && o.body?.owner !== SG.workspace.tenant()) return { r: {status:409, code:"owner_changed"} };
    if (!o.ok || !o.body || !Array.isArray(o.body.groups)) return { r: o };
    const team = o.body.groups.filter((g) => g && !personalId(g.id) && isList(g.id, g.assigned === true)).map((g) => ({ ...g, scope: "team" }));
    const tids = new Set(team.map((g) => g.id));
    const mine = r.body.groups.filter((g) => g && isList(g.id, false) && !tids.has(g.id)).map((g) => ({ ...g, scope: "private" }));
    return { r: o, dates: r.body.session_starts, groups: [...team, ...mine, ...r.body.groups.filter((g) => g && (g.id === FOLLOW || g.id === MAJOR))] };
  };

  /* a carried committee, hearing or member turned Off in Following leaves its carried list too. One that was already
     Off when the list was carried here (st.carriedOff) stays on the list until it is turned on and then Off again */
  const prune = (st) => {
    const m = followMap(), raw = SG.store.get("my_lists", []);
    if (!Array.isArray(raw)) return false;
    const held = st.carriedOff && typeof st.carriedOff === "object" ? st.carriedOff : {};
    for (const ref of Object.keys(held)) if (m[ref] !== "Off") delete held[ref];
    let changed = false;
    const next = raw.map((l) => {
      if (!l || !l.carried || !kept(l).length) return l;
      const keep = kept(l).filter((i) => { const ref = carriedRef(i); return !(ref && m[ref] === "Off" && !held[ref]); });
      if (keep.length === kept(l).length) return l;
      changed = true;
      const next = { ...l, keep };
      if (!keep.length) delete next.keep;
      return next;
    });
    if (changed) SG.store.set("my_lists", next);
    return changed;
  };

  /* ---------- write: every group whose device copy changed since it was last written ---------- */
  /* nothing is read or written until core/workspace.js has said whose workspace this is */
  let ready = false;
  // Keep the reviewed document separate from the server's bill subscriptions.
  // A 200 response, the app_state mirror or an equal count alone is insufficient.
  const pending = st => st.pending || (st.pending = {});
  // Older clients can replace subscriptions without changing app_state.
  // Use the account's actual bill set for review, in either direction.
  const subscribed = g => [...new Set((g.items || []).filter(shownBill)
    .map(i => i.session_code + ":" + i.bill.toUpperCase()))];
  const sameBills = (a, b) => canon([...new Set(a || [])].sort()) === canon([...b].sort());
  const sameSubscriptions = (a, b) => sameBills(a.bills, b.bills || []) &&
    canon(kept(a)) === canon(kept(b)) && canon(kwItem(a)) === canon(kwItem(b));
  const content = l => ({ ...listDoc(l).list, at: undefined, bills: [...(l.bills || [])].sort() });
  const sameDraft = (a, b) => canon(content(a)) === canon(content(b));
  const sameDescription = (a, b) => a.name === b.name && canon(a.goals || []) === canon(b.goals || []);
  const listOwner = l => isPriv(l) ? "user:" + SG.account.id : SG.workspace.tenant();
  const reviewed = (l, alerts) => ({ owner:listOwner(l), list:content(l), alerts:normAlerts(alerts) });
  // Captured before the first request. Never infer what was reviewed from a
  // later pull, which may describe a different list or a new alert setting.
  S.review = id => {
    const l = lists().find(x => x.id === id);
    return l && canon(reviewed(l, toAlerts(listAlerts()[id])));
  };
  // Capture both sides at the click. A reconnect already in the queue can
  // update the cache before the choice runs, and typing can continue during GET.
  const choiceKey = (st, id) => canon([st.seen[id], st.docs[id], st.alerts[id], S.review(id)]);
  function amendLocal(id, update) {
    const raw = SG.store.get("my_lists", []);
    const found = raw.find(x => x?.id === id);
    if (!found) return;
    update(found);
    SG.store.set("my_lists", raw);
  }
  function markConfirmed(l) {
    amendLocal(l.id, row => {
      row.confirmed = true;
      delete row.submitted;
      delete row.undoToken;
    });
  }
  // A previously deleted draft gets another ID only upon a new explicit save.
  // Automated work always retains the original ID.
  function retire(id) {
    if (!guided(id)) return;
    const retired = SG.store.get("retired_drafts", {});
    retired[id] = true;
    SG.store.set("retired_drafts", retired);
  }
  S.newDraftId = base => {
    const retired = SG.store.get("retired_drafts", {});
    let id = base;
    for (let n = 2; retired[id]; n++) id = base + "-" + n;
    return id;
  };
  function recordUndo(id, token) {
    retire(id);
    const removed = SG.store.get("my_lists_removed", []);
    const entry = removed.find(r => r.ws === wsHere() && r.list?.id === id);
    if (entry) {
      entry.undoToken = token;
      SG.store.set("my_lists_removed", removed);
    } else {
      // Undo may have won the race with the DELETE response.
      amendLocal(id, l => { l.undoToken = token; delete l.confirmed; });
    }
  }
  function changedDuringSave(st, l) {
    const id = l.id, prior = JSON.parse(st.docs[id]).list;
    const alerts = st.alerts[id] && st.alerts[id] !== REFUSED ? JSON.parse(st.alerts[id]) : {mode:"all"};
    amendLocal(id, row => {
      row.submitted = { ...reviewed(prior, alerts), owner:listOwner(l), conflict:true };
    });
    setTimeout(() => S.pull(), 0);
  }
  function keepConflict(st, expected, account, alerts) {
    const { id, bills } = account;
    st.docs[id] = canon(listDoc(account));
    st.alerts[id] = canon(normAlerts(alerts));
    pending(st)[id] = [];
    amendLocal(id, row => {
      row.confirmed = true;
      row.submitted = { ...expected, conflict:true, accountBills:bills };
    });
  }
  // Bill membership is independent of a remote rename or goal edit. Carry
  // over the new description only if neither side touched the other's fields.
  // writeGuided still requires the exact account revision for the merged PUT.
  function mergeBillEdit(st, l) {
    const { id, submitted:base } = l;
    if (!base?.conflict || !base.accountBills || base.owner !== listOwner(l) ||
        !st.seen[id] || !st.docs[id] || !st.alerts[id] || st.alerts[id] === REFUSED ||
        sameBills(l.bills, base.list.bills) ||
        !sameDraft(l, { ...base.list, bills:l.bills, lastRemoved:l.lastRemoved }) ||
        !sameAlerts(toAlerts(listAlerts()[id]), base.alerts) ||
        !sameAlerts(JSON.parse(st.alerts[id]), base.alerts)) return;
    const account = JSON.parse(st.docs[id]).list;
    if (sameDescription(account, base.list) ||
        !sameDraft(account, { ...base.list, name:account.name, goals:account.goals })) return;
    amendLocal(id, row => {
      // Another list in this batch may have awaited a network request.
      if (canon(row) !== canon(l)) return;
      row.name = l.name = account.name;
      row.goals = l.goals = account.goals;
      delete row.submitted;
      delete l.submitted;
    });
  }
  async function writeOrdinary(api, st, l, priv) {
    const { id } = l, body = listBody(l);
    // A partial replacement would silently drop follows at the end of
    // the list. The server can reject unresolved rows atomically when
    // the request is tied to the revision that supplied those rows.
    if (!fitsGroup(body)) return { status:409, code:"subscriptions_pending" };
    if (st.seen[id]) {
      body.expected_updated_at = st.seen[id];
      const alerts = toAlerts(listAlerts()[id]);
      if (st.alerts[id] !== REFUSED && canon(normAlerts(alerts)) !== st.alerts[id])
        body.replacement_alerts = alerts;
    }
    const r = await api.put(lp(id, "", priv), body);
    if (!r.ok) {
      if (body.expected_updated_at && r.status === 409 && r.code === "list_changed") changedDuringSave(st, l);
      return r;
    }
    if (r.body?.unresolved?.length || (r.body?.accepted != null && r.body.accepted !== body.items.length))
      return { status:409, code:"subscriptions_pending" };
    if (body.replacement_alerts) st.alerts[id] = canon(normAlerts(body.replacement_alerts));
    return r;
  }
  async function writeGuided(api, st, l, initial, priv) {
    const { id } = l, scope = priv ? "user" : "org";
    const body = listBody(l);
    const choice = toAlerts(listAlerts()[id] || (initial ? {mode:"off"} : undefined));
    const missing = pending(st);
    missing[id] = [...new Set(l.bills || [])];
    // Do not truncate an older client's other subscriptions at the item cap.
    if (!fitsGroup(body) || missing[id].length + kwItem(l).length + kept(l).length !== body.items.length) return null;
    // An item can disappear between review and a reconnect.
    if (missing[id].some(k => SG.isHiddenBill?.("bill:" + k) || SG.hidesSession?.(k.split(":")[0]))) return null;
    // A request without its receipt must be reconciled by a read first.
    if (initial) {
      const submitted = reviewed(l, choice);
      amendLocal(id, row => { row.submitted = submitted; });
      if (!lists().some(x => x.id === id && x.submitted)) return null;
    } else {
      if (!st.seen[id]) return null;
      body.expected_updated_at = st.seen[id];
      if (canon(normAlerts(choice)) !== st.alerts[id]) body.replacement_alerts = choice;
    }
    const base = "/follows/groups/" + encodeURIComponent(id);
    const r = initial
      ? await api.put(base + "/guided?scope=" + scope, { ...body, initial_alerts:choice,
          expected_user_id:SG.account.id, expected_org_id:SG.account.org || null })
      : await api.put(lp(id, "", priv), body);
    const exists = initial && r.status === 409 && (r.code === "guided_exists" || r.body?.detail === "guided_exists");
    if (!r.ok && !exists) {
      if (initial && r.status) amendLocal(id, row => { delete row.submitted; });
      if (!initial && r.status === 409 && r.code === "list_changed") changedDuringSave(st, l);
      return r;
    }
    if (!exists && (!Array.isArray(r.body?.unresolved) || r.body.unresolved.length ||
        r.body.accepted !== body.items.length)) {
      if (initial && r.body?.accepted === 0 && r.body?.unresolved?.length)
        amendLocal(id, row => { delete row.submitted; });
      const unresolved = new Set(Array.isArray(r.body?.unresolved) ? r.body.unresolved : []);
      const failed = missing[id].filter(k => unresolved.has("bill/" + k.split(":")[1]));
      if (failed.length) missing[id] = failed;
      return null;
    }
    // The server accepted this ID (or already has it). A later missing
    // row means deletion. This fact survives a denied GET and a team join.
    if (initial) amendLocal(id, row => { row.confirmed = true; });
    const read = await api.get("/follows?scope=" + scope);
    // A rejected read cannot disprove a committed write.
    if (!read.ok) return null;
    const owner = listOwner(l);
    if (read.body?.owner !== owner) return null;
    const g = read.body?.groups?.find(x => x.id === id);
    if (!g || !g.app_state?.list) return null;
    const bills = subscribed(g), account = listOf(g);
    if (!sameDescription(l, account) || l.keywordJurisdiction !== account.keywordJurisdiction) {
      privs(st)[id] = priv ? 1 : 0;
      if (g.updated_at) st.seen[id] = g.updated_at;
      else delete st.seen[id];
      keepConflict(st, reviewed(l, choice), { ...account, bills }, g.alerts || {mode:"all"});
      return null;
    }
    if (!sameDraft(l, g.app_state.list) || !sameDraft(l, account)) return null;
    if (!sameBills(l.bills, bills) || !sameAlerts(choice, g.alerts || { mode:"all" })) {
      missing[id] = missing[id].filter(k => !bills.includes(k));
      if (!initial) changedDuringSave(st, l);
      return null;
    }
    st.alerts[id] = canon(normAlerts(choice));
    if (g.updated_at) st.seen[id] = g.updated_at;
    delete missing[id];
    return r.ok ? r : {ok:true};
  }

  // The first scoped read checks the write. Keep the exact submission pending
  // until the last account snapshot also agrees, including after a timeout.
  function awaitConfirmation(st, l) {
    const submission = reviewed(l, JSON.parse(st.alerts[l.id]));
    amendLocal(l.id, row => {
      row.confirmed = true;
      row.submitted = submission;
      delete row.undoToken;
    });
  }
  function forgetLists(st, gone) {
    const settings = listAlerts();
    for (const id of gone) {
      delete st.docs[id]; delete st.seen[id]; delete st.alerts[id]; delete privs(st)[id];
      retire(id);
      delete pending(st)[id]; delete settings[id];
    }
    SG.store.set("list_alerts", settings);
  }
  function verifyGuided(st, groups, verifying) {
    const byId = new Map(groups.map(g => [g.id, g]));
    const gone = new Set();
    let changed = false;
    for (const l of lists()) {
      const id = l.id;
      if (!guided(id) || !st.docs[id] || st.docs[id] === REFUSED || st.alerts[id] === REFUSED) continue;
      // A write elsewhere can also reveal a newer copy of a synced list.
      // Never confirm an unresolved write or conflict from an unrelated push.
      const written = verifying.has(id);
      if (!written && (l.submitted || pending(st)[id] || !st.alerts[id])) continue;
      const expected = written ? l.submitted : {
        owner:listOwner(l), list:JSON.parse(st.docs[id]).list, alerts:JSON.parse(st.alerts[id])
      };
      if (!expected || expected.owner !== listOwner(l)) continue;
      const g = byId.get(id);
      if (!g || (g.scope === "private") !== isPriv(l)) {
        gone.add(id);
        continue;
      }
      const bills = subscribed(g), alerts = g.alerts || {mode:"all"};
      if (g.updated_at) st.seen[id] = g.updated_at;
      else delete st.seen[id];
      const account = { ...listFrom(g), bills };
      // Only a document write promises to refresh the embedded mirror. An
      // alerts-only save must still match all effective fields and subscriptions.
      if (sameDraft(expected.list, account) && sameAlerts(expected.alerts, alerts) &&
          (verifying.get(id) !== "document" || (g.app_state?.list && sameDraft(expected.list, g.app_state.list)))) {
        if (written) markConfirmed(l);
        continue;
      }
      // Keep both choices. A decision is valid only against this snapshot,
      // which pull checks again before any conditional replacement.
      keepConflict(st, expected, account, alerts);
      changed = true;
    }
    if (gone.size) {
      forgetLists(st, gone);
      SG.store.set("my_lists", SG.store.get("my_lists", []).filter(l => !gone.has(l?.id)));
    }
    keep(st);
    if (changed || gone.size) emitLists();
    return gone.size > 0;
  }

  const push = async () => {
    const who = identity();
    if (!on() || !ready || reader !== who || !validOwner(who)) return;
    const st = state();
    if (!st.init) return; /* nothing is written before the account's copy has been read once */
    if (prune(st)) emitLists();
    const api = scopedApi(who);
    let wrote = false, bad = null, refused = 0, blocked = false, atLimit = false, deleted = false;
    /* the reader's role cannot make this change: the organization's copy comes back on the next read */
    const refuse = (id, alerts) => { if (alerts) st.alerts[id] = REFUSED; else { st.docs[id] = REFUSED; delete st.seen[id]; } refused++; };
    const mine = lists(), pv = privs(st), verifying = new Map();
    for (const l of mine) {
      const priv = isPriv(l);
      // A team draft from another workspace must never be replayed as a
      // personal list or rebound to the current team.
      if ((l.scope === "team" && priv) || st.docs[l.id] === REFUSED) continue;
      if (guided(l.id) && l.submitted) mergeBillEdit(st, l);
      if (l.submitted) continue;
      const c = canon(listDoc(l));
      const initial = !st.docs[l.id] && guided(l.id);
      // A subscription-only recovery has no version for a safe replacement.
      // Keep the baseline on the draft, including for alert-only edits.
      // Older servers omitted the version field for carried UUIDs.
      // Explicit null means a restore is incomplete, even for those IDs.
      if ((!isCarried(l.id) || st.seen[l.id] === null) && st.docs[l.id] && !st.seen[l.id] && st.alerts[l.id] && st.alerts[l.id] !== REFUSED) {
        const prior = JSON.parse(st.docs[l.id]).list, alerts = JSON.parse(st.alerts[l.id]);
        if (!sameDraft(l, prior) || !sameAlerts(toAlerts(listAlerts()[l.id]), alerts)) {
          const base = { ...reviewed(prior, alerts), owner:listOwner(l) };
          amendLocal(l.id, row => { row.submitted = base; });
          pending(st)[l.id] = [];
        }
        continue;
      }
      if (st.docs[l.id] !== c || pending(st)[l.id]) {
        const r = guided(l.id) ? await writeGuided(api, st, l, initial, priv)
          : await writeOrdinary(api, st, l, priv);
        if (!r) continue; // Missing or unverified subscriptions stay pending.
        if (r.ok) {
          st.docs[l.id] = c;
          wrote = true;
          pv[l.id] = priv ? 1 : 0;
          if (guided(l.id)) {
            verifying.set(l.id, "document");
            awaitConfirmation(st, l);
          } else markConfirmed(l);
        } else if (r.status === 410 && r.code === "list_deleted") {
          retire(l.id);
          deleted = true;
          refuse(l.id);
          delete pending(st)[l.id];
          amendLocal(l.id, row => { delete row.undoToken; row.confirmed = true; });
          continue;
        } else if (r.status === 403 || (initial && r.status === 413)) {
          refuse(l.id);
          if (initial) {
            atLimit ||= r.status === 413;
            delete pending(st)[l.id];
            delete st.docs[l.id];
            delete st.alerts[l.id];
            // Only discard a definitively rejected new local draft. An
            // ambiguous timeout stays available for a same-id retry.
            const raw = SG.store.get("my_lists", []);
            SG.store.set("my_lists", raw.filter(x => x?.id !== l.id));
            const settings = listAlerts();
            delete settings[l.id];
            SG.store.set("list_alerts", settings);
            emitLists();
          }
          continue;
        } else { bad = r; break; }
      }
      const al = toAlerts(listAlerts()[l.id]);
      if (st.docs[l.id] === c && st.alerts[l.id] !== REFUSED && st.alerts[l.id] !== canon(normAlerts(al))) {
        if (guided(l.id) && !st.seen[l.id]) continue;
        const preference = st.seen[l.id] ? { ...al, expected_updated_at:st.seen[l.id] } : al;
        const r = await api.put(lp(l.id, "/alerts", priv), preference);
        if (r.ok) {
          st.alerts[l.id] = canon(normAlerts(al));
          wrote = true;
          if (guided(l.id)) {
            if (!verifying.has(l.id)) verifying.set(l.id, "alerts");
            awaitConfirmation(st, l);
          }
        } else if (st.seen[l.id] && r.status === 409 && r.code === "list_changed") {
          changedDuringSave(st, l);
          bad = r;
          break;
        }
        else if (r.status === 410 && r.code === "list_deleted") { deleted = true; refuse(l.id); }
        else if (r.status === 403) refuse(l.id, true);
        else { bad = r; break; }
      }
    }
    /* a list deleted here: gone from the account too (only when this device recorded an explicit delete) */
    if (!bad) {
      const have = new Set(mine.map((l) => l.id));
      for (const id of Object.keys(pending(st))) {
        if (have.has(id)) continue;
        // A reader can explicitly delete a committed draft before its
        // confirmation read returned. There may be no saved document yet.
        const removed = SG.store.get("my_lists_removed", []).find(r => r.ws === wsHere() && r.list?.id === id);
        const l = removed?.list;
        if (!st.docs[id] && l?.submitted && l.submitted.owner === listOwner(l)) {
          st.docs[id] = canon(listDoc(l));
          pv[id] = isPriv(l) ? 1 : 0;
        }
        delete pending(st)[id];
      }
      for (const id of Object.keys(st.docs).filter((x) => isList(x) && !have.has(x) && st.docs[x] !== REFUSED)) {
        if (!deletedHere(id)) { delete st.docs[id]; delete st.seen[id]; delete st.alerts[id]; delete pv[id]; continue; }
        const r = await api.del(lp(id, "", personalId(id) || pv[id] !== 0), { headers: { "x-sg-delete-reason": "manual" } });
        if (r.ok || r.status === 404) {
          if (r.body?.restore_token) recordUndo(id, r.body.restore_token);
          delete st.docs[id]; delete st.seen[id]; delete st.alerts[id]; delete pv[id]; wrote = true;
        }
        else if (r.status === 403) refuse(id);
        else if (r.status === 429) { blocked = true; bad = r; break; }
        else { bad = r; break; }
      }
    }
    /* each family's documents, and the ones deleted here */
    for (const f of active()) {
      if (bad) break;
      const here = f.read();
      for (const [id, doc] of Object.entries(here)) {
        if (!GROUP_RE.test(id) || !f.test(id)) continue;
        const app = { v: 1, doc }, c = canon(app);
        if (st.docs[id] === c || (!st.docs[id] && f.isEmpty?.(doc))) continue;
        const r = await api.put(`/follows/groups/${encodeURIComponent(id)}`, { label: String(f.label(id, doc) || id).slice(0, 200), items: [], app_state: app });
        if (r.ok) { st.docs[id] = c; delete st.seen[id]; wrote = true; }
        else if (r.status === 413) console.warn("sync:", id, "is too large for the account; kept on this device");
        else { bad = r; break; }
      }
      if (bad) break;
      for (const id of Object.keys(st.docs).filter((x) => f.test(x) && !(x in here))) {
        const r = await api.del(`/follows/groups/${encodeURIComponent(id)}`);
        if (r.ok || r.status === 404) { delete st.docs[id]; delete st.seen[id]; wrote = true; } else { bad = r; break; }
      }
    }
    // An account without follows or a custom level has nothing to initialize.
    // An existing document still needs a write when its last follow is cleared.
    const fd = followDoc();
    if (!bad && (st.docs[FOLLOW] || st.followWrite || Object.keys(fd.follows).length || fd.level !== "Major")) {
      const c = canon(fd);
      if (st.followWrite || st.docs[FOLLOW] !== c) {
        // If only one group reaches the server, retry both even after a clear.
        st.followWrite = true;
        keep(st);
        const r1 = await api.put(`/follows/groups/${FOLLOW}`, { label: "Following", items: followItems("All"), app_state: fd });
        const r2 = r1.ok ? await api.put(`/follows/groups/${MAJOR}`, { label: "Following, major changes", items: followItems("Major") }) : r1;
        if (r1.ok && r2.ok) { st.docs[FOLLOW] = c; delete st.followWrite; delete st.seen[FOLLOW]; wrote = true; } else bad = r1.ok ? r2 : r1;
      }
      for (const gid of [FOLLOW, MAJOR]) {
        if (bad) break;
        const al = followAlerts(gid);
        if (st.alerts[gid] === canon(normAlerts(al))) continue;
        const r = await api.put(`/follows/groups/${gid}/alerts`, al);
        if (r.ok) st.alerts[gid] = canon(normAlerts(al)); else bad = r;
      }
    }
    keep(st);
    if (blocked) { say("error", "bulk_delete_blocked"); setTimeout(() => S.pull(), 0); return; }
    if (bad) { fail(bad); return; }
    /* what the account now says each written group was last changed at, so a later read can tell its change from ours */
    if (wrote) {
      const hasGuided = mine.some(l => guided(l.id));
      const { groups, r } = await groupsNow(hasGuided);
      if (!validOwner(who)) return;
      if (!groups && verifying.size) { fail(r); return; }
      if (groups) {
        const st2 = state();
        for (const g of groups) {
          if (guided(g.id) || !ours(g.id) || !versionOf(g)) continue;
          // A concurrent editor can leave the app mirror unchanged. Don't
          // adopt their revision without also adopting their actual rows.
          if (isList(g.id)) {
            if (!st2.docs[g.id] || st2.docs[g.id] === REFUSED ||
                !sameDraft(JSON.parse(st2.docs[g.id]).list, listOf(g)) ||
                !st2.alerts[g.id] || st2.alerts[g.id] !== canon(normAlerts(g.alerts || {mode:"all"}))) continue;
          } else if (st2.docs[g.id] !== canon(g.app_state)) continue;
          st2.seen[g.id] = versionOf(g);
        }
        if (hasGuided) {
          if (verifyGuided(st2, groups, verifying)) { say("refused", "deleted"); return; }
        } else keep(st2);
      }
    }
    if (refused) { say("refused", deleted ? "deleted" : atLimit ? "cap" : "role"); setTimeout(() => S.pull(), 0); return; }
    if (Object.keys(pending(st)).length || lists().some(l => l.submitted)) { say("error", "subscriptions_pending"); return; }
    // A queued no-op cannot confirm a list the last read found deleted.
    if (!wrote && status.code === "deleted") return;
    say("saved");
  };

  /* ---------- read: the account's copy, merged into the device's ---------- */
  const pull = async (retryId, resolution, atClick) => {
    if (!on() || !ready || !validOwner(identity())) return;
    say("working");
    const who = identity();
    const got = await groupsNow();
    if (who !== identity()) return;
    if (!got.groups) { fail(got.r); return; }
    const old = JSON.stringify([reader, [...assignments], starts]);
    reader = who;
    assignments = new Set(got.groups.filter(g => g?.scope === "team" && g.assigned === true).map(g => g.id));
    starts = got.dates || {};
    const groups = got.groups.filter((g) => g && ours(g.id));
    const byId = Object.fromEntries(groups.map((g) => [g.id, g]));
    const st = state();
    const first = !st.init;
    let mine = lists();
    const local = Object.fromEntries(mine.map((l) => [l.id, l]));
    let listsChanged = old !== JSON.stringify([reader, [...assignments], starts]);

    /* lists */
    const pv = privs(st);
    const keepAlerts = new Set(), localAlerts = listAlerts(), pendingIds = new Set(Object.keys(pending(st)));
    for (const g of groups.filter((x) => isList(x.id))) {
      const sv = listFrom(g), l = local[g.id];
      pv[g.id] = g.scope === "private" ? 1 : 0;
      let inconsistent = false;
      const version = versionOf(g);
      if (version === null) st.seen[g.id] = null;
      else if (!version) delete st.seen[g.id];
      delete pending(st)[g.id];
      if (guided(g.id)) {
        const actual = subscribed(g);
        // A previously cached revision is invalid once metadata disappears.
        if (version && !st.seen[g.id] && l && !l.at && sv.at && l.scope === sv.scope && l.teamOwner === sv.teamOwner) {
          l.at = sv.at;
          listsChanged = true;
        }
        if (!sameBills(sv.bills, actual)) {
          inconsistent = true;
          sv.bills = actual;
          // Preserve the draft until the reader chooses a version. A fresh
          // device with no draft just reads the current account subscriptions.
          if (l && !l.submitted && !sameBills(l.bills, actual) &&
              (!st.docs[g.id] || st.docs[g.id] !== canon(listDoc(sv)))) {
            l.submitted = { ...reviewed(l, toAlerts(localAlerts[g.id])), conflict:true };
          }
        }
      }
      const sc = canon(listDoc(sv));
      // A pull can race a local edit, including after a reload with an older
      // cached app_state at the very same revision. Keep both copies for review.
      if (l && !l.submitted && l.scope === sv.scope && l.teamOwner === sv.teamOwner &&
          st.docs[g.id] && st.docs[g.id] !== REFUSED && st.alerts[g.id] && st.alerts[g.id] !== REFUSED) {
        const prior = JSON.parse(st.docs[g.id]).list, alerts = JSON.parse(st.alerts[g.id]);
        const edited = !sameDraft(l, prior) || !sameAlerts(toAlerts(localAlerts[g.id]), alerts);
        const changed = !sameDraft(sv, prior) || !sameAlerts(g.alerts || {mode:"all"}, alerts);
        // Older devices omitted ordinary subscriptions even at this same
        // revision. Preserve dirty drafts until the reader reviews both sets.
        const protect = guided(g.id) || !sameSubscriptions(sv, prior) || !sameSubscriptions(l, prior) ||
          (!isCarried(g.id) && !version);
        if (edited && protect && (changed || !version)) {
          l.submitted = { ...reviewed(prior, alerts), owner:listOwner(l), conflict:changed };
        } else if (edited && !changed && version) {
          // The other writer saved identical content. Keep the pending edit
          // and submit it against the refreshed revision.
          st.seen[g.id] = version;
        }
      }
      if (l?.submitted && l.submitted.owner === listOwner(sv)) {
        const original = l.submitted, choice = toAlerts(localAlerts[g.id]);
        const remoteAlerts = g.alerts || {mode:"all"};
        const localChanged = !sameDraft(l, original.list) || !sameAlerts(choice, original.alerts);
        const remoteChanged = !sameDraft(sv, original.list) || !sameAlerts(remoteAlerts, original.alerts);
        const same = sameDraft(l, sv) && sameAlerts(choice, remoteAlerts);
        const decision = g.id === retryId && original.conflict && atClick === choiceKey(st, g.id) && sc === st.docs[g.id] &&
          version === st.seen[g.id] && canon(normAlerts(remoteAlerts)) === st.alerts[g.id] ? resolution : null;
        if ((localChanged || original.conflict || inconsistent || !sameDescription(original.list, sv)) &&
            !same && decision !== "account") {
          // Preserve a correction made while waiting. A concurrent remote
          // edit must be resolved explicitly before either version is lost.
          const next = { ...l, confirmed:true };
          if ((remoteChanged || original.conflict || inconsistent) && decision !== "local") {
            next.submitted = { ...original, conflict:true, accountBills:sv.bills || [] };
            pending(st)[g.id] = [];
          } else if (!version) {
            // A draft is only eligible for retry after the group is restored.
            next.submitted = reviewed(sv, remoteAlerts);
            pending(st)[g.id] = [];
          } else {
            delete next.submitted;
            delete next.undoToken;
          }
          mine = mine.map(x => x.id === g.id ? next : x);
          listsChanged = true;
          keepAlerts.add(g.id);
          st.docs[g.id] = sc;
          st.alerts[g.id] = canon(normAlerts(remoteAlerts));
          if (version) st.seen[g.id] = version;
          else if (version === undefined) delete st.seen[g.id];
          continue;
        }
        // Adopt the confirmed version. Setup checks it against the exact
        // review snapshot before showing a receipt.
        mine = mine.map(x => x.id === g.id ? sv : x);
        listsChanged = true;
        st.docs[g.id] = sc;
        if (version) st.seen[g.id] = version;
        delete st.alerts[g.id];
        continue;
      }
      /* a carried group the app never wrote has no change time: it moved when what it holds changed */
      const serverMoved = version ? version !== st.seen[g.id] : sc !== st.docs[g.id];
      if (!l) {
        /* deleted here since the last write, and not changed on the account since: the delete stands (push sends it),
           only when this device recorded an explicit delete (never when my_lists was cleared or purged) */
        if (deletedHere(g.id) && ((!first && st.docs[g.id] && !serverMoved) ||
            (guided(g.id) && !st.docs[g.id] && pendingIds.has(g.id)))) {
          st.docs[g.id] = sc;
          continue;
        }
        mine = [sv, ...mine]; listsChanged = true;
      } else {
        const dirty = canon(listDoc(l)) !== st.docs[g.id];
        /* changed only here: ours is written next, where the account keeps it */
        if (!first && dirty && !serverMoved && st.docs[g.id] !== REFUSED && l.scope === sv.scope && l.teamOwner === sv.teamOwner) {
          if (!l.confirmed) { mine = mine.map(x => x.id === g.id ? { ...x, confirmed:true } : x); listsChanged = true; }
          continue;
        }
        if (canon(listDoc(l)) !== sc || !l.confirmed || l.scope !== sv.scope || l.teamOwner !== sv.teamOwner) { mine = mine.map((x) => (x.id === g.id ? sv : x)); listsChanged = true; }
      }
      st.docs[g.id] = sc;
      if (version) st.seen[g.id] = version;
    }
    // On the first organization pull, account history is under the old
    // personal sync key. Reconcile it before retrying any uncommitted edits.
    const personal = org() && SG.store.get(STATE, null);
    if (retryId && !byId[retryId]) {
      const l = local[retryId];
      if (l?.submitted && !l.confirmed && l.submitted.owner === listOwner(l)) {
        delete l.submitted;
        listsChanged = true;
      }
    }
    const gone = new Set(mine.filter(l => !byId[l.id] && (
      (l.scope === "team" && !S.isTeamList(l)) ||
      (!l.undoToken && (l.confirmed || st.docs[l.id] || (isPriv(l) && personal?.docs?.[l.id])))
    )).map(l => l.id));
    if (gone.size) {
      mine = mine.filter(l => !gone.has(l.id));
      forgetLists(st, gone);
      listsChanged = true;
    }
    /* order: newest list first, as the app makes them */
    if (listsChanged) {
      mine.sort((a, b) => (b.at || 0) - (a.at || 0));
      SG.store.set("my_lists", mine);
    }

    /* each family's documents: the same rules as a list */
    const famsChanged = [];
    for (const f of active()) {
      const here = { ...f.read() };
      let changed = false;
      for (const g of groups.filter((x) => f.test(x.id))) {
        const a = g.app_state;
        if (!a || a.v !== 1 || a.doc == null) continue;
        const sc = canon(a), serverMoved = !g.updated_at || g.updated_at !== st.seen[g.id];
        if (!(g.id in here)) {
          if (!first && st.docs[g.id] && !serverMoved) continue;
          here[g.id] = a.doc; changed = true;
        } else {
          const hc = canon({ v: 1, doc: here[g.id] });
          if (!first && hc !== st.docs[g.id] && !serverMoved) continue;
          if (hc !== sc) { here[g.id] = a.doc; changed = true; }
        }
        st.docs[g.id] = sc;
        if (g.updated_at) st.seen[g.id] = g.updated_at;
      }
      if (!first) for (const id of Object.keys(here)) if (!byId[id] && st.docs[id]) { delete here[id]; delete st.docs[id]; delete st.seen[id]; changed = true; }
      if (changed) { f.write(here); famsChanged.push(f); }
    }

    /* each list's alert setting */
    const la = listAlerts();
    let alertsChanged = [];
    for (const g of groups.filter((x) => isList(x.id))) {
      if (keepAlerts.has(g.id) || !mine.some((l) => l.id === g.id)) continue;
      /* no setting row on the account means every update (the service removes the row for All) */
      const ga = g.alerts || { mode: "all", stages: [], campuses: [] };
      const mineA = toAlerts(la[g.id]), sa = normAlerts(ga);
      const localMoved = st.alerts[g.id] !== REFUSED && canon(normAlerts(mineA)) !== st.alerts[g.id];
      const serverMoved = canon(sa) !== st.alerts[g.id];
      if (!first && localMoved && !serverMoved) continue;
      if (!sameAlerts(mineA, ga)) { la[g.id] = fromAlerts(ga); alertsChanged.push(g.id); }
      st.alerts[g.id] = canon(sa);
    }
    if (alertsChanged.length) SG.store.set("list_alerts", la);

    /* follows and the Settings level */
    let followsChanged = false;
    const fg = byId[FOLLOW];
    if (fg && (fg.app_state || (fg.items || []).length || (byId[MAJOR] && byId[MAJOR].items.length))) {
      const sv = followsFrom(fg, byId[MAJOR]);
      const here = followDoc();
      const dirty = canon(here) !== st.docs[FOLLOW];
      const serverMoved = !fg.updated_at || fg.updated_at !== st.seen[FOLLOW];
      if (first || !dirty || serverMoved) {
        /* first time on this device: the account wins where both have a ref; refs only this device had are kept */
        const map = first ? { ...followMap(), ...sv.follows } : { ...sv.follows };
        const lv = sv.level || level();
        if (canon(map) !== canon(followMap())) { SG.store.set("follows", map); followsChanged = true; }
        if (lv !== level()) SG.store.set("alerts", lv);
        const merged = followDoc();
        if (canon(merged) === canon({ v: 1, follows: sv.follows, level: sv.level || lv })) {
          st.docs[FOLLOW] = canon(merged);
          if (fg.updated_at) st.seen[FOLLOW] = fg.updated_at;
        }
      }
    }
    /* the account lost its Following copy (removed elsewhere): this device's is written again, never dropped */
    if (!fg && !first) delete st.docs[FOLLOW];
    /* a carried list's committees, hearings and members: followed once, at All, so they show in Following. A ref
       this account already has a level for keeps it; one already Off is held, so the list keeps it (prune) */
    const carry = st.carried && typeof st.carried === "object" ? st.carried : (st.carried = {});
    const held = st.carriedOff && typeof st.carriedOff === "object" ? st.carriedOff : (st.carriedOff = {});
    for (const l of lists()) {
      if (!l.carried || carry[l.id]) continue;
      const m = followMap(), add = {};
      for (const i of kept(l)) { const ref = carriedRef(i); if (ref && !(ref in m)) add[ref] = "All"; else if (ref && m[ref] === "Off") held[ref] = 1; }
      if (Object.keys(add).length) { SG.store.set("follows", { ...m, ...add }); followsChanged = true; }
      carry[l.id] = 1;
    }
    st.init = true;
    keep(st);
    if (listsChanged) emitLists();
    alertsChanged.forEach(emitAlerts);
    if (followsChanged) emitFollows();
    famsChanged.forEach((f) => { applying = true; try { f.emit(); } finally { applying = false; } });
    await push();
    if (status.state === "working") say("saved");
  };

  /* ---------- when ---------- */
  let timer = null, lastPull = 0;
  const soon = () => {
    if (!on() || applying) return;
    const who = identity();
    clearTimeout(timer);
    timer = setTimeout(() => queue(push, who), 700);
  };
  S.pull = () => { lastPull = Date.now(); return queue(pull); };
  S.push = () => queue(push);
  S.retryList = id => queue(() => pull(id));
  S.resolveList = (id, choice) => {
    const atClick = choiceKey(state(), id);
    return queue(() => pull(id, choice, atClick));
  };
  /* A successful push of another document is not a receipt for this list. */
  S.listStatus = (id) => {
    const st = state(), l = lists().find(x => x.id === id);
    const current = on() && ready && st.init && reader === identity() && validOwner(reader);
    const snapshot = current && l?.submitted?.conflict && l.submitted.owner === listOwner(l) &&
      l.submitted.accountBills && st.docs[id] && st.docs[id] !== REFUSED &&
      st.alerts[id] && st.alerts[id] !== REFUSED;
    const account = snapshot ? JSON.parse(st.docs[id]).list : null;
    return {
      ready: current,
      refused: st.docs[id] === REFUSED || st.alerts[id] === REFUSED,
      conflict: !!l?.submitted?.conflict,
      accountBills: snapshot ? l.submitted.accountBills : undefined,
      accountName: account?.name,
      accountGoals: account?.goals,
      accountTopics: snapshot ? kwItem(account).concat(kept(account)) : undefined,
      draftTopics: snapshot ? kwItem(l).concat(kept(l)) : undefined,
      accountAlerts: snapshot ? fromAlerts(JSON.parse(st.alerts[id])) : undefined,
      pending: !!l?.submitted || !!pending(st)[id],
      missing: pending(st)[id] || [],
      synced: current && !!l && !l.submitted && !pending(st)[id] && st.docs[id] === canon(listDoc(l)) &&
        st.alerts[id] === canon(normAlerts(toAlerts(listAlerts()[id]))),
    };
  };
  /* A lead grant needs the exact Team list on the server. A queued push alone can also mean
     offline, refused, or a list that changed again while the write was in flight. */
  S.saveTeamList = async (id) => {
    if (!ready) await SG.workspace.started();
    await S.push();
    const l = lists().find(x => x.id === id);
    return !!l && !isPriv(l) && S.listStatus(id).synced;
  };
  /* a private list into the organization's Team lists: written first, so the account copy is this one; the private
     list leaves the reader's account in the same call. -> {ok, id (the Team list's), status} */
  S.promote = (id) => queue(async () => {
    const who = identity();
    if (!on() || !ready || !org() || !validOwner(who)) return { ok: false, status: 0 };
    await push();
    if (!validOwner(who) || !lists().some(l => l.id === id && isPriv(l)) ||
        !S.listStatus(id).synced) return { ok:false, status:409 };
    const r = await scopedApi(who).post(`/follows/groups/${encodeURIComponent(id)}/promote`, { delete_source: true });
    if (!r.ok || !r.body || !isList(r.body.group_id)) return { ok: false, status: r.status };
    const st = state();
    delete st.docs[id]; delete st.seen[id]; delete st.alerts[id]; delete privs(st)[id];
    keep(st);
    const la = { ...listAlerts() };
    if (id in la) { delete la[id]; SG.store.set("list_alerts", la); }
    const raw = SG.store.get("my_lists", []);
    SG.store.set("my_lists", (Array.isArray(raw) ? raw : []).filter((l) => l && l.id !== id));
    await pull();
    emitLists();
    return { ok: true, id: r.body.group_id };
  });
  /* the app's own writes: a list, a list's alerts, a follow, the Settings level */
  SG.on("college", (p) => { if (!applying && (!p || p.what === "lists" || p.what === "alerts")) soon(); });
  SG.on("follows", () => { if (!applying) soon(); });
  SG.on("seg", (e) => { if (e && e.name === "alerts") soon(); });
  S.family = (f) => {
    if (!f || typeof f.test !== "function" || typeof f.read !== "function" || typeof f.write !== "function" || fams.some((x) => x.name === f.name)) return;
    fams.push({ label: () => f.name, emit: () => {}, ...f });
    if (f.event) SG.on(f.event, (p) => { if (!applying && !(p && p.from === "sync")) soon(); });
  };
  const start = async () => {
    if (!on()) return;
    /* first, whose workspace this is (core/workspace.js); a reader with no organization goes on as before */
    if (SG.workspace && SG.workspace.started) { try { await SG.workspace.started(); } catch (e) { /* as before */ } }
    ready = true;
    S.pull();
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - lastPull > 60e3) S.pull(); });
    window.addEventListener("online", () => S.pull());
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else setTimeout(start, 0);
})();
