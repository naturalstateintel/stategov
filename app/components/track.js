/* Track: one answer to "does this reader track this bill, and why", for any surface that lists bills the reader did not
   pick (a floor calendar, a committee agenda, a bill list from the record).

   SG.lane.track (T) reads only what the app already keeps for the reader, through the lanes that own it:
     - watch lists          SG.lane.college.listsOf(key): the reader's own lists and the sample lists (Demo)
     - follow               SG.lane.bills.tags(bill).follow: the Following or Watchlist toggle on the bill
     - position             SG.lane.bills.mine(bill).action: the reader's call (Support, Oppose, Monitor, Amend, Refer)
     - status               SG.lane.bills.status(bill): Tracking or Reviewing
     - agenda               SG.lane.floor.agendaOf(key): the bill sits on a committee agenda ahead ("On agenda Tue
                            9:00 AM, Senate Judiciary"). Context for a tracked bill, never a reason to track: it is added
                            only after another reason, and tracked ignores it.
   It writes nothing and stores nothing of its own.

   T.why(key)     -> { key, tracked, reasons: [{kind, label, id?, demo, src}], agenda, label, demo, src }
                     key is "<session>:<bill>" ("2025R:SB124") or "bill:<session>:<bill>". reasons come in the order
                     above; label is the reasons joined for one quiet line ("Higher ed policy · You support").
                     A bill the app has no record for can still be on a watch list or followed by its key.
   T.is(key)      -> true when why(key).tracked
   T.count(keys)  -> how many of keys the reader tracks
   T.on(fn)       -> calls fn when anything T reads changes (lists, follows, review, status); returns the unsubscribe
   Events it listens for: college, follows, bills:review, seat. */
(function () {
  "use strict";
  const SG = window.SG;
  const T = ((SG.lane = SG.lane || {}).track = SG.lane.track || {});
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("track:", e && e.message); return fallback; }
  };
  const C = () => (SG.lane && SG.lane.college && SG.lane.college.ready && SG.lane.college.ready() ? SG.lane.college : null);
  const B = () => (SG.lane && SG.lane.bills) || null;
  const key = (k) => String(k || "").replace(/^bill:/, "");
  /* a bill from another session keeps its follow tag on this device ("bills_tags"); its source names that */
  const P = SG.prov || window.__PROV__ || {};
  if (!P["setting:bill-tags"]) P["setting:bill-tags"] = { kind: "setting", title: "Your follow tag for this bill" };

  const POSITION = { Support: "You support", Oppose: "You oppose", Monitor: "You monitor", Amend: "You want it amended", Refer: "Sent for comment" };
  /* W105B: the stored Tracking and Reviewing statuses read in the new words */
  const STATUS = { Tracking: "Tracked", Reviewing: "In review" };

  T.why = (k) => {
    const K = key(k), c = C(), bb = B();
    const b = bb ? db(() => bb.get(K), null) : null;
    const reasons = [];
    if (c) for (const l of db(() => c.listsOf(K), [])) reasons.push({ kind: "list", id: l.id, label: l.name, demo: !l.mine, src: [l.src || "setting:college"].filter(Boolean) });
    if (bb && b) {
      const t = db(() => bb.tags(b), null);
      if (t) {
        if (t.follow) reasons.push({ kind: "follow", label: "Tracked", demo: false, src: t.own ? ["setting:bill-tags"] : t.src || [] });
      }
      const r = db(() => bb.mine(b), null);
      if (r && POSITION[r.action]) reasons.push({ kind: "position", label: POSITION[r.action], value: r.action, demo: false, src: ["setting:bill-review"] });
      const st = db(() => bb.status(b), "New");
      if (STATUS[st]) reasons.push({ kind: "status", label: STATUS[st], value: st, demo: false, src: ["setting:bill-status"] });
    } else {
      /* no record in the app: a follow kept by key still counts */
      const own = db(() => SG.store.get("bills_tags", {}), {}) || {};
      if (own[`bill:${K}`] && own[`bill:${K}`].watch) reasons.push({ kind: "follow", label: "Tracked", demo: false, src: ["setting:bill-tags"] });
    }
    /* W105B: the Bills lane's state model decides (a dismissed bill is not tracked; a Top or High priority is) */
    const tracked = bb && b && bb.isTracked ? !!db(() => bb.isTracked(b), reasons.length > 0) : reasons.length > 0;
    const fl = SG.lane && SG.lane.floor;
    const ag = tracked && fl && fl.agendaOf ? db(() => fl.agendaOf(K), null) : null;
    if (ag) reasons.push({ kind: "agenda", label: ag.text, value: ag.hid, route: ag.route, demo: false, src: ag.src || [] });
    return {
      key: K, tracked, reasons, agenda: ag,
      label: reasons.map((x) => x.label).join(" · "),
      demo: reasons.some((x) => x.demo),
      src: [...new Set(reasons.flatMap((x) => x.src))],
    };
  };
  T.is = (k) => T.why(k).tracked;
  T.count = (keys) => (keys || []).filter((k) => T.is(k)).length;
  T.on = (fn) => {
    const offs = ["college", "follows", "bills:review", "seat"].map((ev) => SG.on(ev, () => fn(ev)));
    return () => offs.forEach((off) => { try { off(); } catch (e) { /* gone */ } });
  };
})();
