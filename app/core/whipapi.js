/* SG.whip: the team's vote counts on the Whip service (whip-api.stategov.io), called with the reader's own signed-in
   session. That service is the one store of a firm's counts: its marks, who holds each member, and the team's notes on
   members. Both the Whip app (its own site) and Count here read and write the same records, so a mark made in either shows
   in the other on its next read (every 3 seconds while a count is open, as the Whip app does). Nothing is copied.

   The service decides who sees what. It checks the session, the active organization, that the firm has the Whip, and the
   firm's restricted list on every request; anyone it refuses gets the same "not available" answer. This file never
   second-guesses that: a refusal reads exactly like a firm without the Whip, and Count stays the reader's own count on this
   device. What the service sends is held in memory only, for the organization it was read for, and dropped when the
   reader or their organization changes.

   Conflicts: a mark carries the time it was made and a mutation id. The service keeps the latest mark per member and
   tracker and logs every one; a retried write is never applied twice. A mark made with no connection waits here and is
   sent when the connection comes back. Holders and votes needed: the last write wins. Notes are only ever added, edited
   by their author or deleted.

   On for everyone since 2026-11-20. A browser with sg1:whip_sync set to "0" (or window.SG_WHIP_SYNC set to false) turns
   it off, and Count goes back to the reader's own count. A test server can be named in sg1:whip_api. */
(function () {
  "use strict";
  const SG = window.SG;
  const CFG = window.SG_CONFIG || {};
  const W = (SG.whip = {});
  const DEFAULT = typeof CFG.whipApi === "string" ? CFG.whipApi.replace(/\/+$/, "") : "";
  const OVERRIDE = "sg1:whip_api", FLAG = "sg1:whip_sync";
  /* on the live site the endpoint is fixed; a test server named in localStorage counts only off the hosted wall host */
  const LIVE = (() => { try { return !!(CFG.authWallHost && location.hostname.replace(/\.$/, "").toLowerCase() === String(CFG.authWallHost).toLowerCase()); } catch (e) { return false; } })();
  const POLL = 3000, LIST_POLL = 30000, NOTES_POLL = 15000;
  const enc = encodeURIComponent;

  W.base = () => {
    if (!LIVE) try { const o = localStorage.getItem(OVERRIDE); if (o && /^https?:\/\/[^\s]+$/.test(o)) return o.replace(/\/+$/, ""); } catch (e) { /* storage blocked */ }
    return DEFAULT;
  };
  W.enabled = () => {
    if (!W.base()) return false;
    if (typeof window.SG_WHIP_SYNC === "boolean") return window.SG_WHIP_SYNC;
    try { return localStorage.getItem(FLAG) !== "0"; } catch (e) { return true; }
  };
  const signedIn = () => !!(SG.account && SG.auth && typeof SG.auth.available === "function" && SG.auth.available());
  /* Count rides Pro (personal counts) and Enterprise (the team's shared counts): a plan without it never asks the service */
  const planned = () => typeof SG.can !== "function" || SG.can("whip");
  /* whose data the memory holds: the account and its organization */
  const owner = () => (SG.account ? `${SG.account.id}|${SG.account.org || ""}` : "");

  /* ---------- state, in memory only; short per-owner cooldown, then recheck access on the next Count read ---------- */
  /* state: idle (not asked), loading, on (the firm's counts are here), off (no Whip for this reader), unreachable */
  const DENY_KEY = "sg1:whip_denied", DENY_MS = 60000;
  const denyTag = () => { const o = owner(); return o ? `${o}|${W.base()}` : ""; };
  const deniedUntil = () => {
    try {
      const until = JSON.parse(sessionStorage.getItem(DENY_KEY) || "null")?.[denyTag()];
      const now = Date.now();
      return Number.isFinite(until) && until > now && until <= now + DENY_MS ? until : 0;
    } catch (e) { return 0; }
  };
  const markDenied = (until) => {
    const tag = denyTag();
    if (!tag) return;
    try {
      const m = JSON.parse(sessionStorage.getItem(DENY_KEY) || "null");
      const next = m && typeof m === "object" && !Array.isArray(m) ? m : {};
      next[tag] = until;
      sessionStorage.setItem(DENY_KEY, JSON.stringify(next));
    } catch (e) { /* storage blocked */ }
  };
  W.clearDenial = () => {
    try { sessionStorage.removeItem(DENY_KEY); } catch (e) { /* storage blocked */ }
    if (S?.denial) S = null;
  };
  let S = null;
  const fresh = () => {
    const denied = deniedUntil();
    return { owner: owner(), state: denied ? "off" : "idle", denial: denied, me: null, members: [], session: null, trackers: [], detail: new Map(), notes: new Map(), queue: [], at: 0 };
  };
  const st = () => { if (!S || S.owner !== owner() || (S.denial && S.denial <= Date.now())) S = fresh(); return S; };
  W.state = () => st().state;
  W.active = () => st().state === "on";
  /* asked and not yet answered: a count page waits rather than showing the device's own count */
  W.pending = () => W.enabled() && signedIn() && planned() && ["idle", "loading"].includes(st().state);
  const emit = (what, extra) => SG.emit("whip", { what, ...(extra || {}) });

  /* ---------- the service ---------- */
  const uuid = () => {
    try { if (crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID(); } catch (e) { /* older browser */ }
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  };
  /* every call resolves with { ok, status, body, etag } (status 0: no connection) */
  const NA = { ok: false, status: 403, body: { error: "not_available" } };
  const call = async (method, path, body, o = {}) => {
    /* a write goes only while the service answers for this reader; once refused, nothing but the first question */
    const s = st();
    const shut = () => s !== st() || (method !== "GET" && (!W.enabled() || s.state !== "on")) || (s.state === "off" && (s.denial || path !== "/me"));
    if (shut()) return NA;
    let t = null;
    try { t = await SG.auth.token(); } catch (e) { return { ok: false, status: 0, body: null }; } /* no connection: kept */
    if (shut()) return NA;
    /* the session must still be the account and firm this page is for (another tab may have switched either) */
    const u = SG.auth.user && SG.auth.user(), org = window.Clerk && window.Clerk.organization;
    if (!t || !u || !SG.account || u.id !== SG.account.id || (SG.account.org && (!org || org.id !== SG.account.org))) return { ok: false, status: 401, body: null };
    const headers = { authorization: `Bearer ${t}` };
    if (body) headers["content-type"] = "application/json";
    if (o.etag) headers["if-none-match"] = o.etag;
    let r;
    try { r = await fetch(W.base() + "/v1" + path, { method, headers, body: body ? JSON.stringify(body) : undefined, credentials: "omit" }); }
    catch (e) { return { ok: false, status: 0, body: null }; }
    let j = null;
    try { j = r.status === 304 ? null : await r.json(); } catch (e) { /* no body */ }
    return { ok: r.ok, status: r.status, body: j, etag: r.headers.get("etag") };
  };
  /* the service's refusal (no Whip for this firm, or this reader may not see it: "not_available") turns the whole lane
     off and drops what was held, as does a session that is no longer this reader's (401). Other refusals (admin_only,
     not_found) are about one write and leave the lane on */
  const refused = (r) => {
    if (!(r.status === 401 || (r.status === 403 && r.body && ["not_available", "feature_not_entitled"].includes(r.body.error)))) return false;
    if (r === NA) return true;
    const denial = r.status === 403 ? Date.now() + DENY_MS : 0;
    if (denial) markDenied(denial);
    if (st().state === "off" && !st().trackers.length) {
      if (denial) st().denial = denial;
      return true;
    }
    /* a new state: work still in flight for the old one sees it is stale and is dropped */
    S = { ...fresh(), state: "off", denial };
    const p = window.__PROV__ || {};
    Object.keys(p).forEach((k) => { if (k.startsWith("whip:")) delete p[k]; });
    emit("off");
    return true;
  };

  /* ---------- source records: every mark, holder and note on screen points at the service's record ---------- */
  const P = () => (window.__PROV__ = window.__PROV__ || {});
  const pulled = () => new Date().toISOString();
  const put = (id, rec) => { P()[id] = rec; return id; };
  W.trackerSrc = (id) => `whip:tracker:${id}`;
  W.memberSrc = (uid) => `whip:member:${uid}`;
  W.noteSrc = (id) => `whip:note:${id}`;
  W.legislatorSrc = (id) => `whip:legislator:${id}`;
  const regTracker = (t) => put(W.trackerSrc(t.id), { kind: "record", title: `${t.bill_number} ${t.kind === "committee" ? `${t.committee_name || "committee"} count` : `${t.chamber === "S" ? "Senate" : "House"} floor count`}: your team's count in the Whip`, tool: "whip-api", url: `${W.base()}/v1/trackers/${t.id}`, pulled_at: pulled() });
  const regMember = (m) => put(W.memberSrc(m.user_id), { kind: "record", title: `${m.name}: member of your team in the Whip`, tool: "whip-api", url: `${W.base()}/v1/team`, pulled_at: pulled() });
  const regLegislator = (e) => put(W.legislatorSrc(e.legislator_id), { kind: "record", title: `${(e.legislator && e.legislator.full_name) || "Member"}: on your team's count in the Whip`, tool: "whip-api", url: `${W.base()}/v1/legislators/${e.legislator_id}`, pulled_at: pulled() });
  const regNote = (n) => put(W.noteSrc(n.id), { kind: "record", title: `Note by ${n.author_name} on a member: your team's notes in the Whip`, tool: "whip-api", url: `${W.base()}/v1/notes?legislator_id=${n.legislator_id}`, pulled_at: pulled() });

  /* ---------- reads ---------- */
  W.load = () => {
    const s = st();
    if (!W.enabled() || !signedIn() || !planned() || s.denial) return Promise.resolve(false);
    if (s.loading) return s.loading;
    if (s.state === "idle") { s.state = "loading"; emit("loading"); }
    s.loading = (async () => {
      const me = await call("GET", "/me");
      if (s !== st()) return false;
      /* the first answer decides: refused or signed out on the service reads as no Whip; no answer can be tried again */
      if (!me.ok) {
        if (refused(me)) return false;
        if (me.status === 401 || me.status === 403) {
          if (me.status === 403) { s.denial = Date.now() + DENY_MS; markDenied(s.denial); }
          s.state = "off"; emit("off"); return false;
        }
        s.state = s.me ? "on" : "unreachable"; emit("unreachable"); return false;
      }
      s.me = me.body.user; s.members = me.body.members || []; s.session = me.body.session || null;
      s.scope = /^(org|user)$/.test(me.body.scope) ? me.body.scope : me.body.org ? "org" : null;
      s.members.forEach(regMember);
      const ok = await W.trackers();
      if (s !== st()) return false;
      s.state = ok || s.trackers.length ? "on" : "unreachable";
      emit(s.state);
      return s.state === "on";
    })().finally(() => { s.loading = null; });
    return s.loading;
  };
  W.trackers = async () => {
    const s = st();
    const r = await call("GET", "/trackers");
    if (s !== st()) return false;
    if (!r.ok) { refused(r); return false; }
    s.trackers = (r.body.trackers || []).filter((t) => !t.archived_at);
    s.trackers.forEach(regTracker);
    s.at = Date.now();
    return true;
  };
  const detail = async (id) => {
    const s = st();
    const r = await call("GET", `/trackers/${enc(id)}`);
    if (s !== st()) return null;
    if (!r.ok) { refused(r); return null; }
    const d = { tracker: r.body.tracker, roster: r.body.roster || [], version: r.body.tracker.version, etag: null };
    /* marks not yet sent stay as the reader made them */
    s.queue.filter((m) => m.tracker_id === id).forEach((m) => { const x = d.roster.find((e) => e.legislator_id === m.legislator_id); if (x) Object.assign(x, { position: m.position, origin: "direct", set_by: s.me ? s.me.id : x.set_by, set_at: m.set_at }); });
    s.detail.set(id, d);
    regTracker(d.tracker);
    d.roster.forEach(regLegislator);
    const i = s.trackers.findIndex((t) => t.id === id);
    if (i > -1) s.trackers[i] = d.tracker; else s.trackers.push(d.tracker);
    return d;
  };
  const notesOf = async (trackerId) => {
    const s = st();
    const r = await call("GET", `/notes?tracker_id=${enc(trackerId)}&limit=100`);
    if (s !== st()) return null;
    if (!r.ok) { refused(r); return null; }
    const list = r.body.notes || [];
    list.forEach(regNote);
    s.notes.set(trackerId, list);
    return list;
  };

  W.me = () => (W.active() ? st().me : null);
  /* whose counts these are: "org" (the team's, shared) or "user" (the reader's own). The service's answer, else the account */
  W.scope = () => st().scope || (SG.account && SG.account.org ? "org" : "user");
  W.members = () => (W.active() ? st().members : []);
  W.list = () => (W.active() ? st().trackers.slice() : []);
  /* the firm's live counts on one bill in one chamber: { floor, committee } trackers with their rosters when read.
     A session code picks among sessions; with none, the session the service calls current, else the newest */
  W.forBill = (bill, chamber, session) => {
    if (!W.active()) return null;
    const s = st(), b = String(bill || "").toUpperCase().replace(/\s+/g, "");
    let ts = s.trackers.filter((t) => String(t.bill_number).toUpperCase() === b && t.chamber === chamber);
    if (!ts.length) return null;
    const want = session || (s.session && s.session.code) || null;
    if (session && !ts.some((t) => t.session_code === session)) return null;
    if (want && ts.some((t) => t.session_code === want)) ts = ts.filter((t) => t.session_code === want);
    else { const newest = ts.map((t) => t.session_code).sort().pop(); ts = ts.filter((t) => t.session_code === newest); }
    const pick = (kind) => ts.filter((t) => t.kind === kind).sort((x, y) => String(y.updated_at).localeCompare(String(x.updated_at)))[0] || null;
    const one = (t) => (t ? { tracker: (s.detail.get(t.id) || {}).tracker || t, roster: (s.detail.get(t.id) || {}).roster || null } : null);
    const floor = one(pick("floor")), committee = one(pick("committee"));
    return { floor, committee, session: ts[0].session_code, bill_substrate_id: ts[0].bill_substrate_id, bill_number: ts[0].bill_number,
      notes: [floor, committee].filter(Boolean).flatMap((x) => s.notes.get(x.tracker.id) || []) };
  };

  /* ---------- live: while a count is open, its trackers are re-read when the service says they changed ---------- */
  const watched = new Map(); /* tracker id -> number of pages watching */
  let timer = null, lastList = 0, lastNotes = 0;
  const visible = () => { try { return document.visibilityState !== "hidden"; } catch (e) { return true; } };
  const tick = async () => {
    timer = null;
    if (!W.active() || !watched.size) return;
    const s = st();
    let changed = false;
    if (visible()) {
      await flush();
      for (const id of [...watched.keys()]) {
        const d = s.detail.get(id);
        if (!d) { changed = !!(await detail(id)) || changed; continue; }
        const r = await call("GET", `/trackers/${enc(id)}/version`, null, { etag: d.etag });
        if (s !== st()) return;
        if (r.status === 304) continue;
        if (!r.ok) { if (refused(r)) return; continue; }
        if (r.body && r.body.version !== d.version) changed = !!(await detail(id)) || changed;
        else d.etag = r.etag || null;
      }
      if (Date.now() - lastNotes > NOTES_POLL) {
        lastNotes = Date.now();
        for (const id of watched.keys()) {
          const had = s.notes.has(id), before = JSON.stringify((s.notes.get(id) || []).map((n) => [n.id, n.edited_at]));
          const got = await notesOf(id);
          if (got && (!had || JSON.stringify(got.map((n) => [n.id, n.edited_at])) !== before)) changed = true;
        }
      }
      if (Date.now() - lastList > LIST_POLL) { lastList = Date.now(); const n = s.trackers.length; if (await W.trackers()) changed = changed || s.trackers.length !== n; }
    }
    if (changed && s === st()) emit("change");
    if (watched.size && !timer) timer = setTimeout(tick, POLL);
  };
  /* watch a bill's trackers; returns the function that stops watching */
  W.watch = (ids) => {
    const list = (ids || []).filter(Boolean);
    const s = st();
    list.forEach((id) => watched.set(id, (watched.get(id) || 0) + 1));
    Promise.all(list.map(async (id) => (s.detail.has(id) || !!(await detail(id))) && (s.notes.has(id) || !!(await notesOf(id)))))
      .then((ok) => { if (s === st() && list.length && ok.every(Boolean)) emit("change"); });
    if (!timer) timer = setTimeout(tick, POLL);
    return () => list.forEach((id) => { const n = (watched.get(id) || 1) - 1; if (n > 0) watched.set(id, n); else watched.delete(id); });
  };

  /* ---------- writes ---------- */
  const rosterRow = (trackerId, legId) => {
    const d = st().detail.get(trackerId);
    return d ? d.roster.find((x) => x.legislator_id === legId) || null : null;
  };
  /* a mark: shown at once, sent with its time and id; one made with no connection waits in the queue */
  W.mark = (trackerId, legId, pos) => {
    const s = st(), me = s.me;
    const row = rosterRow(trackerId, legId);
    if (!row) return false;
    const m = { client_mutation_id: uuid(), tracker_id: trackerId, legislator_id: legId, position: pos || "not_asked", set_at: new Date().toISOString() };
    Object.assign(row, { position: m.position, origin: "direct", set_by: me ? me.id : row.set_by, set_at: m.set_at });
    s.queue.push(m);
    emit("change");
    flush();
    return true;
  };
  let flushing = null;
  const flush = () => flushing || (flushing = (async () => {
    const s = st();
    while (s.queue.length && s === st()) {
      const batch = s.queue.slice(0, 200);
      const r = batch.length === 1 ? await call("PUT", "/positions", batch[0]) : await call("POST", "/positions/batch", { mutations: batch });
      if (s !== st()) return;
      if (r.status === 0 || r.status >= 500) return; /* no connection: kept, sent on the next tick or when back online */
      s.queue.splice(0, batch.length);
      if (!r.ok) { if (refused(r)) return; emit("refused", { for: "mark", status: r.status }); continue; }
      const results = r.body.results || (r.body.result ? [r.body.result] : []);
      /* a newer mark from a teammate won: show theirs */
      const lost = results.some((x) => x.status === "superseded" || x.status === "rejected");
      for (const id of new Set(batch.map((x) => x.tracker_id))) await detail(id);
      emit("change", lost ? { superseded: true } : null);
    }
  })().finally(() => { flushing = null; }));

  /* who holds a member on each tracker now: [[tracker id, user id]] */
  W.holders = (trackerIds, legId) => trackerIds.filter((id) => rosterRow(id, legId)).map((id) => [id, rosterRow(id, legId).assigned_user_id || null]);
  /* who holds a member on each of these trackers (null clears) */
  let holds = Promise.resolve();
  W.assign = (trackerIds, legId, userId) => {
    const s = st();
    const ids = trackerIds.filter((id) => rosterRow(id, legId));
    const prev = ids.map((id) => [id, rosterRow(id, legId).assigned_user_id]);
    ids.forEach((id) => { rosterRow(id, legId).assigned_user_id = userId || null; });
    emit("change");
    /* holder writes go out one at a time, so an Undo reaches the service after the change it undoes */
    return (holds = holds.catch(() => false).then(() => sendHolds(s, ids, prev, legId, userId)));
  };
  const sendHolds = async (s, ids, prev, legId, userId) => {
    for (const id of ids) {
      if (s !== st()) return false;
      const r = await call("PATCH", `/trackers/${enc(id)}/roster/${enc(legId)}`, { assigned_user_id: userId || null });
      if (s !== st()) return false;
      if (!r.ok) {
        if (refused(r)) return false;
        prev.forEach(([tid, was]) => { const x = rosterRow(tid, legId); if (x) x.assigned_user_id = was; });
        emit("change"); emit("refused", { for: "assign", status: r.status });
        return false;
      }
    }
    return true;
  };
  W.addNote = async (trackerId, legId, body) => {
    const s = st();
    const r = await call("POST", "/notes", { client_mutation_id: uuid(), legislator_id: legId, tracker_id: trackerId, body });
    if (s !== st()) return null;
    if (!r.ok) { if (!refused(r)) emit("refused", { for: "note", status: r.status }); return null; }
    const n = r.body.note;
    regNote(n);
    const list = s.notes.get(trackerId) || [];
    if (!list.some((x) => x.id === n.id)) s.notes.set(trackerId, [n, ...list]);
    emit("change");
    return n;
  };
  W.removeNote = async (noteId) => {
    const s = st();
    const r = await call("DELETE", `/notes/${enc(noteId)}`);
    if (s !== st()) return false;
    if (!r.ok && r.status !== 404) { if (!refused(r)) emit("refused", { for: "note", status: r.status }); return false; }
    for (const [id, list] of s.notes) s.notes.set(id, list.filter((n) => n.id !== noteId));
    emit("change");
    return true;
  };
  const patch = async (trackerId, body, what) => {
    const s = st();
    const r = await call("PATCH", `/trackers/${enc(trackerId)}`, body);
    if (s !== st()) return null;
    if (!r.ok) { if (refused(r)) return null; emit("refused", { for: what, status: r.status }); await detail(trackerId); emit("change"); return null; }
    await detail(trackerId);
    emit("change");
    return r.body;
  };
  /* votes needed shows the new rule at once; the Whip's answer brings the new number (or puts the rule back) */
  W.setRule = (trackerId, kind) => {
    const d = st().detail.get(trackerId);
    if (d) d.tracker = { ...d.tracker, threshold_kind: kind };
    return patch(trackerId, { threshold_kind: kind }, "rule");
  };
  W.carry = (floorId, committeeId) => patch(floorId, { carry_over_from_tracker_id: committeeId }, "carry");
  /* start the floor count on a bill: the bill's record id comes from a count the firm already keeps on it, else the
     service's bill search */
  W.start = async ({ bill, chamber, session, billId, carryFrom }) => {
    const s = st();
    let id = billId || null, ses = session || (s.session && s.session.code) || null;
    if (!id) {
      if (!ses) return null;
      const r = await call("GET", `/bills?q=${enc(bill)}&session_code=${enc(ses)}`);
      if (s !== st()) return null;
      if (!r.ok) { if (!refused(r)) emit("refused", { for: "start", status: r.status }); return null; }
      const hit = (r.body.bills || []).find((b) => String(b.bill_id || b.bill_number || "").toUpperCase().replace(/\s+/g, "") === bill);
      if (!hit) { emit("refused", { for: "start", status: 404 }); return null; }
      id = hit.id; ses = hit.session_code || ses;
    }
    const r = await call("POST", "/trackers", { session_code: ses, bill_substrate_id: id, bill_number: bill, kind: "floor", chamber, ...(carryFrom ? { carry_over_from_tracker_id: carryFrom } : {}) });
    if (s !== st()) return null;
    if (!r.ok && r.status !== 409) { if (!refused(r)) emit("refused", { for: "start", status: r.status }); return null; }
    await W.trackers();
    if (s !== st()) return null;
    const t = r.ok ? r.body.tracker : (r.body && r.body.tracker_id ? { id: r.body.tracker_id } : null);
    if (t) await detail(t.id);
    emit("change");
    return t;
  };

  /* ---------- when ---------- */
  /* probe only on routes that read Whip data, and wait for GET /me entitlements when none are cached yet */
  const WHIP_ROUTE = /^\/(count|bill|legislator|hearing|upgrade)(?:\/|$)/;
  const routePath = (p) => {
    const raw = String(p != null ? p : location.hash || "").replace(/^#/, "").split("?")[0];
    return raw || "/today";
  };
  const needsWhip = (p) => WHIP_ROUTE.test(routePath(p));
  const needsEntitlements = () => !!(SG.features && typeof SG.features.info === "function" && SG.features.info().source === "default"
    && SG.workspace && typeof SG.workspace.ready === "function"
    && SG.platform && typeof SG.platform.signedIn === "function" && SG.platform.signedIn());
  let waiting = null;
  W.ensure = (p) => {
    const s = st();
    if (!W.enabled() || !signedIn() || !planned() || s.denial || s.state !== "idle") return Promise.resolve(W.active());
    if (p !== true && !needsWhip(p)) return Promise.resolve(false);
    if (needsEntitlements()) {
      return waiting || (waiting = Promise.resolve(SG.workspace.ready()).catch(() => null).then(() => {
        waiting = null;
        const cur = st();
        if (!W.enabled() || !signedIn() || !planned() || cur.denial || cur.state !== "idle") return W.active();
        return W.load();
      }));
    }
    return W.load();
  };
  const start = () => {
    /* a plan change (GET /me's entitlements) asks the service on Whip routes, or drops what it held */
    SG.on("features", () => {
      if (planned()) { if (st().state === "idle") W.ensure(); return; }
      if (st().state === "idle") return;
      S = { ...fresh(), state: "off" };
      emit("off");
    });
    SG.on("route", (r) => { W.ensure(r && r.path); });
    if (!W.enabled() || !signedIn()) return;
    W.ensure();
    window.addEventListener("online", () => { flush(); if (W.state() === "unreachable") { st().state = "idle"; W.ensure(); } });
    document.addEventListener("visibilitychange", () => { if (visible() && W.active() && Date.now() - st().at > LIST_POLL) W.trackers().then((ok) => ok && emit("change")); });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else setTimeout(start, 0);
})();
