/* Bill lane: the parts of the bill page (#/bill/:id).
   SG.lane.bill shapes one bill at the clock: the head line, the stage stops, the day bars,
   the count to show, the roll order of a vote, the cited summary and the figures from the text.
   SG.ui.bill* draw them as HTML strings that keep the house rules:
   - every fact carries data-src with ids that resolve in __PROV__, interface words carry data-ui;
   - quotes are verbatim moment excerpts from confirmed speakers, shown only after the words end;
   - the summary is generated and marked Generated; the team nickname is fictional and marked Demo;
   - nothing after SG.clock.now() is shown as having happened, and unknown is never drawn as zero.
   surfaces/bill.js lays these out, patches them on tick and plays the vote signature. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const deskFields = { disposition: "Status / Stage", is_cancelled: "Meeting cancelled", is_deferred: "Deferred flag", manual_event: "Committee vote note", editorial_note: "Desk note" };
  const motions = { do_pass: "Do pass", do_not_pass: "Do not pass", do_pass_as_amended: "Do pass as amended" };
  /* readers see "Desk update · Dec 2, 2:10 PM": never the operator's name, which stays inside the desk */
  const deskTime = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const deskValue = value => {
    if (value === true) return "Yes";
    if (value === false) return "No";
    if (Array.isArray(value)) return value.map(deskValue).join(", ");
    if (value?.event_type === "floor_pickup") return "Floor pickup";
    if (value?.event_type?.startsWith("amendment_")) return ["Amendment", value.designation, value.event_type.slice(10)].filter(Boolean).join(" ");
    if (value?.event_type === "committee_vote") {
      const count = value.yeas != null && value.nays != null ? ` (${value.yeas} to ${value.nays})` : "";
      const vote = [motions[value.motion_type] || value.motion_type, value.outcome].filter(Boolean).join(" · ") + count;
      const nays = value.named_nays?.length ? "Nays: " + value.named_nays.join(", ") : "";
      return [vote, value.date, nays].filter(Boolean).join(" · ");
    }
    if (value && typeof value === "object") return JSON.stringify(value);
    return value == null || value === "" ? "Not posted" : String(value);
  };
  // Wave A returns merged fields alongside provenance. Keep the ordinary bill line
  // on its official wording. Only the explicitly badged component uses the desk value.
  const officialRecord = (record, rows) => {
    if (!rows?.length) return record;
    const clean = { ...record };
    const aliases = { caption: ["title", "title_plain", "plain_caption"], disposition: ["stage", "disposition"] };
    for (const row of rows) {
      if (row.status !== "active") continue;
      for (const field of aliases[row.field] || [row.field]) {
        if (!Object.hasOwn(clean, field)) continue;
        const value = clean[field];
        if (value === row.value || (Array.isArray(value) && JSON.stringify(value) === JSON.stringify(row.value))) {
          clean[field] = row.official_value;
        }
      }
    }
    return clean;
  };
  SG.editorialOfficial = record => officialRecord(record, record?.editorial_overlays?.length ? record.editorial_overlays :
    record?.editorial_overlay ? [record.editorial_overlay] : []);
  let comparisonId = 0;
  ui.editorialBadge = (overlay, opts = {}) => {
    if (overlay?.status !== "active") return "";
    const { id, updated_at, field, value, official_value, note } = overlay;
    const labels = { ...deskFields, caption: "Caption", summary: "Summary", subjects: "Subjects", code_citations: "Code citations" };
    const label = field === "manual_event" && value?.event_type !== "committee_vote" ? "Floor event" : labels[field] || field;
    const stamp = Date.parse(updated_at);
    const time = Number.isFinite(stamp) ? `<time datetime="${esc(updated_at)}">${deskTime.format(stamp)}</time>` : "Time unavailable";
    const source = "editorial:" + encodeURIComponent(id);
    if (SG.prov) SG.prov[source] = { kind: "editorial", title: "Desk update", at: updated_at };
    const panel = "desk-comparison-" + ++comparisonId;
    return `<div class="editorial-badge" data-src="${esc(source)}"><div class="editorial-line"><strong class="editorial-stamp">Desk update · ${time}</strong>` +
      `<button type="button" class="editorial-toggle" aria-expanded="false" aria-controls="${panel}" data-ui>Official record</button></div>` +
      `<p class="editorial-value"><span>${esc([overlay.subject, label].filter(Boolean).join(" · "))}</span> ${esc(deskValue(value))}</p>` +
      `<div class="editorial-comparison" id="${panel}" hidden><dl><div><dt data-ui>Desk update</dt><dd>${esc(deskValue(value))}</dd></div>` +
      `<div><dt data-ui>Official record</dt><dd${opts.src ? ` data-src="${esc(opts.src)}"` : ""}>${esc(deskValue(official_value))}</dd></div></dl>` +
      (note ? `<p><b data-ui>Desk note</b> ${esc(note)}</p>` : "") + "</div></div>";
  };
  if (typeof document !== "undefined") document.addEventListener("click", e => {
    const toggle = e.target.closest?.(".editorial-toggle");
    if (!toggle) return;
    const panel = toggle.closest(".editorial-badge").querySelector(".editorial-comparison");
    panel.hidden = !panel.hidden;
    toggle.setAttribute("aria-expanded", String(!panel.hidden));
  });
  /* The public tracker loads this shared reader component only for an annotated snapshot. */
  if (!SG.db) return;
  const can = (k) => (SG.can ? SG.can(k) : true);
  /* a viewer in an organization reads the bill, its status, marks and lists and changes none of them */
  const canWrite = () => { const w = SG.workspace; try { return !(w && w.isOrg() && !w.canWrite()); } catch (e) { return true; } };
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const P = () => SG.prov || window.__PROV__ || {};
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("bill:", e && e.message); return fallback; }
  };
  const ids = (...xs) => ui.ids(...xs);
  const noGen = (...xs) => ids(...xs).filter((i) => (P()[i] || {}).kind !== "generated");
  /* data-src never carries a generated id: the one generated sentence on the page (the summary) is marked and cited on its own */
  const srcAttr = (...xs) => { const l = noGen(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : ""; };
  const tag = (...xs) => { const l = noGen(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const genAttr = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : ""; };
  const words = (s) => String(s || "").trim().split(/\s+/).filter(Boolean).length;
  /* a quote shows in full only when it is a whole thought inside the 30-word budget */
  const tidyQuote = (q) => !!q && words(q) <= 30 && !/\.\.\.|\u2026/.test(q);
  /* and it must be the speaker's own words, unedited: the text appears as is in the moment's transcript words */
  const flat = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9.%$ ]+/g, " ").replace(/\s+/g, " ").trim();
  const verbatim = (mm, q) => {
    const w = (mm && mm.words) || [];
    if (!w.length) return false;
    return flat(w.map((x) => (x && (x.w || x.word || x.text)) || "").join(" ")).includes(flat(q));
  };
  const past = (at) => !!at && SG.clock.isPast(at);
  const ymd = (at) => SG.time.ymd(at);
  const isToday = (at) => !!at && ymd(at) === ymd(SG.clock.now());
  const uniq = (a) => [...new Set(a.filter(Boolean))];
  const other = (c) => (c === "H" ? "S" : "H");
  /* rule 49: one date format, data's "Tue, May 5" (SG.say date's words); month and day stay whole (rule 52) */
  const shortDate = (at) => String((SG.say && SG.say.text ? SG.say.text("date", at) : "") || SG.time.date(at)).replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2})\b/g, "$1\u00a0$2");
  /* W106K-A: no Sources buttons on the bill page; every claim keeps its data-src provenance on its own element */
  const srcBtn = () => "";

  const lane = (SG.lane = SG.lane || {});
  const L = (lane.bill = lane.bill || {});
  const org = () => { const C = SG.lane && SG.lane.college; try { return !!(C && C.isOrg && C.isOrg()); } catch { return false; } };
  /* Follow is "Following" wherever the reader also has Watch lists (an organization seat, a signed-in reader), so the
     two never share a name; the sample firm keeps "Your watchlist" */
  const following = () => !!SG.account || org();

  /* the team's names for the two bills (fictional, marked Demo where shown) */
  const CH_NAME = { S: "Senate", H: "House" };
  L.NICK = SG.account ? {} : { HB1001: "House tax cut", SB1: "Senate tax cut" }; /* the sample firm's names for the bills */
  /* the one count the demo team already runs: HB1001 in the Senate */
  L.TEAM_COUNT = "count:2026S1:HB1001:S";

  let PEOPLE = null;
  L.person = (slug) => {
    if (!PEOPLE) { PEOPLE = new Map(); db(() => SG.db.people(), []).forEach((p) => p && p.slug && PEOPLE.set(p.slug, p)); }
    return PEOPLE.get(slug) || null;
  };
  /* sort key: the record's last name, else the last word of the name that is not a suffix ("Beaty Jr." sorts under B) */
  const SUFFIX = /^(?:jr|sr|ii|iii|iv)\.?$/i;
  const lastName = (p) => {
    if (!p) return "";
    if (p.last_name) return String(p.last_name).toLowerCase();
    const w = String(p.name || "").trim().split(/\s+/).filter((x) => !SUFFIX.test(x.replace(/,$/, "")));
    return String(w.pop() || "").toLowerCase();
  };
  /* the record does not carry the order names were called; the lamps light alphabetically by last name */
  L.rollOrder = (members) => [...(members || [])].sort((a, b) => lastName(a).localeCompare(lastName(b)) || String(a.name || "").localeCompare(String(b.name || "")));

  /* the chamber whose count the page shows: the live chamber, else the first chamber the bill has not passed,
     else the chamber of its last passage (a closed count, expected against voted) */
  L.countChamber = (bill, steps) => {
    if (bill.live && bill.live.chamber) return bill.live.chamber;
    const passed = (steps || []).filter((s) => /^passed_/.test(s.stage)).map((s) => s.stage.slice(7));
    const order = bill.chamber === "S" ? ["S", "H"] : ["H", "S"];
    const open = order.find((c) => !passed.includes(c));
    return open || passed[passed.length - 1] || other(bill.chamber);
  };
  /* votes needed in a chamber, from that bill's count or its twin's (the threshold depends on the chamber only) */
  const NEED = {};
  L.needed = (bill, ch) => {
    const k = `${bill.label}:${ch}`;
    if (k in NEED) return NEED[k];
    let th = db(() => (SG.db.count(bill.label, ch) || {}).threshold, null);
    if (!(th && th.needed) && bill.twin && bill.twin.bill) th = db(() => (SG.db.count(bill.twin.bill, ch) || {}).threshold, null);
    return (NEED[k] = th && th.needed ? { n: th.needed, src: th.src || [] } : null);
  };
  L.started = (m) => {
    if (!m.count) return false;
    if (m.count.ref === L.TEAM_COUNT) return true;
    const list = SG.store.get("count_add", []) || [];
    return list.includes(m.count.ref) || list.includes(m.bill.ref);
  };
  L.voteFor = (m, step) => (step ? m.votes.find((v) => (step.src || []).includes(v.id)) || null : null);
  /* the result in the phrasebook's one wording (rule 35): SG.say "result"; the local line is the fallback */
  const said = (kind, x) => (SG.say && SG.say.text ? db(() => SG.say.text(kind, x), "") : "") || "";
  L.passLine = (v) => said("result", v) || `Passed ${v.chamber_name} ${v.tally.yes}-${v.tally.no}`;
  /* one way to write a roll call everywhere on the page: "Passed House 79-17" */
  L.voteLine = (v) => {
    const t = (v && v.tally) || {};
    const y = t.yes != null ? t.yes : t.yeas, n = t.no != null ? t.no : t.nays;
    if (y == null || n == null) return (v && v.label) || "";
    if (v.result === "passed") return said("result", v) || `Passed ${v.chamber_name} ${y}-${n}`;
    if (v.result === "failed") return `Failed in the ${v.chamber_name} ${y}-${n}`;
    return v.label || `${v.chamber_name} roll call ${y}-${n}`;
  };

  /* members whose recorded vote differs from the count's expectation, grouped by how they moved.
     The bill page and its Count both say it this way: "2 moved", the names, "Expected yes, excused". */
  L.movedGroups = (moved) => {
    const list = (moved || []).filter((x) => x && x.expected !== x.actual);
    const by = new Map();
    list.forEach((x) => {
      const why = `Expected ${x.expected}, ${String(x.actual || "").replace(/_/g, " ")}`;
      if (!by.has(why)) by.set(why, []);
      by.get(why).push(x);
    });
    return { n: list.length, groups: [...by.entries()].map(([why, xs]) => ({ why, list: xs, src: ids(...xs.map((x) => x.src)) })) };
  };
  L.movedWord = (n) => `${n} moved`;

  /* the line at the top of the page: live, a result landed today, a later step today, or the record's status */
  L.head = (m) => {
    const b = m.bill;
    if (b.live) return { kind: "live", text: b.live.text, src: b.live.src, at: b.live.since };
    const last = m.steps[m.steps.length - 1];
    if (last && isToday(last.at)) {
      const v = /^passed_/.test(last.stage) ? L.voteFor(m, last) : null;
      if (v && v.result === "passed") return { kind: "result", text: L.passLine(v), src: last.src, at: last.at, vote: v };
      if (last.stage === "enacted") return { kind: "step", text: `Became ${last.label}`, src: last.src, at: last.at };
      return { kind: "step", text: last.label, src: last.src, at: last.at };
    }
    const h = m.thread.head || {};
    return { kind: "status", text: h.text || "", src: h.src || [b.ref], at: last ? last.at : null };
  };

  L.model = (id) => {
    const bill = SG.editorialOfficial(db(() => SG.db.bill(id), null));
    if (!bill) return null;
    const thread = db(() => SG.db.thread(bill.ref), null) || { items: [], steps: [], days: [], head: null, next: null };
    const steps = (thread.steps || []).filter((s) => past(s.at));
    const votes = (bill.votes || []).filter((v) => past(v.at));
    const chamber = L.countChamber(bill, steps);
    let count = chamber ? db(() => SG.db.count(bill.label, chamber), null) : null;
    if (count && !count.totals) count = null;
    const m = { id: bill.label, bill, thread, steps, votes, chamber, count, nick: L.NICK[bill.label] || null };
    m.head = L.head(m);
    m.started = L.started(m);
    return m;
  };
  /* what a re-render depends on, so a tick that changes nothing costs nothing */
  L.stateKey = (m) => [
    Math.floor(SG.clock.now() / 60000), m.bill.live ? m.bill.live.text : "", m.head.text,
    ((m.thread && m.thread.items) || []).map((i) => i.ref).join(","), m.votes.map((v) => v.id).join(","),
    m.started ? 1 : 0, m.thread.next ? m.thread.next.text : "", db(() => SG.db.followLevel(m.bill.ref), ""),
  ].join("|");

  /* Readers get the badges and nothing else: no Desk override or Undo in any page head. The operator bundle
     (app/operator/desk.js, requested by core/auth.js for a verified operator only) adds its Desk mode handles to the
     drawn page and owns every desk click, so this block carries no operator markup for anyone. */
  const deskBlock = target => {
    const rows = SG.db.editorialRows(target);
    if (!rows.length) return "";
    return `<div class="editorial-block" data-editorial-ref="${esc(target.ref)}">` +
      rows.map(row => ui.editorialBadge(row, { src: target.ref })).join("") + "</div>";
  };
  /* fields, motions and value are the desk's vocabulary, shared with the operator bundle's override form.
     click stays for the surfaces that delegate to it (surfaces/bill.js, surfaces/calendar.js): readers have nothing to click */
  L.editorial = { block: deskBlock, fields: deskFields, motions, value: deskValue, refresh(target, anchor) {
    const sibling = anchor.nextElementSibling;
    const html = deskBlock(target);
    if (sibling?.dataset.editorialRef === target.ref) sibling.outerHTML = html;
    else if (html) anchor.insertAdjacentHTML("afterend", html);
  }, click: () => false };

  /* a stop's day; one from another year than the clock's carries its year ("Jan 13, 2025"), so a 2025 step never reads as this year */
  const yearOf = (at) => ymd(at).slice(0, 4);
  const stopDate = (at) => (yearOf(at) === yearOf(SG.clock.now()) ? shortDate(at)
    : `${SG.time.date(at).replace(/^[A-Z][a-z]{2}, /, "").replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2})\b/, "$1\u00a0$2")}, ${yearOf(at)}`);
  L.stopDate = stopDate;
  const STOP_NAME = { filed: "Filed", committee_H: "House committee", committee_S: "Senate committee", passed_H: "Passed House", passed_S: "Passed Senate", to_governor: "To the Governor", enacted: "Becomes law" };
  L.stops = (m) => {
    const b = m.bill, a = b.chamber === "S" ? "S" : "H", z = other(a);
    const order = ["filed", `committee_${a}`, `passed_${a}`, `committee_${z}`, `passed_${z}`, "to_governor", "enacted"];
    const out = order.map((stage) => {
      const st = m.steps.find((s) => s.stage === stage);
      if (!st) return { stage, state: "todo", name: STOP_NAME[stage], meta: "", src: null };
      /* a stop the record shows was passed but does not date (a bill from another session that became an Act) says no date */
      let meta = st.at ? stopDate(st.at) : "";
      const t = /(\d+)(?: to |-)(\d+)/.exec(st.label || ""); /* data's step label now reads "Passed House 79-17" */
      if (/^passed_/.test(stage) && t) meta = `${t[1]}-${t[2]} · ${meta}`;
      /* the outcome sits under the stop's name, the date stays in the meta column (a long meta crowded the name in the rail) */
      const note = /^committee_/.test(stage) && !st.derived ? "Recommended for passage" : "";
      return { stage, state: "done", name: stage === "enacted" ? st.label : STOP_NAME[stage], note, meta, at: st.at, src: st.src };
    });
    const lastDone = out.map((s) => s.state).lastIndexOf("done");
    const nx = out[lastDone + 1];
    if (nx) {
      if (b.live && nx.stage === `passed_${b.live.chamber}`) Object.assign(nx, { state: "now", name: `${b.live.chamber_name || CH_NAME[b.live.chamber] || ""} floor`.trim(), meta: "Now", src: b.live.src });
      /* a stop not reached yet is named by where it happens ("House floor"), never by an outcome it has not had ("Passed House") */
      else {
        const name = /^passed_/.test(nx.stage) ? (`${CH_NAME[nx.stage.slice(-1)] || ""} floor`.trim() || nx.name) : nx.name;
        /* r4w2 rule 40: "Next" only while the record posts a next step (SG.say next, as the rail's Next panel); after 9:17:04
           it posts none for HB1001, so "To the Governor" stays a plain stop ahead, never a guess beside the rail's silence */
        const said = SG.say && SG.say.of ? db(() => SG.say.of("next", b.ref), null) : null;
        const posted = !(SG.say && SG.say.of) || !!(said && said.text);
        Object.assign(nx, posted ? { state: "next", meta: "Next", name } : { name });
      }
    }
    return out;
  };
  /* a day bar lights only when a step of the record landed that day by the clock (SG.db.thread days[].lit;
     remarks and live time do not light it, days[].live marks a live day with no step yet) */
  L.days = (m) => (m.thread.days || []).map((d) => ({ date: d.date, label: d.label, at: d.at, lit: !!d.lit, live: !!d.live, src: d.lit ? ids(d.src) : [] }));

  /* the "what it does" record: SG.db.ask.summary gives the twins HB1001's record (SB1's carries .twin) */
  L.summary = (m) => {
    const rec = db(() => SG.db.ask.summary(m.bill.ref), null);
    const s = rec && rec.sentences && rec.sentences[0];
    return s && s.text ? { id: rec.id, text: s.text, src: s.src || [], checked: !!rec.checked } : null;
  };
  /* the new top rates, read from the bill text: every rate table for a filer type must agree before a number shows */
  L.figures = (m) => {
    const facts = m.bill.text_facts || [];
    const f = (k) => facts.find((x) => x.key === k);
    const year = (x) => { const r = x && /January 1, (\d{4})/.exec(x.fact || ""); return r ? r[1] : null; };
    const fig = (label, rates, effs) => {
      const got = rates.map(([k, re]) => { const x = f(k); const r = x && re.exec(x.fact || ""); return r ? { n: r[1], x } : null; });
      if (!got.length || got.some((g) => !g) || new Set(got.map((g) => g.n)).size !== 1) return null;
      const e = effs.map(f).filter(Boolean);
      const ys = uniq(e.map(year));
      return { n: got[0].n, label, sub: ys.length === 1 ? `Tax years from ${ys[0]}` : "", src: uniq([...got.flatMap((g) => g.x.src || []), ...e.flatMap((x) => x.src || [])]) };
    };
    return [
      fig("Individual top rate", [["individual-rates-up-to-94700", /top rate of ([\d.]+%)/], ["individual-rates-over-94700", /the rest at ([\d.]+%)/]], ["individual-effective"]),
      fig("Corporate top rate", [["corporate-domestic-rates", /([\d.]+%) on net income over/], ["corporate-foreign-rates", /([\d.]+%) on net income over/]], ["corporate-domestic-effective", "corporate-foreign-effective"]),
    ].filter(Boolean);
  };
  L.codeSections = (b) => {
    const facts = (b.text_facts || []).filter((x) => /§\s*[\d-]+/.test(x.code_section || ""));
    return { list: uniq(facts.map((x) => `§ ${/§\s*([\d-]+)/.exec(x.code_section)[1]}`)), src: uniq(facts.flatMap((x) => x.src || [])) };
  };
  L.officialUrl = (b) => {
    const u = db(() => SG.db.prov(b.ref).url, null);
    return u && /^https:\/\/(www\.)?arkleg\.state\.ar\.us\//.test(u) ? u : null;
  };
  /* W106F: the official PDF of the bill as it stands: the current version's own pdf_url, else the record's PDF, else the
     ArkLeg FTPDocument path built from the session and the bill number. Never the ArkLeg Bills/Detail HTML page. */
  const pdfOk = (u) => {
    const s = String(u || "").trim();
    return /^https:\/\/(www\.)?arkleg\.state\.ar\.us\//i.test(s) && !/\/Bills\/Detail/i.test(s) ? s : "";
  };
  L.pdfUrl = (m, ver) => {
    const b = (m && m.bill) || {};
    const v = db(() => L.pickVersion(m, ver), null);
    const own = pdfOk(v && v.pdf) || pdfOk(b.official_pdf) || pdfOk(b.pdf_url);
    if (own) return own;
    const r = /^bill:([0-9]{4}[A-Z0-9]{1,4}):([A-Z]{1,4}[0-9]{1,5})$/i.exec(String(b.ref || ""));
    const sess = String(b.session || (r && r[1]) || "").toUpperCase();
    const no = String(b.id_label || (r && r[2]) || "").replace(/\s+/g, "").toUpperCase();
    if (!/^[0-9]{4}[A-Z0-9]{1,4}$/.test(sess) || !/^[A-Z]{1,4}[0-9]{1,5}$/.test(no)) return "";
    return `https://www.arkleg.state.ar.us/Home/FTPDocument?path=${encodeURIComponent(`/Bills/${sess}/Public/${no}.pdf`)}`;
  };

  /* "On the calendar today": the floor agendas are not in the record, so the line shows only once the bill is
     taken up today (live, or a moment of today's session has ended), citing that session and the words */
  L.calendar = (m) => {
    const b = m.bill;
    let hid = b.live && b.live.hearing_id, src = b.live ? b.live.src || [] : [];
    if (!hid) {
      const its = ((m.thread && m.thread.items) || []).filter((it) => it.type === "moment" && past(it.at) && isToday(it.at));
      for (const it of its) { const mm = db(() => SG.db.moment(it.ref), null); if (mm && mm.hearing_id) { hid = mm.hearing_id; src = (it.src || []).filter((i) => /^(moment|seg):/.test(i)); break; } }
    }
    const hr = hid ? db(() => SG.db.hearing(hid), null) : null;
    if (!hr || !hr.scheduled || !hr.scheduled.at || !isToday(hr.scheduled.at)) return null;
    return { text: `${hr.title}, ${SG.time.clock(hr.scheduled.at)}`, route: hr.route, src: uniq([...(hr.scheduled.src || []), hr.id, ...src]) };
  };

  /* "Watch live" opens the live room at its live edge while the bill is on the floor; otherwise the latest
     moment about this bill that has started today, else the Watch tab */
  L.watch = (m) => {
    const lv = m.bill && m.bill.live;
    const hr = lv && lv.hearing_id ? db(() => SG.db.hearing(lv.hearing_id), null) : null;
    if (hr && hr.route) return { href: hr.route, src: ids(lv.src, hr.src) };
    const its = ((m.thread && m.thread.items) || []).filter((it) => it.type === "moment" && it.route && past(it.at) && isToday(it.at));
    its.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return its.length ? { href: its[0].route, src: its[0].src || [] } : { href: "#/watch", src: [] };
  };

  /* ---------- helpers ---------- */
  const FOLLOW_HINT = { All: "Every update on this bill", Major: "Votes and big moves only", Off: "No updates" };
  L.followHint = (lvl) => FOLLOW_HINT[lvl] || FOLLOW_HINT.Off;
  L.followOn = (lvl) => lvl === "All" || lvl === "Major";
  /* the follow level the page shows: a bill from another session keeps its follow in the Bills lane's own store
     (SG.lane.bills.tags), since SG.db follows only the replay's session */
  L.followLevel = (m) => {
    if (m && m.cat) { const BB = SG.lane && SG.lane.bills; const t = BB ? db(() => BB.tags(m.cat), null) : null; return t && t.follow ? "All" : "Off"; }
    return db(() => SG.db.followLevel(m.bill.ref), null) || "Off";
  };


  ui.billHead = (m, o = {}) => {
    const b = m.bill;
    const lvl = o.level || L.followLevel(m);
    const on = L.followOn(lvl);
    const sub = String(b.subtitle || "").toLowerCase().replace(/^\s*\w/, (c) => c.toUpperCase());
    const cal = L.calendar(m);
    const nick = m.nick
      ? `<p class="bill-nick"><span class="bill-nick-k" data-ui>Team name</span><span class="bill-nick-n" data-src="demo:firm">${esc(m.nick)}</span>${ui.flag("demo")}</p>`
      : "";
    /* SG-71: who carries it, as the People pages draw a member: the lead sponsors by portrait and name, then the
       co-sponsors as one count that opens the full list (Sponsors, in the rail or the page) */
    const PN = SG.people && typeof SG.people.sponsorsOf === "function" ? SG.people : null;
    const sp = PN ? db(() => PN.sponsorsOf(b), null) : null;
    const by = sp && !sp.lead.length && !sp.co.length && sp.text
      ? `<div class="bill-by">${PN.sponsorChips(sp)}</div>`
      : sp && (sp.lead.length || sp.co.length)
      ? PN.sponsorChips(sp, { max: 0, moreWord: sp.co.length === 1 ? "co-sponsor" : "co-sponsors", moreAttrs: `data-bill-sp-jump title="All ${sp.lead.length + sp.co.length} sponsors"`, cls: "bill-by" })
      : "";
    return `<header class="bill-head" data-mark-scope data-k="head">` +
      /* rule 44: the number, the chamber, the twin and the plain title lead the page in ui.billId */
      (sub ? `<p class="bill-sub"${tag(b.subtitle_src || b.ref)}>${esc(sub)}</p>` : "") + by +
      /* rule 58 (OWN-O7): the label and the step flow as one line of text, and the chevron keeps the last word's line, so at
         360 neither the label nor the chevron stands alone */
      (cal && allow(cal.route) ? `<a class="bill-cal" href="${esc(cal.route)}"${tag(cal.src)}>${ui.icon("calendar", "bill-cal-ico")}<span class="bill-cal-b"><span class="bill-cal-k">On the calendar today</span> ` +
        `<span class="bill-cal-t">${(() => { const t = String(cal.text || "").replace(/(\d) (AM|PM)\b/g, "$1\u00a0$2"), i = t.lastIndexOf(" "); return `${esc(i > 0 ? t.slice(0, i + 1) : "")}<span class="bill-cal-end">${esc(i > 0 ? t.slice(i + 1) : t)}${ui.icon("chev-r", "bill-chev")}</span>`; })()}</span></span></a>` : "") +
      /* the bill page carries the team name in its kicker (ui.billId), so the head adds no line for it there */
      (o.bar ? "" : nick + ui.billActs(m, { level: lvl, more: true })) +
      `</header>`;
  };
  /* the head's own actions: Follow, the watch list and Read the text, at one height (32 on a desk, 44 on a phone).
     o.bar: the bill page draws them on its one action row, beside Send for review (surfaces/bill.js); o.more adds "..." */
  /* o.lean (Tal, Dec 1, pass 2): Follow alone. The bill page's row keeps Follow, Send for review, Draft amendment and
     "...": the watch lists already sit in the review inspector and the text has its own tab, so both live in "..." */
  /* W105B: bills say Track. The head's button is the one-tap "tracked by me" switch, marked by the spruce T tile; a bill
     the Bills lane does not carry keeps the follow level sheet */
  const BBL = () => (SG.lane && SG.lane.bills) || null;
  L.trackBill = (m) => { const bb = BBL(); return bb && m ? db(() => bb.get(m.cat ? m.cat.key : m.bill.label), null) : null; };
  /* W106M: the button says what the rest of the app says (B.isTracked): a bill on a watch list reads Tracked, and a tap
     on it opens the sheet of what keeps it tracked (Just me and each list), so it never looks untracked while a list
     still holds it. Off every list, a tap is the one-tap switch it always was */
  L.trackLists = (bk) => { const bb = BBL(); return bk && bb && bb.listsOf ? db(() => bb.listsOf(bk), []) || [] : []; };
  L.trackBtn = (m, on0) => {
    const bb = BBL(), bk = L.trackBill(m);
    const on = bk ? !!db(() => (bb.isTracked ? bb.isTracked(bk) : bb.trackedByMe(bk)), false) : on0;
    const nl = L.trackLists(bk).length;
    const attrs = bk || m.cat ? `aria-pressed="${on}"${nl ? ` aria-haspopup="dialog" data-lists="${nl}"` : ""}` : 'aria-haspopup="dialog"';
    return `<button type="button" class="sg-btn sg-btn--secondary sg-btn--s bill-follow-btn trk-btn" data-bill-act="follow" data-on="${on ? 1 : 0}" ${attrs}${tag([m.bill.ref, "setting:bill-track"])}>` +
      `<i class="tk${on ? "" : " tk--off"}" aria-hidden="true"></i><span>${on ? "Tracked" : "Track"}</span></button>`;
  };
  /* W106M: Mark up opens the reader on Line text with Comments ready (whole bill, or a line's +). Shown where the text is
     there to mark and the reader may comment */
  L.markupBtn = (m) => {
    const MKL = SG.lane && SG.lane.marks, bb = BBL();
    if (!MKL || !db(() => MKL.canWrite(), false)) return "";
    const has = m.cat ? !!(bb && db(() => bb.hasText(m.cat), false)) : L.versions(m).length > 0;
    return has ? ui.button("Mark up", { kind: "secondary", size: "s", icon: "amend", cls: "bill-mk-btn", attrs: 'data-bill-act="markup" aria-haspopup="dialog"' }) : "";
  };
  /* W106F: the official PDF one click from the head, for every reader, every role and signed out */
  L.pdfBtn = (m) => {
    const url = L.pdfUrl(m);
    return url ? ui.button("Open PDF", { kind: "secondary", size: "s", icon: "doc", cls: "bill-pdf-btn", href: url, src: m.bill.ref,
      attrs: `target="_blank" rel="noopener" data-bill-pdf title="Official PDF from the Arkansas Legislature"` }) : "";
  };
  ui.billActs = (m, o = {}) => {
    const b = m.bill;
    const lvl = o.level || L.followLevel(m);
    const on = L.followOn(lvl);
    return `<div class="bill-acts">` +
      L.trackBtn(m, on) + (o.lean ? L.markupBtn(m) + L.pdfBtn(m) : "") +
      (o.lean ? "" : (can("watch_lists") && canWrite() && typeof ui.collegeBillHeadBtn === "function" ? ui.collegeBillHeadBtn(b.ref) : "") +
        ui.button("Read the text", { kind: "secondary", size: "s", icon: "doc", attrs: 'data-bill-act="text" aria-haspopup="dialog"' })) +
      (o.more ? ui.moreBtn(b.ref, { size: "s" }) : "") +
      `</div>`;
  };

  /* rule 44, identity first: the page opens by saying which bill it is (B design, Nov 17): a kicker with the record's
     label, the chamber and the twin ("HB1001 · House bill · Same text as SB1"), then the bill's own plain title as the
     headline. The h1 still reads "HB1001 · Income tax cut" (the top bar's title and screen readers); its number shows
     only when the bill has no plain title. */
  /* pass 2 (Tal, Dec 1): the team's name for the bill rides at the end of the kicker, a quiet tag, never a line of its own */
  ui.billId = (m) => {
    const b = m.bill;
    const twin = b.twin_ref ? db(() => SG.db.bill(b.twin_ref), null) : null;
    const plain = b.title_plain || b.subtitle || "";
    const num = b.id_label || b.label;
    const nick = m.nick
      ? `<span class="bill-nick bill-nick--kick" data-mark-scope><span class="bill-nick-k" data-ui>Team name</span><span class="bill-nick-n" data-src="demo:firm">${esc(m.nick)}</span>${ui.flag("demo")}</span>`
      : "";
    return `<header class="bill-id" data-k="id">` +
      `<p class="bill-kicker"${tag(b.ref)}>${plain ? `<span class="bill-kicker-n" aria-hidden="true">${esc(num)}</span>` : ""}<span>${esc(b.chamber_name)} ${esc(b.kind_word || "bill")}</span>` +
      /* a bill from another session says which session it belongs to ("2027 regular session") */
      (b.session_words ? `<span class="bill-kicker-s">${esc(b.session_words)}</span>` : "") +
      (twin ? `<a class="bill-twin" href="${esc(twin.route)}"${tag((b.twin && b.twin.src) || [], twin.ref)}>Same text as ${esc(twin.label)}</a>` : "") + nick + `</p>` +
      `<h1 class="bill-h1 bill-id-t${plain ? " bill-id-t--plain" : ""}" data-nav-title${tag(b.ref)}><span class="bill-num">${esc(num)}</span>` +
      `<span class="bill-id-sep" aria-hidden="true">\u00a0· </span><span class="bill-id-n">${esc(plain)}</span></h1></header>`;
  };
  /* the bill's next step for the rail's last panel: the phrasebook's "next" (a scheduled floor), else the record's next stop
     ("Senate vote" while it is on the floor, "To the Governor" once both chambers passed it) */
  L.nextStep = (m) => {
    const said0 = SG.say && SG.say.of ? db(() => SG.say.of("next", m.bill.ref), null) : null;
    if (said0 && said0.text) return { text: String(said0.text).replace(/^Next:?\s*/i, ""), src: said0.src };
    /* data: after 9:17:04 the record posts no next step for HB1001; the rail ends on the last step, never a guess */
    if (SG.say && SG.say.of) return null;
    const stops = L.stops(m);
    const now = stops.find((s) => s.state === "now");
    if (now && m.bill.live) return { text: `${m.bill.live.chamber_name || CH_NAME[m.bill.live.chamber] || ""} vote`.trim(), src: m.bill.live.src };
    const nx = stops.find((s) => s.state === "next");
    return nx ? { text: nx.name, src: [m.bill.ref] } : null;
  };
  ui.billNext = (m) => {
    /* the column's status lead says the next step at every width (rule 55); the rail does not say it again (rule 56) */
    if (!m.bill.live && !(m.head && m.head.kind === "result")) return "";
    const n = L.nextStep(m);
    if (!n || !n.text) return "";
    return ui.panel({ cls: "bill-rail-next", title: "Next", body: `<p class="bill-next-t"${tag(n.src)}>${esc(ui.nbTime(n.text))}</p>` });
  };

  /* lamps for one roll call: grouped yes, not voting, no as the house draws them, lit in roll order */
  ui.billLamps = (vote, o = {}) => {
    if (!vote || !vote.members || !vote.members.length) return ui.unknown("No roll in the record", { src: vote && vote.src });
    const rc = L.rollOrder(vote.members);
    const N = rc.length;
    /* lamps sit grouped by vote; each lights at its place in the call (step), the order the Count strip uses.
       The shared label says each position apart ("27 yes, 6 no, 2 excused, 18 needed"). */
    /* o.moved: the count's moved members (legislator ids), flagged with the shared moved state as on the Count strip */
    const mv = o.moved instanceof Set && o.moved.size ? o.moved : null;
    /* rule 12: every roll call is the one shared hemicycle, at rest once the vote is past (a list row never replays the landing) */
    if (ui.rollCall) {
      return ui.rollCall(vote, { state: vote.at && SG.clock.isPast(vote.at) ? "after" : undefined, layout: "arc", line: false,
        needed: o.needed || undefined, moved: mv ? [...mv] : undefined, label: o.label, cls: o.cls });
    }
    return ui.lamps(rc.map((m, i) => ({ pos: m.pos || "unknown", step: Math.round((i * 35) / N), state: mv && mv.has(m.legislator_id) ? "moved" : "" })), {
      mode: "result", layout: o.layout || "arc", needed: o.needed || null, src: vote.src, label: o.label,
      animate: o.animate === false ? false : undefined, lit: o.lit === false ? false : undefined, cls: o.cls,
    });
  };

  /* the room at a time (rule 11): the latest real floor frame at or before it, from SG.db.roomStill; the frame names a
     person only when its record does. The Senate feed's lower third is cut off; a vote board keeps its whole face. */
  /* compact (Tal, 2026-11-06): the frame is a small thumbnail beside the room's name, so it carries no caption pill; the
     thumbnail's link label and the row's kicker name the room */
  const heroPhoto = (chamber, at) => {
    const still = db(() => SG.db.roomStill(chamber, at == null ? SG.clock.now() : at), null);
    if (!still || !still.file || !past(still.at)) return "";
    const board = still.shows === "board";
    return ui.still(still, { crop: board ? "none" : "senate", pos: "50% 0%", fill: true, cap: false, alt: "", cls: board ? "bill-ph-board" : "" });
  };
  /* the frame a result hero shows: the board that shows this vote (it counts from the vote's recorded time), else the room now */
  const voteFrameAt = (v) => {
    const at = v && v.at ? Date.parse(v.at) : NaN;
    if (!Number.isFinite(at)) return undefined;
    const s = db(() => SG.db.roomStill(v.chamber, at), null);
    const id = (x) => String(x || "").replace(/^vote:/, "");
    return s && s.vote && id(s.vote) === id(v.id) ? at : undefined;
  };
  /* the surface swaps the hero frame in the landing's "head" beat: before it the room just before the vote, after it the board */
  L.heroPhoto = (v, o = {}) => {
    const at = o.before ? Date.parse(v.at) - 1 : voteFrameAt(v);
    return heroPhoto(v.chamber, at);
  };
  /* rule 15, one wording: "On the Senate floor since 9:11 AM" (the record's line, its "now" turned into the time it began) */
  L.floorSince = (lv) => {
    const base = String((lv && lv.text) || "").replace(/\s+now$/i, "");
    return lv && lv.since ? ui.keep(`${base} since ${ui.nbTime(SG.time.clock(lv.since))}`) : String((lv && lv.text) || "");
  };
  /* rule 44, compact (Tal, 2026-11-06): the page reads as a bill page. The status is one calm line in the body font, the
     status words and the time ("On the Senate floor · since 9:11 AM"), with no pulsing dot and no display-size head. Under it
     one compact row: a small room thumbnail, the room's name, the team count in one slim line that opens Count, and the
     actions (Watch with the play icon; Roll call after the vote). The roll call itself lives in Roll calls and on Count. */
  const demoMark = (...xs) => (ids(...xs).some((i) => (P()[i] || {}).kind === "demo") ? ui.flag("demo") : "");
  const countLine = (c, v) => {
    if (!c || !c.totals || !can("whip")) return "";
    const t = c.totals, r = c.result;
    const vid = (x) => String((x && (x.id || x.vote_id || x.ref)) || "").replace(/^vote:/, "");
    const closed = v && r && r.vote && vid(r.vote) === vid(v);
    const mv = closed ? L.movedGroups(r.moved) : { n: 0, groups: [] };
    /* the phrasebook's one wording (rule 26/35): "Expected 29 yes, 6 no · 18 needed" before the vote; after it the status
       line already says the result, so the count line keeps the expected split and names how many moved */
    const said = !closed ? db(() => SG.say.of("expected", c), null) : null;
    const parts = said && said.text ? [said.text] : [`Expected ${t.yes} yes, ${t.no} no`];
    if (closed && mv.n) parts.push(L.movedWord(mv.n));
    if (!said && !closed && c.threshold && c.threshold.needed) parts.push(`${c.threshold.needed} needed`);
    const src = [c.src, c.basis && c.basis.src, c.threshold && c.threshold.src, said && said.src, closed ? r.src : null, closed ? v.src : null];
    return `<a class="bill-media-cnt" href="${esc(c.route)}" data-mark-scope${tag(...src)}>${ui.icon("count", "bill-media-ico")}` +
      `<span class="bill-media-ck">${esc(countTitle(c))}</span><span class="bill-media-ct"><span${said && said.key ? ` data-say="${esc(said.key)}"` : ""}>${parts.join(" · ").split(" · ").map((x, i, all) => `<span class="bill-media-p">${esc(x)}${i < all.length - 1 ? '<span class="bill-media-sep"> ·</span>' : ""}</span>`).join(" ")}</span>${demoMark(...src)}<span class="bill-media-go">\u2060${ui.icon("chev-r", "bill-chev")}</span></span></a>`;
  };
  /* the status line: o.word (the record's words), o.time (html), o.state; data-head / data-kick let the landing turn them */
  const statusLine = (o) => `<div class="bill-lead bill-status" data-k="lead" data-state="${esc(o.state)}">` +
    `<p class="bill-status-l">${o.state === "live" ? '<i class="bill-status-dot" aria-hidden="true"></i>' : ""}` +
    `<span class="bill-status-w" data-head${tag(o.src)}${o.final != null ? ` data-final="${esc(o.final)}"` : ""}>${esc(ui.keep(o.word))}</span>` +
    (o.time ? `<span class="bill-status-t" data-kick${o.finalKick != null ? ` data-final-k="${esc(o.finalKick)}"` : ""}>${o.time}</span>` : "") +
    `</p>${o.after || ""}</div>`;
  const sinceTime = (lv) => (lv && lv.since ? ui.time(lv.since, { fmt: "clock", text: `since ${SG.time.clock(lv.since)}`, src: lv.src }) : "");
  const floorWords = (lv) => String((lv && lv.text) || "").replace(/\s+now$/i, "");
  const media = (o) => `<section class="bill-now bill-media" data-state="${esc(o.state)}" data-k="now" aria-label="${esc(o.aria || "Now")}"${o.src ? srcAttr(o.src) : ""}>` +
    (o.thumb ? `<a class="bill-media-th" href="${esc(o.href)}" data-frame aria-label="${esc(o.thumbLabel || "Watch")}">${o.thumb}<span class="bill-media-play" aria-hidden="true">${ui.icon("play")}</span></a>` : "") +
    `<div class="bill-media-b"><p class="bill-media-k"${tag(o.kSrc)}>${esc(o.kicker)}</p>${o.count || ""}</div>` +
    `<div class="bill-media-acts">${o.acts || ""}</div></section>`;
  ui.billNow = (m, o = {}) => {
    const b = m.bill, h = m.head;
    if (b.live) {
      const lv = b.live;
      const c = m.count && m.count.chamber === lv.chamber ? m.count : null;
      const w = L.watch(m);
      const hr = lv.hearing_id ? db(() => SG.db.hearing(lv.hearing_id), null) : null;
      return statusLine({ state: "live", word: floorWords(lv), time: sinceTime(lv), src: lv.src }) +
        media({ state: "live", href: w.href, thumb: can("watch") && allow(w.href) ? heroPhoto(lv.chamber) : "", thumbLabel: "Watch live",
          kicker: (hr && hr.title) || `${lv.chamber_name || CH_NAME[lv.chamber] || ""} floor`, kSrc: hr ? hr.src : lv.src,
          count: countLine(c, null),
          acts: can("watch") && allow(w.href) ? ui.button("Watch", { kind: "spruce", icon: "play", href: w.href, src: w.src, cls: "bill-watch" }) : "" });
    }
    if (h.kind === "result" && h.vote) {
      const v = db(() => SG.db.vote(h.vote.id), null) || h.vote;
      const c = m.count && m.count.chamber === v.chamber ? m.count : null;
      const fresh = !!o.fresh;
      const today = isToday(v.at);
      /* in the landing the line keeps the floor words until the head beat, then turns to the result */
      const lv = fresh && o.live && o.live.chamber === v.chamber ? o.live : null;
      const timeFinal = ui.time(v.at, { fmt: "clock", src: v.src });
      const w = L.watch(m);
      const go = fresh && lv && can("watch") ? (() => { const wl = L.watch({ ...m, bill: { ...b, live: lv } }); return !allow(wl.href) ? "" : `<span class="bill-go" data-leave>${ui.button("Watch", { kind: "spruce", icon: "play", href: wl.href, src: wl.src, cls: "bill-watch" })}</span>`; })() : "";
      return statusLine({ state: fresh ? "live" : "result", word: fresh ? (lv ? floorWords(lv) : `On the ${v.chamber_name} floor`) : h.text,
        time: fresh ? (lv ? sinceTime(lv) : timeFinal) : timeFinal, final: h.text, finalKick: fresh ? timeFinal : null,
        src: fresh ? (lv && lv.src) || v.src : h.src }) +
        media({ state: "result", href: today ? w.href : v.route, src: v.src,
          thumb: today && can("watch") && allow(w.href) ? L.heroPhoto(v, { before: fresh }) : "", thumbLabel: "Watch the vote",
          kicker: `${v.chamber_name} vote`, kSrc: v.src, count: countLine(c, v),
          acts: go + ui.button("Roll call", { kind: "secondary", icon: "list", href: v.route }) });
    }
    const lastVote = m.votes[m.votes.length - 1];
    /* rule 55: the Next line shows at every width ("Next · House convenes 9:30 AM"), in the phrasebook's words */
    const said = SG.say && SG.say.of ? db(() => SG.say.of("next", b.ref), null) : null;
    const nx = said && said.text ? { text: String(said.text).replace(/^Next:?\s*/i, ""), src: said.src } : m.thread.next;
    const next = nx && nx.text ? `<p class="bill-now-next"${tag(nx.src)}>${ui.icon("clock", "bill-now-ico")}<span class="bill-now-nk" data-ui>Next</span><span class="bill-now-nt">${esc(ui.nbTime(nx.text))}</span></p>` : "";
    return statusLine({ state: h.kind, word: h.text, time: h.kind === "step" && h.at ? ui.time(h.at, { fmt: "clock", src: h.src }) : "", src: h.src, after: next }) +
      (lastVote ? `<section class="bill-now" data-state="${esc(h.kind)}" data-k="now" aria-label="Last vote">` +
        `<a class="bill-now-last" href="${esc(lastVote.route)}"${tag(lastVote.src)}><span class="bill-now-lk">Last vote</span><span class="bill-now-lt">${esc(L.voteLine(lastVote))}</span>` +
        `<span class="bill-now-lw">${esc(SG.time.when(lastVote.at))}</span>${ui.icon("chev-r", "bill-chev")}</a></section>` : "");
  };

  /* where it stands: the stops and this week's day bars. In the column it is a section; with {rail: true} it is the
     desktop rail's first panel (the page's own object), and the column copy hides from 1280 */
  ui.billStage = (m, o = {}) => {
    const stops = L.stops(m);
    const days = L.days(m);
    const lit = days.filter((d) => d.lit && d.date <= ymd(SG.clock.now())).map((d) => d.label);
    const week = `<span class="bill-days"${tag(...days.map((d) => d.src))}><span class="bill-days-k">This week</span>${ui.bars(days, { labels: true, aria: `Steps recorded ${lit.join(", ") || "on no day"} this week` })}</span>`;
    const list = `<ol class="bill-stops">${stops.map((s) =>
      `<li class="bill-stop" data-state="${s.state}" data-stage="${esc(s.stage)}"${o.rail ? "" : ` data-k="stop:${esc(s.stage)}"`}${tag(s.src)}>` +
      `<i class="bill-stop-dot" aria-hidden="true"></i><span class="bill-stop-n">${esc(s.name)}${s.note ? `<span class="bill-stop-note">${esc(s.note)}</span>` : ""}</span>` +
      `${s.meta ? `<span class="bill-stop-m">${esc(s.meta)}</span>` : ""}</li>`).join("")}</ol>`;
    if (o.rail) return ui.panel({ cls: "bill-rail-own bill-rail-stage", title: "Where it stands", body: `<div class="bill-rail-week">${week}</div>${list}` });
    return `<section class="bill-sec bill-stage" aria-label="Where it stands by legislative stage">` +
      `<div class="bill-sec-h"><h2 class="sg-sec" id="bill-stage-h" data-ui>Where it stands</h2>${week}</div>${list}</section>`;
  };

  /* rule 56: the head prints the record's description; a generated sentence that only restates it is not printed again
     ("HB1001 and the identical SB1 reduce income tax rates ..." under "To reduce the income tax rates ...") */
  L.restates = (m, text) => {
    const words = (x) => String(x || "").toLowerCase().match(/[a-z]{4,}/g) || [];
    const d = new Set(words(m.bill.subtitle));
    if (!d.size) return false;
    const t = new Set(words(text));
    let hit = 0;
    d.forEach((w) => { if (t.has(w)) hit++; });
    return hit / d.size >= 0.6;
  };
  /* rule 58: a figure label of three words or more keeps its last two words together ("Top / individual rate"), so a
     narrow column never leaves "rate" alone on the second line */
  const figLabel = (t) => { const s = String(t || ""); return s.split(" ").length >= 3 ? s.replace(/ (\S+)$/, "\u00a0$1") : s; };
  ui.billSummary = (m) => {
    const s0 = L.summary(m);
    const s = s0 && !L.restates(m, s0.text) ? s0 : null;
    const figs = L.figures(m);
    if (!s && !figs.length) return "";
    return `<section class="bill-sec bill-sum" aria-labelledby="bill-sum-h">` +
      `<div class="bill-sec-h"><h2 class="sg-sec" id="bill-sum-h" data-ui>What it does</h2></div>` +
      (s ? `<div class="bill-sum-gen" data-mark-scope><p class="bill-sum-t" data-mark="generated"${genAttr(s.id, s.src)}>${esc(s.text)}</p>` +
        `<div class="bill-sum-foot">${ui.flag("generated")}${srcBtn([s.id, ...s.src])}</div></div>` : "") +
      (figs.length ? `<div class="bill-figs">${figs.map((f) =>
        `<div class="bill-fig"${tag(f.src)}><span class="bill-fig-n">${esc(f.n)}</span><span class="bill-fig-l">${esc(figLabel(f.label))}</span>${f.sub ? `<span class="bill-fig-s">${esc(f.sub)}</span>` : ""}</div>`).join("")}</div>` : "") +
      `</section>`;
  };

  /* a sponsor whose page is walled off is a plain row: no link, no chevron */
  const spLink = (p) => !!p.route && allow(p.route);
  const spOpen = (p, b) => (spLink(p) ? `<a class="bill-sp" href="${esc(p.route)}"${tag(b.ref, p.src)}>` : `<span class="bill-sp"${tag(b.ref, p.src)}>`);
  ui.billSponsors = (m, o = {}) => {
    const b = m.bill;
    /* one sponsor wording (rule 26): "Sponsor in the House · District 58", the chamber said once */
    const chw = (p) => (p.chamber === "S" || /^Senate\b/.test(p.district_label || "") ? "Senate" : "House");
    const lead = b.lead_sponsor ? [{ p: b.lead_sponsor, role: `Sponsor in the ${chw(b.lead_sponsor)}` }] : [];
    const prim = (b.other_primary_sponsors || []).map((p) => ({ p, role: `Sponsor in the ${chw(p)}` }));
    const rows = [...lead, ...prim].map(({ p, role }) =>
      `<li${o.rail ? "" : ` data-k="row:sp-${esc(p.slug)}"`}>${spOpen(p, b)}${ui.portrait(p, { size: "m", alt: "" })}` +
      `<span class="bill-sp-t"><span class="bill-sp-n">${esc(p.display_name || p.name)}</span><span class="bill-sp-r">${role}\u00a0· ${esc(String(p.district_label || "").replace(/^(House|Senate) /, "").replace(/ /g, "\u00a0"))}</span></span>${spLink(p) ? `${ui.icon("chev-r", "bill-chev")}</a>` : "</span>"}</li>`).join("");
    const all = b.sponsors || [];
    const first = b.chamber === "S" ? ["S", "H"] : ["H", "S"];
    const groups = first.map((ch) => ({ ch, list: L.rollOrder(all.filter((s) => s.chamber === ch)) })).filter((g) => g.list.length);
    /* SG-71: every sponsor as the People pages draw a member (SG.people.sponsorChips: portrait and name, linked to their
       page); the group head names the chamber, so each name drops "Rep." or "Sen." and stays whole in a phone column */
    const PN = SG.people && typeof SG.people.sponsorChips === "function" ? SG.people : null;
    const chips = (list) => (PN
      ? PN.sponsorChips({ lead: [], co: list.map((s) => { const pp = PN.find(s) || L.person(s.slug); return pp ? { ...pp, src: s.src, route: s.route || pp.route } : null; }).filter(Boolean) }, { bare: true, layout: "grid", cls: "bill-sp-chips" })
      : `<ul class="bill-sp-names">${list.map((s) => {
        const pp = L.person(s.slug);
        const nm = String((pp && pp.display_name) || s.name || "").replace(/^(?:Rep|Sen)\.\s+/, "");
        return `<li><a href="${esc(s.route || (pp && pp.route) || "#/today")}"${tag(s.src)}>${esc(nm)}</a></li>`;
      }).join("")}</ul>`);
    const grid = groups.map((g) =>
      `<div class="bill-sp-g"><h3 class="bill-sp-gh"${tag(b.ref)}>${g.ch === "S" ? "Senate" : "House"} · ${g.list.length}</h3>${chips(g.list)}</div>`).join("");
    /* the closed list shows the first co-sponsors' faces beside its count */
    const leadSlugs = new Set([...lead, ...prim].map(({ p }) => p.slug));
    const faces = PN ? `<span class="bill-sp-faces" aria-hidden="true">${all.filter((s) => !leadSlugs.has(s.slug)).slice(0, 4).map((s) => PN.find(s)).filter(Boolean).map((pp) => PN.face(pp)).join("")}</span>` : "";
    /* a sponsor the record names with no member behind it (a committee, "House Management") keeps the record's words */
    const named = !rows && !all.length && b.sponsor ? `<p class="bill-sp-txt"${tag(b.ref)}>${esc(b.sponsor)}</p>` : "";
    const body = (rows ? `<ul class="bill-sp-lead">${rows}</ul>` : named) +
      (all.length ? `<details class="bill-sp-all"${o.rail ? "" : ' data-k="row:sp-all"'}><summary class="bill-sp-sum"${tag(b.ref)}><span>All ${all.length} sponsors</span><span class="bill-sp-sum-r">${faces}${ui.icon("chev", "bill-chev-d")}</span></summary><div class="bill-sp-grid">${grid}</div></details>` : "");
    /* W104B: no sponsor on the record (a pre-filed, committee or test bill): no Sponsors heading over nothing */
    if (!body) return "";
    if (o.rail) return ui.panel({ cls: "bill-rail-own bill-rail-spons", title: "Sponsors", body });
    return `<section class="bill-sec bill-spons" aria-labelledby="bill-sp-h">` +
      `<div class="bill-sec-h"><h2 class="sg-sec" id="bill-sp-h" data-ui>Sponsors</h2></div>` + body + `</section>`;
  };

  /* the thread, oldest first, grouped by day; each row has its time and a sources tap */
  const threadRow = (m, it) => {
    if (it.type === "moment") {
      const mm = db(() => SG.db.moment(it.ref), null);
      if (mm && !/^confirmed/.test(mm.speaker_status || "")) return "";
      const q = it.quote || (mm && mm.excerpt);
      const full = mm && tidyQuote(q) && verbatim(mm, q) ? ui.quote(mm, { text: q, paper: true }) : "";
      const W = can("watch") && allow(it.route);
      const body = full && !W ? `<div class="bill-tl-q">${full}</div>`
        : mm && !W ? `<p class="bill-tl-t"${tag(it.src, mm.src)}>${esc(it.title)}</p>`
        : full
        ? `<a class="bill-tl-q" href="${esc(it.route)}" aria-label="Watch ${esc((mm.speaker || {}).display_name || "this moment")}">${full}<span class="bill-tl-watch" data-ui>${ui.icon("play", "bill-tl-ico")}Watch</span></a>`
        : mm
          ? `<p class="bill-tl-t"${tag(it.src, mm.src)}>${esc(it.title)}</p><a class="bill-tl-link" href="${esc(it.route)}" data-ui>${ui.icon("play", "bill-tl-ico")}Watch</a>`
          : `<p class="bill-tl-t"${tag(it.src)}>${esc(it.title)}</p><p class="bill-tl-wait" data-ui>Remarks under way</p>`;
      return `<li class="bill-tl-row" data-kind="moment" data-k="row:${esc(it.ref)}"><span class="bill-tl-time">${ui.time(it.at, { fmt: "clock", src: noGen(it.src) })}</span>` +
        `<i class="bill-tl-dot" aria-hidden="true"></i><div class="bill-tl-main">${body}</div>${srcBtn(it.src)}</li>`;
    }
    const step = it.step || null;
    const v = it.kind === "vote" ? m.votes.find((x) => (it.src || []).includes(x.id)) : null;
    return `<li class="bill-tl-row" data-kind="${esc(it.kind)}"${step ? ` data-step="${esc(step.stage)}"` : ""} data-k="row:${esc(it.ref)}">` +
      `<span class="bill-tl-time">${it.day ? "" : ui.time(it.at, { fmt: "clock", src: noGen(it.src) })}</span><i class="bill-tl-dot" aria-hidden="true"></i>` +
      `<div class="bill-tl-main"><p class="bill-tl-t"${tag(it.src)}>${esc(it.title)}</p>` +
      (v ? `<a class="bill-tl-link" href="${esc(v.route)}"${tag(v.src)}>Roll call ${esc(v.tally.yes)}-${esc(v.tally.no)}${ui.icon("chev-r", "bill-chev")}</a>` : "") +
      `</div>${srcBtn(it.src)}</li>`;
  };
  /* OWN-O24: two moments with the same title in the same minute read as one row ("9:12 AM Sen. Jim Dotson on SB1" twice);
     a later title-only row folds into the one before it, keeping both sources */
  const foldSame = (list) => {
    const out = [];
    for (const it of list) {
      const prev = out[out.length - 1];
      if (prev && it.type === "moment" && prev.type === "moment" && it.title && prev.title === it.title && SG.time.clock(prev.at) === SG.time.clock(it.at)) {
        const mm = db(() => SG.db.moment(it.ref), null);
        const q = it.quote || (mm && mm.excerpt);
        if (!(mm && tidyQuote(q) && verbatim(mm, q))) { out[out.length - 1] = { ...prev, src: uniq([...(prev.src || []), ...(it.src || [])]) }; continue; }
      }
      out.push(it);
    }
    return out;
  };
  ui.billThread = (m) => {
    const items = foldSame(((m.thread && m.thread.items) || []).filter((it) => past(it.at)));
    const days = [];
    items.forEach((it) => {
      const d = ymd(it.at);
      let g = days[days.length - 1];
      if (!g || g.d !== d) { g = { d, at: it.at, items: [] }; days.push(g); }
      g.items.push(it);
    });
    const b = m.bill;
    const tail = b.live
      ? `<li class="bill-tl-row" data-kind="live" data-k="row:live"><span class="bill-tl-time">${ui.time(b.live.since, { fmt: "clock", src: b.live.src })}</span><i class="bill-tl-dot" aria-hidden="true"></i>` +
        `<div class="bill-tl-main"><p class="bill-tl-t"${tag(b.live.src)}>${esc(b.live.text)}</p></div>${srcBtn(b.live.src)}</li>`
      : m.thread.next
        ? `<li class="bill-tl-row" data-kind="next" data-k="row:next"><span class="bill-tl-time"><span class="bill-tl-nk" data-ui>Next</span></span><i class="bill-tl-dot" aria-hidden="true"></i>` +
          `<div class="bill-tl-main"><p class="bill-tl-t"${tag(m.thread.next.src)}>${esc(m.thread.next.text)}</p></div>${srcBtn(m.thread.next.src)}</li>`
        : "";
    const today = ymd(SG.clock.now());
    if (tail && (!days.length || days[days.length - 1].d !== today)) days.push({ d: today, at: SG.clock.now(), items: [] });
    const html = days.map((g, i) => {
      const isLast = i === days.length - 1;
      const src = uniq(g.items.flatMap((x) => x.src || []).slice(0, 4));
      return `<div class="bill-tl-day"${g.d === today ? " data-today" : ""}><h3 class="bill-tl-d"${src.length ? srcAttr(src) : srcAttr("derived:clock-calibration")}>${esc(yearOf(g.at) === yearOf(SG.clock.now()) ? SG.time.date(g.at) : stopDate(g.at))}</h3>` +
        `<ol class="bill-tl-list">${g.items.map((it) => threadRow(m, it)).join("")}${isLast ? tail : ""}</ol></div>`;
    }).join("");
    return `<section class="bill-sec bill-tl" aria-labelledby="bill-tl-h">` +
      `<div class="bill-sec-h"><h2 class="sg-sec" id="bill-tl-h" data-ui>History</h2></div>` +
      (html || ui.empty({ icon: "list", title: "Nothing in the record yet" })) + `</section>`;
  };

  const POS_ORDER = [["yes", "Yes"], ["no", "No"], ["present", "Present"], ["not_voting", "Not voting"], ["excused", "Excused"]];
  ui.billRollCall = (v, o = {}) => {
    if (!v) return "";
    const t = v.tally || {};
    const members = v.members || [];
    const groups = POS_ORDER.map(([k, w]) => ({ k, w, list: L.rollOrder(members.filter((x) => (x.pos || "unknown") === k)) }));
    /* the arc's centre already says yes and no: the row adds only the other positions the record has (say it once) */
    const arcSaysIt = !!ui.rollCall && members.length > 0;
    const tally = POS_ORDER.map(([k, w]) => {
      const n = t[k] != null ? t[k] : members.length ? groups.find((g) => g.k === k).list.length : null;
      if (arcSaysIt && (k === "yes" || k === "no" || !n)) return "";
      return `<span class="bill-rc-n" data-pos="${k}"><b>${n != null ? esc(n) : ui.unknown("Unknown")}</b><span>${w}</span></span>`;
    }).join("");
    return `<details class="bill-rc" id="rc-${esc(v.vote_id)}" data-vote="${esc(v.vote_id)}" data-k="row:rc-${esc(v.vote_id)}"${o.open ? " open" : ""}${srcAttr(v.src)}>` +
      `<summary class="bill-rc-s"><span class="bill-rc-h"><span class="bill-rc-t">${esc(L.voteLine(v))}</span>${ui.time(v.at, { fmt: "day", src: v.src })}</span>` +
      `<span class="bill-rc-lamps">${ui.billLamps(v, { needed: o.needed || null, cls: "bill-rc-arc" })}</span>` +
      `${tally ? `<span class="bill-rc-tally">${tally}</span>` : ""}<span class="bill-rc-more"><span>Names</span>${ui.icon("chev", "bill-chev-d")}</span></summary>` +
      `<div class="bill-rc-b">${v.motion ? `<p class="bill-rc-motion">${esc(v.motion)}</p>` : ""}` +
      groups.filter((g) => g.list.length).map((g) =>
        `<div class="bill-rc-g" data-pos="${g.k}"><h4 class="bill-rc-gh">${g.w} · ${g.list.length}</h4><ul class="bill-rc-names">` +
        g.list.map((p) => `<li><a href="${esc(p.route || "#/today")}">${esc(p.display_name || p.name)}</a></li>`).join("") + `</ul></div>`).join("") +
      `<div class="bill-rc-foot">${srcBtn(v.src)}</div></div></details>`;
  };
  ui.billRollCalls = (m, o = {}) => {
    const open = [].concat(o.open || []).filter(Boolean);
    const vs = m.votes.slice().reverse().map((v) => db(() => SG.db.vote(v.id), null)).filter(Boolean);
    let note = "";
    open.forEach((id) => {
      if (vs.some((v) => v.vote_id === id)) return;
      const known = db(() => SG.db.vote(id, { pastOnly: false }), null);
      note = known && known.bill === m.bill.label
        ? `<p class="bill-rc-note" data-vote-notyet data-ui>${ui.icon("clock", "bill-rc-ico")}<span>That roll call is not in the record yet.</span></p>`
        : `<p class="bill-rc-note" data-vote-notyet${tag(m.bill.ref)}>${ui.icon("list", "bill-rc-ico")}<span>No roll call with that link on ${esc(m.bill.label)}.</span></p>`;
    });
    return `<section class="bill-sec bill-rcs" aria-labelledby="bill-rc-h">` +
      `<div class="bill-sec-h"><h2 class="sg-sec" id="bill-rc-h" data-ui>Roll calls</h2></div>` + note +
      (vs.length ? vs.map((v) => ui.billRollCall(v, { open: open.includes(v.vote_id), needed: (L.needed(m.bill, v.chamber) || {}).n })).join("")
        : ui.empty({ icon: "list", title: "No roll calls yet" })) + `</section>`;
  };

  /* the team's count: open (expected against needed), closed (expected against voted) or not started */
  const countTitle = (c) => `${c.chamber_name} count`;
  ui.billCount = (m, o = {}) => {
    const c = m.count;
    if (!c || !can("whip")) return "";
    const rail = o.where === "rail";
    /* "votes": beside the roll calls (Hearings and votes), a flat section with the count's one action in its head */
    const votes = o.where === "votes";
    const r = c.result;
    if (r && r.vote) {
      /* the hero band already draws this roll call with the expectation and the seats that moved: say it once */
      const hv = m.head && m.head.kind === "result" && m.head.vote;
      const vid = (x) => String((x && (x.id || x.vote_id || x.ref)) || "").replace(/^vote:/, "");
      if (hv && vid(hv) === vid(r.vote)) return "";
      const v = r.vote, t = c.totals;
      const mv = L.movedGroups(r.moved);
      const movedHTML = mv.n ? `<p class="bill-cc-moved"${tag(...mv.groups.map((g) => g.src))}><span class="bill-cc-mk">${esc(L.movedWord(mv.n))}</span>` +
        mv.groups.map((g) => `<span class="bill-cc-mg">` + g.list.map((x) => { const p = L.person(x.slug); return `<a href="${esc((p && p.route) || `#/legislator/${x.slug}`)}">${esc(String((p && p.display_name) || x.name || "").replace(/^(Sen\.|Rep\.)\s+/, ""))}</a>`; }).join(", ") +
          `<span class="bill-cc-why">${esc(g.why)}</span></span>`).join("") + `</p>` : "";
      const body = `<div class="bill-cc"${tag(c.src, r.src)}><div class="bill-cc-col"><span class="bill-cc-n">${esc(t.yes)}-${esc(t.no)}</span><span class="bill-cc-l">Expected</span></div>` +
        `<div class="bill-cc-col" data-final><span class="bill-cc-n">${esc(v.tally.yes)}-${esc(v.tally.no)}</span><span class="bill-cc-l">Voted</span></div></div>` +
        movedHTML + (c.basis && c.basis.label ? `<p class="bill-cc-basis"${tag(c.basis.src)}>${esc(c.basis.label)}</p>` : "");
      if (votes) return `<section class="bill-sec bill-count bill-count-closed" aria-labelledby="bill-cnt-h"><div class="bill-sec-h"><h2 class="sg-sec" id="bill-cnt-h"${tag(c.bill_ref, c.src)}>${esc(countTitle(c))}</h2>` +
        `<a class="bill-link" href="${esc(c.route)}" data-ui>View count${ui.icon("chev-r", "bill-chev")}</a></div>${body}</section>`;
      return ui.panel({ cls: "bill-count bill-count-closed", title: { text: countTitle(c), src: [c.bill_ref, c.src] }, link: { label: "View count", href: c.route }, body });
    }
    if (!m.started) {
      /* rule 40: the basis is data's label when it has one; with none, the method lives in Sources (the title carries its src) */
      const basis = c.basis && c.basis.label ? c.basis.label.replace(/^From /, "Starts from ") : "";
      if (votes) return `<section class="bill-sec bill-count bill-count-start" aria-labelledby="bill-cnt-h"><div class="bill-sec-h"><h2 class="sg-sec" id="bill-cnt-h"${tag(c.bill_ref, c.basis && c.basis.src)}>${esc(countTitle(c))}</h2>` +
        ui.button("Start a count", { kind: "secondary", size: "s", icon: "count", cls: "bill-start-btn", attrs: `data-bill-act="start-count" data-ref="${esc(c.ref)}"` }) + `</div>` +
        (basis ? `<p class="bill-start-t"${tag(c.basis && c.basis.src)}>${esc(basis)}</p>` : "") + `</section>`;
      return ui.panel({
        cls: "bill-count bill-count-start", title: { text: countTitle(c), src: [c.bill_ref, c.basis && c.basis.src].filter(Boolean) },
        body: (basis ? `<p class="bill-start-t"${tag(c.basis && c.basis.src)}>${esc(basis)}</p>` : "") +
          ui.button("Start a count", { kind: "primary", icon: "count", cls: "bill-start-btn", attrs: `data-bill-act="start-count" data-ref="${esc(c.ref)}"` }),
      });
    }
    /* the hero band already draws this chamber's seats and expectation while the bill is on its floor: say it once */
    if (m.bill.live && m.bill.live.chamber === c.chamber && c.totals) return "";
    if (rail) return ui.railCount(c, { title: countTitle(c) });
    return `<section class="bill-sec bill-count bill-count-open" aria-labelledby="bill-cnt-h"><div class="bill-sec-h"><h2 class="sg-sec" id="bill-cnt-h" data-ui>${esc(countTitle(c))}</h2>` +
      `<a class="bill-link" href="${esc(c.route)}" data-ui>View count${ui.icon("chev-r", "bill-chev")}</a></div>${ui.countStrip(c, { paper: true })}</section>`;
  };

  ui.billFollow = (ref, level, o = {}) => {
    const lvl = level || "Off";
    const name = o.name || db(() => SG.db.title(ref), null) || "this bill";
    return `<div class="bill-follow" data-follow="${esc(ref)}"${o.title === false ? ' data-in="sheet"' : ""}>${o.title === false ? "" : `<p class="bill-follow-t"${tag(ref)}>Follow ${esc(name)}</p>`}` +
      ui.seg(["All", "Major", "Off"], lvl, { name: "follow", aria: "Follow level", wide: true }) +
      `<p class="bill-follow-hint" data-ui>${esc(L.followHint(lvl))}</p></div>`;
  };

  /* ---------- the bill's text, in the app (Tal, 2026-11-06) ----------
     window.__BILLTEXT__ (scripts/build_billtext.py) holds each version's text from the local PDFs: the front matter as a
     caption, the PDF's own printed line numbers per page, the underline (added to present law) and strike (deleted) marks
     read from the PDF, and the version diff. Every version cites its doc source id; the diff cites its own record. */
  const BT = () => window.__BILLTEXT__ || {};
  const VNAME = { Draft: "As filed", Chaptered: "Act" };
  const VKEY = { Draft: "filed", Chaptered: "act" };
  const dayOf = (d) => (d ? SG.time.date(`${d}T12:00:00-05:00`) : "");
  /* every version in filing order: As filed, each amendment, the Act. A version filed after the clock is listed,
     not hidden, with the time it posts */
  L.versions = (m) => {
    const b = m.bill, t = BT()[b.label] || { versions: {} };
    /* SG.db.bill drops a version until the replay passes it; the reader lists it with its time, so it reads the record's
       full list (the same state.json versions) and gates the text itself by available_from */
    const raw = db(() => (window.__DATA__.state.bills[b.label] || {}).versions, null) || b.versions || [];
    const rec = [...raw].sort((x, y) => String(x.filed_date || "").localeCompare(String(y.filed_date || "")) || Number(x.doc_id) - Number(y.doc_id));
    const amend = (b.amendments || []).map((a, i) => ({ ...a, label: a.label || `Amendment ${i + 1}`, kind: "amendment" }));
    const list = [...rec.filter((v) => v.label !== "Chaptered"), ...amend, ...rec.filter((v) => v.label === "Chaptered")];
    return list.map((v) => {
      const from = v.available_from || null;
      return {
        key: VKEY[v.label] || String(v.doc_id || v.label), doc_id: v.doc_id, name: VNAME[v.label] || v.label, kind: v.kind || (v.label === "Chaptered" ? "act" : "bill"),
        filed: v.filed_date || null, from, available: !from || past(from), src: ids(v.src), text: v.doc_id != null ? t.versions && t.versions[String(v.doc_id)] : null,
        pdf: v.pdf_url || null,
      };
    });
  };
  /* get_bill's amendments list and count: HB1001 and SB1 have none (amendment_count 0), and the reader says so */
  L.amendments = (m) => ({ n: (m.bill.amendments || []).length || +m.bill.amendment_count || 0, src: ids(m.bill.ref) });
  L.diffFor = (m, v) => {
    const d = ((BT()[m.bill.label] || {}).diffs || []).find((x) => v && x.to === v.doc_id);
    return d && P()[d.src] ? d : null;
  };
  L.readerKey = (m) => L.versions(m).map((v) => `${v.key}:${v.available ? 1 : 0}`).join(",");
  L.pickVersion = (m, key) => {
    const vs = L.versions(m);
    const k = String(key || "");
    return vs.find((v) => v.key === k || String(v.doc_id) === k) || [...vs].reverse().find((v) => v.available) || vs[0] || null;
  };

  const EXPAND = '<svg class="sg-i" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  const SHRINK = '<svg class="sg-i" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
  const segHTML = (segs, k) => (segs || []).map((s, i) => {
    let t = esc(s[0]);
    if (k === "sec" && i === 0) t = t.replace(/^(SECTION\s+\d+[A-Z]?\.)/, '<b class="bill-ln-sec">$1</b>');
    return s[1] === "ins" ? `<ins>${t}</ins>` : s[1] === "del" ? `<del>${t}</del>` : t;
  }).join("");
  const lineHTML = (ln, chg, markable = false) => {
    const cls = `bill-ln${ln.k ? ` bill-ln--${ln.k}` : ""}${!ln.t && !ln.c ? " bill-ln--blank" : ""}`;
    const num = markable && ln.n != null && (ln.t || ln.c)
      ? `<button type="button" class="bill-ln-n" aria-label="Mark page ${esc(ln.p)}, line ${esc(ln.n)}" aria-pressed="false" aria-keyshortcuts="ArrowUp ArrowDown" tabindex="-1">${esc(ln.n)}</button>`
      : `<span class="bill-ln-n" aria-hidden="true">${ln.n != null ? esc(ln.n) : ""}</span>`;
    let body = "";
    if (ln.c) {
      const wrap = (x) => (ln.m === "ins" ? `<ins>${x}</ins>` : ln.m === "del" ? `<del>${x}</del>` : x);
      body = `<span class="bill-ln-t bill-ln-row" data-verbatim>${ln.c.map(([c, x]) => `<span class="bill-cell" style="grid-column:${+c}">${wrap(esc(x))}</span>`).join("")}</span>`;
    } else if (ln.t) body = `<span class="bill-ln-t" data-verbatim>${segHTML(ln.t, ln.k)}</span>`;
    return `<div class="${cls}"${ln.i ? ` style="--in:${+ln.i}"` : ""}${ln.n != null ? ` data-ln="${esc(ln.p)}-${esc(ln.n)}"` : ""}${chg ? " data-chg" : ""}>${num}${body}</div>`;
  };
  const sponsorsHTML = (list) => (list || []).map((s) => {
    const names = s.replace(/^(Representatives?|Senators?)\s+/, "");
    const who = (/^(Representatives?|Senators?)/.exec(s) || [""])[0];
    const n = names.split(/,\s*/).filter(Boolean);
    if (n.length <= 4) return `<p class="bill-rd-by">By ${esc(s)}</p>`;
    return `<details class="bill-rd-by"><summary>By ${esc(who)} ${esc(n.slice(0, 3).join(", "))} and ${n.length - 3} more</summary><p>${esc(s)}</p></details>`;
  }).join("");
  /* ---------- the section index: Section 1 to N, each with its first words ----------
     Read from the version's own lines (k "sec" opens a section). The words skip the boilerplate many appropriation
     sections open with, and an all-caps heading reads in title case. Display only: the text keeps its own words. */
  const SEC_SKIP = [/^SPECIAL LANGUAGE\.\s*NOT TO BE INCORPORATED INTO THE ARKANSAS CODE NOR PUBLISHED SEPARATELY AS SPECIAL, LOCAL AND TEMPORARY LAW\.\s*/i,
    /^SPECIAL LANGUAGE\s*-\s*CODE AMENDMENT\.\s*/i, /^DO NOT CODIFY\.\s*/i];
  const SMALLW = new Set(["of", "the", "and", "for", "at", "in", "on", "to", "a", "an", "or", "by", "with", "from", "as"]);
  /* an acronym stays as printed: a short all-caps word the bill also uses in its ordinary sentences (AETN, ESA, EAST),
     or a two or three letter one that is not a common word */
  const WORDS3 = new Set("aid and the for of to in on by as at an a or pay law tax act new all per its not may any use fee day due net gas oil air job out off six ten two one".split(" "));
  const acronymsOf = (lines) => {
    const out = new Set();
    lines.forEach((ln) => {
      const x = liveText(ln);
      if (!/[a-z]/.test(x)) return;
      const re = /\b([A-Z]{2,6})\b/g;
      let m;
      while ((m = re.exec(x))) {
        /* the words on either side are ordinary words (or nothing), so this is not a line of a caps heading */
        const prev = (/([A-Za-z]+)[^A-Za-z]*$/.exec(x.slice(Math.max(0, m.index - 24), m.index)) || [])[1] || "";
        const next = (/^[^A-Za-z]*([A-Za-z]+)/.exec(x.slice(m.index + m[1].length, m.index + m[1].length + 24)) || [])[1] || "";
        const capsW = (w) => w.length > 1 && w === w.toUpperCase();
        if (!capsW(prev) && !capsW(next) && (/[a-z]/.test(prev) || /[a-z]/.test(next))) out.add(m[1]);
      }
    });
    return out;
  };
  const titleWord = (w, i, acr) => {
    if (w.includes(".") || /\d/.test(w)) return w;
    const bare = w.replace(/[^A-Za-z]/g, ""), lw = w.toLowerCase();
    if (acr.has(bare) || (/^[A-Z]{2,3}$/.test(bare) && !WORDS3.has(bare.toLowerCase()))) return w;
    if (i && SMALLW.has(lw)) return lw;
    return lw.replace(/(^|[-(/])([a-z])/g, (m, a, c) => a + c.toUpperCase());
  };
  const titleCase = (t, acr) => t.split(" ").map((w, i) => titleWord(w, i, acr)).join(" ");
  const liveText = (ln) => (ln.t || []).filter((x) => x[1] !== "del").map((x) => x[0]).join("") || (ln.c || []).map((x) => x[1]).join(" ");
  const secCache = new WeakMap();
  L.sections = (v) => {
    const t = v && v.available && v.text;
    if (!t || !Array.isArray(t.lines)) return [];
    if (secCache.has(t)) return secCache.get(t);
    const lines = t.lines, out = [];
    let acr = null;
    lines.forEach((ln, i) => {
      if (ln.k !== "sec" || ln.n == null) return;
      const head = liveText(ln);
      const m = /^\s*SECTION\s+(\d+[A-Z]?)\.\s*/i.exec(head);
      if (!m) return;
      let txt = head.slice(m[0].length);
      for (let j = i + 1; j < lines.length && j < i + 6 && txt.length < 360; j++) {
        if (lines[j].k === "sec") break;
        const nx = liveText(lines[j]).trim();
        if (!nx) continue;
        txt = /\d-$/.test(txt) ? txt + nx : `${txt} ${nx}`;
      }
      txt = txt.replace(/\s+/g, " ").trim();
      for (let k = 0; k < 3; k++) SEC_SKIP.forEach((re) => { txt = txt.replace(re, ""); });
      /* an all-caps heading runs to the period before the first ordinary sentence ("R.I.S.E. ARKANSAS. The ...") */
      const caps = /^([^a-z]{3,240}?)\.(?=\s+[A-Z][a-z]|\s+\(|\s*$)/.exec(txt);
      if (caps && !acr) acr = acronymsOf(lines);
      const head2 = caps && /[A-Z]{3}/.test(caps[1]) ? titleCase(caps[1].trim(), acr) : null;
      const w = (head2 || txt).split(" ");
      const label = w.slice(0, 12).join(" ") + (w.length > 12 ? "\u2026" : "");
      out.push({ at: `${ln.p}-${ln.n}`, n: m[1], label });
    });
    secCache.set(t, out);
    return out;
  };
  const tocList = (secs, src, cls) => `<ol class="bill-rd-toc-l${cls ? ` ${cls}` : ""}"${tag(src)}>${secs.map((x) => `<li><button class="bill-rd-toc-i" type="button" data-rd-toc="${esc(x.at)}">` +
    `<span class="bill-rd-toc-n" aria-label="Section ${esc(x.n)}">${esc(x.n)}</span><span class="bill-rd-toc-t" data-verbatim>${esc(x.label)}</span></button></li>`).join("")}</ol>`;
  /* a run of text lines in the reader's own form (the bill page's opening lines use it) */
  ui.billLines = (lines) => (lines || []).map((ln) => lineHTML(ln, false)).join("");
  ui.billReaderBody = (m, v, o = {}) => {
    if (!v) return ui.empty({ icon: "doc", title: "No text in the record" });
    const vsrc = v.src.length ? v.src : [m.bill.ref];
    if (!v.available) {
      return `<div class="bill-rd-wait"${tag(vsrc, m.bill.ref)}>${ui.icon("clock", "bill-rd-wait-i")}<p class="bill-rd-wait-t">${esc(v.name)} not posted yet</p>` +
        `<p class="bill-rd-wait-b">The ${esc(v.name === "Act" ? "Act's" : `${v.name}'s`)} text posts at ${esc(ui.nbTime(SG.time.clock(v.from)))}. It opens here then.</p></div>`;
    }
    const t = v.text;
    if (!t) return `<div class="bill-rd-wait"${tag(vsrc)}>${ui.icon("doc", "bill-rd-wait-i")}<p class="bill-rd-wait-t">${esc(v.name)} text not in this build</p></div>`;
    const f = t.front || {};
    const d = o.diff ? L.diffFor(m, v) : null;
    const at = new Set(d ? d.changes.map((c) => (Array.isArray(c.at) ? `${c.at[0]}-${c.at[1]}` : c.at)).filter(Boolean) : []);
    const vs = L.versions(m);
    const prev = d ? vs.find((x) => x.doc_id === d.from) : null;
    const diffBox = o.diff
      ? (d ? `<div class="bill-rd-diff"${tag(d.src)}><p class="bill-rd-diff-h">Compared with ${esc(prev ? prev.name : "the earlier version")}: ${esc(d.changes.length)} ${d.changes.length === 1 ? "change" : "changes"}</p>` +
          `<ul class="bill-rd-diff-l">${d.changes.map((c) => `<li><span class="bill-rd-diff-k" data-op="${esc(c.op)}">${c.op === "delete" ? "Removed" : c.op === "insert" ? "Added" : "Changed"}</span> ` +
            `<span class="bill-rd-diff-t">${esc((c.new.length ? c.new : c.old).join(" "))}</span>${Array.isArray(c.at) ? ` <button class="bill-rd-jump" type="button" data-rd-jump="${esc(c.at[0])}-${esc(c.at[1])}">Page ${esc(c.at[0])}, line ${esc(c.at[1])}</button>` : ""}</li>`).join("")}</ul>` +
          (d.summary && d.summary.unchanged != null ? `<p class="bill-rd-diff-m">${esc(d.summary.unchanged)} ${d.summary.unchanged === 1 ? "line" : "lines"} unchanged</p>` : "") + `</div>`
        : `<div class="bill-rd-diff"${tag(vsrc)}><p class="bill-rd-diff-h">${esc(v.name)} is the first version</p></div>`)
      : "";
    const meta = [f.kind, f.assembly, f.session].filter(Boolean).join(" · ");
    const facts = [v.filed ? `${v.kind === "act" ? "Posted" : "Filed"} ${dayOf(v.filed)}` : "", f.approved ? `Approved ${f.approved}` : "", t.pages ? `${t.pages} ${t.pages === 1 ? "page" : "pages"}` : ""].filter(Boolean).join(" · ");
    let lastP = null;
    const lines = (t.lines || []).map((ln) => {
      const pg = lastP != null && ln.p !== lastP ? `<div class="bill-ln-pg"><span>Page ${esc(ln.p)}</span></div>` : "";
      lastP = ln.p;
      return pg + lineHTML(ln, at.has(`${ln.p}-${ln.n}`), o.markable);
    }).join("");
    return `<div class="bill-rd-doc"${tag(vsrc)}>` +
      `<header class="bill-rd-cap">` +
      (f.act ? `<p class="bill-rd-act"${at.has("act") ? " data-chg" : ""}>${esc(f.act.text)}</p>` : "") +
      (meta ? `<p class="bill-rd-meta"${f.src ? tag(f.src) : ""}>${esc(meta)}</p>` : "") +
      (f.title ? `<h3 class="bill-rd-title"${f.src ? tag(f.src) : ""}>${esc(f.title)}</h3>` : "") +
      (f.subtitle ? `<p class="bill-rd-sub"><span class="bill-rd-subk">Subtitle</span> ${esc(f.subtitle)}</p>` : "") +
      (f.src && f.sponsors && f.sponsors.length ? `<div${tag(f.src)}>${sponsorsHTML(f.sponsors)}</div>` : sponsorsHTML(f.sponsors)) +
      (facts ? `<p class="bill-rd-facts">${esc(facts)}</p>` : "") + `</header>` +
      diffBox + `<div class="bill-rd-lines">${lines}</div></div>`;
  };
  /* ---------- the text on a document canvas (components/doc-canvas.js) ----------
     L.docText(m, v): one canvas line per line of the version: the caption first (keys "f-0" on, no number), then each
     printed line keyed "page-line" with its printed number in the gutter. plain is the line's text, the words marks and
     selections count; html is the same characters with the PDF's underline and strike, the section number and table
     cells (a row's cells are joined by tabs, so plain and html stay the same text). */
  const docCache = new WeakMap();
  const oneLine = (s) => String(s == null ? "" : s).replace(/[\r\n]+/g, " ");
  L.docText = (m, v) => {
    const t = v && v.available && v.text;
    if (!t || !Array.isArray(t.lines)) return null;
    if (docCache.has(t)) return docCache.get(t);
    const f = t.front || {}, out = [];
    const cap = (cls, plain, html, src) => out.push({ key: `f-${out.length}`, n: "", plain: oneLine(plain), html: html || esc(oneLine(plain)), cls: `bill-cap ${cls}`, ...(src ? { src } : {}) });
    if (f.act && f.act.text) cap("bill-cap-act", f.act.text);
    const meta = [f.kind, f.assembly, f.session].filter(Boolean).join(" · ");
    if (meta) cap("bill-cap-meta", meta, null, f.src);
    if (f.title) cap("bill-cap-title", f.title, null, f.src);
    if (f.subtitle) cap("bill-cap-sub", `Subtitle ${f.subtitle}`, `<span class="bill-cap-k">Subtitle</span> ${esc(oneLine(f.subtitle))}`);
    (f.sponsors || []).forEach((s) => cap("bill-cap-by", `By ${s}`, null, f.src));
    const facts = [v.filed ? `${v.kind === "act" ? "Posted" : "Filed"} ${dayOf(v.filed)}` : "", f.approved ? `Approved ${f.approved}` : "", t.pages ? `${t.pages} ${t.pages === 1 ? "page" : "pages"}` : ""].filter(Boolean).join(" · ");
    if (facts) cap("bill-cap-facts", facts);
    if (out.length) out[out.length - 1].cls += " bill-cap-end";
    let lastP = null;
    t.lines.forEach((ln, i) => {
      let plain = "", html = "";
      if (ln.c) {
        const wrap = (x) => (ln.m === "ins" ? `<ins>${x}</ins>` : ln.m === "del" ? `<del>${x}</del>` : x);
        plain = ln.c.map(([, x]) => oneLine(x)).join("\t");
        html = ln.c.map(([c, x], j) => `<span class="bill-cell" style="grid-column:${+c || j + 1}">${wrap(esc(oneLine(x)))}${j < ln.c.length - 1 ? "\t" : ""}</span>`).join("");
      } else if (ln.t) {
        plain = ln.t.map((s) => oneLine(s[0])).join("");
        html = segHTML(ln.t.map((s) => [oneLine(s[0]), s[1]]), ln.k);
      }
      const x = {
        key: ln.n != null ? `${ln.p}-${ln.n}` : `x${i}`, n: ln.n != null ? String(ln.n) : "", plain, html,
        cls: `bill-ln-d${ln.k ? ` bill-ln--${ln.k}` : ""}${ln.c ? " bill-ln-row" : ""}${plain ? "" : " bill-ln--blank"}`,
        ind: ln.i ? +ln.i : 0,
      };
      if (lastP != null && ln.p !== lastP) x.pg = String(ln.p);
      lastP = ln.p;
      out.push(x);
    });
    const D = { lines: out, text: out.map((x) => x.plain).join("\n"), keys: out.map((x) => ({ key: x.key, n: x.n })), plain: out.map((x) => x.plain) };
    docCache.set(t, D);
    return D;
  };
  /* each line's own markup over the canvas's plain lines. o.legacy (the reader) also names the lines the way the old
     reader did (.bill-rd-lines, .bill-ln-t), so the selectors other suites use keep finding the text */
  L.dressText = (cv, D, o = {}) => {
    const ls = [...cv.lines.children];
    if (!D || ls.length !== D.lines.length) return;
    ls.forEach((el, i) => {
      const x = D.lines[i];
      if (x.html && x.html !== esc(x.plain)) el.innerHTML = x.html;
      el.className = `doc-ln ${x.cls}${o.legacy && x.plain && !x.cls.startsWith("bill-cap") ? " bill-ln-t" : ""}`;
      if (x.ind) el.style.setProperty("--in", String(x.ind));
      if (x.pg) el.setAttribute("data-pg", `Page ${x.pg}`);
      if (x.src) el.setAttribute("data-src", x.src);
    });
    cv.lines.classList.toggle("bill-rd-lines", !!o.legacy);
  };
  /* the canvas text cites the filed document it was printed from (the bill when the version names none); in Show changes
     it cites both versions */
  L.textSrc = (cv, m, ...vs) => {
    const l = noGen(...vs.filter(Boolean).map((v) => (v.src && v.src.length ? v.src : [m.bill.ref])));
    if (l.length) cv.lines.setAttribute("data-src", l.join(" "));
    else cv.lines.removeAttribute("data-src");
  };
  /* inside a panel only .sg-clip may keep a line from wrapping (doc-panel.js): every nowrap piece gets it */
  const clipNowrap = (root) => root.querySelectorAll("button, a, select, label, span, p, summary").forEach((el) => {
    if (!el.closest(".sg-clip") && getComputedStyle(el).whiteSpace === "nowrap") el.classList.add("sg-clip");
  });
  /* the version before v that has text, for Show changes */
  L.prevVersion = (m, v) => {
    const vs = L.versions(m), i = vs.findIndex((x) => v && x.key === v.key);
    for (let j = i - 1; j >= 0; j--) if (vs[j].available && vs[j].text) return vs[j];
    return null;
  };
  /* Show changes: the lines of the earlier version against this one (longest common run of whole lines), then the words
     inside each changed run (SG.doc._runs), as the canvas's ins and del runs */
  L.changeRuns = (A, B) => {
    const n = A.length, k = B.length;
    const W = (SG.doc && SG.doc._runs) || null;
    if (n * k > 4e6 || n > 65000 || k > 65000) return W ? W(A.join("\n"), B.join("\n")) : null;
    const S = k + 1, T = new Uint16Array((n + 1) * S);
    for (let i = n - 1; i >= 0; i--) for (let j = k - 1; j >= 0; j--) T[i * S + j] = A[i] === B[j] ? T[(i + 1) * S + j + 1] + 1 : Math.max(T[(i + 1) * S + j], T[i * S + j + 1]);
    const units = [];
    let i = 0, j = 0, dels = [], inss = [];
    const flush = () => {
      if (!dels.length && !inss.length) return;
      if (dels.length && inss.length && W) units.push(W(dels.join("\n"), inss.join("\n")));
      else {
        dels.forEach((x) => units.push([{ tag: "del", text: x }]));
        inss.forEach((x) => units.push([{ tag: "ins", text: x }]));
      }
      dels = []; inss = [];
    };
    while (i < n || j < k) {
      if (i < n && j < k && A[i] === B[j]) { flush(); units.push([{ tag: "", text: B[j] }]); i++; j++; }
      else if (j >= k || (i < n && T[(i + 1) * S + j] >= T[i * S + j + 1])) dels.push(A[i++]);
      else inss.push(B[j++]);
    }
    flush();
    const runs = [];
    units.forEach((u, x) => { if (x) runs.push({ tag: "", text: "\n" }); u.forEach((r) => runs.push(r)); });
    return runs;
  };
  const verLabel = (v) => (v.available ? v.name : `${v.name} (posts ${SG.time.clock(v.from)})`);
  const waitHTML = (m, v) => {
    if (!v) return `<div class="bill-rd-wait" data-ui>${ui.icon("doc", "bill-rd-wait-i")}<p class="bill-rd-wait-t">No text in the record</p></div>`;
    const vsrc = v.src.length ? v.src : [m.bill.ref];
    if (!v.available) {
      return `<div class="bill-rd-wait"${tag(vsrc, m.bill.ref)}>${ui.icon("clock", "bill-rd-wait-i")}<p class="bill-rd-wait-t">${esc(v.name)} not posted yet</p>` +
        `<p class="bill-rd-wait-b">Posts at ${esc(ui.nbTime(SG.time.clock(v.from)))}</p></div>`;
    }
    /* a bill from another session lists only versions with text, read when first shown: it is loading, or it failed */
    if (m.cat) {
      const BB = SG.lane && SG.lane.bills;
      const failed = BB && BB.textFailed ? BB.textFailed(m.cat, v.doc_id) : false;
      return `<div class="bill-rd-wait"${tag(vsrc)}>${ui.icon("doc", "bill-rd-wait-i")}<p class="bill-rd-wait-t">${failed ? "Text unavailable" : "Loading text"}</p></div>`;
    }
    return `<div class="bill-rd-wait"${tag(vsrc)}>${ui.icon("doc", "bill-rd-wait-i")}<p class="bill-rd-wait-t">${esc(v.name)} text not in this build</p></div>`;
  };
  /* L.inlineText(host, {m, ver, key, onThread}): the text in read mode inside the page (the Text tab): a canvas with the
     version's lines and the marks painted on it. Returns {set(ver), canvas, destroy} */
  L.inlineText = (host, o) => {
    const cv = SG.doc.canvas(host, { label: o.label || "Bill text" });
    const MK = SG.lane && SG.lane.marks;
    const st = { ver: o.ver, D: undefined };
    const mk = MK && o.key ? MK.attach(cv, o.key, { ver: o.ver || "latest", readOnly: true, onThread: o.onThread }) : null;
    const wait = document.createElement("div");
    wait.className = "bill-tx-wait";
    host.appendChild(wait);
    const set = (ver) => {
      const m = o.m(), v = L.pickVersion(m, ver);
      st.ver = v ? v.key : null;
      const D = v ? L.docText(m, v) : null;
      cv.el.hidden = !D;
      wait.hidden = !!D;
      wait.innerHTML = D ? "" : waitHTML(m, v);
      if (D && D !== st.D) { cv.setText(D.text, { lineKey: D.keys }); L.dressText(cv, D); }
      if (D) L.textSrc(cv, m, v);
      st.D = D;
      if (mk) { mk.setVer(st.ver || "latest"); mk.paint(); }
      return st.ver;
    };
    set(o.ver);
    cv.lines.addEventListener("click", (e) => {
      const by = e.target && e.target.closest ? e.target.closest(".bill-cap-by") : null;
      const s = getSelection();
      if (by && (!s || s.isCollapsed)) by.toggleAttribute("data-open");
    });
    return { canvas: cv, set, ver: () => st.ver, destroy() { if (mk) mk.destroy(); cv.destroy(); wait.remove(); } };
  };

  /* L.readerHost({m, bb, anchor, label}): the reader, the document shell (SG.doc.mount) in read mode inside the app
     shell (so its sheets and popovers still open over it). Full screen on the phone and by its Full screen tool or f; a
     pane on the right on a desk otherwise. The bar holds Back, the version select, Show changes, Full screen, the
     Outline, Comments and Review panels, the watch list, Share and More. Esc clears a selection, then closes the panel,
     then the reader. Keys never fire while typing or while a sheet or popover is open.
     With bb (the Bills lane's record of the bill) the reader carries your markup in the Review panel and the lines you
     mark by clicking in the gutter or with Mark lines over a selection. m() returns the current model (the replay can
     change it). */
  L.readerHost = (o) => {
    const BB = () => SG.lane && SG.lane.bills;
    const MK = () => SG.lane && SG.lane.marks;
    const rd = { el: null, sh: null, key: null, diff: false, full: false, from: null, last: "", unbind: null, offs: [], marks: null, poll: 0, D: null, shown: null, raf: 0, sec: null, flash: 0, view: "text", pdfView: null, pdfUrl: "" };
    const shellEl = () => document.querySelector(".sg-shell") || document.body;
    const layerOpen = () => !!document.querySelector(".sg-layer:not([data-out]):not([data-still])");
    const isDesk = () => !!(SG.shell && SG.shell.isDesk && SG.shell.isDesk(o.anchor || document.body));
    const modal = () => rd.full || !isDesk();
    const inertBackground = new Set();
    const syncModal = () => {
      if (rd.el) rd.el.setAttribute("data-full", modal() ? "1" : "0");
      if (rd.el && modal()) {
        rd.el.setAttribute("aria-modal", "true");
        for (const el of shellEl().querySelectorAll(":scope > .sg-app, :scope > .dk")) {
          if (!el.inert) { el.inert = true; inertBackground.add(el); }
        }
      } else {
        if (rd.el) rd.el.removeAttribute("aria-modal");
        for (const el of inertBackground) el.inert = false;
        inertBackground.clear();
      }
      if (SG.doc && SG.doc.focus) SG.doc.focus(!!rd.el && modal());
    };
    const typing = () => { const a = document.activeElement; return !!(a && rd.el && rd.el.contains(a) && (/^(TEXTAREA|INPUT)$/.test(a.tagName) || a.isContentEditable)); };
    const cv = () => rd.sh && rd.sh.canvas;
    const main = () => rd.sh && rd.sh.el.querySelector("[data-doc-scroll]");
    const lineEl = (at) => (cv() ? [...cv().lines.children].find((l) => l.getAttribute("data-ln") === String(at)) || null : null);
    const lineText = (at) => {
      const el = lineEl(at), t = el ? el.textContent.replace(/\s+/g, " ").trim() : "";
      return t.length > 90 ? `${t.slice(0, 88)}…` : t;
    };
    const mkKey = () => (o.bb && BB() ? BB().ref(o.bb) : o.m().bill.ref);
    /* W106M: marking up (marked lines, your review) is an editor's, an admin's or a team leader's (SG.lane.bills.canMark) */
    const canMark = () => { const bl = BB(); return bl && typeof bl.canMark === "function" ? !!bl.canMark() : canWrite(); };
    const phone = () => !!rd.sh && rd.sh.el.clientWidth < 700;
    const calm = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

    /* ---------- the text ---------- */
    const paintLines = () => {
      const c = cv();
      if (!c || !o.bb || !BB() || c.lines.hasAttribute("data-diff")) return;
      const on = new Set((BB().mine(o.bb) || {}).lines || []);
      [...c.lines.children].forEach((el) => el.toggleAttribute("data-mk", on.has(el.getAttribute("data-ln"))));
    };
    const show = (x = {}) => {
      if (!rd.sh) return;
      const m = o.m(), v = L.pickVersion(m, rd.key);
      rd.key = v ? v.key : null;
      rd.last = L.readerKey(m);
      const sh = rd.sh, c = sh.canvas, mn = main();
      const D = v ? L.docText(m, v) : null;
      const prev = D ? L.prevVersion(m, v) : null;
      const diff = !!(rd.diff && prev);
      const old = mn.querySelector(":scope > .bill-rd-wait");
      if (old) old.remove();
      c.el.hidden = !D;
      if (!D) mn.insertAdjacentHTML("afterbegin", waitHTML(m, v));
      const want = D ? `${rd.key}|${diff ? prev.key : ""}` : null;
      if (D && (want !== rd.shown || x.force)) {
        if (rd.D !== D || x.force || !diff) { c.setText(D.text, { lineKey: D.keys }); L.dressText(c, D, { legacy: true }); }
        rd.D = D;
        if (diff) {
          const P = L.docText(m, prev);
          const runs = P ? L.changeRuns(P.plain, D.plain) : null;
          if (runs) c.showDiff(runs);
        }
        L.textSrc(c, m, v, diff ? prev : null);
        rd.shown = want;
        paintLines();
      }
      sh.bar.setTool("version", { value: rd.key || "" });
      sh.bar.setTool("changes", { disabled: !prev, on: diff });
      if (rd.marks) rd.marks.setVer(rd.key || "latest");
      if (rd.marks) rd.marks.paint();
      if (sh.panel.current() === "outline") sh.panel.refresh("outline");
      if (x.top && mn) mn.scrollTop = 0;
      tocMark();
      if (rd.sec && D) {
        const sec = L.sections(v).find((y) => y.n.toUpperCase() === rd.sec);
        rd.sec = null;
        if (sec) jumpTo(sec.at, { deep: true });
      }
    };
    /* o.deep (a ?line= or ?section= link, or a comment's place on #/feedback): the line flashes and the comment on it,
       an outside reviewer's first, becomes the active one in Comments */
    const jumpTo = (at, x = {}) => {
      if (!rd.sh || !at) return;
      if (cv().lines.hasAttribute("data-diff")) { rd.diff = false; show(); }
      if (phone() && rd.sh.panel.current()) rd.sh.panel.close();
      requestAnimationFrame(() => {
        const el = lineEl(at);
        if (!el) return;
        try { el.scrollIntoView({ block: "center", behavior: calm() ? "auto" : "smooth" }); } catch (y) { el.scrollIntoView(); }
        cv().scrollTo(at);
        if (!x.deep) return;
        if (rd.marks) rd.marks.focusAt(at, { stay: true });
        el.removeAttribute("data-flash");
        void el.offsetWidth;
        el.setAttribute("data-flash", "");
        clearTimeout(rd.flash);
        rd.flash = setTimeout(() => { if (el.isConnected) el.removeAttribute("data-flash"); }, 2400);
      });
    };
    /* the outline marks the section in view */
    const tocMark = () => {
      if (rd.raf || !rd.sh) return;
      rd.raf = requestAnimationFrame(() => {
        rd.raf = 0;
        const p = rd.sh && rd.sh.panel.el, mn = main();
        if (!p || rd.sh.panel.current() !== "outline" || !mn) return;
        const top = mn.getBoundingClientRect().top + 72;
        let cur = null;
        cv().lines.querySelectorAll(".bill-ln--sec[data-ln]").forEach((el) => { if (el.getBoundingClientRect().top <= top) cur = el.getAttribute("data-ln"); });
        p.querySelectorAll("[data-rd-toc]").forEach((b) => { if (b.getAttribute("data-rd-toc") === cur) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); });
      });
    };
    const markRange = (sel) => {
      if (!sel || !o.bb || !BB() || !canMark()) return;
      const ks = [...cv().lines.children].map((l) => l.getAttribute("data-ln"));
      const i = ks.indexOf(String(sel.a[0])), j = ks.indexOf(String(sel.b[0]));
      if (i < 0 || j < i) return;
      const want = ks.slice(i, j + 1).filter((k) => /^\d+-\d+$/.test(k) && lineEl(k).textContent.trim());
      const on = new Set((BB().mine(o.bb) || {}).lines || []);
      const all = want.every((k) => on.has(k));
      want.forEach((k) => { if (all || !on.has(k)) BB().markLine(o.bb, k); });
      try { getSelection().removeAllRanges(); } catch (y) { /* none */ }
      repaintReview();
    };
    /* Done marking up sits in the bar, and at the head of Comments where the bar has no room for it (a phone) */
    const repaintDone = () => {
      if (!rd.sh || !o.bb || !BB() || typeof BB().markupHTML !== "function") return;
      const html = BB().markupHTML(o.bb);
      rd.sh.el.querySelectorAll("[data-rd-done]").forEach((box) => { box.innerHTML = html; });
    };
    /* W106O: Position and Priority at the head of Comments are redrawn in place, so a draft in the composer under them
       keeps its words and its caret */
    const repaintQuick = () => {
      const bl = BB(), box = rd.sh && rd.sh.el.querySelector(".bill-rd-mktop [data-bills-quick]");
      if (!box || !o.bb || !bl || typeof bl.quickHTML !== "function") return;
      const a = document.activeElement, had = a && box.contains(a) ? [a.getAttribute("data-bills-act"), a.getAttribute("data-val")] : null;
      box.outerHTML = bl.quickHTML(o.bb);
      if (had) { const again = rd.sh.el.querySelector(`.bill-rd-mktop [data-bills-act="${had[0]}"][data-val="${CSS.escape(had[1] || "")}"]`); if (again) { try { again.focus({ preventScroll: true }); } catch (y) { /* gone */ } } }
    };
    const repaintReview = () => {
      paintLines();
      repaintDone();
      if (rd.sh && rd.sh.panel.current() === "review" && !typing()) rd.sh.panel.refresh("review");
      repaintQuick();
    };
    /* ---------- W106O: where the reader came from, and Done marking up ----------
       o.origin() names the watch list the reader was opened from (a list row's Mark up link, &from=list:<id>). Back
       and Esc return there; Done marking up saves, says how many of that list's bills are left, and returns there too.
       With no list behind it the reader closes to the bill page as before. */
    const origin = () => (typeof o.origin === "function" ? db(() => o.origin(), null) : null);
    const toList = (l) => { SG.go(`#/list/${l.id}`); };
    const leave = () => { const l = origin(); if (l) toList(l); else close(); };
    const DONE_BEAT = 450;
    const doneFlow = (el, want) => {
      const bl = BB(), bb = o.bb;
      if (!bl || !bb || typeof bl.setMarkupDone !== "function") return false;
      const from = () => (el && el.isConnected ? el : rd.el);
      /* the button is drawn again with its new state: the keyboard's place stays on it */
      const held = !!(el && document.activeElement === el);
      const refocus = () => { if (!held || !rd.el) return; const b = [...rd.el.querySelectorAll('[data-bills-act="markup"]')].find((x) => x.getClientRects().length); if (b) { try { b.focus({ preventScroll: true }); } catch (y) { /* gone */ } } };
      if (!want) {
        bl.setMarkupDone(bb, false).then((x) => {
          if (x && !x.ok && ui.toast) ui.toast("Reopening did not save. Try again.", { from: from() });
          if (rd.el) { repaintReview(); refocus(); }
        });
        repaintReview(); refocus();
        return true;
      }
      if (rd.doing) return true;
      rd.doing = true;
      const at = performance.now(), l = origin(), C = SG.lane && SG.lane.college;
      const p = bl.setMarkupDone(bb, true);
      /* the mark shows at once: a spruce check and "Marked done!" on the button while the save is on its way */
      repaintReview(); refocus();
      if (rd.el) rd.el.querySelectorAll('[data-bills-act="markup"]').forEach((b) => {
        b.setAttribute("data-hit", "");
        const lab = b.querySelector(".rz-mu-l"), short = b.querySelector(".rz-mu-s");
        if (lab) lab.textContent = "Marked done!";
        if (short) short.textContent = "Done!";
      });
      p.then((x) => {
        rd.doing = false;
        if (!x || !x.ok) {
          /* the desk put the bill back: stay on it and say so */
          if (rd.el) { repaintReview(); refocus(); }
          if (ui.toast) ui.toast("Done marking up did not save. Try again.", { from: from(), icon: "x" });
          return;
        }
        const left = l && C && typeof C.markupLeft === "function" ? db(() => C.markupLeft(l.id), 0) : null;
        const words = !l ? `${bb.id} marked done` : left ? `${bb.id} done · ${left} left on ${l.name}` : `All bills marked up on ${l.name}!`;
        const undo = () => bl.setMarkupDone(bb, false).then((y) => { if (y && !y.ok && ui.toast) ui.toast("Reopening did not save. Try again."); });
        const say = () => { if (ui.toast) ui.toast(words, { icon: "check", undo, persist: true, src: "setting:org-review-call" }); };
        if (!l) { say(); if (rd.el) { repaintReview(); refocus(); } return; }
        const go = () => { if (rd.el) toList(l); say(); };
        const wait = calm() ? 0 : Math.max(0, DONE_BEAT - (performance.now() - at));
        if (wait) setTimeout(go, wait); else go();
      });
      return true;
    };

    /* ---------- the panels ---------- */
    const outline = {
      id: "outline", label: "Outline", icon: "list",
      render(body) {
        const m = o.m(), v = L.pickVersion(m, rd.key), secs = L.sections(v);
        body.innerHTML = secs.length ? tocList(secs, v.src.length ? v.src : [m.bill.ref], "bill-rd-toc-l--panel") : `<p class="doc-empty" data-ui>No sections in this version</p>`;
        clipNowrap(body);
        tocMark();
      },
    };
    const review = {
      id: "review", label: "Review", icon: "check",
      render(body) {
        body.innerHTML = ui.billsMarkup(o.bb, { open: true, reader: true, text: lineText });
        clipNowrap(body);
      },
    };

    /* ---------- the shell ---------- */
    const copyText = () => {
      const t = cv() ? cv().getText() : "";
      const done = (ok) => ui.toast && ui.toast(ok ? "Text copied" : "Copy did not work. Select the text and copy it.", { from: rd.el });
      try { navigator.clipboard.writeText(t).then(() => done(true), () => done(false)); } catch (y) { done(false); }
    };
    const fullIcon = () => {
      const b = rd.sh && rd.sh.el.querySelector('[data-doc-tool="full"]');
      if (!b) return;
      const svg = b.querySelector("svg");
      if (svg) svg.outerHTML = rd.full ? SHRINK : EXPAND;
      const l = rd.full ? "Exit full screen (f)" : "Full screen (f)";
      b.setAttribute("aria-label", l);
      b.title = l;
      b.hidden = !isDesk();
    };
    const setFull = (on) => {
      rd.full = !!on;
      if (rd.sh) rd.sh.bar.setTool("full", { on: rd.full });
      fullIcon();
      syncModal();
      if (rd.marks) requestAnimationFrame(() => rd.marks && rd.marks.layout());
    };
    /* W106O: a bill on a watch list is tracked already, so the bar says nothing about it; a bill on no list keeps Add
       to a list */
    const wlBtn = () => {
      const b = o.m().bill, C = SG.lane && SG.lane.college;
      if (!canWrite() || typeof ui.collegeBillHeadBtn !== "function" || (C && db(() => C.listsOf(b.ref).length, 0))) return "";
      return db(() => ui.collegeBillHeadBtn(b.ref, { cls: "bill-rd-wl" }), "");
    };
    const CORS_PDF = /^(www\.)?arkleg\.state\.ar\.us$/i;
    const PDF_MAX = 60 * 1024 * 1024;
    const fetchPdfBuf = async (url) => {
      let host = "";
      try { const u = new URL(url); host = u.protocol === "https:" ? u.hostname : ""; } catch (e) { host = ""; }
      if (!CORS_PDF.test(host)) return null;
      try {
        const r = await fetch(url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" });
        if (!r.ok || +(r.headers.get("content-length") || 0) > PDF_MAX) return null;
        const buf = await r.arrayBuffer();
        if (buf.byteLength < 5 || buf.byteLength > PDF_MAX || String.fromCharCode(...new Uint8Array(buf, 0, 5)) !== "%PDF-") return null;
        return buf;
      } catch (e) { return null; }
    };
    const dropPdf = () => {
      if (rd.pdfView) { rd.pdfView.destroy(); rd.pdfView = null; }
      rd.pdfUrl = "";
      const box = rd.sh && rd.sh.el.querySelector("[data-rd-pdf]");
      if (box) { box.hidden = true; box.replaceChildren(); }
    };
    /* W106M: the head of Comments. On the Official PDF, Line text one click away (the PDF takes no marks).
       W106O: with your markup, Position and Priority as one-click pills right over the composer (SG.lane.bills.quickHTML);
       the note and the marked lines stay in Review */
    const commentsTop = () => {
      const pdf = rd.view === "pdf";
      const sw = pdf ? `<div class="bill-rd-mkbar">${ui.button("Switch to Line text to highlight lines", { kind: "secondary", size: "s", icon: "doc", cls: "bill-rd-totext sg-clip", attrs: 'data-rd-view-to="text"' })}</div>` : "";
      const bl = BB();
      const quick = o.bb && bl && typeof bl.quickHTML === "function" ? db(() => bl.quickHTML(o.bb), "") : "";
      const done = o.bb && bl && typeof bl.markupHTML === "function" ? db(() => bl.markupHTML(o.bb), "") : "";
      return sw || quick || done ? `<div class="bill-rd-mktop">${sw}${quick}${done ? `<div class="bill-rd-mkdone" data-rd-done>${done}</div>` : ""}</div>` : "";
    };
    const setRdView = (v) => {
      if (!rd.sh || (v !== "pdf" && v !== "text")) return;
      const pdfUrl = L.pdfUrl(o.m(), rd.key);
      if (v === "pdf" && !pdfUrl) return;
      const was = rd.view;
      rd.view = v;
      rd.sh.el.setAttribute("data-rd-view", v);
      rd.sh.el.querySelectorAll("[data-rd-view-to]").forEach((b) => b.setAttribute("aria-pressed", String(b.getAttribute("data-rd-view-to") === v)));
      if (was !== v && rd.marks && rd.sh.panel.current() === "comments") rd.marks.refresh(true);
      const c = cv(), pdfBox = rd.sh.el.querySelector("[data-rd-pdf]");
      if (c) c.el.hidden = v === "pdf" || !rd.D;
      if (!pdfBox) return;
      if (v !== "pdf") { pdfBox.hidden = true; return; }
      pdfBox.hidden = false;
      if (rd.pdfUrl === pdfUrl && rd.pdfView) return;
      if (rd.pdfView) { rd.pdfView.destroy(); rd.pdfView = null; }
      rd.pdfUrl = pdfUrl;
      pdfBox.setAttribute("aria-busy", "true");
      pdfBox.innerHTML = `<div class="sg-pdf-pg sg-pdf-pg--wait" aria-hidden="true"></div>`;
      const failPdf = () => {
        if (!pdfBox.isConnected || rd.pdfUrl !== pdfUrl) return;
        pdfBox.removeAttribute("aria-busy");
        pdfBox.innerHTML = `<div class="cd-rd-fail">${ui.icon("doc", "cd-rd-fail-i")}<p class="cd-rd-fail-t" data-ui>Official PDF did not load inline</p>` +
          ui.button("Open official PDF", { kind: "secondary", icon: "doc-out", href: pdfUrl, attrs: 'target="_blank" rel="noopener"' }) + `</div>`;
      };
      const title = o.label || o.m().bill.label;
      fetchPdfBuf(pdfUrl).then((buf) => {
        if (!pdfBox.isConnected || rd.pdfUrl !== pdfUrl) return;
        if (!buf || !SG.pdfPages) { failPdf(); return; }
        rd.pdfView = SG.pdfPages(pdfBox, { data: buf.slice(0) }, { label: title, max: 1.55 });
        rd.pdfView.ready.then(() => { if (pdfBox.isConnected) pdfBox.removeAttribute("aria-busy"); }, () => failPdf());
      });
    };
    const mount = () => {
      const m = o.m(), b = m.bill;
      const C = SG.lane && SG.lane.college;
      const sendKey = () => { const k = o.bb ? o.bb.key : b.label; return C && typeof C.key === "function" ? C.key(k) : k; };
      /* W106O: a team leader sends the bills they may mark up for outside review too (components/college.js canAsk) */
      const canSend = !!(C && typeof C.openSend === "function" && db(() => C.canSend(), false) && can("feedback") && (canWrite() || (typeof C.canAsk === "function" && db(() => C.canAsk(sendKey()), false))));
      const title = o.label || b.label;
      const name = b.name && b.name !== title ? b.name : "";
      const vs = L.versions(m);
      /* the version on show's official PDF (L.pdfUrl), never the record's Bills/Detail page */
      const pdfNow = () => L.pdfUrl(o.m(), rd.key);
      const url = pdfNow();
      const sh = SG.doc.mount(rd.el, {
        title, meta: name, src: noGen(b.ref), mode: "read", level: 2, label: `${title} text`,
        back: () => leave(),
        tools: [
          { id: "version", label: "Version", kind: "select", value: rd.key || "", src: noGen(...vs.map((v) => v.src), b.ref), options: vs.map((v) => ({ value: v.key, label: verLabel(v) })), run: (val) => { rd.key = val; dropPdf(); if (rd.view === "pdf") setRdView("pdf"); else show({ top: true }); } },
          { id: "changes", label: "Show changes", icon: "amend", text: true, kind: "toggle", key: "Mod+Shift+E", on: rd.diff, run: (on) => { rd.diff = !!on; if (rd.view === "pdf") setRdView("text"); show(); } },
          { id: "full", label: "Full screen", icon: "doc", kind: "toggle", on: rd.full, run: (on) => setFull(on) },
        ],
        panels: [outline],
        menu: [
          vs.length > 1 ? { id: "versions", label: "Versions", icon: "clock", run: () => openVersions() } : null,
          { id: "copy", label: "Copy text", icon: "copy", run: copyText },
          url ? { id: "pdf", label: "Open the PDF", icon: "download", run: () => window.open(pdfNow() || url, "_blank", "noopener") } : null,
          { id: "print", label: "Print", icon: "doc", run: () => window.print() },
        ],
        /* Send for review from the reader is the same Ask dialog as the bill page's button (components/feedback.js) */
        shareLabel: "Send for review",
        share: canSend ? (from) => {
          const FB = SG.lane && SG.lane.feedback;
          if (FB && typeof FB.openAsk === "function") FB.openAsk(sendKey(), from);
          else if (C.live()) C.openLiveSend([sendKey()], from); else C.openSend([sendKey()], from);
        } : null,
      });
      rd.sh = sh;
      sh.el.setAttribute("data-bill-doc", b.label);
      sh.el.setAttribute("data-rd-view", "text");
      /* W106I: Official PDF | Line text view switch in the bar + inline PDF host beside the text canvas */
      const toolsBar = sh.el.querySelector(".doc-bar-tools");
      if (toolsBar && url) {
        toolsBar.insertAdjacentHTML("afterbegin",
          `<div class="sg-seg bill-rd-views" role="group" aria-label="Document view" data-rd-views>` +
          `<button type="button" data-rd-view-to="pdf" aria-pressed="false" data-ui>Official PDF</button>` +
          `<button type="button" data-rd-view-to="text" aria-pressed="true" data-ui>Line text</button></div>`);
      }
      const mn = main();
      if (mn && url) {
        mn.insertAdjacentHTML("beforeend", `<div class="bill-rd-pdf sg-pdf" data-rd-pdf role="region" aria-label="${esc(`Official PDF of ${title}`)}" hidden></div>`);
      }
      /* Comments (components/marks.js), then Review (your markup) */
      if (MK()) {
        rd.marks = MK().attach(sh, mkKey(), {
          ver: rd.key || "latest",
          /* W106M: Comments leads with its composer (the whole bill, or the line a + or a selection picks) and each line
             shows a + beside it; on the Official PDF the panel offers Line text in one click, above the composer */
          compose: true, gutter: true, wholeWord: "Whole bill", top: () => commentsTop(),
          actions: o.bb && BB() && canMark() ? [{ id: "mark-lines", label: "Mark lines", icon: "check", run: markRange }] : [],
          verName: (k) => { const am = /^amend:([HS])(\d+)$/.exec(String(k || "")); return am ? `${am[1] === "S" ? "Senate" : "House"} Amendment ${am[2]}` : (L.versions(o.m()).find((v) => v.key === (k || "latest")) || {}).name || "another version"; },
          onVer: (k) => { if (L.versions(o.m()).some((v) => v.key === k)) { rd.key = k; show({ top: true }); } },
        });
      }
      if (o.bb && BB() && typeof ui.billsMarkup === "function") sh.panel.register(review);
      /* the watch list button and Done marking up sit cleanly in the top bar */
      const end = sh.el.querySelector(".doc-bar-end");
      const wl = wlBtn();
      const doneHtml = o.bb && BB() && typeof BB().markupHTML === "function" ? BB().markupHTML(o.bb) : "";
      if (end) {
        const togs = end.querySelector("[data-doc-toggles]");
        if (doneHtml && togs) togs.insertAdjacentHTML("beforebegin", `<span class="bill-rd-done" data-rd-done>${doneHtml}</span>`);
        if (wl && togs) togs.insertAdjacentHTML("afterend", wl);
      }
      fullIcon();
      if (mn) mn.addEventListener("scroll", tocMark, { passive: true });
      /* a click in the gutter marks that line (with your markup) */
      sh.canvas.lines.addEventListener("click", onLinesClick);
    };
    const onLinesClick = (e) => {
      const c = cv();
      if (!c) return;
      const s = getSelection();
      if (s && !s.isCollapsed) return;
      const by = e.target.closest && e.target.closest(".bill-cap-by");
      if (by) { by.toggleAttribute("data-open"); return; }
      if (e.target !== c.lines || !o.bb || !BB() || c.lines.hasAttribute("data-diff")) return;
      const el = [...c.lines.children].find((l) => { const r = l.getBoundingClientRect(); return e.clientY >= r.top && e.clientY < r.bottom; });
      const at = el && el.getAttribute("data-ln");
      if (!at || !/^\d+-\d+$/.test(at) || e.clientX >= el.getBoundingClientRect().left || !canMark()) return;
      BB().markLine(o.bb, at);
      repaintReview();
    };
    const openVersions = () => {
      const m = o.m(), vs = L.versions(m), from = rd.sh.el.querySelector('[data-doc-act="menu"]');
      const v = L.pickVersion(m, rd.key), prev = L.prevVersion(m, v);
      const html = `<div class="sg-menu sg-menu--sheet bill-rd-vmenu" role="menu" aria-label="Versions">` +
        vs.map((x) => `<button class="sg-menu-i" type="button" role="menuitemradio" aria-checked="${String(x.key === rd.key)}" data-rd-ver="${esc(x.key)}"${tag(x.src)}>${ui.icon(x.key === rd.key ? "check" : "doc")}<span>${esc(verLabel(x))}</span></button>`).join("") +
        (prev ? `<div class="sg-menu-sep" role="separator"></div><button class="sg-menu-i" type="button" role="menuitemcheckbox" aria-checked="${String(!!rd.diff)}" data-rd-act="diff" data-ui>${ui.icon("amend")}<span>Show changes</span></button>` : "") + `</div>`;
      const rec = phone() ? ui.sheet(html, { from, title: "Versions", label: "Versions", as: "sheet" }) : ui.popover(from, html, { label: "Versions", align: "end" });
      if (!rec || !rec.panel) return;
      rec.panel.addEventListener("click", (e) => {
        const it = e.target.closest && e.target.closest("[data-rd-ver], [data-rd-act]");
        if (!it) return;
        ui.closeLayer(rec, true);
        if (it.hasAttribute("data-rd-ver")) { rd.key = it.getAttribute("data-rd-ver"); show({ top: true }); } else { rd.diff = !rd.diff; show(); }
      });
    };
    const onClick = (e) => {
      const x = e.target && e.target.closest ? e.target : null;
      if (!x || !rd.el) return;
      const vw = x.closest("[data-rd-view-to]");
      if (vw) { e.preventDefault(); setRdView(vw.getAttribute("data-rd-view-to")); return; }
      const pn = x.closest("[data-rd-panel]");
      if (pn && rd.sh) { e.preventDefault(); rd.sh.panel.open(pn.getAttribute("data-rd-panel")); return; }
      const jump = x.closest("[data-rd-jump]");
      if (jump) { e.preventDefault(); if (rd.view === "pdf") setRdView("text"); jumpTo(jump.getAttribute("data-rd-jump")); return; }
      const sec = x.closest("[data-rd-toc]");
      if (sec) { e.preventDefault(); if (rd.view === "pdf") setRdView("text"); jumpTo(sec.getAttribute("data-rd-toc")); }
    };
    const onKey = (e) => {
      if (!rd.el || e.defaultPrevented || layerOpen() || (ui.topLayer && ui.topLayer())) return;
      const t = e.target, tn = t && t.tagName;
      if (e.key === "Tab" && modal() && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const controls = [...rd.el.querySelectorAll(':is(button, a[href], input, select, textarea, summary, [tabindex]):not(:disabled, [tabindex="-1"])')]
          .filter((el) => el.getClientRects().length && getComputedStyle(el).visibility === "visible");
        const edge = e.shiftKey ? controls[0] : controls.at(-1);
        if (edge === t || !rd.el.contains(t)) {
          e.preventDefault();
          (e.shiftKey ? controls.at(-1) : controls[0])?.focus();
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") {
        if (tn === "TEXTAREA" || (tn === "INPUT" && t.type !== "checkbox")) return;
        e.preventDefault();
        const s = getSelection();
        if (s && !s.isCollapsed && cv() && cv().lines.contains(s.anchorNode)) { s.removeAllRanges(); return; }
        if (rd.sh && rd.sh.panel.current()) { rd.sh.panel.close(); return; }
        leave();
        return;
      }
      if (t && (t.isContentEditable || tn === "TEXTAREA" || tn === "INPUT" || tn === "SELECT")) return;
      if ((e.key === "f" || e.key === "F") && !(SG.oneKey && SG.oneKey(e)) && isDesk()) {
        e.preventDefault();
        setFull(!rd.full);
      }
    };
    const onResize = () => { syncModal(); fullIcon(); };
    const onReview = () => { if (rd.el) repaintReview(); };
    const onCollege = () => {
      if (!rd.el) return;
      /* on a list now, or off its last one: the bar's Add to a list leaves or comes back */
      const btn = rd.el.querySelector(".bill-rd-wl"), togs = rd.el.querySelector(".doc-bar-end [data-doc-toggles]");
      const html = wlBtn();
      if (btn && html) btn.outerHTML = html;
      else if (btn) btn.remove();
      else if (html && togs) togs.insertAdjacentHTML("afterend", html);
      onReview();
    };
    const open = (key, from, x = {}) => {
      const v = L.pickVersion(o.m(), key);
      rd.key = v ? v.key : null;
      if (x.diff != null) rd.diff = !!x.diff;
      if (x.full != null) rd.full = !!x.full;
      if (from) rd.from = from;
      rd.sec = x.section ? String(x.section).toUpperCase() : null;
      if (!rd.el) {
        rd.el = document.createElement("div");
        rd.el.className = "bill-rd bill-rd-host";
        rd.el.setAttribute("role", "dialog");
        rd.el.setAttribute("aria-label", `${o.label || o.m().bill.label} text`);
        rd.el.setAttribute("data-bill-reader", "");
        shellEl().appendChild(rd.el);
        if (o.anchor) o.anchor.setAttribute("data-reading", "");
        syncModal();
        mount();
        rd.el.addEventListener("click", onClick);
        document.addEventListener("keydown", onKey);
        window.addEventListener("resize", onResize);
        if (o.bb && BB()) rd.unbind = BB().bind(rd.el, o.bb, repaintReview, { markup: doneFlow });
        rd.offs = [SG.on("bills:review", onReview), SG.on("follows", onReview), SG.on("saved", onReview), SG.on("college", onCollege)];
        /* in an organization, teammates' comments arrive while the text is open */
        rd.poll = setInterval(() => {
          if (rd.el && document.visibilityState === "visible" && !typing() && SG.workspace && SG.workspace.isOrg && SG.workspace.isOrg()) SG.workspace.pull();
        }, 30e3);
        if (!x.instant && !modal()) {
          ui.anim && ui.anim(rd.el, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { dur: "dur-2", ease: "ease-out" });
        }
      } else setFull(rd.full);
      syncModal();
      rd.sh.bar.setTool("full", { on: rd.full });
      fullIcon();
      show({ top: true });
      /* a link to a printed line or a section opens Comments there (the phone keeps the text in view instead) */
      const deep = !!(x.jump || x.section);
      /* W106M: Mark up (a Mark up button, ?markup=1) always lands on Line text with Comments open, its composer ready */
      if (!x.reloaded) {
        if (x.mk && rd.view === "pdf") setRdView("text");
        if (x.mk && !(deep && phone())) {
          rd.sh.panel.open(rd.marks ? "comments" : "review");
          if (x.markup && rd.marks && !phone() && !deep) requestAnimationFrame(() => { const ta = rd.sh && rd.sh.panel.el.querySelector("[data-mk-compose] textarea"); if (ta) { try { ta.focus({ preventScroll: true }); } catch (y) { /* gone */ } } });
        }
      }
      if (x.thread && rd.marks) rd.marks.focus(x.thread, { jump: true });
      else if (x.jump) jumpTo(x.jump, { deep: true });
      if (!x.reloaded && !x.mk && !x.thread) {
        const back = rd.sh.el.querySelector(".doc-back");
        if (back) back.focus({ preventScroll: true });
      }
    };
    const close = (leaving = false) => {
      if (!rd.el) return;
      if (rd.unbind) { rd.unbind(); rd.unbind = null; }
      rd.offs.forEach((off) => { try { if (typeof off === "function") off(); } catch (y) { /* gone */ } });
      rd.offs = [];
      rd.el.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      clearInterval(rd.poll);
      if (rd.raf) cancelAnimationFrame(rd.raf);
      rd.raf = 0;
      dropPdf();
      rd.view = "text";
      if (rd.marks) { rd.marks.destroy(); rd.marks = null; }
      if (rd.sh) { rd.sh.destroy(); rd.sh = null; }
      rd.D = null; rd.shown = null; rd.sec = null;
      rd.el.remove();
      rd.el = null;
      syncModal();
      if (o.anchor) o.anchor.removeAttribute("data-reading");
      const from = rd.from;
      rd.from = null;
      if (leaving) return;
      const [route, search] = location.hash.split("?");
      const params = new URLSearchParams(search);
      if (params.has("text") || params.get("read") === "1") {
        for (const key of ["text", "read", "diff", "full", "markup", "line", "section"]) params.delete(key);
        history.replaceState(history.state, "", route + (params.size ? `?${params}` : ""));
        SG._current = location.hash;
      }
      const fallback = o.anchor?.querySelector('[data-bill-act="text"], .bill-bar [data-act="more"]');
      (from?.isConnected ? from : fallback)?.focus({ preventScroll: true });
      if (typeof o.onClose === "function") o.onClose();
    };
    /* the replay posts a version: the select lists it with its text from then on */
    const tick = () => {
      if (!rd.sh) return;
      const m = o.m();
      if (!m) { close(); return; }
      if (L.readerKey(m) === rd.last) return;
      const vs = L.versions(m), vsrc = noGen(...vs.map((v) => v.src), m.bill.ref);
      if (!vs.length) { close(); return; }
      if (!vs.some((v) => v.key === rd.key)) {
        const next = L.pickVersion(m, "latest");
        rd.key = next ? next.key : null;
      }
      const sel = rd.sh.el.querySelector('select[data-doc-tool="version"]');
      if (sel) sel.innerHTML = vs.map((v) => `<option value="${esc(v.key)}"${v.key === rd.key ? " selected" : ""}>${esc(verLabel(v))}</option>`).join("");
      if (sel && vsrc.length) sel.setAttribute("data-src", vsrc.join(" "));
      show({ top: true, force: true });
    };
    return { open, close, draw: show, tick, jump: jumpTo, el: () => rd.el, key: () => rd.key, shell: () => rd.sh };
  };

  /* kept for callers of the old sheet: the reader's body for the latest posted version */
  ui.billText = (m) => `<div class="bill-text bill-rd bill-rd--inline">${ui.billReaderBody(m, L.pickVersion(m))}</div>`;

  /* ---------- your status and tags (earlier bill desk's Bills page, ported) ----------
     The status is the reader's label for the bill, kept on this device (SG.store "bill_status"); in an organization it
     is the organization's, saved to its workspace (core/workspace.js).
     Tags use the app's own mechanisms: the watchlist is Follow (SG.db.follow). W57A: there are no client tags; a bill's
     lists are its watch lists (components/college.js). Tagging a New bill moves it to Tracking; Not relevant keeps the tags. */
  const STATUSES = ["New", "Reviewing", "Tracking", "Not relevant"];
  const statusAll = () => { const v = db(() => SG.store.get("bill_status", {}), {}); return v && typeof v === "object" ? v : {}; };
  L.tags = (m) => {
    const lvl = L.followLevel(m);
    return { follow: L.followOn(lvl), level: lvl, clients: [] };
  };
  L.status = (m) => {
    const s = statusAll()[m.bill.ref];
    if (s && STATUSES.includes(s.status)) return { status: s.status, set: true };
    const t = L.tags(m);
    return { status: t.follow || t.clients.some((c) => c.on) ? "Tracking" : "New", set: false };
  };
  L.setStatus = (ref, status) => {
    const all = statusAll();
    if (status && STATUSES.includes(status)) all[ref] = { status, at: new Date(SG.clock.now()).toISOString() };
    else delete all[ref];
    SG.store.set("bill_status", all);
    SG.emit("bills:review", { ref, what: "status" });
  };
  L.tagged = (m) => {
    const st = statusAll()[m.bill.ref];
    if (!st || st.status === "New") L.setStatus(m.bill.ref, "Tracking");
  };
  /* o.rail: the rail's card (from 1280); below that the column shows the same block under the bill's head. Both read as
     flat key and value rows between hairlines (sg-prop-list): Status, Lists and, when the bill has one, Next
     (o.next, a row from the page). */
  ui.billTrack = (m, o = {}) => {
    const s = L.status(m), t = L.tags(m);
    const row = (k, v, cls = "") => `<li class="sg-prop-row bill-prop${cls ? " " + cls : ""}"><span class="sg-prop-k" data-ui>${esc(k)}</span>${v}</li>`;
    const list = t.follow
      ? `<span class="sg-prop-v"><span class="sg-status-dot bill-prop-dot"${tag([m.bill.ref, "demo:follows"])}>Tracked</span></span>`
      : `<span class="sg-prop-v bill-tags-none" data-ui>Not tracked</span>`;
    const body = `<ul class="sg-prop-list bill-props">` +
      row("Status", `<div class="sg-prop-v bill-track-seg" data-src="setting:bill-status">${ui.seg(STATUSES, s.status, { name: "bill-status", aria: "Your status for this bill", wide: true, attrs: canWrite() ? "data-bill-status" : "data-bill-status disabled" })}</div>`, "bill-prop--stack") +
      row("Lists", list) + (o.next || "") + `</ul>`;
    if (o.rail) return ui.panel({ cls: "bill-rail-own bill-rail-track", title: "Your status", flag: false, body: `<div class="bill-track">${body}</div>` });
    return `<section class="bill-sec bill-track" aria-labelledby="bill-track-h" data-k="track" data-mark-scope>` +
      `<div class="bill-sec-h"><h2 class="sg-sec" id="bill-track-h" data-ui>Your status</h2></div>` + body + `</section>`;
  };
  ui.billTagPick = (m) => {
    const t = L.tags(m);
    const row = (key, label, on, src, extra = "") => `<button class="bill-tagpick-i" type="button" data-bill-tag="${esc(key)}" aria-pressed="${on ? "true" : "false"}"${tag(src)}>` +
      `<span class="bill-tagpick-box" aria-hidden="true">${on ? ui.icon("check") : ""}</span><span class="bill-tagpick-l">${esc(label)}</span>${extra}</button>`;
    return `<div class="bill-tagpick" data-tagpick data-mark-scope>` +
      `<p class="bill-tagpick-h" data-ui>Track</p>` +
      row("follow", t.follow ? "Tracked" : "Track this bill", t.follow, [m.bill.ref, "demo:follows"]) + `</div>`;
  };

  /* ---------- versions, committee, next hearing; and every hearing where the bill came up ---------- */
  L.hearings = (m) => {
    /* hearings list their bills as session-scoped refs ("bill:2026S1:HB1001"); match on the bill's own ref so a
       bill number from another session never picks up this session's hearings */
    const ref = m.bill.ref;
    if (!ref) return [];
    const evs = db(() => SG.db.events({ bill: ref }), []).filter((e) => e.bill_ref === ref);
    const out = [];
    for (const lite of db(() => SG.db.hearings(), [])) {
      const h = db(() => SG.db.hearing(lite.hearing_id), null);
      if (!h || !(h.bills || []).includes(ref)) continue;
      const hid = h.hearing_id;
      const mine = evs.filter((e) => e.hearing === hid || e.hearing === h.id);
      const mm = db(() => SG.db.moments({ hearing: hid, bill: ref }), []).filter((x) => (x.bills || []).includes(ref));
      const t0 = h.t0 && h.t0.at ? SG.time.ms(h.t0.at) : null;
      let t = null, tsrc = [];
      if (mm.length && Number.isFinite(mm[0].start_ms)) { t = Math.floor(mm[0].start_ms / 1000); tsrc = ids(mm[0].id); }
      else if (mine.length && t0 != null) { t = Math.max(0, Math.floor((SG.time.ms(mine[0].at) - t0) / 1000)); tsrc = ids(mine[0].src); }
      const last = mine[mine.length - 1];
      out.push({
        id: hid, title: h.title || lite.title, status: lite.status, at: lite.started_at || (lite.scheduled && lite.scheduled.at) || (h.t0 && h.t0.at),
        scheduled: lite.scheduled, route: h.route || lite.route, t, what: last ? last.title : lite.status === "live" ? "In session now" : lite.status === "upcoming" ? "On the agenda" : "Came up",
        whatSrc: last ? ids(last.src) : ids(lite.src), src: ids(lite.src, h.src), tsrc, committees: lite.committees || [],
      });
    }
    /* F-122: the committee agendas ahead that list the bill (SG.lane.floor.agendasFor). A meeting already in the list
       takes the agenda's state; one only on an agenda joins as upcoming. A bill on the agenda's deferred list says
       Deferred and is never the next hearing; one moved back onto the agenda says so quietly. */
    const F = SG.lane && SG.lane.floor;
    const ags = F && typeof F.agendasFor === "function" ? db(() => F.agendasFor(ref), []) : [];
    for (const x of ags) {
      const have = out.find((r) => r.id === x.hid);
      if (have) { if (have.status === "upcoming") Object.assign(have, { def: x.def, pulled: x.pulled, what: x.def ? "Deferred" : have.what, whatSrc: ids(x.src, have.whatSrc) }); continue; }
      const lite = db(() => SG.db.hearings({ date: x.d }), []).find((y) => y.hearing_id === x.hid) || null;
      out.push({
        id: x.hid, title: (lite && lite.title) || x.committee, status: "upcoming", at: x.at || (lite && lite.scheduled && lite.scheduled.at) || SG.time.at(x.d, "12:00:00"),
        scheduled: lite ? lite.scheduled : null, route: x.route || (lite && lite.route), t: null, what: x.def ? "Deferred" : "On the agenda",
        whatSrc: ids(x.src), src: ids(x.src, lite && lite.src), tsrc: [], committees: (lite && lite.committees) || [], def: x.def, pulled: x.pulled, agenda: true,
      });
    }
    return out.sort((a, b) => SG.time.ms(a.at) - SG.time.ms(b.at));
  };
  /* the Text tab: the version select, Full screen (the reader) and the text itself on a canvas in the page. The canvas
     host ([data-bill-tx]) is empty here: surfaces/bill.js mounts the text in it (L.inlineText) and keeps that node
     when this block repaints. o.ver is the version on show. */
  ui.billFacts = (m, o = {}) => {
    const vs = L.versions(m), am = L.amendments(m);
    const hs = L.hearings(m);
    const next = hs.find((h) => h.status === "upcoming" && !h.def);
    const comm = uniq(hs.flatMap((h) => (h.committees || []).map((c) => (typeof c === "string" ? c : c && (c.short || c.name)))));
    const cRows = hs.filter((h) => (h.committees || []).length);
    const cur = L.pickVersion(m, o.ver);
    const key = cur ? cur.key : "";
    const sel = vs.length
      ? `<span class="bill-tx-vw"${tag(...vs.map((v) => v.src), m.bill.ref)}><select class="bill-tx-ver" data-bill-ver aria-label="Version">` +
        vs.map((v) => `<option value="${esc(v.key)}"${v.key === key ? " selected" : ""}>${esc(verLabel(v))}</option>`).join("") + `</select></span>`
      : "";
    const full = vs.length ? ui.button("Full screen", { kind: "quiet", size: "s", icon: "read", cls: "bill-tx-full", attrs: `data-bill-act="read" data-ver="${esc(key)}" data-full="1" aria-haspopup="dialog"` }) : "";
    /* a bill from another session links its official PDF, the way in when the text is not in the app */
    const pdf = m.bill.official_pdf ? ui.button("Official PDF", { kind: vs.length ? "quiet" : "secondary", size: "s", icon: "doc", cls: "bill-tx-pdf", href: m.bill.official_pdf, src: m.bill.ref, attrs: 'target="_blank" rel="noopener"' }) : "";
    return `<section class="bill-sec bill-facts" aria-labelledby="bill-facts-h">` +
      `<div class="bill-sec-h"><h2 class="sg-sec" id="bill-facts-h" data-ui>Text and versions</h2></div>` +
      `<div class="bill-tx-bar">${sel}${full}${pdf}<p class="bill-fact-am"${tag(am.src)}>${am.n ? `${am.n} ${am.n === 1 ? "amendment" : "amendments"} filed` : "No amendments filed"}</p></div>` +
      `<div class="bill-tx" data-bill-tx></div>` +
      `<dl class="bill-fact-dl">` +
      (comm.length ? `<div><dt data-ui>Committee</dt><dd${tag(...cRows.map((h) => h.src))}>${esc(comm.join(", "))}</dd></div>` : "") +
      `<div><dt data-ui>Next hearing</dt><dd${next ? tag(next.src) : " data-ui"}>${next ? `<a href="${esc(next.route)}">${esc(next.title)}, ${esc(ui.nbTime(SG.time.when(next.at)))}</a>` : "None posted"}</dd></div>` +
      `</dl></section>`;
  };
  /* W106F: SG.ui.billOutside(m, {key, base}): the comments outside reviewers left from a review link (review.html), in
     the page's column beside the text. SG.lane.feedback.billComments reads them (the platform's review comments when
     signed in, the answers on this device on the sample account). A comment with no line or section (the whole bill, the
     PDF view, or no anchor at all) is a bill-level comment and leads, newest first; a comment on a line or a section
     follows in the text's order and opens the reader there (base + ?read=1&line= or &section=). A stance shows when
     the reviewer picked one. key is the bill's marks key ("bill:<session>:<id>" or "<session>:<id>"). */
  const OC_TONE = { supports: "yea", amended: "yea", concerns: "warn", opposes: "nay", none: "muted" };
  L.ocAnchored = (c) => !!c && ((c.anchor === "line" && c.page != null && c.page !== "" && c.line != null && c.line !== "") || (c.anchor === "section" && !!c.section));
  L.outsideComments = (key) => {
    const F = SG.lane && SG.lane.feedback;
    const k = String(key || "").replace(/^bill:/, "");
    if (!k || !F || typeof F.billComments !== "function") return [];
    const all = (db(() => F.billComments(k), []) || []).filter((c) => c && c.id && (String(c.body || "").trim() || c.stance || String(c.quote || "").trim()));
    const num = (x) => { const n = parseFloat(String(x == null ? "" : x)); return Number.isFinite(n) ? n : Infinity; };
    const bill = all.filter((c) => !L.ocAnchored(c)).sort((x, y) => (y.at || 0) - (x.at || 0));
    const placed = all.filter(L.ocAnchored).sort((x, y) => {
      const a = x.anchor === "line" ? [0, num(x.page), num(x.line)] : [1, num(x.section), 0];
      const b = y.anchor === "line" ? [0, num(y.page), num(y.line)] : [1, num(y.section), 0];
      return a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || (y.at || 0) - (x.at || 0);
    });
    return [...bill, ...placed];
  };
  const ocWhen = (ms) => (Number.isFinite(+ms) && +ms ? (SG.time.ymd(+ms) === SG.time.ymd(Date.now()) ? SG.time.clock(+ms) : SG.time.date(+ms)) : "");
  ui.billOutside = (m, o = {}) => {
    const list = L.outsideComments(o.key || m.bill.ref);
    if (!list.length) return "";
    const F = SG.lane && SG.lane.feedback;
    const stanceOf = (v) => (v && F && typeof F.stanceLabel === "function" ? F.stanceLabel(v) : "");
    const base = String(o.base || "");
    const row = (c) => {
      const lvl = L.ocAnchored(c) ? c.anchor : "bill";
      const src = tag(c.src || []);
      const st = stanceOf(c.stance);
      const where = lvl === "line" ? `Page ${c.page}, line ${c.line}${c.section ? `, Section ${c.section}` : ""}` : lvl === "section" ? `Section ${c.section}` : "Whole bill";
      const href = !base || lvl === "bill" ? "" : `${base}?read=1&${lvl === "line" ? `line=${encodeURIComponent(`${c.page}-${c.line}`)}` : `section=${encodeURIComponent(c.section)}`}`;
      const quote = lvl !== "bill" && String(c.quote || "").trim() ? `<q class="bill-oc-q" data-verbatim${src}>${esc(String(c.quote).trim().slice(0, 240))}</q>` : "";
      return `<li class="bill-oc-i" data-oc-level="${lvl}" data-oc-id="${esc(c.id)}"${lvl === "bill" ? " data-bill-level" : ""}>` +
        `<p class="bill-oc-k"><span class="bill-oc-who"${src}>${esc(c.who || "A reviewer")}</span>` +
        `<span class="mk-x-b bill-oc-tag" data-ui>Outside reviewer</span>` +
        (st ? `<span class="sg-status-dot sg-status-dot--${OC_TONE[c.stance] || "muted"} bill-oc-st" data-oc-stance="${esc(c.stance)}"${src}>${esc(st)}</span>` : "") +
        (c.demo ? ui.flag("demo", { inline: true }) : "") +
        (ocWhen(c.at) ? `<span class="bill-oc-t"${src}>${esc(ocWhen(c.at))}</span>` : "") + `</p>` +
        (href ? `<a class="bill-oc-where" href="${esc(href)}" data-oc-go${src}>${esc(where)}</a>` : `<p class="bill-oc-where"${src}>${esc(where)}</p>`) +
        quote + (String(c.body || "").trim() ? `<p class="bill-oc-b"${src}>${esc(String(c.body).trim())}</p>` : "") + `</li>`;
    };
    return `<section class="bill-sec bill-oc" aria-labelledby="bill-oc-h" data-bill-outside>` +
      `<div class="bill-sec-h"><h2 class="sg-sec" id="bill-oc-h" data-ui>Comments</h2><span class="bill-oc-n" data-ui>${esc(String(list.length))}</span></div>` +
      `<ul class="bill-oc-list">${list.map(row).join("")}</ul></section>`;
  };
  /* SG.ui.billRecord(m): the Overview's record of what the bill needs on the floor (Votes to pass, and the emergency
     clause's own roll call). Open count sits on the Votes to pass row unless the page already carries the team's count. */
  /* A bill from another session (m.cat, its ArkLeg record) adds the record's own facts above them: where it stands,
     the session, the sponsor, the filing day, the kind, its versions and amendments and the official PDF (the path
     under the title draws its stages, so the college desk's stage rail is not drawn again here) */
  const catFacts = (m) => {
    const c = m.cat, b = m.bill;
    if (!c) return "";
    const st = b.stage || {};
    const row = (k, v, src) => `<div><dt data-ui>${esc(k)}</dt><dd${tag(src || b.ref)}>${v}</dd></div>`;
    const verb = st.state === "law" ? " bl-verb--add" : st.state === "dead" ? " bl-verb--rep" : "";
    return row("Where it stands", `<span class="bl-verb${verb}">${esc(st.text || "Filed")}</span>`, st.src) +
      (b.session_words ? row("Session", esc(b.session_words)) : "") +
      (b.sponsor ? row("Sponsor", esc(b.sponsor)) : "") +
      (b.filed ? row("Filed", esc(stopDate(`${b.filed}T12:00:00-05:00`))) : "") +
      row("Kind", esc(`${b.chamber_name} ${b.kind_word || "bill"}`)) +
      (b.version_count ? row("Versions", esc(String(b.version_count))) : "") +
      row("Amendments", esc(String(b.amendment_count || 0))) +
      (b.official_pdf ? row("Official record", `<a href="${esc(b.official_pdf)}" target="_blank" rel="noopener">Official PDF</a>`) : "");
  };
  ui.billRecord = (m) => {
    const rows = ui.billThresholds(m.cat || m.bill, { count: !(m.count && can("whip")) });
    const facts = catFacts(m);
    if (!rows && !facts) return "";
    return `<section class="bill-sec bill-rec" aria-labelledby="bill-rec-h">` +
      `<div class="bill-sec-h"><h2 class="sg-sec" id="bill-rec-h" data-ui>The record</h2></div>` +
      `<dl class="bill-fact-dl bill-rec-dl">${facts}${rows}</dl></section>`;
  };
  /* SG.ui.billThresholds(bill, {cls}): Votes to pass on each floor, and the separate roll call an emergency clause needs,
     as <dl> rows for a bill's record. The rule is SG.lane.count.billThreshold, the one the Count page reads. */
  const VTP_CUE = {
    majority: "Simple majority · art. 5, § 22",
    "three-fourths": "Three-fourths appropriation · art. 5, § 39",
    carve: "Majority (art. 5, § 39 carve-out)",
    "two-thirds": "Separate two-thirds vote · amend. 7",
  };
  /* SG.lane.bill.countHref(bill): the count the bill's Votes to pass opens, #/count/<session:bill> with the chamber of
     the record's count when there is one. A plan without Count gets the upgrade page it would land on; a reader who can
     never open Count gets null */
  L.countHref = (bill) => {
    const key = String((bill && (bill.key || bill.ref)) || "").replace(/^bill:/, "");
    const num = key.split(":").pop();
    if (!num) return null;
    const C = SG.lane && SG.lane.count;
    const here = (bill.session || key.split(":")[0]) === ((SG.db && SG.db.session) || {}).code;
    const av = here && C && typeof C.available === "function" ? db(() => C.available(), []).find((x) => x.bill === num) : null;
    const href = `#/count/${encodeURIComponent(key)}${av ? `?chamber=${av.ch}` : ""}`;
    const F = SG.features;
    if (!F || typeof F.routeAllowed !== "function" || F.routeAllowed(href)) return href;
    const to = typeof F.redirectFor === "function" ? db(() => F.redirectFor(href), null) : null;
    return to && /^#\/upgrade/.test(to) ? to : null;
  };
  ui.billThresholds = (bill, o = {}) => {
    const C = SG.lane && SG.lane.count;
    const t = C && typeof C.billThreshold === "function" ? db(() => C.billThreshold(bill), null) : null;
    if (!t || !t.pass) return "";
    const cls = `${o.cls ? `${o.cls} ` : ""}bill-vtp`;
    const rec = t.from === "record" ? ids(bill.src) : [];
    const go = o.count === false ? null : L.countHref(bill);
    const goA = go ? `<a class="bill-vtp-go" href="${esc(go)}" data-ui data-k="vtp:count">Open count</a>` : "";
    const row = (k, x, cue, src, key, link) => `<div class="${cls}" data-vtp="${key}"><dt data-ui>${k}</dt>` +
      `<dd${tag(src, rec)}><span class="bill-vtp-top"><span class="bill-vtp-n">${x.H} House · ${x.S} Senate</span>${link || ""}</span><span class="bill-vtp-cue">${esc(cue)}</span></dd></div>`;
    const kind = t.carve ? "carve" : t.pass.key;
    return row("Votes to pass", t.pass, VTP_CUE[kind], t.carve ? "derived:threshold-approp" : t.pass.src, kind, goA) +
      (t.ec ? row("Emergency clause", t.ec, VTP_CUE["two-thirds"], t.ec.src, "emergency") : "");
  };
  ui.billHearings = (m) => {
    const hs = L.hearings(m);
    if (!hs.length) return "";
    const row = (h) => {
      const go = h.status !== "upcoming" && h.route && allow(h.route);
      const href = go ? `${h.route}${h.t != null ? `?t=${h.t}` : ""}` : null;
      const state = ui.agendaState ? ui.agendaState(h, h.whatSrc) : "";
      const what = h.def ? `<span class="bill-hr-what">${state}</span>`
        : `<span class="bill-hr-what"${tag(h.whatSrc)}>${esc(h.what)}${h.pulled ? state : ""}</span>`;
      const inner = `<span class="bill-hr-when"${tag(h.src)}>${esc(ui.nbTime(SG.time.when(h.at)))}</span>` +
        `<span class="bill-hr-t"${tag(h.src)}>${esc(h.title)}</span>` + what +
        (go ? `<span class="bill-hr-go" data-ui>${h.t != null ? "Open at this bill" : "Open meeting"}${ui.icon("chev-r", "bill-chev")}</span>` : `<span class="bill-hr-go" data-ui>Not started</span>`);
      return go ? `<li><a class="bill-hr" href="${esc(href)}" data-k="row:hr:${esc(h.id)}">${inner}</a></li>` : `<li><div class="bill-hr" data-state="${h.def ? "deferred" : "upcoming"}" data-k="row:hr:${esc(h.id)}">${inner}</div></li>`;
    };
    return `<section class="bill-sec bill-hrs" aria-labelledby="bill-hrs-h">` +
      `<div class="bill-sec-h"><h2 class="sg-sec" id="bill-hrs-h" data-ui>Hearings</h2></div><ol class="bill-hr-list">${hs.map(row).join("")}</ol></section>`;
  };
  ui.billFiscalImpacts = (rows) => {
    if (!rows?.length) return "";
    const filing = (a) => {
      const at = /^\d{4}-\d{2}-\d{2}$/.test(a.posted_at) ? SG.time.at(a.posted_at, "12:00:00") : a.posted_at;
      const date = at ? `<time datetime="${esc(a.posted_at)}">${esc(shortDate(at))}</time>` : "";
      const meta = [a.agency && esc(a.agency), date].filter(Boolean).join(" · ");
      return `<li class="bill-filing"${genAttr(a.src)}>` +
        (a.title ? `<p class="bill-filing-title">${esc(a.title)}</p>` : "") +
        (a.cost_summary ? `<strong class="bill-filing-cost">${esc(a.cost_summary)}</strong>` : "") +
        (meta ? `<p class="bill-filing-meta">${meta}</p>` : "") +
        (a.pdf_url ? `<a class="sg-btn sg-btn--secondary bill-filing-pdf" href="${esc(a.pdf_url)}" target="_blank" rel="noopener">${ui.icon("doc")}Official PDF</a>` : "") +
        (ids(a.src).some(id => P()[id]?.kind === "generated") ? ui.genMark() : "") + "</li>";
    };
    return `<section class="bill-sec bill-fiscal" aria-label="Fiscal impact"><div class="bill-sec-h"><h2 class="sg-sec" data-ui>Fiscal impact</h2></div><ul>${rows.map(filing).join("")}</ul></section>`;
  };

  /* ---------- committee votes (F-123, platform B-08) ----------
     What each committee did with the bill, read from its hearing's transcript (SG.db bill.committee_actions): the
     committee and day, the motion and how it came out, the vote ("8-2", "Voice vote") with the members who voted no, and
     Watch moment, which opens the hearing video at the second the motion came up. Every value cites the action's
     sources and the transcript segments it was read from; a row whose sources are generated carries the Generated
     mark. No rows, no section. */
  const CA_TONE = { passed: "yea", failed: "nay", deferred: "muted", other: "muted" };
  L.committeeActions = (m) => (m && m.bill && Array.isArray(m.bill.committee_actions) ? m.bill.committee_actions : []);
  ui.billCommitteeActions = (m) => {
    const xs = L.committeeActions(m);
    if (!xs.length) return "";
    const row = (a) => {
      const all = ids(a.src, a.cited_segs);
      const gen = all.some((i) => (P()[i] || {}).kind === "generated");
      const at = gen ? genAttr(all) : tag(all);
      const day = a.date ? shortDate(SG.time.at(a.date, "12:00:00")) : "";
      const head = `<p class="bill-ca-h"><span class="bill-ca-c"${at}>${esc(a.committee || "Committee")}</span>` +
        (day ? `<span class="bill-ca-d"${at}>${esc(day)}</span>` : "") + `</p>`;
      const out = `<span class="bill-ca-o sg-status-dot sg-status-dot--${CA_TONE[a.outcome] || "muted"}" data-ca-outcome="${esc(a.outcome)}"${at}>${esc(a.label)}</span>`;
      const vote = a.vote ? `<span class="bill-ca-v" data-ca-vote${at}>${esc(a.vote.text)}</span>` : "";
      const nays = a.named_nays.length
        ? `<p class="bill-ca-n" data-ca-nays${at}><span class="bill-ca-nk">No:</span> ${a.named_nays.map((p) => p.route && allow(p.route) ? `<a href="${esc(p.route)}"${(p.src || []).length ? tag(all, p.src) : ""}>${esc(p.name)}</a>` : esc(p.name)).join(", ")}</p>`
        : "";
      const go = a.route && allow(a.route)
        ? `<a class="bill-ca-go" href="${esc(a.route)}" data-ca-watch${at}>${ui.icon("play", "bill-ca-gi")}<span>Watch moment</span></a>` : "";
      return `<li class="bill-ca" data-ca="${esc(a.id)}" data-k="row:ca:${esc(a.id)}">${head}<p class="bill-ca-r">${out}${vote}</p>${nays}` +
        `<div class="bill-ca-f">${go}${gen ? ui.genMark() : ""}${srcBtn(all)}</div></li>`;
    };
    return `<section class="bill-sec bill-cas" aria-labelledby="bill-cas-h" data-mark-scope>` +
      `<div class="bill-sec-h"><h2 class="sg-sec" id="bill-cas-h" data-ui>Committee votes</h2></div><ol class="bill-ca-list">${xs.map(row).join("")}</ol></section>`;
  };

  /* ---------- Code sections amended vs. passing cross-references (F-124, W109-B) ----------
     SG.ui.billCodes(bill, {level, sub}): partitions Arkansas Code citations strictly into:
     - Operative edits (amends, adds, repeals, enacts): rendered prominently under "Code sections amended"
       (or "Code sections changed" when adds/repeals/enacts without amends).
     - Passing cross-references (references, null, or any non-operative verb): kept out of operative chips and
       placed in a collapsed-by-default W107 disclosure ("Also mentions (N)").
     A bill with only passing references renders only the collapsed disclosure with no "Code sections amended" heading.
     Every chip opens #/search?q=<section>&scope=bills and carries its provenance (data-src). No citations, no section. */
  const CODE_SHOW = 8;
  const OPERATIVE_VERBS = new Set(["amends", "adds", "repeals", "enacts"]);
  const codeOpen = new Set();
  const codeMentionsOpen = new Set();
  const codeBillKey = (bill) => String((bill && (bill.key || bill.ref || bill.label)) || bill || "").replace(/^bill:/, "");
  const codeNormRows = (bill) => {
    const k = codeBillKey(bill);
    const cat = typeof bill === "object" && bill && Array.isArray(bill.code_citations) && bill.code_citations.length
      ? bill
      : (k && BBL() && typeof BBL().get === "function" ? db(() => BBL().get(k), null) : null);
    const given = cat && Array.isArray(cat.code_citations) && cat.code_citations.length ? cat.code_citations : null;
    if (!given) return db(() => SG.db.codeCitations(bill), []) || [];
    const fallbackSrc = ids(bill && bill.src, bill && bill.ref, cat && cat.src, k ? `bill:${k}` : null).filter((i) => P()[i]);
    const by = new Map();
    for (const r of given) {
      if (!r || typeof r !== "object") continue;
      let t = r.title != null ? String(r.title).trim() : "";
      let ch = r.chapter != null ? String(r.chapter).trim() : "";
      let baseSec = null;
      let sub = r.subsection != null ? String(r.subsection).trim() : "";
      const rawSec = r.section != null ? String(r.section).trim() : "";
      if (t && ch) {
        if (!/^[1-9]\d{0,3}$/.test(t) || +t > 28 || !/^[1-9]\d{0,3}$/.test(ch)) continue;
        if (rawSec) {
          const m = /^([1-9]\d{0,3})((?:\([a-zA-Z0-9-]+\))*)$/.exec(rawSec);
          if (!m) continue;
          baseSec = m[1];
          if (m[2]) sub = m[2];
        }
      } else {
        const raw = String(r.cite || r.citation || r.key || rawSec || "").trim();
        const mSec = /(\d{1,2})-(\d{1,3})-(\d{1,4})((?:\([a-zA-Z0-9-]+\))*)/.exec(raw);
        const mCh = !mSec ? /(\d{1,2})-(\d{1,3})\b/.exec(raw) : null;
        if (mSec) {
          t = mSec[1]; ch = mSec[2]; baseSec = mSec[3];
          if (mSec[4]) sub = mSec[4];
        } else if (mCh) {
          t = mCh[1]; ch = mCh[2];
        } else continue;
        if (+t > 28) continue;
      }
      if (sub && !/^\(/.test(sub)) sub = `(${sub})`;
      const baseKey = baseSec ? `${t}-${ch}-${baseSec}` : `${t}-${ch}`;
      const key = baseSec ? `${baseKey}${sub}` : baseKey;
      const cite = baseSec ? `§ ${key}` : `Title ${t}, Chapter ${ch}`;
      const verb = String(r.action_verb || "").trim().toLowerCase() || null;
      const rSrc = ids(r.src).filter((i) => P()[i]);
      const src = rSrc.length ? rSrc : fallbackSrc;
      const prev = by.get(key);
      if (!prev) {
        by.set(key, { title: t, chapter: ch, section: baseSec, subsection: sub || null, action_verb: verb, key, q: baseKey, cite, src, from: "record" });
      } else {
        if (!OPERATIVE_VERBS.has(prev.action_verb) && OPERATIVE_VERBS.has(verb)) prev.action_verb = verb;
        else if (!prev.action_verb && verb) prev.action_verb = verb;
        prev.src = ids(prev.src, src);
      }
    }
    return [...by.values()];
  };
  ui.billCodes = (bill, o = {}) => {
    const xs = codeNormRows(bill);
    if (!xs.length) return "";
    const operative = [];
    const opKeys = new Set();
    for (const c of xs) {
      const v = String((c && c.action_verb) || "").toLowerCase();
      if (OPERATIVE_VERBS.has(v)) {
        operative.push({ ...c, action_verb: v });
        opKeys.add(c.key);
      }
    }
    const mentions = xs.filter((c) => c && !OPERATIVE_VERBS.has(String(c.action_verb || "").toLowerCase()) && !opKeys.has(c.key));
    if (!operative.length && !mentions.length) return "";
    const k = codeBillKey(bill);
    const open = codeOpen.has(k);
    const h = o.level === 3 ? "h3" : "h2";
    const nb = (s) => String(s).replace(/ /g, "\u00a0");
    const opChip = (c, i) => `<li class="bill-code"${i >= CODE_SHOW && !open ? " hidden" : ""}>` +
      `<a class="bill-code-a" href="#/search?q=${encodeURIComponent(c.q)}&amp;scope=bills" data-code="${esc(c.key)}" data-code-kind="operative"${tag(c.src)}>` +
      `<span class="bill-code-c">${esc(nb(c.cite))}</span><span class="bill-code-v">${esc(c.action_verb)}</span></a></li>`;
    const refChip = (c) => `<li class="bill-code bill-code--ref">` +
      `<a class="bill-code-a bill-code-a--ref" href="#/search?q=${encodeURIComponent(c.q)}&amp;scope=bills" data-code="${esc(c.key)}" data-code-kind="reference"${tag(c.src)}>` +
      `<span class="bill-code-c">${esc(nb(c.cite))}</span></a></li>`;
    let opHTML = "";
    if (operative.length) {
      const hasAmends = operative.some((c) => c.action_verb === "amends");
      const heading = hasAmends ? "Code sections amended" : "Code sections changed";
      const rest = operative.length - CODE_SHOW;
      const more = rest > 0 && !open ? `<button type="button" class="bill-code-more" data-code-more="${esc(k)}" aria-expanded="false" data-ui>Show ${rest} more</button>` : "";
      opHTML = `<div class="bill-sec-h"><${h} class="${o.sub ? "bill-codes-h3" : "sg-sec"}" id="bill-codes-h" data-ui>${heading}</${h}></div>` +
        `<ul class="bill-code-list" id="bill-codes-l" data-code-operative-list>${operative.map(opChip).join("")}</ul>${more}`;
    }
    const safeId = `bill-codes-mentions-${k.replace(/[^a-zA-Z0-9_-]/g, "-") || "cur"}`;
    const mentionsHTML = mentions.length
      ? ui.disclosure({
          id: safeId,
          title: `Also mentions (${mentions.length})`,
          body: `<ul class="bill-code-list bill-code-list--mentions" data-code-mentions-list>${mentions.map(refChip).join("")}</ul>`,
          open: codeMentionsOpen.has(k),
          cls: "bill-code-mentions",
          summaryAttrs: `data-code-mentions-toggle="${esc(k)}"`,
          attrs: `data-code-mentions="${esc(k)}"`,
        })
      : "";
    const ariaAttr = operative.length ? 'aria-labelledby="bill-codes-h"' : 'aria-label="Code sections mentioned"';
    const cls = `bill-sec bill-codes${o.sub ? " bill-codes--sub" : ""}${!operative.length ? " bill-codes--mentions-only" : ""}`;
    return `<section class="${cls}" ${ariaAttr} data-codes="${esc(k)}">${opHTML}${mentionsHTML}</section>`;
  };
  if (!window.__sgBillCodesBound) {
    window.__sgBillCodesBound = true;
    document.addEventListener("click", (e) => {
      const mt = e.target && e.target.closest ? e.target.closest("[data-code-mentions-toggle]") : null;
      if (mt) {
        const key = mt.getAttribute("data-code-mentions-toggle");
        const item = mt.closest(".sg-acc-item");
        queueMicrotask(() => {
          if (!item || !key) return;
          if (item.getAttribute("data-open") === "true") codeMentionsOpen.add(key);
          else codeMentionsOpen.delete(key);
        });
        return;
      }
      const b = e.target && e.target.closest ? e.target.closest("[data-code-more]") : null;
      if (!b) return;
      e.preventDefault();
      codeOpen.add(b.getAttribute("data-code-more"));
      const sec = b.closest(".bill-codes");
      const shown = sec ? [...sec.querySelectorAll(".bill-code[hidden]")] : [];
      shown.forEach((li) => { li.hidden = false; });
      b.remove();
      const a = shown[0] && shown[0].querySelector("a");
      if (a) try { a.focus({ preventScroll: true }); } catch (x) { /* detached */ }
    });
  }

  ui.billStakeholders = (record, { level = 2 } = {}) => {
    const rows = SG.db.impactedStakeholders(record);
    const h = level === 3 ? "h3" : "h2";
    const title = "Likely impacted stakeholders &amp; registered lobbyists";
    const row = (person, i) => {
      const marks = uniq(person.src.map(id => P()[id]?.kind)).filter(k => k === "demo" || k === "generated");
      const cue = { code: person.citation, subject: person.subject, witness: person.committee, registry: "Lobbyist registry" }[person.matched_via];
      const role = person.kind[0].toUpperCase() + person.kind.slice(1);
      return `<li class="bill-stk-row"${genAttr(person.src)}${i >= 5 ? " hidden" : ""}>` +
        `<div class="bill-stk-name"><strong>${esc(ui.keepLast(person.name))}</strong>${marks.map(k => ui.flag(k, { inline: true })).join("")}</div>` +
        `<span class="bill-stk-role">${esc(role)}</span>` +
        (cue ? `<span class="bill-stk-cue">${esc(cue)}</span>` : "") +
        (person.clients.length ? `<span class="bill-stk-clients">Clients: ${esc(person.clients.join(", "))}</span>` : "") + "</li>";
    };
    const rest = rows.length - 5;
    return `<section class="bill-stakeholders"><${h} class="${level === 3 ? "bill-stk-subheading" : "sg-sec"}" data-ui>${title}</${h}>` +
      (rows.length ? `<ul class="bill-stk-list">${rows.map(row).join("")}</ul>` :
        '<p class="bill-stk-empty" data-ui>No matches yet.</p>') +
      (rest > 0 ? `<button type="button" class="bill-code-more" data-stakeholders-more="${rest}" aria-expanded="false" data-ui>Show ${rest} more</button>` : "") + "</section>";
  };
  document.addEventListener("click", event => {
    const btn = event.target.closest?.("[data-stakeholders-more]");
    if (!btn) return;
    const open = btn.getAttribute("aria-expanded") !== "true";
    btn.closest(".bill-stakeholders").querySelectorAll(".bill-stk-row:nth-child(n+6)").forEach(li => { li.hidden = !open; });
    btn.setAttribute("aria-expanded", String(open));
    btn.textContent = open ? "Show fewer" : `Show ${btn.dataset.stakeholdersMore} more`;
  });

  /* ---------- kit entries: real records at the kit's clock ---------- */
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    const hb = () => db(() => L.model("HB1001"), null);
    const sb = () => db(() => L.model("SB1"), null);
    const page = (html) => `<div class="bill bill-kit">${html}</div>`;
    kit.add({ id: "bill-id", group: "Blocks", name: "Bill title block", frame: "phone",
      helper: "SG.ui.billId(model) · the page's first line (rule 44), then the status line in SG.ui.billNow",
      variants: ["\"HB1001 · Income tax cut\": the record's label and plain title", "SB1 the same"],
      demo: () => { const a = hb(), b = sb(); return page((a ? ui.billId(a) : "") + (b ? ui.billId(b) : "")); } });
    kit.add({ id: "bill-next", group: "Blocks", name: "Bill next step", frame: "phone",
      helper: "SG.ui.billNext(model) · SG.lane.bill.nextStep(model): the rail's last panel",
      variants: ["SG.say next when a floor is scheduled", "else the record's next stop (\"Senate vote\" on the floor, \"To the Governor\")"],
      demo: () => { const a = hb(), b = sb(); return page((a ? ui.billNext(a) : "") + (b ? ui.billNext(b) : "")); } });
    kit.add({ id: "bill-head", group: "Blocks", name: "Bill head", frame: "phone",
      helper: "SG.ui.billHead(model, {level, bar}) · SG.ui.billActs(model, {level, more}) · SG.lane.bill.model(id) · Back is SG.shell.back(\"#/today\") in the phone header",
      variants: ["number, chamber and twin from the record", "plain title and the subtitle in sentence case", "team name (demo)", "Follow, Read the text, more"],
      demo: () => { const m = hb(); return page(m ? ui.billHead(m) : ""); } });
    kit.add({ id: "bill-stakeholders", group: "Blocks", name: "Likely impacted stakeholders & registered lobbyists", frame: "phone",
      helper: "SG.ui.billStakeholders(billOrDraft) · SG.db.impactedStakeholders(billOrDraft)",
      variants: ["Hearing witnesses", "Registered lobbyists and clients", "Demo matches"],
      demo: () => page(ui.billStakeholders("HB1001")) });
    kit.add({ id: "bill-codes", group: "Blocks", name: "Code sections amended", frame: "phone",
      helper: "SG.ui.billCodes(bill, {level, sub}) · SG.db.codeCitations(bill) · SG.db.billsByCode(q): operative edits prominently; passing references in collapsed Also mentions",
      variants: ["operative sections HB1001 amends and adds to, read from its text", "passing cross-references collapsed in Also mentions", "none: no section"],
      demo: () => page(ui.billCodes("HB1001")) });
    kit.add({ id: "bill-now", group: "Blocks", name: "Bill now card", frame: "phone",
      helper: "SG.ui.billNow(model, {fresh, quiet}) · SG.ui.billLamps(vote, {needed, moved, layout, animate, lit}) · SG.lane.bill.head(model) · SG.lane.bill.rollOrder(members)",
      variants: ["on the floor now, with the room still and the clock", "result: lamps lit in roll order, the expected line under it", "waiting: next meeting and the last vote"],
      demo: () => {
        const a = hb(), b = sb();
        const hv = db(() => SG.db.vote("vote:ae1513dd-0c06-4fd7-80f1-116d2baec5a9"), null);
        return page((a ? ui.billNow(a) : "") + (b ? ui.billNow(b) : "") + (hv ? `<div class="bill-kit-arc">${ui.billLamps(hv, { needed: 51 })}</div>` : ""));
      } });
    kit.add({ id: "bill-stage", group: "Blocks", name: "Where it stands", frame: "phone",
      helper: "SG.ui.billStage(model) · SG.lane.bill.stops(model) · SG.lane.bill.days(model)",
      variants: ["done stops in the calm dot with tally and date", "the floor stop live in teal", "the next stop ringed", "day bars lit by recorded steps"],
      demo: () => { const a = hb(), b = sb(); return page((a ? ui.billStage(a) : "") + (b ? ui.billStage(b) : "")); } });
    kit.add({ id: "bill-count", group: "Blocks", name: "Bill count card", frame: "phone",
      helper: "SG.ui.billCount(model, {where}) · SG.lane.bill.started(model) · SG.lane.bill.needed(bill, chamber)",
      variants: ["open: tally strip with the notch at votes needed", "rail: the arc", "not started: Start a count", "closed: expected against voted"],
      demo: () => { const a = hb(), b = sb(); return page((a ? ui.billCount(a, { where: "inline" }) + ui.billCount(a, { where: "rail" }) : "") + (b ? ui.billCount(b, { where: "rail" }) : "")); } });
    kit.add({ id: "bill-summary", group: "Blocks", name: "What it does", frame: "phone",
      helper: "SG.ui.billSummary(model) · SG.lane.bill.summary(model) · SG.lane.bill.figures(model)",
      variants: ["generated sentence, marked and cited", "rates from the bill text"],
      demo: () => { const a = hb(); return page(a ? ui.billSummary(a) : ""); } });
    kit.add({ id: "bill-sponsors", group: "Blocks", name: "Sponsors", frame: "phone",
      helper: "SG.ui.billSponsors(model) · SG.lane.bill.person(slug)",
      variants: ["lead and primary sponsors with portraits", "every sponsor by chamber"],
      demo: () => { const a = hb(); return page(a ? ui.billSponsors(a) : ""); } });
    kit.add({ id: "bill-thread", group: "Blocks", name: "Bill timeline", frame: "phone",
      helper: "SG.ui.billThread(model)",
      variants: ["oldest first, by day", "time and sources on every row", "confirmed quotes open Watch", "live or next as the last row"],
      demo: () => { const a = hb(); return page(a ? ui.billThread(a) : ""); } });
    kit.add({ id: "bill-rollcalls", group: "Blocks", name: "Roll calls", frame: "phone",
      helper: "SG.ui.billRollCalls(model, {open}) · SG.ui.billRollCall(vote, {open, needed})",
      variants: ["five positions", "strip with the notch at votes needed", "names by position", "?vote= opens one"],
      demo: () => { const a = hb(); return page(a ? ui.billRollCalls(a, { open: "ae1513dd-0c06-4fd7-80f1-116d2baec5a9" }) : ""); } });
    kit.add({ id: "bill-thresholds", group: "Blocks", name: "Votes to pass", frame: "phone",
      helper: "SG.ui.billThresholds(bill, {cls, count}) · SG.ui.billRecord(model) · SG.lane.bill.countHref(bill) · SG.lane.count.billThreshold(bill): rows for a bill's record, Open count on Votes to pass",
      variants: ["majority, 51 House · 18 Senate", "appropriation, 75 House · 27 Senate", "education, highway or debt appropriation by majority", "emergency clause, 67 House · 24 Senate"],
      demo: () => {
        const B = SG.lane && SG.lane.bills;
        const get = (k) => db(() => B.get(k), null);
        const a = hb();
        const rows = [a && a.bill, get("2026F:HB1018"), get("2026F:HB1005"), get("2027R:SB6")].filter(Boolean).map((b) => ui.billThresholds(b)).join("");
        return page(`<dl class="bill-fact-dl">${rows}</dl>` + (a ? ui.billRecord(a) : ""));
      } });
    kit.add({ id: "bill-follow", group: "Blocks", name: "Follow and the text", frame: "phone",
      helper: "SG.ui.billFollow(ref, level, {name}) · SG.lane.bill.docText(model, version) on a document canvas (SG.doc.canvas), dressed by SG.lane.bill.dressText · SG.lane.bill.readerHost({m, bb, anchor}) for the reader",
      variants: ["All / Major / Off", "the text on a canvas: caption, printed line numbers, underline and strike, page breaks"],
      demo: (host) => {
        const a = hb();
        if (!a) return "";
        host.innerHTML = page(`<div class="bill-kit-pop">${ui.billFollow(a.bill.ref, "All", { name: a.bill.label })}</div><div class="bill-tx"></div>`);
        db(() => L.inlineText(host.querySelector(".bill-tx"), { m: () => a }), null);
        return undefined;
      } });
  }
})();
