/* SG.workspace: everything a signed-in reader saves while working in an organization, kept on the StateGov platform
   in that organization's workspace (platform-api /org/*), readable by its members only.

   Who: GET /me says the reader's workspace (the Clerk organization active on their session, else their own), their
   role there (owner, admin, editor or viewer) and the organization's name. A reader with no organization works as
   before: core/sync.js keeps their lists, follows and documents on their own account.

   What is kept on the organization (one record each, written as it changes):
     positions and status   bill_review + bill_status        /org/bills/{ref}
     priority on a bill     bill_priority (top, high, watch) /org/bills/{ref} (a server without it keeps the device's)
     your note on a bill    bill_review[ref].note, noteVis   /org/notes/rv|<user>|<ref> (only you, or everyone)
     other notes            org_notes (read here, never edited here)
     report branding        report_brand                     /org/branding (admins)
     saved reports          saved_reports                    /org/saved-reports/{id}
     feedback requests      feedback.requests                /org/feedback-requests/{id}
     experts                feedback.experts                 /org/experts/{id}
     positions from answers feedback.syntheses               /org/feedback-positions/{billKey}
     amendment routing      list_routing                     /org/alert-routing/{list}
     each person's level    list_routing[list].people        /org/alert-routing/{list}/levels/{person}
   Watch lists and their alert settings go through core/sync.js: Team lists with scope=org, Private lists on the
   reader's own account. Personal follows and the Settings alert level stay with the person.

   The device copy (SG.store) is a cache: the screens read it, and it works offline. Each record carries the server's
   revision; a write made from an older revision is refused (409) and the newer copy is shown instead, so two people
   never overwrite each other unseen. A write the reader's role cannot make is undone and said plainly. A write that
   fails for any other reason stays on this device and is tried again; nothing is dropped.

   The first time a reader opens an organization on this device, what they kept before (on this device, and on their
   own account) is added to it once: POST /org/workspace/import adds only what the organization does not have yet,
   and keeps a copy of the device's data under workspace_premove. The watch lists on their own account stay there, as
   their Private lists (core/sync.js). Signed out, and for the sample account, nothing here runs. */
(function () {
  "use strict";
  const SG = window.SG;
  const W = (SG.workspace = {});
  const P = () => SG.platform;
  const signedIn = () => !!(P() && typeof P().signedIn === "function" && P().signedIn());
  const ME = "workspace_me", OWNER = "workspace_owner", PREMOVE = "workspace_premove";
  const stKey = (tk) => `workspace_state@${tk}`;
  const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const arr = (v) => (Array.isArray(v) ? v : []);
  const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys)
    : v && typeof v === "object" ? Object.keys(v).sort().reduce((o, k) => { if (v[k] !== undefined) o[k] = sortKeys(v[k]); return o; }, {}) : v);
  const canon = (v) => JSON.stringify(sortKeys(v === undefined ? null : v));
  const enc = encodeURIComponent;
  const ID_RE = /^[A-Za-z0-9_.:|-]{1,120}$/;

  /* ---------- who ---------- */
  let me = (() => { const v = SG.store.get(ME, null); return v && v.user_id ? v : null; })();
  W.me = () => me;
  W.isOrg = () => !!(signedIn() && me && me.org && me.org.id);
  W.orgName = () => (W.isOrg() ? me.org.name || "your organization" : "");
  W.role = () => (W.isOrg() ? me.role : null);
  W.canWrite = () => !W.isOrg() || !!me.can_write;
  W.canAdmin = () => !W.isOrg() || !!me.can_admin;
  /* W106H: the service's team tier (team_roles.py: admin, editor or team_leader) and whether this person marks up bills
     (an editor, an admin, or a team leader on the lists an admin gave them; the service checks the list) */
  W.tier = () => (W.isOrg() ? me.tier || (me.role === "admin" || me.role === "owner" ? "admin" : me.role === "editor" ? "editor" : "team_leader") : null);
  W.canMarkup = () => !W.isOrg() || !!(me.can_markup || me.can_write);
  /* W106O: a bill's priority is an editor's and an admin's; a team leader sets it once the service says it takes theirs
     (GET /me can_priority), so the control never offers a change the service would put back */
  W.canPriority = () => !W.isOrg() || !!(me.can_write || me.can_priority);
  /* the reader as a person on a list's routing: their account id in an organization, "me" anywhere else */
  W.person = () => (W.isOrg() ? `u:${me.user_id}` : "me");
  W.tenant = () => (W.isOrg() ? me.workspace : null);

  // Pending offers belong only to the signed-in reader, never the cached workspace.
  let pending = [];
  W.pendingInvites = () => pending;
  W.updateInvites = (offers) => {
    const next = offers.filter(x => x?.org_id && x.org_name && x.role === "team_leader");
    if (canon(pending) === canon(next)) return;
    pending = next;
    SG.emit("invitations");
  };
  let readyP = null, claiming = null;
  const acceptMe = (next) => {
    me = next && { ...next };
    if (me) delete me.pending_invites;
    SG.store.set(ME, me);
    SG.features?.syncFromMe?.(me);
    SG.emit("workspace", { what: "me" });
  };
  // Only after explicit acceptance. Finish personal writes before changing session scope.
  W.claim = (claim) => {
    if (claiming) return claiming;
    claiming = (async () => {
      await W.started();
      await SG.sync?.push();
      if (!(await SG.auth.activateClaim(claim))) return null;
      const r = await P().get("/me", { timeout: 10000 });
      if (!r.ok || r.body?.user_id !== SG.account?.id || r.body?.org?.id !== claim.org_id) {
        acceptMe(null);
        return { ok: false, status: r.status, body: null, code: "workspace_unavailable" };
      }
      members = { state: "idle", list: [] };
      acceptMe(r.body);
      await W.pull();
      await SG.sync?.pull();
      return r;
    })().finally(() => { claiming = null; });
    return claiming;
  };
  W.ready = async () => {
    if (!signedIn()) return null;
    await (readyP ||= (async () => {
      const r = await P().get("/me");
      if (r.ok && r.body?.user_id && r.body !== me) acceptMe(r.body);
      else if (r.status === 404 || r.status === 401) acceptMe(null);
      else if (!r.ok) SG.emit("workspace", { what: "me" }); /* offline: the last answer stands */
    })());
    return me;
  };

  /* the organization's members, for routing amendment alerts to a colleague (Clerk's list, through the service) */
  let members = { state: "idle", list: [] };
  W.members = () => members.list;
  W.loadMembers = async () => {
    if (!W.isOrg() || members.state === "loading" || members.state === "ok") return members.list;
    members.state = "loading";
    const r = await P().get("/org/members");
    members = r.ok && r.body ? { state: "ok", list: arr(r.body.members) } : { state: "err", list: [] };
    SG.emit("workspace", { what: "members" });
    return members.list;
  };

  /* ---------- the device copy, record by record ---------- */
  const ACT = { Support: "support", Oppose: "oppose", Neutral: "neutral", Refer: "refer", Monitor: "monitor", Amend: "amend" };
  const ACT_BACK = Object.fromEntries(Object.entries(ACT).map(([a, b]) => [b, a]));
  const STAT = { New: "new", Reviewing: "reviewing", Tracking: "tracking", "Not relevant": "not_relevant" };
  const STAT_BACK = Object.fromEntries(Object.entries(STAT).map(([a, b]) => [b, a]));
  const reviews = () => obj(SG.store.get("bill_review", {}));
  const statuses = () => obj(SG.store.get("bill_status", {}));
  const PRI = ["top", "high", "watch"];
  const priorities = () => obj(SG.store.get("bill_priority", {}));
  const fb = () => { const d = obj(SG.store.get("feedback", null)); return { v: 1, requests: arr(d.requests), experts: arr(d.experts), syntheses: obj(d.syntheses), answers: obj(d.answers), gone: {} }; };
  const routes = () => obj(SG.store.get("list_routing", {}));
  const scopedNote = (n) => !!n.scope && n.scope !== "all";
  const noteId = (ref) => `rv|${me.user_id}|${ref}`.slice(0, 120);
  const okLevel = (v) => ["now", "digest", "app", "off"].includes(v);
  const toPerson = (k) => (k === "me" ? W.person() : k);
  const fromPerson = (k) => (k === W.person() ? "me" : k);

  /* Each kind: local() -> {id: payload}; apply(map) writes the device copy; put/del say where; out(row) reads a
     server row back as {id, payload, rev}. need: the role a write needs. */
  const KINDS = [
    {
      name: "bills", need: () => (me && me.can_priority && !me.can_write ? "viewer" : "editor"), event: "bills:review",
      local: () => {
        const rv = reviews(), st = statuses(), pr = priorities(), out = {};
        new Set([...Object.keys(rv), ...Object.keys(st), ...Object.keys(pr)]).forEach((ref) => {
          if (!ID_RE.test(ref)) return;
          const r = rv[ref], s = st[ref], pri = PRI.includes(pr[ref]) ? pr[ref] : null;
          const review = r ? { no_action: r.action === "No action", sections: arr(r.sections), kind: r.kind || "comment", discuss: !!r.discuss, lines: arr(r.lines), at: r.at || null } : null;
          const has = review && (review.no_action || review.sections.length || review.discuss || review.lines.length || ACT[r.action]);
          if (!has && !(s && STAT[s.status]) && !pri) return;
          out[ref] = { position: (r && ACT[r.action]) || null, status: (s && STAT[s.status]) || null, review: has ? review : null, priority: pri };
        });
        return out;
      },
      apply: (map) => {
        const rv = reviews(), st = {}, pr = {};
        const next = {};
        Object.entries(map).forEach(([ref, b]) => {
          const x = obj(b.review), was = obj(rv[ref]);
          const action = x.no_action ? "No action" : ACT_BACK[b.position] || null;
          if (action || arr(x.sections).length || x.discuss || arr(x.lines).length || String(was.note || "").trim())
            next[ref] = { action, sections: arr(x.sections), kind: x.kind || "comment", discuss: !!x.discuss, lines: arr(x.lines), at: x.at || was.at || null, note: was.note || "", noteVis: was.noteVis || "personal" };
          if (STAT_BACK[b.status]) st[ref] = { status: STAT_BACK[b.status], at: b.at || (statuses()[ref] || {}).at || null };
          if (PRI.includes(b.priority)) pr[ref] = b.priority;
        });
        /* a note with no review keeps its entry */
        Object.entries(rv).forEach(([ref, r]) => { if (!next[ref] && String(r.note || "").trim()) next[ref] = { ...r, action: null, sections: [], discuss: false, lines: [] }; });
        SG.store.set("bill_review", next);
        SG.store.set("bill_status", st);
        SG.store.set("bill_priority", pr);
      },
      put: (id) => `/org/bills/${enc(id)}`, del: (id) => `/org/bills/${enc(id)}`,
      body: (p, rev) => ({ ...p, revision: rev }),
      /* a row with no priority field comes from a server that does not keep one: the device's priority stands */
      rows: (ws) => arr(ws.bills), out: (r) => ({ id: r.bill_ref, rev: r.revision, payload: { position: r.position, status: r.status, review: r.review && Object.keys(r.review).length ? r.review : null,
        priority: "priority" in r ? (PRI.includes(r.priority) ? r.priority : null) : priorities()[r.bill_ref] || null } }),
    },
    {
      name: "notes", need: () => (W.canMarkup() ? "viewer" : "editor"), event: "bills:review",
      local: () => {
        const out = {};
        Object.entries(reviews()).forEach(([ref, r]) => {
          const body = String((r && r.note) || "").trim();
          if (body && ID_RE.test(ref)) out[noteId(ref)] = { bill_ref: ref, body: String(r.note).slice(0, 8000), visibility: r.noteVis === "organization" ? "organization" : "personal" };
        });
        return out;
      },
      apply: (map, rows) => {
        const rv = reviews();
        Object.keys(rv).forEach((ref) => { if (rv[ref] && rv[ref].note && !map[noteId(ref)]) rv[ref] = { ...rv[ref], note: "" }; });
        Object.values(map).forEach((n) => {
          const was = obj(rv[n.bill_ref]);
          rv[n.bill_ref] = { action: null, sections: [], kind: "comment", discuss: false, lines: [], at: null, ...was, note: n.body, noteVis: n.visibility };
        });
        /* drop entries left empty */
        Object.keys(rv).forEach((ref) => { const r = rv[ref]; if (!r.action && !arr(r.sections).length && !r.discuss && !arr(r.lines).length && !String(r.note || "").trim()) delete rv[ref]; });
        SG.store.set("bill_review", rv);
        if (rows) SG.store.set("workspace_scoped_notes", rows.filter(scopedNote).map(({ bill_ref, body, scope, visibility }) => ({ bill_ref, body, scope, visibility })));
        if (rows) SG.store.set("org_notes", rows.filter((n) => !scopedNote(n) && !String(n.id).startsWith(`rv|${me.user_id}|`)).map((n) => ({
          id: n.id, bill_ref: n.bill_ref, body: n.body, visibility: n.visibility, author: n.author_name || "", mine: n.author_id === me.user_id, at: n.updated_at,
        })));
      },
      put: (id) => `/org/notes/${enc(id)}`, del: (id) => `/org/notes/${enc(id)}`,
      body: (p, rev) => ({ ...p, author_name: (SG.account && SG.account.name) || null, revision: rev }),
      /* only the reader's own review note is a record here; the rest are read-only (org_notes) */
      rows: (ws) => arr(ws.notes).filter((n) => !scopedNote(n) && String(n.id).startsWith(`rv|${me.user_id}|`)),
      allRows: (ws) => arr(ws.notes).filter((n) => !String(n.id).startsWith("mk|")),
      out: (r) => ({ id: r.id, rev: r.revision, payload: { bill_ref: r.bill_ref, body: r.body, visibility: r.visibility } }),
    },
    {
      /* highlights and comments on a bill's text (components/marks.js): each of the reader's records is an organization
         note "mk|<user>|<id>" holding the record; everyone else's are read into org_marks */
      name: "marks", need: () => (W.canMarkup() ? "viewer" : "editor"), event: "marks",
      local: () => {
        const out = {};
        Object.values(obj(SG.store.get("bill_marks", {}))).forEach((r) => {
          const id = r && `mk|${me.user_id}|${r.id}`;
          if (!id || !ID_RE.test(id) || !ID_RE.test(String(r.bill || ""))) return;
          const { by, ...rec } = r, body = JSON.stringify(rec);
          if (body.length <= 8000) out[id] = { bill_ref: r.bill, body, visibility: "organization" };
        });
        return out;
      },
      apply: (map, rows) => {
        const mine = {}, who = { id: `u:${me.user_id}`, name: (SG.account && SG.account.name) || "You" };
        const read = (n) => { try { const r = JSON.parse(n.body); return r && typeof r === "object" && r.id && r.kind ? r : null; } catch (e) { return null; } };
        Object.values(map).forEach((n) => { const r = read(n); if (r) mine[r.id] = { ...r, by: who }; });
        SG.store.set("bill_marks", mine);
        if (!rows) return false;
        const theirs = rows.filter((n) => !String(n.id).startsWith(`mk|${me.user_id}|`)).map((n) => {
          const r = read(n);
          return r && { ...r, bill: n.bill_ref, by: { id: `u:${n.author_id}`, name: n.author_name || "A member" } };
        }).filter(Boolean);
        const was = SG.store.get("org_marks", []);
        SG.store.set("org_marks", theirs);
        return canon(was) !== canon(theirs);
      },
      put: (id) => `/org/notes/${enc(id)}`, del: (id) => `/org/notes/${enc(id)}`,
      body: (p, rev) => ({ ...p, author_name: (SG.account && SG.account.name) || null, revision: rev }),
      rows: (ws) => arr(ws.notes).filter((n) => String(n.id).startsWith(`mk|${me.user_id}|`)),
      allRows: (ws) => arr(ws.notes).filter((n) => String(n.id).startsWith("mk|")),
      out: (r) => ({ id: r.id, rev: r.revision, payload: { bill_ref: r.bill_ref, body: r.body, visibility: r.visibility } }),
    },
    {
      name: "branding", need: "admin", event: "reports",
      local: () => { const b = SG.store.get("report_brand", null); return b && typeof b === "object" && !Array.isArray(b) ? { brand: b } : {}; },
      apply: (map) => SG.store.set("report_brand", map.brand || null),
      put: () => "/org/branding", del: () => "/org/branding",
      body: (p, rev) => ({ doc: p, revision: rev }),
      rows: (ws) => (ws.branding ? [ws.branding] : []), out: (r) => ({ id: "brand", rev: r.revision, payload: r.doc }),
    },
    {
      name: "reports", need: "editor", event: "reports",
      local: () => Object.fromEntries(arr(SG.store.get("saved_reports", [])).filter((r) => r && ID_RE.test(String(r.id || ""))).map((r) => [r.id, r])),
      apply: (map) => {
        const was = arr(SG.store.get("saved_reports", [])).map((r) => r && r.id);
        const rank = (id) => { const i = was.indexOf(id); return i < 0 ? -1 : i; };
        SG.store.set("saved_reports", Object.values(map).sort((a, b) => rank(a.id) - rank(b.id) || (b.at || 0) - (a.at || 0)));
      },
      put: (id) => `/org/saved-reports/${enc(id)}`, del: (id) => `/org/saved-reports/${enc(id)}`,
      body: (p, rev) => ({ doc: p, revision: rev }),
      rows: (ws) => arr(ws.reports), out: (r) => ({ id: r.id, rev: r.revision, payload: r.doc }),
    },
    {
      name: "feedback-requests", need: "editor", event: "feedback",
      local: () => Object.fromEntries(fb().requests.filter((r) => r && ID_RE.test(String(r.id || ""))).map((r) => [r.id, r])),
      apply: (map) => { const d = fb(); d.requests = Object.values(map).sort((x, y) => (y.at || 0) - (x.at || 0)); SG.store.set("feedback", d); },
      put: (id) => `/org/feedback-requests/${enc(id)}`, del: (id) => `/org/feedback-requests/${enc(id)}`,
      body: (p, rev) => ({ doc: p, revision: rev }),
      rows: (ws) => arr(ws.feedback_requests), out: (r) => ({ id: r.id, rev: r.revision, payload: r.doc }),
    },
    {
      name: "experts", need: "editor", event: "feedback",
      local: () => Object.fromEntries(fb().experts.filter((e) => e && ID_RE.test(String(e.id || ""))).map((e) => [e.id, e])),
      apply: (map) => {
        const d = fb(), was = d.experts.map((e) => e.id);
        d.experts = Object.values(map).sort((a, b) => was.indexOf(a.id) - was.indexOf(b.id));
        SG.store.set("feedback", d);
      },
      put: (id) => `/org/experts/${enc(id)}`, del: (id) => `/org/experts/${enc(id)}`,
      body: (p, rev) => ({ doc: p, revision: rev }),
      rows: (ws) => arr(ws.experts), out: (r) => ({ id: r.id, rev: r.revision, payload: r.doc }),
    },
    {
      name: "feedback-positions", need: "editor", event: "feedback",
      local: () => Object.fromEntries(Object.entries(fb().syntheses).filter(([k, s]) => s && ID_RE.test(k))),
      apply: (map) => { const d = fb(); d.syntheses = { ...map }; SG.store.set("feedback", d); },
      put: (id) => `/org/feedback-positions/${enc(id)}`, del: (id) => `/org/feedback-positions/${enc(id)}`,
      body: (p, rev) => ({ doc: p, revision: rev }),
      rows: (ws) => arr(ws.feedback_positions), out: (r) => ({ id: r.id, rev: r.revision, payload: r.doc }),
    },
    {
      name: "routing", need: "editor", event: "amend-alerts",
      local: () => Object.fromEntries(Object.entries(routes()).filter(([id]) => ID_RE.test(id)).map(([id, r]) => [id, {
        default_level: ["now", "digest", "app"].includes(r && r.def) ? r.def : "digest",
        added: arr(r && r.added).map((p) => ({ id: String(p.id), name: String(p.name), email: String(p.email || "") })),
      }])),
      apply: (map) => {
        const rt = routes(), next = {};
        Object.entries(map).forEach(([id, r]) => { next[id] = { ...obj(rt[id]), def: r.default_level, added: arr(r.added) }; });
        /* a list with levels set but no routing row keeps its levels */
        Object.entries(rt).forEach(([id, r]) => { if (!next[id] && Object.keys(obj(r.people)).length) next[id] = { def: "digest", added: [], people: r.people }; });
        SG.store.set("list_routing", next);
      },
      put: (id) => `/org/alert-routing/${enc(id)}`, del: (id) => `/org/alert-routing/${enc(id)}`,
      body: (p, rev) => ({ ...p, revision: rev }),
      rows: (ws) => arr(ws.alert_routing), out: (r) => ({ id: r.list_id, rev: r.revision, payload: { default_level: r.default_level, added: arr(r.added) } }),
    },
    {
      /* one person's level on one list: "<list>|<person>". A reader may always set their own */
      name: "levels", need: (id) => (id.endsWith(`|${W.person()}`) ? "viewer" : "editor"), event: "amend-alerts",
      local: () => {
        const out = {};
        Object.entries(routes()).forEach(([lid, r]) => Object.entries(obj(r && r.people)).forEach(([who, lv]) => {
          if (okLevel(lv) && ID_RE.test(lid)) out[`${lid}|${toPerson(who)}`] = { level: lv };
        }));
        return out;
      },
      apply: (map) => {
        const rt = routes();
        Object.keys(rt).forEach((lid) => { rt[lid] = { ...rt[lid], people: {} }; });
        Object.entries(map).forEach(([key, v]) => {
          const i = key.indexOf("|"), lid = key.slice(0, i), who = fromPerson(key.slice(i + 1));
          rt[lid] = { def: "digest", added: [], ...obj(rt[lid]) };
          rt[lid].people = { ...obj(rt[lid].people), [who]: v.level };
        });
        SG.store.set("list_routing", rt);
      },
      put: (id) => { const i = id.indexOf("|"); return `/org/alert-routing/${enc(id.slice(0, i))}/levels/${enc(id.slice(i + 1))}`; },
      /* removing a level is a write of null */
      del: null, delBody: () => ({ level: null }),
      body: (p) => ({ level: p.level }),
      rows: (ws) => {
        const out = [];
        Object.entries(obj(ws.alert_levels)).forEach(([lid, m]) => Object.entries(obj(m)).forEach(([who, lv]) => out.push({ lid, who, lv })));
        return out;
      },
      out: (r) => ({ id: `${r.lid}|${r.who}`, rev: 0, payload: { level: r.lv } }),
    },
  ];
  const needOf = (k, id) => (typeof k.need === "function" ? k.need(id) : k.need);
  const RANK = { viewer: 0, editor: 1, admin: 2, owner: 3 };
  const may = (k, id) => RANK[(me && me.role) || "viewer"] >= RANK[needOf(k, id)];

  /* ---------- status, for Settings ---------- */
  let status = { state: "idle", at: null, savedAt: null, message: null };
  const say = (state, message) => {
    status = { ...status, state, at: Date.now(), message: message || null };
    if (state === "saved") status.savedAt = Date.now();
    SG.emit("workspace", { what: "status", state });
  };
  W.status = () => ({ ...status, on: W.isOrg(), org: W.orgName(), role: W.role(), savedAt: status.savedAt || (st() || {}).savedAt || null });
  const reason = (r) => (r.status === 0 ? `You are offline. Your changes are kept on this device and will save to ${W.orgName()} when you are back online.`
    : r.status === 401 ? "Your session ended. Sign in again to keep saving."
    : r.status === 413 ? "One item is too large to save. It is kept on this device."
    : `${W.orgName()} could not save your last change. It is kept on this device and will be tried again.`);

  /* ---------- the per-workspace record of what the server last said ---------- */
  const st = () => { if (!W.isOrg()) return null; const v = SG.store.get(stKey(me.workspace), null); return v && v.v === 1 ? v : { v: 1, init: false, moved: false, docs: {} }; };
  const keep = (s) => SG.store.set(stKey(me.workspace), s);
  /* explicit delete tombstones for this workspace (purged by clearCache and auth.js ORG_COPY): a record missing from
     local cache is deleted on the server only when an interactive change in this session recorded its removal */
  const delKey = () => (W.isOrg() ? `workspace_deleted@${me.workspace}` : null);
  const delMap = () => { const k = delKey(); if (!k) return {}; const v = SG.store.get(k, null); return obj(v); };
  const saveDelMap = (m) => { const k = delKey(); if (k) SG.store.set(k, m); };
  const isDeletedHere = (kind, id) => { const m = delMap(); return !!(m[kind] && m[kind][id]); };
  const markDeleted = (kind, id) => {
    if (!W.isOrg() || !kind || !id) return;
    const m = delMap();
    m[kind] = { ...obj(m[kind]), [id]: Date.now() };
    saveDelMap(m);
  };
  const unmarkDeleted = (kind, id) => {
    if (!W.isOrg() || !kind || !id) return;
    const m = delMap();
    if (!m[kind] || !(id in m[kind])) return;
    const next = { ...m[kind] };
    delete next[id];
    if (Object.keys(next).length) m[kind] = next; else delete m[kind];
    saveDelMap(m);
  };
  W.markDeleted = markDeleted;
  W.unmarkDeleted = unmarkDeleted;
  let pulledOnce = false;
  const recordEventDeletes = (ev) => {
    if (!W.isOrg() || !pulledOnce || applying) return;
    const s = st();
    if (!s || !s.init) return;
    let dirty = false;
    const m = delMap();
    for (const k of KINDS) {
      if (k.event !== ev) continue;
      const D = obj(s.docs[k.name]);
      const L = k.local();
      for (const id of Object.keys(D)) {
        if (!(id in L)) {
          if (!m[k.name] || !m[k.name][id]) { m[k.name] = { ...obj(m[k.name]), [id]: Date.now() }; dirty = true; }
        } else if (m[k.name] && m[k.name][id]) {
          const next = { ...m[k.name] };
          delete next[id];
          if (Object.keys(next).length) m[k.name] = next; else delete m[k.name];
          dirty = true;
        }
      }
    }
    if (dirty) saveDelMap(m);
  };

  /* every device key this workspace caches: a reader who changes organization must not carry one's cache to another */
  const CACHED = ["bill_review", "bill_status", "bill_priority", "org_notes", "workspace_scoped_notes", "report_brand", "saved_reports", "feedback", "list_routing", "my_lists", "list_alerts", "my_lists_removed", "bill_marks", "org_marks"];
  const EMPTY = { bill_review: {}, bill_status: {}, bill_priority: {}, org_notes: [], workspace_scoped_notes: [], report_brand: null, saved_reports: [], feedback: null, list_routing: {}, my_lists: [], list_alerts: {}, my_lists_removed: [], bill_marks: {}, org_marks: [] };
  const clearCache = () => {
    CACHED.forEach((k) => SG.store.set(k, EMPTY[k]));
    SG.store.set("sync_state", null);
    SG.store.set("feedback_sync", null);
    try {
      const pre = "sg1:" + (SG.account ? `u:${SG.account.id}:` : "");
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith(pre) && /^(sync_state|feedback_sync|workspace_deleted)@/.test(k.slice(pre.length))) localStorage.removeItem(k);
      }
    } catch (e) { /* storage blocked */ }
    pulledOnce = false;
  };

  /* ---------- one call at a time ---------- */
  let chain = Promise.resolve();
  const queue = (fn) => (chain = chain.then(fn, fn).catch((e) => { console.warn("workspace:", e && e.message); say("error", "Something went wrong saving. Your changes are kept on this device."); }));
  let applying = false;
  const emitAll = (kinds) => {
    applying = true;
    try {
      new Set(kinds.map((k) => k.event)).forEach((ev) => SG.emit(ev, { what: "workspace", from: "sync" }));
      SG.emit("workspace", { what: "data" });
    } finally { applying = false; }
  };

  /* ---------- the one-time move into the organization ---------- */
  const importBody = async () => {
    const body = { source: "device", author_name: (SG.account && SG.account.name) || null, bills: {}, notes: [], reports: {}, feedback_requests: {}, experts: {}, feedback_positions: {}, alert_routing: {} };
    const K = Object.fromEntries(KINDS.map((k) => [k.name, k]));
    body.bills = K.bills.local();
    body.notes = Object.entries({ ...K.notes.local(), ...K.marks.local() }).map(([id, n]) => ({ id, bill_ref: n.bill_ref, body: n.body, visibility: n.visibility }));
    const b = K.branding.local().brand; if (b) body.branding = b;
    body.reports = K.reports.local();
    body.feedback_requests = K["feedback-requests"].local();
    body.experts = K.experts.local();
    body.feedback_positions = K["feedback-positions"].local();
    /* routing kept on the reader's own lists (my_lists[].route) and on the device (list_routing) */
    const rt = { ...routes() };
    arr(SG.store.get("my_lists", [])).forEach((l) => { if (l && l.id && l.route && !rt[l.id]) rt[l.id] = l.route; });
    Object.entries(rt).forEach(([id, r]) => {
      if (!ID_RE.test(id) || !r) return;
      const levels = {};
      Object.entries(obj(r.people)).forEach(([who, lv]) => { if (okLevel(lv)) levels[toPerson(who)] = lv; });
      body.alert_routing[id] = { default_level: ["now", "digest", "app"].includes(r.def) ? r.def : "digest", added: arr(r.added).filter((p) => p && p.id && p.name).slice(0, 50), levels };
    });
    return body;
  };
  /* the reader's own account copy (before the organization): report branding and reports, feedback. Its watch lists
     stay on the account as the reader's Private lists (core/sync.js reads them) */
  const accountCopy = async () => {
    const r = await P().get("/follows?scope=user");
    if (!r.ok || !r.body) return null;
    const gs = arr(r.body.groups);
    const doc = (id) => { const g = gs.find((x) => x.id === id); return g && g.app_state && g.app_state.v === 1 ? g.app_state.doc : null; };
    const fbg = gs.find((x) => x.id === "sg1-feedback");
    return {
      brand: doc("sg1-report-brand"),
      reports: gs.filter((g) => /^sg1-rpt-/.test(g.id)).map((g) => g.app_state && g.app_state.doc).filter((d) => d && d.id),
      feedback: fbg && fbg.app_state && typeof fbg.app_state === "object" ? fbg.app_state : null,
    };
  };
  /* folds the account copy into the device copy, adding only what the device does not have */
  const foldAccount = (a) => {
    if (!a) return;
    if (a.brand && !SG.store.get("report_brand", null)) SG.store.set("report_brand", a.brand);
    const sr = arr(SG.store.get("saved_reports", [])), srIds = new Set(sr.map((r) => r && r.id));
    a.reports.forEach((r) => { if (!srIds.has(r.id)) sr.push(r); });
    SG.store.set("saved_reports", sr);
    if (a.feedback) {
      const d = fb(), s = a.feedback;
      const add = (mine, theirs) => { const ids = new Set(mine.map((x) => x.id)); return [...mine, ...arr(theirs).filter((x) => x && x.id && !ids.has(x.id))]; };
      d.requests = add(d.requests, s.requests); d.experts = add(d.experts, s.experts);
      d.syntheses = { ...obj(s.syntheses), ...d.syntheses };
      SG.store.set("feedback", d);
    }
  };
  const move = async (s) => {
    const owner = SG.store.get(OWNER, null);
    if (owner && owner !== me.workspace && /^org:/.test(owner)) {
      /* another organization's cache: never carried over */
      clearCache();
      s.moved = true; s.movedNote = null;
      return true;
    }
    if (owner === me.workspace) { s.moved = true; return true; }
    const a = await accountCopy();
    foldAccount(a);
    if (!SG.store.get(PREMOVE, null)) SG.store.set(PREMOVE, { at: Date.now(), data: Object.fromEntries(CACHED.map((k) => [k, SG.store.get(k, null)])) });
    // A Team Leader cannot import personal records into the organization.
    if (me.tier === "team_leader" && !W.canWrite()) { s.moved = true; s.movedNote = "viewer"; return true; }
    const body = await importBody();
    const r = await P().post("/org/workspace/import", body);
    if (r.ok) {
      s.moved = true; s.movedAt = Date.now(); s.added = obj(r.body && r.body.added);
      return true;
    }
    if (r.status === 403) {
      /* a viewer cannot add to the organization: their earlier copy stays in workspace_premove, and on their account */
      s.moved = true; s.movedNote = "viewer";
      return true;
    }
    say(r.status === 0 ? "offline" : "error", reason(r));
    return false;
  };

  /* ---------- read: the organization's copy into the device's ---------- */
  const pull = async () => {
    if (!W.isOrg()) return;
    say("working");
    const s = st();
    /* back in an organization visited before, with another one's cache on the device: start over from the organization's copy */
    const owner = SG.store.get(OWNER, null);
    if (s.moved && owner && owner !== me.workspace && /^org:/.test(owner)) { clearCache(); s.init = false; s.docs = {}; }
    if (!s.moved && !(await move(s))) { keep(s); return; }
    SG.store.set(OWNER, me.workspace);
    const r = await P().get("/org/workspace");
    if (!r.ok || !r.body) { keep(s); say(r.status === 0 ? "offline" : "error", reason(r)); return; }
    const ws = r.body;
    if (Array.isArray(ws.hidden_bills) && SG.setHiddenBills) SG.setHiddenBills(ws.hidden_bills);
    if (ws.role && ws.role !== me.role) { me = { ...me, role: ws.role, can_write: RANK[ws.role] >= 1, can_admin: RANK[ws.role] >= 2 }; SG.store.set(ME, me); }
    const first = !s.init;
    const changed = [];
    for (const k of KINDS) {
      const D = (s.docs[k.name] = obj(s.docs[k.name]));
      const S = {};
      k.rows(ws).forEach((row) => { const o = k.out(row); if (o && o.id) S[o.id] = o; });
      const L = k.local(), next = { ...L };
      let moved = false;
      for (const [id, o] of Object.entries(S)) {
        const d = D[id], l = L[id];
        /* a missing local record is treated as a local delete only when an explicit tombstone exists in
           workspace_deleted@<org>, never when local cache was cleared or purged */
        const localDirty = l !== undefined ? canon(l) !== (d && d.c) : (!!d && isDeletedHere(k.name, id));
        const serverMoved = !d || d.rev !== o.rev || (k.name === "levels" && d.c !== canon(o.payload));
        if (!first && localDirty && !serverMoved) continue; /* changed only here: written next */
        if (l === undefined || canon(l) !== canon(o.payload)) { next[id] = o.payload; moved = true; }
        D[id] = { c: canon(o.payload), rev: o.rev, p: o.payload };
        if (isDeletedHere(k.name, id)) unmarkDeleted(k.name, id);
      }
      for (const id of Object.keys(L)) {
        if (S[id]) continue;
        if (first) { delete next[id]; moved = true; continue; } /* the move handed it over; the organization's copy is the one */
        if (D[id]) {
          if (canon(L[id]) === D[id].c) { delete next[id]; moved = true; } /* removed by someone else */
          delete D[id]; /* changed here since: written again, never dropped */
        }
      }
      for (const id of Object.keys(D)) if (!S[id] && !(id in L)) delete D[id];
      /* kinds that also read everyone else's rows apply on every pull: a teammate's note or comment moves nothing here */
      if (moved || k.allRows) { const more = k.apply(next, k.allRows ? k.allRows(ws) : null); if (moved || more === true) changed.push(k); }
    }
    s.init = true;
    pulledOnce = true;
    keep(s);
    if (changed.length) emitAll(changed);
    await push();
    if (status.state === "working") say("saved");
  };

  /* ---------- write: every record that changed here ---------- */
  const push = async () => {
    if (!W.isOrg()) return;
    const s = st();
    if (!s.init) return;
    let bad = null, refused = 0, conflicts = 0, wrote = false, blocked = false, needPull = false;
    const changed = new Set();
    for (const k of KINDS) {
      if (bad) break;
      const D = (s.docs[k.name] = obj(s.docs[k.name]));
      const L = k.local();
      const undo = { ...L };
      let reverted = false;
      for (const [id, p] of Object.entries(L)) {
        if (isDeletedHere(k.name, id)) unmarkDeleted(k.name, id);
        const c = canon(p), d = D[id];
        if (d && (d.c === c || d.skip === c)) continue;
        if (!may(k, id)) { if (d) undo[id] = d.p; else delete undo[id]; reverted = true; refused++; continue; }
        const r = await P().put(k.put(id), k.body(p, d ? d.rev : null));
        if (r.ok) { D[id] = { c, rev: r.body && r.body.revision != null ? r.body.revision : (d ? d.rev : 0), p }; wrote = true; }
        else if (r.status === 409 && r.body && r.body.detail && r.body.detail.current) {
          const o = k.out({ id, list_id: id, bill_ref: id, ...r.body.detail.current });
          undo[id] = o.payload; D[id] = { c: canon(o.payload), rev: o.rev, p: o.payload }; reverted = true; conflicts++;
        } else if (r.status === 403) { if (d) undo[id] = d.p; else delete undo[id]; reverted = true; refused++; }
        else if (r.status === 413) { D[id] = { ...(d || { rev: null }), skip: c }; say("error", reason(r)); }
        else { bad = r; break; }
      }
      if (!bad) for (const id of Object.keys(D)) {
        if (id in L) continue;
        if (!isDeletedHere(k.name, id)) { delete D[id]; needPull = true; continue; }
        if (!may(k, id)) { undo[id] = D[id].p; reverted = true; refused++; unmarkDeleted(k.name, id); continue; }
        const r = k.del
          ? await P().del(k.del(id), { headers: { "x-sg-delete-reason": "manual" } })
          : await P().put(k.put(id), k.delBody(id));
        if (r.ok || r.status === 404) { delete D[id]; unmarkDeleted(k.name, id); wrote = true; }
        else if (r.status === 403) { undo[id] = D[id].p; reverted = true; refused++; unmarkDeleted(k.name, id); }
        else if (r.status === 429) { blocked = true; bad = r; unmarkDeleted(k.name, id); break; }
        else { bad = r; break; }
      }
      if (reverted) { k.apply(undo); changed.add(k); }
    }
    if (wrote || !bad) s.savedAt = Date.now();
    keep(s);
    if (changed.size) emitAll([...changed]);
    if (blocked) { say("error", "Too many deletions in a short period. Remaining deletions were paused."); setTimeout(() => W.pull(), 0); return; }
    if (needPull && !bad) setTimeout(() => W.pull(), 0);
    if (bad) { say(bad.status === 0 ? "offline" : "error", reason(bad)); return; }
    if (refused) { say("refused", `Your role in ${W.orgName()} (${me.role}) cannot change that, so it was put back.`); return; }
    if (conflicts) { say("conflict", `Someone else in ${W.orgName()} changed that first. Their version is shown.`); return; }
    say("saved");
  };

  /* ---------- when ---------- */
  let timer = null, lastPull = 0;
  const soon = () => { if (!W.isOrg() || applying) return; clearTimeout(timer); timer = setTimeout(() => queue(push), 700); };
  W.pull = () => { lastPull = Date.now(); return queue(pull); };
  W.push = () => queue(push);
  W.flush = () => { clearTimeout(timer); return queue(push); };
  ["bills:review", "reports", "feedback", "amend-alerts", "marks"].forEach((ev) => SG.on(ev, (p) => { if (!(p && (p.from === "sync" || p.what === "pull" || p.what === "sync" || p.what === "read"))) { recordEventDeletes(ev); soon(); } }));

  /* leaving an organization (signed in with none): its cache must not ride into the reader's own account */
  const leave = () => {
    const owner = SG.store.get(OWNER, null);
    if (owner && /^org:/.test(owner)) { clearCache(); SG.store.set(OWNER, null); SG.emit("workspace", { what: "left" }); }
  };
  W.start = async () => {
    if (!signedIn()) return null;
    await W.ready();
    if (!W.isOrg()) leave();
    else await W.pull();
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - lastPull > 60e3) W.pull(); });
    window.addEventListener("online", () => W.pull());
    return me;
  };
  W.movedNote = () => { const s = st(); return s ? s.movedNote || null : null; };

  /* one start for the platform's three keepers (this file, core/sync.js, core/feedback-store.js) */
  let started = null;
  W.started = () => started || (started = W.start());
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => W.started()); else setTimeout(() => W.started(), 0);
})();
