/* The college desk's pages (components/college.js holds the lane and blocks):
     #/bills/amendments  every amendment filed (the Amendments tab of Bills; #/amendments opens it) on the record, today, 7 days, 30 days or all; watch-list bills first;
                       ?session=<code> holds it to one session (#101)
     #/progress        the progress matrix: each bill's date at each stage, sortable, by watch list, prints clean
     #/lists           the watch lists: your own (kept on this device) and the Demo lists of real bills
     #/list/<id>       one list: what changed since you last looked; tabs for its bills, their amendments and (your own
                       list) suggested bills; Report and Send for review; a rail with what it is for (read
                       back as the words it matches), how far its bills got and its alerts
     #/reviews         every outside review request, opened and answered; signed in, the bills you sent for review by
                       link, who has each link, and the comments that came back, each linked to its line in the bill
     #/guest/<id>      the page an outside reviewer opens from the link: only the bills sent, four answers and a comment
   The amendments, bills and dates are the Legislature's record. Signed out, the lists, reviewers, requests and answers
   are Demo; signed in, review requests and comments are the reader's own, kept by the platform API. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const esc = (s) => SG.esc(s);
  const ids = (...xs) => ui.ids(...xs);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const C = () => SG.lane && SG.lane.college;
  const isPhone = () => !!(window.matchMedia && window.matchMedia("(max-width: 719px)").matches);
  const db = (fn, fallback) => { try { const v = fn(); return v == null ? fallback : v; } catch (e) { return fallback; } };
  const flag = (o) => ui.flag("demo", o);
  const n = (x, one, many) => `${Number(x).toLocaleString("en-US")} ${x === 1 ? one : many || one + "s"}`;
  const sel = (name, opts, val, attr) => `<label class="bl-sel"><span class="bl-vh" data-ui>${esc(name)}</span><select ${attr} aria-label="${esc(name)}" data-ui>` +
    opts.map((o) => `<option value="${esc(o.value)}"${String(o.value) === String(val) ? " selected" : ""}>${esc(o.label)}</option>`).join("") + `</select>${ui.icon("chev", "bl-sel-i")}</label>`;
  const missing = (root, title, tab = "lists") => {
    root.innerHTML = `<div class="bl">${ui.empty({ icon: "doc", title, body: "The college desk's records did not load." })}</div>`;
    return { title, tab };
  };
  const listOpts = (all) => [{ value: "all", label: all }, ...(C().alphaLists ? C().alphaLists() : C().lists()).map((l) => ({ value: l.id, label: l.name }))];
  /* a page's own repaint on the desk's changes and on a new day */
  const live = (paint) => {
    let day = SG.time.ymd(SG.clock.now());
    /* while Add to a list is open the page keeps still; when the sheet closes the row moves, and if it landed out of
       sight the page brings it into view */
    const desk = (p) => {
      if (importing || (C().addOpen && C().addOpen())) return;
      paint(p);
      if (!p || p.what !== "landed") return;
      requestAnimationFrame(() => {
        const row = document.querySelector("#view .cd-landed"); if (!row) return;
        const r = row.getBoundingClientRect();
        if (r.top >= 120 && r.bottom <= window.innerHeight - 160) return;
        const calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        row.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
      });
    };
    const offs = [SG.on("college", desk), SG.on("follows", paint), SG.on("bills:review", () => { if (!importing) paint(); }),
      SG.on("tick", () => { const d = SG.time.ymd(SG.clock.now()); if (d !== day) { day = d; paint(); } })];
    return () => offs.forEach((off) => { try { off(); } catch (e) { /* gone */ } });
  };
  /* root: the page, or the page and its rail. A tab or a word chip finds its own twin again by its value or term */
  const keepFocus = (root, fn) => {
    const a = document.activeElement, home = a ? [].concat(root).find((r) => r && r.contains(a)) : null;
    const key = home ? ["data-val", "data-term"].filter((x) => a.getAttribute(x)).map((x) => `[${x}="${CSS.escape(a.getAttribute(x))}"]`).join("") : null;
    const attr = home ? [...a.attributes].find((x) => /^data-cd|^data-am|^data-pg|^data-rv|^data-gs/.test(x.name)) : null;
    fn();
    if (attr) { const b = home.querySelector(`[${attr.name}="${CSS.escape(attr.value)}"]${key || ""}`); if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* gone */ } } }
  };

  /* ================= #/amendments ================= */
  /* one view control besides the range: "all" (every bill, watch lists first), "mine" (only your watch lists) or one list's id */
  /* tri: "hide" leaves out amendments classified Cosmetic (W79C), cosponsor-only changes included; one with no triage
     always shows. It sticks on this device and rides in the address (?tri=hide, W104B) so a shared link keeps it */
  /* session (#101): one session's amendments ("2026F"), or "all"; it comes from the address (?session=) on each visit */
  const AM_DEF = { range: null, list: "all", tri: "all", session: "all", tracked: false };
  const amView = () => {
    const v = { ...AM_DEF, ...(SG.store.get("amend_view", {}) || {}) };
    if (v.list === "all" && v.all === false) v.list = "mine";
    return { range: v.range, list: v.list, tri: v.tri === "hide" ? "hide" : "all", session: v.session || "all", tracked: v.tracked === true };
  };
  const amSess = (a) => String(a.key).split(":")[0];
  /* the sessions with an amendment on record, newest first (SG.sessions.order, the order every Session picker uses).
     W106F: the live session (2027 regular while it prefiles) is a session the reader can pick before its first
     amendment is filed; ?session=2027R holds the page to it at 0 instead of falling back to All sessions */
  const amSessions = (all) => SG.sessions.order([...all.map(amSess), SG.liveSession()]);
  /* W106A: a past session's amendments are all behind the 30-day window, so picking one opens its whole record (All);
     the live session and All sessions keep the window the reader chose */
  const amPickSession = (s) => {
    const code = s === "all" ? "all" : SG.sessions.code(s) || "all";
    SG.store.set("amend_view", { ...amView(), session: code, ...(SG.sessions.past(code) ? { range: "all" } : {}) });
    syncQuery("session", code);
  };
  /* W106J: with no ?session= the page holds the live session (2027 regular); All sessions rides in the address as
     ?session=all, so a reload keeps it */
  const amDefSession = () => SG.liveSession() || "all";
  /* a record day with its year when it is not this year's: "Tue, Apr 15, 2025" */
  const dayY = (c, d) => (d && String(d).slice(0, 4) !== SG.time.ymd(SG.clock.now()).slice(0, 4) ? SG.time.long(`${d}T12:00:00-05:00`) : c.day(d));
  /* the rail's Last filed: "Apr 23", or "Apr 23, 2025" for another year (no weekday: a fact, not a day to plan) */
  const fMd = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const fMdy = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const lastDay = (d) => {
    const t = Date.parse(`${String(d).slice(0, 10)}T12:00:00Z`);
    if (!Number.isFinite(t)) return String(d || "");
    return (String(d).slice(0, 4) !== SG.time.ymd(SG.clock.now()).slice(0, 4) ? fMdy : fMd).format(new Date(t));
  };
  /* the chosen session (and Hide cosmetic) ride in the address, so a reload or a shared link keeps them; other parts of
     the address stay */
  const syncQuery = (k, s) => {
    const m = location.hash.match(/^(#\/(?:bills\/)?amendments)(?:\?(.*))?$/);
    if (!m) return;
    const q = new URLSearchParams(m[2] || "");
    const dflt = k === "session" ? amDefSession() : "all";
    if (s && s !== dflt) q.set(k, s); else q.delete(k);
    const next = q.toString() ? `${m[1]}?${q}` : m[1];
    if (next === location.hash) return;
    try { history.replaceState(history.state, "", next); SG._current = next; } catch (e) { /* the address stays */ }
  };
  /* the page's menus on the shared W101A select */
  const amSel = (name, opts, val, attr) => `<label class="am-sel"><span class="bl-vh" data-ui>${esc(name)}</span>${ui.select(opts, val, { label: name, attrs: attr })}</label>`;
  const CAP = 150;
  /* new amendments on your watch lists (components/amend-alerts.js): the way into the alert list, with the unread count */
  const alertsBtn = () => {
    const AA = SG.lane.amendAlerts;
    if (!AA) return "";
    const u = AA.unread().length;
    return ui.button(u ? `Alerts, ${u} new` : "Alerts", { kind: u ? "secondary" : "quiet", size: "s", icon: "bell", href: "#/amendment-alerts", src: u ? AA.unreadSrc() : null });
  };
  /* one bill's amendments in a range sit together, newest bill first: one title and one list button per bill */
  const groups = (xs) => {
    const by = new Map();
    xs.forEach((a) => { if (!by.has(a.key)) by.set(a.key, []); by.get(a.key).push(a); });
    return [...by.values()];
  };
  /* W105B: My tracked bills only, one tap. Tracked comes from the Bills lane's state model (watch lists, the bills you
     track and the work on them), read once a paint */
  const trackedOf = () => {
    const BB = SG.lane && SG.lane.bills, memo = new Map();
    return (k) => { if (!memo.has(k)) memo.set(k, !!(BB && BB.isTracked && db(() => BB.isTracked(k), false))); return memo.get(k); };
  };
  const amCompute = (v) => {
    const c = C();
    const isT = trackedOf();
    const all = c.amendments();
    const one = v.list !== "all" && v.list !== "mine" ? c.list(v.list) : null;
    const view = one ? v.list : v.list === "mine" ? "mine" : "all";
    const listed = one ? all.filter((a) => one.keys.includes(a.key)) : view === "mine" ? all.filter((a) => c.tracked(a.key)) : all;
    const sessions = amSessions(all);
    const session = sessions.includes(v.session) ? v.session : "all";
    const sWord = session === "all" ? "" : c.sessionShort(session);
    const scoped = session === "all" ? listed : listed.filter((a) => amSess(a) === session);
    const levelOf = (a) => { const t = c.triageOf ? c.triageOf(a) : null; return t ? t.level : null; };
    const nCos = scoped.filter((a) => levelOf(a) === "cosmetic").length;
    const anyTri = nCos > 0 || scoped.some((a) => levelOf(a));
    const hideCos = v.tri === "hide";
    const base = hideCos ? scoped.filter((a) => levelOf(a) !== "cosmetic") : scoped;
    const counts = Object.fromEntries(c.RANGES.map((r) => [r.value, base.filter((a) => c.inRange(a.d, r.value)).length]));
    const range = v.range || (c.RANGES.find((r) => r.value !== "all" && counts[r.value]) || c.RANGES[3]).value;
    const inR0 = base.filter((a) => c.inRange(a.d, range));
    const mineN = inR0.filter((a) => isT(a.key)).length;
    const inR = v.tracked ? inR0.filter((a) => isT(a.key)) : inR0;
    const on = v.tracked ? inR : view === "all" ? inR.filter((a) => c.tracked(a.key)) : inR;
    const off = v.tracked ? [] : view === "all" ? inR.filter((a) => !c.tracked(a.key)) : [];
    const r = c.RANGES.find((x) => x.value === range);
    /* W104B: with Hide cosmetic on, the cosmetic amendments in this range are counted under the tools, one click from showing */
    const hidden = hideCos ? scoped.filter((a) => levelOf(a) === "cosmetic" && c.inRange(a.d, range)) : [];
    /* the range in words (P2-6): "today", "in the last 30 days", "in all" */
    const rWord = r.days === 0 ? "today" : r.days == null ? "in all" : `in the last ${r.label.toLowerCase()}`;
    const last = base[0];
    const sessLast = session !== "all" && last ? dayY(c, last.d) : last ? c.day(last.d) : "";
    /* a sample list's chips are Demo; one mark on the section head covers every row under it. The reader's own lists
       are their real data and carry no mark (W106F) */
    const sec = (title, list, o = {}) => list.length ? `<section class="cd-sec" aria-label="${esc(title)}" data-mark-scope><div class="cd-sec-h cd-sec-h--start"${tag(list.slice(0, 60).map((a) => a.src))}><h2 class="sg-sec"><span>${esc(title)}</span></h2><span class="bl-sec-n">${list.length.toLocaleString("en-US")}</span>${list.slice(0, CAP).some((a) => c.anyDemo(c.listsOf(a.key))) ? ui.flag("demo", { inline: true }) : ""}</div>` +
      `<div class="cd-ams cd-ams--grp">${groups(list.slice(0, CAP)).map((g) => {
        const tk = isT(g[0].key);
        const row = (a, i) => {
          const h = ui.collegeAmendRow(a, { session: true, flagged: o.flagged, noFlag: true, bell: false, except: one ? one.id : null, group: true, cont: i > 0 });
          return tk && i === 0 ? h.replace('<div class="cd-am-top">', '<div class="cd-am-top"><i class="tk" role="img" aria-label="Tracked" title="Tracked"></i>') : h;
        };
        return `<article class="cd-amg${g.length > 1 ? " cd-amg--n" : ""}" data-bill-key="${esc(g[0].key)}"${tk ? " data-tracked" : ""}>${g.map(row).join("")}</article>`;
      }).join("")}</div>` +
      (list.length > CAP ? `<p class="bl-count"${tag(list.slice(0, 60).map((a) => a.src))}>The newest ${CAP} of ${list.length.toLocaleString("en-US")} shown. Pick a shorter range, one session or one list.</p>` : "") + `</section>` : "";
    let body;
    /* W106J: a session with no amendment filed yet (2027 regular while it prefiles) says so once, compact, with the
       sessions that have amendments one click away */
    const sessAll = session === "all" ? all : all.filter((a) => amSess(a) === session);
    const others = SG.sessions.order(all.map(amSess)).filter((x) => x !== session).slice(0, 2);
    if (!sessAll.length && session !== "all") {
      body = `<div class="cd-none am-none-sess" data-am-none-session>${ui.empty({ compact: true, icon: "doc", title: `No amendments filed in the ${SG.sessions.label(session)} session yet`,
        actions: others.map((x) => ({ label: `View ${SG.sessions.label(x)}`, attrs: `data-am="session" data-val="${esc(x)}"` })) })}</div>`;
    } else if (!inR.length) {
      body = v.tracked && inR0.length ? `<div class="cd-none">${ui.empty({ compact: true, icon: "doc", title: `No amendments on your tracked bills ${rWord}`,
        actions: [{ label: "Show every bill", attrs: 'data-am="tracked" data-val="0"' }] })}</div>` : `<div class="cd-none">${ui.empty({ compact: true, icon: view === "mine" ? "bell" : "doc", title: r.days === 0 ? "No amendments filed today" : `No amendments ${rWord}`,
        body: [sWord, last ? `Last filed ${sessLast}` : "None on the record for this view"].filter(Boolean).join(" · "),
        actions: [range !== "all" ? { label: "Show all dates", icon: "list", attrs: 'data-am="range" data-val="all"' } : null,
          session !== "all" ? { label: "Show all sessions", attrs: 'data-am="session" data-val="all"' } : null].filter(Boolean) })}</div>`;
    } else {
      body = v.tracked ? sec("My tracked bills", on, { flagged: true })
        : sec(one ? one.name : "On your watch lists", on, { flagged: true }) + sec(on.length ? "Other amendments" : "All amendments", off, { flagged: false });
    }
    const hidHtml = hidden.length ? `<p class="am-tri-hid" data-am-tri-hid><span${tag(hidden.slice(0, 60).map((a) => a.src))}>${esc(`${hidden.length.toLocaleString("en-US")} cosmetic ${hidden.length === 1 ? "amendment" : "amendments"} hidden`)}</span>` +
      ui.button("Show them", { kind: "quiet", size: "s", attrs: 'data-am="tri" data-val="all" data-am-reveal' }) + `</p>` : "";
    const sessCounts = Object.fromEntries(sessions.map((s) => [s, listed.filter((a) => amSess(a) === s).length]));
    return { c, all, one, view, listed, sessions, session, sWord, scoped, levelOf, nCos, anyTri, hideCos, counts, range, mineN, sessAll, sessCounts, bodyHtml: hidHtml + body };
  };
  const amPage = (v) => {
    const m = amCompute(v);
    const { c, all, one, view, listed, sessions, session, sWord, scoped, levelOf, nCos, anyTri, hideCos, counts, range, mineN, sessAll, sessCounts, bodyHtml } = m;
    const lists = c.alphaLists ? c.alphaLists() : c.lists();
    /* W106J: one scope control, All or Watch lists only; a list picked from a link (?list=) shows as a chip that clears */
    const scopeSeg = ui.seg([{ value: "all", label: "All" }, { value: "mine", label: "Watch lists only" }], one ? "" : view, { name: "am-scope", segId: "am-scope", aria: "Which bills", attrs: 'data-am="list"' }) +
      (one ? ui.button(one.name, { kind: "secondary", size: "s", icon: "x", cls: "am-list-chip", attrs: `data-am="list" data-val="all" aria-label="${esc(`Clear the list filter ${one.name}`)}"` }) : "");
    /* B (redesign 2026-11-16, SG-12): Amendments is its own page; the alerts on your watch lists come first, one group
       per list, then every amendment; the rail holds the record */
    /* W106J: one feed. The alerts' own block (Your watch lists, Email preview) left this page: new amendments count in the
       kicker, and Mark all read stays in the head while any are new */
    const AP = SG.amendAlertsPage && SG.amendAlertsPage.ok() ? SG.amendAlertsPage.parts() : null;
    /* W106A: the record's facts and the kicker count the session in view, so the numbers on the page agree */
    const inSess = session === "all" ? all : all.filter((a) => amSess(a) === session);
    const adopted = inSess.filter((a) => /adopt/i.test(a.status || a.outcome || "")).length;
    const latest = inSess[0];
    const rec = `<dl class="am-facts"><div><dt data-ui>Filed</dt><dd${tag(inSess.slice(0, 60).map((a) => a.src))}>${inSess.length.toLocaleString("en-US")}</dd></div>` +
      (adopted ? `<div><dt data-ui>Adopted</dt><dd${tag(inSess.slice(0, 60).map((a) => a.src))}>${adopted.toLocaleString("en-US")}</dd></div>` : "") +
      (lists.length ? `<div><dt data-ui>On your lists</dt><dd${tag(lists.map((l) => l.src))}>${inSess.filter((a) => c.tracked(a.key)).length.toLocaleString("en-US")}</dd></div>` : "") +
      (latest ? `<div><dt data-ui>Last filed</dt><dd${tag(latest.src)}>${esc(lastDay(latest.d))}</dd></div>` : "") + `</dl>`;
    /* W106F: who gets alerts is set in a list's Alerts and in Settings, not on this page; the routing stays as it is */
    return ui.page({
      title: "Amendments", titleAttrs: "data-nav-title", wide: true, cls: "bl bl-b cd cd-amp am-b", attrs: "data-mark-scope",
      kicker: `<span class="pg-kick-n"${tag(inSess.slice(0, 60).map((a) => a.src))}>${esc(`${inSess.length.toLocaleString("en-US")} filed`)}</span>` +
        (sWord ? `<span class="pg-kick-i" data-ui>${esc(sWord)}</span>` : "") +
        (AP && AP.newN ? `<span class="pg-kick-i" data-src="setting:college">${esc(`${AP.newN} new`)}</span>` : ""),
      actions: AP && AP.newN ? ui.button("Mark all read", { kind: "secondary", size: "s", icon: "check", cls: "aa-seen-all", attrs: 'data-aa-p="read"' }) : "",
      body: `<div class="bl-grid am-grid">` +
        `<aside class="bl-rail" id="am-rail" aria-label="Where they stand">${ui.panel({ title: "Where they stand", cls: "am-stand", body: rec })}</aside>` +
        `<section class="am-all" id="am-all" aria-label="Amendments">` +
        `<div class="bl-tools am-tools">` +
        (!sessAll.length && session !== "all" ? "" : ui.seg(c.RANGES.map((x) => ({ value: x.value, label: `${x.label} ${counts[x.value].toLocaleString("en-US")}`, aria: `${x.label} ${counts[x.value].toLocaleString("en-US")} amendments` })), range, { name: "range", segId: "am-range", aria: "When", attrs: 'data-am="range"' })) +
        `<div class="bl-filts">` + scopeSeg +
        (v.tracked ? ui.scanToggle(true, mineN, 'data-am="tracked" data-val="0"') : "") +
        (sessions.length || SG.liveSession() ? `<label class="am-sel am-sel--session"><span class="bl-vh" data-ui>Session</span>${ui.sessionSelect(sessCounts, session, { all: listed.length, alwaysIncludeLive: true, attrs: 'data-am-s="session"' })}</label>` : "") +
        (anyTri || hideCos ? ui.button(nCos ? `Hide cosmetic ${nCos.toLocaleString("en-US")}` : "Hide cosmetic", { kind: hideCos ? "secondary" : "quiet", size: "s", icon: hideCos ? "check" : null, cls: "am-tri-filt",
          src: nCos ? scoped.filter((a) => levelOf(a) === "cosmetic").slice(0, 60).map((a) => a.src) : null, attrs: `data-am="tri" data-val="hide" aria-pressed="${hideCos}"` }) : "") +
        `</div></div>` +
        `<div class="am-body" data-am-body>${bodyHtml}</div></section></div>`,
    });
  };
  SG.surface("amendments", {
    routes: ["/bills/amendments", "/amendments"],
    render(route, root) {
      if (!C() || !C().ready()) return missing(root, "Amendments", "amendments");
      /* one amendment opened from a list row or an alert: Back returns to that page */
      if (SG.shell && SG.shell.back) SG.shell.back("#/bills", route.query && route.query.focus ? { history: true } : undefined);
      if (SG.amendAlertsPage && SG.amendAlertsPage.ok()) SG.amendAlertsPage.view(route.query || {});
      if (route.query && route.query.range) SG.store.set("amend_view", { ...amView(), range: route.query.range });
      if (route.query && route.query.list) SG.store.set("amend_view", { ...amView(), list: route.query.list });
      /* the session is the address's: All sessions unless ?session= names one, so an alert's link always finds its row */
      /* W106A: ?session= takes any spelling ("2025R", "2025r", "2025 regular"); a past session opens on its whole record
         unless the link names a range */
      const rawS = route.query && route.query.session ? String(route.query.session) : "";
      /* an alert's link (?focus=<amendment id>) opens that amendment's own session, and the old alert addresses
         (#/amendment-alerts: ?alist, ?show, ?preview) open All sessions, so a link always finds its row */
      const rq0 = route.query || {};
      const fromFocus = rq0.focus ? SG.sessions.code(String(rq0.focus).replace(/^amend:/, "").split(":")[0]) : "";
      const sQ = !rawS ? (fromFocus || (rq0.alist || rq0.show || rq0.preview ? "all" : amDefSession())) : /^all$/i.test(rawS) ? "all" : SG.sessions.code(rawS) || "all";
      SG.store.set("amend_view", { ...amView(), session: sQ, ...(SG.sessions.past(sQ) && !(route.query && route.query.range) ? { range: "all" } : {}) });
      if ((rawS && rawS !== sQ) || (!rawS && sQ !== amDefSession())) syncQuery("session", sQ);
      /* Hide cosmetic (W104B): ?tri=hide or ?tri=all from a link wins and sticks; otherwise the kept choice goes into the address */
      const triQ = route.query && route.query.tri;
      if (triQ === "hide" || triQ === "all") SG.store.set("amend_view", { ...amView(), tri: triQ });
      else syncQuery("tri", amView().tri);
      /* My tracked bills only (W105B): ?tracked=1 or ?tracked=0 from a link wins and sticks */
      const trQ = route.query && route.query.tracked;
      if (trQ === "1" || trQ === "0") SG.store.set("amend_view", { ...amView(), tracked: trQ === "1" });
      else syncQuery("tracked", amView().tracked ? "1" : "all");
      const paint = () => keepFocus(root, () => { root.innerHTML = amPage(amView()); ui.wire && ui.wire(root); });
      paint();
      /* ?focus=<amendment id>: an alert opened this amendment; bring its row into view and mark it */
      const focus = route.query && route.query.focus;
      const focusFrame = focus && requestAnimationFrame(() => {
        const row = root.querySelector(`[data-amid="${CSS.escape(focus)}"]`);
        if (!row) return;
        row.classList.add("aa-focus");
        const calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        row.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
        /* &read=1 (a Read button opened in a new tab): its reader opens over the row, and closing it leaves the row */
        if (route.query.read && C().readAmend) C().readAmend(focus, row.querySelector('[data-cd="am-read"]'), { replace: true });
      });
      const offA = SG.amendAlertsPage && SG.amendAlertsPage.ok() ? SG.amendAlertsPage.wire(root, paint) : () => {};
      const previewTimer = route.query && route.query.preview && SG.amendAlertsPage
        ? setTimeout(() => SG.amendAlertsPage.preview(root.querySelector('[data-aa-p="preview"]')), 0) : null;
      const onClick = (e) => {
        const j = e.target && e.target.closest ? e.target.closest("[data-am-jump]") : null;
        if (j && root.contains(j)) {
          e.preventDefault();
          root.querySelectorAll(".bl-jump a").forEach((x) => (x === j ? x.setAttribute("aria-current", "true") : x.removeAttribute("aria-current")));
          const x = root.querySelector(`#am-${j.getAttribute("data-am-jump")}`);
          if (x) {
            const heading = x.querySelector("h2") || x;
            heading.tabIndex = -1;
            heading.focus({ preventScroll: true });
            x.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
          }
          return;
        }
        const b = e.target && e.target.closest ? e.target.closest("[data-am]") : null;
        if (!b || !root.contains(b)) return;
        e.preventDefault();
        const f = b.getAttribute("data-am");
        /* Hide cosmetic is a toggle: its value stays put so focus returns to it after the repaint */
        const val = f === "tri" ? (amView().tri === "hide" ? "all" : "hide") : f === "tracked" ? (b.getAttribute("data-val") === "0" ? false : !amView().tracked) : b.getAttribute("data-val");
        if (f === "session") amPickSession(val);
        else SG.store.set("amend_view", { ...amView(), [f]: val });
        if (f === "tri") syncQuery(f, val);
        if (f === "tracked") syncQuery("tracked", val ? "1" : "all");
        const bodyEl = root.querySelector("[data-am-body]");
        const inPlace = bodyEl && (f === "range" || (f === "list" && !root.querySelector(".am-list-chip")));
        if (inPlace) {
          const m = amCompute(amView());
          root.querySelectorAll('[data-am="range"]').forEach((el) => {
            const rv = el.getAttribute("data-val");
            const on = String(rv === m.range);
            if (el.getAttribute("aria-pressed") !== on) el.setAttribute("aria-pressed", on);
            const rObj = m.c.RANGES.find((x) => x.value === rv);
            if (rObj) {
              const lbl = `${rObj.label} ${m.counts[rv].toLocaleString("en-US")}`;
              const ar = `${rObj.label} ${m.counts[rv].toLocaleString("en-US")} amendments`;
              if (el.textContent !== lbl) el.textContent = lbl;
              if (el.getAttribute("aria-label") !== ar) el.setAttribute("aria-label", ar);
            }
          });
          root.querySelectorAll('[data-am="list"]').forEach((el) => {
            const on = String(el.getAttribute("data-val") === m.view);
            if (el.getAttribute("aria-pressed") !== on) el.setAttribute("aria-pressed", on);
          });
          if (f === "list") {
            const sessWrap = root.querySelector(".am-sel--session");
            if (sessWrap) sessWrap.innerHTML = `<span class="bl-vh" data-ui>Session</span>${ui.sessionSelect(m.sessCounts, m.session, { all: m.listed.length, alwaysIncludeLive: true, attrs: 'data-am-s="session"' })}`;
          }
          bodyEl.innerHTML = m.bodyHtml;
          ui.wire && ui.wire(bodyEl);
          ui.syncSegs && ui.syncSegs(root, { force: true });
          if (SG.amendAlertsPage && SG.amendAlertsPage.after) SG.amendAlertsPage.after(root);
        } else {
          paint();
        }
        /* Show them leaves with the line it sat on: focus lands on the toggle it turned off */
        if (b.hasAttribute("data-am-reveal")) root.querySelector(".am-tri-filt")?.focus({ preventScroll: true });
      };
      const onChange = (e) => {
        const s = e.target && e.target.getAttribute && e.target.getAttribute("data-am-s");
        if (!s) return;
        if (s === "session") amPickSession(e.target.value);
        else SG.store.set("amend_view", { ...amView(), [s]: e.target.value });
        paint();
      };
      root.addEventListener("click", onClick);
      root.addEventListener("change", onChange);
      const off = live(paint);
      return { title: "Amendments", tab: "amendments", cleanup() {
        cancelAnimationFrame(focusFrame);
        clearTimeout(previewTimer);
        root.removeEventListener("click", onClick); root.removeEventListener("change", onChange); off(); offA();
      } };
    },
  });

  /* ================= #/progress ================= */
  let pgSort = { col: "id", dir: 1 };
  let pgAll = false; /* the matrices show their first PG_KEEP rows on screen until Show all; print always has every row */
  const PG_KEEP = 12;
  /* hide the rows past the first PG_KEEP across the page's matrices (in the order they read), and a section left with no
     rows; a class, not [hidden], so @media print still lays out every bill */
  const pgCut = (root) => {
    const pg = root.querySelector(".cd-pg");
    if (!pg) return;
    let seen = 0;
    pg.querySelectorAll(".cdl-sec").forEach((s) => {
      const rows = s.querySelectorAll(".cd-mx tbody tr");
      if (!rows.length) return;
      let shown = 0;
      rows.forEach((tr) => { const cut = !pgAll && seen >= PG_KEEP; tr.classList.toggle("cdl-pg-x", cut); if (!cut) shown++; seen++; });
      s.classList.toggle("cdl-pg-xs", !shown);
    });
    const b = pg.querySelector("[data-pg=all]");
    if (!b) return;
    b.hidden = seen <= PG_KEEP;
    b.setAttribute("aria-expanded", String(pgAll));
    b.textContent = pgAll ? "Show fewer" : `Show all ${seen.toLocaleString("en-US")} bills`;
  };
  const pgPage = (list) => {
    const c = C();
    const l = list !== "all" ? c.list(list) : null;
    const allKeys = [...new Set(c.lists().flatMap((x) => x.keys))];
    const keys = l ? l.keys : allKeys;
    const name = l ? l.name : "All watch lists";
    const demo = l ? !l.mine : c.anyDemo();
    const ksrc = keys.slice(0, 60).map(c.ref);
    const o = outcome(c, keys);
    /* W106F: a bill of a session still sitting (or prefiling) is In progress; Did not become law is only a bill that
       died, was withdrawn, or whose session has ended (endOf) */
    const notLaw = [...o.committee, ...o.sine, ...o.wd];
    /* the list filter: a select in the head (each list with its count), so the jump bar is the one tab row (P1-17) */
    const pick = `<span class="cdl-pick bl-noprint">${sel("Watch list", [{ value: "all", label: `All watch lists (${allKeys.length})` }, ...(c.alphaLists ? c.alphaLists() : c.lists()).map((x) => ({ value: x.id, label: `${x.name} (${x.keys.length})` }))], list, 'data-pg-s="list"')}</span>`;
    /* how far they got: the bills that reached each stage */
    const far = keys.length ? (() => {
      const cnt = c.COLS.map(() => 0);
      keys.forEach((k) => { const st = c.stages(k); let li = -1; c.COLS.forEach((x, i) => { if (st[x.key]) li = i; }); for (let i = 0; i <= li; i++) cnt[i]++; });
      return `<div class="cdl-funnel">${c.COLS.map((x, i) => `<div class="${x.key === "act" ? "cdl-f-law" : ""}"><b${tag(ksrc, "derived:college-stages")}>${cnt[i]}</b><span data-ui>${esc(x.key === "act" ? "Became law" : x.label)}</span>` +
        `<span class="cdl-f-bar" aria-hidden="true"><i style="width:${Math.round((cnt[i] / keys.length) * 100)}%"></i></span></div>`).join("")}</div>`;
    })() : "";
    const mx = (ks) => ui.collegeMatrix(ks, { sort: pgSort, list: l ? l.id : null });
    const rowsN = o.open.length + notLaw.length + o.act.length;
    const more = rowsN > PG_KEEP ? `<button type="button" class="cdl-showall cdl-showall--mx cdl-pg-more bl-noprint" data-pg="all" aria-expanded="${pgAll}" data-ui>${pgAll ? "Show fewer" : `Show all ${rowsN.toLocaleString("en-US")} bills`}</button>` : "";
    const body = !keys.length ? ui.empty({ icon: "list", title: "No bills on this list yet", body: "Add bills from Amendments or a bill page." }) :
      (far ? `<section class="cdl-sec cdl-sec--far" id="cdl-far" aria-label="Stages reached">${far}</section>` : "") +
      (o.open.length ? sec("cdl-open", "In progress", `<span${tag(ksrc)}>${n(o.open.length, "bill")}</span>`, mx(o.open)) : "") +
      (notLaw.length ? sec("cdl-stop", "Did not become law", `<span${tag(ksrc)}>${n(notLaw.length, "bill")}</span>`, mx(notLaw)) : "") +
      (o.act.length ? sec("cdl-law", "Became law", `<span${tag(ksrc)}>${n(o.act.length, "bill")}</span>`, mx(o.act)) : "") + more;
    const jsrc = tag(ksrc);
    const jumps = keys.length ? [o.open.length && { id: "cdl-open", label: "In progress", n: o.open.length, src: jsrc }, notLaw.length && { id: "cdl-stop", label: "Did not become law", n: notLaw.length, src: jsrc },
      o.act.length && { id: "cdl-law", label: "Became law", n: o.act.length, src: jsrc }].filter(Boolean) : [];
    /* the same strip switches watch list in one press; the select in the head keeps every list for a long roster */
    const allLs = c.alphaLists ? c.alphaLists() : c.lists();
    const lsJump = allLs.length > 1 ? `<span class="cdl-jump-sep" aria-hidden="true"></span>` +
      [{ id: "all", name: "All", src: null, n: allKeys.length }, ...allLs.map((x) => ({ id: x.id, name: x.name, src: x.src, n: x.keys.length }))].map((x) =>
        `<button type="button" class="cdl-jump-i cdl-jump-l" data-pg-l="${esc(x.id)}" aria-pressed="${x.id === list}"${x.src ? tag(x.src) : " data-ui"}>${esc(x.name)}<span class="cdl-jump-n"${x.src ? tag(x.src) : " data-ui"}>${x.n}</span></button>`).join("") : "";
    return ui.page({
      title: "Progress", titleAttrs: "data-nav-title", flag: demo ? "demo" : null, wide: true, cls: "bl cd cd-b cd-pg cdl", attrs: "data-mark-scope",
      kicker: `<span class="pg-kick-n"${tag(l && l.src)}>${esc(name)}</span><span class="pg-kick-i"${tag(ksrc)}>${n(keys.length, "bill")}</span>` +
        (keys.length ? `<span class="pg-kick-i"${tag(ksrc)}>${o.act.length} became law</span>` : ""),
      actions: pick + (can("reports") ? ui.button("Report", { kind: "fill", size: "s", icon: "report", href: `#/reports/new?kind=list&scope=${encodeURIComponent(l ? l.id : "all")}` }) : "") +
        ui.button("Print", { kind: "secondary", size: "s", icon: "doc", attrs: 'data-pg="print"' }),
      body: (jumps.length > 1 || lsJump ? jumpBar(jumps, lsJump) : "") + body,
    });
  };
  SG.surface("progress", {
    routes: ["/progress"],
    render(route, root) {
      if (!C() || !C().ready()) return missing(root, "Progress");
      if (SG.shell && SG.shell.back) SG.shell.back("#/lists");
      let list = (route.query && route.query.list) || SG.store.get("progress_list", "all") || "all";
      if (list !== "all" && !C().list(list)) list = "all";
      let unjump = () => {};
      const paint = () => { keepFocus(root, () => { root.innerHTML = pgPage(list); pgCut(root); ui.wire && ui.wire(root); }); unjump(); unjump = wireJump(root); };
      paint();
      const onClick = (e) => {
        /* a jump to a section the cut hid opens every row first */
        const j = e.target && e.target.closest ? e.target.closest("[data-cdl-to]") : null;
        if (j && !pgAll && root.querySelector(`#${CSS.escape(j.getAttribute("data-cdl-to"))}.cdl-pg-xs`)) { pgAll = true; pgCut(root); }
        if (onRows(root, e)) return;
        const t = e.target && e.target.closest ? e.target.closest('[data-cd="sort"], [data-pg], [data-pg-l]') : null;
        if (!t || !root.contains(t)) return;
        e.preventDefault();
        if (t.getAttribute("data-pg") === "print") { try { window.print(); } catch (x) { /* none */ } return; }
        if (t.getAttribute("data-pg") === "all") {
          pgAll = !pgAll;
          pgCut(root);
          /* Show fewer puts the reader back on the button, not past the end of a shorter page */
          if (!pgAll) t.scrollIntoView({ block: "nearest" });
          return;
        }
        if (t.hasAttribute("data-pg-l")) { list = t.getAttribute("data-pg-l"); pgAll = false; SG.store.set("progress_list", list); paint(); return; }
        const col = t.getAttribute("data-col");
        pgSort = pgSort.col === col ? { col, dir: -pgSort.dir } : { col, dir: 1 };
        paint();
      };
      const onChange = (e) => {
        if (!e.target || e.target.getAttribute("data-pg-s") !== "list") return;
        list = e.target.value;
        pgAll = false;
        SG.store.set("progress_list", list);
        paint();
      };
      root.addEventListener("click", onClick);
      root.addEventListener("change", onChange);
      const off = live(paint);
      return { title: "Progress", tab: "lists", cleanup() { root.removeEventListener("click", onClick); root.removeEventListener("change", onChange); off(); unjump(); } };
    },
  });

  /* ================= #/lists and #/list/<id> ================= */
  /* the newest amendments on any list, so the page opens on what changed, not only on the lists */
  const latest = (c) => {
    const on = c.amendments().filter((a) => c.listsOf(a.key).length);
    const in30 = on.filter((a) => c.inRange(a.d, "30"));
    const show = (in30.length ? in30 : on).slice(0, 4);
    if (!show.length) return "";
    return ui.section({ title: in30.length ? "Amendments on your lists, 30 days" : "Latest amendments on your lists", cls: "cd-sec",
      link: { label: `All ${(in30.length || on.length).toLocaleString("en-US")}`, href: `#/bills/amendments?range=${in30.length ? "30" : "all"}`, src: show.map((a) => a.src) },
      body: `<div class="cd-ams">${show.map((a) => ui.collegeAmendRow(a, { session: true, flagged: true, noFlag: true, bell: false })).join("")}</div>` });
  };
  /* lists deleted in the last 30 days, kept on this device: each comes back whole */
  const removedSec = (c) => {
    const rs = c.removedLists ? c.removedLists() : [];
    if (!rs.length || !c.canMakeList()) return "";
    return ui.section({ title: "Recently deleted", cls: "cd-sec cd-gone",
      body: `<div class="cd-gone-l sg-list">${rs.map((r) => `<div class="cd-gone-i"><span class="cd-gone-t"><span class="cd-gone-n" data-src="setting:college">${esc(r.name)}</span>` +
        `<span class="cd-gone-m" data-src="setting:college">${n(r.bills, "bill")}</span></span>` +
        ui.button("Restore", { kind: "quiet", size: "s", icon: "again", attrs: `data-cd="list-restore" data-list="${esc(r.id)}" aria-label="Restore ${esc(r.name)}"` }) + `</div>`).join("")}</div>` });
  };
  /* whether a session has ended (data/sessions.json: adjourned, or its adjourned day has passed). A session the file
     does not name has ended when it is from a year before the live session's */
  const sessEnded = (code) => {
    if (!code) return false;
    const xs = (window.__SESSIONS__ && window.__SESSIONS__.sessions) || [];
    const s = xs.find((x) => x && x.code === code);
    if (s) return s.status === "adjourned" || (!!s.adjourned && s.adjourned <= SG.time.ymd(SG.clock.now()));
    const y = Number(String(code).slice(0, 4)), live = Number(String(SG.liveSession() || SG.time.ymd(SG.clock.now())).slice(0, 4));
    return Number.isFinite(y) && y < live;
  };
  /* how a bill ended: "act", "committee" (died in committee), "sine" (died at sine die), "wd" (withdrawn) or "open".
     W106F: a bill with no end in the record is open while its session sits or prefiles; once the session has ended
     it died with it (sine) */
  const endOf = (c, k) => {
    const st = c.stages(k);
    if (st.act) return "act";
    if (!st.end) { const b = c.bill(k); return b && sessEnded(b.session) ? "sine" : "open"; }
    const t = String(st.end.text || "").toLowerCase();
    return t.startsWith("withdrawn") ? "wd" : t.includes("committee") ? "committee" : "sine";
  };
  const outcome = (c, keys) => {
    const o = { act: [], committee: [], sine: [], wd: [], open: [] };
    keys.forEach((k) => o[endOf(c, k)].push(k));
    return o;
  };
  /* the jump bar: buttons, since the hash is the route; a section scrolls into view and the bar marks it */
  const jumpBar = (items, tail = "") => `<nav class="cdl-jump" aria-label="On this page" data-cdl-jump>${items.map((x, i) => `<button type="button" class="cdl-jump-i" data-cdl-to="${esc(x.id)}"${i ? "" : ' aria-current="true"'} data-ui>${esc(x.label)}` +
    (x.n != null ? `<span class="cdl-jump-n"${x.src || " data-ui"}>${Number(x.n).toLocaleString("en-US")}</span>` : "") + `</button>`).join("")}${tail}</nav>`;
  const wireJump = (root) => {
    const bar = root.querySelector("[data-cdl-jump]");
    if (bar) root.style.setProperty("--cdl-jump-h", `${bar.offsetHeight}px`);
    if (!bar || typeof IntersectionObserver === "undefined") return () => {};
    const mark = (id) => bar.querySelectorAll("[data-cdl-to]").forEach((b) => { if (b.getAttribute("data-cdl-to") === id) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); });
    const io = new IntersectionObserver((es) => { const e = es.filter((x) => x.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]; if (e) mark(e.target.id); }, { rootMargin: "-20% 0px -70% 0px" });
    bar.querySelectorAll("[data-cdl-to]").forEach((b) => { const s = root.querySelector(`#${CSS.escape(b.getAttribute("data-cdl-to"))}`); if (s) io.observe(s); });
    return () => io.disconnect();
  };
  const jumpTo = (root, t) => {
    const s = root.querySelector(`#${CSS.escape(t.getAttribute("data-cdl-to"))}`);
    if (!s) return;
    const calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    s.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
  };
  /* an outcome bar: law, died, withdrawn, open, each a share of the list */
  const obar = (o, all) => {
    const died = o.committee.length + o.sine.length, not = all - o.act.length;
    const seg = (cls, x) => (x ? `<i class="cdl-ob-${cls}" style="flex:${x}"></i>` : "");
    return `<span class="cdl-ob-w"><span class="cdl-ob" aria-label="${o.act.length} became law, ${died} died, ${o.wd.length} withdrawn, ${o.open.length} open">${seg("a", o.act.length)}${seg("d", died)}${seg("w", o.wd.length)}${seg("o", o.open.length)}</span>` +
      `<span class="cdl-ob-t"><b>${o.act.length}</b> law${not ? ` · ${not} other` : ""}</span></span>`;
  };
  /* a bill that ended or still waits, as a row that opens in place: sponsor, how far it got, how it ended, as filed */
  const backRow = (c, k, lname) => {
    const b = c.bill(k), r = c.railOf(k), st = r.st;
    let far = null; c.COLS.forEach((x) => { if (st[x.key] && x.key !== "act") far = { w: x.label, d: st[x.key].d }; });
    const sp = c.sponsor ? db(() => c.sponsor(k), "") : "";
    /* SG-71: sponsors and co-sponsors as portraits (C.sponsorChips); a committee as sponsor keeps its words */
    const chips = c.sponsorChips ? db(() => c.sponsorChips(k, { max: 3 }), "") : "";
    const spAll = chips && SG.people ? db(() => SG.people.sponsorsOf(c.key(k)), null) : null;
    const spN = spAll ? spAll.lead.length + spAll.co.length : 1;
    const end = st.end ? st.end : null;
    const id = esc(b ? b.id : k);
    return `<div class="cdl-row" data-mark-scope><button type="button" class="cdl-rb cdl-rb--bill" data-cdl-x aria-expanded="false"${tag(b && b.src)}>` +
      `<span class="cdl-rb-n">${id}</span><span class="cdl-rb-what"${tag(b && b.src)}>${esc(c.title(k))}</span>` +
      `<span class="cdl-rb-c"${tag(b && b.src)}>${esc(lname || "")}</span><span class="cdl-rb-d"${tag(r.src)}>${end ? esc(c.yr(end.d)) : r.cap ? esc(r.cap.text) : ""}</span>${ui.icon("chev", "cdl-rb-chev")}</button>` +
      `<div class="cdl-diff"><dl class="cdl-facts">` +
      (chips ? `<dt data-ui>${spN > 1 ? "Sponsors" : "Sponsor"}</dt><dd class="cdl-sp">${chips}</dd>` : sp && sp.text ? `<dt data-ui>Sponsor</dt><dd${tag(sp.src || (b && b.src))}>${esc(sp.text)}</dd>` : "") +
      (far ? `<dt data-ui>Got to</dt><dd${tag(r.src)}>${esc(far.w)}, ${esc(c.yr(far.d))}</dd>` : "") +
      (r.cap ? `<dt data-ui>${end ? "Ended" : "Now"}</dt><dd${tag(r.src)}>${esc(r.cap.text)}</dd>` : "") +
      (b && b.title ? `<dt data-ui>As filed</dt><dd class="cdl-filed"${tag(b.src)}>${esc(b.title)}</dd>` : "") +
      `</dl><div class="cdl-row-acts">${ui.button("Open bill", { kind: "secondary", size: "s", href: c.readRoute(k) })}` +
      ui.button("Add to a list", { kind: "quiet", size: "s", icon: "plus", attrs: `data-cd="add-list" data-key="${esc(k)}" aria-haspopup="dialog"` }) + `</div></div></div>`;
  };
  /* the clicks the redesigned pages share: the jump bar, a row that opens in place, and Show all */
  const onRows = (root, e) => {
    const t = e.target && e.target.closest ? e.target.closest("[data-cdl-to], [data-cdl-x], [data-cdl-all]") : null;
    if (!t || !root.contains(t)) return false;
    e.preventDefault();
    if (t.hasAttribute("data-cdl-to")) { jumpTo(root, t); return true; }
    if (t.hasAttribute("data-cdl-x")) { const open = t.getAttribute("aria-expanded") !== "true"; t.setAttribute("aria-expanded", String(open)); t.closest(".cdl-row").classList.toggle("is-open", open); return true; }
    const more = t.previousElementSibling;
    if (more && more.classList.contains("cdl-more-rows")) { more.hidden = false; t.remove(); }
    return true;
  };
  /* a group that shows a few rows and "Show all N" */
  const cut = (rows, keep, label) => rows.length <= keep ? rows.join("") :
    rows.slice(0, keep).join("") + `<div class="cdl-more-rows" hidden>${rows.slice(keep).join("")}</div>` +
    `<button type="button" class="cdl-showall" data-cdl-all data-ui>${esc(label || `Show all ${rows.length}`)}</button>`;
  let listsFilter = "";
  const applyListsFilter = (root) => {
    const rows = root.querySelectorAll(".cdl-row--list");
    if (!rows.length) return;
    const words = listsFilter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    rows.forEach((row) => {
      const hay = `${row.getAttribute("data-cdl-name") || ""} ${row.getAttribute("data-cdl-rule") || ""}`;
      const ok = !words.length || words.every((w) => hay.includes(w));
      row.hidden = !ok;
      if (ok) shown++;
    });
    const empty = root.querySelector("[data-cdl-empty]");
    if (empty) empty.hidden = shown > 0;
  };
  const ALERT_WORD = { all: "All", stages: "Major", off: "Off" };
  let importing = false;

  /* a pasted sheet: each bill number on a line, then its stance and notes in whatever columns follow (tab, pipe,
     " - " or comma separated). A header row names the columns; one it cannot map rides into the notes with its name. */
  const STANCE = { support: "Support", supports: "Support", supporting: "Support", for: "Support", yes: "Support",
    oppose: "Oppose", opposes: "Oppose", opposed: "Oppose", against: "Oppose", no: "Oppose",
    neutral: "Neutral", monitor: "Monitor", monitoring: "Monitor", watch: "Monitor", watching: "Monitor", track: "Monitor", tracking: "Monitor",
    amend: "Amend", amendment: "Amend", refer: "Refer", concern: "Concerns", concerns: "Concerns" };
  const stanceOf = (s) => STANCE[String(s || "").trim().toLowerCase().replace(/[.!]+$/, "")] || null;
  const splitCols = (s) => {
    const t = s.replace(/^\s+|\s+$/g, "");
    if (!t) return [];
    if (t.includes("\t")) return t.split("\t").map((x) => x.trim());
    if (t.includes("|")) return t.split("|").map((x) => x.trim());
    if (/\s[-\u2013\u2014]\s/.test(t)) return t.split(/\s[-\u2013\u2014]\s/).map((x) => x.trim());
    const out = []; let cur = "", q = false;
    for (const ch of t) {
      if (ch === '"') q = !q;
      else if (ch === "," && !q) { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const headerOf = (line) => {
    const cols = splitCols(line).map((x) => x.replace(/^"|"$/g, "").trim().toLowerCase());
    if (cols.length < 2 || !/^(bill|bills|bill ?(no|number|#)|measure|number|id)\.?$/.test(cols[0])) return null;
    return cols.slice(1).map((x) => /^(stance|position|action|call|recommendation|rec)$/.test(x) ? "stance"
      : /^(notes?|comments?|why|description|summary|details?)$/.test(x) ? "note" : x);
  };
  function parseImport(raw, sessions) {
    const matched = new Map(), missing = new Set(), extra = new Set();
    let odd = 0, header = null;
    const pattern = /\b(?:(\d{4}(?:R|F|S\d*)):\s*)?(HB|SB|HR|SR|HCR|SCR|HJR|SJR)[ -]*(\d+)\b/gi;
    for (const line of raw.split(/[\r\n]+/)) {
      const ids = Array.from(line.matchAll(pattern));
      if (!ids.length) { header = headerOf(line) || header; continue; }
      ids.forEach((m, i) => {
        const id = m[2].toUpperCase() + m[3];
        const codes = m[1] ? [m[1].toUpperCase()] : sessions;
        let bill;
        for (const code of codes) {
          bill = C().bill(code + ":" + id);
          if (bill) break;
        }
        if (!bill) { missing.add(m[1] ? codes[0] + ":" + id : id); return; }
        if (matched.has(bill.key)) return;
        const tail = line.slice(m.index + m[0].length, ids[i + 1]?.index);
        const cols = /^["\s]*[-:,|\t\u2013\u2014]/.test(tail) ? splitCols(tail.replace(/^[\s"]*[-:,|\u2013\u2014]?/, "")).map((x) => x.replace(/^["\s]+|["\s]+$/g, "")) : [];
        let action = null, stance = null;
        const notes = [];
        cols.forEach((v, j) => {
          if (!v) return;
          const role = header ? header[j] : null;
          const st = stanceOf(v);
          if (!stance && st && (role === "stance" || !role)) { stance = st; return; }
          if (role === "stance") { odd++; notes.push(v); return; }
          if (role && role !== "note") { extra.add(role); notes.push(`${role.charAt(0).toUpperCase()}${role.slice(1)}: ${v}`); return; }
          notes.push(v);
        });
        if (stance) action = stance === "Concerns" ? "Monitor" : stance;
        const note = [stance === "Concerns" ? "Concerns" : "", notes.join("; ")].filter(Boolean).join(": ").slice(0, 2000);
        matched.set(bill.key, { bill, stance, action, note });
      });
    }
    return { rows: [...matched.values()], missing: missing.size, extra: [...extra], odd };
  }

  ui.openBillImport = from => {
    const bills = SG.lane.bills;
    const active = SG.liveSession() || bills.CORE_SESSION;
    const sessions = [...new Set([...bills.sessions(), ...(window.__COLLEGE__?.sessions || [])].map(s => s.code))]
      .sort((a, b) => Number(b === active) - Number(a === active) || b.localeCompare(a, "en", { numeric: true }));
    const layer = ui.sheet(
      `<form class="cd-sheet cd-import" data-ui><label class="cd-fl" data-ui><span class="cd-h3" data-ui>List name</span><input class="sg-input" name="listName" maxlength="80" value="Imported bills" required data-ui></label>` + C().scopePicker() +
      `<label class="cd-fl" data-ui><span class="cd-h3" data-ui>Paste bill numbers from Excel, email, or CSV</span><textarea name="raw" class="sg-textarea" rows="4" placeholder="HB 1001, SB 1 - oppose - tax review&#10;HB1018 - support" data-ui></textarea></label>` +
      `<button type="button" class="cd-imp-sample" data-imp-sample data-ui>Load sample format</button>` +
      `<div role="status" data-ui></div><ul hidden data-ui></ul><button class="sg-btn sg-btn--fill" type="submit" disabled data-ui>Create watch list (0 bills)</button></form>`,
      { title: "Import bills", from, dialog: true, focus: "textarea" });
    const form = layer.panel.querySelector("form"), button = form.querySelector("[type=submit]");
    let rows = [];
    const preview = () => {
      const result = parseImport(form.elements.raw.value, sessions);
      rows = result.rows;
      const kept = rows.filter((r) => r.stance || r.note).length;
      const lost = [result.extra.length ? `${result.extra.map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(", ")} kept in notes` : "",
        result.odd ? `${n(result.odd, "stance")} not recognized, kept in notes` : ""].filter(Boolean);
      form.querySelector("[role=status]").innerHTML = `<span data-ui>${rows.length} matched</span>` +
        (kept ? ` · <span data-ui>${kept} with stance or notes</span>` : "") +
        (result.missing ? ` · <span data-ui>${result.missing} not found in loaded sessions</span>` : "") +
        (lost.length ? `<span class="cd-imp-x" data-ui>${esc(lost.join(". "))}</span>` : "");
      const list = form.querySelector("ul");
      list.hidden = !rows.length;
      const SHOW = 8;
      list.innerHTML = rows.slice(0, SHOW).map(({ bill, stance, note }) => `<li class="cd-imp-r" data-src="${esc(C().ref(bill.key))}">` +
        `<span class="cd-imp-top"><b class="cd-imp-no" data-src="${esc(C().ref(bill.key))}">${esc(bill.id || bill.key)}</b>` +
        (stance ? `<span class="cd-imp-st cd-imp-st--${esc(stance.toLowerCase())}" data-ui>${esc(stance)}</span>` : "") +
        `<span class="cd-imp-t" data-src="${esc(C().ref(bill.key))}">${esc(C().title(bill.key))}</span></span>` +
        (note && note !== "Concerns" ? `<span class="cd-imp-n" data-ui>${esc(stance === "Concerns" ? note.replace(/^Concerns: /, "") : note)}</span>` : "") + `</li>`).join("") +
        (rows.length > SHOW ? `<li class="cd-imp-more" data-ui>${rows.length - SHOW} more</li>` : "");
      button.textContent = `Create watch list (${n(rows.length, "bill")})`;
      button.disabled = !rows.length;
    };
    /* Load sample format: a few bill numbers in each shape the reader can paste, shown only while the field is empty */
    const sampleBtn = form.querySelector("[data-imp-sample]");
    const SAMPLE = "HB1001 - support - priority tax bill\nSB1 - monitor\nHB1018 - oppose - fiscal impact";
    const syncSample = () => { if (sampleBtn) sampleBtn.hidden = !!form.elements.raw.value.trim(); };
    if (sampleBtn) sampleBtn.addEventListener("click", () => { form.elements.raw.value = SAMPLE; preview(); syncSample(); try { form.elements.raw.focus(); } catch (x) { /* gone */ } });
    form.elements.raw.addEventListener("input", () => { preview(); syncSample(); });
    preview();
    form.addEventListener("submit", e => {
      e.preventDefault();
      if (!rows.length || button.disabled) return;
      button.disabled = true;
      importing = true;
      try {
        if (C().atCap && C().atCap()) { ui.closeLayer(layer); C().capGate(button); return; }
        const id = C().createList({ name: form.elements.listName.value.trim() || "Imported bills", key: rows[0].bill.key, scope: C().pickedScope(button) });
        if (!id) return;
        rows.forEach(({ bill, action, note }, i) => {
          if (i) C().setMembership(id, bill.key, true);
          if (action || note) bills.setMine(bill, { ...(action && { action }), ...(note && { note }) });
        });
        ui.closeLayer(layer);
        const made = C().list(id), with_ = rows.filter((r) => r.action || r.note).length;
        const said = `Created ${made ? made.name : "the list"} with ${n(rows.length, "bill")}${with_ ? `, ${with_} with stance or notes` : ""}`;
        /* the toast waits for the new list's page, which replaces the view it would otherwise sit in */
        const off = SG.on("route", () => { off(); requestAnimationFrame(() => { if (ui.toast) ui.toast(said, { icon: "check" }); }); });
        SG.go("#/list/" + encodeURIComponent(id));
      } finally { importing = false; }
    });
  };
  /* the Free plan's two watch lists: how many of them are used, and the way to unlimited (core/features.js limits) */
  const capLine = (c) => {
    const note = c.capNote ? c.capNote() : "";
    if (!note || !c.mineCount || !c.mineCount()) return "";
    return `<p class="up-cap" data-cdl-cap="${c.atCap() ? "full" : "open"}"><span class="up-cap-n" data-ui>${esc(note)}</span>` +
      `<a class="up-cap-a" href="${esc(c.UPGRADE_LISTS)}" data-ui>${ui.icon("lock")}<span>Upgrade for unlimited</span></a></p>`;
  };
  /* W106O: a team leader's Watch lists: the lists an admin gave them, each with what it still needs, then their own
     Private lists. Nothing else (no subject browser, no lists they do not lead) */
  const leadListsPage = (c) => {
    const { team, priv } = SG.shell.portalLists();
    const row = (l) => {
      const st = l.keys.map((k) => muState(c, k)), left = st.filter((x) => x === "open").length, done = st.filter((x) => x === "done").length, has = left + done;
      const src = tag("setting:org-review-call");
      const sig = has ? `<span class="cdl-sig"><span class="cdl-sig-i ${left ? "cdl-sig-todo" : "cdl-sig-done"}" data-cdl-left="${left}"${src}>${left ? `${left} to mark up` : "All marked up"}</span>` +
        `<span class="cdl-sig-i"${src}>${done} of ${has} done</span></span>` : "";
      return `<div class="cdl-row cdl-row--list" data-cdl-lead="${esc(l.id)}"><a class="cdl-rb cdl-rb--list cdl-lr" href="#/list/${esc(l.id)}"${tag(l.src)}>` +
        `<span class="cdl-ln"><b${tag(l.src)}>${esc(l.name)}</b>${sig}</span>` +
        `<span class="cdl-rb-cnt"${tag(l.keys.slice(0, 30).map(c.ref), l.src)}>${esc(n(l.keys.length, "bill"))}</span><span class="cdl-ob-w"></span>${ui.icon("chev-r", "cdl-rb-chev")}</a></div>`;
    };
    const secOf = (sid, title, ls) => `<section class="cdl-sec" id="${sid}" aria-labelledby="${sid}-h"><div class="cdl-sec-h"><h2 id="${sid}-h" data-ui>${title}</h2></div><div class="cdl-rows">${ls.map(row).join("")}</div></section>`;
    return ui.page({ title: "Watch lists", titleAttrs: "data-nav-title", cls: "bl cd cd-b cd-lsp cdl cdl--lead", attrs: "data-mark-scope data-cdl-portal",
      kicker: team.length + priv.length ? `<span class="pg-kick-n"${tag([...team, ...priv].map((l) => l.src))}>${esc(n(team.length + priv.length, "list"))}</span>` : "",
      body: !team.length && !priv.length
        ? ui.empty({ icon: "list", title: "No watch lists assigned yet", body: "An admin assigns the watch lists you lead." })
        : (team.length ? secOf("cdl-yours", "Assigned to you", team) : "") + (priv.length ? secOf("cdl-private", "Private lists", priv) : "") });
  };
  const listRowHtml = (c, sortMode, l) => {
    const lo = outcome(c, l.keys);
    const rule = l.mine ? (l.goals[0] || "") : l.rule_text || "";
    const mv = sortMode === "moved" && c.listLastMoved ? c.listLastMoved(l) : "";
    const cntText = sortMode === "moved" && mv
      ? `${n(l.keys.length, "bill")} · ${c.yr(mv)}`
      : sortMode === "active"
        ? `${lo.open.length} open · ${l.keys.length} total`
        : n(l.keys.length, "bill");
    /* W56C: the signals a lead scans for: Top or High priority, On agenda, and the list's alert level */
    const lsrc = l.keys.slice(0, 30).map(c.ref);
    const hot = l.keys.filter((k) => { const p = c.priorityOf(k); return p === "top" || p === "high"; }).length;
    const agN = l.keys.filter((k) => c.onAgenda(k)).length;
    const al = c.alerts(l.id), alW = ALERT_WORD[al.mode] || "Major";
    const sig = `<span class="cdl-sig">` +
      (l.keys.length ? `<span class="cdl-sig-i"${tag(lsrc)}>${lo.open.length} open · ${lo.act.length} law</span>` : "") +
      (hot ? `<span class="cdl-sig-i cdl-sig-hot" data-src="setting:bill-priority">${hot} top or high</span>` : "") +
      (agN ? `<span class="cdl-sig-i cdl-sig-ag"${tag(lsrc)}>${ui.icon("calendar")}${agN} on agenda</span>` : "") +
      `<span class="cdl-sig-al cdl-sig-al--${esc(al.mode)}" title="${esc(`Alerts: ${c.alertText(l.id)}`)}" data-src="setting:college">${ui.icon(al.mode === "off" ? "less" : "bell")}${esc(alW)}</span></span>`;
    return `<div class="cdl-row cdl-row--list" data-cdl-name="${esc(l.name.toLowerCase())}" data-cdl-rule="${esc(rule.toLowerCase())}"><a class="cdl-rb cdl-rb--list cdl-lr" href="#/list/${esc(l.id)}"${tag(l.src)}>` +
      `<span class="cdl-ln"><b${tag(l.src)}>${esc(l.name)}${l.scope === "team" && c.trackerOf(l.id)?.enabled ? `<span class="cdl-pub" data-ui>Public</span>` : ""}</b>${rule ? `<span${l.mine ? ' data-src="setting:college"' : tag(l.src)}>${esc(rule)}</span>` : ""}${sig}</span>` +
      `<span class="cdl-rb-cnt"${tag(l.keys.slice(0, 30).map(c.ref), l.src)}>${esc(cntText)}</span>${l.keys.length ? obar(lo, l.keys.length) : `<span class="cdl-ob-w"></span>`}` +
      `${ui.icon("chev-r", "cdl-rb-chev")}</a>` +
      (can("reports") && l.keys.length ? ui.button("", { kind: "quiet", size: "s", icon: "report", cls: "cdl-lr-rep", href: `#/reports/new?kind=weekly&${c.assigned(l) ? "member=1&" : SG.sectionDelivery?.() ? "committee=1&" : ""}scope=${encodeURIComponent(l.id)}`, aria: `Report on ${l.name}`, attrs: 'title="Report"' }) : "") +
      ((l.mine && c.canEditList(l)) || (c.canPublicTracker && c.canPublicTracker(l)) ? ui.button("", { kind: "quiet", size: "s", icon: "more", cls: "cdl-lr-more", attrs: `data-cd="list-menu" data-list="${esc(l.id)}" aria-haspopup="menu" aria-label="More for ${esc(l.name)}"` }) : "") + `</div>`;
  };
  const listsPage = () => {
    const c = C(), ls = c.sortedLists ? c.sortedLists() : c.lists(), demo = c.anyDemo(ls);
    if (portal()) return leadListsPage(c);
    const subjects = c.subjectDiscovery();
    const subjectLinks = `<div class="cdl-subjects-links">${subjects.map((s) => `<a href="#/bills?subject=${esc(s.slug)}&amp;approp=1" data-ui>${esc(s.label)} <span>(${esc(s.count)})</span></a>`).join("")}</div>`;
    const discovery = subjects.length ? `<section class="cdl-subjects" aria-labelledby="cdl-subject-heading">` +
      ui.disclosure({ id: "cdl-subjects-acc", title: "Browse by subject", icon: "search", open: !isPhone(), cls: "cdl-subjects-acc", summaryAttrs: 'id="cdl-subject-heading"', body: subjectLinks }) + `</section>` : "";
    const sortMode = c.sortMode ? c.sortMode() : "az";
    const bills = [...new Set(ls.flatMap((l) => l.keys))];
    const bsrc = bills.slice(0, 60).map(c.ref);
    /* no list yet: one prompt and the button that makes the first */
    if (!ls.length) {
      return ui.page({ title: "Watch lists", titleAttrs: "data-nav-title", cls: "bl cd cd-b cd-lsp cdl", attrs: "data-mark-scope",
        body: (c.canMakeList() ? `<section class="cd-first" aria-labelledby="cd-first-h"><h2 class="cd-first-h" id="cd-first-h" data-ui>Start with what you care about</h2>` +
          ui.button("New watch list", { kind: "fill", icon: "plus", attrs: 'data-cd="new-list" aria-haspopup="dialog"' }) +
          ui.button("Import bills", { kind: "secondary", icon: "copy", attrs: 'data-import-bills aria-haspopup="dialog"' }) + `</section>`
          : ui.empty({ icon: "list", title: "No watch lists yet" })) + discovery + removedSec(c) });
    }
    const o = outcome(c, bills);
    const listOf = (k) => { const l = ls.find((x) => x.keys.includes(k)); return l ? l.name : ""; };
    const am = c.amendments().filter((a) => c.listsOf(a.key).length);
    /* your lists, each with its rule and how its bills ended */
    const lrow = (l) => listRowHtml(c, sortMode, l);
    const lbar = ls.length >= 2
      ? `<div class="cdl-lbar">${c.SORT_MODES ? ui.seg(c.SORT_MODES, sortMode, { name: "cdl-sort", segId: "cdl-sort", aria: "Sort lists", attrs: 'data-cd="sort-mode"' }) : ""}` +
        (ls.length >= 6 ? `<label class="cdl-lfilt">${ui.icon("search", "cdl-lfilt-i")}<input type="search" class="cdl-lfilt-in" data-cdl-filter placeholder="Filter lists" aria-label="Filter watch lists" value="${esc(listsFilter)}" autocomplete="off"></label>` : "") +
        `</div>`
      : "";
    /* W78D: in an organization the lists split into the team's and the reader's own */
    const scoped = c.scoped(), teamLs = scoped ? ls.filter((l) => l.scope !== "private") : ls, privLs = scoped ? ls.filter((l) => l.scope === "private") : [];
    const yours = `<section class="cdl-sec" id="cdl-yours" aria-labelledby="cdl-yours-h"><div class="cdl-sec-h"><h2 id="cdl-yours-h" data-ui>${scoped ? "Team lists" : "Your lists"}</h2>` +
      `<span class="cdl-aside cdl-legend" data-ui><span><i class="cdl-sw cdl-ob-a"></i>Law</span><span><i class="cdl-sw cdl-ob-d"></i>Died</span><span><i class="cdl-sw cdl-ob-w"></i>Withdrawn</span>${o.open.length ? `<span><i class="cdl-sw cdl-ob-o"></i>Open</span>` : ""}</span></div>` +
      capLine(c) + lbar + (teamLs.length ? `<div class="cdl-rows" data-cdl-rows="team">${teamLs.map(lrow).join("")}</div>` : `<p class="cdl-none" data-ui>No Team lists yet</p>`) +
      `<p class="cdl-lfilt-none" data-cdl-empty hidden data-ui>No lists match that filter.</p></section>` +
      (scoped ? `<section class="cdl-sec" id="cdl-private" aria-labelledby="cdl-private-h"><div class="cdl-sec-h"><h2 id="cdl-private-h" data-ui>Private lists</h2></div>` +
        (privLs.length ? `<div class="cdl-rows" data-cdl-rows="priv">${privLs.map(lrow).join("")}</div>` : `<p class="cdl-none" data-ui>No Private lists yet</p>`) + `</section>` : "");
    /* the bills that did not become law, by how they ended */
    const grp = (title, keys) => keys.length ? `<div class="cdl-grp"><div class="cdl-grp-h"><h3 data-ui>${esc(title)}</h3><span${tag(keys.slice(0, 30).map(c.ref))}>${n(keys.length, "bill")}</span></div>` +
      `<div class="cdl-rows">${cut(keys.map((k) => backRow(c, k, listOf(k))), 5)}</div></div>` : "";
    /* W106F: bills still moving are In progress, never under Did not become law */
    const notLaw = o.committee.length + o.sine.length + o.wd.length;
    const going = o.open.length ? `<section class="cdl-sec" id="cdl-open" aria-labelledby="cdl-open-h"><div class="cdl-sec-h"><h2 id="cdl-open-h" data-ui>In progress</h2><span class="cdl-aside"${tag(bsrc)}>${n(o.open.length, "bill")}</span></div>` +
      `<div class="cdl-grp"><div class="cdl-rows">${cut(o.open.map((k) => backRow(c, k, listOf(k))), 5)}</div></div></section>` : "";
    const back = notLaw ? `<section class="cdl-sec" id="cdl-back" aria-labelledby="cdl-back-h"><div class="cdl-sec-h"><h2 id="cdl-back-h" data-ui>Did not become law</h2><span class="cdl-aside"${tag(bsrc)}>${n(notLaw, "bill")}</span></div>` +
      grp("Died in committee", o.committee) + grp("Died at sine die", o.sine) + grp("Withdrawn", o.wd) + `</section>` : "";
    const show = am.slice(0, 5);
    const amends = show.length && can("amendments") ? `<section class="cdl-sec" id="cdl-amends" aria-labelledby="cdl-amends-h"><div class="cdl-sec-h"><h2 id="cdl-amends-h" data-ui>Latest amendments</h2>` +
      `<a class="cdl-aside cdl-aside-a" href="#/bills/amendments?range=all"${tag(show.map((a) => a.src))}>All ${am.length.toLocaleString("en-US")}</a></div>` +
      `<div class="cd-ams">${show.map((a) => ui.collegeAmendRow(a, { session: true, flagged: true, noFlag: true, bell: false })).join("")}</div></section>` : "";
    const jumps = scoped ? [{ id: "cdl-yours", label: "Team lists" }, { id: "cdl-private", label: "Private lists" }] : [{ id: "cdl-yours", label: "Your lists" }];
    if (going) jumps.push({ id: "cdl-open", label: "In progress" });
    if (back) jumps.push({ id: "cdl-back", label: "Did not become law" });
    if (amends) jumps.push({ id: "cdl-amends", label: "Latest amendments" });
    const rail = listsRail(c, ls, bills, o, am, demo);
    return {
      html: ui.page({
        title: "Watch lists", titleAttrs: "data-nav-title", flag: demo ? "demo" : null, cls: "bl cd cd-b cd-lsp cdl", attrs: "data-mark-scope",
        kicker: `<span class="pg-kick-n"${tag(ls.map((l) => l.src))}>${esc(n(ls.length, "list"))}</span><span class="pg-kick-i"${tag(bsrc)}>${esc(n(bills.length, "bill"))}</span>`,
        actions: (c.canMakeList() ? ui.button("New watch list", { kind: "fill", size: "s", icon: "plus", cls: "bl-rep-btn", attrs: 'data-cd="new-list" aria-haspopup="dialog"' }) : "") + (can("reports") && bills.length ? ui.button("Report", { kind: "quiet", size: "s", icon: "report", href: "#/reports/new?kind=list&scope=all", cls: "cdl-head-rep" }) : "") +
          ui.button("Progress", { kind: "quiet", size: "s", icon: "list", href: "#/progress", cls: "cd-head-prog" }) +
          (can("amendments") ? ui.button("", { kind: "quiet", size: "s", icon: "bell", href: "#/amendment-alerts", attrs: 'aria-label="Alert settings" title="Alert settings"' }) : ""),
        body: (jumps.length > 1 ? jumpBar(jumps) : "") + yours + discovery + `<div class="cd-rail-in">${rail}</div>` + going + back + amends + removedSec(c),
      }),
      rail,
    };
  };
  /* the lists page's rail: the totals, then the bills by session */
  const listsRail = (c, ls, bills, o, am, demo) => {
    const bsrc = bills.slice(0, 60).map(c.ref);
    const f = (k, v, src) => `<dt data-ui>${esc(k)}</dt><dd${tag(src)}>${v}</dd>`;
    const facts = `<dl class="cdl-facts cdl-facts--r">` + f("Lists", ls.length, ls.map((l) => l.src)) + f("Bills", bills.length, bsrc) + f("Became law", o.act.length, bsrc) +
      f("Did not", bills.length - o.act.length - o.open.length, bsrc) + (o.open.length ? f("In progress", o.open.length, bsrc) : "") + f("Amendments", am.length, am.slice(0, 30).map((a) => a.src)) + `</dl>`;
    const linksIn = (can("feedback") && (!SG.account || (c.live && c.live() && c.canSend())) ? ui.button(SG.account ? "Reviews" : "Outside reviews", { kind: "secondary", size: "s", icon: "share", href: "#/feedback" }) : "") +
      (can("reports") ? ui.button("Report", { kind: "secondary", size: "s", icon: "report", href: "#/reports/new?kind=list&scope=all" }) : "");
    const links = linksIn ? `<div class="cdl-rail-links">${linksIn}</div>` : "";
    const bySess = new Map();
    bills.forEach((k) => { const b = c.bill(k), s = (b && b.session) || ""; const v = bySess.get(s) || { n: 0, act: 0 }; v.n++; if (o.act.includes(k)) v.act++; bySess.set(s, v); });
    const sess = [...bySess.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const path = sess.length ? `<ol class="cdl-path">${sess.map(([s, v]) => `<li><span class="cdl-pip" aria-hidden="true"></span><span${tag(bsrc)}>${esc(c.sessionShort(s) || s)}</span><span class="cdl-path-n"${tag(bsrc)}>${v.act} of ${v.n} law</span></li>`).join("")}</ol>` : "";
    return `<section class="sg-panel cd-rp cdl-rp"${demo ? " data-mark-scope" : ""}><header class="sg-panel-h"><h3 class="sg-panel-t" data-ui>Where it stands</h3>${demo ? ui.flag("demo") : ""}</header>${path}${facts}${links}</section>`;
  };
  /* ---- one list, in the grammar a bill page uses: a header (what the list is, how its bills ended, what you can do
     with it), the list's own content under tabs (its bills, their amendments, the bills suggested for it) and the rail
     for what describes the list (what it is for, how far its bills got, its alerts). Below 1024 the rail's panels
     follow the tabs; from 1024 to 1279 the shell folds the rail under the page; from 1280 it is the right column ---- */
  const tabOf = new Map(); /* list id: its tab on this visit */
  const picked = new Map(); /* list id: the tab the reader picked, so Back from a bill lands on it again */
  const STAGE = { filed: "Filed", committee: "Committee", first: "1st chamber", committee2: "2nd committee", second: "2nd chamber", governor: "Governor", act: "Became law" };
  /* n[i]: the bills that got at least as far as stage i. A bill that skipped a stage (an appropriation goes to the
     second chamber's floor without a committee) still got past it, so the counts only fall from Filed to Became acts */
  const tally = (c, l) => {
    const n = c.COLS.map(() => 0);
    let died = 0;
    for (const k of l.keys) {
      const st = c.stages(k);
      let far = -1;
      c.COLS.forEach((x, i) => { if (st[x.key]) far = i; });
      for (let i = 0; i <= far; i++) n[i]++;
      if (!st.act && st.end) died++;
    }
    const acts = n[n.length - 1];
    return { n, acts, died, open: l.keys.length - acts - died };
  };
  /* a rail panel whose header holds a button (ui.panel's header takes only a link) */
  const panel = (cls, title, act, body) => `<section class="sg-panel cd-rp ${cls}"><header class="sg-panel-h"><h3 class="sg-panel-t" data-ui>${esc(title)}</h3>${act || ""}</header>${body}</section>`;
  const forPanel = (c, l) => {
    const id = esc(l.id);
    /* a sample list: the rail sits outside the page header, so its rule carries its own Demo flag */
    if (!l.mine) return l.rule_text ? panel("cd-rp-for", "What this list is for", "", `<p class="cd-rp-rule"${tag(l.src)}>${esc(l.rule_text)}.${SG.kindOf(l.src) === "demo" ? " " + flag({ inline: true }) : ""}</p>`) : "";
    if (!l.goals.length) {
      return panel("cd-rp-for", "What this list is for", "", `<div class="cd-goal-none"><p data-ui>Write a goal or two and StateGov suggests bills for this list.</p>` +
        (!c.canEditList(l) ? "" : ui.button("Write goals", { kind: "secondary", size: "s", icon: "plus", attrs: `data-cd="edit-list" data-list="${id}" aria-haspopup="dialog"` })) + `</div>`);
    }
    const rows = l.goals.map((g, i) => {
      const rd = c.readGoal(g, l.mute);
      /* a word inside a phrase that matched shows once, in the phrase */
      const shown = rd.terms.filter((x) => !x.part).slice(0, 6);
      const named = rd.named.map((k) => { const b = c.bill(k); return `<a class="cd-gt cd-gt--bill" href="${esc(c.readRoute(k))}"${tag(b && b.src)}>${esc(b ? b.id : k)}<span class="cd-gt-n">${esc(c.sessionShort(b && b.session))}</span></a>`; }).join("");
      /* a word is a switch: off, the list stops matching it. The tooltip says so; the page carries no note about it */
      const terms = shown.map((x) => `<button type="button" class="cd-gt${x.off ? " cd-gt--off" : ""}" data-cd="mute-term" data-list="${id}" data-term="${esc(x.t)}" aria-pressed="${!x.off}" title="${x.off ? "Match this word again" : "Ignore this word on this list"}" aria-label="${esc(`${x.label} ${x.n} ${x.n === 1 ? "bill" : "bills"}${x.off ? ", ignored" : ""}`)}"${tag(x.keys.slice(0, 30).map(c.ref), "setting:college")}>` +
        `<span class="cd-gt-t">${esc(x.label)}</span> <span class="cd-gt-n">${x.n}</span></button>`).join("");
      /* W106F: a list that already tracks bills needs no hint about its goal's words */
      /* W106O: the words are the list's own switches, so they show to whoever may change the list; a team leader
         reads the goal */
      const read = rd.digit != null || !c.canEditList(l) ? "" : named || terms
        ? `<p class="cd-goal-r"><span class="cd-goal-k" data-ui>Reads as</span>${named}${terms}</p>`
        : l.keys.length || l.past.length ? ""
        : `<p class="cd-goal-r cd-goal-r--none" data-ui>No bill title in the record uses these words yet. Try the words a bill title would use, or a bill number.</p>`;
      /* W106H: one goal carries no number */
      return `<li class="cd-goal${l.goals.length === 1 ? " cd-goal--one" : ""}">${l.goals.length > 1 ? `<span class="cd-goal-i" aria-hidden="true">${i + 1}</span>` : ""}<div class="cd-goal-b"><p class="cd-goal-t" data-src="setting:college">${esc(g)}</p>${read}</div></li>`;
    }).join("");
    return panel("cd-rp-for", "What this list is for", !c.canEditList(l) ? "" : ui.button("Edit", { kind: "quiet", size: "s", icon: "settings", attrs: `data-cd="edit-list" data-list="${id}" aria-haspopup="dialog"` }), `<ol class="cd-goal-l">${rows}</ol>`);
  };
  /* how far the list's bills got, one bar a stage; Progress has every bill's date at each one */
  const standPanel = (c, l) => {
    if (!l.keys.length) return "";
    const t = tally(c, l), all = l.keys.length;
    const src = ids(l.keys.slice(0, 30).map(c.ref), "derived:college-stages");
    const rows = c.COLS.map((x, i) => `<li class="cd-stg-i${x.key === "act" ? " cd-stg-i--act" : ""}"><span class="cd-stg-l" data-ui>${esc(STAGE[x.key] || x.word)}</span>` +
      `<span class="cd-stg-bar" aria-hidden="true"><i style="--w:${Math.round((t.n[i] / all) * 100)}%"></i></span><span class="cd-stg-n"${tag(src)}>${t.n[i]}</span></li>`).join("");
    return panel("cd-rp-stand", "Where it stands", `<a class="sg-panel-link" href="#/progress?list=${encodeURIComponent(l.id)}" data-ui>Progress</a>`, `<ol class="cd-stg">${rows}</ol>`);
  };
  const alertsPanel = (c, l) => {
    const al = c.alerts(l.id);
    return panel("cd-rp-al", "Alerts", !c.canEditList(l) ? "" : ui.button("Change", { kind: "quiet", size: "s", attrs: `data-cd="alerts" data-list="${esc(l.id)}" aria-haspopup="dialog" aria-label="Change alerts for ${esc(l.name)}"` }),
      `<p class="cd-rp-al-t">${ui.icon(al.mode === "off" ? "less" : "bell")}<span data-src="setting:college">${esc(c.alertText(l.id))}</span></p>` +
      /* SG-87: the list's keywords, matched against new filings on the account (set in Change) */
      "");
  };
  const sugBody = (c, l, all) => {
    const open = c.sugOpen(l.id), show = open ? all : all.slice(0, 5), hidden = (l.dismissed || []).length;
    const id = esc(l.id);
    const row = (x) => {
      const b = c.bill(x.key), k = x.key;
      return `<article class="cd-sg" data-mark-scope><a class="cd-sg-main" href="${esc(c.readRoute(k))}"${tag(b && b.src)}>` +
        `<span class="cd-sg-top"><span class="cd-sg-no"${tag(b && b.src)}>${esc(b ? b.id : k)}</span><span class="cd-sg-s"${tag(b && b.src)}>${esc(c.sessionShort(b && b.session))}</span></span>` +
        `<span class="cd-sg-t"${tag(b && b.src)}>${esc(c.title(k))}</span>` +
        `<span class="cd-sg-why"${tag(b && b.src, "setting:college")}>${esc(x.why.join(" · "))}</span>` +
        `<span class="cd-sg-r">${ui.collegeRail(k) || `<span class="cd-rail-c" data-ui>No stage in the record yet</span>`}</span></a>` +
        `<div class="cd-sg-acts">${ui.button("Add", { kind: "secondary", size: "s", icon: "plus", attrs: `data-cd="${c.assigned(l) ? "assigned-accept" : "list-add"}" data-origin="suggestion" data-list="${id}" data-key="${esc(k)}" aria-label="Add ${esc(b ? b.id : k)} to ${esc(l.name)}"` })}` +
        ui.button("Not relevant", { kind: "quiet", size: "s", icon: "x", attrs: `data-cd="${c.assigned(l) ? "assigned-dismiss" : "sug-hide"}" data-list="${id}" data-key="${esc(k)}" aria-label="${esc(b ? b.id : k)} is not relevant"` }) + `</div></article>`;
    };
    const body = all.length
      ? `<div class="cd-sgs">${show.map(row).join("")}</div>` +
        (all.length > show.length ? ui.button(`Show ${all.length - show.length} more`, { kind: "quiet", size: "s", icon: "chev", cls: "cd-sg-more", attrs: `data-cd="sug-more" data-list="${id}"` }) : "")
      : l.goals.length ? ui.empty({ icon: "list", title: "Nothing new to suggest" })
        : `<div class="cd-goal-none"><p data-ui>Write what this list is for and StateGov suggests bills for it.</p>${ui.button("Write goals", { kind: "secondary", size: "s", icon: "plus", attrs: `data-cd="edit-list" data-list="${id}" aria-haspopup="dialog"` })}</div>`;
    return body + (hidden && c.canEditList(l) ? `<p class="cd-sg-foot"><span data-src="setting:college">${n(hidden, "bill")} you marked not relevant</span>${ui.button("Show them again", { kind: "quiet", size: "s", attrs: `data-cd="sug-reset" data-list="${id}"` })}</p>` : "");
  };
  const billRow = (c, l, k) => {
    const b = c.bill(k), r = c.railOf(k), ch = c.changed(l.id, k), am = c.amendmentsOf(k), mv = c.lastMoved(k);
    const ended = !!(r.st.act || r.st.end);
    /* three steps: the number, the title, then quiet meta; where it stands rides the rail and its caption */
    const meta = [am.length ? `<span${tag(am.map((a) => a.src))}>${n(am.length, "amendment")}</span>` : "",
      mv && !ended ? `<span${tag(b && b.src)}>Moved ${esc(c.short(mv))}</span>` : ""].filter(Boolean);
    return `<a class="cd-lr${ch ? " cd-lr--ch" : ""}${c.landedKey(k) ? " cd-landed" : ""}" href="${esc(c.readRoute(k))}"${tag(b && b.src)}>` +
      `<span class="cd-lr-no"${tag(b && b.src)}>${ch ? `<i class="cd-chg" aria-hidden="true"></i><span class="cd-vh" data-ui>Changed since you last looked: </span>` : ""}${esc(b ? b.id : k)}</span>` +
      `<span class="cd-lr-t"${tag(b && b.src)}>${esc(c.title(k))}</span>` +
      (meta.length ? `<span class="cd-lr-m">${meta.join(`<span class="cd-dot" aria-hidden="true">·</span>`)}</span>` : "") +
      `<span class="cd-lr-r">${ui.collegeRail(k) || `<span class="cd-rail-c" data-ui>No stage in the record yet</span>`}</span></a>`;
  };
  /* a list carried over from the earlier StateGov app keeps the committees, members, hearings and topics it followed;
     they stay on the account with the list, and each opens its page here when the record has it */
  const ALSO_KIND = { committee: "Committee", legislator: "Member", hearing: "Hearing", topic: "Topic" };
  const alsoSec = (l) => {
    const rows = (l.also || []).map((i) => {
      const ref = SG.sync && SG.sync.carriedRef ? SG.sync.carriedRef(i) : null;
      const route = ref ? db(() => SG.db.route(ref), null) : null;
      const name = (ref && db(() => SG.db.title(ref), null)) || i.label || (i.terms || []).join(", ") || i.committee_id || i.legislator || i.meeting_id || "";
      if (!name) return "";
      const kind = `<span class="cd-also-k" data-ui>${esc(ALSO_KIND[i.type] || "Follow")}</span>`;
      const t = `<span class="cd-also-t"${ref ? tag(ref) : ' data-src="setting:college"'}>${esc(name)}</span>`;
      return route ? `<a class="cd-also-i" href="${esc(route)}">${kind}${t}${ui.icon("chev-r", "cd-also-chev")}</a>` : `<p class="cd-also-i">${kind}${t}</p>`;
    }).filter(Boolean);
    if (!rows.length) return "";
    return ui.section({ title: "Also on this list", cls: "cd-sec", body: `<div class="cd-also sg-list">${rows.join("")}</div>` });
  };
  const sessOf = new Map(); /* list id: chosen session filter ("all" or session code) */
  /* W56C: a list's own filter bar. Per list for this visit: words (bill number, title, sponsor or your note), Priority,
     Position and On agenda (a bill the meeting will take up; deferred items are not on agenda, F-122) */
  const BF_DEF = { filed: "all", q: "", pri: "all", pos: "all", agenda: false };
  const bfOf = new Map();
  const bfView = (id) => ({ ...BF_DEF, ...(bfOf.get(id) || {}) });
  const bfOn = (v) => !!(v.filed !== "all" || v.q.trim() || v.pri !== "all" || v.pos !== "all" || v.agenda);
  const BF_PRI = [{ value: "all", label: "Priority" }, { value: "top", label: "Top" }, { value: "high", label: "High" }, { value: "watch", label: "Watch" }];
  const BF_POS = [{ value: "all", label: "Position" }, { value: "Support", label: "Support" }, { value: "Oppose", label: "Oppose" }, { value: "Neutral", label: "Neutral" }, { value: "Monitor", label: "Monitor" }, { value: "Amend", label: "Amend" }, { value: "none", label: "No position" }];
  /* W106O: what a list's bills still need. Per list for this visit: All, Needs markup (open or reopened by a newer
     amendment) or Done; the chips show only where the organization's desk keeps markup for the list's bills */
  const muOf = new Map();
  const muView = (id) => muOf.get(id) || "all";
  const muState = (c, k) => { const m = c.markupOf ? c.markupOf(k) : null; return m ? (m.state === "done" ? "done" : "open") : null; };
  const muBar = (c, l, keys, v) => {
    const open = keys.filter((k) => muState(c, k) === "open"), done = keys.filter((k) => muState(c, k) === "done");
    if (!open.length && !done.length) return "";
    const src = tag("setting:org-review-call");
    const chip = (val, label, n2) => `<button type="button" class="cdl-chip cdl-mu-c" data-cdl-mu="${val}" aria-pressed="${v === val}"${src}>${label} <span>${n2}</span></button>`;
    const all = open.length + done.length, pct = all ? Math.round((done.length / all) * 100) : 0;
    return `<div class="cdl-mu" data-cdl-mubar data-open="${open.length}" data-done="${done.length}"><div class="cdl-chips cdl-chips--mu" role="group" aria-label="Markup">` +
      chip("open", "Needs markup", open.length) + chip("done", "Done", done.length) + chip("all", "All", keys.length) + `</div>` +
      `<p class="cdl-mu-p"${src}><span class="cdl-mu-bar" aria-hidden="true"><i style="inline-size:${pct}%"></i></span><span>${done.length} of ${all} marked up</span></p></div>`;
  };
  const portal = () => !!(SG.shell && typeof SG.shell.portal === "function" && SG.shell.portal());
  const bfHay = (c, k) => {
    const b = c.bill(k), sp = c.sponsor ? db(() => c.sponsor(k), null) : null, BB = SG.lane.bills;
    const m = b && BB && BB.mine ? db(() => BB.mine(b), null) : null;
    const id = b ? b.id : k;
    return `${id} ${id.replace(/^([A-Z]+)(\d)/, "$1 $2")} ${c.title(k)} ${b && b.title ? b.title : ""} ${sp && sp.text ? sp.text : ""} ${m && m.note ? m.note : ""}`.toLowerCase();
  };
  const filingWeek = (b) => b?.filed && SG.lane.desk?.week(b.filed)?.from;
  const prefiled = (b) => {
    if (!b?.filed) return false;
    const start = SG.sync?.sessionStart?.(b.session) || window.__SESSIONS__?.sessions?.find(s => s.code === b.session)?.convened;
    return start ? b.filed < start : /^pre-?filed$/i.test(b.stage || "") || SG.db?.session?.next?.code === b.session;
  };
  const filedOptions = (c, keys, selected) => {
    const desk = SG.lane.desk, dates = new Set(keys.map(k => filingWeek(c.bill(k))).filter(Boolean));
    if (desk) dates.add(desk.week(desk.centralDay(new Date(SG.clock.now()).toISOString())).from);
    if (/^\d{4}-\d\d-\d\d$/.test(selected)) dates.add(selected);
    return [{ value: "all", label: "All filing dates" }, { value: "pre", label: "Prefiled" },
      ...[...dates].sort().reverse().map(value => ({ value, label: desk.weekLabel(desk.week(value)) }))];
  };
  const bfKeep = (c, v) => {
    const words = v.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (k) => {
      if (v.filed !== "all" && (v.filed === "pre" ? !prefiled(c.bill(k)) : filingWeek(c.bill(k)) !== v.filed)) return false;
      if (v.pri !== "all" && c.priorityOf(k) !== v.pri) return false;
      if (v.pos !== "all") { const p = c.positionOf(k); if (v.pos === "none" ? p : p !== v.pos) return false; }
      if (v.agenda && !c.onAgenda(k)) return false;
      if (words.length) { const h = bfHay(c, k); if (!words.every((w) => h.includes(w))) return false; }
      return true;
    };
  };
  const bfBar = (c, l, v, keys, shown) => {
    const agN = keys.filter((k) => c.onAgenda(k)).length;
    const on = bfOn(v);
    return `<div class="cdl-bf" role="search" aria-label="Filter this list's bills">` +
      `<label class="cdl-lfilt cdl-bf-q">${ui.icon("search", "cdl-lfilt-i")}<input type="search" class="cdl-lfilt-in" data-cdl-bq placeholder="Filter bills" aria-label="Filter bills by number, title, sponsor or note" value="${esc(v.q)}" autocomplete="off" spellcheck="false"></label>` +
      sel("Filing date", filedOptions(c, keys, v.filed), v.filed, 'data-cdl-bf="filed"') +
      sel("Priority", BF_PRI, v.pri, 'data-cdl-bf="pri"') + sel("Position", BF_POS, v.pos, 'data-cdl-bf="pos"') +
      `<button type="button" class="cdl-chip cdl-bf-ag" data-cdl-agenda aria-pressed="${v.agenda}"${agN || v.agenda ? "" : " disabled"} title="${agN ? "Bills on a committee agenda ahead" : "No bill on this list is on an agenda ahead"}"${tag(l.keys.slice(0, 30).map(c.ref))}>On agenda <span>${agN}</span></button></div>` +
      `<p class="cdl-bf-read" aria-live="polite"${on ? "" : " hidden"}>${on ? `<span${tag(keys.slice(0, 30).map(c.ref))}>Showing ${shown.toLocaleString("en-US")} of ${n(keys.length, "bill")}</span>` +
        (shown ? `<button type="button" class="cdl-bf-clear" data-cdl-bclear data-ui>Clear filters</button>` : "") : ""}</p>`;
  };
  /* the list's keywords, first class on its rail: each a chip with how many bills in the record it finds (it opens them
     on Bills) and a remove; + Add keyword saves at once (components/college.js) and syncs with the list */
  const kwPanel = (c, l) => {
    if (!l.mine) return "";
    const id = esc(l.id), w8 = c.canEditList(l);
    const chips = l.keywords.map((w) => {
      // The local bill search covers Arkansas only.
      const hits = l.keywordJurisdiction ? null : c.keywordHits(w);
      return `<span class="cd-kw">` + (hits ? `<a class="cd-kw-a" href="#/bills?q=${encodeURIComponent(w)}" title="${esc(`Bills that use ${w}`)}"${tag(hits.slice(0, 30).map(c.ref), "setting:college")}><span class="cd-kw-t">${esc(w)}</span><span class="cd-kw-n">${hits.length}</span></a>` : `<span class="cd-kw-a"><span class="cd-kw-t">${esc(w)}</span></span>`) +
        (w8 ? `<button type="button" class="cd-kw-x" data-cd="kw-del" data-list="${id}" data-term="${esc(w)}" aria-label="${esc(`Remove keyword ${w}`)}" title="Remove keyword" data-ui>${ui.icon("x")}</button>` : "") + `</span>`;
    }).join("");
    if (!w8 && !chips) return "";
    const full = l.keywords.length >= 20 || !w8;
    return panel("cd-rp-kw", l.keywordJurisdiction ? "Keywords · " + l.keywordJurisdiction : "Keywords", "",
      (chips ? `<div class="cd-kws">${chips}</div>` : "") +
      (full ? "" : `<form class="cd-kw-add" data-cd-kw-form data-list="${id}" autocomplete="off"><label class="cd-kw-f"><span class="cd-vh" data-ui>Add keyword</span>${ui.icon("plus", "cd-kw-fi")}` +
        `<input type="text" class="cd-kw-in" name="kw" maxlength="80" placeholder="Add keyword" enterkeyhint="done" spellcheck="false" data-ui></label>` +
        ui.button("Add", { kind: "quiet", size: "s", attrs: 'type="submit"' }) + `</form>`));
  };
  const sec = (id, title, aside, body) => `<section class="cdl-sec" id="${id}" aria-labelledby="${id}-h"><div class="cdl-sec-h"><h2 id="${id}-h" data-ui>${esc(title)}</h2>${aside ? `<span class="cdl-aside">${aside}</span>` : ""}</div>${body}</section>`;
  /* W78D: an org admin on a Team list publishes it at /public/<org>/<slug> through /org/public-trackers */
  const slugOf = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  const openLiveTracker = async (list, from) => {
    const c = C(), P = SG.platform;
    await c.loadTrackers(true);
    let t = c.trackerOf(list.id);
    const orgName = SG.workspace.orgName() || SG.account?.firm || "";
    const field = (label, control) => `<label class="share-f"><span class="sg-form-l">${label}</span>${control}</label>`;
    const check = (name, label, on) => `<label class="share-f share-f--check"><input type="checkbox" name="${name}"${on ? " checked" : ""}><span class="sg-form-l">${label}</span></label>`;
    const layer = ui.sheet(`<form class="cd-sheet" data-ui data-tracker-live>` +
      field("Organization address", `<input class="sg-input" name="org_slug" maxlength="60" required value="${esc(t ? t.org_slug : slugOf(orgName))}"${t ? " readonly" : ""}>`) +
      field("Tracker address", `<input class="sg-input" name="slug" maxlength="60" required value="${esc(t ? t.slug : slugOf(list.name))}"${t ? " readonly" : ""}>`) +
      field("Organization name", `<input class="sg-input" name="organization_name" maxlength="120" required value="${esc(t ? t.organization_name : orgName)}"${t ? " readonly" : ""}>`) +
      field("Tracker title", `<input class="sg-input" name="title" maxlength="120" required value="${esc(t ? t.title : list.name)}">`) +
      check("enabled", "Live", t ? t.enabled : true) + check("show_positions", "Show positions", t ? t.show_positions : true) +
      field("Public link", `<input class="sg-input" name="link" readonly>`) +
      field("Embed code", `<textarea class="sg-textarea" name="embed" rows="3" readonly></textarea>`) +
      `<div class="share-foot">` +
      (t ? ui.button("Unpublish", { kind: "quiet", size: "s", attrs: 'data-tracker-act="delete"' }) : "") +
      ui.button("Copy link", { kind: "secondary", size: "s", attrs: 'data-tracker-copy="link"' }) +
      ui.button("Copy embed", { kind: "secondary", size: "s", attrs: 'data-tracker-copy="embed"' }) +
      ui.button(t ? "Save" : "Publish", { kind: "fill", size: "s", cls: "share-send", attrs: 'data-tracker-act="save"' }) +
      `</div></form>`, { title: "Public tracker", dialog: true, from, focus: t ? '[name="title"]' : '[name="slug"]' });
    const panel = layer.panel, form = panel.querySelector("form"), get = (name) => form.elements[name];
    const update = () => {
      const url = new URL(`/public/${slugOf(get("org_slug").value)}/${slugOf(get("slug").value)}`, location.origin);
      get("link").value = url.href;
      url.searchParams.set("embed", "1");
      get("embed").value = `<iframe src="${esc(url.href)}" title="${esc(get("title").value.trim() || list.name)}" style="width:100%;min-height:760px;border:0" loading="lazy"></iframe>`;
    };
    update();
    form.addEventListener("input", update);
    const fail = (r, btn) => ui.toast(r.status === 409 ? "That address is taken. Pick another." : r.status === 403 ? "Public trackers need an upgraded plan." :
      r.status === 422 ? "Check the addresses: letters, numbers and dashes." : "Could not save the tracker.", { from: btn });
    const done = (msg, btn) => { ui.toast(msg, { icon: "check", from: btn }); ui.closeLayer(layer); };
    const save = async () => {
      const btn = form.querySelector('[data-tracker-act="save"]');
      if (btn.getAttribute("aria-busy") === "true") return;
      btn.setAttribute("aria-busy", "true");
      try {
        const body = { title: get("title").value.trim() || list.name, enabled: get("enabled").checked, show_positions: get("show_positions").checked };
        const r = t ? await P.patch(`/org/public-trackers/${encodeURIComponent(t.id)}`, { ...body, watch_list_id: list.id })
          : await P.post("/org/public-trackers", { ...body, org_slug: slugOf(get("org_slug").value), slug: slugOf(get("slug").value),
            organization_name: get("organization_name").value.trim(), watch_list_id: list.id });
        if (!r.ok || !r.body) return fail(r, btn);
        t = r.body;
        c.setTrackers([...c.trackers().filter((x) => x.id !== t.id), t]);
        done(t.enabled ? "Public tracker is live" : "Public tracker saved", btn);
      } finally { btn.removeAttribute("aria-busy"); }
    };
    form.addEventListener("submit", (e) => { e.preventDefault(); save(); });
    panel.addEventListener("click", async (e) => {
      if (e.target.closest('[data-tracker-act="save"]')) { e.preventDefault(); return save(); }
      const del = e.target.closest('[data-tracker-act="delete"]');
      if (del && t) {
        e.preventDefault();
        const r = await P.del(`/org/public-trackers/${encodeURIComponent(t.id)}`);
        if (!r.ok) return fail(r, del);
        c.setTrackers(c.trackers().filter((x) => x.id !== t.id));
        return done("Public tracker unpublished", del);
      }
      const button = e.target.closest("[data-tracker-copy]");
      if (!button) return;
      const name = button.dataset.trackerCopy;
      try {
        await navigator.clipboard.writeText(get(name).value);
        ui.toast(name === "link" ? "Link copied" : "Embed code copied", { from: button });
      } catch {
        get(name).focus();
        get(name).select();
        ui.toast("Could not copy. Copy the selected text.", { from: button });
      }
    });
  };
  const openPublicTracker = (list, from) => {
    if (!list || !SG.can?.("public_tracker")) return;
    if (C().scoped() && SG.canAdmin() && list.scope === "team" && SG.platform) return openLiveTracker(list, from);
    const org = SG.account?.firm || "Arkansas Association";
    const field = (label, control) => `<label class="share-f"><span class="sg-form-l">${label}</span>${control}</label>`;
    const { panel } = ui.sheet(`<div class="cd-sheet" data-ui>` +
      field("Tracker preset", `<select class="sg-input" name="preset"><option value="municipal">Municipal</option><option value="county">County</option><option value="business">Business</option></select>`) +
      field("Organization name", `<input class="sg-input" name="org" value="${esc(org)}">`) +
      field("Tracker title", `<input class="sg-input" name="title" value="${esc(list.name)}">`) +
      field("Public link", `<input class="sg-input" name="link" readonly>`) +
      field("Embed code", `<textarea class="sg-textarea" name="embed" rows="3" readonly></textarea>`) +
      `<div class="share-foot">` +
      ui.button("Copy link", { kind: "secondary", size: "s", attrs: 'data-tracker-copy="link"' }) +
      ui.button("Copy embed", { kind: "secondary", size: "s", attrs: 'data-tracker-copy="embed"' }) +
      ui.button("Open preview", { kind: "fill", size: "s", cls: "share-send", href: "/public/demo/municipal", attrs: 'target="_blank" rel="noopener"' }) +
      `</div></div>`, { title: "Public tracker", dialog: true, from, focus: "select" });

    const get = name => panel.querySelector(`[name="${name}"]`);
    const update = () => {
      const url = new URL("/public/demo/" + get("preset").value, location.origin);
      const title = get("title").value.trim() || list.name;
      url.searchParams.set("org", get("org").value.trim() || org);
      url.searchParams.set("title", title);
      get("link").value = url.href;
      panel.querySelector("a").href = url.href;
      url.searchParams.set("embed", "1");
      get("embed").value = `<iframe src="${esc(url.href)}" title="${esc(title)}" style="width:100%;min-height:760px;border:0" loading="lazy"></iframe>`;
    };
    update();
    panel.addEventListener("input", update);
    panel.addEventListener("click", async e => {
      const button = e.target.closest("[data-tracker-copy]");
      if (!button) return;
      const name = button.dataset.trackerCopy;
      try {
        await navigator.clipboard.writeText(get(name).value);
        ui.toast(name === "link" ? "Link copied" : "Embed code copied", { from: button });
      } catch {
        const output = get(name);
        output.focus();
        output.select();
        ui.toast("Could not copy. Copy the selected text.", { from: button });
      }
    });
  };
  if (C()) C().openPublicTracker = (idOrList, from) => openPublicTracker(typeof idOrList === "string" ? C().list(idOrList) : idOrList, from);
  // A replacement also writes alert filters. Compare the names, even when
  // both versions cover the same number of campuses.
  const conflictAlerts = (c, saved, draft) => {
    const coverage = a => {
      const off = a.mode === "off" || (a.mode === "stages" && !a.stages.length);
      const campuses = off ? [] : a.campuses.slice().sort();
      return { ...a, mode: off ? "off" : a.mode, campuses, excluded: campuses.length ? (a.excluded || []).slice().sort() : [] };
    };
    const account = coverage(saved), local = coverage(draft);
    const changed = ["campuses", "excluded"].some(key => JSON.stringify(account[key]) !== JSON.stringify(local[key]));
    const names = (items, other) => items.map(name => {
      const label = `<bdi>${esc(name)}</bdi>`;
      return other.includes(name) ? label : `<strong>${label}</strong>`;
    }).join(" · ");
    const side = (here, there) => {
      if (!changed || here.mode === "off") return { mode: esc(c.describeAlerts(here)), details: "" };
      const mode = esc(c.describeAlerts({ ...here, campuses: [] }));
      if (!here.campuses.length) return { mode, details: "<br>No campus filter" };
      const campuses = "Campuses · " + names(here.campuses, there.campuses);
      const excluded = here.excluded.length ? "Excludes · " + names(here.excluded, there.excluded) : "No exclusions";
      return { mode, details: `<br>${campuses}<br>${excluded}` };
    };
    return { saved: side(account, local), draft: side(local, account) };
  };
  // Replacement writes all follows. Include the terms and exceptions in the
  // comparison, since a topic can keep its label while its meaning changes.
  const followKey = i => JSON.stringify([
    i.type, i.label, i.jurisdiction || "AR", i.legislator, i.committee_id, i.meeting_id,
    i.session_code, i.bill, (i.terms || []).slice().sort(), (i.exclude_terms || []).slice().sort(),
  ]);
  const conflictFollow = i => {
    const value = text => `<bdi>${esc(text)}</bdi>`;
    const place = i.type === "topic" || (i.jurisdiction && i.jurisdiction !== "AR")
      ? value(i.jurisdiction || "AR") + " · " : "";
    if (i.type === "topic") {
      const terms = (i.terms || []).map(value).join(", ");
      const exceptions = (i.exclude_terms || []).map(value).join(", ");
      return place + [value(i.label || "Topic"), terms, exceptions && "Excludes " + exceptions].filter(Boolean).join(" · ");
    }
    const ref = SG.sync.carriedRef?.(i);
    const name = ref && db(() => SG.db.title(ref), null);
    const key = i.legislator || i.committee_id || i.meeting_id || [i.session_code, i.bill].filter(Boolean).join(":");
    const labels = [...new Set([i.label, name || key].filter(Boolean))];
    return place + [ALSO_KIND[i.type] || "Follow", ...labels.map(value)].join(" · ");
  };
  const conflictSide = (title, here, there) => {
    const otherBills = new Set(there.bills);
    const bills = here.bills.filter(key => !otherBills.has(key)).map(esc);
    const otherTopics = new Set(there.topics.map(followKey));
    const follows = here.topics.filter(i => !otherTopics.has(followKey(i))).map(conflictFollow);
    const more = (items, kind, separator) => items.length > 3
      ? `<details><summary>${n(items.length - 3, "more " + kind)}</summary>${items.slice(3).join(separator)}</details>` : "";
    const details = [here.name, here.goals, bills.slice(0, 3).join(", ")].filter(Boolean).map(text => " · " + text).join("");
    return `<section><strong>${title}</strong> · ${n(here.bills.length, "bill")} · ${here.alerts.mode}${details}${here.alerts.details}
      ${more(bills, "bill", ", ")}
      ${follows.length ? "<br>Only here · " + follows.slice(0, 3).join("<br>Only here · ") : ""}
      ${more(follows, "follow", "<br>")}</section>`;
  };
  const listPage = (id) => {
    const c = C(), l = c.list(id);
    if (!l) return { html: `<div class="bl">${ui.empty({ icon: "list", title: "No such watch list", action: { label: "Watch lists", href: "#/lists", icon: "back" } })}</div>`, rail: "" };
    const seenAt = c.seenAt(id);
    const changed = l.keys.filter((k) => c.changed(id, k));
    const am = c.amendments().filter((a) => l.keys.includes(a.key));
    const mine = !!l.mine, lid = esc(id);
    const lsrc = ids(l.keys.slice(0, 60).map(c.ref), l.src);
    const sessions = [...new Set(l.keys.map((k) => { const b = c.bill(k); return b && b.session; }).filter(Boolean))].sort().reverse();
    const activeSess = sessions.includes(sessOf.get(id)) ? sessOf.get(id) : "all";
    const shownKeys = activeSess === "all" ? l.keys : l.keys.filter((k) => { const b = c.bill(k); return b && b.session === activeSess; });
    const bv = bfView(id), mv = muView(id), bfActive = bfOn(bv) || mv !== "all";
    const fKeys = (bfOn(bv) ? shownKeys.filter(bfKeep(c, bv)) : shownKeys).filter((k) => mv === "all" || muState(c, k) === mv);
    const lead = portal();
    const so = outcome(c, fKeys);
    const sessWord = sessions.length === 1 ? `${c.sessionShort(sessions[0]) || sessions[0]} session` : sessions.length ? `${sessions.length} sessions` : "";
    const w = c.canEditList(l), priv = c.scoped() && l.scope === "private";
    const canTrack = !!(c.canPublicTracker ? c.canPublicTracker(l) : (SG.can?.("public_tracker") && SG.canAdmin() && (!c.scoped() || l.scope === "team")));
    const moreItems = [
      ...(mine && w ? ["Rename", "Edit goals", ...(c.canLead(l) ? ["Team Leaders"] : [])] : []),
      ...(canTrack ? ["Public tracker"] : []),
      ...(mine && w ? ["Delete"] : []),
    ];
    const acts = [
      !w ? "" : ui.button("Add bills", { kind: l.keys.length ? "secondary" : "fill", size: "s", icon: "plus", cls: l.keys.length ? "cdl-addb" : "", attrs: `data-cd="add-bills" data-list="${lid}" aria-haspopup="dialog" title="Add bills"` }),
      can("reports") && (!lead || c.assigned(l)) && (l.keys.length || l.past.length) ? ui.button("Report", { kind: "fill", size: "s", icon: "report", href: `#/reports/new?kind=weekly&${c.assigned(l) ? "member=1&" : SG.sectionDelivery?.() ? "committee=1&" : ""}scope=${encodeURIComponent(id)}` }) : "",
      priv && SG.canWrite() ? ui.button("Promote to Team", { kind: "secondary", size: "s", icon: "share", attrs: `data-cd="promote" data-list="${lid}"` }) : "",
      /* a team leader sends the bills they may mark up (components/college.js canAsk) */
      !(SG.canWrite() || (c.canAsk && l.keys.some((k) => c.canAsk(k)))) || !can("feedback") || !l.keys.length || (SG.account && !(c.live && c.live() && c.canSend())) ? "" : ui.button("Send for review", { kind: "secondary", size: "s", icon: "share",
        attrs: `data-cd="send" data-list="${lid}" data-keys="${esc(l.keys.slice(0, 12).join(","))}" data-list-ask aria-haspopup="dialog"` }),
      (mine && w) || canTrack ? ui.button("", { kind: "secondary", size: "s", icon: "more", attrs: `data-cd="list-menu" data-list="${lid}" aria-haspopup="menu" aria-label="More: ${moreItems.join(", ")}"` }) : "",
    ].filter(Boolean);
    const kicker = `<span class="pg-kick-n" data-ui>${c.scoped() && mine ? (priv ? "Private list" : "Team list") : "Watch list"}</span><span class="pg-kick-i"${tag(lsrc)}>${n(l.keys.length, "bill")}</span>` +
      (sessWord ? `<span class="pg-kick-i"${tag(lsrc)}>${esc(sessWord)}</span>` : "");
    const rule = mine ? "" : l.rule_text ? `<span class="cdl-rule"${tag(l.src)}>${esc(l.rule_text)}</span>` : "";
    // The app's fallback change window isn't a visit by this reader.
    const since = l.keys.length && (changed.length || (SG.store.get("list_seen", {}) || {})[id] === seenAt) ? `<span class="cd-since"><span class="cd-since-t"${changed.length ? "" : ' data-src="setting:college"'}>${changed.length ? `<b data-ui>${n(changed.length, "bill")} changed</b> <span data-ui>since</span> ` : `<span data-ui>Last viewed</span> `}<span data-src="setting:college">${esc(SG.time.when(seenAt))}</span></span>` +
      (changed.length ? ui.button("Mark as seen", { kind: "quiet", size: "s", icon: "check", attrs: `data-cd="seen" data-list="${lid}"` }) : "") + `</span>` : "";
    /* W98C: a Team list's leads, the people emailed when a bill is added to it; an editor changes them in the Edit sheet */
    const leadEdit = c.canLead(l) ? `data-cd="edit-leads" data-list="${lid}" aria-haspopup="dialog"` : "";
    const leads = !(c.scoped() && mine && l.scope === "team") ? ""
      : l.leads.length ? `<span class="cdl-leads"><span class="cdl-leads-k" data-ui>${l.leads.length === 1 ? "Team Leader" : "Team Leaders"}</span>${c.leadSummary(l)}` +
        (leadEdit ? ui.button("Edit", { kind: "quiet", size: "s", attrs: `${leadEdit} aria-label="Edit the Team Leaders of ${esc(l.name)}"` }) : "") + `</span>`
        : leadEdit ? `<span class="cdl-leads">${ui.button("Add Team Leaders", { kind: "quiet", size: "s", icon: "team", attrs: leadEdit })}</span>` : "";
    /* synced recovery banner: lastRemoved rides on the list document so Add back survives reload and syncs across browsers */
    const removed = l.lastRemoved && c.bill(l.lastRemoved);
    const receipt = w && removed && !l.keys.includes(removed.key) && !l.past.includes(removed.key)
      ? `<div class="cd-removal" data-mark-scope><span${tag(l.src, removed.src)}>Removed ${esc(removed.id)} · ${esc(c.sessionShort(removed.session))}</span>` +
        ui.button("Add back", { kind: "secondary", size: "s", attrs: `data-cd="list-add" data-list="${lid}" data-key="${esc(removed.key)}"` }) + `</div>`
      : "";
    /* session chips when a list spans more than one session */
    const sessBar = sessions.length > 1
      ? `<div class="cdl-chips cdl-chips--sess" role="group" aria-label="Session">` +
        [{ v: "all", label: "All", count: l.keys.length }, ...sessions.map((s) => ({
          v: s, label: c.sessionShort(s) || s, count: l.keys.filter((k) => (c.bill(k) || {}).session === s).length,
        }))].map((x) => `<button type="button" class="cdl-chip" data-cdl-sess="${esc(x.v)}" aria-pressed="${activeSess === x.v}"${tag(lsrc)}>${esc(x.label)} <span>${x.count}</span></button>`).join("") + `</div>`
      : "";
    /* the bills, in the same row anatomy as amendment rows; each group shows five and Show all */
    /* W106O: what still needs markup leads (reopened first, then never marked up); what is done follows */
    const MU_RANK = { reopened: 0, open: 1, done: 2 };
    const muRank = (k) => { const m = c.markupOf ? c.markupOf(k) : null; return m ? MU_RANK[m.state] : 1; };
    const order = (keys) => [...keys].sort((a, b) => (muRank(a) - muRank(b)) || (c.changed(id, b) - c.changed(id, a)) || String(c.lastMoved(b) || "").localeCompare(String(c.lastMoved(a) || "")));
    const grp = (title, keys) => keys.length ? `<div class="cdl-grp"><div class="cdl-grp-h"><h3 data-ui>${esc(title)}</h3><span${tag(keys.slice(0, 30).map(c.ref))}>${n(keys.length, "bill")}</span></div>` +
      `<div class="cd-ams">${cut(order(keys).map((k) => ui.collegeBillRow(k, { list: l })), bfActive ? Infinity : 5)}</div></div>` : "";
    /* the list's bills from sessions Past sessions hides (core/sg.js), folded under one button */
    const past = l.past.length && !bfActive ? `<div class="cdl-grp cdl-grp--past"><div class="cd-ams">${cut(order(l.past).map((k) => ui.collegeBillRow(k, { list: l })), 0, `Show ${n(l.past.length, "bill")} from past sessions`)}</div></div>` : "";
    const bfHtml = muBar(c, l, shownKeys, mv) + (l.keys.length ? bfBar(c, l, bv, shownKeys, fKeys.length) : "");
    const allDone = mv === "open" && !bfOn(bv) && !fKeys.length;
    const bfNone = bfActive && !fKeys.length ? `<div class="cdl-empty-w cdl-bf-none">${ui.empty(allDone ? { icon: "check", title: "Every bill is marked up" } : { icon: "search", title: "No bills match these filters" })}` +
      `<div class="cdl-empty-act">${ui.button(allDone ? "Show all bills" : "Clear filters", { kind: "secondary", size: "s", attrs: "data-cdl-bclear" })}</div></div>` : "";
    const billsBody = (l.keys.length
      ? receipt + sessBar + bfHtml + bfNone + grp("In progress", so.open) + grp("Became law", so.act) + grp("Died in committee", so.committee) + grp("Died at sine die", so.sine) + grp("Withdrawn", so.wd)
      : receipt + `<div class="cdl-empty-w">${ui.empty({ icon: "list", title: l.past.length ? "No bills from this session yet" : "No bills on this list yet" })}` +
        (w ? `<div class="cdl-empty-act">${ui.button("Add bills", { kind: "fill", size: "s", icon: "plus", attrs: `data-cd="add-bills" data-list="${lid}" aria-haspopup="dialog"` })}</div>` : "") + `</div>`) + past;
    const allO = bfActive ? outcome(c, shownKeys) : so;
    const billsAside = shownKeys.length ? `<span${tag(lsrc)}>${n(shownKeys.length, "bill")}${allO.act.length ? ` · ${n(allO.act.length, "law")}` : ""}</span>` : "";
    const bills = sec("cdl-bills", "Bills", billsAside, billsBody) + (mine ? alsoSec(l) : "");
    const amShow = am.slice(0, 5);
    const amends = am.length && can("amendments") ? sec("cdl-amends", "Amendments", `<a class="cdl-aside-a" href="#/bills/amendments?list=${encodeURIComponent(id)}&range=all"${tag(am.slice(0, 40).map((a) => a.src))}>All ${am.length}</a>`,
      `<div class="cd-ams">${amShow.map((a) => ui.collegeAmendRow(a, { session: true, flagged: true, noFlag: true, bell: false, except: l.id })).join("")}</div>`) : "";
    const sugs = mine && (w || c.assigned(l)) ? (l.goals.length || l.keys.length >= 2 ? c.suggest(id) : []) : null;
    const sugg = sugs && (sugs.length || (w && l.dismissed?.length)) ? sec("cdl-sugg", "Suggested", `<span data-src="setting:college">${n(sugs.length, "bill")}</span>`, sugBody(c, l, sugs)) : "";
    const jumps = [{ id: "cdl-bills", label: "Bills" }, amends && { id: "cdl-amends", label: "Amendments" }, sugg && { id: "cdl-sugg", label: "Suggested" }].filter(Boolean);
    /* a sample list's rule sits under its title, so the rail's "What this list is for" is your own list's goals */
    const rail = standPanel(c, l) + (mine ? forPanel(c, l) + kwPanel(c, l) : "") + alertsPanel(c, l);
    const body = bills + amends + sugg;
    const sync = mine && SG.sync?.listStatus?.(id);
    const pending = sync?.pending && !sync.conflict
      ? '<span data-cdl-pending role="status">Tracking unconfirmed. Sync will retry.</span>' : "";
    const titleChanged = sync?.accountName && sync.accountName !== l.name;
    const goalsChanged = sync?.accountGoals && JSON.stringify(sync.accountGoals) !== JSON.stringify(l.goals);
    const coverage = sync?.accountAlerts && conflictAlerts(c, sync.accountAlerts, c.alerts(id));
    const version = (name, goals, bills, topics = [], alerts) => ({
      name: titleChanged && esc(name),
      goals: goalsChanged && (goals?.length ? goals.map(esc).join(" · ") : "No goals"),
      bills, topics, alerts,
    });
    const saved = coverage && version(sync.accountName, sync.accountGoals, sync.accountBills, sync.accountTopics, coverage.saved);
    const draft = coverage && version(l.name, l.goals, l.keys.concat(l.past), sync.draftTopics, coverage.draft);
    const conflict = sync?.conflict ? `<div class="cd-removal cdl-conflict" data-cdl-conflict data-ui role="status">
      <strong>This list changed on another device</strong>
      ${coverage ? conflictSide("Saved list", saved, draft) + conflictSide("Your draft", draft, saved) :
      "<span>You’re viewing your unsaved edits.</span>"}
      <div>${ui.button("Use saved list", { kind:"secondary", size:"s", attrs:'data-cdl-resolve="account"' })}
      ${w ? ui.button("Replace with my edits", { kind:"secondary", size:"s", attrs:'data-cdl-resolve="local"' }) : ""}</div>
    </div>` : "";
    return {
      html: ui.page({ title: l.name, titleSrc: l.src, titleAttrs: "data-nav-title", flag: mine ? null : "demo", kicker, facts: [pending, rule, since, leads],
        actions: acts.join(""), cls: "bl cd cd-b cd-one cdl", attrs: "data-mark-scope",
        body: conflict + (jumps.length > 1 ? jumpBar(jumps) : "") + body + `<div class="cd-rail-in">${rail}</div>` }),
      rail,
    };
  };
  SG.surface("lists", {
    routes: ["/lists", "/list/:id"],
    render(route, root) {
      if (!C() || !C().ready()) return missing(root, "Watch lists");
      const id = route.params && route.params.id;
      const q = route.query || {};
      /* a visit opens on the tab its link names, else the one picked last, else the list's own default */
      if (id && q.tab) picked.set(id, String(q.tab));
      if (id) { const t = q.tab || picked.get(id); if (t) tabOf.set(id, String(t)); else tabOf.delete(id); }
      /* a list opens from Today, the sidebar, Watch lists and bill pages, so its Back returns to wherever the reader was */
      /* W106O: in the portal a team leader's one list, or Watch lists, is where they start, so it has no Back */
      const home = SG.shell && typeof SG.shell.portalHome === "function" ? SG.shell.portalHome() : null;
      if (home) { if (id && home !== `#/list/${id}`) SG.shell.back("#/lists", { history: true }); }
      else if (SG.shell && SG.shell.back) SG.shell.back(id ? "#/lists" : "#/today", id ? { history: true } : undefined);
      const railBox = () => document.querySelector(".sg-rail[data-shell-rail]");
      let railLast = null;
      const paint = () => keepFocus([root, railBox()], () => {
        const p = id ? listPage(id) : listsPage();
        if (typeof p === "string") { root.innerHTML = p; ui.wire && ui.wire(root); if (SG.shell && SG.shell.rail) { railLast = null; SG.shell.rail(null); } return; }
        root.innerHTML = p.html;
        if (id) for (const row of root.querySelectorAll("#cdl-bills [data-bill-key]")) {
          const bill = C().bill(row.dataset.billKey);
          const caption = SG.db.plainCaption(bill);
          const link = row.querySelector(".cd-am-t");
          if (caption && link) {
            const bt = bill.title || "";
            if (link.title !== bt) link.title = bt;
            if (link.textContent !== caption) link.textContent = caption;
          }
        }
        ui.wire && ui.wire(root);
        if (!id && listsFilter) applyListsFilter(root);
        /* the rail is redrawn only when it changed, as on a bill page */
        if (SG.shell && SG.shell.rail && p.rail !== railLast) { railLast = p.rail; SG.shell.rail(p.rail || null); }
      });
      let unjump = () => {};
      const paintSort = () => {
        const c = C(), sortMode = c.sortMode ? c.sortMode() : "az";
        const ls = c.sortedLists ? c.sortedLists() : c.lists();
        const scoped = c.scoped(), teamLs = scoped ? ls.filter((l) => l.scope !== "private") : ls, privLs = scoped ? ls.filter((l) => l.scope === "private") : [];
        const teamBox = root.querySelector('[data-cdl-rows="team"]');
        if (!teamBox && teamLs.length) return false;
        root.querySelectorAll('.cdl-lbar [data-cd="sort-mode"]').forEach((b) => {
          const on = String(b.getAttribute("data-val") === sortMode);
          if (b.getAttribute("aria-pressed") !== on) b.setAttribute("aria-pressed", on);
        });
        ui.syncSegs && ui.syncSegs(root);
        if (teamBox) teamBox.innerHTML = teamLs.map((l) => listRowHtml(c, sortMode, l)).join("");
        const privBox = root.querySelector('[data-cdl-rows="priv"]');
        if (privBox) privBox.innerHTML = privLs.map((l) => listRowHtml(c, sortMode, l)).join("");
        if (listsFilter) applyListsFilter(root);
        return true;
      };
      const paintAll = (p) => {
        if (!id && p && p.what === "sort" && paintSort()) return;
        paint(); unjump(); unjump = wireJump(root);
      };
      paintAll();
      if (C().scoped()) C().loadTrackers();
      /* W106O: a list's rows say where each bill's outside review stands, so the requests are read here too */
      if (id && C().freshen) C().freshen();
      /* ?tab=bills|amendments|suggested: the old tabs are sections now, so the link lands on its section */
      const TAB_SEC = { bills: "cdl-bills", amendments: "cdl-amends", suggested: "cdl-sugg" };
      if (id && q.tab && TAB_SEC[q.tab] && q.tab !== "bills") setTimeout(() => { const s = root.querySelector(`#${TAB_SEC[q.tab]}`); if (s) s.scrollIntoView({ block: "start" }); }, 400);
      const onClick = (e) => {
        const resolution = e.target.closest("[data-cdl-resolve]");
        if (id && resolution) {
          SG.sync.resolveList(id, resolution.dataset.cdlResolve);
          return;
        }
        const importer = e.target.closest("[data-import-bills]");
        if (importer) { if (C().capGate && C().capGate(importer)) return; ui.openBillImport(importer); return; }
        const ag = e.target && e.target.closest ? e.target.closest("[data-cdl-agenda], [data-cdl-bclear]") : null;
        if (ag && root.contains(ag) && id) {
          e.preventDefault();
          if (ag.hasAttribute("data-cdl-bclear")) { bfOf.delete(id); muOf.delete(id); paintAll(); focusBf(); return; }
          const v = bfView(id); bfOf.set(id, { ...v, agenda: !v.agenda });
          paintAll();
          return;
        }
        const mu = e.target && e.target.closest ? e.target.closest("[data-cdl-mu]") : null;
        if (mu && root.contains(mu) && id) {
          e.preventDefault();
          muOf.set(id, mu.getAttribute("data-cdl-mu") || "all");
          paintAll();
          const again = root.querySelector(`[data-cdl-mu="${CSS.escape(muView(id))}"]`);
          if (again) { try { again.focus({ preventScroll: true }); } catch (x) { /* gone */ } }
          return;
        }
        const sb = e.target && e.target.closest ? e.target.closest("[data-cdl-sess]") : null;
        if (sb && root.contains(sb) && id) {
          e.preventDefault();
          sessOf.set(id, sb.getAttribute("data-cdl-sess") || "all");
          paintAll();
          return;
        }
        onRows(root, e);
      };
      /* the bill filter repaints after a short pause in typing, and the field keeps its focus and caret */
      let bfTimer = 0;
      const focusBf = (at) => {
        const inp = root.querySelector("[data-cdl-bq]");
        if (!inp) return;
        try { inp.focus({ preventScroll: true }); const p = at == null ? inp.value.length : at; inp.setSelectionRange(p, p); } catch (x) { /* gone */ }
      };
      const onBfChange = (e) => {
        const f = e.target && e.target.getAttribute && e.target.getAttribute("data-cdl-bf");
        if (!f || !id) return;
        bfOf.set(id, { ...bfView(id), [f]: e.target.value });
        paintAll();
      };
      const onInput = (e) => {
        if (e.target && e.target.hasAttribute("data-cdl-bq") && id) {
          const inp = e.target;
          clearTimeout(bfTimer);
          bfTimer = setTimeout(() => {
            const cur = root.querySelector("[data-cdl-bq]") || inp;
            const had = document.activeElement === cur, at = cur.selectionStart;
            bfOf.set(id, { ...bfView(id), q: cur.value });
            paintAll();
            if (had) focusBf(at);
          }, 160);
          return;
        }
        if (!e.target || !e.target.hasAttribute("data-cdl-filter")) return;
        listsFilter = e.target.value;
        applyListsFilter(root);
      };
      root.addEventListener("click", onClick);
      root.addEventListener("input", onInput);
      root.addEventListener("change", onBfChange);
      const off = live(paintAll);
      /* W106O: a bill marked done or reopened (here by Undo, or by a teammate), a new comment or an outside answer
         shows on its row at once */
      const quiet = () => { const a = document.activeElement; if (!(a && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) paintAll(); };
      const offMu = [SG.on("desk", quiet), SG.on("marks", quiet), SG.on("feedback", quiet)];
      if (id) offMu.push(SG.on("sync", () => {
        const status = SG.sync?.listStatus?.(id);
        if (!!root.querySelector("[data-cdl-pending], [data-cdl-conflict]") !== !!status?.pending ||
            !!root.querySelector("[data-cdl-conflict]") !== !!status?.conflict) quiet();
      }));
      const l = id ? C().list(id) : null;
      if (l && SG.shell && SG.shell.title) SG.shell.title(l.name, l.src);
      return { title: l ? l.name : "Watch lists", tab: "lists", cleanup() { clearTimeout(bfTimer); off(); offMu.forEach((x) => { try { x(); } catch (e) { /* gone */ } }); unjump(); root.removeEventListener("click", onClick); root.removeEventListener("input", onInput); root.removeEventListener("change", onBfChange); } };
    },
  });

  /* ================= #/reviews ================= */
  let rvFilter = "all";
  const rvBody = (list) => (list.length ? `<div class="cd-srs">${list.map((s) => ui.collegeSendRow(s)).join("")}</div>` : ui.empty({ icon: "share", title: "None here", body: "Send a bill for review from its page or a watch list." }));
  const rvLists = () => {
    const c = C(), all = c.sends();
    const st = (s) => c.sendState(s).tone;
    /* a partly answered request still waits; answered means every bill has an answer */
    const waiting = all.filter((s) => st(s) !== "done");
    const done = all.filter((s) => st(s) === "done");
    const unopened = all.filter((s) => !s.opened);
    const list = rvFilter === "waiting" ? waiting : rvFilter === "answered" ? done : all;
    return { all, waiting, done, unopened, list };
  };
  const rvPage = () => {
    const { all, waiting, done, unopened, list } = rvLists();
    const src = all.map((s) => s.src);
    return `<div class="bl cd cd-rvw" data-mark-scope><header class="bl-head">` +
      `<div class="bl-head-t"><h1 class="bl-title" data-nav-title data-ui>All outside reviews</h1>${flag()}</div>` +
      `<p class="bl-meta"><span${tag(src)}>${n(all.length, "request")} sent</span><span class="bl-dot" aria-hidden="true">·</span><span${tag(src)}>${done.length} answered</span>` +
      `<span class="bl-dot" aria-hidden="true">·</span><span${tag(src)}>${unopened.length} not opened</span></p></header>` +
      `<div class="bl-tools">${ui.seg([{ value: "all", label: `All ${all.length}` }, { value: "waiting", label: `Waiting ${waiting.length}` }, { value: "answered", label: `Answered ${done.length}` }], rvFilter, { name: "rv", segId: "rv-filter", aria: "Which requests", attrs: 'data-rv="f"' })}</div>` +
      `<div class="cd-rv-body" data-rv-body>${rvBody(list)}</div></div>`;
  };
  /* ---- signed in: the bills you sent for review, who has the link, and the comments that came back ---- */
  const RSTATE = { open: "Open", revoked: "Revoked", expired: "Ended" };
  /* the version a person reviews is a text, not a status: "Introduced" reads as "Introduced text" */
  const textLabel = (v) => (/\btext$/i.test(String(v).trim()) ? String(v).trim() : `${String(v).trim()} text`);
  const liveRow = (c, r) => {
    const k = c.rvKey(r), src = c.rvSrc(r), b = c.bill(k), F = SG.lane && SG.lane.feedback && SG.lane.feedback.previewUrl ? SG.lane.feedback : null;
    const title = (b && c.title(k)) || c.niceTitle(r.bill.title || "");
    const ppl = r.recipients.map((x) => {
      const st = x.status === "open" ? (x.opened_at ? `Opened ${c.rvDay(x.opened_at)}` : "Not opened yet") : RSTATE[x.status] || x.status;
      const tone = x.status !== "open" ? "new" : x.opened_at ? "open" : "new";
      return `<li class="cd-rvp"><span class="cd-rvp-e"${tag(src)}>${esc(x.email).replace("@", "<wbr>@")}</span><span class="cd-st cd-st--${tone}"${tag(src)}>${esc(st)}</span>` +
        (x.status === "open" ? `<span class="cd-rvp-acts">${ui.button("Copy review link", { kind: "quiet", size: "s", icon: "copy", attrs: `data-cd="rv-copy" data-link="${esc(x.link)}"` })}` +
          (F && b ? ui.button("Preview as reviewer", { kind: "quiet", size: "s", icon: "read", href: F.previewUrl(k, { note: r.note || "" }), attrs: 'target="_blank" rel="noopener"' }) : "") +
          (SG.canWrite() ? ui.button("Revoke link", { kind: "quiet", size: "s", icon: "x", attrs: `data-cd="rv-close" data-review="${esc(r.id)}" data-recipient="${esc(x.id)}"` }) : "") + `</span>` : "") + `</li>`;
    }).join("");
    const cs = r.comments || [];
    return `<article class="cd-sr cd-rv" data-mark-scope${tag(src)}><header class="cd-rv-h"><a class="cd-rv-no" href="${esc(b ? c.route(k) : "#/bills")}"${tag(b ? c.ref(k) : src)}>${esc(r.bill.bill_id)}</a>` +
      (title ? `<span class="cd-rv-t"${tag(b ? c.ref(k) : src)}>${esc(title)}</span>` : "") +
      (r.new_count ? `<span class="cd-rvc-new" data-ui>${r.new_count} new</span>` : "") + `</header>` +
      `<p class="cd-sr-meta"><span${tag(src)}>You sent ${esc(c.rvDay(r.created_at))}</span>` +
      (r.version_label ? `<span class="cd-dot" aria-hidden="true">·</span><span${tag(src)}>${esc(textLabel(r.version_label))}</span>` : "") +
      (r.email_sent ? `<span class="cd-dot" aria-hidden="true">·</span><span${tag(src)}>Emailed</span>` : "") + `</p>` +
      (r.note ? `<p class="cd-sr-note"${tag(src)}>${esc(r.note)}</p>` : "") +
      (r.question ? `<p class="cd-sr-note"${tag(src)}>${esc(r.question)}</p>` : "") +
      `<ul class="cd-rvps">${ppl}</ul>` +
      (cs.length ? `<h3 class="cd-h3" data-ui>Comments</h3><ul class="cd-rvcs">${cs.map((x) => ui.collegeComment(r, x)).join("")}</ul>` : `<p class="cd-sr-wait cd-rv-none" data-ui>No comments yet</p>`) +
      `</article>`;
  };
  const livePage = () => {
    const c = C(), RV = c.rv(), all = RV.items;
    const head = (meta) => `<div class="bl cd cd-rvw" data-mark-scope><header class="bl-head"><div class="bl-head-t"><h1 class="bl-title" data-nav-title data-ui>Bills sent for review</h1></div>${meta || ""}</header>`;
    if (RV.state === "none") return head() + `<p class="cd-foot" data-ui>Sending for review is not available right now.</p></div>`;
    if (RV.state === "err" && !all.length) return head() + `<p class="cd-foot" data-ui>${RV.code === "offline" ? "No connection. Your reviews show here when you are back online." : "Your reviews did not load. Try again in a minute."}</p></div>`;
    if (RV.state !== "ok" && !all.length) return head() + `<p class="cd-foot" data-ui>Loading your reviews</p></div>`;
    if (!all.length) return head() + ui.empty({ icon: "share", title: "Nothing sent for review yet", body: SG.sectionDelivery?.() ? "" : "Open a bill and choose Send for review. Comments come back here.", action: can("bills") ? { label: "Bills", href: "#/bills", icon: "doc" } : null }) + `</div>`;
    const src = all.map(c.rvSrc);
    const ncom = all.reduce((x, r) => x + (r.comment_count || 0), 0), nnew = all.reduce((x, r) => x + (r.new_count || 0), 0);
    const meta = `<p class="bl-meta"><span${tag(src)}>${n(all.length, "bill")} sent</span><span class="bl-dot" aria-hidden="true">·</span><span${tag(src)}>${n(ncom, "comment")}</span>` +
      (nnew ? `<span class="bl-dot" aria-hidden="true">·</span><span${tag(src)}>${nnew} new</span>` : "") + `</p>`;
    return head(meta) + `<div class="cd-srs">${all.map((r) => liveRow(c, r)).join("")}</div></div>`;
  };
  const liveReviews = (root) => {
    if (SG.shell && SG.shell.back) SG.shell.back("#/bills");
    const seen = new Set();
    const paint = () => {
      keepFocus(root, () => { root.innerHTML = livePage(); ui.wire && ui.wire(root); });
      /* the comments on screen are seen: tell the service once per visit; the New marks stay until the next visit */
      C().rv().items.filter((r) => r.new_count && !seen.has(r.id)).forEach((r) => { seen.add(r.id); C().markReviewSeen(r.id); });
    };
    C().loadReviews(true);
    paint();
    const off = live(paint);
    return { title: "Reviews", tab: "bills", cleanup() { off(); } };
  };
  SG.surface("reviews", {
    routes: ["/reviews"],
    render(route, root) {
      if (!C() || !C().ready()) return missing(root, "Outside reviews");
      if (C().live && C().live()) return liveReviews(root);
      if (SG.shell && SG.shell.back) SG.shell.back("#/lists");
      const paint = () => keepFocus(root, () => { root.innerHTML = rvPage(); ui.wire && ui.wire(root); });
      paint();
      const onClick = (e) => {
        const t = e.target && e.target.closest ? e.target.closest('[data-rv="f"]') : null;
        if (!t || !root.contains(t)) return;
        const next = t.getAttribute("data-val");
        if (rvFilter === next) return;
        rvFilter = next;
        const bodyEl = root.querySelector("[data-rv-body]");
        if (!bodyEl) { paint(); return; }
        root.querySelectorAll('[data-rv="f"]').forEach((b) => {
          const on = String(b.getAttribute("data-val") === rvFilter);
          if (b.getAttribute("aria-pressed") !== on) b.setAttribute("aria-pressed", on);
        });
        ui.syncSegs && ui.syncSegs(root);
        bodyEl.innerHTML = rvBody(rvLists().list);
        ui.wire && ui.wire(bodyEl);
      };
      root.addEventListener("click", onClick);
      const off = live(paint);
      return { title: "Outside reviews", tab: "lists", cleanup() { root.removeEventListener("click", onClick); off(); } };
    },
  });

  /* ================= the sidebar's one current place (P1-7) =================
     Progress marks Watch lists, and outside reviews marks Reviews. On one list the list's own
     sidebar row is the mark and Watch lists stands down, as a place does under a Following row. Runs after the shell
     has painted the route's marks. */
  const SIDE_PARENT = { progress: "lists", reviews: "feedback" };
  const markSide = () => {
    const side = document.querySelector(".sg-side");
    const rt = SG.parse ? SG.parse() : null;
    if (!side || !rt) return;
    const places = side.querySelectorAll(".sg-nav a[data-tab]");
    if (rt.name === "lists" && rt.params && rt.params.id) {
      const h = (location.hash || "").split("?")[0];
      const own = [...side.querySelectorAll("a[href][aria-current]")].some((a) => a.getAttribute("href") === h && !a.hasAttribute("data-tab"));
      if (own) places.forEach((el) => { if (el.dataset.tab === "lists") el.removeAttribute("aria-current"); });
      return;
    }
    const p = SIDE_PARENT[rt.name];
    if (!p) return;
    places.forEach((el) => { if (el.dataset.tab === p) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current"); });
  };
  SG.on("route", () => queueMicrotask(markSide));

  /* ================= #/guest/<id>: what the outside reviewer sees =================
     The bill reads on the document canvas (SG.doc.mount, read only) with its printed page and line numbers. The four
     answers sit in a slim bar under the page; the ask, the sender's note and the comment sit in the Comments panel, open
     beside the page on the desk. More than one bill: the Bill tool and the panel's list switch the text. A bill without
     built text offers its PDF in the page area instead. */
  const BTX = () => window.__BILLTEXT__ || {};
  /* a bill's built text as canvas lines, the Bill reader's own (SG.lane.bill.docText on the version it opens to, the
     newest one available at the clock): {text, keys, lines, src}, dressed with L.dressText so struck words read
     as struck. null when none is built */
  const gsText = (k) => {
    const BB = SG.lane && SG.lane.bills, L = SG.lane && SG.lane.bill, b = C().bill(k);
    const m = b && BB && L ? db(() => BB.textModel(b), null) : null;
    const v = m ? db(() => L.pickVersion(m, "latest"), null) : null;
    const D = v ? db(() => L.docText(m, v), null) : null;
    return D && D.lines.length ? { ...D, src: ids(v.src && v.src.length ? v.src : m.bill.ref).join(" ") || null } : null;
  };
  const ansId = (x) => x.toLowerCase().replace(/[^a-z]+/g, "-");
  /* the bottom bar: the four answers for the bill on the page, the count, and Comment (opens the Comments panel) */
  const gsBar = (s, cur, open) => {
    const c = C(), b = c.bill(cur), a = s.answers[cur] || {}, done = s.n >= s.keys.length;
    return `<p class="cd-gsd-q"><span id="cd-gsd-q" data-ui>Your answer${s.keys.length > 1 ? `, <span class="cd-gsd-id">${esc(b ? b.id : cur)}</span>` : ""}</span> ${flag()}</p>` +
      `<div class="cd-ansg cd-gsd-ans" role="radiogroup" aria-labelledby="cd-gsd-q">${c.ANSWERS.map((x) => `<button type="button" class="cd-ansb cd-ans--${ansId(x)}" role="radio" aria-checked="${a.a === x}" data-gs="answer" data-key="${esc(cur)}" data-val="${esc(x)}"${a.a === x ? tag(s.src) : " data-ui"}><span class="cd-ansb-ok" aria-hidden="true">${ui.icon("check")}</span><span>${esc(x)}</span></button>`).join("")}</div>` +
      `<p class="cd-gs-done cd-gsd-n" data-gs-done${tag(s.src)}>${done ? `<span class="cd-gs-ok" aria-hidden="true">${ui.icon("check")}</span><span>Sent back</span>` : `<span>${s.n} of ${s.keys.length} answered</span>`}</p>` +
      ui.button(a.c ? "Comment (1)" : "Comment", { kind: "quiet", size: "s", icon: "comment", cls: "cd-gsd-c sg-clip", attrs: `data-gs-open aria-pressed="${open ? "true" : "false"}"` });
  };
  /* the Comments panel: the ask, the comment on the bill on the page, the sender's note and the bill list */
  const gsPanel = (s, cur) => {
    const c = C(), r = s.reviewer || {}, f = s.from || {}, o = (window.__COLLEGE__ || {}).org || {}, org = SG.db.team && SG.db.team.firm;
    const done = s.n >= s.keys.length, k = cur, b = c.bill(k), a = s.answers[k] || {};
    const i = s.keys.indexOf(k);
    const bills = s.keys.length > 1 ? `<div class="cd-gsp-sec"><p class="cd-h3" data-ui>Bills</p><ul class="cd-gsp-bills">` + s.keys.map((x) => {
      const bx = c.bill(x), ax = s.answers[x] || {};
      return `<li><button type="button" class="cd-gsp-bill sg-clip" data-gs-bill="${esc(x)}"${x === k ? ' aria-current="true"' : ""}${tag(bx && bx.src)}>` +
        `<span class="cd-gsp-bill-no">${esc(bx ? bx.id : x)}</span><span class="cd-gsp-bill-a"${ax.a ? tag(s.src) : " data-ui"}>${esc(ax.a || "No answer yet")}</span></button></li>`;
    }).join("") + `</ul></div>` : "";
    return `<div class="cd-gsp" data-mark-scope>` +
      `<div class="cd-gsp-sec cd-gsp-ask"><p class="cd-gsp-org"><span${tag(o.src)}>${esc(o.name || (org && org.name) || "")}</span>${flag()}</p>` +
      `<p class="cd-gsp-from"><span${tag(s.src)}>From ${esc(f.name || "the government relations team")}, for ${esc(r.name || "")}${r.office ? `, ${esc(r.office)}` : ""}</span></p>` +
      `<p class="cd-gs-due"><span class="cd-gs-due-l" data-ui>Answer by</span> <span${tag(s.src)}>${esc(SG.time.long ? SG.time.long(s.due) : SG.time.date(s.due))}</span></p></div>` +
      (s.note ? `<div class="cd-gsp-sec"><p class="cd-h3" data-ui>Note from ${esc(f.name || "the team")}</p><blockquote class="cd-gs-note"${tag(s.src)}>${esc(s.note)}</blockquote></div>` : "") +
      `<label class="cd-fl cd-gsp-sec"><span class="cd-h3" data-ui>Comment${s.keys.length > 1 ? ` on ${esc(b ? b.id : k)}` : ""}</span><textarea class="sg-textarea" rows="4" data-gs-c="${esc(k)}" placeholder="What should change, and why"${a.c ? tag(s.src) : ""}>${esc(a.c || "")}</textarea></label>` +
      (i > -1 && i < s.keys.length - 1 && a.a ? `<p class="cd-gsp-next">${ui.button(`Review ${(c.bill(s.keys[i + 1]) || {}).id || s.keys[i + 1]}`, { kind: "secondary", size: "s", cls: "sg-clip", attrs: `data-gs-bill="${esc(s.keys[i + 1])}"` })}</p>` : "") +
      bills +
      (done ? `<p class="cd-gs-done cd-gsp-sec"${tag(s.src)}><span class="cd-gs-ok" aria-hidden="true">${ui.icon("check")}</span><span>Sent back to ${esc(f.name || "the team")}${s.answered ? `, ${esc(SG.time.when(s.answered))}` : ""}</span></p>` : "") + `</div>`;
  };
  /* a bill with no built text: its PDF, in the page area */
  const gsNoText = (k) => {
    const c = C(), b = c.bill(k), pdf = c.actPdf(k) || c.pdf(k);
    return ui.empty({ icon: "doc", title: `${b ? b.id : k} text is not built here`, body: pdf ? "" : "Its text has not been posted yet.",
      action: pdf ? { label: "Read the bill (PDF)", href: pdf, icon: "doc-out", attrs: 'target="_blank" rel="noopener"' } : null });
  };
  SG.surface("guest", {
    routes: ["/guest/:id"],
    render(route, root) {
      if (!C() || !C().ready()) return missing(root, "Guest review");
      const id = route.params && route.params.id;
      const s0 = C().send(id);
      const closedHtml = (s) => `<div class="cd-gs">${ui.empty({ icon: "link", title: s ? "This review link was closed" : "This review link is not open", body: s ? "The sender closed it. Ask them for a new link." : "It may have been withdrawn, or it was sent after the day shown here. Check All outside reviews.", action: { label: "All outside reviews", href: "#/reviews", icon: "share" } })}</div>`;
      if (!s0 || s0.revoked) {
        root.innerHTML = closedHtml(s0);
        return { title: "Guest review", tab: "team", chrome: "none" };
      }
      C().open(id);
      const c = C(), BB = SG.lane && SG.lane.bills;
      const q = (route.query && route.query.bill) || "";
      let cur = s0.keys.includes(q) ? q : s0.keys.find((k) => !(s0.answers[k] || {}).a) || s0.keys[0];
      root.innerHTML = `<div class="cd-gsd" data-gs-page="${esc(id)}"><div class="cd-gsd-doc" data-gs-doc></div>` +
        `<div class="cd-gsd-bar" data-gs-bar data-mark-scope></div></div>`;
      const barEl = root.querySelector("[data-gs-bar]");
      const host = root.querySelector("[data-gs-doc]");
      const nameOf = (k) => { const b = c.bill(k); return `${b ? b.id : k}: ${c.title(k)}`; };
      const metaOf = (k) => { const st = c.stage(k), v = c.version(k); return [c.sessionShort(k.split(":")[0]), v ? v.label : st ? st.text : "Filed"].filter(Boolean).join(", "); };
      /* the title and meta are the bill's record: its number and title, session, stage and version */
      const srcOf = (k) => ids(c.bill(k), c.stage(k), c.version(k), c.ref(k));
      let shell = null, alive = true, shut = false;
      const failed = new Set();
      /* the send as it is now: once the sender revokes it, nothing more is written and the page shows the closed line */
      const openSend = () => {
        const s = C().send(id);
        if (s && !s.revoked) return s;
        if (!shut) {
          shut = true;
          queueMicrotask(() => { if (!alive) return; if (shell) shell.destroy(); shell = null; root.innerHTML = closedHtml(s); });
        }
        return null;
      };
      /* a comment saves 300ms after the last key; a redraw or leaving the page saves it first */
      let timer = 0, pending = null;
      const flush = () => {
        clearTimeout(timer);
        if (!pending) return;
        const { k, val } = pending;
        pending = null;
        if (!openSend()) return;
        const all = SG.store.get("review_answers", {}) || {};
        const l = all[id] || { answers: {} };
        l.answers = l.answers || {};
        l.answers[k] = { ...(l.answers[k] || {}), c: val };
        all[id] = l;
        SG.store.set("review_answers", all);
        if (shell) { paintBar(); badge(); }
      };
      const panelBody = (h) => {
        flush();
        const s = openSend();
        if (!s) return;
        keepFocus(h, () => { h.innerHTML = gsPanel(s, cur); });
      };
      shell = SG.doc.mount(host, {
        title: nameOf(cur), meta: metaOf(cur), src: srcOf(cur), mode: "read", level: 1, label: `${(c.bill(cur) || {}).id || cur} text`,
        back: { href: "#/reviews", label: "Back to reviews" },
        tools: s0.keys.length > 1 ? [{ id: "bill", label: "Bill", kind: "select", value: cur, src: ids(...s0.keys.map((k) => c.bill(k))),
          options: s0.keys.map((k) => ({ value: k, label: (c.bill(k) || {}).id || k })), run: (v) => pick(v) }] : [],
        panels: [{ id: "comments", label: "Comments", icon: "comment", render: panelBody, badge: () => { const s = C().send(id); return s ? s.keys.filter((k) => (s.answers[k] || {}).c).length : 0; } }],
      });
      shell.el.setAttribute("data-mark-scope", "");
      const main = shell.el.querySelector("[data-doc-scroll]");
      const showText = (k) => {
        const t = gsText(k);
        const old = main.querySelector(".cd-gsd-none");
        if (old) old.remove();
        shell.canvas.el.hidden = !t;
        if (t) {
          shell.canvas.setText(t.text, { lineKey: t.keys });
          SG.lane.bill.dressText(shell.canvas, t);
          if (t.src) shell.canvas.el.setAttribute("data-src", t.src); else shell.canvas.el.removeAttribute("data-src");
          main.scrollTop = 0;
          return;
        }
        const b = c.bill(k);
        if (b && BB && db(() => BB.hasText(b), false) && !BTX()[k] && !failed.has(k)) {
          main.insertAdjacentHTML("beforeend", `<div class="cd-gsd-none cd-gsd-wait" aria-busy="true"></div>`);
          const again = () => { if (!gsText(k)) failed.add(k); if (cur === k && shell) showText(k); };
          BB.loadText(b).then(again, again);
          return;
        }
        main.insertAdjacentHTML("beforeend", `<div class="cd-gsd-none">${gsNoText(k)}</div>`);
      };
      const paintBar = () => { const s = C().send(id); if (s) keepFocus(barEl, () => { barEl.innerHTML = gsBar(s, cur, shell.panel.current() === "comments"); }); };
      const badge = () => { const s = C().send(id); if (s) shell.setBadge("comments", s.keys.filter((k) => (s.answers[k] || {}).c).length); };
      const pick = (k) => {
        if (!k || k === cur || !s0.keys.includes(k)) return;
        cur = k;
        shell.bar.setTitle(nameOf(k));
        shell.bar.setMeta(metaOf(k));
        shell.bar.setSrc(srcOf(k));
        shell.bar.setTool("bill", { value: k });
        showText(k);
        shell.panel.refresh("comments");
        paintBar();
      };
      showText(cur);
      /* the desk opens Comments beside the page; narrower, the page keeps the width and Comment opens it */
      const offPanel = shell.panel.onChange(() => paintBar());
      if (host.clientWidth >= 1176) shell.panel.open("comments");
      paintBar();
      const onClick = (e) => {
        const t = e.target && e.target.closest ? e.target.closest('[data-gs="answer"], [data-gs-bill], [data-gs-open]') : null;
        if (!t || !root.contains(t)) return;
        e.preventDefault();
        if (t.hasAttribute("data-gs-open")) { if (shell.panel.current() === "comments") shell.panel.close(); else shell.panel.open("comments"); return; }
        if (t.hasAttribute("data-gs-bill")) { pick(t.getAttribute("data-gs-bill")); return; }
        if (!openSend()) return;
        C().answer(id, t.getAttribute("data-key"), { a: t.getAttribute("data-val") });
      };
      const onInput = (e) => {
        const k = e.target && e.target.getAttribute && e.target.getAttribute("data-gs-c");
        if (!k) return;
        clearTimeout(timer);
        pending = { k, val: e.target.value };
        timer = setTimeout(flush, 300);
      };
      root.addEventListener("click", onClick);
      root.addEventListener("input", onInput);
      const offs = [offPanel, SG.on("college", (p) => { if (p && p.what === "sends" && shell && openSend()) { shell.panel.refresh("comments"); paintBar(); badge(); } })];
      return {
        title: "Guest review", tab: "team", chrome: "none",
        cleanup() { flush(); alive = false; root.removeEventListener("click", onClick); root.removeEventListener("input", onInput); offs.forEach((f) => f()); if (shell) shell.destroy(); shell = null; },
      };
    },
  });
})();
