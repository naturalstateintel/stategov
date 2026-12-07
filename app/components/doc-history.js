/* SG.doc.history: the History panel definition (versions newest first; replaces the Changes tab, the release picker
   and the frozen guest copy). Selecting a version hands it to onView, which shows it in the canvas read-only; the
   panel itself never holds document text.

   API
     SG.doc.history({versions(), onView(v), onRestore(v), onCompare(v)}) -> panel definition
       versions() -> [{id, label, at, sent, current, by}]   sent: recipient count when the version went out
       returns {id: "history", label: "History", icon: "clock", key: "Mod+Alt+H", render(host), badge()}
       def.select(id) marks a version selected (and re-renders when open)
     With o.shell (or o.canvas) and versions that carry their text (v.text), the panel also works the canvas itself:
       View shows the version read-only in the canvas (selecting it again, or closing the panel, returns to the
       current text), Compare with current turns on Show changes against it, Restore puts its text back as the working
       copy (an editable canvas then fires "change", so autosave stores it). The callbacks still fire after. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const doc = (SG.doc = SG.doc || {});

  const when = (at) => {
    const t = Date.parse(at);
    if (!Number.isFinite(t)) return "";
    try { return SG.time.dateTime(t); } catch (e) { return new Date(t).toLocaleString(); }
  };
  const call = (fn, v) => { if (typeof fn === "function") { try { fn(v); } catch (e) { console.error(e); } } };

  doc.history = (o = {}) => {
    let sel = null, host = null, saved = null;
    const cv = () => (o.shell && o.shell.canvas) || o.canvas || null;
    const back = () => {
      const c = cv();
      if (!c || !saved) return;
      c.showDiff(null);
      c.setText(saved.text);
      c.setEditable(saved.editable);
      c.el.removeAttribute("data-version");
      saved = null;
    };
    const look = (v) => {
      const c = cv();
      if (!c) return;
      if (!v || v.text == null || v.current) { back(); return; }
      if (!saved) { c.flush(); saved = { text: c.getText(), editable: c.el.hasAttribute("data-editable") }; }
      c.showDiff(null);
      c.setText(String(v.text));
      c.setEditable(false);
      c.el.setAttribute("data-version", String(v.id));
    };
    const compare = (v) => {
      const c = cv();
      if (!c || v.text == null) return;
      /* the working copy is kept as for a look, so leaving the compare returns to it, editable as before */
      if (!saved) { c.flush(); saved = { text: c.getText(), editable: c.el.hasAttribute("data-editable") }; }
      c.showDiff(null);
      c.setText(saved.text);
      c.setEditable(false);
      c.el.removeAttribute("data-version");
      c.showDiff(SG.doc._runs(String(v.text), saved.text));
    };
    const restore = (v) => {
      const c = cv();
      if (!c || v.text == null) return;
      const was = saved ? saved.editable : c.el.hasAttribute("data-editable");
      back();
      c.showDiff(null);
      c.setText(String(v.text));
      c.setEditable(was);
      if (was) c._emit("change", { text: c.getText() });
      sel = null;
      draw();
    };
    /* o.shell may be set after the definition is made (the shell takes its panels at mount): hook it on first draw */
    let hooked = false;
    const hook = () => {
      if (hooked || !o.shell || !o.shell.panel || typeof o.shell.panel.onChange !== "function") return;
      hooked = true;
      o.shell.panel.onChange((id) => { if (id !== "history" && saved) { sel = null; back(); } });
    };
    const list = () => {
      let vs = [];
      try { vs = typeof o.versions === "function" ? o.versions() || [] : []; } catch (e) { console.error(e); }
      return vs.filter(Boolean).slice().sort((x, y) => (Date.parse(y.at) || 0) - (Date.parse(x.at) || 0));
    };
    const row = (v) => {
      const on = sel === String(v.id);
      const meta = [when(v.at), v.sent ? `Sent to ${+v.sent}` : "", v.by && v.by.name ? v.by.name : ""].filter(Boolean).join(" · ");
      return `<li class="doc-hist-i"${on ? " data-on" : ""} data-v="${esc(v.id)}">` +
        `<button type="button" class="doc-hist-b" data-hist-act="view" data-val="${esc(v.id)}" aria-pressed="${on}">` +
        `<span class="doc-hist-l">${esc(v.label || "Untitled version")}</span>` +
        (v.current ? `<span class="doc-hist-cur" data-ui>Current</span>` : "") +
        (meta ? `<span class="doc-hist-m">${esc(meta)}</span>` : "") + `</button>` +
        (on && !v.current ? `<div class="doc-hist-acts">` +
          ui.button("Restore this version", { kind: "secondary", size: "s", icon: "again", cls: "sg-clip", attrs: `data-hist-act="restore" data-val="${esc(v.id)}"` }) +
          ui.button("Compare with current", { kind: "quiet", size: "s", cls: "sg-clip", attrs: `data-hist-act="compare" data-val="${esc(v.id)}"` }) +
          `</div>` : "") + `</li>`;
    };
    /* the panel body is shared by every panel of a shell: draw only while it holds this one */
    const mine = () => !!host && (!host.hasAttribute("data-panel") || host.getAttribute("data-panel") === "history");
    const draw = () => {
      if (!mine()) return;
      const vs = list();
      host.innerHTML = vs.length ? `<ol class="doc-hist">${vs.map(row).join("")}</ol>` : `<p class="doc-empty" data-ui>No versions yet</p>`;
    };
    const onClick = (e) => {
      const b = e.target.closest("[data-hist-act]");
      if (!b || !mine()) return;
      const v = list().find((x) => String(x.id) === b.getAttribute("data-val"));
      if (!v) return;
      const act = b.getAttribute("data-hist-act");
      if (act === "view") {
        sel = sel === String(v.id) ? null : String(v.id);
        draw();
        const again = host.querySelector(`[data-hist-act="view"][data-val="${CSS.escape(String(v.id))}"]`);
        if (again) again.focus({ preventScroll: true });
        look(sel ? v : null);
        call(o.onView, sel ? v : null);
      } else if (act === "restore") { restore(v); call(o.onRestore, v); }
      else if (act === "compare") { compare(v); call(o.onCompare, v); }
    };
    return {
      id: "history",
      label: "History",
      icon: "clock",
      key: "Mod+Alt+H",
      render(h) {
        if (host !== h) { if (host) host.removeEventListener("click", onClick); host = h; host.addEventListener("click", onClick); }
        hook();
        draw();
      },
      badge: () => 0,
      select(id) { sel = id == null ? null : String(id); draw(); },
    };
  };
})();
