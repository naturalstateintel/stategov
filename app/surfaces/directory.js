/* #/people and #/committees: the two directories (Tal, Nov 13: "How do I get to a specific committee page ... or to a
   legislator page?"). Both are places in the sidebar and the phone Menu, and both open the record pages that already
   exist (#/legislator/:slug, #/committee/:slug).

   People: every seated member from the record, Senate then House, each by last name. Search by name or district, and
   narrow by chamber or by one committee (the row then says the member's role on it). The record's one vacant seat is
   listed as vacant. There is no party filter: StateGov carries no party labels (DATA-CONTRACT, build_bundle.py).
   Committees: every committee the record lists, by chamber. Search by name or by a leader's name, narrow by chamber.
   Each row names its chair (or co-chairs) from the roster and its next posted meeting when one is on the record; with
   no meeting posted the row says nothing about meetings.
   Rows sit in one raised list per chamber (the kit's .sg-list), hairlines between. The view (chamber, committee, words)
   is kept for the visit; a link may set it once (#/people?committee=<slug>, #/committees?chamber=J). */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const can = (k) => (SG.can ? SG.can(k) : true);
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("directory:", e && e.message); return fallback; }
  };
  const ids = (...xs) => ui.ids(...xs);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const ROLE = { chair: "Chair", co_chair: "Co-chair", vice_chair: "Vice chair", member: "Member" };
  const ROLE_RANK = { chair: 0, co_chair: 1, vice_chair: 2, member: 3 };
  const CH_NAME = { S: "Senate", H: "House", J: "Joint" };
  const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const nb = (s) => String(s || "").replace(/ +/g, " ");

  /* ---------- the record, read once per visit ---------- */
  /* every committee with its roster (SG.db.committee): the People filter and the Committees rows both read it */
  let cache = null;
  const records = () => {
    if (cache) return cache;
    /* SG-65: title case after a hyphen or slash ("Joint Budget-Peer Review"; SG.people.cmCase) */
    /* rules 26 and 62: one committee naming style, "House Revenue & Taxation", "Senate Revenue & Tax" */
    const fix = (t) => { const c = t && SG.people && typeof SG.people.cmCase === "function" ? SG.people.cmCase(t) : t; return c && String(c).replace(/\bRevenue and Tax(ation)?\b/g, "Revenue & Tax$1"); };
    const list = (db(() => SG.db.committees(), []) || []).map((lite) => db(() => SG.db.committee(lite.committee_id || lite.slug), null)).filter(Boolean)
      .map((c) => ({ ...c, short: fix(c.short), name: fix(c.name) }));
    const seats = new Map();
    for (const c of list) for (const r of c.roster || []) {
      if (!r.legislator_id) continue;
      if (!seats.has(r.legislator_id)) seats.set(r.legislator_id, []);
      seats.get(r.legislator_id).push({ c, role: r.role || "member", src: ids(r.src, c.src) });
    }
    for (const l of seats.values()) l.sort((a, b) => (ROLE_RANK[a.role] ?? 9) - (ROLE_RANK[b.role] ?? 9) || String(a.c.short).localeCompare(String(b.c.short)));
    cache = { list: list.sort((a, b) => String(a.short).localeCompare(String(b.short))), seats };
    return cache;
  };
  const committeeOf = (slug) => records().list.find((c) => c.slug === slug || c.committee_id === slug) || null;

  /* ---------- shared parts ---------- */
  const sel = (name, key, opts, val) => `<label class="dir-sel"><span class="dir-vh" data-ui>${esc(name)}</span><select data-dir-s="${esc(key)}" aria-label="${esc(name)}" data-ui>` +
    opts.map((o) => `<option value="${esc(o.value)}"${String(o.value) === String(val) ? " selected" : ""}>${esc(o.label)}</option>`).join("") + `</select>${ui.icon("chev", "dir-sel-i")}</label>`;
  const search = (v, o) =>
    `<label class="dir-q-w">${ui.icon("search", "dir-q-i")}<input class="dir-q" type="search" data-dir-q placeholder="${esc(o.placeholder)}" aria-label="${esc(o.aria)}" autocomplete="off" value="${esc(v.q)}"></label>`;
  /* the page frame: the kit's kicker (counts only) over the plain title, then the toolbar and the results */
  const frame = (title, kicker, body, cls) => ui.page({ title, kicker, cls: `dir ${cls}`, body, wide: true });
  /* W101A: Clear the filters is the empty state's own action, centred under its words (a paragraph here took the 72ch
     prose measure and sat 260px off centre) */
  const none = (body, clear) => `<div class="dir-none">${ui.empty({ icon: "search", title: "Nothing matches", body,
    action: clear ? { label: "Clear the filters", attrs: "data-dir-clear" } : [] })}</div>`;

  /* ---------- meetings, read fresh on each paint (hearings carry a status at the clock) ---------- */
  const DAY = 864e5;
  const msOf = (x) => { const t = x ? SG.time.ms(x) : NaN; return Number.isFinite(t) ? t : NaN; };
  const hAt = (h) => (h && h.scheduled && h.scheduled.at) || (h && h.date ? `${h.date}T12:00:00-06:00` : null);
  const stateOf = (c) => {
    const L = SG.lane && SG.lane.people;
    const hs = (db(() => SG.db.committee(c.committee_id), null) || {}).hearings || [];
    return L && L.meetingState ? L.meetingState({ hearings: hs }) : {};
  };
  let stCache = null;
  const states = () => {
    if (stCache) return stCache;
    stCache = new Map(records().list.map((c) => [c.committee_id, stateOf(c)]));
    setTimeout(() => { stCache = null; }, 0);
    return stCache;
  };
  /* "Mon, Nov 30, 1:30 PM"; a posted time that is not a clock time keeps its words; no date, no line */
  const whenText = (n) => {
    const at = n.scheduled && n.scheduled.at;
    const day = at ? SG.time.date(at) : n.date ? SG.time.date(`${n.date}T12:00:00-06:00`) : "";
    if (!day) return "";
    const time = at ? SG.time.clock(at) : n.posted_text || "";
    return `${day}${time ? `, ${time}` : ""}`;
  };
  const whenSrc = (n) => ids(n.scheduled && n.scheduled.src, n.src);
  const soon = (n, days) => { const t = msOf(hAt(n)), now = SG.clock.now(); return Number.isFinite(t) && t - now < days * DAY; };
  const shortName = (r) => nb(r.display_name || r.name).replace(/^(Sen|Rep)\. \S+ /, (m) => m.split(" ")[0] + " ");
  const leadersAll = (c) => (c.roster || []).filter((r) => r.role === "chair" || r.role === "co_chair");
  const jump = (items) => `<nav class="dir-jump" aria-label="On this page">` + items.filter(Boolean).map((it, i) =>
    `<button type="button" class="dir-jump-i" data-dir-jump="${esc(it.id)}"${i === 0 ? ' aria-current="true"' : ""} data-ui>${esc(it.label)}${it.n != null ? `<span class="dir-jump-n">${esc(it.n)}</span>` : ""}</button>`).join("") + `</nav>`;
  const sec = (id, label, n, body, o = {}) => `<section class="dir-sec${o.cls ? " " + o.cls : ""}" id="dir-${esc(id)}" aria-label="${esc(label)}"><h2 class="sg-sec dir-sec-h"><span data-ui>${esc(label)}</span>` +
    (n != null ? `<span class="dir-sec-n"${tag(o.src)}>${esc(n)}</span>` : "") + `</h2>${body}</section>`;
  const more = (key, label) => `<li class="dir-more"><button type="button" class="dir-more-b" data-dir-more="${esc(key)}" data-ui>${esc(label)}</button></li>`;
  const grid = (cols, rail, after) => `<div class="dir-grid"><div class="dir-col">${cols}</div>${rail ? `<aside class="dir-rail" id="dir-next" aria-label="Rail">${rail}</aside>` : ""}<div class="dir-col">${after}</div></div>`;
  let opened = new Set();

  /* ---------- People ---------- */
  const PDEF = { view: "list", chamber: "all", committee: "all", q: "" };
  let pView = { ...PDEF };
  const people = () => db(() => SG.db.people(), []) || [];
  const vacancies = () => db(() => ((window.__DATA__ || {}).people || {}).vacancies, []) || [];
  /* "12", "district 12", "sd 12" and "Senate District 12" all find the seat; words find a name */
  const personHit = (p, q) => {
    const w = norm(q);
    if (!w) return true;
    const num = /^(?:(?:senate|house|sd|hd|s|h)\s*)?(?:district\s*)?(\d{1,3})$/.exec(w);
    if (num) {
      const ch = /^(senate|sd|s)\b/.test(w) || /^s\d/.test(w) ? "S" : /^(house|hd|h)\b/.test(w) || /^h\d/.test(w) ? "H" : null;
      return String(+p.district) === String(+num[1]) && (!ch || p.chamber === ch);
    }
    const hay = norm(`${p.name} ${p.display_name} ${p.district_label}`);
    return w.split(" ").every((t) => hay.split(" ").some((h) => h.startsWith(t)) || (t.length > 2 && hay.includes(t)));
  };
  const GAVEL = { chair: "Chairs", co_chair: "Co-chairs", vice_chair: "Vice chair," };
  /* the member's top gavel (chair, then co-chair, then vice chair; standing committees first), how many more they hold,
     and the next meeting they lead */
  const standing = (c) => /^(Senate|House) /.test(c.short || "") ? 0 : /^Joint Budget$|Legislative Council$/.test(c.short || "") ? 1 : 2;
  const personRow = (p, v, i) => {
    const seats = records().seats.get(p.legislator_id) || [];
    const on = v.committee !== "all" ? seats.find((s) => s.c.slug === v.committee) : null;
    const lead = seats.filter((s) => s.role !== "member").sort((a, b) => (ROLE_RANK[a.role] ?? 9) - (ROLE_RANK[b.role] ?? 9) || standing(a.c) - standing(b.c) || String(a.c.short).localeCompare(String(b.c.short)));
    const gavels = lead.filter((s) => s.role !== "vice_chair");
    let gav = "";
    if (on) gav = `<span class="dir-row-r"${tag(on.src)}>${esc(ROLE[on.role] || "Member")}</span>`;
    else if (lead.length) {
      const top = lead[0], n = gavels.length - (top.role !== "vice_chair" ? 1 : 0);
      gav = `<span class="dir-row-r dir-row-top"${tag(top.src)}>${esc(`${GAVEL[top.role]} ${top.c.short}`)}</span>` +
        (n > 0 ? ` <span class="dir-plus"${tag(gavels.slice(1).map((s) => s.src))}>+${n}</span>` : "");
    }
    /* the next meeting they lead, from their chair and co-chair seats */
    const st = states();
    const nowP = SG.clock.now();
    const nx = gavels.map((s) => ({ s, n: (st.get(s.c.committee_id) || {}).next })).filter((x) => x.n && whenText(x.n) && ahead(x.n, nowP))
      .sort((a, b) => (msOf(hAt(a.n)) || 0) - (msOf(hAt(b.n)) || 0))[0];
    if (nx && !on) gav += `<small class="dir-row-next"${tag(whenSrc(nx.n), nx.s.src)}>${esc(lead[0] && nx.s.c === lead[0].c ? `Meets ${whenText(nx.n)}` : `Leads ${nx.s.c.short} · ${whenText(nx.n)}`)}</small>`;
    const end = seats.length ? `<span class="dir-row-more"${tag(seats.map((s) => s.src))}>${seats.length === 1 ? "1 committee" : `${seats.length} committees`}</span>` : "";
    return `<li class="${i >= 8 ? "dir-cut" : ""}"><a class="sg-list-i dir-row dir-row--p" href="${esc(p.route)}"${tag(p.src)}>` +
      ui.portrait(p, { size: "m", square: true, alt: "", cls: "dir-face" }) +
      `<span class="dir-row-main"><span class="dir-row-t"${tag(p.src)}>${esc(p.display_name || p.name)}</span>` +
      `<span class="dir-row-s"><span${tag(p.src)}>${esc(p.district_label || "")}</span></span></span>` +
      `<span class="dir-row-g">${gav}</span><span class="dir-row-e">${end}</span></a></li>`;
  };
  const vacantRow = (x) => `<li><div class="sg-list-i dir-row dir-row--p dir-row--vac"${tag(x.src)}><span class="sg-portrait sg-portrait--m sg-portrait--sq dir-face" aria-hidden="true"></span>` +
    `<span class="dir-row-main"><span class="dir-row-t"${tag(x.src)}>Vacant seat</span><span class="dir-row-s"><span${tag(x.src)}>${esc(x.district_label || "")}</span></span></span><span class="dir-row-g"></span><span class="dir-row-e"></span></div></li>`;
  const followedPeople = () => {
    const by = new Map(people().map((p) => [p.legislator_id, p]));
    return (db(() => SG.db.follows(), []) || []).filter((f) => /^leg:/.test(f.ref)).map((f) => by.get(f.ref.slice(4))).filter(Boolean);
  };
  /* who leads a meeting in the next seven days: each posted meeting with the faces of its chairs */
  const chairWeek = () => {
    const now = SG.clock.now(), seen = new Set(), out = [];
    const st = states();
    for (const c of records().list) {
      const s = st.get(c.committee_id) || {};
      for (const h of [s.live, s.next].filter(Boolean)) {
        const t = msOf(hAt(h));
        /* upcoming only: a timed meeting from its start on, an untimed one through the end of its day */
        const still = h && h.scheduled && h.scheduled.at ? t >= now : ahead(h, now);
        if (seen.has(h.hearing_id) || !(h === s.live || (Number.isFinite(t) && still && t - now < 7 * DAY))) continue;
        seen.add(h.hearing_id);
        out.push({ c, h, t: h === s.live ? now : t, live: h === s.live });
      }
    }
    return out.sort((a, b) => a.t - b.t);
  };
  const weekCard = () => {
    const wk = chairWeek();
    if (!wk.length) return "";
    const rows = wk.map((x, i) => {
      const ls = leadersAll(x.c);
      const faces = ls.map((r) => ui.portrait(r, { size: "s", square: true, alt: "", cls: "dir-wk-face" })).join("");
      const at = x.h.scheduled && x.h.scheduled.at;
      const day = at ? SG.time.date(at).replace(/^\w+, /, "") : x.h.date ? SG.time.date(`${x.h.date}T12:00:00-06:00`).replace(/^\w+, /, "") : "";
      const time = x.live ? "Now" : at ? SG.time.clock(at) : "";
      return `<li class="dir-path-i${i === 0 ? " is-here" : ""}"${x.live ? "" : ` data-at="${esc(at || x.h.date || "")}"`}${tag(x.h.src, x.c.src)}>${ui.icon("committee", "dir-pip")}` +
        `<span class="dir-path-t">${can("committees") ? `<a href="${esc(x.c.route)}"${tag(x.c.src)}>${esc(x.c.short)}</a>` : `<span${tag(x.c.src)}>${esc(x.c.short)}</span>`}` +
        (ls.length ? `<span class="dir-wk-who"><span class="dir-wk-faces">${faces}</span><small>${ls.map((r) => `<span${tag(r.src)}>${esc(shortName(r))}</span>`).join(", ")}</small></span>` : "") +
        `</span><span class="dir-path-when"${tag(whenSrc(x.h))}>${esc(day)}${time ? `<br>${esc(time)}` : ""}</span></li>`;
    }).join("");
    return ui.panel({ title: "Chairing this week", cls: "dir-panel", body: `<ol class="dir-path">${rows}</ol>` });
  };
  const peopleList = (v) => {
    const all = people();
    const on = v.committee !== "all" ? committeeOf(v.committee) : null;
    const onIds = on ? new Set((on.roster || []).map((r) => r.legislator_id)) : null;
    const ok = (p) => (v.chamber === "all" || p.chamber === v.chamber) && (!onIds || onIds.has(p.legislator_id)) && personHit(p, v.q);
    const hit = all.filter(ok);
    if (v.view === "map") return ui.peopleCapitolMap({
      people: all, vacancies: vacancies(), committees: records().list, matches: hit,
      committee: on, selected: v.selected, nearby: v.selected ? v.nearby : [],
    });
    const filt = v.chamber !== "all" || v.committee !== "all" || !!v.q;
    /* on a committee, its leaders come first, as the committee page lists them */
    if (on) {
      const rank = new Map((on.roster || []).map((r) => [r.legislator_id, ROLE_RANK[r.role] ?? 9]));
      hit.sort((a, b) => (rank.get(a.legislator_id) ?? 9) - (rank.get(b.legislator_id) ?? 9) || String(a.last_name).localeCompare(String(b.last_name)));
    }
    const vac = !on ? vacancies().filter((x) => (v.chamber === "all" || x.chamber === v.chamber) && personHit({ name: "vacant", display_name: "Vacant seat", district: x.district, district_label: x.district_label, chamber: x.chamber }, v.q)) : [];
    if (!hit.length && !vac.length) return none(v.q ? `No member matches “${v.q}”${filt && (v.chamber !== "all" || v.committee !== "all") ? " with these filters" : ""}.` : "No member matches these filters.", filt);
    const fol = followedPeople().filter(ok);
    const parts = [];
    for (const ch of ["S", "H"]) {
      const rows = hit.filter((p) => p.chamber === ch);
      const vs = vac.filter((x) => x.chamber === ch);
      if (!rows.length && !vs.length) continue;
      const all8 = filt || opened.has(`p${ch}`);
      const body = `<ul class="sg-list dir-list"${all8 ? " data-dir-all" : ""}>${rows.map((p, i) => personRow(p, v, i)).concat(vs.map(vacantRow)).join("")}` +
        (rows.length + vs.length > 8 && !all8 ? more(`p${ch}`, `Show all ${rows.length}`) : "") + `</ul>`;
      parts.push(sec(ch === "S" ? "senate" : "house", CH_NAME[ch], rows.length, body, { src: rows.map((p) => p.src) }));
    }
    const folSec = fol.length ? sec("following", "Following", null, `<ul class="sg-list dir-list" data-dir-all>${fol.map((p, i) => personRow(p, v, i)).join("")}</ul>`) : "";
    const card = weekCard();
    /* the chamber is filtered once, by the Both, Senate, House control; the jump bar only reaches what sits off the list */
    const nav = fol.length && card ? jump([{ id: "following", label: "Following", n: fol.length }, { id: "next", label: "Chairing this week" }]) : "";
    return nav + grid(folSec, card, parts.join(""));
  };
  const peoplePage = (v) => {
    const all = people();
    const nS = all.filter((p) => p.chamber === "S").length, nH = all.filter((p) => p.chamber === "H").length;
    const vac = vacancies();
    const kicker = `<span class="pg-kick-n"${tag(all.filter((p) => p.chamber === "S").map((p) => p.src))}>${esc(`${nS} senators`)}</span>` +
      `<span class="pg-kick-i"${tag(all.filter((p) => p.chamber === "H").map((p) => p.src))}>${esc(`${nH} representatives`)}</span>` +
      (vac.length ? `<span class="pg-kick-i"${tag(vac.map((x) => x.src))}>${esc(vac.length === 1 ? "1 seat vacant" : `${vac.length} seats vacant`)}</span>` : "");
    const cms = records().list;
    const tools = `<div class="dir-tools">` + search(v, { placeholder: "Search by name or district", aria: "Search people" }) +
      `<div class="dir-filts">` + ui.seg([{ value: "all", label: "Both" }, { value: "S", label: "Senate" }, { value: "H", label: "House" }], v.chamber, { name: "chamber", aria: "Chamber", fill: true, attrs: 'data-dir-f="chamber"' }) +
      (cms.length ? sel("Committee", "committee", [{ value: "all", label: "Any committee" }].concat(cms.map((c) => ({ value: c.slug, label: c.short }))), v.committee) : "") +
      `</div>` + ui.seg([{ value: "list", label: "List" }, { value: "map", label: "Map" }], v.view, { name: "people-view", aria: "Directory view", attrs: "data-dir-view" }) + `</div>`;
    return frame("People", kicker, `${tools}<div class="dir-results" data-dir-list aria-live="${v.view === "map" ? "off" : "polite"}">${peopleList(v)}</div>`, "dir--people");
  };

  /* ---------- Committees ---------- */
  const CDEF = { chamber: "all", q: "" };
  let cView = { ...CDEF };
  const leadersOf = (c) => (c.roster || []).filter((r) => r.role && r.role !== "member" && r.role !== "vice_chair")
    .sort((a, b) => (ROLE_RANK[a.role] ?? 9) - (ROLE_RANK[b.role] ?? 9) || String(a.name).localeCompare(String(b.name)));
  const committeeHit = (c, q) => {
    const w = norm(q);
    if (!w) return true;
    const hay = norm(`${c.short} ${c.name} ${(c.roster || []).filter((r) => r.role && r.role !== "member").map((r) => r.name).join(" ")}`);
    return w.split(" ").every((t) => hay.split(" ").some((h) => h.startsWith(t)) || (t.length > 2 && hay.includes(t)));
  };
  /* subcommittees sit under their parent, found by the prefix the record gives them */
  const PARENTS = [
    [/^Public Health, Senate /, /^Senate Public Health/], [/^Public Health, House /, /^House Public Health/],
    [/^Aging & Legislative Affairs, House /, /^House Aging/], [/^Agriculture, House /, /^House Agriculture/],
    [/^City, County & Local Affairs, House /, /^House City, County/], [/^Education, House /, /^House Education/],
    [/^Insurance & Commerce, House /, /^House Insurance/], [/^Judiciary, House /, /^House Judiciary/],
    [/^Public Transportation, House /, /^House Public Transportation/], [/^Revenue & Taxation, House /, /^House Revenue/],
    [/^State Agencies & Govt'l Affairs, House /, /^House State Agencies/], [/^Joint Budget[,-] ?/, /^Joint Budget$/],
    [/^Legislative Council, /, /^(Arkansas )?Legislative Council$/], [/^Legislative Joint Auditing, /, /^Legislative Joint Auditing$/],
  ];
  /* what each committee handles; the chamber is a tag on the row */
  const SUBJ = [
    ["health", "Health and human services", "Health", /Public Health|Alzheimer|Autism|Maltreatment/],
    ["budget", "Budget, audit and Legislative Council", "Budget", /^Joint Budget$|Legislative Council$|^Legislative Joint Auditing$|Performance Review/],
    ["tax", "Revenue, tax and retirement", "Tax", /Revenue|Retirement/],
    ["edu", "Education", "Education", /Education$/],
    ["jud", "Judiciary", "Judiciary", /Judiciary/],
    ["com", "Insurance, commerce and utilities", "Commerce", /Insurance|Energy|Advanced Communications/],
    ["ag", "Agriculture and economic development", "Agriculture", /Agriculture/],
    ["gov", "State agencies and local government", "State and local", /State Agencies|City, County|Efficiency|Military/],
    ["trans", "Transportation", "Transportation", /Transportation/],
    ["kids", "Children, aging and youth", "Children", /Children|Aging/],
    ["rules", "Rules, ethics and the chambers", "Rules", /Ethics|Rules|Management|Facilities|Code Revision/],
    ["prog", "Caucuses and programs", "Programs", /Caucus|Boys State|Girls State/],
    ["other", "Other", "Other", /./],
  ];
  const tidy = (s) => String(s || "").replace(/ & /g, " and ").replace(/&/g, " and ").replace(/([/-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/Subcom\.?$/, "Subcommittee").replace(/Dev\. /, "Development ")
    .replace(/Govt'l/, "Governmental").replace(/Reorgan\. /, "Reorganization ").replace(/Misc\. /, "Miscellaneous ").replace(/^Peer/, "PEER")
    .replace(/, Joint$/, "").replace(/-Joint$/, "").replace(/ Committee$/, "").replace(/\s+/g, " ").trim()
    .replace(/\bRevenue and Tax(ation)?\b/g, "Revenue & Tax$1");
  let tree = null;
  const treeOf = () => {
    if (tree) return tree;
    const list = records().list, parent = new Map(), label = new Map();
    for (const c of list) {
      const s = c.short || c.name;
      label.set(c, tidy(s));
      for (const [re, pre] of PARENTS) {
        if (!re.test(s)) continue;
        const p = list.find((x) => x !== c && pre.test(x.short || x.name));
        if (!p) break;
        parent.set(c, p);
        const n = tidy(s.replace(re, "")).replace(/^(House|Senate) /, "").replace(/ Subcommittee$/, "").replace(/ Study$/, "");
        label.set(c, n.charAt(0).toUpperCase() + n.slice(1));
        break;
      }
    }
    const subj = new Map(list.filter((c) => !parent.has(c)).map((c) => [c, SUBJ.find((x) => x[3].test(c.short || c.name))[0]]));
    const subs = new Map();
    for (const [c, p] of parent) { if (!subs.has(p)) subs.set(p, []); subs.get(p).push(c); }
    subs.forEach((l) => l.sort((a, b) => label.get(a).localeCompare(label.get(b))));
    tree = { parent, label, subj, subs };
    return tree;
  };
  /* the meeting at the end of the row: in session now, the next posted meeting, else the day it last met */
  const meetingLine = (c) => {
    const st = states().get(c.committee_id) || stateOf(c);
    if (st.live) return `<span class="dir-row-when is-live"${tag(st.live.src)}>${ui.icon("record")}<span>Meeting now</span></span>`;
    const n = st.next;
    if (n && whenText(n) && ahead(n, SG.clock.now())) return `<span class="dir-row-when${soon(n, 7) ? " dir-row-when--soon" : ""}" data-at="${esc((n.scheduled && n.scheduled.at) || n.date || "")}"${tag(whenSrc(n))}>${esc(`Meets ${whenText(n)}`)}</span>`;
    const l = st.last, at = l && (l.started_at || hAt(l));
    return at ? `<span class="dir-row-when is-past"${tag(l.src)}>${esc(`Met ${SG.time.date(at).replace(/^\w+, /, "")}`)}</span>` : "";
  };
  const committeeRow = (c, o = {}) => {
    const lead = leadersOf(c);
    const co = lead.filter((r) => r.role === "co_chair");
    const ch = lead.filter((r) => r.role === "chair");
    const who = (r) => `<span${tag(r.src)}>${esc(nb(r.display_name || r.name))}</span>`;
    const lines = [];
    /* the role word holds to the first name, so a narrow row never strands "Chair" on a line of its own */
    if (ch.length) lines.push(`<span class="dir-row-r" data-ui>${ch.length > 1 ? "Chairs" : "Chair"}</span>&nbsp;${ch.map(who).join(" and ")}`);
    if (co.length) lines.push(`<span class="dir-row-r" data-ui>${co.length > 1 ? "Co-chairs" : "Co-chair"}</span>&nbsp;${co.map(who).join(co.length > 2 ? ", " : " and ")}`);
    const n = (c.roster || []).length;
    /* W101A: the leaders and the count are one meta row (SG.ui.metaRow), so a narrow row wraps the count whole and the dot
       before it clips at the line start, never an orphan "·" leading the second line */
    const sub = ui.metaRow([
      lines.length && { html: lines.join(`<span class="dir-sep" aria-hidden="true">; </span>`), cls: "dir-row-lead sg-meta-i--wrap" },
      n && { text: n === 1 ? "1 member" : `${n} members`, src: c.src, cls: "dir-row-n" },
    ]);
    const name = o.label || c.short || c.name;
    return `<li class="${o.sub ? "dir-sub" : ""}${o.cut ? " dir-cut" : ""}${o.cutD ? " dir-cut-d" : ""}"><a class="sg-list-i dir-row dir-row--c" href="${esc(c.route)}"${tag(c.src)}>` +
      (o.sub ? "" : `<span class="dir-tag${c.chamber === "J" ? " dir-tag--j" : ""}"${tag(c.src)}>${esc(CH_NAME[c.chamber] || "Joint")}</span>`) +
      `<span class="dir-row-main"><span class="dir-row-t"${tag(c.src)}>${esc(name)}</span>` +
      (sub ? `<span class="dir-row-s">${sub}</span>` : "") + `</span>` +
      `<span class="dir-row-m">${meetingLine(c)}</span></a></li>`;
  };
  /* still ahead, the way Today's Coming up counts it: a timed meeting until 30 minutes past its start, an untimed one
     through the end of its day. A record that still says upcoming after its time has passed (no end recorded) is not next. */
  const ahead = (h, now) => {
    const at = msOf(h && h.scheduled && h.scheduled.at);
    if (Number.isFinite(at)) return at > now - 30 * 60e3;
    const end = h && h.date ? msOf(`${h.date}T23:59:59-06:00`) : NaN;
    return Number.isFinite(end) && end >= now;
  };
  const meetCard = () => {
    const now = SG.clock.now(), st = states(), T = treeOf();
    const nm = (c) => { const p = T.parent.get(c); return p ? `${T.label.get(p).replace(/^Arkansas Legislative Council$/, "ALC").replace(/^Legislative Joint Auditing$/, "Joint Auditing")} ${T.label.get(c)}` : T.label.get(c); };
    const live = [], up = [], today = [];
    const seen = new Set();
    for (const c of records().list) {
      const s = st.get(c.committee_id) || {};
      if (s.live && !seen.has(s.live.hearing_id)) { seen.add(s.live.hearing_id); live.push({ c, h: s.live }); }
      if (s.next && !seen.has(s.next.hearing_id) && ahead(s.next, now)) { const t = msOf(hAt(s.next)); if (Number.isFinite(t) && t - now < 14 * DAY) { seen.add(s.next.hearing_id); up.push({ c, h: s.next, t }); } }
      const l = s.last, lt = l && msOf(l.started_at || hAt(l));
      if (l && !s.live && Number.isFinite(lt) && SG.time.date(new Date(lt).toISOString()) === SG.time.date(new Date(now).toISOString()) && !seen.has(l.hearing_id)) { seen.add(l.hearing_id); today.push({ c, h: l }); }
    }
    up.sort((a, b) => a.t - b.t);
    const head = live[0] || up[0];
    if (!head) return "";
    const ls = leadersOf(head.c).map(shortName).join(", ");
    const atOf = (h) => esc((h.scheduled && h.scheduled.at) || h.date || "");
    const top = `<div class="dir-now"${live[0] ? "" : ` data-at="${atOf(head.h)}"`}${tag(head.h.src, head.c.src)}><span class="dir-now-l" data-ui>${live[0] ? "Meeting now" : "Next"}</span>` +
      `<a class="dir-now-t" href="${esc(head.c.route)}"${tag(head.c.src)}>${esc(nm(head.c))}</a>` +
      `${ui.metaRow([{ text: live[0] ? "" : whenText(head.h), src: head.h.src }, { text: ls, src: head.c.src }], { cls: "dir-now-s" })}</div>`;
    const rest = up.filter((x) => x !== head).slice(0, 9);
    const li = (x, cls, when) => `<li class="dir-path-i${cls}"${cls ? "" : ` data-at="${atOf(x.h)}"`}${tag(x.h.src, x.c.src)}>${ui.icon("committee", "dir-pip")}<span class="dir-path-t"><a href="${esc(x.c.route)}"${tag(x.c.src)}>${esc(nm(x.c))}</a>${cls === " is-done" ? `<small data-ui>Met today</small>` : ""}</span><span class="dir-path-when">${esc(when)}</span></li>`;
    const path = today.map((x) => li(x, " is-done", "")).concat(live.slice(1).map((x) => li(x, " is-here", "Now")),
      rest.map((x) => { const at = x.h.scheduled && x.h.scheduled.at; return li(x, "", `${SG.time.date(hAt(x.h)).replace(/^\w+, /, "")}${at ? ` · ${SG.time.clock(at)}` : ""}`); })).join("");
    return ui.panel({ title: "Meeting next", cls: "dir-panel", body: top + (path ? `<ol class="dir-path">${path}</ol>` : "") +
      (can("calendar") ? `<p class="dir-panel-acts"><a class="sg-btn sg-btn--secondary sg-btn--s" href="#/calendar" data-ui>${ui.icon("calendar")}<span>Calendar</span></a></p>` : "") });
  };
  const committeeList = (v) => {
    const T = treeOf(), ok = (c) => (v.chamber === "all" || c.chamber === v.chamber) && committeeHit(c, v.q);
    const on = v.chamber !== "all" || !!v.q;
    const hit = records().list.filter(ok);
    if (!hit.length) return none(v.q ? `No committee matches “${v.q}”${v.chamber !== "all" ? " in this chamber" : ""}.` : "No committee in this chamber.", on);
    const ORD = { S: 0, H: 1, J: 2 };
    const groups = [], navs = [];
    for (const [k, title, short] of SUBJ) {
      const tops = records().list.filter((c) => T.subj.get(c) === k).sort((a, b) => (ORD[a.chamber] ?? 3) - (ORD[b.chamber] ?? 3) || T.label.get(a).localeCompare(T.label.get(b)));
      const rows = [];
      let nSub = 0, cutD = false;
      for (const c of tops) {
        const subs = (T.subs.get(c) || []).filter(ok);
        if (!ok(c) && !subs.length) continue;
        rows.push(committeeRow(c, { label: T.label.get(c) }));
        subs.forEach((s, i) => { const d = subs.length > 5 && i >= 3; cutD = cutD || d; rows.push(committeeRow(s, { sub: true, cut: true, cutD: d, label: T.label.get(s) })); nSub++; });
      }
      if (!rows.length) continue;
      const all = on || opened.has(`c${k}`);
      groups.push(`<section class="dir-grp" id="dir-g-${k}" aria-label="${esc(title)}"><div class="dir-grp-h"><h3 data-ui>${esc(title)}</h3><span class="dir-grp-n" data-ui>${rows.length}</span></div>` +
        `<ul class="sg-list dir-list dir-list--c"${all ? " data-dir-all" : ""}>${rows.join("")}${nSub && !all ? `<li class="dir-more${cutD ? " dir-more--d" : ""}"><button type="button" class="dir-more-b" data-dir-more="c${k}" data-ui>${esc(`Show all ${nSub} subcommittees`)}</button></li>` : ""}</ul></section>`);
      navs.push({ id: `g-${k}`, label: short });
    }
    const fol = (db(() => SG.db.follows(), []) || []).filter((f) => f.type === "committee").map((f) => records().list.find((c) => c.id === f.ref)).filter((c) => c && ok(c));
    const folSec = fol.length ? sec("following", "Following", null, `<ul class="sg-list dir-list dir-list--c" data-dir-all>${fol.map((c) => committeeRow(c, { label: T.parent.has(c) ? `${T.label.get(T.parent.get(c))}, ${T.label.get(c)}` : T.label.get(c) })).join("")}</ul>`) : "";
    const card = meetCard();
    const nav = jump([fol.length && { id: "following", label: "Following", n: fol.length }, card && { id: "next", label: "Meeting next" }].concat(navs));
    return nav + grid(folSec, card, groups.join(""));
  };
  const committeesPage = (v) => {
    const all = records().list;
    const n = (ch) => all.filter((c) => c.chamber === ch).length;
    const of = (ch) => tag(all.filter((c) => c.chamber === ch).map((c) => c.src));
    const kicker = all.length ? `<span class="pg-kick-n"${tag(all.map((c) => c.src))}>${esc(`${all.length} committees`)}</span>` +
      `<span class="pg-kick-i"${of("S")}>${esc(`${n("S")} Senate`)}</span><span class="pg-kick-i"${of("H")}>${esc(`${n("H")} House`)}</span><span class="pg-kick-i"${of("J")}>${esc(`${n("J")} joint`)}</span>` : "";
    const tools = `<div class="dir-tools">` + search(v, { placeholder: "Search committees or chairs", aria: "Search committees" }) +
      `<div class="dir-filts">` + ui.seg([{ value: "all", label: "All" }, { value: "S", label: "Senate" }, { value: "H", label: "House" }, { value: "J", label: "Joint" }], v.chamber, { name: "chamber", aria: "Chamber", fill: true, attrs: 'data-dir-f="chamber"' }) +
      `</div></div>`;
    if (!all.length) return frame("Committees", "", ui.empty({ icon: "committee", title: "No committees yet", body: "The committee list did not load." }), "dir--cm");
    return frame("Committees", kicker, `${tools}<div class="dir-results" data-dir-list aria-live="polite">${committeeList(v)}</div>`, "dir--cm");
  };

  /* ---------- one wiring for both pages ---------- */
  const mount = (route, root, o) => {
    if (SG.shell && typeof SG.shell.back === "function") SG.shell.back("#/today");
    const isPeople = o.kind === "people";
    const q = route.query || {};
    const want = {};
    if (/^(S|H|J)$/.test(q.chamber || "") && (!isPeople || q.chamber !== "J")) want.chamber = q.chamber;
    const on = isPeople && q.committee && committeeOf(q.committee);
    if (on) want.committee = on.slug;
    if (q.q) want.q = String(q.q);
    const peopleHash = (v) => {
      const params = new URLSearchParams();
      if (v.view === "map") params.set("view", "map");
      if (v.q) params.set("q", v.q);
      if (v.chamber !== "all") params.set("chamber", v.chamber);
      if (v.committee !== "all") params.set("committee", v.committee);
      return "#/people" + (params.size ? "?" + params : "");
    };
    if (isPeople) {
      // Older directory entries kept filters in history.state without a query string.
      const saved = !Object.keys(q).length && history.state?.peopleView;
      o.set({ ...o.def, ...saved, ...want, view: q.view === "map" ? "map" : "list", selected: history.state?.capitolSelection });
      if (saved) history.replaceState({ ...history.state, peopleView: null }, "", peopleHash(o.get()));
    } else if (Object.keys(want).length) {
      o.set({ ...o.def, ...want });
      history.replaceState(history.state, "", "#/committees");
    }
    const setView = (view) => {
      o.set(view);
      if (isPeople) {
        try { history.replaceState({ ...history.state, capitolSelection: view.selected }, "", peopleHash(view)); }
        catch (e) { /* Keep filtering if the browser throttles rapid history writes. */ }
      }
    };
    let lastList = "";
    const paint = () => { root.innerHTML = o.page(o.get()); lastList = (root.querySelector("[data-dir-list]") || {}).innerHTML || ""; };
    const paintList = () => {
      const el = root.querySelector("[data-dir-list]");
      if (!el) return paint();
      const html = o.list(o.get());
      if (html === lastList) return;
      lastList = html;
      el.innerHTML = html;
    };
    paint();
    let t = null;
    const onInput = (e) => {
      if (!e.target || !e.target.hasAttribute || !e.target.hasAttribute("data-dir-q")) return;
      clearTimeout(t);
      setView({ ...o.get(), selected: null, q: e.target.value });
      t = setTimeout(paintList, 90);
    };
    const onClick = (e) => {
      const t0 = e.target && e.target.closest ? e.target : null;
      if (!t0) return;
      const toggle = t0.closest("[data-dir-view]");
      if (toggle) {
        const view = toggle.dataset.val;
        if (o.get().view === view) return;
        window.addEventListener("hashchange", () => {
          root.querySelector(`[data-dir-view][data-val="${view}"]`)?.focus({ preventScroll: true });
        }, { once: true });
        SG.go(peopleHash({ ...o.get(), view }));
        return;
      }
      if (t0.closest("[data-dir-clear]")) {
        e.preventDefault();
        setView({ ...o.def });
        paint();
        const qi = root.querySelector("[data-dir-q]");
        if (qi) qi.focus();
        return;
      }
      const jb = t0.closest("[data-dir-jump]");
      if (jb && root.contains(jb)) {
        e.preventDefault();
        const el = root.querySelector(`#dir-${CSS.escape(jb.getAttribute("data-dir-jump"))}`);
        root.querySelectorAll("[data-dir-jump]").forEach((x) => {
          if (x === jb) x.setAttribute("aria-current", "true");
          else x.removeAttribute("aria-current");
        });
        if (el) {
          const heading = el.querySelector("h2,h3") || el;
          heading.tabIndex = -1;
          heading.focus({ preventScroll: true });
          el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
        }
        return;
      }
      const mb = t0.closest("[data-dir-more]");
      if (mb && root.contains(mb)) {
        e.preventDefault();
        opened.add(mb.getAttribute("data-dir-more"));
        const ul = mb.closest("ul");
        if (ul) {
          const next = [...ul.children].find((li) => !li.getClientRects().length);
          ul.setAttribute("data-dir-all", "");
          next?.querySelector("a")?.focus({ preventScroll: true });
        }
        mb.closest("li").remove();
        return;
      }
      const b = t0.closest("[data-dir-f]");
      if (!b || !root.contains(b)) return;
      e.preventDefault();
      setView({ ...o.get(), selected: null, [b.getAttribute("data-dir-f")]: b.getAttribute("data-val") });
      root.querySelectorAll(`[data-dir-f="${b.getAttribute("data-dir-f")}"]`).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      paintList();
    };
    const onChange = (e) => {
      const k = e.target && e.target.getAttribute && e.target.getAttribute("data-dir-s");
      if (!k) return;
      setView({ ...o.get(), selected: k === "committee" && e.target.value !== "all" ? e.target.value : null, nearby: [], [k]: e.target.value });
      paintList();
    };
    /* Escape in the search box clears it first, then leaves it */
    const onKey = (e) => {
      if (e.key !== "Escape" || !e.target || !e.target.hasAttribute || !e.target.hasAttribute("data-dir-q")) return;
      if (e.target.value) { e.preventDefault(); e.stopPropagation(); e.target.value = ""; setView({ ...o.get(), selected: null, q: "" }); paintList(); }
    };
    root.addEventListener("input", onInput);
    root.addEventListener("click", onClick);
    root.addEventListener("change", onChange);
    root.addEventListener("keydown", onKey);
    const offs = [() => { root.removeEventListener("input", onInput); root.removeEventListener("click", onClick); root.removeEventListener("change", onChange); root.removeEventListener("keydown", onKey); clearTimeout(t); }];
    if (isPeople) offs.push(SG.lane.people.bindCapitolMap(root, (selected, filter, nearby) => {
      const view = { ...o.get(), selected, nearby };
      if (filter) {
        view.committee = selected;
        root.querySelector("[data-dir-s=committee]").value = selected;
      }
      setView(view);
      paintList();
    }));
    /* the meeting lines follow the clock (a meeting starts, the next one is posted) */
    let lastTick = 0;
    if (o.tick) offs.push(SG.on("tick", () => { const n = SG.clock.now(); if (Math.abs(n - lastTick) < 30e3) return; lastTick = n; paintList(); }));
    return { title: o.title, tab: o.kind, cleanup: () => offs.forEach((f) => f()) };
  };

  SG.surface("people", {
    routes: ["/people"],
    render(route, root) {
      return mount(route, root, { kind: "people", title: "People", def: PDEF, get: () => pView, set: (v) => { pView = v; }, page: peoplePage, list: peopleList });
    },
  });
  SG.surface("committees", {
    routes: ["/committees"],
    render(route, root) {
      return mount(route, root, { kind: "committees", title: "Committees", def: CDEF, get: () => cView, set: (v) => { cView = v; }, page: committeesPage, list: committeeList, tick: true });
    },
  });
})();
