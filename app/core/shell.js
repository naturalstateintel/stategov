/* SG.shell: the frame around #view (sidebar, top bar, phone header, glass capsule, right rail),
   the layers (popover, sheet, dialog, search palette), toasts, keys, and the
   viewer's actions. ui.js builds the parts as HTML strings; this file makes them move.

   Breakpoints are container queries on .sg-shell (shell.css): below 1024 the phone layout
   (deck, phone header, capsule), from 1024 the sidebar and top bar, from 1280 the rail column.
   JS reads the same numbers from SG.shell.bp, measured on the nearest .sg-shell, so a device
   frame in the component sheet behaves like the screen it stands for.

   API
     SG.shell.mount()                 builds the chrome around #view (runs on load)
     SG.shell.rail(html | null)       right rail content for the current route
     SG.shell.actions(html | null)    the page's buttons in the top bar
     SG.shell.title(text, src)        top bar and phone header title (default: the route title)
     SG.shell.back(href, {label})     a pushed page (rule 45): phone Back plus the inline title at rest
     SG.shell.tabRoot()               true on Today, Watch and #/team (large title and fold)
     SG.shell.handoff.leave/go/ready/out   rule 46: the outgoing words fade on the stage over the incoming view
     SG.shell.chrome('focus'|'bleed'|'none'|null)   or return {chrome} from a surface's render
     SG.shell.docChrome(on)           a document route (SG.doc.focus): the "focus" chrome, with the sidebar collapsed to its
                                      icon strip on a desktop (not hidden) and no top bar; on a phone no header and no capsule.
                                      Reset with the chrome before each route
     SG.shell.side(open)              on a document route, open the full sidebar or fold it back to the strip (no argument
                                      flips it; Cmd/Ctrl+\ and the strip's toggle do the same). Returns the new state
     SG.shell.openSearch(q, {host})   emits 'search:open'; uses SG.shell.palette(q, {host, still})
                                      when a surface registers one, else the fallback palette over
                                      SG.db.search. A surface palette honours {still: true} (no focus,
                                      no motion) so the component sheet can draw it at rest.
     SG.shell.openYou(anchor), SG.shell.openMenu(anchor), SG.shell.theme(mode), SG.shell.isDesk(el), SG.shell.bp
     SG.shell.parts.{sidebar, topbar, phead, capsule, menu, sbar, you, frame}(opts)
     SG.shell.follows()               what the viewer follows, grouped (Bills, Committees, Places, People) with day bars;
                                      the sidebar and #/following read it. SG.shell.dayHeads(days, cls): the day initials
     SG.ui.more(ref, {anchor, follow}), SG.ui.sources(ids), SG.ui.toast(text, {undo, icon, src})
     SG.ui.sheet(html, opts), SG.ui.popover(anchor, html, opts), SG.ui.closeLayers()
     SG.ui.insertAbove(container, el), SG.ui.wire(root), SG.ui.light(root, {result})
     SG.actions.{follow, less, save, clip, count, report, share}(ref, ...)
   Rail and top bar buttons belong to a route: they reset before every render. A surface that
   wants the rail to fold under its hero from 1024 to 1279 leaves an empty
   <div data-rail-fold></div> where it should go. */
(function () {
  "use strict";
  const SG = (window.SG = window.SG || {});
  const ui = (SG.ui = SG.ui || {});
  const shell = (SG.shell = SG.shell || {});
  const parts = (shell.parts = shell.parts || {});

  /* an older address (scripts/deploy/vercel.json sends /bills/HB1001?session=2026F to /?go=/open/bill/HB1001&session=2026F)
     opens the route named in go, before the first render. The other query values ride along as that route's query;
     device stays where index.html reads it. Only the hash changes, so nothing reloads and nothing leaves the app. */
  try {
    const q = new URLSearchParams(location.search), go = q.get("go");
    if (q.get("welcome") === "pro" && ["", "#", "#/", "#/today"].includes(location.hash)) {
      const pass = new URLSearchParams({ welcome: "pro" });
      for (const key of ["checkout", "plan", "session_id"]) if (q.has(key)) pass.set(key, q.get(key));
      history.replaceState(history.state, "", location.pathname + "#/upgrade?" + pass);
    } else if (go && /^\/[^/\\?]/.test(go)) {
      const keep = new URLSearchParams(), pass = new URLSearchParams();
      const bare = go.split("#")[0], qi = bare.indexOf("?");
      const rawPath = qi < 0 ? bare : bare.slice(0, qi);
      const goQs = qi < 0 ? "" : bare.slice(qi + 1);
      if (goQs) for (const [k, v] of new URLSearchParams(goQs)) if (k !== "mode") (k === "device" ? keep : pass).append(k, v);
      q.delete("go");
      for (const [k, v] of q) if (k !== "mode") (k === "device" ? keep : pass).append(k, v);
      const path = rawPath.split("/").map((p) => encodeURIComponent(p).replace(/%3A/gi, ":")).join("/");
      const ks = keep.toString(), ps = pass.toString();
      history.replaceState(history.state, "", `${location.pathname}${ks ? `?${ks}` : ""}#${path}${ps ? `?${ps}` : ""}`);
    }
  } catch (e) { /* the app opens on its own route */ }
  /* an old bill link (/#bill/2027R:HB1001) from the retired app reaches the app root with its fragment intact, because
     that host's redirect adds none: open that bill. A bare number meant the 2025 regular session there. */
  try {
    const old = /^#bill\/(?:(20\d{2}(?:R|F|S\d{1,2})):)?([A-Za-z]{1,4}\d{1,5})$/.exec(decodeURIComponent(location.hash));
    if (old) history.replaceState(history.state, "", `${location.pathname}${location.search}#/open/bill/${old[2].toUpperCase()}?session=${old[1] || "2025R"}`);
  } catch (e) { /* the app opens on its own route */ }

  const esc = (s) => SG.esc(s);
  const has = (name) => typeof ui[name] === "function";
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("SG.shell:", e && e.message); return fallback; }
  };
  const I = (name, cls) => (has("icon") ? ui.icon(name, cls) : "");
  const MAC_KEYS = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
  const ids = (...xs) => (has("ids") ? ui.ids(...xs) : []);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const ms = (name) => { const v = has("motion") ? ui.motion(name) : 0; return typeof v === "number" ? v : 0; };
  const anim = (el, frames, o) => (has("anim") ? ui.anim(el, frames, o) : null);

  /* the registry lives in ui.js; this guard keeps the shell entries registering either way */
  const kit = (SG.kit = SG.kit || {
    entries: [],
    add(e) { const i = this.entries.findIndex((x) => x.id === e.id); if (i >= 0) this.entries[i] = e; else this.entries.push(e); return e; },
  });

  const BP = (shell.bp = { desk: 1024, rail: 1280 });
  const appShell = () => document.querySelector(".sg-shell[data-shell]");
  const hostOf = (el) => (el && el.closest && el.closest(".sg-shell, [data-kit-stage]")) || appShell() || document.body;
  const widthOf = (el) => { const h = hostOf(el); return h === document.body ? window.innerWidth : h.clientWidth; };
  shell.isDesk = (el) => widthOf(el) >= BP.desk;

  /* ---------- the viewer and the places ---------- */
  const me = () => db(() => SG.db.team.me, null);
  const firm = () => db(() => SG.db.team.firm, null);
  /* the reader's own account (SG.account, core/auth.js) or the sample account. The sample account carries its Demo mark
     and offers Sign in; a signed-in reader has no Demo mark, no sample team and no sample clients */
  const isOwn = () => !!SG.account;
  const demoFlag = () => (isOwn() ? "" : has("flag") ? ui.flag("demo") : "");
  const canSign = () => !!(SG.auth && SG.auth.available());
  /* the line under the name: role and firm for the sample account; the firm, else the email, for a reader */
  const meLine = (m, f) => (isOwn()
    ? `<span data-ui>${esc(f.name || m.role || "")}</span>`
    : `<span${tag(f.src)}>${esc(f.name || "")}</span>`);
  /* the viewer's tile in their own teammate hue (SG.ui.initials), so it matches their tile on Team */
  const initials = (o = {}) => {
    const m = me() || {};
    if (has("initials") && me()) return ui.initials(m, { size: o.size });
    return `<span class="sg-initials${o.size ? " sg-initials--" + o.size : ""}"${tag(m.src)}>${esc(m.initials || "")}</span>`;
  };
  /* the phone nav bar's account button names itself as its tile reads (the initials, the Demo mark), then Account. An
     aria-label, not a visually hidden span: a 1 px span inside the 44 tile reads as clipped text to the frame scan. The
     tile and the mark keep a space between them (the grid drops it), so the name holds the words as seen, "NF Demo" */
  const youName = () => [(me() || {}).initials, demoFlag() ? "Demo" : "", "Account"].filter(Boolean).join(" ");
  /* the sidebar's places in the B redesign's order (Tal, Nov 16, SG-11 and SG-12): Today, Alerts with its count, Watch,
     Calendar, Bills, Amendments, People, Committees, Watch lists, Team, Reports. Feedback, Search, Following, Progress,
     Settings, Connect your AI and Security live in the You panel and the phone's Menu sheet. W106D: Hearings and Clips
     are tabs of Watch, so neither is a sidebar place nor a row in the phone's Menu sheet (W106H), and the Draft
     room has no place at all; its pages still open by their address for a reader who holds the pilot grant. */
  const PLACES = [
    { tab: "today", label: "Today", icon: "today", href: "#/today" },
    /* the reader's alerts (surfaces/inbox.js), with the unread count beside it; the sample account meets its sign-in state */
    { tab: "alerts", label: "Alerts", icon: "bell", href: "#/alerts", count: "inbox" },
    /* everything that plays: live now, recent hearings, moments and the reader's own clips, as tabs (surfaces/watch.js) */
    { tab: "watch", label: "Watch", icon: "record", href: "#/watch" },
    { tab: "calendar", label: "Calendar", icon: "calendar", href: "#/calendar" },
    { tab: "hearings", label: "Hearings", icon: "hearings", href: "#/hearings" },
    { tab: "bills", label: "Bills", icon: "doc", href: "#/bills" },
    /* Amendments (#/amendments, surfaces/college.js): its count is the new amendments on your watch lists */
    { tab: "amendments", label: "Amendments", icon: "amend", href: "#/amendments", count: "amend", route: "amendments" },
    { tab: "people", label: "People", icon: "person", href: "#/people" },
    { tab: "committees", label: "Committees", icon: "committee", href: "#/committees" },
    { tab: "lists", label: "Watch lists", short: "Lists", icon: "list", href: "#/lists" },
    { tab: "feedback", label: "Reviews", icon: "comment", href: "#/feedback", route: "reviews" },
    /* Team shows for a signed-in reader too (SG-21) */
    { tab: "team", label: "Team", icon: "team", href: "#/team" },
    /* Count (#/count): a personal count on Pro, the team's shared counts on Enterprise */
    { tab: "count", label: "Count", icon: "count", href: "#/count" },
    /* lane:reports. Branded reports on watch lists (surfaces/reports.js) */
    { tab: "reports", label: "Reports", icon: "report", href: "#/reports" },
  ];
  /* a place whose route this reader's plan does not include (core/features.js) is left out of every list the shell draws:
     the sidebar, the phone tab bar, the Menu sheet, the You panel and search */
  const allowed = (href) => !href || !SG.features || typeof SG.features.routeAllowed !== "function" || SG.features.routeAllowed(href);
  const open = (p) => !!p && allowed(p.href);
  const can = (key) => typeof SG.can !== "function" || SG.can(key);
  /* a place a paid plan unlocks (a Free or Pro reader of the hosted edition, core/features.js) still shows, locked: it
     carries a small lock and the plan's name and opens the upgrade page. An administrator's deny and the community
     edition never draw a locked place; those stay out of sight */
  const gateOf = (p) => {
    const F = SG.features;
    if (!p || !p.href || open(p) || !F || typeof F.redirectFor !== "function") return null;
    const to = F.redirectFor(p.href);
    return to && to.indexOf("#/upgrade") === 0 ? to : null;
  };
  /* W106D: Clips has no place of its own. A locked "Clips, Pro" row used to show for a Free reader and then vanish the
     moment they upgraded; the lock now sits where the clips are, on Watch's own clips tab, for every plan alike */
  const shown = (p) => !!p && (open(p) || !!gateOf(p));
  const streamName = (to) => (/stream=enterprise/.test(to || "") ? "Enterprise" : "Pro");
  const lockPill = (to) => `<b class="sg-nav-lock" data-ui>${I("lock")}<span>${streamName(to)}</span></b>`;
  /* the reader's plan and its way up, under the sidebar's places and in the Menu sheet: "Free plan · Upgrade" */
  const planLine = (cls) => {
    const F = SG.features;
    if (!F || typeof F.tier !== "function" || typeof F.isCommercialGate !== "function") return "";
    const t = F.tier();
    if (t !== "free" && t !== "pro") return "";
    if (window.SG_CONFIG && String(window.SG_CONFIG.edition || "").toLowerCase() === "community") return "";
    const href = t === "free" ? "#/upgrade?stream=pro&from=plans" : "#/upgrade?stream=enterprise&from=plans";
    return `<a class="sg-plan${cls ? " " + cls : ""}" href="${href}" data-plan="${t}" data-ui><span class="sg-plan-t">${t === "free" ? "Free plan" : "Pro plan"}</span>` +
      `<span class="sg-plan-sep" aria-hidden="true">·</span><span class="sg-plan-up">Upgrade</span></a>`;
  };
  /* the places that live in the You panel and the Menu sheet, off the sidebar */
  const MORE = [
    { tab: "following", label: "Following", icon: "save", href: "#/following" },
    { tab: "search", label: "Search", icon: "search", href: "#/search" },
    { tab: "lists-progress", label: "Progress", icon: "count", href: "#/progress", route: "progress" },
  ];
  const SETTINGS_PLACES = [
    { tab: "settings", label: "Settings", icon: "settings", href: "#/settings" },
    { tab: "connect", label: "Connect your AI", icon: "link", href: "#/connect" },
    { tab: "security", label: "Security", icon: "lock", href: "#/security", route: "security" },
    { tab: "changelog", label: "What's new", icon: "again", href: "#/changelog", route: "changelog", count: "changelog" },
  ];
  /* the phone tab bar (W102D, the Capitol hallway bar): Today, Bills and Watch, then Count for a seat that has it (Pro,
     Enterprise, the sample account) or Watch lists for one that does not, then Menu, a button that raises the Menu sheet
     (Alerts, Lists, Calendar, Reports and Team up top, then the sidebar's other places and the settings pages). Search
     keeps its own circle beside the bar. */
  const place = (k) => PLACES.find((p) => p.tab === k);
  const tabs = () => (shell.portal() ? [] : ["today", "bills", "watch", open(place("count")) ? "count" : "lists"]);
  /* the Menu sheet's shortcuts, one tap each, leaving out whatever the bar already holds */
  const QUICK = ["alerts", "lists", "calendar", "reports", "team"];
  /* the Menu sheet's one short list (Tal, Nov 5 r2): the sidebar's other places in its order, Search (with its own tab,
     "search", so it is current on its screen) and Following (#/following, the follows on their own page), then Settings.
     The lists themselves live on those pages, not in the sheet. W57A: there are no clients; every seat keeps watch
     lists, and Reports (#/reports) is the one place for reports */
  /* P1-5: the Menu sheet leads with six places in the seat's own order, then one More row for the rest. An organization
     (a university system) works from its watch lists; a firm from Today and its reports */
  const MENU_TOP = {
    organization: ["lists", "amendments", "lists-progress", "bills", "calendar", "feedback"],
    lobbyist: ["today", "bills", "calendar", "hearings", "lists", "reports"],
    legislator: ["today", "bills", "calendar", "hearings", "committees", "people"],
    reporter: ["today", "bills", "hearings", "calendar", "people", "following"],
    solo: ["today", "lists", "bills", "hearings", "calendar", "watch"],
  };
  /* the shell paints before components/onboarding.js loads: until then the stored seat's id says which seat it is */
  const seatId = () => db(() => (SG.lane.onboarding ? SG.lane.onboarding.current().id : (SG.store.get("seat", null) || {}).id) || "lobbyist", "lobbyist");
  const MENU_SET = { tab: "settings", label: "Settings", icon: "settings", href: "#/settings" };
  /* a route that lives in the Menu sheet selects the Menu tab: its places, Following and Settings. Search keeps the search
     circle selected (OWN-O6), so the bar never shows two selections. */
  const MENU_TABS = { reviews: 1, alerts: 1, search: 0, progress: 1, security: 1, "lists-progress": 1, calendar: 1, hearings: 1, bills: 1, people: 1, committees: 1, amendments: 1, drafts: 1, reports: 1, feedback: 1, count: 1, lists: 1, alerts: 1, following: 1, settings: 1, connect: 1, changelog: 1, team: 1 };
  /* the college lane (components/college.js) draws every seat's watch lists: the sidebar block and #/lists */
  const college = () => (SG.lane && SG.lane.college && SG.lane.college.ready() ? SG.lane.college : null);
  const isOrg = () => { const c = college(); return !!c && c.isOrg(); };
  /* the firm's seat: the sample team's firm name and the organization's sample watch lists */
  const isFirm = () => !isOrg() && seatId() === "lobbyist";
  /* ---------- W106O: the Team Leader portal ----------
     A team leader (core/workspace.js tier "team_leader": marks up, never edits a Team list) works from the watch lists
     an admin gave them, so the shell draws three places for them and nothing else: their watch list (or Watch lists,
     with each list under it, when they hold more than one), Reviews and Alerts. Today is not theirs: it opens their
     one list, or Watch lists. Every other page still opens by its address (a bill, Settings). */
  shell.portal = () => { const w = SG.workspace; try { return !!(w && w.isOrg() && w.tier() === "team_leader" && !w.canWrite() && w.canMarkup()); } catch (e) { return false; } };
  /* the lists a team leader holds: the Team lists the service shows them (the ones they were given), then their own
     Private lists */
  shell.portalLists = () => {
    const c = college(), ls = c ? db(() => c.alphaLists().filter((l) => l.mine), []) || [] : [];
    return { team: ls.filter((l) => l.scope !== "private"), priv: ls.filter((l) => l.scope === "private") };
  };
  const listHref = (l) => `#/list/${l.id}`;
  /* null for anyone else, and for a team leader whose plan has no watch lists (they keep Today) */
  shell.portalHome = () => {
    if (!shell.portal() || !allowed("#/lists")) return null;
    const { team } = shell.portalLists();
    return team.length === 1 ? listHref(team[0]) : "#/lists";
  };
  const homeHref = () => shell.portalHome() || "#/today";
  /* how many of a list's bills still need markup, beside its name */
  const needN = (l) => {
    const c = college(), k = c && typeof c.markupLeft === "function" ? db(() => c.markupLeft(l.id), 0) : 0;
    return k ? `<span class="sg-nav-n sg-nav-n--todo" title="${k} to mark up" data-src="setting:org-review-call">${k}</span>` : "";
  };
  const portalPlaces = () => {
    const { team, priv } = shell.portalLists();
    const one = team.length === 1 && !priv.length;
    const lists = one
      ? { tab: "lists", label: "My Watch List", short: "My list", icon: "list", href: listHref(team[0]), extra: needN(team[0]) }
      : { tab: "lists", label: "Watch lists", short: "Lists", icon: "list", href: "#/lists" };
    return { lists, subs: one ? [] : team.concat(priv), rest: [{ tab: "feedback", label: "Reviews", icon: "comment", href: "#/reviews", route: "reviews" }, place("alerts")].filter(shown) };
  };
  /* W54A: the sample firm's name is the firm seat's (a university seat shows its own name, components/college.js). A
     legislator, a reporter or one person never sees the demo lobbying firm under Sample account: the line names the
     seat they picked */
  const SEAT_LINE = { legislator: "Legislator or staff", reporter: "Reporter or resident", solo: "Just me" };
  const footFirm = () => {
    const f = firm() || {};
    if (isOwn() || isFirm() || isOrg()) return f;
    const label = db(() => SG.lane.onboarding.current().label, "") || SEAT_LINE[seatId()] || "";
    return { name: label, src: null };
  };
  const menuOn = (tab) => !shell.portal() && !!MENU_TABS[tab] && !tabs().includes(tab);
  /* the three-line Menu glyph joins the kit's sprite (the sprite is kit-ui's; requested in review/fb-r1/requests.md) */
  const menuGlyph = () => {
    if (document.getElementById("i-menu")) return;
    const defs = document.querySelector("#sg-sprite defs");
    if (!defs) return;
    const s = document.createElementNS("http://www.w3.org/2000/svg", "symbol");
    s.setAttribute("id", "i-menu"); s.setAttribute("viewBox", "0 0 24 24");
    s.innerHTML = '<path d="M4 7h16M4 12h16M4 17h16"/>';
    defs.appendChild(s);
  };

  /* ---------- sidebar parts ---------- */
  const navItem = (p, tab) => {
    const to = gateOf(p);
    if (to) {
      const plan = streamName(to);
      return `<a class="sg-nav-i sg-nav-i--lock" href="${esc(to)}" data-tab="${p.tab}" data-locked="${plan.toLowerCase()}" title="${esc(p.label)} is in ${plan}" data-ui>` +
        `${I(p.icon)}<span>${esc(p.label)}</span>${lockPill(to)}</a>`;
    }
    const cur = tab && p.tab === tab ? ' aria-current="page"' : "";
    /* p.count "inbox": the unread alerts count, filled in by surfaces/inbox.js */
    const inner = `${I(p.icon)}<span>${esc(p.label)}</span>${p.kbd && has("kbd") ? ui.kbd(p.kbd) : ""}` +
      (p.count === "inbox" ? (SG.inbox ? SG.inbox.badge() : `<span class="sg-nav-n" data-inbox-n data-ui hidden></span>`) : "") +
      /* p.count "amend": new amendments on your watch lists, filled in by components/amend-alerts.js */
      (p.count === "amend" ? (SG.amendAlerts && SG.lane.college && SG.lane.college.ready() ? SG.amendAlerts.badge() : `<span class="sg-nav-n" data-amend-n data-ui hidden></span>`) : "") +
      /* p.count "changelog": entries this device has not opened What's new on yet, from surfaces/changelog.js */
      (p.count === "changelog" ? (SG.changelog ? SG.changelog.badge() : `<span class="sg-nav-n" data-changelog-n data-ui hidden></span>`) : "") + (p.extra || "");
    return p.act
      ? `<button class="sg-nav-i" type="button" data-act="${p.act}" data-tab="${p.tab}" data-ui${cur}>${inner}</button>`
      : `<a class="sg-nav-i" href="${p.href}" data-tab="${p.tab}" data-ui${cur}>${inner}</a>`;
  };
  /* the open watch list, marked in the sidebar's Watch lists block ("list:<id>") */
  const curClient = () => {
    const r = SG.parse ? SG.parse() : null;
    return r && r.name === "lists" && r.params && r.params.id ? `list:${r.params.id}` : null;
  };
  /* W57A: one kind of list. Every seat's sidebar block is its watch lists and New watch list (components/college.js);
     the firm and an organization see the sample lists, a legislator, a reporter or one person only their own */
  const sideClients = () => {
    if (shell.portal() || !has("collegeSide") || !college() || !can("watch_lists")) return "";
    return isOwn() || isOrg() || isFirm() ? ui.collegeSide(curClient()) : ui.collegeSide(curClient(), { mine: true });
  };
  /* day bars: the session days up to the clock, lit when the record shows something that day */
  const weekDays = () => {
    const bill = db(() => SG.db.bills()[0], null);
    const t = bill ? db(() => SG.db.thread(bill.ref), null) : null;
    const today = SG.time.ymd(SG.clock.now());
    return ((t && t.days) || []).filter((d) => d.date <= today).map((d) => ({ date: d.date, label: d.label }));
  };
  const daysFor = (f, days) => {
    const t = db(() => SG.db.thread(f.ref), null);
    /* at: the day's activity time, so ui.bars holds the day's bar until that moment passes */
    if (t && t.days) return days.map((d) => { const x = t.days.find((y) => y.date === d.date) || {}; return { ...d, lit: !!x.lit, src: x.src, at: x.at }; });
    let items = (t && t.items) || [];
    if (!items.length && f.type === "sq-body") {
      items = (db(() => SG.db.local.meetings({ body: f.ref }), []) || []).map((m) => ({ at: m.starts_at || (m.date ? `${m.date}T12:00:00-05:00` : null), src: m.src }));
    }
    return days.map((d) => {
      const hit = items.filter((i) => i.at && SG.time.ymd(i.at) === d.date && SG.clock.isPast(i.at));
      return { ...d, lit: hit.length > 0, src: hit.map((i) => i.src), at: hit.length ? hit[0].at : undefined };
    });
  };
  /* SG.shell.follows(): what the viewer follows, grouped as the sidebar shows it (Bills, Committees, Places, then anyone
     else), each row with the week's day bars (daysFor) and their words. The sidebar and #/following both read it, so the
     two lists never disagree. {list, days, today, groups: [{key, label, rows: [{f, days, aria}]}]} */
  const FOLLOW_GROUPS = [["bill", "Bills"], ["committee", "Committees"]];
  const follows = () => {
    const list = db(() => SG.db.follows(), []) || [];
    const days = list.length ? weekDays() : [];
    const row = (f) => {
      const d = days.length ? daysFor(f, days) : [];
      const lit = d.filter((x) => x.lit).map((x) => x.label);
      return { f, days: d, aria: lit.length ? `Moved ${lit.join(", ")}` : "No movement this week" };
    };
    const known = FOLLOW_GROUPS.map((g) => g[0]);
    const groups = FOLLOW_GROUPS.map(([key, label]) => ({ key, label, rows: list.filter((f) => f.type === key).map(row) }));
    groups.push({ key: "other", label: "People", rows: list.filter((f) => !known.includes(f.type)).map(row) });
    return { list, days, today: SG.time.ymd(SG.clock.now()), groups };
  };
  shell.follows = follows;
  /* one row of day initials over a bars column says what each bar is; today in ink at full weight */
  shell.dayHeads = (days, cls = "sg-side-days") => {
    if (!days || !days.length) return "";
    const today = SG.time.ymd(SG.clock.now());
    return `<span class="${esc(cls)}" style="--n:${days.length}" aria-hidden="true" data-src="derived:clock-calibration">${days.map((d) => `<b${d.date === today ? ' class="is-today"' : ""}>${esc(String(d.label || "").slice(0, 1))}</b>`).join("")}</span>`;
  };
  /* W106D: what moved on a followed record since the reader last opened it. The newest dated thing the clock has passed
     (a lit day on its thread; for a member, their latest vote, bill move or moment) against the time its page was last
     opened ("follow_seen", ref to clock time; before any visit, the last time the reader checked in). Opening the
     record's page stamps it, so its brass dot clears: one rule for a bill, a committee, a place and a member */
  const SEEN = "follow_seen";
  const seenAt = (ref) => { const t = Number((SG.store.get(SEEN, {}) || {})[ref]); return Number.isFinite(t) && t > 0 ? t : (SG.clock && SG.clock.lastChecked) || 0; };
  const personOf = (ref) => db(() => SG.db.person(ref), null);
  const latestAt = (r) => {
    let t = 0;
    for (const d of r.days || []) if (d.lit && d.at && SG.clock.isPast(d.at)) t = Math.max(t, SG.time.ms(d.at) || 0);
    const PL = SG.lane && SG.lane.people;
    if (r.f.type === "leg" && PL && PL.activityOf) {
      const p = personOf(r.f.ref), a = p ? db(() => PL.activityOf(p), null) : null;
      if (a && a.at) t = Math.max(t, SG.time.ms(a.at) || 0);
    }
    return t;
  };
  const isFresh = (r) => latestAt(r) > seenAt(r.f.ref);
  shell.followSeen = (ref) => {
    if (!ref) return;
    const m = { ...(SG.store.get(SEEN, {}) || {}) };
    m[ref] = SG.clock.now();
    SG.store.set(SEEN, m);
  };
  shell.followFresh = (ref) => { const r = follows().groups.flatMap((g) => g.rows).find((x) => x.f.ref === ref); return !!r && isFresh(r); };
  const sideFollowing = () => {
    if (shell.portal()) return "";
    const m = follows();
    if (!m.list.length) return "";
    m.groups = m.groups.map((g) => ({ ...g, rows: g.rows.filter((r) => allowed(r.f.route)) }));
    if (!m.groups.some((g) => g.rows.length)) return "";
    const row = (r) => {
      const bars = r.days.length && has("bars") ? ui.bars(r.days, { aria: r.aria }) : "";
      const dot = isFresh(r) ? `<i class="sg-side-new" role="img" aria-label="New" data-ui></i>` : "";
      /* a member leads with their face and opens a hover card (sidePop) */
      const person = r.f.type === "leg";
      const face = person && has("portrait") ? ui.portrait({ portrait: db(() => SG.db.portrait(r.f.ref, "thumb"), null) }, { size: "s", square: true, alt: "", cls: "sg-side-face" }) : "";
      return `<a class="sg-nav-i sg-nav-i--sub${person ? " sg-nav-i--person" : ""}" href="${esc(r.f.route || "#/today")}"${person ? ` data-side-person="${esc(r.f.ref)}"` : ` title="${esc(r.f.name)}"`}${tag(r.f.src)}>${face}<span>${esc(r.f.name)}</span>${dot}${bars}</a>`;
    };
    /* bills stand under Following itself; committees, people and places carry their own small head */
    const group = (g) => !g.rows.length ? "" :
      `${g.key === "bill" ? "" : `<h3 class="sg-side-sub" data-ui>${g.label}</h3>`}<nav class="sg-nav" aria-label="${g.label}">${g.rows.map(row).join("")}</nav>`;
    /* the head is a link to #/following, the whole list on its own page (Tal, Nov 5 r2) */
    const head = allowed("#/following")
      ? `<a class="sg-side-hl" href="#/following" data-tab="following" data-ui${document.body.dataset.tab === "following" ? ' aria-current="page"' : ""}>Following</a>`
      : `<span data-ui>Following</span>`;
    return `<h2 class="sg-side-h sg-side-h--days">${head}${shell.dayHeads(m.days)}</h2>` +
      m.groups.map(group).join("");
  };
  /* the hover card on a followed member: who they are, the latest things the record dates for them, and the newest
     moment ready to clip. It holds no controls and never takes the pointer; the row under the pointer stays the action */
  const sidePersonCard = (ref) => {
    const PL = SG.lane && SG.lane.people, p = personOf(ref);
    if (!PL || !p) return "";
    const sp = db(() => PL.sponsorship(p), null), act = db(() => PL.activityOf(p, sp), null);
    const clips = PL.clipReady ? db(() => PL.clipReady({ p, moments: PL.momentsOf(p), voice: PL.voiceOf ? PL.voiceOf(p) : [] }, null), []) || [] : [];
    const day = (at) => String(SG.time.date(at) || "").replace(/^[A-Z][a-z]{2}, /, "");
    const ICON = { vote: "count", bill: "doc", spoke: "record" };
    const rows = ((act && act.all) || []).slice(0, 3).map((a) =>
      `<li>${I(ICON[a.kind] || "doc")}<span class="sg-side-pop-t"${tag(a.src)}>${esc(a.text)}${a.what ? ` · ${esc(a.what)}` : ""}</span><time${tag(a.src)}>${esc(day(a.at))}</time></li>`).join("");
    const c0 = clips[0];
    const qRaw = c0 ? String(c0.text || "").replace(/\s+/g, " ").trim() : "";
    const qShort = qRaw.length > 108 ? qRaw.slice(0, qRaw.lastIndexOf(" ", 108) > 48 ? qRaw.lastIndexOf(" ", 108) : 108) + "…" : qRaw;
    const clip = c0 && can("watch")
      ? `<div class="sg-side-pop-clip"><span class="sg-side-pop-th">${c0.still ? `<img src="${esc(c0.still)}" alt="" decoding="async"${tag(c0.ssrc)}>` : I("play")}</span>` +
        `<span class="sg-side-pop-q"><q data-verbatim${tag(c0.src)}>${esc(qShort)}</q><small>${I("clip")}<span${tag(clips.map((x) => x.src))}>${clips.length}</span><span data-ui> ${clips.length === 1 ? "moment" : "moments"} ready to clip</span></small></span></div>` : "";
    const party = has("peopleParty") ? ui.peopleParty(p) : "";
    return `<div class="sg-side-pop-who">${has("portrait") ? ui.portrait(p, { size: "m", square: true, alt: "", cls: "sg-side-pop-face" }) : ""}` +
      `<div><p class="sg-side-pop-n"${tag(p.src)}>${esc(p.display_name || p.name || "")}</p><p class="sg-side-pop-s"><span${tag(p.src)}>${esc(p.district_label || "")}</span>${party ? `<span class="sg-side-pop-party">${party}</span>` : ""}</p></div></div>` +
      (rows ? `<ul class="sg-side-pop-l">${rows}</ul>` : "") + clip;
  };
  const sidePop = { el: null, a: null, timer: 0 };
  const closeSidePop = () => {
    clearTimeout(sidePop.timer); sidePop.timer = 0;
    if (sidePop.a) sidePop.a.removeAttribute("aria-describedby");
    sidePop.a = null;
    if (sidePop.el) { sidePop.el.hidden = true; sidePop.el.innerHTML = ""; }
  };
  const openSidePop = (a) => {
    if (!a || !a.isConnected) return;
    const html = db(() => sidePersonCard(a.getAttribute("data-side-person")), "");
    if (!html) { closeSidePop(); return; }
    let el = sidePop.el;
    if (!el || !el.isConnected) {
      el = sidePop.el = document.createElement("div");
      el.id = "sg-side-pop"; el.className = "sg-side-pop"; el.setAttribute("role", "tooltip"); el.setAttribute("data-mark-scope", "");
      el.addEventListener("error", (ev) => {
        const img = ev.target;
        if (!img || img.tagName !== "IMG") return;
        const th = img.closest(".sg-side-pop-th");
        if (th) th.innerHTML = I("play");
      }, true);
      document.body.appendChild(el);
    }
    if (sidePop.a && sidePop.a !== a) sidePop.a.removeAttribute("aria-describedby");
    sidePop.a = a;
    el.innerHTML = html;
    el.hidden = false;
    a.setAttribute("aria-describedby", "sg-side-pop");
    const side = a.closest(".sg-side"), r = a.getBoundingClientRect(), sr = side ? side.getBoundingClientRect() : r;
    const w = el.offsetWidth, h = el.offsetHeight, pad = 12;
    const left = Math.max(pad, Math.min(sr.right + pad, window.innerWidth - w - pad));
    const top = Math.max(pad, Math.min(r.top - 12, window.innerHeight - h - pad));
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  };
  const wireSidePop = () => {
    if (wireSidePop.done) return;
    wireSidePop.done = true;
    const hover = window.matchMedia ? window.matchMedia("(hover: hover) and (pointer: fine)") : null;
    const rowOf = (t) => (t && t.closest ? t.closest(".sg-side [data-side-person]") : null);
    document.addEventListener("mouseover", (e) => {
      const a = rowOf(e.target);
      if (!a || !hover || !hover.matches || a === sidePop.a) return;
      clearTimeout(sidePop.timer);
      sidePop.timer = setTimeout(() => openSidePop(a), sidePop.a ? 60 : 220);
    });
    document.addEventListener("mouseout", (e) => {
      const a = rowOf(e.target);
      if (!a || rowOf(e.relatedTarget) === a) return;
      clearTimeout(sidePop.timer);
      sidePop.timer = setTimeout(closeSidePop, 90);
    });
    document.addEventListener("focusin", (e) => { const a = rowOf(e.target); if (a && a.matches(":focus-visible")) openSidePop(a); else if (sidePop.a) closeSidePop(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && sidePop.a) closeSidePop(); });
    document.addEventListener("scroll", () => { if (sidePop.a) closeSidePop(); }, true);
    SG.on("route", closeSidePop);
  };
  shell.sidePop = { open: openSidePop, close: closeSidePop };
  /* P0-5, one account state: the sample account reads "Sample account" where a name would be, with its firm under it and
     its Demo mark, never a named person under a Sign in button. Its one Sign in is a compact action on the same row (and
     the primary action in the You panel); a reader's own account keeps their name and the Settings gear there */
  const meName = (m) => (isOwn()
    ? `<span class="sg-foot-name"${tag(m.src)}>${esc(m.name || "")}</span>`
    : `<span class="sg-foot-name" data-ui>Sample account</span>`);
  const sideFoot = () => {
    const m = me() || {}, f = footFirm();
    const ownNow = isOwn();
    const signIn = !ownNow && canSign();
    const end = signIn
      ? (has("button") ? ui.button("Sign in", { kind: "secondary", size: "s", act: "signin", cls: "sg-foot-in" }) : "")
      : (has("button") ? ui.button("", { kind: "quiet", icon: "settings", href: "#/settings", aria: "Settings", cls: "sg-foot-set" }) : "");
    return `<div class="sg-foot${ownNow ? "" : " sg-foot--sample"}"><button class="sg-foot-me" type="button" data-act="you" aria-haspopup="dialog">${initials()}` +
      `<span class="sg-foot-t"><span class="sg-foot-top">${meName(m)}${demoFlag()}</span>` +
      `<span class="sg-foot-firm"><span${tag(f.src)}>${esc(f.name || (ownNow ? m.role : "") || "")}</span></span></span></button>${deskMark()}${end}</div>`;
  };
  /* the operator's one desk mark: drawn by the operator bundle only (app/operator/desk.js), never for anyone else */
  const deskMark = () => (SG.desk && typeof SG.desk.footMark === "function" ? SG.desk.footMark() : "");

  /* every clock time the shell prints keeps "9:12 AM" on one line (ui.nbTime, kit-ui) */
  const nbT = (s) => (typeof ui.nbTime === "function" ? ui.nbTime(s) : String(s == null ? "" : s));
  /* the plain live date under the phone title ("Fri, Dec 4"), the one clock on a phone screen */
  const dateLabel = () => (SG.clock && SG.time ? SG.time.date(SG.clock.now()) : "");

  /* W30A: the places stay in their SG-11 order under three small section heads. Each group is a labelled group inside the one
     Places nav, so every place keeps its data-tab, href, aria-current and count exactly as before */
  const SIDE_GROUPS = [
    ["daily", "Daily", ["today", "alerts", "watch", "calendar"]],
    ["legislation", "Legislation", ["bills", "amendments", "people", "committees"]],
    ["team", "Team", ["lists", "feedback", "team", "count", "reports"]],
  ];
  /* places that live inside another place on the desk: Hearings is a tab of Watch */
  const OFF_SIDE = new Set(["hearings"]);
  const sideGroups = (tab) => {
    const used = new Set();
    const groups = SIDE_GROUPS.map(([key, label, tabs]) => {
      tabs.forEach((k) => used.add(k));
      /* a group whose every place is gated off drops its head too */
      const rows = tabs.map((k) => PLACES.find((p) => p.tab === k)).filter(shown);
      if (!rows.length) return "";
      return `<div class="sg-side-group" role="group" aria-labelledby="sg-side-g-${key}"><h2 class="sg-side-group-h" id="sg-side-g-${key}" data-ui>${esc(label)}</h2>` +
        `${rows.map((p) => navItem(p, tab)).join("")}</div>`;
    }).join("");
    /* a place no group names yet still shows, after the groups, so a new place never drops off the sidebar */
    const rest = PLACES.filter((p) => !used.has(p.tab) && !OFF_SIDE.has(p.tab) && shown(p)).map((p) => navItem(p, tab)).join("");
    return groups + rest;
  };

  /* the portal's three places; with more than one list, each list sits under Watch lists with what it still needs */
  const portalNav = (tab) => {
    const p = portalPlaces(), cur = curClient();
    const sub = (l) => `<a class="sg-nav-i sg-nav-i--sub sg-nav-i--plist" href="${esc(listHref(l))}" data-portal-list="${esc(l.id)}" title="${esc(l.name)}"${cur === `list:${l.id}` ? ' aria-current="page"' : ""}${tag(l.src)}>` +
      `<span>${esc(l.name)}</span>${needN(l)}</a>`;
    return `<nav class="sg-nav sg-nav--portal" aria-label="Places" data-portal>${navItem(p.lists, tab)}${p.subs.map(sub).join("")}${p.rest.map((x) => navItem(x, tab)).join("")}</nav>`;
  };
  const sideMain = (tab) => (shell.portal() ? portalNav(tab)
    : `<button class="sg-nav-i sg-side-find" type="button" data-act="search" data-ui>${I("search")}<span>Search</span></button>` +
    `<nav class="sg-nav" aria-label="Places">${sideGroups(tab)}</nav>`);
  parts.sidebar = (o = {}) =>
    `<aside class="sg-side" data-mark-scope aria-label="Places">` +
    `<div class="sg-brand-row"><a class="sg-brand" href="${esc(homeHref())}" data-home aria-label="${shell.portal() ? "StateGov" : "StateGov, Today"}">${has("mark") ? ui.mark(30) : ""}<b data-ui>StateGov</b></a>` +
    /* W106M: the toggle folds the sidebar to its 56px icon strip on every desktop page (Cmd/Ctrl+\ too); Search joins the
       strip when the top bar is not there to hold it */
    `<button class="sg-side-tog" type="button" data-act="side-toggle" aria-expanded="true" aria-label="Collapse sidebar" title="Collapse sidebar (${MAC_KEYS ? "Cmd" : "Ctrl"}+\\)" aria-keyshortcuts="${MAC_KEYS ? "Meta" : "Control"}+Backslash">${I("sidebar")}</button></div>` +
    /* rule 55: the six places stay pinned under the logo and only the lists below them scroll, apart from the page. In a
       window too short for that, the places and the lists scroll together (shell.css), so every row can be reached */
    `<div class="sg-side-body"><div class="sg-side-main" data-side="main">${sideMain(o.tab)}</div>` +
    `<div class="sg-side-scroll"><div data-side="clients">${sideClients()}</div><div data-side="following">${sideFollowing()}</div></div></div><div data-side="plan">${planLine()}</div>${sideFoot()}</aside>`;

  parts.topbar = (o = {}) =>
    `<header class="sg-top"><a class="sg-top-back" href="#/today" data-act="up" data-shell-up hidden>${I("back")}<span data-shell-up-label data-ui>Today</span></a>` +
    `<div class="sg-top-t" data-mark-scope><span class="sg-top-tt" data-shell-title data-ui>${esc(o.title || "")}</span><span class="sg-top-flag" data-shell-flag></span></div>` +
    `<div class="sg-top-acts" data-shell-acts>${o.actions || ""}</div><span class="sg-top-sp"></span>` +
    /* Past | Present and the clock live in the You panel and the Menu sheet; the bar keeps Feedback and search. The dock slot
       holds the live dock on desktop (components/dock.js), a slim pill beside them instead of glass over the page */
    `<div class="sg-top-dock" data-dock-slot></div>` +
    `${has("button") ? ui.button("Feedback", { kind: "quiet", size: "s", icon: "feedback", act: "app-feedback", cls: "fbx-top", attrs: "data-app-feedback" }) : ""}<button class="sg-search" type="button" data-act="search" aria-keyshortcuts="Meta+K">${I("search")}<span data-ui data-search-label>${esc((shell.searchScope && shell.searchScope.label) || "Search")}</span>${has("kbd") ? ui.kbd("⌘K") : ""}</button></header>`;

  /* the iOS nav bar: a pushed page ([data-pushed], SG.shell.back) shows the glass Back circle and an inline title; a top
     page shows a large title. The clock is the subtitle on every page, the one clock on a phone screen. The
     signed-in sample user's tile carries its own small Demo mark (never a loose Demo chip in the bar). */
  parts.phead = (o = {}) =>
    `<header class="sg-phead${o.field ? " sg-phead--field" : ""}"${o.back ? " data-pushed" : ""}${o.clock === false ? "" : " data-clock"} data-mark-scope>` +
    `<button class="sg-phead-back" type="button" data-act="back" data-back="${esc(o.back || "#/today")}" aria-label="Back"${o.back ? "" : " hidden"}>${I("back")}</button>` +
    `<a class="sg-phead-brand" href="${esc(homeHref())}" data-home aria-label="${shell.portal() ? "StateGov" : "StateGov, Today"}">${has("mark") ? ui.mark(32) : ""}</a>` +
    `<div class="sg-phead-t"><span class="sg-phead-tt" data-shell-title data-ui>${esc(o.title || "")}</span>` +
    `<span class="sg-phead-sub" data-clock-label="date" data-src="derived:clock-calibration">${esc(dateLabel())}</span></div>` +
    `<button class="sg-you" type="button" data-act="you" aria-haspopup="dialog" aria-label="${esc(youName())}">${initials({ size: "md" })} ${demoFlag()}</button></header>`;

  /* the glass Back circle for a page that draws its own Back (a full-screen flow such as set-up, where the nav bar is
     hidden): the same Liquid Glass circle as the nav bar's Back. o.attrs carries the page's own hook (data-ob-go="back"),
     o.href makes it a link, o.field puts it on a photo or field */
  parts.back = (o = {}) => {
    const cls = `sg-back-glass${o.field ? " sg-back-glass--field" : ""}${o.cls ? " " + o.cls : ""}`;
    /* o.icon "x": the same glass circle closes a flow's first step (iOS 26 close) */
    const icon = o.icon === "x" ? "x" : "back";
    const aria = esc(o.aria || (icon === "x" ? "Close" : "Back"));
    return o.href
      ? `<a class="${cls}" href="${esc(o.href)}" aria-label="${aria}" data-ui ${o.attrs || ""}>${I(icon)}</a>`
      : `<button class="${cls}" type="button" aria-label="${aria}" data-ui ${o.attrs || ""}>${I(icon)}</button>`;
  };
  shell.backCircle = parts.back;

  /* the status bar the device frame draws (html[data-frame=ios], phone widths): the clock's h:mm (no AM/PM, as on iOS; FC44: one clock on screen, never a fixed 9:41), signal, wifi, battery */
  const sbarTime = () => (SG.clock && SG.time ? SG.time.clock(SG.clock.now()).replace(/\s*[AP]M$/i, "") : "");
  parts.sbar = () =>
    `<div class="sg-sbar" aria-hidden="true" data-ui><span class="sg-sbar-t" data-clock-label="sbar" data-src="derived:clock-calibration">${esc(sbarTime())}</span><span class="sg-sbar-g">` +
    `<svg class="sg-sbar-sig" viewBox="0 0 18 12" fill="currentColor"><rect x="0" y="7.6" width="3.2" height="4.4" rx="1"/><rect x="4.9" y="5.2" width="3.2" height="6.8" rx="1"/><rect x="9.8" y="2.6" width="3.2" height="9.4" rx="1"/><rect x="14.7" y="0" width="3.2" height="12" rx="1"/></svg>` +
    `<svg class="sg-sbar-wifi" viewBox="0 0 17 12" fill="currentColor"><path d="M8.5 2.3c2.4 0 4.6.9 6.3 2.5l1.3-1.3A10.8 10.8 0 0 0 8.5.4C5.6.4 2.9 1.5.9 3.5l1.3 1.3a9 9 0 0 1 6.3-2.5Z"/><path d="M8.5 5.9c1.4 0 2.7.5 3.7 1.4l1.3-1.3A7.2 7.2 0 0 0 8.5 4a7.2 7.2 0 0 0-5 2l1.3 1.3a5.3 5.3 0 0 1 3.7-1.4Z"/><path d="M8.5 9.4c.5 0 1 .2 1.4.5L8.5 11.6 7.1 9.9c.4-.3.9-.5 1.4-.5Z"/></svg>` +
    `<svg class="sg-sbar-bat" viewBox="0 0 28 13" fill="currentColor"><rect x=".6" y=".6" width="23.6" height="11.8" rx="3.6" fill="none" stroke="currentColor" stroke-width="1.1" opacity=".4"/><rect x="2.3" y="2.3" width="20.2" height="8.4" rx="2.1"/><path d="M25.6 4.4v4.2c.9-.3 1.5-1.2 1.5-2.1s-.6-1.8-1.5-2.1Z" opacity=".45"/></svg>` +
    `</span></div>`;

  /* o.tab "menu" draws the Menu tab selected (the component sheet) */
  parts.capsule = (o = {}) => {
    menuGlyph();
    const mOn = o.tab === "menu" || menuOn(o.tab);
    /* W106O: a team leader's bar is their three places, with no Menu: the account and Settings sit behind their tile */
    if (shell.portal()) {
      const p = portalPlaces();
      return `<nav class="sg-cap sg-cap--portal${o.field ? " sg-cap--field" : ""}" aria-label="Tabs" data-portal><div class="sg-tabs">` +
        [p.lists, ...p.rest].map((x) => `<a class="sg-tab" href="${esc(x.href)}" data-tab="${x.tab}" data-ui${o.tab === x.tab ? ' aria-current="page"' : ""}>${I(x.icon)}<span>${esc(x.short || x.label)}</span>` +
          `${x.count === "inbox" ? (SG.inbox ? SG.inbox.badge() : `<span class="sg-nav-n" data-inbox-n data-ui hidden></span>`) : ""}</a>`).join("") +
        `</div><button class="sg-circle" type="button" data-act="search" aria-label="Search"${o.tab === "search" ? ' aria-current="page"' : ""}>${I("search")}</button></nav>`;
    }
    return `<nav class="sg-cap${o.field ? " sg-cap--field" : ""}" aria-label="Tabs"><div class="sg-tabs">` +
      tabs().map((k) => { const p = place(k); if (!open(p)) return ""; return `<a class="sg-tab" href="${p.href}" data-tab="${k}" data-ui${o.tab === k && !mOn ? ' aria-current="page"' : ""}>${I(p.icon)}<span>${esc(p.short || p.label)}</span></a>`; }).join("") +
      `<button class="sg-tab" type="button" data-act="menu" data-menu-tab aria-haspopup="dialog" data-ui${mOn ? ' aria-current="page"' : ""}>${I("menu")}<span>Menu</span></button>` +
      `</div><button class="sg-circle" type="button" data-act="search" aria-label="Search"${o.tab === "search" ? ' aria-current="page"' : ""}>${I("search")}</button></nav>`;
  };

  /* the Menu sheet on the phone: one short list (Tal, Nov 5 r2). The viewer (Demo) on top, then Calendar, Hearings, Bills,
     Search and Following, then Settings. What the viewer follows opens on its own page (#/following), so the sheet stays
     one thumb's reach. A tap goes there and the sheet puts itself away (the click handler). o.tab marks the current place. */
  parts.menu = (o = {}) => {
    const r = SG.parse ? SG.parse() : null;
    /* a place matched by its route (Draft room, Amendments) is the current place, whatever tab its surface reports, as paintTabs marks it */
    const byRoute = r && [...PLACES, ...MORE, ...SETTINGS_PLACES].find((p) => p.route && p.route === r.name);
    const tab = o.tab != null ? o.tab : byRoute ? byRoute.tab : document.body.dataset.tab;
    const org = isOrg();
    const m = me() || {}, f = footFirm();
    const head = `<button class="sg-foot-me sg-menu-me" type="button" data-act="you" aria-haspopup="dialog">${initials({ size: "md" })}` +
      `<span class="sg-foot-t"><span class="sg-foot-top">${meName(m)}${demoFlag()}</span>` +
      `<span class="sg-foot-firm"><span${tag(f.src)}>${esc(f.name || (isOwn() ? m.role : "") || "")}</span></span></span></button>`;
    /* W106H: Hearings is Watch's Live & Recent tab, so the sheet lists Watch only */
    const all = PLACES.concat(MORE, SETTINGS_PLACES.filter((p) => p.tab === "connect" || p.tab === "security")).filter((p) => shown(p) && !OFF_SIDE.has(p.tab));
    const byTab = (k) => all.find((p) => p.tab === k);
    /* the shortcuts: Alerts, Lists, Calendar, Reports and Team as one row of tiles, less what the tab bar holds */
    const bar = tabs();
    const quick = QUICK.filter((k) => !bar.includes(k)).map(byTab).filter((p) => p && !gateOf(p));
    const skip = (p) => quick.includes(p) || bar.includes(p.tab);
    const top = (MENU_TOP[org ? "organization" : seatId()] || MENU_TOP.lobbyist).map(byTab).filter((p) => p && !gateOf(p) && !skip(p));
    const rest = all.filter((p) => !top.includes(p) && !skip(p));
    const tile = (p) => `<a class="sg-quick" href="${esc(p.href)}" data-tab="${p.tab}" data-ui${tab === p.tab ? ' aria-current="page"' : ""}>${I(p.icon)}` +
      `<span>${esc(p.short || p.label)}</span>${p.count === "inbox" ? (SG.inbox ? SG.inbox.badge() : `<span class="sg-nav-n" data-inbox-n data-ui hidden></span>`) : ""}</a>`;
    const row = (p) => navItem(p, tab);
    /* the current place lives under More: the sheet opens with More open, so the reader sees where they are */
    const curOn = !!tab && rest.some((p) => p.tab === tab);
    return `<div class="sg-drawer" data-drawer data-mark-scope>${head}` +
      (quick.length ? `<nav class="sg-quicks" aria-label="Shortcuts">${quick.map(tile).join("")}</nav>` : "") +
      (top.length ? `<nav class="sg-nav" aria-label="Places">${top.map(row).join("")}</nav>` : "") +
      `<div class="sg-drawer-more">` +
      `<button class="sg-nav-i sg-drawer-more-b" type="button" data-act="menu-more" data-menu-more aria-expanded="${curOn}" aria-controls="sg-menu-rest" data-ui>${I("more")}<span>More</span>${I("chev", "sg-drawer-chev")}</button>` +
      `<div class="sg-drawer-rest" id="sg-menu-rest" data-menu-rest${curOn ? "" : " hidden"}><nav class="sg-nav" aria-label="More places">${rest.map(row).join("")}</nav></div></div>` +
      planLine("sg-plan--menu") +
      `<nav class="sg-nav sg-drawer-end" aria-label="Settings">${SETTINGS_PLACES.filter((p) => p.tab !== "connect" && p.tab !== "security" && open(p)).map(row).join("")}` +
      /* the Feedback button (core/app-feedback.js), shown once it is on for this reader (html[data-app-feedback-on]) */
      `<button class="sg-nav-i" type="button" data-act="app-feedback" data-app-feedback data-ui>${I("feedback")}<span>Send feedback</span></button></nav></div>`;
  };

  parts.you = () => {
    const m = me() || {}, f = footFirm();
    const ownNow = isOwn();
    const mode = shell.theme();
    const nm = ownNow ? `<span class="sg-me-name"${tag(m.src)}>${esc(m.name || "")}</span>` : `<span class="sg-me-name" data-ui>Sample account</span>`;
    return `<div class="sg-me" data-mark-scope>${initials({ size: "lg" })}<span class="sg-me-t"><span class="sg-me-top">${nm}${demoFlag()}</span>` +
      `<span class="sg-me-firm">${meLine(m, f)}</span></span></div>` +
      /* the reader's own account: Sign in under the sample account, Sign out under their own */
      (canSign() ? `<div class="sg-you-block sg-you-sign">${ownNow
        ? (has("button") ? ui.button("Sign out", { kind: "secondary", act: "signout" }) : "")
        : `${has("button") ? ui.button("Sign in", { kind: "primary", act: "signin" }) : ""}`}</div>` : "") +
      `<div class="sg-you-block"><h3 class="sg-menu-label" data-ui>Appearance</h3>${has("seg") ? ui.seg([{ value: "auto", label: "Auto" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }], mode, { name: "theme", aria: "Appearance", wide: true }) : ""}</div>` +
      (has("menu") ? ui.menu((shell.portal() ? SETTINGS_PLACES.filter((p) => p.tab === "settings" || p.tab === "changelog") : MORE.concat(SETTINGS_PLACES)).filter(shown).map((p) => {
        const to = gateOf(p);
        return { icon: p.icon, label: p.label, href: to || p.href, aside: to ? lockPill(to) : p.count === "changelog" && SG.changelog ? SG.changelog.badge() : "" };
      }), { sheet: true, label: "More places" }) : "");
  };

  /* a whole shell at a given size, for the component sheet and screen frames */
  parts.frame = (o = {}) => {
    const w = o.w || 390, h = o.h || 844;
    return `<div class="sg-device" data-w="${w}" data-h="${h}"><div class="sg-shell" data-device style="width:${w}px;height:${h}px">` +
      `<div class="sg-app">${parts.sidebar({ tab: o.tab })}${parts.topbar({ title: o.title, actions: o.actions })}${parts.phead({ title: o.title })}` +
      `<main class="sg-col" tabindex="-1"><div class="sg-frame"><div class="sg-view">${o.content || ""}</div>` +
      `${o.rail ? `<aside class="sg-rail" aria-label="Rail">${o.rail}</aside>` : ""}</div></main>${parts.capsule({ tab: o.tab })}</div></div></div>`;
  };

  /* ---------- mount ---------- */
  let mounted = false, customTitle = null;
  const $ = (sel) => { const s = appShell(); return s ? s.querySelector(sel) : null; };
  const railEl = () => { const s = appShell(); return s ? [...s.querySelectorAll(".sg-rail[data-shell-rail]")].find((el) => !el.closest("[data-ghost]")) || null : null; };
  shell.mount = () => {
    const view = document.getElementById("view");
    if (mounted || !view) return false;
    const sh = view.closest(".sg-shell"), app = view.closest(".sg-app"), col = view.closest(".sg-col"), frame = view.closest(".sg-frame");
    if (!sh || !app || !col || !frame) return false;
    sh.setAttribute("data-shell", "");
    menuGlyph();
    const tab = document.body.dataset.tab;
    app.insertBefore(SG.h(parts.sidebar({ tab })), col);
    syncSide();
    document.body.toggleAttribute("data-portal", shell.portal());
    app.insertBefore(SG.h(parts.topbar({})), col);
    app.insertBefore(SG.h(parts.phead({})), col);
    frame.appendChild(SG.h(`<aside class="sg-rail" data-shell-rail aria-label="Rail" hidden></aside>`));
    /* the bottom scroll edge: text that scrolls under the capsule and the search circle fades out instead of peeking between them */
    app.appendChild(SG.h(`<div class="sg-edge-b" aria-hidden="true"></div>`));
    /* the stage: an image in flight between two pages moves here, under the chrome (SG.shell.stage) */
    app.appendChild(SG.h(`<div class="sg-stage" data-shell-stage aria-hidden="true"></div>`));
    watchStage(app.querySelector(":scope > [data-shell-stage]"));
    app.appendChild(SG.h(parts.capsule({ tab })));
    app.appendChild(SG.h(parts.sbar()));
    sh.appendChild(SG.h(`<div class="sg-toasts" aria-live="polite"></div>`));
    mounted = true;
    if (window.ResizeObserver) new ResizeObserver(() => { placeRail(); paintOwnTitle(); }).observe(sh);
    if (window.MutationObserver) {
      let pend = 0;
      new MutationObserver(() => { if (!pend) pend = requestAnimationFrame(() => { pend = 0; ui.wire(view); paintOwnTitle(); }); }).observe(view, { childList: true, subtree: true });
    }
    /* iOS: once the page scrolls under the bar, the large title folds into the inline title ([data-compact]) */
    let foldPend = 0;
    /* --fold runs 0 to 1 over the first 24 of scroll, so the edge and the large title move with the finger instead of snapping */
    const fold = () => {
      foldPend = 0;
      const h = app.querySelector(".sg-phead");
      if (!h) return;
      const y = Math.max(0, col.scrollTop), f = String(Math.round(Math.min(1, y / 24) * 1000) / 1000);
      if (h.style.getPropertyValue("--fold") !== f) h.style.setProperty("--fold", f);
      h.toggleAttribute("data-compact", y > 24);
      if (phoneOwn || pushOwn) tfold();
    };
    col.addEventListener("scroll", () => { if (!foldPend) foldPend = requestAnimationFrame(fold); }, { passive: true });
    /* a resize settles the sidebar on the current row again (the absolute target above) */
    let sideRz = 0;
    addEventListener("resize", () => { if (!sideRz) sideRz = requestAnimationFrame(() => { sideRz = 0; paintSideHere(); }); }, { passive: true });
    /* the sidebar list fades at its top edge once scrolled (OWN-O41); scroll does not bubble, so listen in capture */
    sh.addEventListener("scroll", (e) => {
      const t = e.target;
      if (t && t.classList && (t.classList.contains("sg-side-scroll") || t.classList.contains("sg-side-body"))) t.toggleAttribute("data-scrolled", t.scrollTop > 2);
    }, { capture: true, passive: true });
    syncTheme();
    return true;
  };

  const placeRail = () => {
    const r = railEl(), view = document.getElementById("view");
    if (!r || !view) return;
    /* from 1024 to 1279 the rail folds after the page's own content (rule 39), except under Today's hero by design; a page
       that must fold it higher opts in with data-rail-fold="hero" */
    const route = SG.parse ? SG.parse() : null;
    const frame = view.closest(".sg-frame"), fold = view.querySelector('[data-rail-fold="hero"]') || (route && route.name === "today" ? view.querySelector("[data-rail-fold]") : null);
    const w = widthOf(view);
    const target = fold && !r.hidden && w >= BP.desk && w < BP.rail ? fold : frame;
    if (target && r.parentNode !== target) target.appendChild(r);
  };
  shell.rail = (html) => {
    const r = railEl();
    if (!r) return null;
    r.innerHTML = html || "";
    r.hidden = !html;
    placeRail();
    if (html) railHold();
    if (html) ui.wire(r);
    return r;
  };
  shell.actions = (html) => { const a = $("[data-shell-acts]"); if (a) a.innerHTML = html || ""; return a; };
  const routeTitle = () => document.title.replace(/\s·\sStateGov$/, "").replace(/^StateGov$/, "");
  /* the title: SG.shell.title(text, src) names the page in the top bar and the phone nav bar. With {phone: true} only the
     phone's large title (and its compact title on scroll) takes the record's name, so a page whose record names it
     ("Larkspur Public Affairs" on Team) shows one title on a phone and drops its own heading there; the desktop top bar
     keeps the route's title over the page's own heading. */
  /* a title that changes rolls (rule 37, ui.swapText): the last text asked for in a frame rolls in once, so a route
     change that names the page twice in one frame ("Watch", then the record's name) never shows the first name; the
     first route's paints (its first two frames) set the text at once */
  const titleTo = new Map();
  let titleRaf = 0, titleReady = false, titleArmed = false;
  const rollTitle = (el, text) => {
    if (!titleReady || !ui.swapText) { el.textContent = text; return; }
    titleTo.set(el, text);
    if (titleRaf) return;
    titleRaf = requestAnimationFrame(() => {
      titleRaf = 0;
      titleTo.forEach((t, e) => { const r = ui.swapText(e, t, { text: true }); if (r && r.finished) r.finished.then(() => paintOwnTitle()); });
      titleTo.clear();
    });
  };
  /* rule 45: a pushed phone screen's inline nav title is the object's short name. With no SG.shell.title from the page it
     is the route's place name ("Search", "Count", "Calendar"), never a long route title ("Search the record", "HB1001 Senate
     count"); a record page names itself through SG.shell.title (or its route title: a client's name). */
  const PHONE_NAMES = { search: "Search", count: "Count", calendar: "Calendar", hearings: "Hearings", following: "Following", inbox: "Alerts", settings: "Settings", connect: "Connect your AI", clip: "Clip" };
  const phoneName = () => {
    const r = SG.parse ? SG.parse() : null;
    return (r && PHONE_NAMES[r.name]) || routeTitle();
  };
  /* the words a title shows: the top bar (inTop) or the phone nav bar */
  const titleFor = (inTop) => {
    if (customTitle && !(customTitle.phone && inTop)) return customTitle;
    const s = appShell();
    if (!inTop && s && s.querySelector(".sg-phead[data-pushed]")) return { text: phoneName(), src: null };
    return { text: routeTitle(), src: null };
  };
  const paintTitle = () => {
    const s = appShell();
    if (!s) return;
    const pick = (el) => titleFor(!!el.closest(".sg-top"));
    s.querySelectorAll("[data-shell-title]").forEach((el) => {
      const t = pick(el), l = ids(t.src);
      if (titleTo.has(el) || el.textContent !== t.text) rollTitle(el, t.text);
      if (l.length) { el.setAttribute("data-src", l.join(" ")); el.removeAttribute("data-ui"); } else { el.removeAttribute("data-src"); el.setAttribute("data-ui", ""); }
    });
    const ph = s.querySelector(".sg-phead");
    if (ph) ph.toggleAttribute("data-record", !!(customTitle && customTitle.phone));
    s.querySelectorAll("[data-shell-flag]").forEach((el) => {
      const l = ids(pick(el).src), kind = l.length ? SG.kindOf(l.join(" ")) : null;
      el.innerHTML = (kind === "demo" || kind === "generated") && has("flag") ? ui.flag(kind) : "";
    });
    if (!titleArmed) { titleArmed = true; requestAnimationFrame(() => requestAnimationFrame(() => { titleReady = true; })); }
  };
  shell.title = (text, src, o = {}) => { customTitle = text == null ? null : { text: String(text), src, phone: !!(o && o.phone) }; paintTitle(); };
  /* one back control (rule 39). SG.shell.back(parentHref, {label}) pushes the page: on a phone the nav bar's glass Back
     circle (SG.back with that fallback); on a desktop "‹ <parent page name>" at the top bar's leading edge, a link to the
     parent (history back when the parent is the page we came from). label defaults to the parent's place name ("Today",
     "Hearings", "Local"); pass the record's name for a record parent ({label: "School board"}). null hides both. Lanes draw
     no Back of their own, no breadcrumb and no title before it. {history: true}: a page opened from many places (a watch
     list: Today, the sidebar, a bill) shows "‹ Back" on a desktop and returns to wherever the reader came from, as the
     browser's Back does; opened straight from a link, it shows the parent instead. */
  const UP_NAMES = { today: "Today", watch: "Watch", calendar: "Calendar", hearings: "Hearings", bills: "Bills", team: "Team", search: "Search", following: "Following", alerts: "Alerts", report: "Reports", settings: "Settings", count: "Count" };
  const upName = (href) => {
    const p = PLACES.find((x) => x.href === href);
    if (p) return p.label;
    const k = String(href || "").replace(/^#\//, "").split(/[/?]/)[0];
    return UP_NAMES[k] || (k ? k.charAt(0).toUpperCase() + k.slice(1) : "Today");
  };
  let lastHash = "";
  window.addEventListener("hashchange", (e) => { try { lastHash = new URL(e.oldURL).hash; } catch (err) { lastHash = ""; } });
  /* P1-7: a child page names its logical parent, never the last page visited: Progress sits under Watch lists
     and outside reviews under Reviews. A parent this plan leaves out is
     skipped, so the link never points at a page that would turn the reader back to Today */
  const PARENT_OF = { progress: "#/lists", reviews: "#/feedback" };
  shell.back = (fallback, o = {}) => {
    const s = appShell();
    if (!s) return null;
    const rt = fallback && SG.parse ? SG.parse() : null;
    const parent = rt && allowed(PARENT_OF[rt.name]) ? PARENT_OF[rt.name] : null;
    if (parent) { fallback = parent; o = Object.assign({}, o, { history: false, label: null }); }
    let href = fallback ? (typeof fallback === "string" ? fallback : "#/today") : null;
    const up = s.querySelector("[data-shell-up]");
    if (up) {
      /* rule 55: a place in the sidebar is a root on a desktop, so it shows no back link there (Calendar, Hearings);
         the phone keeps its Back circle, since those places open from You there */
      up.hidden = !href || deskRoot(SG.parse ? SG.parse() : null);
      const hist = !!(href && o && o.history && SG._depth > 0);
      up.toggleAttribute("data-up-back", hist);
      if (href) {
        up.setAttribute("href", href);
        const label = hist ? "Back" : (o && o.label) || upName(href);
        if (hist) up.setAttribute("aria-label", "Back"); else up.setAttribute("aria-label", `Back to ${label}`);
        const l = up.querySelector("[data-shell-up-label]");
        if (l) l.textContent = label;
      }
    }
    const b = s.querySelector(".sg-phead-back");
    if (!b) return null;
    /* W102D: a place on the phone tab bar (Bills, Count, Watch lists) is a tab root there: its index never wears a Back */
    const rt1 = SG.parse ? SG.parse() : null;
    if (rt1 && (tabs().includes(rt1.name) || shell.portal()) && tabRoot(rt1)) href = null;
    b.hidden = !href;
    const ph = b.closest(".sg-phead");
    if (ph) ph.toggleAttribute("data-pushed", !!href);
    /* body[data-pushed]: the page is pushed (rule 45), for the content head and the nav title below */
    document.body.toggleAttribute("data-pushed", !!href);
    if (href) b.setAttribute("data-back", href);
    /* a page that pushes itself after its route painted (an async render) gets its nav title now */
    if (mounted && href && document.title) paintTitle();
    return b;
  };
  /* rule 45, the phone title rule: the tab roots (Today, Watch and Team) keep a large title that folds into the bar;
     every other screen is pushed. A pushed screen whose page did not call SG.shell.back gets the nav bar's glass Back on
     the phone (history back, else Today) so it shows the inline title too; the desktop top bar is left as it is. */
  /* W102D: the bar's own places (Bills, Count, Watch lists) are roots too, so a tab never opens on a Back button */
  const ROOTS = { today: 1, watch: 1, team: 1, hearings: isOwn() ? 1 : 0, bills: 1, count: 1, lists: 1 };
  const ROOT_PATH = { team: "/team", bills: "/bills", count: "/count", lists: "/lists" };
  const tabRoot = (r) => {
    /* W106O: a team leader's roots are their own three places: the list they start on (or Watch lists), Reviews, Alerts */
    if (r && shell.portal()) return `#${r.path}` === shell.portalHome() || r.name === "reviews" || r.name === "inbox" || (r.name === "lists" && !(r.params && r.params.id));
    if (!r || !ROOTS[r.name]) return false;
    const p = String(r.path || "").replace(/\/+$/, "");
    if (ROOT_PATH[r.name]) return p === ROOT_PATH[r.name];
    return true;
  };
  shell.tabRoot = () => tabRoot(SG.parse ? SG.parse() : null);
  /* SG.shell.rootLine(parts, o): OWN-O54, the plain-text line under a tab root's large title ("Larkspur Public Affairs ·
     2 counts open, 3 reports to review"): body text, never a second heading. parts: [{text | html, src, cls}]; a part with
     no src is interface text (data-ui); empty parts are skipped. Each part keeps to one line and the dot sits before it,
     so the line wraps between parts. o.cls adds a class. Returns "" when no part has words. */
  shell.rootLine = (parts, o = {}) => {
    const list = (parts || []).filter((p) => p && ((p.text != null && p.text !== "") || p.html));
    if (!list.length) return "";
    return `<p class="sg-root-line${o.cls ? " " + esc(o.cls) : ""}">` + list.map((p, i) =>
      `<span class="sg-root-line-i${p.cls ? " " + esc(p.cls) : ""}"${p.html != null && !p.src ? "" : tag(p.src)}>${i ? '<span class="sg-root-line-dot" aria-hidden="true">·</span>' : ""}${p.html != null ? p.html : esc(String(p.text))}</span>`).join("") + `</p>`;
  };
  /* rule 55: the sidebar's places are desktop roots: the tab roots plus Calendar, Hearings and Following (its head links
     #/following) */
  /* P1-7: every place in the sidebar is a root (no back link on a desktop): Alerts, Calendar, Hearings, Bills, Amendments,
     People, Committees, Watch lists (the index, not one list) and Reports, with Following */
  const DESK_ROOTS = { calendar: 1, hearings: 1, following: 1, inbox: 1, people: 1, committees: 1, bills: 1, amendments: 1, reports: 1, lists: 1, feedback: 1 };
  const deskRoot = (r) => !!r && (tabRoot(r) || (!!DESK_ROOTS[r.name] && !(r.name === "lists" && r.params && r.params.id)));
  shell.deskRoot = () => deskRoot(SG.parse ? SG.parse() : null);
  const autoPush = () => {
    const s = appShell(), ph = s && s.querySelector(".sg-phead");
    if (!ph || ph.hasAttribute("data-pushed") || document.body.dataset.chrome === "none") return;
    const r = SG.parse ? SG.parse() : null;
    if (!r || tabRoot(r)) return;
    const b = ph.querySelector(".sg-phead-back");
    if (!b) return;
    b.hidden = false;
    b.setAttribute("data-back", "#/today");
    ph.setAttribute("data-pushed", "");
    document.body.setAttribute("data-pushed", "");
  };
  /* the page's own title (rule 27): a page that draws its own large heading (a visible h1 in the view) shows only that at
     rest. The phone nav bar's title stays hidden until the heading scrolls under the bar, then fades in with it (--tfold,
     0 to 1 over the heading's height); the desktop top bar drops its title. Nothing to call: the shell finds the h1. */
  let ownTitle = null;
  const findOwnTitle = () => {
    const view = document.getElementById("view");
    if (!view) return null;
    /* a heading kept for screen readers (.vh, Today's "Today") is not on screen, so the bar keeps its own title over it */
    for (const h of view.querySelectorAll("h1")) if (h.getClientRects().length && !h.closest(".vh") && getComputedStyle(h).visibility !== "hidden") return h;
    return null;
  };
  /* rule 56: on a pushed phone screen whose page marks its content title ([data-nav-title]), the inline nav title shows
     only once that title has passed under the bar ([data-title-in]) and hides again when it comes back */
  let pushOwn = null;
  const titleIn = (ph) => {
    if (!(pushOwn && pushOwn.isConnected)) { ph.removeAttribute("data-title-in"); return; }
    const hr = ph.getBoundingClientRect(), r = pushOwn.getBoundingClientRect();
    ph.toggleAttribute("data-title-in", r.bottom <= hr.bottom + 1);
  };
  const tfold = () => {
    const ph = $(".sg-phead");
    if (!ph) return;
    titleIn(ph);
    let t = 1;
    if (phoneOwn && phoneOwn.isConnected) {
      const hr = ph.getBoundingClientRect(), r = phoneOwn.getBoundingClientRect();
      t = Math.max(0, Math.min(1, (hr.bottom - r.top) / Math.max(1, r.height)));
    }
    const v = String(Math.round(t * 1000) / 1000);
    if (ph.style.getPropertyValue("--tfold") !== v) ph.style.setProperty("--tfold", v);
  };
  /* rule 45 on a pushed screen: the page's first heading reads as a content head ([data-shell-h1], shell.css), and a
     heading that only repeats the nav title ("Calendar" under "Calendar") is said once, in the bar ([data-shell-dup]) */
  const normT = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
  const fitTitle = () => {
    const ph = $(".sg-phead"), tt = ph && ph.querySelector(".sg-phead-tt");
    if (!tt) return;
    /* an inline title too long for the bar steps down to 15 before it would cut ("Senate Revenue & Taxati...") */
    const inline = ph.hasAttribute("data-pushed") || ph.hasAttribute("data-compact") || ph.hasAttribute("data-own-title");
    ph.removeAttribute("data-fit");
    if (inline && tt.clientWidth && tt.scrollWidth > tt.clientWidth + 1) ph.setAttribute("data-fit", "s");
  };
  /* the desktop top bar drops its title for any visible h1 (rule 27); the phone bar folds only for a tab root's own large
     title ([data-head="large"], rule 45): a headline in a card is not a title, so the bar keeps "Local" over it */
  let phoneOwn = null;
  const paintOwnTitle = () => {
    const h1 = findOwnTitle();
    const ph = $(".sg-phead"), top = $(".sg-top");
    const pushed = !!(ph && ph.hasAttribute("data-pushed"));
    /* a tab root's own large title: marked [data-head="large"], or an h1 that opens the page (Team's firm name) */
    const view0 = document.getElementById("view");
    const opens = (h) => !!(view0 && h.getBoundingClientRect().top - view0.getBoundingClientRect().top < 48);
    /* a first heading marked [data-head="content"] is never the large title: the bar keeps the tab's own ("Team") */
    phoneOwn = !pushed && h1 && (h1.matches('[data-head="large"]') || (!h1.matches('[data-head="content"]') && opens(h1))) ? h1 : null;
    ownTitle = phoneOwn || h1;
    if (ph) ph.toggleAttribute("data-own-title", !!phoneOwn);
    if (top) top.toggleAttribute("data-own-title", !!h1);
    const view = document.getElementById("view");
    if (view) view.querySelectorAll("[data-shell-h1]").forEach((h) => { if (h !== h1) { h.removeAttribute("data-shell-h1"); h.removeAttribute("data-shell-dup"); } });
    if (h1) {
      h1.setAttribute("data-shell-h1", "");
      /* only interface words repeat a place name ("Calendar"); a record's own name (a person, a committee) stays in its card */
      const said = pushed && h1.hasAttribute("data-ui") ? titleFor(false).text : "";
      h1.toggleAttribute("data-shell-dup", !!(said && normT(said) === normT(h1.textContent)));
      /* W101A: one Demo mark per phone screen. A heading said once in the bar leaves its Demo mark alone where the title
         was; when the bar's account tile already carries Demo, that mark is not drawn twice */
      const tileDemo = !!(ph && ph.querySelector(".sg-you > .sg-flag--demo"));
      const dupDemo = h1.hasAttribute("data-shell-dup") && tileDemo;
      if (h1.parentElement) h1.parentElement.querySelectorAll(":scope > .sg-flag--demo").forEach((f) => f.toggleAttribute("data-shell-dup", dupDemo));
    }
    /* rule 56: the pushed screen's content title, marked by its lane; a heading said once in the bar ([data-shell-dup]) or
       one not on screen does not count, so the inline title stays at rest */
    pushOwn = null;
    if (pushed && view0) {
      for (const el of view0.querySelectorAll("[data-nav-title]")) {
        if (el.hasAttribute("data-shell-dup") || el.closest("[hidden]")) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== "hidden") { pushOwn = el; break; }
      }
    }
    if (ph) ph.toggleAttribute("data-nav-own", !!pushOwn);
    tfold();
    fitTitle();
  };
  shell.ownTitle = () => ownTitle;
  /* the stage: one layer for an image that moves from one page into the next (quote to room). It survives the route
     change, sits over the reading column and under every piece of chrome (status bar, nav bar, capsule, sidebar, top bar),
     and is the containing block for its children: place them with position absolute (or fixed) and the boxes from
     SG.shell.stage.box(rect), which turns a viewport rect (getBoundingClientRect) into the stage's own coordinates.
       const st = SG.shell.stage(); st.appendChild(layer); Object.assign(layer.style, SG.shell.stage.box(from));
     The landing page finds the layer with SG.shell.stage.take(id) (the child with data-handoff=id, marked data-taken). */
  shell.stage = () => {
    let st = $("[data-shell-stage]");
    if (!st) { const app = $(".sg-app"); if (!app) return document.body; st = SG.h(`<div class="sg-stage" data-shell-stage aria-hidden="true"></div>`); app.appendChild(st); }
    watchStage(st);
    return st;
  };
  shell.stage.box = (r) => {
    const st = shell.stage(), o = st && st !== document.body ? st.getBoundingClientRect() : { left: 0, top: 0 };
    const w = Math.max(0, (r.right != null ? r.right - r.left : r.width) || 0), h = Math.max(0, (r.bottom != null ? r.bottom - r.top : r.height) || 0);
    return { left: `${r.left - o.left}px`, top: `${r.top - o.top}px`, width: `${w}px`, height: `${h}px` };
  };
  shell.stage.take = (id) => {
    const st = shell.stage();
    const el = st ? [...st.children].find((c) => c.hasAttribute("data-handoff") && (id == null || c.getAttribute("data-handoff") === String(id))) : null;
    if (el) el.setAttribute("data-taken", "");
    return el || null;
  };
  /* the hand-off (rule 46): quote to room as one move. The outgoing page calls SG.shell.handoff.leave({hide}) at the tap,
     before it puts its moving picture on the stage, and routes with SG.shell.handoff.go(href):
       leave   keeps the outgoing reading column (and the desktop rail) as a still copy on the stage, in place and at its
               scroll: its words, each card's field (where it stands apart from the page, cut away where the moving picture
               was) and the roll-call lamps; no edges, shadows, photos or video; its own stacking context, first on the stage, so
               nothing of it ever draws over the moving picture. o.hide: elements left out of the copy (the picture that moves).
               The incoming view renders under the copy from the first frame of the route swap, so no frame is empty.
       go      routes after one painted frame, so the press state the page shows at the tap is on screen within 100 ms
       ready() a Promise for the first frame the incoming view is in the DOM and laid out (after its render and the scroll
               SG.render restores); also SG.emit("handoff", {phase: "in", view}). Start the incoming words' rise there.
       out()   the copy leaves on an ease-in curve: opacity 1 to 0 and 8 px up over dur-1 (0.45 at four fifths, then a
               steep drop), then the copy is removed. It starts by itself at ready() unless leave was called with {hold: true};
               outAt() says when it was called (it starts at the next frame). Rise the incoming words 16 px from a quarter of dur-1 after outAt(), faint until
               four fifths of dur-1 and then on ease-out over dur-2: the copy is under 0.15 before they pass 0.5, and the two
               run together for 120 ms (a sequenced crossfade, never a stack).
     leave({outOnClick: true}) (rule 68): out() starts at the click, not at the swap: the copy's twins (the words a lane shows
               in the copy from the click) leave on LEAVE over dur-tick, ink 0.75 at 100 ms, 0.19 at 180 ms, gone at 200 ms, and
               outAt() is the click, so the incoming words rise after the old ones are mostly gone; the spent copy stays (at 0)
               until the swap and leaves there, so ready() and the route keep their order.
     Reduced motion: no copy, go routes at once, ready() still resolves. */
  let hand = null, lastOut = null;
  /* LEAVE from the click (ease-in shaped, 1 - p^2 sampled): slow at first, so the press reads, then steep */
  const LEAVE_CLICK = [{ opacity: 1, transform: "none" }, { opacity: 0.94, offset: 0.25 }, { opacity: 0.75, offset: 0.5 }, { opacity: 0.44, offset: 0.75 }, { opacity: 0.19, offset: 0.9 }, { opacity: 0, transform: "translateY(-8px)" }];
  /* the lightness of a computed colour, 0 dark to 1 light on one rough perceptual scale, or null when it is see-through */
  const lightOf = (c) => {
    const m = /^(rgba?|color|oklab|oklch|lab|lch)\((.*)\)$/.exec(String(c || "").trim());
    if (!m || (m[1] === "color" && !/^srgb\s/.test(m[2]))) return null;
    const v = m[2].replace(/^srgb\s+/, "").split(/[\s,/]+/).filter(Boolean);
    const num = (x, scale) => (/%$/.test(x) ? parseFloat(x) / 100 : parseFloat(x) / scale);
    if (v.length > 3 && !(num(v[3], 1) > 0.5)) return null;
    if (m[1] === "rgb" || m[1] === "rgba" || m[1] === "color") {
      const [r, g, b] = v.slice(0, 3).map((x) => num(x, m[1] === "color" ? 1 : 255));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    return num(v[0], m[1] === "lab" || m[1] === "lch" ? 100 : 1);
  };
  /* the copy keeps each card's field (g-moments, rule 46): a fill that stands apart from the page keeps its colour, so a
     dark card's light words never vanish on the page the incoming view paints (Today's desktop hero). Where the moving
     picture was, the copy shows the page: a card that holds the picture keeps its field around a hole cut at the picture,
     and what sits on the picture (its scrim, its caption) leaves with it. Roll-call lamps keep their paint (shell.css). */
  const clock = () => { const t = document.timeline ? document.timeline.currentTime : null; return typeof t === "number" ? t : performance.now(); };
  const keepFields = (src, copy, hide) => {
    let page = null;
    for (let p = src; p && page == null; p = p.parentElement) page = lightOf(getComputedStyle(p).backgroundColor);
    if (page == null) page = lightOf(getComputedStyle(document.body).backgroundColor);
    if (page == null) return;
    const pics = hide.map((h) => h.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    const cut = (r, p) => ({ x1: Math.max(r.left, p.left), y1: Math.max(r.top, p.top), x2: Math.min(r.right, p.right), y2: Math.min(r.bottom, p.bottom) });
    const walk = (s, d) => {
      if (!s || !d || hide.includes(s)) return;
      const r = s.getBoundingClientRect();
      const holds = hide.some((h) => s.contains(h));
      /* an overlay on the moving picture (most of it inside the picture's place) leaves with the picture */
      if (!holds && r.width > 0 && pics.some((p) => { const c = cut(r, p); return c.x2 > c.x1 && c.y2 > c.y1 && (c.x2 - c.x1) * (c.y2 - c.y1) >= 0.8 * r.width * r.height; })) {
        d.setAttribute("data-handoff-hide", "");
        return;
      }
      const cs = getComputedStyle(s), bg = cs.backgroundColor, l = lightOf(bg);
      /* r6pre (rule 46, quote-opens-room-dense@390 #08 and the r6pre take's #05): a control's fill and a live dot keep their
         paint too, a gradient fill included (the spruce Watch button), so they fade with their words instead of going
         flat in one frame */
      const ctl = s.matches("a, button, [role='button'], .sg-dot");
      const grad = ctl && /gradient\(/.test(cs.backgroundImage || "") ? cs.backgroundImage : null;
      if (grad || (l != null && (Math.abs(l - page) > 0.35 || ctl))) {
        d.setAttribute("data-ghost-field", "");
        d.style.setProperty("--ghost-field", grad || bg);
        if (holds) {
          const holes = pics.map((p) => cut(r, p)).filter((c) => c.x2 > c.x1 && c.y2 > c.y1)
            .map((c) => { const a = `${c.x1 - r.left}px ${c.y1 - r.top}px`, b = `${c.x2 - r.left}px ${c.y1 - r.top}px`; return `, ${a}, ${b}, ${c.x2 - r.left}px ${c.y2 - r.top}px, ${c.x1 - r.left}px ${c.y2 - r.top}px, ${a}, 0 0`; });
          if (holes.length) d.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0${holes.join("")})`;
        }
      }
      for (let k = 0; k < s.children.length; k++) walk(s.children[k], d.children[k]);
    };
    walk(src, copy);
  };
  const handReady = () => {
    if (!hand || hand.in) return;
    hand.in = true;
    const h = hand, view = document.getElementById("view");
    requestAnimationFrame(() => {
      if (view) view.getBoundingClientRect();
      h.resolve({ view, at: performance.now() });
      if (typeof SG.emit === "function") SG.emit("handoff", { phase: "in", view });
      if (!h.hold) shell.handoff.out();
      /* a copy that left from the click and finished before the swap goes now */
      if (h.spent && h.ghost) { h.ghost.remove(); if (hand === h) hand = null; }
    });
  };
  shell.handoff = {
    leave(o = {}) {
      if (hand && hand.ghost && hand.ghost.isConnected) hand.ghost.remove();
      let resolve;
      const ready = new Promise((r) => { resolve = r; });
      hand = { ghost: null, ready, resolve, hold: !!o.hold, in: false, gone: false };
      const view = document.getElementById("view"), col = o.from || (view && view.closest(".sg-col"));
      const reduced = !(+ui.motion("dur-3") > 0);
      if (!col || reduced) return hand;
      const st = shell.stage();
      if (!st || st === document.body) return hand;
      const hide = [].concat(o.hide || []).filter(Boolean);
      hide.forEach((el) => el.setAttribute("data-handoff-hide", ""));
      const g = col.cloneNode(true);
      keepFields(col, g, hide);
      hide.forEach((el) => el.removeAttribute("data-handoff-hide"));
      g.removeAttribute("id"); g.removeAttribute("tabindex"); g.removeAttribute("data-scroll-root");
      g.querySelectorAll("[id], [data-scroll-root], [data-deck], [data-rc], [data-say], [data-shell-rail], [data-handoff], [data-shell-h1]").forEach((n) => {
        ["id", "data-scroll-root", "data-deck", "data-rc", "data-say", "data-shell-rail", "data-handoff", "data-shell-h1", "data-shell-dup"].forEach((a) => n.removeAttribute(a));
      });
      g.querySelectorAll("video, audio").forEach((m) => { try { m.pause(); } catch (e) { /* a copy plays nothing */ } m.removeAttribute("src"); m.removeAttribute("autoplay"); });
      g.classList.add("sg-ghost");
      g.setAttribute("data-ghost", ""); g.setAttribute("aria-hidden", "true"); g.inert = true;
      /* the page itself stays until the route swap (no text drawn twice); the copy shows from the swap's first frame */
      g.style.visibility = "hidden";
      /* the stage reads 0,0 while it is empty: hold it open while the copy is measured into place */
      const holdOpen = st.childElementCount ? null : st.appendChild(document.createElement("i"));
      Object.assign(g.style, shell.stage.box(col.getBoundingClientRect()), { position: "absolute", right: "auto", bottom: "auto", overflow: "hidden" });
      st.prepend(g);
      if (holdOpen) holdOpen.remove();
      g.scrollTop = col.scrollTop;
      hand.ghost = g;
      /* rule 68: the copy's exit starts on the click (quote-opens-room@1440 +209 showed Today's words whole over Watch's) */
      if (o.outOnClick) shell.handoff.out({ click: true });
      /* a copy no route swap takes (a cancelled tap) leaves after a beat */
      const h = hand;
      setTimeout(() => { if (hand === h && !h.in) { h.in = true; h.resolve({ view: document.getElementById("view"), at: performance.now() }); shell.handoff.out(); if (h.spent && h.ghost) { h.ghost.remove(); hand = null; } } }, 1500);
      return hand;
    },
    go(href) {
      /* the press frame paints first; the route swap follows in the next task */
      if (!(+ui.motion("dur-3") > 0)) { SG.go(href); return; }
      requestAnimationFrame(() => setTimeout(() => SG.go(href), 0));
    },
    ready() { return hand ? hand.ready : Promise.resolve({ view: document.getElementById("view"), at: performance.now() }); },
    out(o = {}) {
      const h = hand;
      if (!h || h.gone) return null;
      h.gone = true;
      const g = h.ghost;
      if (!g || !g.isConnected) return null;
      /* r6pre (rule 46): the copy leaves on an ease-in curve over dur-1 (held, then a steep last fifth), so its words still
         read while the incoming view builds and are under 0.15 just before the incoming words pass 0.5 (surfaces/watch.js
         riseIn starts its steep rise at four fifths of dur-1 from outAt()); no frame is empty and none holds two texts */
      lastOut = clock();
      const frames = o.click ? LEAVE_CLICK : [{ opacity: 1, transform: "none" }, { opacity: 0.8, offset: 0.5 }, { opacity: 0.45, offset: 0.8 }, { opacity: 0, transform: "translateY(-8px)" }];
      const a = ui.anim(g, frames, { dur: o.dur || (o.click ? "dur-tick" : "dur-1"), ease: o.ease || "ease-linear", delay: o.delay || 0, fill: "forwards" });
      /* not pinned: out() is often called at the end of the incoming page's long render task, where the timeline time
         is the task's start, so a pin would jump the copy ahead (quote-opens-room-dense@390 #08 0.6 to #09 gone). It
         starts at the next frame, with any rise made in the same task (surfaces/watch.js riseIn) */
      /* from the click, a copy spent before the route swap waits (at 0) for it, so ready() and the route keep their order */
      const done = () => { if (o.click && !h.in) { h.spent = true; return; } g.remove(); if (hand === h) hand = null; };
      if (a) a.onfinish = done;
      else done();
      return a;
    },
    active() { return !!(hand && !hand.gone); },
    /* when the copy's exit began (handoff.now() time), or null: the incoming page times its rise from it */
    outAt() { return lastOut; },
    /* r6pre: the animation clock (document.timeline), so hand-off times and pinned starts hold when the timeline runs
       slowed (the rate 0.1 strips); performance.now() where there is no timeline */
    now() { return clock(); },
  };
  /* rule 54: one rail at a time across a hand-off. When a page copy ([data-ghost]) lands on the stage at the tap, the rail
     it holds and the live rail fade out together over dur-1 from that moment. At the route swap the incoming page's rail
     is held (on filter, so the page's own rise on opacity still runs) until the old rail is at 0, then comes in over
     dur-1: no frame shows two rails. A copy that leaves with no route swap (a cancelled tap) brings the live rail back.
     Phones have no rail column, so nothing runs there. */
  let railX = null;
  const railOut = (ghost) => {
    const live = railEl(), copy = ghost && ghost.querySelector(".sg-rail");
    if (!live || !copy || live.hidden || !live.getClientRects().length || !(ms("dur-1") > 0)) return;
    const now = performance.now();
    if (!railX || railX.swapped) railX = { at: now, end: now + ms("dur-1"), live, anims: [], swapped: false, held: false };
    const go = (el) => {
      const a = anim(el, [{ opacity: 1 }, { opacity: 0 }], { dur: "dur-1", ease: "ease-out", fill: "forwards" });
      if (a) { a.currentTime = Math.max(0, now - railX.at); railX.anims.push(a); }
    };
    if (!railX.anims.some((a) => a.effect && a.effect.target === live)) go(live);
    go(copy);
  };
  const railSwap = () => {
    if (!railX || railX.swapped) return;
    railX.swapped = true;
    /* the live rail is emptied for the incoming page here: its own fade ends with it */
    railX.anims.forEach((a) => { if (a.effect && a.effect.target === railX.live) a.cancel(); });
  };
  const railHold = () => {
    if (!railX || !railX.swapped || railX.held) return;
    const live = railEl();
    if (!live || live.hidden) return;
    railX.held = true;
    const left = railX.end - performance.now(), d = ms("dur-1");
    if (!(left > 8) || !(d > 0)) return;
    const k = left / (left + d);
    try { live.animate([{ filter: "opacity(0)" }, { filter: "opacity(0)", offset: k, easing: ui.motion("ease-out") || "ease-out" }, { filter: "opacity(1)" }], { duration: left + d, fill: "none" }); } catch (e) { /* no hold */ }
  };
  const railBack = (stage) => {
    if (!railX || railX.swapped || stage.querySelector(":scope > [data-ghost]")) return;
    const x = railX;
    railX = null;
    x.anims.forEach((a) => { if (a.effect && a.effect.target === x.live) a.cancel(); });
    if (x.live.isConnected && !x.live.hidden) anim(x.live, [{ opacity: 0 }, { opacity: 1 }], { dur: "dur-1", ease: "ease-out", fill: "none" });
  };
  const watchStage = (stage) => {
    if (!stage || !window.MutationObserver || stage.hasAttribute("data-rail-watch")) return;
    stage.setAttribute("data-rail-watch", "");
    new MutationObserver((recs) => {
      recs.forEach((rec) => {
        rec.addedNodes.forEach((n) => { if (n.nodeType === 1 && n.hasAttribute("data-ghost")) railOut(n); });
        if (rec.removedNodes.length) railBack(stage);
      });
    }).observe(stage, { childList: true });
  };
  /* a document route's chrome moves the column: the sidebar folds to its strip or opens, the top bar and the phone header
     step aside. The column, its frame and the view are empty boxes around the page, yet the browser counts their move as
     a layout shift (0.13 at 1440 when a draft opened or closed) while the page they hold is swapped in the same frame.
     For the frame of the change those boxes are hidden and what they hold stays visible (shell.css [data-doc-hold]), so
     nothing on screen changes and their move is not counted. A box that holds focus itself is never hidden. */
  const holdPlace = (change) => {
    change();
    const col = document.querySelector(".sg-app > .sg-col");
    if (!col) return;
    const boxes = [col, col.querySelector(":scope > .sg-frame"), document.getElementById("view")].filter((el) => el && col.contains(el));
    if (boxes.includes(document.activeElement)) return;
    boxes.forEach((el) => el.setAttribute("data-doc-hold", ""));
    requestAnimationFrame(() => requestAnimationFrame(() => boxes.forEach((el) => el.removeAttribute("data-doc-hold"))));
  };
  /* W106M: one strip state for every desktop page. A document route folds to the strip unless the reader opened it
     (data-side-open); any other page follows the reader's own choice, kept on this device (sg1:side_collapsed). The body
     carries data-side-strip whenever the strip shows, and data-side-collapsed for the kept choice. */
  const SIDE_KEY = "sg1:side_collapsed";
  const sidePref = () => { try { return JSON.parse(localStorage.getItem(SIDE_KEY) || "false") === true; } catch (e) { return false; } };
  const setSidePref = (on) => { try { if (on) localStorage.setItem(SIDE_KEY, "true"); else localStorage.removeItem(SIDE_KEY); } catch (e) { /* private mode: this page only */ } };
  const stripNow = (b) => ("docRoute" in b.dataset ? !("sideOpen" in b.dataset) : "sideCollapsed" in b.dataset);
  const syncSide = () => {
    const b = document.body;
    if (!b) return;
    if (sidePref()) b.dataset.sideCollapsed = ""; else delete b.dataset.sideCollapsed;
    const strip = stripNow(b);
    if (strip) b.dataset.sideStrip = ""; else delete b.dataset.sideStrip;
    stripTitles(strip);
    sideTog();
  };
  shell.sideStrip = () => "sideStrip" in document.body.dataset;
  const undoc = (b) => { delete b.dataset.docRoute; delete b.dataset.sideOpen; syncSide(); };
  /* chrome modes: "focus" (no capsule or sidebar), "bleed" (content runs under the header), "none" (no app chrome at all:
     set-up and other first-run steps). A surface may also return {chrome} from render. */
  shell.chrome = (mode) => {
    const b = document.body;
    if (mode !== "focus" && "docRoute" in b.dataset) { holdPlace(() => { if (mode) b.dataset.chrome = mode; else delete b.dataset.chrome; undoc(b); }); return; }
    if (mode) b.dataset.chrome = mode; else delete b.dataset.chrome;
  };
  /* the strip: each place keeps its name for assistive tech and as a tooltip */
  const stripTitles = (on) => document.querySelectorAll(".sg-side .sg-side-main .sg-nav-i").forEach((a) => {
    if (on) {
      const t = (a.textContent || "").trim();
      if (t && !a.hasAttribute("title")) { a.setAttribute("title", t); a.setAttribute("data-strip-title", ""); }
      if (t && !a.hasAttribute("aria-label")) { a.setAttribute("aria-label", t); a.setAttribute("data-strip-label", ""); }
    } else {
      if (a.hasAttribute("data-strip-title")) { a.removeAttribute("title"); a.removeAttribute("data-strip-title"); }
      if (a.hasAttribute("data-strip-label")) { a.removeAttribute("aria-label"); a.removeAttribute("data-strip-label"); }
    }
  });
  const sideTog = () => {
    const open = !("sideStrip" in document.body.dataset);
    const k = MAC_KEYS ? "Cmd" : "Ctrl", l = open ? "Collapse sidebar" : "Expand sidebar";
    document.querySelectorAll(".sg-side-tog").forEach((t) => {
      t.setAttribute("aria-expanded", String(open));
      t.setAttribute("aria-label", l);
      t.setAttribute("title", `${l} (${k}+\\)`);
    });
  };
  shell.docChrome = (on) => {
    const b = document.body;
    if (!on) { if ("docRoute" in b.dataset) shell.chrome(null); return; }
    if ("docRoute" in b.dataset && !("sideOpen" in b.dataset) && b.dataset.chrome === "focus") return;
    holdPlace(() => {
      shell.chrome("focus");
      b.dataset.docRoute = "";
      delete b.dataset.sideOpen;
      syncSide();
    });
  };
  /* open: true for the full sidebar, false for the strip, nothing to switch. On a document route it opens or folds for
     that page only; elsewhere it is the reader's kept choice */
  shell.side = (open) => {
    const b = document.body;
    const next = open == null ? stripNow(b) : !!open;
    if ("docRoute" in b.dataset) { if (next) b.dataset.sideOpen = ""; else delete b.dataset.sideOpen; }
    else setSidePref(!next);
    syncSide();
    return next;
  };
  const baseSurface = SG.surface;
  if (typeof baseSurface === "function" && !baseSurface.shellWrapped) {
    SG.surface = function (name, def) {
      if (def && typeof def.render === "function" && !def.render.shellWrapped) {
        const r = def.render;
        def.render = function () { const out = r.apply(this, arguments); if (out && out.chrome) shell.chrome(out.chrome); return out; };
        def.render.shellWrapped = true;
      }
      return baseSurface.apply(this, arguments);
    };
    SG.surface.shellWrapped = true;
  }
  const SIDE_HOME = { progress: "lists", reviews: "feedback" };
  const paintTabs = () => {
    const tab = document.body.dataset.tab, s = appShell();
    if (!s) return;
    s.querySelectorAll("[data-tab]").forEach((el) => { if (el.dataset.tab === tab) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current"); });
    /* OWN-O6: search's own screen (#/search, tab "search") select the tab bar's search circle, as iOS 26 selects
       the search tab, so a screen search opened never shows a bar with nothing selected */
    /* a place matched by its route (Amendments under tab "bills"): it takes the mark, and its parent stands down */
    const rt0 = SG.parse ? SG.parse() : null, rn = rt0 && rt0.name;
    const byRoute = [...PLACES, ...MORE, ...SETTINGS_PLACES].find((p) => p.route && p.route === rn);
    /* Security renders under tab "today"; on its route the Menu holds the mark, not Today */
    if (rn === "security") s.querySelectorAll('[data-tab="today"]').forEach((el) => el.removeAttribute("aria-current"));
    if (byRoute) s.querySelectorAll(".sg-side [data-tab], .sg-drawer [data-tab]").forEach((el) => { if (el.dataset.tab === byRoute.tab) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current"); });
    s.querySelectorAll('.sg-cap .sg-circle[data-act="search"]').forEach((el) => { if (tab === "search") el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current"); });
    /* P1-7: a page with no place of its own marks its parent's place in the sidebar, so every route marks exactly one:
       Progress under Watch lists, outside reviews under Reviews, a bill's count under Bills */
    const home = SIDE_HOME[rn];
    if (home) s.querySelectorAll(".sg-side-main [data-tab]").forEach((el) => { if (el.dataset.tab === home) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current"); });
    /* W106O: in the portal a bill belongs to the watch list it came from, Reviews holds #/reviews on the phone bar too,
       and an open list marks its own row under Watch lists */
    if (shell.portal()) {
      const mark = (k) => s.querySelectorAll("[data-portal] [data-tab]").forEach((el) => { if (el.dataset.tab === k) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current"); });
      if (rn === "bill") mark("lists");
      else if (rn === "reviews") mark("feedback");
      const cur = curClient();
      let here = false;
      s.querySelectorAll("[data-portal-list]").forEach((el) => { if (cur === `list:${el.getAttribute("data-portal-list")}`) { el.setAttribute("aria-current", "page"); here = true; } else el.removeAttribute("aria-current"); });
      if (here) s.querySelectorAll('.sg-side [data-portal] [data-tab="lists"]').forEach((el) => el.removeAttribute("aria-current"));
    }
    /* the phone tab bar: a place that lives in the Menu sheet (Calendar, Hearings, Local, Following, Settings, Reports)
       selects Menu */
    const rt = SG.parse ? SG.parse() : null;
    const mOn = menuOn(tab) || !!(rt && rt.name === "security");
    s.querySelectorAll(".sg-cap [data-menu-tab]").forEach((el) => { if (mOn) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current"); });
    if (mOn) s.querySelectorAll('.sg-cap .sg-tab[data-tab]').forEach((el) => el.removeAttribute("aria-current"));
  };
  /* a Following item that links to the open page is the current page, not a link that does nothing */
  const paintSideHere = () => {
    const s = appShell();
    if (!s) return;
    const h = (location.hash || "#/today").split("?")[0];
    let here = false;
    s.querySelectorAll('[data-side=following] a.sg-nav-i[href]').forEach((el) => { if (el.getAttribute("href") === h) { el.setAttribute("aria-current", "page"); here = true; } else el.removeAttribute("aria-current"); });
    /* one current row: when the open page is a followed item (HB1001 under Today), its row is the page and the place above
       it stands down; the phone tab bar keeps its tab */
    if (here) s.querySelectorAll(".sg-side a.sg-nav-i[data-tab]").forEach((el) => el.removeAttribute("aria-current"));
    /* the current row stays in sight and no row is cut under the logo (OWN-O41): the list sits at the least scroll that
       keeps the current row clear of the account fade (none when it already is, so Today stays in view), and any scroll
       lands on the top of a whole row or section head, so the first row in view starts whole. The target is absolute,
       never added to an earlier scroll, so a resize or a late sidebar paint settles on the same place. The list's
       bottom padding leaves room for the snap; a scrolled list also fades at its top edge (data-scrolled). */
    /* the list scrolls on its own, or (a short window) the whole body under the logo does */
    const body = s.querySelector(".sg-side-body");
    const sc = body && getComputedStyle(body).overflowY === "auto" ? body : s.querySelector(".sg-side-scroll"), cur = sc && sc.querySelector('a.sg-nav-i[aria-current="page"]');
    if (cur && sc.clientHeight) {
      /* measure against the stylesheet's own bottom room (a head past the end may have widened it last time) */
      if (sc.style.paddingBottom) sc.style.paddingBottom = "";
      const a = sc.getBoundingClientRect(), b = cur.getBoundingClientRect(), fade = 40;
      if (b.height) {
        const y = (el) => el.getBoundingClientRect().top - a.top + sc.scrollTop;
        let to = Math.max(0, (b.bottom - a.top + sc.scrollTop) - (sc.clientHeight - fade));
        if (to > 0) {
          let snap = null, head = null;
          const ct = y(cur);
          sc.querySelectorAll(".sg-nav-i, .sg-side-h, .sg-side-sub").forEach((r) => { const t = y(r); if (t >= to - 1 && (snap == null || t < snap)) snap = t; });
          /* a list that starts at a section head reads whole (no rows without their head under the places): the first head
             at or past the least scroll, when the current row stays in view under it, else the first whole row */
          const maxS = sc.scrollHeight - sc.clientHeight;
          sc.querySelectorAll(".sg-side-h, .sg-side-sub").forEach((r) => { const t = y(r); if (t >= to - 1 && t <= ct && (head == null || t < head)) head = t; });
          /* r6 (local-body@1440): a head past the list's end, when the current row sits near the bottom, is reached with more
             bottom room, so the list never starts at a row whose head is cut ("Manufacturers 2" without "Clients") */
          if (head != null && head > maxS + 1) sc.style.paddingBottom = `calc(${getComputedStyle(sc).paddingBottom} + ${Math.ceil(head - maxS)}px)`;
          if (head != null) to = head; else if (snap != null) to = snap;
        }
        const top = Math.round(Math.min(to, sc.scrollHeight - sc.clientHeight));
        if (Math.abs(sc.scrollTop - top) > 1) sc.scrollTop = top;
      }
    }
    if (sc) sc.toggleAttribute("data-scrolled", sc.scrollTop > 2);
  };
  let sideHTML = "", sideWait = null;
  /* rule 13, one clock: a vote landing on screen holds every number that states its result until its head beat */
  const heldVote = (s) => {
    if (typeof ui.landingHeld !== "function") return null;
    for (const el of s.querySelectorAll('.sg-rc[data-rc-state="land"]')) {
      const id = String(el.getAttribute("data-rc") || "").split("|")[0];
      if (id && ui.landingHeld(id, "head")) return id;
    }
    return null;
  };
  const refreshSide = () => {
    const s = appShell();
    if (!s) return;
    const c = s.querySelector("[data-side=clients]"), f = s.querySelector("[data-side=following]");
    /* the foot names the firm, which a seat change can swap (components/college.js: a university's own name) */
    const fm = footFirm();
    s.querySelectorAll(".sg-foot-firm > span:first-child").forEach((el) => {
      if (el.textContent === (fm.name || "")) return;
      el.textContent = fm.name || "";
      if (fm.src) { el.setAttribute("data-src", fm.src); el.removeAttribute("data-ui"); } else { el.removeAttribute("data-src"); el.setAttribute("data-ui", ""); }
    });
    const next = sideClients() + "\u0000" + sideFollowing();
    if (next === sideHTML) return;
    const held = sideHTML ? heldVote(s) : null;
    if (held) {
      if (!sideWait) sideWait = ui.afterLanding(held, "head", () => { sideWait = null; refreshSide(); });
      return;
    }
    if (sideWait) { sideWait(); sideWait = null; }
    sideHTML = next;
    const [a, b] = next.split("\u0000");
    if (c) c.innerHTML = a;
    if (f) f.innerHTML = b;
    paintSideHere();
  };
  let sideAt = -Infinity, sideTimer = 0;
  const refreshSideNow = () => { clearTimeout(sideTimer); sideTimer = 0; sideAt = performance.now(); refreshSide(); };
  /* a clock tick repaints the side at once */
  const refreshSideSoon = () => { refreshSideNow(); };

  /* a new place arrives as a short staggered rise (SG.lane.motion.arrive, components/motion.js): its first-screen blocks
     come up a few px and fade in one after another while the view and the rail carry [data-enter]. The view itself is
     never moved or faded, so the fixed layers inside it keep their containing block. A render of the same place (a
     filter, a mark, a tick) never replays it, a hand-off in flight owns the frame, and the deck and the reader, which
     fill the screen, bring their own arrival. */
  let enterKey = null;
  const enterView = (view, rail) => {
    const route = SG.parse();
    const key = route ? route.name + " " + route.path : null;
    const fresh = enterKey !== null && key !== enterKey;
    enterKey = key;
    const mo = SG.lane && SG.lane.motion;
    if (!fresh || !view || !mo || typeof mo.arrive !== "function") return;
    const sh = appShell();
    if ((hand && !hand.in) || view.querySelector(".sg-deck, .bill-rd-host") || (sh && sh.querySelector(':scope > .bill-rd-host[data-full="1"]'))) { mo.arrive(null); return; }
    mo.arrive([view, rail]);
  };

  /* rail, buttons, chrome and title belong to a route: reset them before each render */
  const baseRender = SG.render;
  if (typeof baseRender === "function" && !baseRender.shellWrapped) {
    let settingsReturn = null;
    SG.render = function () {
      ui.closeLayers(true);
      if (SG.parse()?.name === "settings" && document.body.dataset.route !== "settings") {
        // The route replaces #view before Settings can remember its in-page opener.
        const opener = document.activeElement;
        settingsReturn = { opener, hash: SG._current };
      }
      railSwap();
      const r = railEl(), view = document.getElementById("view");
      if (r && view) { r.innerHTML = ""; r.hidden = true; const fr = view.closest(".sg-frame"); if (fr && r.parentNode !== fr) fr.appendChild(r); }
      shell.actions(null);
      shell.chrome(null);
      shell.back(null);
      customTitle = null;
      if (hand && !hand.in && hand.ghost) hand.ghost.style.visibility = "";
      const out = baseRender.apply(this, arguments);
      const settings = document.querySelector(".st-layer");
      if (settings) wireSectionRows(settings);
      else if (settingsReturn) {
        const { opener, hash } = settingsReturn;
        settingsReturn = null;
        if (location.hash === hash && document.activeElement === document.body) {
          const target = opener?.isConnected ? opener : opener?.matches("[data-ib-settings]") && view.querySelector("[data-ib-settings]");
          if (target && canTab(target)) target.focus({ preventScroll: true });
        }
      }
      railHold();
      enterView(view, r);
      /* a hand-off in flight (rule 46): the incoming view is in the DOM; its first laid-out frame resolves ready() */
      if (hand && !hand.in) handReady();
      return out;
    };
    SG.render.shellWrapped = true;
  }
  /* rule 68: one selected item in every frame. A route moves the sidebar's and the tab bar's current mark in one frame, never
     a fade out beside a fade in (quote-opens-room@1440 +176 showed Today and Watch both selected); hover keeps its fade */
  const snapNav = () => {
    const s = appShell();
    if (!s) return;
    s.setAttribute("data-nav-snap", "");
    requestAnimationFrame(() => requestAnimationFrame(() => s.removeAttribute("data-nav-snap")));
  };
  /* P1-6: the phone bar's clock rides only on the time-bound places (Today, Watch, Calendar, Hearings); everywhere
     else the title stands alone ([data-clock] on .sg-phead, shell.css) */
  const CLOCK_ROUTES = { today: 1, watch: 1, calendar: 1, hearings: 1 };
  const paintClock = () => {
    const r = SG.parse ? SG.parse() : null, ph = $(".sg-phead");
    if (ph) ph.toggleAttribute("data-clock", !!(r && CLOCK_ROUTES[r.name]));
  };
  shell.clockOn = () => { const ph = $(".sg-phead"); return !!(ph && ph.hasAttribute("data-clock")); };
  /* W106D: the page of a followed record opened, so what moved on it has been seen: its dot clears */
  const markSeen = (route) => {
    if (!route) return;
    const here = `#${route.path || ""}`;
    const me = route.name === "legislator" ? db(() => (SG.db.person(route.params.id) || {}).id, null) : null;
    const hit = (db(() => SG.db.follows(), []) || []).find((f) => f.route === here || (me && f.ref === me));
    if (hit) shell.followSeen(hit.ref);
  };
  SG.on("route", (route) => {
    markSeen(route);
    refreshSide();
    wireSidePop();
    snapNav();
    paintClock();
    paintTabs();
    const cur = curClient(), sh = appShell();
    if (sh) {
      sh.querySelectorAll("[data-client]").forEach((el) => { if (cur && el.dataset.client === cur) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current"); });
    }
    paintSideHere();
    autoPush();
    paintTitle();
    syncLabels(true);
    const view = document.getElementById("view");
    /* Resolve the heading before the first paint so the cards below it keep their place. */
    paintOwnTitle();
    requestAnimationFrame(() => { placeRail(); if (view) ui.wire(view); });
  });
  SG.on("follows", refreshSide);
  SG.on("college", refreshSide);
  SG.on("tick", () => { syncLabels(); refreshSideSoon(); });
  /* a watch list made, renamed, deleted, re-sorted or a bill added: the sidebar's lists block follows at once */
  SG.on("college", (p) => { if (p && (p.what === "lists" || p.what === "sort")) refreshSideNow(); });

  /* The offer sits in the page flow, outside the route's replaceable view and all layers. */
  let answering = null;
  const inviteErrors = {
    seat_limit_reached: "This team has no seats available. Ask the admin to add a seat.",
    paid_org_required: "This team needs a paid plan to add members.",
    restricted_user: "You no longer have access to this team. Contact the team admin.",
    unverified_email: "Verify your email address before joining.",
    no_pending_invite: "This invitation is no longer available.",
  };
  const answerInvite = async (offer, action) => {
    const account = SG.account, w = SG.workspace;
    if (answering || !account || account.org || SG.auth.stale() || !w.pendingInvites().includes(offer)) return;
    const join = action === "accept";
    answering = { offer, action };
    paintInvites();
    let accepted = false;
    try {
      const r = await SG.platform.post(`/me/pending-invites/${encodeURIComponent(offer.org_id)}/${action}`, {}, { timeout: 15000 });
      if (account !== SG.account || SG.auth.stale()) return;
      const body = r.body;
      if (!r.ok || body?.status !== (join ? "accepted" : "declined") || body.org_id !== offer.org_id) {
        const code = body?.status || body?.error || (typeof body?.detail === "string" ? body.detail : body?.detail?.status || body?.detail?.error) || r.code;
        ui.toast(inviteErrors[code] || "Could not confirm your response. Try again.", { icon: "again" });
        return;
      }
      w.updateInvites(w.pendingInvites().filter(x => x.org_id !== offer.org_id));
      if (!join) { ui.toast("Invitation declined"); return; }
      accepted = true;
      const { org_id, org_name, role, lists } = body;
      const scoped = await w.claim({ org_id, org_name, role, lists });
      if (!scoped?.ok || !shell.portal()) throw new Error("workspace_unavailable");
      const target = lists?.length === 1 ? `#/list/${encodeURIComponent(lists[0])}` : "#/lists";
      history.replaceState(history.state, "", target);
      SG.render();
      ui.toast("Connected to " + (org_name || offer.org_name));
    } catch (e) {
      ui.toast(accepted ? "Invitation accepted. Reload to open the team." : "Could not confirm your response. Try again.", { icon: "again" });
    } finally {
      answering = null;
      paintInvites();
      if (document.activeElement === document.body) {
        const index = w.pendingInvites().findIndex(x => x.org_id === offer.org_id);
        document.querySelectorAll(".sg-invite")[index]?.querySelector(`[data-invite="${action}"]`)?.focus({ preventScroll: true });
      }
    }
  };
  const paintInvites = () => {
    const view = document.getElementById("view");
    if (!mounted || !view) return;
    $(".sg-invites")?.remove();
    if (!SG.account || SG.account.org || document.body.dataset.chrome || document.body.hasAttribute("data-doc-route")) return;
    const offers = SG.workspace?.pendingInvites?.();
    if (!offers?.length) return;
    const group = SG.h('<div class="sg-invites"></div>');
    for (const offer of offers) {
      const lists = offer.lists || [];
      const context = lists.length === 1 ? lists[0].name : lists.length ? `${lists.length} watch lists` : "";
      const busy = answering?.offer.org_id === offer.org_id;
      const card = SG.h(`<section class="sg-invite" aria-label="Team invitation" aria-busy="${busy}">` +
        `<div class="sg-invite-copy" data-src="setting:college"><div><strong>${esc(offer.org_name)}</strong> invited you as Team Leader</div>` +
        (context ? `<div class="sg-invite-list">${esc(context)}</div>` : "") + `</div><div class="pg-acts">` +
        ui.button(busy && answering.action === "accept" ? "Joining..." : "Join team", { kind: "fill", attrs: 'data-invite="accept"' }) +
        ui.button(busy && answering.action === "decline" ? "Declining..." : "Decline", { kind: "quiet", attrs: 'data-invite="decline"' }) +
        `</div></section>`);
      for (const button of card.querySelectorAll("[data-invite]")) {
        button.disabled = !!answering;
        button.addEventListener("click", () => answerInvite(offer, button.dataset.invite));
      }
      group.append(card);
    }
    view.before(group);
  };
  SG.on("invitations", paintInvites);
  SG.on("route", paintInvites);

  /* ---------- W106O: the portal keeps up ----------
     body[data-portal] says the portal is on (shell.css); the brand opens the portal's home. Who the reader is (GET /me),
     their lists and the desk's markup all arrive after the first paint, so the three places draw again when any of
     them moves, and a team leader who landed on Today or on an empty Watch lists page goes on to their list. */
  let portalKey = null, portalAt = null;
  const syncPortal = () => {
    const on = shell.portal(), home = homeHref();
    document.body.toggleAttribute("data-portal", on);
    document.querySelectorAll("[data-home]").forEach((a) => { if (!a.closest("[data-device]")) { a.setAttribute("href", home); a.setAttribute("aria-label", on ? "StateGov" : "StateGov, Today"); } });
    return on;
  };
  const portalSig = () => { const p = shell.portalLists(), c = college(); return shell.portal() ? [...p.team, ...p.priv].map((l) => `${l.id}:${l.name}:${l.scope}:${c && c.markupLeft ? db(() => c.markupLeft(l.id), 0) : 0}`).join("|") + "#" + (SG.inbox ? 1 : 0) : ""; };
  const portalSync = () => {
    const on = shell.portal(), key = `${on}|${portalSig()}`;
    if (key !== portalKey) { portalKey = key; if (mounted && (on || document.body.hasAttribute("data-portal"))) shell.refreshNav(); else syncPortal(); }
    if (!on || !mounted || answering) return;
    /* Today is not a team leader's page, and the Watch lists page they were sent to before their one list came in gives
       way to that list */
    const r = SG.parse ? SG.parse() : null, home = shell.portalHome();
    if (!r || !home) return;
    const moved = r.name === "today" || (portalAt === "#/lists" && r.name === "lists" && !r.params.id && home !== "#/lists");
    if (!moved || home === location.hash) return;
    portalAt = home;
    try { history.replaceState(history.state, "", home); } catch (e) { location.replace(home); return; }
    SG.render();
  };
  /* core/sg.js asks before it draws Today: the portal's home instead, for a team leader */
  shell.portalLand = () => { const to = answering ? null : shell.portalHome(); if (to) portalAt = to; return to; };
  SG.on("workspace", (p) => { if (p && (p.what === "me" || p.what === "left")) portalSync(); });
  SG.on("college", (p) => { if (shell.portal() || portalKey) portalSync(p); });
  SG.on("desk", () => { if (shell.portal()) portalSync(); });
  SG.on("route", (r) => { if (r && r.name !== "lists" && r.name !== "today") portalAt = null; });

  /* ---------- theme ---------- */
  const THEMES = ["light", "dark"];
  /* the browser bar takes the paper colour from tokens.css, in whichever theme is showing */
  const syncTheme = () => {
    const ground = getComputedStyle(document.body).getPropertyValue("--ground").trim();
    if (ground) document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", ground));
  };
  try { window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", syncTheme); } catch (e) { /* old engines */ }
  shell.theme = (mode) => {
    if (mode === undefined) { const t = document.documentElement.dataset.theme; return THEMES.includes(t) ? t : "auto"; }
    if (THEMES.includes(mode)) document.documentElement.dataset.theme = mode; else delete document.documentElement.dataset.theme;
    SG.store.set("theme", THEMES.includes(mode) ? mode : "auto");
    syncTheme();
    SG.emit("theme", { mode: shell.theme() });
    return shell.theme();
  };

  /* ---------- layers: popover, sheet, dialog, palette ---------- */
  const layers = [];
  const FOCUSABLE = 'a[href], button:not([disabled]), input, select, textarea, summary, [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
  const layerIn = (rec) => {
    const veil = rec.layer.querySelector(":scope > .sg-veil");
    if (veil && rec.type !== "pop") anim(veil, [{ opacity: 0 }, { opacity: 1 }], { dur: "dur-2", ease: "ease-out" });
    let a = null;
    if (rec.type === "sheet") a = anim(rec.panel, [{ transform: "translateY(calc(100% + 16px))" }, { transform: "translateY(0)" }], { dur: "dur-3" });
    else if (rec.type === "pop") a = anim(rec.panel, [{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "scale(1)" }], { dur: "dur-2" });
    else if (rec.type === "pal" && fromCircle(rec)) a = anim(rec.panel, [{ clipPath: fromCircle(rec), opacity: 0.6 }, { clipPath: "inset(0 0 0 0 round 0)", opacity: 1 }], { dur: "dur-3" });
    else a = anim(rec.panel, [{ opacity: 0, transform: "translateY(10px) scale(.98)" }, { opacity: 1, transform: "none" }], { dur: "dur-3" });
    /* data-shown once the panel covers the top: the circle's clip passes the status bar at about 60% of its time, so the phone
       status bar crossfades to ink there (shell.css) and never sits light on the paper search or dark on the field */
    const shown = () => { if (rec.layer.isConnected && !rec.layer.hasAttribute("data-out")) rec.layer.setAttribute("data-shown", ""); };
    const d = a && a.effect && a.effect.getTiming ? Number(a.effect.getTiming().duration) || 0 : 0;
    if (d) setTimeout(shown, d * 0.6); else shown();
  };
  /* on a phone, search grows out of the tab bar's search circle (iOS 26): the clip starts as that circle */
  const fromCircle = (rec) => {
    if (shell.isDesk(rec.host)) return "";
    const c = rec.host.querySelector('.sg-cap .sg-circle[data-act="search"]');
    const cr = c && c.getBoundingClientRect(), pr = rec.panel.getBoundingClientRect();
    if (!cr || !cr.width || !pr.width) return "";
    const k = rec.panel.offsetWidth / pr.width;
    const px = (n) => `${Math.max(0, Math.round(n * k))}px`;
    return `inset(${px(cr.top - pr.top)} ${px(pr.right - cr.right)} ${px(pr.bottom - cr.bottom)} ${px(cr.left - pr.left)} round ${px(cr.width / 2)})`;
  };
  const layerOut = (rec) => {
    rec.layer.setAttribute("data-out", "");
    const veil = rec.layer.querySelector(":scope > .sg-veil");
    if (veil && rec.type !== "pop") anim(veil, [{ opacity: 1 }, { opacity: 0 }], { dur: "dur-2", ease: "ease-out" });
    if (rec.type === "sheet") return anim(rec.panel, [{ transform: "translateY(0)" }, { transform: "translateY(calc(100% + 16px))" }], { dur: "dur-2", ease: "ease-out" });
    return anim(rec.panel, [{ opacity: 1 }, { opacity: 0, transform: rec.type === "pop" ? "scale(.97)" : "translateY(6px)" }], { dur: "dur-1", ease: "ease-out" });
  };
  const isolated = new Set();
  const isolateLayer = (rec) => {
    for (const el of isolated) el.inert = false;
    isolated.clear();
    if (!rec) return;
    for (let node = rec.layer; node.parentElement && node !== document.body; node = node.parentElement) {
      for (const el of node.parentElement.children) {
        if (el !== node && el instanceof HTMLElement && !el.inert && !el.matches("script, style, link")) {
          el.inert = true;
          isolated.add(el);
        }
      }
    }
  };
  const available = (el) => el && el.isConnected && !el.matches(":disabled") && !el.closest("[inert]") && (el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) :
      !!el.getClientRects().length && getComputedStyle(el).visibility === "visible");
  const canTab = (el) => (el.tabIndex >= 0 || (el.isContentEditable && !el.hasAttribute("tabindex"))) && available(el);
  /* o.still draws the layer at rest (the component sheet): no stack, no focus, no motion */
  const openLayer = (type, inner, o = {}) => {
    const host = o.host || hostOf(o.anchor || o.from);
    const opener = o.from || o.anchor;
    const prev = available(opener) ? opener : document.activeElement;
    const layer = SG.h(`<div class="sg-layer sg-layer--${type}" data-layer="${type}"${o.still ? " data-still" : ""}><div class="sg-veil" data-close></div>${inner}</div>`);
    host.appendChild(layer);
    const rec = { type, layer, panel: layer.lastElementChild, prev, host, onClose: o.onClose, data: o.data || {}, still: !!o.still };
    rec.close = (instant) => closeLayer(rec, instant);
    /* OWN-O65: on a phone the search screen names itself as a pushed screen does, "Search" inline over the clock */
    if (type === "pal" && rec.panel && !rec.panel.querySelector(".sg-pal-tt")) {
      rec.panel.insertBefore(SG.h(`<p class="sg-pal-tt" data-ui>Search</p>`), rec.panel.firstChild);
    }
    if (type === "pal") rec.panel.querySelector("input")?.classList.add("sg-input");
    if (o.place) o.place(rec.panel, host);
    /* a sheet taller than 80% of the screen is the large detent: on a phone it docks to the edges (shell.css) */
    if (type === "sheet") sheetDetent(rec);
    if (rec.still) return rec;
    layers.push(rec);
    isolateLayer(rec);
    layerIn(rec);
    const preferred = o.focus && rec.panel.querySelector(o.focus);
    const controls = [...rec.panel.querySelectorAll(FOCUSABLE)].filter(canTab);
    const first = controls.find((el) => el.matches(".sg-menu-i, input")) || controls[0] || rec.panel;
    (available(preferred) ? preferred : first).focus({ preventScroll: true });
    return rec;
  };
  /* measured at medium: a sheet taller than 80% of the screen is the large detent. The Menu sheet measures again when
     More opens or closes, so a sheet that grows past 80% docks to the edges instead of floating at full height */
  const sheetDetent = (rec) => {
    if (!rec || !rec.panel || !rec.host || !rec.host.clientHeight) return;
    rec.panel.removeAttribute("data-detent");
    if (rec.panel.offsetHeight > rec.host.clientHeight * 0.8) rec.panel.setAttribute("data-detent", "large");
  };
  const closeLayer = (rec, instant) => {
    const i = layers.indexOf(rec);
    if (i < 0) return;
    const wasTop = rec === topLayer();
    layers.splice(i, 1);
    if (wasTop) isolateLayer(topLayer());
    rec.layer.inert = true;
    isolated.delete(rec.layer);
    if (wasTop) {
      let target = rec.prev;
      if (target === document.body || !available(target)) {
        const search = rec.type === "pal" && [...rec.host.querySelectorAll('[data-act="search"]')].find(canTab);
        target = topLayer()?.panel || search || document.querySelector("main[data-scroll-root]");
      }
      target?.focus({ preventScroll: true });
    }
    const done = () => {
      rec.layer.remove();
      if (rec.onClose) { try { rec.onClose(); } catch (e) { console.error(e); } }
    };
    const a = instant ? null : layerOut(rec);
    if (a) a.onfinish = done; else done();
  };
  const topLayer = () => layers[layers.length - 1] || null;
  ui.closeLayers = (instant) => { [...layers].reverse().forEach((r) => closeLayer(r, instant)); };
  /* a surface's own layer (a palette, a full-screen search): same stack, focus, motion and Esc as the shell's.
     type is pop | sheet | dialog | pal; inner is the panel HTML; o: {host, from, anchor, focus, onClose, data, still}.
     Returns the layer record {layer, panel, type, data}; SG.ui.closeLayer(rec) closes it. */
  ui.layer = (type, inner, o = {}) => openLayer(type, inner, o);
  ui.closeLayer = (rec, instant) => { if (rec) closeLayer(rec, instant); };
  ui.topLayer = () => topLayer();
  /* the apps' back button (Android) closes the top layer first; with no layer open the app goes back a screen */
  if (SG.native && typeof SG.native.on === "function") {
    SG.native.on("back", () => { const t = topLayer(); if (!t) return false; closeLayer(t); return true; });
  }

  /* place a popover by its anchor, in the host's own pixels (device frames may be scaled) */
  const placeBy = (anchor, o = {}) => (panel, host) => {
    if (!anchor || !anchor.getBoundingClientRect) return;
    /* layers on the page body are fixed to the viewport, so the body places in viewport pixels */
    const page = host === document.body;
    const hr = page ? { left: 0, top: 0, width: window.innerWidth } : host.getBoundingClientRect();
    const k = !page && host.offsetWidth ? hr.width / host.offsetWidth : 1;
    const W = page ? window.innerWidth : host.clientWidth || window.innerWidth, H = page ? window.innerHeight : host.clientHeight || window.innerHeight;
    const ar = anchor.getBoundingClientRect();
    const ax = (ar.left - hr.left) / k, ay = (ar.top - hr.top) / k, aw = ar.width / k, ah = ar.height / k;
    /* rule 59: hang from the trigger (under, else above, else beside), never over it; measure the panel's whole height first */
    panel.style.maxHeight = ""; panel.style.overflowY = "";
    const pw = panel.offsetWidth, ph0 = panel.offsetHeight;
    const r = ui.popPlace ? ui.popPlace({ x: ax, y: ay, w: aw, h: ah }, { w: pw, h: ph0 }, W, H, { align: o.align })
      : { left: Math.max(8, Math.min(W - pw - 8, o.align === "start" ? ax : ax + aw - pw)), top: ay + ah + 6, side: "below", maxH: 0 };
    if (r.maxH > 0) { panel.style.maxHeight = `${Math.round(r.maxH)}px`; panel.style.overflowY = "auto"; }
    const ph = r.maxH > 0 ? Math.min(ph0, r.maxH) : ph0;
    panel.style.left = `${Math.round(r.left)}px`;
    panel.style.top = `${Math.round(r.top)}px`;
    const mid = Math.round(ay + ah / 2 - r.top), ctr = Math.round(ax + aw / 2 - r.left);
    panel.style.transformOrigin = r.side === "above" ? `${ctr}px ${Math.round(ph)}px` : r.side === "right" ? `0px ${mid}px`
      : r.side === "left" ? `${Math.round(pw)}px ${mid}px` : `${ctr}px 0px`;
  };
  const closeBtn = () => (has("button") ? ui.button("", { kind: "quiet", size: "s", icon: "x", aria: "Close", attrs: "data-close" }) : "");

  ui.popover = (anchor, html, o = {}) =>
    openLayer("pop", `<div class="sg-pop sg-glass" role="dialog" aria-modal="true" aria-label="${esc(o.label || "Menu")}" tabindex="-1">${html}</div>`,
      { host: o.host || hostOf(anchor), anchor, onClose: o.onClose, place: placeBy(anchor, o), focus: o.focus, data: o.data, still: o.still });

  ui.sheet = (html, o = {}) => {
    const host = o.host || hostOf(o.from);
    const dialog = o.as ? o.as === "dialog" : !!o.dialog && host.clientWidth >= BP.desk;
    const head = o.title || dialog ? `<header class="sg-sheet-h"><h${o.h1 ? 1 : 2} class="sg-sheet-t"${tag(o.titleSrc)}>${esc(o.title || "")}</h${o.h1 ? 1 : 2}>${closeBtn()}</header>` : "";
    const inner = `<section class="${dialog ? "sg-dialog" : "sg-sheet"} sg-glass" role="dialog" aria-modal="true" aria-label="${esc(o.label || o.title || "Sheet")}" tabindex="-1">` +
      `${dialog ? "" : '<span class="sg-sheet-grab" aria-hidden="true"></span>'}${head}<div class="sg-sheet-b">${html}</div></section>`;
    return openLayer(dialog ? "dialog" : "sheet", inner, { host, from: o.from, onClose: o.onClose, focus: o.focus, data: o.data, still: o.still });
  };

  /* the "..." menu: a popover by its button on desktop, a sheet on the phone */
  ui.more = (raw, o = {}) => {
    const ref = db(() => SG.db.ref(raw), raw) || raw;
    const anchor = o.anchor || null;
    const host = o.host || hostOf(anchor);
    const desk = o.as ? o.as === "pop" : host.clientWidth >= BP.desk;
    const srcEl = anchor && anchor.closest ? anchor.closest("[data-src]") : null;
    const srcIds = (srcEl && srcEl.getAttribute("data-src")) || ref;
    const menu = has("actionMenu") ? ui.actionMenu(ref, { sheet: !desk, follow: o.follow }) : "";
    /* W106K-A: no Sources entry in the "..." menu; the claims keep their data-src provenance */
    const foot = "";
    const data = { ref, ids: srcIds, follow: o.follow };
    if (desk && anchor) return ui.popover(anchor, menu + foot, { label: "Actions", host, data, still: o.still });
    let title = db(() => SG.db.title(ref), null), titleSrc = srcIds;
    if (!title || title === ref || /^[a-z-]+:\S/.test(title)) {
      /* the record has no title for this ref (an event, a local meeting): use the item's own heading and its source */
      const item = anchor && anchor.closest ? anchor.closest("[data-item]") : null;
      const h = item && item.querySelector("[data-item-title], .sg-card-h, .sg-hero-h, .sg-row-h");
      title = h ? h.textContent.trim() : "";
      const hs = h && h.closest("[data-src]");
      if (hs) titleSrc = hs.getAttribute("data-src");
    }
    return ui.sheet(menu + foot, { title, titleSrc, label: "Actions", from: anchor, host, data, as: "sheet", still: o.still });
  };

  ui.sources = (list, o = {}) => {
    const l = ids(list);
    return ui.sheet(has("sourcesList") ? ui.sourcesList(l.length ? l : list) : "", { title: "Sources", label: "Sources", from: o.from, host: o.host, dialog: true, as: o.as, still: o.still });
  };

  /* ---------- toasts ---------- */
  const toastHost = (from) => {
    const h = hostOf(from);
    let t = h.querySelector(":scope > .sg-toasts");
    if (!t) { t = SG.h(`<div class="sg-toasts" aria-live="polite"></div>`); h.appendChild(t); }
    return t;
  };
  ui.toast = (text, o = {}) => {
    const host = toastHost(o.host || o.from);
    const el = SG.h(has("toastBox") ? ui.toastBox(text, { undo: !!o.undo, icon: o.icon, src: o.src }) : `<div class="sg-toast" role="status"><span data-ui>${esc(text)}</span></div>`);
    host.appendChild(el);
    /* a toast resting in a room it opened under what it confirms (ui.toastPlace, phones) closes that room as it goes */
    const unroom = (t) => { if (t && t.__sgRoom) { const r = t.__sgRoom; t.__sgRoom = null; r.close(); } };
    while (host.children.length > 3) { unroom(host.firstElementChild); host.firstElementChild.remove(); }
    /* rule 50 (was rule 20): a toast never covers what it confirms or the page's primary action. The kit's
       ui.toastPlace keeps it above the tab capsule or at the column foot and scrolls the page so o.near and the primary
       action stay in view; it moves the host under the page head (.is-top) only as a last resort. Without the kit,
       the old rule 20 check: when the toast would land on the panel, card, row or section of o.from, the host moves
       under the page head and the toast enters from above. */
    /* a document page: the toast rests at the foot, above the phone editing toolbar (shell.css .is-doc). It never moves
       under the head, where the document bar is, and never opens room in the page, which would grow the bar */
    const bar = host.parentElement && host.parentElement.querySelector(".doc [data-doc-bar]");
    const onDoc = !!bar && bar.getClientRects().length > 0;
    host.classList.toggle("is-doc", onDoc);
    if (onDoc) host.classList.remove("is-top");
    else if (has("toastPlace")) ui.toastPlace(el, { near: o.near, from: o.from, primary: o.primary });
    else {
      const what = o.from && o.from.closest ? (o.from.closest(".sg-panel, .sg-card, .sg-row, section") || o.from) : null;
      if (what && what.isConnected) {
        host.classList.remove("is-top");
        const a = el.getBoundingClientRect(), b = what.getBoundingClientRect();
        host.classList.toggle("is-top", a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
      }
    }
    const dy = host.classList.contains("is-top") ? -1 : 1;
    anim(el, [{ opacity: 0, transform: `translateY(${14 * dy}px) scale(.98)` }, { opacity: 1, transform: "none" }], { dur: "dur-3" });
    let timer = 0, gone = false;
    const close = () => {
      if (gone) return;
      gone = true;
      clearTimeout(timer);
      unroom(el);
      const a = anim(el, [{ opacity: 1 }, { opacity: 0, transform: `translateY(${8 * dy}px)` }], { dur: "dur-2", ease: "ease-out" });
      if (a) a.onfinish = () => el.remove(); else el.remove();
    };
    const undo = el.querySelector("[data-act=undo]");
    if (undo && o.undo) undo.addEventListener("click", (e) => { e.stopPropagation(); try { o.undo(); } catch (err) { console.error(err); } close(); });
    const life = ms("dur-toast");
    if (life) timer = setTimeout(close, life);
    return { el, close };
  };

  /* ---------- arrivals: keep the reader where they are, then bring the new item in ---------- */
  ui.insertAbove = (container, el, o = {}) => {
    if (!container || !el) return null;
    if (typeof el === "string") el = SG.h(el);
    const sc = o.scroller || container.closest("[data-scroll-root], .sg-col") || document.scrollingElement;
    const scRect = sc.getBoundingClientRect();
    const kids = [...container.children];
    const keep = kids.find((k) => k.getBoundingClientRect().bottom > scRect.top + 1) || null;
    const before = keep ? keep.getBoundingClientRect().top : 0;
    /* o.keep: hold the reader's anchor even at the top (a feed the reader is watching) */
    const atTop = !o.keep && sc.scrollTop <= 2;
    container.insertBefore(el, container.firstElementChild);
    if (!atTop && keep) sc.scrollTop += keep.getBoundingClientRect().top - before;
    if (atTop) {
      const h = el.getBoundingClientRect().height;
      anim(el, [{ opacity: 0, transform: `translateY(${-Math.min(24, h / 4)}px)` }, { opacity: 1, transform: "none" }], { dur: "dur-3" });
      kids.slice(0, 6).forEach((k) => anim(k, [{ transform: `translateY(${-h}px)` }, { transform: "none" }], { dur: "dur-3" }));
    } else {
      landed(sc, el, o);
    }
    ui.wire(el);
    SG.emit("arrived", { el });
    return el;
  };
  const landed = (sc, el, o) => {
    if (!has("landed")) return;
    let host = sc.querySelector(":scope .sg-landed-host");
    if (!host) { host = SG.h(`<div class="sg-landed-host"></div>`); sc.insertBefore(host, sc.firstElementChild); }
    const n = (+host.dataset.n || 0) + 1;
    host.dataset.n = n;
    host.innerHTML = ui.landed(n, { text: o.text, src: o.src });
    const btn = host.firstElementChild;
    anim(btn, [{ opacity: 0, transform: "translateY(-10px)" }, { opacity: 1, transform: "none" }], { dur: "dur-3" });
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      host.dataset.n = 0;
      host.innerHTML = "";
      const reduce = !ms("dur-2");
      sc.scrollTo({ top: Math.max(0, el.offsetTop - 8), behavior: reduce ? "auto" : "smooth" });
    }, { once: true });
  };

  /* ---------- deck position, lamps ---------- */
  const scrollerOf = (el) => (el.closest && el.closest("[data-scroll-root], .sg-col, [data-kit-scroll]")) || null;
  const wireDeck = (deck) => {
    if (deck.dataset.wired || !window.IntersectionObserver) return;
    deck.dataset.wired = "1";
    /* slots are read live, so arrivals added later (insertAbove) are tracked too */
    const slots = () => [...deck.querySelectorAll(":scope > .sg-deck-slot")];
    const pips = () => [...deck.querySelectorAll(":scope > .sg-deck-pos > i")];
    const io = new IntersectionObserver((list) => {
      list.forEach((en) => {
        if (!en.isIntersecting) return;
        const i = slots().indexOf(en.target);
        pips().forEach((p, j) => p.classList.toggle("is-on", j === i));
        deck.dataset.at = i;
        /* the caught-up slot sits on paper: the phone header drops its dark scrim there */
        if (en.target.querySelector(":scope > .sg-end")) deck.setAttribute("data-at-end", ""); else deck.removeAttribute("data-at-end");
        ui.light(en.target);
      });
    }, { root: scrollerOf(deck), threshold: 0.6 });
    slots().forEach((s) => io.observe(s));
    if (window.MutationObserver) new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach((n) => {
      if (n.nodeType === 1 && n.classList.contains("sg-deck-slot")) io.observe(n);
    }))).observe(deck, { childList: true });
  };
  let hapticT = 0;
  const playLamps = (el, o = {}) => {
    el.classList.remove("is-lighting");
    void el.offsetWidth;
    if (o.result) el.classList.add("is-lit");
    el.classList.add("is-lighting");
    el.dataset.lit = "1";
    const total = ms("dur-lamps") + ms("dur-lamp");
    clearTimeout(el._lampT);
    el._lampT = setTimeout(() => el.classList.remove("is-lighting"), total + 60);
    /* the roll call lands: one success tap after the last lamp, once per row; scroll-in replays never buzz */
    if (o.result && !el.dataset.landedTap && SG.native && typeof SG.native.haptic === "function") {
      el.dataset.landedTap = "1";
      clearTimeout(hapticT);
      hapticT = setTimeout(() => { try { SG.native.haptic("success"); } catch (e) { /* no bridge */ } }, total);
    }
  };
  let lampIO = null;
  ui.light = (root, o = {}) => {
    if (!root) return [];
    const els = root.matches && root.matches(".sg-lamps") ? [root] : [...root.querySelectorAll(".sg-lamps[data-light]")];
    els.forEach((el) => {
      if (o.now || o.result) { playLamps(el, o); return; }
      if (el.dataset.lit || el.dataset.lampWatch) return;
      if (!window.IntersectionObserver) { playLamps(el); return; }
      if (!lampIO) lampIO = new IntersectionObserver((list) => list.forEach((en) => {
        if (en.isIntersecting && en.intersectionRatio > 0.5) { lampIO.unobserve(en.target); if (!en.target.dataset.lit) playLamps(en.target); }
      }), { threshold: [0, 0.5, 1] });
      el.dataset.lampWatch = "1";
      lampIO.observe(el);
    });
    return els;
  };
  // Section links and filter buttons keep their own activation behavior. Arrows only move focus.
  const sectionRows = ".td-jump, .bl-jump:has([data-bill-jump], [data-cb-jump]), [data-seg=ib-show], [data-st-nav]";
  const rowItems = row => [...row.children].filter(el => el.matches("a[href], button:not(:disabled)") && el.getClientRects().length);
  const setRowStop = (items, stop) => items.forEach(el => { el.tabIndex = el === stop ? 0 : -1; });
  const wireSectionRows = root => root.querySelectorAll(sectionRows).forEach(row => {
    const items = rowItems(row);
    if (!items.length || (items.every(el => el.hasAttribute("tabindex")) && items.some(el => el.tabIndex === 0))) return;
    setRowStop(items, items.find(el => el.matches('[aria-current], [aria-pressed="true"]')) || items[0]);
  });
  document.addEventListener("focusin", e => {
    const row = e.target.parentElement;
    if (row?.matches(sectionRows)) setRowStop(rowItems(row), e.target);
  });
  document.addEventListener("keydown", e => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey ||
        !["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
    const row = e.target.parentElement;
    if (!row?.matches(sectionRows)) return;
    const items = rowItems(row), i = items.indexOf(e.target), n = items.length;
    if (i < 0) return;
    e.preventDefault();
    const next = items[{ ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key]];
    next.focus({ preventScroll: true });
    // Reveal an offscreen item within a narrow strip without scrolling the page.
    if (row.scrollWidth > row.clientWidth) {
      const box = row.getBoundingClientRect(), item = next.getBoundingClientRect();
      if (item.left < box.left) row.scrollLeft += item.left - box.left;
      else if (item.right > box.right) row.scrollLeft += item.right - box.right;
    }
  });
  ui.wire = (root) => {
    root = root || document;
    if (root.matches && root.matches("[data-deck]")) wireDeck(root);
    if (root.querySelectorAll) root.querySelectorAll("[data-deck]").forEach(wireDeck);
    wireSectionRows(root);
    ui.light(root);
    return root;
  };

  /* ---------- the viewer's actions: optimistic, each with Undo ---------- */
  const A = (SG.actions = SG.actions || {});
  const nameOf = (ref) => db(() => SG.db.title(ref), null) || "this";
  const done = (act, ref, extra) => SG.emit("action", { act, ref, ...(extra || {}) });
  const itemsFor = (ref) => (ref ? [...document.querySelectorAll(`[data-item][data-ref="${CSS.escape(ref)}"]`)] : []);
  A.follow = (ref, level = "All", o = {}) => {
    const tgt = o.target || (has("followTarget") ? ui.followTarget(ref) : null) || ref;
    if (!tgt) return;
    const prev = db(() => SG.db.followLevel(tgt), null);
    db(() => SG.db.follow(tgt, level));
    const name = nameOf(tgt);
    const text = level === "Off" ? `Stopped following ${name}` : level === "Major" ? `Following ${name}, major moves` : `Following ${name}`;
    ui.toast(text, { icon: level === "Off" ? "less" : "bell", src: [tgt], from: o.from, undo: () => db(() => SG.db.follow(tgt, prev)) });
    done("follow", tgt, { level, prev });
  };
  A.less = (ref, o = {}) => {
    const list = SG.store.get("less", []) || [];
    if (!list.includes(ref)) SG.store.set("less", [...list, ref]);
    itemsFor(ref).forEach((el) => el.classList.add("is-less"));
    ui.toast("You will see less like this", { icon: "less", from: o.from, undo: () => {
      SG.store.set("less", (SG.store.get("less", []) || []).filter((r) => r !== ref));
      itemsFor(ref).forEach((el) => el.classList.remove("is-less"));
      done("less-undo", ref);
    } });
    done("less", ref);
  };
  const isSaved = (ref, client) => db(() => SG.db.saved().some((s) => s.ref === db(() => SG.db.ref(ref), ref) && (s.client || null) === (client || null)), false);
  A.save = (ref, o = {}) => {
    if (isSaved(ref, null)) {
      db(() => SG.db.unsave(ref, null));
      ui.toast("Removed from saved", { icon: "save", from: o.from, undo: () => db(() => SG.db.save(ref, null)) });
    } else {
      db(() => SG.db.save(ref, null));
      ui.toast("Saved", { icon: "save-on", from: o.from, undo: () => db(() => SG.db.unsave(ref, null)) });
    }
    done("save", ref);
  };
  A.clip = (ref, o = {}) => {
    if (!can("clips")) return;
    const r = db(() => SG.db.ref(ref), ref) || "";
    const m = r.match(/^moment:(.+)$/);
    if (m) { ui.closeLayers(true); SG.go(`#/clip/${m[1]}`); done("clip", r); return; }
    ui.toast("Clips start from a moment", { icon: "clip", from: o.from });
  };
  /* the panel or row a count shows in on the page as drawn now: the live view or rail, never a page copy on the stage */
  const countNear = () => {
    const s = appShell() || document;
    const vis = (el) => el.getClientRects().length > 0 && !el.closest("[hidden], [data-ghost], .sg-ghost");
    const el = [...s.querySelectorAll('#view [data-part="count"] > *, #view a[href^="#/count"], .sg-rail a[href^="#/count"]')].find(vis);
    return el ? el.closest(".sg-panel, .sg-card, .sg-row, [data-part]") || el : null;
  };
  /* a count ref starts a count; any other ref (a member) joins your count. Undo emits action "count-undo". */
  A.count = (ref, o = {}) => {
    if (!can("whip")) return;
    const list = SG.store.get("count_add", []) || [];
    if (!list.includes(ref)) SG.store.set("count_add", [...list, ref]);
    const started = /^count:/.test(String(ref || ""));
    /* rule 63: the page redraws first, then the toast sits by the count it confirms (the panel or row it now shows in) */
    done("count", ref, { started });
    ui.toast(started ? "Count started" : "Added to your count", { icon: "count", from: o.from, near: o.near || countNear(), undo: () => {
      SG.store.set("count_add", (SG.store.get("count_add", []) || []).filter((r) => r !== ref));
      done("count-undo", ref);
    } });
  };
  /* the first public (https) source behind a ref, for the share sheet; never the app's own file:// address */
  const publicUrl = (ref, o = {}) => {
    const list = [...ids(o.ids || []), ref].filter(Boolean);
    const rows = db(() => SG.db.sources(list), []) || [];
    const hit = rows.find((s) => s && s.url && /^https:\/\//.test(s.url));
    return hit ? (ui.directBillUrl ? ui.directBillUrl(hit.url) : hit.url) : "";
  };
  A.share = (ref, o = {}) => {
    const nat = SG.native;
    if (nat && nat.available && typeof nat.share === "function") {
      const title = db(() => SG.db.title(ref), null) || "StateGov";
      const url = publicUrl(ref, o);
      try { Promise.resolve(nat.share({ title, text: title, url })).catch(() => {}); } catch (e) { /* no bridge */ }
      done("share", ref, { url, native: true });
      return;
    }
    const route = db(() => SG.db.route(ref), null) || location.hash || "#/today";
    const url = location.href.split("#")[0] + route;
    const ok = () => ui.toast("Link copied", { icon: "link", from: o.from });
    const fail = () => ui.toast("Copy is blocked here", { icon: "link", from: o.from });
    try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(ok, fail); else fail(); } catch (e) { fail(); }
    done("share", ref, { url });
  };
  /* ---------- clock labels ---------- */
  let lastLabel = "";
  const syncLabels = (force) => {
    if (!SG.clock) return;
    const l = dateLabel() + "|" + sbarTime();
    if (!force && l === lastLabel) return;
    lastLabel = l;
    document.querySelectorAll("[data-clock-label]").forEach((el) => {
      el.textContent = el.dataset.clockLabel === "sbar" ? sbarTime() : dateLabel();
    });
  };
  const syncHold = () => {
    const held = !!(SG.clock && SG.clock.held && SG.clock.held());
    document.querySelectorAll("[data-act=live-hold]").forEach((h) => { h.innerHTML = I(held ? "play" : "pause"); h.setAttribute("aria-pressed", String(held)); });
    syncLabels(true);
  };
  SG.on("play", syncHold);
  SG.on("pause", syncHold);

  /* ---------- search: the fallback palette until a surface registers SG.shell.palette ---------- */
  const TYPE = { person: ["People", "person"], bill: ["Bills", "doc"], committee: ["Committees", "hearings"], hearing: ["Hearings", "record"],
    moment: ["Moments", "play"] };
  /* o.scoped: the group header carries the mark, so rows skip their own */
  const palRow = (r, i, o = {}) => {
    const t = TYPE[r.type] || ["Results", "search"];
    const pic = r.portrait && r.portrait.file ? `<img src="${esc(r.portrait.file)}" alt="" decoding="async"${tag(r.portrait.src)}>` : I(t[1]);
    /* a moment row shows the speaker and a verbatim excerpt, never its generated topic line, so the topic id stays off the row */
    const src = r.type === "moment" ? ids(r.src).filter((x) => !/^gen:topic-/.test(x)) : ids(r.src);
    const kind = SG.kindOf(src.join(" "));
    const flag = !o.scoped && (kind === "generated" || kind === "demo") && has("flag") ? ui.flag(kind) : "";
    return `<a class="sg-pal-i" role="option" id="sg-pal-${i}" href="${esc(r.route || "#/today")}" aria-selected="${i === 0}"${tag(src)}>` +
      `<span class="sg-pal-ic">${pic}</span><span><span class="sg-pal-t">${esc(r.title)}</span>${r.sub ? `<span class="sg-pal-s">${esc(r.sub)}</span>` : ""}</span>${flag}</a>`;
  };
  const fallbackPalette = (q = "", o = {}) => {
    const k = has("kbd") ? ui.kbd : (x) => esc(x);
    const inner = `<div class="sg-pal sg-glass" role="dialog" aria-modal="true" aria-label="Search" tabindex="-1">` +
      `<div class="sg-pal-in"><label class="sg-pal-f">${I("search")}<input type="text" inputmode="search" autocomplete="off" spellcheck="false" placeholder="Search bills, people, moments" aria-label="Search" aria-controls="sg-pal-list" aria-activedescendant="sg-pal-0" value="${esc(q)}">${k("esc")}</label><button class="sg-pal-x" type="button" data-close aria-label="Close search">${I("x")}</button></div>` +
      `<div class="sg-pal-list" id="sg-pal-list" role="listbox" aria-label="Results"></div>` +
      `<div class="sg-pal-foot" data-ui><span>${k("↑")}${k("↓")} move</span><span>${k("↵")} open</span></div></div>`;
    const rec = openLayer("pal", inner, { focus: "input", host: o.host, still: o.still });
    const input = rec.panel.querySelector("input"), list = rec.panel.querySelector(".sg-pal-list");
    let sel = 0;
    const rows = () => [...list.querySelectorAll(".sg-pal-i")];
    const mark = () => rows().forEach((r, i) => { r.setAttribute("aria-selected", String(i === sel)); if (i === sel) { input.setAttribute("aria-activedescendant", r.id); r.scrollIntoView({ block: "nearest" }); } });
    const draw = () => {
      const v = input.value.trim();
      if (!v) {
        const f = (db(() => SG.db.follows(), []) || []).filter((x) => allowed(x.route));
        /* rule 66: the follows are the viewer's own picks of real records, so the head carries no Demo flag (as the sidebar's) */
        list.innerHTML = f.length ? `<div><div class="sg-pal-h"><span data-ui>Following</span></div>` +
          f.map((x, i) => palRow({ type: x.type, title: x.name, route: x.route, src: x.src }, i, { scoped: true })).join("") + `</div>` : "";
        sel = 0;
        return;
      }
      const res = db(() => SG.db.search(v, { limit: 12 }), []) || [];
      if (!res.length) { list.innerHTML = `<p class="sg-pal-empty" data-ui>No matches for “${esc(v)}”.</p>`; return; }
      const order = [];
      res.forEach((r) => { if (!order.includes(r.type)) order.push(r.type); });
      let i = 0;
      list.innerHTML = order.map((ty) => `<div class="sg-pal-h" data-ui>${esc((TYPE[ty] || ["Results"])[0])}</div>` +
        res.filter((r) => r.type === ty).map((r) => palRow(r, i++)).join("")).join("");
      sel = 0;
    };
    input.addEventListener("input", draw);
    input.addEventListener("keydown", (e) => {
      const n = rows().length;
      if (e.key === "ArrowDown" && n) { e.preventDefault(); sel = (sel + 1) % n; mark(); }
      else if (e.key === "ArrowUp" && n) { e.preventDefault(); sel = (sel - 1 + n) % n; mark(); }
      else if (e.key === "Enter") { const r = rows()[sel]; if (r) { e.preventDefault(); ui.closeLayers(true); SG.go(r.getAttribute("href")); } }
    });
    list.addEventListener("click", (e) => { const r = e.target.closest(".sg-pal-i"); if (r) { e.preventDefault(); ui.closeLayers(true); SG.go(r.getAttribute("href")); } });
    list.addEventListener("mousemove", (e) => { const r = e.target.closest(".sg-pal-i"); if (r) { const i = rows().indexOf(r); if (i >= 0 && i !== sel) { sel = i; mark(); } } });
    draw();
    return rec;
  };
  shell.openSearch = (q = "", o = {}) => {
    const top = topLayer();
    if (top && top.type === "pal") { const inp = top.panel.querySelector("input"); if (inp) inp.focus(); return top; }
    SG.emit("search:open", { q });
    /* a page that scoped the search (shell.scopeSearch) opens it on its own scope unless the caller named one */
    if (shell.searchScope && o.scope == null) o = Object.assign({}, o, { scope: shell.searchScope.id });
    if (typeof shell.palette === "function") return shell.palette(q, o);
    return fallbackPalette(q, o);
  };

  /* ⌘K and #/search read SG.lane.ask.search (components/ask.js, which loads after this file). Whatever that lane sets
     there is wrapped here, so a row whose page or action this reader's plan does not include (core/features.js: the
     Draft room, the Hopper, a draft, Clips, Count) never shows in search, and a group left empty goes with it */
  const ACT_FEATURE = { clip: "clips", count: "whip", watch: "watch" };
  const rowOpen = (r) => !r || (allowed(r.route) && (!r.act || !ACT_FEATURE[r.act] || can(ACT_FEATURE[r.act])));
  const gateResults = (res) => {
    if (!res || !Array.isArray(res.groups) || !SG.features) return res;
    const groups = res.groups.map((g) => (g && Array.isArray(g.rows) ? { ...g, rows: g.rows.filter(rowOpen) } : g)).filter((g) => !g || !Array.isArray(g.rows) || g.rows.length || g.note);
    const out = { ...res, groups };
    if (res.q && !groups.length && !res.note && !res.empty) out.empty = `No matches for “${res.q}”.`;
    return out;
  };
  {
    const lanes = (SG.lane = SG.lane || {});
    const askLane = (lanes.ask = lanes.ask || {});
    let search = typeof askLane.search === "function" ? askLane.search : null;
    const gated = function () { return gateResults(search ? search.apply(this, arguments) : null); };
    Object.defineProperty(askLane, "search", {
      configurable: true, enumerable: true,
      get: () => (search ? gated : undefined),
      set: (fn) => { search = typeof fn === "function" ? fn : null; },
    });
  }
  shell.gateResults = gateResults;

  /* the reader's features changed (core/features.js emits "features" once GET /me answers): the sidebar's places, the
     phone tab bar and an open Menu sheet draw again from the same lists, with the current place marked */
  shell.refreshNav = () => {
    const s = appShell();
    if (!s) return false;
    const tab = document.body.dataset.tab;
    const main = s.querySelector(".sg-side [data-side=main]");
    if (main) { main.innerHTML = sideMain(tab); if ("sideStrip" in document.body.dataset) stripTitles(true); }
    const c = s.querySelector("[data-side=clients]"), f = s.querySelector("[data-side=following]");
    if (c) c.innerHTML = sideClients();
    if (f) f.innerHTML = sideFollowing();
    const pl = s.querySelector(".sg-side [data-side=plan]");
    if (pl) pl.innerHTML = planLine();
    syncPortal();
    sideHTML = sideClients() + "\u0000" + sideFollowing();
    s.querySelectorAll(".sg-cap").forEach((el) => { if (!el.closest("[data-device]")) el.replaceWith(SG.h(parts.capsule({ tab, field: el.classList.contains("sg-cap--field") }))); });
    s.querySelectorAll("[data-drawer]").forEach((el) => { if (!el.closest("[data-device]")) el.replaceWith(SG.h(parts.menu({}))); });
    paintTabs();
    paintSideHere();
    return true;
  };

  /* SG.shell.scopeSearch({id, label}): the top bar's search box reads label ("Search Watch") and ⌘K opens search on scope id,
     until the page calls the function it returns (its cleanup) */
  shell.scopeSearch = (s) => {
    shell.searchScope = s && s.id ? s : null;
    const paint = () => document.querySelectorAll("[data-search-label]").forEach((el) => { el.textContent = (shell.searchScope && shell.searchScope.label) || "Search"; });
    paint();
    return () => { if (shell.searchScope === s) { shell.searchScope = null; paint(); } };
  };

  shell.openYou = (anchor, o = {}) => {
    const host = o.host || hostOf(anchor);
    if (host.clientWidth >= BP.desk && anchor) return ui.popover(anchor, `<div class="sg-you-pop">${parts.you()}</div>`, { label: "You", align: "start", host });
    return ui.sheet(parts.you(), { title: "You", from: anchor, host });
  };

  /* the phone Menu tab: the Menu sheet (parts.menu) in the shell's own sheet, so it rises, traps focus and goes away on the
     veil, Esc or Android Back like every other sheet. A second tap on Menu while it is open puts it away. */
  shell.openMenu = (anchor, o = {}) => {
    const host = o.host || hostOf(anchor);
    const open = layers.find((r) => r.data && r.data.menu && r.host === host);
    if (open && !o.still) { closeLayer(open); return open; }
    if (!o.still) ui.closeLayers(true);
    return ui.sheet(parts.menu({ tab: o.tab }), { label: "Menu", from: anchor, host, data: { menu: true }, as: "sheet", still: o.still });
  };

  /* ---------- one delegated click handler for every shell behavior ---------- */
  const actRef = (el) => {
    const m = el.closest("[data-menu-ref]");
    if (m) return m.getAttribute("data-menu-ref");
    const top = topLayer();
    if (top && top.layer.contains(el) && top.data.ref) return top.data.ref;
    const r = el.closest("[data-ref]");
    return r ? r.getAttribute("data-ref") : null;
  };
  /* a tap on a chrome link to the page already open (the current tab, its sidebar item, the brand) goes back to the top and moves focus there, the iOS tab convention */
  const sameHash = (href) => {
    if (!href || href.charAt(0) !== "#") return false;
    const dec = (x) => { try { return decodeURIComponent(x); } catch (e) { return x; } };
    return dec(href) === dec(location.hash || "#/today");
  };
  const toTop = () => {
    const sc = document.querySelector("[data-scroll-root]");
    if (sc) {
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      try { sc.scrollTo({ top: 0, left: 0, behavior: calm ? "auto" : "smooth" }); } catch (e) { sc.scrollTop = 0; }
      try { sc.focus({ preventScroll: true }); } catch (e) {}
    }
    if (SG.native && SG.native.available) try { SG.native.haptic("selection"); } catch (e) {}
  };
  shell.toTop = toTop;
  document.addEventListener("click", (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const here = !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.shiftKey && t.closest('.sg-side a[href^="#"], .sg-cap a[href^="#"], .sg-top a[href^="#"]');
    if (here && sameHash(here.getAttribute("href"))) { e.preventDefault(); toTop(); return; }
    /* a place in the Menu sheet: the sheet goes down as the page changes (the render closes it at once otherwise); the page
       already open just goes to its top */
    const inMenu = !e.defaultPrevented && t.closest("[data-drawer] a[href]");
    if (inMenu) {
      const rec = layers.find((r) => r.layer.contains(inMenu));
      if (rec) closeLayer(rec);
      if (sameHash(inMenu.getAttribute("href"))) { e.preventDefault(); toTop(); }
      return;
    }
    const seg = t.closest(".sg-seg > button[data-val]");
    if (seg) {
      const group = seg.parentElement, name = group.getAttribute("data-seg"), val = seg.getAttribute("data-val");
      group.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === seg)));
      if (name === "theme") shell.theme(val);
      else if (name === "follow") {
        const holder = group.closest("[data-follow]");
        const tgt = holder ? holder.getAttribute("data-follow") : null;
        if (tgt) A.follow(tgt, val, { target: tgt, from: seg });
      }
      SG.emit("seg", { name, value: val, el: group });
      return;
    }
    const more = t.closest("[data-more], [data-act=more]");
    if (more) {
      e.preventDefault();
      const ref = more.getAttribute("data-more") || actRef(more);
      ui.more(ref, { anchor: more, follow: more.getAttribute("data-follow") || undefined });
      return;
    }
    const close = t.closest("[data-close]");
    if (close) { const rec = layers.find((r) => r.layer.contains(close)); if (rec) { e.preventDefault(); closeLayer(rec); } return; }
    const actEl = t.closest("[data-act]");
    if (actEl) {
      const act = actEl.getAttribute("data-act");
      const val = actEl.getAttribute("data-val");
      const ref = actRef(actEl);
      const top = topLayer();
      const inLayer = top && top.layer.contains(actEl);
      const from = inLayer && top.data.anchor ? top.data.anchor : actEl;
      switch (act) {
        case "search": e.preventDefault(); shell.openSearch(); return;
        case "back": e.preventDefault(); SG.back(actEl.getAttribute("data-back") || "#/today"); return;
        /* the desktop "‹ <parent>": history back when the parent is where we came from, else the parent itself; "‹ Back"
           (SG.shell.back(href, {history: true})) is always history back */
        case "up": { e.preventDefault(); const href = actEl.getAttribute("href") || "#/today"; if (SG._depth > 0 && (actEl.hasAttribute("data-up-back") || lastHash === href)) history.back(); else SG.go(href); return; }
        case "you": e.preventDefault(); shell.openYou(actEl); return;
        case "side-toggle": e.preventDefault(); shell.side(); return;
        case "signin": e.preventDefault(); if (SG.auth) { actEl.setAttribute("aria-busy", "true"); SG.auth.enter().catch(() => {}).then(() => actEl.removeAttribute("aria-busy")); } return;
        case "signout": e.preventDefault(); if (SG.auth) SG.auth.signOut({ button: actEl }); return;
        case "menu": e.preventDefault(); shell.openMenu(actEl); return;
        /* the Menu sheet's More row opens and closes the rest of the places in place */
        case "menu-more": {
          e.preventDefault();
          const box = actEl.parentElement && actEl.parentElement.querySelector("[data-menu-rest]");
          if (!box) return;
          const open = box.hidden;
          box.hidden = !open;
          actEl.setAttribute("aria-expanded", String(open));
          sheetDetent(layers.find((r) => r.type === "sheet" && r.panel.contains(actEl)));
          if (open && ms("dur-2")) anim(box, [{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { dur: "dur-2", ease: "ease-out" });
          return;
        }
        /* the Feedback button (core/app-feedback.js): layers give way first, so the screenshot shows the page */
        case "app-feedback": e.preventDefault(); if (SG.appFeedback) SG.appFeedback.start(inLayer ? null : actEl); return;
        case "live-hold": e.preventDefault(); if (SG.clock.hold) SG.clock.hold(!SG.clock.held()); return;
        case "sources": {
          e.preventDefault();
          const holder = actEl.closest("[data-src]");
          const list = actEl.getAttribute("data-ids") || (inLayer && top.data.ids) || (holder && holder.getAttribute("data-src")) || ref;
          /* from the "..." menu, the menu gives way; from a detail sheet or dialog, Sources stacks over it */
          if (inLayer && (top.type === "pop" || (top.data && "ids" in top.data))) closeLayer(top, true);
          ui.sources(list, { from: actEl });
          return;
        }
        /* W57A: there are no clients; an old New client control opens New watch list */
        case "new-client": {
          e.preventDefault();
          const C = college();
          if (C && typeof C.openNewList === "function" && !(typeof C.capGate === "function" && C.capGate(actEl))) C.openNewList(actEl);
          else location.hash = "#/lists";
          return;
        }
        /* a bill onto a watch list from the "..." menu: the menu gives way to Add to a list (components/college.js) */
        case "add-list": {
          e.preventDefault();
          if (inLayer) closeLayer(top, true);
          const C = college();
          if (C && typeof C.openAddToList === "function") C.openAddToList(val || ref, actEl);
          return;
        }
        case "follow": case "less": case "save": case "clip": case "count": case "share":
          e.preventDefault();
          if (inLayer) closeLayer(top);
          if (act === "follow") { const f = actEl.closest("[data-follow]"); A.follow(ref, val || "All", { target: (f && f.getAttribute("data-follow")) || (inLayer && top.data.follow) || undefined, from: actEl }); }
          else {
            const holder = actEl.closest("[data-src]");
            A[act](ref, { from: actEl, ids: (inLayer && top.data && top.data.ids) || (holder && holder.getAttribute("data-src")) || "" });
          }
          return;
        default: return;
      }
    }
    const row = t.closest("[data-href]");
    if (row && !t.closest("a, button, input, select, textarea, label")) { e.preventDefault(); ui.closeLayers(true); SG.go(row.getAttribute("data-href")); }
  });

  /* the skip link moves focus to the page's content without touching the route */
  document.addEventListener("click", (e) => {
    const s = e.target && e.target.closest && e.target.closest("[data-skip]");
    if (!s) return;
    e.preventDefault(); e.stopPropagation();
    const m = document.getElementById("view") || document.querySelector("main[data-scroll-root]");
    if (m) { if (!m.hasAttribute("tabindex")) m.setAttribute("tabindex", "-1"); m.focus({ preventScroll: true }); }
  }, true);

  /* ---------- keys: ⌘K and / search, j and k step through items, Esc closes ---------- */
  const typing = (el) => el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const step = (dir) => {
    const view = document.getElementById("view");
    if (!view) return;
    const items = [...view.querySelectorAll("[data-item]")].filter(visible);
    if (!items.length) return;
    const cur = document.activeElement && document.activeElement.closest ? document.activeElement.closest("[data-item]") : null;
    let i = items.indexOf(cur);
    if (i < 0) {
      const sc = view.closest("[data-scroll-root]");
      const top = sc ? sc.getBoundingClientRect().top : 0;
      i = items.findIndex((el) => el.getBoundingClientRect().top >= top - 2);
      i = i < 0 ? 0 : dir > 0 ? i - 1 : i;
    }
    const next = items[Math.max(0, Math.min(items.length - 1, i + dir))];
    if (!next) return;
    if (!next.hasAttribute("tabindex")) next.setAttribute("tabindex", "-1");
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: next.closest(".sg-deck-slot") ? "start" : "nearest", behavior: ms("dur-2") ? "smooth" : "auto" });
  };
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === "k" || e.key === "K")) {
      /* Cmd/Ctrl+Shift+K is the operator desk: bound only once the operator bundle loaded (core/auth.js loadDesk) */
      if (e.shiftKey) {
        if (!e.defaultPrevented && SG.desk?.active()) {
          e.preventDefault();
          if (!e.repeat) SG.desk.toggle();
        }
        return;
      }
      e.preventDefault(); shell.openSearch(); return;
    }
    /* Cmd/Ctrl+\ on any desktop page: the full sidebar or the strip */
    if ((MAC_KEYS ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey && (e.code === "Backslash" || e.key === "\\") && ("docRoute" in document.body.dataset || shell.isDesk()) && !topLayer()) { e.preventDefault(); shell.side(); return; }
    const top = topLayer();
    if (e.key === "Escape" && top) { e.preventDefault(); closeLayer(top); return; }
    if (top && e.key === "Tab") {
      const f = [...top.panel.querySelectorAll(FOCUSABLE)].filter(canTab);
      if (!f.length) { e.preventDefault(); top.panel.focus(); return; }
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (i < 0 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
      return;
    }
    if (top && (e.key === "ArrowDown" || e.key === "ArrowUp") && top.type !== "pal") {
      const menu = e.target.closest('[role="menu"]');
      if (!menu || typing(e.target)) return;
      const f = [...menu.querySelectorAll(".sg-menu-i")].filter(canTab);
      if (!f.length) return;
      e.preventDefault();
      const i = f.indexOf(document.activeElement);
      f[(i + (e.key === "ArrowDown" ? 1 : -1) + f.length) % f.length].focus();
      return;
    }
    if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || top || SG.oneKey(e)) return;
    if (e.key === "/") { e.preventDefault(); shell.openSearch(); return; }
    if (e.key === "j" || e.key === "k") { e.preventDefault(); step(e.key === "j" ? 1 : -1); return; }
    if (e.key === "Enter") { const row = document.activeElement && document.activeElement.closest && document.activeElement.closest("[data-href]"); if (row && row === document.activeElement && allowed(row.getAttribute("data-href"))) { e.preventDefault(); SG.go(row.getAttribute("data-href")); } }
  });

  /* ---------- the component sheet: shell parts and the helpers defined here ----------
     Same entry shape as ui.js: {id, group, name, helper, variants, demo(host, ctx), frame, panes,
     play(host)}. demo fills host or returns HTML; play(host) runs a motion again from rest.
     Layers drawn with {still: true} sit at rest: no stack, no focus, no motion. */
  const KS = {};
  const ks = () => {
    if (KS.ready) return KS;
    KS.ready = true;
    KS.since = db(() => SG.db.since(), []) || [];
    KS.find = (kind, f) => KS.since.find((x) => x.kind === kind && (!f || f(x))) || null;
    KS.live = db(() => SG.db.live(), null);
    KS.next = db(() => SG.db.next({ hours: 2 }), []) || [];
    KS.count = db(() => SG.db.count("HB1001", "S"), null);
    KS.voteI = KS.find("vote", (x) => x.chamber === "S");
    KS.vote = KS.voteI ? db(() => SG.db.vote(KS.voteI.ref), null) : null;
    return KS;
  };
  const spec = (x, o) => (x && has("spec") ? ui.spec(x, o) : null);
  /* the live card, built from SG.db.live() the way the Today surface reads it */
  const liveSpec = (o = {}) => {
    const k = ks(), L = k.live, b = L && L.bill_live;
    if (!b) return null;
    const st = L.still, bill = L.bill || {}, watch = L.hearing && L.hearing.route;
    return {
      /* one clock: the header carries the current time, so the card has no on-air pill (as on Today); the photo caption is the still record's */
      tone: "photo", onair: false,
      photo: st ? { file: st.file, alt: st.alt, src: st.src, at: st.at, still: st, crop: "var(--crop-senate)", pos: o.pos || "53% 0%", caption: true, captionSrc: st.src } : null,
      kicker: { text: (L.hearing && L.hearing.short) || `${b.chamber_name} floor`, live: true, at: b.since, atSrc: b.src, src: L.hearing && L.hearing.src },
      reason: { text: L.reason, src: [b.bill_ref, "demo:follows"] },
      title: { text: `${b.bill} is up in the ${b.chamber_name}`, src: b.src },
      dek: bill.title_plain ? { text: bill.title_plain, src: bill.src } : null,
      count: o.count === false ? null : k.count,
      action: { label: "Watch live", kind: "spruce", live: true, href: watch },
      actions: [{ label: "Watch live", kind: "spruce", live: true, href: watch }, k.count ? { label: "View count", icon: "count", href: k.count.route } : null].filter(Boolean),
      ref: b.bill_ref,
      src: L.src,
    };
  };
  const endSpec = () => {
    const n = ks().next[0];
    return { next: n ? { text: `Next: ${n.title} ${n.time_text}`, src: n.src } : null, action: { label: "Open calendar", icon: "calendar", href: "#/calendar" } };
  };
  const phoneDeck = () => {
    const k = ks();
    if (!has("deck") || !has("card") || !has("end")) return "";
    const cards = [liveSpec(), spec(k.find("moment", (x) => /HB1001$/.test(x.bill || "")), { photo: true, pos: "50% 26%" }), spec(k.voteI), spec(k.find("committee"))].filter(Boolean);
    return ui.deck(cards, { end: `<div class="sg-field sg-field--photo" style="height:100%">${ui.end(endSpec())}</div>`, label: "Today" });
  };
  const deskRows = () => ks().since.map((x, i) => { const s = spec(x); if (s && i === 0) s.isNew = true; return s; }).filter(Boolean);
  const railHTML = () => {
    const k = ks();
    return (has("railCount") ? ui.railCount(k.count) : "") + (has("railNext") ? ui.railNext(k.next) : "");
  };
  const deskToday = (o = {}) => {
    const live = liveSpec({ count: false, pos: "53% 6%" });
    return (live && has("hero") ? ui.hero(live) : "") +
      (o.fold ? `<div data-rail-fold><aside class="sg-rail" aria-label="Rail">${railHTML()}</aside></div>` : "") +
      `<h2 class="sg-sec" data-ui>Since you last checked</h2>` + (has("feed") ? ui.feed(deskRows(), { label: "Since you last checked" }) : "");
  };
  const watchPage = () => {
    const rows = ks().since.filter((x) => x.kind === "moment" || x.kind === "hearing").map((x) => spec(x)).filter(Boolean);
    return `<h2 class="sg-sec" data-ui>Latest on video</h2>` + (has("feed") ? ui.feed(rows, { label: "Latest on video" }) : "");
  };
  const stage = (html, o = {}) => `<div class="kit-stage${o.phone ? " kit-stage--phone" : ""}" data-kit-stage style="height:${o.h || 360}px">${html}</div>`;
  /* a desktop specimen drawn at its real width w; the sheet scales it to the space it has */
  const fitBox = (w, html) => `<div class="kit-fit" data-kit-fit="${w}"><div class="kit-fit-in">${html}</div></div>`;
  const settle = (fn) => (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(() => requestAnimationFrame(() => requestAnimationFrame(fn)));
  const cssVal = (el, name) => getComputedStyle(el).getPropertyValue(name).trim();

  [
    /* Foundations: the shell's own numbers, read live from tokens.css */
    { id: "layout", group: "Foundations", name: "Layout and breakpoints", panes: "one",
      helper: "SG.shell.bp = {desk: 1024, rail: 1280} · @container shell · --sidebar-w --topbar-h --phead-h --capsule-h --tab-h --page-max --rail-w --gutter --hit --z-*",
      variants: ["phone below 1024", "desktop from 1024", "rail column from 1280", "rail folds under the hero from 1024 to 1279"],
      demo: (host) => {
        const z = [[BP.desk, "0"], [BP.rail - BP.desk, `${BP.desk}`], [1440 - BP.rail, `${BP.rail}`]];
        host.innerHTML = `<div class="kit-ruler" data-ui><div class="kit-ruler-bar">${z.map(([f]) => `<i style="flex:${f}"></i>`).join("")}</div>` +
          `<div class="kit-ruler-ticks">${z.map(([f, n]) => `<span style="flex:${f}">${n}</span>`).join("")}</div>` +
          `<ul class="kit-ruler-key"><li><i></i>Phone, below ${BP.desk}</li><li><i></i>Desktop, from ${BP.desk}</li><li><i></i>Rail column, from ${BP.rail}</li></ul></div><dl class="kit-kv"></dl>`;
        const names = ["--sidebar-w", "--topbar-h", "--phead-h", "--capsule-h", "--tab-h", "--page-max", "--rail-w", "--gutter", "--hit", "--z-shell", "--z-capsule", "--z-float", "--z-layer", "--z-toast"];
        host.querySelector(".kit-kv").innerHTML = names.map((n) => `<div data-ui><dt>${esc(n)}</dt><dd>${esc(cssVal(host, n))}</dd></div>`).join("");
      } },

    /* Shell */
    { id: "shell-phone", group: "Shell", name: "Phone, over the deck", frame: "phone", panes: "one",
      helper: "SG.shell.parts.frame({w: 390, h: 844, tab, title, content}) · .sg-phead over .sg-deck · .sg-cap",
      variants: ["full-bleed deck, one card per screen", "the header turns to a scrim on the card", "capsule in field glass"],
      demo: () => parts.frame({ w: 390, h: 844, tab: "today", title: "Today", content: phoneDeck() }) },
    { id: "shell-phone-paper", group: "Shell", name: "Phone, on paper",
      helper: "SG.shell.parts.frame({w: 390, h: 844, tab: \"watch\"}) · .sg-phead .sg-you .sg-cap .sg-tabs .sg-tab[aria-current] .sg-circle",
      variants: ["glass header, Demo mark, the You tile", "capsule: Today, Bills, Watch, Count or Lists, Menu", "the search circle"],
      demo: () => parts.frame({ w: 390, h: 844, tab: "watch", title: "Watch", content: watchPage() }) },
    { id: "shell-desktop", group: "Shell", name: "Desktop at 1440", panes: "stack",
      helper: "SG.shell.parts.frame({w: 1440, h: 900, tab, title, content, rail}) · SG.shell.mount() · SG.shell.rail(html) · SG.shell.actions(html) · SG.shell.title(text, src) · SG.shell.chrome(mode)",
      variants: ["sidebar 248", "top bar 56", "one reading column, page max 1160", "rail column from 1280"],
      demo: () => parts.frame({ w: 1440, h: 900, tab: "today", title: "Today", content: deskToday(), rail: railHTML() }) },
    { id: "shell-fold", group: "Shell", name: "Desktop at 1100, rail under the hero", panes: "one",
      helper: "<div data-rail-fold></div> · SG.shell.isDesk(el) · the rail moves into the slot from 1024 to 1279",
      variants: ["two rail cards to a row", "the feed follows"],
      demo: () => parts.frame({ w: 1100, h: 900, tab: "today", title: "Today", content: deskToday({ fold: true }) }) },
    { id: "shell-sidebar", group: "Shell", name: "Sidebar",
      helper: "SG.shell.parts.sidebar({tab}) · .sg-side .sg-brand .sg-nav-i[aria-current] .sg-nav-i--sub .sg-nav-n .sg-side-h .sg-side-sub .sg-foot .sg-foot-top .sg-initials · long names wrap to two lines · Demo marks: the Clients heading and the viewer at the foot · one row of day initials (.sg-side-days) labels the Following day bars · the Following head (.sg-side-hl) links #/following, the whole list on its own page · a tap on the open page goes to the top (SG.shell.toTop()) · never drawn below 1024",
      variants: ["places, one current", "watch lists with their bill counts", "following with day bars, then committees and places", "Demo marks on Watch lists and by the viewer's name", "foot: you, the firm, Settings"],
      demo: () => `<div class="kit-side">${parts.sidebar({ tab: "today" })}</div>` },
    { id: "shell-topbar", group: "Shell", name: "Top bar", panes: "stack", frame: "desktop", fit: 1192,
      helper: "SG.shell.parts.topbar({title, actions}) · .sg-top .sg-top-t .sg-top-acts .sg-search",
      variants: ["title", "the page's buttons", "search 320 with ⌘K, 220 from 1024 to 1179"],
      demo: () => `<div class="kit-top">${parts.topbar({ title: "Today", actions: has("button") ? ui.button("Calendar", { kind: "secondary", size: "s", icon: "calendar", href: "#/calendar" }) : "" })}</div>` },
    { id: "shell-capsule", group: "Shell", name: "Phone header, capsule and search circle",
      helper: "SG.shell.parts.phead({title, field, back}) · a tab root (SG.shell.tabRoot()): large title, folded on scroll; its own h1 takes the fold only with data-head=\"large\" or when it opens the page · SG.shell.back(fallback) pushes the bar ([data-pushed]): glass Back circle, inline title at rest (SG.shell.title, else the place name), the page h1 at the content-head size (data-head=\"content\" for any other opener) · .sg-phead-sub carries the live date, the one clock · the avatar carries the Demo mark · SG.shell.parts.capsule({tab, field}) in Liquid Glass · .sg-edge-b bottom scroll edge · SG.shell.parts.sbar() under ?device=ios",
      variants: ["top page, large title", "pushed page, glass Back", "over a field", "tabs 50 tall in a 62 capsule", "search circle 62", "a full-screen flow's Back: SG.shell.backCircle({attrs}); its first step's Close: SG.shell.backCircle({icon: \"x\", aria})", "search's screens (tab \"search\") select the search circle: SG.shell.parts.capsule({tab: \"search\"})", "a place in the Menu sheet (Calendar, Hearings, Bills, Following, Settings, Client reports) selects Menu: SG.shell.parts.capsule({tab: \"calendar\"})", "the plain-text line under a tab root's large title: SG.shell.rootLine([{text, src}, {html}])"],
      demo: () => `<div class="kit-wrap">${stage(`${parts.phead({ title: "Watch" })}${parts.capsule({ tab: "watch" })}`, { phone: true, h: 200 })}` +
        `${stage(`${parts.phead({ title: "SB 1", back: "#/today" })}${parts.capsule({ tab: "today" })}`, { phone: true, h: 200 })}` +
        `${stage(`<div class="sg-field sg-field--slate" style="position:absolute;inset:0"></div>${parts.phead({ title: "Today", field: true })}${parts.capsule({ tab: "today", field: true })}`, { phone: true, h: 200 })}` +
        `${stage(`<div style="padding:var(--s-4) var(--gutter)"><span style="display:inline-flex;gap:var(--s-3)">${parts.back({ attrs: 'data-kit-noop=""' })}${parts.back({ icon: "x", aria: "Close setup", attrs: 'data-kit-noop=""' })}</span></div>`, { phone: true, h: 96 })}` +
        `${stage(`${parts.phead({ title: "Team" })}<div style="position:absolute;left:0;right:0;top:calc(var(--phead-h) + var(--s-2));padding:0 var(--gutter)">${shell.rootLine([{ text: "Plain text under the title" }, { text: "parts wrap whole" }])}</div>${parts.capsule({ tab: "search" })}`, { phone: true, h: 200 })}` +
        `${stage(`${parts.phead({ title: "Calendar" })}${parts.capsule({ tab: "calendar" })}`, { phone: true, h: 200 })}</div>` },
    { id: "shell-menu", group: "Shell", name: "Menu sheet",
      helper: "SG.shell.openMenu(anchor) · SG.shell.parts.menu({tab, report}) · the capsule's Menu tab ([data-act=menu] [data-menu-tab]) · .sg-drawer .sg-menu-me .sg-drawer-rep .sg-drawer-end · one short list (Tal, Nov 5 r2): the viewer, the places, Following and Client reports, Settings; what is followed and the clients open on their own pages (#/following, #/report), never inline in the sheet · a tap goes there and the sheet goes down · the veil, Esc, Android Back or Menu again put it away",
      variants: ["the viewer and firm, Demo", "Calendar, Hearings, Bills, Search", "Following (#/following)", "Settings", "the current place marked"],
      demo: (host) => {
        host.innerHTML = `<div class="kit-wrap">${parts.frame({ w: 390, h: 844, tab: "calendar", title: "Calendar", content: watchPage() })}</div>`;
        const ph = host.querySelector(".sg-device > .sg-shell");
        shell.openMenu(null, { host: ph, tab: "calendar", still: true });
      } },
    { id: "shell-you", group: "Shell", name: "You sheet",
      helper: "SG.shell.openYou(anchor) · SG.shell.parts.you() · SG.shell.theme(\"auto\"|\"light\"|\"dark\")",
      variants: ["a sheet on the phone", "a popover from the sidebar foot on desktop", "appearance"],
      demo: (host) => {
        host.innerHTML = `<div class="kit-wrap">${parts.frame({ w: 390, h: 640, tab: "watch", title: "Watch", content: watchPage() })}${fitBox(600, stage(`<div class="kit-side kit-side--fill">${parts.sidebar({ tab: "today" })}</div>`, { h: 640 }))}</div>`;
        const ph = host.querySelector(".sg-device > .sg-shell"), dk = host.querySelector("[data-kit-stage]");
        ui.sheet(parts.you(), { title: "You", host: ph, as: "sheet", still: true });
        settle(() => { const a = dk.querySelector(".sg-foot-me"); if (a) ui.popover(a, `<div class="sg-you-pop">${parts.you()}</div>`, { label: "You", align: "start", host: dk, still: true }); });
      } },
    { id: "shell-search", group: "Shell", name: "Search",
      helper: "SG.shell.openSearch(q, {host}) · ⌘K or / · a surface may set SG.shell.palette(q, {host, still}) · .sg-pal .sg-pal-in .sg-pal-h .sg-pal-i[aria-selected] .sg-pal-foot",
      variants: ["opens on what you follow", "results grouped by kind", "people with their portraits", "arrows move, Return opens"],
      demo: (host) => {
        host.innerHTML = `<div class="kit-wrap">${parts.frame({ w: 390, h: 640, tab: "watch", title: "Watch", content: watchPage() })}` +
          `${parts.frame({ w: 1100, h: 640, tab: "today", title: "Today", content: deskToday({ fold: true }) })}</div>`;
        const [ph, dk] = host.querySelectorAll(".sg-device > .sg-shell");
        const pal = typeof shell.palette === "function" ? shell.palette : fallbackPalette;
        if (ph) pal("tucker", { host: ph, still: true });
        if (dk) pal("", { host: dk, still: true });
      } },

    /* Blocks: the layers this file opens */
    { id: "more-open", group: "Blocks", name: "Action menu, opened", after: "action-menu",
      helper: "SG.ui.more(ref, {anchor, follow, as, host}) · SG.ui.popover(anchor, html, {align, label}) · SG.ui.sheet(html, {title, as}) · SG.ui.layer(type, inner, o) · SG.ui.topLayer() · SG.ui.closeLayer(rec) · SG.ui.closeLayers() · .sg-sheet-h sticks while a long sheet scrolls · Android Back closes the top layer · SG.actions.{follow, less, save, clip, count, report, share} (share opens the phone's share sheet in the apps)",
      variants: ["a popover by its button on desktop", "a bottom sheet on the phone", "Following with All, Major, Off", "Sources at the foot"],
      demo: (host) => {
        const it = ks().voteI, s = spec(it, { lamps: false });
        if (!s || !has("feed")) return "";
        host.innerHTML = `<div class="kit-wrap">${fitBox(620, stage(`<div class="kit-pad">${ui.feed([s])}</div>`, { h: 520 }))}${stage(`<div class="kit-pad">${ui.feed([s])}</div>`, { phone: true, h: 640 })}</div>`;
        const [dk, ph] = host.querySelectorAll("[data-kit-stage]");
        settle(() => {
          const a = dk.querySelector("[data-more]"), b = ph.querySelector("[data-more]");
          if (a) ui.more(it.ref, { anchor: a, host: dk, as: "pop", still: true });
          if (b) ui.more(it.ref, { anchor: b, host: ph, as: "sheet", still: true });
        });
      } },
    { id: "sources-open", group: "Blocks", name: "Sources, opened", after: "sources",
      helper: "SG.ui.sources(ids, {from, as, host}) · [data-act=sources][data-ids] · a dialog on desktop, a sheet on the phone · opened from a detail sheet it stacks on top, from a menu it replaces the menu",
      variants: ["record, recording, derived, demo", "a link only when the source is public"],
      demo: (host) => {
        const k = ks(), L = k.live, c = k.count;
        const list = ids(L && L.src, L && L.still && L.still.src, c && c.src, c && c.threshold && c.threshold.src, "derived:clock-calibration", "demo:follows");
        const behind = has("feed") ? `<div class="kit-pad">${ui.feed(deskRows().slice(0, 3))}</div>` : "";
        host.innerHTML = `<div class="kit-wrap">${fitBox(620, stage(behind, { h: 600 }))}${stage(behind, { phone: true, h: 600 })}</div>`;
        const [dk, ph] = host.querySelectorAll("[data-kit-stage]");
        ui.sources(list, { host: dk, as: "dialog", still: true });
        ui.sources(list, { host: ph, as: "sheet", still: true });
      } },

    /* Motion: each demo draws the resting state, Play runs it */
    { id: "motion-lamps", group: "Motion", name: "Lamps lighting into the result",
      helper: "SG.ui.rollCall(vote, {state: \"after\"}) · SG.ui.rollCallReplay(el) · --dur-lamp --lamp-step --dur-lamps",
      variants: ["seat by seat in call order, about 700ms in all", "the one arc: the same hemicycle as every roll call", "reduced motion: the result, still"],
      demo: () => {
        const k = ks();
        if (!k.vote || !k.vote.members || typeof ui.rollCall !== "function") return "";
        return `<div class="kit-lamps">${ui.rollCall(k.vote, { state: "after" })}</div>`;
      },
      play: (host) => { if (typeof ui.rollCallReplay === "function") host.querySelectorAll(".sg-rc").forEach((el) => ui.rollCallReplay(el)); } },
    { id: "motion-insert", group: "Motion", name: "Arrival above the reader",
      helper: "SG.ui.insertAbove(container, el, {scroller}) · SG.ui.landed(n) · emits \"arrived\"",
      variants: ["at the top: the row slides in", "scrolled: the reader stays put and a pill counts what landed"],
      demo: () => (has("feed") ? stage(`<div class="kit-scroll" data-kit-scroll><div class="kit-pad">${ui.feed(deskRows().slice(1))}</div></div>`, { h: 340 }) : ""),
      play: (host) => {
        const feed = host.querySelector(".sg-feed"), sc = host.querySelector("[data-kit-scroll]"), first = deskRows()[0];
        if (!feed || !first || !has("row")) return;
        const was = feed.querySelector("[data-kit-new]");
        if (was) { was.remove(); return; }
        const el = SG.h(ui.row(first));
        el.setAttribute("data-kit-new", "");
        ui.insertAbove(feed, el, { scroller: sc });
      } },
    { id: "motion-sheet", group: "Motion", name: "Sheet open and close",
      helper: "SG.ui.sheet(html, {title, as}) · SG.ui.popover(anchor, html, {align}) · SG.ui.closeLayers() · --dur-3 in, --dur-2 out",
      variants: ["the sheet rises on the phone", "a popover scales from its button on desktop", "Esc, the veil or Close puts it away"],
      demo: () => (has("feed") ? stage(`<div class="kit-pad">${ui.feed(deskRows().slice(1, 3))}</div>`, { phone: true, h: 560 }) : ""),
      play: (host) => {
        const st = host.querySelector("[data-kit-stage]"), it = ks().voteI;
        if (!st || !it) return;
        const rec = ui.more(it.ref, { anchor: st.querySelector("[data-more]"), host: st, as: "sheet" });
        setTimeout(() => closeLayer(rec), ms("dur-3") + 1600);
      } },
    { id: "motion-toast", group: "Motion", name: "Toast with Undo",
      helper: "SG.ui.toast(text, {undo, icon, src, host}) · --dur-toast · Undo reverses the action",
      variants: ["rises in, holds, leaves", "Undo answers with its own toast"],
      demo: () => (has("feed") ? stage(`<div class="kit-pad">${ui.feed(deskRows().slice(1, 2))}</div>`, { phone: true, h: 260 }) : ""),
      play: (host) => {
        const st = host.querySelector("[data-kit-stage]");
        if (st) ui.toast("Saved", { icon: "save-on", host: st, undo: () => ui.toast("Removed from saved", { icon: "save", host: st }) });
      } },
    { id: "motion-press", group: "Motion", name: "Press scale",
      helper: ".sg-btn:active · .sg-tab:active · .sg-press:active · --press-btn · --press-card",
      variants: ["buttons and tabs press to .96", "cards and rows press to .98"],
      demo: () => `<div class="kit-press">${has("button") ? ui.button("View count", { kind: "primary", icon: "count" }) : ""}${has("row") && deskRows()[2] ? `<div class="sg-feed sg-press">${ui.row(deskRows()[2])}</div>` : ""}</div>`,
      play: (host) => {
        const kb = cssVal(host, "--press-btn") || "1", kc = cssVal(host, "--press-card") || "1";
        host.querySelectorAll(".sg-btn, .sg-press").forEach((el) => {
          const k = el.classList.contains("sg-btn") ? kb : kc;
          anim(el, [{ transform: "scale(1)" }, { transform: `scale(${k})`, offset: 0.4 }, { transform: "scale(1)" }], { dur: "dur-3" });
        });
      } },
    { id: "motion-deck", group: "Motion", name: "Deck snap", frame: "phone", panes: "one",
      helper: "SG.ui.deck(cards, {end}) · SG.ui.wire(root) · .sg-col:has(.sg-deck) scroll-snap-type: y mandatory · .sg-deck-slot scroll-snap-stop: always · .sg-deck-pos",
      variants: ["one card per screen", "never skips a card", "the ink tick follows the card in view", "ends at You're caught up"],
      demo: () => parts.frame({ w: 390, h: 720, tab: "today", title: "Today", content: phoneDeck() }),
      play: (host) => {
        const col = host.querySelector(".sg-col");
        if (!col) return;
        const deck = col.querySelector("[data-deck]");
        if (deck && !deck.dataset.wired) ui.wire(deck);
        const h = col.clientHeight, max = col.scrollHeight - h;
        col.scrollTo({ top: col.scrollTop + h > max + 1 ? 0 : col.scrollTop + h, behavior: ms("dur-2") ? "smooth" : "auto" });
      } },
  ].forEach((e) => kit.add(e));

  /* ---------- boot ---------- */
  /* in the apps, a cold start on a deep link keeps Today underneath, so back lands on Today instead of leaving the app */
  const deepLinkBase = () => {
    const nat = SG.native, h = location.hash;
    if (!nat || !nat.available || !h || h === "#" || h === "#/today" || history.length > 1) return;
    try {
      history.replaceState(null, "", "#/today");
      history.pushState(null, "", h);
      SG._depth = Math.max(SG._depth || 0, 1);
    } catch (e) { /* history locked */ }
  };
  const boot = () => {
    deepLinkBase();
    shell.mount();
    syncLabels(true);
    /* live data that loaded but is partly old (a part kept its last good copy, or a file did not load) says which part
       and how old (SG.db.freshness). A bundle that did not load at all draws its own error (SG.render) */
    const say = (t) => setTimeout(() => { try { ui.toast(t, { icon: "clock" }); } catch (e) { /* no toast host */ } }, 600);
    if (has("toast") && !(window.__SG_TIME__ || {}).bundleFailed) {
      const f = db(() => SG.db.freshness(), null);
      if (f && !f.complete) {
        const part = f.files_missing.length ? "Some live data did not load." : f.parts.length === 1 ? `${f.parts[0].text}.` : `Some live data is from ${f.oldest_text || "an earlier check"}.`;
        say(`${part} ${f.updated_text && !f.parts.length ? `${f.updated_text}.` : ""}`.trim());
      }
    }
  };
  if (document.getElementById("view")) boot(); else document.addEventListener("DOMContentLoaded", boot);
})();
