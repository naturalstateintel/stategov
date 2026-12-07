/* motion lane component. Loaded after core/shell.js, before the surfaces.
   SG.lane.motion: five small answers to the hand. Each reads its timing from tokens (tokens.css, lane:motion), runs on
   Web Animations through ui.anim or on CSS in styles/motion.css, and is off under reduced motion.
     arrive(els)   1. a new place's first-screen blocks rise in, one after another (called by SG.shell's enterView)
     wake          2. a moment's still becomes its muted video while the pointer rests on it
     light         3. a soft light follows the pointer over the dark fields
     follow        4. on follow, the bell rings once and the item's day bars draw in
     lift          5. the top bar lifts once the reading column scrolls
   Nothing here edits a surface: every piece attaches to markup the surfaces already render. */
(function () {
  "use strict";
  const SG = window.SG; if (!SG) return;
  const ui = SG.ui || {};
  const M = ((SG.lane = SG.lane || {}).motion = SG.lane.motion || {});
  const ms = (name) => { const v = ui.motion ? +ui.motion(name) : 0; return v > 0 ? v : 0; };
  const px = (name) => (ui.motion ? parseFloat(ui.motion(name)) || 0 : 0);
  /* the kit's own test: every --dur token reads 0 under reduced motion */
  const still = () => !(ms("dur-2") > 0);
  const anim = (el, frames, o) => (ui.anim ? ui.anim(el, frames, o) : null);
  const fine = window.matchMedia ? window.matchMedia("(hover: hover) and (pointer: fine)") : { matches: false };

  /* ---------- 1. arrival ----------
     The blocks are found, not named: walk down from the view and the rail, pass through plain wrappers taller than half
     the screen, and stop at anything that is one object (a card, a field, a row, a section that fits). Only what stands
     on the first screen takes part, and the screen below it, so a surface that scrolls itself into place after it draws
     (Calendar goes to now) does not bring an unmoved block into view. A block that is itself a fixed layer fades without
     moving. A surface that redraws a block inside the beat gets the same rise from where the beat stands, so nothing pops. */
  const MAX_GROUPS = 10, MAX_BLOCKS = 48, MAX_DEPTH = 5;
  const clear = (c) => !c || c === "transparent" || /,\s*0\)$/.test(c) || /\/\s*0\)$/.test(c);
  const boxed = (cs) => !clear(cs.backgroundColor) || cs.backgroundImage !== "none" || cs.boxShadow !== "none";
  const ownText = (el) => { for (const n of el.childNodes) if (n.nodeType === 3 && n.nodeValue.trim()) return true; return false; };
  const pick = (root, top, bottom, tall, out, depth) => {
    for (const el of root.children) {
      if (out.length >= MAX_BLOCKS) return;
      if (el.hidden || /^(SCRIPT|STYLE|TEMPLATE)$/.test(el.tagName)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      if (cs.display === "contents") { if (depth < MAX_DEPTH) pick(el, top, bottom, tall, out, depth + 1); continue; }
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom <= top || r.top >= bottom) continue;
      if (cs.position === "fixed") { out.push({ el, r, flat: true }); continue; }
      if (depth < MAX_DEPTH && r.height > tall && el.firstElementChild && !boxed(cs) && !ownText(el)) { pick(el, top, bottom, tall, out, depth + 1); continue; }
      out.push({ el, r });
    }
  };
  let run = null;
  const endRun = (r, cancel) => {
    if (!r || r.done) return;
    r.done = true;
    if (r.watch) r.watch.disconnect();
    if (cancel) r.anims.forEach((a) => { try { a.cancel(); } catch (e) { /* gone */ } });
    r.els.forEach((el) => el.removeAttribute("data-enter"));
    if (run === r) run = null;
  };
  const rise = (r) => {
    if (r.done) return;
    const blocks = [];
    const vh = window.innerHeight || document.documentElement.clientHeight;
    r.els.forEach((root) => {
      if (!root.isConnected) return;
      const sc = root.closest("[data-scroll-root], .sg-col");
      const top = sc ? Math.max(0, sc.getBoundingClientRect().top) : 0;
      pick(root, top, vh * 2, (vh - top) * 0.5, blocks, 0);
    });
    /* reading order: by row, then left to right */
    blocks.sort((a, b) => (Math.round(a.r.top / 12) - Math.round(b.r.top / 12)) || (a.r.left - b.r.left));
    const groups = Math.min(blocks.length, MAX_GROUPS);
    const step = groups > 1 ? Math.min(ms("rise-step"), ms("rise-span") / (groups - 1)) : 0;
    const dur = ms("dur-rise"), y = px("rise-y");
    /* where the beat stands (0 on the first pass): a block drawn late joins it there, never from the top */
    const clock = document.timeline && document.timeline.currentTime != null ? +document.timeline.currentTime : performance.now();
    if (r.t0 == null) r.t0 = clock;
    const at = Math.max(0, clock - r.t0);
    blocks.forEach((b, i) => {
      for (let p = b.el; p && !r.els.includes(p); p = p.parentElement) if (r.seen.has(p)) return;
      r.seen.add(b.el);
      const delay = Math.min(i, MAX_GROUPS - 1) * step - at;
      if (delay + dur <= 0) return;
      const a = anim(b.el, b.flat ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: `translateY(${y}px)` }, { opacity: 1, transform: "none" }],
        { dur, ease: "ease-out", delay, fill: "backwards" });
      if (a) r.anims.push(a);
    });
  };
  M.arrive = (els) => {
    endRun(run, true);
    els = (els || []).filter(Boolean);
    if (!els.length || still()) return;
    const r = (run = { els, anims: [], seen: new WeakSet(), watch: null, done: false, t0: null });
    els.forEach((el) => el.setAttribute("data-enter", ""));
    /* after the frame's earlier callbacks (scroll restore, the rail's placement), before the first paint of the new place */
    requestAnimationFrame(() => {
      if (r.done) return;
      rise(r);
      if (!r.anims.length) { endRun(r); return; }
      let again = 0;
      if (window.MutationObserver) {
        r.watch = new MutationObserver(() => { if (!again && !r.done) again = requestAnimationFrame(() => { again = 0; rise(r); }); });
        els.forEach((el) => r.watch.observe(el, { childList: true, subtree: true }));
      }
      const first = r.anims.slice();
      Promise.allSettled(first.map((a) => a.finished)).then(() => endRun(r));
    });
  };

  /* ---------- 5. the top bar lifts ----------
     One attribute, [data-lift], on the desktop bar and the phone header of the shell whose column scrolled. */
  let liftRaf = 0, liftCol = null;
  const lift = (col) => {
    col = col && col.isConnected ? col : document.querySelector("[data-scroll-root]");
    const app = col && col.closest(".sg-app");
    if (!app) return;
    const on = col.scrollTop > 1;
    app.querySelectorAll(":scope > .sg-top, :scope > .sg-phead").forEach((b) => { if (b.hasAttribute("data-lift") !== on) b.toggleAttribute("data-lift", on); });
  };
  document.addEventListener("scroll", (e) => {
    const t = e.target;
    if (!t || t.nodeType !== 1 || !t.hasAttribute("data-scroll-root")) return;
    liftCol = t;
    if (!liftRaf) liftRaf = requestAnimationFrame(() => { liftRaf = 0; lift(liftCol); });
  }, { capture: true, passive: true });
  M.lift = lift;

  /* ---------- 3. light on the dark fields ----------
     One passive listener. The field under the pointer holds one empty <i class="mo-light">; its place is two CSS
     variables. The surfaces patch these fields part by part and never compare the field itself, so the extra child stays. */
  const FIELD = ".td--desk .td-now, .count-band";
  const L = { field: null, el: null, x: 0, y: 0, raf: 0, target: null };
  const lightEl = (f, lit) => {
    let i = f.querySelector(":scope > .mo-light");
    if (!i) {
      i = document.createElement("i");
      i.className = "mo-light";
      i.setAttribute("aria-hidden", "true");
      i.setAttribute("data-ui", "");
      /* a field redrawn under a resting pointer keeps its light: the new one starts lit, no second fade */
      if (lit) i.setAttribute("data-on", "");
      f.appendChild(i);
      void i.offsetWidth;
    }
    return i;
  };
  const lightOff = () => { if (L.el) L.el.removeAttribute("data-on"); L.field = L.el = null; };
  const lightAt = () => {
    L.raf = 0;
    const t = L.target;
    const f = t && t.isConnected && t.closest ? t.closest(FIELD) : null;
    if (!f) { lightOff(); return; }
    /* its light went with a redraw (the field or the child): the new one starts lit */
    const lost = !!(L.el && !L.el.isConnected);
    if (L.field !== f) { lightOff(); L.field = f; }
    const i = (L.el = lightEl(f, lost));
    const r = f.getBoundingClientRect();
    i.style.setProperty("--mo-x", `${(L.x - r.left).toFixed(1)}px`);
    i.style.setProperty("--mo-y", `${(L.y - r.top).toFixed(1)}px`);
    i.setAttribute("data-on", "");
  };
  const lightMove = (e) => {
    if (e.pointerType === "touch" || !fine.matches) return;
    L.x = e.clientX; L.y = e.clientY; L.target = e.target;
    if (!L.raf) L.raf = requestAnimationFrame(lightAt);
  };
  document.addEventListener("pointermove", lightMove, { passive: true });
  document.addEventListener("pointerover", lightMove, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => { L.target = null; if (!L.raf) L.raf = requestAnimationFrame(lightAt); }, { passive: true });
  /* a redraw under a resting pointer: find the field again where the pointer stands */
  const relight = () => {
    if (!L.field || L.field.isConnected && L.el && L.el.isConnected) return;
    L.target = document.elementFromPoint(L.x, L.y);
    lightAt();
  };

  /* ---------- 2. moments wake under the pointer ----------
     Today's posters (.td-mo[data-mo]). Watch's queue (.wt-next) has no wake: since the Watch rebuild (8534d6b3) the
     theater beside it already plays the picked row, and a second picture in the queue would compete. After the pointer rests
     --dur-rest the still's box takes one muted <video>, the picture the Watch player would play for that link: a clip's
     own file from SG.lane.watch.startAt (past a title card: slate), or, for a passage of a hearing, the hearing's
     recording (SG.lane.watch.fullVideo) from the passage's first second to its last. It fades in on its first frame and
     out on leave; a press, a route or a redraw drops it at once. One at a time, nothing fetched before intent. */
  const CARD = ".td-mo[data-mo]";
  const K = { card: null, timer: 0, v: null };
  const drop = (v) => { try { v.pause(); } catch (e) { /* gone */ } v.removeAttribute("src"); try { v.load(); } catch (e) { /* gone */ } v.remove(); };
  const sleep = (now) => {
    clearTimeout(K.timer); K.timer = 0;
    const v = K.v;
    K.card = K.v = null;
    if (!v) return;
    if (now || !v.hasAttribute("data-on") || still()) { drop(v); return; }
    v.removeAttribute("data-on");
    try { v.pause(); } catch (e) { /* gone */ }
    setTimeout(() => drop(v), ms("dur-2") + 40);
  };
  const wake = (card) => {
    K.timer = 0;
    if (K.card !== card || !card.isConnected || still()) return;
    const W = (SG.lane && SG.lane.watch) || {};
    const id = card.getAttribute("data-mo");
    const box = card.querySelector(".sg-photo"), img = box && box.querySelector(":scope > img");
    if (!id || !img) return;
    const a = card.matches("a[href]") ? card : card.querySelector("a[href]");
    let m = null, file = null, start = 0, end = 0;
    try {
      if (W.isPointer && W.isPointer(id)) {
        m = W.pointer ? W.pointer(id) : null;
        const fv = m && W.fullVideo ? W.fullVideo(m) : null;
        file = fv && fv.url; start = m ? +m.start_ms || 0 : 0; end = m ? +m.end_ms || 0 : 0;
      } else {
        m = SG.db && SG.db.moment ? SG.db.moment(W.full ? W.full(id) : id) : null;
        file = m && m.video;
        const route = a && SG.parse ? SG.parse(a.getAttribute("href")) : null;
        const q = W.parse ? W.parse((route && route.query) || {}) : {};
        start = m && W.startAt ? +W.startAt(m, m.words || [], q) || 0 : 0;
        start = Math.max(start, m && W.slate ? +W.slate(m) || 0 : 0);
      }
    } catch (e) { file = null; }
    if (!m || !file) return;
    const v = document.createElement("video");
    v.className = "mo-wake";
    v.muted = true; v.defaultMuted = true; v.playsInline = true; v.preload = "auto"; v.disablePictureInPicture = true;
    v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.setAttribute("aria-hidden", "true"); v.setAttribute("tabindex", "-1");
    v.setAttribute("data-ui", "");
    /* the video lies exactly where the still lies: same box, same crop, same grade */
    const cs = getComputedStyle(img);
    v.style.width = `${img.offsetWidth}px`; v.style.height = `${img.offsetHeight}px`;
    v.style.objectFit = cs.objectFit; v.style.objectPosition = cs.objectPosition;
    if (cs.filter && cs.filter !== "none") v.style.filter = cs.filter;
    const show = () => { if (K.v === v) v.setAttribute("data-on", ""); };
    v.addEventListener("playing", () => { if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(show); else show(); }, { once: true });
    v.addEventListener("ended", () => { if (K.v === v) { const c = K.card; sleep(); K.card = c; } });
    v.addEventListener("error", () => { if (K.v === v) { const c = K.card; sleep(true); K.card = c; } });
    /* a passage ends where the record says it ends: the picture settles back, it does not run on into the hearing */
    if (end > start) v.addEventListener("timeupdate", () => { if (K.v === v && v.currentTime * 1000 >= end) { const c = K.card; sleep(); K.card = c; } });
    v.src = file + (start > 0 || end > start ? `#t=${(start / 1000).toFixed(2)}${end > start ? `,${(end / 1000).toFixed(2)}` : ""}` : "");
    img.after(v);
    K.v = v;
    const p = v.play();
    if (p && p.catch) p.catch(() => { if (K.v === v) { const c = K.card; sleep(true); K.card = c; } });
  };
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch" || !fine.matches) return;
    const c = e.target && e.target.closest ? e.target.closest(CARD) : null;
    if (c === K.card) return;
    sleep();
    if (!c || still()) return;
    K.card = c;
    K.timer = setTimeout(() => wake(c), ms("dur-rest") || 320);
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => sleep(), { passive: true });
  document.addEventListener("pointerdown", () => sleep(true), { capture: true, passive: true });
  M.wake = { sleep };

  /* ---------- 4. follow rewards ----------
     SG.on("follows") fires before the toast is raised and after the sidebar repaints, so both are read one frame later.
     The bell in the toast swings once from its crown; the new row's day bars draw in from the left, one by one.
     Unfollow: nothing. */
  let rows = null;
  const sideRows = () => [...document.querySelectorAll('[data-side="following"] a.sg-nav-i--sub[href]')];
  const snap = () => { rows = new Set(sideRows().map((a) => a.getAttribute("href"))); };
  const ring = () => {
    const toasts = [...document.querySelectorAll(".sg-toasts .sg-toast")];
    const t = toasts[toasts.length - 1];
    const bell = t && [...t.querySelectorAll("svg.sg-i")].find((s) => { const u = s.querySelector("use"); return u && /#i-bell$/.test(u.getAttribute("href") || u.getAttribute("xlink:href") || ""); });
    if (!bell) return;
    const d = px("ring-turn") || 14;
    const k = (deg) => ({ transform: `rotate(${deg}deg)`, transformOrigin: "50% 12%" });
    anim(bell, [k(0), k(-d), k(d * 0.6), k(-d * 0.25), k(0)], { dur: "dur-ring", ease: "ease-out", delay: ms("dur-1") / 2, fill: "backwards" });
  };
  const draw = (ref) => {
    const was = rows;
    const now = sideRows();
    snap();
    if (!was) return;
    let row = now.find((a) => !was.has(a.getAttribute("href")));
    if (!row && ref) row = now.find((a) => (a.getAttribute("data-src") || "").split(/\s+/).includes(ref) && !was.has(a.getAttribute("href")));
    if (!row || !row.getClientRects().length) return;
    const step = ms("bar-step");
    row.querySelectorAll(".sg-bar").forEach((b, i) => anim(b,
      [{ opacity: 0, transform: "scaleX(0)", transformOrigin: "0 50%" }, { opacity: 1, transform: "none", transformOrigin: "0 50%" }],
      { dur: "dur-1", ease: "ease-out", delay: ms("dur-1") / 2 + i * step, fill: "backwards" }));
  };
  SG.on("follows", (e) => {
    const lv = e && e.level;
    if (lv == null || lv === "Off" || still()) { requestAnimationFrame(snap); return; }
    requestAnimationFrame(() => { ring(); draw(e.ref); });
  });

  /* ---------- the bus ---------- */
  SG.on("route", () => {
    sleep(true);
    /* twice: the first frame restores the scroll and places the rail */
    requestAnimationFrame(() => requestAnimationFrame(() => { lift(); snap(); relight(); }));
  });
  SG.on("tick", () => {
    if (K.card && !K.card.isConnected) sleep(true);
    if (L.field) requestAnimationFrame(() => requestAnimationFrame(relight));
  });
})();
