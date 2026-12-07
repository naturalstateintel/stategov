/* SG.doc.panels: the one side panel beside a document (Comments, Checks, History, Outline, Review).
   One open at a time, 360px, closed by default; a bottom sheet when the document is phone-wide (doc.css).
   Usually made by SG.doc.mount (doc-shell.js), which hands it back as shell.panel.

   It cannot overflow by construction (PLAN 3.8): the shell grid is minmax(0, 1fr) minmax(0, 360px), the panel root is
   min-width 0, max-width 360, overflow-x clip, contain inline-size, overflow-wrap anywhere, and every direct child of
   its body gets min-width 0 (doc.css). Inside a panel, white-space: nowrap is allowed only on .sg-clip (or inside one).
   Never render document text, a diff or a frozen copy inside a panel: versions and previews open in the canvas.

   API
     SG.doc.panels(host) -> panel
     panel.register({id, label, icon, render(host), badge()})   render fills host (or returns HTML); badge() -> number
     panel.open(id)     render and show it (true), or false when no such panel
     panel.close()      hide the open panel
     panel.current()    the open panel's id, or null
     panel.refresh(id?) render the open panel again (only when it is id, if given)
     panel.list()       the registered definitions, in order
     panel.onChange(fn) fn(id | null) after every open or close; returns an unsubscribe
     panel.el           the aside */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const doc = (SG.doc = SG.doc || {});
  let seq = 0;

  doc.panels = (host) => {
    const uid = `doc-panel-${++seq}`;
    const el = document.createElement("aside");
    el.className = "doc-panel";
    el.id = uid;
    el.hidden = true;
    el.tabIndex = -1;
    el.setAttribute("data-doc-panel", "");
    el.setAttribute("aria-labelledby", `${uid}-t`);
    el.innerHTML = `<span class="doc-panel-grab" aria-hidden="true"></span>` +
      `<header class="doc-panel-h"><h2 class="doc-panel-t sg-clip" id="${uid}-t"></h2>` +
      ui.button("Close panel", { kind: "quiet", size: "s", icon: "x", iconOnly: true, cls: "sg-clip", attrs: "data-doc-panel-close" }) +
      `</header><div class="doc-panel-b" data-doc-panel-body></div>`;
    const title = el.querySelector(".doc-panel-t");
    const body = el.querySelector("[data-doc-panel-body]");
    const defs = [];
    const subs = new Set();
    let cur = null;

    const notify = () => subs.forEach((fn) => { try { fn(cur); } catch (e) { console.error(e); } });
    const draw = (def) => {
      title.textContent = def.label || def.id;
      body.innerHTML = "";
      body.setAttribute("data-panel", def.id);
      try {
        const out = typeof def.render === "function" ? def.render(body) : "";
        if (typeof out === "string") body.innerHTML = out;
      } catch (e) {
        console.error(`doc panel ${def.id}:`, e);
        body.innerHTML = `<p class="doc-empty">This panel could not be drawn.</p>`;
      }
    };

    const api = {
      el,
      register(def) {
        if (!def || !def.id) return api;
        const i = defs.findIndex((d) => d.id === def.id);
        if (i >= 0) defs[i] = def; else defs.push(def);
        if (cur === def.id) draw(def);
        return api;
      },
      open(id) {
        const def = defs.find((d) => d.id === id);
        if (!def) return false;
        cur = id;
        draw(def);
        el.hidden = false;
        el.setAttribute("data-open", id);
        notify();
        try { el.focus({ preventScroll: true }); } catch (e) { /* detached */ }
        return true;
      },
      close() {
        if (cur == null) return;
        cur = null;
        el.hidden = true;
        el.removeAttribute("data-open");
        body.innerHTML = "";
        body.setAttribute("data-panel", "");
        notify();
      },
      current: () => cur,
      refresh(id) {
        if (cur == null || (id && id !== cur)) return;
        const def = defs.find((d) => d.id === cur);
        if (def) draw(def);
      },
      list: () => defs.slice(),
      onChange(fn) { subs.add(fn); return () => subs.delete(fn); },
    };

    el.addEventListener("click", (e) => { if (e.target.closest("[data-doc-panel-close]")) api.close(); });
    el.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      api.close();
    });
    if (host) host.appendChild(el);
    return api;
  };
})();
