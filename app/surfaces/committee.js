/* #/committee/:id: one committee, on the clock or live.
   Redesign B (Nov 16): the head (counts kicker, name, the chair and vice chair with faces, Follow and Print), a jump
   bar, then the last meeting (or the meeting now) as agenda rows and its exhibits (W106J), its moments, the bills on its
   agendas when there are any, and the members as rows with the other gavels each holds. The rail: the next meeting over
   the path of its meetings, the record (chair, vice chair, room, ArkLeg page) and its subcommittees, then the bills in it.
   Phone: a pushed page with Back; the rail's cards drop in right after the head. Re-renders on each tick in place.
   Print (W86A): the head's Print button opens the print dialog, and any print opens the folded roster for paper. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  /* a hearing's button: Watch needs Watch and the hearing page; the hearing page needs Hearings */
  const meetBtn = (live, up, href) => {
    if (!allow(href) || ((live || !up) && !can("watch"))) return "";
    return live ? ui.button("Watch live", { kind: "spruce", live: true, size: "s", href }) : ui.button(up ? "Hearing page" : "Watch", { size: "s", icon: up ? "hearings" : "play", href });
  };
  /* a person named on the page links to their page when People is open, else stays a name */
  const personA = (r, inner) => (can("people") ? `<a href="${esc(r.route || "#/people")}"${tag(r.src)}>${inner}</a>` : `<span${tag(r.src)}>${inner}</span>`);
  const msOf = (at) => SG.time.ms(at);
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("committee:", e && e.message); return fallback; }
  };
  const ids = (...xs) => ui.ids(...xs);
  const srcAttr = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : ""; };
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const past = (at) => !!at && SG.clock.isPast(at);
  const clockOf = (at) => SG.time.clock(at);
  const ROLE = { chair: "Chair", vice_chair: "Vice chair", co_chair: "Co-chair", member: "Member" };
  const RANK = { chair: 0, co_chair: 1, vice_chair: 2, member: 3 };
  const GAVEL = { chair: "Chairs", co_chair: "Co-chairs", vice_chair: "Vice chair," };
  const place = (loc) => String(loc || "").split(/,\s*/).filter((x) => x && !/^[A-Z]{2,5}$/.test(x.trim())).join(", ");
  const bare = (r) => String((r && (r.display_name || r.name)) || "");
  /* SG-65 phone header (rule 56): the h1 is the page's content title, so the bar names the committee only once the h1 has
     scrolled under it. In Past the bar's centre holds the clock until then; in Present it stays empty, so the name
     is never said twice on one screen. */
  const navT = () => " data-nav-title";
  /* SG-65: a committee name in title case after a hyphen or slash ("Joint Budget-Peer Review"; SG.people.cmCase) */
  const cmCase = (t) => (SG.people && typeof SG.people.cmCase === "function" ? SG.people.cmCase(t) : String(t == null ? "" : t));
  const cmText = cmCase; /* plain text: committee names carry no "<" */
  const district = (r) => String(r.district_label || (r.district ? `District ${r.district}` : "")).replace(/^(Senate|House) /, "");
  const chev = () => ui.icon("chev-r", "cmte-chev");
  const secH = (title, aside, id, cls) => `<div class="cmte-sec-h${cls ? " " + cls : ""}"><h2${id ? ` id="${esc(id)}"` : ""}>${esc(title)}</h2>${aside ? `<span class="cmte-aside">${aside}</span>` : ""}</div>`;
  /* the outcome as one verb for a row's badge ("Recommended for passage" reads "Recommended") */
  const verbOf = (t) => String(t || "").replace(/^Recommended for passage$/i, "Recommended").replace(/^(\w+)\b.{24,}$/, "$1");
  const dateOf = (m) => m.started_at || (m.scheduled && m.scheduled.at) || (m.date ? `${m.date}T12:00:00-06:00` : null);

  /* subcommittees: the record lists them flat under the parent's leading name ("Public Health, Senate Human Services
     Subcommittee"), so a parent's own are the committees that share that lead and name its chamber after it */
  const subsOf = (c) => {
    const name = String(c.name_plain || c.name || "");
    if (/subcom/i.test(name) || c.chamber === "J") return [];
    const lead = name.split(",")[0].trim();
    const ch = c.chamber_name || "";
    if (!lead || !ch) return [];
    const pre = `${lead}, ${ch} `.toLowerCase();
    return (db(() => SG.db.committees(), []) || []).filter((x) => x.slug !== c.slug && String(x.name || "").toLowerCase().startsWith(pre))
      .map((x) => {
        const r = db(() => SG.db.committee(x.slug), null);
        const roster = (r && r.roster) || [];
        const chair = roster.find((m) => m.role === "chair") || roster.find((m) => m.role === "co_chair") || null;
        const short = cmText(String(x.name || "").slice(pre.length).replace(/\s*subcommittee$/i, "").replace(/\s*&\s*/g, " and "));
        return { slug: x.slug, route: x.route, short, chair, n: roster.length, src: ids(x.src) };
      });
  };

  /* the gavels a member holds elsewhere: chair first, then co-chair, then vice chair */
  const gavelsOf = (r, own) => {
    const out = [];
    for (const lite of db(() => SG.db.committees(), []) || []) {
      if (lite.slug === own) continue;
      const c = db(() => SG.db.committee(lite.slug), null);
      const x = c && (c.roster || []).find((m) => m.legislator_id === r.legislator_id);
      if (x && GAVEL[x.role]) out.push({ role: x.role, short: cmText(lite.short || lite.name), src: ids(lite.src) });
    }
    return out.sort((a, b) => (RANK[a.role] ?? 9) - (RANK[b.role] ?? 9));
  };

  /* ---------- head ---------- */
  const head = (v, subs) => {
    const c = v.c;
    const level = db(() => SG.db.followLevel(c.id), null) || "Off";
    const n = (v.leaders || []).length + (v.members || []).length;
    const kick = `<p class="pg-kick"><span class="pg-kick-n"${tag(c.src)}>${esc(c.chamber === "J" ? "Joint committee" : `${c.chamber_name} committee`)}</span>` +
      (n ? `<span class="pg-kick-i"${tag(c.src)}>${esc(n === 1 ? "1 member" : `${n} members`)}</span>` : "") +
      (subs.length ? `<span class="pg-kick-i" data-ui>${esc(subs.length === 1 ? "1 subcommittee" : `${subs.length} subcommittees`)}</span>` : "") + `</p>`;
    const name = cmCase((SG.say ? db(() => SG.say("committee", c.id), "") : "") || esc(c.short || c.name));
    const lead = v.leaders || [];
    const faces = lead.slice(0, 3).map((r) => ui.portrait(r, { size: "s", square: true, alt: "", cls: "cmte-face" })).join("");
    const names = lead.map((r, i) => `${personA(r, `<b>${esc(bare(r))}</b>`)}, ${esc((ROLE[r.role] || "Member").toLowerCase())}${i < lead.length - 1 ? (i === lead.length - 2 ? ", with " : ", ") : ""}`).join("");
    return `<header class="cmte-head" data-ref="${esc(c.id)}">${kick}` +
      `<h1 class="cmte-title"${navT()}${tag(c.src)}>${name}</h1>` +
      `<div class="cmte-byline">` +
      (lead.length ? `<div class="cmte-spons"><span class="cmte-faces">${faces}</span><span class="cmte-spons-t">${names}</span></div>` : "") +
      /* W106J: one Follow control (its alert level: every change, major ones, or none) and Print; no Sources button */
      `<div class="cmte-acts" data-follow="${esc(c.id)}"><span class="cmte-follow-l" data-ui>Follow</span>` +
      ui.seg(["All", "Major", "Off"], level, { name: "follow", aria: `Follow level for ${cmText(c.short || c.name)}` }) +
      `<span class="cmte-acts-b">` +
      ui.button("Print", { kind: "quiet", size: "s", icon: "doc", attrs: "data-cmte-print" }) +
      `</span></div></div></header>`;
  };

  const jump = (v, x) => {
    const links = [
      x.nextM ? ["Next meeting", "cmte-next"] : null,
      x.lastM ? [x.lastM.status === "live" ? "Meeting now" : "Last meeting", "cmte-last"] : null,
      v.moments.length && can("watch") ? ["Moments", "cmte-moments", v.moments.length] : null,
      v.bills.length ? ["Bills", "cmte-bills", v.bills.length] : null,
      ["Members", "cmte-members", (v.leaders || []).length + (v.members || []).length],
    ].filter(Boolean);
    /* W107B: one section is no choice, so a lone tab ("Members 54") draws no bar at all */
    if (links.length < 2) return "";
    /* W32C: an underline tab bar; the first section is current on load and a click moves aria-current */
    return `<nav class="cmte-jump" aria-label="On this page">${links.map(([t, id, n], i) => `<a href="#${id}" data-cmte-jump="${id}"${i ? "" : ' aria-current="true"'} data-ui>${esc(t)}${n ? `<span class="cmte-jump-n">${esc(n)}</span>` : ""}</a>`).join("")}</nav>`;
  };

  /* ---------- the meeting: its agenda as rows ---------- */
  const billOf = (it) => {
    const own = db(() => SG.db.bill(it.bill_ref || it.bill), null);
    const cat = !own && it.bill_ref && SG.lane && SG.lane.bills ? db(() => SG.lane.bills.get(it.bill_ref), null) : null;
    return own || (cat ? { route: SG.lane.bills.route(cat), title_plain: SG.lane.bills.title(cat) || it.caption, src: cat.src } : null);
  };
  const itemRow = (it, m, open) => {
    const agSrc = (m.agenda && m.agenda.src) || [];
    if (it.kind === "bill" && it.bill) {
      const b = billOf(it);
      const outs = m.outcomes[it.bill] || [];
      const ls = b && b.lead_sponsor, pr = String(it.sponsor_printed || "").trim();
      const full = !!(ls && ls.display_name && pr && ls.last_name && pr.toLowerCase().includes(String(ls.last_name).toLowerCase()));
      const sp = full ? ls.display_name : pr;
      const verb = outs.length ? { ...outs[outs.length - 1], text: verbOf(outs[outs.length - 1].text) } : null;
      const bA = allow((b && b.route) || "#/bills");
      return `<div class="cmte-row"><${bA ? "a" : "div"} class="cmte-row-b cmte-item"${bA ? ` href="${esc((b && b.route) || "#/bills")}"` : ""}${srcAttr(agSrc, b && b.src)}>` +
        `<span class="cmte-n"${tag(agSrc)}>${esc(it.bill)}</span>` +
        `<span class="cmte-cite"${tag(agSrc, full && ls ? ls.src : null)}>${esc(sp || "")}</span>` +
        `<span class="cmte-verb-c">${verb ? `<span class="sg-status-dot cmte-verb"${tag(verb.src)}>${esc(verb.text)}</span>` : ""}</span>` +
        `<span class="cmte-what"${tag(b && b.src)}>${esc((b && b.title_plain) || it.caption || "")}${verb && verb.at ? `<small${tag(verb.src)}>${esc(clockOf(verb.at))}</small>` : ""}</span>${bA ? `${chev()}</a>` : "<span></span></div>"}</div>`;
    }
    const subs = it.sub_items || [];
    const key = `${m.id}:${it.letter || it.order || it.text}`;
    const isOpen = !!open[key];
    const body = `<span class="cmte-n"${tag(agSrc)}>${esc(it.letter ? `Item ${it.letter}` : it.order || "")}</span><span class="cmte-cite"></span><span class="cmte-verb-c"></span>` +
      `<span class="cmte-what"${tag(agSrc)}>${esc(it.text || "")}</span>`;
    if (!subs.length) return `<div class="cmte-row"><div class="cmte-row-b cmte-item cmte-item--plain">${body}<span></span></div></div>`;
    return `<div class="cmte-row${isOpen ? " is-open" : ""}"><button class="cmte-row-b cmte-item cmte-item--plain" type="button" data-cmte-row="${esc(key)}" aria-expanded="${isOpen}">${body}${ui.icon("chev", "cmte-chev cmte-chev--d")}</button>` +
      (isOpen ? `<div class="cmte-diff"><ul class="cmte-law">${subs.map((s) => `<li${tag(agSrc)}>${esc(s)}</li>`).join("")}</ul></div>` : "") + `</div>`;
  };
  const stills = (m) => {
    const seen = new Set();
    const st = (m.stills || []).filter((s) => past(s.at)).filter((s) => { const k = clockOf(s.at); if (seen.has(k)) return false; seen.add(k); return true; });
    if (!st.length || !allow(m.route)) return "";
    return `<div class="cmte-stills">${st.slice(0, 3).map((s) =>
      `<a class="cmte-still" href="${esc(`${m.route}?t=${Math.round((s.t_ms || 0) / 1000)}`)}"${srcAttr(s.src)}>` +
      `<img src="${esc(s.file)}" alt="${esc(`${m.short}, ${SG.time.date(s.at)}, ${clockOf(s.at)}`)}" loading="lazy" decoding="async"${srcAttr(s.src)}>` +
      `<span class="cmte-still-t"${tag(s.src)}>${esc(clockOf(s.at))}</span></a>`).join("")}</div>`;
  };
  const meeting = (m, x, o = {}) => {
    const live = m.status === "live";
    const said = SG.say ? db(() => SG.say("met", m.h || m.id, o.dated ? { short: true } : {}), "") : "";
    const when = said || esc(m.when_label || (m.scheduled && m.scheduled.at ? `Set for ${clockOf(m.scheduled.at)}` : ""));
    const where = place(m.location);
    const nMo = (m.moments || []).filter((y) => past(y.ends_at)).length;
    const items = (m.agenda && m.agenda.items) || [];
    const meta = `<div class="cmte-meet"><span class="cmte-meet-t">${live ? ui.kind("Meeting now", { live: true }) : ""}<span${tag(m.src)}>${when}</span>${where ? `<span${tag(m.src)}> · ${esc(where)}</span>` : ""}${nMo ? `<span${tag(m.src)}> · ${esc(`${nMo} ${nMo === 1 ? "moment" : "moments"} on video`)}</span>` : ""}</span>` +
      `<span class="cmte-meet-a">` +
      meetBtn(live, o.up, m.route) +
      (m.agenda && m.agenda.pdf_url ? `<a class="sg-btn sg-btn--secondary sg-btn--s" href="${esc(m.agenda.pdf_url)}" target="_blank" rel="noopener noreferrer" data-ui>${ui.icon("doc")}<span>Agenda PDF</span></a>` : "") +
      `</span></div>`;
    const bills = items.filter((it) => it.kind === "bill" && it.bill);
    const other = items.filter((it) => !(it.kind === "bill" && it.bill));
    const grp = (title, list) => list.length ? `<div class="cmte-grp"><div class="cmte-grp-h"><h3>${esc(title)}</h3><span data-ui>${esc(`${list.length} ${list.length === 1 ? "item" : "items"}`)}</span></div>` +
      `<div class="cmte-rows">${list.map((it) => itemRow(it, m, x.open.rows || {})).join("")}</div></div>` : "";
    const ex = exhibitsOf(m);
    const agenda = items.length ? grp("Bills", bills) + grp(bills.length ? "Other business" : "Agenda", other)
      : ex.length || (m.agenda && m.agenda.pdf_url) ? "" : `<p class="cmte-quiet" data-ui>No agenda posted.</p>`;
    return meta + stills(m) + agenda + exhibits(ex, m);
  };

  /* ---------- a meeting's exhibits (W106J) ----------
     Every attachment the record or a live payload carries for the meeting (on its agenda or on the meeting itself), read
     by the hearing page's one exhibit reader (SG.exhibits), each row one click from the official PDF. */
  const exhibitsOf = (m) => (SG.exhibits && SG.exhibits.of ? db(() => SG.exhibits.of(m.h, m.h && m.h.agenda ? null : m.agenda, m.h ? null : m,
    SG.exhibits.live ? SG.exhibits.live("hearing", m.id) : null), []) : []) || [];
  const exhibits = (ex, m) => {
    if (!ex.length) return "";
    const MAX = 8, key = `${m.id}:exhibits`;
    const open = !!exOpen[key];
    const shown = open ? ex : ex.slice(0, MAX);
    const row = (d) => {
      const k = d.key ? `${d.kind} ${d.key}` : "";
      return `<li><a class="cmte-ex" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer"${srcAttr(d.src)}>` +
        `<span class="cmte-ex-ic" aria-hidden="true">${ui.icon("doc")}<b data-ui>${d.pdf ? "PDF" : "DOC"}</b></span>` +
        `<span class="cmte-ex-b">${k ? `<span class="cmte-ex-k"${tag(d.src)}>${esc(k)}<span class="vh">,</span></span>` : ""}<span class="cmte-ex-t"${tag(d.src)}>${esc(d.name)}</span></span>` +
        `<span class="vh" data-ui>${d.pdf ? "PDF, " : ""}opens in a new tab</span>${ui.icon("link", "cmte-ex-go")}</a></li>`;
    };
    return `<div class="cmte-grp cmte-exw"><div class="cmte-grp-h"><h3>Exhibits</h3><span${tag(ex[0].src)}>${esc(`${ex.length} posted`)}</span></div>` +
      `<div class="cmte-exs-c"><ol class="cmte-exs">${shown.map(row).join("")}</ol>` +
      (ex.length > MAX ? `<div class="cmte-more"><button class="sg-btn sg-btn--quiet sg-btn--s" type="button" data-cmte-ex="${esc(key)}" aria-expanded="${open}" data-ui>${open ? "Show fewer" : `Show all ${ex.length}`}</button></div>` : "") + `</div></div>`;
  };
  const exOpen = {};

  /* ---------- the bills on its agendas as rows ---------- */
  const billRows = (list) => `<div class="cmte-rows">${list.map((b) => {
    const o = (b.outcomes || [])[(b.outcomes || []).length - 1];
    const bA = allow(b.route);
    return `<div class="cmte-row"><${bA ? "a" : "div"} class="cmte-row-b cmte-bill"${bA ? ` href="${esc(b.route)}"` : ""}${srcAttr(b.src)}><span class="cmte-n"${tag(b.src)}>${esc(b.bill)}</span>` +
      `<span class="cmte-what"${tag(b.src)}>${esc(b.title || "")}${b.status ? `<small${tag(b.status_src)}>${esc(b.status)}</small>` : ""}</span>` +
      `<span class="cmte-verb-c">${o ? `<span class="sg-status-dot cmte-verb"${tag(o.src)}>${esc(`${verbOf(o.text)} ${SG.time.day(o.at)}`)}</span>` : ""}</span>${bA ? `${chev()}</a>` : "</div>"}</div>`;
  }).join("")}</div>`;

  /* ---------- members as rows ---------- */
  /* a member known only from an agenda says which one: "Member per the May 5 agenda" */
  const agendaLabel = (r) => {
    const t = ids(r.src).map((i) => { const x = db(() => SG.db.prov(i), null); return x && x.title ? String(x.title) : ""; }).join(" ");
    const d = /([A-Z][a-z]+ \d{1,2}), \d{4}/.exec(t);
    return d ? `Member per the ${d[1]} agenda` : "Member per the agenda";
  };
  const senVal = (r) => (Number.isInteger(r && r.seniority) && r.seniority > 0 ? r.seniority : Infinity);
  const chRank = (r) => (r && r.chamber === "S" ? 0 : r && r.chamber === "H" ? 1 : 2);
  const roleRank = (r) => (RANK[(r && r.role) || "member"] ?? 9);
  const nameParts = (r) => {
    const last = String((r && r.last_name) || "").trim();
    const first = String((r && r.first_name) || "").trim();
    if (last) return [last, first];
    const parts = bare(r).replace(/^(?:Sen\.|Rep\.)\s+/i, "").trim().split(/\s+/).filter(Boolean);
    return [parts[parts.length - 1] || "", parts.slice(0, -1).join(" ")];
  };
  const cmpName = (a, b) => {
    const [al, af] = nameParts(a), [bl, bf] = nameParts(b);
    return al.localeCompare(bl) || af.localeCompare(bf);
  };
  const sortMembers = (list, mode) => {
    const arr = list.slice();
    if (mode === "seniority") {
      return arr.sort((a, b) => {
        const sa = senVal(a), sb = senVal(b);
        if (sa !== sb) return sa - sb;
        return chRank(a) - chRank(b) || roleRank(a) - roleRank(b) || cmpName(a, b);
      });
    }
    if (mode === "name") return arr.sort(cmpName);
    return arr.sort((a, b) => roleRank(a) - roleRank(b) || cmpName(a, b));
  };
  const memberRow = (r, slug, cache, opts = {}) => {
    const g = cache[r.legislator_id] || (cache[r.legislator_id] = gavelsOf(r, slug));
    const top = g[0];
    const end = top ? `${top.role === "vice_chair" ? `${GAVEL[top.role]} ${top.short}` : `${GAVEL[top.role]} ${top.short}`}${g.length > 1 ? ` +${g.length - 1}` : ""}` : "";
    const role = r.listed_by === "agenda" ? agendaLabel(r) : r.role && r.role !== "member" ? ROLE[r.role] : "";
    const sen = Number.isInteger(r.seniority) && r.seniority > 0 ? r.seniority : null;
    const senMeta = sen != null ? `#${sen} seniority` : "";
    const chWord = r.chamber === "S" ? "Senate" : r.chamber === "H" ? "House" : "";
    const rankLabel = sen != null ? (opts.chamber === "J" && chWord ? `${chWord} #${sen}` : `#${sen}`) : "";
    const rankPill = opts.sort === "seniority" && rankLabel ? `<span class="cmte-rank" data-cmte-rank="${sen}"${tag(r.id, r.src)}>${esc(rankLabel)}</span>` : "";
    const pA = can("people");
    return `<div class="cmte-row"><${pA ? "a" : "div"} class="cmte-row-b cmte-mem"${pA ? ` href="${esc(r.route || "#/people")}"` : ""}${srcAttr(r.src, r.id)}>` +
      ui.portrait(r, { size: "m", square: true, alt: "", cls: "cmte-face cmte-face--md" }) +
      `<span class="cmte-what"${tag(r.id, r.src)}><span class="cmte-mem-h">${rankPill}<span class="cmte-mem-n">${esc(bare(r))}</span></span><small>${esc([role, district(r), senMeta].filter(Boolean).join(" · "))}</small></span>` +
      `<span class="cmte-end"${top ? tag(top.src) : " data-ui"}>${esc(end)}</span></${pA ? "a" : "div"}></div>`;
  };
  const roster = (v, x) => {
    const raw = (v.leaders || []).concat(v.members || []);
    if (!raw.length) return "";
    const sort = x.open.rosterSort || "role";
    const all = sortMembers(raw, sort);
    const max = 12;
    const open = !!x.open.roster;
    const shown = open ? all : all.slice(0, max);
    const cache = (x.open.gavels = x.open.gavels || {});
    const word = v.c.chamber === "S" ? "senators" : v.c.chamber === "H" ? "representatives" : "members";
    const aside = `<span class="cmte-roster-ctrl"><span class="cmte-roster-n" data-ui>${esc(`${all.length} ${all.length === 1 ? word.replace(/s$/, "") : word}`)}</span>` +
      ui.seg([{ value: "role", label: "Role" }, { value: "seniority", label: "Seniority" }, { value: "name", label: "Name" }], sort,
        { name: "cmte-roster-sort", aria: "Sort members", attrs: "data-cmte-sort" }) + `</span>`;
    return secH("Members", aside, "cmte-members", "cmte-sec-h--roster") +
      `<div class="cmte-rows">${shown.map((r) => memberRow(r, v.c.slug, cache, { sort, chamber: v.c.chamber })).join("")}` +
      (all.length > max ? `<div class="cmte-more"><button class="sg-btn sg-btn--quiet sg-btn--s" type="button" data-people-roster aria-expanded="${open}" data-ui>${open ? "Show fewer" : `Show all ${all.length}`}</button></div>` : "") +
      `</div>`;
  };

  /* ---------- the rail cards (the phone shows them after the head) ---------- */
  const pathOf = (v) => {
    const ms = v.meetings.slice().sort((a, b) => msOf(dateOf(a)) - msOf(dateOf(b)));
    const nextId = v.state && (v.state.live || v.state.next) ? (v.state.live || v.state.next).hearing_id : null;
    const upTo = ms.findIndex((m) => m.id === nextId);
    const list = (upTo >= 0 ? ms.slice(0, upTo + 1) : ms).slice(-5);
    if (list.length < 2) return "";
    return `<ol class="cmte-path">${list.map((m) => {
      const here = m.id === nextId;
      const cls = here ? "is-here" : m.status === "done" ? "is-done" : "";
      const word = m.status === "live" ? "Meeting now" : m.status === "upcoming" ? "Meets" : "Met";
      const outc = m.status === "done" && SG.say ? db(() => SG.say.text && SG.say.text("outcome", m.h || m.id), "") : "";
      const at = dateOf(m);
      const mA = allow(m.route), mT = mA ? "a" : "span";
      return `<li class="${cls}"><span class="cmte-pip"></span><${mT} class="cmte-path-t"${mA ? ` href="${esc(m.route)}"` : ""}${tag(m.src)}>${esc(word)}${outc ? `<small>${esc(String(outc).replace(/,\s*(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b.*$/, ""))}</small>` : ""}</${mT}>` +
        `<span class="cmte-when"${tag(m.src)}>${esc(at ? SG.time.date(at).replace(/^\w+, /, "") : "")}</span></li>`;
    }).join("")}</ol>`;
  };
  const nowCard = (v) => {
    const st = v.state || {};
    const h = st.live || st.next || st.last;
    if (!h) return ui.panel({ title: "Next meeting", cls: "cmte-card", body: `<p class="cmte-quiet" data-ui>${esc("No meeting on record yet.")}</p>` });
    const m = v.meetings.find((x) => x.id === h.hearing_id) || {};
    /* nothing live or ahead: the page already leads with the last meeting, so the card keeps only the path of meetings */
    if (!st.live && !st.next) {
      const path = pathOf(v);
      return path ? `<section class="sg-panel cmte-card cmte-card--path"${srcAttr(h.src)}><header class="sg-panel-h"><h3 class="sg-panel-t" data-ui>Meetings</h3></header>${path}</section>` : "";
    }
    const label = st.live ? "Now" : "Next";
    const s = h.scheduled || {};
    const said = SG.say ? db(() => SG.say.text ? SG.say.text("met", h.hearing_id || h.id) : "", "") : "";
    const at = st.live ? h.started_at : st.next ? s.at || dateOf(m) : h.started_at;
    const t = at ? `${SG.time.date(at)}${s.at || st.live || h.started_at ? `, ${clockOf(at)}` : ""}` : said || "";
    const nItems = ((m.agenda && m.agenda.items) || []).length;
    const nEx = m.id ? exhibitsOf(m).length : 0;
    const sub = st.live ? place(h.location) : st.next ? [nItems ? `${nItems} ${nItems === 1 ? "item" : "items"} on the agenda` : (m.agenda && m.agenda.pdf_url) ? "Agenda posted" : "Agenda not posted",
      nEx ? `${nEx} ${nEx === 1 ? "exhibit" : "exhibits"}` : ""].filter(Boolean).join(" \u00b7 ") : (said || place(h.location));
    const btn = meetBtn(!!st.live, !!st.next, h.route);
    const body = `<div class="cmte-now"><span class="cmte-now-l">${st.live ? ui.kind("Now", { live: true }) : `<span data-ui>${esc(label)}</span>`}</span>` +
      `<span class="cmte-now-t"${tag(s.src, h.src)}>${esc(t)}</span>${sub ? `<span class="cmte-now-s"${tag(h.src)}>${esc(sub)}</span>` : ""}${btn ? `<span class="cmte-now-a">${btn}</span>` : ""}</div>` + pathOf(v);
    return `<section class="sg-panel cmte-card cmte-card--now"${srcAttr(h.src)}>${body}</section>`;
  };
  const recordCard = (v) => {
    const c = v.c;
    const lead = v.leaders || [];
    const st = v.state || {};
    const room = place(((st.live || st.next || st.last) || {}).location);
    const rows = lead.map((r) => [ROLE[r.role] || "Member", personA(r, esc(bare(r)))])
      .concat(room ? [["Room", `<span${tag(c.src)}>${esc(room)}</span>`]] : []);
    if (!rows.length && !c.url) return "";
    return ui.panel({ title: "The record", cls: "cmte-card", body:
      /* W32C: flat key and value rows between hairlines (sg-prop-list), as the bill page's Your status reads */
      `<ul class="sg-prop-list cmte-props">${rows.map(([k, val]) => `<li class="sg-prop-row cmte-prop"><span class="sg-prop-k" data-ui>${esc(k)}</span><span class="sg-prop-v">${val}</span></li>`).join("")}</ul>` +
      (c.url ? `<div class="cmte-links"><a class="sg-btn sg-btn--secondary sg-btn--s" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer"${tag(c.src)}>${ui.icon("link")}<span>ArkLeg page</span></a></div>` : "") });
  };
  const subsCard = (subs) => !subs.length ? "" : ui.panel({ title: "Subcommittees", cls: "cmte-card cmte-card--rows", body:
    `<div class="cmte-rows cmte-rows--flat">${subs.map((s) => `<div class="cmte-row"><a class="cmte-row-b cmte-sub" href="${esc(s.route)}"${srcAttr(s.src)}>` +
      `<span class="cmte-what"${tag(s.src)}>${esc(s.short)}<small>${esc([s.chair ? `Chair ${bare(s.chair)}` : "", s.n ? String(s.n) : ""].filter(Boolean).join(" · "))}</small></span>${chev()}</a></div>`).join("")}</div>` });
  const billsCard = (v) => {
    const b = ui.peopleCommitteeRailBills ? ui.peopleCommitteeRailBills(v.bills || []) : "";
    return b ? ui.panel({ title: "Bills in this committee", cls: "cmte-card people-rail-bills", body: b }) : "";
  };
  const cards = (v, subs) => nowCard(v) + recordCard(v) + subsCard(subs) + billsCard(v);

  SG.surface("committee", {
    routes: ["/committee/:id"],
    render(route, root) {
      const L = SG.lane && SG.lane.people;
      const slug = route.params.id;
      const first = L ? db(() => L.committee(slug), null) : null;
      if (!L || !first) {
        if (SG.shell && typeof SG.shell.back === "function") SG.shell.back("#/committees");
        root.innerHTML = `<div class="people-page">` +
          ui.empty({ icon: "hearings", title: "Committee not found", body: "No committee with that link.", action: { label: "All committees", href: "#/committees" } }) + `</div>`;
        return { title: "Committee", tab: "committees" };
      }
      const c = first.c;
      const subs = db(() => subsOf(c), []);
      /* the meeting the page leads with: the one in session, else the latest that met */
      const lead = (v) => {
        const live = v.meetings.find((m) => m.status === "live");
        if (live) return live;
        return v.meetings.filter((m) => m.status === "done").sort((a, b) => msOf(b.started_at) - msOf(a.started_at))[0] || null;
      };
      const ctxOpen = {};
      /* the next sitting, when its agenda, agenda PDF or exhibits are posted (the rail card says when either way) */
      const nextOf = (v) => {
        const st = v.state || {};
        const m = !st.live && st.next ? v.meetings.find((y) => y.id === st.next.hearing_id) : null;
        return m && (((m.agenda && m.agenda.items) || []).length || (m.agenda && m.agenda.pdf_url) || exhibitsOf(m).length) ? m : null;
      };
      /* each visit opens with long exhibit lists folded */
      for (const k of Object.keys(exOpen)) delete exOpen[k];
      const desk = () => !!(SG.shell && SG.shell.isDesk && SG.shell.isDesk(root));
      const page = L.page(root, {
        cls: "people-page--cm cmte-page",
        order: ["head", "jump", "glance", "next", "last", "moments", "bills", "roster", "fold"],
        view: () => db(() => L.committee(slug), null),
        landed: (v, prev, cur) => v.moments.filter((m) => m.ends_at && msOf(m.ends_at) > prev && msOf(m.ends_at) <= cur).map((m) => [m.id, msOf(m.ends_at)]),
        sections: {
          head: (x) => head(x.view, subs),
          jump: (x) => jump(x.view, { lastM: lead(x.view), nextM: nextOf(x.view) }),
          glance: (x) => (desk() ? "" : `<div class="cmte-glance">${cards(x.view, subs)}</div>`),
          /* the next sitting's agenda, when one is posted (the rail card says when) */
          next: (x) => {
            const m = nextOf(x.view);
            if (!m) return "";
            const at = dateOf(m);
            x.open.rows = ctxOpen;
            return secH("Next meeting", at ? `<span${tag(m.src)}>${esc(SG.time.date(at))}</span>` : "", "cmte-next") + meeting(m, x, { up: true, dated: !!at });
          },
          last: (x) => {
            const m = lead(x.view);
            if (!m) return secH("Meetings") + `<p class="cmte-quiet" data-ui>${esc("No meetings on record yet.")}</p>`;
            const at = m.started_at;
            x.open.rows = ctxOpen;
            return secH(m.status === "live" ? "Meeting now" : "Last meeting", at ? `<span${tag(m.src)}>${esc(SG.time.date(at))}</span>` : "", "cmte-last") + meeting(m, x, { dated: !!at });
          },
          moments: (x) => {
            const v = x.view;
            if (!v.moments.length || !can("watch")) return "";
            const latest = v.meetings.filter((m) => m.status !== "upcoming" && m.moments.length).sort((a, b) => msOf(b.started_at) - msOf(a.started_at))[0];
            const more = v.moments.length > 6 && latest ? { label: `All ${v.moments.length} moments on the hearing page`, href: latest.route, src: latest.src } : null;
            return secH("Moments", "", "cmte-moments") + ui.peopleMoments(v.moments, { landed: x.landed, speaker: true, max: 6, more });
          },
          /* no heading over an empty list: the section returns when an agenda lists a bill */
          bills: (x) => (x.view.bills.length ? secH("Bills on its agendas", `<span data-ui>${esc(String(x.view.bills.length))}</span>`, "cmte-bills") + billRows(x.view.bills) : ""),
          roster: (x) => roster(x.view, x),
        },
        rail: (x) => cards(x.view, subs),
      });
      /* agenda rows with sub items open in place; the jump bar scrolls inside the app's own scroller */
      const onClick = (e) => {
        const t = e.target && e.target.closest ? e.target : null;
        if (!t) return;
        if (t.closest("[data-cmte-print]")) { e.preventDefault(); try { window.print(); } catch (x) { /* print unavailable */ } return; }
        const j = t.closest("[data-cmte-jump]");
        if (j) {
          const el = root.querySelector(`#${j.getAttribute("data-cmte-jump")}`);
          j.closest(".cmte-jump").querySelectorAll("[data-cmte-jump]").forEach((x) => x.toggleAttribute("aria-current", x === j));
          if (el) {
            e.preventDefault();
            el.setAttribute("tabindex", "-1");
            el.focus({ preventScroll: true });
            el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
          }
          return;
        }
        const sb = t.closest("[data-cmte-sort]");
        if (sb && root.contains(sb)) {
          e.preventDefault();
          const val = sb.getAttribute("data-val");
          if (val && (page.ctx.open.rosterSort || "role") !== val) {
            page.ctx.open.rosterSort = val;
            /* W107B: only the rows change with the sort. The switch under the finger stays the same node (its thumb glides),
               and the section's cached markup moves with the rows so the next tick finds nothing to repaint */
            const box = root.querySelector('[data-people-sec="roster"]');
            const rows = box && box.querySelector(":scope > .cmte-rows");
            const html = page.ctx.view ? roster(page.ctx.view, page.ctx) : "";
            const tmp = document.createElement("template");
            tmp.innerHTML = html;
            const next = tmp.content.querySelector(".cmte-rows");
            if (rows && next) {
              rows.innerHTML = next.innerHTML;
              box.__html = html;
              sb.parentElement.querySelectorAll("[data-cmte-sort]").forEach((b) => { const on = String(b === sb); if (b.getAttribute("aria-pressed") !== on) b.setAttribute("aria-pressed", on); });
            } else {
              page.update(["roster"]);
              root.querySelector(`[data-cmte-sort][data-val="${CSS.escape(val)}"]`)?.focus({ preventScroll: true });
            }
          }
          return;
        }
        const exb = t.closest("[data-cmte-ex]");
        if (exb) {
          e.preventDefault();
          const k = exb.getAttribute("data-cmte-ex");
          exOpen[k] = !exOpen[k];
          page.update(["next", "last"]);
          return;
        }
        const row = t.closest("[data-cmte-row]");
        if (!row) return;
        e.preventDefault();
        const k = row.getAttribute("data-cmte-row");
        ctxOpen[k] = !ctxOpen[k];
        const box = row.closest(".cmte-row");
        if (!box) return;
        box.classList.toggle("is-open", ctxOpen[k]);
        row.setAttribute("aria-expanded", String(!!ctxOpen[k]));
        const d = box.querySelector(".cmte-diff");
        if (ctxOpen[k] && !d) {
          const m = first.meetings.find((y) => k.startsWith(`${y.id}:`));
          const it = m && ((m.agenda && m.agenda.items) || []).find((i) => `${m.id}:${i.letter || i.order || i.text}` === k);
          if (it) box.insertAdjacentHTML("beforeend", `<div class="cmte-diff"><ul class="cmte-law">${(it.sub_items || []).map((s) => `<li data-ui>${esc(s)}</li>`).join("")}</ul></div>`);
        } else if (!ctxOpen[k] && d) d.remove();
      };
      root.addEventListener("click", onClick);
      /* paper carries every member: printing opens the folded roster, and the fold returns once the print dialog closes */
      let priorRoster = null;
      const onBeforePrint = () => {
        if (priorRoster !== null) return;
        priorRoster = !!page.ctx.open.roster;
        if (!priorRoster) { page.ctx.open.roster = true; page.update(["roster"]); }
      };
      const onAfterPrint = () => {
        if (priorRoster === null) return;
        const was = priorRoster;
        priorRoster = null;
        if (!was && page.ctx.open.roster) { page.ctx.open.roster = false; page.update(["roster"]); }
      };
      window.addEventListener("beforeprint", onBeforePrint);
      window.addEventListener("afterprint", onAfterPrint);
      /* W106K-A: the committee's fresh exhibits from the platform (GET /committees/{id}) join its meetings in place; with
         no answer the bundled exhibits stay as they are */
      const offEx = SG.on("exhibits", () => { if (root.isConnected) page.update(["jump", "next", "last"]); });
      if (SG.exhibits && SG.exhibits.loadCommittee) SG.exhibits.loadCommittee(c.committee_id);
      if (SG.shell && typeof SG.shell.back === "function") SG.shell.back("#/committees");
      if (SG.shell && typeof SG.shell.title === "function") SG.shell.title(cmText(c.short || c.name), c.src);
      return { title: cmText(c.short || c.name), tab: "committees", cleanup: () => {
        root.removeEventListener("click", onClick);
        offEx();
        window.removeEventListener("beforeprint", onBeforePrint);
        window.removeEventListener("afterprint", onAfterPrint);
        if (page.cleanup) page.cleanup();
      } };
    },
  });
})();
