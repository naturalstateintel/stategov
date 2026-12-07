/* SG.feedbackStore: where expert feedback requests are kept. One small module, so the storage can move to the
   organization's own workspace later (docs/specs/system-sharing.md, phase 2) without touching the screens.

   What it keeps (one document, SG.store "feedback"):
     requests   [{ id, key, at, upd, due, note, bill, review_id, people: [{ id, rid, name, email, role, nudged }], closed }]
                 a request for feedback on one bill: the bill as it was sent (bill: id, title, version, summary, pdf),
                 the due day ("2026-11-16"), the note, and each person asked. review_id and rid are the platform's
                 review request and recipient ids when the request went out as real links (signed in)
     experts    [{ id, name, email, role, upd }]   the saved list of people to ask
     syntheses  { billKey: { position, note, at, upd, from: [personId] } }   the campus position written from the answers
     answers    { personId: { stance, comment, at, opened } }   answers given on this device (the sample account's
                 expert preview). A signed-in account's answers are the platform's review comments, never kept here
     gone       { id: ms }   requests and experts removed, so a removal on one device holds on the others

   Signed in, the document also rides on the account through the same path as watch lists (core/sync.js): one follow
   group, "sg1-feedback", with no follows and the document as its app copy (/follows/groups/sg1-feedback). Each record
   carries its own change time (upd); on a read the newer copy of each record wins and removals are kept, so two
   devices end with the same document. The device's answers map never leaves the device.

   In an organization, the requests, experts and positions are the organization's own records instead
   (core/workspace.js: /org/feedback-requests, /org/experts, /org/feedback-positions), so every member reads the same
   ones, and nothing here goes to the reader's own account.

   Signed out, nothing here leaves this browser. */
(function () {
  "use strict";
  const SG = window.SG;
  const FS = (SG.feedbackStore = {});
  const KEY = "feedback", STATE = "feedback_sync", GROUP = "sg1-feedback";
  const P = () => SG.platform;
  const signedIn = () => !!(P() && typeof P().signedIn === "function" && P().signedIn());
  /* in an organization the requests, experts and positions are the organization's records (core/workspace.js) */
  const inOrg = () => !!(SG.workspace && SG.workspace.isOrg());
  let ready = false;
  const on = () => signedIn() && !inOrg() && ready;
  const empty = () => ({ v: 1, requests: [], experts: [], syntheses: {}, answers: {}, gone: {} });
  const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const arr = (v) => (Array.isArray(v) ? v : []);
  const norm = (d) => {
    const x = obj(d);
    return { v: 1, requests: arr(x.requests).filter((r) => r && r.id && r.key), experts: arr(x.experts).filter((e) => e && e.id), syntheses: obj(x.syntheses), answers: obj(x.answers), gone: obj(x.gone) };
  };
  const doc = () => norm(SG.store.get(KEY, null) || empty());
  const write = (d, why) => { SG.store.set(KEY, d); SG.emit("feedback", { what: why || "doc" }); if (why !== "pull") soon(); };
  const stamp = () => Date.now();

  /* ---------- reads ---------- */
  FS.requests = () => doc().requests.slice();
  FS.request = (id) => doc().requests.find((r) => r.id === id) || null;
  FS.experts = () => doc().experts.slice();
  FS.synthesis = (key) => doc().syntheses[key] || null;
  FS.answer = (pid) => doc().answers[pid] || null;

  /* ---------- writes ---------- */
  FS.saveRequest = (r) => {
    const d = doc(), next = { ...r, upd: stamp() };
    d.requests = [next, ...d.requests.filter((x) => x.id !== r.id)];
    write(d, "requests");
    return next;
  };
  FS.removeRequest = (id) => {
    const d = doc();
    d.requests = d.requests.filter((x) => x.id !== id);
    d.gone[id] = stamp();
    write(d, "requests");
  };
  FS.saveExpert = (e) => {
    const d = doc(), next = { ...e, upd: stamp() };
    d.experts = [...d.experts.filter((x) => x.id !== e.id), next];
    write(d, "experts");
    return next;
  };
  FS.saveSynthesis = (key, s) => {
    const d = doc();
    if (s) d.syntheses[key] = { ...s, upd: stamp() }; else { delete d.syntheses[key]; d.gone[`syn:${key}`] = stamp(); }
    write(d, "syntheses");
  };
  /* the sample account's expert preview: an answer given on this device */
  FS.saveAnswer = (pid, patch) => {
    const d = doc();
    d.answers[pid] = { ...(d.answers[pid] || {}), ...patch };
    SG.store.set(KEY, d);
    SG.emit("feedback", { what: "answers" });
  };

  /* ---------- the account copy ---------- */
  let status = { state: signedIn() ? "idle" : "device", at: null };
  const say = (s) => { status = { state: s, at: Date.now() }; SG.emit("feedback", { what: "sync", state: s }); };
  FS.status = () => (inOrg() ? { ...SG.workspace.status(), on: true } : { ...status, on: on() });

  /* what goes up: everything but the device's own answers, with removals older than 120 days dropped */
  const shared = (d) => {
    const cut = Date.now() - 120 * 864e5;
    const gone = Object.fromEntries(Object.entries(d.gone).filter(([, t]) => t > cut));
    return { v: 1, requests: d.requests, experts: d.experts, syntheses: d.syntheses, gone };
  };
  const newer = (a, b) => ((a && a.upd) || 0) >= ((b && b.upd) || 0);
  const mergeList = (mine, theirs, gone) => {
    const by = new Map();
    [...arr(theirs), ...arr(mine)].forEach((x) => { if (!x || !x.id) return; const have = by.get(x.id); if (!have || newer(x, have)) by.set(x.id, x); });
    return [...by.values()].filter((x) => !(gone[x.id] && gone[x.id] >= (x.upd || 0)));
  };
  const merge = (d, s) => {
    const gone = { ...obj(s.gone) };
    Object.entries(d.gone).forEach(([k, t]) => { if (!gone[k] || gone[k] < t) gone[k] = t; });
    const syn = {};
    new Set([...Object.keys(obj(s.syntheses)), ...Object.keys(d.syntheses)]).forEach((k) => {
      const a = d.syntheses[k], b = obj(s.syntheses)[k];
      const w = a && b ? (newer(a, b) ? a : b) : a || b;
      const g = gone[`syn:${k}`];
      if (w && !(g && g >= (w.upd || 0))) syn[k] = w;
    });
    return {
      v: 1,
      requests: mergeList(d.requests, s.requests, gone).sort((x, y) => (y.at || 0) - (x.at || 0)),
      experts: mergeList(d.experts, s.experts, gone),
      syntheses: syn,
      answers: d.answers,
      gone,
    };
  };
  const canon = (v) => JSON.stringify(v);

  let chain = Promise.resolve();
  const queue = (fn) => (chain = chain.then(fn, fn).catch((e) => { console.warn("feedback sync:", e && e.message); }));
  const fail = (r) => say(r.status === 0 ? "offline" : r.status === 401 ? "signed-out" : r.status === 413 ? "full" : "error");

  const push = async () => {
    if (!on()) return;
    const st = SG.store.get(STATE, {}) || {};
    if (!st.read) return; /* nothing is written before the account's copy has been read once */
    const body = shared(doc()), c = canon(body);
    if (st.sent === c) return;
    const r = await P().put(`/follows/groups/${GROUP}`, { label: "Expert feedback", items: [], app_state: body });
    if (!r.ok) { fail(r); return; }
    SG.store.set(STATE, { ...st, sent: c });
    say("saved");
  };
  const pull = async () => {
    if (!on()) return;
    say("working");
    const r = await P().get("/follows");
    if (!r.ok || !r.body || !Array.isArray(r.body.groups)) { fail(r); return; }
    const g = r.body.groups.find((x) => x && x.id === GROUP);
    const s = g && g.app_state && typeof g.app_state === "object" ? g.app_state : null;
    const d = doc();
    if (s) {
      const m = merge(d, s);
      if (canon(m) !== canon(d)) { SG.store.set(KEY, m); SG.emit("feedback", { what: "pull" }); }
      SG.store.set(STATE, { read: true, sent: canon(s) });
    } else SG.store.set(STATE, { read: true, sent: null });
    await push();
    if (status.state === "working") say("saved");
  };

  let timer = null, lastPull = 0;
  function soon() { if (!on()) return; clearTimeout(timer); timer = setTimeout(() => queue(push), 700); }
  FS.pull = () => { lastPull = Date.now(); return queue(pull); };
  const start = async () => {
    if (!signedIn()) return;
    if (SG.workspace && SG.workspace.started) { try { await SG.workspace.started(); } catch (e) { /* as before */ } }
    ready = true;
    if (!on()) return;
    FS.pull();
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - lastPull > 60e3) FS.pull(); });
    window.addEventListener("online", () => FS.pull());
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else setTimeout(start, 0);
})();
