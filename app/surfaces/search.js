/* #/search: one field over the record, the scopes, results drawn in place. Rows and the search itself come from
   components/ask.js (the palette's lane). Query: ?s= (the field, prefilled) and ?scope=.
   #/ask was the earlier address of this page; an old link lands here with its words and scope kept. */
(function () {
  "use strict";
  const SG = window.SG;
  if (!SG || !SG.surface) return;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const lane = () => (SG.lane && SG.lane.ask) || null;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const SCOPE_KEY = { bills: "bills", people: "people", committees: "committees", said: "hearings" };
  const scopeOn = (id) => !SCOPE_KEY[id] || can(SCOPE_KEY[id]);

  /* W32D: on the page the scopes are an underline tab bar (the palette keeps its chips, components/ask.js). The same
     radios, hrefs and data-ask-scope as ui.askScopes, so the click handling and showChip work unchanged */
  const pageScopes = (cur = "all") => {
    const L = lane();
    const scopes = (L && L.scopes) || [];
    if (!scopes.length) return ui.askScopes(cur);
    return `<div class="ask-scopes askp-tabs" role="radiogroup" aria-label="Search in">` +
      scopes.map((sc) => `<a class="askp-tab" href="#/search?scope=${esc(sc.id)}" role="radio" aria-checked="${sc.id === cur}" data-ask-scope="${esc(sc.id)}">${esc(sc.label)}</a>`).join("") +
      `</div>`;
  };
  const searchBlock = (s, scope) =>
    `<div class="ask-search" data-ask-search>` +
    `<label class="ask-field ask-field--search">${ui.icon("search")}<input type="search" data-ask-s enterkeyhint="search" autocomplete="off" spellcheck="false" ` +
    `aria-label="Search the record" placeholder="Bills, people, words said" value="${esc(s || "")}"></label>` +
    `<div class="ask-bar" data-ask-bar>${pageScopes(scope)}</div><div class="ask-res" data-ask-res aria-live="polite"></div></div>`;
  /* F-124: a search that names the Arkansas Code ("26-51", "Title 26", "§ 26-51-201", "A.C.A. 19-11-265") leads with
     the bills that cite it (SG.db.billsByCode), each row cued with the section it matched. The other sessions' text
     loads on the first such search (the text search loads the same); more() draws again once it is in */
  const CODE_MAX = 40;
  const flat = (...xs) => [...new Set(xs.flat(Infinity).filter(Boolean))];
  const codeGroup = (s, scope, more) => {
    if ((scope !== "all" && scope !== "bills") || !can("bills") || !SG.db || typeof SG.db.codeQuery !== "function") return null;
    const Q = SG.db.codeQuery(s);
    if (!Q) return null;
    if (more && !SG.db.codeIndexReady()) more();
    const BC = SG.lane && SG.lane.bills;
    const hits = SG.db.billsByCode(Q);
    const rows = hits.slice(0, CODE_MAX).map((h) => {
      const c0 = h.cites[0], extra = h.cites.length - 1;
      const cue = `<span class="ask-code" data-code-cue="${esc(c0.key)}">${esc(c0.cite.replace(/ /g, "\u00a0"))}` +
        (c0.action_verb ? `<span class="ask-code-v">\u00a0${esc(c0.action_verb)}</span>` : "") + (extra > 0 ? `<span class="ask-code-v">\u00a0+${extra}</span>` : "") + `</span>`;
      const ses = !h.replay && BC && BC.session ? BC.session(h.session) : null;
      return { kind: "bill", ref: h.ref, route: h.route, title: h.id, titleSrc: h.title_src,
        sub: [{ html: cue, src: flat(h.cites.map((c) => c.src)) }, h.title ? { text: h.title, src: h.title_src } : null, ses && ses.short ? { text: ses.short, src: h.title_src } : null].filter(Boolean),
        src: h.src };
    });
    return { Q, rows, total: hits.length };
  };
  const pageResults = (s, scope, more) => {
    const L = lane();
    const options = { box: false, overview: !SG.aiPolicy.hideSummaries(), past: true };
    if (String(s || "").trim()) {
      const res = L.search(s, { scope });
      const cg = codeGroup(s, scope, more);
      if (cg && cg.rows.length) {
        const refs = new Set(cg.rows.map((r) => r.ref));
        res.groups = [{ id: "code", label: `Bills citing ${cg.Q.label}`, rows: cg.rows, note: cg.total > CODE_MAX ? `Showing ${CODE_MAX} of ${cg.total}. Add a chapter or section to narrow it.` : null },
          ...(res.groups || []).map((g) => ({ ...g, rows: g.rows.filter((r) => !(r.kind === "bill" && refs.has(r.ref))) }))];
        res.empty = null;
      }
      return ui.askResults(res, options);
    }
    if (scope && scope !== "all") return ui.askResults(L.search("", { scope }), options);
    /* the members' directory walled off: no "Most quoted" list */
    if (!can("people")) return "";
    /* empty: the members with the most moments on video */
    const dir = L.directory();
    const top = dir.slice(0, 8);
    /* only the members: the "All people" shortcut would sit on top of the list and repeat the "See all" row under it */
    const rows = L.search("", { scope: "people" }).groups.filter((g) => g.id !== "actions").flatMap((g) => g.rows).slice(0, top.length);
    if (dir.length > top.length) rows.push({ kind: "more", scope: "people", route: "#/search?scope=people", title: `See all ${dir.length} members with moments`, titleSrc: dir.flatMap((d) => d.moments.map((m) => m.id)), src: [] });
    return ui.askResults({ groups: [{ id: "most", label: L.MOST || "Most quoted this week", rows }] }, options);
  };

  SG.surface("search", {
    routes: ["/search", "/ask"],
    render(route, root) {
      const q = route.query || {};
      /* an old #/ask link: its search words (s, or the question it asked) and its scope carry over */
      if (route.path === "/ask") {
        const p = new URLSearchParams();
        const s = q.s || (q.q && !/^(gen:)?ask-/.test(q.q) ? q.q : "");
        if (s) p.set("s", s);
        if (q.scope) p.set("scope", q.scope);
        const ps = p.toString();
        history.replaceState(history.state, "", `${location.pathname}${location.search}#/search${ps ? `?${ps}` : ""}`);
        Object.assign(q, { s, scope: q.scope });
      }
      const L = lane();
      if (!L) { root.innerHTML = ui.empty({ icon: "search", title: "Search the record", body: "Search is still loading. Try again in a moment." }); return { title: "Search", tab: "search" }; }
      /* a scope walled off for this org (its chip is gone) opens on All */
      let scope = q.scope && scopeOn(q.scope) ? q.scope : "all";
      root.innerHTML = `<div class="ask ask--home askp" data-mark-scope>` +
        `<header class="askp-head"><h1 class="askp-title" data-nav-title data-ui>Search the record</h1></header>` +
        `<section class="askp-sec ask-sec--search" id="ask-search">${searchBlock(q.s ?? q.q, scope)}</section><div data-rail-fold></div></div>`;
      if (SG.shell && SG.shell.rail) SG.shell.rail("");
      const field = () => root.querySelector("[data-ask-s]");
      let relStop = () => {};
      let gone = false, codeLoading = false;
      const moreCode = () => {
        if (codeLoading) return;
        codeLoading = true;
        SG.db.codeIndexLoad().then((ok) => { if (ok && !gone) drawResults(); }, () => {}).finally(() => { codeLoading = false; });
      };
      const drawResults = () => {
        const box = root.querySelector("[data-ask-res]");
        if (!box) return;
        const f = field();
        box.innerHTML = pageResults(f ? f.value : "", scope, moreCode);
        relStop();
        const L1 = lane();
        if (L1 && L1.relatedInto && f && f.value.trim()) relStop = L1.relatedInto(box, f.value, { scope, id: "askp", box: false, limit: 20 });
        const bar = root.querySelector("[data-ask-bar]");
        if (bar && bar.dataset.on !== scope) {
          const was = bar.firstElementChild ? bar.firstElementChild.scrollLeft : 0;
          bar.innerHTML = pageScopes(scope);
          bar.dataset.on = scope;
          if (bar.firstElementChild) { bar.firstElementChild.scrollLeft = was; if (L1 && L1.showChip) L1.showChip(bar.firstElementChild); }
        }
      };
      const keepAddress = () => {
        const params = new URLSearchParams(location.hash.split("?")[1]);
        params.delete("q");
        const text = field().value;
        if (text) params.set("s", text); else params.delete("s");
        if (scope === "all") params.delete("scope"); else params.set("scope", scope);
        const next = "#/search" + (params.size ? "?" + params : "");
        if (next === location.hash) return;
        try { history.replaceState(history.state, "", next); SG._current = next; } catch (e) { /* history unavailable */ }
      };
      const setScope = (s) => {
        if (!scopeOn(s)) return;
        scope = s;
        keepAddress();
        drawResults();
        const f = field();
        if (f) try { f.focus({ preventScroll: true }); } catch (e) { /* detached */ }
      };
      const onInput = (e) => {
        if (!e.target.matches("[data-ask-s]")) return;
        keepAddress();
        drawResults();
      };
      const onClick = (e) => {
        const t = e.target;
        if (!t || !t.closest) return;
        const sc = t.closest("[data-ask-scope]");
        if (sc && root.contains(sc) && sc.closest("[data-ask-search]")) {
          e.preventDefault();
          setScope(sc.getAttribute("data-ask-scope"));
          return;
        }
        /* matches in the sessions Past sessions hides: turn it on and search again in place (core/sg.js) */
        if (t.closest("[data-ask-past]") && root.contains(t)) {
          e.preventDefault();
          SG.store.set("past_sessions", true);
          drawResults();
          const f = field();
          if (f) try { f.focus({ preventScroll: true }); } catch (err) { /* detached */ }
          return;
        }
        const act = t.closest("[data-ask-act]");
        if (act && root.contains(act)) {
          const kind = act.getAttribute("data-ask-act"), ref = act.getAttribute("data-ref");
          if (kind === "follow" && SG.actions && SG.actions.follow) { e.preventDefault(); if (window.SG.native && SG.native.haptic) SG.native.haptic("light"); SG.actions.follow(ref, "All", { from: act }); return; }
          if (kind === "clip" && can("clips") && SG.actions && SG.actions.clip) { e.preventDefault(); SG.actions.clip(ref, { from: act }); }
        }
      };
      const onKey = (e) => {
        if (e.key !== "Enter" || !e.target || !e.target.matches || !e.target.matches("[data-ask-s]")) return;
        const first = root.querySelector("[data-ask-res] .ask-opt");
        if (!first) return;
        e.preventDefault();
        const href = first.getAttribute("href");
        if (/^https:\/\//.test(href)) window.open(href, "_blank", "noopener"); else SG.go(href);
      };
      root.addEventListener("input", onInput);
      root.addEventListener("click", onClick);
      root.addEventListener("keydown", onKey);
      drawResults();
      let minute = Math.floor(SG.clock.now() / 60000);
      const offs = [
        SG.on("tick", (e) => {
          const m = Math.floor(((e && e.now) || SG.clock.now()) / 60000);
          if (m === minute) return;
          minute = m;
          drawResults();
        }),
        SG.on("follows", () => drawResults()),
        SG.on("ai-policy", drawResults),
      ];
      const cleanup = () => {
        gone = true;
        relStop();
        offs.forEach((off) => { try { off(); } catch (e) { /* gone */ } });
        root.removeEventListener("input", onInput);
        root.removeEventListener("click", onClick);
        root.removeEventListener("keydown", onKey);
      };
      return { title: "Search", tab: "search", cleanup };
    },
  });
})();
