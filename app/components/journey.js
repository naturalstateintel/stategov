/* journey lane component: a bill has a path (review/beauty/BRIEF3.md, "Lane journey").
   Loaded after core/shell.js and components/bill.js, before the surfaces.

   SG.lane.journey.paint(slot, m)   draw the path of bill model `m` in `slot`, or update it in place (the bill page calls
                                    it on first paint and at every beat that changes the record)
   SG.lane.journey.unmount()        drop it and its listeners (the bill page's cleanup)

   The drawing is a route: three hairline lanes (the chamber the bill began in, the other chamber, the Governor) and one
   line that runs along the first, crosses down to the second and down again to the third. The line is a hollow tube
   for the whole route and fills with ink as far as the record's finished steps go. A station is a tick on the line
   with its words over it; a floor vote is the day line's square on its point in the result's colour; the station the
   bill is at now is the live dot with the room's still beside it.

   Facts: the stations are SG.lane.bill.stops(m), word for word (name, meta, state, src), the same list the page's
   "Where it stands" draws. A station's link is the record's own: the roll call of its vote (L.voteFor), the hearing its
   step was recorded in (SG.db.events), the live room (L.watch). Nothing is composed here and nothing ahead is dated.
   One element lives for the whole visit; after the first paint every change is an update in place. */
(function () {
  "use strict";
  const SG = window.SG; if (!SG) return;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  /* a station's link into a feature walled off for this org: the station stays, as words with no link */
  const linkOk = (h) => (h && allow(h) && (!/^#\/(watch|onair|catchup)\b/.test(h) || can("watch")) && (!/^#\/hearings?\b/.test(h) || can("hearings")) ? h : "");
  const ui = SG.ui || {};
  SG.lane = SG.lane || {};
  const J = (SG.lane.journey = SG.lane.journey || {});

  const esc = SG.esc;
  const CH = { S: "Senate", H: "House" };   /* the lanes' names: interface words, as the day line's */
  const GOV = "Governor";
  const TITLE = "Where it stands";          /* the retired panel's own heading, kept as the piece's name */
  const WEEK = "This week";
  const SQUEEZE = 0.64;                     /* the tightest curve, as a share of --jy-turn, before the words step aside */
  const RUN = 4;                            /* px of straight line each side of a curve, so a station stands on the level */
  const db = (fn, d) => { try { const v = fn(); return v == null ? d : v; } catch (e) { return d; } };
  const P = () => SG.prov || window.__PROV__ || {};
  /* provenance exactly as the bill lane's tag(): resolving ids, never a generated one; interface words carry data-ui */
  const tag = (...xs) => {
    const p = P(), l = (ui.ids ? ui.ids(...xs) : []).filter((i) => (p[i] || {}).kind !== "generated");
    return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui";
  };
  const dur = (name) => { const v = ui.motion ? ui.motion(name) : 0; return typeof v === "number" ? v : 0; };
  /* the kit's own test: every --dur token reads 0 under reduced motion */
  const still = () => !(dur("dur-2") > 0);
  const anim = (el, frames, o) => (el && ui.anim ? ui.anim(el, frames, Object.assign({ fill: "backwards" }, o)) : null);
  const el$ = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };

  let S = null;

  /* ---------- the record at now ---------- */
  const read = (m) => {
    const B = SG.lane.bill;
    if (!m || !m.bill || !B || typeof B.stops !== "function") return null;
    const stops = db(() => B.stops(m), []);
    if (!stops.length) return null;
    const b = m.bill, a = b.chamber === "S" ? "S" : "H", z = a === "H" ? "S" : "H";
    const evs = db(() => SG.db.events({ bill: m.id }), []).filter((e) => e && !e.future && SG.clock.isPast(e.at));
    const watch = db(() => B.watch(m), null);
    const sts = stops.map((s, i) => {
      const lane = s.stage === "filed" || s.stage.slice(-2) === `_${a}` ? 0 : s.stage.slice(-2) === `_${z}` ? 1 : 2;
      const step = s.state === "done" ? (m.steps || []).find((x) => x.stage === s.stage) || null : null;
      const vote = step && /^passed_/.test(s.stage) ? db(() => B.voteFor(m, step), null) : null;
      const ev = step ? evs.find((e) => (e.src || []).some((x) => (step.src || []).includes(x))) || null : null;
      const hr = ev && ev.hearing ? db(() => SG.db.hearing(ev.hearing), null) : null;
      let kind = s.state === "now" ? "live" : s.state === "next" ? "next" : s.state === "done" ? "stop" : "todo";
      let href = "", name = s.name, win = "";
      if (kind === "live") {
        href = (watch && watch.href) || "";
        /* no still here: the media row right under the journey shows the same room, larger, with its way in */
      } else if (vote && (vote.result === "passed" || vote.result === "failed")) {
        kind = vote.result === "failed" ? "nay" : "yea";
        href = vote.route || "";
        /* a floor vote that failed is a step of the same stage: the stop takes the record's own line, never "Passed" */
        if (vote.result === "failed") name = step.label || (B.voteLine ? B.voteLine(vote) : name);
      } else if (hr && hr.route) href = hr.route;
      /* the step in the record's own words, when they say more than the station's name does */
      const more = step && step.label && step.label !== name ? step.label : "";
      const tip = more ? `<span class="jy-tip-w">${esc(more)}</span>${ui.time ? `<span class="jy-tip-t">${ui.time(step.at, { src: step.src })}</span>` : ""}` : "";
      return { i, stage: s.stage, state: s.state, kind, lane, name, meta: s.meta || "", src: s.src, href: linkOk(href), win, tip };
    });
    const now = sts.findIndex((s) => s.state === "now");
    const fill = sts.map((s) => s.state).lastIndexOf("done");
    const cur = now >= 0 ? now : fill;
    const days = db(() => B.days(m), []);
    const lit = days.filter((d) => d.lit && d.date <= SG.time.ymd(SG.clock.now())).map((d) => d.label);
    const week = days.length && ui.bars
      ? `<span class="jy-week-k">${esc(WEEK)}</span>${ui.bars(days, { labels: true, aria: `Steps recorded ${lit.join(", ") || "on no day"} this week` })}` : "";
    return { id: m.id, sts, fill, cur, lanes: [CH[a], CH[z], GOV], week, weekSrc: days.map((d) => d.src) };
  };
  J.read = read;

  /* ---------- markup ---------- */
  const markHTML = (s) => (s.kind === "live" ? `<i class="jy-mark jy-head" aria-hidden="true">${ui.dot ? ui.dot() : ""}</i>`
    : s.kind === "yea" || s.kind === "nay" ? `<i class="jy-mark jy-res" aria-hidden="true"><i class="jy-ring"></i><i class="jy-lamp"></i></i>`
    : `<i class="jy-mark jy-tick" aria-hidden="true"></i>`);
  const stHTML = (s, cur) => {
    const t = s.href ? "a" : "span";
    return `<${t} class="jy-st jy-st--${s.kind}${cur ? " jy-st--cur" : ""}"${s.href ? ` href="${esc(s.href)}"` : ""} data-stage="${esc(s.stage)}" data-state="${esc(s.state)}" data-i="${s.i}"${tag(s.src)}>` +
      markHTML(s) +
      `<span class="jy-flag"><span class="jy-lbl"><span class="jy-n">${esc(s.name)}</span> ${s.meta ? `<span class="jy-m">${esc(s.meta)}</span>` : ""}</span>` +
      `${s.win ? `<span class="jy-win">${s.win}</span>` : ""}</span></${t}>`;
  };
  const sigOf = (s, cur) => [s.kind, s.state, cur ? 1 : 0, s.name, s.meta, s.href, s.tip, s.win, (s.src || []).join(" ")].join("|");
  const leadHTML = (d) => {
    const s = d.sts[d.cur];
    if (!s) return "";
    return `<span class="jy-lead-in"${tag(s.src)}><span class="jy-lead-n">${esc(s.name)}</span> ${s.meta ? `<span class="jy-lead-m">${esc(s.meta)}</span>` : ""}</span>`;
  };

  const build = (d) => {
    const el = el$(
      `<section class="jy" data-jy="full" data-no-peek data-ui aria-label="${esc(TITLE)}">` +
      `<p class="jy-lead" data-jy-lead></p>` +
      `<div class="jy-body">` +
      `<div class="jy-labs" aria-hidden="true">${d.lanes.map((n) => `<span class="jy-lab" data-ui>${esc(n)}</span>`).join("")}</div>` +
      `<div class="jy-field">${d.lanes.map(() => `<i class="jy-lane" aria-hidden="true"></i>`).join("")}` +
      `<svg class="jy-svg" aria-hidden="true" focusable="false"><path class="jy-p jy-p--out"/><path class="jy-p jy-p--in"/><path class="jy-p jy-p--ink"/><path class="jy-p jy-p--probe"/></svg>` +
      `<div class="jy-sts"></div><span class="jy-week" data-jy-week></span><div class="jy-tip" hidden></div>` +
      `</div></div></section>`);
    const q = (s) => el.querySelector(s);
    return {
      el, id: d.id, field: q(".jy-field"), svg: q(".jy-svg"), out: q(".jy-p--out"), inn: q(".jy-p--in"), ink: q(".jy-p--ink"), probe: q(".jy-p--probe"),
      box: q(".jy-sts"), lead: q("[data-jy-lead]"), week: q("[data-jy-week]"), tip: q(".jy-tip"),
      sts: [], xs: null, W: 0, len: [], total: 0, fill: -1, first: true, laid: false, timers: [], offs: [], ro: null, raf: 0, weekKey: null, leadKey: null,
    };
  };

  /* ---------- geometry ---------- */
  const px = (cs, n) => parseFloat(cs.getPropertyValue(n)) || 0;
  const flagW = (s, inset) => { const f = s.el && s.el.querySelector(".jy-flag"); return f ? inset + f.offsetWidth : 0; };
  /* the stations' places: each lane's words clear the next station, a curve takes its run, and what room is left is
     shared out along the route. When the words cannot fit (a phone), the route keeps its shape and the words step aside */
  const layout = (force) => {
    const el = S.el;
    if (!S.field.clientWidth) return false;
    const was = el.getAttribute("data-jy");
    if (was !== "full") el.setAttribute("data-jy", "full");
    const cs = getComputedStyle(el);
    const gap = px(cs, "--jy-gap"), turn = px(cs, "--jy-turn"), inset = px(cs, "--jy-inset"), pad = px(cs, "--jy-pad");
    /* every station is measured in the leading label's face, so the places do not move when the bill moves on */
    S.sts.forEach((s) => s.el.classList.add("jy-st--cur"));
    let W = S.field.clientWidth;
    const w = S.sts.map((s) => flagW(s, inset));
    S.sts.forEach((s, i) => s.el.classList.toggle("jy-st--cur", i === S.cur));
    const n = S.sts.length;
    const fits = (xs) => S.sts.every((s, i) => xs[i] + w[i] <= W + 0.5 && (i === n - 1 || S.sts[i + 1].lane !== s.lane || xs[i + 1] - xs[i] >= w[i] + gap / 2));
    let xs = !force && S.xs && S.W === W && S.mode === "full" && fits(S.xs) ? S.xs : null;
    let mode = "full";
    if (!xs) {
      const run = (g, t) => { xs = []; let x = pad; S.sts.forEach((s, i) => { if (i) x += S.sts[i - 1].lane === s.lane ? w[i - 1] + g : t; xs[i] = x; }); return Math.max(...xs.map((v, i) => v + w[i])); };
      let right = run(gap, turn);
      if (right > W) {
        /* a little short of room: the gaps and the curves give way (to half a gap, to a tighter curve) before the words do */
        const tight = run(gap / 2, turn * SQUEEZE);
        const k = tight <= W ? (right - W) / Math.max(1, right - tight) : 1;
        right = run(gap - (gap / 2) * k, turn - turn * (1 - SQUEEZE) * k);
        if (right > W && tight <= W) right = run(gap / 2, turn * SQUEEZE);
      }
      if (right <= W) { const spare = W - right; xs = xs.map((v, i) => Math.round(v + (spare * i) / Math.max(1, n - 1))); }
      else { mode = "compact"; el.setAttribute("data-jy", mode); W = S.field.clientWidth; xs = S.sts.map((s, i) => Math.round(pad + (i * (W - 2 * pad)) / Math.max(1, n - 1))); }
    }
    const cs2 = mode === "full" ? cs : getComputedStyle(el);
    const laneH = px(cs2, "--_lane"), rail = px(cs2, "--_rail");
    const y = (lane) => lane * laneH + rail;
    let dd = ""; const pre = [];
    S.sts.forEach((s, i) => {
      const X = xs[i], Y = y(s.lane);
      if (!i) dd = `M${X} ${Y}`;
      else {
        const PX = xs[i - 1], PY = y(S.sts[i - 1].lane);
        if (PY === Y) dd += ` H${X}`;
        else { const r = Math.min(RUN, (X - PX) / 6), a0 = PX + r, a1 = X - r, mx = (a0 + a1) / 2; dd += ` H${a0} C${mx} ${PY} ${mx} ${Y} ${a1} ${Y} H${X}`; }
      }
      pre[i] = dd;
    });
    S.len = pre.map((p, i) => { if (!i) return 0; S.probe.setAttribute("d", p); return db(() => S.probe.getTotalLength(), 0); });
    S.total = S.len[n - 1] || 0;
    [S.out, S.inn, S.ink, S.probe].forEach((p) => p.setAttribute("d", dd));
    S.sts.forEach((s, i) => { s.el.style.left = `${xs[i]}px`; s.el.style.top = `${s.lane * laneH}px`; });
    /* the week's bars rest in the corner the route leaves empty; they step aside if a station's words reach it */
    if (S.week.firstChild) {
      const first = S.sts.filter((s) => s.lane === 0).map((s) => xs[s.i] + w[s.i]);
      S.week.hidden = mode !== "full" || Math.max(0, ...first) + gap > W - S.week.offsetWidth;
    }
    Object.assign(S, { xs, W, mode, laneH, rail, laid: true });
    return true;
  };
  const dash = (len) => `${Math.max(0, len)} ${S.total + 20}`;
  const setFill = (i) => {
    S.ink.style.display = i < 0 ? "none" : "";
    S.ink.style.strokeDasharray = dash(i < 0 ? 0 : S.len[i]);
  };

  /* ---------- motion ---------- */
  const later = (fn, ms) => { const t = setTimeout(fn, ms); S.timers.push(t); return t; };
  /* a station's mark arrives: the square springs in under one ring, a tick grows from the line */
  const markIn = (s, delay) => {
    const lamp = s.el.querySelector(".jy-lamp"), ring = s.el.querySelector(".jy-ring"), tick = s.el.querySelector(".jy-tick"), head = s.el.querySelector(".jy-head");
    if (lamp) anim(lamp, [{ scale: 0 }, { scale: 1 }], { dur: "dur-2", ease: "ease-spring", delay });
    if (ring) anim(ring, [{ scale: 1, opacity: 0.9 }, { scale: 3.2, opacity: 0 }], { dur: "dur-3", ease: "ease-out", delay });
    if (tick) anim(tick, [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { dur: "dur-2", ease: "ease-spring", delay });
    if (head) anim(head, [{ scale: 0 }, { scale: 1 }], { dur: "dur-2", ease: "ease-spring", delay });
  };
  /* when the line reaches station i on its way from f0 to f1 */
  const reach = (i, f0, f1, D) => {
    const a = f0 < 0 ? 0 : S.len[f0], b = S.len[f1];
    if (i <= f0 || b <= a) return 0;
    if (i > f1) return D;
    return Math.round((D * 0.64 * (S.len[i] - a)) / (b - a));
  };

  /* ---------- tip: a step in the record's own words, on hover and on keyboard focus, as the drawing's caption ---------- */
  const tipShow = (i) => {
    const s = S && S.sts[i];
    if (!s || !s.tip || S.mode !== "full" || !S.laid) return tipHide();
    S.tip.innerHTML = `<span${tag(s.src)}>${s.tip}</span>`;
    /* the caption stands in the corner the route leaves empty: on the last lane, left of where the line comes down to it */
    S.tip.style.maxWidth = `${Math.max(0, S.xs[S.xs.length - 3] - px(getComputedStyle(S.el), "--jy-gap"))}px`;
    S.tip.hidden = false;
    anim(S.tip, [{ opacity: 0 }, { opacity: 1 }], { dur: "dur-lamp", ease: "ease-out" });
  };
  const tipHide = () => { if (S && S.tip) S.tip.hidden = true; };
  const stOf = (e) => { const t = e.target && e.target.closest ? e.target.closest(".jy-st") : null; return t && !t.classList.contains("jy-st--ghost") ? t : null; };

  /* ---------- paint ---------- */
  const apply = (d) => {
    const first = S.first;
    const quiet = still();
    const f0 = S.fill, f1 = d.fill;
    const forward = !first && !quiet && f1 > f0;
    const D = dur("jy-draw");
    const changed = [];
    d.sts.forEach((s, i) => {
      const cur = i === d.cur, sig = sigOf(s, cur), old = S.sts[i];
      if (old && old.sig === sig) { Object.assign(old, s, { el: old.el, sig }); return; }
      const el = el$(stHTML(s, cur));
      if (old && old.el) {
        if (!first && !quiet) {
          /* the old words stay where they are until the new ones are due, then cross (nothing blanks, nothing jumps) */
          const g = old.el; g.classList.add("jy-st--ghost"); g.setAttribute("aria-hidden", "true"); g.removeAttribute("href");
          S.box.insertBefore(el, g.nextSibling);
          changed.push({ i, ghost: g });
        } else { S.box.replaceChild(el, old.el); }
      } else S.box.appendChild(el);
      S.sts[i] = Object.assign({}, s, { el, sig });
    });
    /* the lead (a phone names the station the bill is at in words) and the week's bars */
    const lead = leadHTML(d);
    if (lead !== S.leadKey) {
      S.leadKey = lead;
      const cur = d.sts[d.cur];
      if (forward && lead && S.lead.firstElementChild && S.len.length) {
        /* the words over the drawing change when the line gets there, not before: the same beat as the station under them */
        const lands = cur && d.cur > f0 && d.cur <= f1 && (cur.kind === "yea" || cur.kind === "nay");
        later(() => {
          if (!S || S.leadKey !== lead) return;
          S.lead.innerHTML = lead;
          const n = S.lead.firstElementChild;
          if (!n) return;
          if (lands) n.classList.add("jy-lead--land");
          anim(n, [{ opacity: 0 }, { opacity: 1 }], { dur: "dur-1", ease: "ease-out" });
        }, reach(Math.min(d.cur, f1), f0, f1, D));
      } else S.lead.innerHTML = lead;
    }
    if (d.week !== S.weekKey) {
      S.weekKey = d.week;
      S.week.innerHTML = d.week;
      const t = el$(`<i${tag(...d.weekSrc)}></i>`);
      S.week.removeAttribute("data-ui"); S.week.removeAttribute("data-src");
      [...t.attributes].forEach((x) => S.week.setAttribute(x.name, x.value));
    }
    S.cur = d.cur;
    if (!layout(false)) { S.fill = f1; return; }
    S.fill = f1;
    setFill(f1);
    tipHide();
    if (quiet) { changed.forEach((c) => c.ghost.remove()); S.first = false; return; }
    if (first) {
      /* first paint: the line draws to where the record stands and each mark it passes arrives with it */
      S.first = false;
      if (f1 > 0) anim(S.ink, [{ strokeDasharray: dash(0) }, { strokeDasharray: dash(S.len[f1]) }], { dur: D, ease: "ease-out" });
      S.sts.forEach((s, i) => { if (s.state === "done" || s.state === "now") markIn(s, reach(Math.min(i, Math.max(f1, 0)), -1, Math.max(f1, 0), D) + (i > f1 ? dur("dur-1") : 0)); });
      return;
    }
    if (forward) anim(S.ink, [{ strokeDasharray: dash(f0 < 0 ? 0 : S.len[f0]) }, { strokeDasharray: dash(S.len[f1]) }], { dur: D, ease: "ease-out" });
    changed.forEach(({ i, ghost }) => {
      const s = S.sts[i];
      const delay = forward ? reach(i, f0, f1, D) : 0;
      const landed = forward && i > f0 && i <= f1;
      anim(s.el, [{ opacity: 0 }, { opacity: 1 }], { dur: "dur-1", ease: "ease-out", delay });
      const out = anim(ghost, [{ opacity: 1 }, { opacity: 0 }], { dur: "dur-1", ease: "ease-out", delay, fill: "forwards" });
      later(() => ghost.remove(), delay + dur("dur-1") + 40);
      if (!out) ghost.remove();
      if (landed) {
        markIn(s, delay);
        if (s.kind === "yea" || s.kind === "nay") { s.el.style.setProperty("--_d", `${delay}ms`); s.el.classList.add("jy-st--land"); }
      }
    });
  };

  const relayout = () => {
    if (!S || !S.el.isConnected) return;
    const was = S.laid;
    if (!layout(true)) return;
    setFill(S.fill);
    tipHide();
    if (!was && S.first && S.data) { S.first = true; apply(S.data); }
  };

  J.paint = (slot, m) => {
    const d = slot ? read(m) : null;
    if (!d) { J.unmount(); return null; }
    if (S && S.id !== d.id) J.unmount();
    if (!S) {
      S = build(d);
      const el = S.el;
      const over = (e) => { const t = stOf(e); if (t) tipShow(+t.dataset.i); };
      const out = (e) => { const t = stOf(e); if (t && !(e.relatedTarget && t.contains(e.relatedTarget))) tipHide(); };
      el.addEventListener("pointerover", over);
      el.addEventListener("pointerout", out);
      el.addEventListener("focusin", over);
      el.addEventListener("focusout", out);
      if (window.ResizeObserver) {
        S.ro = new ResizeObserver(() => { if (!S) return; if (S.field.clientWidth === S.W && S.laid) return; cancelAnimationFrame(S.raf); S.raf = requestAnimationFrame(relayout); });
        S.ro.observe(S.field);
      }
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (S && S.el === el) relayout(); });
    }
    if (S.el.parentNode !== slot) slot.appendChild(S.el);
    S.data = d;
    apply(d);
    return S.el;
  };
  J.unmount = () => {
    if (!S) return;
    const s = S; S = null;
    if (s.ro) s.ro.disconnect();
    cancelAnimationFrame(s.raf);
    s.timers.forEach(clearTimeout);
    s.el.remove();
  };
})();
