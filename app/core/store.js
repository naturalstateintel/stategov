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
})();
