/* Account-local preferences. Include the organization in keys that refer to its lists or bills. */
(function () {
  "use strict";
  const SG = window.SG, store = SG.store;
  const workspaceKey = (name, scope = "") => JSON.stringify([name, SG.account?.org || "", scope]);
  const refOf = (key) => "bill:" + String(key).replace(/^bill:/, "");
  const noteKey = (scope) => workspaceKey("client_notes", scope);

  store.clientNotes = {
    forScope(scope, reportNotes = {}) {
      const notes = {};
      if (scope === "all") {
        for (const [ref, review] of Object.entries(store.get("bill_review", {}) || {})) {
          if (review?.note && (review.noteVis === "organization" || (!SG.account?.org && !review.noteVis))) notes[ref] = review.note;
        }
      }
      const shared = scope === "all" ? store.get("org_notes", []) : store.get("workspace_scoped_notes", []);
      for (const note of shared || []) {
        if (!note?.body || note.visibility === "personal" || (note.scope || "all") !== scope) continue;
        notes[note.bill_ref] = [notes[note.bill_ref], note.body].filter(Boolean).join("\n\n");
      }
      Object.assign(notes, store.get(noteKey(scope), {}));
      // A saved report keeps the text its recipients saw, including older report-specific notes.
      for (const [key, text] of Object.entries(reportNotes)) notes[refOf(key)] = text;
      return notes;
    },
    get(billRef, scope = "all") { return this.forScope(scope)[refOf(billRef)] ?? ""; },
    remember(scope, reportNotes) {
      const stored = store.get(noteKey(scope), {}) || {};
      for (const [key, text] of Object.entries(reportNotes)) {
        const ref = refOf(key);
        if (!Object.hasOwn(stored, ref)) stored[ref] = text;
      }
      store.set(noteKey(scope), stored);
    },
    set(billRef, scope, text) {
      store.set(noteKey(scope), { ...store.get(noteKey(scope), {}), [refOf(billRef)]: text });
    },
  };

  // Keep unconfirmed edits in memory. Reads and writes run in order for each account and org.
  const hotScopes = new Map();
  const hotScope = () => {
    const key = workspaceKey("hot_bills", SG.account?.id || "");
    if (!hotScopes.has(key)) hotScopes.set(key, { pending: null, preview: null, error: "" });
    return hotScopes.get(key);
  };
  const savedHotState = () => ({
    rows: store.get(workspaceKey("hot_bills"), []) || [],
    only: store.get(workspaceKey("hot_bills_only"), true),
  });
  const hotState = () => hotScope().preview || savedHotState();
  const saveHot = patch => {
    if (patch.rows) store.set(workspaceKey("hot_bills"), patch.rows);
    if ("only" in patch) store.set(workspaceKey("hot_bills_only"), patch.only);
  };
  const hotRun = (action) => {
    const scope = hotScope();
    const run = () => hotScope() === scope && action(scope);
    const pending = scope.pending ? scope.pending.then(run) : Promise.resolve(run());
    scope.pending = pending;
    return pending.finally(() => { if (scope.pending === pending) scope.pending = null; });
  };
  const hotUpdate = (change, request) => hotRun(async scope => {
    scope.error = "";
    const before = savedHotState();
    scope.preview = { ...before, ...change(before) };
    SG.emit("hot-bills");
    try {
      const r = await request();
      if (scope !== hotScope()) return false;
      if (r && !r.ok && r.status !== 404) {
        scope.error = r.code === "hot_bills_cap" ? "Remove a Hot bill before adding another. The limit is 50." : "Change not saved. Try again.";
        return false;
      }
      // Preserve any unrelated change saved by another tab while the request was in flight.
      saveHot(change(savedHotState()));
      return true;
    } finally {
      scope.preview = null;
      if (scope === hotScope()) SG.emit("hot-bills");
    }
  });

  store.hotBills = {
    list: () => hotState().rows,
    only: () => hotState().only,
    error: () => hotScope().error,
    load: () => hotRun(async scope => {
      const r = await SG.alertPolicy.hotBills.load();
      if (hotScope() !== scope) return;
      scope.error = "";
      if (r?.ok && Array.isArray(r.body?.hot_bills) && typeof r.body.hot_bills_only === "boolean") {
        const rows = r.body.hot_bills.map(row => ({ ...row, bill_ref: refOf(row.bill_ref), is_hot: true }));
        saveHot({ rows, only: r.body.hot_bills_only });
      } else if (r && r.status !== 404) scope.error = "Hot bills could not be refreshed.";
      SG.emit("hot-bills");
    }),
    set(billRef, hot) {
      const ref = refOf(billRef);
      return hotUpdate(state => {
        const rows = state.rows.filter(row => row.bill_ref !== ref);
        if (hot) rows.push({ bill_ref: ref, is_hot: true });
        return { rows };
      }, () => SG.alertPolicy.hotBills.pin(ref, hot));
    },
    setOnly: only => hotUpdate(() => ({ only }), () => SG.alertPolicy.hotBills.setOnly(only)),
  };

  /* W109-B: Dismissed bills with recorded dismissed_at timestamps for amendment-driven auto-resurface.
     100% backward-compatible with legacy array (["2026F:HB1004"]) and boolean/string map ({ [ref]: true | iso }) entries. */
  const dismissKey = () => workspaceKey("dismissed_bills");
  const normDismissEntry = (v) => {
    if (!v) return null;
    if (v === true) return { dismissed_at: null };
    if (typeof v === "string") return { dismissed_at: Number.isFinite(Date.parse(v)) ? v : null };
    if (typeof v === "number" && Number.isFinite(v)) return { dismissed_at: new Date(v).toISOString() };
    if (typeof v === "object") {
      const rawAt = v.dismissed_at ?? v.at ?? null;
      const at = typeof rawAt === "number" && Number.isFinite(rawAt) ? new Date(rawAt).toISOString()
        : typeof rawAt === "string" && Number.isFinite(Date.parse(rawAt)) ? rawAt : null;
      return { dismissed_at: at, ...(v.prev !== undefined ? { prev: v.prev } : {}) };
    }
    return null;
  };
  const readDismissMap = () => {
    const out = {};
    const merge = (raw) => {
      if (Array.isArray(raw)) {
        for (const k of raw) if (k) out[refOf(k)] = { dismissed_at: null };
      } else if (raw && typeof raw === "object") {
        for (const [k, v] of Object.entries(raw)) {
          const entry = normDismissEntry(v);
          if (entry) out[refOf(k)] = entry;
        }
      }
    };
    merge(store.get("dismissed_bills", null));
    merge(store.get(dismissKey(), null));
    return out;
  };
  store.dismissedBills = {
    all: () => readDismissMap(),
    get(billRef) {
      if (!billRef) return null;
      return readDismissMap()[refOf(billRef)] || null;
    },
    dismissedAt(billRef) {
      const entry = this.get(billRef);
      return entry ? entry.dismissed_at : null;
    },
    set(billRef, meta = {}) {
      if (!billRef) return null;
      const ref = refOf(billRef);
      const map = readDismissMap();
      const rawAt = meta && (meta.dismissed_at ?? meta.at);
      const nowMs = Math.max(SG.clock && typeof SG.clock.now === "function" ? SG.clock.now() : 0, Date.now());
      const at = typeof rawAt === "number" && Number.isFinite(rawAt) ? new Date(rawAt).toISOString()
        : typeof rawAt === "string" && Number.isFinite(Date.parse(rawAt)) ? new Date(Date.parse(rawAt)).toISOString()
        : new Date(nowMs).toISOString();
      const prev = meta && meta.prev !== undefined ? meta.prev : map[ref]?.prev;
      const entry = { dismissed_at: at, ...(prev !== undefined ? { prev } : {}) };
      map[ref] = entry;
      store.set(dismissKey(), map);
      return entry;
    },
    clear(billRef) {
      if (!billRef) return;
      const ref = refOf(billRef);
      const map = readDismissMap();
      if (!Object.hasOwn(map, ref)) return;
      delete map[ref];
      store.set(dismissKey(), map);
      /* also clear legacy unscoped key if present */
      const legacy = store.get("dismissed_bills", null);
      if (Array.isArray(legacy)) {
        const next = legacy.filter((k) => refOf(k) !== ref);
        if (next.length !== legacy.length) store.set("dismissed_bills", next);
      } else if (legacy && typeof legacy === "object") {
        let changed = false;
        const copy = { ...legacy };
        for (const k of Object.keys(copy)) if (refOf(k) === ref) { delete copy[k]; changed = true; }
        if (changed) store.set("dismissed_bills", copy);
      }
    },
  };
})();
