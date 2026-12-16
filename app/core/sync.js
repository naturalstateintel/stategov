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
   - Team: the organization's (scope=org), the same for every member. A list this device kept that the account does
     not hold yet goes here, as before. A write the reader's role cannot make is put back to the organization's copy.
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
  const isPriv = (l) => org() && !!l && l.scope === "private";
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
  const listDoc = (l) => { const { scope, ...list } = l; return { v: 1, list }; };
  /* the list's keywords as one topic follow; its label is its key on the service, so the same row updates as they change */
  const KW_LABEL = "List keywords";
  const isKw = (i) => !!i && i.type === "topic" && i.label === KW_LABEL;
  const kwItem = (l) => {
    const terms = texts(l.keywords, 20, 80);
    return terms.length ? [{ type: "topic", label: KW_LABEL, terms, exclude_terms: texts(l.mute, 20, 120) }] : [];
  };
  /* a carried list's follows the app has no place for go back exactly as they came */
  const kept = (l) => (Array.isArray(l.keep) ? l.keep.filter((i) => i && typeof i === "object" && typeof i.type === "string" && !isKw(i)) : []);
  const listBody = (l) => ({
    label: String(l.name || "Untitled list").slice(0, 200),
    items: kwItem(l).concat([...new Set(l.bills || [])].map(billItem).filter(Boolean), kept(l)).slice(0, 500),
    goals: texts(l.goals, 8, 280),
    dismissed: texts(l.dismissed, 500, 64),
    muted_terms: texts(l.mute, 50, 120),
    app_state: listDoc(l),
  });
  const followDoc = () => ({ v: 1, follows: followMap(), level: level() });
  const followItems = (lv) => Object.entries(followMap()).filter(([, v]) => v === lv).map(([ref]) => refItem(ref)).filter(Boolean).slice(0, 500);
  const toAlerts = (a) => {
    const x = { ...ALERT_DEF, ...(a || {}) };
    let mode = ["all", "stages", "off"].includes(x.mode) ? x.mode : "stages";
    const stages = mode === "stages" ? [...new Set((x.stages || []).map((s) => TO_STAGE[s]).filter(Boolean))] : [];
    if (mode === "stages" && !stages.length) mode = "off"; /* no stage picked alerts on nothing, which the service calls off */
    return { mode, stages, campuses: mode === "off" ? [] : texts(x.campuses, 60, 120), excluded: [] };
  };
  const levelAlerts = (lv) => (lv === "Off" ? { mode: "off", stages: [], campuses: [], excluded: [] }
    : lv === "All" ? { mode: "all", stages: [], campuses: [], excluded: [] } : { mode: "stages", stages: S.MAJOR_STAGES.slice(), campuses: [], excluded: [] });
  /* the Following groups' alerts: the Settings level, and never more than the follow's own level */
  const followAlerts = (gid) => levelAlerts(level() === "Off" ? "Off" : gid === MAJOR || level() === "Major" ? "Major" : "All");
  const sameAlerts = (a, b) => canon(normAlerts(a)) === canon(normAlerts(b));
  const normAlerts = (a) => (a ? { mode: a.mode, stages: (a.stages || []).slice().sort(), campuses: (a.campuses || []).slice().sort() } : null);

  /* ---------- the account's copy to the device ---------- */
  const fromAlerts = (a) => ({ mode: a.mode, stages: (a.stages || []).map((s) => FROM_STAGE[s]).filter(Boolean), campuses: (a.campuses || []).slice() });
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
  /* a group's keywords topic back as the list's keywords (a group with no app copy) */
  const kwFrom = (g) => { const i = (g.items || []).find(isKw); const k = i ? texts(i.terms, 20, 80) : []; return k.length ? { keywords: k } : {}; };
  /* a carried group the app has never written: a list of its own, nothing on it dropped */
  const carriedFrom = (g) => {
    const items = g.items || [];
    const bills = [...new Set(items.filter(shownBill).map((i) => `${i.session_code}:${String(i.bill).toUpperCase()}`))];
    const keep = items.filter((i) => !shownBill(i) && !isKw(i)).map(followIn);
    /* a topic it watched reads as a goal, so the list suggests bills the same way */
    const topics = items.filter((i) => i.type === "topic" && !isKw(i)).map((i) => i.label || (i.terms || []).join(" "));
    const goals = (g.goals || []).length ? g.goals : texts(topics, 8, 280);
    const at = items.map((i) => Date.parse(i.created_at)).filter(Number.isFinite).sort((a, b) => a - b)[0] || Date.parse(g.updated_at) || 0;
    return { id: g.id, name: g.label || "Untitled list", goals, bills, dismissed: g.dismissed || [], mute: g.muted_terms || [], ...kwFrom(g), at, carried: true, keep };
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
  const listOf = (g) => {
    const a = g.app_state && g.app_state.list;
    /* a promoted list carries its private source's app copy under the source's id */
    if (a && (a.id === g.id || /^list-/.test(g.id))) { const { scope, ...l } = a; return { ...l, id: g.id }; }
    if (isCarried(g.id)) return carriedFrom(g);
    /* a group with no app copy (written by hand): rebuilt from its fields */
    const bills = (g.items || []).filter((i) => i.type === "bill" && i.bill && i.session_code).map((i) => `${i.session_code}:${i.bill}`);
    return { id: g.id, name: g.label || "Untitled list", goals: g.goals || [], bills, dismissed: g.dismissed || [], mute: g.muted_terms || [], ...kwFrom(g), at: Date.parse(g.updated_at) || Date.now() };
  };
  const listFrom = (g) => (g.scope ? { ...listOf(g), scope: g.scope } : listOf(g));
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
  const queue = (fn) => (chain = chain.then(fn, fn).catch((e) => { console.warn("sync:", e && e.message); }));
  let applying = false;
  const emitLists = (key) => { applying = true; try { SG.emit("college", { what: "lists", key: key || null, from: "sync" }); } finally { applying = false; } };
  const emitAlerts = (id) => { applying = true; try { SG.emit("college", { what: "alerts", id, from: "sync" }); } finally { applying = false; } };
  const emitFollows = () => { applying = true; try { SG.emit("follows", { ref: null, level: null, from: "sync" }); } finally { applying = false; } };

  const fail = (r) => say(r.status === 0 ? "offline" : r.status === 404 ? "unavailable" : r.status === 401 ? "signed-out" : "error", r.code);
  /* the groups this file keeps: in an organization, its lists (scope=org, Team), the reader's own lists (Private) and
     their follows (scope=user) */
  const groupsNow = async () => {
    const r = await P().get(org() ? "/follows?scope=user" : "/follows");
    if (r.ok && r.body && Array.isArray(r.body.hidden_bills) && SG.setHiddenBills) SG.setHiddenBills(r.body.hidden_bills);
    if (!r.ok || !r.body || !Array.isArray(r.body.groups)) return { r };
    if (!org()) return { r, dates: r.body.session_starts, groups: r.body.groups };
    const o = await P().get("/follows?scope=org");
    if (!o.ok || !o.body || !Array.isArray(o.body.groups)) return { r: o };
    const team = o.body.groups.filter((g) => g && isList(g.id, g.assigned === true)).map((g) => ({ ...g, scope: "team" }));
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
      return { ...l, keep };
    });
    if (changed) SG.store.set("my_lists", next);
    return changed;
  };

  /* ---------- write: every group whose device copy changed since it was last written ---------- */
  /* nothing is read or written until core/workspace.js has said whose workspace this is */
  let ready = false;
  const push = async () => {
    if (!on() || !ready) return;
    const st = state();
    if (!st.init) return; /* nothing is written before the account's copy has been read once */
    if (prune(st)) emitLists();
    const api = P();
    let wrote = false, bad = null, refused = 0, blocked = false;
    /* the reader's role cannot make this change: the organization's copy comes back on the next read */
    const refuse = (id, alerts) => { if (alerts) st.alerts[id] = REFUSED; else { st.docs[id] = REFUSED; delete st.seen[id]; } refused++; };
    const mine = lists(), pv = privs(st);
    for (const l of mine) {
      const c = canon(listDoc(l)), priv = isPriv(l);
      if (st.docs[l.id] === REFUSED) continue;
      if (st.docs[l.id] !== c) {
        const r = await api.put(lp(l.id, "", priv), listBody(l));
        if (r.ok) { st.docs[l.id] = c; delete st.seen[l.id]; wrote = true; if (priv) pv[l.id] = 1; else delete pv[l.id]; }
        else if (r.status === 403) { refuse(l.id); continue; }
        else { bad = r; break; }
      }
      const al = toAlerts(listAlerts()[l.id]);
      if (st.docs[l.id] === c && st.alerts[l.id] !== REFUSED && st.alerts[l.id] !== canon(normAlerts(al))) {
        const r = await api.put(lp(l.id, "/alerts", priv), al);
        if (r.ok) st.alerts[l.id] = canon(normAlerts(al));
        else if (r.status === 403) refuse(l.id, true);
        else { bad = r; break; }
      }
    }
    /* a list deleted here: gone from the account too (only when this device recorded an explicit delete) */
    if (!bad) {
      const have = new Set(mine.map((l) => l.id));
      for (const id of Object.keys(st.docs).filter((x) => isList(x) && !have.has(x) && st.docs[x] !== REFUSED)) {
        if (!deletedHere(id)) { delete st.docs[id]; delete st.seen[id]; delete st.alerts[id]; delete pv[id]; continue; }
        const r = await api.del(lp(id, "", org() && !!pv[id]), { headers: { "x-sg-delete-reason": "manual" } });
        if (r.ok || r.status === 404) { delete st.docs[id]; delete st.seen[id]; delete st.alerts[id]; delete pv[id]; wrote = true; }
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
        if (st.docs[id] === c) continue;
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
    if (!bad) {
      const fd = followDoc(), c = canon(fd);
      if (st.docs[FOLLOW] !== c) {
        const r1 = await api.put(`/follows/groups/${FOLLOW}`, { label: "Following", items: followItems("All"), app_state: fd });
        const r2 = r1.ok ? await api.put(`/follows/groups/${MAJOR}`, { label: "Following, major changes", items: followItems("Major") }) : r1;
        if (r1.ok && r2.ok) { st.docs[FOLLOW] = c; delete st.seen[FOLLOW]; wrote = true; } else bad = r1.ok ? r2 : r1;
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
      const { groups } = await groupsNow();
      if (groups) {
        const st2 = state();
        for (const g of groups) if (ours(g.id) && g.updated_at && st2.docs[g.id] === canon(g.app_state)) st2.seen[g.id] = g.updated_at;
        keep(st2);
      }
    }
    if (refused) { say("refused", "role"); setTimeout(() => S.pull(), 0); return; }
    say("saved");
  };

  /* ---------- read: the account's copy, merged into the device's ---------- */
  const pull = async () => {
    if (!on() || !ready) return;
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
    for (const g of groups.filter((x) => isList(x.id))) {
      const sv = listFrom(g), sc = canon(listDoc(sv)), l = local[g.id];
      if (g.scope === "private") pv[g.id] = 1; else delete pv[g.id];
      /* a carried group the app never wrote has no change time: it moved when what it holds changed */
      const serverMoved = g.updated_at ? g.updated_at !== st.seen[g.id] : sc !== st.docs[g.id];
      if (!l) {
        /* deleted here since the last write, and not changed on the account since: the delete stands (push sends it),
           only when this device recorded an explicit delete (never when my_lists was cleared or purged) */
        if (!first && st.docs[g.id] && !serverMoved && deletedHere(g.id)) continue;
        mine = [sv, ...mine]; listsChanged = true;
      } else {
        const dirty = canon(listDoc(l)) !== st.docs[g.id];
        /* changed only here: ours is written next, where the account keeps it */
        if (!first && dirty && !serverMoved) {
          if (l.scope !== sv.scope) { mine = mine.map((x) => (x.id === g.id ? { ...x, scope: sv.scope } : x)); listsChanged = true; }
          continue;
        }
        if (canon(listDoc(l)) !== sc || l.scope !== sv.scope) { mine = mine.map((x) => (x.id === g.id ? sv : x)); listsChanged = true; }
      }
      st.docs[g.id] = sc;
      if (g.updated_at) st.seen[g.id] = g.updated_at;
    }
    /* a list here that the account no longer has: deleted on another device (it was written before), else new here */
    if (!first) {
      const gone = mine.filter((l) => !byId[l.id] && st.docs[l.id]);
      if (gone.length) {
        const ids = new Set(gone.map((l) => l.id));
        mine = mine.filter((l) => !ids.has(l.id));
        gone.forEach((l) => { delete st.docs[l.id]; delete st.seen[l.id]; delete st.alerts[l.id]; });
        listsChanged = true;
      }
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
      if (!mine.some((l) => l.id === g.id)) continue;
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
  const soon = () => { if (!on() || applying) return; clearTimeout(timer); timer = setTimeout(() => queue(push), 700); };
  S.pull = () => { lastPull = Date.now(); return queue(pull); };
  S.push = () => queue(push);
  /* A lead grant needs the exact Team list on the server. A queued push alone can also mean
     offline, refused, or a list that changed again while the write was in flight. */
  S.saveTeamList = async (id) => {
    if (!ready) await SG.workspace.started();
    await S.push();
    const l = lists().find(x => x.id === id);
    return on() && ready && org() && !!l && !isPriv(l) && state().docs[id] === canon(listDoc(l));
  };
  /* a private list into the organization's Team lists: written first, so the account copy is this one; the private
     list leaves the reader's account in the same call. -> {ok, id (the Team list's), status} */
  S.promote = (id) => queue(async () => {
    if (!on() || !ready || !org()) return { ok: false, status: 0 };
    await push();
    const r = await P().post(`/follows/groups/${encodeURIComponent(id)}/promote`, { delete_source: true });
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
