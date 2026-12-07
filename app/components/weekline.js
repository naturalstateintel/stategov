/* weekline lane component: the week has a shape (review/beauty/BRIEF3.md, "Lane weekline").
   Loaded after core/shell.js and the hearing lane, before the surfaces.

   SG.lane.weekline.mount(slot, { who, cols })   put the week line in `slot` (Calendar calls it after every paint);
                                                 `who` is the page's chamber filter, `cols` its week grid's columns
   SG.lane.weekline.unmount()                    drop it and its listeners (Calendar's cleanup)

   Five day lines side by side, Monday to Friday, on one shared hour axis: the day line's lanes (Senate, House,
   committees) in every day, a bar for a meeting that ran or is running, a hollow mark at a posted time still ahead, a
   square on its point where a followed bill got a result, and the live playhead in today's column. A
   followed bill's results are joined by one thread, so a bill that crossed from one chamber to the other reads as a
   path across the week.

   One element lives for the whole visit. Calendar redraws its markup every clock minute, so mount() moves the same
   element into the new slot; a focused mark survives that. The playhead is the live wall clock; it is never a control. Everything after the first paint
   is an update in place on the clock's `tick`.

   Facts: every mark is read through the now-aware accessors (SG.db.hearings, SG.db.votes pastOnly), every label is the
   phrasebook's (SG.say), and the axis is derived from what is known at SG.clock.now(), so nothing here can show the
   future. A day the state record does not reach draws no state lane and says so in the calendar's own words. A week
   with no mark at all renders nothing.

   The data approach and the drawing grammar are the day line's (components/dayline.js): its helper lines are copied
   here, not shared (review/beauty/requests.md). */
(function () {
  "use strict";
  const SG = window.SG; if (!SG) return;
  const ui = SG.ui || {};
  SG.lane = SG.lane || {};

  const MIN = 60000, HOUR = 60 * MIN;
  const SPAN = 6 * HOUR;       /* the shortest axis */
  const AHEAD = 30 * MIN;      /* the axis runs at least this far past now */
  const REACH = 3 * HOUR;      /* the clock stretches the axis only this far past the week's first and last marks */
  const PRE = 15 * MIN;        /* a stream this fresh with no call to order is a room filling, not a sitting */
  const HOUR_PX = 40;          /* fallback hour pitch before the lane is measured */
  const LABEL_PX = 64;         /* hour labels ("12:00 PM") closer than this thin out */
  const MINOR_PX = 9;          /* hour ticks closer than this keep only the labelled ones */
  const TIP_GAP = 6;           /* px from a mark to the name over it */
  const LAB_GAP = 6;           /* px between a result's mark and its words, and between two sets of words */
  const HR_PAD = 26;           /* px an hour label keeps clear of the flag, measured from the label's middle */
  const ORDER = ["S", "H", "C", "L"];
  const STATE = ["S", "H", "C"];
  const NAME = { S: "Senate", H: "House", C: "Committees", L: "Local" };
  const UNKNOWN = "State schedule unknown"; /* the calendar's own words for a day past the state record (surfaces/calendar.js) */
  const CLOCK = "derived:clock-calibration";

  const esc = SG.esc;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const ms = (x) => (x ? SG.time.ms(x) : null);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const idsOf = (...xs) => (ui.ids ? ui.ids(...xs) : []);
  const srcAttr = (...xs) => { const ids = idsOf(...xs); return ids.length ? `data-src="${esc(ids.join(" "))}"` : "data-ui"; };
  const dur = (name) => { const v = ui.motion ? ui.motion(name) : 0; return typeof v === "number" ? v : 0; };
  const laneOf = (h) => ((h.chamber === "S" || h.chamber === "H") && !(h.committees || []).length ? h.chamber : "C");
  const whoOf = (c) => (c === "S" || c === "H" ? c : "other"); /* the page's filter: House, Senate, or everything else */
  const safe = (fn, d) => { try { const v = fn(); return v == null ? d : v; } catch (e) { return d; } };

  let S = null;

  /* ---------- the record at now ---------- */
  const read = () => {
    const now = SG.clock.now();
    const HL = SG.lane.hearing;
    const week = safe(() => HL.week(), []);
    const all = safe(() => SG.db.hearings({}), []);
    const stateLast = all.map((h) => h.date).sort().pop() || "";
    const votes = safe(() => SG.db.votes({ pastOnly: true }), []);
    const has = {}, bills = {};
    let lo = Infinity, hi = -Infinity, count = 0, nowOff = null;
    const days = week.map((d, i) => {
      const t0 = ms(d.from);
      const marks = { S: [], H: [], C: [], L: [] }, rooms = {};
      const hs = safe(() => SG.db.hearings({ date: d.ymd }), []);
      for (const h of hs) {
        const L = laneOf(h), id = h.hearing_id || h.id, sc = ms(h.scheduled && h.scheduled.at);
        const base = { id, route: h.route, src: h.src, who: whoOf(h.chamber) };
        rooms[L] = true;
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
        } else if (sc != null) marks[L].push({ ...base, k: `${id}:set`, kind: "set", a: sc });
        /* an upcoming meeting with no posted clock time has no place on the axis: no mark (the agenda below says so) */
      }
      /* a local board's meeting has a posted time and no video record: the posted mark, on its own lane */
      const loc = safe(() => SG.db.local.meetings({ from: d.from, to: d.to }), []).filter((m) => m.date === d.ymd && m.starts_at);
      for (const m of loc) {
        rooms.L = true;
        const src = m.posting_unknown && m.posting_src ? idsOf(m.src, m.posting_src) : m.src;
        marks.L.push({ id: m.ref, route: m.route, src, who: "other", k: `l:${m.ref}`, kind: "set", a: ms(m.starts_at), local: { body: m.body, time: m.time_text || SG.time.clock(ms(m.starts_at)) } });
      }
      /* results: a vote that has landed on a bill this desk follows, on the lane of the chamber that took it */
      for (const v of votes) {
        const at = ms(v.at);
        if (!at || at > now || SG.time.ymd(at) !== d.ymd) continue;
        const L = v.chamber === "S" || v.chamber === "H" ? v.chamber : "C";
        if (!rooms[L]) continue;
        if (safe(() => SG.db.followLevel(v.bill_ref), "Off") === "Off") continue;
        const r = String(v.result || ""), id = v.vote_id || v.id;
        const m = { id, route: v.route, src: v.src, who: whoOf(v.chamber), k: `v:${id}`, kind: "res", a: at, bill: v.bill, ref: v.bill_ref || v.bill, tone: r === "passed" ? "yea" : /fail|defeat|reject/.test(r) ? "nay" : "x" };
        marks[L].push(m);
        (bills[m.ref] = bills[m.ref] || []).push({ ...m, day: i, lane: L });
      }
      for (const L of ORDER) {
        if (rooms[L]) has[L] = true;
        for (const m of marks[L]) { count++; lo = Math.min(lo, m.a - t0); hi = Math.max(hi, (m.kind === "set" ? m.a + 30 * MIN : m.b || m.a) - t0); }
      }
      if (d.today) nowOff = now - t0;
      return { ymd: d.ymd, noon: d.noon, today: !!d.today, past: !!d.past, i, t0, marks, unknown: d.ymd > stateLast };
    });
    /* the axis: whole hours of the day, the same in every column, around what is known now */
    if (!isFinite(lo)) { lo = 9 * HOUR; hi = 17 * HOUR; }
    /* the clock is on the axis while it is within reach of the week's hours; a wall clock far outside them (Present
       mode late at night) does not stretch every day to midnight, and the playhead steps off */
    if (nowOff != null && nowOff >= lo - REACH && nowOff <= hi + REACH) { lo = Math.min(lo, nowOff - 15 * MIN); hi = Math.max(hi, nowOff + AHEAD); }
    const w0 = Math.floor(lo / HOUR) * HOUR;
    let w1 = Math.ceil(hi / HOUR) * HOUR;
    if (w1 - w0 < SPAN) w1 = w0 + SPAN;
    /* a followed bill's path: each result to its next, in the order they landed */
    const threads = [];
    for (const ref of Object.keys(bills)) {
      const rs = bills[ref].sort((a, b) => a.a - b.a);
      for (let j = 1; j < rs.length; j++) threads.push({ k: `${rs[j - 1].k}>${rs[j].k}`, from: rs[j - 1], to: rs[j] });
    }
    return { now, days, order: ORDER.filter((L) => has[L]), win: [w0, w1], count, threads, unknownSrc: idsOf(all) };
  };
  const sayOf = (m) => (m.kind === "res" ? SG.say.of("result", m.id, { bill: true }) : SG.say.of("met", m.id, { room: true }));
  const tipHtml = (n) => {
    const kind = n.dataset.kind, id = n.dataset.id;
    if (n._local) return `<span ${srcAttr(n._src)}>${esc(n._local.body)}</span> <span ${srcAttr(n._src)}>${esc(n._local.time)}</span>`;
    return kind === "res" ? SG.say("result", id, { bill: true }) : SG.say("met", id, { room: true });
  };

  /* ---------- markup ---------- */
  /* a place on a day's track: whole pixels once the track has a width, so a hairline tick, the playhead and a bar's
     ends stay crisp */
  const frac = (t, d, w) => (t - d.t0 - w[0]) / (w[1] - w[0]);
  const px = (t, d, w) => Math.round(frac(t, d, w) * d.W);
  const pos = (t, d, w) => (d.W ? `${px(t, d, w)}px` : `${(frac(t, d, w) * 100).toFixed(3)}%`);
  /* a mark's name is its whole sentence; when a result prints its short label beside it, the name starts with that label
     (WCAG 2.5.3) */
  const nameMark = (n) => {
    const lab = n.querySelector(".wl-rl");
    const shown = lab && !lab.classList.contains("wl-rl--off") && !n.closest(".wl--phone") ? lab.innerText.replace(/\s+/g, " ").trim() : "";
    const text = shown && !(n._say || "").includes(shown) ? `${shown}, ${n._say || ""}` : n._say || "";
    if (text && n.getAttribute("aria-label") !== text) n.setAttribute("aria-label", text);
  };
  const head = () => `<span class="wl-head">${ui.dot ? ui.dot() : ""}</span>`;
  /* every mark repeats a full-size row in the agenda below, so the marks stay out of the Tab order: keyboard users
     reach each meeting there, and the dense chart is the agenda's pointer shortcut (WCAG 2.5.8, Equivalent) */
  const markHtml = (m) => {
    const a = `${allow(m.route || "#/calendar") ? `href="${esc(m.route || "#/calendar")}" ` : ""}tabindex="-1" data-k="${esc(m.k)}" data-kind="${m.kind}" data-id="${esc(m.id)}" ${srcAttr(m.src)}`;
    if (m.kind === "bar") return `<a class="wl-m wl-bar" ${a}><span class="wl-fill"></span></a>`;
    if (m.kind === "set") return `<a class="wl-m wl-set" ${a}><span class="wl-fill"></span></a>`;
    if (m.kind === "open") return `<a class="wl-m wl-open" ${a}>${head()}</a>`;
    /* a result carries its bill and tally beside it where there is room (the whole sentence is its name on hover and focus) */
    return `<a class="wl-m wl-res wl-res--${m.tone}" ${a}><span class="wl-lamp"></span>` +
      `<span class="wl-rl wl-rl--off" aria-hidden="true"><span class="wl-rb" ${srcAttr(m.src)}>${esc(m.bill || "")}</span> ${SG.say("result", m.id, { form: "tile" }) || ""}</span></a>`;
  };
  const dayHtml = (d, order) =>
    `<div class="wl-day" data-ymd="${esc(d.ymd)}" style="grid-column:${d.i + 1}">` +
    `<button type="button" class="wl-dh" data-wl-day="${esc(d.ymd)}" data-i="${d.i}"></button>` +
    `<div class="wl-track"${d.today ? " data-wl-track" : ""}>` +
    `<div class="wl-lanes">${order.map((L) => `<div class="wl-lane" data-lane="${L}"></div>`).join("")}</div>` +
    `<div class="wl-axis" aria-hidden="true"></div>` +
    (d.today ? `<span class="wl-line" aria-hidden="true" data-ui></span><div class="wl-play"><span class="wl-flag"></span></div>` : "") +
    `</div></div>`;
  const create = () => {
    const root = SG.h(
      `<section class="wl wl--live" data-wl data-no-peek aria-label="The week's meetings by the clock">` +
      `<div class="wl-grid"></div><div class="wl-names" aria-hidden="true"></div>` +
      `<svg class="wl-threads" aria-hidden="true" data-ui></svg>` +
      `<div class="wl-tip" role="tooltip" hidden></div></section>`);
    const q = (s) => root.querySelector(s);
    const st = {
      root, slot: null, grid: q(".wl-grid"), names: q(".wl-names"), svg: q(".wl-threads"), tip: q(".wl-tip"),
      days: [], sig: "", win: null, now: null, painted: false, who: "all", cols: "",
      today: null, play: null, line: null, flag: null, track: null, paths: new Map(),
      offs: [], ro: null, glideT: 0, jumpT: 0, raf: 0, tipFor: null, focusK: null, past: null,
    };
    root.addEventListener("click", onClick);
    root.addEventListener("pointerover", onOver);
    root.addEventListener("pointermove", onHover);
    root.addEventListener("pointerout", onOut);
    root.addEventListener("focusin", onFocus);
    root.addEventListener("focusout", onBlur);
    document.addEventListener("pointerdown", onDocDown, true);
    st.offs.push(SG.on("tick", () => update()), SG.on("follows", () => update()), () => document.removeEventListener("pointerdown", onDocDown, true));
    if (window.ResizeObserver) {
      st.ro = new ResizeObserver(() => { cancelAnimationFrame(st.raf); st.raf = requestAnimationFrame(() => update()); });
      st.ro.observe(st.grid);
    }
    return st;
  };

  /* ---------- update in place ---------- */
  const glide = () => {
    S.root.classList.add("wl--glide");
    clearTimeout(S.glideT);
    S.glideT = setTimeout(() => S && S.root.classList.remove("wl--glide"), dur("dur-2") + 60);
  };
  const arrive = (n, m) => {
    if (!ui.anim) return;
    if (m.kind === "res") {
      /* a result lands: its mark springs in and one ring goes out from it */
      ui.anim(n.firstElementChild, [{ scale: ".2", opacity: 0 }, { scale: "1", opacity: 1 }], { dur: "dur-2", ease: "ease-spring", fill: "backwards" });
      const ring = SG.h(`<i class="wl-ring" aria-hidden="true"></i>`);
      n.appendChild(ring);
      const an = ui.anim(ring, [{ transform: "scale(1)", opacity: 0.7 }, { transform: "scale(3.2)", opacity: 0 }], { dur: "dur-3", ease: "ease-out", fill: "both" });
      if (an) an.onfinish = an.oncancel = () => ring.remove(); else ring.remove();
    } else if (m.kind !== "bar") ui.anim(n, [{ opacity: 0 }, { opacity: 1 }], { dur: "dur-1", ease: "ease-out", fill: "backwards" });
  };
  const offOf = (m) => S.who !== "all" && m.who !== S.who;
  const place = (n, m, d, win) => {
    n.hidden = m.a - d.t0 > win[1];
    n.style.left = pos(m.a, d, win);
    n._x = px(m.a, d, win);
    if (m.kind === "bar") {
      n.style.width = d.W ? `${Math.max(0, px(m.b, d, win) - px(m.a, d, win))}px` : `${(((m.b - m.a) / (win[1] - win[0])) * 100).toFixed(3)}%`;
      n.classList.toggle("wl-bar--live", !!m.live);
      n.classList.toggle("wl-bar--done", !m.live);
      const hd = n.querySelector(".wl-head");
      if (m.live && !hd) n.insertAdjacentHTML("beforeend", head());
      else if (!m.live && hd) hd.remove();
    }
    if (m.local) { n._local = m.local; n._src = m.src; }
    const text = m.local ? `${m.local.body} ${m.local.time}` : (sayOf(m) || {}).text || "";
    n._say = text;
    nameMark(n);
    /* the page's filter, in place: a mark outside it steps back and leaves the reading order */
    const off = offOf(m);
    if (n.classList.contains("wl-off") !== off) {
      n.classList.toggle("wl-off", off);
      if (off) { n.setAttribute("aria-hidden", "true"); if (S.tipFor === n) hideTip(); }
      else n.removeAttribute("aria-hidden");
    }
  };
  const build = (M) => {
    S.grid.innerHTML = M.days.map((d) => dayHtml(d, M.order)).join("");
    /* days the state record does not reach: one statement across them, in the calendar's own words */
    let run = null;
    const runs = [];
    for (const d of M.days) {
      if (d.unknown) { if (run) run[1] = d.i; else runs.push((run = [d.i, d.i])); } else run = null;
    }
    for (const r of runs) S.grid.insertAdjacentHTML("beforeend", `<p class="wl-unk" style="grid-column:${r[0] + 1} / ${r[1] + 2}">${ui.unknown ? ui.unknown(UNKNOWN, { src: M.unknownSrc }) : esc(UNKNOWN)}</p>`);
    S.names.innerHTML = M.order.map((L) => `<div class="wl-name" data-lane="${L}"><span data-ui>${esc(NAME[L])}</span></div>`).join("");
    S.days = [...S.grid.querySelectorAll(".wl-day")].map((el) => ({
      el, head: el.querySelector(".wl-dh"), track: el.querySelector(".wl-track"), axis: el.querySelector(".wl-axis"), hrs: new Map(), lane: {},
    }));
    S.days.forEach((ds) => { for (const L of M.order) ds.lane[L] = ds.el.querySelector(`.wl-lane[data-lane="${L}"]`); });
    const t = S.grid.querySelector("[data-wl-track]");
    S.track = t; S.play = t && t.querySelector(".wl-play"); S.line = t && t.querySelector(".wl-line"); S.flag = t && t.querySelector(".wl-flag");
    S.past = null; S.paths.forEach((p) => p.remove()); S.paths.clear();
    S.root.style.setProperty("--_n", String(M.order.filter((L) => STATE.includes(L)).length || 1));
  };
  const syncHead = (d, ds, now) => {
    const html = d.today
      ? SG.say("date", now, { src: SG.db.clock && SG.db.clock.src }) || `<span ${srcAttr(CLOCK)}>${esc(SG.time.date(now))}</span>`
      : `<span class="wl-dw" ${srcAttr(CLOCK)}>${esc(SG.time.day(d.noon))}</span> <span class="wl-dn" ${srcAttr(CLOCK)}>${esc(String(+d.ymd.slice(8)))}</span>`;
    if (ds.head._h !== html) {
      ds.head._h = html; ds.head.innerHTML = html;
      /* the name starts with the words on the button (WCAG 2.5.3), then the month the short head leaves out */
      const shown = ds.head.textContent.replace(/\s+/g, " ").trim(), month = new Date(SG.time.ms(d.noon)).toLocaleString("en-US", { month: "long", timeZone: "America/Chicago" });
      if (d.today || shown.includes(month)) ds.head.removeAttribute("aria-label");
      else ds.head.setAttribute("aria-label", `${shown}, ${month}`);
    }
    ds.el.toggleAttribute("data-today", d.today);
    ds.el.toggleAttribute("data-past", d.past);
    ds.el.toggleAttribute("data-unknown", d.unknown);
  };
  const syncMarks = (M, d, ds, win) => {
    for (const L of M.order) {
      const lane = ds.lane[L], have = new Map();
      for (const n of lane.children) have.set(n.dataset.k, n);
      for (const m of d.marks[L]) {
        let n = have.get(m.k);
        if (!n) { n = SG.h(markHtml(m)); lane.appendChild(n); place(n, m, d, win); if (S.painted) arrive(n, m); }
        else place(n, m, d, win);
        have.delete(m.k);
      }
      have.forEach((n) => { if (S.tipFor === n) hideTip(); n.remove(); });
    }
  };
  const syncAxis = (d, ds, win) => {
    const W = d.W, n = Math.round((win[1] - win[0]) / HOUR), pitch = W && n ? W / n : HOUR_PX;
    const every = Math.max(1, Math.ceil(LABEL_PX / pitch));
    const seen = new Set();
    for (let i = 0; i <= n; i++) {
      const off = win[0] + i * HOUR;
      let el = ds.hrs.get(off);
      if (!el) {
        el = SG.h(`<span class="wl-hr" data-ui><i class="wl-tick"></i><span class="wl-hrt">${esc(SG.time.clock(d.t0 + off))}</span></span>`);
        ds.axis.appendChild(el); ds.hrs.set(off, el);
        if (S.painted && ui.anim) ui.anim(el, [{ opacity: 0 }, { opacity: 1 }], { dur: "dur-2", ease: "ease-out", fill: "backwards" });
      }
      el.style.left = pos(d.t0 + off, d, win);
      el._x = px(d.t0 + off, d, win);
      /* labels count from noon, so every day names the same hours; a slim day keeps its edges clear of its neighbours */
      const major = (Math.round(off / HOUR) - 12) % every === 0 && (d.today || (i > 0 && i < n));
      el.classList.toggle("wl-hr--minor", !major);
      el.classList.toggle("wl-hr--off", !major && pitch < MINOR_PX);
      seen.add(off);
    }
    ds.hrs.forEach((el, off) => { if (!seen.has(off)) { el.remove(); ds.hrs.delete(off); } });
  };
  const syncPlay = (now, d, ds, win) => {
    if (!S.play) return;
    const x = px(now, d, win), left = pos(now, d, win), text = SG.time.clock(now);
    const out = now - d.t0 < win[0] || now - d.t0 > win[1];
    S.play.hidden = S.line.hidden = out;
    S.play.style.left = S.line.style.left = left;
    S.track.style.setProperty("--_now", out ? (now - d.t0 < win[0] ? "-100px" : "200%") : left);
    if (S.flag._t !== text) {
      S.flag._t = text;
      S.flag.innerHTML = `<span ${srcAttr(SG.db.clock && SG.db.clock.src)}>${esc(text)}</span>`;
    }
    /* the flag hangs under the line, centred, and stays inside its day; an hour label it would cover steps back */
    if (d.W) {
      const fw = S.flag.offsetWidth, inset = S.inset;
      const fl = clamp(x - fw / 2, -inset, Math.max(-inset, d.W + inset - fw));
      S.flag.style.translate = `${Math.round(fl - x)}px 0`;
      ds.hrs.forEach((el) => el.classList.toggle("wl-hr--mute", el._x > fl - HR_PAD && el._x < fl + fw + HR_PAD));
    }
  };
  /* a result's words: to the right of its mark; where that would cross the playhead or run out of the day, to the
     left; where neither fits, the tally alone on the left; where even that does not fit, the mark alone */
  const syncLabels = (M, win) => {
    if (S.phone) return;
    const nowX = S.today != null && M.days[S.today] ? px(M.now, M.days[S.today], win) : null;
    M.days.forEach((d, i) => {
      const ds = S.days[i];
      if (!d.W) return;
      for (const L of M.order) {
        const taken = [];
        if (i === 0) { const nm = S.names.querySelector(`[data-lane="${L}"] span`); if (nm) taken.push([-S.inset, nm.offsetWidth + LAB_GAP]); }
        const free = (a, b) => a >= -S.inset && b <= d.W + S.inset && !taken.some((t) => a < t[1] + LAB_GAP && b > t[0] - LAB_GAP) && (!d.today || nowX == null || b + LAB_GAP <= nowX);
        const res = [...ds.lane[L].querySelectorAll(".wl-res")].sort((a, b) => a._x - b._x);
        for (const n of res) {
          const lab = n.querySelector(".wl-rl");
          if (!lab) continue;
          let side = null;
          if (!n.classList.contains("wl-off") && !n.hidden) {
            lab.classList.remove("wl-rl--tally");
            const half = 4 + LAB_GAP, w = lab.offsetWidth;
            if (free(n._x + half, n._x + half + w)) side = "r";
            else if (free(n._x - half - w, n._x - half)) side = "l";
            else {
              lab.classList.add("wl-rl--tally");
              const w2 = lab.offsetWidth;
              if (free(n._x - half - w2, n._x - half)) side = "l";
              else if (free(n._x + half, n._x + half + w2)) side = "r";
              if (side) taken.push(side === "l" ? [n._x - half - w2, n._x - half] : [n._x + half, n._x + half + w2]);
            }
            if (side && !lab.classList.contains("wl-rl--tally")) taken.push(side === "l" ? [n._x - half - w, n._x - half] : [n._x + half, n._x + half + w]);
          }
          lab.classList.toggle("wl-rl--off", !side);
          lab.classList.toggle("wl-rl--l", side === "l");
          nameMark(n);
        }
      }
    });
  };
  /* a followed bill's path: a hairline from each of its results to the next, across the days and the lanes */
  const syncThreads = (M, win) => {
    const seen = new Set();
    const rr = S.root.getBoundingClientRect();
    /* a result's place, from the track and the lane (a mark may be mid-arrival, so its own box is not asked) */
    const at = (m) => {
      const ds = S.days[m.day], d = M.days[m.day], lane = ds && ds.lane[m.lane];
      const n = lane && [...lane.children].find((c) => c.dataset.k === m.k);
      if (!n || n.hidden || !d.W) return null;
      const tr = ds.track.getBoundingClientRect(), lr = lane.getBoundingClientRect();
      return { x: tr.left - rr.left + px(m.a, d, win), y: lr.top - rr.top + S.rail + 0.5, off: n.classList.contains("wl-off") };
    };
    if (!S.phone && rr.width) {
      for (const t of M.threads) {
        const a = at(t.from), b = at(t.to);
        if (!a || !b) continue;
        seen.add(t.k);
        let p = S.paths.get(t.k);
        const fresh = !p;
        if (!p) {
          p = document.createElementNS("http://www.w3.org/2000/svg", "path");
          p.setAttribute("class", "wl-thread"); p.setAttribute("pathLength", "1");
          S.svg.appendChild(p); S.paths.set(t.k, p);
        }
        const dx = (b.x - a.x) * 0.42;
        p.setAttribute("d", `M${a.x.toFixed(1)} ${a.y.toFixed(1)} C${(a.x + dx).toFixed(1)} ${a.y.toFixed(1)} ${(b.x - dx).toFixed(1)} ${b.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`);
        p.classList.toggle("wl-thread--off", a.off || b.off);
        /* a new result draws its thread from the last one */
        if (fresh && S.painted && ui.anim) ui.anim(p, [{ strokeDasharray: "1 1", strokeDashoffset: 1 }, { strokeDasharray: "1 1", strokeDashoffset: 0 }], { dur: dur("dur-3") * 2, ease: "ease-out", fill: "backwards" });
      }
    }
    S.paths.forEach((p, k) => { if (!seen.has(k)) { p.remove(); S.paths.delete(k); } });
  };
  const intro = () => {
    if (!ui.anim) return;
    const step = dur("wl-stagger");
    const all = [];
    S.days.forEach((ds) => all.push(...[...ds.el.querySelectorAll(".wl-m")].sort((a, b) => a._x - b._x)));
    all.forEach((n, i) => {
      if (n.dataset.kind === "bar") ui.anim(n, [{ clipPath: "inset(-12px 100% -12px -12px)" }, { clipPath: "inset(-12px -12px -12px -12px)" }], { dur: "dur-3", ease: "ease-out", delay: i * step, fill: "backwards" });
      else ui.anim(n, [{ opacity: 0, scale: ".6" }, { opacity: 1, scale: "1" }], { dur: "dur-2", ease: "ease-spring", delay: i * step + dur("dur-lamp"), fill: "backwards" });
    });
    /* the threads follow their marks, and the playhead settles last */
    const d = all.length * step + dur("dur-1");
    S.paths.forEach((p) => ui.anim(p, [{ strokeDasharray: "1 1", strokeDashoffset: 1 }, { strokeDasharray: "1 1", strokeDashoffset: 0 }], { dur: dur("dur-3") * 2, ease: "ease-out", delay: d, fill: "backwards" }));
    if (S.line) ui.anim(S.line, [{ transform: "scaleY(0)", opacity: 0 }, { transform: "scaleY(1)", opacity: 1 }], { dur: "dur-3", ease: "ease-out", delay: d, fill: "backwards" });
    if (S.flag) ui.anim(S.flag, [{ opacity: 0 }, { opacity: 1 }], { dur: "dur-2", ease: "ease-out", delay: d, fill: "backwards" });
  };
  const update = () => {
    if (!S || !S.root.isConnected) return false;
    const M = read(), has = M.count > 0;
    if (S.slot) S.slot.hidden = !has;
    S.root.hidden = !has;
    if (!has) return false;
    const first = !S.painted;
    S.phone = !(SG.shell && SG.shell.isDesk ? SG.shell.isDesk(S.root) : true);
    S.root.classList.toggle("wl--phone", S.phone);
    if (S.cols) S.grid.style.setProperty("--wl-cols", S.cols); else S.grid.style.removeProperty("--wl-cols");
    const sig = [M.order.join(""), M.days.map((d) => `${d.ymd}${d.today ? "t" : ""}${d.unknown ? "u" : ""}`).join(",")].join("|");
    if (sig !== S.sig) { S.sig = sig; build(M); }
    if (S.days.length !== M.days.length) return false;
    const win = M.win;
    const rescale = !!S.win && (win[0] !== S.win[0] || win[1] !== S.win[1]);
    const jump = S.now != null && Math.abs(M.now - S.now) > 2 * MIN;
    if (!first && (rescale || jump)) glide();
    S.win = win; S.now = M.now; S.M = M;
    S.today = M.days.findIndex((d) => d.today); if (S.today < 0) S.today = null;
    const cs = getComputedStyle(S.root);
    S.inset = parseFloat(cs.getPropertyValue("--_inset")) || 0;
    S.rail = parseFloat(cs.getPropertyValue("--_rail")) || 0;
    M.days.forEach((d, i) => { d.W = S.days[i].track.clientWidth || 0; });
    M.days.forEach((d, i) => {
      const ds = S.days[i];
      syncHead(d, ds, M.now);
      syncMarks(M, d, ds, win);
      syncAxis(d, ds, win);
      if (d.today) syncPlay(M.now, d, ds, win);
    });
    /* a lane with nothing to show under the page's filter steps back with its marks */
    for (const L of M.order) {
      const nm = S.names.querySelector(`[data-lane="${L}"]`);
      if (nm) nm.classList.toggle("wl-name--off", S.who !== "all" && !M.days.some((d) => d.marks[L].some((m) => !offOf(m))));
    }
    syncLabels(M, win);
    syncThreads(M, win);
    if (first) { S.painted = true; intro(); }
    return true;
  };

  /* ---------- a mark names itself on hover and focus, in the record's words ---------- */
  const showTip = (n, x) => {
    if (!S) return;
    const html = tipHtml(n);
    if (!html) return;
    if (S.tipFor !== n) { if (S.tipFor) S.tipFor.classList.remove("wl-m--tip"); S.tip.innerHTML = html; S.tip.hidden = false; S.tipFor = n; n.classList.add("wl-m--tip"); }
    const r = S.root.getBoundingClientRect(), tw = S.tip.offsetWidth, th = S.tip.offsetHeight;
    const mark = n.querySelector(".wl-fill, .wl-lamp, .wl-head") || n, b = mark.getBoundingClientRect();
    const cx = (x != null && n.dataset.kind === "bar" ? clamp(x, b.left, b.right) : b.left + b.width / 2) - r.left;
    S.tip.style.left = `${Math.round(clamp(cx - tw / 2, 0, Math.max(0, r.width - tw)))}px`;
    S.tip.style.top = `${Math.round(b.top - r.top - TIP_GAP - th)}px`;
  };
  function hideTip() { if (S && S.tipFor) { S.tipFor.classList.remove("wl-m--tip"); S.tipFor = null; S.tip.hidden = true; } }
  function onOver(e) { const n = e.pointerType === "mouse" && e.target.closest(".wl-m"); if (n) showTip(n, e.clientX); }
  function onHover(e) { const n = e.pointerType === "mouse" && e.target.closest(".wl-m"); if (n && S && S.tipFor === n) showTip(n, e.clientX); }
  function onOut(e) { const n = e.target.closest(".wl-m"); if (n && S && S.tipFor === n && !n.contains(e.relatedTarget)) hideTip(); }
  const keyOf = (el) => { const n = el.closest(".wl-m, .wl-dh"); return n ? (n.dataset.k ? `m:${n.dataset.k}` : `d:${n.dataset.wlDay}`) : null; };
  function onFocus(e) {
    const n = e.target.closest(".wl-m");
    if (n && n.matches(":focus-visible")) showTip(n);
    if (S) S.focusK = e.target.matches(":focus-visible") ? keyOf(e.target) : null;
  }
  function onBlur(e) {
    if (e.target.closest(".wl-m")) hideTip();
    if (S && e.relatedTarget) S.focusK = null;
  }
  function onDocDown() { if (S) S.focusK = null; }

  /* ---------- mount ---------- */
  SG.lane.weekline = {
    mount(slot, o = {}) {
      if (!slot) return;
      if (!S) S = create();
      S.slot = slot; S.who = o.who || "all"; S.cols = o.cols || ""; S.onDay = typeof o.onDay === "function" ? o.onDay : null;
      const moved = S.root.parentNode !== slot;
      if (moved) slot.appendChild(S.root);
      update();
      if (!moved) return;
      /* Calendar redraws every clock minute: a mark or a day name the keyboard was on keeps its focus */
      const lost = !document.activeElement || document.activeElement === document.body;
      if (lost && S.focusK) {
        const k = S.focusK, el = k[0] === "m" ? [...S.grid.querySelectorAll(".wl-m")].find((n) => n.dataset.k === k.slice(2)) : S.grid.querySelector(`[data-wl-day="${k.slice(2)}"]`);
        if (el && !el.classList.contains("wl-off")) el.focus({ preventScroll: true });
      }
    },
    unmount() {
      if (!S) return;
      const st = S;
      st.offs.forEach((off) => typeof off === "function" && off());
      if (st.ro) st.ro.disconnect();
      clearTimeout(st.glideT); clearTimeout(st.jumpT); cancelAnimationFrame(st.raf);
      st.root.remove();
      S = null;
    },
    /* for the shots and the console: the model the week line draws */
    model: read,
  };
})();
