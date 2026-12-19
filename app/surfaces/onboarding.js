/* First sign-in and Settings > Run setup again share one optional decision.
   Role links still set a starting role. Only a confirmed change writes a follow. */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui, esc = SG.esc;
  const PAGE = 8;
  const fold = (v) => String(v || "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "");
  const source = (...refs) => {
    const ids = ui.ids(...refs);
    return ids.length ? ` data-src="${esc(ids.join(" "))}"` : " data-ui";
  };
  let draft;

  SG.surface("onboarding", {
    routes: ["/onboarding"],
    render(route, root) {
      const L = SG.lane.onboarding, q = route.query || {};
      const welcome = q.welcome === "free";
      const manage = q.from === "following";
      if ((welcome || q.welcome === "workspace" || q.guided === "1") && !manage && !q.seat && !q.step && SG.account?.id) {
        return SG.watchStart.render(route, root);
      }
      const role = L.seatOf(q.seat) || (welcome && !L.current().stored ? L.seatOf("solo") : L.current());
      const can = (key) => !SG.can || SG.can(key);
      const choices = L.choices();
      const groups = ["Bills", "Committees", "People"].filter(g => can(g.toLowerCase()));
      if (manage) groups.unshift("Following");
      SG.shell.chrome("none");

      // Feature hydration can redraw this route. Preserve only this account's
      // draft on this exact URL, dropping records it can no longer access.
      const key = JSON.stringify([SG.account?.id, SG.account?.org, location.hash]);
      if (draft?.key !== key || SG._current !== location.hash) {
        draft = { key, seat: role.id, group: groups[0], query: "", limit: PAGE, changes: new Map(), expanded: new Set() };
      }
      const d = draft;
      let following = L.followedRefs();
      if (manage && d.group === "Following" && !following.size) d.group = groups[1] || groups[0];
      const reconcile = () => {
        for (const [ref, on] of d.changes) {
          const s = choices.get(ref);
          if (!s || SG.isHiddenBill(ref) || following.has(ref) === on) d.changes.delete(ref);
        }
      };
      reconcile();
      if (!groups.includes(d.group)) d.group = groups[0];
      const free = welcome || SG.features?.tier() === "free";
      const action = (text, name, opts = {}) => ui.button(text, { kind: "quiet", ...opts, attrs: `data-ob-go="${name}"` });
      const brand = `<span class="ob-tb-brand">${ui.mark(30)}<b data-ui>StateGov</b></span>`;
      const sign = !SG.account && SG.auth?.available() ? action("Sign in", "signin") : "";
      const top = `<header class="ob-tb"><a href="#/today" data-ob-go="home" aria-label="StateGov, Today">${brand}</a>` +
        (free ? '<span class="ob-tier" data-ob-plan="free" data-ui>Free plan</span>' : "") +
        `<div class="ob-tb-sp">${sign}${action(manage ? "Cancel" : "Skip", "skip")}</div></header>`;
      const roles = ui.select(L.SEATS.map(s => ({ value: s.id, label: s.label })), d.seat,
        { label: "Role", ghost: true, cls: "sg-select--fit", attrs: "data-ob-role" });
      const title = manage ? "Edit follows" : "What do you want to follow?";
      const search = `<label class="ob-search">${ui.icon("search")}<input type="search" aria-label="Search bills, committees and people" ` +
        `placeholder="Bill number, topic or name" value="${esc(d.query)}" autocomplete="off" data-ob-search></label>`;
      root.innerHTML = `<div class="ob-pg">${top}<div class="ob-main">` +
        `<div class="ob-find-records"><h1 class="display ob-title" data-ui>${title}</h1>` +
        (manage ? "" : `<div class="ob-role"><span data-ui>Role</span>${roles}</div>`) +
        search + `<div class="ob-tabs" role="group" aria-label="Browse by type" data-ob-groups></div>` +
        `<div data-ob-results></div><p class="vh" role="status" data-ob-status data-ui></p></div>` +
        `<aside class="ob-rail" aria-label="Your choices" data-ob-rail data-flow-foot></aside></div></div>`;

      const el = root.querySelector(".ob-pg");
      const find = selector => el.querySelector(selector);
      const input = find("[data-ob-search]");
      const results = find("[data-ob-results]");
      const rail = find("[data-ob-rail]");
      const selected = s => d.changes.get(s.ref) ?? following.has(s.ref);
      const count = () => d.changes.size;
      const countText = () => [...d.changes.values()].every(Boolean)
        ? count() + " selected" : (count() === 1 ? "1 change" : count() + " changes");
      const status = text => { find("[data-ob-status]").textContent = text; };
      const row = s => {
        const on = selected(s), isBill = s.group === "Bills";
        const name = isBill ? s.title || s.name : s.name;
        const lead = isBill ? `<b class="ob-number"${source(s.titleSrc)}>${esc(s.label)}</b>` :
          s.person ? ui.portrait(s.person, { size: "s", square: true }) : "";
        const line = [s.line, s.ver?.text].filter(Boolean).join(" · ");
        const undo = d.review && !d.query;
        const full = d.expanded.has(s.ref);
        const verb = full ? "Show less" : "Full title";
        const expand = isBill ? `<button type="button" class="ob-expand" data-ob-go="expand" data-ob-title="${esc(s.ref)}" aria-expanded="${full}" aria-label="${verb} for ${esc(s.label)}" data-ui hidden>${verb}</button>` : "";
        return `<div class="ob-entry"><button type="button" class="ob-pk" ` +
          (undo ? `data-ob-undo="${esc(s.ref)}"` :
            `aria-pressed="${on}" data-ob-pick="${esc(s.ref)}"`) + ">" +
          lead + `<span class="ob-record"><span${isBill ? ` class="ob-bill-title${full ? " ob-expanded" : ""}"` : ""}${source(s.titleSrc)}>${esc(name)}</span>` +
          (line ? `<small${source(s.lineSrc, s.ver?.src)}>${esc(line)}</small>` : "") +
          `<small class="ob-change" data-ui${undo || d.changes.get(s.ref) === false ? "" : " hidden"}>${on ? "Will follow" : "Will unfollow"}</small>` +
          "</span>" + (undo ? '<span class="ob-undo" data-ui>Undo</span>' :
            `<span class="ob-symbol" aria-hidden="true">${ui.icon("plus")}${ui.icon("check")}</span>`) + `</button>${expand}</div>`;
      };
      const fitTitles = () => {
        for (const title of results.querySelectorAll(".ob-bill-title")) {
          const more = title.closest(".ob-entry").querySelector(".ob-expand");
          more.hidden = !title.classList.contains("ob-expanded") && title.scrollHeight <= title.clientHeight + 1;
        }
      };
      const resize = new ResizeObserver(fitTitles);
      resize.observe(results);
      const paintRail = () => {
        const list = [...d.changes].map(([ref, on]) => {
          const item = choices.get(ref);
          const face = item.person ? ui.portrait(item.person, { size: "s", square: true }) : "";
          return `<li><button type="button" data-ob-undo="${esc(ref)}">` +
            face + `<span class="ob-choice${item.group === "Bills" ? " ob-bill-choice" : ""}"${source(item.titleSrc)}>${esc(item.name)}${!on ? "<small data-ui>Will unfollow</small>" : ""}</span>` +
            '<span class="ob-undo" data-ui>Undo</span></button></li>';
        }).join("");
        const pending = count() || (!manage && d.seat !== role.id);
        find('[data-ob-go="skip"] span').textContent = pending ? "Discard" : manage ? "Cancel" : "Skip";
        const target = manage ? "Following" : d.seat === "organization" && can("watch_lists") ? "watch lists" : "Today";
        const label = pending ? (manage ? "Save changes" : "Save and open " + target) : "Open " + target;
        const first = choices.get(d.changes.keys().next().value);
        const review = count() === 1 && first?.group === "Bills" ? "Review " + first.label : "Review (" + count() + ")";
        rail.innerHTML = `<div class="ob-summary"><h2 data-ui>${count() ? countText() : "Your choices"}</h2>` +
          (count() ? `<ul>${list}</ul>` : `<p data-ui>${manage ? "Select a checkmark to stop following." : "No selections yet."}</p>`) +
          `</div><div class="ob-actions">` +
          (count() && !d.review ? action(review, "review", { cls: "ob-review", src: first?.titleSrc }) : "") +
          action(label, "next", { kind: pending ? "fill" : "secondary", cls: "ob-go" }) + "</div>";
      };

      const all = [...choices.values()];
      const matches = (s, query) => {
        if (!query) return false;
        s.searchText ??= fold([s.name, s.title, s.line, s.person?.district_label, s.keywords].join(" "));
        return s.searchText.includes(query);
      };
      const paint = () => {
        const query = fold(d.query);
        if (!count()) d.review = false;
        el.toggleAttribute("data-review", !!d.review);
        find(".ob-title").textContent = d.review ? "Review follows" : title;
        const group = d.query.trim() ? "Search" : d.review ? "Changes" : d.group;
        const items = group === "Changes" ? [...d.changes.keys()].map(ref => choices.get(ref)) :
          all.filter(s => !SG.isHiddenBill(s.ref) && (group === "Search" ? matches(s, query) :
            group === "Following" ? following.has(s.ref) : s.group === group));
        const bar = find("[data-ob-groups]");
        bar.innerHTML = groups.map(g =>
          `<button type="button" data-ob-group="${g}" aria-pressed="${group === g}" data-ui>${g}</button>`).join("");
        if (group === "Search" || group === "Changes") {
          bar.innerHTML = `<span data-ui>${group === "Search" ? (items.length === 1 ? "1 result" : items.length + " results") : countText()}</span>` +
            action(group === "Search" ? "Clear search" : "Back to results", "browse");
        }
        const empty = group === "Search" ? "No matches. Try a bill number, last name or committee." :
          group === "Following" ? "You aren’t following anything here yet." : "No records available.";
        const visible = items.slice(0, d.limit);
        results.innerHTML = (visible.length ? `<div class="ob-results">${visible.map(row).join("")}</div>` :
          `<p class="ob-missing" data-ui>${empty}</p>`) +
          (items.length > d.limit ? action("Show more", "more", { cls: "ob-more" }) : "") +
          (group === "Bills" && can("watch_lists") && SG.canWrite() && ui.openBillImport ?
            action("Import a bill list", "import", { icon: "plus", cls: "ob-import" }) : "");
        status(visible.length ? `${items.length} ${group === "Search" ? "matches" : group}` : empty);
        fitTitles();
        paintRail();
      };
      paint();

      const browse = (group, focus = true) => {
        d.review = false;
        d.group = group;
        d.query = input.value = "";
        d.limit = PAGE;
        paint();
        if (focus) (find(`[data-ob-group="${group}"]`) || find('[data-ob-go="browse"]') || input).focus();
      };
      input.oninput = () => { d.review = false; d.query = input.value; d.limit = PAGE; paint(); };
      const roleSelect = find("[data-ob-role]");
      if (roleSelect) {
        const fitRole = () => { roleSelect.parentElement.dataset.label = roleSelect.selectedOptions[0].text; };
        fitRole();
        roleSelect.onchange = () => { d.seat = roleSelect.value; fitRole(); paintRail(); };
        if (q.step === "seat" && !d.focus) roleSelect.focus();
      }
      function change(ref) {
        const item = choices.get(ref);
        if (!item) return;
        const on = !selected(item);
        if (d.changes.has(ref)) d.changes.delete(ref);
        else d.changes.set(ref, on);
        if (d.review) {
          if (!count()) review(false);
          else paint();
        } else {
          const button = find(`[data-ob-pick="${CSS.escape(ref)}"]`);
          if (button) {
            button.setAttribute("aria-pressed", String(on));
            const note = button.querySelector(".ob-change");
            note.hidden = d.changes.get(ref) !== false;
            note.textContent = "Will unfollow";
          }
          paintRail();
        }
        status(`${item.name} ${on ? "selected" : "deselected"}. ${countText()}.`);
        SG.native?.haptic?.("selection");
      }
      function review(open) {
        if (open) d.previous = { query: d.query, limit: d.limit };
        d.review = open;
        d.query = input.value = open ? "" : d.previous.query;
        d.limit = open ? PAGE : d.previous.limit;
        paint();
        (find('[data-ob-go="browse"]') || find(`[data-ob-group="${d.group}"]`) || input).focus();
        find("[data-ob-groups]").scrollIntoView({ block: "center" });
      }
      let done = false;
      function finish(save, home) {
        if (done) return;
        done = true;
        const openLists = !manage && save && d.seat === "organization" && can("watch_lists");
        if (save) {
          following = L.followedRefs();
          reconcile();
          for (const [ref, on] of d.changes) L.followOne(choices.get(ref), on);
        }
        if (!manage && (save || welcome)) {
          const seat = save ? d.seat : role.id;
          L.setIntent(["solo", "pro", "enterprise"].includes(q.stream) ? q.stream : L.intentOf(seat));
          L.apply({ seat });
        }
        if (welcome && SG.account) {
          try { localStorage.setItem("sg1:setup_done:" + SG.account.id, "1"); } catch (e) { /* restricted storage */ }
        }
        draft = null;
        const dest = manage && !home ? "#/following" : openLists ? "#/lists" : "#/today";
        if (welcome || manage) location.replace(dest);
        else SG.go(dest);
      }
      el.onclick = e => {
        const btn = e.target.closest("[data-ob-go], [data-ob-pick], [data-ob-group], [data-ob-undo]");
        if (!btn || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        const { obGo, obPick, obGroup, obUndo } = btn.dataset;
        if (obPick) return change(obPick);
        if (obGroup) return browse(obGroup);
        if (obUndo) {
          change(obUndo);
          (find("[data-ob-undo]") || find(`[data-ob-pick="${CSS.escape(obUndo)}"]`) || find(".ob-go")).focus();
          return;
        }
        if (obGo === "expand") {
          const title = btn.closest(".ob-entry").querySelector(".ob-bill-title");
          const full = title.classList.toggle("ob-expanded");
          if (full) d.expanded.add(btn.dataset.obTitle);
          else d.expanded.delete(btn.dataset.obTitle);
          btn.setAttribute("aria-expanded", String(full));
          btn.textContent = full ? "Show less" : "Full title";
          btn.setAttribute("aria-label", btn.textContent + " for " + btn.closest(".ob-entry").querySelector(".ob-number").textContent);
        }
        if (obGo === "next") finish(true);
        if (obGo === "skip" || obGo === "home") finish(false, obGo === "home");
        if (obGo === "import") ui.openBillImport(btn);
        if (obGo === "signin") location.assign("signin.html?back=" + encodeURIComponent(location.href));
        if (obGo === "review") review(true);
        if (obGo === "browse") {
          if (d.review) review(false);
          else { browse(d.group, false); input.focus(); }
        }
        if (obGo === "more") {
          const index = d.limit;
          d.limit += PAGE;
          paint();
          results.querySelectorAll("[data-ob-pick],[data-ob-undo]")[index]?.focus();
        }
      };
      // A late response can replace every result, even while someone is
      // typing or reading a long title. Keep the cursor on the same record.
      const rememberFocus = () => {
        const active = document.activeElement;
        if (!el.contains(active)) return;
        if (active === input) return { start: input.selectionStart, end: input.selectionEnd };
        for (const key of ["title", "pick", "undo", "group", "role", "go"]) {
          const attr = "data-ob-" + key;
          if (active.hasAttribute(attr)) return { selector: `[${attr}="${CSS.escape(active.getAttribute(attr))}"]` };
        }
      };
      const restoreFocus = focus => {
        if (!focus) return;
        const target = focus.selector && find(focus.selector);
        (target || input).focus({ preventScroll: true });
        if (!focus.selector) input.setSelectionRange(focus.start, focus.end);
      };
      restoreFocus(d.focus);
      const off = SG.on("follows", () => {
        if (done) return;
        const next = L.followedRefs();
        if (next.size === following.size && [...next].every(ref => following.has(ref))) return;
        following = next;
        reconcile();
        const focus = rememberFocus();
        paint();
        restoreFocus(focus);
      });
      return { title: manage ? title : "Setup", tab: "onboarding", cleanup() {
        resize.disconnect();
        off?.();
        if (SG._current === location.hash) d.focus = rememberFocus();
        else draft = null;
      } };
    },
  });
})();
