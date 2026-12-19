/* SG.alertState: whether the reader has opened each alert, and whether they have marked it done.

   An alert is new until it is opened. Opening it (following its link) marks it seen. Done is the reader's own word that
   it is dealt with; a done alert leaves the default view (New and seen) and stays under Done and All. Done can be taken
   back. The counts beside Alerts and Amendments count new alerts only.

   Ids: "p:<platform alert id>" for an alert on the account (surfaces/inbox.js), "a:<amendment id>" for an amendment
   alert (components/amend-alerts.js; the same amendment on two lists is one item).

   Kept per reader: SG.store alert_marks {v: 1, m: {id: [seen, done, changed]}}, times in seconds, 0 for not yet.
   Signed in, it rides on the reader's own account through core/sync.js as the family "alert-marks" (group
   sg1-alert-marks), so it is the same on every device. Two devices merge item by item: the newer change to an item
   wins, so nothing marked on one device is lost by the other. The record keeps the newest 600 items and drops items
   untouched for 120 days, so it stays small. */
(function () {
  "use strict";
  const SG = window.SG;
  const AS = (SG.alertState = {});
  const KEY = "alert_marks";
  const GROUP = "sg1-alert-marks";
  const MAX = 600, KEEP_S = 120 * 86400;
  const ID_RE = /^[pa]:[A-Za-z0-9_.:|@-]{1,140}$/;
  const sec = () => Math.floor(Date.now() / 1000);

  const clean = (m) => {
    const out = {};
    const xs = Object.entries(m && typeof m === "object" && !Array.isArray(m) ? m : {})
      .filter(([id, v]) => ID_RE.test(id) && Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n) && n >= 0))
      .filter(([, v]) => v[2] > sec() - KEEP_S)
      .sort((x, y) => y[1][2] - x[1][2])
      .slice(0, MAX);
    xs.forEach(([id, v]) => { out[id] = v.map((n) => Math.floor(n)); });
    return out;
  };
  let marks = null;
  const all = () => {
    if (!marks) { const v = SG.store.get(KEY, null); marks = clean(v && v.v === 1 ? v.m : {}); }
    return marks;
  };
  const save = (from) => {
    marks = clean(marks);
    SG.store.set(KEY, { v: 1, m: marks });
    SG.emit("alert-marks", { from: from || null });
  };

  /* ---------- reading ---------- */
  AS.seen = (id) => { const v = all()[id]; return !!(v && (v[0] || v[1])); };
  AS.done = (id) => { const v = all()[id]; return !!(v && v[1]); };
  /* "new", "seen" or "done"; was: an older record that already counted it as read (the account's read mark, the
     amendment page's last visit) */
  AS.state = (id, was) => (AS.done(id) ? "done" : AS.seen(id) || was ? "seen" : "new");

  /* the Show filter on both alert pages; the first is the default */
  AS.FILTERS = [
    { value: "open", label: "New and seen" },
    { value: "new", label: "New" },
    { value: "seen", label: "Seen" },
    { value: "done", label: "Done" },
    { value: "all", label: "All" },
  ];
  AS.filterOk = (v) => AS.FILTERS.some((f) => f.value === v);
  AS.match = (state, filter) => (filter === "all" ? true : filter === "open" || !filter ? state !== "done" : state === filter);
  /* what an empty view says */
  AS.emptyLine = (filter) => ({ open: "Everything here is marked done.", new: "Nothing new.", seen: "Nothing opened and not yet done.", done: "Nothing marked done yet.", all: "No alerts." }[filter] || "No alerts.");

  // Each row groups inbox events with the event types supported by the email cadence API.
  AS.events = [
    { id: "list_add", label: "Watch-list additions", detail: "Bills added to watch lists you lead or follow", filter: "List adds", icon: "plus", mail: ["watchlist_bill_added"] },
    { id: "status", label: "Bill status & floor votes", detail: "Passage, defeat and roll calls", filter: "Votes & status", icon: "count", mail: ["status_changed", "vote_recorded", "important_action", "fiscal_impact_posted"] },
    { id: "amend", label: "Amendments filed", detail: "New amendments and engrossed versions", filter: "Amendments", icon: "amend", mail: ["amendment_filed", "agenda_amendment"] },
    { id: "agenda", label: "Committee agendas & hearings", detail: "Agenda changes, hearings and bills pulled from deferred", filter: "Agendas", icon: "calendar", mail: ["hearing_scheduled", "agenda_changed", "agenda_published", "agenda_revised", "document_added", "document_removed", "document_revised", "recommended_for_study"] },
    { id: "review", label: "Guest review replies", detail: "Expert responses and overdue reminders", filter: "Reviews", icon: "person", mail: [] },
    { id: "bill", label: "Watch list keyword matches", detail: "New bills matching your list keywords", filter: "Bills", icon: "list", mail: ["topic_match"] },
    { id: "new_bill", label: "Every new bill filed", detail: "New and pre-filed bills across the legislature", filter: "New filings", icon: "doc", mail: ["new_bill_filed"] },
  ];
  AS.eventId = (type) => {
    if (type === "watchlist_bill_added") return "list_add";
    if (type === "new_bill_filed") return "new_bill";
    if (type === "fiscal_impact_posted") return "status";
    if (/amend|version_added/.test(type)) return "amend";
    if (/agenda|hearing|document_|deferred|recommended_for_study|bill_run_ping/.test(type)) return "agenda";
    if (/review|feedback|nudge/.test(type)) return "review";
    if (/topic_match|keyword|filed|introduced/.test(type)) return "bill";
    return "status";
  };
  AS.inApp = (id) => {
    const matrix = SG.store.get("alert_matrix", {});
    const level = SG.lane?.onboarding?.alerts() || "Major";
    const override = matrix?.[id]?.app;
    if (matrix?.[id]?.level === level && typeof override === "boolean") return override;
    if (id === "new_bill") return false;
    return level !== "Off" && (level !== "Major" || id !== "bill");
  };
  AS.setMatrix = (changes) => {
    const matrix = SG.store.get("alert_matrix", {}) || {};
    for (const [id, values] of Object.entries(changes)) {
      matrix[id] = { ...matrix[id], ...values };
      if (typeof values.app === "boolean") matrix[id].level = SG.lane.onboarding.alerts();
    }
    SG.store.set("alert_matrix", matrix);
    SG.emit("alert-matrix");
  };

  /* ---------- writing ---------- */
  AS.see = (ids) => {
    const m = all(), t = sec();
    let n = 0;
    (Array.isArray(ids) ? ids : [ids]).forEach((id) => {
      if (!ID_RE.test(id || "")) return;
      const v = m[id];
      if (v && (v[0] || v[1])) return;
      m[id] = [t, v ? v[1] : 0, t]; n++;
    });
    if (n) save();
    return n;
  };
  AS.setDone = (ids, on) => {
    const m = all(), t = sec();
    let n = 0;
    (Array.isArray(ids) ? ids : [ids]).forEach((id) => {
      if (!ID_RE.test(id || "")) return;
      const v = m[id] || [0, 0, 0];
      if (!!v[1] === !!on) return;
      m[id] = [v[0] || t, on ? t : 0, t]; n++;
    });
    if (n) save();
    return n;
  };

  /* opening an alert's link marks it seen, wherever the row is drawn ([data-al-open] carries the id) */
  document.addEventListener("click", (e) => {
    const a = e.target && e.target.closest ? e.target.closest("[data-al-open]") : null;
    if (a) AS.see(a.getAttribute("data-al-open"));
  }, true);

  /* ---------- the account (core/sync.js family) ---------- */
  /* item by item, the newer change wins */
  const merge = (a, b) => {
    const out = { ...a };
    Object.entries(b).forEach(([id, v]) => { if (!out[id] || v[2] > out[id][2]) out[id] = v; });
    return clean(out);
  };
  const register = () => {
    if (!SG.sync || typeof SG.sync.family !== "function") return false;
    SG.sync.family({
      name: "alert-marks", event: "alert-marks", scope: "user",
      test: (id) => id === GROUP,
      read: () => ({ [GROUP]: { v: 1, m: all() } }),
      // Reading a watch list does not open an alert.
      isEmpty: (doc) => Object.keys(doc.m).length === 0,
      write: (map) => {
        const d = map[GROUP];
        const theirs = clean(d && d.v === 1 ? d.m : {});
        marks = merge(all(), theirs);
        SG.store.set(KEY, { v: 1, m: marks });
      },
      label: () => "Alerts opened and done",
      emit: () => SG.emit("alert-marks", { from: "sync" }),
    });
    return true;
  };
  if (!register()) document.addEventListener("DOMContentLoaded", register, { once: true });
})();
