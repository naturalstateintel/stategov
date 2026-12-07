/* SG.suggest: suggested edits anchored to a passage, the way Docs and Word track a proposed change. Stakeholder
   wording and StateGov check fixes arrive as suggestions too, so every outside or automated change is previewed in the
   text and accepted or rejected by a person.

   Record (SG.store "doc_suggest" = {<key>: [records]}, key like "doc:<draftId>"):
     {id, kind: "sg", a: [line, offset], b: [line, offset], q, replacement, by: {id, name, org}, at, state}
     state: "open" | "accepted" | "rejected". a, b and q use the marks anchor format; on a draft the line is the
     canvas's default key, the 1-based line number.

   API
     SG.suggest.list(key)                          every record for key, in text order (filter on state yourself)
     SG.suggest.add(key, {a, b, q, replacement, by}) -> record
     SG.suggest.accept(key, id, text?)             -> the new text with the replacement applied, or null when the
                                                   words are no longer there (or moved and occur more than once). text defaults to SG.suggest.source(key)
     SG.suggest.reject(key, id)                    -> record
     SG.suggest.card(s)                            -> HTML for a margin card with Accept and Reject
                                                   ([data-sg-act="accept"|"reject"][data-val=id]; the caller wires them)
     SG.suggest.source(key, fn)                    register fn() -> current text, for accept without text
     SG.suggest.ranges(key)                        -> [{a, b}] of the open records, for canvas.decorate("suggest", ...)
     SG.suggest.fromDiff(key, before, after, {by}) -> records: each changed run of words between the two texts
                                                   becomes one suggestion anchored in before (a pure insertion takes
                                                   the word before it as its anchor, so it can be painted)
     SG.suggest.live(canvas, {key, by, base(), onAdd(records)}) -> {stop()}: Suggesting mode. On each pause
                                                   ("change") the typed edits become suggestions, the text returns
                                                   to base() and the open suggestions are painted
     SG.suggest.ask(sel, {key, by, from, onAdd(record)})   the "Suggest edit" form for a selection (a dialog on a
                                                   desktop, a sheet on a phone), prefilled with the selected words
     SG.suggest.action({key, by, onAdd})           -> the selection bubble's "Suggest edit" action for canvas.bubble
   Emits SG "suggest" {key} after every write. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const STORE = "doc_suggest";
  const S = (SG.suggest = SG.suggest || {});
  const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const arr = (v) => (Array.isArray(v) ? v : []);
  const sources = new Map();

  const all = () => obj(SG.store.get(STORE, {}));
  const write = (key, list) => {
    const m = all();
    m[key] = list;
    SG.store.set(STORE, m);
    SG.emit("suggest", { key });
  };
  const rid = () => "sg-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const num = (x) => { const n = parseInt(x, 10); return Number.isFinite(n) ? n : 0; };
  const byPlace = (x, y) => (num(x.a && x.a[0]) - num(y.a && y.a[0])) || ((x.a && x.a[1]) - (y.a && y.a[1])) || (Date.parse(x.at) - Date.parse(y.at));

  S.list = (key) => arr(all()[key]).filter((r) => r && r.kind === "sg").sort(byPlace);
  S.add = (key, x = {}) => {
    const r = {
      id: rid(), kind: "sg",
      a: Array.isArray(x.a) ? [String(x.a[0]), +x.a[1] || 0] : ["1", 0],
      b: Array.isArray(x.b) ? [String(x.b[0]), +x.b[1] || 0] : ["1", 0],
      q: String(x.q || ""), replacement: String(x.replacement == null ? "" : x.replacement),
      by: x.by && typeof x.by === "object" ? x.by : { id: "me", name: "You" },
      at: new Date().toISOString(), state: "open",
    };
    write(key, [...arr(all()[key]), r]);
    return r;
  };
  const setState = (key, id, state) => {
    const list = arr(all()[key]);
    const i = list.findIndex((r) => r && r.id === id);
    if (i < 0) return null;
    list[i] = { ...list[i], state, done: new Date().toISOString() };
    write(key, list);
    return list[i];
  };
  S.source = (key, fn) => { if (typeof fn === "function") sources.set(key, fn); else sources.delete(key); };

  /* character offset of [line, offset] in text, where line is the 1-based line number */
  const abs = (lines, at) => {
    const li = Math.max(0, Math.min(lines.length - 1, num(at[0]) - 1));
    let pos = 0;
    for (let k = 0; k < li; k++) pos += lines[k].length + 1;
    return pos + Math.max(0, Math.min(lines[li].length, +at[1] || 0));
  };
  S.accept = (key, id, text) => {
    const r = S.list(key).find((x) => x.id === id);
    if (!r || r.state !== "open") return null;
    let t = text;
    if (t == null && sources.has(key)) { try { t = sources.get(key)(); } catch (e) { t = null; } }
    if (t == null) return null;
    t = String(t);
    const lines = t.split("\n");
    let s = abs(lines, r.a), e = abs(lines, r.b);
    if (e < s || t.slice(s, e) !== r.q) {
      /* the anchor moved: take the quoted words only where they occur once, never a guess between two places */
      const i = r.q ? t.indexOf(r.q) : -1;
      if (i < 0 || t.indexOf(r.q, i + 1) >= 0) return null;
      s = i; e = i + r.q.length;
    }
    const out = t.slice(0, s) + r.replacement + t.slice(e);
    setState(key, id, "accepted");
    return out;
  };
  S.reject = (key, id) => setState(key, id, "rejected");

  S.ranges = (key) => S.list(key).filter((r) => r.state === "open").map((r) => ({ a: r.a, b: r.b }));

  /* [1-based line, offset] of a character offset in text */
  const at1 = (text, n) => {
    const ls = String(text).split("\n");
    for (let i = 0; i < ls.length; i++) { if (n <= ls[i].length) return [String(i + 1), n]; n -= ls[i].length + 1; }
    return [String(ls.length), ls[ls.length - 1].length];
  };
  const diffRuns = (before, after) => SG.doc._runs(before, after);
  S.fromDiff = (key, before, after, o = {}) => {
    before = String(before == null ? "" : before);
    after = String(after == null ? "" : after);
    if (before === after) return [];
    /* blocks of changed runs, in before (sa..ea) and after (sb..eb) coordinates; a gap of spaces alone joins two blocks */
    const blocks = [];
    let pa = 0, pb = 0, cur = null;
    const rs = diffRuns(before, after);
    rs.forEach((r, i) => {
      const t = String(r.text || "");
      if (!r.tag) {
        const join = cur && /^[ \t]+$/.test(t) && rs.slice(i + 1).some((x) => x.tag) && rs[i + 1] && rs[i + 1].tag;
        if (!join && cur) { blocks.push(cur); cur = null; }
        pa += t.length; pb += t.length;
        if (cur) { cur.ea = pa; cur.eb = pb; }
        return;
      }
      if (!cur) cur = { sa: pa, ea: pa, sb: pb, eb: pb };
      if (r.tag === "del") pa += t.length; else pb += t.length;
      cur.ea = pa; cur.eb = pb;
    });
    if (cur) blocks.push(cur);
    const by = o.by && typeof o.by === "object" ? o.by : undefined;
    return blocks.map((k) => {
      let { sa, ea } = k;
      let rep = after.slice(k.sb, k.eb);
      if (sa === ea) {
        /* a pure insertion: anchor on the word before it, or the word after it at the very start */
        let s = sa;
        while (s > 0 && /\s/.test(before[s - 1]) && before[s - 1] !== "\n") s--;
        while (s > 0 && !/\s/.test(before[s - 1])) s--;
        if (s < sa && before.slice(s, sa).trim()) { rep = before.slice(s, sa) + rep; sa = s; }
        else {
          let e = ea;
          while (e < before.length && /\s/.test(before[e]) && before[e] !== "\n") e++;
          while (e < before.length && !/\s/.test(before[e])) e++;
          rep += before.slice(ea, e);
          ea = e;
        }
      }
      if (!before.slice(sa, ea).trim() && !rep.trim()) {
        /* only spacing changed (a space became a line break, or lines joined): take in the words on both sides */
        let s = sa, e = ea;
        while (s > 0 && !/\s/.test(before[s - 1])) s--;
        while (e < before.length && !/\s/.test(before[e])) e++;
        rep = before.slice(s, sa) + rep + before.slice(ea, e);
        sa = s; ea = e;
      }
      const q = before.slice(sa, ea);
      if (q === rep) return null;
      return S.add(key, { a: at1(before, sa), b: at1(before, ea), q, replacement: rep, by });
    }).filter(Boolean);
  };

  S.live = (cv, o = {}) => {
    if (!cv || !o.key) return { stop() {} };
    const base = () => { try { return typeof o.base === "function" ? String(o.base()) : null; } catch (e) { return null; } };
    let b0 = base();
    if (b0 == null) b0 = cv.getText();
    const paint = () => cv.decorate("suggest", S.ranges(o.key));
    const off = cv.on("change", ({ text }) => {
      const b = base() != null ? base() : b0;
      if (text === b) return;
      const added = S.fromDiff(o.key, b, text, { by: o.by });
      cv.setText(b);
      paint();
      if (added.length && cv._caret) cv._caret(added[added.length - 1].b);
      if (typeof o.onAdd === "function") { try { o.onAdd(added); } catch (e) { console.error(e); } }
    });
    paint();
    return { stop() { cv.flush(); off(); } };
  };

  S.ask = (sel, o = {}) => {
    if (!sel || !o.key) return null;
    const fid = `doc-sgask-${Date.now().toString(36)}`;
    const html = `<form class="doc-sgask" data-sg-ask novalidate>` +
      `<p class="doc-card-q"><del>${esc(sel.q)}</del></p>` +
      `<label class="sg-form-l" for="${fid}">Replace with</label>` +
      `<textarea class="sg-textarea" id="${fid}" rows="3" data-sg-ask-in>${esc(sel.q)}</textarea>` +
      `<div class="doc-card-acts">` + ui.button("Suggest", { kind: "primary", size: "s", type: "submit", attrs: "data-sg-ask-go" }) +
      ui.button("Cancel", { kind: "quiet", size: "s", attrs: "data-close" }) + `</div></form>`;
    const rec = ui.sheet(html, { title: "Suggest edit", label: "Suggest edit", from: o.from, dialog: true, focus: "[data-sg-ask-in]" });
    const form = rec.panel.querySelector("[data-sg-ask]");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const v = String(form.querySelector("[data-sg-ask-in]").value || "");
      if (v === sel.q) { ui.closeLayer(rec); return; }
      const r = S.add(o.key, { a: sel.a, b: sel.b, q: sel.q, replacement: v, by: o.by });
      ui.closeLayer(rec);
      if (typeof o.onAdd === "function") { try { o.onAdd(r); } catch (err) { console.error(err); } }
    });
    return rec;
  };
  S.action = (o = {}) => ({ id: "suggest", label: "Suggest edit", icon: "amend", run: (sel) => S.ask(sel, o) });

  const when = (at) => { const t = Date.parse(at); if (!Number.isFinite(t)) return ""; try { return SG.time.date(t); } catch (e) { return ""; } };
  S.card = (s) => {
    if (!s) return "";
    const who = (s.by && s.by.name) || "Someone";
    const org = s.by && s.by.org ? s.by.org : "";
    const change = s.q && s.replacement ? `<del>${esc(s.q)}</del> <ins>${esc(s.replacement)}</ins>`
      : s.replacement ? `<span class="doc-card-k" data-ui>Add</span> <ins>${esc(s.replacement)}</ins>`
        : `<span class="doc-card-k" data-ui>Delete</span> <del>${esc(s.q)}</del>`;
    const open = s.state === "open";
    return `<article class="doc-card doc-card--sg" data-sg="${esc(s.id)}" data-state="${esc(s.state || "open")}">` +
      `<header class="doc-card-h"><span class="doc-card-who">${esc(who)}</span>` +
      (org ? `<span class="doc-card-org">${esc(org)}</span>` : "") +
      `<span class="doc-card-t">${esc(when(s.at))}</span></header>` +
      `<p class="doc-card-q">${change}</p>` +
      (open ? `<div class="doc-card-acts">` +
        ui.button("Accept", { kind: "primary", size: "s", icon: "check", cls: "sg-clip", attrs: `data-sg-act="accept" data-val="${esc(s.id)}"` }) +
        ui.button("Reject", { kind: "quiet", size: "s", icon: "x", cls: "sg-clip", attrs: `data-sg-act="reject" data-val="${esc(s.id)}"` }) + `</div>`
        : `<p class="doc-card-state" data-ui>${s.state === "accepted" ? "Accepted" : "Rejected"}</p>`) +
      `</article>`;
  };
})();
