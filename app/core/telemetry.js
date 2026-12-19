/* Privacy-clean first-party usage collector (W112B). Zero PII or input capture. */
(() => {
  "use strict";
  const W = window, D = document, SG = W.SG;
  if (!SG) return;
  const ST = new Set("today bills hearings watch calendar amendments people committees reports count team settings search upgrade study onboarding".split(" "));
  const PM = { bill: 1, hearing: 1, person: 1, legislator: "person", committee: 1, count: 1 };
  const AT = "track:trk act:act tab:nav sec:sec filter:flt sort:srt view:vw switch:sw".split(" ").map((x) => x.split(":"));
  const SEC = new Set("you what who still facts moments since up lists last docket day week prefile picks threads".split(" "));
  const CT = 'button,a,select,input,summary,[role="button"],[role="tab"],[role="switch"],[role="menuitem"]';
  const SD = "bills-f bills-s bills-clear cd menu-tab nav".split(" ");
  const CR = /^(?:sg-btn|bill-|bl-|hd-|td-|wt-|cal-|rp-|tm-|st-)/;
  const nm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9:._/-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  const cl = (n) => Math.max(0, Math.min(100, Math.round(n)));
  const op = (n) => !n?.closest || !!n.closest("[data-op],[data-hm]");
  const normalizeRoute = (h) => {
    const p = String(h ?? (location.hash || "#/today")).split("?")[0].replace(/^#?\/?/, "").replace(/\/+$/, "").toLowerCase();
    if (!p) return "#/today";
    const [a, b] = p.split("/");
    return !b ? (a === "plans" ? "#/upgrade" : ST.has(a) ? `#/${a}` : "#/other") : PM[a] ? `#/${PM[a] === 1 ? a : PM[a]}/:id` : "#/other";
  };
  const componentTarget = (el) => {
    let n = el && (el.nodeType === 1 ? el : el.parentElement);
    if (op(n)) return null;
    while (n && n !== D.body && n !== D.documentElement) {
      if (op(n)) return null;
      for (const [a, p] of AT) { const v = nm(n.getAttribute(`data-${a}`)); if (v && (a !== "sec" || SEC.has(v))) return { key: nm(`${p}:${v}`), el: n }; }
      if (n.matches(CT)) {
        const ac = nm(n.getAttribute("aria-controls"));
        if (ac) return { key: nm(`ctl:${ac}`), el: n };
        for (const d of SD) { const v = nm(n.getAttribute(`data-${d}`)); if (v) return { key: nm(`${d}:${v}`), el: n }; }
        const cs = [...n.classList].filter((x) => CR.test(x));
        const k = cs.length ? nm(cs.find((x) => x !== "sg-btn") || cs[0]) : "";
        if (k) return { key: k, el: n };
      }
      n = n.parentElement;
    }
    return null;
  };
  const componentKey = (el) => componentTarget(el)?.key || null;
  const active = () => {
    try {
      const g = W.SG_CONFIG || {}, a = SG.account;
      return !!(a?.id && a.operator !== true && !SG.auth?.isOperator?.() && (g.edition === "hosted" || g.telemetryEnabled === true) && (!navigator.webdriver || g.telemetryEnabled === true) && SG.platform?.base?.());
    } catch { return false; }
  };
  const mk = () => crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36);
  const sid = (() => { try { let s = sessionStorage.getItem("sg1:tel_sid"); if (!s) sessionStorage.setItem("sg1:tel_sid", (s = mk())); return s; } catch { return mk(); } })();
  let q = [], rt, hp, dw = 0, va = D.hidden ? 0 : Date.now(), sc = new Set(), ck = [], tk, ta = 0, rf = 0;
  const take = () => { const t = Date.now(); if (va) { dw += Math.max(0, t - va); va = D.hidden ? 0 : t; } const ms = dw; dw = 0; return ms; };
  const add = (e) => { if (active()) { q.push(e); if (q.length >= 20) flush(); } };
  const tok = () => SG.auth?.token?.({ activate: false }).then((t) => (t ? ((tk = t), (ta = Date.now()), t) : null)).catch(() => null);
  const post = (events, t, ka) => {
    const b = SG.platform?.base?.();
    if (!b || !t || !events.length) return;
    const viewport = innerWidth < 768 ? "mobile" : innerWidth < 1100 ? "tablet" : "desktop";
    try { fetch(`${b}/telemetry/batch`, { method: "POST", keepalive: !!ka, credentials: "omit", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, body: JSON.stringify({ session_id: sid, viewport, events }) }).catch(() => {}); } catch {}
  };
  const flush = (sync) => {
    if (!q.length || !active()) return void (q = []);
    const b = q.splice(0, 50);
    if (sync && tk && Date.now() - ta < 45000) return post(b, tk, true);
    tok()?.then((t) => t && active() && post(b, t, !!sync));
  };
  const leave = (sync) => { if (!rt) return; const ms = take(); if (ms > 0) add({ type: "page_leave", route: rt, dwell_ms: ms }); flush(sync); };
  const onScroll = () => {
    if (rf) return;
    rf = requestAnimationFrame(() => {
      rf = 0;
      if (!rt || rt === "#/onboarding" || !active()) return;
      const s = D.querySelector("[data-scroll-root]"), d = D.documentElement;
      const p = s && s.scrollHeight > s.clientHeight + 20 ? (s.scrollTop + s.clientHeight) / s.scrollHeight * 100 : d.scrollHeight > innerHeight + 20 ? (scrollY + innerHeight) / d.scrollHeight * 100 : 0;
      for (const m of [25, 50, 75, 100]) if (p >= m && !sc.has(m)) { sc.add(m); add({ type: "scroll", route: rt, scroll_pct: m }); }
    });
  };
  const on = (o, e, f, p) => o.addEventListener(e, f, p);
  SG.on("route", () => {
    const p = String(location.hash || "#/today").split("?")[0], nx = normalizeRoute(p);
    if (rt && p !== hp) add({ type: "page_leave", route: rt, dwell_ms: take() });
    if (p !== hp) { rt = nx; hp = p; dw = 0; va = D.hidden ? 0 : Date.now(); sc = new Set(); ck = []; add({ type: "page_view", route: rt }); }
  });
  on(D, "click", (e) => {
    // Setup contains private client and policy choices. Measure visits and time only.
    if (!active() || rt === "#/onboarding" || normalizeRoute() === "#/onboarding") return;
    const hit = componentTarget(e.target);
    if (!hit && !e.target?.closest?.(CT)) return;
    const r = hit?.el?.getBoundingClientRect?.(), ok = r?.width > 0 && r?.height > 0;
    const ev = { type: "click", route: rt || normalizeRoute(), x_pct: cl(ok ? (e.clientX - r.left) / r.width * 100 : e.clientX / Math.max(1, innerWidth) * 100), y_pct: cl(ok ? (e.clientY - r.top) / r.height * 100 : e.clientY / Math.max(1, innerHeight) * 100) };
    if (hit?.key) ev.component = hit.key;
    add(ev);
    const now = Date.now();
    ck = ck.filter((c) => now - c.t <= 1500 && Math.hypot(e.clientX - c.x, e.clientY - c.y) <= 40);
    ck.push({ t: now, x: e.clientX, y: e.clientY });
    if (ck.length >= 3) { add({ ...ev, type: "rage_click" }); ck = []; }
  }, true);
  on(W, "scroll", onScroll, { passive: true });
  on(D, "scroll", (e) => e.target?.matches?.("[data-scroll-root]") && onScroll(), { passive: true, capture: true });
  on(D, "visibilitychange", () => (D.hidden ? leave(true) : (va = Date.now())));
  on(W, "pagehide", () => leave(true));
  setInterval(() => flush(), 15000);
  setTimeout(() => active() && tok(), 400);
  SG.telemetry = { normalizeRoute, componentKey, componentTarget, active, flush: () => flush() };
})();
