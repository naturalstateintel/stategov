/* SG.doc: the document shell. One page of text in the middle, one bar on top, at most one panel at the side.
   Drafts, bills, amendments and guest pages all mount it, so a document reads and edits the same way everywhere.

   API (frozen at checkpoint A0; see PLAN section 4)
     SG.doc.mount(host, o) -> shell
       o.title        the document's name (string)
       o.meta         one quiet line beside the title: bill number, chamber, target citation (string)
       o.src          the provenance ids the title and meta come from (string or array): data-src on the bar's name
       o.back         {href, label} or a function; the Back control
       o.mode         "read" | "edit"; edit makes the canvas contenteditable
       o.text, o.lineKey, o.label   handed to the canvas (doc-canvas.js)
       o.tools[]      bar tools: {id, label, icon, key, kind: "button" | "toggle" | "select", on, value,
                      options: [{value, label}], src, disabled, phone, run(value, shell)}. src: a select's ids. key is a shortcut like "Mod+Shift+E".
                      Tools "undo" and "redo" without a run drive the canvas history and grey out when it is empty.
                      On a phone, while the text has focus, a toolbar pinned above the keyboard carries the tools with
                      id undo, redo, comment or changes (or phone: true; phone: false keeps one out) and More"
       o.panels[]     panel definitions for shell.panel.register; each gets a toggle with a count badge
       o.menu[]       overflow menu items: {id, label, icon, run(shell)} or {sep: true}
       o.share        a function(from, shell), or SG.share.open options; the one primary button (o.shareLabel names it,
                      "Share" otherwise)
       o.onRename     fn(title); when given, the title is editable in place
       o.level        heading level of the title (default 1)
     shell.el         the root (.doc[data-doc])
     shell.canvas     the canvas (doc-canvas.js)
     shell.bar        {el, setTitle(text), setMeta(text), setSrc(ids), setTool(id, {on, value, disabled, hidden, label})}
     shell.panel      the panel host (doc-panel.js): register, open, close, current, refresh, list, onChange
     shell.setBadge(id, n)            a panel toggle's count (0 hides it); id "share" takes the "2/5" text
     shell.setRev({label, state})     the revision chip; state "saved" | "dirty" | "saving"
     shell.destroy()
   SG.doc.focus(on)   a document route: the sidebar folds to its icon strip with a toggle (Cmd/Ctrl+\ opens it), the
                      top bar, phone header and capsule step aside (SG.shell.docChrome). Off: back to normal. The route
                      reset before each render turns it off too

   Shortcuts while the shell holds focus: Cmd/Ctrl+Shift+S Share, Cmd/Ctrl+Alt+H History, plus each tool's key.
   Under 700px the bar keeps Back, title, Share and the overflow menu; panels move into that menu and open as a sheet.
   Control attributes are data-doc-*; never data-act, which the app shell handles itself. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const doc = (SG.doc = SG.doc || {});
  const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
  const NARROW = 700;
  const live = [];
  let seq = 0;

  /* "Mod+Shift+E" -> matcher and the label shown in tooltips */
  const parseKey = (spec) => {
    if (!spec) return null;
    const parts = String(spec).split("+");
    const k = parts.pop();
    const want = { mod: parts.includes("Mod"), shift: parts.includes("Shift"), alt: parts.includes("Alt") };
    const code = /^[a-z]$/i.test(k) ? `Key${k.toUpperCase()}` : k === "\\" ? "Backslash" : null;
    const test = (e) => (MAC ? e.metaKey : e.ctrlKey) === want.mod && e.shiftKey === want.shift && e.altKey === want.alt &&
      (code ? e.code === code : e.key === k);
    const label = parts.map((p) => (p === "Mod" ? (MAC ? "Cmd" : "Ctrl") : p === "Alt" && MAC ? "Option" : p)).concat(k.toUpperCase()).join("+");
    const aria = parts.map((p) => (p === "Mod" ? (MAC ? "Meta" : "Control") : p)).concat(k.toUpperCase()).join("+");
    return { test, label, aria };
  };
  const tip = (label, key) => { const k = parseKey(key); return k ? ` title="${esc(`${label} (${k.label})`)}" aria-keyshortcuts="${esc(k.aria)}"` : ""; };
  const call = (fn, ...a) => { if (typeof fn === "function") { try { return fn(...a); } catch (e) { console.error(e); } } return undefined; };

  doc.focus = (on) => {
    if (!SG.shell) return;
    if (typeof SG.shell.docChrome === "function") SG.shell.docChrome(!!on);
    else if (typeof SG.shell.chrome === "function") SG.shell.chrome(on ? "focus" : null);
  };
  const PHONE_TOOLS = ["undo", "redo", "comment", "changes"];
  const srcOf = (x) => [].concat(x || []).join(" ").trim();
  const srcAttr = (x) => { const s = srcOf(x); return s ? ` data-src="${esc(s)}"` : ""; };

  doc.mount = (host, o = {}) => {
    const uid = `doc-${++seq}`;
    const lvl = Math.min(6, Math.max(1, +o.level || 1));
    const tools = (o.tools || []).filter(Boolean);
    const menu = (o.menu || []).filter(Boolean);

    const root = document.createElement("div");
    root.className = "doc";
    root.id = uid;
    root.setAttribute("data-doc", "");
    root.setAttribute("data-mode", o.mode === "edit" ? "edit" : "read");

    const back = o.back
      ? (o.back.href
        ? ui.button(o.back.label || "Back", { kind: "quiet", size: "s", icon: "back", iconOnly: true, href: o.back.href, cls: "doc-back", attrs: "data-doc-act=\"back\"" })
        : ui.button((o.back && o.back.label) || "Back", { kind: "quiet", size: "s", icon: "back", iconOnly: true, cls: "doc-back", attrs: "data-doc-act=\"back\"" }))
      : "";
    const title = o.onRename
      ? `<input class="doc-title doc-title--edit" type="text" value="${esc(o.title || "")}" aria-label="Title" data-doc-title spellcheck="false">`
      : `<h${lvl} class="doc-title sg-clip" data-doc-title>${esc(o.title || "")}</h${lvl}>`;
    const toolHTML = (t) => {
      const attrs = `data-doc-tool="${esc(t.id)}"${t.disabled ? " disabled" : ""}${tip(t.label, t.key)}`;
      if (t.kind === "select") {
        return `<select class="doc-select" ${attrs}${srcAttr(t.src)} aria-label="${esc(t.label)}">` +
          (t.options || []).map((x) => `<option value="${esc(x.value)}"${String(x.value) === String(t.value) ? " selected" : ""}>${esc(x.label)}</option>`).join("") + `</select>`;
      }
      const pressed = t.kind === "toggle" ? ` aria-pressed="${t.on ? "true" : "false"}"` : "";
      return ui.button(t.label, { kind: "quiet", size: "s", icon: t.icon, iconOnly: !!t.icon && !t.text, cls: "doc-tool", attrs: attrs + pressed });
    };
    const kbarTools = tools.filter((t) => t.kind !== "select" && (t.phone === true || (t.phone !== false && PHONE_TOOLS.includes(t.id))));
    const shareBtn = o.share
      ? ui.button(o.shareLabel || "Share", { kind: "primary", size: "s", icon: "share", cls: "doc-share", attrs: `data-doc-act="share"${tip(o.shareLabel || "Share", "Mod+Shift+S")}` })
      : "";
    root.innerHTML =
      `<header class="doc-bar" data-doc-bar>` +
        `<div class="doc-bar-id">${back}<div class="doc-bar-name"${srcAttr(o.src)}>${title}` +
          `<p class="doc-meta sg-clip" data-doc-meta${o.meta ? "" : " hidden"}>${esc(o.meta || "")}</p></div>` +
          `<button class="doc-rev" type="button" data-doc-act="rev" data-state="saved" hidden${tip("History", "Mod+Alt+H")}>` +
            `<span class="doc-rev-l" data-ui></span> <span class="doc-rev-s" data-ui></span> <span class="doc-rev-dot" role="img" aria-label="Unsaved changes"></span></button>` +
        `</div>` +
        `<div class="doc-bar-tools" data-doc-tools${tools.length ? "" : " hidden"}>${tools.map(toolHTML).join("")}</div>` +
        `<div class="doc-bar-end"><div class="doc-bar-panels" data-doc-toggles></div>${shareBtn}` +
          ui.button("More", { kind: "quiet", size: "s", icon: "more", iconOnly: true, cls: "doc-more", attrs: "data-doc-act=\"menu\" aria-haspopup=\"menu\"" }) +
        `</div>` +
      `</header>` +
      `<div class="doc-body" data-doc-body><div class="doc-main" data-doc-scroll></div></div>` +
      (kbarTools.length
        ? `<div class="doc-kbar" role="toolbar" aria-label="Editing" data-doc-kbar>${kbarTools.map(toolHTML).join("")}` +
          ui.button("More", { kind: "quiet", size: "s", icon: "more", iconOnly: true, cls: "doc-more", attrs: "data-doc-act=\"menu\" aria-haspopup=\"menu\"" }) + `</div>`
        : "");
    const bar = root.querySelector("[data-doc-bar]");
    const body = root.querySelector("[data-doc-body]");
    const main = root.querySelector("[data-doc-scroll]");
    const toggles = root.querySelector("[data-doc-toggles]");
    const rev = root.querySelector("[data-doc-act=\"rev\"]");
    const shareEl = root.querySelector("[data-doc-act=\"share\"]");
    if (shareEl) shareEl.insertAdjacentHTML("beforeend", `<span class="doc-share-n" data-ui hidden></span>`);

    const canvas = doc.canvas(main, { text: o.text || "", lineKey: o.lineKey, editable: o.mode === "edit", label: o.label || o.title || "Document text" });
    const panel = doc.panels(body);
    const subs = [];

    const toolEls = (id) => [...root.querySelectorAll(`[data-doc-tool="${CSS.escape(id)}"]`)];

    /* Undo and Redo without a run of their own follow the canvas history */
    const own = tools.filter((t) => !t.run && (t.id === "undo" || t.id === "redo"));
    const syncHist = (h) => own.forEach((t) => toolEls(t.id).forEach((el) => { el.disabled = !(t.id === "undo" ? h.canUndo : h.canRedo) || !!t.disabled; }));
    if (own.length) { syncHist({ canUndo: canvas.canUndo(), canRedo: canvas.canRedo() }); subs.push(canvas.on("history", syncHist)); }

    /* the phone toolbar: shown under 700 (doc.css) while the text has focus, held above the on-screen keyboard */
    const kbar = root.querySelector("[data-doc-kbar]");
    if (kbar) {
      kbar.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
      const typing = (on) => { if (on) root.setAttribute("data-typing", ""); else root.removeAttribute("data-typing"); };
      const onIn = (e) => { if (canvas.lines.contains(e.target) && canvas.el.hasAttribute("data-editable")) typing(true); };
      const onOut = (e) => { const to = e.relatedTarget; if (!to || !(canvas.lines.contains(to) || kbar.contains(to))) typing(false); };
      root.addEventListener("focusin", onIn);
      root.addEventListener("focusout", onOut);
      subs.push(doc._pin ? doc._pin(kbar) : null);
    }

    /* panel toggles, one per registered panel */
    const toggleFor = (id) => toggles.querySelector(`[data-doc-panel-t="${CSS.escape(id)}"]`);
    const addToggle = (def) => {
      if (toggleFor(def.id)) return;
      const b = SG.h(ui.button(def.label || def.id, { kind: "quiet", size: "s", icon: def.icon, cls: "doc-ptog",
        attrs: `data-doc-panel-t="${esc(def.id)}" aria-pressed="false" aria-controls="${esc(panel.el.id)}"${tip(def.label || def.id, def.key)}` }));
      b.setAttribute("data-label", def.label || def.id);
      /* the name is the word and the count ("Comments 3"); under 1024 the word is clipped, not removed, so it stays */
      b.insertAdjacentHTML("beforeend", ` <span class="doc-badge" data-ui hidden></span>`);
      toggles.appendChild(b);
      const n = call(def.badge);
      if (n) setBadge(def.id, n);
    };
    const register = panel.register;
    panel.register = (def) => { register(def); if (def && def.id) addToggle(def); return panel; };
    (o.panels || []).filter(Boolean).forEach((d) => panel.register(d));
    /* closing a panel that held focus hands focus back to its toggle */
    let last = null;
    subs.push(panel.onChange((id) => {
      if (id) root.setAttribute("data-panel", id); else root.removeAttribute("data-panel");
      toggles.querySelectorAll("[data-doc-panel-t]").forEach((b) => b.setAttribute("aria-pressed", String(b.getAttribute("data-doc-panel-t") === id)));
      const lost = !document.activeElement || document.activeElement === document.body;
      if (!id && last && lost) { const t = toggleFor(last); if (t && t.offsetParent) t.focus({ preventScroll: true }); }
      if (id) last = id;
    }));
    const togglePanel = (id) => { if (panel.current() === id) panel.close(); else panel.open(id); };

    function setBadge(id, n) {
      if (id === "share") {
        const s = shareEl && shareEl.querySelector(".doc-share-n");
        if (!s) return;
        s.textContent = n ? String(n) : "";
        s.hidden = !n;
        return;
      }
      const b = toggleFor(id);
      const s = b && b.querySelector(".doc-badge");
      if (!s) return;
      const v = +n || 0;
      s.textContent = v > 99 ? "99+" : String(v);
      s.hidden = !v;
    }

    const setRev = (r = {}) => {
      const state = r.state === "dirty" || r.state === "saving" ? r.state : "saved";
      rev.hidden = !r.label;
      rev.setAttribute("data-state", state);
      rev.querySelector(".doc-rev-l").textContent = r.label || "";
      rev.querySelector(".doc-rev-s").textContent = state === "saving" ? "Saving" : "";
    };

    const titleEl = () => root.querySelector("[data-doc-title]");
    const barApi = {
      el: bar,
      setTitle(t) { const el = titleEl(); if (el.tagName === "INPUT") el.value = t || ""; else el.textContent = t || ""; },
      setMeta(t) { const m = root.querySelector("[data-doc-meta]"); m.textContent = t || ""; m.hidden = !t; },
      setSrc(ids) { const n = root.querySelector(".doc-bar-name"), s = srcOf(ids); if (s) n.setAttribute("data-src", s); else n.removeAttribute("data-src"); },
      setTool(id, p = {}) {
        const els = toolEls(id);
        const t = tools.find((x) => x.id === id);
        if (t) Object.assign(t, p);
        els.forEach((el) => {
          if ("on" in p) el.setAttribute("aria-pressed", String(!!p.on));
          if ("value" in p && el.tagName === "SELECT") el.value = p.value;
          if ("disabled" in p) el.disabled = !!p.disabled;
          if ("hidden" in p) el.hidden = !!p.hidden;
          if ("label" in p) { el.setAttribute("aria-label", p.label); const s = el.querySelector("span"); if (s) s.textContent = p.label; }
        });
      },
    };

    const doShare = (from) => {
      if (!o.share) return;
      if (typeof o.share === "function") call(o.share, from, api);
      else if (SG.share && SG.share.open) SG.share.open({ ...o.share, from });
    };
    const runTool = (t, el) => {
      if (!t || (el && el.disabled)) return;
      if (t.kind === "toggle") { t.on = !t.on; toolEls(t.id).forEach((x) => x.setAttribute("aria-pressed", String(t.on))); call(t.run, t.on, api); }
      else if (t.kind === "select") call(t.run, el.value, api);
      else if (!t.run && (t.id === "undo" || t.id === "redo")) canvas[t.id]();
      else call(t.run, undefined, api);
    };
    const openMenu = (from) => {
      const narrow = root.clientWidth < NARROW;
      const rows = [];
      if (narrow) {
        panel.list().forEach((d) => rows.push({ id: `panel:${d.id}`, label: d.label || d.id, icon: d.icon }));
        if (rows.length && menu.length) rows.push({ sep: true });
      }
      menu.forEach((m) => rows.push(m));
      if (!rows.length) return;
      const html = `<div class="sg-menu${narrow ? " sg-menu--sheet" : ""}" role="menu" aria-label="More">` + rows.map((m) => (m.sep
        ? `<div class="sg-menu-sep" role="separator"></div>`
        : `<button class="sg-menu-i" type="button" role="menuitem" data-doc-menu="${esc(m.id)}">${m.icon ? ui.icon(m.icon) : ""}<span>${esc(m.label)}</span></button>`)).join("") + `</div>`;
      const rec = narrow ? ui.sheet(html, { from, title: o.title || "More", label: "More", as: "sheet" })
        : ui.popover(from, html, { label: "More", align: "end" });
      rec.panel.addEventListener("click", (e) => {
        const b = e.target.closest("[data-doc-menu]");
        if (!b) return;
        const id = b.getAttribute("data-doc-menu");
        ui.closeLayer(rec);
        if (id.startsWith("panel:")) { panel.open(id.slice(6)); return; }
        const m = menu.find((x) => x.id === id);
        if (m) call(m.run, api);
      });
    };

    root.addEventListener("click", (e) => {
      const t = e.target.closest("[data-doc-act], [data-doc-tool], [data-doc-panel-t]");
      if (!t || !root.contains(t) || panel.el.contains(t)) return;
      if (t.hasAttribute("data-doc-panel-t")) { togglePanel(t.getAttribute("data-doc-panel-t")); return; }
      if (t.hasAttribute("data-doc-tool")) { if (t.tagName !== "SELECT") runTool(tools.find((x) => x.id === t.getAttribute("data-doc-tool")), t); return; }
      const act = t.getAttribute("data-doc-act");
      if (act === "share") doShare(t);
      else if (act === "menu") openMenu(t);
      else if (act === "rev") { if (panel.list().some((d) => d.id === "history")) togglePanel("history"); }
      else if (act === "back" && typeof o.back === "function") { e.preventDefault(); call(o.back, api); }
    });
    root.addEventListener("change", (e) => {
      const t = e.target.closest("select[data-doc-tool]");
      if (t) runTool(tools.find((x) => x.id === t.getAttribute("data-doc-tool")), t);
    });

    /* rename in place: Enter or leaving the field commits, Esc restores */
    if (o.onRename) {
      const inp = titleEl();
      let was = inp.value;
      const commit = () => { const v = inp.value.trim(); if (!v) { inp.value = was; return; } if (v !== was) { was = v; call(o.onRename, v); } };
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); commit(); inp.blur(); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); inp.value = was; inp.blur(); }
      });
      inp.addEventListener("blur", commit);
    }

    /* shortcuts: while focus is in this shell, or on the page body when this is the newest live shell */
    const keys = [
      { k: parseKey("Mod+Shift+S"), run: () => doShare(shareEl) },
      { k: parseKey("Mod+Alt+H"), run: () => { if (panel.list().some((d) => d.id === "history")) togglePanel("history"); } },
    ];
    tools.forEach((t) => { if (t.key) keys.push({ k: parseKey(t.key), run: () => runTool(t, root.querySelector(`[data-doc-tool="${CSS.escape(t.id)}"]`)) }); });
    const onKey = (e) => {
      if (e.defaultPrevented || !root.isConnected || (ui.topLayer && ui.topLayer())) return;
      const mine = root.contains(e.target) || ((e.target === document.body || e.target === document.documentElement) && live[live.length - 1] === api);
      if (!mine) return;
      const hit = keys.find((x) => x.k && x.k.test(e));
      if (!hit) return;
      e.preventDefault();
      hit.run();
    };
    document.addEventListener("keydown", onKey);

    const api = {
      el: root, canvas, bar: barApi, panel, setBadge, setRev,
      destroy() {
        document.removeEventListener("keydown", onKey);
        subs.forEach((u) => call(u));
        panel.close();
        canvas.destroy();
        root.remove();
        const i = live.indexOf(api);
        if (i >= 0) live.splice(i, 1);
      },
    };
    live.push(api);
    if (host) host.appendChild(root);
    return api;
  };

  /* ---------- the component sheet ---------- */
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    const SAMPLE = "SECTION 1. Arkansas Code 15-22-301 is amended to read as follows:\n\n" +
      "(a) A data center that withdraws more than fifty thousand gallons of water in a day shall report the withdrawal to the Department of Agriculture each quarter.\n" +
      "(b) The report shall state the source of the water, the volume withdrawn and the volume returned.\n\n" +
      "SECTION 2. This act takes effect on January 1, 2027.";
    const V2 = SAMPLE.replace("fifty thousand", "one hundred thousand");
    const V1 = V2.replace(", the volume withdrawn and the volume returned", " and the volume withdrawn");
    const at = (h) => new Date(Date.now() - h * 36e5).toISOString();
    const versions = () => [
      { id: "v3", label: "Rev 3", at: at(2), current: true, by: { name: "Sam Reader" }, text: SAMPLE },
      { id: "v2", label: "Sent for review", at: at(30), sent: 5, by: { name: "Sam Reader" }, text: V2 },
      { id: "v1", label: "First draft", at: at(70), by: { name: "Pat Member" }, text: V1 },
    ];
    const editTools = () => [
      { id: "undo", label: "Undo", icon: "undo", key: "Mod+Z" }, { id: "redo", label: "Redo", icon: "redo", key: "Mod+Shift+Z" },
      { id: "comment", label: "Comment", icon: "comment", key: "Mod+Alt+M" },
      { id: "changes", label: "Show changes", icon: "amend", kind: "toggle", key: "Mod+Shift+E" },
      { id: "mode", label: "Mode", kind: "select", value: "edit", options: [{ value: "edit", label: "Editing" }, { value: "suggest", label: "Suggesting" }, { value: "view", label: "Viewing" }] },
    ];
    const cardsPanel = (key) => ({ id: "comments", label: "Comments", icon: "comment", badge: () => 3,
      render: (b) => { b.innerHTML = `<div class="doc-kit-cards">${SG.suggest.list(key).map(SG.suggest.card).join("")}</div>`; } });
    const kitKey = (n) => `kit:doc-${n}`;
    const seedCards = (key) => {
      if (SG.suggest.list(key).length) return;
      SG.suggest.add(key, { a: ["3", 43], b: ["3", 57], q: "fifty thousand", replacement: "twenty five thousand", by: { name: "Organization A", org: "Water users" } });
      SG.suggest.add(key, { a: ["3", 144], b: ["3", 157], q: " each quarter", replacement: "", by: { name: "StateGov check" } });
    };
    const sampleShell = (h, o = {}) => {
      const hist = { versions };
      const sh = doc.mount(h, {
        title: "SB166 Data center water reporting", meta: "Senate draft, Ark. Code 15-22-301", level: 3,
        back: { href: "#/bills", label: "Back to bills" }, mode: o.mode || "read", text: SAMPLE,
        tools: o.tools || [], menu: [{ id: "copy", label: "Copy text", icon: "copy" }, { id: "print", label: "Print", icon: "doc" }],
        panels: [o.comments || { id: "comments", label: "Comments", icon: "comment", badge: () => 3, render: (b) => { b.innerHTML = `<p class="doc-empty" data-ui>No comments yet</p>`; } },
          doc.history(hist)],
        share: () => {},
      });
      hist.shell = sh;
      return sh;
    };
    kit.add({ id: "doc-bar", group: "Blocks", name: "Document bar", frame: "desktop", fit: 1100,
      helper: "SG.doc.mount(host, {title, meta, back, mode, tools, panels, menu, share, onRename}) · shell.bar.setTitle · setMeta · setTool(id, {on, value, disabled, hidden, label}) · shell.setBadge(id, n) · shell.setRev({label, state}) · SG.doc.focus(on) · SG.shell.docChrome(on) · SG.shell.side(open)",
      variants: ["read: Back, title and meta, panel toggles with counts, Share, More", "edit: Undo and Redo (grey until there is history), Comment, Show changes and the mode select; the revision chip with unsaved edits"],
      demo: (h) => {
        h.innerHTML = `<div class="doc-kit-stack"><div class="doc-kit-bar" data-kit-doc="read"></div><div class="doc-kit-bar" data-kit-doc="edit"></div></div>`;
        const a = sampleShell(h.querySelector("[data-kit-doc=read]"));
        a.setBadge("share", "2/5");
        const b = sampleShell(h.querySelector("[data-kit-doc=edit]"), { mode: "edit", tools: editTools() });
        b.setRev({ label: "Rev 4", state: "dirty" });
      } });
    kit.add({ id: "doc-canvas", group: "Blocks", name: "Document canvas", frame: "desktop", fit: 1100,
      helper: "SG.doc.canvas(host, {text, lineKey, editable}) · canvas.setText · getText · setEditable · decorate(layer, ranges) · showDiff(runs) · scrollTo · selection · bubble · undo · redo · canUndo · canRedo · on(change | select | save | history) · SG.doc.history({versions, onView, onRestore, onCompare, shell})",
      variants: ["read: line numbers in the gutter, a catch underline and a highlight, History open beside the page", "edit: the same page, contenteditable, with undo, redo and autosave", "Show changes: added words underlined, removed words struck"],
      demo: (h) => {
        h.innerHTML = `<div class="doc-kit-stack"><div class="doc-kit-page" data-kit-doc="read"></div><div class="doc-kit-page" data-kit-doc="edit"></div><div class="doc-kit-page" data-kit-doc="diff"></div></div>`;
        const a = sampleShell(h.querySelector("[data-kit-doc=read]"));
        a.canvas.decorate("catch", [{ a: ["3", 2], b: ["3", 13] }]);
        a.canvas.decorate("hl-1", [{ a: ["4", 4], b: ["4", 10] }]);
        a.panel.open("history");
        const b = sampleShell(h.querySelector("[data-kit-doc=edit]"), { mode: "edit", tools: editTools() });
        b.setRev({ label: "Rev 4", state: "saving" });
        const c = sampleShell(h.querySelector("[data-kit-doc=diff]"));
        c.canvas.showDiff(SG.doc._runs(V2, SAMPLE) || [{ tag: "", text: "(a) A data center that withdraws more than " }, { tag: "del", text: "one hundred thousand" }, { tag: "ins", text: "fifty thousand" }, { tag: "", text: " gallons." }]);
      } });
    kit.add({ id: "doc-panel", group: "Blocks", name: "Document panel", frame: "phone", panes: "two",
      helper: "SG.doc.panels(host) · panel.register({id, label, icon, render(host), badge()}) · open(id) · close() · current() · refresh() · onChange(fn) · .doc-panel-b > * min-width 0 · .sg-clip · SG.suggest.ranges(key) · fromDiff(key, before, after) · live(canvas, {key, base}) · ask(sel, {key}) · action({key})",
      variants: ["a phone: the Comments panel is a sheet at 70% with a grab handle, the text visible above, suggestion cards inside", "a phone while typing: the editing toolbar (Undo, Redo, Comment, Show changes, More) pinned above the keyboard"],
      demo: (h) => {
        h.innerHTML = `<div class="doc-kit-stack"><div class="doc-kit-page" data-kit-doc="sheet"></div><div class="doc-kit-page" data-kit-doc="typing"></div></div>`;
        const key = kitKey("panel");
        seedCards(key);
        const a = sampleShell(h.querySelector("[data-kit-doc=sheet]"), { comments: cardsPanel(key) });
        a.canvas.decorate("suggest", SG.suggest.ranges(key));
        a.panel.open("comments");
        const b = sampleShell(h.querySelector("[data-kit-doc=typing]"), { mode: "edit", tools: editTools() });
        b.el.setAttribute("data-typing", "");
      } });
    kit.add({ id: "doc-card", group: "Blocks", name: "Margin card", frame: "phone", panes: "two",
      helper: "SG.suggest.card(s) · SG.suggest.list(key) · add(key, {a, b, q, replacement, by}) · accept(key, id) · reject(key, id)",
      variants: ["a suggestion from a stakeholder: Accept, Reject", "a deletion from the StateGov check", "accepted"],
      demo: () => `<div class="doc-kit-cards">` +
        SG.suggest.card({ id: "k1", kind: "sg", q: "one hundred thousand", replacement: "fifty thousand", by: { name: "Organization A", org: "Water users" }, at: at(3), state: "open" }) +
        SG.suggest.card({ id: "k2", kind: "sg", q: "each quarter", replacement: "", by: { name: "StateGov check" }, at: at(1), state: "open" }) +
        SG.suggest.card({ id: "k3", kind: "sg", q: "Department", replacement: "Division", by: { name: "Pat Member" }, at: at(20), state: "accepted" }) + `</div>` });
  }
})();
