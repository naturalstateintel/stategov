/* Optional onboarding source review. The file service supplies the adapter described
   in docs/onboarding-sources.md. No upload, extraction or persistence on selection. */
(function () {
  "use strict";
  const SG = window.SG, { esc, ui } = SG;
  const text = (v, max) => typeof v === "string" && !!v.trim() && v.length <= max;
  const id = v => text(v, 128) && /^[a-zA-Z0-9_-]+$/.test(v);
  const access = (saving = false) => {
    try {
      if (window.SG_CONFIG?.guidedSources !== true) return null;
      const api = SG.onboardingSources, userId = SG.account?.id, orgId = SG.account?.org || null;
      if (!id(userId) || !SG.platform.signedIn() || SG.auth.stale() ||
          typeof api?.draft !== "function" || typeof api.create !== "function") return null;
      const cap = api.access(), me = SG.workspace.me(), lists = SG.lane.college;
      if (cap.userId !== userId || cap.orgId !== orgId || cap.canDraft !== true || cap.canCreate !== true ||
          me?.user_id !== userId || (me.org?.id || null) !== orgId || (orgId && !id(orgId)) ||
          SG.workspace.isOrg() !== !!orgId ||
          !SG.can("watch_lists") || !SG.can("bills") || !lists.canMakeList() || (!saving && lists.atCap())) return null;
      const team = orgId && cap.canShare === true && SG.workspace.canWrite() ? SG.workspace.orgName() : "";
      return { api, userId, orgId, team };
    } catch { return null; }
  };

  const website = raw => {
    if (!raw) return "";
    if (!/^(?:https:\/\/)?[a-z0-9]/i.test(raw) || /[\s\\?#@]/.test(raw) || raw.length > 500) return null;
    try {
      if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https:\/\//i.test(raw)) return null;
      const u = new URL(raw.includes("://") ? raw : "https://" + raw);
      if (u.protocol !== "https:" || u.port || u.href.length > 500 || !/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(u.hostname) ||
          /\.(localhost|local|internal)$/.test(u.hostname)) return null;
      return u.href;
    } catch { return null; }
  };

  // No model-supplied titles, links, filenames, session guesses or public record IDs.
  const bill = (ref, choices) => {
    const row = choices.get(ref);
    if (row?.group !== "Bills" || row.ref !== ref || SG.isHiddenBill(ref)) return null;
    const catalog = SG.lane.bills, b = catalog.get(ref);
    if (!b?.session || SG.hidesSession(b.session) || catalog.ref(b) !== ref || !b.key.startsWith(b.session + ":")) return null;
    const src = ui.ids(b.src, row.titleSrc).join(" ");
    return src && { label: b.id, session: catalog.sessionWords(catalog.session(b.session), b.session), title: catalog.title(b) || row.title, src };
  };
  const validDraft = (d, choices, sources) => {
    const valid = (items, max, check) => Array.isArray(items) && items.length <= max && items.every(item => {
      const e = item?.evidence;
      return e && sources.has(e.source) && text(e.quote, 500) && text(e.locator, 96) &&
        /^\d{4}-\d{2}-\d{2}$/.test(e.asOf) && !isNaN(Date.parse(e.asOf)) &&
        new Date(e.asOf).toISOString().slice(0, 10) === e.asOf && check(item);
    });
    return d?.status === "ready" && id(d.draftId) && text(d.name, 80) &&
      valid(d.bills, 20, item => text(item.reason, 160) && !!bill(item.ref, choices)) && d.bills.length > 0 &&
      new Set(d.bills.map(b => b.ref)).size === d.bills.length &&
      valid(d.goals, 8, item => text(item.text, 280)) && valid(d.context, 5, item => text(item.text, 280));
  };

  const mount = (host, { onBack, onDone, choices, backButton }) => {
    const initial = access();
    if (!initial || !(choices instanceof Map)) return () => {};
    const { api, userId, orgId, team } = initial;
    const form = document.createElement("form");
    form.className = "gs-source";
    form.setAttribute("autocomplete", "off");
    form.setAttribute("autocorrect", "off");
    form.spellcheck = false;
    form.noValidate = true;
    host.replaceChildren(form);
    const find = q => form.querySelector(q);
    const fields = () => find("fieldset");
    const files = [], sources = new Map();
    let url = "", priorities = "", draft = null, active = null, ended = false;
    const stop = (abort = true) => {
      if (!active) return;
      const request = active;
      active = null;
      clearTimeout(request.timer);
      if (abort) request.controller.abort();
      fields().disabled = false;
      find("[data-source-progress]").hidden = true;
    };
    const cleanup = () => {
      if (ended) return;
      ended = true;
      stop();
      unsubscribe.forEach(off => off());
      files.length = 0;
      sources.clear();
      draft = null;
      url = priorities = "";
      form.replaceChildren();
      form.remove();
    };
    const leave = () => { cleanup(); onBack(); };
    const check = () => {
      if (ended) return false;
      const next = access(active?.saving);
      if (next?.api === api && next.userId === userId && next.orgId === orgId && next.team === team) return true;
      leave();
      return false;
    };
    const unsubscribe = ["workspace", "features", "college"].map(event => SG.on(event, check));
    window.addEventListener("pagehide", leave);
    unsubscribe.push(() => window.removeEventListener("pagehide", leave));
    const error = message => {
      const alert = find("[role=alert]");
      alert.textContent = message;
      if (message) alert.focus();
    };
    const paint = (title, intro, contents, button) => {
      form.innerHTML = `<fieldset>${backButton ? "" : ui.button(draft ? "Edit sources" : "Back", { kind: "quiet", cls: "gs-back", attrs: "data-source-back", icon: "back" })}
        <h1 tabindex="-1" data-ui>${title}</h1><p class="gs-intro" data-ui>${intro}</p>
        ${contents}
        ${ui.button(button, { type: "submit", kind: "primary", size: "lg", cls: "gs-primary", attrs: draft ? "data-source-create" : "data-source-draft" })}
        </fieldset><div class="gs-progress" data-source-progress hidden><span role="status" data-ui></span>
        ${ui.button("Cancel", { kind: "quiet", attrs: "data-source-cancel" })}</div>
        <p tabindex="-1" role="alert" data-ui></p>`;
      find("h1").focus({ preventScroll: true });
      if (backButton) backButton.scrollIntoView({ block: "nearest" });
      else form.scrollIntoView({ block: "start" });
    };
    const showFiles = () => {
      find("[data-source-names]").innerHTML = files.map((f, i) =>
        `<li>${ui.icon("doc")}<span data-ui>${esc(f.name)}</span>${ui.button("Remove " + f.name, { kind: "quiet", iconOnly: true, icon: "x", attrs: `data-remove="${i}"` })}</li>`).join("");
      find("[data-source-count]").textContent = files.length ? `${files.length} of 5 files` : "Up to 5 files";
    };
    const addFiles = incoming => {
      if (draft || active || !check()) return;
      const batch = files.concat(Array.from(incoming));
      if (batch.length > 5) return error("Choose up to 5 files.");
      if (batch.some(f => !/\.(pdf|docx|txt)$/i.test(f.name))) return error("Choose a PDF, DOCX or TXT file.");
      if (batch.some(f => !f.size)) return error("Remove empty files before adding them.");
      if (batch.some(f => f.size > 10e6) || batch.reduce((total, f) => total + f.size, 0) > 20e6) return error("Use files under 10 MB each and 20 MB in total.");
      if (new Set(batch.map(f => f.name.toLowerCase())).size !== batch.length) return error("Choose files with different names so you can tell the sources apart.");
      files.splice(0, files.length, ...batch);
      error("");
      showFiles();
    };
    const edit = () => {
      draft = null;
      paint("What guides your work?", "Find bills that match a policy brief or your organization’s website.",
        `<input hidden type="file" multiple accept=".pdf,.docx,.txt" data-source-files>
        <button type="button" class="gs-drop" data-source-pick data-ui>
          ${ui.icon("doc")}
          <span><strong>Choose files<span class="gs-drag"> or drop them here</span></strong>
          <small>PDF, DOCX or TXT · 10 MB each</small><small><span data-source-count></span> · 20 MB total</small></span>
        </button><ul data-source-names aria-live="polite"></ul>
        <label class="gs-field"><span class="sg-form-l" data-ui>Organization website</span>
          <input class="sg-input" type="url" maxlength="500" inputmode="url" autocapitalize="none" spellcheck="false" placeholder="example.org" data-source-website value="${esc(url)}"></label>
        <label class="gs-field"><span class="sg-form-l" data-ui>What matters most? <small>Optional</small></span>
          <textarea class="sg-textarea" rows="2" maxlength="700" data-source-priorities placeholder="For example, protect funding for rural schools.">${esc(priorities)}</textarea></label>
        <p class="gs-notice" data-ui>${ui.icon("lock")}<span>Send these sources to StateGov for a private draft. You choose what to save.</span></p>`,
        "Draft my watch list");
      showFiles();
      const pick = find("[data-source-pick]"), input = find("[data-source-files]");
      pick.onclick = () => input.click();
      input.onchange = () => { addFiles(input.files); input.value = ""; };
      pick.ondragover = event => { event.preventDefault(); pick.classList.add("gs-over"); };
      pick.ondragleave = () => pick.classList.remove("gs-over");
      pick.ondrop = event => {
        event.preventDefault();
        pick.classList.remove("gs-over");
        addFiles(event.dataTransfer.files);
      };
    };

    const receipt = (e, record) => `<details class="gs-receipt"><summary data-ui>${ui.icon("doc")}<span>${esc(sources.get(e.source))} · ${esc(e.locator)}</span>${ui.icon("chev")}</summary>
      <blockquote data-ui>“${esc(e.quote)}”<small>As of ${esc(SG.time.long(SG.time.at(e.asOf)))}</small></blockquote>
      ${record ? `<p class="gs-official" data-src="${esc(record.src)}"><strong>Bill title</strong><br>${esc(record.title)}</p>` : ""}</details>`;
    const review = () => {
      const entries = (key, heading, noun) => draft[key].length ? `<h2 data-ui>${heading} ${ui.flag("generated")}</h2>` +
        draft[key].map((item, i) => `<div class="gs-entry">
          <textarea class="sg-textarea" aria-label="${noun} ${i + 1}" maxlength="280" rows="2" data-source-${key}>${esc(item.text)}</textarea>
          ${receipt(item.evidence)}</div>`).join("") : "";
      const bills = draft.bills.map(item => {
        const b = bill(item.ref, choices);
        return `<div class="gs-entry"><label class="gs-choice"><input type="checkbox" checked data-source-bill>
          <span data-src="${esc(b.src)}"><strong>${esc(b.label)}</strong> <small>${esc(b.session)}</small>
          <span class="gs-why">${esc(item.reason)} ${ui.genMark()}</span></span></label>
          ${receipt(item.evidence, b)}</div>`;
      }).join("");
      const privacy = "Only you can see this list, notes and excerpts. Follows and alerts stay unchanged.";
      paint("Your draft watch list", "Keep the bills you want. Clear a goal or note to leave it out.",
        `<label class="gs-field" data-source-review><span class="sg-form-l" data-ui>List name</span>
          <input class="sg-input" data-source-name maxlength="80" value="${esc(draft.name)}"></label>
          <h2 data-ui>Bills to watch</h2>${bills}
          ${entries("goals", "Goals", "Goal")}${entries("context", "Context", "Context note")}
          ${team ? `<label class="gs-choice gs-share" data-ui><input type="checkbox" data-source-team>Share this list, notes and source excerpts with everyone at ${esc(team)}</label>` : ""}
          <p class="gs-notice" data-ui>${ui.icon("lock")}<span data-source-privacy>${privacy}</span></p>`,
        "Create private watch list");
      const share = find("[data-source-team]");
      if (share) share.onchange = () => {
        find("[data-source-privacy]").textContent = share.checked ? "Original files stay private. Follows and alerts stay unchanged." : privacy;
        find("[data-source-create] span").textContent = share.checked ? "Create team watch list" : "Create private watch list";
      };
    };

    // The adapter owns the atomic write, cap enforcement and idempotency by draftId.
    const request = async (saving, payload) => {
      const controller = new AbortController();
      const op = active = { controller, saving };
      const failure = saving ? "Couldn’t confirm the save. Retry to check this same watch list." : "Couldn’t read the sources. Check them and try again.";
      fields().disabled = true;
      const progress = find("[data-source-progress]");
      progress.hidden = false;
      find("[role=status]").textContent = saving ? "Saving your watch list…" : "Matching your sources to bills…";
      find("[data-source-cancel]").hidden = saving;
      op.timer = setTimeout(() => { if (active === op) { stop(); error(failure); } }, 45000);
      let route;
      try {
        const params = { userId, orgId, ...payload, signal: controller.signal };
        const result = await (saving ? api.create(params) : api.draft(params));
        if (active !== op || !check()) return;
        if (saving) {
          if (result?.status !== "created" || result.draftId !== draft.draftId || result.scope !== payload.scope || !id(result.id)) throw new Error();
          route = "#/list/" + encodeURIComponent(result.id);
        } else {
          if (result?.status === "no_matches") { stop(false); return error("No matching bills found. Try another source or add a specific priority."); }
          if (!validDraft(result, choices, sources)) { stop(false); return error("Some suggestions couldn’t be verified. Try another source."); }
          stop(false);
          draft = result;
          review();
        }
      } catch {
        if (active === op && check()) { stop(); error(failure); }
        return;
      }
      if (route) { stop(false); cleanup(); onDone({ route }); }
    };
    form.onkeydown = event => {
      if (event.key === "Enter" && event.target.matches("[data-source-website], [data-source-name]")) event.preventDefault();
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (active || !check()) return;
      error("");
      if (!draft) {
        url = find("[data-source-website]").value.trim();
        priorities = find("[data-source-priorities]").value.trim();
        const site = website(url);
        if (site === null) return error("Enter a public HTTPS website without a query or sign-in details.");
        if (!files.length && !site) return error("Choose a file or enter your organization’s website.");
        sources.clear();
        files.forEach((file, i) => sources.set("file:" + i, file.name));
        if (site) sources.set("website", site);
        if (priorities) sources.set("priorities", "Your priorities");
        return request(false, { files: files.slice(), website: site, priorities });
      }
      const name = find("[data-source-name]").value.trim();
      if (!text(name, 80)) return error("Give your watch list a name.");
      if (!validDraft(draft, choices, sources)) return error("The available records changed. Edit your sources to start again.");
      const bills = [...form.querySelectorAll("[data-source-bill]")].flatMap((box, i) =>
        box.checked ? [SG.lane.college.key(draft.bills[i].ref)] : []);
      if (!bills.length) return error("Keep at least one bill for this list.");
      const notes = key => [...form.querySelectorAll(`[data-source-${key}]`)].map((el, index) => ({ index, text: el.value.trim() })).filter(n => n.text);
      const scope = team && find("[data-source-team]")?.checked ? "team" : "private";
      request(true, { draftId: draft.draftId, scope, name, bills, goals: notes("goals"), context: notes("context") });
    };
    const back = () => {
      if (active) return;
      if (draft) edit();
      else leave();
    };
    if (backButton) {
      backButton.addEventListener("click", back);
      unsubscribe.push(() => backButton.removeEventListener("click", back));
    }
    form.onclick = event => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button.hasAttribute("data-source-cancel") && active && !active.saving) { stop(); find("[data-source-draft]").focus(); }
      if (active) return;
      if (button.hasAttribute("data-source-back")) back();
      if (button.hasAttribute("data-remove")) {
        files.splice(+button.dataset.remove, 1);
        showFiles();
        error("");
        find("[data-source-pick]").focus();
      }
    };
    edit();
    return cleanup;
  };
  SG.guidedImport = { available: () => !!access(), mount };
})();
