/* #/bills: the Bills place (Tal, Nov 6, in Local's slot in the sidebar and the phone Menu). Every bill filed in the 2026
   extraordinary and fiscal sessions up to the clock, from the record: recently filed by day, all bills by number,
   or yours (your review list, your calls and your statuses). Search by number, title or sponsor; filter by session,
   chamber and where it stands. Each row opens the bill page, where the AI analysis and your review sit.

   #/bills/report: the weekly bill report (earlier bill desk's Monday report): the bills filed in one week, one table per
   reviewer (by the bill number's last digit), each bill with its description, category and action; resolutions apart;
   appropriations set aside. Copy puts it on the clipboard as tab-separated rows; Print opens the print dialog. The desk
   and the reviews are Demo; the bills are real records. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("bills:", e && e.message); return fallback; }
  };
  const ids = (...xs) => ui.ids(...xs);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const B = () => SG.lane && SG.lane.bills;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const noon = (d) => `${d}T12:00:00-05:00`;
  const fLong = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "long" });
  const fMonthDay = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric" });

  /* ---------- the list's view, synced with the URL hash query and kept on this device ---------- */
  const DEF = { session: "all", view: "recent", chamber: "all", state: "all", approp: false, list: "all", priority: "all", sort: "default", agenda: false, subject: "all", q: "" };
  const getView = () => {
    /* W106A: a session the reader picked holds even when Past sessions (Settings) hides it from the default list */
    return { ...DEF, ...(db(() => SG.store.get("bills_view", {}), {}) || {}), q: viewQ, subject: viewSubject };
  };
  let viewQ = "";
  let viewSubject = "all";
  const syncUrl = (v, push = false) => {
    if (!/^#\/bills(?:$|\?)/.test(location.hash)) return;
    const p = new URLSearchParams();
    if (v.subject !== "all") p.set("subject", v.subject);
    if (v.q && v.q.trim()) p.set("q", v.q.trim());
    if (v.view && v.view !== DEF.view) p.set("view", v.view);
    if (v.session && v.session !== DEF.session) p.set("session", v.session);
    if (v.chamber && v.chamber !== DEF.chamber) p.set("chamber", v.chamber);
    if (v.state && v.state !== DEF.state) p.set("state", v.state);
    if (v.approp) p.set("approp", "1");
    if (v.list && v.list !== DEF.list) p.set("list", v.list);
    if (v.priority && v.priority !== DEF.priority) p.set("priority", v.priority);
    if (v.sort && v.sort !== DEF.sort) p.set("sort", v.sort);
    if (v.agenda) p.set("agenda", "1");
    const qs = p.toString();
    const next = qs ? `#/bills?${qs}` : "#/bills";
    if (location.hash === next && history.state?.billsView) return;
    try {
      history[push ? "pushState" : "replaceState"]({ ...history.state, billsView: true }, "", next);
      SG._current = next;
    } catch (e) { /* address stays */ }
  };
  const setView = (patch, o = {}) => {
    if (o.push) syncUrl(getView());
    const v = { ...getView(), ...patch };
    viewQ = v.q || "";
    viewSubject = v.subject;
    const { q, subject, ...keep } = v;
    SG.store.set("bills_view", keep);
    if (!o.quiet) syncUrl(v, o.push);
  };

  const words = (s) => String(s || "").toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (b) => {
    const sp = B().sponsor(b);
    return `${b.id} ${b.id.replace(/^([A-Z]+)/, "$1 ")} ${b.title || ""} ${sp ? sp.text : ""}`.toLowerCase();
  };
  /* Mine: the firm's own bills (watchlist, a status or a call), and a legislator's own bills, never the
     review desk's number range */
  const isMine = (b) => B().isMine(b);
  /* the watch lists the List menu offers: a signed-in reader's own; signed out, the sample account's (Demo) */
  const C = () => SG.lane && SG.lane.college;
  const listsAll = () => {
    const c = C();
    if (!can("watch_lists") || !c || typeof c.lists !== "function") return [];
    const ls = db(() => (c.alphaLists ? c.alphaLists() : c.lists()), []) || [];
    return SG.account ? ls.filter((l) => l.mine) : ls;
  };
  const listOf = (v) => (v.list && v.list !== "all" ? listsAll().find((l) => l.id === v.list) || null : null);
  /* the 2025 regular session's bills (the college desk's catalog rows, components/bills.js B.historical) join the list
     once the reader asks for them: a search, or that session in the Session menu. The default list stays as it was */
  const histOf = (v) => {
    if (!B().historical || (v.session === "all" && !String(v.q || "").trim())) return [];
    const h = B().historical();
    return v.session === "all" ? h : h.filter((b) => b.session === v.session);
  };
  /* every session the catalog holds a bill for, Past sessions or not: the Session picker offers each (W106A) */
  const catalogSessions = () => SG.sessions.order((B().catalog ? B().catalog() : B().now()).map((b) => b.session));
  /* the bills a view starts from: one watch list's bills (any session the record holds), one session's whole record
     once the reader picks it (W106A: a past session opens in one pick, Past sessions on or off), or the catalog */
  const baseOf = (v) => {
    const l = listOf(v);
    const t = SG.time.ymd(SG.clock.now());
    if (l) return l.keys.map((k) => B().get(k)).filter((b) => b && b.filed && b.filed <= t);
    if (v.session && v.session !== "all" && B().catalog) return B().catalog().filter((b) => b.session === v.session);
    /* a legislator's Mine also holds the bills they sponsored in the 2025 regular session (the college desk's rows) */
    const m = v.view === "mine" && B().member ? B().member() : null;
    if (!m) { const h = histOf(v); return h.length ? B().now().concat(h) : B().now(); }
    const extra = ((window.__COLLEGE__ || {}).extra || []).filter((b) => b.filed && b.filed <= t && !SG.hidesSession(b.session) && B().sponsors(b, m));
    return extra.length ? B().now().concat(extra) : B().now();
  };
  /* On agenda: a bill on an upcoming committee meeting's posted agenda, the feed Calendar reads (SG.db hearings and
     their agendas, through SG.lane.floor). SG.lane.floor.agendaOf is what SG.ui.agendaFlag marks the rows from; when it
     is there the filter asks it, so the chip and the flag never disagree. A bill listed only under an agenda's deferred
     bills (F-122, is_deferred) is not on agenda: the meeting will not take it up, so it neither flags nor filters in. */
  let agendaMemo = null;
  const agendaKeys = () => {
    const t = SG.time.ymd(SG.clock.now());
    if (agendaMemo && agendaMemo.t === t) return agendaMemo.keys;
    const F = SG.lane && SG.lane.floor, keys = new Set();
    if (F && typeof F.list === "function" && SG.db && typeof SG.db.hearings === "function") {
      const hs = db(() => SG.db.hearings({ from: new Date(SG.clock.now()).toISOString() }), []) || [];
      hs.forEach((h) => { const L = db(() => F.list(`agenda:${h.hearing_id}`), null); if (L && L.keys) L.keys.forEach((k) => keys.add(k)); }); /* keys: active items only */
    }
    agendaMemo = { t, keys };
    return keys;
  };
  const onAgenda = (b) => {
    const F = SG.lane && SG.lane.floor;
    if (F && typeof F.agendaOf === "function") return !!db(() => F.agendaOf(b.key), null);
    return SG.ui.agendaFlag ? !!SG.ui.agendaFlag(b.key) : agendaKeys().has(b.key);
  };
  /* the Priority and On agenda filters, for the matched rows and the text hits alike */
  const matchesSubject = (b, v) => v.subject === "all" || SG.subjects.of(b).includes(v.subject);
  const keepPri = (b, v) => {
    if (v.priority && v.priority !== "all") { const p = B().priority(b); if (v.priority === "none" ? p : p !== v.priority) return false; }
    if (v.agenda && !onAgenda(b)) return false;
    return true;
  };
  const mineCount = () => baseOf({ view: "mine", list: "all" }).filter(isMine).length;
  const filtered = (v, o = {}) => {
    const qs = words(qOf(v));
    const onList = !!listOf(v);
    return baseOf(v).filter((b) => {
      if (v.session !== "all" && b.session !== v.session) return false;
      if (v.chamber !== "all" && b.chamber !== v.chamber) return false;
      if (!v.approp && b.approp && !qs.length && v.view !== "mine" && !onList) return false;
      if (v.view === "mine" && !isMine(b)) return false;
      if (!o.anyState && v.state !== "all" && B().stage(b).state !== v.state) return false;
      if (qs.length) { const h = hay(b); if (!qs.every((w) => h.includes(w))) return false; }
      return keepPri(b, v) && matchesSubject(b, v);
    });
  };
  const dayLabel = (d) => {
    const now = SG.time.ymd(SG.clock.now());
    const diff = Math.round((Date.parse(`${now}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 864e5);
    return diff === 0 ? "Today" : diff === 1 ? "Yesterday" : diff > 1 && diff < 7 ? fLong.format(new Date(noon(d))) : SG.time.date(noon(d));
  };
  /* the sessions that have a bill in the catalog, newest first: the filter offers these and no others */
  const sessionsIn = (all) => { const on = new Set(all.map((b) => b.session)); return [...on].sort().reverse(); };
  const NEXT = "2027R";
  const headCount = (all) => {
    const n = all.filter((b) => b.session === NEXT).length;
    return n ? `${n} pre-filed for the 2027 regular session, ${all.length - n} from the 2026 sessions` : `${all.length} filed in the 2026 extraordinary and fiscal sessions`;
  };
  const groupsOf = (list, v) => {
    const out = new Map();
    const push = (k, label, b) => { if (!out.has(k)) out.set(k, { label, list: [] }); out.get(k).list.push(b); };
    if (v.sort === "priority") {
      /* by priority: Top, High, Watch, then the bills with none; the view's own order inside each */
      const inner = v.view === "recent" ? (a, b) => b.filed.localeCompare(a.filed) || B().order(a, b) : B().order;
      [...list].sort((a, b) => B().priorityRank(a) - B().priorityRank(b) || inner(a, b)).forEach((b) => {
        const p = B().priority(b);
        push(p || "none", p === "watch" ? "Watch" : p ? `${B().priorityLabel(p)} priority` : "No priority", b);
      });
    } else if (v.view === "recent") {
      [...list].sort((a, b) => b.filed.localeCompare(a.filed) || B().order(a, b)).forEach((b) => push(b.filed, `Filed ${dayLabel(b.filed)}`, b));
    } else if (v.view === "mine") {
      const m = B().member ? B().member() : null;
      [...list].sort(B().order).forEach((b) => {
        const t = B().tags(b);
        if (m && B().sponsors(b, m)) push("sponsor", "Your bills", b);
        else if (t.follow) push("tagged", "Tracked", b);
        else push("calls", "Your statuses and calls", b);
      });
    } else {
      [...list].sort(B().order).forEach((b) => {
        const kind = b.resolution ? "resolutions" : "bills";
        const sw = SG.sessions.label(b.session);
        push(`${b.session}:${b.chamber}:${kind}`, `${sw.charAt(0).toUpperCase()}${sw.slice(1)} · ${B().chamber(b)} ${kind}`, b);
      });
    }
    return [...out.values()];
  };
  const CAP = 200;
  const visible = (v) => {
    const list = filtered(v);
    const flat = [];
    groupsOf(list, v).forEach((g) => g.list.forEach((b) => { if (flat.length < CAP) flat.push(b); }));
    return flat;
  };
  let selKey = null, selSec = null;
  /* the chosen watch list in one line: its name and what it is for (its first goal, or a sample list's rule) */
  const goalHTML = (v) => {
    const l = listOf(v);
    if (!l || !can("watch_lists")) return "";
    const what = l.mine ? (l.goals[0] || "") : (l.rule_text || "");
    return `<p class="bl-goal"><a class="bl-goal-n" href="#/list/${esc(encodeURIComponent(l.id))}"${tag(l.src)}>${esc(l.name)}</a>` +
      (what ? `<span class="bl-goal-t"${tag(l.src)}>${esc(what)}</span>` : `<span class="bl-goal-t" data-ui>No goal written yet</span>`) +
      (l.mine ? "" : ui.flag("demo", { inline: true })) + `</p>`;
  };
  /* "Has anyone filed this?": the words of a search found in the bills' own text, below the bills whose number, title
     or sponsor match. Filled after the list paints; the Session and Chamber menus apply to it too */
  const TXT_SHOW = 10;
  const txt = { q: null, res: null, web: false, n: TXT_SHOW, fix: null };
  const textQ = (v) => { const q = String(v.q || "").trim(); return q.length > 2 && !/^[a-z]{1,4}\s*\d+$/i.test(q) ? q : ""; };
  /* typo tolerance: when the typed words match no bill by number, title, sponsor or text, the list searches the closest
     words the catalog (or, failing that, the bill text) does use, and says so: txt.fix is that corrected query */
  const qOf = (v) => (txt.fix && txt.q && txt.q === textQ(v) ? txt.fix : v.q);
  let VOC = null;
  const catalogVocab = () => {
    const all = B().now();
    if (VOC && VOC.all === all && VOC.n === all.length) return VOC.v;
    VOC = { all, n: all.length, v: SG.db.typo.vocabularyOf(all.map(hay)) };
    return VOC.v;
  };
  const fixHTML = (v) => {
    if (qOf(v) === v.q) return "";
    return `<p class="bl-fix" data-bills-fix role="status">Searched for <b>${esc(txt.fix)}</b>. Nothing matched “<span class="bl-fix-q">${esc(txt.q)}</span>”.</p>`;
  };
  /* the text hits in view: the Session, Chamber and Where-it-stands filters apply to them too, and a bill already
     listed above by its number, title or sponsor is not listed twice */
  const textHits = (v, o = {}) => {
    const r = txt.res;
    if (!r || txt.q !== textQ(v)) return [];
    const above = new Set(filtered(v, o).map((b) => b.key));
    return r.hits.concat(r.web.hits).filter((h) => !above.has(h.b.key) && (v.session === "all" ? !SG.hidesSession(h.b.session) : h.b.session === v.session) && (v.chamber === "all" || h.b.chamber === v.chamber) &&
      (o.anyState || v.state === "all" || B().stage(h.b).state === v.state) && keepPri(h.b, v) && matchesSubject(h.b, v));
  };
  /* every bill on screen, the matched rows and the text hits: the stage bar counts these, so its number is the list's */
  const inView = (v, o = {}) => filtered(v, o).concat(textHits(v, o).map((h) => h.b));
  const textHTML = (v) => {
    const q = textQ(v);
    if (!q) return "";
    if (txt.q !== q || !txt.res) return `<section class="bl-sec bl-txts" data-bills-text aria-busy="true"></section>`;
    const hits = textHits(v);
    if (!txt.res.available && !hits.length) return `<section class="bl-sec bl-txts" data-bills-text><p class="bl-txts-note" data-ui>The bill text could not be searched just now.</p></section>`;
    if (!hits.length) return `<section class="bl-sec bl-txts" data-bills-text></section>`;
    const show = hits.slice(0, txt.n);
    /* one section per session, its name in the head, so a hit from an earlier session never reads as this one's */
    const bySes = new Map();
    show.forEach((h) => { if (!bySes.has(h.b.session)) bySes.set(h.b.session, []); bySes.get(h.b.session).push(h); });
    const secs = [...bySes.entries()].map(([ses, list]) => {
      const all = hits.filter((h) => h.b.session === ses);
      return `<div class="bl-txt-sec"><h2 class="bl-sec-h"${tag(all.map((h) => h.src), all.map((h) => h.b.src))}><span>In the bill text<span class="bl-dot" aria-hidden="true">·</span>${esc(B().textSession(list[0].b))}</span>` +
        `<span class="bl-sec-n">${esc(all.length)}</span></h2><div class="bl-list sg-list">${list.map((h) => ui.billTextHit(h)).join("")}</div></div>`;
    }).join("");
    return `<section class="bl-sec bl-txts" data-bills-text aria-label="In the bill text">${secs}` +
      (hits.length > show.length ? `<button class="bl-txts-more" type="button" data-bills-txt-more data-ui>Show ${esc(Math.min(TXT_SHOW, hits.length - show.length))} more</button>` : "") + `</section>`;
  };
  const listHTML = (v) => goalHTML(v) + fixHTML(v) + rowsHTML(v) + textHTML(v);
  /* the phone row (P1-11): the sponsor cell is too narrow at 390px, so each row also carries the sponsor's last name,
     shown beside the bill number on the phone (bills.css) with the same sources as the full name */
  const SUFFIX = /^(jr|sr|ii|iii|iv)\.?,?$/i;
  const lastName = (t) => {
    const name = String(t || "").replace(/&nbsp;/g, " ").trim();
    if (/committee|management|council|board|commission|audit|budget|judiciary|education|revenue/i.test(name)) {
      return name.replace(/^Joint Budget Committee$/i, "Joint Budget");
    }
    const w = name.split(/\s+/).filter((x) => x && !SUFFIX.test(x));
    return w.length > 1 ? w[w.length - 1].replace(/,$/, "") : "";
  };
  const rowOf = (b, o) => String(ui.billsRow(b, o)).replace(/<span class="bl-row-sp"([^>]*)>([^<]*)<\/span>/, (all, attrs, text) => {
    const last = lastName(text);
    /* the sponsor cell wraps on the desk: plain spaces so a long name breaks instead of running into the stage chip, except
       the last two words, which stay together so a surname never sits alone on its own line (rule 58) */
    const sp = `<span class="bl-row-sp"${attrs}>${text.replace(/&nbsp;|\u00a0/g, " ").replace(/ (\S+)$/, "&nbsp;$1")}</span>`;
    return last ? `${sp}<span class="bl-row-sn"${attrs}>${last}</span>` : sp;
  }).replace(/<\/a>([\s\S]*)<\/div>$/, (all, rest) => `</a><span class="bl-row-end">${o && o.sec === "find" ? qaHTML(b) : ""}${rest}</span></div>`);
  /* W102C: a row's quick actions, shown on hover beside it: Support, Oppose and the watchlist bell, one click each. They
     stay out of the tab order (w, r and x and the open row's pills are the keyboard's way) */
  const qaHTML = (b) => {
    if (B().canWrite && !B().canWrite()) return "";
    const t = B().tags(b), r = B().mine(b) || {};
    const btn = (k, val, label, on, icon, title) => `<button class="bl-qa-b bl-qa-b--${esc(k === "action" ? String(val).toLowerCase() : k)}" type="button" tabindex="-1" data-bills-qa="${k}" data-key="${esc(b.key)}"${val ? ` data-val="${esc(val)}"` : ""} aria-pressed="${!!on}" title="${esc(title)}" data-ui>` +
      `${icon ? ui.icon(icon) : ""}<span>${esc(label)}</span></button>`;
    return `<span class="bl-qa" role="group" aria-label="${esc(`Quick actions for ${b.id}`)}">` +
      btn("action", "Support", "Support", r.action === "Support", "", r.action === "Support" ? "Clear the Support position" : `Support ${b.id}`) +
      btn("action", "Oppose", "Oppose", r.action === "Oppose", "", r.action === "Oppose" ? "Clear the Oppose position" : `Oppose ${b.id}`) +
      btn("follow", "", t.follow ? "Tracked" : "Track", t.follow, t.follow ? "check" : "plus", t.follow ? `Stop tracking ${b.id}` : `Track ${b.id}`) + `</span>`;
  };
  const rowsHTML = (v) => {
    const list = filtered(v);
    if (!list.length) {
      const q = v.q.trim();
      const l = listOf(v);
      if (l && !q) return ui.empty({ icon: "list", title: l.keys.length ? "No bills on this list here" : "No bills on this list yet",
        body: l.keys.length ? "Change the filters to see more." : "Add bills from a bill page, or from the list's suggestions.",
        action: l.keys.length || !can("watch_lists") ? null : { label: "Open the list", href: `#/list/${encodeURIComponent(l.id)}`, icon: "list" } });
      /* a search with no bill by number, title or sponsor waits on the text search before it says "no match" */
      if (q && textQ(v) && (txt.q !== textQ(v) || !txt.res || textHits(v).length)) return "";
      return ui.empty({ icon: "search", title: q ? "No bills match" : v.agenda ? "No bills on an upcoming agenda" : v.view === "mine" ? "Nothing on your list yet" : "No bills here",
        body: q ? (v.session !== "all" || v.chamber !== "all" ? "Change the filters or try fewer words." : "Try fewer words.") : v.view === "mine" ? "Pick a bill and tag it." : "Change the filters to see more.",
        action: q && SG.hidingPast() ? { label: "Search past sessions", icon: "search", attrs: "data-bills-past" } : null });
    }
    const groups = groupsOf(list, v);
    let shown = 0;
    const html = groups.map((g) => {
      if (shown >= CAP) return "";
      const rows = g.list.slice(0, CAP - shown);
      shown += rows.length;
      return `<section class="bl-sec" aria-label="${esc(g.label)}"><h2 class="bl-sec-h"${tag(g.list.map((b) => b.src))}><span>${esc(g.label)}</span><span class="bl-sec-n">${esc(g.list.length)}</span></h2>` +
        `<div class="bl-list sg-list">${rows.map((b) => rowOf(b, { filed: v.view !== "recent", sec: "find", sel: b.key === selKey && selSec === "find" })).join("")}</div></section>`;
    }).join("");
    return (list.length > CAP ? `<p class="bl-count"${tag(list.map((b) => b.src))}>${esc(`The first ${CAP} of ${list.length} shown. Search to narrow.`)}</p>` : "") + html;
  };

  /* the stage bar: where the bills in view stand, Moving, Passed, Died, as one proportional bar; a part filters */
  const STATES = [{ value: "open", label: "Moving" }, { value: "law", label: "Passed" }, { value: "dead", label: "Died" }];
  const stageBar = (v) => {
    const list = inView(v, { anyState: true });
    const n = { open: 0, law: 0, dead: 0 };
    list.forEach((b) => { const s = B().stage(b).state; n[s] = (n[s] || 0) + 1; });
    const tot = list.length || 1;
    /* a search that matched no number, title or sponsor waits on the text search before it counts anything */
    const q = textQ(v);
    const wait = !list.length && q && (txt.q !== q || !txt.res);
    const part = (x) => {
      const on = v.state === x.value, src = list.filter((b) => B().stage(b).state === x.value).map((b) => b.src);
      return `<button class="bl-sb-i bl-sb-i--${x.value}${on ? " bl-sb-i--on" : ""}${v.state !== "all" && !on ? " is-off" : ""}" type="button" data-bills-f="state" data-val="${on ? "all" : x.value}" aria-pressed="${on}"${tag(src)}>` +
        `<span class="bl-sb-n">${esc(n[x.value])}</span><span class="bl-sb-l">${esc(x.label)}</span></button>`;
    };
    const bar = STATES.map((x) => n[x.value] ? `<span class="bl-sb-seg bl-sb-seg--${x.value}${v.state !== "all" && v.state !== x.value ? " is-off" : ""}" style="flex-grow:${n[x.value] / tot}"></span>` : "").join("");
    return `<div class="bl-sb${wait ? " is-wait" : ""}" data-bills-sb${wait ? ' aria-busy="true"' : ""}><div class="bl-sb-bar" aria-hidden="true">${bar}</div><div class="bl-sb-legend" role="group" aria-label="Where they stand">` +
      `<span class="bl-sb-tot"${tag(list.map((b) => b.src))}><b>${esc(list.length)}</b> ${esc(list.length === 1 ? "bill" : "bills")}</span>${STATES.map(part).join("")}</div></div>`;
  };

  const optionsHTML = (opts, val) => opts.map(o =>
    `<option value="${esc(o.value)}"${String(o.value) === String(val) ? " selected" : ""}${o.hidden ? " hidden" : ""}>${esc(o.label)}</option>`
  ).join("");
  /* W102C: each filter is a labelled row in the Filters popover, its native picker in the shared W101A wrapper (.sg-select) */
  const sel = (name, opts, val, cls) => `<label class="bl-fsel${cls ? ` ${cls}` : ""}"><span class="bl-fsel-k" data-ui>${esc(name)}</span><span class="sg-select"><select id="bl-f-${esc(name.toLowerCase())}" data-bills-s="${esc(name)}" data-ui>` +
    optionsHTML(opts, val) + `</select>${ui.icon("chev")}</span></label>`;
  const subjectOptions = (v) => {
    const subjects = SG.subjects.counts(inView({ ...v, subject: "all" }));
    const active = SG.subjects.list().find(s => s.slug === v.subject);
    const options = [{ value: "all", label: "All subjects" }];
    if (active && !subjects.some(s => s.slug === v.subject)) {
      options.push({ value: active.slug, label: active.label + " (0)", hidden: true });
    }
    for (const s of subjects) options.push({ value: s.slug, label: s.label + " (" + s.count + ")" });
    return options;
  };
  /* the List menu: every bill, or one watch list; with no list yet, a way to make the first one */
  const NEW_LIST = "__new";
  const listMenu = (v) => {
    const ls = listsAll();
    if (!can("watch_lists") || !C() || typeof C().openNewList !== "function") return "";
    /* a viewer in an organization filters by the lists and makes none */
    const w = !B().canWrite || B().canWrite();
    if (!ls.length) return w ? `<button class="bl-tog bl-tog--new" type="button" data-cd="new-list" aria-haspopup="dialog" data-ui>${ui.icon("plus")}<span>Make a watch list</span></button>` : "";
    return sel("List", [{ value: "all", label: "All bills" }, ...ls.map((l) => ({ value: l.id, label: l.name })), ...(w ? [{ value: NEW_LIST, label: "New watch list" }] : [])],
      listOf(v) ? v.list : "all", "bl-fsel--list");
  };
  /* W106A: the Session picker sits in the bar beside the scope and Filters (SG.ui.sessionSelect, the one Amendments and
     Hearings use): every session the catalog holds, newest first, each with the bills it would list in this view */
  const sessCounts = (v) => Object.fromEntries(catalogSessions().map((c) => [c, filtered({ ...v, session: c }).length]));
  const sessHTML = (v) => `<label class="bl-sess"><span class="bl-vh" data-ui>Session</span>${ui.sessionSelect(sessCounts(v), v.session, { attrs: 'id="bl-f-session" data-bills-s="Session"' })}</label>`;
  /* W102C: Appropriations and On agenda are switches in the Filters popover (the W101A .sg-switch) */
  const swHTML = (f, on, label) => `<button class="sg-switch bl-sw" type="button" role="switch" aria-checked="${!!on}" data-bills-f="${f}" data-val="${on ? "0" : "1"}" data-ui>` +
    `<span class="sg-switch-t" aria-hidden="true"></span><span class="sg-switch-l">${esc(label)}</span></button>`;
  /* the filters off their default, in the order the popover lists them: the toggle's count and the chips under the bar */
  /* W106A: the session is the bar's own picker, not a filter: Clear all and the chips leave it */
  const CLEAR = { list: "all", chamber: "all", subject: "all", priority: "all", sort: "default", approp: false, agenda: false };
  const activeFilters = (v) => {
    const out = [], l = listOf(v);
    if (l) out.push({ k: "list", label: l.name });
    if (v.chamber !== "all") out.push({ k: "chamber", label: v.chamber === "H" ? "House" : "Senate" });
    if (v.subject !== "all") { const s = SG.subjects.list().find((x) => x.slug === v.subject); out.push({ k: "subject", label: s ? s.label : v.subject }); }
    if (v.priority && v.priority !== "all") out.push({ k: "priority", label: v.priority === "none" ? "No priority" : `${B().priorityLabel(v.priority)} priority` });
    if (v.sort === "priority") out.push({ k: "sort", label: "By priority" });
    if (v.approp) out.push({ k: "approp", label: "Appropriations" });
    if (v.agenda) out.push({ k: "agenda", label: "On agenda" });
    return out;
  };
  let filtOpen = false;
  /* Filters: one button with the number of filters on, and a popover holding every menu and switch */
  const filtHTML = (v) => {
    const on = activeFilters(v), n = on.length;
    return `<div class="bl-filt" data-bills-filt>` +
      `<button class="bl-filt-b${n ? " is-on" : ""}" type="button" data-bills-filt-t aria-expanded="${filtOpen}" aria-controls="bl-filt-pop" aria-label="${esc(n ? `Filters, ${n} on` : "Filters")}" data-ui>` +
      `<span>Filters</span>${n ? `<span class="bl-filt-n" aria-hidden="true">${n}</span>` : ""}${ui.icon("chev", "bl-filt-i")}</button>` +
      `<div class="bl-filt-pop" id="bl-filt-pop" role="group" aria-label="Filters"${filtOpen ? "" : " hidden"}>` +
      `<div class="bl-filt-g">` + listMenu(v) +
      sel("Chamber", [{ value: "all", label: "Both chambers" }, { value: "H", label: "House" }, { value: "S", label: "Senate" }], v.chamber) +
      sel("Subject", subjectOptions(v), v.subject, "bl-fsel--subject") +
      sel("Priority", [{ value: "all", label: "Any priority" }, ...B().PRIORITIES, { value: "none", label: "No priority" }], v.priority || "all") +
      sel("Sort", [{ value: "default", label: "Default order" }, { value: "priority", label: "By priority" }], v.sort === "priority" ? "priority" : "default") +
      `</div><div class="bl-filt-sws">` + swHTML("approp", v.approp, "Appropriations") + swHTML("agenda", v.agenda, "On agenda") + `</div>` +
      `<div class="bl-filt-f">${n ? `<button class="bl-filt-x" type="button" data-bills-clear="all" data-ui>Clear all</button>` : ""}` +
      `<button class="sg-btn sg-btn--secondary sg-btn--s bl-filt-done" type="button" data-bills-filt-t data-ui><span>Done</span></button></div></div></div>`;
  };
  /* each filter that is on, as a chip under the bar; its x clears it */
  const chipsHTML = (v) => {
    const on = activeFilters(v);
    return `<div class="bl-chips" data-bills-chips${on.length ? "" : " hidden"}>` + on.map((x) =>
      `<button class="bl-chip" type="button" data-bills-clear="${esc(x.k)}" aria-label="${esc(`Clear ${x.label}`)}" data-ui><span>${esc(x.label)}</span>${ui.icon("x")}</button>`).join("") +
      (on.length > 1 ? `<button class="bl-chip bl-chip--all" type="button" data-bills-clear="all" data-ui>Clear all</button>` : "") + `</div>`;
  };
  /* the bar: one row on a desk, the search taking what the scope and Filters leave (W102C) */
  const toolsHTML = (v, mineN) =>
    `<div class="bl-tools" data-bills-tools>` +
    `<label class="bl-q-w">${ui.icon("search", "bl-q-i")}<input class="bl-q" type="search" data-bills-q placeholder="Search bills, sponsors or bill text" aria-label="Search bills, sponsors or bill text" autocomplete="off" value="${esc(v.q)}">${SG.singleKeys() ? ui.kbd("/") : ""}</label>` +
    `<div class="bl-tools-r">` +
    ui.seg([{ value: "recent", label: "Recent" }, { value: "all", label: "All" }, { value: "mine", label: `Mine${mineN ? ` ${mineN}` : ""}` }], v.view, { name: "view", aria: "Which bills", attrs: 'data-bills-f="view"' }) +
    sessHTML(v) + filtHTML(v) + `</div></div>` + chipsHTML(v);

  /* ---------- the Bills page (W102C): the bar and the list first; where they stand, the latest filed and yours in the rail ---------- */
  const SHOW = 3;
  /* a compact rail row: the number and the title on one line, a link to the bill */
  const miniRow = (b) => `<li><a class="bl-mini" href="${esc(B().route(b))}" data-bill-key="${esc(b.key)}"${tag(b.src)}><span class="bl-mini-id">${esc(b.id)}</span><span class="bl-mini-t">${esc(B().title(b) || b.id)}</span></a></li>`;
  const miniMore = (n, view) => `<button class="bl-mini-more" type="button" data-bills-f="view" data-val="${view}" data-bills-jump="find" data-ui>Show all ${esc(n)}</button>`;
  /* the latest day anything was filed, up to the clock: "New today" when that is today */
  const newestDay = (all) => {
    const t = SG.time.ymd(SG.clock.now());
    const days = all.map((b) => b.filed).filter((d) => d && d <= t).sort();
    return days[days.length - 1] || null;
  };
  const newestList = (all) => { const d = newestDay(all); return d ? all.filter((b) => b.filed === d).sort(B().order) : []; };
  /* the bills the New panel shows; Yours does not repeat them (P1-11) */
  const newestShown = (all) => new Set(newestList(all).slice(0, SHOW).map((b) => b.key));
  const newestHTML = (all) => {
    const t = SG.time.ymd(SG.clock.now());
    const d = newestDay(all);
    if (!d) return "";
    const list = newestList(all);
    /* the Recent list already opens on that day's bills: the panel steps aside until the list shows something else */
    const v = getView(), same = v.view === "recent" && !String(v.q || "").trim() && v.sort !== "priority" && !listOf(v);
    return `<section class="bl-new" id="bl-new" aria-label="${d === t ? "New today" : "Latest filed"}"${same ? " hidden" : ""}>` +
      ui.panel({ title: d === t ? "New today" : "Latest filed", cls: "bl-railp", flat: true, body: `<p class="bl-rp-sub"${tag(list.map((b) => b.src))}>${esc(`Filed ${SG.time.date(noon(d))}`)}</p>` +
        `<ul class="bl-minis" data-bills-rows="new">${list.slice(0, SHOW).map(miniRow).join("")}</ul>` + (list.length > SHOW ? miniMore(list.length, "recent") : "") }) + `</section>`;
  };
  const yoursHTML = (mineAll, above = newestShown(B().now())) => {
    const list = baseOf({ view: "mine", list: "all" }).filter(isMine).sort(B().order);
    /* a bill already shown in New is not shown again here; "Show all" still counts every bill on the list */
    const rest = list.filter((b) => !above.has(b.key));
    const firm = db(() => SG.db.team.firm, null);
    const aside = SG.account ? "On your list" : firm ? `On ${firm.name}'s list` : "";
    return `<section class="bl-yours" id="bl-yours" aria-label="Yours">` +
      ui.panel({ title: "Yours", cls: "bl-railp", flat: true, body: (aside ? `<p class="bl-rp-sub"${tag(firm && firm.src)}>${esc(aside)}</p>` : "") +
        (list.length ? `<ul class="bl-minis" data-bills-rows="yours">${rest.slice(0, SHOW).map(miniRow).join("")}</ul>` + (list.length > Math.min(SHOW, rest.length) ? miniMore(list.length, "mine") : "")
          : `<p class="bl-rp-none" data-ui>Open a bill and tag it.</p>`) }) + `</section>`;
  };
  /* the rail's stage filters: one proportional bar (Moving, Passed, Died) over the rows that filter the list */
  const stagesHTML = (v) => {
    const list = inView(v, { anyState: true });
    const total = B().now().length;
    const n = { open: 0, law: 0, dead: 0 };
    list.forEach((b) => { const s = B().stage(b).state; n[s] = (n[s] || 0) + 1; });
    const tot = list.length || 1;
    const bar = `<div class="bl-sb-bar bl-stand-bar" role="img" aria-label="${esc(STATES.map((x) => `${n[x.value]} ${x.label.toLowerCase()}`).join(", "))}"${tag(list.map((b) => b.src))}>` +
      STATES.map((x) => n[x.value] ? `<span class="bl-sb-seg bl-sb-seg--${x.value}${v.state !== "all" && v.state !== x.value ? " is-off" : ""}" style="flex-grow:${(n[x.value] / tot).toFixed(4)}"></span>` : "").join("") + `</div>`;
    const scopeNote = list.length < total
      ? `<p class="bl-stages-note" data-ui>${esc(list.length)} of ${esc(total)} bills${!v.approp && !qOf(v).trim() && v.view !== "mine" && !listOf(v) ? " · appropriations hidden" : " in view"}</p>`
      : "";
    return bar + scopeNote + `<div class="bl-stages" role="group" aria-label="Filter by stage">` + STATES.map((x) => {
      const on = v.state === x.value, src = list.filter((b) => B().stage(b).state === x.value).map((b) => b.src);
      return `<button class="bl-stage" type="button" data-bills-f="state" data-val="${on ? "all" : x.value}" aria-pressed="${on}"><i class="bl-stage-d bl-stage-d--${x.value}" aria-hidden="true"></i><span data-ui>${esc(x.label)}</span><b${tag(src)}>${esc(src.length)}</b></button>`;
    }).join("") + `</div>`;
  };
  /* last-digit lanes are dormant: they show only for an organization with digit_lanes on (SG.lane.desk) */
  const digitLanes = () => { const k = SG.lane && SG.lane.desk; return !!(k && k.digitLanesEnabled && k.digitLanesEnabled()); };
  /* a list grouped by where the desk's auto-routing rules send each bill: one group per target, in name order, and the
     bills no rule matches last (name ""). A bill routed to two targets is in both */
  const routeGroups = (list) => {
    const k = SG.lane && SG.lane.desk;
    const rules = k && k.routingRules ? k.routingRules() : [];
    const groups = new Map();
    const put = (name, b) => { if (!groups.has(name)) groups.set(name, []); groups.get(name).push(b); };
    list.forEach((b) => { const to = rules.length ? k.routeTargets(b, rules) : []; (to.length ? to : [""]).forEach((n) => put(n, b)); });
    return { rules, groups: [...groups.entries()].sort(([a], [b]) => (a === "") - (b === "") || a.localeCompare(b)).map(([name, l]) => ({ name, list: l })) };
  };
  /* this week's bills by where the desk's auto-routing rules send them */
  const routedHTML = () => {
    const k = SG.lane && SG.lane.desk, w = (B().weeks() || [])[0];
    if (!w || !k || !k.routingRules) return "";
    const { rules, groups } = routeGroups(B().inWeek(w).filter((b) => !b.resolution && !b.approp));
    const to = groups.filter((g) => g.name);
    if (!rules.length || !to.length) return "";
    return ui.panel({ title: "Routed this week", cls: "bl-desk", link: { label: "Review desk", href: "#/bills/desk" },
      body: `<ul class="bl-ppl">` + to.map((g) => {
        const done = g.list.filter((b) => B().reviewState(b) === "Reviewed").length;
        return `<li><span class="bl-av" aria-hidden="true">${esc(g.name.split(/\s+/).map((x) => x[0] || "").join("").slice(0, 2).toUpperCase())}</span><span><b${tag(k.ROUTES_SRC)}>${esc(g.name)}</b><small${tag(g.list.map((b) => b.src))}>${esc(g.list.slice(0, 3).map((b) => b.id).join(", "))}${g.list.length > 3 ? ` +${g.list.length - 3}` : ""}</small></span>` +
          `<span class="bl-st"${tag(g.list.map((b) => b.src))}>${done === g.list.length ? "Reviewed" : `${done} of ${g.list.length}`}</span></li>`;
      }).join("") + `</ul>` });
  };
  /* who on the desk has this week's bills, from the review desk's digits */
  const deskHTML = () => {
    if (!digitLanes()) return routedHTML();
    const w = (B().weeks() || [])[0];
    if (!w) return "";
    const list = B().inWeek(w).filter((b) => !b.resolution && !b.approp);
    const by = new Map();
    list.forEach((b) => { const a = db(() => B().assignee(b), null); if (!a || !a.mate) return; if (!by.has(a.mate.name)) by.set(a.mate.name, { a, list: [] }); by.get(a.mate.name).list.push(b); });
    if (!by.size) return "";
    const ini = (n) => String(n).split(/\s+/).map((x) => x[0]).join("").slice(0, 2).toUpperCase();
    return ui.panel({ title: "On the desk this week", cls: "bl-desk", link: { label: "Review desk", href: "#/bills/desk" },
      body: `<ul class="bl-ppl">` + [...by.values()].map(({ a, list: l }) => {
        const done = l.filter((b) => B().reviewState(b) === "Reviewed").length;
        return `<li><span class="bl-av" aria-hidden="true">${esc(ini(a.mate.name))}</span><span><b${tag(a.src)}>${esc(a.mate.name)}</b><small${tag(l.map((b) => b.src))}>${esc(l.slice(0, 3).map((b) => b.id).join(", "))}${l.length > 3 ? ` +${l.length - 3}` : ""}</small></span>` +
          `<span class="bl-st" data-ui>${done === l.length ? "Reviewed" : `${done} of ${l.length}`}</span></li>`;
      }).join("") + `</ul>` });
  };
  const railHTML = (v) => `<div class="bl-stand-w" id="bl-stand">${ui.panel({ title: "Where they stand", cls: "bl-stand", flat: true, body: `<div data-bills-sbw>${stagesHTML(v)}</div>` })}</div>` +
    newestHTML(B().now()) + yoursHTML(mineCount()) + deskHTML();
  const listPage = (v) => {
    const all = B().now();
    const mineAll = mineCount();
    const n27 = all.filter((b) => b.session === NEXT).length;
    /* W102C: the page is named once, by its title; the kicker carries the session only */
    const kick = `<span class="pg-kick-n"${tag(all.map((b) => b.src))}>${esc(n27 ? "2027 regular session" : "2026 sessions")}</span>` +
      (n27 ? `<span class="pg-kick-i"${tag(all.filter((b) => b.session === NEXT).map((b) => b.src))}>${esc(`${n27} pre-filed`)}</span>` : "") +
      (SG.account ? "" : ui.flag("demo", { text: "Demo desk", inline: true }));
    /* the head's count summary: the bills on the record and, when there are any, the bills on your list */
    const mineList = baseOf({ view: "mine", list: "all" }).filter(isMine);
    const sum = `<p class="bl-sum"><span${tag(all.map((b) => b.src))}><b>${esc(all.length.toLocaleString("en-US"))}</b> ${esc(all.length === 1 ? "bill" : "bills")} on the record</span>` +
      (mineList.length ? `<span class="bl-dot" aria-hidden="true">·</span><span${tag(mineList.map((b) => b.src))}><b>${esc(mineList.length)}</b> on your list</span>` : "") + `</p>`;
    return ui.page({
      title: "Bills", wide: true, cls: "bl bl-b", attrs: "data-mark-scope", kicker: kick, lead: sum,
      actions: ui.button("Review desk", { kind: "quiet", size: "s", icon: "team", href: "#/bills/desk", cls: "bl-rep-btn" }) +
        ui.button("Weekly report", { kind: "quiet", size: "s", icon: "report", href: "#/bills/report", cls: "bl-rep-btn bl-rep-btn--next" }),
      body: `<div class="bl-tools-w" id="bl-find">${toolsHTML(v, mineAll)}</div>` +
        `<div class="bl-grid">` +
        `<section class="bl-find" aria-labelledby="bl-find-h"><h2 class="bl-vh" id="bl-find-h" data-ui>Find a bill</h2><div class="bl-results" data-bills-list>${listHTML(v)}</div></section>` +
        `<aside class="bl-rail" id="bl-rail" aria-label="Where they stand, latest filed and yours">${railHTML(v)}</aside></div>`,
    });
  };

  /* ---------- the weekly bill report ---------- */
  const tsv = (s) => String(s == null ? "" : s).replace(/[\t\n]+/g, " ");
  const reportModel = (wkFrom, scope) => {
    const weeks = B().weeks();
    const w = weeks.find((x) => x.from === wkFrom) || weeks[0] || null;
    const list = w ? B().inWeek(w).sort(B().order) : [];
    const me = B().me();
    const digits = digitLanes();
    const reviewers = digits ? Object.keys(db(() => window.__BILLS__.desk.digits, {}) || {}) : [];
    /* with digit lanes off, yours are the bills you reviewed */
    const forMe = digits ? (b) => me && B().assignee(b) && B().assignee(b).id === me.id : (b) => { const v = B().review(b); return !!(v && v.who === "you"); };
    const scoped = scope === "mine" ? list.filter(forMe) : list;
    const bills = scoped.filter((b) => !b.resolution && !b.approp);
    const res = scoped.filter((b) => b.resolution);
    const approp = scoped.filter((b) => b.approp && !b.resolution);
    const tables = digits ? reviewers.filter((id) => scope !== "mine" || (me && id === me.id)).map((id) => ({
      id, mate: B().mate(id), digits: B().digits(id), list: bills.filter((b) => (B().assignee(b) || {}).id === id),
    })) : null;
    const routed = digits ? null : routeGroups(bills);
    const reviewed = bills.filter((b) => B().reviewState(b) === "Reviewed").length;
    return { weeks, w, list, scoped, bills, res, approp, tables, routed, reviewed, me, mine: list.filter((b) => !b.resolution && !b.approp && forMe(b)) };
  };
  /* rule 58: the last two words of a call stay together, so a narrow column never leaves one word alone */
  const keep2 = (t) => String(t || "").replace(/ (\S+)$/, "\u00a0$1");
  const reviewCell = (b) => {
    const v = B().review(b);
    return v && (v.r.action || v.r.discuss)
      ? `<span${tag(v.src)}>${esc(keep2(B().actionText(v.r) || "Needs discussion"))}</span>${v.r.discuss && v.r.action ? `<span class="bl-tbl-sub"${tag(v.src)}>Needs discussion</span>` : ""}`
      : `<span class="bl-tbl-none" data-ui>Not\u00a0reviewed</span>`;
  };
  const rowHTML = (b) => {
    const v = B().review(b), a = B().analysis(b);
    const secs = v && v.r.sections && v.r.sections.length ? v.r.sections.join(", ") : "";
    return `<tr class="bl-tr">` +
      `<td class="bl-td bl-td-d"${tag(b.src)}>${esc(SG.time.date(noon(b.filed)).replace(/^\w+, /, ""))}</td>` +
      `<td class="bl-td bl-td-b"><a href="${esc(B().route(b))}"${tag(b.src)}>${esc(b.id)}</a></td>` +
      `<td class="bl-td bl-td-t"><span class="bl-tbl-t"${tag(b.src)}>${esc(B().title(b))}</span>` +
      (v && v.r.note ? `<span class="bl-tbl-note"${tag(v.src)}>${esc(v.r.note)}</span>` : "") +
      (a ? `<span class="bl-tbl-ai" data-mark="generated"${tag(a.src, a.doc)}>${esc(a.lead)} ${ui.flag("generated", { text: "AI analysis", inline: true })}</span>` : "") + `</td>` +
      `<td class="bl-td bl-td-c"${secs ? tag(v.src) : " data-ui"}>${esc(secs || "")}</td>` +
      `<td class="bl-td bl-td-a">${reviewCell(b)}</td></tr>`;
  };
  const table = (list, label) => `<table class="bl-tbl" aria-label="${esc(label)}"><thead><tr>` +
    ["Filed", "Bill", "Description", "Category", "Action"].map((h) => `<th scope="col" data-ui>${h}</th>`).join("") +
    `</tr></thead><tbody>${list.map(rowHTML).join("")}</tbody></table>`;
  const tally = (n, label, src) => `<div class="bl-tally-i"><span class="bl-tally-n"${tag(src)}>${esc(n)}</span><span class="bl-tally-l" data-ui>${esc(label)}</span></div>`;
  const lastOf = (list, ch) => list.filter((b) => b.chamber === ch && !b.resolution).sort((a, b) => b.number - a.number)[0] || null;

  /* ---------- the weekly report on the organization's live desk ----------
     A signed-in member's report reads the desk's own bills and every member's review (earlier bill desk's reviewer layout,
     F-5): a week runs Saturday through Friday, the committee's meeting day; one table per last digit, named for its
     reviewer; on Team every reviewer's call is named, on Mine only yours. An appropriation nobody reviewed is counted
     and set aside. */
  const DK = () => SG.lane && SG.lane.desk;
  const isReviewed = (r) => !!r && (r.recommendation !== "none" || r.status === "reviewed" || r.status === "needs_discussion");
  const entryOf = (r) => {
    const v = B().deskReview(r);
    const action = isReviewed(r) ? (B().actionText(v) || (v.action === "No action" ? "No action" : "Needs discussion")) : "Not reviewed";
    return { uid: r.by && r.by.userId, name: (r.by && r.by.name) || "A member", action, note: String(r.note || "").trim(), sections: v.sections || [], reviewed: isReviewed(r), discuss: v.discuss && !!v.action };
  };
  const liveModel = (wkFrom, scope) => {
    const k = DK(), recs = k.records();
    const set = new Map();
    recs.forEach((b) => { const w = k.week(b.filed); if (w) set.set(w.from, w); });
    const weeks = [...set.keys()].sort().reverse().map((x) => set.get(x));
    const open = k.openingWeek();
    const w = weeks.find((x) => x.from === wkFrom) || weeks.find((x) => x.from === open.from) || weeks[0] || null;
    const list = w ? recs.filter((b) => k.inWeek(b.filed, w)).sort(B().order) : [];
    const digitsOn = digitLanes();
    const me = B().me(), mineD = me && digitsOn ? k.digitsOf(me.id) : [];
    const entries = (b) => {
      const rv = k.bill(b.key).reviews || {}, lane = k.reviewer(b.number % 10);
      return Object.entries(rv).filter(([uid]) => scope !== "mine" || (me && uid === me.id))
        .map(([, r]) => r).filter((r) => isReviewed(r) || String(r.note || "").trim())
        .sort((x, y) => (+((y.by || {}).userId === (lane && lane.userId)) - +((x.by || {}).userId === (lane && lane.userId))) || String(y.at || "").localeCompare(String(x.at || "")))
        .map(entryOf);
    };
    const ent = new Map(list.map((b) => [b.key, entries(b)]));
    const done = (b) => ent.get(b.key).some((e) => e.reviewed);
    const scoped = scope === "mine" ? list.filter((b) => mineD.includes(b.number % 10) || ent.get(b.key).length) : list;
    const res = scoped.filter((b) => b.resolution);
    const approp = scoped.filter((b) => !b.resolution && b.approp && !done(b));
    const bills = scoped.filter((b) => !b.resolution && !(b.approp && !done(b)));
    const digits = digitsOn ? [...new Set(bills.map((b) => b.number % 10))].sort((a, b) => a - b) : [];
    const tables = digitsOn ? digits.map((d) => ({ digit: d, reviewer: k.reviewer(d), list: bills.filter((b) => b.number % 10 === d) })) : null;
    const routed = digitsOn ? null : routeGroups(bills);
    const reviewed = bills.filter(done).length;
    return { live: true, weeks, w, list, scoped, bills, res, approp, tables, routed, reviewed, me, mineD, ent, digitsOn,
      mine: digitsOn ? list.filter((b) => !b.resolution && mineD.includes(b.number % 10)) : list.filter((b) => !b.resolution && ent.get(b.key).length) };
  };
  const liveRow = (b, m) => {
    const es = m.ent.get(b.key) || [], named = es.length > 1 || m.scope === "team";
    const cats = [...new Set(es.flatMap((e) => e.sections))];
    const src = DK().SRC;
    const a = B().analysis(b);
    return `<tr class="bl-tr">` +
      `<td class="bl-td bl-td-d"${tag(b.src)}>${esc(SG.time.date(noon(b.filed)).replace(/^\w+, /, ""))}</td>` +
      `<td class="bl-td bl-td-b"><a href="${esc(B().route(b))}"${tag(b.src)}>${esc(b.id)}</a></td>` +
      `<td class="bl-td bl-td-t"><span class="bl-tbl-t"${tag(b.src)}>${esc(B().title(b))}</span>` +
      es.filter((e) => e.note).map((e) => `<span class="bl-tbl-note"${tag(src)}>${esc(named && es.length > 1 ? `${e.name}: ${e.note}` : e.note)}</span>`).join("") +
      (a ? `<span class="bl-tbl-ai" data-mark="generated"${tag(a.src, a.doc)}>${esc(a.lead)} ${ui.flag("generated", { text: "AI analysis", inline: true })}</span>` : "") + `</td>` +
      `<td class="bl-td bl-td-c"${cats.length ? tag(src) : " data-ui"}>${esc(cats.join(", "))}</td>` +
      `<td class="bl-td bl-td-a">${es.some((e) => e.reviewed)
        ? es.filter((e) => e.reviewed).map((e) => `<span class="bl-tbl-call"${tag(src)}>${named ? `<span class="bl-tbl-who">${esc(e.name)}:</span> ` : ""}${esc(keep2(e.action))}</span>${e.discuss ? `<span class="bl-tbl-sub"${tag(src)}>Needs discussion</span>` : ""}`).join("")
        : `<span class="bl-tbl-none" data-ui>Not reviewed</span>`}</td></tr>`;
  };
  /* the report's tables with digit lanes off: one per routing target, then the bills no rule routes; one plain table
     when the desk has no rules */
  const routedTables = (rt, draw) => {
    const k = SG.lane && SG.lane.desk, rsrc = k && k.ROUTES_SRC;
    return rt.groups.map((g) => {
      const label = !rt.rules.length ? "Bills filed this week" : g.name ? `Routed to ${g.name}` : "Not routed";
      return `<section class="bl-rep-sec" aria-label="${esc(label)}">` +
        `<div class="bl-rep-sec-h"><h2 class="sg-sec"${g.name ? tag(rsrc) : " data-ui"}>${esc(label)}</h2><span class="bl-sec-n"${tag(g.list.map((b) => b.src))}>${esc(g.list.length)}</span></div>` +
        draw(g.list, label) + `</section>`;
    }).join("");
  };
  const liveTable = (list, label, m) => `<table class="bl-tbl" aria-label="${esc(label)}"><thead><tr>` +
    ["Filed", "Bill", "Description", "Category", "Action"].map((h) => `<th scope="col" data-ui>${h}</th>`).join("") +
    `</tr></thead><tbody>${list.map((b) => liveRow(b, m)).join("")}</tbody></table>`;
  const sat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
  const day = (ymd) => sat.format(new Date(`${ymd}T12:00:00Z`));
  const liveReportPage = (st) => {
    const m = liveModel(st.week, st.scope);
    m.scope = st.scope;
    const k = DK();
    if (!m.w) return `<div class="bl bl-rep">${ui.empty({ icon: "doc", title: "No bills filed yet", body: `The report fills in once bills are filed for the ${k.sessionPlain(k.session())}.`, action: { label: "Review desk", href: "#/bills/desk", icon: "team" } })}</div>`;
    const src = (l) => l.map((b) => b.src);
    const lastH = lastOf(m.list, "H"), lastS = lastOf(m.list, "S");
    const firm = (SG.account && SG.account.firm) || "";
    const by = st.scope === "mine" ? (m.me ? `${m.me.name}${m.mineD.length ? `, bills ending in ${m.mineD.join(" and ")}` : ""}` : "") : m.digitsOn ? "Every reviewer, all digits" : "Every reviewer";
    const head = `<header class="bl-rep-h">` +
      `<p class="pg-kick"><a class="pg-kick-n" href="#/bills" data-ui>Bills</a><span class="pg-kick-i" data-ui>Weekly report</span>${firm ? `<span class="pg-kick-i" data-ui>${esc(firm)}</span>` : ""}</p>` +
      `<h1 class="pg-title bl-rep-t"${tag(src(m.list))}>Week of ${esc(day(m.w.from))} to ${esc(day(m.w.to))}</h1>` +
      `<p class="bl-meta"><span${tag(k.SRC)}>${esc(k.sessionPlain(k.session()))}.</span> <span data-ui>Meeting ${esc(k.longDay(m.w.to))}.</span> ${by ? `<span${tag(k.SRC)}>${esc(by)}.</span>` : ""}</p>` +
      `<div class="bl-rep-tools bl-noprint">` +
      `<div class="bl-filt bl-weeks" role="group" aria-label="Week">${m.weeks.map((w) =>
        `<button class="sg-chip${w.from === m.w.from ? " sg-chip--on" : ""} bl-opt" type="button" data-bills-r="week" data-val="${esc(w.from)}" aria-pressed="${w.from === m.w.from}" data-ui>${esc(day(w.from).replace(/^\w+, /, ""))}</button>`).join("")}</div>` +
      `<div class="bl-rep-acts">${ui.seg([{ value: "team", label: "Team" }, { value: "mine", label: "Mine" }], st.scope, { name: "scope", aria: "Whose bills", attrs: 'data-bills-r="scope"' })}` +
      ui.button("Copy", { kind: "secondary", size: "s", icon: "copy", attrs: 'data-bills-r="copy"' }) +
      ui.button("Print", { kind: "secondary", size: "s", icon: "doc", attrs: 'data-bills-r="print"' }) + `</div></div></header>`;
    const tallies = `<div class="bl-tally">` +
      tally(m.list.filter((b) => !b.resolution).length, "Filed this week", src(m.list)) +
      (st.scope === "mine" ? tally(m.mine.length, m.digitsOn ? "On my digits" : "With my review", [...src(m.mine), k.SRC]) : "") +
      tally(m.reviewed, "Reviewed", [...src(m.bills), k.SRC]) +
      tally(m.bills.length - m.reviewed, "Not reviewed", [...src(m.bills), k.SRC]) +
      tally(m.approp.length, "Appropriations set aside", src(m.approp)) + `</div>`;
    const last = (lastH || lastS) ? `<p class="bl-rep-last"><span data-ui>Last bill filed this week:</span> ` +
      [lastH, lastS].filter(Boolean).map((b) => `<a href="${esc(B().route(b))}"${tag(b.src)}>${esc(b.id)}</a>`).join(", ") + `</p>` : "";
    const tables = m.tables ? m.tables.map((t) => {
      const name = t.reviewer ? t.reviewer.name : "No reviewer yet";
      const label = `Bills ending in ${t.digit}`;
      return `<section class="bl-rep-sec" aria-label="${esc(`${label}, ${name}`)}">` +
        `<div class="bl-rep-sec-h"><h2 class="sg-sec"${tag(k.SRC)}>${esc(label)}${st.scope === "mine" ? "" : `<span class="vh">, </span><span class="bl-rep-who">${esc(name)}</span>`}</h2><span class="bl-sec-n"${tag(src(t.list))}>${esc(t.list.length)}</span></div>` +
        liveTable(t.list, `${label}, ${name}`, m) + `</section>`;
    }).join("") : routedTables(m.routed, (l, label) => liveTable(l, label, m));
    const none = (m.tables ? m.tables.length : m.bills.length) ? "" : `<p class="bl-none"${tag(src(m.list), k.SRC)}>${st.scope === "mine" ? (m.digitsOn ? (m.mineD.length ? "None of this week's bills end in your digits." : "No digits are yours yet. An admin assigns them on the review desk.") : "None of this week's bills have your review yet.") : "No bills filed this week."}</p>`;
    const res = m.res.length ? `<section class="bl-rep-sec" aria-label="Resolutions"><div class="bl-rep-sec-h"><h2 class="sg-sec" data-ui>Resolutions</h2><span class="bl-sec-n"${tag(src(m.res))}>${esc(m.res.length)}</span></div>${liveTable(m.res, "Resolutions", m)}</section>` : "";
    const ap = m.approp.length ? `<section class="bl-rep-sec" aria-label="Appropriations"><details class="bl-ap"><summary class="bl-ap-s"${tag(src(m.approp))}>${esc(m.approp.length)} appropriation ${m.approp.length === 1 ? "bill" : "bills"} set aside, not read</summary>` +
      `<ul class="bl-ap-list">${m.approp.map((b) => `<li><a href="${esc(B().route(b))}"${tag(b.src)}>${esc(b.id)}</a> <span${tag(b.src)}>${esc(B().title(b))}</span></li>`).join("")}</ul></details></section>` : "";
    return `<article class="bl bl-rep" data-mark-scope>${head}${tallies}${last}${none}${tables}${res}${ap}</article>`;
  };
  const liveTSV = (st) => {
    const m = liveModel(st.week, st.scope);
    if (!m.w) return "";
    const k = DK(), named = st.scope === "team";
    const head = ["Weekly bill report", (SG.account && SG.account.firm) || "", k.sessionPlain(k.session()), `Week of ${day(m.w.from)} to ${day(m.w.to)}. Meeting ${k.longDay(m.w.to)}.`].filter(Boolean);
    const cols = ["Filed", "Bill", "Description", "Category", "Action"].join("\t");
    const line = (b) => {
      const es = m.ent.get(b.key) || [], done = es.filter((e) => e.reviewed);
      const notes = es.filter((e) => e.note).map((e) => (named && es.length > 1 ? `${e.name}: ${e.note}` : e.note));
      return [b.filed, b.id, [B().title(b), ...notes].join(" "), [...new Set(es.flatMap((e) => e.sections))].join("; "),
        done.length ? done.map((e) => (named ? `${e.name}: ${e.action}` : e.action)).join(" ") : "Not reviewed"].map(tsv).join("\t");
    };
    const blocks = m.tables ? m.tables.map((t) => [`Bills ending in ${t.digit}${named ? `, ${t.reviewer ? t.reviewer.name : "no reviewer yet"}` : ""}`, cols, ...t.list.map(line)].join("\n"))
      : m.routed.groups.map((g) => [!m.routed.rules.length ? "Bills filed this week" : g.name ? `Routed to ${g.name}` : "Not routed", cols, ...g.list.map(line)].join("\n"));
    if (m.res.length) blocks.push(["Resolutions", cols, ...m.res.map(line)].join("\n"));
    if (m.approp.length) blocks.push(`Appropriations set aside, not read: ${m.approp.map((b) => b.id).join(", ")}.`);
    return [head.join("\n"), ...blocks].join("\n\n");
  };

  const reportPage = (st) => {
    if (B().live()) return liveReportPage(st);
    const m = reportModel(st.week, st.scope);
    if (!m.w) return `<div class="bl bl-rep">${ui.empty({ icon: "doc", title: "No bills filed yet", action: { label: "Bills", href: "#/bills", icon: "back" } })}</div>`;
    const src = (l) => l.map((b) => b.src);
    const lastH = lastOf(m.list, "H"), lastS = lastOf(m.list, "S");
    const wk = (w) => `${fMonthDay.format(new Date(noon(w.from)))} to ${fMonthDay.format(new Date(noon(w.to)))}`;
    const head = `<header class="bl-rep-h">` +
      `<p class="pg-kick"><a class="pg-kick-n" href="#/bills" data-ui>Bills</a><span class="pg-kick-i" data-ui>Weekly report</span>${ui.flag("demo")}</p>` +
      `<h1 class="pg-title bl-rep-t"${tag(src(m.list))}>Week of ${esc(fMonthDay.format(new Date(noon(m.w.from))))}</h1>` +
      `<p class="bl-meta"><span${tag(src(m.list))}>Bills filed ${esc(wk(m.w))}.</span> ${m.me ? `<span${tag(m.me.src)}>Prepared by ${esc(m.me.name)}.</span>` : ""}</p>` +
      `<div class="bl-rep-tools bl-noprint">` +
      `<div class="bl-filt bl-weeks" role="group" aria-label="Week">${m.weeks.map((w) =>
        `<button class="sg-chip${w.from === m.w.from ? " sg-chip--on" : ""} bl-opt" type="button" data-bills-r="week" data-val="${esc(w.from)}" aria-pressed="${w.from === m.w.from}" data-ui>${esc(fMonthDay.format(new Date(noon(w.from))).replace(/^(\w{3})\w*/, "$1"))}</button>`).join("")}</div>` +
      `<div class="bl-rep-acts">${ui.seg([{ value: "team", label: "Team" }, { value: "mine", label: "Mine" }], st.scope, { name: "scope", aria: "Whose bills", attrs: 'data-bills-r="scope"' })}` +
      ui.button("Copy", { kind: "secondary", size: "s", icon: "save", attrs: 'data-bills-r="copy"' }) +
      ui.button("Print", { kind: "secondary", size: "s", icon: "doc", attrs: 'data-bills-r="print"' }) + `</div></div></header>`;
    const tallies = `<div class="bl-tally">` +
      tally(m.list.length, "Filed this week", src(m.list)) +
      tally(m.mine.length, "On my list", [...src(m.mine), ...B().deskSrc()]) +
      tally(m.reviewed, "Reviewed", src(m.bills)) +
      tally(m.bills.length - m.reviewed, "Not reviewed", src(m.bills)) +
      tally(m.approp.length, "Appropriations", src(m.approp)) + `</div>`;
    const last = (lastH || lastS) ? `<p class="bl-rep-last"><span data-ui>Last bill filed this week:</span> ` +
      [lastH, lastS].filter(Boolean).map((b) => `<a href="${esc(B().route(b))}"${tag(b.src)}>${esc(b.id)}</a>`).join(", ") + `</p>` : "";
    const tables = !m.tables ? routedTables(m.routed, (l, label) => table(l, label)) : m.tables.map((t) => {
      const name = t.mate ? t.mate.name : "";
      const label = `Bills ending in ${t.digits.join(" or ")}`;
      return `<section class="bl-rep-sec" aria-label="${esc(`${label}, ${name}`)}">` +
        `<div class="bl-rep-sec-h"><h2 class="sg-sec"${tag(t.id, B().deskSrc())}>${esc(label)}<span class="vh">, </span><span class="bl-rep-who">${esc(name)}</span></h2><span class="bl-sec-n"${tag(src(t.list))}>${esc(t.list.length)}</span></div>` +
        (t.list.length ? table(t.list, `${label}, ${name}`) : `<p class="bl-none"${tag(src(m.list))}>None filed this week.</p>`) + `</section>`;
    }).join("");
    const res = m.res.length ? `<section class="bl-rep-sec" aria-label="Resolutions"><div class="bl-rep-sec-h"><h2 class="sg-sec" data-ui>Resolutions</h2><span class="bl-sec-n"${tag(src(m.res))}>${esc(m.res.length)}</span></div>${table(m.res, "Resolutions")}</section>` : "";
    const ap = m.approp.length ? `<section class="bl-rep-sec" aria-label="Appropriations"><details class="bl-ap"><summary class="bl-ap-s"${tag(src(m.approp))}>${esc(m.approp.length)} appropriation ${m.approp.length === 1 ? "bill" : "bills"} set aside, not read</summary>` +
      `<ul class="bl-ap-list">${m.approp.map((b) => `<li><a href="${esc(B().route(b))}"${tag(b.src)}>${esc(b.id)}</a> <span${tag(b.src)}>${esc(B().title(b))}</span></li>`).join("")}</ul></details></section>` : "";
    return `<article class="bl bl-rep" data-mark-scope>${head}${tallies}${last}${tables}${res}${ap}</article>`;
  };
  const reportTSV = (st) => {
    if (B().live()) return liveTSV(st);
    const m = reportModel(st.week, st.scope);
    const digits = !!m.tables, k = SG.lane && SG.lane.desk;
    const lines = [["Filed", "Bill", "Description", "Category", "Action", digits ? "Reviewer" : "Routed to"].join("\t")];
    [...m.bills, ...m.res].forEach((b) => {
      const v = B().review(b), as = digits ? B().assignee(b) : null;
      lines.push([b.filed, b.id, [b.title, v && v.r.note].filter(Boolean).join(" "), v && v.r.sections ? v.r.sections.join(", ") : "",
        v ? B().actionText(v.r) : "Not reviewed", digits ? (as && as.mate ? as.mate.name : "") : (k && k.routeTargets ? k.routeTargets(b).join(", ") : "")].map(tsv).join("\t"));
    });
    return lines.join("\n");
  };

  /* Bills and Amendments are one place (Tal, Nov 13): two tabs over the page, each its own route; the Amendments tab
     carries the count of new amendments on your watch lists, as the nav's Bills item does */
  SG.billsTabs = (cur) => {
    const AA = SG.lane && SG.lane.amendAlerts;
    const C = SG.lane && SG.lane.college;
    const u = AA && C && C.ready() ? db(() => AA.unread().length, 0) : 0;
    return { id: "bills", label: "Bills and amendments", current: cur, items: [
      { id: "bills", label: "Bills", href: "#/bills" },
      { id: "amendments", label: "Amendments", href: "#/bills/amendments", count: u || null, src: u ? db(() => AA.unreadSrc(), null) : null },
    ].filter((t) => t.id !== "amendments" || can("amendments")) };
  };

  SG.surface("bills", {
    routes: ["/bills", "/bills/report"],
    render(route, root) {
      const isReport = route.path === "/bills/report";
      if (SG.shell && typeof SG.shell.back === "function") SG.shell.back(isReport ? "#/bills" : "#/today");
      if (!B()) {
        root.innerHTML = ui.empty({ icon: "doc", title: "Bills", body: "The bills did not load." });
        return { title: "Bills", tab: "bills" };
      }
      const offs = [];
      let onClick, onInput;
      /* apply any filter or search params from the URL hash query so links and reloads preserve the view */
      const rq = !isReport && route.query ? route.query : null;
      if (!isReport) viewSubject = "all";
      if (rq && (Object.keys(rq).length || history.state?.billsView)) {
        const patch = rq.subject || history.state?.billsView ? { ...DEF } : {};
        if (SG.subjects.list().some(s => s.slug === rq.subject)) patch.subject = rq.subject;
        /* ?session= in any spelling ("2025R", "2025 regular"); a past session from a link opens its whole list, not Recent */
        const sQ = rq.session ? SG.sessions.code(rq.session) : "";
        if (sQ && catalogSessions().includes(sQ)) patch.session = sQ;
        if (rq.view && ["recent", "all", "mine"].includes(rq.view)) patch.view = rq.view;
        else if (patch.session && SG.sessions.past(patch.session) && getView().view === "recent") patch.view = "all";
        /* a session spelled some other way, or a view the session changed, goes back into the address as the code */
        const reword = !!patch.session && (patch.session !== rq.session || (patch.view && patch.view !== rq.view));
        if (rq.chamber && ["all", "H", "S"].includes(rq.chamber)) patch.chamber = rq.chamber;
        if (rq.state && ["all", "open", "law", "dead"].includes(rq.state)) patch.state = rq.state;
        if (rq.approp === "1" || rq.approp === "0") patch.approp = rq.approp === "1";
        if (rq.list) patch.list = rq.list;
        if (rq.priority) patch.priority = rq.priority;
        if (rq.sort && ["default", "priority"].includes(rq.sort)) patch.sort = rq.sort;
        if (rq.agenda === "1" || rq.agenda === "0") patch.agenda = rq.agenda === "1";
        if (typeof rq.q === "string") patch.q = rq.q;
        if (Object.keys(patch).length) setView(patch, { quiet: !reword });
      }
      if (!isReport) {
        /* the open row: its bill's controls open in place under it (B), in whichever section it was clicked */
        const paneOn = () => true;
        const paintPeek = () => {
          root.querySelectorAll("[data-bills-peek]").forEach((p) => p.remove());
          let row = null;
          root.querySelectorAll(".bl-row:not(.bl-row--txt)").forEach((r) => {
            const on = !!selKey && r.getAttribute("data-bill-key") === selKey && r.getAttribute("data-bills-sec") === selSec;
            r.classList.toggle("is-sel", on);
            const wrap = r.closest(".bl-row-w");
            if (wrap) wrap.classList.toggle("is-sel", on);
            r.setAttribute("aria-expanded", String(on));
            if (on && !row) row = r;
          });
          if (!row) return;
          const p = document.createElement("div");
          p.className = "bl-xp";
          p.setAttribute("data-bills-peek", "");
          p.innerHTML = ui.billsPeek(B().get(selKey));
          (row.closest(".bl-row-w") || row).after(p);
          ui.wire && ui.wire(p);
        };
        const paintList = () => {
          const el = root.querySelector("[data-bills-list]");
          if (!el) return paint();
          el.innerHTML = listHTML(getView());
          const mb = root.querySelector('.bl-tools [data-bills-f="view"][data-val="mine"]');
          if (mb) { const n = mineCount(); mb.textContent = n ? `Mine ${n}` : "Mine"; }
          const mh = root.querySelector("[data-bills-minen]");
          if (mh) mh.textContent = mh.textContent.replace(/^\d+/, String(mineCount()));
          const v0 = getView();
          [["#bl-new", () => newestHTML(B().now())], ["#bl-yours", () => yoursHTML(mineCount())]].forEach(([q, f]) => { const x = root.querySelector(q); if (x) x.outerHTML = f(); });
          const dk = root.querySelector(".bl-desk");
          if (dk) dk.outerHTML = deskHTML();
          paintCounts(v0);
          paintPeek();
          askText();
        };
        const paint = () => { root.innerHTML = listPage(getView()); ui.wire && ui.wire(root); paintPeek(); askText(); };
        /* the text search runs once per query: the app's own text first, then the platform's for 2027 pre-files a
           moment later; a reply to an older query is dropped */
        let webT = null;
        const fillText = () => {
          const el = root.querySelector("[data-bills-list]");
          if (!el || !root.isConnected) return;
          const v = getView();
          const box = el.querySelector("[data-bills-text]");
          /* the list's own empty state depends on the text result, so the whole list redraws */
          if (!filtered(v).length) el.innerHTML = listHTML(v);
          else if (box) box.outerHTML = textHTML(v);
          paintCounts(v);
        };
        /* the stage bar and the Session menu's first choice follow the text hits as they arrive */
        const paintCounts = (v) => {
          const subject = root.querySelector('[data-bills-s="Subject"]');
          if (subject) subject.innerHTML = optionsHTML(subjectOptions(v), v.subject);
          const sb = root.querySelector("[data-bills-sbw]");
          if (sb) sb.innerHTML = stagesHTML(v);
          /* the Session picker's counts follow the other filters; its options are rewritten in place, so focus stays */
          const ss = root.querySelector('[data-bills-s="Session"]');
          if (ss) {
            const tmp = document.createElement("div");
            tmp.innerHTML = sessHTML(v);
            const next = tmp.querySelector("select");
            const same = next && [...next.options].map((o) => o.value).join() === [...ss.options].map((o) => o.value).join();
            if (same) { [...next.options].forEach((o, i) => { ss.options[i].textContent = o.textContent; }); ss.value = next.value; }
            else if (next) { const had = document.activeElement === ss; ss.closest(".bl-sess").replaceWith(tmp.firstElementChild); if (had) root.querySelector('[data-bills-s="Session"]')?.focus({ preventScroll: true }); }
          }
        };
        const askText = () => {
          const q = textQ(getView());
          if (!q || txt.q === q || !SG.db || typeof SG.db.searchText !== "function") return;
          if (txt.q !== q) { txt.q = q; txt.res = null; txt.web = false; txt.n = TXT_SHOW; txt.fix = null; }
          clearTimeout(webT);
          SG.db.searchText(q, { limit: 200, web: false }).then(async (r) => {
            if (txt.q !== q) return;
            /* nothing matched what was typed: try the catalog's closest words first, then the bill text's */
            const v0 = getView();
            if (!r.hits.length && !filtered(v0).length && SG.db.typo) {
              const c = SG.db.typo.correctQuery(q, catalogVocab());
              let f = null;
              if (c && filtered({ ...v0, q: c }).length) f = { to: c, res: await SG.db.searchText(c, { limit: 200, web: false }) };
              else {
                const t = await SG.db.searchText(q, { limit: 200, web: false, fix: true });
                if (t.correctedQuery) f = { to: t.correctedQuery, res: t };
              }
              if (txt.q !== q) return;
              if (f) { txt.fix = f.to; r = f.res; }
            }
            txt.res = r;
            /* a correction changes the rows above the text hits too, so the whole list redraws */
            if (txt.fix) { const el = root.querySelector("[data-bills-list]"); if (el && root.isConnected) { el.innerHTML = listHTML(getView()); paintCounts(getView()); paintPeek(); } }
            else fillText();
            webT = setTimeout(() => {
              if (txt.q !== q || !root.isConnected) return;
              SG.db.searchText(txt.fix || q, { limit: 200, web: true }).then((w) => {
                if (txt.q !== q || !w.web.hits.length) return;
                txt.res = w;
                fillText();
              });
            }, 450);
          });
        };
        /* the bar follows the view: the scope's pressed button, the Filters popover and its count, the chips; focus stays on
           the control that had it */
        const syncTools = () => {
          const v = getView();
          root.querySelectorAll('.bl-tools [data-bills-f="view"]').forEach((b) => b.setAttribute("aria-pressed", String(v.view === b.getAttribute("data-val"))));
          const f = root.querySelector("[data-bills-filt]");
          if (f) {
            const a = document.activeElement;
            const key = a && f.contains(a) ? (a.getAttribute("data-bills-s") ? `[data-bills-s="${a.getAttribute("data-bills-s")}"]`
              : a.getAttribute("data-bills-f") ? `[data-bills-f="${a.getAttribute("data-bills-f")}"]` : a.classList.contains("bl-filt-done") ? ".bl-filt-done" : ".bl-filt-b") : null;
            f.outerHTML = filtHTML(v);
            fitFilt();
            const again = key && (root.querySelector(`[data-bills-filt] ${key}`) || root.querySelector(".bl-filt-b"));
            if (again) { try { again.focus({ preventScroll: true }); } catch (x) { /* gone */ } }
          }
          const c = root.querySelector("[data-bills-chips]");
          if (c) c.outerHTML = chipsHTML(v);
        };
        /* the Filters popover opens and closes in place; Escape or a click outside it closes it */
        /* the popover never runs under the phone's tab bar or off the screen: it scrolls inside the room it has */
        const fitFilt = () => {
          const pop = root.querySelector("#bl-filt-pop");
          if (!pop || pop.hidden) return;
          pop.style.maxHeight = "";
          const dock = [...document.querySelectorAll(".sg-dock")].map((d) => d.getBoundingClientRect()).find((r) => r.height > 0 && r.top > 0);
          const floor = dock ? dock.top : window.innerHeight;
          pop.style.maxHeight = `${Math.max(240, Math.floor(floor - pop.getBoundingClientRect().top - 12))}px`;
        };
        const setFilt = (open, o = {}) => {
          filtOpen = !!open;
          const btn = root.querySelector(".bl-filt-b"), pop = root.querySelector("#bl-filt-pop");
          if (btn) btn.setAttribute("aria-expanded", String(filtOpen));
          if (pop) pop.hidden = !filtOpen;
          fitFilt();
          if (filtOpen && o.focus && pop) { const first = pop.querySelector("select, button"); if (first) { try { first.focus({ preventScroll: true }); } catch (x) { /* gone */ } } }
          if (!filtOpen && o.focus && btn) { try { btn.focus({ preventScroll: true }); } catch (x) { /* gone */ } }
        };
        const onDocClick = (e) => {
          if (!filtOpen || !root.isConnected) return;
          const t = e.target;
          if (t && t.closest && (t.closest("[data-bills-filt]") || t.closest(".sg-layer, dialog, .sg-pop, .sg-sheet"))) return;
          setFilt(false);
        };
        document.addEventListener("click", onDocClick, true);
        offs.push(() => document.removeEventListener("click", onDocClick, true));
        const select = (key, o = {}) => {
          if (o.sec === undefined) o.sec = selSec || "find";
          if (o.toggle && key === selKey && o.sec === selSec) key = null;
          selKey = key;
          selSec = key ? o.sec : null;
          paintPeek();
          const r = key && (root.querySelector(`.bl-row[data-bill-key="${CSS.escape(key)}"][data-bills-sec="${selSec}"]`) || root.querySelector(`.bl-row[data-bill-key="${CSS.escape(key)}"]`));
          if (r && o.scroll) r.scrollIntoView({ block: "nearest" });
          if (r && o.focus) { try { r.focus({ preventScroll: true }); } catch (x) { /* gone */ } }
        };
        paint();
        if (viewSubject !== "all" && !history.state?.billsView) {
          // Land discovery links on their filtered results after the router restores scroll.
          let frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => root.querySelector("#bl-find")?.scrollIntoView({ block: "start" }));
          });
          offs.push(() => cancelAnimationFrame(frame));
        }
        onClick = (e) => {
          const t = e.target && e.target.closest ? e.target : null;
          if (!t || t.closest("[data-cd]")) return;
          /* a search the live session has no bill for: Past sessions on (Settings), and the same search over every session */
          if (t.closest("[data-bills-past]")) { e.preventDefault(); SG.store.set("past_sessions", true); setView({ session: "all" }); Object.assign(txt, { q: null, res: null, fix: null }); SG.render(); return; }
          const more = t.closest("[data-bills-txt-more]");
          if (more && root.contains(more)) {
            e.preventDefault();
            const at = txt.n;
            txt.n += TXT_SHOW;
            fillText();
            const next = root.querySelectorAll(".bl-row--txt")[at];
            if (next) { try { next.focus({ preventScroll: true }); } catch (x) { /* gone */ } }
            return;
          }
          const ft = t.closest("[data-bills-filt-t]");
          if (ft && root.contains(ft)) { e.preventDefault(); setFilt(!filtOpen, { focus: e.detail === 0 || !filtOpen || ft.classList.contains("bl-filt-done") }); return; }
          const clr = t.closest("[data-bills-clear]");
          if (clr && root.contains(clr)) {
            e.preventDefault();
            const k = clr.getAttribute("data-bills-clear"), inPop = !!clr.closest("#bl-filt-pop");
            setView(k === "all" ? { ...CLEAR } : { [k]: CLEAR[k] });
            if (k === "all" || k === "list") paint(); else { syncTools(); paintList(); }
            const back = inPop ? root.querySelector(".bl-filt-done") : root.querySelector(".bl-chip") || root.querySelector(".bl-filt-b");
            if (back) { try { back.focus({ preventScroll: true }); } catch (x) { /* gone */ } }
            return;
          }
          /* a row's quick action: Support, Oppose or the watchlist, in one click */
          const qa = t.closest("[data-bills-qa]");
          if (qa && root.contains(qa)) {
            e.preventDefault();
            const key = qa.getAttribute("data-key"), b = B().get(key), k = qa.getAttribute("data-bills-qa"), val = qa.getAttribute("data-val") || "";
            if (!b) return;
            let said = "";
            if (k === "follow") { const was = B().tags(b).follow; B().toggleFollow(b); said = was ? `${b.id} untracked` : `${b.id} tracked`; }
            else if (k === "action") { const r = B().mine(b) || {}; B().setMine(b, { action: r.action === val ? null : val }); said = r.action === val ? `Position cleared on ${b.id}` : `${val} on ${b.id}`; }
            paintList();
            if (said && ui.toast) ui.toast(said, { from: qa });
            return;
          }
          const pk = t.closest("[data-peek]");
          if (pk && root.contains(pk)) {
            e.preventDefault();
            const b = selKey && B().get(selKey);
            if (!b || pk.disabled) return;
            const k = pk.getAttribute("data-peek"), val = pk.getAttribute("data-val") || "";
            if (k === "follow") B().toggleFollow(b);
            else if (k === "status") B().setStatus(b, val);
            else if (k === "step") B().setReviewStep(b, val);
            else if (k === "action") { const r = B().mine(b) || {}; B().setMine(b, { action: r.action === val ? null : val }); }
            else if (k === "priority") B().setPriority(b, B().priority(b) === val ? "" : val);
            paintList();
            const again = root.querySelector(`[data-peek="${k}"]${pk.getAttribute("data-val") ? `[data-val="${CSS.escape(pk.getAttribute("data-val"))}"]` : ""}`);
            if (again) { try { again.focus({ preventScroll: true }); } catch (x) { /* gone */ } }
            return;
          }
          const row = t.closest(".bl-row:not(.bl-row--txt)");
          if (row && root.contains(row) && paneOn() && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.detail < 2) {
            e.preventDefault();
            select(row.getAttribute("data-bill-key"), { toggle: true, sec: row.getAttribute("data-bills-sec") || "find" });
            return;
          }
          const jumpTo = (k) => { const x = root.querySelector(`#bl-${k}`); if (x) x.scrollIntoView({ behavior: "smooth", block: "start" }); };
          const j = t.closest("[data-bills-jump]");
          if (j && root.contains(j) && !j.hasAttribute("data-bills-f")) {
            e.preventDefault();
            root.querySelectorAll(".bl-jump a").forEach((x) => (x === j ? x.setAttribute("aria-current", "true") : x.removeAttribute("aria-current")));
            jumpTo(j.getAttribute("data-bills-jump"));
            return;
          }
          const b = t.closest("[data-bills-f]");
          if (!b || !root.contains(b)) return;
          e.preventDefault();
          const f = b.getAttribute("data-bills-f"), val = b.getAttribute("data-val");
          setView({ [f]: f === "approp" || f === "agenda" ? val === "1" : val });
          syncTools();
          paintList();
          if (b.hasAttribute("data-bills-jump")) jumpTo(b.getAttribute("data-bills-jump"));
        };
        /* a double click on a row opens the bill's text (or its page when the text is not built), even beside the pane */
        const onDbl = (e) => {
          const row = e.target && e.target.closest ? e.target.closest(".bl-row:not(.bl-row--txt)") : null;
          if (!row || !root.contains(row)) return;
          const b = B().get(row.getAttribute("data-bill-key"));
          location.hash = b ? B().readRoute(b) : row.getAttribute("href");
        };
        const onChange = (e) => {
          /* the peek's own controls (your status and the follow mark) save on change */
          const pk = e.target && e.target.getAttribute && e.target.getAttribute("data-peek-set");
          if (pk) {
            const b = selKey && B().get(selKey);
            if (!b) return;
            if (pk === "follow") B().setTracked(b, !!e.target.checked);
            else if (pk === "status") B().setStatus(b, e.target.value);
            else if (pk === "priority") B().setPriority(b, e.target.value);
            const id = e.target.id;
            paintList();
            const again = id ? root.querySelector(`#${CSS.escape(id)}`) : null;
            if (again) { try { again.focus({ preventScroll: true }); } catch (x) { /* gone */ } }
            return;
          }
          const s = e.target && e.target.getAttribute && e.target.getAttribute("data-bills-s");
          if (!s) return;
          if (s === "List" && e.target.value === NEW_LIST) {
            const v = getView();
            e.target.value = listOf(v) ? v.list : "all";
            if (C() && C().openNewList) C().openNewList(e.target);
            return;
          }
          /* W106A: a past session picked from Recent opens its whole list (All), so its bills show in one pick */
          if (s === "Session") {
            const code = e.target.value === "all" ? "all" : SG.sessions.code(e.target.value) || "all";
            setView({ session: code, ...(SG.sessions.past(code) && getView().view === "recent" ? { view: "all" } : {}) });
            syncTools();
            paintList();
            return;
          }
          setView({ [s.toLowerCase()]: e.target.value }, { push: s === "Subject" });
          /* a list holds bills from other sessions, so the Session menu follows the list */
          if (s === "List") { const v = getView(); if (v.session !== "all" && !sessionsIn(baseOf(v)).includes(v.session)) setView({ session: "all" }); paint(); root.querySelector('[data-bills-s="List"]')?.focus({ preventScroll: true }); return; }
          syncTools();
          paintList();
        };
        /* keys (earlier bill desk's): j/k or arrows move, Enter opens, / searches, w watchlist, r Reviewing, x Not relevant */
        const onKey = (e) => {
          if (!root.isConnected || e.metaKey || e.ctrlKey || e.altKey || SG.oneKey(e)) return;
          const tg = e.target, typing = tg && (tg.tagName === "INPUT" || tg.tagName === "TEXTAREA" || tg.tagName === "SELECT" || tg.isContentEditable);
          /* the page's keys run in the capture phase and stop there, so the shell's own "/" (the app search) and j and k
             never act on the same press */
          const own = () => { e.preventDefault(); e.stopPropagation(); };
          if (e.key === "Escape" && filtOpen) { own(); setFilt(false, { focus: !!(tg && tg.closest && tg.closest("[data-bills-filt]")) }); return; }
          /* a layer on top (a dialog, a sheet, the app search, a popover) keeps its own keys */
          if (document.querySelector("dialog[open], .sg-sheet.is-open, .sg-pal.is-open, .sg-pop")) return;
          if (e.key === "/" && !typing) { const q = root.querySelector("[data-bills-q]"); if (q) { own(); q.focus(); } return; }
          if (typing) { if (e.key === "Escape" && tg.hasAttribute && tg.hasAttribute("data-bills-q")) tg.blur(); return; }
          const list = visible(getView());
          if (!list.length) return;
          /* nothing selected yet: j and k start on the first row */
          const at = list.findIndex((b) => b.key === selKey), i = Math.max(0, at);
          if (e.key === "j" || e.key === "ArrowDown") { own(); select(list[at < 0 ? 0 : Math.min(i + 1, list.length - 1)].key, { sec: "find", scroll: true, focus: true }); }
          else if (e.key === "k" || e.key === "ArrowUp") { own(); select(list[at < 0 ? 0 : Math.max(i - 1, 0)].key, { sec: "find", scroll: true, focus: true }); }
          else if (e.key === "Enter" && selKey && paneOn() && !(tg && tg.closest && tg.closest("button, a:not(.bl-row)"))) { own(); location.hash = B().readRoute(B().get(selKey)); }
          else if (selKey && paneOn() && (e.key === "w" || e.key === "r" || e.key === "x")) {
            own();
            const b = B().get(selKey);
            if (e.key === "w") B().toggleFollow(b);
            /* W105B: x is Dismiss (the stored Not relevant, with the status it replaced kept for Restore) */
            else if (e.key === "x") B().dismiss(b);
            else B().setStatus(b, "Reviewing");
            paintList();
          }
        };
        let searchTimer = null;
        offs.push(() => clearTimeout(searchTimer));
        onInput = (e) => {
          if (!e.target || !e.target.hasAttribute || !e.target.hasAttribute("data-bills-q")) return;
          clearTimeout(searchTimer);
          const val = e.target.value;
          searchTimer = setTimeout(() => { setView({ q: val }); paintList(); }, 120);
        };
        root.addEventListener("dblclick", onDbl);
        root.addEventListener("change", onChange);
        document.addEventListener("keydown", onKey, true);
        offs.push(() => { root.removeEventListener("dblclick", onDbl); root.removeEventListener("change", onChange); document.removeEventListener("keydown", onKey, true); });
        let lastDay = SG.time.ymd(SG.clock.now());
        offs.push(SG.on("tick", () => { const d = SG.time.ymd(SG.clock.now()); if (d !== lastDay) { lastDay = d; paintList(); } }));
        offs.push(SG.on("bills:review", paintList), SG.on("follows", paintList), SG.on("saved", paintList));
        /* a watch list made, renamed or deleted elsewhere: the List menu and the rows follow; a list that is gone falls back to every bill */
        offs.push(SG.on("college", () => {
          if (!root.isConnected || (C() && C().addOpen && C().addOpen())) return;
          const v = getView();
          if (v.list !== "all" && !listOf(v)) setView({ list: "all" });
          const a = document.activeElement, typing = a && root.contains(a) && a.hasAttribute && a.hasAttribute("data-bills-q");
          if (typing) paintList(); else paint();
        }));
      } else {
        const st = { week: null, scope: "team" };
        const paint = () => { root.innerHTML = reportPage(st); ui.wire && ui.wire(root); };
        paint();
        onClick = (e) => {
          const b = e.target && e.target.closest ? e.target.closest("[data-bills-r]") : null;
          if (!b || !root.contains(b)) return;
          const r = b.getAttribute("data-bills-r");
          e.preventDefault();
          if (r === "week") { st.week = b.getAttribute("data-val"); paint(); }
          else if (r === "scope") { st.scope = b.getAttribute("data-val"); paint(); }
          else if (r === "print") { try { window.print(); } catch (x) { /* print unavailable */ } }
          else if (r === "copy") {
            const text = reportTSV(st);
            const done = () => { if (ui.toast) ui.toast("Copied the report as rows"); };
            try { navigator.clipboard.writeText(text).then(done, () => {}); } catch (x) { /* clipboard unavailable */ }
          }
        };
        offs.push(SG.on("bills:review", paint), SG.on("desk", paint));
      }
      root.addEventListener("click", onClick);
      if (onInput) root.addEventListener("input", onInput);
      const title = isReport ? "Weekly bill report" : "Bills";
      if (SG.shell && typeof SG.shell.title === "function") SG.shell.title(title, null);
      return {
        title, tab: "bills",
        cleanup() {
          root.removeEventListener("click", onClick);
          if (onInput) root.removeEventListener("input", onInput);
          offs.forEach((off) => { try { off(); } catch (x) { /* gone */ } });
        },
      };
    },
  });
})();
