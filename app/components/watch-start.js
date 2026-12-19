/* Guided start. Only confirmation creates a watch list. The role selects
   examples and defaults; workspace capabilities always come from the app. */
(function () {
  "use strict";
  const SG = window.SG, { ui, esc } = SG;
  const roles = {
    solo: ["person", "Myself", "I’m curious about laws and legislators", "What interests you?", "An issue, legislator or bill number"],
    organization: ["rooms", "An organization", "I represent a business, school or association", "What matters to your organization?", "A policy or funding priority"],
    lobbyist: ["team", "My clients", "I track legislation for different clients", "What does this client need?", "One client’s legislative priority"],
    legislator: ["committee", "A legislative office", "I’m a legislator or a staff member", "What’s on your agenda?", "A district priority, sponsor or bill number"],
  };
  const steps = ["role", "goal", "bills", "review", "ready"];
  const key = () => JSON.stringify([SG.account?.id, SG.account?.org, location.hash]);
  const tag = (...sources) => {
    const ids = ui.ids(...sources);
    return ids.length ? ` data-src="${esc(ids.join(" "))}"` : " data-ui";
  };
  const button = (id, label, icon, primary = false) => ui.button(label, {
    kind: primary ? "primary" : "quiet", size: primary ? "lg" : "s", icon,
    attrs: `data-wl-action="${id}"`,
  });
  const head = (title, line) => `<h1 class="pg-title" tabindex="-1" data-ui>${esc(title)}</h1>` +
    (line ? `<p class="ws-intro" data-ui>${esc(line)}</p>` : "");
  const label = n => n === 1 ? "1 bill" : n + " bills";
  const titleFor = role => ({ solo: "Personal", organization: "Organization", lobbyist: "Client", legislator: "Legislative office" })[role];
  const shortName = () => {
    const first = SG.account?.name?.trim().split(/\s+/)[0];
    return first && !first.includes("@") && first.length < 27 ? first : "";
  };
  const initial = () => ({ key: key(), step: "role", role: "", goal: "", context: "", name: "", refs: new Set(),
    query: "", showAll: false, limit: 6, team: false, alerts: false, error: "", renamed: false, sponsor: "" });
  let draft;

  function render(route, root) {
    SG.shell.chrome("none");
    const L = SG.lane.onboarding, F = SG.features, C = SG.lane.college;
    const account = SG.account;
    if (draft?.key !== key() || SG._current !== location.hash) draft = initial();
    const d = draft;
    if (d.step === "explore") return SG.firstVisit.render(route, root, { onBack: () => {
      d.step = d.from || "role";
      SG.render();
    } });
    const choices = L.choices();
    const records = SG.startRecords.build(choices);
    const goals = SG.goalMatch.build(choices, records);
    const tier = F.tier();
    const goalExamples = goals.examples;
    const trusted = () => draft === d && d.key === key() && !SG.auth?.stale();
    const canTeam = () => d.role !== "lobbyist" && d.role !== "solo" && SG.firstList.access().team;
    const bill = ref => choices.get(ref)?.group === "Bills" && !SG.isHiddenBill(ref) &&
      ref.split(":")[1] === SG.liveSession() && SG.can("bills");
    const seat = () => L.current();
    const member = () => SG.member?.();
    if (!d.saved && !d.pending) {
      for (const ref of d.refs) if (!bill(ref)) {
        d.refs.delete(ref);
        d.error = "A selected bill is no longer available. Check your list before saving.";
      }
      if (d.team && canTeam() !== d.team) { d.team = false; d.alerts = false; }
      if (!SG.can("alerts")) d.alerts = false;
    }
    const scroller = root.closest(".sg-col");
    let disposed = false, cleanupSource;
    let lastQuery, lastSponsor, matchesForGoal;
    function match() {
      if (d.goal !== lastQuery || d.sponsor !== lastSponsor) {
        lastQuery = d.goal;
        lastSponsor = d.sponsor;
        matchesForGoal = goals.match(d.sponsor ? "" : d.goal, { sponsorRef: d.sponsor || undefined });
      }
      return matchesForGoal;
    }
    const find = selector => root.querySelector(selector);
    const getAction = id => find(`[data-wl-action="${id}"]`);
    const org = () => account.org && (SG.workspace.me()?.org?.id === account.org ? SG.workspace.orgName() : account.firm);
    const defaultName = () => (d.context.trim() || (d.sponsor && choices.get(d.sponsor)?.name) || match().name || "My watch list").slice(0, 80);
    const ownName = () => (d.step === "goal" && !d.renamed ? d.context.trim() || (d.goal.trim() && match().name) : d.name) || d.context.trim() || (d.role ? titleFor(d.role) + " watch list" : "Your first watch list");
    const coverName = () => d.step === "role" ? (shortName() ? shortName() + "’s watch list" : "Your watch list") : ownName();
    function top() {
      const idx = steps.indexOf(d.step), done = d.step === "ready";
      const brand = `<a href="#/today" class="ws-brand" data-wl-action="skip" aria-label="StateGov, Today" data-ui>${ui.mark(30)}StateGov</a>`;
      return `<header class="ws-header">${idx === 0 || done ? brand : button("back", "Back", "back")}
        ${idx >= 0 && !done ? `<div class="ws-progress" role="progressbar" aria-label="Watch list setup" aria-valuenow="${idx + 1}" aria-valuemin="1" aria-valuemax="4">
          ${[0,1,2,3].map(i => `<i ${idx >= i ? "data-filled" : ""}></i>`).join("")}</div>` : ""}
        ${button("skip", done ? "Today" : "Skip setup")}</header>`;
    }

    // The same folder picks up the reader’s title, bills and final check mark.
    function folder() {
      const current = d.saved?.changed && C.list(d.saved.id);
      const saved = current && SG.sync.listStatus(d.saved.id);
      const refs = current ? (saved.accountBills || current.keys).map(k => "bill:" + k) : [...d.refs];
      const sheets = refs.filter(bill).slice(-3);
      const printed = sheets.length ? sheets : [null];
      const stamp = d.saved?.synced ? ui.icon("check") : ui.mark(42);
      return `<div class="ws-scene" aria-hidden="true" data-ui>
        <div class="ws-art">
          <div class="ws-file">
            <div class="ws-back"></div>
            <div class="ws-sheets">${printed.map(ref => {
              const item = choices.get(ref);
              return `<div class="ws-paper" data-theme="light">
                <span>${ui.mark(22)}${item ? esc(item.name) : "StateGov"}</span>
                <i></i><i></i><i></i><i></i></div>`;
            }).join("")}</div>
            <div class="ws-cover" data-theme="dark">
              <div class="ws-emboss">${stamp}</div>
              <b data-wl-cover>${esc(current ? saved.accountName || current.name : coverName())}</b>
              <small>${d.step === "role" ? "Arkansas" : refs.length ? label(refs.length) : d.saved ? "No bills yet" : "Draft"}</small>
              <div class="ws-seam"></div></div>
          </div>
        </div>
      </div>`;
    }
    function role() {
      const access = SG.firstList.access();
      const shared = org() ? C.teamLists() : [];
      const person = shortName();
      const order = member() || seat().stored && seat().id === "legislator" ? ["legislator","organization","lobbyist","solo"] :
        account.org ? ["organization","lobbyist","legislator","solo"] : Object.keys(roles);
      const pref = person ? "Welcome, " + person : "Welcome to StateGov";
      const atCap = Number.isFinite(access.cap) && access.count >= access.cap;
      if (!SG.can("watch_lists") || access.reason === "permission") {
        return head(pref, "Explore the public record and follow the bills, people and committees that interest you.") +
          `<div class="ws-stack">${button("explore", "Explore records", "search", true)}
          ${shared.length ? button("lists","View team watch lists","list") : ""}</div>`;
      }
      const title = atCap ? "Your watch lists are full" : "Who are you tracking bills for?";
      return `<p class="pg-kick" data-ui><span class="pg-kick-n">${esc(pref)}</span>
        <span class="pg-kick-i">${org() ? esc(org()) + " · " : ""}${esc(F.planLabel(tier))}</span></p>` +
        head(title, atCap ? "You’ve used all " + access.cap + " watch lists on your plan." : "") +
        (atCap ? `<div class="ws-stack">${button("lists","Open watch lists","list",true)}
          ${F.isCommercialGate("watch_lists_limit") ? button("limit", "Compare plans") : ""}</div>` :
          `<div class="ws-roles">${order.map(id => {
            const [icon, name, hint] = roles[id];
            return `<button class="ws-choice" type="button" data-wl-role="${id}" data-ui>
              ${ui.icon(icon)}<span><b>${name}</b><small>${hint}</small></span>${ui.icon("chev-r")}</button>`;
          }).join("")}</div>`) +
        `${shared.length ? button("lists","View " + org() + " watch lists","list") : ""}<div class="ws-other">${button("explore", "Explore bills, people and committees", "search")}</div>`;
    }

    function goal() {
      const orgRole = d.role === "organization", client = d.role === "lobbyist", office = d.role === "legislator";
      const first = C.mineCount() === 0;
      const who = client ? "Client" : "Organization";
      const objective = roles[d.role][4];
      const examples = goalExamples.slice(0, 4);
      const context = client || (orgRole && !org()) ? `<label class="ws-field"><span data-ui>${who} name <small>Optional list name</small></span>
        <input class="sg-input" autocomplete="off" maxlength="80" data-wl-context placeholder="${client ? "Client or project" : "Organization"}" value="${esc(d.context)}"></label>` : "";
      const hint = client ? "Start a private watch list for one client. Keep their bills and goals together." :
        office ? "A watch list keeps bills together as they move from filing to a vote." :
        "A watch list groups related bills so you can see what changes.";
      const me = office && member();
      const sponsored = me && choices.has(me.id) && goals.match("", {sponsorRef: me.id}).matches.length;
      const subject = orgRole && org() ? org() : first ? "Your first watch list" : "New watch list";
      const shortcut = sponsored ? `<button class="ws-person" data-wl-action="mine" type="button"${tag(me.src)}>
        ${ui.portrait(choices.get(me.id).person,{size:"s",square:true})}<span>My sponsored bills<small>${esc(me.display_name || me.name)} · ${label(sponsored)}</small></span>
        ${ui.icon("chev-r")}</button>` : "";
      return `<p class="pg-kick" data-ui>${esc(subject)}</p>` +
        head(roles[d.role][3], hint) + shortcut + `<form data-wl-form autocomplete="off">
        ${context}
        <label class="ws-field"><span data-ui>${objective}</span>
          <textarea class="sg-textarea" data-wl-goal maxlength="280" rows="2" placeholder="Describe what you want to track">${esc(d.goal)}</textarea></label>
        <div data-wl-people></div><div class="ws-examples">
          ${examples.map((x,i) => `<button type="button" data-wl-example="${i}" data-ui>${esc(x.label.replace(/^\S+ (.)/, (_, c) => c.toUpperCase()).replace(" legislation", ""))}</button>`).join("")}</div>
        <div class="ws-stack">${button("find", "Find bills", "search", true)}
        ${SG.guidedImport.available() ? button("sources","Start with a file or website","sources") : ""}
        ${button("browse","Browse all bills")}</div></form>`;
    }

    function row(item) {
      const s = item.row;
      const picked = d.refs.has(s.ref);
      const related = records.related(s.ref).find(l => choices.get(l.ref)?.person);
      const p = choices.get(related?.ref)?.person;
      return `<article class="ws-bill"${tag(s.titleSrc,s.lineSrc,item.src)}>
        <button type="button" data-wl-bill="${esc(s.ref)}" aria-pressed="${picked}">
          <span class="ws-bill-title"><b>${esc(s.name)}</b>${item.reason ? `<small>${esc(item.reason)}</small>` : ""}</span>
          <span class="ws-official">${esc(s.title)}</span>
          <span class="ws-tick">${ui.icon(picked ? "check" : "plus")}</span></button>
        <div class="ws-by">${p ? ui.portrait(p,{size:"s",square:true}) : ""}<span>${esc(s.line || "")}</span>
          <button type="button" data-wl-proof="${esc(s.ref)}" aria-label="Sources for ${esc(s.name)}" data-ui>Sources</button>
        </div></article>`;
    }
    function matches() {
      const { matches, partial } = match();
      const pick = d.showAll ? records.search("Bills", d.query).filter(s => bill(s.ref)).map(row => ({row, ref:row.ref})) :
        matches.filter(x => bill(x.ref));
      const near = d.showAll || !d.goal ? [] : partial.filter(x => bill(x.ref));
      const selected = d.showAll ? "" : [...d.refs].filter(r => !pick.some(x => x.ref === r) && !near.some(x => x.ref === r))
        .map(ref => row({row:choices.get(ref)})).join("");
      const empty = d.showAll ? "No bills found. Try another search." :
        "Save your goal and check back as bills are filed.";
      return (pick.length ? pick.slice(0, d.limit).map(row).join("") : `<p class="ws-empty" data-ui>${empty}</p>`) +
        (pick.length > d.limit ? button("more", "Show more", "plus") : "") +
        (near.length ? `<h2 data-ui>Possible connections</h2>${near.slice(0,3).map(row).join("")}` : "") +
        (selected ? `<h2 data-ui>Also selected</h2>${selected}` : "");
    }
    function pickBills() {
      const count = match().matches.length;
      const session = SG.db.session?.next;
      const heading = d.showAll || count || d.refs.size ? "Choose bills to track" : "No matching bills yet";
      const total = count === 1 ? "1 match" : count + " matches";
      const summary = `<span${tag(session?.src)}>${esc(session?.name || "Current session")} · ${total}</span>`;
      return head(heading, d.showAll ? "" : d.goal) +
        `<div class="ws-filter">${d.showAll ? `<input data-wl-query class="sg-input" type="search" autocomplete="off" placeholder="Bill number, issue or sponsor" aria-label="Search bills" value="${esc(d.query)}">` : ""}
          ${d.showAll ? d.goal ? button("matches", "Matches") : "" : summary + button("browse","Browse all bills")}</div>
          <div data-wl-results>${matches()}</div>
          <div class="ws-foot" data-wl-next>${nextButton()}</div>`;
    }
    function nextButton() {
      const n = d.refs.size;
      if (n) return button("review", "Review " + label(n), "", true) +
        (!d.showAll && match().matches.length === 1 ? button("browse", "Add more bills") : "");
      const hits = d.showAll ? [] : match().matches;
      const add = hits.length === 1 ? button("add", "Add " + hits[0].row.name, "plus", true) : "";
      return add + button("review", d.goal ? hits.length ? "Continue without bills" : "Review goal" : "Choose a bill to continue", "", !hits.length && !!d.goal);
    }

    function review() {
      const team = canTeam();
      const n = d.refs.size;
      return head("Review your watch list", "") +
        `<label class="ws-field"><span data-ui>List name</span>
          <input data-wl-name class="sg-input" autocomplete="off" required maxlength="80" value="${esc(d.name)}"></label>
        ${d.goal ? `<div class="ws-summary" data-ui><small>Goal</small>${esc(d.goal)}</div>` : ""}
        <div class="ws-summary" data-ui><small>${n ? label(n) : "No bills yet"}</small>
          ${[...d.refs].map(ref => {
            const s = choices.get(ref);
            return `<div class="ws-item"${tag(s.titleSrc)}><b>${esc(s.name)}</b><span>${esc(s.title)}</span>
              <button type="button" aria-label="Remove ${esc(s.name)}" data-wl-remove="${esc(ref)}">${ui.icon("x")}</button></div>`;
          }).join("")}
        </div>
        ${team ? `<label class="ws-check" data-ui><input type="checkbox" data-wl-team ${d.team ? "checked" : ""}>
          <span>Share with ${esc(team)}<small>Everyone can see the list name, goal and bills. Teammates may be notified when you add bills.</small></span></label>` :
          `<p class="ws-private" data-ui>${ui.icon("lock")}Only you can see this list</p>`}
        ${SG.can("alerts") ? `<label class="ws-check" data-ui><input type="checkbox" data-wl-alerts ${d.alerts ? "checked" : ""}>
          <span>${d.team ? "Enable team alerts" : "Alert me"}<small>Amendments, floor votes and final outcomes</small></span></label>` : ""}
        <div class="ws-foot">${button("save", d.pending ? "Saving…" : d.team ? "Create shared watch list" : "Create watch list", "", true)}</div>`;
    }

    function ready() {
      const { synced, reused, missing } = d.saved;
      if (d.saved.changed) {
        const list = C.list(d.saved.id);
        const {accountBills:saved, accountAlerts} = SG.sync.listStatus(d.saved.id);
        const summary = saved ? (saved.length ? label(saved.length) : "No current bills") +
          " on your account · " + C.describeAlerts(accountAlerts) :
          list ? (list.keys.length ? label(list.keys.length) : "No current bills") +
          " · " + (list.scope === "team" ? "Shared" : "Private") + " · " + C.alertText(list.id) : "";
        return head("Your watch list changed", summary) + `<div class="ws-stack">
          ${button("open", "Review watch list", "list", true)}</div>`;
      }
      if (!synced) {
        const names = (missing || []).filter(k => bill("bill:" + k)).map(k => k.split(":")[1]);
        const copy = names.length ? "Your list is saved on this device. Tracking is unconfirmed for " + names.join(", ") + "." :
          "Your list is saved on this device. Account sync is pending.";
        return head("Watch list pending", copy) + `<div class="ws-stack">
          ${button("retry", d.pending ? "Checking…" : "Retry sync", "again", true)}
          ${button("open", "Open local list", "list")}</div>`;
      }
      const primary = button("open", "Open watch list", "list", true);
      const first = [...d.refs].find(bill);
      const next = d.role === "legislator" && first && SG.can("whip") ?
        button("count", "Count votes on " + choices.get(first)?.name) : "";
      const invite = account.org && SG.workspace.me()?.org?.id === account.org && SG.workspace.canAdmin() && SG.can("team");
      const work = d.role !== "solo" && (invite ? button("invite", "Invite teammates", "team") :
        !account.org && F.isCommercialGate("team") ? `<details class="ws-offer" data-ui>
          <summary>Working with others?</summary><p>With a team plan you can share watch lists and review bills together. This list stays private.</p>
          ${button("plans","See team plans")}</details>` : "");
      const caption = reused ? "Your existing alert settings haven’t changed." :
        d.refs.size ? label(d.refs.size) + (d.team ? " shared with " + d.team : " · Private") :
        "Your goal is saved. Add bills as they’re filed.";
      return head(reused ? "You already have this list" : "Your watch list is ready", caption) +
        `<div class="ws-stack">${primary}${next}${work || ""}</div>`;
    }

    function complete() {
      if (route.query.welcome) try {
        localStorage.setItem("sg1:setup_done:" + account.id, "1");
      } catch { /* Storage unavailable. */ }
    }
    function finish(dest) {
      if (!trusted() || disposed || d.pending) return;
      complete();
      draft = null;
      location.replace(dest);
    }
    function viewPlans(feature, back) {
      F.rememberReturn(back);
      finish(F.upgradeHref(feature) + "&src=watch_start");
    }
    async function save() {
      if (d.pending || d.saved || !d.name.trim() || (!d.goal && !d.refs.size)) return;
      if (d.team && canTeam() !== d.team) return SG.render();
      d.pending = true;
      d.error = "";
      paint();
      let result;
      try {
        result = await SG.firstList.create({ userId:account.id, orgId:account.org || null, scope:d.team ? "team" : "private",
          refs:[...d.refs], goal:d.goal, name:d.name.trim(), alerts:d.alerts });
      } catch { /* The draft remains available for retry. */ }
      d.pending = false;
      if (!trusted()) return;
      if (result?.ok) {
        d.saved = result;
        d.step = "ready";
        complete();
        if (route.query.welcome && !seat().stored && !SG.member?.()) {
          L.setIntent(d.role === "legislator" && !account.org ? "pro" : L.intentOf(d.role));
          L.apply({ seat: d.role });
        }
      } else d.error = result?.message || "Unable to create this list. Check your connection and try again.";
      if (disposed) SG.render();
      else paint(true);
    }

    async function retry() {
      if (!d.saved || d.saved.synced || d.pending) return;
      d.pending = true;
      paint();
      try { await SG.sync.retryList(d.saved.id); } finally { d.pending = false; }
      if (!trusted()) return;
      const status = SG.sync.listStatus(d.saved.id);
      if (!C.isMine(d.saved.id)) {
        d.saved = null;
        d.step = "review";
        d.team = false;
        d.alerts = false;
        d.error = "This list was removed or refused. Review your choices before saving again.";
      } else {
        const changed = status.conflict || d.saved.review !== SG.sync.review(d.saved.id);
        Object.assign(d.saved, { changed, synced:!changed && status.synced, missing:status.missing });
      }
      if (disposed) SG.render();
      else paint(true);
    }

    function suggestions() {
      const host = find("[data-wl-people]");
      if (!host) return;
      const q = d.goal.trim();
      const people = SG.can("people") && q.length > 1 && !d.sponsor ? records.search("People", q).slice(0, 3) : [];
      host.innerHTML = people.map(p => `<button type="button" class="ws-person" data-wl-person="${esc(p.ref)}"${tag(p.titleSrc)}>
        ${ui.portrait(p.person,{size:"s",square:true})}<span>${esc(p.name)}<small>${esc(p.title)}</small></span>${ui.icon("chev-r")}</button>`).join("");
    }

    function updateButtons() {
      if (getAction("find")) {
        getAction("find").disabled = !d.goal.trim();
        root.querySelectorAll("[data-wl-example]").forEach(el =>
          el.setAttribute("aria-pressed", String(goalExamples[el.dataset.wlExample].query === d.goal)));
      }
      if (getAction("review")) getAction("review").disabled = !d.refs.size && !d.goal.trim();
      if (getAction("save")) getAction("save").disabled = d.pending || !d.name.trim() || (!d.refs.size && !d.goal.trim());
      const cover = find("[data-wl-cover]");
      if (cover && !d.saved) cover.textContent = coverName();
    }
    function paint(advance = false, focus) {
      cleanupSource?.();
      cleanupSource = null;
      if (d.step === "sources" && !SG.guidedImport.available()) d.step = "goal";
      const content = { role, goal, bills:pickBills, review, ready, sources:() => '<div class="fv fv-import"></div>' }[d.step]();
      root.innerHTML = `<div class="ws" data-flow-foot data-step="${d.step}">${top()}
        <div class="ws-body">${d.step === "sources" ? "" : folder()}
          <section class="ws-main" aria-busy="${!!d.pending}">${content}
            ${d.error ? `<p data-ui role="alert" class="ws-error">${esc(d.error)}</p>` : ""}
          </section>
        </div><div class="ws-live" role="status" data-ui></div></div>`;
      if (d.pending) find(".ws").inert = true;
      if (advance) find(".ws").classList.add("ws-enter");
      if (d.step === "sources") {
        cleanupSource = SG.guidedImport.mount(find(".fv-import"), {
          choices, backButton:getAction("back"), onBack:() => go("goal"), onDone:({ route }) => finish(route),
        });
      }
      suggestions();
      updateButtons();
      if (advance && scroller) scroller.scrollTop = 0;
      if (focus) find(focus)?.focus({ preventScroll:true });
      else if (advance) find("h1")?.focus({ preventScroll:true });
    }
    function go(step) {
      // A return to editing invalidates consent to share this version.
      if (d.step === "review" && d.team) { d.team = false; d.alerts = false; }
      d.error = "";
      d.step = step;
      if (step === "explore") SG.render();
      else paint(true);
    }
    function selectBills(all) {
      d.goal = d.goal.trim();
      if (!d.renamed) d.name = defaultName();
      d.limit = 6;
      d.returnToMatches = all && d.step === "bills" && !d.showAll;
      d.showAll = all;
      d.query = "";
      go("bills");
    }
    function pickPerson(ref) {
      if (!choices.get(ref)?.person) return;
      d.sponsor = ref;
      d.goal = "Bills sponsored by " + choices.get(ref).name;
      selectBills(false);
    }


    function selectBill(btn, ref) {
      if (!bill(ref)) return SG.render();
      const added = !d.refs.delete(ref);
      if (added) d.refs.add(ref);
      btn.setAttribute("aria-pressed", String(added));
      btn.querySelector(".ws-tick").innerHTML = ui.icon(added ? "check" : "plus");
      find("[data-wl-next]").innerHTML = nextButton();
      find(".ws-scene").outerHTML = folder();
      find(".ws-live").textContent = choices.get(ref).name + (added ? " added. " : " removed. ") + label(d.refs.size) + " selected.";
      updateButtons();
      if (!added || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const src = btn.getBoundingClientRect(), dest = find(".ws-paper:last-child").getBoundingClientRect();
      if (dest.bottom <= 0 || !dest.width) return;
      const slip = document.createElement("span");
      slip.className = "ws-flight";
      slip.setAttribute("aria-hidden", "true");
      slip.textContent = choices.get(ref).name;
      slip.style.left = src.left + src.width / 2 + "px";
      slip.style.top = src.top + src.height / 2 + "px";
      slip.style.setProperty("--ws-x", dest.left + dest.width / 2 - src.left - src.width / 2 + "px");
      slip.style.setProperty("--ws-y", dest.top - src.top - src.height / 2 + "px");
      slip.onanimationend = () => slip.remove();
      find(".ws").append(slip);
    }
    function onClick(e) {
      const btn = e.target.closest("button,a[data-wl-action]");
      if (!btn || disposed || d.pending || !trusted()) return;
      const { wlRole:r, wlAction:a, wlExample:i, wlBill:ref, wlProof:proof, wlRemove:remove, wlPerson:p } = btn.dataset;
      if (a) e.preventDefault();
      if (r) {
        if (r !== d.role) Object.assign(d, initial(), {role:r});
        go("goal");
      } else if (i != null) {
        d.goal = goalExamples[i].query;
        d.sponsor = "";
        const field = find("[data-wl-goal]");
        field.value = d.goal;
        if (matchMedia("(pointer:fine)").matches) field.focus({ preventScroll:true });
        suggestions();
        updateButtons();
      } else if (ref) selectBill(btn, ref);
      else if (remove) {
        d.refs.delete(remove);
        if (!d.refs.size && !d.goal) go("bills");
        else paint(false, "[data-wl-remove], [data-wl-action=save]");
      } else if (proof) ui.sources(btn.closest("[data-src]").dataset.src.split(" "), {from:btn});
      else if (p) pickPerson(p);
      else if (a === "skip") finish("#/today");
      else if (a === "lists") finish("#/lists");
      else if (a === "limit") viewPlans("watch_lists_limit", "#/lists");
      else if (a === "explore") { d.from = d.step; go("explore"); }
      else if (a === "sources") go("sources");
      else if (a === "mine" && member()) pickPerson(member().id);
      else if (a === "find" || a === "matches") selectBills(false);
      else if (a === "browse") selectBills(true);
      else if (a === "more") {
        d.limit += 6;
        find("[data-wl-results]").innerHTML = matches();
        find("[data-wl-results]").querySelectorAll("[data-wl-bill]")[d.limit - 6]?.focus();
      } else if (a === "back" && d.step !== "sources") {
        if (d.step === "bills" && d.showAll && d.returnToMatches) selectBills(false);
        else go(steps[steps.indexOf(d.step) - 1]);
      } else if (a === "add") {
        const first = find("[data-wl-bill]");
        if (first) selectBill(first, first.dataset.wlBill);
        getAction("review")?.focus({ preventScroll:true });
      } else if (a === "review") go("review");
      else if (a === "save") save();
      else if (a === "retry") retry();
      else if (a === "open") finish(d.saved.route);
      else if (a === "count") finish("#/count/" + encodeURIComponent(C.key([...d.refs][0])));
      else if (a === "invite") finish("#/team");
      else if (a === "plans") viewPlans("team", d.saved.route);
    }
    function onInput({ target:t }) {
      if (disposed || d.pending || !trusted()) return;
      if (t.hasAttribute("data-wl-goal")) {
        d.goal = t.value;
        d.sponsor = "";
        suggestions();
      } else if (t.hasAttribute("data-wl-context")) d.context = t.value;
      else if (t.hasAttribute("data-wl-query")) {
        d.query = t.value;
        d.limit = 6;
        find("[data-wl-results]").innerHTML = matches();
      } else if (t.hasAttribute("data-wl-name")) {
        d.name = t.value;
        d.renamed = !!t.value.trim();
      } else if (t.hasAttribute("data-wl-alerts")) d.alerts = t.checked;
      else if (t.hasAttribute("data-wl-team")) {
        d.team = t.checked && canTeam();
        d.alerts = false;
        paint(false, "[data-wl-team]");
      }
      updateButtons();
    }
    function onSubmit(e) {
      if (!e.target.hasAttribute("data-wl-form")) return;
      e.preventDefault();
      getAction("find")?.click();
    }
    root.addEventListener("click", onClick);
    root.addEventListener("input", onInput);
    root.addEventListener("submit", onSubmit);
    const offLists = SG.on("college", e => {
      if (e?.what === "lists" && trusted() && d.step === "role") SG.render();
    });
    const offWorkspace = SG.on("workspace", e => {
      if (e?.what === "me" && trusted() && !d.pending && ["role","review","ready"].includes(d.step)) SG.render();
    });
    const unmember = SG.on("member", () => {
      if (!disposed && trusted() && (d.step === "role" || d.step === "goal" && d.role === "legislator")) SG.render();
    });
    paint();
    if (d.focus) {
      const node = find(d.focus.selector);
      node?.focus({ preventScroll:true });
      if (d.focus.start != null) node?.setSelectionRange(d.focus.start,d.focus.end);
      d.focus = null;
    }
    return { title:"Your watch list", tab:"onboarding", cleanup() {
      disposed = true;
      unmember();
      offLists();
      offWorkspace();
      cleanupSource?.();
      root.removeEventListener("click", onClick);
      root.removeEventListener("input", onInput);
      root.removeEventListener("submit", onSubmit);
      if (key() !== d.key) { if (draft === d) draft = null; return; }
      const node = document.activeElement;
      const attr = root.contains(node) && node.getAttributeNames().find(a => a.startsWith("data-wl-"));
      if (attr) d.focus = {selector:`[${attr}="${CSS.escape(node.getAttribute(attr))}"]`,
        start:node.selectionStart, end:node.selectionEnd};
    }};
  }
  SG.watchStart = { render };
})();
