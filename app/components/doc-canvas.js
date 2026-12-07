/* SG.doc.canvas: the raised page that holds a document's text, read-only (bills) or editable (drafts).
   Usually made by SG.doc.mount (doc-shell.js); SG.doc.canvas(host, o) makes one on its own.

   Line DOM (the reader contract, shared with marks): .doc-lines > div.doc-ln[data-ln="<key>"], one block per line,
   the line's text directly inside it (an empty line holds a <br>). The number in the gutter is a CSS counter, or
   the line's data-n when it has one; it is never in the DOM text, so it cannot be selected, copied or read back.
   Anchors are marks' format: a = [lineKey, offset], b = [lineKey, offset], q = the words between them.

   API
     SG.doc.canvas(host, {text, lineKey, editable, label}) -> canvas
     canvas.el                         the page (article.doc-page); canvas.lines is the text root (.doc-lines)
     canvas.setText(text, {lineKey})   draw plain text; lineKey: array or fn(i, line) -> key | {key, n}; default 1..n
     canvas.getText()                  the plain text, lines joined by "\n" (never the numbers)
     canvas.setEditable(bool)          contenteditable on or off (editor behaviour: doc-editor.js)
     canvas.decorate(layer, ranges[])  paint [{a, b}] with the CSS Custom Highlight API; adds no DOM nodes.
                                       layers: catch, comment, suggest, find, hl-1, hl-2, hl-3, hl-4. [] clears
     canvas.showDiff(runs | null)      draw SG.doc._runs() output read-only as ins/del; null returns to the text
     canvas.scrollTo(anchor)           a line key, [key, off] or {a}: scroll its line into view and pulse it
     canvas.selection()                {a, b, q, rect} for the current selection inside the text (q exact, lines
                                       joined by "\n"), or null
     canvas.bubble([{id, label, icon, run(sel)}])   the actions shown over a selection ([] hides the bubble)
     canvas.on(event, fn)              events: change {text} (600ms after the last edit), select (sel | null),
                                       save {text} (Cmd/Ctrl+S), history {canUndo, canRedo}; returns an
                                       unsubscribe. Each also fires as a DOM CustomEvent "doc:<event>" on canvas.el
     canvas.undo(), canvas.redo()      one step of the editor's own history (false when there is none)
     canvas.canUndo(), canvas.canRedo()
     canvas.destroy()
   Copying from the canvas puts the plain text of the selection on the clipboard, lines joined by "\n". */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const doc = (SG.doc = SG.doc || {});
  const LAYERS = ["catch", "comment", "suggest", "find", "hl-1", "hl-2", "hl-3", "hl-4"];
  const HL = typeof CSS !== "undefined" && !!CSS.highlights && typeof Highlight === "function";
  doc.highlights = HL;
  doc.LAYERS = LAYERS;
  /* word runs between two texts, [{tag: "" | "del" | "ins", text}]: the same word alignment (common ends first, then a bounded table; past the bound, one changed stretch) */
  doc._runs = (before, after) => {
    const words = (t) => String(t).match(/\s+|\S+/g) || [];
    const a = words(before), b = words(after), out = [];
    const put = (tag, w) => { if (!w) return; const l = out[out.length - 1]; if (l && l.tag === tag) l.text += w; else out.push({ tag, text: w }); };
    let s = 0, e = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s++;
    while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
    const L = a.slice(s, a.length - e), R = b.slice(s, b.length - e);
    put("", a.slice(0, s).join(""));
    if (L.length && R.length && (L.length + 1) * (R.length + 1) <= 250000) {
      const w = R.length + 1, T = new Uint32Array((L.length + 1) * w);
      for (let i = L.length - 1; i >= 0; i--) for (let j = R.length - 1; j >= 0; j--) T[i * w + j] = L[i] === R[j] ? 1 + T[(i + 1) * w + j + 1] : Math.max(T[(i + 1) * w + j], T[i * w + j + 1]);
      let i = 0, j = 0;
      while (i < L.length && j < R.length) {
        if (L[i] === R[j]) { put("", L[i]); i++; j++; } else if (T[(i + 1) * w + j] >= T[i * w + j + 1]) put("del", L[i++]); else put("ins", R[j++]);
      }
      while (i < L.length) put("del", L[i++]);
      while (j < R.length) put("ins", R[j++]);
    } else { put("del", L.join("")); put("ins", R.join("")); }
    put("", a.slice(a.length - e).join(""));
    return out;
  };

  /* highlight names are global: one Highlight per layer holds the ranges of every canvas on the page */
  const painted = new Map();
  const repaint = (layer) => {
    if (!HL) return;
    const all = [];
    const per = painted.get(layer);
    if (per) per.forEach((rs) => all.push(...rs));
    const name = `doc-${layer}`;
    if (all.length) CSS.highlights.set(name, new Highlight(...all));
    else CSS.highlights.delete(name);
  };

  const squash = (s) => String(s || "").replace(/\s+/g, " ").trim();
  let seq = 0;

  doc.canvas = (host, o = {}) => {
    const id = ++seq;
    const page = document.createElement("article");
    page.className = "doc-page";
    page.setAttribute("data-doc-page", "");
    page.innerHTML = `<div class="doc-lines" data-doc-canvas data-verbatim role="document" tabindex="0" aria-label="${esc(o.label || "Document text")}"></div>`;
    const lines = page.firstElementChild;
    const subs = {};
    let text = "", keyed = false, lastLk = null, editable = false, diff = null, editor = null;
    const decos = {};
    let actions = [], bubbleEl = null, lastSel = null, selFrame = 0;

    const emit = (ev, detail) => {
      (subs[ev] || []).slice().forEach((fn) => { try { fn(detail); } catch (e) { console.error(e); } });
      try { page.dispatchEvent(new CustomEvent(`doc:${ev}`, { detail, bubbles: true })); } catch (e) { /* old engine */ }
    };

    const keyOf = (lk, i, line) => {
      const k = Array.isArray(lk) ? lk[i] : typeof lk === "function" ? lk(i, line) : null;
      if (k && typeof k === "object") return { key: String(k.key != null ? k.key : i + 1), n: k.n };
      return { key: k != null ? String(k) : String(i + 1), n: undefined };
    };
    const lineHTML = (body, k) =>
      `<div class="doc-ln" data-ln="${esc(k.key)}"${k.n != null ? ` data-n="${esc(k.n)}"` : ""}>${body || "<br>"}</div>`;
    const lineEls = () => [...lines.children].filter((c) => c.classList && c.classList.contains("doc-ln"));
    const lineText = (el) => el.textContent;
    const lineByKey = (key) => lineEls().find((l) => l.getAttribute("data-ln") === String(key)) || null;
    const lineOf = (node) => {
      let n = node && node.nodeType === 3 ? node.parentNode : node;
      while (n && n.parentNode !== lines) n = n.parentNode;
      return n && n.classList && n.classList.contains("doc-ln") ? n : null;
    };
    const offsetIn = (el, node, off) => {
      const r = document.createRange();
      r.setStart(el, 0);
      r.setEnd(node, off);
      return r.toString().length;
    };
    /* [text node, offset] for a character offset into a line */
    const pointAt = (el, off) => {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let pos = 0, last = null;
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        last = n;
        if (off <= pos + n.data.length) return [n, Math.max(0, off - pos)];
        pos += n.data.length;
      }
      return last ? [last, last.data.length] : [el, 0];
    };
    const rangeOf = (a, b) => {
      if (!a || !b) return null;
      const la = lineByKey(a[0]), lb = lineByKey(b[0]);
      if (!la || !lb) return null;
      try {
        const r = document.createRange();
        const [sn, so] = pointAt(la, +a[1] || 0), [en, eo] = pointAt(lb, +b[1] || 0);
        r.setStart(sn, so);
        r.setEnd(en, eo);
        return r.collapsed ? null : r;
      } catch (e) { return null; }
    };
    const applyLayer = (layer) => {
      if (!HL) return;
      const per = painted.get(layer) || new Map();
      painted.set(layer, per);
      const list = diff ? [] : (decos[layer] || []).map((x) => rangeOf(x.a, x.b)).filter(Boolean);
      if (list.length) per.set(id, list); else per.delete(id);
      repaint(layer);
    };
    const applyAll = () => Object.keys(decos).forEach(applyLayer);

    const draw = (t, lk) => {
      text = String(t == null ? "" : t).replace(/\r\n?/g, "\n");
      keyed = lk != null;
      lastLk = lk == null ? null : lk;
      const ls = text.split("\n");
      lines.innerHTML = ls.map((l, i) => lineHTML(esc(l), keyOf(lk, i, l))).join("");
      applyAll();
    };

    const api = {
      el: page,
      lines,
      setText(t, opt = {}) {
        if (diff) { diff = null; lines.removeAttribute("data-diff"); }
        draw(t, opt.lineKey);
        api.setEditable(editable);
        if (editor && editable) editor.reset();
        return api;
      },
      getText() {
        if (diff || !editable) return text;
        return lineEls().map(lineText).join("\n");
      },
      setEditable(on) {
        editable = !!on;
        const live = editable && !diff;
        if (live) {
          lines.setAttribute("contenteditable", "true");
          lines.setAttribute("role", "textbox");
          lines.setAttribute("aria-multiline", "true");
        } else {
          /* read-only, the text stays one tab stop so the keyboard can reach and scroll it */
          lines.removeAttribute("contenteditable");
          lines.setAttribute("role", "document");
          lines.removeAttribute("aria-multiline");
        }
        page.toggleAttribute("data-editable", live);
        if (live && !editor && doc._editor) editor = doc._editor(api);
        if (editor) editor.enable(live);
        return api;
      },
      decorate(layer, ranges) {
        if (!LAYERS.includes(layer)) return 0;
        decos[layer] = (Array.isArray(ranges) ? ranges : []).filter((x) => x && x.a && x.b);
        applyLayer(layer);
        return decos[layer].length;
      },
      showDiff(runs) {
        if (!runs) {
          if (!diff) return api;
          diff = null;
          lines.removeAttribute("data-diff");
          draw(text, lastLk);
          api.setEditable(editable);
          return api;
        }
        if (!diff) text = api.getText();
        diff = runs;
        const rows = [[]];
        (Array.isArray(runs) ? runs : []).forEach((r) => {
          String((r && r.text) || "").split("\n").forEach((p, j) => {
            if (j) rows.push([]);
            if (p) rows[rows.length - 1].push([p, r.tag === "ins" || r.tag === "del" ? r.tag : ""]);
          });
        });
        lines.removeAttribute("contenteditable");
        lines.setAttribute("role", "document");
        lines.removeAttribute("aria-multiline");
        page.removeAttribute("data-editable");
        if (editor) editor.enable(false);
        lines.setAttribute("data-diff", "");
        lines.innerHTML = rows.map((segs, i) => lineHTML(segs.map(([t, tag]) => (tag ? `<${tag}>${esc(t)}</${tag}>` : esc(t))).join(""), { key: String(i + 1) })).join("");
        Object.keys(decos).forEach(applyLayer);
        return api;
      },
      scrollTo(anchor) {
        const key = anchor == null ? null : typeof anchor === "object" ? (Array.isArray(anchor) ? anchor[0] : anchor.a && anchor.a[0]) : anchor;
        const el = key != null ? lineByKey(key) : null;
        if (!el) return false;
        const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
        el.removeAttribute("data-pulse");
        void el.offsetWidth;
        el.setAttribute("data-pulse", "");
        setTimeout(() => el.removeAttribute("data-pulse"), 1600);
        return true;
      },
      selection() {
        const x = selParts();
        if (!x) return null;
        const { s0, s1, parts, r } = x;
        /* the exact words, line breaks kept, so an accept can never match a one-line look-alike */
        const q = parts.join("\n");
        if (!squash(q)) return null;
        const b = r.getBoundingClientRect();
        return {
          a: [s0[0].getAttribute("data-ln"), s0[1]],
          b: [s1[0].getAttribute("data-ln"), s1[1]],
          q,
          rect: { x: b.x, y: b.y, top: b.top, left: b.left, right: b.right, bottom: b.bottom, width: b.width, height: b.height },
        };
      },
      bubble(list) {
        actions = (Array.isArray(list) ? list : []).filter((a) => a && a.id && typeof a.run === "function");
        if (!bubbleEl) {
          bubbleEl = document.createElement("div");
          bubbleEl.className = "doc-bubble";
          bubbleEl.setAttribute("role", "toolbar");
          bubbleEl.setAttribute("aria-label", "Selected text");
          bubbleEl.hidden = true;
          bubbleEl.addEventListener("mousedown", (e) => e.preventDefault());
          bubbleEl.addEventListener("click", (e) => {
            const b = e.target.closest("[data-bubble]");
            const act = b && actions.find((x) => x.id === b.getAttribute("data-bubble"));
            if (!act) return;
            const sel = lastSel || api.selection();
            bubbleEl.hidden = true;
            try { act.run(sel); } catch (err) { console.error(err); }
          });
          page.appendChild(bubbleEl);
        }
        bubbleEl.innerHTML = actions.map((a) => `<button type="button" class="doc-bubble-b" data-bubble="${esc(a.id)}" title="${esc(a.label)}"` +
          `${a.icon ? ` aria-label="${esc(a.label)}">${ui.icon(a.icon)}` : ">"}<span>${esc(a.label)}</span></button>`).join("");
        placeBubble(lastSel);
        return api;
      },
      on(ev, fn) {
        (subs[ev] = subs[ev] || []).push(fn);
        return () => { subs[ev] = (subs[ev] || []).filter((f) => f !== fn); };
      },
      destroy() {
        if (editor) editor.destroy();
        document.removeEventListener("selectionchange", onSel);
        Object.keys(decos).forEach((l) => { decos[l] = []; applyLayer(l); });
        page.remove();
      },
      undo: () => !!(editor && editor.undo()),
      redo: () => !!(editor && editor.redo()),
      canUndo: () => !!(editor && editable && !diff && editor.canUndo()),
      canRedo: () => !!(editor && editable && !diff && editor.canRedo()),
      /* internal, for doc-editor.js */
      _emit: emit,
      /* live Range objects follow the edit on their own; the caller re-decorates from fresh anchors when it needs to */
      _edited() {},
      defaultKeys: () => !keyed,
      /* put the caret at [lineKey, offset] (editable only) */
      _caret(at) {
        const l = at && lineByKey(at[0]);
        if (!l || !editable || diff) return false;
        try {
          if (document.activeElement !== lines) lines.focus({ preventScroll: true });
          const [n, off] = pointAt(l, +at[1] || 0);
          const r = document.createRange();
          r.setStart(n, off);
          r.collapse(true);
          const s = getSelection();
          s.removeAllRanges();
          s.addRange(r);
          return true;
        } catch (e) { return false; }
      },
      flush() { if (editor) editor.flush(); },
      /* type text at the caret through the editor, one undo step (editable only) */
      _insert(text) { return !!(editor && editable && !diff && editor.insert(text)); },
    };

    /* the selection inside the text as line elements, offsets and the text of each line's part */
    function selParts() {
      const s = typeof getSelection === "function" ? getSelection() : null;
      if (!s || !s.rangeCount) return null;
      const r = s.getRangeAt(0);
      if (r.collapsed || !lines.contains(r.startContainer) || !lines.contains(r.endContainer)) return null;
      const ls = lineEls();
      const at = (node, off, end) => {
        if (node === lines) {
          const el = end ? ls[Math.max(0, off - 1)] : ls[Math.min(off, ls.length - 1)];
          return el ? [el, end ? lineText(el).length : 0] : null;
        }
        const el = lineOf(node);
        return el ? [el, offsetIn(el, node, off)] : null;
      };
      const s0 = at(r.startContainer, r.startOffset, false), s1 = at(r.endContainer, r.endOffset, true);
      if (!s0 || !s1) return null;
      const i = ls.indexOf(s0[0]), j = ls.indexOf(s1[0]);
      if (i < 0 || j < i) return null;
      const parts = [];
      for (let k = i; k <= j; k++) {
        const t = lineText(ls[k]);
        parts.push(t.slice(k === i ? s0[1] : 0, k === j ? s1[1] : t.length));
      }
      return { s0, s1, parts, r };
    }
    /* copy and cut give the plain text: lines joined by "\n", never a line number */
    const onCopy = (e) => {
      const x = selParts();
      if (!x || !e.clipboardData) return;
      e.preventDefault();
      e.clipboardData.setData("text/plain", x.parts.join("\n"));
      if (e.type === "cut" && editable && !diff) document.execCommand("delete");
    };
    lines.addEventListener("copy", onCopy);
    lines.addEventListener("cut", onCopy);

    const placeBubble = (sel) => {
      if (!bubbleEl) return;
      if (!sel || !actions.length || diff) { bubbleEl.hidden = true; return; }
      bubbleEl.hidden = false;
      const pr = page.getBoundingClientRect();
      const k = page.offsetWidth ? pr.width / page.offsetWidth : 1;
      const bw = bubbleEl.offsetWidth, bh = bubbleEl.offsetHeight;
      const x = (sel.rect.left + sel.rect.width / 2 - pr.left) / k - bw / 2;
      let y = (sel.rect.top - pr.top) / k - bh - 8;
      if (y < 0) y = (sel.rect.bottom - pr.top) / k + 8;
      bubbleEl.style.left = `${Math.round(Math.max(4, Math.min(page.offsetWidth - bw - 4, x)))}px`;
      bubbleEl.style.top = `${Math.round(y)}px`;
    };
    const onSel = () => {
      if (selFrame) return;
      selFrame = requestAnimationFrame(() => {
        selFrame = 0;
        const sel = api.selection();
        if (!sel && !lastSel) return;
        if (sel && lastSel && sel.q === lastSel.q && sel.a[1] === lastSel.a[1] && sel.a[0] === lastSel.a[0]) return;
        lastSel = sel;
        placeBubble(sel);
        emit("select", sel);
      });
    };
    document.addEventListener("selectionchange", onSel);

    draw(o.text || "", o.lineKey);
    if (o.editable) api.setEditable(true);
    if (host) host.appendChild(page);
    return api;
  };
})();
