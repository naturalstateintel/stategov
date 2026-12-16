/* Operator bundle: usage rankings dashboard + live in-app heatmap overlay (Wave 112B).
   Loaded exclusively via DESK_BUNDLE in core/auth.js for verified operators only. */
(() => {
  "use strict";
  const SG = window.SG;
  if (!SG || SG._opAnalytics) return;
  const { ui, esc } = SG;
  const active = () => SG.auth?.isOperator?.() === true;
  if (!active()) return;

  const num = (n) => Number(n || 0).toLocaleString("en-US");
  const pct = (n) => `${Math.round(Number(n || 0))}%`;
  const dwell = (ms) => {
    const s = Math.max(0, Math.round(Number(ms || 0) / 1000));
    if (s < 60) return `${s}s`;
    return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  };
  const TIER_LABEL = { all: "All tiers", free: "Free", pro: "Pro", enterprise: "Enterprise" };
  const tierLabel = (t) => TIER_LABEL[String(t || "").toLowerCase()] || String(t || "Other");
  const isStaticRoute = (r) => typeof r === "string" && r.startsWith("#/") && !r.includes("/:") && r !== "#/other";
  const currentRoute = () => SG.telemetry?.normalizeRoute?.(location.hash) || "#/today";

  let host = null;
  const S = {
    days: 30, tier: "all", org_id: "", viewport: "all",
    pageSort: "desc", compSort: "desc", compRoute: "",
    st: "idle", err: "", summary: null, knownOrgs: [], reqSeq: 0,
  };
  const H = {
    on: false, route: "", st: "idle", data: null, reqSeq: 0,
    canvas: null, badges: null, hud: null,
    unsubRoute: null, onScroll: null, onResize: null, themeObs: null, raf: 0,
  };

  const orgInfo = (id) => S.knownOrgs.find((o) => o.org_id === id) || S.summary?.orgs?.find((o) => o.org_id === id) || null;
  const orgLabel = (id) => (id ? (orgInfo(id)?.org_name || id) : "All orgs");
  const mergeOrgs = (list) => {
    if (!Array.isArray(list)) return;
    if (!S.org_id) { S.knownOrgs = list.slice(); return; }
    const byId = new Map(S.knownOrgs.map((o) => [o.org_id, o]));
    for (const o of list) if (o?.org_id) byId.set(o.org_id, o);
    S.knownOrgs = [...byId.values()];
  };

  const queryParams = (extra = {}) => {
    const q = new URLSearchParams();
    q.set("days", String(S.days));
    q.set("tier", S.tier);
    if (S.org_id) q.set("org_id", S.org_id);
    q.set("viewport", S.viewport);
    for (const [k, v] of Object.entries(extra)) q.set(k, String(v));
    return q.toString();
  };

  const loadSummary = async () => {
    if (!active()) return;
    const seq = ++S.reqSeq;
    S.st = "loading";
    S.err = "";
    host?.paint?.();
    const r = await SG.platform.get(`/admin/analytics/summary?${queryParams()}`, { timeout: 10000 });
    if (seq !== S.reqSeq) return;
    if (!r.ok || !r.body || typeof r.body !== "object") {
      S.st = "error";
      S.err = r.status === 403 ? "Admin access is required for usage analytics." : "Usage analytics did not load.";
      host?.paint?.();
      return;
    }
    S.summary = r.body;
    S.st = "ok";
    mergeOrgs(r.body.orgs);
    host?.paint?.();
  };
  const ensureLoaded = () => { if (S.st === "idle") loadSummary(); };

  /* ---------- sparkline SVG ---------- */
  const sparklineHTML = (trend) => {
    const rows = Array.isArray(trend) ? trend : [];
    if (!rows.length) return "";
    const W = 320, Hh = 64, padX = 4, padY = 6;
    const maxV = Math.max(1, ...rows.map((d) => Math.max(Number(d.views || 0), Number(d.clicks || 0))));
    const xAt = (i) => (rows.length === 1 ? W / 2 : padX + (i / (rows.length - 1)) * (W - padX * 2));
    const yAt = (v) => Hh - padY - (Number(v || 0) / maxV) * (Hh - padY * 2);
    const vPts = rows.map((d, i) => `${xAt(i).toFixed(1)},${yAt(d.views).toFixed(1)}`);
    const cPts = rows.map((d, i) => `${xAt(i).toFixed(1)},${yAt(d.clicks).toFixed(1)}`);
    const area = rows.length === 1
      ? `M${padX},${Hh - padY} L${W - padX},${Hh - padY} Z`
      : `M${xAt(0).toFixed(1)},${Hh - padY} L${vPts.join(" L")} L${xAt(rows.length - 1).toFixed(1)},${Hh - padY} Z`;
    const first = rows[0]?.day || "", last = rows[rows.length - 1]?.day || "";
    const peakV = Math.max(0, ...rows.map((d) => Number(d.views || 0)));
    return `<section class="ua-card ua-trend" aria-label="Daily activity">` +
      `<div class="ua-card-h"><h3 class="ua-h">Daily activity</h3>` +
      `<span class="ua-leg"><i class="ua-leg-v" aria-hidden="true"></i>Views<i class="ua-leg-c" aria-hidden="true"></i>Clicks</span></div>` +
      `<svg class="ua-spark" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Daily views and clicks from ${esc(first)} to ${esc(last)}, peak ${num(peakV)} views">` +
      `<line class="ua-spark-grid" x1="${padX}" y1="${padY}" x2="${W - padX}" y2="${padY}"/>` +
      `<line class="ua-spark-grid" x1="${padX}" y1="${(Hh / 2).toFixed(1)}" x2="${W - padX}" y2="${(Hh / 2).toFixed(1)}"/>` +
      `<line class="ua-spark-grid" x1="${padX}" y1="${Hh - padY}" x2="${W - padX}" y2="${Hh - padY}"/>` +
      `<path class="ua-spark-area" d="${area}"/>` +
      `<polyline class="ua-spark-views" points="${vPts.join(" ")}"/>` +
      `<polyline class="ua-spark-clicks" points="${cPts.join(" ")}"/>` +
      `</svg>` +
      `<div class="ua-trend-foot"><span>${esc(first)}</span><span>Peak ${num(peakV)} views</span><span>${esc(last)}</span></div></section>`;
  };

  /* ---------- Usage tab renderer ---------- */
  const filterBarHTML = () => {
    const orgs = S.knownOrgs.length ? S.knownOrgs : (S.summary?.orgs || []);
    const orgOpts = `<option value="">All orgs</option>` + orgs.map((o) =>
      `<option value="${esc(o.org_id)}"${S.org_id === o.org_id ? " selected" : ""}>${esc(o.org_name)} (${esc(tierLabel(o.tier))} · ${num(o.active_users)}u)</option>`
    ).join("");
    const activeOrg = S.org_id ? orgInfo(S.org_id) : null;
    return `<div class="ua-filters">` +
      `<div class="ua-f-top">` +
      `<div class="op-seg" role="group" aria-label="Time window">` +
      [7, 30, 90].map((d) => `<button type="button" data-ua="days" data-v="${d}" aria-pressed="${S.days === d}">${d}d</button>`).join("") +
      `</div>` +
      ui.button("Refresh usage", { kind: "quiet", size: "s", iconOnly: true, icon: "again", attrs: `data-ua="refresh"${S.st === "loading" ? " disabled" : ""}` }) +
      `</div>` +
      `<div class="ua-f-sels">` +
      `<select class="sg-input ua-sel" data-ua-f="tier" aria-label="Tier">` +
      [["all", "All tiers"], ["free", "Free"], ["pro", "Pro"], ["enterprise", "Enterprise"]].map(([v, l]) =>
        `<option value="${v}"${S.tier === v ? " selected" : ""}>${l}</option>`
      ).join("") + `</select>` +
      `<select class="sg-input ua-sel" data-ua-f="org_id" aria-label="Organization">${orgOpts}</select>` +
      `<select class="sg-input ua-sel" data-ua-f="viewport" aria-label="Viewport">` +
      [["all", "All sizes"], ["desktop", "Desktop"], ["tablet", "Tablet"], ["mobile", "Mobile"]].map(([v, l]) =>
        `<option value="${v}"${S.viewport === v ? " selected" : ""}>${l}</option>`
      ).join("") + `</select></div>` +
      (S.org_id ? `<div class="ua-scope"><span class="ua-scope-t">Org: <b>${esc(orgLabel(S.org_id))}</b>${activeOrg?.tier ? ` · ${esc(tierLabel(activeOrg.tier))}` : ""}</span>` +
        `<button type="button" class="ua-clear" data-ua="clear-org">Clear org</button></div>` : "") +
      `</div>`;
  };

  const kpiHTML = (totals) => {
    const t = totals || {};
    const rage = Number(t.total_rage_clicks || 0);
    const items = [
      ["Active users", num(t.active_users), false],
      ["Active orgs", num(t.active_orgs), false],
      ["Page views", num(t.total_views), false],
      ["Clicks", num(t.total_clicks), false],
      ["Rage clicks", num(rage), rage > 0],
      ["Median dwell", dwell(t.median_dwell_ms), false],
    ];
    return `<div class="ua-kpis" aria-label="Usage summary">` +
      items.map(([k, v, alert]) => `<div class="ua-kpi"${alert ? ' data-alert="1"' : ""}><span class="ua-kpi-k">${k}</span><b class="ua-kpi-v">${esc(v)}</b></div>`).join("") +
      `</div>`;
  };

  const pagesHTML = (pages) => {
    const list = Array.isArray(pages) ? [...pages] : [];
    const maxV = Math.max(1, ...list.map((p) => Number(p.views || 0)));
    list.sort((a, b) => {
      const av = Number(a.views || 0), bv = Number(b.views || 0);
      const ac = Number(a.clicks || 0), bc = Number(b.clicks || 0);
      const cmp = S.pageSort === "asc" ? (av - bv || ac - bc) : (bv - av || bc - ac);
      return cmp || String(a.label || a.route).localeCompare(String(b.label || b.route));
    });
    const cur = currentRoute();
    const rows = !list.length ? `<p class="op-meta">No pages in this window.</p>` : `<ul class="ua-list" data-ua-pages>` + list.map((p) => {
      const views = Number(p.views || 0), clicks = Number(p.clicks || 0), rage = Number(p.rage_clicks || 0);
      const w = views ? Math.max(2, Math.round((views / maxV) * 100)) : 0;
      const canHm = isStaticRoute(p.route) || p.route === cur;
      return `<li class="ua-row" data-route="${esc(p.route)}" data-unused="${views === 0 ? 1 : 0}">` +
        `<div class="ua-row-head"><div class="ua-row-id"><b>${esc(p.label || p.route)}</b><span class="ua-route">${esc(p.route)}</span>` +
        (views === 0 ? `<span class="ua-badge ua-badge--warn">Unused</span>` : "") + `</div>` +
        `<button type="button" class="ua-hm-btn" data-ua="open-hm" data-route="${esc(p.route)}"${canHm ? "" : ' disabled title="Open a matching page first"'}>Heatmap</button></div>` +
        `<div class="ua-bar" aria-hidden="true"><i style="width:${w}%"></i></div>` +
        `<div class="ua-metrics">` +
        `<span><b>${num(views)}</b> views</span>` +
        `<span><b>${pct(p.adoption_pct)}</b> adopt</span>` +
        `<span><b>${dwell(p.median_dwell_ms)}</b> dwell</span>` +
        `<span><b>${num(clicks)}</b> clicks</span>` +
        (rage > 0 ? `<span class="ua-rage"><b>${num(rage)}</b> rage</span>` : `<span><b>0</b> rage</span>`) +
        `</div></li>`;
    }).join("") + `</ul>`;
    return `<section class="ua-sec" aria-label="Pages ranking"><div class="ua-sec-h"><h3 class="ua-h">Pages</h3>` +
      `<div class="op-seg" role="group" aria-label="Sort pages">` +
      `<button type="button" data-ua="page-sort" data-v="desc" aria-pressed="${S.pageSort === "desc"}">Most viewed</button>` +
      `<button type="button" data-ua="page-sort" data-v="asc" aria-pressed="${S.pageSort === "asc"}">Least viewed</button>` +
      `</div></div>${rows}</section>`;
  };

  const componentsHTML = (comps) => {
    const all = Array.isArray(comps) ? comps : [];
    const routes = [...new Set(all.map((c) => c.route).filter(Boolean))].sort();
    const filtered = S.compRoute ? all.filter((c) => c.route === S.compRoute) : all.slice();
    const maxC = Math.max(1, ...filtered.map((c) => Number(c.clicks || 0)));
    filtered.sort((a, b) => {
      const ac = Number(a.clicks || 0), bc = Number(b.clicks || 0);
      const cmp = S.compSort === "asc" ? (ac - bc) : (bc - ac);
      return cmp || String(a.component).localeCompare(String(b.component));
    });
    const rows = !filtered.length ? `<p class="op-meta">No component clicks in this window.</p>` : `<ul class="ua-list" data-ua-comps>` + filtered.slice(0, 30).map((c) => {
      const clicks = Number(c.clicks || 0), rage = Number(c.rage_clicks || 0);
      const w = clicks ? Math.max(2, Math.round((clicks / maxC) * 100)) : 0;
      return `<li class="ua-row" data-comp="${esc(c.component)}">` +
        `<div class="ua-row-head"><div class="ua-row-id"><code class="ua-code">${esc(c.component)}</code><span class="ua-route">${esc(c.route)}</span></div>` +
        `<span class="ua-c-nums"><b>${num(clicks)}</b> · ${num(c.unique_users)}u${rage > 0 ? ` · <span class="ua-rage">${num(rage)} rage</span>` : ""}</span></div>` +
        `<div class="ua-bar" aria-hidden="true"><i style="width:${w}%"></i></div></li>`;
    }).join("") + `</ul>`;
    const routeSel = routes.length > 1
      ? `<select class="sg-input ua-sel ua-sel--sm" data-ua-f="compRoute" aria-label="Filter components by page"><option value="">All pages</option>` +
        routes.map((r) => `<option value="${esc(r)}"${S.compRoute === r ? " selected" : ""}>${esc(r)}</option>`).join("") + `</select>`
      : "";
    return `<section class="ua-sec" aria-label="Components ranking"><div class="ua-sec-h"><h3 class="ua-h">Components</h3>` +
      `<div class="ua-sec-r">${routeSel}<div class="op-seg" role="group" aria-label="Sort components">` +
      `<button type="button" data-ua="comp-sort" data-v="desc" aria-pressed="${S.compSort === "desc"}">Most clicked</button>` +
      `<button type="button" data-ua="comp-sort" data-v="asc" aria-pressed="${S.compSort === "asc"}">Least clicked</button>` +
      `</div></div></div>${rows}</section>`;
  };

  const orgsHTML = (orgs) => {
    if (S.org_id) return "";
    const list = Array.isArray(orgs) ? [...orgs].sort((a, b) => Number(b.views || 0) - Number(a.views || 0)) : [];
    if (!list.length) return "";
    return `<section class="ua-sec" aria-label="Organizations breakdown"><div class="ua-sec-h"><h3 class="ua-h">Organizations</h3><span class="op-meta">${list.length} active</span></div>` +
      `<ul class="ua-list" data-ua-orgs>` + list.map((o) => {
        const rage = Number(o.rage_clicks || 0);
        return `<li><button type="button" class="ua-org-row" data-ua="pick-org" data-org-id="${esc(o.org_id)}">` +
          `<div class="ua-row-head"><div class="ua-row-id"><b>${esc(o.org_name)}</b><span class="ua-badge">${esc(tierLabel(o.tier))}</span></div>` +
          `<span class="ua-route">${esc(o.top_route || "")}</span></div>` +
          `<div class="ua-metrics"><span><b>${num(o.active_users)}</b> users</span><span><b>${num(o.views)}</b> views</span><span><b>${num(o.clicks)}</b> clicks</span>` +
          (rage > 0 ? `<span class="ua-rage"><b>${num(rage)}</b> rage</span>` : `<span><b>0</b> rage</span>`) +
          `</div></button></li>`;
      }).join("") + `</ul></section>`;
  };

  const frictionHTML = (friction) => {
    const list = Array.isArray(friction) ? [...friction].sort((a, b) => Number(b.rage_clicks || 0) - Number(a.rage_clicks || 0)) : [];
    const cur = currentRoute();
    const body = !list.length ? `<p class="op-meta">No rage clicks in this window.</p>` : `<ul class="ua-list" data-ua-friction>` + list.map((f) => {
      const canHm = isStaticRoute(f.route) || f.route === cur;
      return `<li class="ua-row ua-row--fr"><div class="ua-row-head"><div class="ua-row-id"><code class="ua-code">${esc(f.component || "page")}</code>` +
        `<span class="ua-route">${esc(f.route)}</span></div>` +
        `<div class="ua-fr-r"><span class="ua-badge ua-badge--rage">${num(f.rage_clicks)} rage · ${num(f.unique_users)}u</span>` +
        (canHm ? `<button type="button" class="ua-hm-btn" data-ua="open-hm" data-route="${esc(f.route)}">Heatmap</button>` : "") +
        `</div></div></li>`;
    }).join("") + `</ul>`;
    return `<section class="ua-sec" aria-label="Friction radar"><div class="ua-sec-h"><h3 class="ua-h">Friction radar</h3></div>${body}</section>`;
  };

  const renderTab = () => {
    const head = filterBarHTML();
    if (S.st === "idle") { ensureLoaded(); return head + `<div class="op-empty" aria-busy="true"><b>Loading usage analytics</b></div>`; }
    if (S.st === "loading" && !S.summary) return head + `<div class="op-empty" aria-busy="true"><b>Loading usage analytics</b></div>`;
    if (S.st === "error" && !S.summary) return head + `<div class="op-empty"><b>${esc(S.err || "Usage analytics did not load")}</b>${ui.button("Try again", { kind: "secondary", size: "s", icon: "again", attrs: 'data-ua="refresh"' })}</div>`;
    const d = S.summary || {};
    return `<div class="ua-wrap"${S.st === "loading" ? ' data-loading="1"' : ""}>` +
      head + kpiHTML(d.totals) + sparklineHTML(d.daily_trend) + pagesHTML(d.pages) + componentsHTML(d.components) + orgsHTML(d.orgs) + frictionHTML(d.friction) + `</div>`;
  };

  /* ---------- Live in-app heatmap overlay ---------- */
  const SCAN_SEL = '[data-track],[data-act],[data-tab],[data-sec],[data-filter],[data-sort],[data-view],[data-switch],button,a,select,input,[role="button"],[role="tab"],[role="switch"]';
  const TRACKED_SEL = '#view [data-sec],#view [data-track],#view [data-act],#view [data-filter],#view [data-sort],#view [data-view],#view [data-switch]';

  const visibleRect = (el) => {
    if (!el || !el.isConnected || el.closest("[data-op],[data-hm],.sg-layer")) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return null;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) return null;
    return r;
  };

  const readColors = () => {
    const cs = getComputedStyle(document.documentElement);
    const get = (k) => cs.getPropertyValue(k).trim();
    return { cool: get("--hm-cool"), warm: get("--hm-warm"), hot: get("--hm-hot"), core: get("--hm-core"), zero: get("--hm-zero") };
  };

  const drawBlob = (ctx, cx, cy, rad, intensity, c) => {
    if (!Number.isFinite(cx) || !Number.isFinite(cy) || !c.hot || !c.zero) return;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    if (intensity >= 0.72) {
      g.addColorStop(0, c.core);
      g.addColorStop(0.28, c.hot);
      g.addColorStop(0.62, c.warm);
      g.addColorStop(0.86, c.cool);
      g.addColorStop(1, c.zero);
    } else if (intensity >= 0.35) {
      g.addColorStop(0, c.hot);
      g.addColorStop(0.45, c.warm);
      g.addColorStop(0.8, c.cool);
      g.addColorStop(1, c.zero);
    } else {
      g.addColorStop(0, c.warm);
      g.addColorStop(0.55, c.cool);
      g.addColorStop(1, c.zero);
    }
    ctx.save();
    ctx.globalAlpha = Math.max(0.32, Math.min(0.92, 0.34 + intensity * 0.56));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const drawHeatmap = () => {
    H.raf = 0;
    if (!H.on || !H.canvas || !H.badges) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = innerWidth, h = innerHeight;
    H.canvas.width = Math.round(w * dpr);
    H.canvas.height = Math.round(h * dpr);
    const ctx = H.canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    H.badges.innerHTML = "";
    const d = H.data;
    if (!d) return;

    const colors = readColors();
    const comps = Array.isArray(d.components) ? d.components : [];
    const pagePts = Array.isArray(d.page_points) ? d.page_points : [];
    const maxClicks = Math.max(1, ...comps.map((c) => Number(c.clicks || 0)));
    const maxPagePt = Math.max(1, ...pagePts.map((p) => Number(p.count || 0)));

    /* Viewport fallback blobs first (so anchored component heat sits crisply on top) */
    for (const pt of pagePts) {
      const cx = (Math.max(0, Math.min(100, Number(pt.x_pct || 0))) / 100) * w;
      const cy = (Math.max(0, Math.min(100, Number(pt.y_pct || 0))) / 100) * h;
      const inten = Math.min(1, Math.sqrt(Number(pt.count || 1) / maxPagePt)) * 0.65;
      drawBlob(ctx, cx, cy, 48, inten, colors);
    }

    /* Map visible DOM elements via SG.telemetry.componentTarget(el) */
    const viewRoot = document.getElementById("view");
    const byKey = new Map();
    const seenEl = new Set();
    if (SG.telemetry?.componentTarget) {
      for (const el of document.querySelectorAll(SCAN_SEL)) {
        const hit = SG.telemetry.componentTarget(el);
        if (!hit || !hit.key || !hit.el || seenEl.has(hit.el)) continue;
        seenEl.add(hit.el);
        const rect = visibleRect(hit.el);
        if (!rect) continue;
        const inView = !!(viewRoot && viewRoot.contains(hit.el));
        const cur = byKey.get(hit.key);
        if (!cur || (inView && !cur.inView)) byKey.set(hit.key, { el: hit.el, rect, inView });
      }
    }

    const placed = [];
    const placeBadge = (left, top, cls, text, attrs = "") => {
      let x = Math.max(6, Math.min(w - 78, Math.round(left)));
      let y = Math.max(6, Math.min(h - 28, Math.round(top)));
      for (let i = 0; i < 4; i++) {
        if (!placed.some((p) => Math.abs(p.x - x) < 54 && Math.abs(p.y - y) < 20)) break;
        y = Math.min(h - 28, y + 22);
      }
      placed.push({ x, y });
      const b = document.createElement("span");
      b.className = `sg-hm-b ${cls}`;
      b.style.left = `${x}px`;
      b.style.top = `${y}px`;
      if (attrs) b.dataset.rank = attrs;
      b.textContent = text;
      H.badges.appendChild(b);
    };

    const matchedKeys = new Set();
    for (const comp of comps) {
      const key = comp.component;
      const clicks = Number(comp.clicks || 0);
      const anchor = byKey.get(key);
      if (!anchor || clicks <= 0) continue;
      matchedKeys.add(key);
      const { rect } = anchor;
      const inten = Math.min(1, Math.sqrt(clicks / maxClicks));
      const baseR = Math.max(28, Math.min(68, Math.min(rect.width, rect.height) * 0.45));
      if (Array.isArray(comp.points) && comp.points.length) {
        const ptMax = Math.max(1, ...comp.points.map((p) => Number(p.count || 0)));
        for (const pt of comp.points) {
          const cx = rect.left + (Math.max(0, Math.min(100, Number(pt.x_pct ?? 50))) / 100) * rect.width;
          const cy = rect.top + (Math.max(0, Math.min(100, Number(pt.y_pct ?? 50))) / 100) * rect.height;
          const pInten = Math.min(1, inten * (0.55 + 0.45 * Math.sqrt(Number(pt.count || 1) / ptMax)));
          drawBlob(ctx, cx, cy, baseR, pInten, colors);
        }
      } else {
        drawBlob(ctx, rect.left + rect.width / 2, rect.top + rect.height / 2, baseR, inten, colors);
      }
      const rank = Number(comp.rank || 0);
      const rage = Number(comp.rage_clicks || 0);
      const isHot = rank > 0 && rank <= 3;
      const label = isHot ? `#${rank} · ${num(clicks)}${rage > 0 ? " !" : ""}` : `${num(clicks)}${rage > 0 ? " !" : ""}`;
      placeBadge(rect.right - 56, rect.top + 4, isHot ? "sg-hm-b--hot" : "sg-hm-b--mid", label, isHot ? String(rank) : "");
    }

    /* Dashed 0 badges on tracked sections/controls inside #view with zero clicks */
    let zeros = 0;
    const zeroKeys = new Set();
    if (SG.telemetry?.componentTarget) {
      for (const el of document.querySelectorAll(TRACKED_SEL)) {
        if (zeros >= 10) break;
        const hit = SG.telemetry.componentTarget(el);
        if (!hit || !hit.key || matchedKeys.has(hit.key) || zeroKeys.has(hit.key)) continue;
        const rect = visibleRect(hit.el);
        if (!rect) continue;
        zeroKeys.add(hit.key);
        zeros++;
        placeBadge(rect.right - 30, rect.top + 4, "sg-hm-b--zero", "0");
      }
    }
  };

  const scheduleDraw = () => { if (H.on && !H.raf) H.raf = requestAnimationFrame(drawHeatmap); };

  const renderHud = () => {
    if (!H.on || !H.hud) return;
    const d = H.data || {};
    const scope = `${S.days}d · ${orgLabel(S.org_id)}${S.tier !== "all" ? ` · ${tierLabel(S.tier)}` : ""}${S.viewport !== "all" ? ` · ${S.viewport}` : ""}`;
    const rage = Number(d.total_rage_clicks || 0);
    const stats = H.st === "loading" ? `Loading…`
      : `${num(d.total_views)} views · ${num(d.total_clicks)} clicks${rage > 0 ? ` · <span class="ua-rage">${num(rage)} rage</span>` : ""}`;
    H.hud.innerHTML = `<div class="sg-hm-hud-l"><span class="sg-hm-dot" aria-hidden="true"></span>` +
      `<div class="sg-hm-hud-t"><b class="sg-hm-hud-r">Heatmap · ${esc(H.route || currentRoute())}</b>` +
      `<span class="sg-hm-hud-m"><span class="sg-hm-pill">${esc(scope)}</span><span>${stats}</span></span></div></div>` +
      `<div class="sg-hm-hud-acts">` +
      `<button type="button" class="sg-hm-hud-b" data-hm-a="rankings">Rankings</button>` +
      `<button type="button" class="sg-hm-hud-b sg-hm-hud-b--exit" data-hm-a="exit">Exit</button></div>`;
  };

  const fetchHeatmap = async () => {
    if (!H.on || !active()) return;
    const rt = currentRoute();
    H.route = rt;
    H.st = "loading";
    renderHud();
    const seq = ++H.reqSeq;
    const r = await SG.platform.get(`/admin/analytics/heatmap?${queryParams({ route: rt })}`, { timeout: 10000 });
    if (seq !== H.reqSeq || !H.on) return;
    H.data = r.ok && r.body ? r.body : { route: rt, total_views: 0, total_clicks: 0, total_rage_clicks: 0, components: [], page_points: [] };
    H.st = r.ok ? "ok" : "error";
    renderHud();
    scheduleDraw();
  };

  const unmountOverlay = () => {
    if (H.raf) { cancelAnimationFrame(H.raf); H.raf = 0; }
    H.unsubRoute?.(); H.unsubRoute = null;
    if (H.onScroll) {
      window.removeEventListener("scroll", H.onScroll);
      document.removeEventListener("scroll", H.onScroll, true);
      H.onScroll = null;
    }
    if (H.onResize) { window.removeEventListener("resize", H.onResize); H.onResize = null; }
    H.themeObs?.disconnect(); H.themeObs = null;
    H.canvas?.remove(); H.canvas = null;
    H.badges?.remove(); H.badges = null;
    H.hud?.remove(); H.hud = null;
    document.body.removeAttribute("data-heatmap-mode");
  };

  const mountOverlay = () => {
    unmountOverlay();
    document.body.setAttribute("data-heatmap-mode", "");
    const canvas = document.createElement("canvas");
    canvas.className = "sg-hm-canvas";
    canvas.setAttribute("data-op", "");
    canvas.setAttribute("data-hm", "");
    canvas.setAttribute("aria-hidden", "true");
    const badges = document.createElement("div");
    badges.className = "sg-hm-badges";
    badges.setAttribute("data-op", "");
    badges.setAttribute("data-hm", "");
    badges.setAttribute("aria-hidden", "true");
    const hud = document.createElement("aside");
    hud.className = "sg-hm-hud";
    hud.setAttribute("data-op", "");
    hud.setAttribute("data-hm", "");
    hud.setAttribute("role", "region");
    hud.setAttribute("aria-label", "Heatmap overlay");
    document.body.append(canvas, badges, hud);
    H.canvas = canvas;
    H.badges = badges;
    H.hud = hud;
    H.onScroll = () => scheduleDraw();
    H.onResize = () => scheduleDraw();
    window.addEventListener("scroll", H.onScroll, { passive: true });
    document.addEventListener("scroll", H.onScroll, { passive: true, capture: true });
    window.addEventListener("resize", H.onResize, { passive: true });
    H.unsubRoute = SG.on("route", () => { if (H.on) setTimeout(fetchHeatmap, 60); });
    H.themeObs = new MutationObserver(() => scheduleDraw());
    H.themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    renderHud();
    fetchHeatmap();
  };

  const heatmap = (on) => {
    const next = !!on && active();
    if (next === H.on) {
      if (next) fetchHeatmap();
      host?.paint?.();
      return H.on;
    }
    H.on = next;
    if (H.on) mountOverlay();
    else { H.data = null; H.st = "idle"; unmountOverlay(); }
    host?.paint?.();
    return H.on;
  };

  /* ---------- event delegation for Usage tab and Heatmap HUD ---------- */
  document.addEventListener("click", (e) => {
    if (!active()) return;
    const hb = e.target.closest?.("[data-hm-a]");
    if (hb) {
      const a = hb.dataset.hmA;
      if (a === "exit") heatmap(false);
      else if (a === "rankings") host?.open?.(hb, "usage");
      return;
    }
    const ub = e.target.closest?.("[data-ua]");
    if (!ub || ub.disabled) return;
    const a = ub.dataset.ua;
    if (a === "days") {
      const d = Number(ub.dataset.v);
      if (d && d !== S.days) { S.days = d; loadSummary(); if (H.on) fetchHeatmap(); }
      return;
    }
    if (a === "refresh") { loadSummary(); if (H.on) fetchHeatmap(); return; }
    if (a === "page-sort") { S.pageSort = ub.dataset.v === "asc" ? "asc" : "desc"; host?.paint?.(); return; }
    if (a === "comp-sort") { S.compSort = ub.dataset.v === "asc" ? "asc" : "desc"; host?.paint?.(); return; }
    if (a === "pick-org") {
      const id = ub.dataset.orgId || "";
      if (id && id !== S.org_id) {
        S.org_id = id;
        const panel = ub.closest("[data-desk-panel]");
        if (panel) panel.scrollTop = 0;
        loadSummary();
        if (H.on) fetchHeatmap();
      }
      return;
    }
    if (a === "clear-org") {
      if (S.org_id) {
        S.org_id = "";
        const panel = ub.closest("[data-desk-panel]");
        if (panel) panel.scrollTop = 0;
        loadSummary();
        if (H.on) fetchHeatmap();
      }
      return;
    }
    if (a === "open-hm") {
      const rt = ub.dataset.route || "";
      host?.close?.();
      if (isStaticRoute(rt) && currentRoute() !== rt) {
        SG.go(rt);
        setTimeout(() => heatmap(true), 80);
      } else {
        heatmap(true);
      }
    }
  });

  document.addEventListener("change", (e) => {
    if (!active()) return;
    const sel = e.target.closest?.("[data-ua-f]");
    if (!sel) return;
    const f = sel.dataset.uaF, v = sel.value;
    if (f === "compRoute") { S.compRoute = v; host?.paint?.(); return; }
    if (f === "tier" || f === "org_id" || f === "viewport") {
      if (S[f] !== v) { S[f] = v; loadSummary(); if (H.on) fetchHeatmap(); }
    }
  });

  SG._opAnalytics = {
    bind: (h) => { host = h; },
    renderTab,
    ensureLoaded,
    loadSummary,
    heatmap,
    heatmapOn: () => H.on,
    state: () => ({ ...S, heatmap: H.on, heatmapRoute: H.route }),
  };
})();
