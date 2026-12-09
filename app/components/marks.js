/* Marks: highlights and comment threads on any document canvas (a bill's text, a draft, a kit sample), the way a shared
   document works (Tal, Nov 19: "more akin to google docs, in terms of the markup and collab features").

   M.attach(shell or canvas, key) paints the marks as canvas decorations. Select any run of the text: the canvas
   bubble offers four highlight colors and Comment. A comment opens a thread in the Comments panel (level with its
   words when the document is wide, a list narrower, the panel's sheet on the phone) that anyone in the organization
   can reply to and resolve. Clicking marked words opens their thread or their highlight.

   Records (SG.store "bill_marks", the reader's own, keyed by id):
     hl  a highlight          {kind, bill, ver, a:[line, offset], b:[line, offset], q, color}
     cm  a comment (thread)   {kind, bill, ver, a, b, q, text}
     re  a reply              {kind, bill, of, text}
     st  resolved or not      {kind, bill, of, done}   one per person per thread; the latest one counts
   W106M: a comment on the whole bill (or document) has no place in the text: {kind: "cm", scope: "bill", a: null, b: null,
   q: ""}. It syncs, replies, resolves, edits and deletes like any other thread, leads the Comments list, and paints no
   words.
   Every record carries by {id, name} and at; an edit adds ed. A line is the printed "page-line" ("2-14"); the offset
   counts characters into that line's text. q is the marked words, so a mark whose words are no longer at its place
   (the version's text was replaced) is listed, never painted on the wrong words.

   In an organization, core/workspace.js keeps each person's records on the platform as notes "mk|<user>|<id>" the
   whole organization reads, and everyone else's land in SG.store "org_marks". Signed out or on a personal account they
   stay on this device. A viewer reads every mark and adds none.

   Outside reviewers (Esther, ASU, issue 89: "see the comments the other people have made"): the comments people left
   from a review link (SG.lane.feedback.billComments, the same answers #/feedback lists) ride in the same Comments panel
   beside the members' threads, read only: an "Outside reviewer" mark, who, their stance, when, where (page and line,
   section, or the whole bill), the bill's words they pointed at and their comment. Their lines carry a slate rule on the
   canvas (.doc-ln[data-ext]); clicking one opens its comment, and a comment's place opens its line. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const M = ((SG.lane = SG.lane || {}).marks = {});
  const MINE = "bill_marks", ORG = "org_marks";
  const SRC = "setting:bill-review";
  const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const arr = (v) => (Array.isArray(v) ? v : []);
  M.COLORS = [["yellow", "Yellow"], ["green", "Green"], ["blue", "Blue"], ["pink", "Pink"]];

  /* ---------- who ---------- */
  const WS = () => { const w = SG.workspace; try { return w && w.isOrg() ? w : null; } catch (e) { return null; } };
  M.me = () => {
    const w = WS(), me = w && w.me();
    return { id: me ? `u:${me.user_id}` : "me", name: (SG.account && SG.account.name) || "You" };
  };
  M.canWrite = () => { const w = WS(); return !w || w.canWrite() || (typeof w.canMarkup === "function" && w.canMarkup()); };
  M.orgName = () => { const w = WS(); return w ? w.orgName() : ""; };
  /* W106H: from the name, else an email's part before the @ only (never its domain), the same as feedback.js F.initials */
  const initialsOf = (name) => {
    const pick = (w) => (String(w).match(/[\p{L}\p{N}]/u) || [""])[0];
    const nm = String(name || "").trim();
    const ws = (nm.includes("@") ? nm.split("@")[0].split(/[._+-]+/) : nm.replace(/\(.*?\)/g, " ").split(/\s+/)).map(pick).filter(Boolean);
    return (ws.length > 1 ? ws[0] + ws[ws.length - 1] : ws[0] || "?").toUpperCase();
  };
  const isMe = (by) => !!by && (by.id === M.me().id || by.id === "me");

  /* ---------- the records ---------- */
  const mine = () => obj(SG.store.get(MINE, {}));
  const theirs = () => arr(SG.store.get(ORG, []));
  const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const byAt = (x, y) => Date.parse(x.at || 0) - Date.parse(y.at || 0);
  const pn = (at) => String(at || "").split("-").map(Number);
  /* a thread on the whole bill: no anchor in the text */
  const whole = (r) => !!r && (r.scope === "bill" || !Array.isArray(r.a) || !Array.isArray(r.b));
  M.isWhole = whole;
  const byPlace = (x, y) => {
    const wx = whole(x), wy = whole(y);
    if (wx || wy) return (wx ? 0 : 1) - (wy ? 0 : 1) || byAt(x, y);
    const a = pn(x.a[0]), b = pn(y.a[0]);
    return (a[0] - b[0]) || (a[1] - b[1]) || (x.a[1] - y.a[1]) || byAt(x, y);
  };
  /* a place in words: "Line 14", "Page 2, line 14", "Lines 23-26", or the whole bill */
  const lnWords = (at, low) => {
    const m = /^(\d+)-(\d+)$/.exec(String(at)), L = low ? "line" : "Line";
    if (!m) return /^\d+$/.test(String(at)) ? `${L} ${at}` : `${low ? "this" : "This"} line`;
    return +m[1] > 1 ? `${low ? "page" : "Page"} ${m[1]}, line ${m[2]}` : `${L} ${m[2]}`;
  };
  M.anchorWords = (t, wholeWord = "Whole bill") => {
    if (whole(t)) return wholeWord;
    const a = String(t.a[0]), b = String(t.b[0]);
    if (a === b) return lnWords(a);
    const ma = /^(\d+)-(\d+)$/.exec(a), mb = /^(\d+)-(\d+)$/.exec(b);
    if (ma && mb && ma[1] === mb[1]) return `${+ma[1] > 1 ? `Page ${ma[1]}, lines` : "Lines"} ${ma[2]}-${mb[2]}`;
    return `${lnWords(a)} to ${lnWords(b, true)}`;
  };
  M.records = (ref) => [
    ...Object.values(mine()).map((r) => ({ ...r, mine: true })),
    ...theirs().map((r) => ({ ...r, mine: false })),
  ].filter((r) => r && r.bill === ref);
  const put = (r) => {
    const m = mine();
    m[r.id] = r;
    SG.store.set(MINE, m);
    SG.emit("marks", { ref: r.bill });
    return r;
  };
  const stamp = () => new Date().toISOString();
  M.add = (x) => put({ id: rid(), ...x, by: M.me(), at: stamp() });
  M.edit = (id, patch) => { const r = mine()[id]; return r ? put({ ...r, ...patch, ed: stamp() }) : null; };
  /* removing a comment takes your replies and your resolve mark on it with it */
  M.remove = (id) => {
    const m = mine(), r = m[id];
    if (!r) return;
    delete m[id];
    if (r.kind === "cm") Object.keys(m).forEach((k) => { if (m[k] && m[k].of === id) delete m[k]; });
    SG.store.set(MINE, m);
    SG.emit("marks", { ref: r.bill });
  };
  M.resolve = (ref, of, done) => put({ id: `st-${of}`, kind: "st", bill: ref, of, done: !!done, by: M.me(), at: stamp() });
  M.highlights = (ref) => M.records(ref).filter((r) => r.kind === "hl");
  /* each comment with its replies, whether it is resolved and by whom, in the order of the text */
  M.threads = (ref) => {
    const rs = M.records(ref);
    return rs.filter((r) => r.kind === "cm").map((r) => {
      const st = rs.filter((x) => x.kind === "st" && x.of === r.id).sort(byAt).pop();
      return { ...r, replies: rs.filter((x) => x.kind === "re" && x.of === r.id).sort(byAt), done: !!(st && st.done), doneBy: st && st.done ? st.by : null };
    }).sort(byPlace);
  };
  M.count = (ref) => M.threads(ref).filter((t) => !t.done).length;

  /* ---------- the text: a canvas's lines (doc-canvas.js), where a selection sits ----------
     root is a canvas's text root (.doc-lines); each line is a direct child [data-ln] whose textContent is the line's text */
  const linesOf = (root) => (root ? [...root.children].filter((l) => l.hasAttribute && l.hasAttribute("data-ln")) : []);
  /* a long quote keeps its first QMAX characters, so a record stays inside one note */
  const QMAX = 1000;
  /* the words between a and b, line by line (one space between lines) */
  M.quoteAt = (root, a, b) => {
    const ls = linesOf(root), i = ls.findIndex((l) => l.getAttribute("data-ln") === String(a[0])), j = ls.findIndex((l) => l.getAttribute("data-ln") === String(b[0]));
    if (i < 0 || j < i) return null;
    const out = [];
    for (let k = i; k <= j; k++) {
      const s = ls[k].textContent;
      out.push(s.slice(k === i ? a[1] : 0, k === j ? b[1] : s.length));
    }
    return out.join(" ").replace(/\s+/g, " ").trim();
  };
  /* whole words: a selection ({a, b} from canvas.selection()) that starts or ends inside a word takes all of it */
  M.snap = (root, sel) => {
    if (!root || !sel || !sel.a || !sel.b) return null;
    const ls = linesOf(root), la = ls.find((l) => l.getAttribute("data-ln") === String(sel.a[0])), lb = ls.find((l) => l.getAttribute("data-ln") === String(sel.b[0]));
    if (!la || !lb) return null;
    const W = /[\p{L}\p{N}'’-]/u, s0 = la.textContent, s1 = lb.textContent;
    let i = Math.max(0, Math.min(+sel.a[1] || 0, s0.length)), j = Math.max(0, Math.min(+sel.b[1] || 0, s1.length));
    while (i > 0 && W.test(s0[i - 1]) && W.test(s0[i] || "")) i--;
    while (j < s1.length && W.test(s1[j]) && W.test(s1[j - 1] || "")) j++;
    const a = [String(sel.a[0]), i], b = [String(sel.b[0]), j];
    const q = (M.quoteAt(root, a, b) || "").slice(0, QMAX);
    return q ? { a, b, q } : null;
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
  /* a DOM Range over an anchor, or null when its lines are not in this text */
  M.range = (root, a, b) => {
    const ls = linesOf(root), la = ls.find((l) => l.getAttribute("data-ln") === String(a && a[0])), lb = ls.find((l) => l.getAttribute("data-ln") === String(b && b[0]));
    if (!la || !lb) return null;
    try {
      const r = document.createRange(), [sn, so] = pointAt(la, +a[1] || 0), [en, eo] = pointAt(lb, +b[1] || 0);
      r.setStart(sn, so);
      r.setEnd(en, eo);
      return r.collapsed ? null : r;
    } catch (e) { return null; }
  };
  /* the top of an anchor's first line box in the viewport */
  M.topOf = (root, x) => {
    const r = x && M.range(root, x.a, x.b);
    if (!r) return null;
    const box = [...r.getClientRects()].find((b) => b.width > 0) || r.getBoundingClientRect();
    return box ? box.top : null;
  };

  /* ---------- the pieces ---------- */
  M.when = (iso) => {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return "";
    return SG.time.ymd(t) === SG.time.ymd(Date.now()) ? SG.time.clock(t) : SG.time.date(t);
  };
  const person = (by) => {
    const name = isMe(by) ? "You" : (by && by.name) || "A member";
    return { name, face: ui.initials({ id: (by && by.id) || name, initials: initialsOf(isMe(by) ? M.me().name : name), src: [] }, { cls: "mk-face" }) };
  };
  const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
  const one = (r, o = {}) => {
    const p = person(r.by);
    return `<div class="mk-c" data-mk-c="${esc(r.id)}">` +
      `<div class="mk-c-h">${p.face}<span class="mk-c-w"><span class="mk-c-n" data-src="${SRC}">${esc(p.name)}</span>` +
      `<span class="mk-c-t" data-src="${SRC}">${esc(M.when(r.at))}${r.ed ? " (edited)" : ""}</span></span>` +
      (o.lead && o.canResolve ? `<button class="mk-ib" type="button" data-mk-act="${o.done ? "reopen" : "resolve"}" data-val="${esc(o.lead)}" aria-label="${o.done ? "Reopen" : "Resolve"}" title="${o.done ? "Reopen" : "Resolve"}">${ui.icon(o.done ? "again" : "check")}</button>` : "") +
      (r.mine ? `<button class="mk-ib" type="button" data-mk-act="more" data-val="${esc(r.id)}" aria-label="More" title="More">${ui.icon("more")}</button>` : "") +
      `</div><p class="mk-c-b" data-src="${SRC}">${esc(r.text)}</p></div>`;
  };
  /* a thread as a card. o.quote shows the marked words (lists and sheets); o.where names a thread not in this text */
  M.card = (t, o = {}) => {
    const w = M.canWrite();
    const place = whole(t) ? `<p class="mk-at mk-at--whole" data-ui>${ui.icon("doc")}<span>On the ${esc((o.wholeWord || "Whole bill").toLowerCase())}</span></p>`
      : o.quote || o.where ? `<button class="mk-q" type="button" data-mk-act="go" data-val="${esc(t.id)}">${o.words ? `<span class="mk-q-w mk-q-at" data-ui>${esc(M.anchorWords(t))}</span>` : ""}<span data-src="${SRC}">${esc(clip(t.q || "", 160))}</span>${o.where ? `<span class="mk-q-w" data-ui>${esc(o.where)}</span>` : ""}</button>` : "";
    return `<article class="mk-card${whole(t) ? " mk-card--whole" : ""}" data-thread="${esc(t.id)}"${o.on ? " data-on" : ""}${t.done ? " data-done" : ""} tabindex="-1">` + place +
      one(t, { lead: t.id, canResolve: w, done: t.done }) +
      t.replies.map((r) => one(r)).join("") +
      (t.done ? `<p class="mk-done" data-src="${SRC}">Resolved by ${esc(person(t.doneBy).name)}</p>`
        : w ? `<form class="mk-reply" data-mk-reply="${esc(t.id)}"><textarea class="mk-ta" rows="1" maxlength="2000" placeholder="Reply" aria-label="Reply"></textarea>` +
          `<div class="mk-form-b">${ui.button("Cancel", { kind: "quiet", size: "s", cls: "sg-clip", attrs: 'data-mk-act="cancel"' })}${ui.button("Reply", { kind: "primary", size: "s", cls: "sg-clip", type: "submit", attrs: "disabled" })}</div></form>` : "") +
      `</article>`;
  };
  /* the box for a new comment on the selected words */
  M.draftCard = (d, o = {}) =>
    `<article class="mk-card mk-card--draft" data-thread="draft" data-on>` +
    (o.quote ? `<p class="mk-q mk-q--plain" data-src="${SRC}">${esc(clip(d.q, 160))}</p>` : "") +
    `<div class="mk-c-h">${person(M.me()).face}<span class="mk-c-w"><span class="mk-c-n" data-ui>You</span></span></div>` +
    `<form class="mk-new" data-mk-new><textarea class="mk-ta" rows="2" maxlength="2000" placeholder="${M.orgName() ? `Comment for ${esc(M.orgName())}` : "Comment"}" aria-label="Comment"></textarea>` +
    `<div class="mk-form-b">${ui.button("Cancel", { kind: "quiet", size: "s", cls: "sg-clip", attrs: 'data-mk-act="cancel"' })}${ui.button("Comment", { kind: "primary", size: "s", cls: "sg-clip", type: "submit", attrs: "disabled" })}</div></form></article>`;
  /* the bar over a selection: the four highlight colors and Comment */
  M.barHTML = () => `<div class="mk-bar" role="toolbar" aria-label="Mark the selected text" data-mk-bar>` +
    M.COLORS.map(([c, n]) => `<button class="mk-sw mk-sw--${c}" type="button" data-mk-act="hl" data-val="${c}" aria-label="Highlight ${n.toLowerCase()}" title="Highlight ${n.toLowerCase()}"></button>`).join("") +
    `<span class="mk-bar-sep" aria-hidden="true"></span>` +
    `<button class="mk-bar-c" type="button" data-mk-act="comment" title="Comment (⌘⌥M)">${ui.icon("comment")}<span data-ui>Comment</span></button></div>`;
  /* a highlight's own menu: its colors, Comment and Remove (yours), or who made it (someone else's) */
  M.hlMenu = (r) => {
    if (!r.mine) return `<div class="mk-hlm"><p class="mk-hlm-who" data-src="${SRC}">Highlighted by ${esc(person(r.by).name)}, ${esc(M.when(r.at))}</p>` +
      (M.canWrite() ? `<button class="mk-hlm-i" type="button" data-mk-act="hl-comment" data-val="${esc(r.id)}">${ui.icon("comment")}<span data-ui>Comment</span></button>` : "") + `</div>`;
    return `<div class="mk-hlm"><div class="mk-hlm-sw">` + M.COLORS.map(([c, n]) =>
      `<button class="mk-sw mk-sw--${c}" type="button" data-mk-act="hl-color" data-val="${esc(r.id)}" data-c="${c}" aria-label="${n}" aria-pressed="${String((r.color || "yellow") === c)}" title="${n}"></button>`).join("") + `</div>` +
      `<button class="mk-hlm-i" type="button" data-mk-act="hl-comment" data-val="${esc(r.id)}">${ui.icon("comment")}<span data-ui>Comment</span></button>` +
      `<button class="mk-hlm-i" type="button" data-mk-act="hl-remove" data-val="${esc(r.id)}">${ui.icon("x")}<span data-ui>Remove highlight</span></button></div>`;
  };

  /* ---------- outside reviewers' comments (read only) ---------- */
  const STANCE = { supports: ["Supports", "yea"], amended: ["Support as amended", "yea"], concerns: ["Concerns", "warn"], opposes: ["Opposes", "nay"], none: ["No impact", "muted"] };
  const srcAttr = (x) => { const l = ui.ids ? ui.ids(x) : [].concat(x || []).filter(Boolean); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  /* the outside comments on a bill key ("bill:<session>:<id>"), newest first */
  M.outside = (key) => {
    const F = SG.lane && SG.lane.feedback;
    if (!F || typeof F.billComments !== "function" || !/^bill:/.test(String(key || ""))) return [];
    try { return F.billComments(String(key).slice(5)) || []; } catch (e) { return []; }
  };
  /* where an outside comment sits, in words */
  M.extWhere = (x) => (x.anchor === "line" && x.page != null && x.line != null ? `Page ${x.page}, line ${x.line}${x.section ? ` · Section ${x.section}` : ""}`
    : x.anchor === "section" && x.section ? `Section ${x.section}` : "On the whole bill");
  const whenMs = (ms) => (Number.isFinite(+ms) && +ms ? (SG.time.ymd(+ms) === SG.time.ymd(Date.now()) ? SG.time.clock(+ms) : SG.time.date(+ms)) : "");
  /* an outside comment as a card: no reply, resolve, edit or delete. o.where names a place not in this text */
  M.extCard = (x, o = {}) => {
    const st = STANCE[x.stance], src = srcAttr(x.src), where = M.extWhere(x);
    const face = ui.initials({ id: `x:${x.who}`, initials: initialsOf(x.who), src: [] }, { cls: "mk-face mk-face--ext" });
    const lined = x.anchor === "line" || x.anchor === "section";
    const place = lined
      ? `<button class="mk-q mk-q--ext" type="button" data-mk-act="go" data-val="${esc(x.id)}" aria-label="${esc(`Show ${where} in the text`)}"><span class="mk-q-w"${src}>${esc(where)}${o.where ? `<span data-ui>, ${esc(o.where)}</span>` : ""}</span>` +
        (x.quote ? `<span class="mk-q-t" data-verbatim${src}>${esc(clip(String(x.quote).trim(), 240))}</span>` : "") + `</button>`
      : "";
    const body = String(x.body || "").trim();
    /* W106M: who and when, then one line of what they are (Outside reviewer), their stance and where (the whole bill as a
       chip), then their words in full; a stance with no words says so in the stance alone */
    return `<article class="mk-card mk-card--ext" data-thread="${esc(x.id)}" data-ext-card data-mark-scope${o.on ? " data-on" : ""} tabindex="-1">` +
      `<div class="mk-c-h">${face}<span class="mk-c-w"><span class="mk-c-n"${src}>${esc(x.who)}</span>` +
      `<span class="mk-c-t"${src}>${esc(whenMs(x.at))}</span></span></div>` +
      `<p class="mk-x-k"><span class="mk-x-b" data-ui>Outside reviewer</span>` +
      (st ? `<span class="sg-status-dot sg-status-dot--${st[1]} mk-x-st"${src}>${esc(st[0])}</span>` : "") +
      (lined ? "" : `<span class="mk-at mk-at--whole mk-x-whole"${src}>${esc(where)}</span>`) +
      (x.demo ? ui.flag("demo", { inline: true }) : "") + `</p>` + place +
      (body ? `<p class="mk-c-b mk-x-body"${src}>${esc(body)}</p>` : "") + `</article>`;
  };

  /* ---------- marks on a document: M.attach(target, key, o) ----------
     target is a shell (SG.doc.mount) or a bare canvas (SG.doc.canvas). key is any marks key: "bill:<key>" (with o.ver
     per version) or "doc:<id>" for a draft or any other canvas. Highlights and open comments paint as canvas
     decorations (hl-1 to hl-4, comment; the active thread on find); each marked line also carries data-hl (its colors)
     and .mk-hl, or data-cm and .mk-cm, so a line can be found without the Highlight API. With a shell, selecting words
     shows the canvas bubble (four colors, Comment and o.actions), and the Comments panel holds the threads: wide, each
     card level with its words; narrower, a list with the quoted words; on the phone, the panel's sheet.
       o.ver        the version the canvas shows (default "latest")
       o.readOnly   paint only: no bubble, no panel
       o.actions    extra bubble actions [{id, label, icon, run(sel)}]
       o.verName    fn(ver) -> a version's name, for a thread on another version
       o.onVer      fn(ver): show that version (a thread on it was opened)
       o.outside    fn() -> outside reviewers' comments (default M.outside(key)); false for none
       o.compose    W106M: a composer leads the Comments panel, ready on the whole bill; a selection's Comment or a line's
                    + anchors it to those words or that line (with an x back to the whole bill). Cmd/Ctrl+Enter posts
       o.gutter     W106M: a + in the gutter beside the line under the pointer: a comment on that line
       o.top        fn() -> HTML at the top of the Comments panel (the reader's view switch and position)
       o.wholeWord  what the whole document is called ("Whole bill")
     Returns {key, panel, paint, refresh, setVer, comment, focus, focusAt, total, layout, destroy}. paint() again after the canvas
     text is redrawn (setText, showDiff(null)). */
  const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
  const CKEY = MAC ? "Cmd+Option+M" : "Ctrl+Alt+M";
  const COLOR_N = { yellow: 1, green: 2, blue: 3, pink: 4 };
  const fit = (ta) => { ta.style.height = "auto"; ta.style.height = `${Math.min(ta.scrollHeight, 240)}px`; };
  /* inside a panel only .sg-clip may keep a line from wrapping (doc-panel.js): every nowrap control gets it */
  const clipAll = (root) => root.querySelectorAll("button, a, select, label, span, p").forEach((el) => {
    if (!el.closest(".sg-clip") && getComputedStyle(el).whiteSpace === "nowrap") el.classList.add("sg-clip");
  });
  M.attach = (target, key, o = {}) => {
    const shell = target && target.canvas ? target : null;
    const canvas = shell ? shell.canvas : target;
    if (!canvas || !key) return null;
    const ro = !!o.readOnly || !shell;
    const st = { ver: o.ver || "latest", on: null, draft: null, showDone: false, gone: new Set(), dirty: false, body: null, T: 0, base: 0, raf: 0, pin: null, want: null, compose: "", focusCompose: false };
    const WW = o.wholeWord || "Whole bill";
    const host = shell ? shell.el : canvas.el;
    host.setAttribute("data-mk-key", key);
    const root = () => canvas.lines;
    const main = () => (shell ? shell.el.querySelector("[data-doc-scroll]") : null);
    const canW = () => !ro && M.canWrite();
    const ver = (r) => r.ver || "latest";
    const here = (t) => whole(t) || (ver(t) === st.ver && !st.gone.has(t.id));
    const whereOf = (t) => (whole(t) ? "" : ver(t) !== st.ver ? `On ${(o.verName && o.verName(ver(t))) || "another version"}` : st.gone.has(t.id) ? "Not in this text now" : "");
    const wide = () => !!shell && shell.el.clientWidth >= 1176 && shell.el.getAttribute("data-rd-view") !== "pdf";
    const sheet = () => !!shell && shell.el.clientWidth < 700;
    const clearSel = () => { try { const s = getSelection(); if (s && s.rangeCount && root().contains(s.anchorNode)) s.removeAllRanges(); } catch (e) { /* none */ } };

    /* ---------- outside reviewers: their comments, and the line each one sits on in this text ---------- */
    const outsideOf = o.outside === false ? () => [] : typeof o.outside === "function" ? o.outside : () => M.outside(key);
    const exts = () => { try { return (outsideOf() || []).filter((x) => x && x.id && (x.body || x.stance || x.quote)); } catch (e) { return []; } };
    const extById = (id) => exts().find((x) => x.id === id) || null;
    const squashW = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
    /* the line key an outside comment sits on here: its printed line, or its section's heading; null when the text has
       no such line, or the line there holds other words than the ones they quoted (another version) */
    const extAt = (x) => {
      const r = root();
      if (!r || r.hasAttribute("data-diff")) return null;
      const ls = linesOf(r);
      let el = null;
      if (x.anchor === "line" && x.page != null && x.line != null) el = ls.find((l) => l.getAttribute("data-ln") === `${x.page}-${x.line}`) || null;
      else if (x.anchor === "section" && x.section) {
        const re = new RegExp(`^\\s*SECTION\\s+${String(x.section).replace(/[^0-9A-Za-z]/g, "")}\\.`, "i");
        el = ls.find((l) => re.test(l.textContent)) || null;
      }
      if (!el) return null;
      const q = squashW(x.quote).slice(0, 24);
      if (q && !squashW(el.textContent).includes(q) && !q.includes(squashW(el.textContent).slice(0, 24))) return null;
      return el.getAttribute("data-ln");
    };
    const lineAt = (at) => linesOf(root()).find((l) => l.getAttribute("data-ln") === String(at)) || null;

    /* ---------- paint ---------- */
    const paint = () => {
      const r = root();
      if (!r) return;
      const ls = linesOf(r);
      ls.forEach((l) => { l.classList.remove("mk-hl", "mk-cm", "mk-ext"); l.removeAttribute("data-hl"); l.removeAttribute("data-cm"); l.removeAttribute("data-ext"); l.removeAttribute("data-ext-on"); l.removeAttribute("title"); });
      if (r.hasAttribute("data-diff")) { if (shell) shell.setBadge("comments", total()); return; }
      const at = new Map(ls.map((l, i) => [l.getAttribute("data-ln"), i]));
      const fits = (x) => {
        const i = at.get(String(x.a && x.a[0])), j = at.get(String(x.b && x.b[0]));
        if (i == null || j == null || j < i || (M.quoteAt(r, x.a, x.b) || "").slice(0, QMAX) !== x.q) { st.gone.add(x.id); return false; }
        return true;
      };
      st.gone = new Set();
      const hs = M.highlights(key).filter((x) => ver(x) === st.ver && fits(x));
      const open = M.threads(key).filter((t) => !whole(t) && ver(t) === st.ver && fits(t) && !t.done);
      [1, 2, 3, 4].forEach((n) => canvas.decorate(`hl-${n}`, hs.filter((x) => (COLOR_N[x.color] || 1) === n)));
      canvas.decorate("comment", open);
      const act = st.draft || (st.on && open.find((t) => t.id === st.on)) || null;
      canvas.decorate("find", act ? [act] : []);
      const each = (x, fn) => { for (let k = at.get(String(x.a[0])); k <= at.get(String(x.b[0])); k++) fn(ls[k]); };
      hs.forEach((x) => each(x, (l) => {
        const cs = new Set((l.getAttribute("data-hl") || "").split(" ").filter(Boolean));
        cs.add(x.color || "yellow");
        l.classList.add("mk-hl");
        l.setAttribute("data-hl", [...cs].join(" "));
      }));
      open.forEach((t) => each(t, (l) => { l.classList.add("mk-cm"); l.setAttribute("data-cm", ""); }));
      /* an outside reviewer's line: a slate rule and wash, and its comment ids for a click to find */
      exts().forEach((x) => {
        const at = extAt(x), l = at && lineAt(at);
        if (!l) return;
        const has = (l.getAttribute("data-ext") || "").split(" ").filter(Boolean);
        has.push(x.id);
        l.classList.add("mk-ext");
        l.setAttribute("data-ext", has.join(" "));
        l.setAttribute("title", has.length > 1 ? `${has.length} outside reviewer comments` : `Outside reviewer comment from ${x.who}`);
        if (st.on === x.id) l.setAttribute("data-ext-on", "");
      });
      if (shell) shell.setBadge("comments", total());
      plusPlace();
    };
    const total = () => M.count(key) + (shell && !ro ? exts().length : 0);

    /* ---------- the bubble over a selection ---------- */
    const highlight = (sel, c) => {
      const an = M.snap(root(), sel);
      if (!an || !canW()) return;
      M.add({ kind: "hl", bill: key, ver: st.ver, a: an.a, b: an.b, q: an.q, color: c });
      clearSel();
    };
    const bubble = () => {
      if (!canW()) { canvas.bubble([]); return; }
      const acts = M.COLORS.map(([c, n]) => ({ id: `hl-${c}`, label: `Highlight ${n.toLowerCase()}`, run: (sel) => highlight(sel, c) }));
      acts.push({ id: "comment", label: "Comment", icon: "comment", run: (sel) => comment(sel) });
      (o.actions || []).forEach((a) => acts.push(a));
      canvas.bubble(acts);
      const el = canvas.el.querySelector(":scope > .doc-bubble");
      if (!el) return;
      el.setAttribute("data-mk-bar", "");
      el.setAttribute("aria-label", "Mark the selected text");
      el.querySelectorAll("[data-bubble]").forEach((b) => {
        const id = b.getAttribute("data-bubble");
        const s = b.querySelector("span");
        if (s) s.setAttribute("data-ui", "");
        if (id.startsWith("hl-")) {
          b.classList.add("mk-sw", `mk-sw--${id.slice(3)}`);
          b.setAttribute("data-mk-act", "hl");
          b.setAttribute("data-val", id.slice(3));
          b.setAttribute("aria-label", b.title);
        } else if (id === "comment") {
          b.setAttribute("data-mk-act", "comment");
          b.title = `Comment (${CKEY})`;
          b.setAttribute("aria-keyshortcuts", MAC ? "Meta+Alt+M" : "Control+Alt+M");
        }
      });
    };

    /* ---------- the Comments panel ---------- */
    const busy = () => {
      const a = document.activeElement, b = st.body;
      return !!(a && b && b.isConnected && b.contains(a) && a.tagName === "TEXTAREA" && a.value.trim());
    };
    const refresh = (force) => {
      if (!shell || shell.panel.current() !== "comments") return;
      if (!force && busy()) { st.dirty = true; return; }
      st.dirty = false;
      shell.panel.refresh("comments");
    };
    /* W106M: the composer: where the comment goes (the whole bill, or the line or words picked), the box and Post */
    const composer = () => {
      if (!o.compose || !canW() || st.showDone) return "";
      const d = st.draft, words = d ? M.anchorWords(d, WW) : WW;
      const pill = `<span class="mk-at${d ? "" : " mk-at--whole"}" data-mk-anchor="${d ? "line" : "bill"}">${ui.icon(d ? "comment" : "doc")}<span data-ui>${esc(words)}</span>` +
        (d && d.q ? `<span class="mk-at-q" data-src="${SRC}">${esc(clip(d.q, 72))}</span>` : "") + `</span>` +
        (d ? `<button class="mk-ib mk-at-x" type="button" data-mk-act="clear-anchor" aria-label="${esc(`Comment on the ${WW.toLowerCase()} instead`)}" title="${esc(WW)}">${ui.icon("x")}</button>` : "");
      const aria = d ? `Comment on ${words.charAt(0).toLowerCase()}${words.slice(1)}` : `Comment on the ${WW.toLowerCase()}`;
      return `<form class="mk-new mk-compose" data-mk-new data-mk-compose aria-label="New comment"><div class="mk-compose-at">${pill}</div>` +
        `<textarea class="mk-ta" rows="2" maxlength="2000" placeholder="${esc(aria)}" aria-label="${esc(aria)}">${esc(st.compose)}</textarea>` +
        `<div class="mk-form-b">${ui.button("Post", { kind: "primary", size: "s", cls: "sg-clip", type: "submit", attrs: `title="Post (${MAC ? "Cmd" : "Ctrl"}+Enter)"${st.compose.trim() ? "" : " disabled"}` })}</div></form>`;
    };
    const render = (body) => {
      st.body = body;
      const ts = M.threads(key), done = ts.filter((t) => t.done).length, W = wide() && !st.showDone;
      const show = ts.filter((t) => t.done === st.showDone);
      const draft = st.draft && !st.showDone && !o.compose ? M.draftCard(st.draft, { quote: !W }) : "";
      /* members' threads and outside reviewers' comments in the order of the text; a comment on the whole bill leads */
      const xs = st.showDone ? [] : exts();
      const ix = new Map(linesOf(root()).map((l, i) => [l.getAttribute("data-ln"), i]));
      const placeOf = (c) => (c.ext ? (c.at == null ? -1 : ix.has(c.at) ? ix.get(c.at) : 1e9) : whole(c.t) ? -1 : (here(c.t) && ix.has(String(c.t.a && c.t.a[0])) ? ix.get(String(c.t.a[0])) : 1e9));
      const all = [...show.map((t) => ({ t })), ...xs.map((x) => ({ x, ext: true, at: x.anchor === "line" || x.anchor === "section" ? extAt(x) || "gone" : null }))]
        .map((c, i) => ({ ...c, i, p: placeOf(c) })).sort((a, b) => a.p - b.p || a.i - b.i);
      const cards = all.map((c) => (c.ext ? M.extCard(c.x, { on: st.on === c.x.id, where: c.at === "gone" ? "not in this text now" : "" })
        : M.card(c.t, { on: st.on === c.t.id, quote: !W || !here(c.t), where: W && here(c.t) ? "" : whereOf(c.t), words: !!o.compose, wholeWord: WW }))).join("");
      const tog = done || st.showDone ? `<div class="mk-ph"><button class="sg-btn sg-btn--quiet sg-btn--s sg-clip mk-done-t" type="button" data-mk-act="show-done" aria-pressed="${st.showDone}"><span data-ui>${st.showDone ? "Open" : `Resolved ${done}`}</span></button></div>` : "";
      const empty = draft || cards ? "" : `<p class="mk-empty" data-ui>${st.showDone ? "No resolved comments" : canW() && !o.compose ? "Select words in the text to comment." : "No comments yet"}</p>`;
      const track = W && !!(draft || cards);
      let top = "";
      try { top = typeof o.top === "function" ? o.top() || "" : ""; } catch (e) { top = ""; }
      body.innerHTML = `<div class="mk-head">${top}${composer()}${tog}</div>` + (track ? `<div class="mk-viewport"><div class="mk-track" data-mk-track>${draft}${cards}</div></div>` : `<div class="mk-list">${draft}${cards}</div>`) + empty;
      shell.panel.el.toggleAttribute("data-mk-track", track);
      if (!track) { shell.panel.el.removeAttribute("data-mk-track"); canvas.el.style.marginBottom = ""; }
      clipAll(body);
      if (track) layout();
      /* narrower, the panel is a list: a comment made active from the text or a link scrolls into view in it */
      else if (st.reveal && st.on) {
        const c = body.querySelector(`[data-thread="${CSS.escape(st.on)}"]`);
        if (c) requestAnimationFrame(() => { try { c.scrollIntoView({ block: "nearest" }); } catch (e) { /* gone */ } });
      }
      st.reveal = false;
      if ((st.draft && st.draft.focus) || st.focusCompose) {
        if (st.draft) st.draft.focus = false;
        st.focusCompose = false;
        const ta = body.querySelector("[data-mk-new] textarea");
        if (ta) requestAnimationFrame(() => { try { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) { ta.focus(); } });
      }
    };
    const panel = { id: "comments", label: "Comments", icon: "comment", badge: () => total(), render };
    /* wide: each card level with its words. The active card sits level and the others make room above and below; the
       column moves with the page as it scrolls */
    const layout = () => {
      const b = st.body, tr = b && b.isConnected && b.querySelector("[data-mk-track]"), sc = main();
      if (!tr || !sc) return;
      shell.panel.el.scrollTop = 0;
      const mt = sc.getBoundingClientRect().top, GAP = 10;
      /* W106M: nothing starts above the track itself (under the panel's head and the composer) */
      tr.style.transform = "";
      const floor = Math.max(0, Math.round(tr.getBoundingClientRect().top - mt));
      const cards = [...tr.children].map((el, i) => ({ el, i, id: el.getAttribute("data-thread"), h: el.offsetHeight }));
      const all = M.threads(key);
      cards.forEach((c) => {
        const ex = c.el.hasAttribute("data-ext-card") ? extById(c.id) : null;
        if (ex) {
          /* an outside comment rides level with its line; one on the whole bill sits at the top of the text */
          if (!(ex.anchor === "line" || ex.anchor === "section")) { c.want = floor; c.soft = true; return; }
          const l = lineAt(extAt(ex));
          c.want = l ? l.getBoundingClientRect().top - mt + sc.scrollTop : null;
          return;
        }
        const x = c.id === "draft" ? st.draft : all.find((t) => t.id === c.id);
        if (x && c.id !== "draft" && whole(x)) { c.want = floor; c.soft = true; return; }
        const top = x && (c.id === "draft" || here(x)) ? M.topOf(root(), x) : null;
        c.want = top == null ? null : top - mt + sc.scrollTop;
      });
      let placed = cards.filter((c) => c.want != null).sort((x, y) => x.want - y.want || x.i - y.i);
      const rest = cards.filter((c) => c.want == null);
      let k = placed.findIndex((c) => c.id === (st.draft ? "draft" : st.on));
      /* with a comment active, outside comments on the whole bill never push it off its line: they take the room above
         the first card on a line, and what does not fit follows the last one */
      let soft = [];
      if (k >= 0 && !placed[k].soft && placed.some((c) => c.soft)) {
        soft = placed.filter((c) => c.soft);
        placed = placed.filter((c) => !c.soft);
        k = placed.findIndex((c) => c.id === (st.draft ? "draft" : st.on));
      }
      const pos = new Map();
      if (k < 0) {
        let y = floor;
        placed.forEach((c) => { const v = Math.max(c.want, y); pos.set(c, v); y = v + c.h + GAP; });
      } else {
        pos.set(placed[k], placed[k].want);
        for (let i = k + 1; i < placed.length; i++) { const p = placed[i - 1]; pos.set(placed[i], Math.max(placed[i].want, pos.get(p) + p.h + GAP)); }
        for (let i = k - 1; i >= 0; i--) { const n = placed[i + 1]; pos.set(placed[i], Math.min(placed[i].want, pos.get(n) - placed[i].h - GAP)); }
      }
      /* never slide above the composer/header floor */
      const base0 = floor;
      const low = placed.length ? Math.min(...placed.map((c) => pos.get(c))) : base0;
      if (low < base0) placed.forEach((c) => pos.set(c, pos.get(c) + base0 - low));
      if (soft.length) {
        const room = placed.length ? Math.min(...placed.map((c) => pos.get(c))) : Infinity;
        let y = floor;
        const over = [];
        soft.forEach((c) => { if (y + c.h + GAP <= room) { pos.set(c, y); y += c.h + GAP; } else over.push(c); });
        rest.unshift(...over);
      }
      let end = [...placed, ...soft.filter((c) => pos.has(c))].reduce((m, c) => Math.max(m, pos.get(c) + c.h + GAP), floor);
      rest.forEach((c) => { pos.set(c, end); end += c.h + GAP; });
      cards.forEach((c) => { c.el.style.top = `${Math.round(pos.get(c))}px`; c.el.toggleAttribute("data-on", c.id === st.on || c.id === "draft"); });
      tr.style.height = `${Math.round(end)}px`;
      /* room under the page for cards that run past its end */
      canvas.el.style.marginBottom = "";
      const room = end - (sc.scrollHeight - (parseFloat(getComputedStyle(sc).paddingBottom) || 0));
      if (room > 0) canvas.el.style.marginBottom = `${Math.round(room)}px`;
      /* a fresh track (after a re-render) has no transform yet, so measure where it sits untranslated */
      tr.style.transform = "";
      st.base = mt - tr.getBoundingClientRect().top;
      slide();
    };
    const slide = () => {
      const b = st.body, tr = b && b.isConnected && b.querySelector("[data-mk-track]"), sc = main();
      if (!tr || !sc) return;
      st.T = Math.round(st.base - sc.scrollTop);
      tr.style.transform = `translateY(${st.T}px)`;
    };
    const openPanel = () => {
      if (!shell) return;
      if (shell.panel.current() === "comments") refresh(true); else shell.panel.open("comments");
    };

    /* ---------- actions ---------- */
    const comment = (sel) => {
      if (!canW() || !shell) return;
      const an = M.snap(root(), sel || canvas.selection());
      if (!an) return;
      st.draft = { ...an, ver: st.ver, focus: true };
      st.on = null;
      st.showDone = false;
      clearSel();
      paint();
      openPanel();
    };
    /* an outside comment: mark it and its line, open the panel, and (x.jump) bring the line into view */
    const focusExt = (ex, x = {}) => {
      st.on = ex.id;
      st.reveal = true;
      st.draft = null;
      st.showDone = false;
      paint();
      const at = extAt(ex);
      if (x.jump && sheet() && shell) shell.panel.close();
      else if (!x.stay) openPanel();
      else refresh(true);
      if (x.jump && at) canvas.scrollTo(at);
      if (x.jump && !at && ex.anchor !== "bill" && ui.toast) ui.toast("That line is not in this version of the text.");
    };
    const focus = (id, x = {}) => {
      st.want = null;
      const ex = extById(id);
      if (ex) { focusExt(ex, x); return; }
      const t = M.threads(key).find((y) => y.id === id);
      if (!t) return;
      if (!whole(t) && ver(t) !== st.ver && typeof o.onVer === "function") o.onVer(ver(t));
      st.on = id;
      st.reveal = true;
      st.draft = null;
      st.showDone = !!t.done;
      paint();
      if (x.jump && sheet() && shell) shell.panel.close();
      else openPanel();
      if (x.jump && here(t) && !whole(t)) canvas.scrollTo(t.a);
    };
    const pinAt = (cx, cy) => {
      if (st.pin) st.pin.remove();
      const pr = canvas.el.getBoundingClientRect();
      const pin = document.createElement("span");
      pin.className = "mk-pin";
      pin.setAttribute("aria-hidden", "true");
      pin.style.left = `${Math.round(cx - pr.left)}px`;
      pin.style.top = `${Math.round(cy - pr.top - 10)}px`;
      canvas.el.appendChild(pin);
      st.pin = pin;
      return pin;
    };
    const hlMenu = (r, cx, cy) => {
      const pin = pinAt(cx, cy);
      const rec = ui.popover(pin, M.hlMenu(r), { label: "Highlight", focus: "button", onClose: () => { pin.remove(); if (st.pin === pin) st.pin = null; } });
      if (!rec || !rec.panel) { pin.remove(); return; }
      rec.panel.addEventListener("click", (e) => {
        const b = e.target.closest && e.target.closest("[data-mk-act]");
        if (!b) return;
        const act = b.getAttribute("data-mk-act");
        if (act === "hl-color") { M.edit(r.id, { color: b.getAttribute("data-c") }); ui.closeLayer(rec, true); }
        else if (act === "hl-remove") { M.remove(r.id); ui.closeLayer(rec, true); }
        else if (act === "hl-comment") { ui.closeLayer(rec, true); comment({ a: r.a, b: r.b }); }
      });
    };
    /* where a click landed in the text, as [lineKey, offset] */
    const caretAt = (cx, cy) => {
      let node = null, off = 0;
      try {
        if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(cx, cy); if (p) { node = p.offsetNode; off = p.offset; } }
        else if (document.caretRangeFromPoint) { const p = document.caretRangeFromPoint(cx, cy); if (p) { node = p.startContainer; off = p.startOffset; } }
      } catch (e) { node = null; }
      const r = root();
      let ln = node && node.nodeType === 3 ? node.parentNode : node;
      while (ln && ln.parentNode !== r) ln = ln.parentNode;
      if (!ln || !ln.hasAttribute || !ln.hasAttribute("data-ln")) return null;
      try { const g = document.createRange(); g.setStart(ln, 0); g.setEnd(node, off); return [ln.getAttribute("data-ln"), g.toString().length]; } catch (e) { return null; }
    };
    const onCanvasClick = (e) => {
      if (!e.target.closest || e.target.closest(".doc-bubble, .mk-pin, .mk-plus") || root().hasAttribute("data-diff")) return;
      const s = getSelection();
      if (s && !s.isCollapsed) return;
      const p = caretAt(e.clientX, e.clientY);
      if (!p) return;
      const idx = new Map(linesOf(root()).map((l, i) => [l.getAttribute("data-ln"), i]));
      const cmp = (x, y) => (idx.get(String(x[0])) - idx.get(String(y[0]))) || (x[1] - y[1]);
      const inside = (x) => idx.has(String(x.a[0])) && idx.has(String(x.b[0])) && cmp(x.a, p) <= 0 && cmp(p, x.b) <= 0;
      const t = M.threads(key).find((y) => !y.done && !whole(y) && here(y) && inside(y));
      if (t) {
        if (shell) { e.preventDefault(); focus(t.id); } else if (typeof o.onThread === "function") o.onThread(t.id);
        return;
      }
      const h = !ro && M.highlights(key).filter((y) => ver(y) === st.ver && !st.gone.has(y.id) && inside(y)).pop();
      if (h) { e.preventDefault(); hlMenu(h, e.clientX, e.clientY); return; }
      /* a line an outside reviewer commented on opens their comment; a second click moves to the next one on it */
      const ln = lineAt(p[0]), xid = ln && (ln.getAttribute("data-ext") || "").split(" ").filter(Boolean);
      if (xid && xid.length) {
        const next = xid[(xid.indexOf(st.on) + 1) % xid.length];
        if (shell) { e.preventDefault(); focus(next); } else if (typeof o.onThread === "function") o.onThread(next);
      }
    };
    const cancelForm = (el) => {
      const f = el.closest("form"), ta = f && f.querySelector("textarea");
      /* Esc in the composer cancels it: the words go, and a line's anchor goes back to the whole bill */
      if (f && f.matches("[data-mk-compose]")) {
        st.compose = "";
        if (ta) { ta.value = ""; fit(ta); }
        const go = f.querySelector('[type="submit"]');
        if (go) go.disabled = true;
        if (st.draft) { st.draft = null; st.focusCompose = true; paint(); refresh(true); } else if (ta) ta.blur();
        return;
      }
      if (f && f.matches("[data-mk-new]")) { if (ta) ta.value = ""; st.draft = null; paint(); refresh(true); return; }
      if (f && f.matches("[data-mk-edit]")) { if (ta) ta.value = ""; refresh(true); return; }
      if (ta) { ta.value = ""; fit(ta); ta.blur(); const go = f.querySelector('[type="submit"]'); if (go) go.disabled = true; }
      if (st.dirty) refresh(true);
    };
    const editComment = (id) => {
      const b = st.body, c = b && b.querySelector(`[data-mk-c="${CSS.escape(id)}"]`), r = M.records(key).find((x) => x.id === id && x.mine);
      const p = c && c.querySelector(".mk-c-b");
      if (!p || !r) return;
      p.outerHTML = `<form class="mk-edit" data-mk-edit="${esc(id)}"><textarea class="mk-ta" rows="2" maxlength="2000" aria-label="Edit comment">${esc(r.text)}</textarea>` +
        `<div class="mk-form-b">${ui.button("Cancel", { kind: "quiet", size: "s", cls: "sg-clip", attrs: 'data-mk-act="cancel"' })}${ui.button("Save", { kind: "primary", size: "s", cls: "sg-clip", type: "submit" })}</div></form>`;
      const ta = c.querySelector("textarea");
      if (ta) { fit(ta); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
      layout();
    };
    const moreMenu = (btn, id) => {
      const rec = ui.popover(btn, `<div class="mk-hlm"><button class="mk-hlm-i" type="button" data-v="edit">${ui.icon("doc")}<span data-ui>Edit</span></button>` +
        `<button class="mk-hlm-i" type="button" data-v="del">${ui.icon("x")}<span data-ui>Delete</span></button></div>`, { label: "Comment actions", focus: ".mk-hlm-i" });
      if (!rec || !rec.panel) return;
      rec.panel.addEventListener("click", (e) => {
        const it = e.target.closest && e.target.closest("[data-v]");
        if (!it) return;
        ui.closeLayer(rec, true);
        if (it.getAttribute("data-v") === "edit") editComment(id);
        else { if (st.on === id) st.on = null; M.remove(id); }
      });
    };
    const inComments = (x) => !!(st.body && st.body.isConnected && st.body.contains(x) && st.body.getAttribute("data-panel") === "comments");
    const onPanelClick = (e) => {
      const x = e.target && e.target.closest ? e.target : null;
      if (!x || !inComments(x)) return;
      const b = x.closest("[data-mk-act]");
      if (b) {
        e.preventDefault();
        const act = b.getAttribute("data-mk-act"), val = b.getAttribute("data-val");
        if (act === "resolve" || act === "reopen") {
          if (act === "resolve" && st.on === val) st.on = null;
          if (act === "reopen") { st.showDone = false; st.on = val; }
          M.resolve(key, val, act === "resolve");
        } else if (act === "more") moreMenu(b, val);
        else if (act === "cancel") cancelForm(b);
        else if (act === "show-done") { st.showDone = !st.showDone; st.on = null; paint(); refresh(true); }
        else if (act === "go") focus(val, { jump: true });
        else if (act === "clear-anchor") { st.draft = null; st.focusCompose = true; paint(); refresh(true); }
        return;
      }
      const card = x.closest(".mk-card");
      if (card && !x.closest("textarea, button, form, a") && !card.closest("[data-mk-compose]")) {
        const id = card.getAttribute("data-thread");
        if (id !== "draft" && id !== st.on) { st.on = id; paint(); refresh(true); }
      }
    };
    const onPanelSubmit = (e) => {
      const f = e.target;
      if (!f || !f.matches || !f.closest(".mk-card, [data-mk-compose]") || !inComments(f)) return;
      e.preventDefault();
      const ta = f.querySelector("textarea"), text = ta ? ta.value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, 2000) : "";
      if (!text || !canW()) return;
      ta.value = "";
      if (f.matches("[data-mk-compose]")) {
        const d = st.draft;
        st.draft = null;
        st.compose = "";
        st.on = M.add(d ? { kind: "cm", bill: key, ver: d.ver, a: d.a, b: d.b, q: d.q, text } : { kind: "cm", bill: key, ver: st.ver, scope: "bill", a: null, b: null, q: "", text }).id;
      } else if (f.matches("[data-mk-new]") && st.draft) {
        const d = st.draft;
        st.draft = null;
        st.on = M.add({ kind: "cm", bill: key, ver: d.ver, a: d.a, b: d.b, q: d.q, text }).id;
      } else if (f.matches("[data-mk-reply]")) M.add({ kind: "re", bill: key, of: f.getAttribute("data-mk-reply"), text });
      else if (f.matches("[data-mk-edit]")) M.edit(f.getAttribute("data-mk-edit"), { text });
      paint();
      refresh(true);
    };
    const onPanelInput = (e) => {
      const ta = e.target;
      if (!ta || ta.tagName !== "TEXTAREA" || !ta.closest(".mk-card, [data-mk-compose]") || !inComments(ta)) return;
      if (ta.closest("[data-mk-compose]")) st.compose = ta.value;
      fit(ta);
      const f = ta.closest("form"), go = f && f.querySelector('[type="submit"]');
      if (go) go.disabled = !ta.value.trim();
      layout();
    };
    const onPanelKey = (e) => {
      const ta = e.target;
      if (!ta || ta.tagName !== "TEXTAREA" || !ta.closest(".mk-card, [data-mk-compose]") || !inComments(ta)) return;
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); const f = ta.closest("form"); if (f) f.requestSubmit(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelForm(ta); }
    };
    const onPanelOut = () => setTimeout(() => { if (st.dirty && !busy()) refresh(true); }, 0);
    /* Cmd/Ctrl+Alt+M comments on the selection; Alt+Up and Alt+Down step through the open threads */
    const onKey = (e) => {
      if (!shell || e.defaultPrevented || !shell.el.isConnected || (ui.topLayer && ui.topLayer())) return;
      const t = e.target;
      if (!(shell.el.contains(t) || t === document.body || t === document.documentElement)) return;
      if ((MAC ? e.metaKey : e.ctrlKey) && e.altKey && e.code === "KeyM") {
        const sel = canvas.selection();
        if (sel && canW()) { e.preventDefault(); comment(sel); }
        return;
      }
      if (e.altKey && !e.metaKey && !e.ctrlKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && !(t && /^(TEXTAREA|INPUT|SELECT)$/.test(t.tagName))) {
        const ix = new Map(linesOf(root()).map((l, i) => [l.getAttribute("data-ln"), i]));
        const ts = [...M.threads(key).filter((x) => !x.done && !whole(x) && here(x)).map((x) => ({ id: x.id, p: ix.get(String(x.a[0])) })),
          ...exts().map((x) => ({ id: x.id, p: ix.get(extAt(x)) })).filter((x) => x.p != null)].sort((a, b) => a.p - b.p);
        if (!ts.length) return;
        e.preventDefault();
        const i = ts.findIndex((x) => x.id === st.on);
        const n = i < 0 ? (e.key === "ArrowDown" ? 0 : ts.length - 1) : (i + (e.key === "ArrowDown" ? 1 : -1) + ts.length) % ts.length;
        focus(ts[n].id, { jump: true });
      }
    };
    const onMarks = (e) => {
      if (e && e.ref && e.ref !== key) return;
      paint();
      refresh();
      retry();
    };
    let lastWide = wide();
    const onResize = () => {
      if (!shell) return;
      const w = wide();
      if (w !== lastWide) { lastWide = w; refresh(); } else layout();
    };
    const onScroll = () => { if (!st.raf) st.raf = requestAnimationFrame(() => { st.raf = 0; slide(); }); };

    /* ---------- W106M: the + beside a line (o.gutter): a comment on that whole line ----------
       One button rides beside the line under the pointer (or the finger), left of its number, so every line shows it
       can take a comment. Its words never enter the line, so quotes and offsets stay the text's own */
    let plus = null, plusAt = null;
    const gutterOn = () => !!(o.gutter && shell && canW());
    const plusHide = () => { if (plus && !plus.contains(document.activeElement)) { plus.hidden = true; plusAt = null; } };
    const plusShow = (ln) => {
      const r = root();
      if (!gutterOn() || !ln || !r || r.hasAttribute("data-diff") || !ln.textContent.trim() || canvas.el.hidden) { plusHide(); return; }
      if (!plus) {
        plus = document.createElement("button");
        plus.type = "button";
        plus.className = "mk-plus";
        plus.setAttribute("data-mk-plus", "");
        plus.innerHTML = ui.icon("plus");
        plus.addEventListener("click", onPlus);
        canvas.el.appendChild(plus);
      }
      plusAt = ln.getAttribute("data-ln");
      const words = `Comment on ${lnWords(plusAt, true)}`;
      plus.setAttribute("aria-label", words);
      plus.title = words;
      plus.hidden = false;
      const pr = canvas.el.getBoundingClientRect(), lr = ln.getBoundingClientRect(), rr = r.getBoundingClientRect();
      const lh = parseFloat(getComputedStyle(ln).lineHeight) || 24, size = plus.offsetHeight || 24;
      plus.style.top = `${Math.round(lr.top - pr.top + Math.max(0, (Math.min(lh, lr.height) - size) / 2))}px`;
      plus.style.left = `${Math.max(0, Math.round(rr.left - pr.left - size - 4))}px`;
    };
    const plusPlace = () => { if (plus && plusAt && !plus.hidden) plusShow(lineAt(plusAt)); };
    const lineOf = (el) => { const r = root(); let x = el && el.nodeType === 3 ? el.parentNode : el; while (x && x.parentNode !== r) x = x.parentNode; return x && x.hasAttribute && x.hasAttribute("data-ln") ? x : null; };
    const onPlusMove = (e) => {
      if (!gutterOn() || (plus && (e.target === plus || plus.contains(e.target)))) return;
      const ln = lineOf(e.target) || (e.target === root() ? linesOf(root()).find((l) => { const b = l.getBoundingClientRect(); return e.clientY >= b.top && e.clientY < b.bottom; }) : null);
      if (ln) { if (ln.getAttribute("data-ln") !== plusAt || !plus || plus.hidden) plusShow(ln); }
    };
    /* a finger lifts off the glass and "leaves": the + stays where it was tapped */
    const onPlusLeave = (e) => { if (e.pointerType !== "touch" && !(e.relatedTarget && canvas.el.contains(e.relatedTarget))) plusHide(); };
    function onPlus(e) {
      e.preventDefault();
      e.stopPropagation();
      const ln = plusAt && lineAt(plusAt);
      if (!ln || !canW()) return;
      comment({ a: [plusAt, 0], b: [plusAt, ln.textContent.length] });
    }
    if (o.gutter && shell) {
      canvas.el.addEventListener("pointermove", onPlusMove);
      canvas.el.addEventListener("pointerdown", onPlusMove);
      canvas.el.addEventListener("pointerleave", onPlusLeave);
    }

    /* outside comments arrive with the review list (components/college.js) and the feedback store */
    const onOutside = (e) => { if (o.outside === false || (e && e.what && !/^(reviews|feedback|answers|pull|doc)$/.test(e.what))) return; paint(); refresh(); retry(); };
    /* a deep link asked for a line before its comments arrived (the review list, a teammate's marks): take it once they do */
    const retry = () => { if (st.want && !st.on && !st.draft) api.focusAt(st.want.at, st.want.x); };
    const offs = [SG.on("marks", onMarks), SG.on("feedback", onOutside), SG.on("college", onOutside)];
    if (o.outside !== false) { const C = SG.lane && SG.lane.college; try { if (C && C.freshen) C.freshen(); } catch (e) { /* none */ } }
    canvas.el.addEventListener("click", onCanvasClick);
    if (shell) {
      shell.panel.register(panel);
      const p = shell.panel.el;
      p.addEventListener("click", onPanelClick);
      p.addEventListener("submit", onPanelSubmit);
      p.addEventListener("input", onPanelInput);
      p.addEventListener("keydown", onPanelKey, true);
      p.addEventListener("focusout", onPanelOut);
      offs.push(shell.panel.onChange((id) => { if (id !== "comments") { st.body = null; shell.panel.el.removeAttribute("data-mk-track"); canvas.el.style.marginBottom = ""; if (st.draft) { st.draft = null; paint(); } } }));
      const sc = main();
      if (sc) sc.addEventListener("scroll", onScroll, { passive: true });
      document.addEventListener("keydown", onKey);
      window.addEventListener("resize", onResize);
    }
    bubble();
    paint();
    let api = null;
    api = {
      key, panel,
      paint() { paint(); layout(); },
      refresh,
      layout,
      setVer(v) { st.ver = v || "latest"; st.draft = null; paint(); refresh(); },
      comment,
      /* W106M: open the composer, on the whole bill or (at) a line */
      compose(at) {
        const ln = at && lineAt(at);
        if (ln && ln.textContent.trim()) { comment({ a: [String(at), 0], b: [String(at), ln.textContent.length] }); return; }
        st.draft = null;
        st.showDone = false;
        st.focusCompose = true;
        paint();
        openPanel();
      },
      focus,
      /* the comment on a line key, an outside one first, made the active one: for a deep link (?read=1&line=) */
      focusAt(at, x = {}) {
        st.want = { at: String(at), x, until: Date.now() + 15e3 };
        const ex = exts().find((y) => extAt(y) === String(at));
        const t = !ex && M.threads(key).find((y) => !y.done && !whole(y) && here(y) && String(y.a && y.a[0]) === String(at));
        if (ex || t || Date.now() > st.want.until) st.want = null;
        if (ex) { focusExt(ex, { stay: !!x.stay }); return ex.id; }
        if (t) { st.on = t.id; paint(); refresh(true); return t.id; }
        return null;
      },
      total,
      bubble,
      destroy() {
        offs.forEach((u) => { try { if (typeof u === "function") u(); } catch (e) { /* gone */ } });
        canvas.el.removeEventListener("click", onCanvasClick);
        canvas.el.removeEventListener("pointermove", onPlusMove);
        canvas.el.removeEventListener("pointerdown", onPlusMove);
        canvas.el.removeEventListener("pointerleave", onPlusLeave);
        if (plus) { plus.remove(); plus = null; }
        if (shell) {
          const p = shell.panel.el;
          p.removeEventListener("click", onPanelClick);
          p.removeEventListener("submit", onPanelSubmit);
          p.removeEventListener("input", onPanelInput);
          p.removeEventListener("keydown", onPanelKey, true);
          p.removeEventListener("focusout", onPanelOut);
          const sc = main();
          if (sc) sc.removeEventListener("scroll", onScroll);
          document.removeEventListener("keydown", onKey);
          window.removeEventListener("resize", onResize);
        }
        if (st.raf) cancelAnimationFrame(st.raf);
        if (st.pin) st.pin.remove();
        ["hl-1", "hl-2", "hl-3", "hl-4", "comment", "find"].forEach((l) => canvas.decorate(l, []));
      },
    };
    return api;
  };

  /* ---------- the master sheet ---------- */
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    const at = new Date(Date.now() - 36e5).toISOString();
    const t = { id: "k1", kind: "cm", q: "boards and commissions charged with the management and control of penal or correctional institutions", text: "This reaches the Board of Corrections. Flag for the criminal justice section.",
      by: { id: "u:kit-a", name: "Sam Reader" }, at, done: false, replies: [{ id: "k2", kind: "re", text: "Agreed. I will draft the referral.", by: { id: "u:kit-b", name: "Pat Member" }, at }] };
    kit.add({ id: "marks", group: "Blocks", name: "Text marks and comments", frame: "phone",
      helper: "SG.lane.marks (components/marks.js) · M.barHTML() over a selection · M.card(thread) · M.draftCard(anchor) · M.hlMenu(highlight) · M.attach(shell or canvas, key) on any document",
      variants: ["the selection bar: four highlights and Comment", "a thread with a reply", "a resolved thread", "a new comment"],
      demo: () => `<div class="mk-kit">${M.barHTML()}${M.card(t, { quote: true })}${M.card({ ...t, id: "k3", done: true, doneBy: { id: "u:kit-a", name: "Sam Reader" }, replies: [] }, { quote: true })}${M.draftCard({ q: t.q }, { quote: true })}</div>` });
  }
})();
