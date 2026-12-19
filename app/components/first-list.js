/* Commit a reviewed watch list using the same list store and account sync as
   the Lists page. No profile fields, search text or inferred follows travel. */
(function () {
  "use strict";
  const SG = window.SG;
  const clean = s => typeof s === "string" ? s.trim().replace(/\s+/g, " ") : "";
  const messages = {
    workspace: "Your account or workspace changed. Reload before saving.",
    unavailable: "We couldn’t check your watch lists. Check your connection and try again.",
    permission: "You can’t create a watch list here. Check your workspace access.",
    team: "You can’t save a team list here. Choose a private list instead.",
    cap: "You’ve reached the watch list limit. Open your lists to manage them.",
    name: "Give this list a name of up to 80 characters.",
    goal: "Use up to 280 characters for your goal.",
    empty: "Add a goal or choose at least one bill.",
    bills: "A selection is no longer available. Review your bills before saving.",
    alerts: "Alerts aren’t available here. Turn them off to continue.",
    deleted: "This list was deleted. Review your choices before creating a new one.",
    duplicate: "A different watch list already has that name. Choose another name.",
    storage: "This browser couldn’t save your list. Check that site storage is available and try again.",
  };
  const failure = reason => ({ ok: false, reason, message: messages[reason] });
  const owner = (userId, orgId) => !!userId && !SG.auth?.stale() && SG.account?.id === userId &&
    (SG.account.org || null) === (orgId || null);

  function access() {
    const C = SG.lane.college, W = SG.workspace, me = W.me();
    const cap = C.listCap(), count = C.mineCount();
    const reason = !SG.sync.status().on || !me ? "unavailable" :
      !owner(me.user_id, me.org?.id) || (!!me.org?.id !== W.isOrg()) ? "workspace" :
      !SG.can("watch_lists") || !C.canMakeList() ? "permission" : count >= cap ? "cap" : "";
    const team = !reason && W.isOrg() && W.canWrite() && SG.can("team") ? W.orgName() : "";
    return { allowed: !reason, reason, team, cap, count };
  }

  /* Stop waiting for connectivity without abandoning the app's retry queue.
     Never leave a delayed creation behind if the initial read timed out. */
  async function waitFor(promise) {
    let timer;
    try {
      return await Promise.race([promise.then(() => true),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), 6000); })]);
    } finally { clearTimeout(timer); }
  }

  // Same reader, audience and reviewed content produce one creation id, even
  // when two devices start offline. A name alone is never the idempotency key.
  async function draftKey(user, audience, name, goal, keys, alerts) {
    const bytes = new TextEncoder().encode(JSON.stringify([user, audience, name, goal, [...keys].sort(), alerts]));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  }

  async function create({ userId, orgId, name, goal, refs = [], scope = "private", alerts = false } = {}) {
    const C = SG.lane.college, sync = SG.sync;
    if (!owner(userId, orgId)) return failure("workspace");
    name = clean(name);
    goal = clean(goal);
    if (!name || name.length > 80) return failure("name");
    if (goal.length > 280) return failure("goal");
    if (!Array.isArray(refs) || refs.length > 500) return failure("bills");
    const selected = [...new Set(refs)];
    if (!goal && !selected.length) return failure("empty");
    if (!["private", "team"].includes(scope)) return failure("team");

    if (!await waitFor(SG.workspace.started())) return failure("unavailable");
    if (!owner(userId, orgId)) return failure("workspace");
    if (!sync.listStatus().ready && !await waitFor(sync.pull())) return failure("unavailable");
    if (!owner(userId, orgId)) return failure("workspace");
    const keys = selected.map(C.key);
    const creationKey = await draftKey(userId, scope === "team" ? orgId : null, name, goal, keys, alerts === true);
    if (!owner(userId, orgId)) return failure("workspace");
    const gate = access();
    if (gate.reason && gate.reason !== "cap") return failure(gate.reason);
    if (!sync.listStatus().ready) return failure("unavailable");
    if (scope === "team" && !gate.team) return failure(gate.reason || "team");
    if (alerts === true && !SG.can("alerts")) return failure("alerts");
    const session = SG.liveSession();
    if (selected.some(ref => typeof ref !== "string" || !SG.can("bills") || !session ||
        !ref.startsWith("bill:" + session + ":") || SG.isHiddenBill(ref) || SG.hidesSession(session) ||
        C.bill(ref)?.key !== C.key(ref))) return failure("bills");

    // Match only within the approved scope. A second click, reload or lost
    // response reuses the same PUT id, leaving existing preferences untouched.
    const existing = C.lists().find(l => l.mine && (l.scope || "private") === scope &&
      l.name.toLowerCase() === name.toLowerCase());
    if (existing && (existing.goals.join("\n") !== goal || existing.past.length ||
        existing.keys.length !== keys.length || !existing.keys.every(k => keys.includes(k)))) return failure("duplicate");
    if (!existing && !gate.allowed) return failure(gate.reason);
    const id = existing?.id || C.createList({ creationKey, name, goals: goal ? [goal] : [], keys, scope, alerts: alerts === true });
    if (!id || !C.isMine(id)) return failure("storage");
    const review = sync.review(id);
    if (!sync.listStatus(id).synced) await waitFor(existing ? sync.retryList(id) : sync.push());
    if (!owner(userId, orgId) || access().reason === "workspace") return failure("workspace");
    const status = sync.listStatus(id);
    if (status.refused || !C.isMine(id)) {
      if (sync.status().code === "deleted") return failure("deleted");
      return failure(sync.status().code === "cap" ? "cap" : scope === "team" ? "team" : "permission");
    }
    const changed = review !== sync.review(id) || status.conflict;
    return { ok: true, id, review, changed, route: "#/list/" + encodeURIComponent(id), synced: !changed && status.synced, missing: status.missing, reused: !!existing };
  }
  SG.firstList = { access, create };
})();
