/* SG.ui: the shared components as helpers that return HTML strings, plus the motion readers.
   Rules every helper keeps:
   - data items carry data-src, and only with ids that resolve in __PROV__ (others are dropped);
   - interface words and digits carry data-ui;
   - a generated id gets a visible Generated flag (data-mark="generated"); demo ids lean on the page's
     data-mark-scope, which always shows one Demo flag;
   - quotes are verbatim, carry data-quote, and come only from moments with a speaker and a time;
   - nothing after SG.clock.now() is shown as having happened.
   shell.js adds the interactive helpers: more, sources, toast, insertAbove, wire, light. */
(function () {
  "use strict";
  const SG = (window.SG = window.SG || {});
  const ui = (SG.ui = SG.ui || {});
  const P = () => SG.prov || window.__PROV__ || {};
  const esc = (s) => SG.esc(s);

  /* guarded data access: a data gap shows as a quiet state, never as a crash */
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("SG.ui:", e && e.message); return fallback; }
  };

  /* ---------- ids and provenance attributes ---------- */
  ui.ids = (...xs) => {
    const out = [], seen = new Set(), p = P();
    const walk = (x) => {
      if (x == null || x === false) return;
      if (Array.isArray(x)) { x.forEach(walk); return; }
      if (typeof x === "object") { if (x.src) walk(x.src); return; }
      for (const id of String(x).split(/\s+/)) if (id && !seen.has(id) && p[id]) { seen.add(id); out.push(id); }
    };
    xs.forEach(walk);
    return out;
  };
  const kindIn = (list) => {
    const p = P();
    if (list.some((i) => (p[i] || {}).kind === "generated")) return "generated";
    if (list.some((i) => (p[i] || {}).kind === "demo")) return "demo";
    return null;
  };
  const isGen = (id) => (P()[id] || {}).kind === "generated";
  const srcAttr = (...xs) => { const l = ui.ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : ""; };
  /* data-src when there is a source, data-ui when the words are the interface's own */
  const tagOf = (...xs) => { const l = ui.ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const genFlag = (...xs) => (kindIn(ui.ids(...xs)) === "generated" ? ui.flag("generated") : "");
  const txt = (x, src) => (x == null ? null : typeof x === "object" ? { text: x.text, src: x.src != null ? x.src : src, say: x.say, sayForm: x.sayForm } : { text: String(x), src });
  /* a title said through SG.say keeps its data-say key (and form) next to its data-src */
  const sayTag = (t) => (t && t.say ? ` data-say="${esc(t.say)}"${t.sayForm ? ` data-say-form="${esc(t.sayForm)}"` : ""}` : "");
  const normRef = (r) => db(() => SG.db.ref(r), r) || r;
  const pct = (n) => `${(+n).toFixed(3)}%`;

  /* ---------- icons and the house mark ---------- */
  const ICONS = {
    today: '<rect x="4" y="9" width="16" height="11" rx="3"/><path d="M6.5 5.5h11M9 2.5h6"/>',
    record: '<rect x="3" y="6" width="13" height="12" rx="3"/><path d="M16 10l5-3v10l-5-3"/>',
    rooms: '<path d="M4 20V9l8-5 8 5v11"/><path d="M9 20v-6h6v6"/>',
    person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>',
    team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0"/><path d="M15.5 4.8a3.5 3.5 0 010 6.4M18 14.2a6.5 6.5 0 013.5 5.8"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
    comment: '<path d="M5 5h14a2 2 0 012 2v8a2 2 0 01-2 2h-7l-4 3.5V17H5a2 2 0 01-2-2V7a2 2 0 012-2z"/>',
    more: '<circle cx="5.5" cy="12" r="1.8" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.8" fill="currentColor" stroke="none"/>',
    play: '<path d="M8 6l10 6-10 6z" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/>',
    sound: '<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9.2a4 4 0 010 5.6M18.2 6.6a7.6 7.6 0 010 10.8"/>',
    mute: '<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    share: '<path d="M12 4v11M8 8l4-4 4 4"/><path d="M6 13v5a2 2 0 002 2h8a2 2 0 002-2v-5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    back: '<path d="M15 6l-6 6 6 6"/>',
    chev: '<path d="M7 10l5 5 5-5"/>',
    "chev-r": '<path d="M10 7l5 5-5 5"/>',
    doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
    /* a document that opens outside the app (an amendment's PDF on arkleg.state.ar.us): the page with an arrow out */
    "doc-out": '<path d="M12 21H6V3h7l5 5v3"/><path d="M13 3v5h5M9 12h4M9 16h2"/><path d="M15 21l6-6M17 15h4v4"/>',
    /* read it here, in the app: an open book */
    read: '<path d="M12 7c-1.7-1.4-4.3-2-8-2v13c3.7 0 6.3.6 8 2 1.7-1.4 4.3-2 8-2V5c-3.7 0-6.3.6-8 2z"/><path d="M12 7v13"/>',
    /* an amendment: the page with a pen stroke across its lines (the college desk's Amendments place) */
    amend: '<path d="M14 21H7V3h7l5 5v4"/><path d="M14 3v5h5M10 12h5M10 16h2"/><path d="M15 21l.6-2.6 4.6-4.6a1.4 1.4 0 012 2l-4.6 4.6z"/>',
    /* a pen nib icon */
    draft: '<path d="M12 21l-5.5-8.5L9 6h6l2.5 6.5z"/><path d="M12 21v-8.2"/><circle cx="12" cy="11.5" r="1.3"/><path d="M9 6V3h6v3"/>',
    list: '<path d="M5 5h3M5 12h3M5 19h3M11 5h8M11 12h8M11 19h8"/>',
    save: '<path d="M7 3.5h10a1 1 0 011 1V21l-6-4-6 4V4.5a1 1 0 011-1z"/>',
    "save-on": '<path d="M7 3.5h10a1 1 0 011 1V21l-6-4-6 4V4.5a1 1 0 011-1z" fill="currentColor"/>',
    count: '<path d="M6 6v12M10 6v12M14 6v12M18 6v12M4 16.5L20 7.5"/>',
    clip: '<circle cx="6" cy="7" r="2.6"/><circle cx="6" cy="17" r="2.6"/><path d="M8.3 8.4L19 17M8.3 15.6L19 7"/>',
    less: '<circle cx="12" cy="12" r="8"/><path d="M8.5 12h7"/>',
    bell: '<path d="M6 16v-5a6 6 0 0112 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 004 0"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V7.5a3.5 3.5 0 017 0v3"/>',
    again: '<path d="M5 12a7 7 0 1 0 2.1-5"/><path d="M5 4v4h4"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    hearings: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/>',
    settings: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
    link: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    /* the document bar's Undo and Redo */
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 000 11H13"/>',
    sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
    "arrow-up": '<path d="M12 19V5M6 11l6-6 6 6"/>',
    download: '<path d="M12 4v11M8 11l4 4 4-4"/><path d="M5 19h14"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/>',
    ask: '<path d="M5 5h14a1 1 0 011 1v9a1 1 0 01-1 1h-7l-4 3.5V16H5a1 1 0 01-1-1V6a1 1 0 011-1z"/><path d="M9.5 9.2a2.5 2.5 0 014.6 1.3c0 1.5-2.1 1.7-2.1 2.9"/>',
    feedback: '<path d="M5 5h14a1 1 0 011 1v9a1 1 0 01-1 1h-7l-4 3.5V16H5a1 1 0 01-1-1V6a1 1 0 011-1z"/><path d="M12 8.2v3.4M12 13.6v.1"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4.5l3 2"/>',
    /* Sources: a stack of records (two cards), apart from the report's page */
    sources: '<path d="M8.5 3.5h11v13h-11z"/><path d="M5 7.5v13h11"/><path d="M11.5 8h5M11.5 11.5h5"/>',
    /* a client report: a clipboard page */
    report: '<path d="M6 5h2.5M15.5 5H18v16H6V5"/><path d="M9 3.5h6v3H9z"/><path d="M9 11h6M9 14.5h6M9 18h3.5"/>',
    /* a committee's action (Today's Recommended rows): the scales */
    committee: '<path d="M12 4v16M8 20h8M5 7h14"/><path d="M5 7l-2.8 6.5h5.6zM19 7l-2.8 6.5h5.6z"/>',
  };
  const SPRITE = `<svg class="sg-sprite" id="sg-sprite" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg"><defs>` +
    `<mask id="sg-fm" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><rect width="100" height="100" fill="white"/><circle cx="65.4" cy="20.1" r="9.0" fill="black"/></mask>` +
    `<clipPath id="sg-sc"><path d="M35.5 55 H64.5 V66 L50 77.5 L35.5 66 Z"/></clipPath></defs>` +
    Object.entries(ICONS).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24">${v}</symbol>`).join("") +
    `<symbol id="sg" viewBox="0 0 100 100"><g mask="url(#sg-fm)"><rect x="18.5" y="18.5" width="63" height="63" rx="10" transform="rotate(45 50 50)" fill="none" stroke="currentColor" stroke-width="5.2"/></g>` +
    `<path d="M65.4 13.7Q66.68 18.82 71.8 20.1Q66.68 21.38 65.4 26.5Q64.12 21.38 59 20.1Q64.12 18.82 65.4 13.7Z" style="fill:var(--mark-star)"/>` +
    `<g transform="translate(-0.06 -1.84) translate(50 50) scale(1.1) translate(-50 -50)" fill="currentColor"><rect x="49.3" y="25.5" width="1.5" height="11"/><path d="M50.8 25.5 H58 L56.2 28.2 L58 30.9 H50.8 Z"/><path d="M37.5 47.5 A12.5 12.5 0 0 1 62.5 47.5 Z"/><rect x="35" y="49.2" width="30" height="3.4" rx="1"/>` +
    `<g clip-path="url(#sg-sc)"><rect x="35.50" y="55" width="3.9" height="23" rx="1.2"/><rect x="41.77" y="55" width="3.9" height="23" rx="1.2"/><rect x="48.05" y="55" width="3.9" height="23" rx="1.2"/><rect x="54.33" y="55" width="3.9" height="23" rx="1.2"/><rect x="60.60" y="55" width="3.9" height="23" rx="1.2"/></g></g></symbol></svg>`;
  const inject = () => { if (!document.getElementById("sg-sprite")) document.body.insertAdjacentHTML("afterbegin", SPRITE); };
  if (document.body) inject(); else document.addEventListener("DOMContentLoaded", inject);
  ui.iconNames = () => Object.keys(ICONS);

  /* icon(name, "cls") or icon(name, {cls, size, label}); a label makes it an image with a name */
  ui.icon = (name, o) => {
    const opt = typeof o === "string" ? { cls: o } : o || {};
    const size = opt.size ? ` width="${+opt.size}" height="${+opt.size}"` : "";
    const a11y = opt.label ? ` role="img" aria-label="${esc(opt.label)}"` : ' aria-hidden="true"';
    return `<svg class="sg-i${opt.cls ? " " + esc(opt.cls) : ""}"${size}${a11y} focusable="false"><use href="#i-${esc(name)}"/></svg>`;
  };
  ui.mark = (o = 30) => {
    const size = typeof o === "object" ? +(o.size || 30) : +o || 30;
    return `<svg class="sg-mark" width="${size}" height="${size}" aria-hidden="true" focusable="false"><use href="#sg"/></svg>`;
  };

  /* ---------- motion: tokens read at call time, so reduced motion (0s) always wins ---------- */
  ui.motion = (name) => {
    const v = getComputedStyle(document.documentElement).getPropertyValue("--" + String(name).replace(/^--/, "")).trim();
    const m = v.match(/^(-?[\d.]+)(ms|s)$/);
    return m ? parseFloat(m[1]) * (m[2] === "s" ? 1000 : 1) : v;
  };
  ui.anim = (el, keyframes, o = {}) => {
    if (!el || !el.animate) return null;
    const dur = typeof o.dur === "number" ? o.dur : ui.motion(o.dur || "dur-2");
    if (!dur) return null;
    const ease = ui.motion(o.ease || "ease-spring") || ui.motion("ease-out");
    const delay = typeof o.delay === "number" ? o.delay : o.delay ? ui.motion(o.delay) : 0;
    try { return el.animate(keyframes, { duration: dur, easing: ease, delay, fill: o.fill || "both" }); } catch (e) { return null; }
  };

  /* ---------- rule 60: a height animation never slices a glyph ----------
     SG.ui.collapse(el, {fade, close, delay, remove}): the content fades to 0 first (o.fade, a token or ms, --dur-lamp by
     default), then the box closes (o.close, --dur-1 by default): its height, padding and border go to 0 together with the
     gap it takes in a flex or grid parent (a negative margin as wide as the gap), so nothing below snaps when it goes; then
     the box is hidden (o.remove: removed). Defaults: gone by 280 ms. o.at starts the close earlier, during the fade's tail
     (o.ease its easing, ease-out by default), and o.soft softens the box's bottom edge while it closes, so the rising edge
     never cuts a faint glyph (Count's team block). Returns {finished, cancel}.
     SG.ui.reveal(el, {open, delay, wordsAt}): the reverse for a box just inserted: its height, padding and gap open over o.open
     (--dur-2 by default), soft at the start, so the empty band is under about 24 px when its words start; its content (its
     children; the box's own ::before, such as a row's dot, rides with the box and is never clipped at the side) comes in from
     30 percent of the open (o.wordsAt) and is whole when the box is. Returns {finished, words, cancel}: words resolves when
     the words start to come in, for a count that changes with them ("8 new").
     Reduced motion: at once. */
  const msOf = (v, d) => (typeof v === "number" ? v : +ui.motion(v || d) || 0);
  const boxGap = (el) => {
    const p = el.parentElement;
    if (!p) return { gap: 0, side: "marginTop" };
    const cs = getComputedStyle(p);
    const col = cs.display.includes("grid") || (cs.display.includes("flex") && cs.flexDirection.startsWith("column"));
    const gap = col ? parseFloat(cs.rowGap) || 0 : 0;
    /* the gap a box takes sits on the side it shares with a visible sibling: above it, or below it when it leads */
    let prev = el.previousElementSibling;
    while (prev && getComputedStyle(prev).display === "none") prev = prev.previousElementSibling;
    return { gap, side: prev ? "marginTop" : "marginBottom" };
  };
  const shut = (kf) => ({ height: kf.h, paddingTop: kf.pt, paddingBottom: kf.pb, borderTopWidth: kf.bt, borderBottomWidth: kf.bb });
  ui.collapse = (el, o = {}) => {
    const none = { finished: Promise.resolve(), cancel() {} };
    if (!el) return none;
    const end = () => { if (o.remove) { if (el.parentNode) el.remove(); } else { el.hidden = true; el.style.display = "none"; } };
    const fade = o.leave ? (+ui.motion("dur-1") > 0 ? Math.max(msOf(o.fade, "dur-tick"), +ui.motion("dur-tick") || 0) : 0) : msOf(o.fade, "dur-lamp"), close = msOf(o.close, "dur-1"), delay = msOf(o.delay, "dur-0");
    if (!el.animate || !el.isConnected || !(fade + close > 0)) { end(); return none; }
    const cs = getComputedStyle(el), g = boxGap(el), m0 = parseFloat(cs[g.side]) || 0;
    const from = { h: `${el.getBoundingClientRect().height}px`, pt: cs.paddingTop, pb: cs.paddingBottom, bt: cs.borderTopWidth, bb: cs.borderBottomWidth };
    const to = { h: "0px", pt: "0px", pb: "0px", bt: "0px", bb: "0px" };
    el.style.overflow = "hidden";
    el.style.minHeight = "0px";
    el.style.boxSizing = "border-box";
    const lin = ui.motion("ease-linear") || "linear";
    /* r6pre: o.at starts the close during the fade's tail (ms or a token, from the start; default: once the fade ends), so
       the list below glides while the words finish fading; o.soft (a mask token, "mask-bar" for true) softens the box's
       bottom edge from the close's start, so the edge that rises through the last faint words never cuts a glyph */
    const at = o.at != null ? delay + msOf(o.at) : delay + fade;
    /* when the close starts in the fade's tail, the words are nearly gone (0.15) where the edge first rises and finish
       fading as it climbs, so no row reads as wiped away at half strength */
    const k = fade > 0 ? (at - delay) / fade : 1;
    /* rule 64: o.leave fades the words on LEAVE (held, then gone) instead of the fast start, so the exit reads over the
       whole fade (at least --dur-tick); start the close late in it (o.at about 85 percent of the fade) */
    const fk = o.leave ? kfLeave(false) : k > 0 && k < 1 ? [{ opacity: 1 }, { opacity: 0.15, offset: k }, { opacity: 0 }] : [{ opacity: 1 }, { opacity: 0 }];
    const a1 = el.animate(fk, { duration: Math.max(1, fade), delay, easing: lin, fill: "both" });
    const a2 = el.animate([{ ...shut(from), [g.side]: `${m0}px` }, { ...shut(to), [g.side]: `${m0 - g.gap}px` }],
      { duration: Math.max(1, close), delay: at, easing: ui.motion(o.ease || "ease-out") || lin, fill: "both" });
    const mask = o.soft ? ui.motion(o.soft === true ? "mask-bar" : o.soft) : "";
    const a3 = mask ? el.animate([{ maskImage: mask, webkitMaskImage: mask }, { maskImage: mask, webkitMaskImage: mask }],
      { duration: Math.max(1, close), delay: at, fill: "forwards" }) : null;
    const finished = a2.finished.then(end, () => {});
    return { finished, cancel() { a1.cancel(); a2.cancel(); if (a3) a3.cancel(); el.style.overflow = ""; el.style.minHeight = ""; } };
  };
  ui.reveal = (el, o = {}) => {
    const none = { finished: Promise.resolve(), words: Promise.resolve(), cancel() {} };
    if (!el) return none;
    const open = msOf(o.open, "dur-2"), delay = msOf(o.delay, "dur-0");
    if (!el.animate || !el.isConnected || !(open > 0)) return none;
    const cs = getComputedStyle(el), g = boxGap(el), m0 = parseFloat(cs[g.side]) || 0;
    const px = (v) => parseFloat(v) || 0;
    const full = { h: el.getBoundingClientRect().height, pt: px(cs.paddingTop), pb: px(cs.paddingBottom), bt: px(cs.borderTopWidth), bb: px(cs.borderBottomWidth) };
    const cp = el.style.clipPath, bs = el.style.boxSizing;
    /* round 6 (rule 68): the box clips only top and bottom while it opens, so a dot or mark that sits outside its left
       edge (Today's new-row dot at -16 px) rides with it unclipped; overflow: hidden cut it */
    el.style.clipPath = "inset(0 calc(-1 * var(--s-6)) 0 calc(-1 * var(--s-6)))";
    el.style.boxSizing = "border-box";
    /* the open starts soft (22 percent of the height at 30 percent of the time), so the band is under about 24 px when the
       words start; then it runs fast and settles. Linear between the stops, from the tokens. */
    const at = (f) => ({ height: `${full.h * f}px`, paddingTop: `${full.pt * f}px`, paddingBottom: `${full.pb * f}px`, borderTopWidth: `${full.bt * f}px`, borderBottomWidth: `${full.bb * f}px`, [g.side]: `${m0 - g.gap * (1 - f)}px` });
    const lin = ui.motion("ease-linear") || "linear";
    const box = el.animate([at(0), { ...at(0.22), offset: 0.3 }, { ...at(0.74), offset: 0.6 }, { ...at(0.95), offset: 0.82 }, at(1)],
      { duration: open, delay, easing: lin, fill: "backwards" });
    /* the words come in from 30 percent of the open and are whole when the box is (o.wordsAt: another share) */
    const wa = typeof o.wordsAt === "number" ? Math.min(0.9, Math.max(0, o.wordsAt)) : 0.3;
    const kids = [...el.children].map((c) => c.animate([{ opacity: 0 }, { opacity: 0, offset: wa }, { opacity: 1 }],
      { duration: open, delay, easing: lin, fill: "backwards" }));
    /* words: resolves when the words start to come in, so a caller can change a count with them ("8 new") */
    const words = new Promise((res) => setTimeout(res, delay + open * wa));
    const back = () => { el.style.clipPath = cp; el.style.boxSizing = bs; };
    const finished = box.finished.then(back, back);
    return { finished, words, cancel() { box.cancel(); kids.forEach((k) => k.cancel()); back(); } };
  };

  /* ---------- small parts ---------- */
  ui.time = (at, o = {}) => {
    if (o.unknown || at == null || at === "") return ui.unknown(o.text || (typeof o.unknown === "string" ? o.unknown : "Time not posted"), { src: o.src });
    const t = SG.time.ms(at);
    const f = o.fmt || "when";
    const label = ui.nbTime(o.text || (f === "clock" ? SG.time.clock(t) : f === "date" ? SG.time.date(t) : f === "day" ? (SG.time.dateTime ? SG.time.dateTime(t) : `${SG.time.date(t)}, ${SG.time.clock(t)}`) : SG.time.when(t)));
    return `<time class="sg-time${o.brass ? " sg-time--brass" : ""}" datetime="${esc(new Date(t).toISOString())}"${srcAttr(o.src)}>${esc(label)}</time>`;
  };
  /* SG.ui.accountDate(iso): the day of something that really happened on the reader's account (an alert, a review, a
     moment): "Today", "Yesterday", else the date ("Wed, Nov 11", with the year when it is not this year). Null when the
     date is not known. */
  ui.accountDate = (iso) => {
    const t = iso == null || iso === "" ? NaN : SG.time.ms(iso);
    if (!Number.isFinite(t)) return null;
    const now = Date.now();
    if (SG.time.ymd(t) === SG.time.ymd(now)) return "Today";
    if (SG.time.ymd(t) === SG.time.ymd(now - 864e5)) return "Yesterday";
    return SG.time.ymd(t).slice(0, 4) === SG.time.ymd(now).slice(0, 4) ? SG.time.date(t) : SG.time.long(t);
  };
  /* SG.ui.nbTime(text): "9:12 AM" keeps AM or PM on the time's line (a no-break space), in every time the kit prints */
  ui.nbTime = (s) => String(s == null ? "" : s).replace(/(\d) (AM|PM)\b/g, "$1\u00a0$2");
  /* SG.ui.keep(text): a short last word (5 letters or fewer) stays on the line with the word before it, for headlines and statuses */
  ui.keep = (s) => String(s == null ? "" : s).replace(/ (\S{1,5})$/, "\u00a0$1");
  /* SG.ui.keepLast(text): in a name of three words or more the last word, whatever its length, stays on the line with the
     word before it ("Needs Action / Report" breaks as "Needs / Action Report"); a two-word name is left to wrap as it fits */
  ui.keepLast = (s) => { const t = String(s == null ? "" : s); return t.trim().split(/\s+/).length > 2 ? t.replace(/(\S)(\s*[ \t\r\n\f\v]\s*)(\S+)(\s*)$/, "$1\u00a0$3$4") : t; };
  ui.dot = () => `<span class="sg-dot" aria-hidden="true"></span>`;
  /* one kind map: the same kind always reads the same and wears the same square, whatever a lane passes.
     Votes, counts and committee actions are slate (Count), moments and clips spruce (Clips), local bodies walnut
     (Local). Brass never marks a kind: it is "changed for you". A chamber's roll call is a "vote" ("Senate vote" everywhere); a bare "Roll Call" is a local agenda's attendance section and keeps its posted words (FC22, FC23). */
  const KIND = [
    [/^((?:senate|house|joint)\s+)?vote$|^((?:senate|house|joint)\s+)roll call$/i, "slate", (m) => `${m[1] || m[2] || ""}vote`.replace(/^./, (c) => c.toUpperCase())],
    [/^(?:team\s+)?count$|^committee$|^scheduled$/i, "slate"],
    [/^(?:moments?|clips?)$/i, "spruce"],
    [/^local$/i, "walnut"],
  ];
  ui.kindOf = (text, tick) => {
    const t = String(text == null ? "" : text).trim();
    for (const [re, hue, name] of KIND) { const m = re.exec(t); if (m) return { text: name ? name(m) : t, tick: hue }; }
    return { text: t, tick: tick && tick !== "brass" ? tick : tick === "brass" ? "photo" : "" };
  };
  ui.kind = (text, o = {}) => {
    const k = ui.kindOf(text, o.tick);
    return `<span class="sg-kind"${tagOf(o.src)}>${o.live ? ui.dot() : k.tick ? `<i class="sg-tick sg-tick--${esc(k.tick)}" aria-hidden="true"></i>` : ""}<span>${esc(ui.nbTime(k.text))}</span></span>`;
  };
  ui.reason = (text, o = {}) => (text ? `<span class="sg-reason${o.brass ? " sg-reason--brass" : ""}"${tagOf(o.src)}><span>${esc(text)}</span></span>` : "");

  ui.portrait = (p, o = {}) => {
    if (!p) return "";
    const po = p.portrait || (p.file || p.full ? p : null);
    const size = o.size || "m";
    const small = size === "s" || size === "m";
    const file = po ? (small ? po.thumb || po.file : po.full || po.file) : null;
    /* square: a 1:1 crop for tight rows and grids (the default is 4:5) */
    const cls = `sg-portrait sg-portrait--${size}${o.square ? " sg-portrait--sq" : ""}${o.cls ? " " + o.cls : ""}`;
    if (!file) return `<span class="${cls}" aria-hidden="true"></span>`;
    const alt = o.alt != null ? o.alt : po.alt || "";
    return `<img class="${cls}" src="${esc(file)}" alt="${esc(alt)}" decoding="async"${srcAttr(po.src)}>`;
  };
  ui.chip = (text, o = {}) => {
    const cls = `sg-chip${o.on ? " sg-chip--on" : ""}${o.brass ? " sg-chip--brass" : ""}${o.slate ? " sg-chip--slate" : ""}`;
    const inner = `${o.icon ? ui.icon(o.icon) : ""}<span>${esc(text)}</span>`;
    const a = `${tagOf(o.src)}${o.attrs ? " " + o.attrs : ""}`;
    return o.href ? `<a class="${cls}" href="${esc(o.href)}"${a}>${inner}</a>` : `<span class="${cls}"${a}>${inner}</span>`;
  };
  ui.button = (label, o = {}) => {
    const iconOnly = !label || o.iconOnly;
    /* rule 42: the live Watch control is the teal live fill ("live"); a Clip action is the dark spruce clip fill ("clip").
       Every spruce button is a Watch or Play control (with or without the live dot), so it takes the live fill too;
       the old mid spruce fill sat too close to the clip fill (kit-ui wave 2 note, today.js quote-state Watch). */
    const kind = o.kind === "spruce" ? "live" : o.kind || "secondary";
    const c = `sg-btn sg-btn--${kind}${o.size ? " sg-btn--" + o.size : ""}${iconOnly ? " sg-btn--icon" : ""}${o.cls ? " " + o.cls : ""}`;
    /* Tal, Nov 6: a Watch control (o.live) leads with the play icon, never the pulsing dot; the dot stays on status lines */
    const inner = `${o.live ? ui.icon(o.icon || "play") : o.icon ? ui.icon(o.icon) : ""}${iconOnly ? "" : `<span>${esc(label)}</span>`}`;
    const aria = o.aria || (iconOnly && label ? label : "");
    const a = `${aria ? ` aria-label="${esc(aria)}"` : ""}${iconOnly ? "" : tagOf(o.src)}${o.act ? ` data-act="${esc(o.act)}"` : ""}${o.attrs ? " " + o.attrs : ""}`;
    return o.href ? `<a class="${c}" href="${esc(o.href)}"${a}>${inner}</a>` : `<button class="${c}" type="${o.type || "button"}"${a}>${inner}</button>`;
  };
  ui.moreBtn = (ref, o = {}) =>
    `<button class="sg-btn sg-btn--${o.kind || "quiet"} sg-btn--icon${o.size ? " sg-btn--" + o.size : ""} sg-more" type="button" data-act="more" data-more="${esc(ref || "")}"${o.follow ? ` data-follow="${esc(o.follow)}"` : ""} aria-haspopup="menu" aria-label="${esc(o.label || "More actions")}">${ui.icon("more")}</button>`;
  ui.kbd = (keys) => `<kbd class="sg-kbd" data-ui>${esc(keys)}</kbd>`;
  ui.flag = (kind = "demo", o = {}) => {
    const g = kind === "generated";
    return `<span class="sg-flag sg-flag--${g ? "gen" : "demo"}${o.inline ? " sg-flag--inline" : ""}" data-mark="${g ? "generated" : "demo"}" data-ui>${esc(o.text || (g ? "Generated" : "Demo"))}</span>`;
  };
  /* SG.ui.genMark(): the one quiet Generated mark, inline at the end of a generated text or in its Sources line (rule 40) */
  ui.genMark = (o = {}) => ui.flag("generated", { ...o, inline: true });
  /* SG.ui.machineLabel(o): the transcript end mark (rule 49), "Uncorrected transcript", one wording, in the Generated mark's
     type and colour and never a chip or its own line: it ends a quote's meta or Sources line (o.lead puts "· " before it).
     The panel-foot form of a running transcript takes its one time, o.through ("9:11:57 AM") or o.at (an instant, printed with
     seconds), with o.src behind the time: "Uncorrected transcript through 9:11:57 AM". o.field: on a photo or a dark field. */
  const fSecs = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit", second: "2-digit" });
  ui.machineLabel = (o = {}) => {
    const thru = o.through != null && o.through !== "" ? String(o.through) : o.at != null ? db(() => fSecs.format(new Date(SG.time.ms(o.at))), "") : "";
    const t = thru ? ` <span class="sg-machine-t"${tagOf(o.src)}>through ${esc(ui.nbTime(thru))}</span>` : "";
    return `<span class="sg-machine${o.field ? " sg-machine--field" : ""}${thru ? " sg-machine--foot" : ""}" data-ui>` +
      `${o.lead === "sep" ? '<span class="sg-quote-sep" aria-hidden="true">·</span>' : o.lead ? '<span aria-hidden="true">· </span>' : ""}Uncorrected transcript${t}</span>`;
  };
  /* is this moment's text from a machine transcript (its words cite transcript segments)? */
  const fromTranscript = (m) => !!m && ui.ids(m.caption_src, m.excerpt_src, m.quote_line && m.quote_line.src).some((i) => /^seg:/.test(String(i)));
  /* a lit badge: a small round object lit like a lamp (gradient, top highlight, soft glow), for a finished state ("Clip ready") */
  ui.badge = (icon = "check", o = {}) =>
    `<span class="sg-badge${o.tone === "brass" ? " sg-badge--brass" : ""}${o.size === "s" ? " sg-badge--s" : ""}${o.cls ? " " + esc(o.cls) : ""}" aria-hidden="true">${ui.icon(icon)}</span>`;
  const HUES = ["umber", "clay", "plum", "stone"]; /* teammate hues no product owns (tokens.css --hue-*), one per person */
  ui.teamHue = (m) => {
    const id = String((m && (m.id || m.ref)) || m || "");
    const ids = db(() => { const t = SG.db.team; return [t.me, ...(t.teammates || [])].filter(Boolean).map((x) => String(x.id)); }, []);
    let i = [...new Set(ids)].indexOf(id);
    if (i < 0) i = [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    return HUES[i % HUES.length];
  };
  ui.initials = (m, o = {}) => (m ? `<span class="sg-initials${o.size ? ` sg-initials--${esc(o.size)}` : ""} sg-hue--${ui.teamHue(m)}${o.cls ? " " + esc(o.cls) : ""}"${tagOf(m.src)}>${esc(m.initials || "")}</span>` : "");
  ui.unknown = (text = "Not known yet", o = {}) => `<span class="sg-unknown"${tagOf(o.src)}>${esc(text)}</span>`;

  /* day bars: one 16 x 5 bar per weekday, brass when something happened */
  ui.bars = (days = [], o = {}) => {
    if (!days.length) return "";
    const today = SG.time.ymd(SG.clock.now());
    const lit = days.filter((d) => d.lit && d.date <= today);
    const aria = o.aria || `Active ${lit.map((d) => d.label).join(", ") || "no days"} this week`;
    const held = typeof ui.barsHeld === "function" ? ui.barsHeld() : null;
    const ids0 = held ? ui.ids(o.src, days.map((d) => d.src)) : [];
    const hold = held && ids0.some((i) => held.ids.includes(i)) ? held.day : null;
    const bars = days.map((d) => `<i class="sg-bar${d.lit && d.date <= today ? " is-on" : ""}${d.date === today ? " is-today" : ""}${hold && d.date === hold && d.lit ? " is-hold" : ""}" data-day="${esc(d.date)}"></i>`).join("");
    const labs = o.labels ? days.map((d) => `<b class="sg-bars-lab${d.date === today ? " is-today" : ""}">${esc(String(d.label || "").slice(0, 1))}</b>`).join("") : "";
    /* a bar says only that the record shows activity that day; the day's generated topic lines are not shown, so they are not cited */
    const p = P(), ids = ui.ids(o.src, lit.map((d) => d.src)).filter((i) => (p[i] || {}).kind !== "generated");
    return `<span class="sg-bars" style="--n:${days.length}" role="img" aria-label="${esc(aria)}"${ids.length ? ` data-src="${esc(ids.join(" "))}"` : ""}>${bars}${labs}</span>`;
  };

  /* ---------- lamps: one per seat, grouped yes, unknown or not voting, no, vacant ---------- */
  const POS_CLASS = { yes: "is-y", no: "is-n", not_voting: "is-x", excused: "is-x", present: "is-x", unknown: "is-u", vacant: "is-v" };
  const ORDER = {
    expected: { yes: 0, unknown: 1, not_voting: 1, excused: 1, present: 1, no: 2, vacant: 3 },
    result: { yes: 0, not_voting: 1, excused: 1, present: 1, unknown: 1, no: 2, vacant: 3 },
  };
  ui.lamps = (spec, o = {}) => {
    if (!spec) return "";
    const raw = Array.isArray(spec) ? spec : spec.lamps || spec.members || [];
    const mode = o.mode || (spec.lamps ? "expected" : "result");
    const ord = ORDER[mode] || ORDER.result;
    /* a lamp may carry state (firm | maybe | moved), cls, key (data-lamp, matched by o.mark) and step (its place in the call) */
    const list = raw.map((x, i) => (typeof x === "string" ? { pos: x, i }
      : { pos: x.pos || x.position || "unknown", i, cls: `${x.state ? "sg-lamp--" + x.state : ""}${x.state && x.cls ? " " : ""}${x.cls || ""}`, key: x.key != null ? String(x.key) : x.slug || x.legislator_id || "", step: x.step }));
    if (o.order !== false) list.sort((a, b) => (ord[a.pos] ?? 1) - (ord[b.pos] ?? 1) || a.i - b.i);
    const N = list.length;
    if (!N) return ui.unknown("No roll in the record", { src: o.src });
    const th = spec.threshold || {};
    const needed = o.needed != null ? o.needed : th.needed != null ? th.needed : null;
    const lit = o.lit != null ? o.lit : mode === "result";
    const layout = o.layout || "arc";
    const c = list.reduce((a, x) => ((a[x.pos] = (a[x.pos] || 0) + 1), a), {});
    const nv = (c.not_voting || 0) + (c.present || 0);
    const aria = o.label || [c.yes ? `${c.yes} yes` : "", c.no ? `${c.no} no` : "", c.excused ? `${c.excused} excused` : "", nv ? `${nv} not voting` : "", c.unknown ? `${c.unknown} ${unmarkedWord()}` : "",
      c.vacant ? `${c.vacant} vacant` : "", needed ? `${needed} needed` : ""].filter(Boolean).join(", ");
    const src = srcAttr(o.src, spec.src, th.src, spec.basis && spec.basis.src);
    const cls = `sg-lamps sg-lamps--${layout}${lit ? " is-lit" : ""}${o.field ? " sg-lamps--field" : ""}${o.cls ? " " + o.cls : ""}`;
    const light = o.animate === false ? "" : " data-light";
    const step = (i) => (list[i].step != null ? +list[i].step : Math.round((i * 35) / N));
    const mark1 = o.mark != null ? String(o.mark) : null;
    const lampCls = (x) => `sg-lamp ${POS_CLASS[x.pos] || "is-u"}${x.cls ? " " + esc(x.cls) : ""}${mark1 && x.key === mark1 ? " sg-lamp--mark" : ""}`;
    const lampKey = (x) => (x.key && (o.keys || mark1 || x.cls) ? ` data-lamp="${esc(x.key)}"` : "");
    if (layout === "strip") {
      /* past 50 seats the strip takes two rows, filled column by column so yes still reads left to right */
      const rows = N > 50 ? 2 : 1, cols = Math.ceil(N / rows);
      const at = (k) => pct((k / cols) * 100);
      let mark = "";
      if (needed && needed < N) {
        if (rows === 1) mark = `<i class="sg-lamps-mark" style="--at:${pct((needed / N) * 100)}"></i>`;
        else {
          const top = Math.ceil(needed / 2), bottom = Math.floor(needed / 2);
          mark = top === bottom ? `<i class="sg-lamps-mark" style="--at:${at(top)}"></i>`
            : `<i class="sg-lamps-mark is-top" style="--at:${at(top)}"></i><i class="sg-lamps-mark is-bottom" style="--at:${at(bottom)}"></i>`;
        }
      }
      return `<div class="${cls}${rows > 1 ? " is-2row" : ""}" style="--n:${cols}" role="img" aria-label="${esc(aria)}" data-mode="${mode}"${light}${src}>` +
        list.map((x, i) => `<i class="${lampCls(x)}" style="--i:${step(i)}"${lampKey(x)}></i>`).join("") + mark + `</div>`;
    }
    /* the arc is the one hemicycle (SG.ui.hemicycle): a lit result lights its lamps; an expected count draws team marks inside the
       sockets (firm, maybe) and the expected vote as ghost rings on the seats nobody has marked; moved seats ring brass */
    const seats = list.map((x, i) => {
      const cl = x.cls || "", firm = /sg-lamp--firm/.test(cl), maybe = /sg-lamp--maybe/.test(cl), moved = /sg-lamp--moved/.test(cl);
      const p = x.pos, yn = p === "yes" || p === "no";
      if (lit && mode === "result") return { lamp: p === "unknown" ? null : p, moved, key: x.key, me: mark1 != null && x.key === mark1, k: step(i) };
      const mk = maybe ? "maybe" : firm && yn ? p : null;
      return { lamp: p === "vacant" ? "vacant" : null, mark: mk, ghost: !mk && yn ? p : null, moved, key: x.key, me: mark1 != null && x.key === mark1, k: step(i) };
    });
    /* the threshold tick stands only beside its own label, the "18 needed" in the hollow (rule 68) */
    const a = rcSeats(seats, { needed: o.center === false || o.center ? null : needed, keys: !!(o.keys || mark1) });
    const center = o.center === false ? "" : o.center ? `<div class="sg-rc-c sg-rc-c--need">${o.center}</div>` : needed ? `<div class="sg-rc-c sg-rc-c--need"><span class="sg-lamps-need"><b>${needed}</b>needed</span></div>` : "";
    return `<div class="sg-hc${o.field ? " sg-rc--field" : ""}${o.cls ? " " + o.cls : ""}" data-mode="${mode}"><div class="sg-rc-arc" role="img" aria-label="${esc(aria)}"${src}${a.style}>${a.html}${center}</div></div>`;
  };

  /* ---------- quotes: verbatim, with speaker, seat and the time the words were said ---------- */
  const normW = (w) => String(w || "").toLowerCase().replace(/[^a-z0-9$.]/g, "").replace(/\.$/, "");
  const quoteAt = (m, text) => {
    if (!m || !m.at) return null;
    const words = m.words || [];
    const first = String(text || "").replace(/^[.\s…]+/, "").split(/\s+/).slice(0, 3).map(normW);
    if (words.length && first.length && m.start_ms != null && m.cut_offset_ms != null) {
      for (let i = 0; i + first.length <= words.length; i++) {
        if (first.every((w, k) => normW(words[i + k].w) === w)) return SG.time.ms(m.at) - m.start_ms + m.cut_offset_ms + words[i].s;
      }
    }
    return SG.time.ms(m.at);
  };
  /* prose: escaped text whose decimal points open up ("3.7" never reads "37" at 13 px). The period keeps its
     place in the text, so copy, search and provenance read the same words. */
  ui.prose = (s) => esc(s).replace(/(\d)\.(\d)/g, '$1<span class="sg-dec">.</span>$2');
  /* SG.ui.popPlace(a, p, W, H, o): rule 59, where a popover hangs from the control that opened it. a: the trigger's box
     {x, y, w, h} in the host's space; p: the panel's {w, h}; W, H: the host's size; o.align "start" | "end" (default).
     Under the trigger when the panel fits there whole, else above it, else beside it (the side with room) with its top at
     the trigger's top; never over the trigger. When no side holds it whole it hangs under (or above) the trigger with
     maxH, and the panel scrolls inside. Returns {left, top, side, maxH}. */
  ui.popPlace = (a, p, W, H, o = {}) => {
    const m = 8, gap = 6;
    const fitX = (l) => Math.max(m, Math.min(W - p.w - m, l));
    const left = fitX(o.align === "start" ? a.x : a.x + a.w - p.w);
    const below = H - m - (a.y + a.h + gap), above = a.y - gap - m;
    if (p.h <= below) return { left, top: a.y + a.h + gap, side: "below", maxH: 0 };
    if (p.h <= above) return { left, top: a.y - gap - p.h, side: "above", maxH: 0 };
    const rightRoom = W - m - (a.x + a.w + gap), leftRoom = a.x - gap - m;
    if (Math.max(rightRoom, leftRoom) >= p.w) {
      const r = rightRoom >= p.w;
      const h = Math.min(p.h, H - 2 * m);
      return { left: r ? a.x + a.w + gap : a.x - gap - p.w, top: Math.max(m, Math.min(H - h - m, a.y)), side: r ? "right" : "left", maxH: h < p.h ? h : 0 };
    }
    return below >= above ? { left, top: a.y + a.h + gap, side: "below", maxH: Math.max(0, below) } : { left, top: m, side: "above", maxH: Math.max(0, above) };
  };
  /* SG.ui.metaRow(parts, o): a meta line that wraps by whole parts (rule 58): each part stays on one line, and the dot
     before a part sits in the gap, so it is clipped at a line start and never ends or starts a line. parts: [{text | html,
     src, cls}] (empty parts are skipped; a part with no src is interface text, data-ui); o.cls adds a class. */
  ui.metaRow = (parts, o = {}) => {
    const list = (parts || []).filter((p) => p && ((p.text != null && p.text !== "") || p.html));
    if (!list.length) return "";
    return `<span class="sg-meta${o.cls ? " " + esc(o.cls) : ""}">` + list.map((p, i) =>
      `<span class="sg-meta-i${p.cls ? " " + esc(p.cls) : ""}"${p.html != null && !p.src ? "" : tagOf(p.src)}>${i ? '<span class="sg-quote-sep" aria-hidden="true">·</span>' : ""}${p.html != null ? p.html : esc(ui.nbTime(String(p.text)))}</span>`).join("") + `</span>`;
  };
  ui.quote = (m, o = {}) => {
    if (!m) return "";
    const sp = m.speaker || {};
    const text = o.text || m.excerpt || m.text;
    if (!text || !sp.display_name || !m.at) return "";
    const ql = m.quote_line && m.quote_line.text === text ? m.quote_line : null;
    const at = o.at || (ql && ql.at) || (m.excerpt_at && text === m.excerpt ? m.excerpt_at : null) || quoteAt(m, text);
    if (!SG.clock.isPast(at) || (m.ends_at && !SG.clock.isPast(m.ends_at))) return "";
    const src = ui.ids(m.id, m.caption_src, m.speaker_src, sp.src).filter((i) => !isGen(i));
    const cls = `sg-quote${o.size === "l" ? " sg-quote--l" : o.size === "s" ? " sg-quote--s" : ""}${o.paper ? " sg-quote--paper" : ""}`;
    /* times are exact or absent: a clock uncertain by a minute or more is left off, never "about" */
    const unsure = !ql && !!o.about;
    const when = unsure ? "" : ui.time(at, ql && ql.src ? { src: ql.src } : {});
    /* rule 49: a transcript quote ends its meta with the quiet end mark "Uncorrected transcript" (on by default; o.mark: false
       leaves it off, where the panel foot already says it) */
    const endMark = o.mark !== false && fromTranscript(m) ? ui.machineLabel({ lead: "sep", field: o.field }) : "";
    /* the seat line wraps by parts, and a part that starts a line drops its dot (components.css .sg-quote-sep); the time and
       the end mark wrap as one nowrap group (.sg-quote-end, a b so today.css's span rule leaves it), so the mark never stands
       on a line of its own (rule 49; team-report@1440, ask-answered@390) */
    const seatTxt = sp.district_label || sp.chamber_name || "";
    return `<figure class="${cls}" data-quote${src.length ? ` data-src="${esc(src.join(" "))}"` : ""}>` +
      `<blockquote class="sg-quote-text">${ui.prose(text)}</blockquote>` +
      ui.portrait(sp, { size: o.size === "l" ? "l" : "m", alt: "" }) +
      `<figcaption class="sg-quote-by"><span class="sg-quote-name">${esc(sp.display_name)}</span>` +
      `<span class="sg-quote-seat">${seatTxt ? `<span>${esc(seatTxt)}</span>` : ""}${when && endMark ? '<b class="sg-quote-end">' : ""}${when ? `<span class="sg-quote-at"><span class="sg-quote-sep" aria-hidden="true">·</span>${when}</span>` : ""}${endMark}${when && endMark ? "</b>" : ""}</span></figcaption></figure>`;
  };

  /* ---------- count strip: expected against needed, on the card ---------- */
  /* the phrasebook's word for a member the team has not marked ("Unmarked"), lower case inside a line */
  const unmarkedWord = () => String(db(() => SG.say.text("position", "none"), "") || "Unmarked").toLowerCase();
  const expectedText = (t) => {
    const parts = [`${t.yes} yes`, `${t.no} no`];
    /* rule 67: no unmarked part here; beside "Not started" it implied the rest were marked. The unmarked members keep
       their own group in the count list. */
    return `Expected ${parts.join(", ")}`;
  };
  ui.countStrip = (count, o = {}) => {
    /* o.vote: the roll call this count waits for; the strip becomes the roll-call object (sockets, then the landing) */
    if (o.vote && o.vote.members && ui.rollCall) return ui.rollCall(o.vote, { count, field: !o.paper, layout: o.layout || "arc", state: o.state, cls: o.cls });
    if (!count || !count.totals) return "";
    /* before any roll call: the one hemicycle, the expected vote as ghost rings on the seats, and one line under it */
    const th = count.threshold || {};
    const arc = ui.lamps(count, { layout: "arc", mode: "expected", field: !o.paper, center: false, src: ui.ids(count.src, count.basis && count.basis.src) });
    const said = sayExpected(count);
    const line = rcLine(said ? [said] : [{ text: expectedText(count.totals), src: ui.ids(count.src, count.basis && count.basis.src) }, th.needed ? { text: `${th.needed} needed`, src: ui.ids(th.src, count.src) } : null], o.line);
    return `<div class="sg-count${o.paper ? " sg-count--paper" : ""}">${arc}${line}</div>`;
  };

  /* a labelled lamp strip: the line that says what the lamps are, then the strip (o: label, aside, src, size "lg", and any ui.lamps option) */
  ui.tally = (spec, o = {}) => {
    if (!spec) return "";
    const strip = ui.lamps(spec, { layout: "strip", ...o, label: o.aria, cls: o.lampsCls });
    return `<div class="sg-tally${o.size === "lg" ? " sg-tally--lg" : ""}${o.cls ? " " + esc(o.cls) : ""}">` +
      `<span class="sg-tally-l"${tagOf(o.src || spec.src)}>${esc(o.label || "")}${o.aside ? `<span class="sg-tally-b">${esc(o.aside)}</span>` : ""}</span>` +
      `<div class="sg-tally-z">${strip}</div></div>`;
  };

  /* ---------- the roll call (SG.ui.rollCall, SG.ui.rollCallPlay): one object and one sequence on Today, Bill, Count and the rail.
     Seats sit yes, then excused or not voting, then no, left to right on a two-row arc; the lamps light in the clerk's call order
     (last names A to Z), so they land scattered. state "before" (the clock short of vote.at): unlit sockets and the expected line only,
     with no positions in the DOM. "land": the result, staged by rollCallPlay. "after": lit at rest. A rendered roll call lands by itself
     when the clock crosses vote.at, and goes back to sockets when the clock is set before it. ---------- */
  /* the hemicycle's geometry: rows of seats on flattened half ellipses (three rows for the Senate's 35, five for the House's 100),
     spaced by arc length so the beads sit evenly at the ends and the crown; seats run left to right by angle, so a block is a wedge */
  const RC_OUT = 112, RC_K = 0.66, RC_TOP = 18;
  const rcGeo = new Map();
  const rcArc = (N) => {
    if (rcGeo.has(N)) return rcGeo.get(N);
    /* a small body (a committee of 12 or fewer) sits on one flat row of seats; the chambers on three to five rows */
    const R = N <= 12 ? 1 : N <= 40 ? 3 : N <= 70 ? 4 : 5, IN = R === 1 ? RC_OUT : R === 3 ? 66 : 58, K = R === 1 ? 0.42 : RC_K;
    const rows = R === 1 ? [RC_OUT] : Array.from({ length: R }, (_, i) => IN + ((RC_OUT - IN) * i) / (R - 1));
    const sum = rows.reduce((a, b) => a + b, 0);
    const counts = rows.map((r) => Math.round((N * r) / sum));
    counts[counts.length - 1] += N - counts.reduce((a, b) => a + b, 0);
    const seats = [];
    let gap = Infinity;
    rows.forEach((a, ri) => {
      const b = a * K, n = counts[ri], S = 240, len = [0], ts = [Math.PI];
      for (let i = 1; i <= S; i++) {
        const t0 = Math.PI * (1 - (i - 1) / S), t1 = Math.PI * (1 - i / S);
        len.push(len[i - 1] + Math.hypot(a * (Math.cos(t1) - Math.cos(t0)), b * (Math.sin(t1) - Math.sin(t0))));
        ts.push(t1);
      }
      const L = len[S];
      if (n > 1) gap = Math.min(gap, L / (n - 1));
      for (let j = 0, i = 0; j < n; j++) {
        const s = n === 1 ? L / 2 : (L * j) / (n - 1);
        while (i < S - 1 && len[i + 1] < s) i++;
        const f = len[i + 1] > len[i] ? Math.min(1, Math.max(0, (s - len[i]) / (len[i + 1] - len[i]))) : 0;
        const t = ts[i] + (ts[i + 1] - ts[i]) * f;
        seats.push({ t, a, x: a * Math.cos(t), y: b * Math.sin(t) });
      }
    });
    seats.sort((p, q) => q.t - p.t || q.a - p.a);
    const d = Math.min(16, 0.68 * (R === 1 ? gap : Math.min(gap, (rows[1] - rows[0]) * K)));
    const cx = 120, cy = RC_TOP + RC_OUT * K + d / 2, H = Math.ceil(cy + d / 2 + 1);
    const g = { seats: seats.map((s) => ({ ...s, x: cx + s.x, y: cy - s.y })), d, cx, cy, H, inner: IN, rows: R, K };
    rcGeo.set(N, g);
    return g;
  };
  /* one seat, every state drawn the same way everywhere (arc, legend):
     the socket; an expected vote as a ghost ring on it (is-gy, is-gn); a team mark inside it (em: is-my, is-mn, is-mm maybe);
     the lamp (b: is-y, is-n, is-x excused or not voting as a matte disc, is-v vacant); a moved seat is a matte brass disc (sg-rc-moved) */
  const SEAT_LAMP = { yes: "is-y", no: "is-n", excused: "is-x", not_voting: "is-x", present: "is-x", vacant: "is-v" };
  const SEAT_MARK = { yes: "is-my", no: "is-mn", maybe: "is-mm" };
  const seatCls = (s) => `sg-rc-l${s.lamp && SEAT_LAMP[s.lamp] ? " " + SEAT_LAMP[s.lamp] : ""}${s.ghost === "yes" ? " is-gy" : s.ghost === "no" ? " is-gn" : ""}` +
    `${s.mark && SEAT_MARK[s.mark] ? " " + SEAT_MARK[s.mark] : ""}${s.moved ? " sg-rc-moved" : ""}${s.me ? " is-me" : ""}`;
  const seatIn = (s) => `${s.mark && SEAT_MARK[s.mark] ? "<em></em>" : ""}<b></b>`;
  /* a state name ("mark-yes", "maybe", "socket", "yes", "excused"...) to a seat */
  const seatOf = (x = {}) => {
    const st = typeof x === "string" ? x : x.state || "socket";
    const s = typeof x === "string" ? {} : x;
    return {
      lamp: SEAT_LAMP[st] ? st : null,
      mark: st === "mark-yes" ? "yes" : st === "mark-no" ? "no" : st === "maybe" ? "maybe" : null,
      ghost: s.ghost === "yes" || s.ghost === "no" ? s.ghost : null,
      moved: !!s.moved || st === "moved", me: !!s.me, key: s.key != null ? String(s.key) : "",
    };
  };
  /* the arc: seats (in seat order, each with k, its place in the call), the ink tick between the last seat that reaches needed and the next */
  const rcSeats = (seats, o = {}) => {
    const N = seats.length, g = rcArc(N), needed = o.needed;
    const style = ` style="aspect-ratio:240 / ${g.H};--d:${pct((g.d / 240) * 100)}"`;
    const html = seats.map((s, k) => { const p = g.seats[k]; return `<i class="${seatCls(s)}" style="left:${pct((p.x / 240) * 100)};top:${pct((p.y / g.H) * 100)};--k:${s.k != null ? s.k : k}"${s.key && o.keys !== false ? ` data-lamp="${esc(s.key)}"` : ""}>${seatIn(s)}</i>`; }).join("");
    let tick = "";
    if (needed && needed < N) {
      const tm = (g.seats[needed - 1].t + g.seats[needed].t) / 2, r1 = RC_OUT + g.d + 2, r2 = r1 + 10, f = (n) => n.toFixed(2);
      tick = `<svg class="sg-rc-svg" viewBox="0 0 240 ${g.H}" preserveAspectRatio="none" aria-hidden="true"><line class="sg-rc-tick" x1="${f(g.cx + r1 * Math.cos(tm))}" y1="${f(g.cy - r1 * g.K * Math.sin(tm))}" x2="${f(g.cx + r2 * Math.cos(tm))}" y2="${f(g.cy - r2 * g.K * Math.sin(tm))}"/></svg>`;
    }
    return { style, html: tick + html, rows: g.rows };
  };
  /* one line under an arc: parts [{text, src}] joined by " · " (o.line: false draws none, a string or {text, src} replaces it) */
  const rcLine = (parts, line) => {
    if (line === false) return "";
    const list = line != null ? [typeof line === "string" ? { text: line } : line] : parts.filter((x) => x && x.text);
    if (!list.length) return "";
    return `<p class="sg-rc-line">${list.map((x, i) => `${i ? '<span class="sg-rc-sep" aria-hidden="true"> · </span>' : ""}<span${x.say ? ` data-say="${esc(x.say)}"` : ""}${x.src ? srcAttr(x.src) : " data-ui"}>${esc(x.text)}</span>`).join("")}</p>`;
  };
  /* the expected line in the phrasebook's words (rule 35): SG.say("expected", count), "Expected 29 yes, 6 no · 18 needed";
     null when data has no phrase for it, and the caller builds its own parts */
  const sayExpected = (count) => {
    if (!count || !SG.say || typeof SG.say.of !== "function") return null;
    try { const p = SG.say.of("expected", count); return p && p.text ? { text: p.text, src: p.src, say: p.key } : null; } catch (e) { return null; }
  };

  /* SG.ui.hemicycle: the arc for a seat list without a roll call (a count before any vote, the House's 100). seats: [{state, ghost, key, moved, me}]
     or state names, in seat order; o: needed, field, size, label, src, line, center (html in the middle), cls */
  ui.hemicycle = (seats = [], o = {}) => {
    const list = (seats || []).map((x, i) => ({ ...seatOf(x), k: x && x.step != null ? +x.step : i }));
    if (!list.length) return ui.unknown("No roll in the record", { src: o.src });
    const a = rcSeats(list, { needed: o.needed, keys: o.keys });
    const center = o.center ? `<div class="sg-rc-c sg-rc-c--need">${o.center}</div>` : "";
    const cls = `sg-hc${o.field ? " sg-rc--field" : ""}${o.size === "lg" ? " sg-rc--lg" : ""}${o.cls ? " " + esc(o.cls) : ""}`;
    return `<div class="${cls}"${o.mode ? ` data-mode="${esc(o.mode)}"` : ""}><div class="sg-rc-arc" role="img" aria-label="${esc(o.label || `${list.length} seats`)}"${srcAttr(o.src)}${a.style}>${a.html}${center}</div>${rcLine([], o.line)}</div>`;
  };
  /* SG.ui.seatKey: a legend whose swatches are the seats themselves. items: [{state, ghost, text, src}] */
  ui.seatKey = (items = [], o = {}) => {
    const list = (items || []).filter((x) => x && x.text);
    if (!list.length) return "";
    return `<p class="sg-seatkey${o.field ? " sg-rc--field" : ""}${o.cls ? " " + esc(o.cls) : ""}"${o.src ? srcAttr(o.src) : ""}>${o.label ? `<span class="sg-seatkey-k"${tagOf(o.labelSrc)}>${esc(o.label)}</span>` : ""}` +
      list.map((x) => { const s = seatOf(x); return `<span class="sg-seatkey-i"${x.src ? srcAttr(x.src) : ""}><i class="${seatCls(s)}" aria-hidden="true">${seatIn(s)}</i>${esc(x.text)}</span>`; }).join("") + `</p>`;
  };
  /* SG.ui.seatLamp(state, {ghost, field, cls}): one seat glyph as phrasing content (an <i>), the swatch the seat key draws,
     for a row or inside a button ("maybe", "mark-yes", "yes", "excused", or {state, ghost, moved}). It carries its own seat
     colours (paper, or the field's with field: true), so it needs no roll call or key around it. */
  ui.seatLamp = (state, o = {}) => {
    const x = state && typeof state === "object" ? { ...state } : { state: state || "socket" };
    if (o.ghost != null) x.ghost = o.ghost;
    const s = seatOf(x);
    return `<i class="${seatCls(s)} sg-seatlamp${o.field ? " sg-rc--field" : ""}${o.cls ? " " + esc(o.cls) : ""}" aria-hidden="true">${seatIn(s)}</i>`;
  };

  const RC_SEAT = { yes: 0, excused: 1, not_voting: 1, present: 1, unknown: 1, no: 2, vacant: 3 };
  const rcArgs = new Map();
  /* votes landing right now: a roll call drawn during its landing (a lane re-render) stages and plays too */
  const rcFlight = new Set();
  const rcKey = (vote, o) => [vote.id, o.layout || "arc", o.field ? "f" : "p", o.cls || ""].join("|");
  const rcName = (x) => String(x.last_name || x.name || x.display_name || "");
  const rcLast = (x) => String(x.last_name || String(x.name || x.display_name || "").replace(/,.*$/, "").trim().split(/\s+/).pop() || "");
  const rcMoved = (vote, o) => {
    if (o.moved) return new Set(o.moved.map(String));
    const c = o.count;
    if (!c || !c.lamps) return new Set();
    const was = new Map(c.lamps.filter((l) => l && l.slug).map((l) => [l.slug, l.pos]));
    return new Set(vote.members.filter((m) => was.get(m.slug) === "yes" && m.pos !== "yes").map((m) => String(m.legislator_id || m.slug)));
  };
  /* the expected vote per seat, from the count: by slug, or (seats with no names, before a roll exists) the count's own order */
  const rcExpected = (vote, c) => {
    if (!c || !c.lamps || !c.lamps.length) return null;
    const by = new Map(c.lamps.filter((l) => l && l.slug).map((l) => [l.slug, l.pos]));
    if (vote.members.some((m) => m && m.slug && by.has(m.slug))) return (m) => (m && m.slug ? by.get(m.slug) || "unknown" : "unknown");
    if (c.lamps.length !== vote.members.length) return null;
    const sorted = c.lamps.map((l) => (l && l.pos) || "unknown").sort((p, q) => (RC_SEAT[p] ?? 1) - (RC_SEAT[q] ?? 1));
    return (m, i) => sorted[i] || "unknown";
  };
  ui.rollCall = (vote, o = {}) => {
    if (!vote || !vote.members || !vote.members.length) return o.count ? ui.countStrip(o.count, { paper: !o.field }) : "";
    const c = o.count || null, th = (c && c.threshold) || {};
    const ex = o.expected || (c && c.totals) || null;
    const needed = o.needed != null ? o.needed : th.needed != null ? th.needed : null;
    const state = o.state || (vote.at && SG.clock.isPast(vote.at) ? (rcFlight.has(String(vote.id)) ? "land" : "after") : "before");
    const layout = o.layout === "strip" ? "strip" : "arc";
    const key = rcKey(vote, o);
    rcArgs.set(key, { vote, o: { ...o, state: undefined } });
    const before = state === "before";
    const moved = before ? new Set() : rcMoved(vote, o);
    const exOf = rcExpected(vote, c);
    const marks = o.marks || null;
    const markOf = (m) => (marks && m ? marks[m.slug] || marks[m.legislator_id] || null : null);
    /* seat order: by the expected vote when the count gives one (the seats never move: each lights in place), else by the result
       (yes, excused or not voting, no); call order (last names A to Z) inside each group, and the lamps light in call order */
    const list = vote.members.map((m, i) => ({ m, i, pos: m.pos || "unknown", exp: exOf ? exOf(m, i) : null }));
    const rank = new Map(list.slice().sort((p, q) => rcName(p.m).localeCompare(rcName(q.m)) || p.i - q.i).map((x, k) => [x.i, k]));
    if (exOf) list.sort((p, q) => (RC_SEAT[p.exp] ?? 1) - (RC_SEAT[q.exp] ?? 1) || rank.get(p.i) - rank.get(q.i));
    else if (!before) list.sort((p, q) => (RC_SEAT[p.pos] ?? 1) - (RC_SEAT[q.pos] ?? 1) || rank.get(p.i) - rank.get(q.i));
    const N = list.length, t = vote.tally || {};
    const nv = (t.not_voting || 0) + (t.present || 0);
    const vsrc = ui.ids(vote.src, vote.id);
    const csrc = c ? ui.ids(c.src, c.basis && c.basis.src) : [];
    const exSrc = ui.ids(o.expectedSrc, csrc);
    const ndSrc = ui.ids(o.neededSrc, th.src, c && c.src);
    const ghostOn = o.ghost !== false;
    const aria = before ? `${N} seats, roll call not taken yet` : [`${t.yes || 0} yes`, `${t.no || 0} no`, t.excused ? `${t.excused} excused` : "", nv ? `${nv} not voting` : "", needed ? `${needed} needed` : ""].filter(Boolean).join(", ");
    const seat = (x) => {
      const mk = markOf(x.m), isMoved = !before && moved.has(String(x.m.legislator_id || x.m.slug));
      return {
        lamp: before ? null : x.pos === "unknown" ? null : x.pos,
        ghost: ghostOn && !mk && (x.exp === "yes" || x.exp === "no") ? x.exp : null,
        mark: mk === "yes" || mk === "no" || mk === "maybe" ? mk : null,
        moved: isMoved, me: o.me != null && String(o.me) === String(x.m.slug || x.m.legislator_id || ""),
        key: marks || o.keys ? String(x.m.slug || x.m.legislator_id || "") : "", k: rank.get(x.i),
      };
    };
    const seats = list.map(seat);
    /* the threshold tick stands only while the card states the number it marks: before the vote, in the line "18 needed".
       After the vote the line names the moved seats and the card no longer says 18, so an unlabelled tick would be a mark
       nobody can read (today-vote-lands@1440 and the phone): it fades with the line before the vote at the head beat */
    const lineText = typeof o.line === "string" ? o.line : o.line && o.line.text;
    /* round 6 (rule 68): a tick with its number only in the line below read as an unlabelled mark (today@1440 rail), so the
       roll call draws it only when a caller asks for it (o.tick: true); the line keeps "18 needed" */
    const tickOn = o.tick === true && !!needed && (before || state === "land") && o.line !== false && (o.line == null || /\bneeded\b/.test(lineText || ""));
    let arcStyle = "", arcHtml = "", under = false;
    if (layout === "arc") {
      const a = rcSeats(seats, { needed: tickOn ? needed : null });
      arcStyle = a.style;
      arcHtml = a.html;
      /* a chamber of five rows has no clear hollow for big numerals: they sit under the arc */
      under = a.rows >= 5;
    } else {
      arcStyle = ` style="--n:${N}"`;
      arcHtml = seats.map((s) => `<i class="${seatCls(s)}" style="--k:${s.k}">${seatIn(s)}</i>`).join("") + (tickOn && needed < N ? `<i class="sg-rc-tick" style="--at:${pct((needed / N) * 100)}" aria-hidden="true"></i>` : "");
    }
    /* the tallies read 0 and 0 from the trigger and count with the lamps (rollCallPlay); at rest after the vote they read the record */
    /* rule 48, one phone vote card: on a phone the tallies stay out (the card's head says the result, the lamps show it), so
       a vote reads one way at every phone place; the desktop keeps them, counting from 0. o.tallies: true keeps them on a
       phone too, false leaves them out everywhere. */
    const tallies = before || o.tallies === false ? "" : `<div class="sg-rc-c"${srcAttr(vsrc)}><span class="sg-rc-t is-y"><b data-rc-n="${esc(t.yes || 0)}">${state === "land" ? "0" : esc(t.yes || 0)}</b><span>yes</span></span><span class="sg-rc-t is-n"><b data-rc-n="${esc(t.no || 0)}">${state === "land" ? "0" : esc(t.no || 0)}</b><span>no</span></span></div>`;
    /* one line under the arc, from the records: before the vote what the record shows by then (expected, needed);
       after it, the seats that moved off the count, said once and whole (rule 52): "Rice and King excused, both expected yes".
       The needed number is not repeated after the vote: the card prints 18 once, in the Expected line (rule 48). */
    const mv = before || !c ? [] : vote.members.filter((m) => moved.has(String(m.legislator_id || m.slug)));
    const mvPos = [...new Set(mv.map((m) => m.pos))];
    const names = mv.map((m) => (rcLast(m) || rcName(m)).replace(/ /g, "\u00a0"));
    const nameText = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] || "";
    const POSW = { excused: "excused", not_voting: "did not vote", present: "voted present", no: "voted no" };
    const posWord = mvPos.length === 1 ? POSW[mvPos[0]] || String(mvPos[0]).replace(/_/g, " ") : "did not vote yes";
    const allWord = names.length === 2 ? "both " : names.length > 2 ? "all " : "";
    const said = !o.expected && !o.needed ? sayExpected(c) : null;
    const preParts = said ? [said] : [ex ? { text: `Expected ${ex.yes} yes, ${ex.no} no`, src: exSrc } : null, needed ? { text: `${needed} needed`, src: ndSrc } : null];
    const postParts = [mv.length ? { text: `${nameText} ${posWord}, ${allWord}expected\u00a0yes`, src: ui.ids(csrc, vsrc) }
      : t.excused || nv ? { text: [t.excused ? `${t.excused} excused` : "", nv ? `${nv} not voting` : ""].filter(Boolean).join(", "), src: vsrc } : null];
    /* in the landing the line before the vote holds until the head beat, then gives way to the line after it */
    const pre = rcLine(preParts, o.line), post = rcLine(postParts, o.line);
    const line = before ? pre : state === "land" && o.line == null && pre && post
      ? `<div class="sg-rc-lines">${pre.replace('class="sg-rc-line"', 'class="sg-rc-line is-pre"')}${post.replace('class="sg-rc-line"', 'class="sg-rc-line is-post" aria-hidden="true"')}</div>`
      : post;
    const cls = `sg-rc sg-rc--${layout}${under ? " sg-rc--under" : ""}${o.field ? " sg-rc--field" : ""}${o.size === "lg" ? " sg-rc--lg" : ""}${o.tallies === true ? " sg-rc--tallies" : ""}${marks ? " has-marks" : ""}${o.cls ? " " + esc(o.cls) : ""}`;
    return `<div class="${cls}" data-rc="${esc(key)}" data-rc-at="${esc(vote.at || "")}" data-rc-state="${state}"${state === "land" ? ` data-rc-line="pre"` : ""}>` +
      `<div class="sg-rc-arc" role="img" aria-label="${esc(o.label || aria)}"${srcAttr(before ? ui.ids(ndSrc, exSrc) : ui.ids(vsrc, ndSrc))}${arcStyle}>${arcHtml}${layout === "arc" && !under ? tallies : ""}</div>` +
      (layout === "strip" || under ? tallies : "") + line + `</div>`;
  };

  /* stage the landing on a roll call rendered with state "land" (rule 36, one clock). One timeline per vote, on Web Animations
     (so a slowed timeline slows every beat), shared by every roll call of that vote on screen:
       0      sockets unlit, the tallies read 0 and 0
       0-700  lamps light in call order (--dur-lamps, each over --dur-lamp); the tallies count with the lit lamps to 27 and 6
       700    the moved seats (Rice, King) pulse brass over --dur-tick
       740    "turn": the head and the kicker start their text roll (ui.swapText over --dur-1: old words out, then new words in)
       900    "head": the new head is readable; everything that says the result follows this event (the line under the arc rolls)
       980    "day": Wednesday's bar fills over --dur-lamp, full at 1100
       1100   "done"
     "sg:rollcall" fires on the roll call element (it bubbles) with detail {phase, rc, at} (at: the beat's time on the timeline).
     o.head / o.kicker: {el, html | text, src} (or arrays) that the clock itself rolls at "turn", so they read at "head". */
  /* rcPhase: the last beat each landing reached; rcWait: what waits for a beat; rcClock: each vote's one timeline */
  const RC_PH = { land: 0, turn: 1, head: 2, day: 3, done: 4 };
  const rcPhase = new Map();
  const rcWait = [];
  const rcClock = new Map();
  const rcIdOf = (el) => String((el && el.getAttribute && el.getAttribute("data-rc")) || "").split("|")[0];
  const rcReach = (id, phase) => {
    if (!id) return;
    if ((RC_PH[rcPhase.get(id)] ?? -1) < (RC_PH[phase] ?? 0)) rcPhase.set(id, phase);
    const now = RC_PH[rcPhase.get(id)] ?? 0;
    for (let i = 0; i < rcWait.length; i++) {
      const w = rcWait[i];
      if (w.id !== id || (RC_PH[w.phase] ?? RC_PH.head) > now) continue;
      rcWait.splice(i--, 1);
      try { w.fn(); } catch (e) { if (SG.warn) SG.warn("afterLanding", e); }
    }
  };
  const rcReduced = () => !(+ui.motion("dur-lamps") > 0);
  /* the beats, in ms on the landing's timeline, from the tokens (reduced motion: all 0) */
  ui.rollCallBeats = () => {
    const span = +ui.motion("dur-lamps") || 0, one = +ui.motion("dur-lamp") || 0, tick = +ui.motion("dur-tick") || 0, roll = +ui.motion("dur-1") || 0;
    const head = span + tick;
    return { lamps: span, turn: Math.max(span, head - roll), head, day: Math.max(head, head + tick - one), done: head + tick, roll };
  };
  /* SG.ui.landingHeld(voteId, phase = "head"): true while a landing of voteId plays on screen short of phase (draw the pre-vote state) */
  ui.landingHeld = (voteId, phase = "head") => {
    if (voteId == null || rcReduced()) return false;
    const id = String(voteId);
    if (!rcFlight.has(id)) return false;
    return (RC_PH[rcPhase.get(id)] ?? 0) < (RC_PH[phase] ?? RC_PH.head);
  };
  /* SG.ui.afterLanding(voteId, phase, fn): fn once the landing reaches phase ("turn", "head", "day", "done"); at once when nothing holds it */
  ui.afterLanding = (voteId, phase, fn) => {
    if (typeof phase === "function") { fn = phase; phase = "head"; }
    if (typeof fn !== "function") return () => {};
    const ph = RC_PH[phase] != null ? phase : "head";
    if (!ui.landingHeld(voteId, ph)) { fn(); return () => {}; }
    const w = { id: String(voteId), phase: ph, fn };
    rcWait.push(w);
    return () => { const i = rcWait.indexOf(w); if (i >= 0) rcWait.splice(i, 1); };
  };
  /* SG.ui.landingAt(voteId): ms since that vote's landing started on its timeline (null when none plays) */
  ui.landingAt = (voteId) => {
    const c = rcClock.get(String(voteId));
    return c && c.anim && c.anim.currentTime != null ? +c.anim.currentTime : null;
  };
  const rcFire = (el, phase, at) => {
    rcReach(rcIdOf(el), phase);
    try { el.dispatchEvent(new CustomEvent("sg:rollcall", { bubbles: true, detail: { phase, rc: el.getAttribute("data-rc"), at: at == null ? null : at } })); } catch (e) { /* old engine */ }
  };
  const rcTapped = new Set();
  const rcDone = (el, at) => {
    rcFire(el, "done", at);
    const id = rcIdOf(el);
    rcFlight.delete(id);
    rcClock.delete(id);
    if (rcTapped.has(id) || !SG.native || typeof SG.native.haptic !== "function") return;
    rcTapped.add(id);
    try { SG.native.haptic("success"); } catch (e) { /* no bridge */ }
  };
  /* the words the clock turns itself: [{el, html | text, src}] */
  const rcTurns = (x) => (Array.isArray(x) ? x : x ? [x] : []).filter((t) => t && t.el);
  const rcTurn = (list, dur, x = {}) => rcTurns(list).forEach((t) => ui.swapText(t.el, t.html != null ? t.html : esc(t.text == null ? "" : t.text), { src: t.src, dur, overlap: x.overlap, skip: x.skip }));
  ui.rollCallPlay = (root, o = {}) => {
    const el = root && (root.matches && root.matches(".sg-rc") ? root : root.querySelector && root.querySelector(".sg-rc"));
    if (!el || (el.hasAttribute("data-rc-played") && !o.force)) return [];
    el.setAttribute("data-rc-state", "land");
    el.setAttribute("data-rc-played", "");
    el.setAttribute("data-rc-line", "pre");
    const B = ui.rollCallBeats();
    const span = B.lamps, one = +ui.motion("dur-lamp") || 0, tick = +ui.motion("dur-tick") || 0;
    const nums = [...el.querySelectorAll("[data-rc-n]")];
    const finish = () => { nums.forEach((n) => { n.textContent = n.getAttribute("data-rc-n"); }); };
    const vid = rcIdOf(el);
    if (vid) { rcFlight.add(vid); if (!rcPhase.has(vid) || o.force) rcPhase.set(vid, "land"); }
    holdDays(el, true);
    const preL = el.querySelector(".sg-rc-line.is-pre"), postL = el.querySelector(".sg-rc-line.is-post");
    const lineTo = () => {
      el.setAttribute("data-rc-line", "post");
      if (postL) postL.removeAttribute("aria-hidden");
      if (preL) preL.setAttribute("aria-hidden", "true");
    };
    if (!span || !el.animate) {
      /* reduced motion: the same order with instant swaps, one line under the arc */
      finish();
      lineTo();
      Promise.resolve().then(() => {
        rcTurn(o.head, 0); rcTurn(o.kicker, 0);
        rcFire(el, "turn", 0); rcFire(el, "head", 0); holdDays(el, false); rcFire(el, "day", 0); rcDone(el, 0);
      });
      return [];
    }
    /* one clock per vote: a second roll call of the same vote joins the first one's timeline where it stands */
    const shared = vid && o.force !== true ? rcClock.get(vid) : null;
    const t0 = shared && shared.anim && shared.anim.currentTime != null && shared.anim.playState !== "finished" ? +shared.anim.currentTime : 0;
    const out = [];
    /* one clock from the crossing (rule 36): a fresh landing counts its beats from the moment the clock crossed the
       vote (SG.clock.movedAt), not from the first frame after the page redrew, so the head reads 900 ms after the crossing
       on every surface. A kit replay (o.force) or a late render (over 400 ms) starts at its own first frame. */
    const moved = !shared && o.force !== true && SG.clock && typeof SG.clock.movedAt === "number" ? SG.clock.movedAt : null;
    const lag = moved != null && typeof performance !== "undefined" ? performance.now() - moved : -1;
    /* the anchor is on the document timeline: when that timeline runs slower than the wall clock (a slowed strip,
       Animation.setPlaybackRate), the crossing's wall time lies in the timeline's future, so the beats start from the
       timeline's own now, never later; on a real-time timeline it is the crossing, as before (round 6 count clock) */
    const tlNow = typeof document !== "undefined" && document.timeline && document.timeline.currentTime != null ? +document.timeline.currentTime : null;
    const anchor = lag >= 0 && lag < 400 && tlNow != null ? Math.min(moved, tlNow) : null;
    const join = (a) => {
      if (!a) return a;
      try { if (t0) a.currentTime = t0; else if (anchor != null) a.startTime = anchor; } catch (e) { /* idle */ }
      return a;
    };
    const lamps = [...el.querySelectorAll(".sg-rc-l")];
    const last = Math.max(1, lamps.length - 1);
    /* rule 65, the phone: o.from (the quote and its speaker row) leaves on LEAVE over o.lead (--dur-tick when o.from is
       given) while the unlit arc comes in over the same span in the same place; the first lamp lights only once the arc
       is fully in, and the last is lit by --dur-lamps, so the reader sees the roll call start. Desktop: no lead. */
    const froms = (Array.isArray(o.from) ? o.from : o.from ? [o.from] : []).filter((x) => x && x.animate);
    const lead = Math.min(Math.max(0, msOf(o.lead, froms.length ? "dur-tick" : "dur-0")), Math.max(0, span - one));
    if (lead > 0) {
      const lin = ui.motion("ease-linear") || "linear";
      froms.forEach((f) => out.push(join(f.animate(kfLeave(false), { duration: lead, easing: lin, fill: "forwards" }))));
      out.push(join(el.animate(kfEnter(false), { duration: lead, easing: ui.motion("ease-out") || lin, fill: "backwards" })));
    }
    /* "0" and "0" from the trigger; the numbers follow the lit lamps, each counted as its lamp starts to light */
    nums.forEach((n) => { n.textContent = "0"; });
    const lit = { yes: [], no: [] };
    const ease = ui.motion("ease-spring") || ui.motion("ease-out");
    lamps.forEach((l) => {
      const k = parseFloat(l.style.getPropertyValue("--k")) || 0;
      const delay = lead + (k / last) * Math.max(0, span - one - lead);
      const b = l.querySelector("b");
      if (b) out.push(join(b.animate([{ opacity: 0, transform: "scale(.6)" }, { opacity: 1, transform: "scale(1)" }], { duration: one, delay, easing: ease, fill: "backwards" })));
      /* a team mark gives way to the recorded vote as the roll reaches its seat (it confirms or flips) */
      const pip = l.querySelector("em");
      if (pip) out.push(join(pip.animate([{ opacity: 1 }, { opacity: 0 }], { duration: one / 2, delay, easing: ui.motion("ease-linear") || "linear", fill: "both" })));
      if (l.classList.contains("is-y")) lit.yes.push(delay);
      if (l.classList.contains("is-n")) lit.no.push(delay);
      /* a moved seat (expected yes, excused) pulses brass once at the end of the roll, from "lamps" (700 ms) to "head"
         (900 ms): the disc swells over the first 60 ms, holds lit (and brighter) through 880 ms, and settles by the head,
         no ring (rule 53: still lit at the first frame at or after 880 ms). Each step carries its own easing on a linear
         effect, so the peak sits where the keyframes say and never early. */
      if (l.classList.contains("sg-rc-moved") && b) {
        /* r5w2: the probe read the pulse at 1.04 by 885 ms (it settled over 880 to 900), so a dense frame at 890 to 913
           showed it out. It now holds lit through the head beat plus an eighth of the roll (920) and settles by 940,
           with the head final at about 935: lit at the first frame at or after 880, out once the head is final. */
        const lin = ui.motion("ease-linear") || "linear", eo = ui.motion("ease-out") || lin;
        const B2 = ui.rollCallBeats(), pd = tick + B2.roll / 4, hold = B2.head - span + B2.roll / 8;
        out.push(join(b.animate([
          { transform: "scale(1)", filter: "brightness(1)", easing: eo },
          { transform: "scale(1.35)", filter: "brightness(1.18)", offset: (tick * 0.3) / pd, easing: lin },
          { transform: "scale(1.3)", filter: "brightness(1.15)", offset: Math.min(0.95, hold / pd), easing: eo },
          { transform: "scale(1)", filter: "brightness(1)" },
        ], { duration: pd, delay: span, easing: lin })));
      }
    });
    /* the timeline itself: a no-op animation whose clock the tallies read and the beats hang on */
    const clock = join(el.animate([{ visibility: "visible" }, { visibility: "visible" }], { duration: B.done }));
    if (vid && !shared) rcClock.set(vid, { anim: clock, el });
    out.push(clock);
    /* the line under the arc swaps in place from the head beat (rule 64): the pre-vote line leaves on LEAVE over
       --dur-tick while the recorded line rises on ENTER from 30 percent of it, in one reserved box, so no frame is blank
       (data-rc-line "both" shows the two while they overlap). With no recorded line in view, the pre-vote line only leaves,
       in place, over the same tick. */
    if (preL) {
      const lin = ui.motion("ease-linear") || "linear", sw = tick || B.roll;
      const shown = !!(postL && postL.textContent.trim() && getComputedStyle(postL).display !== "none");
      out.push(join(preL.animate(kfLeave(true), { duration: sw, delay: B.head, easing: lin, fill: "forwards" })));
      if (shown) out.push(join(postL.animate(kfEnter(true), { duration: sw * 0.7, delay: B.head + sw * 0.3, easing: ui.motion("ease-out") || lin, fill: "backwards" })));
      const both = join(el.animate([{ visibility: "visible" }, { visibility: "visible" }], { duration: B.head }));
      both.finished.then(() => { if (el.getAttribute("data-rc-line") === "pre") el.setAttribute("data-rc-line", "both"); }, () => {});
      out.push(both);
      const flipL = join(el.animate([{ visibility: "visible" }, { visibility: "visible" }], { duration: B.head + sw }));
      flipL.finished.then(lineTo, () => {});
      out.push(flipL);
    } else lineTo();
    const yesN = el.querySelector(".sg-rc-t.is-y [data-rc-n]"), noN = el.querySelector(".sg-rc-t.is-n [data-rc-n]");
    const paint = () => {
      const tt = clock.currentTime;
      if (tt == null || clock.playState === "finished" || tt >= span) { finish(); return; }
      if (yesN) yesN.textContent = String(lit.yes.filter((x) => x <= tt).length);
      if (noN) noN.textContent = String(lit.no.filter((x) => x <= tt).length);
      requestAnimationFrame(paint);
    };
    paint();
    /* the beats on the same clock */
    const beat = (ms, fn) => { const a = join(el.animate([{ visibility: "visible" }, { visibility: "visible" }], { duration: Math.max(0, ms) })); a.finished.then(fn, () => {}); out.push(a); return a; };
    /* rule 53: the head and the kicker roll on the vote's clock, not on the frame the turn beat's promise happens to run
       in: a late handler (a busy phone frame) skips the part of the roll already due, so the new words read at "head"
       (900 ms) and are final by it on every surface and width; the head's old and new words overlap (no blank frame) */
    beat(B.turn, () => {
      const now = clock.currentTime == null ? B.turn : +clock.currentTime;
      const skip = Math.max(0, now - B.turn), dur = skip >= B.roll ? 0 : B.roll;
      rcTurn(o.head, dur, { overlap: true, skip });
      rcTurn(o.kicker, dur, { skip });
      rcFire(el, "turn", B.turn);
    });
    beat(B.head, () => rcFire(el, "head", B.head));
    beat(B.day, () => { holdDays(el, false); rcFire(el, "day", B.day); });
    beat(B.done, () => rcDone(el, B.done)).finished.catch(() => { holdDays(el, false); });
    return out;
  };
  /* SG.ui.tilePlay(tile, {vote, force}): a lamp tile lands like the roll call (rule 36) on a page that shows no full roll
     call (a member's page, a committee's page): its seats light in call order over --dur-lamps, its numerals roll from 0-0
     at "turn" so the result reads at "head", and it fires the same sg:rollcall phases on the vote's one clock (joining a
     roll call of the same vote that already plays), so SG.ui.afterLanding(voteId, "head", fn) holds that page's words to
     the head beat. Returns the animations. */
  ui.tilePlay = (tile, o = {}) => {
    const el = tile && tile.querySelector ? (tile.matches(".sg-tile") ? tile : tile.querySelector(".sg-tile") || tile) : null;
    const vid = String((o.vote && o.vote.id) || o.id || "");
    if (!el || !vid || (el.hasAttribute("data-rc-played") && !o.force)) return [];
    el.setAttribute("data-rc", vid);
    el.setAttribute("data-rc-played", "");
    const n = el.querySelector(".sg-tile-n"), final = n ? n.textContent : "";
    const B = ui.rollCallBeats();
    const span = B.lamps, one = +ui.motion("dur-lamp") || 0;
    rcFlight.add(vid);
    if (!rcPhase.has(vid) || o.force) rcPhase.set(vid, "land");
    if (!span || !el.animate) {
      Promise.resolve().then(() => { rcFire(el, "turn", 0); rcFire(el, "head", 0); rcFire(el, "day", 0); rcDone(el, 0); });
      return [];
    }
    const shared = o.force !== true ? rcClock.get(vid) : null;
    const t0 = shared && shared.anim && shared.anim.currentTime != null && shared.anim.playState !== "finished" ? +shared.anim.currentTime : 0;
    const moved = !shared && o.force !== true && SG.clock && typeof SG.clock.movedAt === "number" ? SG.clock.movedAt : null;
    const lag = moved != null && typeof performance !== "undefined" ? performance.now() - moved : -1;
    /* the anchor is on the document timeline: when that timeline runs slower than the wall clock (a slowed strip,
       Animation.setPlaybackRate), the crossing's wall time lies in the timeline's future, so the beats start from the
       timeline's own now, never later; on a real-time timeline it is the crossing, as before (round 6 count clock) */
    const tlNow = typeof document !== "undefined" && document.timeline && document.timeline.currentTime != null ? +document.timeline.currentTime : null;
    const anchor = lag >= 0 && lag < 400 && tlNow != null ? Math.min(moved, tlNow) : null;
    const join = (a) => { try { if (t0) a.currentTime = t0; else if (anchor != null) a.startTime = anchor; } catch (e) { /* idle */ } return a; };
    const out = [];
    const dots = [...el.querySelectorAll(".sg-tile-arc circle")], last = Math.max(1, dots.length - 1), ease = ui.motion("ease-out");
    dots.forEach((d, i) => out.push(join(d.animate([{ opacity: 0.18 }, { opacity: 1 }], { duration: one, delay: (i / last) * Math.max(0, span - one), easing: ease, fill: "backwards" }))));
    if (n && final) n.textContent = "0-0";
    const clock = join(el.animate([{ visibility: "visible" }, { visibility: "visible" }], { duration: B.done }));
    if (!shared) rcClock.set(vid, { anim: clock, el });
    out.push(clock);
    const beat = (ms, fn) => { const a = join(el.animate([{ visibility: "visible" }, { visibility: "visible" }], { duration: Math.max(0, ms) })); a.finished.then(fn, () => {}); out.push(a); return a; };
    const turnLeft = Math.max(0, B.head - Math.max(B.turn, t0));
    beat(B.turn, () => { if (n && final) ui.swapText(n, final, { text: true, dur: turnLeft }); rcFire(el, "turn", B.turn); });
    beat(B.head, () => rcFire(el, "head", B.head));
    beat(B.day, () => rcFire(el, "day", B.day));
    beat(B.done, () => { if (n && final && !rolling.get(n) && n.textContent !== final) n.textContent = final; rcDone(el, B.done); });
    return out;
  };
  /* draw a rendered roll call again in its landing and play it (the kit's Play, a lane's replay) */
  ui.rollCallReplay = (el) => {
    const a = el && rcArgs.get(el.getAttribute("data-rc"));
    if (!a || !SG.h) return null;
    const next = SG.h(ui.rollCall(a.vote, { ...a.o, state: "land" }));
    el.replaceWith(next);
    ui.rollCallPlay(next, { force: true });
    return next;
  };
  /* SG.ui.swapText(el, html, o): the text swap in place (rules 37 and 64). The old words leave on LEAVE (an ease-in shape:
     they hold, then go) over the whole of o.dur (--dur-tick by default, 200 ms) while the new words rise on ENTER from 30
     percent of it, in the same place: every frame shows one or the other, never a blank line and never a cut. It works
     on any box: a plain block keeps one reserved line box (the old words on a layer over the new); an inline, flex, grid,
     pill or decorated box (a status dot, a glass pill) crossfades with a twin of itself laid over it, so its dot and glass
     stay whole. When the old and new words have the same parts (same tags and classes in the same order, same words
     between them), only the parts that change move (o.parts false turns this off): "You follow HB1001" in a kicker stays
     still. The box keeps its height while the words change and animates it over --dur-tick when the line count changes.
     o.overlap (the landing's head, rollCallHead): out over the first 60 percent, in over the last 65 percent, as before.
     o.skip (ms): the swap is that far along already. Reduced motion (or o.dur 0) swaps at once. o.src sets data-src, o.say
     sets data-say; o.text: html is plain text. Returns {finished, cancel}. SG.ui.swapLine is the same helper. */
  const rolling = new WeakMap();
  /* LEAVE: an ease-in shape on linear keyframes (held, then a steep last third); ENTER: ease-out */
  const kfLeave = (rise) => [[1, 0, 0], [0.92, 0.3, -0.06], [0.66, 0.6, -0.14], [0.34, 0.82, -0.2], [0, 1, -0.25]]
    .map(([op, off, y], i, a) => ({ opacity: op, ...(i && i < a.length - 1 ? { offset: off } : {}), ...(rise ? { translate: `0 ${y}em` } : {}) }));
  const kfEnter = (rise) => (rise ? [{ opacity: 0, translate: "0 .25em" }, { opacity: 1, translate: "0 0" }] : [{ opacity: 0 }, { opacity: 1 }]);
  ui.leaveKeyframes = (o = {}) => kfLeave(o.rise !== false);
  const sameParts = (el, next) => {
    const tpl = document.createElement("template");
    tpl.innerHTML = next;
    const nn = [...tpl.content.childNodes].filter((n) => n.nodeType !== 8), on = [...el.childNodes].filter((n) => n.nodeType !== 8);
    if (nn.length < 2 || nn.length !== on.length) return null;
    const pairs = [];
    for (let i = 0; i < nn.length; i++) {
      const a = on[i], b = nn[i];
      if (a.nodeType !== b.nodeType) return null;
      if (a.nodeType === 3) { if (a.nodeValue !== b.nodeValue) return null; continue; }
      if (a.nodeType !== 1 || a.tagName !== b.tagName || (a.getAttribute("class") || "") !== (b.getAttribute("class") || "")) return null;
      if (a.hasAttribute("data-roll-layer")) return null;
      if (a.outerHTML !== b.outerHTML) pairs.push([a, b]);
    }
    return pairs;
  };
  ui.swapText = (el, html, o = {}) => {
    const none = { finished: Promise.resolve(), cancel() {} };
    if (!el) return none;
    const next = o.text ? esc(html == null ? "" : html) : String(html == null ? "" : html);
    const attrs = () => {
      if (o.src) el.setAttribute("data-src", ui.ids(o.src).join(" "));
      if (o.say) el.setAttribute("data-say", o.say);
    };
    const cur = rolling.get(el);
    if (cur && cur.next === next) return cur.out;
    if (cur) cur.stop();
    else if (el.innerHTML === next) { attrs(); return none; }
    const total = !(+ui.motion("dur-1") > 0) ? 0 : typeof o.dur === "number" ? o.dur : +ui.motion(o.dur || (o.overlap ? "dur-1" : "dur-tick")) || 0;
    const set = () => { el.innerHTML = next; attrs(); };
    if (!(total > 0) || !el.animate || !el.isConnected) { el.querySelectorAll("*").forEach((c) => { const r = rolling.get(c); if (r) r.stop(); }); set(); return none; }
    /* rule 64: only the parts that change move; the rest stays still */
    if (o.parts !== false && !o.overlap) {
      const pairs = sameParts(el, next);
      if (pairs) {
        attrs();
        const subs = pairs.map(([a, b]) => {
          [...b.attributes].forEach((x) => { if (a.getAttribute(x.name) !== x.value) a.setAttribute(x.name, x.value); });
          [...a.attributes].forEach((x) => { if (!b.hasAttribute(x.name)) a.removeAttribute(x.name); });
          return ui.swapText(a, b.innerHTML, { dur: total, skip: o.skip, parts: false });
        });
        return { finished: Promise.all(subs.map((s) => s.finished)).then(() => {}), cancel() { subs.forEach((s) => s.cancel()); } };
      }
    }
    el.querySelectorAll("*").forEach((c) => { const r = rolling.get(c); if (r) r.stop(); });
    const cs = getComputedStyle(el);
    const inline = cs.display === "inline";
    const h0 = inline ? 0 : el.getBoundingClientRect().height;
    /* the height the new words need, measured on a hidden twin at the same width */
    let h1 = h0;
    if (!inline && el.parentNode) {
      const twin = el.cloneNode(false);
      twin.removeAttribute("id");
      twin.innerHTML = next;
      twin.style.cssText += `;position:absolute;visibility:hidden;pointer-events:none;height:auto;min-height:0;width:${el.getBoundingClientRect().width}px`;
      el.parentNode.insertBefore(twin, el.nextSibling);
      h1 = twin.getBoundingClientRect().height;
      twin.remove();
    }
    const anims = [];
    let resolve;
    const finished = new Promise((r) => { resolve = r; });
    const out = { finished, cancel() { stop(); } };
    let box = null;
    const tick = +ui.motion("dur-tick") || total;
    if (!inline && Math.abs(h1 - h0) > 1) {
      /* growing: the box opens as the old words leave; shrinking: it closes once the new words are in. o.overlap (the
         landing's head): the box takes its new height with the roll itself and is final when the words are, so nothing
         below it moves after the head beat (rule 53) */
      const grow = h1 > h0;
      box = el.animate([{ height: `${h0}px` }, { height: `${h1}px` }], o.overlap
        ? { duration: total, easing: ui.motion("ease-out"), fill: "both" }
        : { duration: tick, delay: grow ? 0 : total, easing: ui.motion("ease-out"), fill: "both" });
      box.finished.then(() => { box.cancel(); }, () => {});
      anims.push(box);
    }
    const lin = ui.motion("ease-linear") || "linear", eo = ui.motion("ease-out") || lin;
    /* out [0, outD] on LEAVE, in [inAt, inAt + inD] on ENTER: they overlap, so no frame is blank */
    const outD = o.overlap ? total * 0.6 : total, inD = o.overlap ? total * 0.65 : total * 0.7, inAt = total - inD;
    const deco = (p) => { const c = getComputedStyle(el, p).content; return !!c && c !== "none" && c !== "normal"; };
    const layered = (cs.display === "block" || cs.display === "flow-root") && !deco("::before") && !deco("::after");
    /* a box with its own glass or fill crossfades without moving, so the box never jumps */
    const filled = cs.backgroundImage !== "none" || cs.boxShadow !== "none" || !/rgba\(.*,\s*0\)$|transparent/.test(cs.backgroundColor);
    const rise = !inline && !filled;
    const pos0 = el.style.position;
    let ghost = null;
    const stop = () => {
      anims.forEach((a) => { try { a.cancel(); } catch (e) { /* gone */ } });
      if (ghost && ghost.parentNode && ghost.parentNode !== el) ghost.remove();
      if (el.innerHTML !== next) set();
      if (layered) el.style.position = pos0;
      rolling.delete(el);
      resolve();
    };
    const fin = () => {
      if (rolling.get(el) !== rec) return;
      if (ghost && ghost.parentNode && ghost.parentNode !== el) ghost.remove();
      attrs();
      rolling.delete(el);
      resolve();
    };
    if (layered) {
      if (cs.position === "static") el.style.position = "relative";
      const clip = cs.textOverflow === "ellipsis" ? "overflow:hidden;text-overflow:ellipsis;" : "";
      ghost = document.createElement("span");
      ghost.setAttribute("aria-hidden", "true");
      ghost.setAttribute("data-roll-layer", "out");
      ghost.style.cssText = `position:absolute;left:0;right:0;top:0;display:block;margin:0;box-sizing:border-box;padding:${cs.paddingTop} ${cs.paddingRight} 0 ${cs.paddingLeft};pointer-events:none;${clip}`;
      ghost.innerHTML = el.innerHTML;
      const w = document.createElement("span");
      w.setAttribute("data-roll-layer", "in");
      w.style.cssText = `display:block;${clip}`;
      w.innerHTML = next;
      el.replaceChildren(ghost, w);
      anims.push(ghost.animate(o.overlap ? [{ opacity: 1, translate: "0 0" }, { opacity: 0, translate: "0 -.3em" }] : kfLeave(true), { duration: outD, easing: lin, fill: "forwards" }));
      const a2 = w.animate(o.overlap ? [{ opacity: 0, translate: "0 .3em" }, { opacity: 1, translate: "0 0" }] : kfEnter(true), { duration: inD, delay: inAt, easing: eo, fill: "backwards" });
      anims.push(a2);
      a2.finished.then(() => {
        if (rolling.get(el) !== rec) return;
        if (w.parentNode === el) { ghost.remove(); while (w.firstChild) el.insertBefore(w.firstChild, w); w.remove(); }
        else if (el.innerHTML !== next) el.innerHTML = next;
        el.style.position = pos0;
        fin();
      }, () => {});
    } else {
      /* a twin of the box with the old words lies over it in the same place and leaves; the box itself (new words, its
         dot, its glass) comes in under it. The twin sits after the box, out of flow, so nothing moves. */
      ghost = el.cloneNode(false);
      ghost.removeAttribute("id");
      ["data-say", "data-src", "data-ui", "role", "tabindex", "href"].forEach((a) => ghost.removeAttribute(a));
      ghost.setAttribute("aria-hidden", "true");
      ghost.setAttribute("data-roll-layer", "out");
      ghost.innerHTML = el.innerHTML;
      const r0 = el.getClientRects()[0] || el.getBoundingClientRect();
      ghost.style.cssText += `;position:absolute;left:0;top:0;margin:0;box-sizing:border-box;width:${r0.width}px;height:${r0.height}px;pointer-events:none;transition:none;animation:none`;
      el.insertAdjacentElement("afterend", ghost);
      const g0 = ghost.getBoundingClientRect();
      ghost.style.left = `${r0.left - g0.left}px`;
      ghost.style.top = `${r0.top - g0.top}px`;
      set();
      /* rule 64: a box on a line with other words ("On the Senate floor since 9:11 AM" to "Senate vote 9:17 AM", beside
         "You follow HB1001") keeps its old width while its words cross, so the words after it never jump onto the leaving
         ones; it closes once the new words are in, or opens as the old ones leave (as the height does above) */
      const w1 = !inline ? el.getBoundingClientRect().width : r0.width;
      if (!inline && Math.abs(w1 - r0.width) > 1) {
        const pb = cs.boxSizing === "border-box" ? 0 : ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"].reduce((s, k) => s + (parseFloat(cs[k]) || 0), 0);
        const grow = w1 > r0.width;
        const wa = el.animate([{ width: `${r0.width - pb}px` }, { width: `${w1 - pb}px` }], { duration: tick, delay: grow ? 0 : total, easing: ui.motion("ease-out"), fill: "both" });
        wa.finished.then(() => { wa.cancel(); }, () => {});
        anims.push(wa);
      }
      anims.push(ghost.animate(kfLeave(rise), { duration: outD, easing: lin, fill: "forwards" }));
      const a2 = el.animate(kfEnter(rise), { duration: inD, delay: inAt, easing: eo, fill: "backwards" });
      anims.push(a2);
      a2.finished.then(fin, () => {});
    }
    const rec = { next, out, stop };
    rolling.set(el, rec);
    /* o.skip (ms): the roll is that far along already (a handler that ran late on the clock); a negative skip waits */
    if (typeof o.skip === "number" && o.skip) anims.forEach((a) => { try { a.currentTime = Math.min(o.skip, total + tick); } catch (e) { /* idle */ } });
    return out;
  };
  ui.swapLine = (el, html, o = {}) => ui.swapText(el, html, o);
  /* SG.ui.leave(el, o) (rule 64): what leaves fades in place on LEAVE (held, then gone) over o.dur (--dur-tick by default,
     never less), from o.delay; its box stays (visibility hidden at the end), so nothing moves. o.remove drops it at the
     end; o.rise false keeps it from drifting up. Returns {finished, cancel}. Reduced motion: at once. */
  ui.leave = (el, o = {}) => {
    const none = { finished: Promise.resolve(), cancel() {} };
    if (!el) return none;
    const end = () => { if (o.remove) { if (el.parentNode) el.remove(); } else el.style.visibility = "hidden"; };
    const dur = +ui.motion("dur-1") > 0 ? Math.max(msOf(o.dur, "dur-tick"), +ui.motion("dur-tick") || 0) : 0;
    if (!el.animate || !el.isConnected || !(dur > 0)) { end(); return none; }
    const a = el.animate(kfLeave(o.rise === true), { duration: dur, delay: msOf(o.delay, "dur-0"), easing: ui.motion("ease-linear") || "linear", fill: "forwards" });
    const finished = a.finished.then(end, () => {});
    return { finished, cancel() { try { a.cancel(); } catch (e) { /* gone */ } el.style.visibility = ""; } };
  };
  /* SG.ui.turnFrame(old, next, o) (rule 64): one room frame turns to the next in place, with no edge across glyphs and
     no dark frame. next (an element, usually a fresh .sg-photo) is decoded first (every img in it, eager), then laid
     over old in the same box (its own fill clear while it turns, so an undrawn moment shows the old frame, never black),
     and crossfades in place over o.dur (--dur-tick, ease-out): no moving edge, so no glyph is ever crossed (r6 w2: the
     feathered wipe's ease-out edge lingered on the board's totals row, "YEA 27 NAY 6 NV 0" half drawn for several frames
     at Today 1440 +1037 and Bill 1440 +1008 to +1075). o.mode "wipe" keeps the 48 px feathered edge (o.feather) that sweeps
     down over --dur-2. old leaves once covered. o.box: the parent when old is
     missing. Returns {ready, finished, cancel}: ready resolves when the turn starts. SG.ui.primeFrame(urlOrEl) decodes a
     frame ahead of time (the 9:17 board at the landing's start), so the turn starts on time. Reduced motion: at once. */
  const primed = new Map();
  ui.primeFrame = (x) => {
    const urls = typeof x === "string" ? [x] : Array.isArray(x) ? x : x && x.querySelectorAll ? [...(x.matches && x.matches("img") ? [x] : []), ...x.querySelectorAll("img")].map((i) => i.currentSrc || i.src) : [];
    return Promise.all(urls.filter(Boolean).map((u) => {
      if (primed.has(u)) return primed.get(u).p;
      const im = new Image();
      im.decoding = "async";
      im.src = u;
      const p = (typeof im.decode === "function" ? im.decode() : Promise.resolve()).catch(() => {});
      primed.set(u, { im, p });
      return p;
    })).then(() => {});
  };
  ui.turnFrame = (old, next, o = {}) => {
    const none = { ready: Promise.resolve(), finished: Promise.resolve(), cancel() {} };
    if (!next) return none;
    const imgs = [...(next.matches && next.matches("img") ? [next] : []), ...(next.querySelectorAll ? next.querySelectorAll("img") : [])];
    imgs.forEach((i) => { try { i.loading = "eager"; i.decoding = "sync"; } catch (e) { /* old engine */ } });
    const decoded = Promise.all(imgs.map((i) => (typeof i.decode === "function" ? i.decode().catch(() => {}) : Promise.resolve())));
    let anim = null, cancelled = false, endFn = null;
    let readyR, finR;
    const ready = new Promise((r) => { readyR = r; });
    const finished = new Promise((r) => { finR = r; });
    const reduced = () => !(+ui.motion("dur-2") > 0);
    const go = () => {
      if (cancelled) { readyR(); finR(); return; }
      const parent = old && old.parentNode ? old.parentNode : o.box;
      if (!parent) { readyR(); finR(); return; }
      if (old && old.parentNode) old.insertAdjacentElement("afterend", next); else parent.appendChild(next);
      const kept = {};
      const keep = (k, v) => { kept[k] = next.style[k]; next.style[k] = v; };
      /* lie over old in the same box (a statically placed frame takes old's box; a frame the CSS already places stays) */
      if (old && old.isConnected && /^(static|relative)$/.test(getComputedStyle(next).position)) {
        keep("position", "absolute"); keep("left", `${old.offsetLeft}px`); keep("top", `${old.offsetTop}px`);
        keep("width", `${old.offsetWidth}px`); keep("height", `${old.offsetHeight}px`); keep("margin", "0");
      }
      keep("background", "transparent");
      const end = () => {
        if (endFn !== end) return;
        endFn = null;
        if (old && old.isConnected) old.remove();
        Object.keys(kept).forEach((k) => { next.style[k] = kept[k]; });
        ["maskImage", "webkitMaskImage", "maskSize", "webkitMaskSize", "maskRepeat", "webkitMaskRepeat"].forEach((k) => { next.style[k] = ""; });
        if (anim) { try { anim.cancel(); } catch (e) { /* gone */ } }
        finR();
      };
      endFn = end;
      readyR();
      if (!old || reduced() || !next.animate) { end(); return; }
      if (o.mode !== "wipe") {
        anim = next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: msOf(o.dur, "dur-tick"), easing: ui.motion("ease-out"), fill: "backwards" });
      } else {
        const H = Math.max(1, next.getBoundingClientRect().height), F = typeof o.feather === "number" ? o.feather : 48;
        /* the mask: opaque for H, a soft edge F deep, clear for H; it slides down so the soft edge sweeps the frame */
        const g = `linear-gradient(180deg, var(--mask-show) 0px, var(--mask-show) ${H}px, transparent ${H + F}px, transparent ${2 * H + F}px)`;
        next.style.maskImage = g; next.style.webkitMaskImage = g;
        next.style.maskSize = `100% ${2 * H + F}px`; next.style.webkitMaskSize = `100% ${2 * H + F}px`;
        next.style.maskRepeat = "no-repeat"; next.style.webkitMaskRepeat = "no-repeat";
        const mp = typeof CSS !== "undefined" && CSS.supports && CSS.supports("mask-position", "0 0") ? "maskPosition" : "webkitMaskPosition";
        anim = next.animate([{ [mp]: `0 ${-(H + F)}px` }, { [mp]: "0 0px" }], { duration: msOf(o.dur, "dur-2"), easing: ui.motion("ease-out"), fill: "both" });
      }
      anim.finished.then(end, end);
    };
    /* decoded first, so the first frame of the turn is drawn (and its fill is clear while it turns) */
    decoded.then(go);
    return { ready, finished, cancel() { cancelled = true; if (endFn) endFn(); } };
  };
  /* the head turns to its landed text by the text roll (o.src: ids for data-src); call it at "turn" and it reads at "head" */
  /* rule 47: wherever it runs, the head reads in full by the "head" beat (900 ms). In a landing its roll takes only the time
     left to that beat on the vote's one clock (o.vote: the vote or its id; else the one landing in flight), so a late call
     shortens the roll instead of finishing late; called at or after the beat it sets the words at once. */
  /* rule 53: the roll overlaps the old and new words (no blank frame) and keeps to the clock: called late it skips what is
     already due, called early it waits for "turn", so the head reads and is final at the "head" beat at every width */
  ui.rollCallHead = (h, text, o = {}) => {
    if (!h) return null;
    let left = typeof o.dur === "number" ? o.dur : undefined, skip = 0;
    if (left === undefined) {
      const vid = o.vote != null ? String(o.vote.id || o.vote) : rcFlight.size === 1 ? [...rcFlight][0] : null;
      const at = vid ? ui.landingAt(vid) : null;
      if (at != null) {
        const B = ui.rollCallBeats();
        if (at >= B.head) left = 0;
        else { left = B.roll; skip = at - B.turn; }
      }
    }
    return ui.swapText(h, esc(text == null ? "" : text), { src: o.src, dur: left, overlap: true, skip });
  };
  /* Wednesday's day bar waits for the landing: bars citing the vote hold unlit until the "day" beat, then fill brass */
  let rcHold = null;
  const holdDays = (el, on) => {
    const k = el.getAttribute("data-rc") || "", a = rcArgs.get(k);
    if (on) {
      if (!a) return;
      const ids = new Set(ui.ids(a.vote.src, a.vote.id));
      rcHold = { ids, day: String(a.vote.at || "").slice(0, 10) };
      document.querySelectorAll(".sg-bars[data-src]").forEach((b) => holdBars(b));
    } else {
      rcHold = null;
      document.querySelectorAll(".sg-bar.is-hold").forEach((b) => { b.classList.remove("is-hold"); b.classList.add("is-fill"); });
    }
  };
  const holdBars = (b) => {
    if (!rcHold) return;
    const ids = (b.getAttribute("data-src") || "").split(/\s+/);
    if (!ids.some((i) => rcHold.ids.has(i))) return;
    b.querySelectorAll(`.sg-bar.is-on[data-day="${rcHold.day}"]`).forEach((x) => x.classList.add("is-hold"));
  };
  ui.barsHeld = () => (rcHold ? { ...rcHold, ids: [...rcHold.ids] } : null);
  /* SG.ui.barsLand(bars, ymd): that day's lit bar fills now, with the landing's day beat (a redrawn thread at the "day" phase) */
  ui.barsLand = (b, day) => {
    if (!b || !b.querySelectorAll) return;
    b.querySelectorAll(`.sg-bar.is-on${day ? `[data-day="${String(day).replace(/"/g, "")}"]` : ".is-today"}`).forEach((x) => {
      x.classList.remove("is-hold", "is-fill");
      void x.offsetWidth;
      x.classList.add("is-fill");
    });
  };
  /* the clock lands each rendered roll call as it crosses vote.at, and resets it when set back */
  if (SG.on) SG.on("tick", (e) => {
    if (!e || typeof document === "undefined" || !document.querySelectorAll) return;
    document.querySelectorAll(".sg-rc[data-rc-at]").forEach((el) => {
      const at = el.getAttribute("data-rc-at"), st = el.getAttribute("data-rc-state");
      if (!at) return;
      const due = SG.time.ms(at) <= e.now;
      if ((st === "before" && !due) || (st !== "before" && due)) return;
      const a = rcArgs.get(el.getAttribute("data-rc"));
      if (!a) return;
      const vid = String(a.vote.id);
      if (due) { rcFlight.add(vid); rcPhase.set(vid, "land"); }
      else {
        /* set back before the vote: nothing waits for a landing that will not come */
        rcFlight.delete(vid); rcPhase.delete(vid);
        for (let i = rcWait.length - 1; i >= 0; i--) if (rcWait[i].id === vid) rcWait.splice(i, 1);
      }
      const html = ui.rollCall(a.vote, { ...a.o, state: due ? "land" : "before" });
      const next = SG.h ? SG.h(html) : null;
      if (!next) return;
      el.replaceWith(next);
      if (due) ui.rollCallPlay(next);
    });
  });
  if (typeof MutationObserver !== "undefined" && typeof document !== "undefined" && document.documentElement) {
    /* bars drawn while a landing holds them (a sidebar refresh) hold too */
    new MutationObserver((muts) => {
      if (!rcHold && !rcFlight.size) return;
      muts.forEach((m) => m.addedNodes.forEach((n) => {
        if (n.nodeType !== 1) return;
        if (rcHold) {
          if (n.matches && n.matches(".sg-bars[data-src]")) holdBars(n);
          if (n.querySelectorAll) n.querySelectorAll(".sg-bars[data-src]").forEach(holdBars);
        }
        /* a roll call drawn in its landing plays from the top */
        if (rcFlight.size) {
          if (n.matches && n.matches('.sg-rc[data-rc-state="land"]:not([data-rc-played])')) ui.rollCallPlay(n);
          if (n.querySelectorAll) n.querySelectorAll('.sg-rc[data-rc-state="land"]:not([data-rc-played])').forEach((x) => ui.rollCallPlay(x));
        }
      }));
    }).observe(document.documentElement, { childList: true, subtree: true });
  }

  /* a hearing still or video poster with the burned-in lower third cut off. crop: "room" (committee rooms), "senate" (the Senate floor feed),
     "none", a share cut from the bottom, or a var(--token); pos: the focal point; cap: one line on the photo; as: the tag */
  const CROP = { room: "var(--crop-room)", senate: "var(--crop-senate)", none: "0" };
  /* SG.ui.stillCaption(still, cap): the one still caption, "<who or what> · <time>" ("Sen. Fredrick Love · 9:12 AM").
     From the still record: data's caption as is, else its cap (or the room) and its own time. A string cap names who or what;
     the still's time is added when the string carries none. */
  const HAS_TIME = /\d:\d\d(\s|\u00a0)?(AM|PM)/;
  /* o.time false (rule 56, one time per card): the place word only ("Senate floor", "Senate board"), where the card's
     status line already gives the time; a caption string that carries a time loses it */
  const dropTime = (c) => String(c).replace(/\s*·\s*(?:[A-Z][a-z]{2},?\s+)?\d{1,2}:\d\d(?:\s|\u00a0)?(?:AM|PM)\s*$/, "").trim();
  ui.stillCaption = (ph, cap, o = {}) => {
    const keep = o.time !== false;
    if (!ph) return typeof cap === "string" ? ui.nbTime(keep ? cap : dropTime(cap)) : "";
    const at = keep && ph.at ? SG.time.clock(ph.at) : "";
    if (typeof cap === "string" && cap) return ui.nbTime(!keep ? dropTime(cap) : HAS_TIME.test(cap) || !at ? cap : `${cap} · ${at}`);
    if (ph.caption && typeof ph.caption === "string") return ui.nbTime(keep ? ph.caption : dropTime(ph.caption));
    const who = ph.cap || (ph.chamber === "H" ? "House floor" : "Senate floor");
    return ui.nbTime(at ? `${who} · ${at}` : who);
  };
  ui.still = (ph, o = {}) => {
    if (!ph || !ph.file) return "";
    const c = o.crop != null ? o.crop : ph.crop != null ? ph.crop : "room";
    const crop = CROP[c] || (/^\d*\.?\d+$/.test(String(c)) ? String(+c) : /^var\(--[\w-]+\)$/.test(String(c)) ? String(c) : CROP.room);
    const t = /^(div|span|figure|a)$/.test(o.as || "") ? o.as : "div";
    /* o.cap: true for the still's own caption, or a string naming who or what (the time is added) */
    const capText = o.cap ? ui.stillCaption(ph, o.cap === true ? null : o.cap) : "";
    const cap = capText ? `<span class="sg-photo-cap sg-still-cap"${tagOf(o.capSrc || ph.src)}>${esc(capText)}</span>` : "";
    return `<${t} class="sg-photo sg-still${cap ? " has-cap" : ""}${o.fill ? " sg-still--fill" : ""}${o.cls ? " " + esc(o.cls) : ""}" style="--crop:${crop};--pos:${esc(o.pos || ph.pos || "50% 0%")}"${o.href && t === "a" ? ` href="${esc(o.href)}"` : ""}>` +
      `<img src="${esc(ph.file)}" alt="${esc(o.alt != null ? o.alt : ph.alt || "")}" decoding="async"${o.lazy ? ' loading="lazy"' : ""}${srcAttr(ph.src)}>${cap}</${t}>`;
  };

  /* Back on the page (desktop, or a page without the shell header): history back, else the fallback; hidden on the phone while the header shows Back */
  ui.back = (fallback = "#/today", o = {}) =>
    `<div class="sg-back">${ui.button(o.label || "Back", { kind: "quiet", size: "s", icon: "back", act: "back", attrs: `data-back="${esc(fallback)}"` })}</div>`;

  /* ---------- deck (phone): one item per screen ---------- */
  /* crop: share cut from the bottom (a number or a token such as "var(--crop-senate)"); caption: when the still was taken */
  const photoBox = (ph, extra = "") => {
    if (!ph || !ph.file) return "";
    const crop = typeof ph.crop === "string" ? esc(ph.crop) : +ph.crop || 0;
    return `<div class="sg-photo${extra}" style="--crop:${crop};--pos:${esc(ph.pos || "50% 30%")}"><img src="${esc(ph.file)}" alt="${esc(ph.alt || "")}" decoding="async"${srcAttr(ph.src)}></div>`;
  };
  /* a photo's caption is the still caption: photo.caption true (from the still record) or a string (who or what; the time is added) */
  /* rules 56 and 66, one time per card: the photo pill drops its time when any of the card's own lines carries a clock
     (o.lines: the kicker, its time, the reason, the dek), or when the caller passes photo.capTime: false; it keeps its
     place word. A live hero (o.keep: an action is live) keeps the frame's time (rule 11). */
  const clockIn = (s) => { const m = String(s || "").match(/\d{1,2}:\d\d(?:\s|\u00a0)?(?:AM|PM)/); return m ? m[0].replace(/\u00a0/g, " ") : ""; };
  const photoCap = (ph, o = {}) => {
    if (!ph || !ph.caption) return "";
    const full = ui.stillCaption(ph.still || ph, ph.caption === true ? null : ph.caption);
    const t = clockIn(full);
    const said = t && !o.keep && (o.lines || []).some((x) => x && clockIn(x));
    const c = ph.capTime === false || said ? ui.stillCaption(ph.still || ph, ph.caption === true ? null : ph.caption, { time: false }) : full;
    return c ? `<span class="sg-photo-cap"${tagOf(ph.captionSrc || ph.src)}>${esc(c)}</span>` : "";
  };
  /* the lines a card or hero prints that can carry a time (for the photo pill above) */
  const capLines = (it, k, extra) => [k && k.text, k && k.at ? db(() => SG.time.clock(k.at), "") : "", extra && extra.text, it.dek && (it.dek.text || it.dek), it.reason && (it.reason.text || it.reason)];
  const bigNums = (big, src) => (big && big.length
    ? `<div class="sg-card-big"${tagOf(src)}>${big.map((b, i) => `${i ? '<span class="sg-big-sep" aria-hidden="true"></span>' : ""}<div><span class="sg-big sg-lit">${esc(b.n)}</span>${b.unit ? `<span class="sg-big-unit">${esc(b.unit)}</span>` : ""}</div>`).join("")}</div>`
    : "");
  /* a card with no photo, numbers, lamps or quote draws its feed tile large (calendar leaf, clock, seal),
     so the screen keeps a focal point; it repeats facts the card already states, so screen readers skip it */
  const MARKS = { date: 1, time: 1, check: 1, icon: 1 };
  const cardMark = (it) => {
    const t = it.tile;
    if (it.mark === false || !t || !MARKS[t.kind] || it.photo || (it.big && it.big.length) || it.lamps || it.quote) return "";
    if (t.kind === "check" || t.kind === "icon") return `<div class="sg-card-mark" aria-hidden="true"><span class="sg-mark-seal">${ui.icon(t.kind === "check" ? "check" : t.icon || "doc")}</span></div>`;
    const at = t.at ? db(() => SG.time.ms(t.at), null) : null;
    if (!at) return "";
    const fmt = (opt) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", ...opt }).format(new Date(at));
    const markTop = (s) => `<span class="sg-mark-lab">${esc(s)}</span>`;
    if (t.kind === "date") return `<div class="sg-card-mark" aria-hidden="true"${srcAttr(t.src)}>${markTop(fmt({ weekday: "long" }))}<span class="sg-mark-n sg-lit">${esc(fmt({ day: "numeric" }))}</span></div>`;
    const day = db(() => Math.round((SG.time.ms(`${SG.time.ymd(at)}T12:00:00-05:00`) - SG.time.ms(`${SG.time.ymd(SG.clock.now())}T12:00:00-05:00`)) / 864e5), null);
    const c = SG.time.clock(t.at), m = /^(.*)\s(AM|PM)$/.exec(c);
    return `<div class="sg-card-mark" aria-hidden="true"${srcAttr(t.src, "derived:clock-calibration")}>${markTop(day === 0 ? "Today" : day === 1 ? "Tomorrow" : fmt({ weekday: "long" }))}` +
      `<span class="sg-mark-n sg-mark-n--time"><span class="sg-lit">${esc(m ? m[1] : c)}</span>${m ? `<span class="sg-mark-u">${m[2]}</span>` : ""}</span></div>`;
  };
  ui.card = (it = {}) => {
    const tone = it.tone || (it.photo ? "photo" : "ink");
    const k = it.kicker || {};
    const title = txt(it.title, it.src);
    const dek = txt(it.dek, it.src);
    const reason = txt(it.reason, it.src);
    const act = it.action
      ? `<div class="sg-card-act">${ui.button(it.action.label, { kind: it.action.kind || (it.action.live ? "spruce" : "primary"), live: it.action.live, size: "lg", icon: it.action.icon, href: it.action.href, src: it.action.src, attrs: it.action.attrs })}${it.ref ? ui.moreBtn(it.ref, { kind: "secondary", size: "lg", follow: it.follow }) : ""}</div>`
      : it.ref ? `<div class="sg-card-act">${ui.moreBtn(it.ref, { kind: "secondary", size: "lg", follow: it.follow })}</div>` : "";
    const lamps = it.lamps ? (typeof it.lamps === "string" ? it.lamps : ui.lamps(it.lamps.spec, { layout: "arc", ...it.lamps })) : "";
    const gen = genFlag(it.src);
    return `<article class="sg-card sg-field sg-field--${esc(tone)}${it.photo ? " has-photo" : ""}" data-item${it.ref ? ` data-ref="${esc(it.ref)}"` : ""}${srcAttr(it.src)}>` +
      photoBox(it.photo) +
      (it.photo && it.photo.caption ? `<div class="sg-card-onair">${photoCap(it.photo, { lines: capLines(it, k) })}</div>` : "") +
      `<div class="sg-card-in"><div class="sg-card-body">` + cardMark(it) +
      `<div class="sg-card-top">${k.text ? ui.kind(k.text, { live: k.live, src: k.src }) : "<span></span>"}${k.at ? ui.time(k.at, { src: k.atSrc || it.src, brass: k.live }) : ""}</div>` +
      (reason || gen ? `<div class="sg-card-why">${reason ? ui.reason(reason.text, { src: reason.src }) : ""}${gen}</div>` : "") +
      (title ? `<h2 class="sg-card-h"${tagOf(title.src)}${sayTag(title)}>${esc(ui.keep(title.text))}</h2>` : "") +
      (dek ? `<p class="sg-card-dek"${tagOf(dek.src)}>${esc(dek.text)}</p>` : "") +
      bigNums(it.big, it.bigSrc || it.src) + lamps + (it.quote ? ui.quote(it.quote) : "") +
      `</div><div class="sg-card-foot">${it.count ? ui.countStrip(it.count) : ""}${act}</div></div></article>`;
  };
  /* rule 49: "Next" is a label in front of the step (SG.say.label("next")), never "Next:" inside the words; next.label false drops it */
  const endLabel = (n) => n.label === false ? "" : `<span class="sg-end-k" data-ui>${esc(n.label || db(() => SG.say.label("next"), "") || "Next")}</span>\u00a0`;
  /* rule 68: the week's results as a row of tiles, one per vote the clock has passed: the roll call in miniature (SG.ui.tile)
     with its bill, its result and its time under it, oldest first. Only the day's result is brass (rule 65: brass is
     the 27-6 result); the rest are slate. Each item is {text, src} (SG.say.of("result", vote_id, {bill: true}) gives
     "HB1001 · Passed Senate 27-6 · 9:17 AM"), with an optional vote (its id or record) and isNew; the vote is found from
     the "vote:<id>" source when not given. An item with no vote record keeps its one line. */
  const voteOfItem = (r) => {
    if (r.vote && typeof r.vote === "object") return r.vote;
    const id = r.vote || r.vote_id || ([].concat(r.src || []).join(" ").split(/\s+/).find((x) => /^vote:/.test(x)) || "").slice(5);
    return id ? db(() => SG.db.vote(id), null) : null;
  };
  const dayOf = (ms) => (ms == null || isNaN(ms) ? "" : new Date(ms).toDateString());
  const endResults = (list) => {
    const today = dayOf(db(() => SG.clock.now(), null));
    const rows = (Array.isArray(list) ? list : []).map((r) => {
      const t = txt(r);
      if (!t || !t.text) return null;
      const v = typeof r === "object" ? voteOfItem(r) : null, at = v ? db(() => SG.time.ms(v.at), null) : null;
      return { t, v, at, isNew: typeof r === "object" && typeof r.isNew === "boolean" ? r.isNew : !!(v && at != null && dayOf(at) === today) };
    }).filter(Boolean);
    if (!rows.length) return "";
    if (rows.every((x) => x.at != null)) rows.sort((a, b) => a.at - b.at);
    return `<ul class="sg-end-res">${rows.map(({ t, v, isNew }) => {
      if (!v || !v.tally) return `<li class="sg-end-line"${tagOf(t.src)}${sayTag(t)}>${esc(t.text)}</li>`;
      /* the tile prints the numbers, so the words under it are the bill, the result without its tally, and the time */
      const parts = String(t.text).split(/\s+\u00b7\s+/), three = parts.length > 2;
      const bill = three ? parts[0] : "", what = String((three ? parts[1] : parts[0]) || "").replace(/\s+\d+-\d+$/, ""), when = parts.length > 1 ? parts[parts.length - 1] : "";
      return `<li${isNew ? ' class="is-new"' : ""}>${ui.tile({ kind: "vote", vote: v, tone: isNew ? "brass" : "slate" })}` +
        `<p class="sg-end-cap"${tagOf(t.src)}>${bill ? `<b>${esc(bill)}</b>` : ""}<span>${esc(what)}</span>${when ? `<span>${esc(ui.nbTime(when))}</span>` : ""}</p></li>`;
    }).join("")}</ul>`;
  };
  ui.end = (o = {}) => {
    const next = txt(o.next, o.nextSrc);
    if (next && o.next && typeof o.next === "object" && "label" in o.next) next.label = o.next.label;
    return `<div class="sg-end${o.row ? " sg-end--row" : ""}" data-item>` +
      `<h2 class="sg-end-h" data-ui>${esc(o.title || "You're caught up.")}</h2>` +
      /* o.results: the week's results as a row of tiles under the title (rule 68, endResults above); empty prints nothing */
      endResults(o.results) +
      /* rule 55: the label is printed here once; any "Next" the caller left in front of the step is dropped ("Next Next") */
      (next && next.text ? `<p class="sg-end-next">${endLabel(next)}<span${tagOf(next.src)}>${esc(String(next.text).replace(/^(?:\s*next\b:?\s*)+/i, ""))}</span></p>` : "") +
      (o.action ? ui.button(o.action.label, { kind: "secondary", icon: o.action.icon, href: o.action.href }) : "") + `</div>`;
  };
  ui.deck = (cards = [], o = {}) => {
    const slots = cards.map((c) => `<section class="sg-deck-slot">${typeof c === "string" ? c : ui.card(c)}</section>`);
    if (o.end !== false) slots.push(`<section class="sg-deck-slot">${typeof o.end === "string" ? o.end : ui.end(o.end || {})}</section>`);
    /* o.pips: false for a long feed (position pips stop meaning anything past a dozen) */
    const pips = o.pips === false ? "" : `<div class="sg-deck-pos${o.paper ? " sg-deck-pos--paper" : ""}" aria-hidden="true">${slots.map((_, i) => `<i${i ? "" : ' class="is-on"'}></i>`).join("")}</div>`;
    return `<div class="sg-deck" data-deck${o.label ? ` aria-label="${esc(o.label)}"` : ""}>${slots.join("")}${pips}</div>`;
  };

  /* ---------- desktop: hero, feed rows, tiles ---------- */
  ui.hero = (it = {}) => {
    const k = it.kicker || {};
    const title = txt(it.title, it.src);
    const dek = txt(it.dek, it.src);
    const reason = txt(it.reason, it.src);
    /* the live action (Watch, with the teal dot) is spruce with the live dot at every width (assign r2: the hero Watch is the live action) */
    const acts = (it.actions || []).map((a, i) => ui.button(a.label, { kind: a.kind || (a.live ? "spruce" : i ? "secondary" : "primary"), live: a.live, icon: a.icon, href: a.href, src: a.src, attrs: a.attrs })).join("");
    return `<article class="sg-hero" data-item${it.ref ? ` data-ref="${esc(it.ref)}"` : ""}${srcAttr(it.src)}>` + photoBox(it.photo) +
      `<div class="sg-hero-top"><span></span><span class="sg-hero-tr">${photoCap(it.photo, { lines: capLines(it, k), keep: !!it.live || (it.actions || []).some((a) => a && a.live) })}${it.ref ? ui.moreBtn(it.ref, { kind: "secondary", follow: it.follow }) : ""}</span></div>` +
      `<div class="sg-hero-body"><div class="sg-hero-kind">${k.text ? ui.kind(k.text, { live: k.live, src: k.src }) : ""}${k.at ? ui.time(k.at, { src: k.atSrc || it.src, brass: k.live }) : ""}${reason ? ui.reason(reason.text, { src: reason.src }) : ""}${genFlag(it.src)}</div>` +
      (title ? `<h2 class="sg-hero-h"${tagOf(title.src)}>${esc(ui.keep(title.text))}</h2>` : "") +
      (dek ? `<p class="sg-hero-dek"${tagOf(dek.src)}>${esc(dek.text)}</p>` : "") +
      /* rule 53: it.count (html, the phone card's lamp row: SG.ui.countStrip(count, {vote, state})) rides in the hero only
         from 1024 to 1279, where the rail folds below the fold, so the lamps light in view; from 1280 the rail shows them */
      (it.count ? `<div class="sg-hero-count">${it.count}</div>` : "") +
      `<div class="sg-hero-foot">${it.quote ? ui.quote(it.quote, { size: "l" }) : "<span></span>"}${acts ? `<div class="sg-hero-act">${acts}</div>` : ""}</div></div></article>`;
  };
  /* OWN-O64: a lamp tile under 36 px (a search row's 32 px tile) has no room for its numerals, and an arc with no number
     says nothing: there it shows the plain bill tile Today uses (paper, the doc mark); the row beside it gives the tally in
     words (SG.ui.billTally, "House 79-17") */
  const tileAlt = () => `<span class="sg-tile-alt">${ui.icon("doc")}</span>`;
  ui.tile = (t = {}) => {
    /* no black tiles and no walnut outside local government: a tile asked for in ink (or with no tone) is paper with an ink edge */
    const tone = t.tone && t.tone !== "ink" ? t.tone : "paper";
    const s = t.src;
    let inner = "", aria = "";
    switch (t.kind) {
      case "vote": {
        /* t.vote: a vote record (SG.db.vote) gives the numbers, the seats in call order and the sources */
        if (t.vote && typeof t.vote === "object") {
          const v = t.vote, tl = v.tally || {};
          if (t.yes == null) t = { ...t, yes: tl.yes || 0, no: tl.no || 0 };
          if (!t.seats && Array.isArray(v.members) && v.members.length) t = { ...t, seats: v.members.map((m) => m.pos || "unknown") };
          if (!t.src) t = { ...t, src: ui.ids(v.src, v.id) };
        }
        aria = ` role="img" aria-label="${esc(t.sockets ? `${t.sockets} seats, no roll call yet` : `${t.yes} yes, ${t.no} no`)}"`;
        /* t.sockets: a bill with no roll call yet, its chamber's seats unlit and no numerals */
        if (t.sockets) {
          const g = rcArc(+t.sockets), r = g.d * (+t.sockets > 40 ? 0.56 : 0.62);
          inner = `<div class="sg-tile-vote" aria-hidden="true"><svg class="sg-tile-arc" viewBox="0 0 240 ${g.H}">${g.seats.map((p) => `<circle class="is-o" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r.toFixed(1)}"/>`).join("")}</svg>${tileAlt()}</div>`;
          break;
        }
        /* the roll call in miniature: the same arc and seat order as SG.ui.rollCall, yes from the left, nays at the right end */
        const pos = Array.isArray(t.seats) && t.seats.length ? t.seats.slice() : [...Array(+t.yes || 0).fill("yes"), ...Array(+t.no || 0).fill("no")];
        pos.sort((a, b) => (RC_SEAT[a] ?? 1) - (RC_SEAT[b] ?? 1));
        /* the House's 100 draw as the same beads on five rows, finer, never a band */
        const g = pos.length ? rcArc(pos.length) : null;
        const r = g ? g.d * (pos.length > 40 ? 0.56 : 0.62) : 0;
        const dots = g ? g.seats.map((p, i) => `<circle class="${pos[i] === "yes" ? "is-y" : pos[i] === "no" ? "is-n" : "is-x"}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r.toFixed(1)}"/>`).join("") : "";
        const arc = g ? `<svg class="sg-tile-arc" viewBox="0 0 240 ${g.H}">${dots}</svg>` : "";
        inner = `<div class="sg-tile-vote" aria-hidden="true">${arc}<span class="sg-tile-n">${esc(t.yes)}-${esc(t.no)}</span>${tileAlt()}</div>`;
        break;
      }
      case "face":
        inner = `${ui.portrait(t.person || t.portrait, { size: "m", alt: "", cls: "sg-tile-face" })}<span class="sg-tile-play" aria-hidden="true">${ui.icon("play")}</span>`;
        break;
      case "date": {
        const d = t.at ? SG.time.ms(t.at) : null;
        const mon = t.month || (d ? new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short" }).format(new Date(d)) : "");
        const day = t.day || (d ? new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", day: "numeric" }).format(new Date(d)) : "");
        inner = `<div class="sg-tile-date"><span class="sg-tile-u">${esc(mon)}</span><span class="sg-tile-n">${esc(day)}</span></div>`;
        break;
      }
      case "time": {
        const c = t.text || (t.at ? SG.time.clock(t.at) : "");
        const m = c.match(/^(.*)\s(AM|PM)$/);
        inner = `<div class="sg-tile-date sg-tile-time"><span class="sg-tile-n">${esc(m ? m[1] : c)}</span>${m ? `<span class="sg-tile-u">${m[2]}</span>` : ""}</div>`;
        break;
      }
      case "check": inner = ui.icon("check"); break;
      case "photo": inner = photoBox(t.photo); break;
      default: inner = t.icon ? ui.icon(t.icon) : "";
    }
    return `<div class="sg-tile ${tone === "paper" ? "sg-tile--paper" : `sg-field sg-field--${esc(tone)}`}${tone === "brass" ? " sg-tile--brass" : ""}${t.kind === "vote" ? " sg-tile--lamp" : ""}"${aria}${srcAttr(t.src || s)}>${inner}</div>`;
  };
  /* SG.ui.billTile(bill, o): a bill's standing as the lamp tile (rule 43), never an "HB" or "SB 1" text tile. Its latest roll call
     on or before the clock (the one before it while a landing of it still holds), slate, brass with o.isNew; a bill with no
     roll call yet draws its chamber's seats unlit. o.vote: draw that vote instead. */
  const lastVote = (bill) => {
    const key = typeof bill === "string" ? bill : bill && (bill.bill || bill.key || bill.id || bill.ref);
    if (!key) return null;
    const list = db(() => SG.db.votes({ bill: key }), []) || [];
    const shown = list.filter((x) => !ui.landingHeld(x.id));
    const last = shown[shown.length - 1];
    return last ? db(() => SG.db.vote(last.id), null) || last : null;
  };
  /* SG.ui.billTally(bill, o): that same roll call in words, chamber first ("House 79-17"), carrying the vote's sources; "" before
     the bill has one. For the row beside a tile too small for numerals (the search palette). o.vote: that vote instead. */
  const TALLY_CH = { S: "Senate", H: "House", J: "Joint" };
  ui.billTally = (bill, o = {}) => {
    const v = o.vote || lastVote(bill);
    const tl = v && v.tally;
    if (!tl || tl.yes == null || tl.no == null) return "";
    const c = String(v.chamber || ""), ch = TALLY_CH[c] || (/^(Senate|House|Joint)$/i.test(c) ? c[0].toUpperCase() + c.slice(1).toLowerCase() : "");
    return `<span class="sg-bill-tally"${srcAttr(ui.ids(v.src, v.id))}>${esc(`${ch ? `${ch} ` : ""}${tl.yes}-${tl.no}`)}</span>`;
  };
  ui.billTile = (bill, o = {}) => {
    const v = o.vote || (bill ? lastVote(bill) : null);
    if (v) return ui.tile({ kind: "vote", vote: v, tone: o.isNew ? "brass" : o.tone || "slate" });
    const k = String((bill && (bill.bill || bill.key || bill.id || bill.ref)) || bill || "");
    const seats = /(^|:)S[A-Z]*\d|^bill:\d+\w*:S/i.test(k) ? 35 : 100;
    return ui.tile({ kind: "vote", sockets: seats, tone: o.tone || "slate", src: o.src || (bill && bill.src) || null });
  };
  ui.row = (it = {}) => {
    const k = it.kicker || {};
    const href = it.href || (it.ref ? db(() => SG.db.route(it.ref), null) : null);
    const title = txt(it.title, it.src);
    const reason = txt(it.reason, it.src);
    /* the Generated flag rides with the reason, as on the deck card, so the kind and time keep the meta line at 360;
       it.titleFlag ("generated" | "demo") puts the mark on the title instead, when the title is the rewritten text */
    const tf = it.titleFlag ? ui.flag(it.titleFlag === true ? "generated" : it.titleFlag) : "";
    const gen = tf ? "" : genFlag(it.src);
    return `<article class="sg-row${it.isNew ? " is-new" : ""}" data-item${href ? ` data-href="${esc(href)}" tabindex="0"` : ""}${it.ref ? ` data-ref="${esc(it.ref)}"` : ""}${srcAttr(it.src)}>` +
      ui.tile(it.tile || {}) +
      `<div class="sg-row-txt"><div class="sg-row-meta">${k.text ? ui.kind(k.text, { live: k.live, tick: k.tick, src: k.src }) : ""}${k.at || it.at ? ui.time(k.at || it.at, { src: k.atSrc || it.src, brass: k.live }) : ""}</div>` +
      /* it.clamp (a line count, e.g. 3): a long decided title stops there; the full title stays in its title attribute, and a
         title flag leads the clamped title so the clamp never cuts the Generated or Demo mark (rule 40) */
      (title ? `<h3 class="sg-row-h${it.clamp ? " sg-row-h--clamp" : ""}"${it.clamp ? ` style="--clamp:${Math.max(1, +it.clamp || 3)}" title="${esc(title.text)}"` : ""}${tagOf(title.src)}${sayTag(title)}>${it.clamp && tf ? tf + " " : ""}${esc(ui.keep(title.text))}${tf && !it.clamp ? " " + tf : ""}</h3>` : "") +
      (reason || gen ? `<div class="sg-row-why">${reason ? ui.reason(reason.text, { src: reason.src }) : ""}${gen}</div>` : "") +
      `</div>${it.ref ? ui.moreBtn(it.ref, { size: "s", follow: it.follow }) : "<span></span>"}</article>`;
  };
  ui.feed = (items = [], o = {}) => `<div class="sg-feed"${o.label ? ` aria-label="${esc(o.label)}"` : ""}>${items.map((x) => (typeof x === "string" ? x : ui.row(x))).join("")}</div>`;

  /* ---------- rail panels ---------- */
  /* o.flag: "demo" | "generated" puts the mark beside the title and makes the panel its mark scope */
  ui.panel = (o = {}) => {
    const t = txt(o.title, o.titleSrc);
    const link = o.link ? `<a class="sg-panel-link" href="${esc(o.link.href)}"${tagOf(o.link.src)}>${esc(o.link.label)}</a>` : "";
    const flag = o.flag ? ui.flag(o.flag === true ? "demo" : o.flag) : "";
    /* o.flat: inside another card, no fill and no shadow (no card in a card) */
    return `<section class="sg-panel${o.flat ? " sg-panel--flat" : ""}${o.cls ? " " + o.cls : ""}"${flag ? " data-mark-scope" : ""}${srcAttr(o.src)}>` +
      `<header class="sg-panel-h"><h3 class="sg-panel-t"${t ? tagOf(t.src) : ""}>${t ? esc(t.text) : ""}</h3>${flag}${link}</header>${o.body || ""}</section>`;
  };
  /* ---------- the page frame ---------- */
  /* One frame for every page. A header: the title (o.title, o.titleSrc, o.flag), the page's key facts (o.facts, HTML the
     caller tags) and its primary actions (o.actions, buttons). Then optional contextual tabs (o.tabs, see ui.tabs) and the
     body in one centred column of --col-max; o.wide gives the body the full page width, for a table or a week grid. The
     right rail is SG.shell.rail(html), beside the column from 1280 and folded under it below. Sections inside the body are
     ui.section; a list in a section is .pg-rows, flat rows between hairlines. A card (ui.panel) belongs in the rail.
     o.titleHidden keeps the header for screen readers only, for a page whose first block already says what it is.
     o.kicker: the line of counts over the title, HTML the caller tags, a .pg-kick-n lead and .pg-kick-i parts.
       Short labels or data only (a count, a chamber, a session), never a sentence. */
  ui.page = (o = {}) => {
    const t = txt(o.title, o.titleSrc);
    const flag = o.flag ? ui.flag(o.flag === true ? "demo" : o.flag) : "";
    const facts = [].concat(o.facts || []).filter(Boolean).map((f) => `<span class="pg-fact">${f}</span>`).join("");
    const head = `<header class="pg-head${o.titleHidden ? " vh" : ""}"><div class="pg-head-t">${o.kicker ? `<p class="pg-kick">${o.kicker}</p>` : ""}<div class="pg-title-row"><h1 class="pg-title"${t ? tagOf(t.src) : " data-ui"}${o.titleAttrs ? " " + o.titleAttrs : ""}>${t ? esc(t.text) : ""}</h1>${flag}</div>` +
      (facts ? `<div class="pg-facts">${facts}</div>` : "") + `</div>` +
      (o.actions ? `<div class="pg-acts">${o.actions}</div>` : "") + `</header>`;
    let body = o.body || "";
    if (o.tabs) {
      const tb = Object.assign({ id: "pg" }, o.tabs), cur = tb.current || ((tb.items || [])[0] || {}).id;
      /* tb.end: a control at the end of the tab row (a Filter button), outside the tablist */
      const row = tb.end ? `<div class="pg-tabrow">${ui.tabs(tb)}<div class="pg-tabs-end">${tb.end}</div></div>` : ui.tabs(tb);
      body = row + `<div class="pg-panel" role="tabpanel" id="${esc(tb.id)}-panel" aria-labelledby="${esc(tb.id)}-tab-${esc(cur)}">${body}</div>`;
    }
    return `<div class="pg${o.wide ? " pg--wide" : ""}${o.cls ? " " + o.cls : ""}"${o.attrs ? " " + o.attrs : ""}>${head}${o.lead || ""}${body}</div>`;
  };
  /* contextual tabs: links, so every tab is a deep link (o.items[].href, e.g. ?tab=), with the tab pattern's roles and keys:
     one tab stop, the arrow keys, Home and End move along the row and open the tab, and focus stays on it as the page redraws */
  ui.tabs = (o = {}) => {
    const items = o.items || [], cur = o.current || ((items[0] || {}).id), id = o.id || "pg";
    return `<div class="pg-tabs" role="tablist" data-tabs${o.label ? ` aria-label="${esc(o.label)}"` : ""}>` + items.map((it) => {
      const on = it.id === cur;
      return `<a class="pg-tab" role="tab" id="${esc(id)}-tab-${esc(it.id)}" href="${esc(it.href)}" data-tab="${esc(it.id)}" aria-selected="${on}" tabindex="${on ? 0 : -1}"` +
        `${o.panels ? ` aria-controls="${esc(id)}-panel-${esc(it.id)}"` : on ? ` aria-controls="${esc(id)}-panel"` : ""}${tagOf(it.src)}>${esc(it.label)}${it.count ? `<span class="pg-tab-n">${esc(it.count)}</span>` : ""}</a>`;
    }).join("") + `</div>`;
  };
  /* o.panels: each tab owns its own panel (id "{id}-panel-{tab}"), all in the page and shown one at a time without a route
     change: SG.ui.tabs.show(list, tab) selects the tab and shows its panel; the caller keeps ?tab= in the address */
  ui.tabs.show = (list, key) => {
    if (!list) return;
    list.querySelectorAll(':scope > [role="tab"]').forEach((t) => {
      const on = t.getAttribute("data-tab") === key;
      t.setAttribute("aria-selected", String(on));
      t.setAttribute("tabindex", on ? "0" : "-1");
      const panel = document.getElementById(t.getAttribute("aria-controls") || "");
      if (panel) panel.hidden = !on;
    });
  };
  /* a section of a page: an h2 (.sg-sec), an optional link at its end (o.link {label, href}) and the body */
  ui.section = (o = {}) => {
    const t = txt(o.title, o.titleSrc);
    const flag = o.flag ? ui.flag(o.flag === true ? "demo" : o.flag) : "";
    const link = o.link ? `<a class="pg-sec-link" href="${esc(o.link.href)}"${tagOf(o.link.src)}>${esc(o.link.label)}</a>` : "";
    return `<section class="pg-sec${o.cls ? " " + o.cls : ""}"${t ? ` aria-label="${esc(t.text)}"` : ""}${flag ? " data-mark-scope" : ""}${o.attrs ? " " + o.attrs : ""}>` +
      (t ? `<div class="pg-sec-h"><h2 class="sg-sec"${tagOf(t.src)}>${esc(t.text)}</h2>${flag}${link}</div>` : "") + (o.body || "") + `</section>`;
  };
  if (typeof document !== "undefined" && !ui.tabs.wired) {
    ui.tabs.wired = true;
    document.addEventListener("keydown", (e) => {
      const tab = e.target && e.target.closest ? e.target.closest('[data-tabs] > [role="tab"]') : null;
      if (!tab || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === " ") { e.preventDefault(); tab.click(); return; }
      const list = [...tab.parentNode.querySelectorAll(':scope > [role="tab"]')], i = list.indexOf(tab);
      const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 }[e.key];
      if (to == null) return;
      e.preventDefault();
      const next = list[(to + list.length) % list.length], key = next.getAttribute("data-tab");
      /* the row moves, the page does not: focus without scrolling the column, then nudge the tab into the row's own view */
      const x = window.scrollX, y = window.scrollY, col = tab.closest(".sg-col"), top = col ? col.scrollTop : 0;
      try { next.focus({ preventScroll: true }); } catch (err) { next.focus(); }
      if (next.scrollIntoView) try { next.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (err) { /* old engines */ }
      if (col && col.scrollTop !== top) col.scrollTop = top;
      if (window.scrollX !== x || window.scrollY !== y) window.scrollTo(x, y);
      if (next.getAttribute("aria-selected") !== "true") next.click();
      /* the page redraws on the route change: put focus back on the open tab once it is there */
      let n = 0;
      const back = () => {
        const el = document.querySelector(`[data-tabs] > [role="tab"][data-tab="${CSS.escape(key)}"][aria-selected="true"]`);
        const a = document.activeElement;
        if (el && a !== el && (!a || a === document.body || a.matches(".sg-col, #view") || a.closest("[data-tabs]"))) el.focus({ preventScroll: true });
        if (++n < 40) requestAnimationFrame(back);
      };
      requestAnimationFrame(back);
    });
  }

  ui.railCount = (count, o = {}) => {
    if (!count || !count.totals) return ui.panel({ title: o.title || "Count", body: ui.empty({ icon: "count", title: "No count yet" }) });
    const t = count.totals;
    const ch = count.chamber_name || "";
    if (o.vote && o.vote.members && ui.rollCall) {
      return ui.panel({
        cls: "sg-rail-count",
        title: { text: o.title || `${count.bill} ${ch} count`, src: [count.bill_ref, count.src] },
        link: { label: "View count", href: count.route || db(() => SG.db.route(count.ref), "#/today") },
        src: [count.src, count.threshold && count.threshold.src],
        body: ui.rollCall(o.vote, { count, layout: "arc", state: o.state }),
      });
    }
    return ui.panel({
      cls: "sg-rail-count",
      title: { text: o.title || `${count.bill} ${ch} count`, src: [count.bill_ref, count.src] },
      link: { label: "View count", href: count.route || db(() => SG.db.route(count.ref), "#/today") },
      src: [count.src, count.basis && count.basis.src, count.threshold && count.threshold.src],
      body: ui.lamps(count, { layout: "arc", mode: "expected" }) +
        `<div class="sg-ex"><div><span class="sg-ex-n is-y">${esc(t.yes)}</span><span class="sg-ex-l">Expected yes</span></div><div><span class="sg-ex-n is-n">${esc(t.no)}</span><span class="sg-ex-l">Expected no</span></div></div>` +
        /* rule 57: members the team has not marked are "unmarked" (the phrasebook's position word), never "unknown" */
        (t.unknown ? `<p class="sg-basis">${ui.unknown(`${t.unknown} ${unmarkedWord()}`, { src: count.src })}</p>` : "") +
        (count.basis && count.basis.label ? `<p class="sg-basis">${esc(count.basis.label)}</p>` : ""),
    });
  };
  /* a still of the room a meeting sits in: the chamber still for the floor and caucus, else a frame from earlier
     video shot in the same room (a real hearing still, its alt naming the room) */
  const roomStillOf = (h) => {
    if (!h) return null;
    /* the meeting's own latest room frame at the current time; none before it opens (the caucus has no frame before 9:55 AM) */
    if (h.hearing_id && SG.db && typeof SG.db.hearingStill === "function") return db(() => SG.db.hearingStill(h.hearing_id), null);
    if ((h.chamber === "H" || h.chamber === "S") && (/chamber/i.test(h.location || "") || /floor|caucus|convenes/i.test(`${h.short || ""} ${h.title || ""}`))) return db(() => SG.db.roomStill(h.chamber), null);
    const loc = h.location;
    if (!loc) return null;
    return db(() => {
      for (const x of SG.db.hearings() || []) {
        if (x.location !== loc || x.hearing_id === h.hearing_id) continue;
        const st = SG.db.stills(x.hearing_id);
        if (st && st.length) return { ...st[0], alt: `${loc}, ${st[0].alt || ""}`.replace(/,\s*$/, "") };
      }
      return null;
    }, null);
  };
  const roomTile = (h, x = {}) => {
    const st = roomStillOf(h);
    return st && st.file ? { kind: "photo", photo: { file: st.file, alt: st.alt, src: st.src, pos: "50% 40%", crop: 0 }, tone: "photo", src: st.src }
      : { kind: "date", at: x.at || (h && h.at), tone: "paper", src: x.src };
  };
  const nextThumb = (it) => {
    const h = it.hearing || {};
    const st = roomStillOf(h.hearing_id ? h : null);
    if (st && st.file) return `<div class="sg-next-th sg-photo" style="--crop:0;--pos:50% 40%"><img src="${esc(st.file)}" alt="${esc(st.alt || "")}" decoding="async"${srcAttr(st.src)}></div>`;
    /* a row's icon is its room thumbnail; with no frame of the room yet there is no thumbnail (rule 14: no calendar glyph tiles) */
    return "";
  };
  /* a posted time said in words keeps its tail together ("both chambers adjourn", "15 min"), so no word sits alone (rule 28) */
  const keepTail = (s) => String(s == null ? "" : s)
    .replace(/(\d+) (min|mins|minutes|hr|hrs|hours?)\b/g, "$1\u00a0$2")
    .replace(/ (\S+) (\S+) (\S+)$/, (m, a, b, c) => (a.length + b.length + c.length <= 24 ? ` ${a}\u00a0${b}\u00a0${c}` : ui.keep(m)));
  /* o.empty: false returns "" when nothing is posted; a string replaces the empty title */
  ui.railNext = (items = [], o = {}) => {
    if (!items.length && o.empty === false) return "";
    const now = SG.clock.now();
    const rows = items.map((it, i) => {
      const soon = it.at && SG.time.ms(it.at) - now <= 30 * 60000 && SG.time.ms(it.at) >= now;
      /* no clock: the posted schedule said plainly ("15 min after both chambers adjourn"), not its short basis */
      const posted = !it.at && it.hearing && it.hearing.posted_text ? it.hearing.posted_text : null;
      const tt = posted || it.time_text;
      const when = it.at ? `<span class="sg-next-when">${esc(ui.nbTime(it.time_text || SG.time.clock(it.at)))}</span>` : `<span class="sg-next-when">${!posted && (it.basis === "Time not posted" || !tt) ? ui.unknown(tt || "Time not posted") : esc(keepTail(tt))}</span>`;
      const sub = (it.awaiting && it.awaiting[0] && it.awaiting[0].text) || (it.hearing && it.hearing.location) || "";
      /* rule 68 (today@1440 rail): a time in words runs the row's full width above the title, on one line when it is short */
      const words = !it.at && !!posted, one = words && String(posted).length <= 40;
      return `<li class="sg-next-i${soon ? " is-soon" : ""}${words ? " sg-next-i--words" : ""}${one ? " sg-next-i--one" : ""}"${srcAttr(it.src, it.awaiting && it.awaiting.map((a) => a.src), posted && it.hearing.scheduled && it.hearing.scheduled.src)}${it.route ? ` data-href="${esc(it.route)}"` : ""}>` +
        (words ? when : "") + `<div class="sg-next-t">${words ? "" : when}<span class="sg-next-what">${esc(it.title)}</span>${sub ? `<span class="sg-next-sub">${esc(sub)}</span>` : ""}</div>${nextThumb(it)}</li>`;
    }).join("");
    return ui.panel({
      title: o.title || "Next two hours",
      link: o.week === false ? null : { label: "Week", href: "#/calendar" },
      body: rows ? `<ol class="sg-next">${rows}</ol>` : ui.empty({ icon: "calendar", title: typeof o.empty === "string" ? o.empty : "Nothing posted", body: typeof o.empty === "string" ? "" : "No meetings in the next two hours." }),
    });
  };
  /* rule 57, one date per item: the date tile gives the day, so the line beside it gives the time only ("5:30 PM") */
  ui.railLocal = (body, o = {}) => {
    if (!body) return "";
    const m = body.next;
    /* FC2, FC41 (rule 57): an upcoming agenda with no posting date cites its posting note beside its own ids, so Sources carries it; nothing changes on screen */
    const post = (mt) => (mt && mt.posting_unknown ? mt.posting_src : null);
    const also = (o.also || []).filter((b) => b && b.next).map((b) =>
      `<span${srcAttr(b.src, b.next.src, post(b.next))}>${esc(b.name)}, ${esc(SG.time.date(`${b.next.date}T12:00:00-05:00`).replace(/^\w+, /, ""))}</span>${b.next.starts_at ? ui.time(b.next.starts_at, { fmt: "clock" }) : ui.unknown(b.next.time_text || "Time not posted", { src: [b.next.src, post(b.next)] })}`).join("");
    const main = m
      ? `<a class="sg-local" href="${esc(m.route || body.route)}"${srcAttr(body.src, m.src, post(m))}>${ui.tile({ kind: "date", tone: "walnut", at: m.starts_at || `${m.date}T12:00:00-05:00`, src: m.src })}` +
        `<span class="sg-local-t"><span class="sg-local-what">${esc(body.name)}</span><span class="sg-local-when">${m.starts_at ? esc(ui.nbTime(SG.time.clock(m.starts_at))) : /^\d{1,2}:\d{2}/.test(m.time_text || "") ? esc(ui.nbTime(m.time_text)) : ui.unknown(m.time_text || "Time not posted")}</span></span></a>`
      : ui.empty({ icon: "rooms", title: "No meeting posted" });
    return ui.panel({ title: o.title || "Local", link: { label: "All places", href: "#/local" }, body: main + (also ? `<div class="sg-local-also">${also}</div>` : "") });
  };

  /* ---------- menus, segmented control, sources, toasts ---------- */
  const menuItem = (it) => {
    if (it.sep) return `<div class="sg-menu-sep" role="separator"></div>`;
    if (it.heading) return `<div class="sg-menu-label"${tagOf(it.src)}>${esc(it.heading)}</div>`;
    /* on: true marks the chosen item (a trailing check, aria-checked); on: false makes it a choice not chosen */
    const pick = it.on === true || it.on === false;
    const a = `class="sg-menu-i${it.on ? " is-on" : ""}" role="${pick ? "menuitemradio" : "menuitem"}"${pick ? ` aria-checked="${it.on ? "true" : "false"}"` : ""}${it.href ? ` href="${esc(it.href)}"` : ' type="button"'}${it.act ? ` data-act="${esc(it.act)}"` : ""}${it.val ? ` data-val="${esc(it.val)}"` : ""}${tagOf(it.src)}`;
    /* it.flag (a Demo or Generated mark) rides inline at the end of the label: the label wraps, never truncates, and the mark
       takes its own line when space runs out (OWN-E9); it.aside stays at the trailing edge (a chevron, a count) */
    const inner = `${it.icon ? ui.icon(it.icon) : ""}<span>${esc(ui.keep(it.label))}${it.flag ? ` ${it.flag}` : ""}</span>${it.aside ? `<span class="sg-menu-aside">${it.aside}</span>` : ""}${it.on ? `<span class="sg-menu-check" aria-hidden="true">${ui.icon("check")}</span>` : ""}`;
    return it.href ? `<a ${a}>${inner}</a>` : `<button ${a}>${inner}</button>`;
  };
  ui.menu = (items = [], o = {}) => {
    const role = `role="menu"${o.label ? ` aria-label="${esc(o.label)}"` : ""}`;
    const rows = items.filter(Boolean).map(menuItem).join("");
    return `<div class="sg-menu${o.sheet ? " sg-menu--sheet" : ""}"${o.head ? "" : " " + role}${o.ref ? ` data-menu-ref="${esc(o.ref)}"` : ""}${o.follow ? ` data-follow="${esc(o.follow)}"` : ""}>` +
      (o.head ? `${o.head}<div class="sg-menu-items" ${role}>${rows}</div>` : rows) + "</div>";
  };

  /* W105B: the scan toggle, "My tracked bills only" with the spruce T tile and the count it would show; one tap on or off.
     attrs carries the surface's own click hook */
  ui.scanToggle = (on, n, attrs = "") => `<button type="button" class="sg-scan" aria-pressed="${on ? "true" : "false"}" ${attrs} data-ui>` +
    `<i class="tk" aria-hidden="true"></i><span>My tracked bills only</span>${n ? `<span class="sg-scan-n">${esc(String(n))}</span>` : ""}</button>`;

  /* what "Follow" means for a ref: the bill behind a vote or an action, the speaker of a moment */
  ui.followTarget = (ref) => {
    const r = normRef(ref);
    if (!r) return null;
    let m;
    if (/^(bill|committee|sq-body|leg):/.test(r)) return r;
    if ((m = r.match(/^(?:action|ev):([^:]+):([A-Z]+\d+):/))) return `bill:${m[1]}:${m[2]}`;
    if ((m = r.match(/^count:([^:]+):([^:]+):/))) return `bill:${m[1]}:${m[2]}`;
    if (/^vote:/.test(r)) return db(() => { const v = SG.db.vote(r); return v && v.bill ? SG.db.bill(v.bill).ref : null; }, null);
    if (/^moment:/.test(r)) return db(() => SG.db.moment(r).speaker.id, null);
    if (/^hearing:/.test(r)) return db(() => { const h = SG.db.hearing(r); return (h.committees && h.committees[0] && h.committees[0].id) || null; }, null);
    if (/^sq-meeting:/.test(r)) return db(() => { const mt = SG.db.resolve(r) || SG.db.local.meeting(r.slice(11)); return mt && mt.body_id ? `sq-body:${mt.body_id}` : null; }, null);
    return null;
  };
  ui.actionMenu = (ref, o = {}) => {
    const r = normRef(ref);
    const tgt = o.follow || ui.followTarget(r);
    const name = (tgt && db(() => SG.db.title(tgt), null)) || null;
    const lvl = tgt ? db(() => SG.db.followLevel(tgt), null) : null;
    const on = lvl === "All" || lvl === "Major";
    const saved = db(() => SG.db.saved().some((s) => s.ref === r && !s.client), false);
    /* Clip starts from a moment; a count is kept for votes, bills and people */
    const clip = /^moment:/.test(r);
    const count = /^(vote|bill|leg|count):/.test(r);
    const billRef = tgt && /^bill:/.test(tgt) ? tgt : null;
    const billNo = billRef ? db(() => SG.db.title(billRef), null) : null;
    /* W57A: a bill goes on a watch list (components/college.js), the one kind of list */
    const lists = !!billRef && (typeof SG.can !== "function" || SG.can("watch_lists")) && !!(SG.lane && SG.lane.college && SG.lane.college.ready() && SG.lane.college.bill(SG.lane.college.key(billRef)));
    /* the follow list is demo data, so the head carries its own Demo mark (the menu sits outside the page's mark scope) */
    const head = tgt && on && name
      ? `<div class="sg-menu-head" data-mark-scope><div class="sg-menu-head-t"><span class="sg-menu-label"${tagOf(tgt, "demo:follows")}>${billRef ? "Tracking" : "Following"} ${esc(name)}</span>${(P()["demo:follows"] || {}).kind === "demo" ? ui.flag("demo") : ""}</div>${ui.seg(["All", "Major", "Off"], lvl, { name: "follow", aria: "Follow level", wide: true })}</div><div class="sg-menu-sep" role="separator"></div>`
      : "";
    return ui.menu([
      /* W105B: bills say Track; people and committees keep Follow */
      tgt && name && !on ? { icon: "bell", label: `${billRef ? "Track" : "Follow"} ${name}`, act: "follow", src: tgt } : null,
      /* with a follow target the head's All / Major / Off sets major moves, so no "Major only" row; with nothing to follow it hides the item */
      tgt ? null : { icon: "less", label: "Less like this", act: "less" },
      { icon: saved ? "save-on" : "save", label: saved ? "Saved" : "Save", act: "save", on: saved },
      clip ? { icon: "clip", label: "Clip this moment", act: "clip" } : null,
      count ? { icon: "count", label: billNo ? `Add to ${billNo} count` : "Add to count", act: "count", src: billNo ? billRef : null } : null,
      lists ? { icon: "list", label: "Add to a list", act: "add-list", val: billRef } : null,
      { sep: true },
      { icon: "share", label: "Share", act: "share" },
    ], { sheet: o.sheet, head, ref: r, follow: tgt, label: "Actions" });
  };
  ui.seg = (options = [], value, o = {}) =>
    `<div class="sg-seg${["pills", "underline"].includes(o.style) ? " sg-seg--" + o.style : ""}${o.wide ? " sg-seg--wide" : ""}${o.fill ? " sg-seg--fill" : ""}" role="group"${o.aria ? ` aria-label="${esc(o.aria)}"` : ""}${o.name ? ` data-seg="${esc(o.name)}"` : ""}>` +
    options.map((x) => {
      const v = typeof x === "object" ? x.value : x, l = typeof x === "object" ? x.label : x;
      /* attrs on an option or on o.attrs ride on each button, so a lane can keep its own data-act and keys */
      const at = `${o.attrs ? " " + o.attrs : ""}${typeof x === "object" && x.attrs ? " " + x.attrs : ""}${typeof x === "object" && x.aria ? ` aria-label="${esc(x.aria)}"` : ""}`;
      return `<button type="button" data-val="${esc(v)}" aria-pressed="${String(v) === String(value)}"${at} data-ui>${esc(l)}${x.note ? `<small>${esc(x.note)}</small>` : ""}</button>`;
    }).join("") + `</div>`;

  const KIND_WORD = { record: "Record", snapshot: "", derived: "Derived", generated: "Generated", demo: "Demo", setting: "Your setting" };
  const kindWord = (s) => (s.kind === "asset"
    ? (/\.(mp4|webm|m3u8)(\?|$)/i.test(s.url || "") ? "Recording" : /\.(jpe?g|png|webp)(\?|$)/i.test(s.url || "") ? "Photo" : "File")
    : s.kind in KIND_WORD ? KIND_WORD[s.kind] : String(s.kind || "Source").replace(/^./, (c) => c.toUpperCase()));
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
  /* who published the file, in words; the bare host name when the publisher is not one we know */
  const PUBLISHER = {
    "arkleg.state.ar.us": "Arkansas State Legislature", "arkleg-state.b-cdn.net": "Arkansas State Legislature video",
    "sos.arkansas.gov": "Arkansas Secretary of State", "popecountyar.gov": "Pope County",
    "russellvillear.gov": "City of Russellville", "russellvillearkansas.org": "City of Russellville",
    "meetings.boardbook.org": "BoardBook", "citycorporation.com": "City Corporation", "stategov.io": "StateGov copy",
  };
  const publisherOf = (u) => { const h = hostOf(u); return PUBLISHER[h] || h; };
  /* source titles in reader words: a raw ref becomes its title, an ISO date becomes "Nov 6, 2026" */
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  /* the legislature prints meeting names in capitals ("SENATE CONVENES"); use the plain name the app gives that hearing */
  let printed = null;
  const plainNames = (t) => {
    if (!printed) {
      const pairs = db(() => SG.db.hearings().filter((h) => h && h.title_printed && h.title && h.title_printed !== h.title).map((h) => [h.title_printed, h.title]), []);
      if (!pairs.length) return t;
      printed = pairs.sort((a, b) => b[0].length - a[0].length);
    }
    return printed.reduce((s, [p, q]) => s.split(p).join(q), t);
  };
  /* an agenda item posted in capitals ("PUBLIC COMMENT") reads in sentence case; short runs such as "RHS" stay, they are initials */
  const SMALL_WORD = /^(?:TO|OF|AND|THE|FOR|IN|ON|AT|A|AN|OR|BY)$/;
  const calmCaps = (t) => t.replace(/^([A-Z][A-Z' &-]*[A-Z])(?=$| \(|, |: )/, (seg) =>
    ((seg.match(/[A-Z']+/g) || []).every((w) => w.length >= 4 || SMALL_WORD.test(w)) ? seg.charAt(0) + seg.slice(1).toLowerCase() : seg));
  const srcTitle = (t) => calmCaps(plainNames(String(t || "").replace(/^Speaker-ID moment:\s*/i, "")
    .replace(/\b(?:moment|bill|vote|hearing|person):[A-Za-z0-9_-]+(?::[A-Za-z0-9_-]+)*/g, (r) => db(() => SG.db.title(r), "") || "this item")
    .replace(/\b(20\d\d)-(\d\d)-(\d\d)\b/g, (m, y, mo, d) => (+mo >= 1 && +mo <= 12 ? `${MONTHS[+mo - 1]} ${+d}, ${y}` : m))));
  ui.sourcesList = (list) => {
    const rows = db(() => SG.db.sources(list), []).filter((s) => s && !s.missing && s.kind);
    if (!rows.length) return `<p class="sg-src-none" data-ui>No sources listed for this.</p>`;
    return `<div class="sg-src">${rows.map((s) => {
      const mark = s.kind === "generated" || s.kind === "demo" ? ` data-mark="${s.kind}"` : "";
      const host = s.url ? publisherOf(s.url) : "";
      /* a snapshot source shows its title only */
      const kw = kindWord(s);
      const inner = `<span>${kw ? `<span class="sg-src-k${s.kind === "generated" ? " is-gen" : ""}"${mark}>${esc(kw)}</span>` : ""}<span class="sg-src-t">${esc(srcTitle(s.title) || "Untitled source")}</span>${host ? `<span class="sg-src-u">${esc(host)}</span>` : ""}</span>${s.url ? ui.icon("link") : ""}`;
      return s.url
        ? `<a class="sg-src-i" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" data-src="${esc(s.id)}">${inner}</a>`
        : `<div class="sg-src-i" data-src="${esc(s.id)}">${inner}</div>`;
    }).join("")}</div>`;
  };
  /* W36B (Sim 1): a toast belongs to the route that raised it; SG.render drops the last route's toasts when the hash changes
     (core/sg.js). A toast raised with { persist: true } (an Undo that must cross the move) keeps data-persist and stays */
  /* shell.js defines ui.toast after this file: the wrap marks a persistent toast on its element */
  {
    let raw = null, wrapped = null;
    Object.defineProperty(ui, "toast", {
      configurable: true, enumerable: true,
      get: () => wrapped,
      set: (fn) => {
        raw = typeof fn === "function" ? fn : null;
        wrapped = raw ? (text, o = {}) => { const t = raw(text, o); if (o && o.persist && t && t.el) t.el.setAttribute("data-persist", ""); return t; } : fn;
      },
    });
  }
  /* a toast about a Demo record carries the Demo mark beside its words */
  ui.toastBox = (text, o = {}) =>
    `<div class="sg-toast" role="status">${ui.icon(o.icon || "check")}<span${tagOf(o.src)}>${esc(text)}${[].concat(o.src || []).some((x) => /^demo:/.test(String(x))) ? ` ${ui.flag("demo", { inline: true })}` : ""}</span>${o.undo ? `<button class="sg-toast-undo" type="button" data-act="undo" data-ui>Undo</button>` : ""}</div>`;
  /* SG.ui.toastPlace(el, o): rule 50, a toast never covers what it confirms or the page's primary action. el: the toast, already
     in its host (.sg-toasts), at rest; o.near: the element it confirms (each lane passes it; else o.from's panel, card, row or
     section); o.primary: the page's primary action (else the first [data-primary] or .sg-btn--primary in view).
     The toast keeps its place above the tab capsule (phone) or at the foot of the reading column (desktop), and the page
     scrolls just enough to keep the confirmed element, with the primary action, in view above it. Only when the page cannot
     scroll that far does the toast move under the page head (.is-top), and only to a clear spot. On desktop a spot that
     sits on words gives way to one beside the confirmed block over empty space (the rail's foot, or the column side that
     block leaves free), the host's left and right carrying it. Returns "bottom", "top" or "side". */
  const toastPlace1 = (el, o = {}, S = {}) => {
    const host = el && el.isConnected ? el.parentElement : null;
    if (!host) return "bottom";
    host.classList.remove("is-top");
    host.style.left = host.style.right = host.style.bottom = "";
    const live = (x) => (x && x.isConnected && x.getBoundingClientRect ? x : null);
    const box = (x) => { const r = x && x.getBoundingClientRect(); return r && r.width > 0 && r.height > 0 ? r : null; };
    const shell = el.closest(".sg-shell") || document;
    /* the action often redraws what it confirms before the toast is placed (Bill's "Start a count" panel becomes the House
       count): a detached element is found again as the one that took its place, by its block's own class, then data-ref */
    const PANEL = ".sg-panel, .sg-card, .sg-row, section";
    const relocate = (x) => {
      if (!x || !x.closest || x.isConnected) return live(x);
      const old = x.closest(PANEL) || x;
      /* its own class names it (a lane's bill-count, the kit's sg-rail-count), never a generic block or state class */
      for (const c of [...(old.classList || [])].filter((k) => !/^(sg-(panel|card|row|sec|glass|field)(--.*)?|is-.*|has-.*)$/.test(k))) {
        const hit = [...shell.querySelectorAll(`.${CSS.escape(c)}`)].find((h) => box(h));
        if (hit) return hit;
      }
      const ref = x.getAttribute && (x.getAttribute("data-ref") || old.getAttribute("data-ref"));
      const hit = ref ? [...shell.querySelectorAll(`[data-ref="${CSS.escape(ref)}"]`)].find((h) => box(h)) : null;
      if (hit) return hit.closest(PANEL) || hit;
      /* else the block that now stands where the confirmed one stood on the first pass */
      const at = o.at && typeof document.elementsFromPoint === "function" ? document.elementsFromPoint(o.at.x, o.at.y).find((h) => !host.contains(h)) : null;
      return at ? at.closest(PANEL) : null;
    };
    const from = relocate(o.from);
    const near = relocate(o.near) || (from && from.closest ? from.closest(PANEL) || from : null);
    const vh = window.innerHeight || document.documentElement.clientHeight;
    const inView = (r) => r && r.bottom > 0 && r.top < vh;
    const view = shell.querySelector("#view, .sg-view");
    const prim = live(o.primary) || (view ? [...view.querySelectorAll("[data-primary], .sg-btn--primary")].find((b) => !el.contains(b) && inView(box(b))) : null);
    const nb0 = box(near);
    if (nb0) S.at = { x: (nb0.left + nb0.right) / 2, y: Math.min((nb0.top + nb0.bottom) / 2, nb0.top + 24) };
    const t0 = box(el);
    if (!t0) return "bottom";
    /* measure the toast where it comes to rest, not where its entrance has it this frame */
    const tm = getComputedStyle(el).transform;
    const ty = tm && tm !== "none" && typeof DOMMatrixReadOnly === "function" ? new DOMMatrixReadOnly(tm).m42 : 0;
    const t = { top: t0.top - ty, bottom: t0.bottom - ty, left: t0.left, right: t0.right, height: t0.height };
    const rects = [near, prim].map(box).filter((r) => inView(r));
    const gap = parseFloat(ui.motion("s-3")) || 12;
    const hit = (a, b, dy = 0) => a.top - dy < b.bottom && a.bottom - dy > b.top && a.left < b.right && a.right > b.left;
    /* P1-4, a phone (under 700 wide): a toast never covers a control on the page, whatever it confirms. Every visible
       button in the view (Watch and View count on Today's live card) is a rect the toast's spot must clear, so where the
       foot would sit on one the toast takes the spot under the page head instead */
    const sw = (shell.getBoundingClientRect ? shell.getBoundingClientRect().width : 0) || window.innerWidth || 0;
    const guards = sw && sw < 700 && view ? [...view.querySelectorAll(".sg-btn, [data-primary]")]
      .filter((b) => !el.contains(b) && !b.closest("[hidden], [aria-hidden=true]")).map(box).filter((r) => r && r.width && r.height && inView(r)) : [];
    const clear = (spot, dy) => rects.every((r) => !hit(r, spot, dy)) && guards.every((r) => !hit(r, spot, dy));
    /* the page's scroller (never a snapping deck, where a scroll is a different card) and the bottom of its head */
    const sc0 = near || prim || view;
    const sc = sc0 && sc0.closest ? sc0.closest("[data-scroll-root], .sg-col") : null;
    if (sc && S.st == null) { S.sc = sc; S.st = sc.scrollTop; }
    const snap = sc ? getComputedStyle(sc).scrollSnapType : "";
    const heads = [...shell.querySelectorAll(".sg-phead, .sg-top")].map(box).filter(Boolean).map((r) => r.bottom);
    const topEdge = Math.max(0, sc ? sc.getBoundingClientRect().top : 0, ...heads);
    let dy = 0;
    if (sc && (!snap || snap === "none")) {
      const needBottom = Math.max(...rects.map((r) => r.bottom)), needTop = Math.min(...rects.map((r) => r.top));
      const room = Math.max(0, sc.scrollHeight - sc.clientHeight - sc.scrollTop);
      dy = Math.min(needBottom - (t.top - gap), needTop - (topEdge + gap), room);
      dy = Math.max(0, dy);
    }
    const reduce = !ui.motion("dur-2");
    const go = () => { if (dy > 0) { S.scrolled = sc; sc.scrollBy({ top: dy, behavior: reduce ? "auto" : "smooth" }); } };
    /* the spot under the page head */
    const top = { top: topEdge + gap, bottom: topEdge + gap + t.height, left: t.left, right: t.right };
    /* desktop: a spot clear of what the toast confirms can still sit on a row's words (onboarding-today@1440: the column
       foot fell on the Since row's title). Words under a spot are text whose own boxes meet it, sampled across the spot;
       when the foot has words and the spot under the page head has none, the toast rests under the head, page unmoved */
    const words = (spot) => {
      if (typeof document.elementsFromPoint !== "function" || typeof document.createRange !== "function") return false;
      const rg = document.createRange(), seen = new Set();
      for (const fy of [0.2, 0.5, 0.8]) for (const fx of [0.04, 0.27, 0.5, 0.73, 0.96]) {
        const x = spot.left + (spot.right - spot.left) * fx, y = spot.top + (spot.bottom - spot.top) * fy;
        for (const h of document.elementsFromPoint(x, y)) {
          if (seen.has(h) || host.contains(h)) continue;
          seen.add(h);
          for (const n of h.childNodes) {
            if (n.nodeType !== 3 || !n.data.trim()) continue;
            rg.selectNodeContents(n);
            if ([...rg.getClientRects()].some((q) => q.width > 0 && q.top < spot.bottom && q.bottom > spot.top && q.left < spot.right && q.right > spot.left)) return true;
          }
        }
      }
      return false;
    };
    const desk = !!(SG.shell && SG.shell.isDesk && SG.shell.isDesk(el));
    /* rule 63: the toast rests wholly on one surface and on no words. Every box in the shell that paints (a background, an
       image, a drawing, a seat) and every run of words is read once. A spot rests on one surface when every painted box it
       meets holds the whole spot: never across a card's foot (bill-start-count@1440, the Roll calls card; @1100, the Next card), a photo's edge (onboarding-today@1440, the
       hero's top) or a row of seats. d: the scroll the page is about to make; boxes inside the scroller then stand d higher. */
    const edgeR = Math.max(0, ...heads);
    const ink = (() => {
      const items = [], texts = [], stick = [];
      const root = shell === document ? document.body : shell;
      if (!root || typeof root.querySelectorAll !== "function") return null;
      const lo = -60, hi = vh + 480;
      const moves = (e) => !!(sc && sc.contains(e) && !stick.some((k) => k.contains(e)));
      for (const e of root.querySelectorAll("*")) {
        if (host.contains(e)) continue;
        const r = e.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0) || r.bottom <= lo || r.top >= hi) continue;
        const cs = getComputedStyle(e);
        if (cs.position === "sticky" || cs.position === "fixed") stick.push(e);
        if (cs.visibility === "hidden") continue;
        const tag = String(e.tagName).toLowerCase();
        const paints = tag === "img" || tag === "video" || tag === "canvas" || tag === "svg" || cs.backgroundImage !== "none" ||
          !/^(transparent|rgba\([^)]*,\s*0\))$/.test(cs.backgroundColor);
        if (paints) items.push({ e, r, mv: moves(e) });
      }
      if (typeof document.createTreeWalker === "function" && typeof document.createRange === "function") {
        const w = document.createTreeWalker(root, 4), rg = document.createRange();
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          if (!n.data.trim() || host.contains(n) || !n.parentElement) continue;
          rg.selectNodeContents(n);
          const mv = moves(n.parentElement);
          for (const q of rg.getClientRects()) if (q.width > 1 && q.height > 1 && q.bottom > lo && q.top < hi) texts.push({ e: n.parentElement, r: q, mv });
        }
      }
      /* only what paints: a closed details keeps its rows' boxes (Bill's "All 30 sponsors" list), an entering block its own */
      const seenC = new Map();
      const seen = (p) => {
        if (seenC.has(p)) return seenC.get(p);
        const dt = p.closest("details:not([open])"), sm = dt && dt.querySelector(":scope > summary");
        const v = !(dt && !(sm && sm.contains(p))) && (typeof p.checkVisibility !== "function" || p.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
        seenC.set(p, v);
        return v;
      };
      const at = (x, d) => (x.mv && d ? { top: x.r.top - d, bottom: x.r.bottom - d, left: x.r.left, right: x.r.right } : x.r);
      const meets = (a, s) => a.top < s.bottom && a.bottom > s.top && a.left < s.right && a.right > s.left;
      const holds = (a, s) => a.top <= s.top + 0.5 && a.bottom >= s.bottom - 0.5 && a.left <= s.left + 0.5 && a.right >= s.right - 0.5;
      const met = (s, d) => items.filter((x) => meets(at(x, d), s) && seen(x.e));
      return {
        /* every painted box the spot meets holds the whole spot: no card foot, seat, photo edge or icon inside it */
        one: (s, d = 0) => met(s, d).every((x) => holds(at(x, d), s)),
        words: (s, d = 0) => texts.some((x) => meets(at(x, d), s) && seen(x.e)),
        /* the top of the first box or words that move with the page, at or below y, across the spot's width */
        next: (y, s) => Math.min(Infinity, ...[...items, ...texts].filter((x) => x.mv && x.r.top >= y - 0.5 && x.r.left < s.right && x.r.right > s.left && seen(x.e)).map((x) => x.r.top)),
        /* the scroll that carries every box and word crossing the spot (and moving with the page) clear above it */
        lift: (s, d = 0) => {
          let need = 0;
          for (const x of met(s, d)) { const a = at(x, d); if (x.mv && !holds(a, s)) need = Math.max(need, a.bottom - s.top + gap); }
          for (const x of texts) { const a = at(x, d); if (x.mv && meets(a, s) && seen(x.e)) need = Math.max(need, a.bottom - s.top + gap); }
          return need;
        },
      };
    })();
    /* round 6 (rule 63): the toast keeps at least --s-2 (8 px) from any glyph on every side, and from a card's top or foot edge
       above and below it (bill-start-count@1100 between two cards; people-note@1440 and @1100 under a line of words) */
    const M8 = parseFloat(ui.motion("s-2")) || 8;
    const padS = (s, x, y) => ({ ...s, top: s.top - y, bottom: s.bottom + y, left: s.left - x, right: s.right + x });
    const fits = (s, d = 0) => s.top >= edgeR + gap - 1 && s.bottom <= vh - 1 && clear(s, d) && (!ink || (ink.one(padS(s, 0, M8), d) && !ink.words(padS(s, M8, M8), d)));
    /* the same line lifted up the column, first spot that rests (never more than about half a screen from the foot) */
    const slide = (s, d = 0) => {
      if (!ink) return null;
      const h = s.bottom - s.top, lim = Math.max(edgeR + gap, s.top - vh * 0.45);
      for (let y = s.top - 4; y >= lim; y -= 4) { const q = { ...s, top: y, bottom: y + h }; if (fits(q, d)) return q; }
      return null;
    };
    const lift = (px) => { host.style.bottom = `${(parseFloat(getComputedStyle(host).bottom) || 0) + px}px`; };
    /* desktop, rule 50: when the column foot and the spot under the head both sit on words (people-note@1440: the foot on
       "10 measures in the 2026 fiscal session"; bill-start-count@1100: the head spot on the first sponsor's name), the toast
       keeps the foot line and moves beside what it confirms, over empty space: the foot of the rail when the rail stands
       as its own column, else the side of the reading column the confirmed block leaves free, aligned to the block that
       stands there. The host's own left and right carry it (cleared above on every pass); never a spot with words. */
    /* text under a spot read from the text's own boxes, as it will stand once the page has scrolled by d (a spot below the
       fold has nothing for elementsFromPoint to find) */
    const wordsIn = (spot, d = 0) => {
      if (!d) return words(spot);
      const root = sc || view;
      if (!root || typeof document.createTreeWalker !== "function") return true;
      const w = document.createTreeWalker(root, 4), rg = document.createRange(), y0 = spot.top + d, y1 = spot.bottom + d;
      /* only words that paint: a closed details keeps its rows' boxes (Bill's "All 30 sponsors" list lies under the Next card) */
      const shown = (p) => {
        if (!p) return false;
        const dt = p.closest("details:not([open])"), sm = dt && dt.querySelector(":scope > summary");
        if (dt && !(sm && sm.contains(p))) return false;
        return typeof p.checkVisibility !== "function" || p.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      };
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (!n.data.trim() || host.contains(n)) continue;
        rg.selectNodeContents(n);
        if ([...rg.getClientRects()].some((q) => q.width > 0 && q.top < y1 && q.bottom > y0 && q.left < spot.right && q.right > spot.left) && shown(n.parentElement)) return true;
      }
      return false;
    };
    /* d: the scroll the page is about to make (the confirmed block then stands d higher) */
    const side = (d = 0) => {
      const op = host.offsetParent;
      if (!desk || !op) return null;
      const hs = getComputedStyle(host), hb = host.getBoundingClientRect(), ob = op.getBoundingClientRect();
      const padL = parseFloat(hs.paddingLeft) || 0, padR = parseFloat(hs.paddingRight) || 0;
      const L0 = hb.left + padL, R0 = hb.right - padR, MIN = 280;
      const band = { top: t.top, bottom: t.bottom };
      const spots = [];
      const rail = d ? null : [...shell.querySelectorAll(".sg-rail:not([hidden])")].find((x) => { const r = box(x); return r && r.left >= R0 - 1; });
      if (rail) {
        const rs = getComputedStyle(rail), r = rail.getBoundingClientRect();
        spots.push({ ...band, left: r.left + (parseFloat(rs.paddingLeft) || 0), right: r.right - (parseFloat(rs.paddingRight) || 0) });
      }
      const n0 = box(near), n = n0 && { top: n0.top - d, bottom: n0.bottom - d, left: n0.left, right: n0.right };
      if (n && n.top >= topEdge && n.bottom <= vh && n.top < band.bottom + gap && n.bottom > band.top - gap) {
        const free = [{ left: n.right + gap, right: R0 }, { left: L0, right: n.left - gap }].filter((s) => s.right - s.left >= MIN);
        for (const s of free.sort((a, b) => (b.right - b.left) - (a.right - a.left))) {
          /* the block standing in that free side at the foot line (Bill's Next card beside the House count) sets the edges */
          const y = (band.top + band.bottom) / 2 + d;
          const blk = [...(sc || shell).querySelectorAll(".sg-panel, .sg-card")].map(box)
            .filter((r) => r && r.top <= y && r.bottom >= y && r.left >= s.left - 1 && r.right <= s.right + 1 && r.right - r.left >= MIN)
            .sort((a, b) => (b.right - b.left) - (a.right - a.left))[0];
          spots.push(blk ? { ...band, left: blk.left, right: blk.right } : { ...band, ...s });
        }
      }
      for (const s of spots) {
        if (s.right - s.left < MIN || !clear(s, d) || wordsIn(padS(s, M8, M8), d)) continue;
        host.style.left = `${s.left - padL - ob.left - op.clientLeft}px`;
        host.style.right = `${ob.left + op.clientLeft + op.clientWidth - s.right - padR}px`;
        /* the toast may wrap in a narrower spot: test where it now rests, and step back when that sits on anything */
        const b = box(el);
        const now = b ? { top: b.top - ty, bottom: b.bottom - ty, left: b.left, right: b.right } : null;
        if (now && now.bottom <= vh && clear(now, d) && !wordsIn(padS(now, M8, M8), d) && (!ink || ink.one(padS(now, 0, M8), d))) {
          if (d > 0 && sc) { S.scrolled = sc; sc.scrollBy({ top: d, behavior: reduce ? "auto" : "smooth" }); }
          return "side";
        }
        /* the foot line crosses a card's foot there (bill-start-count@1100: the Next card): the toast rises inside it */
        const up = now && !d ? slide(now) : null;
        if (up) { lift(now.top - up.top); return "side"; }
        host.style.left = host.style.right = host.style.bottom = "";
      }
      return null;
    };
    /* rule 63, one place per kind at every width: the column foot when it rests there; else the same line lifted up the
       column to the first spot that rests (onboarding-today: the hero's foot beside Watch, at 1440 as at 1100); else, on
       desktop, beside what it confirms; else under the page head; else the page scrolls the edge the foot crosses past it */
    /* a room this toast opened under the confirmed block on its first pass (below): it rests there again */
    const R = el.__sgRoom;
    if (R && R.near.isConnected && box(R.near)) { lift(t.top - (box(R.near).bottom + gap)); return "room"; }
    if (fits(t)) {
      /* rule 63 (r6pre, bill-start-count@1440): on desktop, when the column foot rests but what the toast confirms stands
         in another column (the House count in the rail), the toast rests beside it: on the first line of its own column,
         from the block's top down and within its height, that rests (one surface, no words) */
      const nb = box(near);
      if (desk && nb && nb.top >= edgeR && nb.bottom <= vh && (nb.right <= t.left || nb.left >= t.right) && (t.top < nb.top || t.bottom > nb.bottom)) {
        for (let y = Math.max(nb.top, edgeR + gap); y + t.height <= nb.bottom; y += 4) {
          const q = { ...t, top: y, bottom: y + t.height };
          if (q.top < t.top && fits(q)) { lift(t.top - q.top); return "bottom"; }
        }
      }
      return "bottom";
    }
    /* rule 63 (OWN-O80), one place per kind at every desktop width: when the foot does not rest and what the toast confirms
       stands in view, the toast rests on the line just above it, on its own surface and on no words (onboarding-today: over
       the hero's "You follow HB1001", under the photo, at 1440 as at 1100); it only rises, never drops below the foot */
    if (desk) {
      const nb = box(near);
      if (nb && nb.top >= edgeR && nb.bottom <= vh) {
        const q = { ...t, top: nb.top - gap - t.height, bottom: nb.top - gap };
        if (q.top < t.top && fits(q)) { lift(t.top - q.top); return "bottom"; }
      }
    }
    const up = slide(t);
    if (up) { lift(t.top - up.top); return "bottom"; }
    if (desk && side(0)) return "side";
    if (fits(top)) { host.classList.add("is-top"); return "top"; }
    if (ink && sc && (!snap || snap === "none")) {
      const room = Math.max(0, sc.scrollHeight - sc.clientHeight - sc.scrollTop);
      let d = 0;
      for (let k = 0; k < 4; k++) { const n = ink.lift(t, d); if (n <= 0) break; d += n; }
      const nb = box(near), keeps = !nb || !sc.contains(near) || nb.top - d >= edgeR;
      if (d > 0 && d <= room && keeps && fits(t, d)) { S.scrolled = sc; sc.scrollBy({ top: d, behavior: reduce ? "auto" : "smooth" }); return "bottom"; }
    }
    /* rule 63 (r6pre, people-note@390): on a phone, when no line in view rests (the Team notes run under the whole screen),
       the confirmed block makes room for the toast: the space under it opens over --dur-2 to the toast's height and a gap
       on each side, and the toast rests there, on the block's own surface, just under what it confirms; ui.toast closes
       the space again as the toast leaves */
    if (!desk && ink && near && sc && sc.contains(near) && typeof near.animate === "function") {
      const nb = box(near);
      const q = nb && { ...t, top: nb.bottom + gap, bottom: nb.bottom + gap + t.height };
      /* when the room would open below the foot (bill-start-count@390: the House count ends under the toast), the page
         first scrolls it up into view, as far as the page can scroll and while the block's top stays under the head */
      const free = !snap || snap === "none" ? Math.max(0, sc.scrollHeight - sc.clientHeight - sc.scrollTop) : 0;
      const d = q ? Math.max(0, Math.ceil(q.bottom - t.bottom)) : 0;
      if (q && nb.top - d >= edgeR && d <= free && ink.one({ ...q, top: nb.bottom + 0.5, bottom: nb.bottom + 1.5 })) {
        const g0 = Math.min(ink.next(nb.bottom, q), q.bottom + gap) - nb.bottom;
        const mb = parseFloat(getComputedStyle(near).marginBottom) || 0, to = mb + Math.max(0, t.height + 2 * gap - g0);
        const dur = ui.motion("dur-2") || 1, ease = ui.motion("ease-out") || "linear";
        const a = near.animate([{ marginBottom: `${mb}px` }, { marginBottom: `${to}px` }], { duration: dur, easing: ease, fill: "forwards" });
        el.__sgRoom = {
          near,
          close() {
            if (!near.isConnected) { a.cancel(); return; }
            const b = near.animate([{ marginBottom: getComputedStyle(near).marginBottom }, { marginBottom: `${mb}px` }], { duration: dur, easing: ease, fill: "forwards" });
            b.finished.then(() => { a.cancel(); b.cancel(); }, () => {});
          },
        };
        if (d > 0) { S.scrolled = sc; sc.scrollBy({ top: d, behavior: reduce ? "auto" : "smooth" }); }
        lift(t.top - (q.top - d));
        return "room";
      }
    }
    if (!rects.length && !guards.length) return "bottom";
    if (clear(t, 0)) {
      if (desk && clear(top, 0) && words(t) && !words(top)) { host.classList.add("is-top"); return "top"; }
      if (desk && words(t) && side(0)) return "side";
      return "bottom";
    }
    if (dy > 0 && clear(t, dy)) { go(); return "bottom"; }
    /* under the head, the confirmed block still comes into view: the page scrolls within the room it has left so the block
       ends above the fold (where the toast would have sat), never under the toast at the top (bill-start-count@1100: the
       House count ran 160 px past the fold with 209 px of room left) */
    const topD = () => {
      const nb = box(near);
      let d = 0;
      if (nb && sc && (!snap || snap === "none")) {
        const room = Math.max(0, sc.scrollHeight - sc.clientHeight - sc.scrollTop);
        d = Math.max(0, Math.min(room, nb.bottom - (t.bottom - gap), nb.top - (top.bottom + gap)));
        if (d > 0 && !clear(top, d)) d = 0;
      }
      return d;
    };
    const toTop = () => {
      const d = topD();
      host.classList.add("is-top");
      if (d > 0) { S.scrolled = sc; sc.scrollBy({ top: d, behavior: reduce ? "auto" : "smooth" }); }
      return "top";
    };
    /* desktop: the spot under the head is judged where the page will stand after that scroll (bill-start-count@1100: the
       House count scrolls up 197 px and the head spot then lies on the first sponsor's name), and a clear side spot wins */
    if (clear(top, 0)) { const d = desk ? topD() : 0; return desk && wordsIn(top, d) && side(d) ? "side" : toTop(); }
    /* neither spot clears both: what the toast confirms comes first */
    const nr = box(near);
    if (nr && inView(nr) && !hit(nr, top, 0) && !(dy > 0 && !hit(nr, t, dy))) return toTop();
    go();
    return "bottom";
  };
  ui.toastPlace = (el, o = {}) => {
    const S = {};
    const first = toastPlace1(el, o, S);
    /* rule 63: the toast enters once, from the edge it rests on (bill-start-count@1100 entered from above for two frames,
       then moved to the foot): it stays unseen until the second pass below has its place, then rises from the foot or
       drops from under the head */
    const raf = typeof requestAnimationFrame === "function";
    if (raf && el.style) el.style.visibility = "hidden";
    const enter = () => {
      el.style.visibility = "";
      if (!el.isConnected || !el.parentElement) return;
      const dy = el.parentElement.classList.contains("is-top") ? -1 : 1;
      if (typeof el.getAnimations === "function") el.getAnimations().forEach((a) => { try { a.cancel(); } catch (e) {} });
      ui.anim(el, [{ opacity: 0, transform: `translateY(${14 * dy}px) scale(.98)` }, { opacity: 1, transform: "none" }], { dur: "dur-3" });
    };
    /* the action often redraws what it confirms a beat after the toast (Bill's "Start a count" panel becomes the taller
       House count, under the toast at 390, and the page grows at 1100): place again once the redraw has landed, two
       frames on, while the toast is still entering; a scroll already under way is left alone */
    const again = () => { try { if (el.isConnected) toastPlace1(el, { ...o, at: S.at }, {}); } finally { enter(); } };
    const later = () => {
      /* the page may still be scrolling what it confirms into view (people-note@360: the note scrolls in as the toast is
         placed): that scroll is under way too, and the toast is placed again once it ends */
      if (!S.scrolled && S.sc && Math.abs(S.sc.scrollTop - S.st) > 1) S.scrolled = S.sc;
      if (!S.scrolled) return again();
      /* the first pass is scrolling: look again once that scroll has ended (scrollend, or 600 ms at most) */
      let done = false;
      const fin = () => { if (!done) { done = true; again(); } };
      S.scrolled.addEventListener("scrollend", fin, { once: true });
      setTimeout(fin, 600);
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => requestAnimationFrame(later));
    return first;
  };
  /* o.text names the arrival ("Sen. Love on HB1001"), with o.src behind it; otherwise "2 new above" */
  ui.landed = (n = 1, o = {}) => (o.text && +n === 1
    ? `<button class="sg-landed" type="button" data-act="landed">${ui.icon("arrow-up")}<span${tagOf(o.src)}>${esc(o.text)}</span></button>`
    : `<button class="sg-landed" type="button" data-act="landed" data-ui>${ui.icon("arrow-up")}<span>${+n} new above</span></button>`);
  /* o.compact (W101A): one hairline strip, the icon, the words and the action on a line, for an empty part of a page
     that has rows elsewhere (an earlier-today band, a quiet 30-day window) */
  ui.empty = (o = {}) => {
    const t = o.title ? `<p class="sg-empty-t">${esc(o.title)}</p>` : "";
    const b = o.body ? `<p class="sg-empty-b">${esc(o.body)}</p>` : "";
    const acts = [].concat(o.action || [], o.actions || []).map((a) => ui.button(a.label, { kind: o.compact ? "quiet" : "secondary", size: "s", href: a.href, icon: a.icon, attrs: a.attrs })).join("");
    const icon = `<span class="sg-empty-i">${ui.icon(o.icon || "check")}</span>`;
    return o.compact
      ? `<div class="sg-empty sg-empty--inline" data-ui>${icon}<div class="sg-empty-x">${t}${b}</div>${acts}</div>`
      : `<div class="sg-empty" data-ui>${icon}${t}${b}${acts}</div>`;
  };
  /* SG.ui.switch(o): one on/off switch (W101A), a button with role="switch". o.label (visible words; o.aria for a switch
     with none), o.on, o.name (data-switch), o.disabled, o.attrs. A click flips aria-checked and raises "sg:switch"
     ({ detail: { name, on } }) on the button; o.manual leaves the flip to the caller. */
  ui.switch = (o = {}) => {
    const label = o.label ? `<span class="sg-switch-l" data-ui>${esc(o.label)}</span>` : "";
    return `<button type="button" class="sg-switch${o.label ? "" : " sg-switch--bare"}" role="switch" aria-checked="${o.on ? "true" : "false"}"` +
      `${o.aria && !o.label ? ` aria-label="${esc(o.aria)}"` : ""}${o.name ? ` data-switch="${esc(o.name)}"` : ""}${o.manual ? " data-switch-manual" : ""}` +
      `${o.disabled ? " disabled" : ""}${o.attrs ? " " + o.attrs : ""} data-ui><span class="sg-switch-t" aria-hidden="true"></span>${label}</button>`;
  };
  if (typeof document !== "undefined" && !ui._switchBound) {
    ui._switchBound = true;
    document.addEventListener("click", (e) => {
      const sw = e.target.closest && e.target.closest('.sg-switch[role="switch"]:not([data-switch-manual])');
      if (!sw || sw.disabled) return;
      const on = sw.getAttribute("aria-checked") !== "true";
      sw.setAttribute("aria-checked", String(on));
      sw.dispatchEvent(new CustomEvent("sg:switch", { bubbles: true, detail: { name: sw.dataset.switch || "", on } }));
    });
  }
  /* SG.ui.select(options, value, o): one native select in the shared wrapper (W101A): 32 high and 13px on the desk, 16px
     where the pointer is coarse (so iOS never zooms). options: [{ value, label }] or strings. o.label names it (a visible
     word is the caller's; this is the accessible name), o.name (name and data-select), o.ghost (no edge until hover or
     focus, for dense tables), o.attrs on the select, o.cls on the wrapper. */
  ui.select = (options = [], value, o = {}) =>
    `<span class="sg-select${o.ghost ? " sg-select--ghost" : ""}${o.cls ? " " + esc(o.cls) : ""}">` +
    `<select${o.name ? ` name="${esc(o.name)}" data-select="${esc(o.name)}"` : ""}${o.label ? ` aria-label="${esc(o.label)}"` : ""}${o.disabled ? " disabled" : ""}${o.attrs ? " " + o.attrs : ""} data-ui>` +
    options.map((x) => {
      const v = typeof x === "object" ? x.value : x, l = typeof x === "object" ? x.label : x;
      return `<option value="${esc(v)}"${String(v) === String(value) ? " selected" : ""}>${esc(l)}</option>`;
    }).join("") + `</select>${ui.icon("chev")}</span>`;
  /* SG.ui.sessionSelect(counts, value, o): the one Session picker on Bills, Amendments and Hearings (W106A), on the shared
     select. counts: { "2025R": 1124, ... }, what each session holds in the view the page's other controls pick. All
     sessions first, then every session with something in it, newest first (SG.sessions.order), each "2025 regular (1,124)".
     The picked session stays on the menu at 0. o.all: the All sessions count (left off when null), o.attrs on the
     select, o.cls on the wrapper. The page keeps the pick in its address as ?session=<code>. */
  ui.sessionSelect = (counts = {}, value = "all", o = {}) => {
    const S = SG.sessions, n = (x) => Number(x || 0).toLocaleString("en-US");
    const codes = S.order(Object.keys(counts).filter((c) => counts[c] > 0 || c === value));
    const opts = [{ value: "all", label: o.all == null ? "All sessions" : `All sessions (${n(o.all)})` }]
      .concat(codes.map((c) => ({ value: c, label: `${S.label(c)} (${n(counts[c])})` })));
    return ui.select(opts, codes.includes(value) ? value : "all", { label: "Session", cls: `sg-select--session${o.cls ? " " + o.cls : ""}`, attrs: `data-session-select${o.attrs ? " " + o.attrs : ""}` });
  };
  /* ---------- spec: one Today item as the input for card, hero and row ----------
     Takes a since() item, a next() item or a local meeting. Moment posters can be title slides
     (the Senate shows a bill card on screen), so a poster becomes the photo only with {photo: true}. */
  const CH = { S: "Senate", H: "House", J: "Joint" };
  const followed = (ref) => { const l = ref ? db(() => SG.db.followLevel(ref), null) : null; return l === "All" || l === "Major"; };
  const fLong = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "long" });
  const dayWord = (at) => {
    const t = SG.time.ms(at), now = SG.clock.now();
    const d = Math.round((SG.time.ms(`${SG.time.ymd(t)}T12:00:00-05:00`) - SG.time.ms(`${SG.time.ymd(now)}T12:00:00-05:00`)) / 864e5);
    return d === 0 ? "today" : d === 1 ? "tomorrow" : d > 1 && d < 7 ? fLong.format(new Date(t)) : `on ${SG.time.date(t).replace(/^\w+, /, "")}`;
  };
  ui.spec = (x, o = {}) => {
    if (!x) return null;
    const follow = (ref) => (ref ? [ref, "demo:follows"] : null);
    const base = { ref: x.ref, src: x.src, at: x.at, href: x.route, title: { text: x.title, src: x.src } };
    if (x.ref && /^sq-meeting:/.test(x.ref)) {
      const when = x.starts_at || `${x.date}T12:00:00-05:00`;
      /* a count of items and "Open agenda" only for a posted agenda (FC-1, FC-33): items from a journal written after the meeting are not posted */
      const full = x.items_from === undefined || x.agenda_url === undefined ? db(() => SG.db.local.meeting(x.ref.slice(11)) || SG.db.resolve(x.ref), null) : null;
      const from = x.items_from !== undefined ? x.items_from : full ? full.items_from : null;
      const url = x.agenda_url !== undefined ? x.agenda_url : full ? full.agenda_url : null;
      const agenda = from === "agenda" && !!url;
      const items = agenda && x.counts && x.counts.items;
      const bodyRef = x.body_id ? `sq-body:${x.body_id}` : null;
      return { ref: x.ref, src: x.src, at: x.starts_at, href: x.route, tone: "walnut",
        kicker: { text: "Local", tick: "walnut", src: x.src },
        title: { text: `${x.body} meets ${dayWord(when)}`, src: [x.src, bodyRef] },
        dek: { text: ui.nbTime(`${SG.time.date(when)}${/^\d{1,2}:\d{2}/.test(x.time_text || "") ? ", " : " · "}${x.time_text || "Time not posted"}${items ? ` · ${items} items posted` : ""}`), src: x.src },
        reason: followed(bodyRef) ? { text: x.body ? `You follow ${x.body}` : "You follow this", src: follow(bodyRef) } : null,
        tile: { kind: "date", at: when, tone: "walnut", src: x.src },
        action: agenda ? { label: "Open agenda", icon: "list", href: x.route } : { label: "Open the meeting", icon: "calendar", href: x.route } };
    }
    if ("basis" in x) {
      const aw = (x.awaiting || []).find((a) => followed(a.ref));
      return { ...base, tone: "ink",
        kicker: { text: "Next", tick: "photo", at: x.at, src: x.src },
        title: { text: x.at ? ui.nbTime(`${x.title} at ${x.time_text}`) : x.title, src: x.src },
        dek: aw ? { text: aw.text, src: aw.src } : x.at ? null : { text: x.time_text, src: x.src },
        reason: aw ? { text: `You follow ${aw.bill}`, src: follow(aw.ref) } : null,
        tile: x.at ? { kind: "time", at: x.at, tone: "ink", src: x.src } : { kind: "icon", icon: "calendar", tone: "ink", src: x.src },
        action: { label: "Open calendar", icon: "calendar", href: "#/calendar" } };
    }
    switch (x.kind) {
      case "vote": {
        const t = x.tally || {};
        const v = o.lamps === false ? null : db(() => SG.db.vote(x.ref), null);
        /* rule 48: a vote card draws the one roll-call object (SG.ui.rollCall), the form Today's HB1001 card uses: on a phone
           the lamps under the head, on a desktop the tallies inside the arc. Big numerals only when there is no roll call. */
        const rc = v && v.members && v.members.length ? db(() => ui.rollCall(v, { field: true }), "") : "";
        return { ...base, tone: "slate",
          kicker: { text: `${CH[x.chamber] || ""} vote`.trim(), tick: "slate", at: x.at, src: x.src },
          reason: { text: x.reason, src: follow(x.bill) },
          big: rc ? null : [{ n: t.yes, unit: "yes" }, { n: t.no, unit: "no" }],
          lamps: rc || null,
          tile: { kind: "vote", yes: t.yes, no: t.no, seats: v && v.members ? v.members.map((m) => m.pos) : null, tone: "slate", src: x.src },
          action: { label: "Open bill", icon: "doc", href: x.route } };
      }
      case "committee":
        return { ...base, tone: "slate",
          kicker: { text: "Committee", tick: "slate", at: x.at, src: x.src },
          reason: { text: x.reason, src: follow(x.committee && x.committee.id) },
          dek: x.outcome ? { text: x.outcome, src: x.src } : null,
          tile: { kind: "date", at: x.at, tone: "paper", src: x.src },
          action: { label: "Open bill", icon: "doc", href: x.route } };
      case "moment": {
        const m = db(() => SG.db.moment(x.ref), null) || x.moment || {};
        const h = m.hearing_id ? db(() => SG.db.hearing(m.hearing_id), null) : null;
        const photo = o.photo && m.poster
          ? { file: m.poster, alt: `${m.hearing_title || "Hearing"} video, ${SG.time.date(m.at)}, ${SG.time.clock(m.at)}`, src: m.poster_src, pos: o.pos || "50% 30%", crop: o.crop || 0 }
          : null;
        const on = /\son\s(.+)$/.exec(x.title || "");
        const title = m.speaker && m.speaker.display_name && on ? { text: `${m.speaker.display_name} on ${on[1]}`, src: [x.src, m.speaker_src] } : base.title;
        return { ...base, title, tone: photo ? "photo" : "spruce", photo,
          kicker: { text: (h && h.short) || m.hearing_title || "Moment", tick: "spruce", at: m.at || x.at, src: m.src },
          reason: { text: x.reason, src: follow(x.bill) },
          quote: m.speaker ? m : null,
          /* the moment still (a frame of the hearing video at that moment) once data marks it usable (poster_dark false);
             5 of 70 posters are the black Senate vote board, so the portrait stands in until then */
          tile: m.poster && m.poster_dark === false
            ? { kind: "photo", photo: { file: m.poster, alt: `${m.hearing_title || "Hearing"} video, ${SG.time.clock(m.at)}`, src: m.poster_src, pos: "50% 30%" }, tone: "photo", src: m.poster_src }
            : { kind: "face", person: m.speaker, tone: "spruce", src: m.speaker_src },
          action: { label: "Play moment", icon: "play", href: x.route } };
      }
      case "hearing": {
        /* rule 49: a meeting that has ended says its end once, in the head ("Joint Budget met until 8:37 AM", SG.say met room form);
           the kicker then drops its clock so "Hearing 8:37 AM" over "Joint Budget" never reads as a start time */
        const met = x.met_room ? db(() => SG.say.of("met", x.ref, { room: true }), null) : null;
        const said = met && met.text ? { text: met.text, src: met.src, say: met.key, sayForm: met.form } : null;
        return { ...base, tone: "ink", title: said || base.title,
          kicker: { text: "Hearing", tick: "photo", at: said ? undefined : x.at, src: x.src },
          reason: { text: x.reason, src: follow(x.committee && x.committee.id) },
          quote: x.moment && x.moment.id ? db(() => SG.db.moment(x.moment.id), null) : null,
          tile: roomTile(x.hearing || (x.ref && db(() => SG.db.hearing(x.ref), null)), x),
          action: { label: "Open hearing", icon: "record", href: x.route } };
      }
      default:
        return { ...base, tone: "ink", kicker: { text: x.kind ? String(x.kind).replace(/^./, (c) => c.toUpperCase()) : "Update", at: x.at, src: x.src },
          reason: x.reason ? { text: x.reason, src: x.src } : null, tile: { kind: "date", at: x.at, tone: "paper", src: x.src } };
    }
  };

  /* ---------- thread: one followed bill's recent life, in order (Today; classes in today.css) ----------
     th = SG.db.thread(ref). The last three steps that have happened, then Now (the head, brass, with the
     live dot while the bill is on a floor), then Next when one is posted, then the day bars. */
  ui.todayThread = (th, o = {}) => {
    if (!th) return "";
    const b = db(() => SG.db.bill(th.ref), null);
    const isoOf = (t) => new Date(SG.time.ms(t)).toISOString();
    const steps = (th.steps || []).filter((s) => s.at && SG.clock.isPast(s.at)).slice(-3);
    const head = th.head && th.head.text ? th.head : null;
    const live = head && /\bnow$/i.test(head.text);
    const li = steps.map((s) => `<li class="td-th-step"${srcAttr(s.src)}><time class="td-th-day" datetime="${esc(isoOf(s.at))}">${esc(ui.nbTime(s.day || SG.time.clock(s.at)))}</time><span class="td-th-what">${esc(s.label)}</span></li>`).join("") +
      (head ? `<li class="td-th-step is-now"${srcAttr(head.src)}><span class="td-th-day" data-ui>${live ? ui.dot() : ""}Now</span><span class="td-th-what">${esc(live ? head.text.replace(/\s+now$/i, "") : head.text)}</span></li>` : "") +
      (th.next && th.next.text ? `<li class="td-th-step is-next"${srcAttr(th.next.src)}><span class="td-th-day" data-ui>Next</span><span class="td-th-what">${esc(th.next.text)}</span></li>` : "");
    return `<article class="td-th${o.paper ? " td-th--paper" : ""}" data-item data-ref="${esc(th.ref)}"${th.route ? ` data-href="${esc(th.route)}" tabindex="0"` : ""}${srcAttr(th.src)}>` +
      `<header class="td-th-h"><h3 class="td-th-n"${srcAttr(th.ref)}>${esc(th.bill)}</h3>${b && b.title_plain ? `<span class="td-th-t"${srcAttr(b.src || th.ref)}>${esc(b.title_plain)}</span>` : ""}` +
      `${ui.moreBtn(th.ref, { size: "s", follow: o.follow })}</header>` +
      `<ol class="td-th-steps">${li}</ol>` +
      (th.days && th.days.length ? `<div class="td-th-bars">${ui.bars(th.days, { labels: true, src: th.src })}</div>` : "") + `</article>`;
  };

  /* ---------- SG.kit: the registry the master component sheet (app/components.html) renders ----------
     entry = {id, group, name, helper, variants, demo(host, ctx), frame, panes}
     demo returns an HTML string or fills host. ctx = {theme, frame, play}.
     frame "phone" wants a box about 390 x 720; "desktop" wants about 1100 wide; panes "one" means
     the specimen looks the same in light and dark (colour fields), so one pane is enough. */
  const kit = (SG.kit = SG.kit || { entries: [] });
  kit.entries = kit.entries || [];
  kit.groups = kit.groups || ["Foundations", "Atoms", "Blocks", "Motion", "Shell", "Screens"];
  if (typeof kit.add !== "function") {
    kit.add = (e) => { const i = kit.entries.findIndex((x) => x.id === e.id); if (i >= 0) kit.entries[i] = e; else kit.entries.push(e); return e; };
  }
  kit.missing = () => Object.keys(SG.ui).filter((k) => typeof SG.ui[k] === "function").filter((k) => {
    const re = new RegExp(`\\b${k}\\b`);
    return !kit.entries.some((e) => re.test(JSON.stringify({ id: e.id, name: e.name, helper: e.helper, variants: e.variants })));
  });

  const KD = {};
  const kd = () => {
    if (KD.ready) return KD;
    KD.ready = true;
    const d = (fn) => db(fn, null);
    KD.since = d(() => SG.db.since()) || [];
    KD.find = (kind, f) => KD.since.find((x) => x.kind === kind && (!f || f(x))) || null;
    KD.live = d(() => SG.db.live());
    KD.next = d(() => SG.db.next({ hours: 2 })) || [];
    KD.countS = d(() => SG.db.count("HB1001", "S"));
    KD.countH = d(() => SG.db.count("SB1", "H"));
    KD.voteSI = KD.find("vote", (x) => x.chamber === "S");
    KD.voteHI = KD.find("vote", (x) => x.chamber === "H");
    KD.voteS = KD.voteSI && d(() => SG.db.vote(KD.voteSI.ref));
    KD.voteH = KD.voteHI && d(() => SG.db.vote(KD.voteHI.ref));
    KD.voteHB = d(() => { const x = SG.db.votes({ bill: "HB1001", chamber: "S", pastOnly: false }).pop(); return x ? SG.db.vote(x.id || x.ref, { pastOnly: false }) : null; });
    KD.comI = KD.find("committee", (x) => /HB1001$/.test(x.bill || ""));
    KD.tuckerI = KD.find("moment", (x) => /SB1$/.test(x.bill || ""));
    KD.eavesI = KD.find("moment", (x) => /HB1001$/.test(x.bill || ""));
    KD.hearI = KD.find("hearing");
    KD.tucker = KD.tuckerI && d(() => SG.db.moment(KD.tuckerI.ref));
    KD.eaves = KD.eavesI && d(() => SG.db.moment(KD.eavesI.ref));
    KD.pope = d(() => SG.db.local.body("pope-county-quorum-court"));
    KD.city = d(() => SG.db.local.body("russellville-city-council"));
    KD.hb = d(() => SG.db.thread("bill:2026S1:HB1001"));
    KD.sb = d(() => SG.db.thread("bill:2026S1:SB1"));
    KD.bill = d(() => SG.db.bill("HB1001"));
    KD.sponsor = KD.bill && KD.bill.lead_sponsor ? d(() => SG.db.person(KD.bill.lead_sponsor.slug)) : null;
    return KD;
  };

  /* layout for specimens: inline styles that only read tokens */
  const flex = (inner, extra = "") => `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:var(--s-4);${extra}">${inner}</div>`;
  const stack = (inner, extra = "") => `<div style="display:grid;gap:var(--s-4);${extra}">${inner}</div>`;
  const note = (t) => `<span style="font-size:var(--t-12);font-weight:600;color:var(--ink3)" data-ui>${esc(t)}</span>`;
  const fieldBox = (tone, inner, extra = "") => `<div class="sg-field sg-field--${tone}" style="border-radius:var(--r-card);padding:var(--s-5);${extra}">${inner}</div>`;
  const kv = (k, v) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:var(--s-4);padding:var(--s-2h) 0;border-top:var(--line) solid var(--rule)">${note(k)}<span>${v}</span></div>`;
  const phone = (html, ctx) => {
    const own = !(ctx && ctx.frame === "phone");
    const box = own ? "width:min(100%,var(--kit-phone));height:var(--frame-phone);border-radius:var(--r-hero);box-shadow:var(--shadow-lift)" : "width:100%;height:100%;min-height:var(--frame-phone)";
    return `<div style="position:relative;${box};overflow:hidden;contain:paint;background:var(--field-photo)"><div style="position:absolute;inset:0">${html}</div></div>`;
  };
  const slot = (html) => `<div class="sg-deck-slot" style="--deck-h:100%">${html}</div>`;
  const desk = (html, ctx) => (ctx && ctx.frame === "desktop" ? html : `<div style="width:100%;max-width:var(--page-max)">${html}</div>`);
  /* the kit's team marks: the expected vote of every third seat, as a team would have marked them (UI only) */
  const rcKitMarks = (v) => { const ex = rcExpected(v, kd().countS); const m = {}; (v.members || []).forEach((x, i) => { if (i % 3 === 0 && ex) { const e = ex(x, i); if ((e === "yes" || e === "no") && (x.slug || x.legislator_id)) m[x.slug || x.legislator_id] = e; } }); return m; };
  const narrow = (html, w = "var(--rail-w)") => `<div style="width:min(100%,${w})">${html}</div>`;
  const none = (what) => ui.empty({ icon: "x", title: `${what} is not in the data`, body: "This specimen needs the bundle." });

  /* the deck cards the sheet shows, built from the data */
  const kitCard = {
    live(o = {}) {
      const k = kd(), L = k.live, b = L && L.bill_live;
      if (!b) return null;
      const st = L.still, bill = L.bill || k.bill || {}, sp = k.sponsor;
      return {
        tone: "photo",
        photo: st ? { file: st.file, alt: st.alt, src: st.src, crop: "var(--crop-senate)", pos: o.pos || "53% 0%", caption: true, still: st, captionSrc: st.src } : null,
        kicker: { text: (L.hearing && L.hearing.short) || `${b.chamber_name} floor`, live: true, at: b.since, atSrc: b.src, src: L.hearing && L.hearing.src },
        reason: { text: L.reason, src: [b.bill_ref, "demo:follows"] },
        title: { text: `${b.bill} is up in the ${b.chamber_name}`, src: b.src },
        dek: o.sponsor && sp ? { text: `${bill.title_plain}, sponsored by ${sp.display_name}`, src: [bill.src, bill.lead_sponsor.src] } : { text: bill.title_plain, src: bill.src },
        count: o.count === false ? null : k.countS,
        action: { label: "Watch live", kind: "spruce", live: true, href: L.hearing && L.hearing.route },
        actions: [{ label: "Watch live", kind: "spruce", live: true, href: L.hearing && L.hearing.route }, k.countS ? { label: "View count", icon: "count", href: k.countS.route } : null].filter(Boolean),
        ref: b.bill_ref,
        src: L.src,
      };
    },
    eaves() { const k = kd(); const s = ui.spec(k.eavesI, { photo: true, pos: "50% 26%" }); if (s) s.actions = [s.action]; return s; },
    tucker() { return ui.spec(kd().tuckerI); },
    vote() { return ui.spec(kd().voteSI); },
    committee() { return ui.spec(kd().comI); },
    local() { const p = kd().pope; return p && p.next ? ui.spec(p.next) : null; },
    next() { return ui.spec(kd().next[0]); },
  };
  const cardEntry = (id, name, make, variants) => ({
    id: `card-${id}`, group: "Blocks", name, helper: "SG.ui.card", variants, frame: "phone", panes: "one",
    demo: (host, ctx) => { const it = make(); return phone(it ? slot(ui.card(it)) : none(name), ctx); },
  });
  const endSpec = () => { const n = kd().next[0]; return { next: n ? { text: `${n.title} ${n.time_text}`, src: n.src } : null, action: { label: "Open calendar", icon: "calendar", href: "#/calendar" } }; };

  const sw = (v) => `<figure style="margin:0;display:grid;gap:var(--s-1h)"><div style="height:var(--s-7);border-radius:var(--r-row);background:var(${v});box-shadow:var(--edge-object)"></div><figcaption style="font-family:var(--mono);font-size:var(--t-legal);color:var(--ink2)" data-ui>${esc(v)}</figcaption></figure>`;
  const fieldSw = (t) => `<figure style="margin:0;display:grid;gap:var(--s-1h)"><div class="sg-field sg-field--${t}" style="height:var(--s-8);border-radius:var(--r-row)"></div><figcaption style="font-family:var(--mono);font-size:var(--t-legal);color:var(--ink2)" data-ui>${esc(t)}</figcaption></figure>`;
  const grid = (inner, min = "104px") => `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(${min},1fr));gap:var(--s-3)">${inner}</div>`;
  const typeRow = (role, sample) => `<div style="display:grid;grid-template-columns:minmax(0,calc(2 * var(--s-7))) minmax(0,1fr);gap:var(--s-4);align-items:baseline;padding:var(--s-3) 0;border-top:var(--line) solid var(--rule)">${note(role)}<div style="min-width:0">${sample}</div></div>`;

  [
    /* Foundations */
    { id: "colour", group: "Foundations", name: "Colour", helper: "tokens.css", variants: ["paper", "ink", "accents", "fields"],
      demo: () => stack(note("Paper and ink") + grid(["--ground", "--side", "--raised", "--pressed", "--ink", "--ink2", "--ink3", "--rule-strong"].map(sw).join("")) +
        note("Accents") + grid(["--brass", "--brass-text", "--teal", "--clay", "--ochre", "--yea", "--nay", "--slate"].map(sw).join("")) +
        note("Fields") + grid(["ink", "slate", "spruce", "walnut", "brass", "photo"].map(fieldSw).join(""), "120px")) },
    { id: "type", group: "Foundations", name: "Type", helper: "Geist everywhere: display (--display-font, 600, -0.03em), body, labels, badges and time (tabular figures)", variants: ["display: Geist 600", "title", "body", "numerals: Geist", "time: Geist, tabular", "legal"],
      demo: () => {
        const k = kd(), b = k.live && k.live.bill_live, c = k.countS || {}, bill = k.bill, sp = k.sponsor, vh = k.voteHI;
        const body = bill && sp && vh ? `${bill.title_plain}, sponsored by ${sp.display_name}. Passed the House ${vh.tally.yes} to ${vh.tally.no} on Tuesday.` : "";
        return stack(
          typeRow("Display · Geist", b ? `<p class="display" style="font-size:var(--t-52);line-height:1"${tagOf(b.src)}>${esc(`${b.bill} is up in the ${b.chamber_name}`)}</p>` : "") +
          typeRow("Title", k.voteSI ? `<p style="font-size:var(--t-22);font-weight:600;line-height:1.2"${tagOf(k.voteSI.src)}>${esc(k.voteSI.title)}</p>` : "") +
          typeRow("Body", body ? `<p style="font-size:var(--t-15);line-height:1.45;max-width:52ch"${tagOf(bill.src, bill.lead_sponsor && bill.lead_sponsor.src, vh.src)}>${esc(body)}</p>` : "") +
          typeRow("Numerals · Geist", k.voteSI && k.voteHI ? `<p class="num" style="font-size:var(--t-30);font-family:var(--display-font);font-weight:var(--display-weight);letter-spacing:var(--display-track)"${tagOf(k.voteSI.src, k.voteHI.src)}>${esc(`${k.voteSI.tally.yes} to ${k.voteSI.tally.no} · ${k.voteHI.tally.yes} to ${k.voteHI.tally.no}`)}</p>` : "") +
          typeRow("Time", `<span class="mono" style="font-size:var(--t-13)" data-src="derived:clock-calibration">${esc(SG.time.clock(SG.clock.now()))}</span>`) +
          typeRow("Legal", c.threshold ? `<span data-legal${tagOf(c.threshold.src)}>${esc(`Votes needed: ${c.threshold.rule}`)}</span>` : ""), "gap:0");
      } },
    { id: "icons", group: "Foundations", name: "Icons", helper: "SG.ui.icon", variants: ["SG.ui.iconNames()", "24 grid", "stroke 1.8"],
      demo: () => grid(ui.iconNames().map((n) => `<div style="display:grid;justify-items:center;gap:var(--s-1h);padding:var(--s-3) 0;border-radius:var(--r-row);background:var(--raised);box-shadow:var(--shadow-object)">${ui.icon(n)}<span style="font-family:var(--mono);font-size:var(--t-legal);color:var(--ink3)" data-ui>${esc(n)}</span></div>`).join(""), "84px") },
    { id: "mark", group: "Foundations", name: "House mark", helper: "SG.ui.mark", variants: ["on paper", "on a field", "with the name"],
      demo: () => flex(ui.mark(30) + ui.mark(64) + ui.mark(112) +
        fieldBox("slate", ui.mark(64), "padding:var(--s-4);display:inline-grid") +
        `<span style="display:inline-flex;align-items:center;gap:var(--s-2h)">${ui.mark(36)}<b style="font-size:var(--t-22);font-weight:650;letter-spacing:-0.01em" data-ui>StateGov</b></span>`, "gap:var(--s-5)") },
    { id: "provenance", group: "Foundations", name: "Provenance ids", helper: "SG.ui.ids", variants: ["drops ids that are not in __PROV__", "Generated and Demo marks"],
      demo: () => {
        const r = ui.ids("bill:2026S1:HB1001", "nope:not-in-prov", { src: ["demo:follows"] });
        return stack(`<code style="font-family:var(--mono);font-size:var(--t-13);color:var(--ink2);overflow-wrap:anywhere" data-ui>SG.ui.ids("bill:2026S1:HB1001", "nope:not-in-prov", {src: ["demo:follows"]})</code>` +
          `<code style="font-family:var(--mono);font-size:var(--t-13);overflow-wrap:anywhere" data-ui>${esc(JSON.stringify(r))}</code>` + flex(ui.flag("generated") + ui.flag("demo")));
      } },

    /* Atoms */
    { id: "time", group: "Atoms", name: "Time", helper: "SG.ui.time · SG.ui.nbTime(text) · SG.ui.keep(text) · SG.ui.keepLast(text) · SG.ui.accountDate(iso): an account item's day, Today or Yesterday only in Present", variants: ["this week", "today", "clock", "date", "brass", "not posted: words, no ring", "nbTime: a no-break space before AM or PM in every time", "keep: a short last word stays with the word before it (headlines, statuses)", "keepLast: in a name of three words or more the last word stays with the word before it"],
      demo: () => {
        const k = kd(), b = k.live && k.live.bill_live, n = k.next[0], pm = k.pope && k.pope.next, cm = k.city && k.city.next;
        return narrow(stack(
          (k.tucker ? kv("This week", ui.time(k.tucker.at, { src: k.tucker.src })) : "") +
          (b ? kv("Today, live", ui.time(b.since, { src: b.src, brass: true })) : "") +
          (n && n.at ? kv("Clock", ui.time(n.at, { fmt: "clock", src: n.src })) : "") +
          (pm ? kv("Date", ui.time(pm.starts_at, { fmt: "date", src: pm.src })) : "") +
          (cm ? kv("Not posted", ui.time(cm.starts_at, { text: cm.time_text, src: cm.src })) : "") +
          kv("Not posted, unknown", ui.time(null, { unknown: true })) +
          kv("Keep", `<span data-ui style="font-weight:600">${esc(ui.keep("You are caught up for now"))}</span>`) +
          kv("Keep last", `<span data-ui style="font-weight:600">${esc(ui.keepLast("Needs Action Report"))}</span>`), "gap:0"), "420px");
      } },
    { id: "kind", group: "Atoms", name: "Kind line", helper: "SG.ui.kind · SG.ui.kindOf(text, tick)", variants: ["live dot", "SG.ui.dot", "live text (.sg-live-t): the live colour, never brass", "one kind map: vote, count and Committee slate; moments and clips spruce; Local walnut", "a roll call reads \"Senate vote\"", "brass never marks a kind"],
      demo: () => {
        const L = kd().live, hs = L && L.hearing && L.hearing.src;
        const set = ui.kind("Senate floor", { live: true, src: hs }) + ui.kind("Senate roll call", { tick: "brass" }) + ui.kind("Committee") + ui.kind("Team count") + ui.kind("Local") + ui.kind("Moment");
        /* live text (.sg-live-t): the live colour with the dot, never brass (OWN-O8) */
        const st = db(() => SG.say.of("status", "bill:2026S1:HB1001"), null);
        const liveT = st && st.form === "live" ? `<p class="sg-live-t" style="margin:0;display:flex;align-items:center;gap:var(--s-1h);font-size:var(--t-15);font-weight:var(--w-semi)"${srcAttr(st.src)}>${ui.dot()}${esc(ui.nbTime(st.text))}</p>` : "";
        return stack(flex(set) + liveT + fieldBox("slate", stack(flex(set) + liveT)));
      } },
    { id: "reason", group: "Atoms", name: "Reason", helper: "SG.ui.reason", variants: ["brass bar", "on a field", "four words or fewer"],
      demo: () => {
        const k = kd();
        const set = ui.reason("You follow HB1001", { src: ["bill:2026S1:HB1001", "demo:follows"] }) +
          (k.comI ? ui.reason(k.comI.reason, { src: [k.comI.committee.id, "demo:follows"] }) : "") +
          (k.pope ? ui.reason("You follow this", { src: [k.pope.src, "demo:follows"], brass: true }) : "");
        return stack(flex(set, "gap:var(--s-5)") + fieldBox("spruce", flex(set, "gap:var(--s-5)")));
      } },
    { id: "portrait", group: "Atoms", name: "Portraits", helper: "SG.ui.portrait", variants: ["s 32", "m 48", "l 72", "xl 112", "radius 10", "square: true, a 1:1 crop"],
      demo: () => {
        const k = kd(), t = k.tucker && k.tucker.speaker;
        if (!t) return none("The portrait");
        const sizes = [["s", "s 32"], ["m", "m 48"], ["l", "l 72"], ["xl", "xl 112"]];
        const more = [k.eaves && k.eaves.speaker, k.hearI && k.hearI.moment && k.hearI.moment.speaker].filter(Boolean);
        return flex(sizes.map(([s, l]) => `<div style="display:grid;justify-items:start;gap:var(--s-1h)">${ui.portrait(t, { size: s })}${note(l)}</div>`).join("") +
          more.map((p) => ui.portrait(p, { size: "l" })).join("") +
          `<div style="display:grid;justify-items:start;gap:var(--s-1h)">${ui.portrait(t, { size: "l", square: true })}${note("square")}</div>`, "align-items:end;gap:var(--s-5)");
      } },
    { id: "still", group: "Atoms", name: "Still, lower third cut", helper: "SG.ui.still · SG.ui.stillCaption(still, cap)", variants: ["crop: room | senate | none | a share | var(--token)", "pos", "cap: true for the still's own caption, \"<who or what> · <time>\", one dark glass chip at every width", "a string cap names who or what; the still's time is added", "fill", "--still-ar"],
      demo: () => {
        const st = kd().live && kd().live.still;
        if (!st) return none("The still");
        const fig = (html, l, w) => `<div style="display:grid;gap:var(--s-1h);width:min(100%,${w})">${html}${note(l)}</div>`;
        return flex(fig(ui.still(st, { crop: "senate", pos: "53% 0%", cap: true, alt: st.alt }), "crop: senate, with cap", "360px") +
          fig(ui.still(st, { crop: "none", pos: "53% 0%", alt: st.alt }), "crop: none keeps the lower third", "240px"), "align-items:end;gap:var(--s-5)");
      } },
    { id: "chip", group: "Atoms", name: "Chips", helper: "SG.ui.chip", variants: ["default", "on", "brass", "slate", "radius 8"],
      demo: () => {
        const k = kd();
        const set = ui.chip("HB1001", { src: "bill:2026S1:HB1001", icon: "doc" }) + (k.comI ? ui.chip(k.comI.committee.short, { src: k.comI.committee.src, icon: "hearings" }) : "") +
          ui.chip("Saved", { on: true, icon: "save-on" }) + (k.pope ? ui.chip("Pope County", { brass: true, src: k.pope.src, icon: "rooms" }) : "") + ui.chip("Senate", { slate: true });
        return stack(flex(set, "gap:var(--s-2)") + fieldBox("walnut", flex(set, "gap:var(--s-2)")));
      } },
    { id: "button", group: "Atoms", name: "Buttons", helper: "SG.ui.button", variants: ["fill: the one filled button on a page (its one primary action)", "primary", "live: the Watch control, the teal live fill with a cream dot (kind \"live\", or spruce with live: true)", "clip: the dark spruce clip fill (Make clip, Clip this moment, Share a clip)", "spruce (legacy name; every spruce button is a Watch or Play control and draws as live, dot only with live: true)", "secondary", "quiet", "s", "lg", "icon only", "SG.ui.moreBtn"],
      demo: () => {
        const paper = ui.button("Watch live", { kind: "spruce", live: true }) + ui.button("Open bill", { icon: "doc" }) + ui.button("Week", { kind: "quiet" }) +
          ui.button("Share", { icon: "share", iconOnly: true }) + ui.moreBtn("bill:2026S1:HB1001") + ui.button("Follow", { size: "s", icon: "bell" }) + ui.button("View count", { kind: "primary", size: "s" }) + ui.button("Follow these 5", { kind: "fill" });
        const field = ui.button("Watch live", { kind: "live", live: true, size: "lg" }) + ui.moreBtn("bill:2026S1:HB1001", { kind: "secondary", size: "lg" }) + ui.button("Open bill", { size: "lg", icon: "doc" });
        /* rule 42: a clip fill never sits beside a live fill, so the clip buttons get their own row */
        const clips = ui.button("Make clip", { kind: "clip", icon: "clip" }) + ui.button("Open bill", { icon: "doc" }) + note("clip: the dark spruce, never beside the live fill");
        return stack(flex(paper, "gap:var(--s-3)") + flex(clips, "gap:var(--s-3)") + fieldBox("photo", flex(field, "gap:var(--s-2)")) + fieldBox("brass", flex(field, "gap:var(--s-2)")));
      } },
    { id: "back", group: "Atoms", name: "Back on the page", helper: "SG.ui.back", variants: ["fallback route", "label", "hidden on the phone while the header shows Back"],
      demo: () => flex(ui.back("#/today") + ui.back("#/week", { label: "Week" }), "gap:var(--s-5)") },
    { id: "kbd", group: "Atoms", name: "Key hints", helper: "SG.ui.kbd", variants: ["⌘K", "/", "j and k", "Esc"],
      demo: () => flex([["⌘K", "Search"], ["/", "Search"], ["J", "Next item"], ["K", "Previous item"], ["Esc", "Close"]].map(([k, l]) => `<span style="display:inline-flex;align-items:center;gap:var(--s-2)">${ui.kbd(k)}${note(l)}</span>`).join(""), "gap:var(--s-5)") },
    { id: "flag", group: "Atoms", name: "Marks", helper: "SG.ui.flag(kind, {inline}) · SG.ui.genMark() · SG.ui.machineLabel({lead, through, at, src, field})", variants: ["generated: neutral ink with a dashed edge, apart from brass", "genMark: the quiet inline Generated mark at the end of a generated text or in its Sources line", "demo", "machineLabel: the end mark \"Uncorrected transcript\" in the Generated mark's type and colour, no edge, at the end of a quote's meta (ui.quote adds it) or a Sources line", "machineLabel({through}): the panel-foot form, \"Uncorrected transcript through 9:11:57 AM\", once per running transcript"],
      demo: () => {
        const k = kd(), th = k.hb;
        const gen = th ? `<p style="margin:0;max-width:44ch;font-size:var(--t-15)"${srcAttr(th.src || th.ref)}>A short summary written from the bill text.${ui.genMark()}</p>` : "";
        const lv = k.eaves, seg = lv ? ui.ids(lv.caption_src)[0] : null;
        const meta = `<p style="margin:0;font-size:var(--t-13);color:var(--ink2)"${srcAttr(lv && lv.src)}>${lv ? esc(ui.nbTime(SG.time.clock(lv.at))) : ""} ${ui.machineLabel({ lead: true })}</p>`;
        const foot = `<p style="margin:0;font-size:var(--t-13)">${ui.machineLabel({ through: lv ? fSecs.format(new Date(SG.time.ms(lv.ends_at || lv.at))) : "", src: seg ? [seg, lv.src] : null })}</p>`;
        return stack(flex(ui.flag("generated") + ui.flag("demo")) + gen + meta + foot +
          fieldBox("slate", stack(flex(ui.flag("generated") + ui.flag("demo")) + `<p style="margin:0;font-size:var(--t-13)">${ui.machineLabel({ field: true })}</p>`)));
      } },
    { id: "badge", group: "Atoms", name: "Lit badge", helper: "SG.ui.badge(icon, {tone, size})", variants: ["spruce: a finished clip state (Clip ready); yea green is for votes only", "brass", "size s: 24"],
      demo: () => stack(flex(ui.badge("check") + ui.badge("check", { tone: "brass" }) + ui.badge("check", { size: "s" })) + fieldBox("slate", flex(ui.badge("check") + ui.badge("check", { tone: "brass" })))) },
    { id: "initials", group: "Atoms", name: "Teammate initials", helper: "SG.ui.initials(m, {size}) · SG.ui.teamHue(m)", variants: ["one hue per teammate: umber, clay, plum, stone (no product colour)", "sizes: default, md, lg"],
      demo: () => {
        const t = db(() => SG.db.team, null);
        const ms = t ? [...new Map([t.me, ...(t.teammates || [])].filter(Boolean).map((m) => [m.id, m])).values()] : [];
        if (!ms.length) return none("The team");
        return stack(flex(ms.map((m) => ui.initials(m)).join("")) + flex(ms.map((m) => ui.initials(m, { size: "md" })).join("")) + flex(ms.map((m) => ui.initials(m, { size: "lg" })).join("")));
      } },
    { id: "bars", group: "Atoms", name: "Day bars", helper: "SG.ui.bars", variants: ["16 x 5", "lit", "today", "labels"],
      demo: () => {
        const k = kd();
        const line = (lbl, ref, th) => (th ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:var(--s-4);width:min(100%,260px)">${ui.chip(lbl, { src: ref })}${ui.bars(th.days, { labels: true })}</div>` : "");
        const set = line("HB1001", "bill:2026S1:HB1001", k.hb) + line("SB1", "bill:2026S1:SB1", k.sb);
        return flex(stack(set) + fieldBox("slate", stack(set)), "align-items:start;gap:var(--s-6)");
      } },
    { id: "unknown", group: "Atoms", name: "Unknown", helper: "SG.ui.unknown", variants: ["never shown as zero"],
      demo: () => {
        const k = kd(), cm = k.city && k.city.next, c = k.countH;
        return flex((cm ? ui.unknown(cm.time_text, { src: cm.src }) : "") + (c && c.totals.unknown ? ui.unknown(`${c.totals.unknown} ${unmarkedWord()}`, { src: c.src }) : ""), "gap:var(--s-5)");
      } },
    { id: "seg", group: "Atoms", name: "All, Major, Off", helper: "SG.ui.seg", variants: ["compact: each option as wide as its label", "wide: equal options across the row", "fill: the full row on a phone, sized to its labels from 1024", "attrs on an option or o.attrs ride on each button (a lane keeps its own data-act)"],
      demo: () => stack(ui.seg(["All", "Major", "Off"], "Major", { aria: "Follow level" }) + narrow(ui.seg(["All", "Major", "Off"], "All", { aria: "Follow level", wide: true }), "var(--rail-w)") +
        ui.seg(["New and seen", "New", "Seen", "Done", "All"], "New and seen", { aria: "Show", fill: true })) },
    { id: "landed", group: "Atoms", name: "New above", helper: "SG.ui.landed", variants: ["one new", "several new", "one new with its own words: SG.ui.landed(1, {text, src})"],
      demo: () => narrow(stack(ui.landed(1) + ui.landed(3) + ui.landed(1, { text: "Senate vote on HB1001", src: "bill:2026S1:HB1001" })), "420px") },

    /* Blocks */
    { id: "lamps-count", group: "Blocks", name: "Lamps, expected", helper: "SG.ui.lamps", variants: ["arc", "expected", "threshold mark", "on paper", "on a field"],
      demo: () => {
        const c = kd().countS;
        if (!c) return none("The count");
        return flex(narrow(ui.lamps(c, { layout: "arc", mode: "expected" }), "300px") + fieldBox("slate", narrow(ui.lamps(c, { layout: "arc", mode: "expected" }), "300px"), "width:min(100%,348px)"), "align-items:end;gap:var(--s-5)");
      } },
    { id: "lamps-vote", group: "Blocks", name: "Lamps, roll call", helper: "SG.ui.lamps", variants: ["layout arc: drawn by SG.ui.hemicycle (one geometry)", "result", "lit", "not voting dash"],
      demo: () => {
        const k = kd(), out = [];
        if (k.voteS && k.countS) out.push(narrow(ui.lamps(k.voteS.members, { layout: "arc", mode: "result", needed: k.countS.threshold.needed, src: [k.voteS.src, k.countS.threshold.src] }), "300px"));
        if (k.voteH && k.countH) out.push(fieldBox("slate", narrow(ui.lamps(k.voteH.members, { layout: "arc", mode: "result", needed: k.countH.threshold.needed, src: [k.voteH.src, k.countH.threshold.src] }), "300px"), "width:min(100%,348px)"));
        return out.length ? flex(out.join(""), "align-items:end;gap:var(--s-5)") : none("The roll call");
      } },
    { id: "lamps-strip", group: "Blocks", name: "Lamps, strip", helper: "SG.ui.lamps", variants: ["strip", "unknown", "vacant", "100 seats"],
      demo: () => {
        const k = kd(), c = k.countH;
        if (!c) return none("The count");
        return stack(narrow(ui.lamps(c, { layout: "strip", mode: "expected" }), "520px") + narrow(ui.lamps(c, { layout: "arc", mode: "expected" }), "var(--rail-w)") +
          (k.countS ? fieldBox("slate", ui.lamps(k.countS, { layout: "strip", mode: "expected" }), "max-width:420px") : ""));
      } },
    { id: "lamps-marks", group: "Blocks", name: "Lamps, marks", helper: "SG.ui.lamps", variants: ["mark one seat: {mark: slug} adds .sg-lamp--mark", "lamp state: {pos, state: \"firm\" | \"maybe\" | \"moved\"} adds .sg-lamp--firm, .sg-lamp--maybe, .sg-lamp--moved", "order: false keeps the given order", "keys: true writes data-lamp", "step: a lamp's place in the call"],
      demo: () => {
        const v = kd().voteS;
        const seat = v && v.members.length ? narrow(ui.lamps(v.members, { layout: "arc", mode: "result", mark: v.members[0].slug, src: v.src }), "300px") : "";
        const key = [["yes", "firm", "Firm"], ["unknown", "maybe", "Maybe"], ["no", "moved", "Moved"]]
          .map(([pos, state, l]) => `<div style="display:grid;justify-items:center;gap:var(--s-1h);width:var(--s-8);--lamp-w:var(--lamp-w-lg)">${ui.lamps([{ pos, state }], { layout: "strip", mode: "expected", order: false, lit: false, animate: false, label: l })}${note(l)}</div>`).join("");
        return flex(seat + flex(key, "gap:var(--s-4)"), "align-items:end;gap:var(--s-6)");
      } },
    { id: "quote", group: "Blocks", name: "Quote", helper: "SG.ui.quote · SG.ui.prose(text)", variants: ["paper", "on a field", "large", "small, on a phone card beside a count strip", "time exact or absent: a clock uncertain by a minute or more is left off", "SG.ui.prose(text): escaped words whose decimal points open (.sg-dec), so 3.7 never reads 37 at 13 px; the quote prints through it"],
      demo: () => {
        const k = kd();
        return stack((k.eaves ? narrow(ui.quote(k.eaves, { paper: true }), "560px") : "") + (k.tucker ? fieldBox("spruce", ui.quote(k.tucker), "max-width:560px") : "") +
          (k.tucker ? fieldBox("slate", ui.quote(k.tucker, { size: "s" }), "max-width:390px") : "") +
          (k.eaves ? fieldBox("photo", ui.quote(k.eaves, { size: "l" }), "max-width:var(--col-max)") : ""));
      } },
    { id: "roll-call", group: "Blocks", name: "Roll call", helper: "SG.ui.rollCall(vote, {count, field, layout, state}) · SG.ui.rollCallPlay(el) · SG.ui.rollCallReplay(el) · SG.ui.rollCallHead(h, text, {src}) · SG.ui.barsHeld()",
      variants: ["before: grey sockets, ghost rings for the expected vote and one line (\"Expected 29 yes, 6 no · 18 needed\", in SG.say(\"expected\") words)", "marks: the team's marks as full matte discs in the same seats (maybe: half lit); each confirms or flips as the roll reaches it", "after: lit lamps, tallies, excused seats as matte discs, the moved seats as matte brass discs, one line naming them", "seats sit by the expected vote, so each lights in place", "tallies read 0 and 0 from the trigger and count with the lamps", "the threshold as an ink tick (on-field ink on a photo)", "on a photo card", "on the rail", "strip (until the lanes move off it)", "lands by itself when the clock crosses vote.at",
        "sg:rollcall events: head at --dur-lamps + --dur-tick, day one tick later, then done", "Play stages the landing in call order"], frame: "phone",
      demo: () => {
        const k = kd(), c = k.countS, v = k.voteHB;
        if (!v || !c) return none("The HB1001 Senate roll call");
        return stack(fieldBox("photo", ui.rollCall(v, { count: c, field: true, state: "before" }), "width:min(100%,var(--kit-phone))") +
          fieldBox("photo", ui.rollCall(v, { count: c, field: true, state: "after" }), "width:min(100%,var(--kit-phone))") +
          narrow(ui.rollCall(v, { count: c, state: "after" }), "var(--rail-w)") +
          narrow(ui.rollCall(v, { count: c, state: "before", marks: rcKitMarks(v) }), "var(--rail-w)") +
          fieldBox("slate", ui.rollCall(v, { count: c, field: true, layout: "strip", state: "after" }), "width:min(100%,var(--kit-phone))"));
      },
      play: (host) => host.querySelectorAll('.sg-rc[data-rc-state="after"]').forEach((el) => ui.rollCallReplay(el)) },
    { id: "hemicycle", group: "Blocks", name: "Hemicycle and seat key", helper: "SG.ui.hemicycle(seats, {needed, field, size, line, center, label, src}) · SG.ui.seatKey(items, {field, label}) · SG.ui.seatLamp(state, {ghost, field, cls})",
      variants: ["one geometry: 35 seats on three rows, 100 on five", "socket: not voted, not asked", "team mark in the seat: yes, no, maybe", "expected: a ghost ring on the same seat", "lamp yes, lamp no", "excused: a brass ring; moved: a brass halo", "the legend's swatches are the seats themselves", "seatLamp: one seat glyph as phrasing content, for a row or a button (a Count row's Maybe)"],
      demo: () => {
        const k = kd(), cS = k.countS, cH = k.countH;
        const nS = cS && cS.threshold ? cS.threshold.needed : null, nH = cH && cH.threshold ? cH.threshold.needed : null;
        const mix = ["mark-yes", "mark-yes", "maybe", { state: "socket", ghost: "yes" }, "socket", "mark-no", { state: "socket", ghost: "no" }];
        const s35 = Array.from({ length: 35 }, (_, i) => mix[i % mix.length]);
        const key = ui.seatKey([{ state: "socket", text: db(() => SG.say.text("position", "none"), "") || "Unmarked" }, { state: "mark-yes", text: "Yes" }, { state: "mark-no", text: "No" }, { state: "maybe", text: "Maybe" },
          { state: "socket", ghost: "yes", text: "Expected yes" }, { state: "yes", text: "Voted yes" }, { state: "no", text: "Voted no" }, { state: "excused", text: "Excused" }, { state: "excused", moved: true, text: "Moved" }]);
        return stack(flex(narrow(ui.hemicycle(s35, { needed: nS, label: "35 seats, marks and expected" }), "300px") +
          fieldBox("photo", narrow(ui.hemicycle(Array(100).fill("socket"), { field: true, needed: nH, label: "100 seats" }), "300px"), "width:min(100%,348px)"), "align-items:end;gap:var(--s-5)") + key +
          `<p class="sg-row-why" data-ui><button class="sg-btn sg-btn--secondary sg-btn--sm" type="button">${ui.seatLamp("maybe")}<span>Maybe</span></button> ${ui.seatLamp("mark-yes")} Yes ${ui.seatLamp("no")} Voted no</p>`);
      } },
    { id: "landing", group: "Motion", name: "Landing clock (rule 36)", helper: "SG.ui.rollCallBeats() · SG.ui.landingHeld(voteId, phase) · SG.ui.afterLanding(voteId, phase, fn) · SG.ui.landingAt(voteId) · SG.ui.barsLand(bars, ymd) · SG.ui.tilePlay(tile, {vote})",
      variants: ["one timeline per vote: 0 land (tallies 0 and 0), 740 turn (the head and kicker start their roll), 900 head (readable; everything else follows), 980 day (Wednesday's bar fills over --dur-lamp, full at 1,100), 1,100 done",
        "rollCallBeats: the beat times from the tokens (all 0 in reduced motion)", "tilePlay: a lamp tile lands on the same clock (seats light over --dur-lamps, numerals roll from 0-0 at turn) and fires the same phases, for a page with no full roll call", "landingHeld: true while that vote's landing has not reached the phase", "afterLanding: runs fn at the phase, at once when nothing is landing; returns cancel",
        "landingAt: ms into that vote's landing", "barsLand: that day's lit bar fills now"],
      demo: () => {
        const v = kd().voteHB, th = kd().hb;
        if (!v || !th) return none("The HB1001 Senate roll call");
        const B = ui.rollCallBeats();
        return stack(note(`Beats: turn ${B.turn} ms, head ${B.head} ms, day ${B.day} ms, done ${B.done} ms`) + note(`landingHeld("${v.id}") is ${ui.landingHeld(v.id) ? "true: the landing is under way" : "false: nothing is landing"}`) + narrow(ui.bars(th.days || []), "200px"));
      },
      play: (host) => { const b = host.querySelector(".sg-bars"); if (b) ui.barsLand(b); } },
    { id: "swap-text", group: "Motion", name: "Head beat swap (rules 37, 64)", helper: "SG.ui.swapText(el, html, {src, say, text, dur, overlap, parts}) · SG.ui.swapLine(el, html) · SG.ui.rollCallHead(h, text, {src}) · SG.ui.leave(el, {dur, delay, remove}) · SG.ui.leaveKeyframes({rise})",
      variants: ["in place: the old words fade on a LEAVE (they hold, then go) while the new words rise on an ENTER, over --dur-tick; the two overlap, so there is no blank frame and no cut", "parts: when the new markup has the same parts, only the changed parts swap (Today's kicker)", "one reserved line box; its height animates over --dur-tick when the line count changes", "a part on a line with other words keeps its old width while its words cross, then closes (or opens) over --dur-tick, so the words after it never land on the leaving ones","leave: an element fades in place over at least --dur-tick, then hides or is removed (Watch live, a caption, a quote)", "reduced motion: instant"],
      demo: () => {
        const v = kd().voteHB;
        if (!v) return none("The HB1001 Senate roll call");
        return stack(`<p class="sg-kit-roll"${srcAttr(ui.ids(v.src, v.id))} style="margin:0;font-size:var(--t-22);font-weight:var(--w-semi)">On the Senate floor since 9:11\u00a0AM</p>` + note("Play rolls the head to the result and back"));
      },
      play: (host) => {
        const p = host.querySelector(".sg-kit-roll");
        if (!p) return;
        const a = "On the Senate floor since 9:11\u00a0AM", b = "Passed Senate 27-6";
        ui.swapText(p, p.textContent === b ? a : b, { text: true });
      } },
    { id: "room-turn", group: "Motion", name: "Room turn (rule 64)", helper: "SG.ui.turnFrame(old, next, {mode, dur, feather}) · SG.ui.primeFrame(url)",
      variants: ["default: an in-place --dur-tick crossfade, no moving edge", "mode wipe: the next frame comes down over the old one behind a 48 px soft edge over --dur-2", "the next frame is decoded before the turn starts (primeFrame at the landing's start), so no black band shows", "reduced motion: instant"],
      demo: () => stack(`<div class="sg-kit-turn" style="position:relative;height:120px;border-radius:var(--r-row);overflow:hidden"><div class="sg-field sg-field--ink" style="position:absolute;inset:0"></div></div>` + note("Play turns the room to the next frame")),
      play: (host) => {
        const box = host.querySelector(".sg-kit-turn"), old = box && box.lastElementChild;
        if (!old) return;
        const next = document.createElement("div");
        next.className = "sg-field " + (old.classList.contains("sg-field--ink") ? "sg-field--slate" : "sg-field--ink");
        next.style.cssText = "position:absolute;inset:0";
        ui.turnFrame(old, next);
      } },
    { id: "count-strip", group: "Blocks", name: "Count strip", helper: "SG.ui.countStrip", variants: ["on a card", "paper", "vote: the roll-call object it waits for (SG.ui.rollCall)"],
      demo: () => {
        const c = kd().countS;
        if (!c) return none("The count");
        return flex(fieldBox("photo", ui.countStrip(c), "width:min(100%,var(--kit-phone))") + narrow(ui.countStrip(c, { paper: true }), "var(--kit-phone)"), "align-items:start;gap:var(--s-5)");
      } },
    { id: "tally", group: "Blocks", name: "Tally strip", helper: "SG.ui.tally", variants: ["label and aside", "on paper", "on a field", "size lg reads --lamp-w-lg"],
      demo: () => {
        const k = kd(), v = k.voteS, c = k.countS;
        const yes = v ? v.members.filter((m) => m.pos === "yes").length : 0, no = v ? v.members.filter((m) => m.pos === "no").length : 0;
        /* labels in the phrasebook's words (rule 35): "Passed Senate 27-6", "Expected 29 yes, 6 no · 18 needed" */
        const say = (kind, x, alt) => { try { return (SG.say && SG.say.text(kind, x)) || alt; } catch (e) { return alt; } };
        const vLabel = v ? say("result", v, `${yes} yes, ${no} no`) : "", cLabel = c ? say("expected", c, `Expected ${c.totals.yes} yes, ${c.totals.no} no`) : "";
        const voted = v ? ui.tally(v.members, { label: vLabel, src: v.src, mode: "result" }) : "";
        const exp = c ? ui.tally(c, { label: cLabel, aside: (c.basis && c.basis.label) || "", src: c.src, mode: "expected" }) : "";
        if (!voted && !exp) return none("The tally");
        return stack(narrow(exp, "420px") + fieldBox("slate", voted + exp, "max-width:420px") + fieldBox("slate", ui.tally(v ? v.members : c, { label: v ? vLabel : cLabel, size: "lg", src: v ? v.src : c.src, mode: v ? "result" : "expected" }), "max-width:560px"));
      } },
    cardEntry("live", "Deck card, live", () => kitCard.live(), ["photo", "live", "count on the card", "scrim"]),
    cardEntry("moment", "Deck card, moment on video", () => kitCard.eaves(), ["photo", "verbatim quote"]),
    cardEntry("quote", "Deck card, quote", () => kitCard.tucker(), ["spruce", "verbatim quote", "portrait"]),
    cardEntry("vote", "Deck card, roll call", () => kitCard.vote(), ["slate", "big numbers", "lamps"]),
    cardEntry("committee", "Deck card, committee", () => kitCard.committee(), ["brass"]),
    cardEntry("local", "Deck card, local", () => kitCard.local(), ["walnut"]),
    cardEntry("next", "Deck card, next up", () => kitCard.next(), ["ink", "upcoming"]),
    { id: "end", group: "Blocks", name: "Caught up", helper: "SG.ui.end", variants: ["end of the deck", "results (rule 68): the week's result tiles under the title, oldest first, each with its bill, result and time; only the day's result is brass, the rest slate", "row: true, at the foot of a list"], frame: "phone", panes: "one",
      demo: (host, ctx) => phone(slot(ui.end({ ...endSpec(), results: db(() => SG.db.votes({}).map((v) => SG.say.of("result", v.vote_id, { bill: true })).filter(Boolean), []) })), ctx) },
    { id: "end-row", group: "Blocks", name: "Caught up, row", helper: "SG.ui.end({row: true})", variants: ["at the foot of a list on paper"],
      demo: () => narrow(ui.end({ ...endSpec(), row: true }), "420px") },
    { id: "deck", group: "Blocks", name: "Deck", helper: "SG.ui.deck", variants: ["vertical snap", "snap stop always", "position ticks", "pips: false drops the ticks", "data-at-end on the last slot clears the header scrim"], frame: "phone", panes: "one",
      demo: (host, ctx) => {
        const cards = [kitCard.live(), kitCard.vote(), kitCard.tucker()].filter(Boolean);
        const end = `<div class="sg-field sg-field--photo" style="height:100%">${ui.end(endSpec())}</div>`;
        return phone(`<div style="height:100%;overflow-y:auto;scroll-snap-type:y mandatory;overscroll-behavior:contain;container-type:size;contain:paint;--deck-h:100cqh">${ui.deck(cards, { end, label: "Today" })}</div>`, ctx);
      } },
    { id: "hero-live", group: "Blocks", name: "Desktop hero, live", helper: "SG.ui.hero", variants: ["photo", "scrim", "two actions"], frame: "desktop", panes: "one",
      demo: (host, ctx) => { const it = kitCard.live({ sponsor: true, count: false, pos: "53% 6%" }); return desk(it ? ui.hero(it) : none("The live hearing"), ctx); } },
    { id: "hero-moment", group: "Blocks", name: "Desktop hero, quote", helper: "SG.ui.hero", variants: ["quote on a scrim"], frame: "desktop", panes: "one",
      demo: (host, ctx) => { const it = kitCard.eaves(); return desk(it ? ui.hero(it) : none("The moment"), ctx); } },
    { id: "tile", group: "Blocks", name: "Tiles", helper: "SG.ui.tile · SG.ui.billTile(bill, {isNew, vote}) · SG.ui.billTally(bill, {vote})", variants: ["billTile under 36 px (a search row): the plain bill tile, paper with the doc mark, never an arc with no number; billTally gives the row its words, chamber first (House 79-17)", "vote: slate with the roll call in miniature (the lamp tile; t.vote takes a vote record)", "vote, 100 seats: the same beads on five rows", "billTile: a bill's standing, its latest roll call by the clock; no roll call yet: its chamber's seats unlit", "billTile isNew: brass", "face", "date: walnut", "time", "room still", "photo", "64 x 80", "ink asks draw walnut: black only for chip-sized things"],
      demo: () => {
        const k = kd(), v = k.voteSI, n = k.next[0], pm = k.pope && k.pope.next, e = k.eaves;
        const hv = db(() => { const x = SG.db.votes({ bill: "HB1001", chamber: "H", pastOnly: false }).pop(); return x ? SG.db.vote(x.id || x.ref, { pastOnly: false }) : null; }, null);
        const t = [
          v && ["vote", ui.tile({ kind: "vote", yes: v.tally.yes, no: v.tally.no, seats: (k.voteS && k.voteS.members || []).map((m) => m.pos), tone: "slate", src: v.src })],
          hv && hv.tally && ["vote, House", ui.tile({ kind: "vote", yes: hv.tally.yes, no: hv.tally.no, seats: (hv.members || []).map((m) => m.pos), tone: "slate", src: hv.src })],
          ["billTile SB1", ui.billTile("SB1")],
          ["billTile HB1001", ui.billTile("HB1001", { isNew: true })],
          ["billTile at 32 px, billTally beside it", `<div style="display:flex;align-items:center;gap:var(--s-3)"><div style="--tile-w:32px;--tile-h:32px;width:32px;height:32px;display:grid">${ui.billTile("HB1001")}</div><span>${ui.billTally("HB1001") || `<span data-ui>No roll call yet</span>`}</span></div>`],
          k.tucker && ["face", ui.tile({ kind: "face", person: k.tucker.speaker, tone: "spruce", src: k.tucker.speaker_src })],
          pm && ["date", ui.tile({ kind: "date", at: pm.starts_at, tone: "walnut", src: pm.src })],
          n && n.at && ["time", ui.tile({ kind: "time", at: n.at, tone: "ink", src: n.src })],
          ["room still", ui.tile(roomTile(db(() => SG.db.hearing("a6788fab-7793-4f22-9c5f-92f5c6328bf5"), null) || (n && n.hearing), n || {}))],
          e && ["photo", ui.tile({ kind: "photo", photo: { file: e.poster, alt: `${e.hearing_title} video`, src: e.poster_src, pos: "50% 26%" }, tone: "photo" })],
        ].filter(Boolean);
        return flex(t.map(([l, h]) => `<div style="display:grid;justify-items:start;gap:var(--s-2)">${h}${note(l)}</div>`).join(""), "align-items:start;gap:var(--s-5)");
      } },
    { id: "feed", group: "Blocks", name: "Desktop feed", helper: "SG.ui.feed", variants: ["SG.ui.row", "SG.ui.spec", "new above", "rows 12 apart, no hairlines", "one row height", "titleFlag: the Generated or Demo mark sits on the title, not the reason", "clamp: 3 stops a long decided title at three lines (full title in its title attribute)"], frame: "desktop",
      demo: (host, ctx) => {
        const rows = kd().since.map((x, i) => { const s = ui.spec(x); if (s && i === 0) s.isNew = true; return s; }).filter(Boolean);
        return desk(narrow(ui.feed(rows, { label: "Since you last checked" }), "760px"), ctx);
      } },
    { id: "panel", group: "Blocks", name: "Panel", helper: "SG.ui.panel", variants: ["title", "link", "body", "flag: a Demo or Generated mark after the title", "flat: inside another card no fill and no shadow (no card in a card); a panel nested in a panel is flat by itself"],
      demo: () => {
        const k = kd();
        const line = (lbl, ref, th) => (th ? `<a href="${esc(SG.db.route(ref))}" style="display:flex;align-items:center;justify-content:space-between;gap:var(--s-3);padding:var(--s-1h) 0;font-weight:600"${srcAttr(ref)}><span>${esc(lbl)}</span>${ui.bars(th.days)}</a>` : "");
        return narrow(ui.panel({ title: "Following", flag: "demo", link: { label: "Edit", href: "#/settings" }, body: line("HB1001", "bill:2026S1:HB1001", k.hb) + line("SB1", "bill:2026S1:SB1", k.sb) }));
      } },
    { id: "page", group: "Blocks", name: "Page frame", helper: "SG.ui.page · .pg .pg--wide .pg-head .pg-kick .pg-title .pg-facts .pg-acts · SG.shell.rail(html) for the right rail",
      variants: ["header: title, key facts, primary actions", "kicker: short labels or counts over the title, never a sentence (.pg-kick-n lead, .pg-kick-i parts)", "title 30 on a phone, 40 from 1024", "one centred column of --col-max", "wide: the full page width, for a table or a week grid", "tabs: contextual tabs over the body (SG.ui.tabs)", "the rail beside the column from 1280, folded under it below", "the body is sections (SG.ui.section) with flat rows (.pg-rows)"], frame: "desktop",
      demo: (host, ctx) => {
        const k = kd();
        const rows = [k.hb, k.sb].filter(Boolean).length ? [["HB1001", "bill:2026S1:HB1001"], ["SB1", "bill:2026S1:SB1"]] : [];
        const list = `<div class="pg-rows">${rows.map(([lbl, ref]) => `<a href="${esc(SG.db.route(ref))}" style="display:flex;justify-content:space-between;gap:var(--s-3);padding:var(--s-3) 0;font-weight:600"${srcAttr(ref)}><span>${esc(lbl)}</span>${ui.icon("chev-r")}</a>`).join("")}</div>`;
        return desk(ui.page({
          title: "Bills", kicker: `<span class="pg-kick-n" data-ui>2 followed</span><span class="pg-kick-i" data-ui>1 in committee</span>`, facts: [`<span data-ui>2 you follow</span>`], actions: ui.button("Weekly report", { kind: "secondary", size: "s", icon: "report" }),
          tabs: { id: "kit-pg", label: "Bills", items: [{ id: "following", label: "Following", href: "#/components", count: 2 }, { id: "all", label: "All", href: "#/components" }] },
          body: ui.section({ title: "Following", link: { label: "Edit", href: "#/settings" }, body: list }),
        }), ctx);
      } },
    { id: "section", group: "Blocks", name: "Page section", helper: "SG.ui.section · .pg-sec .pg-sec-h .pg-sec-link · .pg-rows", variants: ["an h2 in the section style: 22 semibold, 17 in the rail, a sheet or a panel", "a link at the heading's end", "flag: a Demo or Generated mark after the heading", "a list in a section: flat rows between hairlines, no card"],
      demo: () => narrow(ui.section({ title: "Later today", flag: "demo", link: { label: "Week", href: "#/calendar" },
        body: `<div class="pg-rows">${["House floor", "Senate floor"].map((t) => `<div style="padding:var(--s-3) 0;font-weight:600" data-ui>${esc(t)}</div>`).join("")}</div>` }), "var(--col-max)") },
    { id: "list", group: "Blocks", name: "Raised list", helper: ".sg-list · .sg-list-i (a row that is the tap target)",
      variants: ["one raised surface with an edge, no lift", "hairlines between rows", "a row as a link: B's padding, hover and press", "a row that holds its own links or controls stays a plain child", "one child alone is a raised card"],
      demo: () => {
        const k = kd();
        const rows = [["HB1001", "bill:2026S1:HB1001", k.hb], ["SB1", "bill:2026S1:SB1", k.sb]].filter((r) => r[2]);
        return narrow(`<div class="sg-list">${rows.map(([lbl, ref]) => `<a class="sg-list-i" href="${esc(SG.db.route(ref))}" style="display:flex;justify-content:space-between;gap:var(--s-3);font-weight:600"${srcAttr(ref)}><span>${esc(lbl)}</span>${ui.icon("chev-r")}</a>`).join("")}` +
          `<div class="sg-list-i" data-ui>House floor at 1:30</div></div>`, "var(--col-max)");
      } },
    { id: "tabs", group: "Blocks", name: "Contextual tabs", helper: "SG.ui.tabs · .pg-tabs .pg-tab[aria-selected] .pg-tab-n · role tablist, tab and tabpanel",
      variants: ["pills over a hairline, the open tab pressed", "links: every tab is a deep link (?tab=)", "one tab stop; arrow keys, Home and End move and open", "a count after a label", "scrolls sideways when the row is wider than the column"],
      demo: () => narrow(ui.tabs({ id: "kit-tabs", label: "Bill", current: "overview", items: [{ id: "overview", label: "Overview", href: "#/components" }, { id: "text", label: "Text", href: "#/components" },
        { id: "amendments", label: "Amendments", href: "#/components", count: 2 }, { id: "hearings", label: "Hearings and votes", href: "#/components" }, { id: "review", label: "Review", href: "#/components" }] }), "var(--col-max)") },
    { id: "form", group: "Blocks", name: "Form fields", helper: ".sg-form · .sg-form-l · .sg-input · .sg-textarea · [aria-invalid=true] · .sg-form-err", variants: ["label over field", "textarea", "invalid, with one line saying why", "tighter in a dialog"],
      demo: () => narrow(`<form class="sg-form" style="padding:0" aria-label="Form fields">` +
        `<label class="sg-form-l" for="kit-f-name" data-ui>List name</label><input class="sg-input" id="kit-f-name" type="text" autocomplete="off" placeholder="An issue, a coalition or a session">` +
        `<label class="sg-form-l" for="kit-f-mail" data-ui>Email</label><input class="sg-input" id="kit-f-mail" type="email" autocomplete="off" aria-invalid="true" aria-describedby="kit-f-err" value="name@">` +
        `<span class="sg-form-err" id="kit-f-err" data-ui>Add the part after the @</span>` +
        `<label class="sg-form-l" for="kit-f-note" data-ui>Note</label><textarea class="sg-textarea" id="kit-f-note" placeholder="What they should read first"></textarea></form>`, "420px") },
    { id: "rail-count", group: "Blocks", name: "Rail, count", helper: "SG.ui.railCount", variants: ["35 lamps", "expected against needed", "View count"],
      demo: () => narrow(ui.railCount(kd().countS)) },
    { id: "rail-next", group: "Blocks", name: "Rail, next two hours", helper: "SG.ui.railNext", variants: ["room still", "time not posted: the posted wording", "Week link", "empty: false draws nothing when the list is empty"],
      demo: () => narrow(ui.railNext(kd().next)) },
    { id: "rail-local", group: "Blocks", name: "Rail, local", helper: "SG.ui.railLocal", variants: ["next meeting", "also coming up"],
      demo: () => { const k = kd(); return narrow(ui.railLocal(k.pope, { also: [k.city] })); } },
    { id: "menu", group: "Blocks", name: "Menu", helper: "SG.ui.menu · SG.ui.popPlace(trigger, panel, W, H, {align})", variants: ["popover", "separator", "label", "on: true | false, a choice with a check", "popPlace (rule 59): the popover hangs under its trigger, else above, else beside it; never over the trigger or the card title; capped and scrolling when nothing holds it whole"],
      demo: () => flex(`<div class="sg-pop sg-glass" style="display:inline-block">${ui.menu([{ heading: "Sort" }, { label: "Newest", act: "kit-noop", val: "new", on: true }, { label: "Oldest", act: "kit-noop", val: "old", on: false }, { sep: true }, { icon: "again", label: "Reset", act: "kit-noop" }], { label: "Sort" })}</div>`, "align-items:start;gap:var(--s-5)") },
    { id: "action-menu", group: "Blocks", name: "Action menu", helper: "SG.ui.actionMenu", variants: ["SG.ui.followTarget", "follow", "following with All, Major, Off, and the Demo mark", "Clip on moments only", "Add to count on votes, bills and people", "bottom sheet"],
      demo: () => {
        const k = kd();
        const pop = (h) => `<div class="sg-pop sg-glass" style="display:inline-block">${h}</div>`;
        const sheet = `<div class="sg-sheet sg-glass" style="width:min(100%,var(--kit-phone))"><i class="sg-sheet-grab" aria-hidden="true"></i>${ui.actionMenu(k.voteSI ? k.voteSI.ref : "bill:2026S1:SB1", { sheet: true })}</div>`;
        return flex((k.tuckerI ? pop(ui.actionMenu(k.tuckerI.ref)) : "") + pop(ui.actionMenu("bill:2026S1:HB1001")) + sheet, "align-items:start;gap:var(--s-5)");
      } },
    { id: "sources", group: "Blocks", name: "Sources list", helper: "SG.ui.sourcesList", variants: ["record", "derived", "recording", "generated", "demo", "public links only"],
      demo: () => {
        const k = kd(), b = k.live && k.live.bill_live;
        const ids = ui.ids(b && b.src[0], "derived:clock-calibration", k.countS && k.countS.src, k.countS && k.countS.threshold.src, k.voteSI && k.voteSI.ref, k.tucker && k.tucker.topic_src, "demo:follows", k.live && k.live.still && k.live.still.src);
        return `<div class="sg-dialog sg-glass" style="width:100%;max-width:var(--dialog-w)"><div class="sg-sheet-h"><h3 class="sg-sheet-t" data-ui>Sources</h3>${ui.button("Close", { kind: "quiet", icon: "x", iconOnly: true })}</div>${ui.sourcesList(ids)}</div>`;
      } },
    { id: "meta-row", group: "Blocks", name: "Meta row", helper: "SG.ui.metaRow(parts, {cls})", variants: ["wraps by whole parts (rule 58): each part on one line, never cut at the edge", "the dot sits in the gap and is clipped at a line start, so it never ends or starts a line", "the quote's seat row works the same way: at 360 the time keeps its line and Uncorrected transcript takes the next"], frame: "phone",
      demo: () => {
        const k = kd(), m = k.tucker || k.eaves, sp = (m && m.speaker) || {};
        const row = m ? ui.metaRow([{ text: sp.district_label || sp.chamber_name, src: sp.src }, { html: ui.time(m.at, { src: m.id }) }, { html: ui.machineLabel() }]) : "";
        return stack(narrow(row, "320px") + narrow(row, "180px") + (m ? narrow(ui.quote(m, { paper: true }), "300px") : ""));
      } },
    { id: "collapse", group: "Blocks", name: "Collapse and reveal", helper: "SG.ui.collapse(el, {fade, close, delay, remove}) · SG.ui.reveal(el, {open, delay})", variants: ["collapse (rule 60): the content fades to 0 over --dur-lamp, then the box closes over --dur-1 (height, padding, border and the gap it takes), then it is hidden or removed: no glyph is sliced and nothing snaps", "reveal (rule 68): the box opens over --dur-2 (Today's row: --dur-tick), soft at the start so no empty band passes about 24 px; its words come in from 30 percent of the open; the box's own dot rides with it, never clipped at the side; words resolves when the words start", "for a collapsing pill (Bill's Watch live), a folding block (Count's Team marks) and an arriving row (Today's feed)"], frame: "phone",
      demo: () => stack(note("Collapse: fade, then close") + `<div style="display:grid;gap:var(--s-3)"><div class="sg-chip" data-ui>Stays</div><div class="sg-chip" data-ui>Leaves</div><div class="sg-chip" data-ui>Rises</div></div>`) },
    { id: "toast", group: "Blocks", name: "Toast", helper: "SG.ui.toastBox · SG.ui.toastPlace(el, {near, from, primary})", variants: ["with Undo", "plain", "toastPlace (rules 50, 63): it rests wholly on one surface, on no words, clear of the confirmed element (near) and the primary action: the column foot (above the tab capsule on phones); else, on desktop, the line just above the confirmed element when it stands in view (onboarding-today: over the hero's \u201cYou follow HB1001\u201d); else that line lifted up the column to the first spot that rests (the hero's foot beside Watch); else, on desktop, beside the confirmed element (the rail foot, or the column side it leaves free, rising inside the card standing there); else under the page head; else the page scrolls the edge the foot crosses past it. It enters once, from the edge it rests on"],
      demo: () => {
        const j = kd().hearI;
        return stack(`<div style="max-width:100%">${ui.toastBox("Saved", { undo: true, icon: "save-on" })}</div>` +
          (j ? `<div style="max-width:100%">${ui.toastBox(`Following ${j.committee.short}`, { icon: "bell", src: [j.committee.id, "demo:follows"] })}</div>` : ""), "justify-items:start");
      } },
    { id: "empty", group: "Blocks", name: "Empty states", helper: "SG.ui.empty", variants: ["nothing new", "nothing posted", "compact: one hairline strip with its action at the end"],
      demo: () => stack(flex(narrow(ui.empty({ icon: "check", title: "Nothing new here", body: "New items land at the top." }), "var(--rail-w)") +
        narrow(ui.empty({ icon: "calendar", title: "Nothing posted", body: "No meetings in the next two hours." }), "var(--rail-w)"), "align-items:start;gap:var(--s-5)") +
        narrow(ui.empty({ compact: true, icon: "calendar", title: "Nothing earlier today", body: "Meetings that ended today land here.", action: { label: "Full calendar", href: "#/calendar" } }), "560px")) },
    { id: "switch", group: "Atoms", name: "Switch", helper: "SG.ui.switch({label, on, name, aria, disabled, manual})", variants: ["off", "on", "disabled", "bare (aria-label only)", "the thumb slides with the spring easing; reduced motion moves it in one frame; 44 tall where the pointer is coarse"],
      demo: () => stack(ui.switch({ label: "Email digest", name: "kit-a" }) + ui.switch({ label: "Quiet hours", name: "kit-b", on: true }) +
        ui.switch({ label: "SMS alerts", disabled: true }) + ui.switch({ aria: "AI summaries", name: "kit-c", on: true })) },
    { id: "select", group: "Atoms", name: "Select", helper: "SG.ui.select(options, value, {label, name, ghost, cls, attrs})", variants: ["default: 32 high, 13px on the desk", "ghost: no edge until hover or focus", "16px where the pointer is coarse, so iOS never zooms"],
      demo: () => flex(ui.select([{ value: "digest", label: "Digest" }, { value: "now", label: "Now" }, { value: "off", label: "Off" }], "digest", { label: "Email cadence", name: "kit-cad" }) +
        ui.select([{ value: "digest", label: "Digest" }, { value: "now", label: "Now" }, { value: "off", label: "Off" }], "now", { label: "SMS cadence", name: "kit-sms", ghost: true })) },
    { id: "session-select", group: "Atoms", name: "Session picker", helper: "SG.ui.sessionSelect(counts, value, {all, attrs, cls}) · SG.sessions.code / label / order / of", variants: ["All sessions first, then each session with a record, newest first, with its count", "the same menu on Bills, Amendments and Hearings; the pick rides in the address as ?session="],
      demo: () => flex(ui.sessionSelect({ "2025R": 1124, "2026F": 59, "2027R": 0 }, "all", { all: 1183, attrs: 'data-kit="sess-a"' }) + ui.sessionSelect({ "2025R": 1124, "2026F": 59 }, "2025R", { attrs: 'data-kit="sess-b"' })) },
    { id: "scroll-x", group: "Atoms", name: "Horizontal scroller", helper: ".sg-scroll-x (CSS only)", variants: ["a pill or tab row that overflows fades at the edge it can scroll toward, never a letter cut at the edge"],
      demo: () => narrow(`<div class="sg-scroll-x" style="gap:var(--s-2)" data-ui>${["All", "Agendas", "Amendments", "Bills you follow", "Committees", "Connections", "Hearings", "Watch lists"].map((x, i) => `<button type="button" class="sg-chip${i ? "" : " sg-chip--on"}" data-ui>${esc(x)}</button>`).join("")}</div>`, "320px") },
    { id: "today-thread", group: "Blocks", name: "Thread (followed bill)", helper: "SG.ui.todayThread(SG.db.thread(ref), {paper})",
      variants: ["on a colour field (phone deck)", "on paper (desktop feed)", "last three steps, Now in brass with the live dot, Next when posted", "day bars"],
      demo: () => {
        const a = db(() => SG.db.thread("bill:2026S1:HB1001"), null), b = db(() => SG.db.thread("bill:2026S1:SB1"), null);
        return flex(narrow(`<div class="td"><div class="sg-field sg-field--ink" style="padding:var(--s-4);border-radius:var(--r-card)">${ui.todayThread(a)}</div></div>`, "360px") +
          narrow(`<div class="td">${ui.todayThread(b, { paper: true })}</div>`, "360px"), "align-items:start;gap:var(--s-5)");
      } },

    /* Motion */
    { id: "motion-tokens", group: "Motion", name: "Motion tokens", helper: "SG.ui.motion", variants: ["--dur-1", "--dur-2", "--dur-3", "--dur-lamp", "--dur-lamps", "--lamp-step", "--dur-toast", "--ease-spring", "--ease-out"],
      demo: () => narrow(stack(["dur-1", "dur-2", "dur-3", "dur-lamp", "dur-lamps", "lamp-step", "dur-toast", "ease-spring", "ease-out"].map((n) => {
        const v = ui.motion(n);
        return kv(`--${n}`, `<span class="mono" style="font-size:var(--t-13)" data-ui>${esc(typeof v === "number" ? `${v} ms` : v || "none")}</span>`);
      }).join(""), "gap:0"), "420px") },
    { id: "anim", group: "Motion", name: "Spring", helper: "SG.ui.anim", variants: ["Web Animations with token timing", "reduced motion skips"],
      demo: (host) => {
        const html = flex(`<span data-kit-spring>${ui.chip("HB1001", { brass: true, icon: "doc", src: "bill:2026S1:HB1001" })}</span>` + ui.button("Play", { kind: "secondary", size: "s", icon: "play", attrs: "data-kit-play" }));
        if (!host) return html;
        host.innerHTML = html;
        const chip = host.querySelector("[data-kit-spring]"), btn = host.querySelector("[data-kit-play]");
        if (chip) chip.style.display = "inline-block";
        if (btn) btn.addEventListener("click", () => ui.anim(chip, [{ opacity: 0, transform: "translateY(10px) scale(.94)" }, { opacity: 1, transform: "none" }], { dur: "dur-3", ease: "ease-spring" }));
        return undefined;
      } },
  ].forEach((e) => kit.add(e));
})();
