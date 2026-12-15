/* #/desk: the organization's review desk, set up. W106F: the old #/bills/desk address goes to #/reviews, where the
   review work lives; the setup stays here, reached from the section sheet. The auto-routing rules (a subject, Arkansas Code title or
   keyword routes a bill to a section or an analyst), the organization's sections (the list a reviewer refers bills to),
   and the session the desk reads. An admin of the organization changes sections and the session here and each change
   saves at once; every other member reads them. The desk itself lives on the platform (SG.lane.desk,
   components/review-desk.js). Signed out, the page asks to sign in and keeps the routing rules, which live on the device.
   Last-digit lanes (who reads which bill numbers) show only for an organization with digit_lanes on.

   #/bills/sections: the section sheet, one week's referred and proposed bills per section (see sheetPage below). */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const K = () => SG.lane && SG.lane.desk;
  const B = () => SG.lane && SG.lane.bills;
  const tag = (...xs) => { const l = ui.ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const SESSIONS = ["2027R", "2028F"];
  const sessionName = (code) => {
    const m = /^(\d{4})(R|F|S\d*)$/.exec(String(code || ""));
    return m ? `${m[1]} ${m[2] === "R" ? "regular" : m[2] === "F" ? "fiscal" : "extraordinary"} session` : code;
  };

  const wrapPage = (inner) => `<div class="bl rdk" data-mark-scope>${inner}</div>`;
  /* B's page frame: the kicker names the desk, the title is the page's name, the actions are its other pages */
  const header = (k, sub, title = "Review desk", body = "", cls = "") => {
    if (title === "Section sheet") return ui.page({ title, titleAttrs: "data-nav-title", cls: "rdk-head", kicker: sub,
      actions: ui.button("Reports", { kind: "quiet", size: "s", icon: "report", href: "#/reports" }) });
    const acts = k && k.live() ? (title === "Section sheet" ? "" : ui.button("Section sheet", { kind: "quiet", size: "s", icon: "doc", href: "#/bills/sections", cls: "bl-rep-btn" })) +
      ui.button("Reports", { kind: "quiet", size: "s", icon: "report", href: "#/reports", cls: `bl-rep-btn${title === "Section sheet" ? "" : " bl-rep-btn--next"}` }) : "";
    return ui.page({ title, titleAttrs: "data-nav-title", cls: `rdk-head${cls ? " " + cls : ""}`, wide: !!body, body,
      kicker: `<a class="pg-kick-n" href="#/bills" data-ui>Bills</a>${title === "Review desk" ? "" : `<a class="pg-kick-i" href="#/desk" data-ui>Review desk</a>`}${sub ? `<span class="pg-kick-i">${sub}</span>` : ""}`,
      actions: acts });
  };
  const notLive = (mode, title = "Review desk", k = null) => {
    const routes = k && title === "Review desk" ? `<div class="rdk-solo">${routesHTML(k)}</div>` : "";
    if (mode === "demo") return wrapPage(header(null, "", title) + ui.empty({ icon: "doc", title: `Sign in with your organization to open the ${title.toLowerCase()}.` }) +
      `<div class="rdk-act">${ui.button("Sign in", { kind: "primary", size: "s", act: "signin" })}</div>` + routes);
    if (mode === "none") return wrapPage(header(null, "", title) + ui.empty({ icon: "doc", title: "No organization on this account",
      body: "Ask your organization's admin for an invitation, then sign in again." }) + routes);
    if (mode === "error") return wrapPage(header(null, "", title) + ui.empty({ icon: "doc", title: "The desk did not load", body: "Check your connection and try again." }) +
      `<div class="rdk-act">${ui.button("Try again", { kind: "secondary", size: "s", attrs: 'data-dk="reload"' })}</div>`);
    return wrapPage(header(null, `<span data-ui>Loading your organization's desk</span>`, title) + `<div class="rdk-wait" aria-busy="true"></div>`);
  };

  /* ---------- B's Review desk (redesign 2026-11-16): this week, who reads what, sections; the rail holds where the week
     stands and the record ---------- */
  const isReviewed = (r) => !!r && (r.recommendation !== "none" || r.status === "reviewed" || r.status === "needs_discussion");
  const ini = (n) => String(n || "").split(/\s+/).map((x) => x[0] || "").join("").slice(0, 2).toUpperCase();
  const first = (n) => String(n || "").split(/\s+/)[0];
  const secHead = (id, t, aside, src) => `<div class="bl-sec-h2"><h2 class="sg-sec" id="${id}" data-ui>${esc(t)}</h2>${aside ? `<span class="bl-aside"${src ? tag(src) : " data-ui"}>${esc(aside)}</span>` : ""}</div>`;
  const weekOf = (k) => {
    const w = k.openingWeek();
    const list = k.records().filter((b) => k.inWeek(b.filed, w)).sort((x, y) => (x.chamber || "").localeCompare(y.chamber || "") || x.number - y.number);
    const digits = k.digitLanesEnabled(), rules = k.routingRules();
    const rows = list.map((b) => {
      if (digits) {
        const r = k.reviewer(b.number % 10), rev = r ? (k.bill(b.key).reviews || {})[r.userId] : null;
        return { b, r, rev, done: isReviewed(rev) };
      }
      /* routed by content: the bill's targets name the row; any member's review marks it reviewed */
      const to = k.routeTargets(b, rules);
      const rev = Object.values(k.bill(b.key).reviews || {}).filter(isReviewed).sort((x, y) => String(y.at || "").localeCompare(String(x.at || "")))[0] || null;
      return { b, r: to.length ? { name: to.join(", "), routed: true } : null, rev, done: isReviewed(rev) };
    });
    return { w, rows, done: rows.filter((x) => x.done).length };
  };
  const weekHTML = (k, wk) => {
    const shortDay = (ymd) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(new Date(`${ymd}T12:00:00Z`));
    const rows = wk.rows.map(({ b, r, rev, done }) => {
      const verb = done ? (B() && B().deskReview ? (B().actionText(B().deskReview(rev)) || "Reviewed") : "Reviewed") : "Not reviewed";
      const href = B() && B().route ? B().route(b) : `#/bill/${encodeURIComponent(b.id)}`;
      return `<a class="bl-row rdk-row" href="${esc(href)}"${tag(b.src)}><span class="bl-row-id"${tag(b.src)}>${esc(b.id)}</span>` +
        `<span class="bl-row-sp"${r ? tag(r.routed ? k.ROUTES_SRC : k.SRC) : " data-ui"}>${esc(r ? r.name : r === null && !k.digitLanesEnabled() ? "Not routed" : "No reviewer")}</span>` +
        `<span class="bl-verb${done ? " bl-verb--add" : ""}"${done ? tag(k.CALL_SRC) : " data-ui"}>${esc(verb)}</span>` +
        `<span class="bl-row-main"><span class="bl-row-t"${tag(b.src)}>${esc(b.title || b.id)}</span>${rev && rev.note ? `<span class="bl-row-m"${tag(k.CALL_SRC)}>${esc(rev.note)}</span>` : ""}</span>${ui.icon("chev-r", "bl-row-chev")}</a>`;
    }).join("");
    return `<section class="rdk-week" id="rdk-week" aria-labelledby="rdk-week-h">${secHead("rdk-week-h", "This week", `${shortDay(wk.w.from)} to ${shortDay(wk.w.to)}`)}` +
      (rows ? `<div class="bl-list">${rows}</div>` : ui.empty({ icon: "doc", title: "No bills filed this week", action: { label: "Reports", href: "#/reports", icon: "report" } })) + `</section>`;
  };
  /* who reads which bills: one row per person with their digits; an admin changes each digit in the grid below */
  const lanesHTML = (k, people, wk) => {
    const admin = k.admin(), me = k.me();
    const by = new Map();
    k.lanes().forEach((l) => { const r = k.reviewer(l.digit); const id = r ? r.userId : ""; if (!by.has(id)) by.set(id, { r, digits: [] }); by.get(id).digits.push(l.digit); });
    const rows = [...by.values()].sort((x, y) => (x.r ? 0 : 1) - (y.r ? 0 : 1)).map(({ r, digits }) => {
      const theirs = wk.rows.filter((x) => digits.includes(x.b.number % 10)).map((x) => x.b.id);
      return `<li class="rdk-p"><span class="rdk-p-n"><span class="bl-av" aria-hidden="true">${esc(r ? ini(r.name) : "?")}</span><b${r ? tag(k.SRC) : " data-ui"}>${esc(r ? (me && r.userId === me.userId ? `${r.name} (you)` : r.name) : "No reviewer yet")}</b></span>` +
        `<span class="rdk-digits">${digits.map((d) => `<span class="rdk-digit"${tag(k.SRC)}>${d}</span>`).join("")}</span>` +
        `<span class="rdk-wk"${theirs.length ? tag(k.SRC) : " data-ui"}>${esc(theirs.length ? theirs.slice(0, 3).join(", ") + (theirs.length > 3 ? ` +${theirs.length - 3}` : "") : "None this week")}</span></li>`;
    }).join("");
    const grid = admin && people ? `<details class="rdk-change"><summary data-ui>Change who reads each digit${ui.icon("chev", "bl-row-chev")}</summary><div class="rdk-grid">` + k.lanes().map((l) => {
      const r = k.reviewer(l.digit);
      return `<label class="rdk-lane-c"><b data-ui>Ends in ${l.digit}</b><span class="bl-call-v"><select class="bl-call-sel" id="rdk-lane-${l.digit}" data-dk="lane" data-val="${l.digit}" aria-label="Reviewer for bills ending in ${l.digit}">` +
        `<option value="">No reviewer</option>` + people.map((p) => `<option value="${esc(p.userId)}"${r && r.userId === p.userId ? " selected" : ""}>${esc(first(p.name))}</option>`).join("") +
        (r && !people.some((p) => p.userId === r.userId) ? `<option value="${esc(r.userId)}" selected>${esc(r.name)} (left)</option>` : "") + `</select>${ui.icon("chev", "bl-call-chev")}</span></label>`;
    }).join("") + `</div></details>` : admin ? `<p class="bl-call-hint" data-ui>Loading members</p>` : "";
    return `<section class="rdk-lanes-s" id="rdk-lanes" aria-labelledby="rdk-lanes-h">${secHead("rdk-lanes-h", "Who reads what", "By the last digit")}` +
      `<div class="bl-list rdk-plist"><ul class="rdk-ppl">${rows}</ul>${grid}</div></section>`;
  };
  /* the auto-routing rules: a rule builder, then the rules with the bills each one matches among the loaded bills.
     Rules live on this device (SG.lane.desk.routingRules); any member may set their own */
  const routesHTML = (k) => {
    const rules = k.routingRules(), ro = k.viewer();
    const opt = (list, cur) => list.map((x) => `<option value="${esc(x.value)}"${x.value === cur ? " selected" : ""}>${esc(x.label)}</option>`).join("");
    const kind = (v) => (v === "code_title" ? "Arkansas Code" : (k.MATCH_TYPES.find((x) => x.value === v) || {}).label || v);
    const target = (v) => (k.TARGET_TYPES.find((x) => x.value === v) || {}).label || v;
    const rows = rules.map((r) => {
      const hits = k.routeBills(r), n = hits.length;
      return `<li class="rdk-rule" data-rule="${esc(r.id)}"><span class="rdk-rule-w"${tag(k.ROUTES_SRC)}>` +
        `<span class="rdk-rule-k">${esc(kind(r.matchType))}</span> <b class="rdk-rule-v">${esc(k.ruleValueText(r))}</b>` +
        ` <span class="rdk-rule-to">to</span> ` +
        `<span class="rdk-rule-k">${esc(target(r.targetType))}</span> <b class="rdk-rule-v">${esc(r.targetName)}</b></span>` +
        `<span class="rdk-rule-n"${tag(hits.map((b) => b.src), k.ROUTES_SRC)}>${esc(n.toLocaleString("en-US"))} ${n === 1 ? "bill" : "bills"}</span>` +
        (ro ? "" : ui.button("Remove", { kind: "quiet", size: "s", cls: "rdk-rule-x", attrs: `data-dk="route-remove" data-val="${esc(r.id)}" aria-label="Remove rule: ${esc(kind(r.matchType))} ${esc(k.ruleValueText(r))} to ${esc(r.targetName)}"` })) + `</li>`;
    }).join("");
    const subj = (SG.subjects && SG.subjects.list ? SG.subjects.list() : []).map((x) => ({ value: x.slug, label: x.label }));
    const titles = Array.from({ length: k.CODE_TITLES }, (_, i) => ({ value: String(i + 1), label: `Title ${i + 1}` }));
    const names = [...new Set([...k.sections().map((x) => x.name), ...rules.map((r) => r.targetName)])].sort((a, b) => a.localeCompare(b));
    const sel = (id, dk, label, opts, extra = "") => `<span class="bl-sel rdk-rb-sel${extra}"><select id="${id}" data-dk="${dk}" aria-label="${esc(label)}" data-ui>${opts}</select>${ui.icon("chev", "bl-sel-i")}</span>`;
    const form = ro ? "" : `<form class="rdk-rb" data-dk="route-form" novalidate>` +
      `<div class="rdk-rb-f"><label class="rdk-rb-l" for="rdk-rb-type" data-ui>When</label>${sel("rdk-rb-type", "route-type", "Match by", opt(k.MATCH_TYPES, "subject"))}</div>` +
      `<div class="rdk-rb-f rdk-rb-f--v"><span class="rdk-rb-l" data-ui>matches</span>` +
        `<span data-route-v="subject">${sel("rdk-rb-subject", "route-subject", "Subject", opt(subj, ""))}</span>` +
        `<span data-route-v="code_title" hidden>${sel("rdk-rb-title", "route-title", "Arkansas Code Title", opt(titles, "26"))}</span>` +
        `<span data-route-v="keyword" hidden><input class="rdk-rb-in" id="rdk-rb-kw" type="text" maxlength="80" placeholder="Word or phrase" aria-label="Keyword" data-dk="route-kw" autocomplete="off"></span></div>` +
      `<div class="rdk-rb-f"><label class="rdk-rb-l" for="rdk-rb-to" data-ui>Route to</label>${sel("rdk-rb-to", "route-to", "Route to", opt(k.TARGET_TYPES, "section"))}</div>` +
      `<div class="rdk-rb-f rdk-rb-f--n"><input class="rdk-rb-in" id="rdk-rb-name" type="text" maxlength="80" placeholder="Name" aria-label="Section or analyst name" data-dk="route-name" autocomplete="off" list="rdk-rb-names">` +
        `<datalist id="rdk-rb-names">${names.map((x) => `<option value="${esc(x)}"></option>`).join("")}</datalist></div>` +
      ui.button("Add rule", { kind: "secondary", size: "s", type: "submit", icon: "plus", cls: "rdk-rb-go" }) + `</form>`;
    return `<section class="rdk-routes-s" id="rdk-routes" aria-labelledby="rdk-routes-h">${secHead("rdk-routes-h", "Auto-routing rules", `${rules.length} ${rules.length === 1 ? "rule" : "rules"}`, k.ROUTES_SRC)}` +
      `<div class="bl-list rdk-routes">${form}` + (rows ? `<ul class="rdk-rules" aria-label="Active rules">${rows}</ul>` : `<p class="bl-none rdk-rules-none" data-ui>No rules yet</p>`) + `</div></section>`;
  };
  /* the section list: an admin renames in place, removes, and adds; each change saves */
  const sectionsHTML = (k) => {
    const admin = k.admin(), secs = k.sections();
    const rows = secs.map((x, i) => admin
      ? `<li class="rdk-s"><input class="rdk-in" type="text" maxlength="80" value="${esc(x.name)}" data-dk="rename" data-val="${esc(x.id)}" aria-label="Section name" id="rdk-s-${i}">` +
        `<button class="bl-lines-x" type="button" data-dk="remove" data-val="${esc(x.id)}" aria-label="Remove ${esc(x.name)}" title="Remove">${ui.icon("x")}</button></li>`
      : `<li class="rdk-s"><span${tag(k.SRC)}>${esc(x.name)}</span></li>`).join("");
    const add = admin ? `<form class="rdk-add" data-dk="add-form"><label class="bl-vh" for="rdk-add-in" data-ui>New section</label>` +
      `<input class="rdk-in" id="rdk-add-in" type="text" maxlength="80" placeholder="New section name" data-dk="add-name">` +
      ui.button("Add", { kind: "secondary", size: "s", type: "submit", icon: "plus" }) + `</form>` : "";
    return `<section class="rdk-secs-s" id="rdk-secs" aria-labelledby="rdk-secs-h">${secHead("rdk-secs-h", "Sections", `${secs.length} ${secs.length === 1 ? "section" : "sections"}`, k.SRC)}` +
      `<div class="bl-list">` + (rows ? `<ul class="rdk-secs">${rows}</ul>` : `<p class="bl-none" data-ui>No sections yet</p>`) + add + `</div></section>`;
  };
  const sessionHTML = (k) => {
    const cur = k.session();
    const opts = [...new Set([cur, ...SESSIONS])];
    return k.admin()
      ? `<span class="bl-call-v"${tag(k.SRC)}><select class="bl-call-sel" id="rdk-session" data-dk="session" aria-label="Session">` +
        opts.map((c) => `<option value="${esc(c)}"${c === cur ? " selected" : ""}>${esc(sessionName(c))}</option>`).join("") + `</select>${ui.icon("chev", "bl-call-chev")}</span>`
      : `<span${tag(k.SRC)}>${esc(sessionName(cur))}</span>`;
  };
  const railHTML = (k, wk) => {
    const me = k.me(), mine = k.digitsOf(me.userId), recs = k.records();
    const readers = new Set(k.lanes().map((l) => l.reviewer && l.reviewer.userId).filter(Boolean)).size;
    const step = (cls, label, when, src) => `<li class="rdk-step${cls ? " rdk-step--" + cls : ""}"><span class="rdk-pip" aria-hidden="true"></span><span${src ? tag(src) : " data-ui"}>${esc(label)}</span><span class="rdk-when" data-ui>${esc(when || "")}</span></li>`;
    const n = wk.rows.length;
    const path = `<ol class="rdk-path">` +
      step(n ? "done" : "", `${n} ${n === 1 ? "bill" : "bills"} filed`, "", wk.rows.map((x) => x.b.src)) +
      step(n && wk.done === n ? "done" : "here", `Reviewed, ${wk.done} of ${n}`, n && wk.done === n ? "" : "Now", k.CALL_SRC) +
      step("", "Section sheet", "") + step("", "Report", "") + `</ol>`;
    const fact = (k2, v) => `<div><dt data-ui>${esc(k2)}</dt><dd>${v}</dd></div>`;
    return ui.panel({ title: "Where it stands", cls: "rdk-stand", body: path }) +
      ui.panel({ title: "The record", cls: "rdk-rec", body: `<dl class="rdk-facts">` + fact("Session", sessionHTML(k)) +
        fact("Bills filed", `<span${tag(recs.map((b) => b.src))}>${recs.length.toLocaleString("en-US")}</span>`) +
        (k.digitLanesEnabled() ? fact("Readers", `<span${tag(k.SRC)}>${readers}</span>`) : fact("Routing rules", `<span${tag(k.ROUTES_SRC)}>${k.routingRules().length}</span>`)) +
        fact("Your role", `<span data-ui>${k.admin() ? "Admin" : k.viewer() ? "Viewer" : k.digitLanesEnabled() && mine.length ? `Reads ${mine.join(", ")}` : "Member"}</span>`) + `</dl>` });
  };
  const page = (k, people) => {
    const firm = (SG.account && SG.account.firm) || "";
    const wk = weekOf(k), digits = k.digitLanesEnabled();
    return header(k, firm ? `<span data-ui>${esc(firm)}</span>` : "", "Review desk",
      `<nav class="bl-jump" aria-label="On this page"><a href="#rdk-week" data-rdk-jump="week" data-ui>This week</a><a href="#rdk-rail" data-rdk-jump="rail" data-ui>Where it stands</a><a href="#rdk-routes" data-rdk-jump="routes" data-ui>Auto-routing</a>${digits ? `<a href="#rdk-lanes" data-rdk-jump="lanes" data-ui>Who reads what</a>` : ""}<a href="#rdk-secs" data-rdk-jump="secs" data-ui>Sections</a></nav>` +
      `<div class="bl-grid rdk-grid-p${digits ? " rdk-grid-p--digits" : ""}">${weekHTML(k, wk)}<aside class="bl-rail" id="rdk-rail" aria-label="Where it stands">${railHTML(k, wk)}</aside>${routesHTML(k)}${digits ? lanesHTML(k, people, wk) : ""}${sectionsHTML(k)}</div>`, "bl bl-b rdk rdk-pg");
  };
  const copyText = (text, done) => {
    try { navigator.clipboard.writeText(text).then(() => { if (ui.toast) ui.toast(done); }, () => { if (ui.toast) ui.toast("Copy did not work in this browser."); }); }
    catch (x) { if (ui.toast) ui.toast("Copy did not work in this browser."); }
  };
  const renderSheet = (root) => {
    const k = K(), st = { week: null, respond: null };
    const paint = () => {
      if (!k || !k.live()) { root.innerHTML = notLive(k ? k.mode() : "demo", "Section sheet"); return; }
      if (!k.sections().length) { location.replace("#/reports"); return; }
      root.innerHTML = sheetPage(k, st);
      if (ui.wire) ui.wire(root);
    };
    paint();
    const offs = [SG.on("desk", paint), SG.on("bills:review", () => { const a = document.activeElement; if (!(a && root.contains(a) && a.tagName === "INPUT")) paint(); })];
    const current = () => {
      const w = (st.week && (k.weeks().find((x) => x.from === st.week) || k.week(st.week))) || k.openingWeek();
      return { w, respond: st.respond || k.shiftWeek(w, 1).to };
    };
    const onChange = (e) => {
      const t = e.target, what = t && t.getAttribute ? t.getAttribute("data-dk") : null;
      if (what === "week") { st.week = t.value; st.respond = null; paint(); const s = root.querySelector('[data-dk="week"]'); if (s) s.focus(); }
      else if (what === "respond") { st.respond = /^\d{4}-\d{2}-\d{2}$/.test(t.value) ? t.value : null; paint(); const d = root.querySelector('[data-dk="respond"]'); if (d) d.focus(); }
    };
    const onClick = (e) => {
      const t = e.target && e.target.closest ? e.target.closest("[data-dk]") : null;
      if (!t || !root.contains(t) || !k) return;
      const what = t.getAttribute("data-dk");
      if (what === "reload") { e.preventDefault(); k.load(); paint(); return; }
      if (!k.live()) return;
      const { w, respond } = current();
      if (what === "email") {
        e.preventDefault();
        const s = k.sheet(w).sections.find((x) => x.id === t.getAttribute("data-val"));
        if (s?.bills.some((x) => x.status === "referred")) copyText(k.emailText(k.sectionEmail(s, k.session(), (SG.account && SG.account.firm) || "", respond)), `Copied the message for ${s.name}`);
      } else if (what === "csv") {
        e.preventDefault();
        const blob = new Blob([`\ufeff${k.sheetCsv(k.sheet(w))}`], { type: "text/csv" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `section-sheet-${w.from}.csv`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }
    };
    root.addEventListener("change", onChange);
    root.addEventListener("click", onClick);
    const title = "Section sheet";
    if (SG.shell && typeof SG.shell.title === "function") SG.shell.title(title, null);
    return {
      title, tab: "reports",
      cleanup() {
        root.removeEventListener("change", onChange);
        root.removeEventListener("click", onClick);
        offs.forEach((off) => { try { off(); } catch (x) { /* gone */ } });
      },
    };
  };

  /* ---------- #/bills/sections: the section sheet ----------
     One week's bills per section: those the organization referred, then, for bills with no referral yet, those a
     reviewer proposed. Each section gets a message to copy and paste to its members; the whole sheet downloads as CSV.
     earlier bill desk's section sheet (F-4 in docs/specs/one-product-parity.md). */
  const shortDay = (ymd) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(new Date(`${ymd}T12:00:00Z`));
  const weekWords = (w) => `${shortDay(w.from)} to ${shortDay(w.to)}`;
  const sheetPage = (k, st) => {
    const weeks = k.weeks();
    const w = (st.week && (weeks.find((x) => x.from === st.week) || k.week(st.week))) || k.openingWeek();
    const respond = st.respond || k.shiftWeek(w, 1).to;
    const sh = k.sheet(w), recs = k.records();
    const firm = (SG.account && SG.account.firm) || "";
    const sub = [firm ? `<span data-ui>${esc(firm)}</span>` : "", `<span${tag(k.SRC)}>${esc(sessionName(k.session()))}</span>`,
      `<span data-ui>Bills filed or referred ${esc(weekWords(w))}</span>`].filter(Boolean).join('<span class="bl-dot" aria-hidden="true">·</span>');
    const opts = weeks.some((x) => x.from === w.from) ? weeks : [w, ...weeks].sort((a, b) => b.from.localeCompare(a.from));
    const tools = `<div class="rdk-tools tm-noprint">` +
      `<label class="bl-sel"><span class="bl-vh" data-ui>Week</span><select data-dk="week" aria-label="Week" data-ui>` +
      opts.map((x) => `<option value="${esc(x.from)}"${x.from === w.from ? " selected" : ""}>Week of ${esc(weekWords(x))}</option>`).join("") + `</select>${ui.icon("chev", "bl-sel-i")}</label>` +
      `<label class="rdk-date"><span data-ui>Default reply date</span><input class="bl-call-date" type="date" data-dk="respond" value="${esc(respond)}"></label>` +
      (sh.sections.length ? ui.button("Download CSV", { kind: "secondary", size: "s", icon: "download", attrs: 'data-dk="csv"' }) : "") + `</div>`;
    const weekSrc = recs.filter((b) => k.inWeek(b.filed, w)).map((b) => b.src);
    const tally = `<p class="rdk-help"${tag(weekSrc, k.SRC)}>${sh.noReferral
      ? `${sh.noReferral} ${sh.noReferral === 1 ? "bill" : "bills"} filed this week ${sh.noReferral === 1 ? "has" : "have"} no referral yet${sh.proposedOnly ? `; ${sh.proposedOnly} of them ${sh.proposedOnly === 1 ? "has" : "have"} a reviewer's proposal` : ""}.`
      : "0 bills awaiting referral"}</p>`;
    const row = (x) => `<li class="rdk-b">` +
      `<a class="rdk-b-id" href="#/bill/${esc(x.key)}"${tag(x.src)}>${esc(x.id)}</a>` +
      `<span class="rdk-b-t"${tag(x.src)}>${esc(x.title || "Untitled bill")}</span>` +
      `<span class="rdk-b-k"${tag(x.status === "referred" ? k.CALL_SRC : k.SRC)}>${x.kind === "information" ? "For information" : "For comment"}${x.respondBy ? `, reply by ${esc(shortDay(x.respondBy))}` : ""}</span>` +
      `<span class="rdk-b-by${x.status === "proposed" ? " rdk-b-by--p" : ""}"${tag(x.status === "referred" ? k.CALL_SRC : k.SRC)}>${x.status === "referred" ? `Referred${x.by ? ` by ${esc(x.by)}` : ""}` : `Proposed by ${esc(x.by)}`}</span>` +
      (x.link ? `<a class="rdk-b-l tm-noprint" href="${esc(x.link)}" target="_blank" rel="noopener"${tag(x.src)}>Legislature's page</a>` : "") + `</li>`;
    const secs = sh.sections.map((s) => `<section class="rdk-sec rdk-sheet" aria-labelledby="rdk-sh-${esc(s.id)}">` +
      `<div class="bl-rep-sec-h"><h2 class="sg-sec" id="rdk-sh-${esc(s.id)}"${tag(k.SRC)}>${esc(s.name)}</h2><span class="bl-sec-n"${tag(s.bills.map((x) => x.src))}>${s.bills.length}</span></div>` +
      `<p class="rdk-help"${tag(k.CALL_SRC)}>${s.bills.some((x) => x.kind === "comment") ? `Reply by ${esc(k.longDay(s.respondBy || respond))}` : "For information"}${s.proposed ? `<span class="bl-dot" aria-hidden="true">·</span>${s.proposed} proposed` : ""}</p>` +
      `<ul class="rdk-bills sg-list">${s.bills.map(row).join("")}</ul>` +
      `<div class="rdk-act tm-noprint">${s.bills.some((x) => x.status === "referred") ? ui.button("Copy confirmed referrals", { kind: "secondary", size: "s", icon: "copy", attrs: `data-dk="email" data-val="${esc(s.id)}"` }) : ""}</div></section>`).join("");
    const empty = sh.sections.length ? "" : ui.empty({ icon: "doc", title: "No bills for a section this week",
      body: k.sections().length ? "Refer a bill to a section on its page, or pick another week." : "Add your organization's sections on the review desk first.",
      action: k.sections().length ? null : { label: "Review desk", href: "#/desk", icon: "team" } });
    return wrapPage(header(k, sub, "Section sheet") + tools + tally + empty + secs);
  };

  SG.surface("desk", {
    routes: ["/desk", "/bills/desk", "/bills/sections", "/reports/sections/weekly"],
    render(route, root) {
      if (route.path === "/reports/sections/weekly") {
        if (!SG.can("reports")) { location.replace("#/today"); return { title: "Today" }; }
        SG.shell?.back?.("#/reports", { label: "Reports" });
        return renderSheet(root);
      }
      /* W106F: the old Bills address for the desk lands in Reviews. W106K-A: the review desk and the Section sheet are
         retired too, so #/desk and #/bills/sections land there as well (nothing links to them) */
      if (["/bills/desk", "/desk", "/bills/sections"].includes(route.path)) { location.replace("#/reviews"); return { title: "Reviews", tab: "bills" }; }
      if (SG.shell && typeof SG.shell.back === "function") SG.shell.back(route.path === "/bills/sections" ? "#/desk" : "#/bills");
      if (route.path === "/bills/sections") return renderSheet(root);
      const k = K();
      let people = null;
      /* the rule builder keeps what was typed and picked across a repaint */
      const FORM = ["route-type", "route-subject", "route-title", "route-kw", "route-to", "route-name"];
      const showValue = () => {
        const type = root.querySelector('[data-dk="route-type"]');
        if (!type) return;
        root.querySelectorAll("[data-route-v]").forEach((x) => { x.hidden = x.getAttribute("data-route-v") !== type.value; });
      };
      const paint = () => {
        const kept = {}, focus = document.activeElement && root.contains(document.activeElement) ? document.activeElement.id : "";
        FORM.forEach((f) => { const el = root.querySelector(`[data-dk="${f}"]`); if (el) kept[f] = el.value; });
        if (!k || !k.live()) root.innerHTML = notLive(k ? k.mode() : "demo", "Review desk", k);
        else root.innerHTML = page(k, people);
        FORM.forEach((f) => { const el = root.querySelector(`[data-dk="${f}"]`); if (el && kept[f] != null) el.value = kept[f]; });
        showValue();
        if (focus) { const el = root.querySelector(`#${CSS.escape(focus)}`); if (el && el.focus) el.focus(); }
        if (ui.wire) ui.wire(root);
      };
      const loadPeople = () => { if (k && k.live() && k.admin() && k.digitLanesEnabled() && !people) k.members().then((p) => { people = p || null; if (root.isConnected && people) paint(); }); };
      paint();
      loadPeople();
      /* the desk changed: draw again, unless a section name is being edited; the new-section box keeps its focus */
      const offs = [SG.on("desk", () => {
        const a = document.activeElement, inside = a && root.contains(a);
        if (inside && a.getAttribute("data-dk") === "rename") return;
        const adding = inside && a.getAttribute("data-dk") === "add-name";
        paint();
        if (adding) { const n = root.querySelector("#rdk-add-in"); if (n) n.focus(); }
        loadPeople();
      }), SG.on("desk:routes", () => { if (root.isConnected) paint(); })];
      const valueEl = () => {
        const type = root.querySelector('[data-dk="route-type"]'), v = type ? type.value : "subject";
        return root.querySelector(`[data-dk="${v === "code_title" ? "route-title" : v === "keyword" ? "route-kw" : "route-subject"}"]`);
      };
      const addRule = () => {
        const get = (f) => { const el = root.querySelector(`[data-dk="${f}"]`); return el ? String(el.value || "").trim() : ""; };
        const v = valueEl(), rule = { matchType: get("route-type"), matchValue: v ? String(v.value || "").trim() : "", targetType: get("route-to"), targetName: get("route-name") };
        const say = (t, el) => { if (ui.toast) ui.toast(t, { from: el }); if (el && el.focus) el.focus(); };
        if (!rule.matchValue) return say(rule.matchType === "keyword" ? "Type a keyword." : "Pick what to match.", v);
        if (!rule.targetName) return say(`Name the ${rule.targetType === "analyst" ? "analyst" : "section"}.`, root.querySelector('[data-dk="route-name"]'));
        if (k.findRoutingRule(rule)) return say("That rule is on the list.", v);
        const kw = root.querySelector('[data-dk="route-kw"]'), nm = root.querySelector('[data-dk="route-name"]');
        if (kw) kw.value = "";
        if (nm) nm.value = "";
        if (!k.addRoutingRule(rule)) return say("That rule did not save. Try again.", v);
        const back = valueEl();
        if (back) back.focus();
      };
      const removeRule = (id, from) => {
        const rows = [...root.querySelectorAll("[data-rule]")].map((x) => x.getAttribute("data-rule"));
        const at = rows.indexOf(id), gone = k.removeRoutingRule(id);
        if (!gone) return;
        const next = rows[at + 1] || rows[at - 1];
        const to = (next && root.querySelector(`[data-rule="${CSS.escape(next)}"] [data-dk="route-remove"]`)) || root.querySelector('[data-dk="route-type"]');
        if (to) to.focus();
        if (ui.toast) ui.toast("Rule removed", { icon: "x", from, undo: () => k.restoreRoutingRule(gone.rule, gone.index) });
      };
      const failed = (r) => { if (!r?.ok && r?.error !== "feature_not_entitled" && ui.toast) ui.toast(r && r.status === 403 ? "Only an admin can change the desk." : "That did not save. Try again."); };
      const saveSections = (list) => k.setSections(list).then(failed);
      const onChange = (e) => {
        const t = e.target, what = t && t.getAttribute ? t.getAttribute("data-dk") : null;
        if (what === "route-type") { showValue(); return; }
        if (!what || !k || !k.live()) return;
        if (what === "lane") k.setLane(+t.getAttribute("data-val"), t.value || null).then(failed);
        else if (what === "session") k.setSession(t.value).then(failed);
        else if (what === "rename") {
          const id = t.getAttribute("data-val"), name = String(t.value || "").trim();
          if (!name) { paint(); return; }
          saveSections(k.sections().map((x) => (x.id === id ? { id, name } : x)));
        }
      };
      const onClick = (e) => {
        const j = e.target && e.target.closest ? e.target.closest("[data-rdk-jump]") : null;
        if (j && root.contains(j)) {
          e.preventDefault();
          root.querySelectorAll(".bl-jump a").forEach((x) => (x === j ? x.setAttribute("aria-current", "true") : x.removeAttribute("aria-current")));
          const x = root.querySelector(`#rdk-${j.getAttribute("data-rdk-jump")}`);
          if (x) x.scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }
        const t = e.target && e.target.closest ? e.target.closest("[data-dk]") : null;
        if (!t || !root.contains(t)) return;
        const what = t.getAttribute("data-dk");
        if (what === "route-remove") { e.preventDefault(); removeRule(t.getAttribute("data-val"), t.closest(".rdk-routes") || t); return; }
        if (what === "reload") { e.preventDefault(); k.load(); paint(); }
        else if (what === "remove") {
          e.preventDefault();
          const id = t.getAttribute("data-val");
          saveSections(k.sections().filter((x) => x.id !== id));
        }
      };
      const onSubmit = (e) => {
        const f = e.target;
        if (f && f.getAttribute("data-dk") === "route-form") { e.preventDefault(); if (k) addRule(); return; }
        if (!f || f.getAttribute("data-dk") !== "add-form") return;
        e.preventDefault();
        const inp = f.querySelector('[data-dk="add-name"]'), name = String((inp && inp.value) || "").trim();
        if (!name) return;
        const secs = k.sections();
        if (secs.some((x) => x.name.toLowerCase() === name.toLowerCase())) { if (ui.toast) ui.toast("That section is on the list."); return; }
        if (inp) inp.value = "";
        saveSections([...secs, { id: k.slug(name, secs.map((x) => x.id)), name }]).then(() => { const n = root.querySelector("#rdk-add-in"); if (n) n.focus(); });
      };
      const onKey = (e) => { if (e.key === "Enter" && e.target && e.target.getAttribute && e.target.getAttribute("data-dk") === "rename") { e.preventDefault(); e.target.blur(); } };
      root.addEventListener("change", onChange);
      root.addEventListener("click", onClick);
      root.addEventListener("submit", onSubmit);
      root.addEventListener("keydown", onKey);
      const title = "Review desk";
      if (SG.shell && typeof SG.shell.title === "function") SG.shell.title(title, null);
      return {
        title, tab: "bills",
        cleanup() {
          root.removeEventListener("change", onChange);
          root.removeEventListener("click", onClick);
          root.removeEventListener("submit", onSubmit);
          root.removeEventListener("keydown", onKey);
          offs.forEach((off) => { try { off(); } catch (x) { /* gone */ } });
        },
      };
    },
  });
})();
