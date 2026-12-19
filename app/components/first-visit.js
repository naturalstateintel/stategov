/* First sign-in is a short path to one real record. Nothing in the picker,
   including a suggested connection, writes to the reader's account. */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui, esc = SG.esc;
  const paths = {
    Bills: ["doc", "Track a bill", "Search by number, issue or sponsor", "Find a bill", "Bill number, issue or sponsor"],
    People: ["person", "Follow a legislator", "Look up a name or district", "Find a legislator", "Name or district"],
    Committees: ["calendar", "Watch a committee", "See members and meetings", "Find a committee", "Committee name or chamber"],
    Sources: ["sources", "Build a watch list", "Start with a file or website"],
  };
  const pageSize = 8;
  const scope = () => JSON.stringify([SG.account?.id, SG.account?.org, location.hash]);
  const proof = (...refs) => {
    const ids = ui.ids(...refs);
    return ids.length ? `data-src="${esc(ids.join(" "))}"` : "data-ui";
  };
  const heading = text => `<h1 class="pg-title" tabindex="-1" data-ui>${esc(text)}</h1>`;
  const action = (id, label, icon = "", primary = false) =>
    ui.button(label, { kind: primary ? "primary" : "quiet", size: primary ? "lg" : "s",
      icon, attrs: `data-fv-go="${id}"` });
  let draft;

  function render(route, root, options = {}) {
    SG.shell.chrome("none");
    const L = SG.lane.onboarding, choices = L.choices();
    const records = SG.startRecords.build(choices);
    const groups = ["Bills", "People", "Committees"].filter(g => SG.can(g.toLowerCase()));
    if (SG.guidedImport.available()) groups.push("Sources");
    if (draft?.key !== scope() || SG._current !== location.hash) {
      draft = { key: scope(), group: "", query: "", topic: "", limit: pageSize, selected: "", extras: new Set() };
    }
    const d = draft;
    let following = L.followedRefs(), closed = false, unmount;
    if (!groups.includes(d.group)) d.group = "";
    if (!d.group || !choices.has(d.selected)) d.selected = "";
    if (!d.selected) d.extras.clear();
    if (d.topic && !records.topics.some(t => t.id === d.topic)) d.topic = "";
    root.innerHTML = '<div class="fv" data-flow-foot></div>';
    const el = root.firstChild, find = selector => el.querySelector(selector);
    const safe = () => !closed && d.key === scope() && !SG.auth?.stale();
    const scroller = el.closest(".sg-col");

    function finish(dest, refs = []) {
      if (!safe()) return;
      const current = refs.length && L.choices();
      if (refs.some(ref => !current.has(ref))) return SG.render();
      closed = true;
      for (const ref of refs) L.followOne(current.get(ref), true);
      if (route.query.welcome && !L.current().stored && !SG.member?.()) {
        const stream = route.query?.stream;
        L.setIntent(["solo", "pro", "enterprise"].includes(stream) ? stream : L.intentOf("solo"));
        L.apply({ seat: "solo" });
      }
      if (route.query.welcome) try { localStorage.setItem("sg1:setup_done:" + SG.account.id, "1"); } catch { /* storage restricted */ }
      draft = null;
      location.replace(dest);
    }

    function header() {
      const brand = `<a class="fv-brand" href="#/today" aria-label="StateGov, Today" data-fv-go="skip" data-ui>${ui.mark(32)}StateGov</a>`;
      const showBack = !!d.group || !!options.onBack;
      return `<header class="fv-header">${showBack ? action("back", "Back", "back") : ""}${brand}
        ${action("skip", "Skip setup")}</header>`;
    }

    function start() {
      const options = groups.map(group => {
        const [icon, title, hint] = paths[group];
        return `<button type="button" class="fv-option" data-fv-group="${group}" data-ui>
          <span class="fv-symbol">${ui.icon(icon)}</span><span><b>${title}</b><small>${hint}</small></span>${ui.icon("chev-r")}
        </button>`;
      }).join("");
      const session = SG.db.session?.next;
      const context = `<p class="pg-kick"><span class="pg-kick-n" data-src="derived:clock-calibration">${esc(SG.time.date(SG.clock.now()))}</span>
        ${session?.name ? `<span class="pg-kick-i" ${proof(session.src)}>${esc(session.name)}</span>` : ""}</p>`;
      const name = SG.account.name?.trim().split(/\s+/)[0];
      const greeting = name && !name.includes("@") && name.length <= 30 ? "Welcome, " + name : "Welcome to StateGov";
      const now = highlights();
      el.innerHTML = header() + `<section class="fv-start"><div>${context}${heading(greeting)}
        ${options ? `<div class="fv-options">${options}</div>` : action("skip", "Open Today", "", true)}</div>
        ${now ? `<aside aria-label="At the Capitol">${now}</aside>` : ""}</section>`;
    }

    // A shortcut to the public calendar or a filing never subscribes the reader.
    function highlights() {
      const next = groups.includes("Committees") && SG.can("hearings") && SG.lane.today?.nextMeeting?.();
      const committee = next?.committees?.map(c => choices.get(c.id)).find(c => c?.group === "Committees");
      const when = next?.scheduled?.at;
      const meeting = committee && when && ui.ids(next.scheduled.src).length ?
        `<section class="td"><h2 class="td-up-k" data-ui>Next meeting</h2>
          <button class="td-up-i" data-fv-record="${esc(committee.ref)}" type="button" ${proof(next.scheduled.src, committee.titleSrc)}>
            <span class="td-up-when"><span class="td-up-d">${esc(SG.time.date(when))}</span>
              <span class="td-up-t">${esc(SG.time.clock(when))}</span></span>
            <span class="td-up-n">${esc(committee.name)}</span>${ui.icon("chev-r", "td-up-c")}
          </button></section>` : "";
      const live = SG.liveSession();
      const recent = records.search("Bills", "").filter(s => s.catalog?.session === live && s.catalog?.filed)
        .sort((a, b) => b.catalog.filed.localeCompare(a.catalog.filed) ||
          b.name.localeCompare(a.name, "en", { numeric: true })).slice(0, 2);
      const filings = recent.length ? `<section class="td"><h2 class="td-up-k" data-ui>Latest filings</h2>
        ${recent.map(result).join("")}</section>` : "";
      return meeting + filings;
    }

    function description(s, meeting) {
      if (s.person) return s.person.district_label;
      if (s.group === "Committees") {
        if (meeting) return SG.time.date(meeting.scheduled.at) + " · " + SG.time.clock(meeting.scheduled.at);
        return SG.db.committee(s.ref)?.chamber_name;
      }
      return s.title;
    }
    function symbol(s) {
      if (s.person) return ui.portrait(s.person, { size: "m", square: true });
      return s.group === "Bills" ? "" : `<span class="fv-symbol" data-ui>${ui.icon("calendar")}</span>`;
    }
    function result(s) {
      const meeting = records.nextMeeting(s.ref);
      const line = description(s, meeting);
      const session = s.group === "Bills" && s.ref.split(":")[1] !== SG.liveSession() ? s.ref.split(":")[1] : "";
      return `<button type="button" class="fv-row" data-fv-record="${esc(s.ref)}">${symbol(s)}
        <span ${proof(s.titleSrc, meeting?.scheduled.src)}><b>${esc(s.name)}${session ? " · " + esc(session) : ""}</b>
        ${line ? `<small>${esc(line)}</small>` : ""}
        ${s.group === "Bills" && s.line ? `<small class="fv-meta" ${proof(s.lineSrc)}>${esc(s.line)}</small>` : ""}</span>
        ${following.has(s.ref) ? '<span class="fv-saved" data-ui>Following</span>' : ""}${ui.icon("chev-r")}</button>`;
    }

    function results() {
      const matches = records.search(d.group, d.query, d.topic);
      const count = matches.length, text = count === 1 ? "1 result" : count + " results";
      find("[data-fv-status]").textContent = text;
      for (const chip of el.querySelectorAll("[data-fv-topic]")) {
        chip.setAttribute("aria-pressed", String(d.topic === chip.dataset.fvTopic));
      }
      const empty = d.query || d.topic ? `<p data-ui>No matches. Try another search.</p>${action("clear", "Clear filters")}` :
        `<p data-ui>No records available.</p>${action("back", "Choose another starting point")}`;
      find("[data-fv-results]").innerHTML = matches.slice(0, d.limit).map(result).join("") ||
        `<div class="fv-empty">${empty}</div>`;
      if (count > d.limit) find("[data-fv-results]").insertAdjacentHTML("beforeend", action("more", "Show more", "plus"));
    }

    function search() {
      const [, , , title, hint] = paths[d.group];
      const topics = d.group === "Bills" ? records.topics : [];
      const chips = topics.map(t => `<button data-fv-topic="${esc(t.id)}" type="button" data-ui>${esc(t.label)}</button>`).join("");
      const canImport = d.group === "Bills" && SG.can("watch_lists") && SG.canWrite() && ui.openBillImport;
      el.innerHTML = header() + `<section class="fv-find">${heading(title)}
        <label class="fv-search">${ui.icon("search")}<input data-fv-search type="search" autocomplete="off"
          aria-label="${hint}" placeholder="${hint}" value="${esc(d.query)}"></label>
        ${chips ? `<div class="fv-topics" role="group" aria-label="Filter by issue">${chips}</div>` : ""}
        <div class="fv-tools"><span role="status" data-fv-status data-ui></span>${canImport ? action("import", "Import a bill list") : ""}</div>
        <div data-fv-results></div></section>`;
      find("input").oninput = e => { d.query = e.target.value; d.limit = pageSize; results(); };
      results();
    }

    const routeFor = s => s.catalog ? SG.lane.bills.route(s.catalog) :
      s.person?.route || (s.group === "Bills" ? SG.db.bill(s.ref)?.route : SG.db.committee(s.ref)?.route) || "#/today";

    function relatedRow(link) {
      const s = choices.get(link.ref), saved = following.has(s.ref);
      const detail = s.group === "Bills" ? s.title : s.person?.district_label;
      const reason = link.reason.split(" · ")[0];
      return `<label class="fv-related">${symbol(s)}
        <span ${proof(link.src, s.titleSrc)}><b>${esc(s.name)}</b>
          ${detail ? `<small>${esc(detail)}</small>` : ""}<small class="fv-reason">${esc(reason)}</small></span>
        ${saved ? '<span class="fv-saved" data-ui>Following</span>' :
          `<input type="checkbox" data-fv-extra="${esc(s.ref)}" ${d.extras.has(s.ref) ? "checked" : ""}>`}</label>`;
    }

    const additions = () => [d.selected, ...d.extras].filter(ref => !following.has(ref));
    function footer() {
      const n = additions().length;
      const s = choices.get(d.selected);
      const object = s.group === "Bills" ? s.name : s.person ? "legislator" : "committee";
      const text = !n ? "Open " + object : n === 1 && !following.has(s.ref)
        ? (s.group === "Bills" ? "Track and open " : "Follow and open ") + object
        : "Save " + (n === 2 ? "both" : n) + " and open " + object;
      find(".fv-buttons").innerHTML = action("save", text, "", true) +
        (n ? action("open", "Open without saving") : "");
    }

    function brief() {
      const s = choices.get(d.selected);
      const links = records.related(s.ref);
      for (const ref of d.extras) {
        if (following.has(ref) || !links.some(link => link.ref === ref)) d.extras.delete(ref);
      }
      const type = s.group === "Bills" ? "Bill" : s.person ? "Legislator" : "Committee";
      const meeting = records.nextMeeting(s.ref);
      const detail = description(s, meeting);
      const bill = s.group === "Bills", B = SG.lane.bills;
      const kind = s.catalog ? B.chamber(s.catalog) + " " + B.kind(s.catalog).toLowerCase() : type;
      const session = s.catalog ? B.sessionWords(B.session(s.catalog.session), s.catalog.session) : "";
      const subject = bill && detail ? detail : s.name;
      const sponsor = bill && choices.get(links.find(l => choices.get(l.ref)?.person)?.ref);
      const shown = links.slice(0, d.more ? links.length : 2);
      const source = ui.ids(s.titleSrc, s.lineSrc && !s.person && s.group === "Bills" ? s.lineSrc : [], meeting?.scheduled.src, shown.map(l => l.src));
      el.innerHTML = header() + `<section class="fv-brief">
        <div class="fv-paper" ${proof(source)}>
          <p class="pg-kick"><span class="pg-kick-n">${bill ? esc(s.name) : "Arkansas"}</span><span class="pg-kick-i">${esc(kind)}</span>
            ${session ? `<span class="pg-kick-i">${esc(session)}</span>` : ""}</p>
          ${s.person ? ui.portrait(s.person, { size: "l", square: true }) : ""}
          <h1 class="${bill ? "display fv-bill-title" : "pg-title"}" tabindex="-1">${esc(subject)}</h1>
          ${!bill && detail ? `<p class="fv-detail">${meeting ? "Next meeting · " : ""}${esc(detail)}</p>` : ""}
          ${bill && s.line ? `<div class="fv-by">${sponsor ? ui.portrait(sponsor.person, { size: "s", square: true }) : ""}
            <span>${esc(s.line)}</span></div>` : ""}
          ${following.has(s.ref) ? '<b class="fv-saved" data-ui>Following</b>' : ""}
          ${source.length ? action("sources", "View sources", "sources") : ""}
        </div>
        ${links.length ? `<fieldset><legend data-ui>Also follow</legend><span class="fv-optional" data-ui>Optional</span>
          ${shown.map(relatedRow).join("")}${shown.length < links.length ? action("expand", "Show all " + links.length, "plus") : ""}
        </fieldset>` : ""}
        <div class="fv-buttons" aria-live="polite"></div></section>`;
      find('[data-fv-go="sources"]')?.addEventListener("click", e => ui.sources(source, { from: e.currentTarget }));
      footer();
    }

    function paint(focus) {
      unmount?.();
      unmount = null;
      el.dataset.step = !d.group ? "start" : d.group === "Sources" ? "sources" : d.selected ? "brief" : "search";
      if (!d.group) start();
      else if (d.group === "Sources") {
        el.innerHTML = header() + '<section class="fv-import"></section>';
        unmount = SG.guidedImport.mount(find(".fv-import"), {
          choices, backButton: find('[data-fv-go="back"]'), onBack: () => back(), onDone: ({ route }) => finish(route),
        });
      } else if (d.selected) brief();
      else search();
      if (focus) {
        if (scroller) scroller.scrollTop = 0;
        (find(focus) || find("h1"))?.focus();
      }
    }
    function back() {
      const ref = d.selected, group = d.group;
      if (!group && options.onBack) return options.onBack();
      d.selected = "";
      d.extras.clear();
      if (!ref || d.quick) d.group = "";
      d.quick = false;
      paint(ref ? `[data-fv-record="${CSS.escape(ref)}"]` : `[data-fv-group="${group}"]`);
    }
    el.onclick = e => {
      const btn = e.target.closest("[data-fv-go],[data-fv-group],[data-fv-record],[data-fv-topic]");
      if (!btn || !safe()) return;
      e.preventDefault();
      const { fvGroup: group, fvRecord: ref, fvTopic: topic, fvGo: go } = btn.dataset;
      if (group) {
        if (group === "Sources" && !SG.guidedImport.available()) return SG.render();
        Object.assign(d, { group, query: "", topic: "", limit: pageSize });
        paint(group !== "Sources" && matchMedia("(pointer:fine)").matches ? "input" : "h1");
      } else if (ref) {
        d.quick = !d.group;
        d.group = choices.get(ref).group;
        d.selected = ref;
        d.more = false;
        paint("h1");
      } else if (topic) {
        d.topic = d.topic === topic ? "" : topic;
        d.limit = pageSize;
        results();
      } else if (go === "back" && d.group !== "Sources") back();
      else if (go === "skip") finish("#/today");
      else if (go === "clear") {
        d.query = d.topic = find("input").value = "";
        d.limit = pageSize;
        results();
        find("input").focus();
      } else if (go === "more") {
        const old = d.limit;
        d.limit += pageSize;
        results();
        el.querySelectorAll("[data-fv-record]")[old]?.focus();
      } else if (go === "expand") {
        d.more = true;
        brief();
        find(".fv-related:nth-of-type(n+3) input")?.focus();
      } else if (go === "import") ui.openBillImport(btn);
      else if (go === "save" || go === "open") {
        finish(routeFor(choices.get(d.selected)), go === "save" ? additions() : []);
      }
    };
    el.onchange = e => {
      const ref = e.target.dataset.fvExtra;
      if (!ref) return;
      if (e.target.checked) d.extras.add(ref);
      else d.extras.delete(ref);
      footer();
    };
    function remember() {
      const node = document.activeElement;
      if (!node || !el.contains(node)) return;
      const attr = node.getAttributeNames().find(name => name.startsWith("data-fv-"));
      if (attr) return { selector: `[${attr}="${CSS.escape(node.getAttribute(attr))}"]`,
        start: node.selectionStart, end: node.selectionEnd };
    }
    function restore(focus) {
      if (!focus) return;
      const node = find(focus.selector);
      node?.focus({ preventScroll: true });
      if (focus.start != null) node?.setSelectionRange(focus.start, focus.end);
    }
    paint();
    restore(d.focus);
    const off = SG.on("follows", () => {
      if (!safe() || unmount) return;
      following = L.followedRefs();
      const focus = remember();
      if (!d.group) start();
      else if (d.selected) brief();
      else results();
      restore(focus);
    });
    return { title: "Welcome", tab: "onboarding", cleanup() {
      closed = true;
      off();
      unmount?.();
      if (scope() === d.key) d.focus = remember();
      else draft = null;
    } };
  }
  SG.firstVisit = { render };
})();
