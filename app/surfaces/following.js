/* #/following: what the viewer follows, on its own page (Tal, Nov 5 r2: "I could click on what I'm following, punch into
   that and see it"). The phone Menu sheet links here instead of listing every follow inline; the desktop sidebar's
   Following head links here too. Grouped as the sidebar groups them (Bills, Committees, Places, then anyone else), from
   the sidebar's own data (SG.shell.follows) with the same M T W day bars, each row a tap target into the same page the
   sidebar row opens. Repaints when a follow changes or the clock lights a new day. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const reach = (h) => allow(h) && (!/^#\/hearings?\b/.test(h) || can("hearings")) && (!/^#\/bills?\b/.test(h) || can("bills")) &&
    (!/^#\/committees?\b/.test(h) || can("committees")) && (!/^#\/(people|legislator)\b/.test(h) || can("people")) && (!/^#\/calendar\b/.test(h) || can("calendar"));
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("following:", e && e.message); return fallback; }
  };
  const ids = (...xs) => ui.ids(...xs);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };

  /* a bill row says what the bill does in plain words, from the bill's own record */
  const subOf = (f) => {
    if (f.type !== "bill") return "";
    const b = db(() => SG.db.bill(f.ref), null);
    if (!b || !b.title_plain) {
      const catalog = SG.lane.bills;
      const entry = catalog?.get(f.ref);
      if (!entry || !entry.title || SG.hidesSession(entry.session) || SG.isHiddenBill(f.ref)) return "";
      const byline = [entry.sponsor, catalog.sessionWords(catalog.session(entry.session), entry.session)].filter(Boolean).join(" · ");
      return `<span class="flw-sub"${tag(entry.src)}><span>${esc(catalog.title(entry))}</span><small class="flw-sub2">${esc(byline)}</small></span>`;
    }
    /* B redesign: the sponsor on a small second line */
    const ls = b.lead_sponsor, sp = (ls && (ls.display_name || ls.name)) || "";
    return `<span class="flw-sub"><span${tag(b.src || f.ref)}>${esc(b.title_plain)}</span>${sp ? `<small class="flw-sub2"${tag(ls.src)}>${esc(sp)}</small>` : ""}</span>`;
  };
  /* B redesign: the stage column, a bill's status from its record or a committee's chamber */
  const stOf = (f) => {
    if (f.type === "bill") {
      const b = db(() => SG.db.bill(f.ref), null), st = b && b.status;
      /* W32C: where it stands is a quiet 6px dot and plain words (.sg-status-dot), never a boxed chip */
      return st && st.text ? `<span class="flw-st"><span class="sg-status-dot flw-st-t${/\bnow\b/i.test(st.text) ? " sg-status-dot--live" : ""}"${tag(st.src)}>${esc(st.text)}</span></span>` : `<span class="flw-st"></span>`;
    }
    const c = f.type === "committee" ? db(() => SG.db.committee(f.ref), null) : null;
    return c && c.chamber_name ? `<span class="flw-st flw-st--ch"${tag(c.src)}>${esc(c.chamber_name)}</span>` : `<span class="flw-st"></span>`;
  };
  /* B row: the name in its own column (a bill's number, or a committee's whole name), the plain line beside it, then
     the week's bars and the chevron. The link's text stays name then plain line, so its accessible label is unchanged. */
  const row = (r) => {
    const sub = subOf(r.f), href = r.f.route || "#/today", open = reach(href), el = open ? "a" : "div";
    /* a follow whose page is walled off for this org stays listed, as a row that opens nothing */
    return `<${el} class="flw-row sg-list-i${sub ? " flw-row--sub" : ""}"${open ? ` href="${esc(href)}"` : ""}${tag(r.f.src)}>` +
      `<span class="flw-name"${tag(r.f.src)}>${esc(r.f.name)}</span>${sub}${stOf(r.f)}` +
      (r.days.length ? ui.bars(r.days, { aria: r.aria }) : "") +
      `${open ? ui.icon("chev", "flw-chev") : ""}</${el}>`;
  };
  const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
  const activity = days => {
    if (!days.length) return "";
    const months = [...new Set(days.map(d => month.format(new Date(d.date))))].join(" to ");
    return `<span class="flw-activity" data-src="derived:clock-calibration">Activity · ${esc(months)}</span>` +
      `<span class="sg-side-days flw-days" style="--n:${days.length}" aria-hidden="true" data-src="derived:clock-calibration">` +
      days.map(d => `<b title="${esc(d.date)}"${d.date === SG.time.ymd(SG.clock.now()) ? ' class="is-today"' : ""}>${Number(d.date.slice(-2))}</b>`).join("") + "</span>";
  };
  /* The same activity bars as the sidebar, labelled with the day of month. */
  const group = (g, m) => !g.rows.length ? "" :
    `<section class="flw-sec" data-flw-sec="${esc(g.key)}" aria-labelledby="flw-${esc(g.key)}"><div class="flw-sec-h"><h2 class="sg-sec" id="flw-${esc(g.key)}" tabindex="-1" data-ui>${esc(g.label)}</h2>` +
    `<span class="flw-sec-n"${tag(g.rows.map((r) => r.f.src))}>${g.rows.length}</span>` +
    `${activity(m.days)}<span class="flw-chev-sp" aria-hidden="true"></span></div>` +
    `<div class="flw-list sg-list">${g.rows.map(row).join("")}</div></section>`;
  const page = (m) => {
    const n = m.list.length;
    const head = `<header class="flw-head">` +
      (n ? `<p class="pg-kick"><span class="pg-kick-n"${tag(m.list.map((f) => f.src))}>${n} followed</span></p>` : "") +
      `<h1 class="pg-title" data-ui>Following</h1>` +
      `<div class="flw-acts">${ui.button(n ? "Edit follows" : "Find people and bills", { kind: "primary", size: "s", href: "#/onboarding?from=following" })}${ui.button("Alert settings", { kind: "secondary", size: "s", icon: "bell", href: "#/settings?section=alerts" })}</div></header>`;
    if (!n) {
      return `<div class="flw flw--empty">${head}<div class="flw-empty sg-list">${ui.empty({ icon: "bell", title: "Nothing followed yet", body: "Choose a bill or committee to follow." })}</div></div>`;
    }
    /* B redesign: one tab a group, each scrolls to its section (the hash is the route, so they are buttons). W32C: an
       underline tab bar; the current tab carries aria-current */
    const tabs = `<nav class="flw-tabs" aria-label="On this page">${m.groups.filter((g) => g.rows.length).map((g, i) =>
      `<button class="flw-tab${i ? "" : " flw-tab-on"}" type="button"${i ? "" : ' aria-current="true"'} aria-controls="flw-${esc(g.key)}" data-flw-jump="${esc(g.key)}" data-ui>${esc(g.label)}<span${tag(g.rows.map((r) => r.f.src))}>${g.rows.length}</span></button>`).join("")}</nav>`;
    return `<div class="flw" data-mark-scope>${head}${tabs}${m.groups.map((g) => group(g, m)).join("")}</div>`;
  };
  /* the rail: the next meeting of a followed committee this week, then the alert level of each kind */
  const LEVEL = { All: "Every change", Major: "Major changes", Off: "Off" };
  const rail = (m) => {
    if (!m.list.length) return null;
    const fol = new Set(m.list.filter((f) => f.type === "committee").map((f) => f.ref));
    const wk = (SG.lane.today && typeof SG.lane.today.week === "function" ? db(() => SG.lane.today.week(), []) : []) || [];
    const h = wk.find((x) => (x.committees || []).some((c) => fol.has(c.id)) && reach(x.route || "#/calendar")) || null;
    const at = h && h.scheduled && h.scheduled.at;
    const next = h ? `<div class="flw-next"><span class="flw-next-l" data-ui>Next</span><a class="flw-next-t" href="${esc(h.route || "#/calendar")}"${tag(h.src)}>${esc(h.title || h.short)}</a>` +
      `<span class="flw-next-s"${tag(h.src, at ? h.scheduled.src : null)}>${esc(at ? SG.time.when(at) : SG.time.date(`${h.date}T12:00:00-05:00`))}</span></div>` : "";
    const lv = m.groups.filter((g) => g.rows.length).map((g) => {
      const ls = [...new Set(g.rows.map((r) => r.f.level).filter(Boolean))];
      return `<li class="sg-prop-row flw-prop"><span class="sg-prop-k" data-ui>${esc(g.label)}</span><span class="sg-prop-v" data-ui>${esc(ls.length === 1 ? LEVEL[ls[0]] || ls[0] : "Mixed")}</span></li>`;
    }).join("");
    /* W32C: the alert level of each kind as flat key and value rows (sg-prop-list), as a record's side panel reads */
    const alerts = `<div class="flw-card"><div class="flw-card-h"><h2 class="flw-card-t" data-ui>Alerts</h2><a href="#/settings?section=alerts" data-ui>Change</a></div><ul class="sg-prop-list flw-props">${lv}</ul></div>`;
    return `<div class="flw-rail">${next ? `<div class="flw-card">${next}</div>` : ""}${alerts}</div>`;
  };

  SG.surface("following", {
    routes: ["/following"],
    render(route, root) {
      /* a pushed page: Back in the phone header (history first, else Today); on a desktop it is a sidebar place */
      if (SG.shell && SG.shell.back) SG.shell.back("#/today");
      if (!SG.shell || typeof SG.shell.follows !== "function") {
        root.innerHTML = ui.empty({ icon: "bell", title: "Following", body: "Your follows did not load." });
        return { title: "Following", tab: "following" };
      }
      let last = "";
      const paint = () => {
        const m = SG.shell.follows();
        const html = page(m);
        if (html === last) return;
        last = html;
        root.innerHTML = html;
        if (SG.shell.rail) SG.shell.rail(rail(m));
        ui.wire(root);
      };
      paint();
      const onJump = (e) => {
        const b = e.target.closest("[data-flw-jump]");
        if (!b) return;
        const to = root.querySelector(`[data-flw-sec="${b.dataset.flwJump}"]`);
        root.querySelectorAll("[data-flw-jump]").forEach((x) => { x.classList.toggle("flw-tab-on", x === b); x.toggleAttribute("aria-current", x === b); });
        if (to) {
          to.querySelector("h2").focus({ preventScroll: true });
          to.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
        }
      };
      root.addEventListener("click", onJump);
      const offs = [SG.on("follows", paint), SG.on("tick", paint)];
      return { title: "Following", tab: "following", cleanup: () => { offs.forEach((off) => off()); root.removeEventListener("click", onJump); if (SG.shell.rail) SG.shell.rail(null); } };
    },
  });
})();
