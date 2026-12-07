/* Editor behaviour for the document canvas (components/doc-canvas.js). Internal: the canvas calls
   SG.doc._editor(canvas) when it turns editable; nothing else should.

   The model is plain text, one block per line (div.doc-ln). This file keeps it that way while the reader types:
     - typing and deleting stay native (so IME, spellcheck and the platform caret work); Enter, Shift+Enter and
       paste are done here on the model, so every engine makes the same one-block-per-line DOM
     - paste is plain text only; drop is refused
     - undo and redo are this file's own stack of text snapshots with the caret (Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z,
       Ctrl+Y, the browser's Edit menu through beforeinput, and canvas.undo() / canvas.redo() for the bar).
       Typing runs merge into one step until a pause, a caret move or a different kind of edit
     - a restore rewrites only the lines that differ; the text root and unchanged line nodes stay
     - IME safe: nothing is normalised, recorded or emitted while a composition is open
     - autosave: "change" fires 600ms after the last edit, with the whole text
     - Cmd/Ctrl+S fires any pending "change", then "save" (the caller cuts a named version)
     - "history" fires with {canUndo, canRedo} after every step
   After an edit the lines are renumbered (data-ln = 1..n) when the canvas uses its default keys.

   SG.doc._pin(el) keeps a bottom toolbar above the on-screen keyboard (visualViewport); returns an unpin function. */
(function () {
  "use strict";
  const SG = window.SG;
  const doc = (SG.doc = SG.doc || {});
  const AUTOSAVE_MS = 600;
  const MERGE_MS = 1000;
  const HMAX = 300;
  const isMod = (e) => (e.metaKey || e.ctrlKey) && !e.altKey;
  const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
  const keyIs = (e, ch) => e.code === `Key${ch.toUpperCase()}` || String(e.key || "").toLowerCase() === ch;

  doc._editor = (cv) => {
    const el = cv.lines;
    let timer = 0, composing = false, enabled = false;
    let hist = [], at = -1, lastKind = "", lastAt = 0, pre = null;

    const lineEls = () => [...el.children];
    const textNow = () => lineEls().map((l) => l.textContent).join("\n");

    /* ---------- caret as [line index, offset] pairs ---------- */
    const lineIndexOf = (node) => {
      let n = node && node.nodeType === 3 ? node.parentNode : node;
      while (n && n.parentNode !== el) n = n.parentNode;
      return n ? lineEls().indexOf(n) : -1;
    };
    const pointOf = (node, off) => {
      if (node === el) {
        const ls = lineEls();
        if (!ls.length) return [0, 0];
        return off >= ls.length ? [ls.length - 1, ls[ls.length - 1].textContent.length] : [off, 0];
      }
      const i = lineIndexOf(node);
      if (i < 0) return null;
      const r = document.createRange();
      r.setStart(lineEls()[i], 0);
      r.setEnd(node, off);
      return [i, r.toString().length];
    };
    const caret = () => {
      const s = getSelection();
      if (!s || !s.rangeCount) return null;
      const r = s.getRangeAt(0);
      if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return null;
      const a = pointOf(r.startContainer, r.startOffset), b = pointOf(r.endContainer, r.endOffset);
      return a && b ? { s: a, e: b } : null;
    };
    const nodeAt = (line, off) => {
      const w = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      let pos = 0, last = null;
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        last = n;
        if (off <= pos + n.data.length) return [n, Math.max(0, off - pos)];
        pos += n.data.length;
      }
      return last ? [last, last.data.length] : [line, 0];
    };
    const place = (c, focus) => {
      if (!c) return;
      const ls = lineEls();
      if (!ls.length) return;
      const pt = (p) => { const i = Math.max(0, Math.min(ls.length - 1, p[0])); return nodeAt(ls[i], Math.max(0, Math.min(ls[i].textContent.length, p[1]))); };
      try {
        if (focus && document.activeElement !== el) el.focus({ preventScroll: true });
        const r = document.createRange();
        const [sn, so] = pt(c.s), [en, eo] = pt(c.e || c.s);
        r.setStart(sn, so);
        r.setEnd(en, eo);
        const s = getSelection();
        s.removeAllRanges();
        s.addRange(r);
      } catch (e) { /* the line went away */ }
    };
    const abs = (text, p) => {
      const ls = text.split("\n");
      let n = 0;
      for (let i = 0; i < p[0] && i < ls.length; i++) n += ls[i].length + 1;
      return n + Math.min(p[1], (ls[p[0]] || "").length);
    };
    const rel = (text, n) => {
      const ls = text.split("\n");
      for (let i = 0; i < ls.length; i++) {
        if (n <= ls[i].length) return [i, n];
        n -= ls[i].length + 1;
      }
      return [ls.length - 1, ls[ls.length - 1].length];
    };

    /* ---------- the DOM: one div.doc-ln per line ---------- */
    const fill = (line, t) => { if (t) line.textContent = t; else line.innerHTML = "<br>"; };
    const normalize = () => {
      for (const n of [...el.childNodes]) {
        if (n.nodeType === 1 && n.tagName === "DIV") {
          if (!n.classList.contains("doc-ln")) n.className = "doc-ln";
          continue;
        }
        if (n.nodeType === 3 && !n.data) { n.remove(); continue; }
        const d = document.createElement("div");
        d.className = "doc-ln";
        el.insertBefore(d, n);
        d.appendChild(n);
      }
      el.querySelectorAll(".doc-ln > div").forEach((inner) => {
        const line = inner.parentElement;
        line.after(inner);
        inner.className = "doc-ln";
      });
      if (!el.firstElementChild) el.innerHTML = '<div class="doc-ln"><br></div>';
      if (cv.defaultKeys()) {
        lineEls().forEach((c, i) => {
          const k = String(i + 1);
          if (c.getAttribute("data-ln") !== k) c.setAttribute("data-ln", k);
          if (c.hasAttribute("data-n")) c.removeAttribute("data-n");
        });
      }
    };
    /* rewrite only the lines that differ from text; unchanged line nodes (and ranges painted on them) stay */
    const write = (text) => {
      const want = String(text).split("\n");
      const have = lineEls();
      let p = 0;
      while (p < want.length && p < have.length && have[p].textContent === want[p]) p++;
      let s = 0;
      while (s < want.length - p && s < have.length - p && have[have.length - 1 - s].textContent === want[want.length - 1 - s]) s++;
      const oldMid = have.slice(p, have.length - s), newMid = want.slice(p, want.length - s);
      const ref = s ? have[have.length - s] : null;
      newMid.forEach((t, i) => {
        if (i < oldMid.length) { if (oldMid[i].textContent !== t || !oldMid[i].firstChild) fill(oldMid[i], t); return; }
        const d = document.createElement("div");
        d.className = "doc-ln";
        if (!cv.defaultKeys()) d.setAttribute("data-ln", `n${Date.now().toString(36)}${i}`);
        fill(d, t);
        el.insertBefore(d, ref);
      });
      oldMid.slice(newMid.length).forEach((l) => l.remove());
      normalize();
    };

    /* ---------- undo and redo ---------- */
    const tellHistory = () => cv._emit("history", { canUndo: at > 0, canRedo: at < hist.length - 1 });
    const reset = () => {
      hist = [{ text: textNow(), caret: null, pre: null }];
      at = 0;
      lastKind = "";
      pre = null;
      tellHistory();
    };
    const same = (a, b) => !!a && !!b && a.s[0] === b.s[0] && a.s[1] === b.s[1] && a.e[0] === b.e[0] && a.e[1] === b.e[1];
    const record = (kind) => {
      const text = textNow();
      const c = caret();
      if (at >= 0 && hist[at].text === text) { hist[at].caret = c; pre = null; return; }
      const now = Date.now();
      const top = hist[at];
      const merge = at > 0 && at === hist.length - 1 && kind === lastKind && (kind === "type" || kind === "del") &&
        now - lastAt < MERGE_MS && (!pre || same(pre, top.caret));
      if (merge) { top.text = text; top.caret = c; }
      else {
        if (top && pre) top.pre = pre;
        hist.length = at + 1;
        hist.push({ text, caret: c, pre: null });
        if (hist.length > HMAX) hist.shift();
        at = hist.length - 1;
      }
      lastKind = kind;
      lastAt = now;
      pre = null;
      tellHistory();
    };
    const restore = (state, c) => {
      write(state.text);
      place(c, true);
      lastKind = "";
      pre = null;
      schedule();
      tellHistory();
    };
    const undo = () => {
      if (!enabled || composing || at <= 0) return false;
      const from = hist[at];
      at -= 1;
      const to = hist[at];
      restore(to, to.pre || from.caret || to.caret);
      return true;
    };
    const redo = () => {
      if (!enabled || composing || at >= hist.length - 1) return false;
      at += 1;
      restore(hist[at], hist[at].caret);
      return true;
    };

    /* ---------- edits ---------- */
    const flush = () => {
      if (!timer) return;
      clearTimeout(timer);
      timer = 0;
      cv._emit("change", { text: cv.getText() });
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { timer = 0; cv._emit("change", { text: cv.getText() }); }, AUTOSAVE_MS);
    };
    const edited = (kind) => {
      if (composing) return;
      normalize();
      cv._edited();
      record(kind);
      schedule();
    };
    /* replace the selection with ins on the model, redraw the lines that changed and put the caret after it */
    const replaceSel = (ins, kind) => {
      const c = caret();
      if (!c) return false;
      if (at >= 0 && !pre) pre = c;
      const text = textNow();
      const a = abs(text, c.s), b = abs(text, c.e);
      const next = text.slice(0, Math.min(a, b)) + ins + text.slice(Math.max(a, b));
      write(next);
      const p = rel(next, Math.min(a, b) + ins.length);
      place({ s: p, e: p });
      edited(kind);
      return true;
    };

    const kindOf = (t) => (t === "insertText" || t === "insertReplacementText" ? "type"
      : /^delete(Content|Word|Soft|Hard)/.test(t || "") ? "del" : "other");
    let pendingKind = "other";
    const onBeforeInput = (e) => {
      if (e.inputType === "historyUndo") { e.preventDefault(); undo(); return; }
      if (e.inputType === "historyRedo") { e.preventDefault(); redo(); return; }
      if (e.isComposing || composing) return;
      if (e.inputType === "insertParagraph" || e.inputType === "insertLineBreak") { e.preventDefault(); replaceSel("\n", "other"); return; }
      if (e.inputType === "insertFromDrop") { e.preventDefault(); return; }
      pendingKind = kindOf(e.inputType);
      pre = caret();
    };
    const onInput = (e) => { edited(e && e.inputType ? kindOf(e.inputType) : pendingKind); };
    const onCompStart = () => { composing = true; pre = pre || caret(); };
    const onCompEnd = () => { composing = false; edited("other"); };
    const onKey = (e) => {
      if (e.isComposing || composing) return;
      if (isMod(e) && keyIs(e, "z")) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (!MAC && e.ctrlKey && !e.altKey && !e.shiftKey && keyIs(e, "y")) { e.preventDefault(); redo(); return; }
      if (isMod(e) && !e.shiftKey && keyIs(e, "s")) {
        e.preventDefault();
        /* the pending edit goes out first, so a caller that ignores Save still gets it */
        flush();
        cv._emit("save", { text: cv.getText() });
        return;
      }
      if (e.key === "Enter" && !isMod(e)) { e.preventDefault(); replaceSel("\n", "other"); }
    };
    const onPaste = (e) => {
      const dt = e.clipboardData;
      if (!dt) return;
      e.preventDefault();
      replaceSel((dt.getData("text/plain") || "").replace(/\r\n?/g, "\n"), "other");
    };
    const onDrop = (e) => { e.preventDefault(); };

    const api = {
      enable(on) {
        on = !!on;
        if (on === enabled) return;
        enabled = on;
        const m = on ? "addEventListener" : "removeEventListener";
        el[m]("beforeinput", onBeforeInput);
        el[m]("input", onInput);
        el[m]("compositionstart", onCompStart);
        el[m]("compositionend", onCompEnd);
        el[m]("keydown", onKey);
        el[m]("paste", onPaste);
        el[m]("drop", onDrop);
        if (on) { normalize(); if (!hist.length || hist[at].text !== textNow()) reset(); else tellHistory(); }
        else { clearTimeout(timer); composing = false; }
      },
      undo,
      redo,
      /* type text at the caret as one undoable step (Add section) */
      insert: (text) => enabled && !composing && replaceSel(String(text), "other"),
      canUndo: () => enabled && at > 0,
      canRedo: () => enabled && at < hist.length - 1,
      /* new text from outside (setText): a fresh history */
      reset,
      /* write the pending autosave now (route change, destroy) */
      flush,
      destroy() { api.flush(); api.enable(false); },
    };
    return api;
  };

  /* keep a bottom bar above the on-screen keyboard: lift it by however much of the layout viewport the
     keyboard covers. Works for a fixed bar and for one in the page flow. */
  doc._pin = (bar) => {
    const vv = window.visualViewport;
    if (!bar || !vv) return () => {};
    let frame = 0, dy = 0;
    const set = () => {
      frame = 0;
      if (!bar.isConnected || bar.hidden) { if (dy) { dy = 0; bar.style.transform = ""; } return; }
      const r = bar.getBoundingClientRect();
      const base = r.bottom - dy;
      const bottom = vv.offsetTop + vv.height;
      const next = Math.min(0, Math.round(bottom - base));
      if (next === dy) return;
      dy = next;
      bar.style.transform = dy ? `translateY(${dy}px)` : "";
    };
    const go = () => { if (!frame) frame = requestAnimationFrame(set); };
    vv.addEventListener("resize", go);
    vv.addEventListener("scroll", go);
    go();
    return () => {
      vv.removeEventListener("resize", go);
      vv.removeEventListener("scroll", go);
      if (frame) cancelAnimationFrame(frame);
      bar.style.transform = "";
    };
  };
})();
