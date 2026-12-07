/* #/open/bill/:number?session=2026F and #/open/member/:slug: older links that need a lookup before they can open a page.

   Alert emails and bookmarks from before StateGov name a bill by its number and session (/bills/HB1001?session=2026F)
   and a legislator by a name slug (/member/jane-doe). scripts/deploy/vercel.json sends those paths here through
   /?go= (core/shell.js), and this page swaps itself for the bill's or the member's own page, so Back skips it.
   When StateGov does not have the bill or the member, it says so in one line and never opens a different record. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("open:", e && e.message); return fallback; }
  };

  const SESSION = /^(\d{4})(R|F|S(\d+))$/;
  const ORD = ["", "First", "Second", "Third", "Fourth", "Fifth", "Sixth"];
  /* "2027R" reads "2027 Regular Session", "2026S1" "2026 First Extraordinary Session" */
  const sessionName = (code) => {
    const m = SESSION.exec(code || "");
    if (!m) return "";
    if (m[3]) return `${m[1]} ${ORD[+m[3]] || ""} Extraordinary Session`.replace(/\s+/g, " ");
    return `${m[1]} ${m[2] === "R" ? "Regular" : "Fiscal"} Session`;
  };
  /* "hb 01085", "HB%201085" and "HB1085" are one bill number */
  const billNumber = (raw) => {
    const m = /^([A-Z]{2,4})0*(\d{1,5})$/.exec(String(raw || "").toUpperCase().replace(/\s+/g, ""));
    return m ? `${m[1]}${m[2]}` : null;
  };
  /* the Legislature's own page for a bill (biennium = the odd year that opens it) */
  const arkleg = (num, code) => {
    const m = SESSION.exec(code || "");
    if (!m) return null;
    const y = +m[1], bi = y % 2 ? y : y - 1;
    return `https://www.arkleg.state.ar.us/Bills/Detail?id=${encodeURIComponent(num)}&ddBienniumSession=${bi}%2F${code}`;
  };
  /* a name the way older links spelled it: lower case, no accents, titles, suffixes or punctuation, words joined by - */
  const nameSlug = (name) => String(name || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/^(?:senator|sen\.|representative|rep\.)\s+/, "").replace(/,?\s+(?:jr|sr|ii|iii|iv)\.?$/, "")
    .replace(/[^a-z\s-]/g, "").replace(/\s+/g, " ").trim().replace(/\s+/g, "-");

  const go = (hash) => { location.replace(hash); return { title: "Opening", tab: "today" }; };

  const findBill = (num, session) => {
    const BB = SG.lane && SG.lane.bills;
    if (!BB) return null;
    const shown = (b) => !!b && (BB.shown ? BB.shown(b) : BB.all().includes(b));
    if (session) { const b = BB.get(`${session}:${num}`); return shown(b) ? b : null; }
    /* no session named: the replay's own session first, then the latest session that has this number */
    const own = BB.get(num);
    if (shown(own)) return own;
    return BB.all().filter((b) => b.id === num).sort((a, b) => String(b.filed || "").localeCompare(String(a.filed || "")))[0] || null;
  };

  const findMember = (slug) => {
    const direct = db(() => SG.db.person(slug), null);
    if (direct) return direct;
    const want = nameSlug(String(slug).replace(/-/g, " "));
    const hits = db(() => SG.db.people(), []).filter((p) => nameSlug(p.name) === want);
    return hits.length === 1 ? hits[0] : null;
  };

  SG.surface("open", {
    routes: ["/open/bill/:number", "/open/member/:slug"],
    render(route, root) {
      const p = route.params || {};
      if (/^\/open\/bill\//.test(route.path)) {
        const num = billNumber(p.number);
        const q = String((route.query && route.query.session) || "").toUpperCase();
        const session = SESSION.test(q) ? q : null;
        const b = num ? findBill(num, session) : null;
        if (b) return go(SG.lane.bills.route(b));
        const where = session ? ` from the ${sessionName(session)}` : "";
        const link = num && session ? arkleg(num, session) : null;
        root.innerHTML = `<div class="bill">` + ui.empty({
          icon: "doc",
          title: num ? `${num} is not in StateGov yet` : "Bill not found",
          body: num ? `StateGov does not have ${num}${where} in its record yet.${link ? " The Legislature's page has the bill and its text." : can("bills") ? " Find it in Bills." : ""}` : "This link does not name a bill. Find it in Bills.",
          action: link ? { label: "Open the Legislature's page", href: link, icon: "doc" } : can("bills") ? { label: "Bills", href: "#/bills", icon: "doc" } : null,
        }) + `</div>`;
        if (SG.shell && typeof SG.shell.back === "function") SG.shell.back("#/bills");
        return { title: num || "Bill", tab: "bills" };
      }
      const m = findMember(p.slug);
      if (m && m.route) return go(m.route);
      root.innerHTML = `<div class="people-page">` +
        ui.empty({ icon: "person", title: "Member not found", body: "No legislator in StateGov matches that link.", action: { label: "Back to Today", href: "#/today" } }) + `</div>`;
      if (SG.shell && typeof SG.shell.back === "function") SG.shell.back("#/today");
      return { title: "Legislator", tab: "today" };
    },
  });
})();
