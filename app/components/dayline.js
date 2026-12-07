/* dayline lane component: the day has a shape (review/beauty/BRIEF2.md, "Lane dayline").
   Loaded after core/shell.js, before the surfaces.

   SG.lane.dayline.mount(slot)   put the day line in `slot` (Today calls it after every paint)
   SG.lane.dayline.unmount()     drop it and its listeners (Today's cleanup)

   One element lives for the whole visit. Today wipes its markup when it repaints, so mount() moves the same element
   into the new slot. Everything after the first paint is an update in place on the clock's `tick`: left, width, a
   class, a label. The playhead is the live wall clock; it is never a control.

   Facts: every mark is read through the now-aware accessors (SG.db.hearings, SG.db.votes pastOnly), every label is
   the phrasebook's (SG.say), and the axis is derived from what is known at SG.clock.now(), so nothing here can show
   the future. A day with no meeting renders nothing. */
(function () {
  "use strict";
  const SG = window.SG; if (!SG) return;
  const ui = SG.ui || {};
  SG.lane = SG.lane || {};

  const MIN = 60000, HOUR = 60 * MIN;
  const SPAN = 3 * HOUR;       /* the shortest axis: a quiet morning still has a shape */
  const AHEAD = 30 * MIN;      /* the axis runs at least this far past now */
  const PRE = 15 * MIN;        /* a stream this fresh with no call to order is a room filling, not a sitting */
  const HOUR_PX = 64;          /* hour labels closer than this skip every other one ("10:00 AM" is 54px wide) */
  const TIP_GAP = 6;           /* px from a mark's bar to the name over it (--dl-tip-gap) */
  const ORDER = ["S", "H", "C"];
  const NAME = { S: "Senate", H: "House", C: "Committees" };

  const esc = SG.esc;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const ms = (x) => (x ? SG.time.ms(x) : null);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const srcAttr = (...xs) => { const ids = ui.ids ? ui.ids(...xs) : []; return ids.length ? `data-src="${esc(ids.join(" "))}"` : "data-ui"; };
  const dur = (name) => { const v = ui.motion ? ui.motion(name) : 0; return typeof v === "number" ? v : 0; };
  const laneOf = (h) => ((h.chamber === "S" || h.chamber === "H") && !(h.committees || []).length ? h.chamber : "C");

  let S = null;

  /* ---------- the record at now ---------- */
  const read = () => {
    const now = SG.clock.now(), day = SG.time.ymd(now);
    let hs = [], vs = [];
    try { hs = SG.db.hearings({ date: day }) || []; } catch (e) { hs = []; }
    const marks = { S: [], H: [], C: [] }, rooms = {};
    for (const h of hs) {
      const L = laneOf(h), id = h.hearing_id || h.id, sc = ms(h.scheduled && h.scheduled.at);
      /* a meeting still ahead opens its committee (when it last met, when it meets next), not an empty hearing page;
         one in session or ended opens the hearing. The phone names each mark ([data-dl-tag]) */
      const cm = (h.committees || [])[0], ahead = h.status !== "live" && h.status !== "done";
      const base = { id, route: ahead && cm && cm.route ? cm.route : h.route, src: h.src, name: h.short || (cm && cm.short) || "" };
      (rooms[L] = rooms[L] || []).push(h);
      if (h.status === "done") {
        const a = ms(h.started_at), b = ms((h.ended && h.ended.at) || h.ended_at);
        if (a && b) marks[L].push({ ...base, k: `${id}:bar`, kind: "bar", live: false, a, b: Math.max(a, b) });
      } else if (h.status === "live") {
        const a = Math.min(ms(h.started_at) || now, now);
        /* the bar is the sitting: from the call to order, or from the posted time once it has passed. Before either,
           the stream is open and the room is filling: the live dot alone, and the posted mark if there is one */
        if (h.called_at || (sc != null && sc <= now) || now - a > PRE) marks[L].push({ ...base, k: `${id}:bar`, kind: "bar", live: true, a, b: now });
        else {
          if (sc != null) marks[L].push({ ...base, k: `${id}:set`, kind: "set", a: sc });
          marks[L].push({ ...base, k: `${id}:open`, kind: "open", a: now });
        }
      } else if (sc != null) marks[L].push({ ...base, k: `${id}:set`, kind: "set", a: sc, at: SG.time.clock(sc) });
      /* an upcoming meeting with no posted clock time has no place on the axis: no mark (its label says so) */
    }
    /* results: a vote that has landed on a bill this desk follows, on the lane of the chamber that took it */
    try { vs = SG.db.votes({ pastOnly: true }) || []; } catch (e) { vs = []; }
    for (const v of vs) {
      const at = ms(v.at);
      if (!at || at > now || SG.time.ymd(at) !== day) continue;
      const L = v.chamber === "S" || v.chamber === "H" ? v.chamber : "C";
      if (!rooms[L]) continue;
      let level = "Off";
      try { level = SG.db.followLevel(v.bill_ref) || "Off"; } catch (e) { level = "Off"; }
      if (level === "Off") continue;
      const r = String(v.result || "");
      marks[L].push({ id: v.vote_id || v.id, route: v.route, src: v.src, k: `v:${v.vote_id || v.id}`, kind: "res", a: at, tone: r === "passed" ? "yea" : /fail|defeat|reject/.test(r) ? "nay" : "x" });
    }
    const order = ORDER.filter((L) => rooms[L]);
    /* the axis: whole hours around what is known now. It starts before the first thing on record, ends an hour past
       now (or past the last posted time), and so grows as the day goes on */
    let lo = now - 15 * MIN, hi = now + AHEAD;
    for (const L of order) for (const m of marks[L]) { lo = Math.min(lo, m.a); hi = Math.max(hi, m.kind === "set" ? m.a + 30 * MIN : m.b || m.a); }
    const w0 = Math.floor(lo / HOUR) * HOUR;
    let w1 = Math.ceil(hi / HOUR) * HOUR;
    if (w1 - w0 < SPAN) w1 = w0 + SPAN;
    return { now, day, order, marks, rooms, win: [w0, w1] };
  };
  /* the meeting a lane's one status line speaks for: in session, else the next with a posted time, else the last ended */
  const leadOf = (hs) => {
    const by = (st) => hs.filter((h) => h.status === st);
    const live = by("live"), up = by("upcoming"), done = by("done");
    if (live.length) return live[0];
    const timed = up.filter((h) => h.scheduled && h.scheduled.at).sort((a, b) => ms(a.scheduled.at) - ms(b.scheduled.at));
    if (timed.length) return timed[0];
    if (done.length) return done.slice().sort((a, b) => (ms(a.ended_at) || 0) - (ms(b.ended_at) || 0))[done.length - 1];
    return up[0] || hs[0];
  };
  /* one wording per room in session (rule 49): the phrasebook says "Since 9:32 AM" once the call to order is in the
     record and "Live now" while the stream is open before it. The day line speaks of a room in session by its call only:
     a live line whose one source is the room itself (no call yet) gives way, to the room's name in a tip and to nothing
     in a lane label, where the live dot on the track already says it */
  const called = (p) => !!p && !(/^live\b/.test(p.form || "") && (p.src || []).length < 2);
  const MET = { short: true, room: true };
  const sayOf = (m) => {
    if (m.kind === "res") return SG.say.of("result", m.id, { bill: true });
    const p = SG.say.of("met", m.id, MET);
    return called(p) ? p : SG.say.of("room", m.id);
  };
  const sayHtml = (kind, id) => {
    if (kind === "res") return SG.say("result", id, { bill: true });
    return called(SG.say.of("met", id, MET)) ? SG.say("met", id, MET) : SG.say("room", id);
  };
  const labHtml = (h) => {
    const id = h && (h.hearing_id || h.id);
    return id && called(SG.say.of("met", id, { short: true })) ? SG.say("met", id, { short: true }) || "" : "";
  };

  /* ---------- markup ---------- */
  /* a place on the track: whole pixels once the track has a width (a hairline tick, the playhead and a bar's ends
     stay crisp), a percentage before that */
  const px = (t, w) => Math.round(((t - w[0]) / (w[1] - w[0])) * S.W);
  const pos = (t, w) => (S.W ? `${px(t, w)}px` : `${(((t - w[0]) / (w[1] - w[0])) * 100).toFixed(3)}%`);
  const head = () => `<span class="dl-head">${ui.dot ? ui.dot() : ""}</span>`;
  /* the phone's name beside a mark: the posted time while it is still ahead, first so a long name never cuts it, then
     the meeting's short name */
  const tagHtml = (m) => (m.name ? `<span class="dl-tag" data-dl-tag>${m.at ? `<span class="dl-tag-t">${esc(m.at)}</span> ` : ""}${esc(m.name)}</span>` : "");
  const markHtml = (m) => {
    const a = `${allow(m.route || "#/today") ? `href="${esc(m.route || "#/today")}" ` : ""}data-k="${esc(m.k)}" data-kind="${m.kind}" data-id="${esc(m.id)}" ${srcAttr(m.src)}`;
    if (m.kind === "bar") return `<a class="dl-m dl-bar" ${a}><span class="dl-fill"></span>${tagHtml(m)}</a>`;
    if (m.kind === "set") return `<a class="dl-m dl-set" ${a}><span class="dl-fill"></span>${tagHtml(m)}</a>`;
    if (m.kind === "open") return `<a class="dl-m dl-open" ${a}>${head()}</a>`;
    return `<a class="dl-m dl-res dl-res--${m.tone}" ${a}><span class="dl-lamp"></span></a>`;
  };
  const create = () => {
    const root = SG.h(
      `<section class="dl dl--live" data-dl data-no-peek aria-label="The day's meetings by the clock">` +
      `<h2 class="dl-date"></h2><div class="dl-labs"></div>` +
      `<div class="dl-field"><div class="dl-track" data-dl-track>` +
      `<div class="dl-lanes"></div><div class="dl-axis" aria-hidden="true"></div>` +
      `<span class="dl-line" aria-hidden="true" data-ui></span>` +
      `<div class="dl-play"><span class="dl-flag"></span></div>` +
      `</div></div><div class="dl-tip" role="tooltip" hidden></div></section>`);
    const q = (s) => root.querySelector(s);
    const st = {
      root, slot: null, date: q(".dl-date"), labs: q(".dl-labs"), track: q(".dl-track"), lanes: q(".dl-lanes"), axis: q(".dl-axis"),
      line: q(".dl-line"), play: q(".dl-play"), flag: q(".dl-flag"), tip: q(".dl-tip"),
      laneEl: {}, labEl: {}, hrs: new Map(), sig: "", win: null, now: null, painted: false, W: 0,
      offs: [], ro: null, glideT: 0, raf: 0, tipFor: null,
    };
    root.addEventListener("pointerover", onOver);
    root.addEventListener("pointermove", onHover);
    root.addEventListener("pointerout", onOut);
    root.addEventListener("focusin", onFocus);
    root.addEventListener("focusout", onBlur);
    st.offs.push(SG.on("tick", () => update()), SG.on("follows", () => update()));
    if (window.ResizeObserver) {
      st.ro = new ResizeObserver(() => { cancelAnimationFrame(st.raf); st.raf = requestAnimationFrame(() => update()); });
      st.ro.observe(st.track);
    }
    return st;
  };

  /* ---------- update in place ---------- */
  const glide = () => {
    S.root.classList.add("dl--glide");
    clearTimeout(S.glideT);
    S.glideT = setTimeout(() => S && S.root.classList.remove("dl--glide"), dur("dur-2") + 60);
  };
  const arrive = (n, m) => {
    if (!ui.anim) return;
    if (m.kind === "res") {
      /* a result lands: its mark springs in and one ring goes out from it */
      ui.anim(n.firstElementChild, [{ scale: ".2", opacity: 0 }, { scale: "1", opacity: 1 }], { dur: "dur-2", ease: "ease-spring", fill: "backwards" });
      const ring = SG.h(`<i class="dl-ring" aria-hidden="true"></i>`);
      n.appendChild(ring);
      const an = ui.anim(ring, [{ transform: "scale(1)", opacity: 0.7 }, { transform: "scale(3.2)", opacity: 0 }], { dur: "dur-3", ease: "ease-out", fill: "both" });
      if (an) an.onfinish = an.oncancel = () => ring.remove(); else ring.remove();
    } else if (m.kind !== "bar") ui.anim(n, [{ opacity: 0 }, { opacity: 1 }], { dur: "dur-1", ease: "ease-out", fill: "backwards" });
  };
  const place = (n, m, win) => {
    n.hidden = m.a > win[1];
    n.style.left = pos(m.a, win);
    if (m.kind === "bar") {
      n.style.width = S.W ? `${Math.max(0, px(m.b, win) - px(m.a, win))}px` : `${(((m.b - m.a) / (win[1] - win[0])) * 100).toFixed(3)}%`;
      n.classList.toggle("dl-bar--live", !!m.live);
      n.classList.toggle("dl-bar--done", !m.live);
      const hd = n.querySelector(".dl-head");
      if (m.live && !hd) n.insertAdjacentHTML("beforeend", head());
      else if (!m.live && hd) hd.remove();
    }
    /* the spoken name starts with the words the phone shows beside the mark */
    const tg = n.querySelector("[data-dl-tag]"), shown = tg ? tg.textContent.replace(/\s+/g, " ").trim() : "";
    const p = sayOf(m), said = p ? p.text : "", text = shown && !said.startsWith(shown) ? (said ? `${shown}, ${said}` : shown) : said;
    if (text && n.getAttribute("aria-label") !== text) n.setAttribute("aria-label", text);
  };
  /* the phone: every mark carries its name, so a lane's marks stack into rows where two names would meet. A name that
     would run off the right edge sits on the left of its mark ([data-flip]). The desktop keeps one row and the tip */
  const TAG_GAP = 6;
  const pack = (lane) => {
    const phone = S.root.classList.contains("dl--phone");
    const ns = [...lane.children].filter((n) => !n.hidden);
    if (!phone || !S.W) { ns.forEach((n) => { n.style.removeProperty("--dl-row"); n.removeAttribute("data-flip"); }); lane.style.removeProperty("--dl-rows"); return; }
    const ends = [];
    ns.map((n) => {
      const tag = n.querySelector("[data-dl-tag]");
      if (tag) tag.style.removeProperty("max-width");
      const x = n.offsetLeft, w = n.offsetWidth, tw = tag ? tag.offsetWidth + TAG_GAP : 0;
      const flip = !!tag && x + w + tw > S.W && x - tw >= 0;
      /* no room on either side: the name keeps to the track and ends in an ellipsis */
      if (tag && !flip && x + w + tw > S.W) tag.style.maxWidth = `${Math.max(0, S.W - x - w - TAG_GAP)}px`;
      return { n, flip, a: flip ? x - tw : x, b: flip ? x + w : Math.min(S.W, x + w + tw) };
    }).sort((p, q) => p.a - q.a).forEach((p) => {
      let r = ends.findIndex((e) => e + TAG_GAP <= p.a);
      if (r < 0) { r = ends.length; ends.push(0); }
      ends[r] = p.b;
      p.n.style.setProperty("--dl-row", r);
      p.n.toggleAttribute("data-flip", p.flip);
    });
    lane.style.setProperty("--dl-rows", Math.max(1, ends.length));
  };
  const syncLanes = (M, win) => {
    const sig = M.order.join("");
    if (sig !== S.sig) {
      S.sig = sig; S.laneEl = {}; S.labEl = {};
      S.labs.innerHTML = M.order.map((L) => `<div class="dl-lab" data-lane="${L}"><span class="dl-name" data-ui>${esc(NAME[L])}</span><span class="dl-stat"></span></div>`).join("");
      S.lanes.innerHTML = M.order.map((L) => `<div class="dl-lane" data-lane="${L}"></div>`).join("");
      for (const L of M.order) { S.labEl[L] = S.labs.querySelector(`[data-lane="${L}"] .dl-stat`); S.laneEl[L] = S.lanes.querySelector(`[data-lane="${L}"]`); }
    }
    for (const L of M.order) {
      const lane = S.laneEl[L], have = new Map();
      for (const n of lane.children) have.set(n.dataset.k, n);
      for (const m of M.marks[L]) {
        let n = have.get(m.k);
        if (!n) { n = SG.h(markHtml(m)); lane.appendChild(n); place(n, m, win); if (S.painted) arrive(n, m); }
        else place(n, m, win);
        have.delete(m.k);
      }
      have.forEach((n) => { if (S.tipFor === n) hideTip(); n.remove(); });
      pack(lane);
      const html = labHtml(leadOf(M.rooms[L]));
      if (S.labEl[L]._h !== html) { S.labEl[L]._h = html; S.labEl[L].innerHTML = html; }
    }
  };
  const syncAxis = (win) => {
    const W = S.W, n = Math.round((win[1] - win[0]) / HOUR), pitch = W && n ? W / n : HOUR_PX;
    const every = Math.max(1, Math.ceil(HOUR_PX / pitch));
    const seen = new Set();
    for (let i = 0; i <= n; i++) {
      const t = win[0] + i * HOUR;
      let el = S.hrs.get(t);
      if (!el) {
        el = SG.h(`<span class="dl-hr" data-ui><i class="dl-tick"></i><span class="dl-hrt">${esc(SG.time.clock(t))}</span></span>`);
        S.axis.appendChild(el); S.hrs.set(t, el);
        if (S.painted && ui.anim) ui.anim(el, [{ opacity: 0 }, { opacity: 1 }], { dur: "dur-2", ease: "ease-out", fill: "backwards" });
      }
      el.style.left = pos(t, win);
      el.classList.toggle("dl-hr--mute", i % every !== 0);
      seen.add(t);
    }
    S.hrs.forEach((el, t) => { if (!seen.has(t)) { el.remove(); S.hrs.delete(t); } });
  };
  const syncPlay = (now, win) => {
    const left = pos(now, win), text = SG.time.clock(now);
    S.play.style.left = S.line.style.left = left;
    if (S.flag._t !== text) {
      S.flag._t = text;
      S.flag.innerHTML = `<span ${srcAttr(SG.db.clock && SG.db.clock.src)}>${esc(text)}</span>`;
    }
    /* the flag sits centred on the line; where that would run into the day's name it hangs to the right of the line */
    if (S.W) {
      const x = px(now, win);
      const room = S.root.classList.contains("dl--phone") ? 0 : S.track.getBoundingClientRect().left - S.date.getBoundingClientRect().right;
      S.flag.classList.toggle("dl-flag--l", x + room < S.flag.offsetWidth / 2 + 8);
    }
  };
  const intro = () => {
    if (!ui.anim) return;
    const step = dur("dl-stagger"), all = [...S.lanes.querySelectorAll(".dl-m")].sort((a, b) => parseFloat(a.style.left) - parseFloat(b.style.left));
    all.forEach((n, i) => {
      if (n.dataset.kind === "bar") ui.anim(n, [{ clipPath: "inset(-12px 100% -12px -12px)" }, { clipPath: "inset(-12px -12px -12px -12px)" }], { dur: "dur-3", ease: "ease-out", delay: i * step, fill: "backwards" });
      else ui.anim(n, [{ opacity: 0, scale: ".6" }, { opacity: 1, scale: "1" }], { dur: "dur-2", ease: "ease-spring", delay: i * step + dur("dur-lamp"), fill: "backwards" });
    });
    /* the playhead settles last */
    const d = all.length * step + dur("dur-1");
    ui.anim(S.line, [{ transform: "scaleY(0)", opacity: 0 }, { transform: "scaleY(1)", opacity: 1 }], { dur: "dur-3", ease: "ease-out", delay: d, fill: "backwards" });
    ui.anim(S.flag, [{ opacity: 0, translate: "0 -4px" }, { opacity: 1, translate: "0 0" }], { dur: "dur-2", ease: "ease-spring", delay: d, fill: "backwards" });
  };
  const update = () => {
    if (!S) return false;
    const M = read(), has = M.order.length > 0;
    if (S.slot) S.slot.hidden = !has;
    S.root.hidden = !has;
    if (!has) return false;
    const first = !S.painted;
    const win = M.win;
    const rescale = !!S.win && (win[0] !== S.win[0] || win[1] !== S.win[1]);
    const jump = S.now != null && Math.abs(M.now - S.now) > 2 * MIN;
    if (!first && (rescale || jump)) glide();
    S.win = win; S.now = M.now; S.W = S.track.clientWidth || 0;
    const date = SG.say("date", M.now, { src: SG.db.clock && SG.db.clock.src }) || esc(SG.time.date(M.now));
    if (S.date._h !== date) { S.date._h = date; S.date.innerHTML = date; }
    syncLanes(M, win);
    syncAxis(win);
    syncPlay(M.now, win);
    if (first) { S.painted = true; intro(); }
    return true;
  };

  /* ---------- a mark names itself on hover and focus, in the record's words ---------- */
  const showTip = (n, x) => {
    if (!S) return;
    const html = sayHtml(n.dataset.kind, n.dataset.id);
    if (!html) return;
    if (S.tipFor !== n) { S.tip.innerHTML = html; S.tip.hidden = false; S.tipFor = n; }
    const r = S.root.getBoundingClientRect(), b = n.getBoundingClientRect(), tw = S.tip.offsetWidth, th = S.tip.offsetHeight;
    const cx = (x != null && n.dataset.kind === "bar" ? clamp(x, b.left, b.right) : b.left + b.width / 2) - r.left;
    const max = Math.max(0, r.width - tw), top = b.top - r.top + b.height / 2 - 3 - TIP_GAP - th;
    let left = clamp(cx - tw / 2, 0, max);
    /* the name never covers the clock's flag: where they would meet it sits beside the flag, still over its mark */
    const f = S.flag.getBoundingClientRect(), fl = f.left - r.left - TIP_GAP, fr = f.right - r.left + TIP_GAP;
    if (top < f.bottom - r.top && left < fr && left + tw > fl) {
      const a = fl - tw, c = fr, okA = a >= 0, okC = c <= max;
      if (okA && (!okC || Math.abs(a - left) <= Math.abs(c - left))) left = a;
      else if (okC) left = c;
    }
    S.tip.style.left = `${Math.round(left)}px`;
    S.tip.style.top = `${Math.round(top)}px`;
  };
  function hideTip() { if (S && S.tipFor) { S.tipFor = null; S.tip.hidden = true; } }
  function onOver(e) { const n = e.pointerType === "mouse" && e.target.closest(".dl-m"); if (n) showTip(n, e.clientX); }
  function onHover(e) { const n = e.pointerType === "mouse" && e.target.closest(".dl-m"); if (n && S && S.tipFor === n) showTip(n, e.clientX); }
  function onOut(e) { const n = e.target.closest(".dl-m"); if (n && S && S.tipFor === n && !n.contains(e.relatedTarget)) hideTip(); }
  function onFocus(e) { const n = e.target.closest(".dl-m"); if (n && n.matches(":focus-visible")) showTip(n); }
  function onBlur(e) { if (e.target.closest(".dl-m")) hideTip(); }

  /* ---------- mount ---------- */
  SG.lane.dayline = {
    mount(slot) {
      if (!slot) return;
      if (!S) S = create();
      S.slot = slot;
      S.root.classList.toggle("dl--phone", !!slot.closest(".td--phone"));
      if (S.root.parentNode !== slot) slot.appendChild(S.root);
      update();
    },
    unmount() {
      if (!S) return;
      const st = S;
      st.offs.forEach((off) => typeof off === "function" && off());
      if (st.ro) st.ro.disconnect();
      clearTimeout(st.glideT); cancelAnimationFrame(st.raf);
      st.root.remove();
      S = null;
    },
    /* for the shots and the console: the model the line draws */
    model: read,
  };
})();
