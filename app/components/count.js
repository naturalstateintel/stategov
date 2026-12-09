/* count lane components: the team's working count on one bill in one chamber (the Whip app shows the same count on its own site).
   Positions come only from the public record (a recorded vote on the twin bill, sponsorship), each with
   its source. Whose marks, holders and notes they are depends on the model's mode: a firm with the Whip reads and writes
   its counts on the Whip service (core/whipapi.js, mode "whip"), so the Whip app and Count show the same count; a reader
   signed in without it keeps their own marks on this device ("own"); signed out, the demo team's carry the Demo mark ("demo").
   SG.lane.count builds the model from SG.db.count and SG.db.team; SG.ui.count* draw its parts;
   SG.kit shows each part on the master sheet. Holders and member notes share the people lane's store
   keys (people_assign, people_notes), so a legislator page and a count show the same holder. */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui, esc = SG.esc;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const lane = (SG.lane = SG.lane || {});
  const L = (lane.count = lane.count || {});
  const store = SG.store;
  // Keep provisional leans separate because the service has no conditional bulk write.
  const whipLeans = new Map();
  const leanScope = tracker => [SG.account?.id, SG.account?.org, tracker?.id].join("|");
  const db = (fn, d) => { try { const v = fn(); return v == null ? d : v; } catch (e) { return d; } };
  const ids = (...xs) => ui.ids(...xs);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const msOf = (x) => SG.time.ms(x);
  const now = () => SG.clock.now();
  const past = (at) => at != null && msOf(at) <= now();
  const when = (at) => SG.time.when(at);
  /* rule 49 and 52: the record's date reads "Tue, May 5" (data's one format); month and day stay whole */
  const dateFix = (t) => String(t || "").replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?=(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) )/g, "$1, ").replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2})\b/g, "$1\u00a0$2");
  /* a member's name as the member page shows it: the display name without the title ("Fredrick Love", not "Fredrick J. Love") */
  const nm = (m) => String((m && (m.display_name || m.name)) || "").replace(/^(Sen\.|Rep\.)\s+/, "");
  L.nameOf = nm;

  L.TEAM = "count:2026S1:HB1001:S";
  /* marks, rules, started counts and a catalog count's notes are keyed by the count's ref ("count:2027R:SB6:S"): session,
     bill and chamber, so 2027R:SB1 never shares a mark with 2026S1:SB1 */
  const K = (L.KEY = { marks: "count_marks", rule: "count_rule", add: "count_add", assign: "people_assign", notes: "people_notes", seeded: "count_seeded", cnotes: "count_notes", com: "count_com" });
  const OWEN = "demo:teammate-owen", JUNE = "demo:teammate-june", NADIA = "demo:teammate-nadia";

  /* the committee that sent each bill to the floor, and that step in the record */
  const STEPS = {
    "count:2026S1:HB1001:S": { committee: "senate-revenue-tax", action: "action:2026S1:HB1001:2026-05-05T15:31:24Z:C6", at: "2026-05-05T10:31:24-05:00" },
    "count:2026S1:SB1:H": { committee: "house-revenue-taxation", action: "action:2026S1:SB1:2026-05-05T18:51:44Z:C1", at: "2026-05-05T13:51:44-05:00" },
  };

  /* the demo team's marks. Every seeded mark confirms the member's public record: "committee" marks each
     committee member whose recorded vote on the twin bill is a yes or a no, "carry" copies committee marks
     onto unasked floor rows. The last Senate seed lands during the replay (a teammate's mark arriving). */
  const SEEDS = {
    "count:2026S1:HB1001:S": {
      started: true,
      events: [
        { tab: "committee", who: "committee", by: OWEN, at: "2026-05-05T10:05:00-05:00" },
        { tab: "floor", how: "carry", by: OWEN, at: "2026-05-05T10:41:00-05:00" },
        { tab: "floor", who: ["sen-alan-clark", "sen-jane-english", "sen-blake-johnson"], pos: "yes", by: OWEN, at: "2026-05-05T15:20:00-05:00" },
        { tab: "floor", who: ["sen-greg-leding", "sen-fredrick-love"], pos: "no", by: NADIA, at: "2026-05-05T17:10:00-05:00" },
        { tab: "floor", who: ["sen-ben-gilmore"], pos: "yes", by: OWEN, at: "2026-05-06T09:14:30-05:00" },
      ],
      holds: { [NADIA]: ["sen-greg-leding", "sen-fredrick-love", "sen-clarke-tucker", "sen-terry-rice", "sen-bryan-king"] },
      holdAt: "2026-05-05T17:10:00-05:00",
    },
    "count:2026S1:SB1:H": {
      started: false,
      events: [{ tab: "committee", who: "committee", by: JUNE, at: "2026-05-05T13:20:00-05:00" }],
      holds: {},
    },
  };
  /* a signed-in reader (SG.account) has no demo team: no seeded marks, holders or teammates. The count is theirs alone */
  const own = !!SG.account;
  if (own) Object.keys(SEEDS).forEach((k) => delete SEEDS[k]);
  L.LIVE_SEED = { ref: L.TEAM, slug: "sen-ben-gilmore", at: "2026-05-06T09:14:30-05:00" };

  L.parse = (ref) => { const m = /^count:([^:]+):([^:]+):([SH])$/.exec(ref || ""); return m ? { session: m[1], bill: m[2], ch: m[3] } : null; };
  L.refOf = (bill, ch) => `count:2026S1:${bill}:${ch}`;

  /* the demo holders: written once through SG.db.team (sg1:people_assign, by "seed"), so the count, the legislator
     page and Team name the same teammate; a pick already in the store is kept */
  const seedHolds = () => {
    try {
      if (own || store.get(K.seeded, 0)) return;
      const T = db(() => SG.db.team, null) || {};
      Object.keys(SEEDS).forEach((ref) => {
        const x = L.parse(ref), c = x && db(() => SG.db.count(x.bill, x.ch), null), hs = SEEDS[ref].holds || {};
        if (!c) return;
        Object.keys(hs).forEach((tid) => hs[tid].forEach((slug) => {
          const m = (c.members || []).find((y) => y.slug === slug);
          const all = store.get(K.assign, {}) || {};
          if (!m || !m.id || all[m.id]) return;
          const rec = { teammate: tid, at: SEEDS[ref].holdAt, by: "seed", src: [tid] };
          if (typeof T.assign === "function") T.assign(m, tid, rec);
          else { all[m.id] = rec; store.set(K.assign, all); }
        }));
      });
      store.set(K.seeded, 1);
    } catch (e) { /* storage blocked: holders fall back to each teammate's beat */ }
  };
  seedHolds();

  /* ---------- model ---------- */
  const SUFFIX = /^(?:jr|sr|ii|iii|iv)\.?$/i;
  const lastName = (m) => (m.last_name ? String(m.last_name) : String(m.name || "").split(/\s+/).filter((w) => !SUFFIX.test(w.replace(/,$/, ""))).pop() || "").toLowerCase();
  /* the record does not carry the clerk's call order; lamps light alphabetically by last name */
  L.rollOrder = (members) => (lane.bill && lane.bill.rollOrder ? lane.bill.rollOrder(members)
    : [...(members || [])].sort((a, b) => lastName(a).localeCompare(lastName(b)) || String(a.name || "").localeCompare(String(b.name || ""))));

  /* ---------- the team's count on the Whip service (core/whipapi.js) ----------
     When the reader's firm has the Whip, the count is the firm's tracker there: the same marks, holders and member notes
     the Whip app shows, read and written through SG.whip. The public record (expected votes, the roll call) still comes from
     the data when the data has this bill in this session; otherwise the members come from the Whip's roster. */
  const RULE_OF = { simple_majority: "majority", two_thirds: "two-thirds", three_fourths: "three-fourths" };
  const KIND_OF = { majority: "simple_majority", "two-thirds": "two_thirds", "three-fourths": "three_fourths" };
  const whipOn = () => !!(SG.whip && SG.whip.active());
  const initialsOf = (name) => {
    const w = String(name || "").replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
    return ((w[0] || "")[0] || "").concat((w.length > 1 ? w[w.length - 1][0] : (w[0] || "")[1]) || "").toUpperCase();
  };
  const mateOf = (W, u) => ({ id: u.user_id, name: u.name || u.email || "A teammate", initials: initialsOf(u.name || u.email), role: "", src: ids(W.memberSrc(u.user_id)) });
  const sessionOfRef = (ref) => (/^count:([^:]+):/.exec(ref || "") || [])[1] || null;
  /* a member the data does not carry, named from the Whip's roster */
  const personOfWhip = (W, e, ch) => {
    const l = e.legislator || {}, name = String(l.full_name || "Member");
    const ch2 = l.chamber || ch;
    return { id: W.legislatorSrc(e.legislator_id), legislator_id: e.legislator_id, name, display_name: name.replace(/ +/g, " "),
      last_name: name.split(/\s+/).filter((w) => !SUFFIX.test(w.replace(/,$/, ""))).pop() || name, chamber: ch2, district: l.district,
      district_label: l.district ? `${ch2 === "S" ? "Senate" : "House"} District ${l.district}` : "", route: null, portrait: null,
      src: ids(W.legislatorSrc(e.legislator_id)) };
  };
  const whipModel = (W, bill, ch, session) => {
    const x = W.forBill(bill, ch, session);
    const c0 = db(() => SG.db.count(bill, ch), null);
    const recSes = c0 ? sessionOfRef(c0.ref) : null;
    /* the record's count only when it is this bill in this session (HB1 in one session is not HB1 in the next) */
    const rec = c0 && Array.isArray(c0.members) && c0.members.length && (x ? x.session === recSes : !session || session === recSes) ? c0 : null;
    if (!x && !rec) return null;
    const me0 = W.me();
    const mates = W.members().map((u) => mateOf(W, u));
    const me = me0 ? mates.find((t) => t.id === me0.id) || mateOf(W, { user_id: me0.id, name: me0.name, email: me0.email }) : null;
    const mate = (id) => mates.find((t) => t.id === id) || null;
    const fl = x && x.floor, cm = x && x.committee;
    const ft = fl && fl.tracker, ct = cm && cm.tracker;
    const ses = x ? x.session : recSes;
    const tsrc = (t) => (t ? W.trackerSrc(t.id) : null);
    const people = new Map((db(() => SG.db.people({ chamber: ch }), []) || []).map((p) => [p.legislator_id, p]));
    let members;
    if (rec) members = rec.members;
    else {
      const seen = new Map();
      const add = (e) => { if (!seen.has(e.legislator_id)) seen.set(e.legislator_id, people.get(e.legislator_id) || personOfWhip(W, e, ch)); };
      if (fl && fl.roster) fl.roster.forEach(add);
      else if (!fl) people.forEach((p, id) => seen.set(id, p));
      if (cm && cm.roster) cm.roster.forEach(add);
      members = L.rollOrder([...seen.values()]);
    }
    const onWhipCom = new Set(cm && cm.roster ? cm.roster.map((e) => e.legislator_id) : []);
    const step = rec ? STEPS[rec.ref] || null : null;
    const recCom = step ? db(() => SG.db.committee(step.committee), null) : null;
    const roles = new Map(((recCom && recCom.roster) || []).map((r) => [r.legislator_id, r.role || "member"]));
    /* committee counts are made in the Whip: with none, this bill has no committee tab rows here */
    const com = ct ? { name: ct.committee_name || "Committee", short: ct.committee_name || "Committee", src: ids(tsrc(ct), recCom && recCom.src) } : recCom;
    const rows = members.map((m) => ({ m, key: m.legislator_id || `vacant-${m.district}`, vacant: !!m.vacant, onCom: !!(ct && m.legislator_id && onWhipCom.has(m.legislator_id)), role: roles.get(m.legislator_id) || null }));
    const bySlug = new Map(rows.filter((r) => r.m.slug).map((r) => [r.m.slug, r]));
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const res = rec && rec.result && rec.result.vote ? rec.result : null;
    let actual = new Map();
    if (res) { const v = db(() => SG.db.vote(res.vote.id), null); actual = new Map(((v && v.members) || []).map((y) => [y.legislator_id, y])); }
    const moved = new Map(((res && res.moved) || []).filter((y) => y.expected !== y.actual).map((y) => [y.legislator_id, y]));

    /* the marks as the Whip holds them now: the latest per member and tracker (the Whip keeps the full history) */
    const marks = { floor: new Map(), committee: new Map() }, hist = new Map(), log = [], evs = [];
    const roster = { floor: new Map(), committee: new Map() };
    [["floor", fl], ["committee", cm]].forEach(([tab, t]) => (t && t.roster ? t.roster : []).forEach((e) => {
      roster[tab].set(e.legislator_id, e);
      if (!e.position || e.position === "not_asked" || !byKey.has(e.legislator_id)) return;
      const mk = { pos: e.position, by: e.set_by, at: e.set_at, how: e.origin === "carry_over" ? "carry" : "set", mine: !!(me && e.set_by === me.id) };
      marks[tab].set(e.legislator_id, mk);
      evs.push({ tab, key: e.legislator_id, ...mk });
    }));
    const provisional = ft && whipLeans.get(leanScope(ft));
    provisional?.forEach((lean, key) => {
      const entry = roster.floor.get(key);
      if (!entry || marks.floor.has(key) || entry.set_at !== lean.previous) {
        provisional.delete(key);
        return;
      }
      marks.floor.set(key, lean);
      hist.set(key, [{ tab: "floor", ...lean }]);
    });
    evs.sort((a, b) => msOf(a.at) - msOf(b.at));
    evs.forEach((e) => {
      if (!hist.has(e.key)) hist.set(e.key, []);
      hist.get(e.key).push({ tab: e.tab, pos: e.pos, by: e.by, at: e.at, how: e.how, mine: e.mine });
      const kind = e.how === "carry" ? "carry" : "set", pos = kind === "carry" ? null : e.pos;
      const same = log.find((y) => y.kind === kind && y.by === e.by && y.at === e.at && y.tab === e.tab && y.pos === pos);
      if (same) same.keys.push(e.key); else log.push({ kind, by: e.by, at: e.at, tab: e.tab, pos, mine: e.mine, keys: [e.key] });
    });

    const rth = (rec && rec.threshold) || {};
    const seats = rec ? rth.seats || rec.members.length : ft && ft.tally ? ft.tally.roster_size : rows.filter((r) => !r.vacant).length;
    const rule = ft ? RULE_OF[ft.threshold_kind] || "majority" : "majority";
    const needed = ft && ft.tally && ft.tally.need != null ? ft.tally.need : rth.needed != null ? rth.needed : Math.floor(seats / 2) + 1;
    const th = rec ? rth : { seats, needed, rule: "majority", src: ids(tsrc(ft)) };
    const c = rec || { ref: `count:${ses}:${bill}:${ch}`, bill, chamber: ch, chamber_name: ch === "S" ? "Senate" : "House", bill_ref: null,
      members, totals: null, threshold: th, src: ids(tsrc(ft), tsrc(ct)), synthetic: true };
    const billRec = rec ? db(() => SG.db.bill(rec.bill), null) : { title_plain: (ft || ct || {}).bill_title || "" };
    const notes = new Map();
    (x ? x.notes : []).forEach((n) => notes.set(n.id, n));
    return {
      mode: "whip", c, team: {}, mates, me, mate, seed: { started: !!ft, events: [], holds: {} }, step, com, rows, comRows: rows.filter((r) => r.onCom),
      byKey, bySlug, res, actual, moved, marks, hist, log, started: !!ft, th, seats, rule, needed,
      needSrc: ft ? ids(tsrc(ft)) : ids(th.src), teamSrc: ids(tsrc(ft), tsrc(ct), mates.map((t) => t.src)), bill: billRec, ref: c.ref, session: ses,
      comNeeded: ct && ct.tally && ct.tally.need != null ? ct.tally.need : null,
      whip: { floor: ft || null, committee: ct || null, roster, notes: [...notes.values()], billId: x ? x.bill_substrate_id : null },
      whipIds: [ft && ft.id, ct && ct.id].filter(Boolean),
      loading: !!((fl && !fl.roster) || (cm && !cm.roster)),
    };
  };

  /* ---------- any Arkansas bill in the catalog (SG.lane.bills) ----------
     A bill the record has no count for is counted on the chamber's sitting members (SG.db.people), in roll order, against
     the rule SG.lane.count.billThreshold reads for it. Its ref names the session ("count:2027R:SB6:S"). */
  /* "2027R:SB6", "bill:2027R:SB6" or a bare "SB6" */
  L.split = (raw) => {
    const p = String(raw || "").replace(/^bill:/, "").split(":");
    const bill = String(p.pop() || "").toUpperCase().replace(/\s+/g, "");
    return { bill, session: p.length ? p[p.length - 1] || null : null };
  };
  /* the record's count only when it is this bill in this session */
  const recordCount = (bill, ch, session) => {
    const c = db(() => SG.db.count(bill, ch), null);
    if (!c || !Array.isArray(c.members) || !c.members.length) return null;
    return !session || sessionOfRef(c.ref) === session ? c : null;
  };
  const catBill = (bill, session) => {
    const B = lane.bills;
    if (!bill || !B || typeof B.get !== "function") return null;
    const b = db(() => B.get(session ? `${session}:${bill}` : bill), null);
    return b && b.id && b.key && L.billThreshold(b) ? b : null;
  };
  /* the chamber a bill starts in: the record's, else its number (SB, SJR, SR in the Senate) */
  L.originOf = (b) => (b && (b.chamber === "S" || b.chamber === "H") ? b.chamber : /^S/.test(String((b && b.id) || "")) ? "S" : "H");
  /* the chamber a count opens in without ?chamber=: the record's count (HB1001 in the Senate), else where a catalog bill starts */
  L.chamberFor = (raw, session0) => {
    const x = L.split(raw), session = session0 || x.session, other = /^HB/.test(x.bill) ? "S" : "H";
    if (recordCount(x.bill, other, session) || recordCount(x.bill, other === "S" ? "H" : "S", session)) return other;
    const b = catBill(x.bill, session);
    return b ? L.originOf(b) : other;
  };
  const catalogCount = (bill, ch, session) => {
    const b = catBill(bill, session);
    if (!b) return null;
    const members = L.rollOrder((db(() => SG.db.people({ chamber: ch }), []) || []).filter((m) => m && m.legislator_id));
    if (!members.length) return null;
    const ar = L.billThreshold(b), ses = b.session || session;
    return { ref: `count:${ses}:${b.id}:${ch}`, key: b.key, session: ses, bill: b.id, chamber: ch, chamber_name: ch === "S" ? "Senate" : "House",
      bill_ref: `bill:${b.key}`, members, totals: null, threshold: { seats: SEATS[ch], needed: ar.pass[ch], rule: ar.kind, src: ids(ar.pass.src) },
      src: ids(b.src, `bill:${b.key}`), synthetic: true, catalog: true, ar, record: b };
  };

  /* ---------- a catalog count's committee ----------
     The committee a catalog bill is counted in: the one the reader picked for this count's ref ("count:2027R:SB6:S"), else
     the one its record names (a sponsor like "Joint Budget Committee" on 2026F:HB1018). Its members are the posted roster
     (SG.db.committee) who sit in this chamber, and it passes by a majority of them. */
  const comWords = (s) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/\bcommittees?\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  const allComs = () => (db(() => SG.db.committees(), []) || []).filter((x) => x && x.slug);
  /* the chamber's standing committees ("Senate Judiciary"), by name; a subcommittee is a part of one, not a place a bill is counted */
  L.comChoices = (ch) => allComs().filter((x) => x.chamber === ch && new RegExp(`^${ch === "S" ? "Senate" : "House"} `).test(x.short || "") && !/subcom/i.test(`${x.name || ""} ${x.short || ""}`))
    .sort((a, b) => String(a.short).localeCompare(String(b.short)));
  L.comMatch = (b, ch) => {
    const want = [b && b.committee, b && b.referred_to, b && b.sponsor].map(comWords).filter(Boolean);
    if (!want.length) return null;
    const hit = allComs().find((x) => (x.chamber === ch || x.chamber === "J") && want.some((w) => w === comWords(x.short) || w === comWords(x.name)));
    return hit ? hit.slug : null;
  };
  L.comPicked = (ref) => ((store.get(K.com, {}) || {})[ref]) || null;
  L.setCom = (M, slug) => {
    const all = store.get(K.com, {}) || {};
    all[M.ref] = slug || "";
    store.set(K.com, all);
    SG.emit("count:change", { ref: M.ref, com: slug || null });
  };
  const catalogCom = (c) => {
    const saved = store.get(K.com, {}) || {}, picked = L.comPicked(c.ref);
    /* "" is the reader's choice of no committee: the record's match does not come back */
    const slug = Object.prototype.hasOwnProperty.call(saved, c.ref) ? saved[c.ref] : L.comMatch(c.record, c.chamber);
    const full = slug ? db(() => SG.db.committee(slug), null) : null;
    if (!full) return null;
    const here = new Set(c.members.map((m) => m.legislator_id));
    const roster = (full.roster || []).filter((r) => r.legislator_id && here.has(r.legislator_id));
    return roster.length ? { ...full, roster, picked: !!picked } : null;
  };

  /* SG.lane.count.model(bill, chamber, session?): the Whip's count when the firm has the Whip, else the record's count
     with the demo team (signed out) or the reader's own marks on this device (signed in); a catalog bill the record
     does not count is counted on the chamber's members. bill may name its session ("2027R:SB6") */
  L.model = (bill0, ch, session0) => {
    const xb = L.split(bill0), bill = xb.bill, session = session0 || xb.session;
    if (whipOn()) { const W = whipModel(SG.whip, bill, ch, session); if (W) return W; }
    const c = recordCount(bill, ch, session) || catalogCount(bill, ch, session);
    if (!c) return null;
    const team = db(() => SG.db.team, null) || {};
    const mates = team.teammates || [];
    const me = team.me || null;
    const mate = (id) => mates.find((t) => t.id === id) || null;
    const seed = SEEDS[c.ref] || { started: false, events: [], holds: {} };
    const step = STEPS[c.ref] || null;
    const com = step ? db(() => SG.db.committee(step.committee), null) : c.catalog ? catalogCom(c) : null;
    const roles = new Map(((com && com.roster) || []).map((r) => [r.legislator_id, r.role || "member"]));
    const rows = c.members.map((m) => ({ m, key: m.legislator_id || `vacant-${m.district}`, vacant: !!m.vacant, onCom: roles.has(m.legislator_id), role: roles.get(m.legislator_id) || null }));
    const bySlug = new Map(rows.filter((r) => r.m.slug).map((r) => [r.m.slug, r]));
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const res = c.result && c.result.vote ? c.result : null;
    let actual = new Map();
    if (res) { const v = db(() => SG.db.vote(res.vote.id), null); actual = new Map(((v && v.members) || []).map((x) => [x.legislator_id, x])); }
    const moved = new Map(((res && res.moved) || []).filter((x) => x.expected !== x.actual).map((x) => [x.legislator_id, x]));

    /* events: the seeds that have happened by the clock, then the reader's own (also clock-bound) */
    const evs = [];
    (seed.events || []).forEach((e) => {
      if (!past(e.at)) return;
      if (e.how === "carry") { evs.push({ tab: "floor", how: "carry", by: e.by, at: e.at }); return; }
      const list = e.who === "committee" ? rows.filter((r) => r.onCom && (r.m.pos === "yes" || r.m.pos === "no")) : (e.who || []).map((s) => bySlug.get(s)).filter(Boolean);
      list.forEach((r) => evs.push({ tab: e.tab, key: r.key, pos: e.pos || r.m.pos, by: e.by, at: e.at, how: "set" }));
    });
    const mine = (((store.get(K.marks, {}) || {})[c.ref]) || []).filter((e) => past(e.at));
    mine.forEach((e) => evs.push({ ...e, by: me ? me.id : NADIA, mine: true }));
    evs.forEach((e, i) => { e.n = i; });
    evs.sort((a, b) => msOf(a.at) - msOf(b.at) || a.n - b.n);

    const marks = { floor: new Map(), committee: new Map() };
    const hist = new Map();
    const log = [];
    const push = (key, e) => { if (!hist.has(key)) hist.set(key, []); hist.get(key).push(e); };
    const logAdd = (e, keys) => {
      const same = log.find((x) => x.kind === e.kind && x.by === e.by && x.at === e.at && x.tab === e.tab && x.pos === e.pos && x.mine === e.mine);
      if (same) same.keys.push(...keys);
      else log.push({ ...e, keys: [...keys] });
    };
    evs.forEach((e) => {
      if (e.how === "carry") {
        const got = [];
        marks.committee.forEach((mk, key) => {
          if (marks.floor.has(key) || !mk.pos) return;
          const x = { pos: mk.pos, by: e.by, at: e.at, how: "carry", mine: !!e.mine };
          marks.floor.set(key, x); push(key, { tab: "floor", ...x }); got.push(key);
        });
        if (got.length) logAdd({ kind: "carry", by: e.by, at: e.at, tab: "floor", pos: null, mine: !!e.mine }, got);
        return;
      }
      if (!e.key || !marks[e.tab]) return;
      if (e.pos) marks[e.tab].set(e.key, { pos: e.pos, by: e.by, at: e.at, how: e.how || "set", mine: !!e.mine, seedId: e.seedId });
      else marks[e.tab].delete(e.key);
      push(e.key, { tab: e.tab, pos: e.pos || null, by: e.by, at: e.at, how: e.pos ? "set" : "clear", mine: !!e.mine });
      logAdd({ kind: e.pos ? "set" : "clear", by: e.by, at: e.at, tab: e.tab, pos: e.pos || null, mine: !!e.mine }, [e.key]);
    });

    const add = store.get(K.add, []) || [];
    const started = !!seed.started || add.includes(c.ref) || add.includes(c.bill_ref) || mine.some((e) => e.tab === "floor");
    const th = c.threshold || {};
    const seats = th.seats || c.members.length;
    const picked = (store.get(K.rule, {}) || {})[c.ref];
    let rule, needed, needSrc, billRec;
    if (c.catalog) {
      /* a catalog bill: the rule its record or title reads, the number art. 8's seats give; a rule picked by hand wins */
      const ar = c.ar;
      rule = AR[picked] ? picked : ar.kind;
      needed = rule === ar.kind ? ar.pass[c.chamber] : AR[rule].n(seats);
      needSrc = ids(rule === ar.kind ? ar.pass.src : AR[rule].src, c.src);
      const B = lane.bills;
      billRec = { ...c.record, title_plain: (B && typeof B.title === "function" ? db(() => B.title(c.record), "") : "") || c.record.title || "" };
    } else {
      rule = picked || L.arRule({ bill: db(() => SG.db.bill(c.bill), null), c, com, comRows: [] }).kind;
      needed = rule === "two-thirds" ? Math.ceil((seats * 2) / 3) : rule === "three-fourths" ? Math.ceil((seats * 3) / 4) : th.needed;
      /* each rule's number cites its own reading of the constitution; the majority is the record's threshold */
      const RULE_SRC = { "two-thirds": "derived:threshold-two-thirds", "three-fourths": "derived:threshold-three-fourths" };
      needSrc = RULE_SRC[rule] && ids(RULE_SRC[rule]).length ? ids(RULE_SRC[rule], c.src) : ids(th.src);
      billRec = db(() => SG.db.bill(c.bill), null);
    }
    const teamSrc = ids(c.src, mates.map((t) => t.src));
    return {
      mode: own ? "own" : "demo",
      c, team, mates, me, mate, seed, step, com, rows, comRows: rows.filter((r) => r.onCom), byKey, bySlug, res, actual, moved,
      marks, hist, log, started, th, seats, rule, needed, needSrc, teamSrc, bill: billRec, ref: c.ref,
      session: c.session || sessionOfRef(c.ref), catalog: !!c.catalog,
    };
  };

  /* ---------- Arkansas passage thresholds (Ark. Const. art. 5 and amendments 7 and 19; the Joint Rules for committees) ----------
     The rule a bill needs, read from its record's vote_thresholds when the record carries them, else from its title and
     subjects: an appropriation needs three-fourths of each house (education, highways and debt service pass by majority);
     an emergency clause is a separate two-thirds roll call; everything else a majority. Seats are the ones art. 8 sets */
  const SEATS = { H: 100, S: 35 };
  const AR = {
    majority: { label: "Simple majority", cite: "Ark. Const. art. 5, \u00a7 22", src: "derived:threshold-majority", n: (x) => Math.floor(x / 2) + 1 },
    "three-fourths": { label: "Three-fourths, appropriation", cite: "Ark. Const. art. 5, \u00a7 39; amend. 19", src: "derived:threshold-approp", n: (x) => Math.ceil((x * 3) / 4) },
    "two-thirds": { label: "Two-thirds, emergency clause", cite: "Ark. Const. art. 5, \u00a7 1; amend. 7", src: "derived:threshold-two-thirds", n: (x) => Math.ceil((x * 2) / 3) },
  };
  const PROV = {
    "derived:threshold-approp": { kind: "derived", title: "Three-fourths vote on an appropriation", from: ["doc:ar-constitution-2025"],
      method: "Art. 5, \u00a7 39 (amend. 19) asks for three-fourths of the members elected to each house to make an appropriation, with exceptions that include education, highways, and paying the state's just debts. Read as three-fourths of the seats art. 8 sets for each chamber, rounded up: 75 of 100 representatives and 27 of 35 senators. Whether a bill is an appropriation is read from its record, else its title." },
    "derived:threshold-committee": { kind: "derived", title: "Committee majority", from: [],
      method: "A committee reports a bill with a majority of its members. Read as half the committee's posted roster, plus one." },
  };
  const prov = () => { const P = (window.__PROV__ = window.__PROV__ || {}); Object.keys(PROV).forEach((k) => { if (!P[k]) P[k] = PROV[k]; }); };
  /* a committee's majority from its posted roster (N members: N / 2 rounded down, plus one) */
  L.comMajority = (M) => {
    const n = (M.com && Array.isArray(M.com.roster) && M.com.roster.length) || M.comRows.length;
    return n ? Math.floor(n / 2) + 1 : null;
  };
  /* the rule read from a list of a bill's records (the first vote_thresholds wins, else titles and subjects) */
  const ruleOf = (recs) => {
    prov();
    const vt = recs.map((x) => x.vote_thresholds).find((x) => x && typeof x === "object") || null;
    const words = recs.map((x) => [x.title, x.title_plain, ...(Array.isArray(x.subjects) ? x.subjects : [])].filter(Boolean).join(" ")).join(" ");
    const vtKind = vt && String(vt.passage || vt.rule || vt.kind || "").toLowerCase();
    const approp = vt && vtKind ? /three|3\/4|approp/.test(vtKind) : recs.some((x) => x.approp) || /\bappropriat/i.test(words);
    const emergency = vt && vt.emergency_clause != null ? !!vt.emergency_clause : recs.some((x) => x.emergency_clause || x.emergency) || /declar\w* an emergency|emergency clause/i.test(words);
    const carve = approp && !(vt && vtKind) && /\b(school|education|highway|debt|bond)/i.test(words);
    const kind = approp && !carve ? "three-fourths" : "majority";
    const per = (k) => ({ ...AR[k], key: k, H: AR[k].n(SEATS.H), S: AR[k].n(SEATS.S) });
    const pass = per(kind);
    if (vt && Number.isInteger(vt.house)) pass.H = vt.house;
    if (vt && Number.isInteger(vt.senate)) pass.S = vt.senate;
    return { kind, approp, carve, emergency, pass, ec: emergency ? per("two-thirds") : null, from: vt ? "record" : "title" };
  };
  L.arRule = (M) => {
    /* a catalog count's bill number is not the replay's bill: its facts are its own record's */
    const recs = [M.bill, db(() => SG.lane.bills.get(M.c.bill_ref), null), M.c.catalog ? null : db(() => SG.db.billFacts(M.c.bill), null)].filter((x) => x && typeof x === "object");
    const n = (M.com && Array.isArray(M.com.roster) && M.com.roster.length) || 0;
    return { ...ruleOf(recs),
      com: n ? { n, needed: Math.floor(n / 2) + 1, src: ids(M.com.src, "derived:threshold-committee") } : null };
  };
  /* SG.lane.count.billThreshold(bill): the votes an Arkansas bill needs on each floor, by the same rule as the Count page.
     Takes a replay bill (SG.db), a catalog bill (SG.lane.bills) or a platform record carrying vote_thresholds; null for a
     bill from another state. { kind, approp, carve, emergency, from, pass: {H, S, label, cite, src}, ec: {H, S, ...} | null } */
  L.billThreshold = (bill) => {
    if (!bill || typeof bill !== "object") return null;
    const st = String(bill.jurisdiction || "AR").trim().toUpperCase();
    if (st !== "AR" && st !== "ARKANSAS") return null;
    const key = bill.key || bill.ref || bill.id;
    const cat = !bill.vote_thresholds && key ? db(() => SG.lane.bills.get(key), null) : null;
    /* a replay record names its title title_official */
    const off = !bill.title && bill.title_official ? { title: bill.title_official } : null;
    return ruleOf([bill, cat, off].filter((x, i) => x && typeof x === "object" && (i === 0 || x !== bill)));
  };

  /* yes, maybe, no and not asked among the rows of a tab; needed only on the floor */
  L.tally = (M, tab) => {
    const list = tab === "committee" ? M.comRows : M.rows.filter((r) => !r.vacant);
    const mk = M.marks[tab];
    const t = { yes: 0, maybe: 0, no: 0, none: 0, members: list.length, vacant: M.rows.filter((r) => r.vacant).length };
    list.forEach((r) => { const x = mk.get(r.key); t[x ? x.pos : "none"]++; });
    t.needed = tab === "committee" ? (M.comNeeded != null ? M.comNeeded : L.comMajority(M)) : M.needed;
    t.short = t.needed != null ? Math.max(0, t.needed - t.yes) : null;
    t.has = t.needed != null && t.yes >= t.needed;
    return t;
  };

  /* who holds a member: SG.db.team (the viewer's pick, else the teammate whose beat is the chamber), the same store
     and rule the legislator page reads; the people lane, then a local rule, only on a data layer without it */
  const personOf = (r) => ({ id: r.m.id, chamber: r.m.chamber, legislator_id: r.m.legislator_id, slug: r.m.slug, name: r.m.name });
  const teamDb = () => db(() => SG.db.team, null) || {};
  /* on the Whip, who holds a member is the roster's assigned teammate (the floor count's, else the committee's) */
  const whipEntry = (M, key) => M.whip.roster.floor.get(key) || M.whip.roster.committee.get(key) || null;
  const whipHolder = (M, r) => {
    const e = whipEntry(M, r.key), uid = e && e.assigned_user_id;
    if (!uid) return null;
    const t = M.mate(uid) || { id: uid, name: "A teammate", initials: "", src: [] };
    return { teammate: t, how: "set", src: ids(t.src) };
  };
  L.holder = (M, r) => {
    if (!r || r.vacant) return null;
    if (M.mode === "whip") return whipHolder(M, r);
    const p = personOf(r), P = lane.people, T = teamDb();
    if (typeof T.assignee === "function") return db(() => T.assignee(p), null);
    if (P && typeof P.assignee === "function") return db(() => P.assignee(p), null);
    const pick = (store.get(K.assign, {}) || {})[p.id];
    if (pick && pick.teammate && past(pick.at)) { const t = M.mate(pick.teammate); if (t) return { teammate: t, how: "set", at: pick.at, src: ids(t.src) }; }
    const beat = p.chamber === "S" ? "Senate" : p.chamber === "H" ? "House" : null;
    const t = M.mates.find((x) => x.role === beat);
    return t ? { teammate: t, how: "beat", src: ids(t.src) } : null;
  };
  L.isMine = (M, r) => { const h = L.holder(M, r); return !!(h && h.teammate && M.me && h.teammate.id === M.me.id); };
  L.assign = (M, r, id) => {
    if (M.mode === "whip") {
      /* Undo puts back each count's own holder */
      const was = SG.whip.holders(M.whipIds, r.key);
      SG.whip.assign(M.whipIds, r.key, id || null);
      return { whip: true, was };
    }
    const p = personOf(r), P = lane.people, T = teamDb();
    if (typeof T.assign === "function") return T.assign(p, id);
    if (P && typeof P.assign === "function") return P.assign(p, id);
    const all = store.get(K.assign, {}) || {}, prev = all[p.id] || null;
    if (id) all[p.id] = { teammate: id, at: new Date(now()).toISOString() }; else delete all[p.id];
    store.set(K.assign, all); SG.emit("people:team", { ref: p.id });
    return prev;
  };
  L.restoreAssign = (M, r, prev) => {
    if (M.mode === "whip") { ((prev && prev.was) || []).forEach(([tid, uid]) => SG.whip.assign([tid], r.key, uid)); return; }
    const p = personOf(r), P = lane.people, T = teamDb();
    if (typeof T.restoreAssign === "function") return T.restoreAssign(p, prev);
    if (P && typeof P.restoreAssign === "function") return P.restoreAssign(p, prev);
    const all = store.get(K.assign, {}) || {};
    if (prev) all[p.id] = prev; else delete all[p.id];
    store.set(K.assign, all); SG.emit("people:team", { ref: p.id });
  };

  /* notes: the team's notes on this bill, then the viewer's notes on the member (both demo) */
  /* on the Whip, notes on a member are the team's: everyone sees them, the author (or an admin) may delete */
  const whipNotes = (M, r) => (r ? M.whip.notes.filter((n) => n.legislator_id === r.key) : [])
    .map((n) => {
      const by = M.mate(n.author_user_id) || { id: n.author_user_id, name: n.author_name || "A teammate", initials: initialsOf(n.author_name), src: [] };
      return { id: n.id, at: n.created_at, text: n.body, by, src: ids(SG.whip.noteSrc(n.id)), mine: !!(M.me && n.author_user_id === M.me.id), canDelete: !!n.can_delete };
    }).sort((a, b) => msOf(b.at) - msOf(a.at));
  /* a catalog count keeps the reader's notes on its own ref, so a note on SB1 in 2027R never shows on SB1 in 2026S1 */
  const cnotesOf = (M) => ((store.get(K.cnotes, {}) || {})[M.ref]) || {};
  L.notes = (M, r) => {
    if (M.mode === "whip") return whipNotes(M, r);
    const team = (M.team.notes || []).filter((n) => n.on === M.c.bill_ref && past(n.at))
      .map((n) => ({ id: n.id, at: n.at, text: n.text, by: M.mate(n.by), src: ids(n.src), mine: false }));
    const own = r ? ((M.c.catalog ? cnotesOf(M) : store.get(K.notes, {}) || {})[r.m.id] || []).filter((n) => past(n.at))
      .map((n) => ({ id: n.id, at: n.at, text: n.text, by: M.me, src: ids(M.me && M.me.src), mine: true, canDelete: true })) : [];
    return [...own, ...team].sort((a, b) => msOf(b.at) - msOf(a.at));
  };
  /* the viewer's own notes on one member (demo, this device), newest first */
  L.memberNotes = (M, r) => (r && !r.vacant ? L.notes(M, r).filter((n) => M.mode === "whip" || n.mine) : []);
  /* the Notes section: every note the viewer left on a member of this count, then the team's notes on the bill */
  L.allNotes = (M) => {
    const own = [];
    M.rows.forEach((r) => { if (!r.vacant) L.memberNotes(M, r).forEach((n) => own.push({ ...n, row: r })); });
    return [...own, ...L.notes(M, null)].sort((a, b) => msOf(b.at) - msOf(a.at));
  };
  /* on the Whip a note is saved on the count of the tab it was written on when the member is on it, else the other
     count; it resolves with the saved note */
  L.addNote = (M, r, text, tab) => {
    if (M.mode === "whip") {
      const t = String(text || "").trim().slice(0, 2000);
      const on = (k) => (M.whip.roster[k].has(r.key) && M.whip[k] ? M.whip[k].id : null);
      const tid = tab === "committee" ? on("committee") || on("floor") : on("floor") || on("committee");
      return t && tid ? SG.whip.addNote(tid, r.key, t) : Promise.resolve(null);
    }
    const P = lane.people, p = personOf(r);
    if (M.c.catalog) {
      const t = String(text || "").trim().slice(0, 280);
      if (!t) return null;
      const all = store.get(K.cnotes, {}) || {}, mine = all[M.ref] || {}, list = mine[p.id] || [];
      const n = { id: `note-${now()}-${list.length}`, text: t, at: new Date(now()).toISOString() };
      all[M.ref] = { ...mine, [p.id]: [...list, n] }; store.set(K.cnotes, all);
      SG.emit("count:change", { ref: M.ref, note: true });
      return n;
    }
    if (P && typeof P.addNote === "function") return P.addNote(p, text);
    const t = String(text || "").trim().slice(0, 280);
    if (!t) return null;
    const all = store.get(K.notes, {}) || {}, list = all[p.id] || [];
    const n = { id: `note-${now()}-${list.length}`, text: t, at: new Date(now()).toISOString() };
    all[p.id] = [...list, n]; store.set(K.notes, all); SG.emit("people:team", { ref: p.id });
    return n;
  };
  L.removeNote = (M, r, id) => {
    if (M.mode === "whip") return SG.whip.removeNote(id);
    const P = lane.people, p = personOf(r);
    if (M.c.catalog) {
      const all = store.get(K.cnotes, {}) || {}, mine = all[M.ref] || {};
      all[M.ref] = { ...mine, [p.id]: (mine[p.id] || []).filter((n) => n.id !== id) }; store.set(K.cnotes, all);
      SG.emit("count:change", { ref: M.ref, note: true });
      return;
    }
    if (P && typeof P.removeNote === "function") return P.removeNote(p, id);
    const all = store.get(K.notes, {}) || {};
    all[p.id] = (all[p.id] || []).filter((n) => n.id !== id); store.set(K.notes, all); SG.emit("people:team", { ref: p.id });
  };

  /* the reader's marks: appended events stamped with the clock */
  L.setMark = (M, key, tab, pos) => {
    if (M.mode === "whip") {
      const t = tab === "committee" ? M.whip.committee : M.whip.floor;
      const lean = tab === "floor" && whipLeans.get(leanScope(t))?.delete(key);
      if (t && (pos || !lean)) SG.whip.mark(t.id, key, pos || "not_asked");
      SG.emit("count:change", { ref: M.ref, key, tab, pos });
      return;
    }
    const all = store.get(K.marks, {}) || {};
    const list = all[M.ref] || [];
    list.push({ tab, key, pos: pos || null, at: new Date(now()).toISOString(), how: pos ? "set" : "clear" });
    all[M.ref] = list; store.set(K.marks, all);
    SG.emit("count:change", { ref: M.ref, key, tab, pos });
  };
  L.seedEarlier = (M, earlier) => {
    const keys = earlier.members.filter(m => !M.marks.floor.has(m.legislator_id));
    if (M.mode === "whip") {
      const scope = leanScope(M.whip.floor);
      const leans = whipLeans.get(scope) || new Map();
      const batch = new Map();
      for (const m of keys) {
        const key = m.legislator_id, row = M.whip.roster.floor.get(key);
        if (!row || (row.position && row.position !== "not_asked")) continue;
        const lean = { pos: m.pos, by: M.me?.id, at: new Date(now()).toISOString(), how: "seed", previous: row.set_at };
        batch.set(key, lean);
        leans.set(key, lean);
      }
      whipLeans.set(scope, leans);
      return { count: batch.size, undo() {
        batch.forEach((lean, key) => { if (leans.get(key) === lean) leans.delete(key); });
      } };
    }
    const seedId = crypto.randomUUID(), at = new Date(now()).toISOString();
    const all = store.get(K.marks, {}) || {};
    all[M.ref] = [...(all[M.ref] || []), ...keys.map(m => ({
      tab: "floor", key: m.legislator_id, pos: m.pos, how: "seed", seedId, at,
    }))];
    store.set(K.marks, all);
    return { count: keys.length, undo(current) {
      const saved = store.get(K.marks, {}) || {};
      saved[current.ref] = (saved[current.ref] || []).filter(e => e.seedId !== seedId);
      store.set(K.marks, saved);
    } };
  };
  L.carry = (M) => {
    if (M.mode === "whip") {
      if (M.whip.floor && M.whip.committee) SG.whip.carry(M.whip.floor.id, M.whip.committee.id);
      SG.emit("count:change", { ref: M.ref, carry: true });
      return;
    }
    const all = store.get(K.marks, {}) || {};
    const list = all[M.ref] || [];
    list.push({ tab: "floor", how: "carry", at: new Date(now()).toISOString() });
    all[M.ref] = list; store.set(K.marks, all);
    SG.emit("count:change", { ref: M.ref, carry: true });
  };
  /* on the Whip, starting makes the floor count there; it resolves with the new count, or null when the Whip refused */
  L.start = (M, carry) => {
    if (M.mode === "whip") {
      return SG.whip.start({ bill: M.c.bill, chamber: M.c.chamber, session: M.session, billId: M.whip.billId,
        carryFrom: carry && M.whip.committee ? M.whip.committee.id : null }).then((t) => { SG.emit("count:change", { ref: M.ref, start: true }); return t; });
    }
    const add = store.get(K.add, []) || [];
    if (!add.includes(M.ref)) store.set(K.add, [...add, M.ref]);
    if (carry) L.carry(M); else SG.emit("count:change", { ref: M.ref, start: true });
  };
  L.setRule = (M, rule) => {
    if (M.mode === "whip") {
      if (M.whip.floor && KIND_OF[rule]) SG.whip.setRule(M.whip.floor.id, KIND_OF[rule]);
      SG.emit("count:change", { ref: M.ref, rule });
      return;
    }
    const all = store.get(K.rule, {}) || {};
    if (rule === "majority") delete all[M.ref]; else all[M.ref] = rule;
    store.set(K.rule, all);
    SG.emit("count:change", { ref: M.ref, rule });
  };
  /* committee marks the floor count does not have yet */
  L.carryable = (M) => { let n = 0; M.marks.committee.forEach((mk, key) => { if (mk.pos && !M.marks.floor.has(key)) n++; }); return n; };
  L.next = (pos) => (pos === "yes" ? "maybe" : pos === "maybe" ? "no" : pos === "no" ? null : "yes");

  /* ---------- words ---------- */
  /* position words come from the phrasebook (rule 35, one record); the map is the fallback when SG.say is absent */
  const POS0 = { yes: "Yes", maybe: "Maybe", no: "No", none: "Unmarked", excused: "Excused" };
  const posW = (p) => (SG.say && SG.say.text ? db(() => SG.say.text("position", p), "") : "") || POS0[p] || "";
  const POS = new Proxy(POS0, { get: (t, k) => (typeof k === "string" ? posW(k) : t[k]) });
  const VOTED = { yes: "Voted yes", no: "Voted no", excused: "Excused", not_voting: "Did not vote", present: "Voted present" };
  const ROLE = { chair: "Chair", vice_chair: "Vice chair", co_chair: "Co-chair", member: "Member" };
  const CH = { S: "Senate", H: "House" };
  const RULES = [{ value: "majority", label: "Majority" }, { value: "two-thirds", label: "Two-thirds" }, { value: "three-fourths", label: "Three-fourths" }];
  const RULE_WORD = { majority: "Majority", "two-thirds": "Two-thirds", "three-fourths": "Three-fourths" };
  /* the count's owner: the reader alone on this device ("own"), the firm's team on the Whip ("whip"), the demo team ("demo").
     A team count is Enterprise's: an organization's shared counts on the Whip (or more than one teammate there), or the demo
     team. Pro keeps a personal count, on the Whip or on this device, with no teammates to hold members */
  L.isTeam = (M) => {
    if (!M || M.mode === "own") return false;
    if (M.mode === "demo") return can("team");
    const org = !!db(() => SG.workspace.isOrg(), false);
    return (can("team") && org && db(() => SG.whip.scope(), "user") === "org") || M.mates.length > 1;
  };
  const solo = (M) => !L.isTeam(M);
  /* an organization viewer reads the organization's counts and changes none of them (core/sg.js SG.canWrite) */
  L.readOnly = (M) => !!M && M.mode === "whip" && L.isTeam(M) && !(SG.canWrite ? db(() => SG.canWrite(), true) : true);
  const roAttr = (M) => (L.readOnly(M) ? " disabled" : "");
  const demoFlag = (M) => (M.mode === "demo" ? ui.flag("demo") : "");
  const who = (M, t) => (t && M.me && t.id === M.me.id ? "you" : t ? t.name : "a teammate");
  const Who = (M, t) => { const w = who(M, t); return w.charAt(0).toUpperCase() + w.slice(1); };
  /* each teammate in their own hue (kit-ui's ui.initials) */
  const initials = (t) => (t ? (typeof ui.initials === "function" ? ui.initials(t) : `<span class="sg-initials"${tag(t.src)}>${esc(t.initials || "")}</span>`) : "");
  const comName = (M) => (M.com && (M.com.short || M.com.name_plain || M.com.name)) || "";
  L.basisShort = (M, r) => {
    const m = r.m, tb = M.c.twin_bill;
    if (r.vacant) return "Vacant seat";
    if (!tb) return "";
    if (m.via === "vote") return `Voted ${m.pos === "no" ? "no" : "yes"} on ${tb}`;
    if (m.via === "sponsorship") return `Cosponsor of ${tb}, did not vote`;
    return `Did not vote on ${tb}`;
  };
  const sponsorLines = (M, r) => {
    const out = [];
    (r.m.sponsor_of || []).forEach((b) => {
      const bill = db(() => SG.db.bill(b), null);
      const s = bill && (bill.sponsors || []).find((x) => x.legislator_id === r.m.legislator_id);
      if (!s) return;
      const lead = s.sponsor_type === "primary" && s.chamber === bill.chamber;
      /* one sponsor wording (rule 26): "Sponsor of HB1001 in the House", never "Lead sponsor" */
      const text = s.sponsor_type === "primary" ? `Sponsor of ${b}${CH[s.chamber] ? ` in the ${CH[s.chamber]}` : ""}` : `Cosponsor of ${b}`;
      out.push({ text, src: ids(s.src, bill.id) });
    });
    return out;
  };
  const ruleLine = (M) => {
    const r = M.rule;
    if (r === "majority") return `Majority: ${M.needed} of ${M.seats} seats`;
    return `${RULE_WORD[r]}: ${M.needed} of ${M.seats} seats`;
  };

  /* the one hemicycle (rule 12): SG.ui.rollCall draws the chamber's seats placed by the expected vote, the team's marks as pips
     inside the sockets and the expected vote as ghost rings on the seats nobody has asked; when the roll call lands it lights
     the same seats in call order, so nothing moves. A committee (no roll call) draws its members through SG.ui.hemicycle. */
  L.markMap = (M, tab = "floor") => {
    const out = {};
    M.marks[tab].forEach((x, key) => { const r = M.byKey.get(key); if (r && !r.vacant && x && x.pos) out[r.m.slug || r.m.legislator_id] = x.pos; });
    return out;
  };
  const seatsOnly = (M) => ({ id: `seats:${M.ref}`, at: "", members: M.rows.map((r) => r.m), src: [] });
  /* the seats nobody has marked, by the expected vote the ghost ring draws */
  const notAsked = (M, tab) => {
    const mk = M.marks[tab], g = { yes: 0, no: 0, other: 0 };
    (tab === "committee" ? M.comRows : M.rows).forEach((r) => { if (r.vacant || mk.get(r.key)) return; const p = r.m.pos; g[p === "yes" || p === "no" ? p : "other"]++; });
    return g;
  };
  const teamArc = (M, tab, t) => {
    const aria = `${t.yes} yes, ${t.maybe} maybe, ${t.no} no, ${t.none} unmarked${t.needed ? `, ${t.needed} needed` : ""}`;
    if (tab === "committee" || !ui.rollCall || M.c.synthetic) {
      const mk = M.marks[tab], list = tab === "committee" ? M.comRows : M.rows;
      const st = (r) => { const x = mk.get(r.key); return r.vacant ? "vacant" : !x ? "socket" : x.pos === "yes" ? "mark-yes" : x.pos === "no" ? "mark-no" : "maybe"; };
      const rank = { "mark-yes": 0, maybe: 1, socket: 2, "mark-no": 3, vacant: 4 };
      const seats = list.map((r) => ({ state: st(r), key: r.key })).sort((p, q) => rank[p.state] - rank[q.state]);
      return ui.hemicycle(seats, { label: aria, src: M.teamSrc, cls: "count-rc", needed: t.needed || null });
    }
    /* rule 48: the arc's own line is the card's one Expected line, where the landing turns it to the seats that moved */
    return ui.rollCall(seatsOnly(M), { count: M.c, marks: L.markMap(M, tab), needed: t.needed, neededSrc: M.needSrc, layout: "arc", state: "before", label: aria, cls: "count-rc" });
  };
  /* ---------- parts ---------- */
  /* header: the kit's page head. The kicker names whose count it is, the title the bill and chamber with the Demo flag,
     the plain title is the fact, and the votes-needed rule chip and the count's menu are the actions */
  /* a catalog count's session in words ("2027 regular session"), from the Bills catalog */
  const sessionWords = (M) => {
    const B = lane.bills, code = M.session;
    if (!code) return "";
    return (B && typeof B.sessionWords === "function" ? db(() => B.sessionWords(B.session(code), code), "") : "") || code;
  };
  /* House | Senate on a catalog count: the same bill counted on the other floor, each chamber with its own marks */
  L.chamberHref = (M, ch) => `#/count/${encodeURIComponent(M.c.key || M.c.bill)}?chamber=${ch}`;
  ui.countChambers = (M) => (M && M.c && M.c.catalog
    ? `<div class="count-ch" data-count-ch>${ui.seg([{ value: "H", label: "House" }, { value: "S", label: "Senate" }], M.c.chamber, { name: "count-ch", aria: "Chamber" })}</div>` : "");
  ui.countHead = (M, o = {}) => {
    const c = M.c;
    const ses = c.catalog ? sessionWords(M) : "";
    const facts = (ses ? `<span class="pg-fact"${tag(c.bill_ref, c.src)}>${esc(ses)}</span>` : "") +
      (M.bill && M.bill.title_plain ? `<span class="pg-fact"${tag(c.bill_ref)}>${esc(M.bill.title_plain)}</span>` : "");
    const fact = facts ? `<div class="pg-facts">${facts}</div>` : "";
    return `<header class="pg-head count-head"><div class="pg-head-t">` +
      `<p class="pg-kick"><span class="pg-kick-n" data-ui>${solo(M) ? "Your count" : "Team count"}</span>${L.readOnly(M) ? `<span class="count-ro" data-count-ro data-ui>View only</span>` : ""}</p>` +
      `<div class="pg-title-row"><h1 class="pg-title" data-nav-title${tag(c.bill_ref, c.src)}>${esc(c.bill)} in the ${esc(c.chamber_name)}</h1>${demoFlag(M)}</div>` +
      fact + `</div><div class="pg-acts">` + ui.countChambers(M) +
      `<button class="count-need" type="button" data-act="count-rule"${tag(M.needSrc)} aria-haspopup="dialog">` +
      /* rule 48: the card prints the needed number once, in the Expected line under the arc; the pill names the rule */
      `<span class="count-need-f" data-ui>Floor</span><span class="count-need-rule">${esc(RULE_WORD[M.rule])}</span>` +
      `${M.th.sitting != null && M.th.sitting < M.seats ? `<span class="count-need-r">${esc(M.th.sitting)}\u00a0sitting</span>` : ""}${ui.icon("chev-r")}</button>` +
      ui.button("Print whip sheet", { kind: "quiet", size: "s", icon: "report", act: "count-print", cls: "count-print", aria: "Print whip sheet" }) +
      (o.start === false || L.readOnly(M) ? "" : ui.button("Start a count", { kind: "secondary", size: "s", icon: "plus", act: "count-new", cls: "count-new", attrs: 'aria-haspopup="dialog"' })) +
      `<button class="sg-btn sg-btn--quiet sg-btn--icon sg-btn--s count-more" type="button" data-act="count-more" aria-haspopup="menu" aria-label="Count actions">${ui.icon("more")}</button>` +
      `</div></header>`;
  };
  /* W102C: "Start a count" on any count page and on #/count: one list of the bills a count can start on (the record's
     counts, then the newest session's pre-filed bills), with a search over number and title; each row opens that bill's
     count, where Start count is one press */
  const newChoices = () => {
    const out = [], seen = new Set(), B = lane.bills;
    const add = (key, id, ch, title, href, src) => { if (seen.has(href)) return; seen.add(href); out.push({ key, id, ch, title, href, src }); };
    L.available().forEach((o) => {
      const b = db(() => SG.db.bill(o.bill), null);
      add(o.bill, o.bill, o.ch, (b && (b.title_plain || b.title)) || "", `#/count/${encodeURIComponent(o.bill)}?chamber=${o.ch}`, b && b.id);
    });
    L.prefiled().forEach((p) => {
      const b = B && typeof B.get === "function" ? db(() => B.get(p.bill), null) : null;
      add(p.bill, p.id, p.ch, (b && B.title ? db(() => B.title(b), "") : "") || "", `#/count/${encodeURIComponent(p.bill)}?chamber=${p.ch}`, p.src);
    });
    return out;
  };
  ui.countNew = () => {
    const list = newChoices();
    const row = (x) => `<li data-count-new-i data-q="${esc(`${x.id} ${x.id.replace(/^([A-Z]+)/, "$1 ")} ${x.title}`.toLowerCase())}"><a class="count-new-a" href="${esc(x.href)}"${tag(x.src)}>` +
      `<span class="count-new-id">${esc(x.id)}</span><span class="count-new-t">${esc(x.title || `${x.id} in the ${chWord(x.ch)}`)}</span><span class="count-new-ch" data-ui>${esc(chWord(x.ch))}</span></a></li>`;
    return `<div class="count count-newp" data-count-newp>` +
      `<label class="count-q count-new-q">${ui.icon("search")}<input type="search" data-count-new-q placeholder="Bill number or title" aria-label="Find a bill to count" autocomplete="off"></label>` +
      (list.length ? `<ul class="count-new-l" data-count-new-l>${list.map(row).join("")}</ul><p class="count-none" data-count-new-none hidden data-ui>No bill matches.</p>`
        : `<p class="count-none" data-ui>No bills to count yet.</p>`) + `</div>`;
  };
  L.openNew = (from) => {
    const desk = (window.innerWidth || 0) >= 1024 && ui.popover;
    if (desk) ui.popover(from, ui.countNew(), { label: "Start a count", align: "end" });
    else ui.sheet(ui.countNew(), { title: "Start a count", from });
    const q = document.querySelector("[data-count-new-q]");
    if (q) { try { q.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
  };
  if (typeof document !== "undefined" && !L.newWired) {
    L.newWired = true;
    document.addEventListener("click", (e) => {
      const b = e.target && e.target.closest ? e.target.closest('[data-act="count-new"]') : null;
      if (!b) return;
      e.preventDefault();
      L.openNew(b);
    });
    const filter = (inp) => {
      const box = inp.closest("[data-count-newp]");
      if (!box) return;
      const w = String(inp.value || "").toLowerCase().trim().split(/\s+/).filter(Boolean);
      let n = 0;
      box.querySelectorAll("[data-count-new-i]").forEach((li) => { const on = w.every((x) => li.getAttribute("data-q").includes(x)); li.hidden = !on; if (on) n++; });
      const none = box.querySelector("[data-count-new-none]");
      if (none) none.hidden = n > 0;
    };
    document.addEventListener("input", (e) => { if (e.target && e.target.matches && e.target.matches("[data-count-new-q]")) filter(e.target); });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || !e.target || !e.target.matches || !e.target.matches("[data-count-new-q]")) return;
      const a = e.target.closest("[data-count-newp]")?.querySelector("[data-count-new-i]:not([hidden]) a");
      if (a) { e.preventDefault(); if (ui.closeLayers) ui.closeLayers(true); location.hash = a.getAttribute("href"); }
    });
  }

  /* the key draws each swatch as the arc draws its seat: the team's marks, then the seats not asked by their expected vote */
  const legend = (M, t, tab) => {
    const g = notAsked(M, tab), c = M.c;
    /* rule 52: each key item stays whole ("4 expected no" never breaks at 360) */
    const nb = (x) => String(x).replace(/ /g, "\u00a0");
    const marks = ui.seatKey([{ state: "mark-yes", text: nb(`${t.yes} yes`) }, { state: "maybe", text: nb(`${t.maybe} maybe`) }, { state: "mark-no", text: nb(`${t.no} no`) },
      t.vacant ? { state: "vacant", text: nb(`${t.vacant} vacant`) } : null], { label: solo(M) ? "Your marks" : "Team marks", src: M.teamSrc, cls: "count-seatkey" });
    const ask = tab === "committee" ? ui.seatKey([{ state: "socket", text: `${t.none}` }], { label: POS.none, src: M.teamSrc, cls: "count-seatkey" })
      : ui.seatKey([g.yes ? { state: "socket", ghost: "yes", text: nb(`${g.yes} expected yes`) } : null, g.no ? { state: "socket", ghost: "no", text: nb(`${g.no} expected no`) } : null,
        g.other ? { state: "socket", text: nb(`${g.other} no record`) } : null], { label: POS.none, src: ui.ids(M.teamSrc, c.src, c.basis && c.basis.src), cls: "count-seatkey" });
    return `<div class="count-legend">${marks}${ask}</div>`;
  };

  const carriedLine = (M) => {
    const e = [...M.log].reverse().find((x) => x.kind === "carry");
    if (!e) return "";
    const t = M.mate(e.by);
    return `<p class="count-carried"${tag(t && t.src, M.step && M.step.action)}>${esc(Who(M, t))} copied ${e.keys.length} ${e.keys.length === 1 ? "mark" : "marks"} from committee, <span class="count-nw">${esc(when(e.at))}</span></p>`;
  };

  /* the tally: yes against needed with the notch, short, maybes left; the committee; the roll call once it lands */
  /* the floor line each count last showed before its vote: the landing keeps saying it until the head beat (rule 15) */
  const liveSeen = new Map();
  /* one wording for the expected count on every surface (rule 26): "Expected 29 yes, 6 no · 18 needed"; the basis lives in Sources */
  const expLine = (c, needed) =>
    `Expected ${c.totals.yes} yes, ${c.totals.no} no${needed != null ? ` \u00b7 ${needed} needed` : ""}`;
  /* the phrasebook prints it (SG.say "expected"); the local line is the fallback */
  const expSaid = (c, needed) => (SG.say ? db(() => SG.say("expected", c.ref), "") : "") || esc(expLine(c, needed));
  ui.countTally = (M, o = {}) => {
    const tab = o.tab || "floor", c = M.c;
    /* the floor line in one wording, "On the Senate floor since 9:11 AM", from the live record */
    const floorLine = (lv) => `${String(lv.text || `On the ${c.chamber_name} floor now`).replace(/\s+now$/i, "")} since ${SG.time.clock(lv.since).replace(" ", "\u00a0")}`;
    if (tab === "floor" && M.res) {
      const v = M.res.vote, tl = v.tally;
      const B = lane.bill || {};
      const head = v.result === "passed" ? (B.passLine ? B.passLine(v) : `Passed ${v.chamber_name} ${tl.yes}-${tl.no}`) : v.label;
      /* the shared roll call (one object, one lamp order, one landing with Bill and Today) on the same seats as the team's
         marks: each seat lights its recorded vote in call order over the team's pip; the expected vote shows as ghost rings
         until the lamp covers it; the line under the arc turns from the expectation to the seats that moved at the head beat
         W34B: tallies: true keeps "27 yes" and "6 no" in the arc on a phone too, where the shared rule 48 drops them */
      const landing = !!o.animate;
      const seen = liveSeen.get(`${c.bill}|${c.chamber}`);
      const lv = landing ? db(() => { const b = SG.db.bill(c.bill); return b && b.live && b.live.since ? b.live : null; }, null)
        || (seen && seen.since && Date.parse(seen.since) <= Date.parse(v.at) ? seen : null) : null;
      const rc = ui.rollCall
        ? ui.rollCall(db(() => SG.db.vote(v.id), null) || v, { count: c, marks: L.markMap(M, "floor"), needed: M.needed, neededSrc: M.needSrc, moved: [...M.moved.keys()], layout: "arc", state: landing ? "land" : "after", tallies: true, cls: "count-rc" })
        : "";
      /* teal dot while the floor has it, the check only once the head turns to the result */
      return `<section class="count-tally is-result" data-tally="result">` +
        (landing
          ? `<p class="count-res is-live"${tag(v.src, lv && lv.src)} data-ico-final="check"><span class="count-res-ico">${ui.dot()}</span><span class="count-res-h" data-final="${esc(head)}">${esc(lv ? floorLine(lv) : `On the ${v.chamber_name} floor now`)}</span><span class="count-res-at is-wait">${ui.time(v.at, { fmt: "clock", src: v.src })}</span></p>`
          : `<p class="count-res"${tag(v.src)}><span class="count-res-ico">${ui.icon("check")}</span><span class="count-res-h">${esc(head)}</span><span class="count-res-at">${ui.time(v.at, { fmt: "clock", src: v.src })}</span></p>`) +
        `<div class="count-rc-wrap">${rc}</div>` +
        /* OWN-E63, rule 37: in the landing the team block (the team's number, its legend, the expected line, the copied marks)
           stays where it was and the surface fades and closes it over the lamps, so nothing below drops in one frame */
        (landing ? `<div class="count-go" data-leave>${teamBlock(M, "floor", L.tally(M, "floor"))}</div>` : "") +
        `</section>`;
    }
    if (tab === "floor" && !M.started) {
      /* not started: the record's expectation on the same seats, as ghost rings, with the arc's one line */
      if (M.c.synthetic) return `<section class="count-tally is-new" data-tally="record"><div class="count-arc">${teamArc(M, "floor", L.tally(M, "floor"))}</div></section>`;
      return `<section class="count-tally is-new" data-tally="record"><div class="count-arc">${ui.rollCall(seatsOnly(M), { count: c, needed: M.needed, neededSrc: M.needSrc, layout: "arc", state: "before", cls: "count-rc" })}</div></section>`;
    }
    const t = L.tally(M, tab);
    /* before the roll call lands the head reads the floor, as on Bill and Today; it turns to the result at the landing */
    const lv = tab === "floor" && !c.synthetic && !c.catalog ? db(() => { const b = SG.db.bill(c.bill); return b && b.live && b.live.chamber === c.chamber ? b.live : null; }, null) : null;
    if (lv && lv.since) liveSeen.set(`${c.bill}|${c.chamber}`, lv);
    /* the arc sits right under the status line, where the roll call will land on it: the seats never move at the landing */
    return `<section class="count-tally" data-tally="${tab}">` +
      (tab === "committee" ? `<p class="count-res"${tag(M.com && M.com.src)}>${esc(comName(M))}</p>` : "") +
      (lv ? `<p class="count-res is-live"${tag(lv.src)}><span class="count-res-ico">${ui.dot()}</span><span class="count-res-h">${esc(lv.since ? floorLine(lv) : lv.text)}</span></p>` : "") +
      `<div class="count-arc">${teamArc(M, tab, t)}</div>` +
      teamBlock(M, tab, t) +
      `</section>`;
  };
  /* redesign B: the count before the roll call as one seat strip on the page ground. Filled cells are the team's marks,
     outlined cells the unmarked seats tinted by their expected vote, a notch at the votes needed; then the legend and
     one row each for the reader's unmarked members, the marks, and each teammate's unmarked holds */
  ui.countSummary = (M, o = {}) => {
    const tab = o.tab || "floor", c = M.c, t = L.tally(M, tab), mk = M.marks[tab];
    const list = (tab === "committee" ? M.comRows : M.rows).filter((r) => !r.vacant);
    const lv = tab === "floor" && !c.catalog ? db(() => { const b = SG.db.bill(c.bill); return b && b.live && b.live.chamber === c.chamber ? b.live : null; }, null) : null;
    if (lv && lv.since) liveSeen.set(`${c.bill}|${c.chamber}`, lv);
    const live = lv ? `<p class="count-sum-live"${tag(lv.src)}>${ui.kind(lv.since ? `${String(lv.text || `On the ${c.chamber_name} floor now`).replace(/\s+now$/i, "")} since ${SG.time.clock(lv.since)}` : lv.text, { live: true, src: lv.src })}</p>` : "";
    const started = tab === "committee" || M.started;
    const rank = (r) => { const x = mk.get(r.key); return x ? { yes: 0, maybe: 1, no: 6 }[x.pos] : r.m.pos === "yes" ? 2 : r.m.pos === "no" ? 4 : 3; };
    const cells = [...list].sort((a, b) => rank(a) - rank(b)).map((r, i) => {
      const x = started ? mk.get(r.key) : null;
      return `<i class="count-strip-c ${x ? "is-" + x.pos : "is-open exp-" + (r.m.pos || "none")}"${t.needed && i + 1 === t.needed ? " data-need" : ""}></i>`;
    }).join("");
    const g = notAsked(M, tab);
    const aria = started ? `${t.yes} yes, ${t.maybe} maybe, ${t.no} no, ${t.none} unmarked${t.needed ? `, ${t.needed} needed` : ""}` : `${list.length} seats, ${g.yes} expected yes, ${g.no} expected no`;
    const strip = `<div class="count-strip${list.length > 40 ? " is-wide" : ""}" role="img" aria-label="${esc(aria)}"${tag(M.teamSrc, M.c.basis && M.c.basis.src)}>${cells}</div>`;
    const leg = (n, w, src) => (n ? `<span${src ? tag(src) : " data-ui"}><b>${n}</b> ${w}</span>` : "");
    const legend = `<p class="count-sum-leg">` + (started ? leg(t.yes, "yes", M.teamSrc) + leg(t.maybe, "maybe", M.teamSrc) + leg(t.no, "no", M.teamSrc) : "") +
      leg(g.yes, "expected yes", M.c.basis && M.c.basis.src) + leg(g.no, "expected no", M.c.basis && M.c.basis.src) + leg(g.other, "no record", M.c.basis && M.c.basis.src) +
      (t.needed ? `<span${tag(M.needSrc)}>${t.needed} needed</span>` : "") + `</p>`;
    const big = !started ? `<p class="count-sum-h"><b class="count-n"${tag(M.c.basis && M.c.basis.src)}>Not started</b></p>`
      : t.needed == null ? `<p class="count-sum-h"><b class="count-n"${tag(M.teamSrc)}>${t.yes} yes</b> <span${tag(M.com && M.com.src)}>of ${t.members} members</span></p>`
      : `<p class="count-sum-h"><b class="count-n"${tag(M.teamSrc, M.needSrc)}>${t.yes} of ${t.needed} yes</b> <span${tag(M.teamSrc, M.needSrc)}>${t.has ? `${t.yes - t.needed} to spare` : `${t.short} short`}</span>${t.maybe ? ` <span${tag(M.teamSrc)}>${t.maybe} ${t.maybe === 1 ? "maybe" : "maybes"} to work</span>` : ""}</p>`;
    /* the rows: what is the reader's, the marks, each teammate's unmarked holds */
    const keep = (x) => String(x).replace(/ /g, " ");
    const lastOf = (r) => String(r.m.last_name || nm(r.m).split(" ").pop());
    const names = (rs) => { const n = rs.map((r) => keep(lastOf(r))); return n.length > 3 ? `${n.slice(0, 3).join(", ")} and ${n.length - 3} more` : n.join(" and ").replace(/ and (?=.* and )/g, ", "); };
    const open = list.filter((r) => !mk.get(r.key));
    const rows = [];
    if (started) {
      const mine = open.filter((r) => L.isMine(M, r));
      if (mine.length) rows.push(["mine", `<b>${mine.length} ${mine.length === 1 ? "is" : "are"} yours.</b> ${esc(names(mine))}`, ids(M.teamSrc)]);
      ["yes", "maybe", "no"].forEach((p) => {
        const rs = list.filter((r) => (mk.get(r.key) || {}).pos === p);
        if (rs.length) rows.push([p, `<b>${rs.length} marked ${p}.</b> ${esc(names(rs))}`, ids(M.teamSrc)]);
      });
      const by = new Map();
      open.forEach((r) => { const h = L.holder(M, r); const tm = h && h.teammate; if (!tm || (M.me && tm.id === M.me.id)) return; (by.get(tm.id) || by.set(tm.id, { tm, rs: [] }).get(tm.id)).rs.push(r); });
      if (!solo(M)) by.forEach(({ tm, rs }) => { const y = rs.filter((r) => r.m.pos === "yes").length, n = rs.filter((r) => r.m.pos === "no").length;
        rows.push(["held", `<b>${esc(String(tm.name || "").split(" ")[0])} holds ${rs.length} unmarked.</b> ${y} expected yes${n ? `, ${n} expected no` : ""}`, ids(tm.src)]); });
    }
    const rowsH = rows.length ? `<ul class="count-sum-rows">${rows.map(([k, h, src]) => `<li class="count-sum-r" data-k="${k}"${tag(src)}><span class="count-sum-dot" aria-hidden="true"></span><span>${h}</span></li>`).join("")}</ul>` : "";
    return `<section class="count-sum" data-tally="${tab}">${live}${big}${strip}${legend}${rowsH}</section>`;
  };
  /* the team's block under the arc: its number against what is needed, the legend, the expected line, the copied marks */
  const teamBlock = (M, tab, t) => {
    const c = M.c;
    const state = t.needed == null ? `<div class="count-state is-com"${tag(M.step && M.step.action)}><b>Recommended for passage</b>${ui.time(M.step ? M.step.at : null, { src: M.step && M.step.action, unknown: !M.step })}</div>`
      : t.has ? `<div class="count-state is-has"${tag(M.teamSrc, M.needSrc)}><b>Has the votes</b><span>${t.yes - t.needed} to spare</span></div>`
      : t.maybe ? `<div class="count-state"${tag(M.teamSrc)}><span>${t.maybe} ${t.maybe === 1 ? "maybe" : "maybes"} to work</span></div>` : "";
    /* rule 48: the needed number is printed once per card, in the Expected line under the arc (and marked by the brass tick) */
    const of = t.needed == null ? `<span class="count-of"${tag(M.com && M.com.src)}>yes of ${t.members}\u00a0members</span>` : t.has ? `<span class="count-of"${tag(M.teamSrc)}>yes</span>` : `<span class="count-of"${tag(M.teamSrc, M.needSrc)}>yes · ${esc(t.short)}\u00a0short</span>`;
    return `<div class="count-top"><div class="count-big"><span class="count-n sg-lit"${tag(M.teamSrc)}>${t.yes}</span>${of}</div>${state}</div>` + legend(M, t, tab) +
      /* rule 48: one Expected line per card, the roll call's own line under the arc (the line the landing turns), and the
         copied-marks line once, in Latest marks; the team block says neither again */
      (tab === "floor" || t.needed != null ? "" : `<p class="count-exp">${ui.unknown("Committee threshold not posted", { src: M.com && M.com.src })}</p>`);
  };

  /* the viewer's latest note on a member, one line on the row (demo, this device) */
  const rowNote = (M, r) => {
    const ns = L.memberNotes(M, r);
    if (!ns.length) return "";
    const k = M.mode === "whip" ? (ns.length > 1 ? `Notes (${ns.length})` : "Note") : ns.length > 1 ? `Your notes (${ns.length})` : "Your note";
    return `<span class="count-row-note"${tag(ns[0].src)}><span class="count-row-note-k">${k}</span><span class="count-row-note-t">${esc(ns[0].text)}</span></span>`;
  };
  /* one member: portrait, name, district, the record basis, the holder, and the mark button */
  ui.countRow = (M, r, o = {}) => {
    const tab = o.tab || "floor", m = r.m;
    if (r.vacant) {
      return `<li class="count-row is-vacant" data-key="${esc(r.key)}"><div class="count-row-main"><span class="count-face" aria-hidden="true"></span>` +
        `<span class="count-row-txt"><span class="count-row-name"${tag(m.src)}>Vacant seat</span><span class="count-row-meta"${tag(m.src)}>${esc(m.district_label || "")}</span></span></div></li>`;
    }
    const mk = M.marks[tab].get(r.key) || null;
    const pos = mk ? mk.pos : "none";
    const h = L.holder(M, r);
    const ht = h && h.teammate;
    const a = tab === "floor" && M.res ? M.actual.get(m.legislator_id) : null;
    const mv = tab === "floor" && M.res ? M.moved.get(m.legislator_id) : null;
    /* after the roll call the group head says the recorded vote ("Voted yes 27") and the pill the team's mark: the row says neither again */
    const dist = m.district ? `${m.chamber === "H" ? "HD" : "SD"} ${m.district}` : "";
    const bs = a ? "" : [dist, L.basisShort(M, r)].filter(Boolean).join(" · ");
    const basis = bs ? `<span${tag(m.src, M.c.basis && M.c.basis.src)}>${esc(bs)}</span>` : "";
    const marker = mk ? M.mate(mk.by) : null;
    /* rule 56: two roles, two words. The holder reads "Assigned to Owen Pace"; the mark reads "Marked by Owen Pace · 9:14 AM".
       When the holder made the mark, the mark's line says both. Names and stamps stay whole; the dot sits in the gap and is
       clipped when a group wraps, so no line starts or ends on it (rule 58, OWN-O27) */
    const nbs = (x) => String(x).replace(/ /g, "\u00a0");
    const by = mk ? (mk.how === "carry" ? "From committee" : `${when(mk.at)}`) : "";
    const team = mk && (ht || marker) ? `<span class="count-row-team"${tag(ht && ht.src, marker && marker.src)}>` +
      /* W102C: the holder's initials sit once, beside the marks (count-row-hold); the line under the name says it in words */
      (mk && marker && (!ht || marker.id === ht.id)
        ? `<span class="count-row-who">${ht ? "" : initials(marker)}<span>${esc(nbs(`Marked by ${who(M, marker)}`))}</span></span><span class="count-row-at">${esc(nbs(by))}</span>`
        : `<span class="count-row-who"><span>${esc(nbs(`Assigned to ${who(M, ht)}`))}</span></span>` +
          (mk ? `<span class="count-row-at">${esc(nbs(mk.how === "carry" ? `Marked by ${who(M, marker)}, from committee` : `Marked by ${who(M, marker)}, ${when(mk.at)}`))}</span>` : "")) +
      `</span>` : "";
    /* one word for an unmarked member: "Unmarked" (rule 49). After the roll call the group says the recorded vote ("Voted yes
       27") and every row keeps the team's mark beside it, "Unmarked" included (rule 56, replaces OWN-O32) */
    const label = mk ? POS[pos] : POS.none;
    /* redesign B: Yes, Maybe, No inline on the row (pressing the current mark clears it), the holder's initials beside it */
    const seg = `<span class="count-row-seg" role="group" aria-label="Mark ${esc(nm(m))}">` + ["yes", "maybe", "no"].map((p) =>
      `<button type="button" data-act="count-set" data-val="${p}" data-key="${esc(r.key)}" data-pos="${p}" aria-pressed="${pos === p}"${roAttr(M)} data-ui>${POS0[p] || p}</button>`).join("") + `</span>`;
    const hold = ht ? `<span class="count-row-hold" title="${esc(`Held by ${who(M, ht)}`)}"${tag(ht.src)}>${initials(ht)}</span>` : "";
    const pill = `<button class="count-mark" type="button" data-act="count-mark" data-key="${esc(r.key)}" data-pos="${pos}"${roAttr(M)}${mk ? tag(marker && marker.src) : a ? tag(M.teamSrc) : " data-ui"} aria-label="${esc(nm(m))}: ${esc(label)}. Change mark">${esc(label)}</button>`;
    return `<li class="count-row${mv ? " is-moved" : ""}${L.memberNotes(M, r).length ? " has-note" : ""}" data-key="${esc(r.key)}" data-item>` +
      /* the row opens the member's details from a plain button laid under it; the name above it is the profile link, so a
         pointer resting on it brings up the legislator peek (components/peek.js) with what this member has done on the bill */
      `<div class="count-row-main"><button class="count-row-open" type="button" data-act="count-open" data-key="${esc(r.key)}" aria-label="${esc(nm(m))}, details"></button>` +
      ui.portrait(m, { size: "s", alt: "", cls: "count-face" }) +
      `<span class="count-row-txt">${m.route && can("people") ? `<a class="count-row-name cnt-name-a" href="${esc(m.route)}"${tag(m.id)}>${esc(nm(m))}</a>` : `<span class="count-row-name"${tag(m.id)}>${esc(nm(m))}</span>`}` +
      (basis ? `<span class="count-row-meta">${basis}</span>` : "") +
      (mk?.how === "seed" ? `<span class="count-row-meta" data-ui>${M.mode === "whip" ? "Provisional in this tab" : "Provisional"}</span>` : "") +
      (mv ? `<span class="count-row-moved">${ui.reason(`Expected ${mv.expected}`, { src: mv.src })}</span>` : "") + team + rowNote(M, r) + `</span></div>` +
      `<span class="count-row-acts">${hold}${seg}${pill}</span></li>`;
  };

  const GROUPS = ["maybe", "none", "yes", "no"];
  /* the list: Maybe, Not asked, Yes, No; "yours" keeps the rows the viewer holds; pins keep a just-marked row in place */
  L.visible = (M, row, tab, filter) => {
    if (filter === "maybe") return M.marks[tab].get(row.key)?.pos === "maybe";
    /* W102C: Needs ask, the undecided: marked Maybe or not marked at all */
    if (filter === "ask") { if (row.vacant) return false; const p = M.marks[tab].get(row.key)?.pos; return !p || p === "maybe"; }
    return filter !== "yours" || (!row.vacant && L.isMine(M, row));
  };
  /* a member search: every word in the name, the district ("SD 12", "District 12") or the seat label */
  L.matchQ = (row, q) => {
    const w = String(q || "").toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!w.length) return true;
    if (row.vacant) return false;
    const m = row.m || {}, d = m.district ? `${m.chamber === "H" ? "hd" : "sd"} ${m.district} district ${m.district}` : "";
    const hay = `${nm(m)} ${m.name || ""} ${m.display_name || ""} ${d} ${m.district_label || ""}`.toLowerCase();
    return w.every((x) => hay.includes(x));
  };
  L.earlier = M => {
    if (M.res || M.c.synthetic) return null;
    const votes = SG.db.votes({ bill: M.c.bill, chamber: M.c.chamber });
    const twin = M.c.twin_vote && SG.db.vote(M.c.twin_vote);
    if (twin) votes.push(twin);
    for (const summary of votes.sort((a, b) => msOf(b.at) - msOf(a.at))) {
      const vote = SG.db.vote(summary.id);
      const members = (vote?.members || []).filter(m => M.byKey.has(m.legislator_id) &&
        !M.marks.floor.has(m.legislator_id) && ["yes", "no"].includes(m.pos));
      if (members.length) return { vote, members };
    }
    return null;
  };
  ui.countDelta = M => {
    if (!M.res || !M.actual) return "";
    const chips = [];
    for (const r of M.rows) {
      const vote = M.actual.get(r.m.legislator_id);
      const mark = (M.hist.get(r.key) || []).filter(e => e.tab === "floor" && msOf(e.at) < msOf(M.res.vote.at)).at(-1);
      if (!vote || !["yes", "no"].includes(mark?.pos) || mark.pos === vote.pos) continue;
      chips.push(`<button type="button" data-act="count-open" data-key="${esc(r.key)}"${tag(vote.src, r.m.src)}>${esc(r.m.display_name || r.m.name)}: Marked ${esc(POS[mark.pos])}, ${esc((VOTED[vote.pos] || vote.pos).toLowerCase())}</button>`);
    }
    return chips.length ? `<section class="count-delta"><h2${tag(M.res.vote.src)}>Changed from your count (${chips.length})</h2>${chips.join("")}</section>` : "";
  };
  ui.countList = (M, o = {}) => {
    const tab = o.tab || "floor", pins = o.pins || null;
    let list = tab === "committee" ? M.comRows : M.rows;
    list = list.filter(r => L.visible(M, r, tab, o.filter) && L.matchQ(r, o.q));
    /* an empty list keeps its heading, which carries the tabs and the filter */
    const emptyHead = () => (o.head ? `<div class="count-blk" data-blk="ask"><div class="count-blk-h"><h2 class="count-blk-t" data-ui>Still to ask<span class="count-blk-n">0</span></h2>${o.head()}</div></div>` : "");
    if (!list.length && tab === "committee" && M.mode === "whip" && !M.whip.committee && o.filter !== "yours") return emptyHead() + ui.empty({ icon: "count", title: "No committee count on this bill" });
    if (!list.length) return emptyHead() +
      ui.empty({ icon: String(o.q || "").trim() ? "search" : "count", title: String(o.q || "").trim() ? "No member matches" : o.filter === "maybe" ? "No members marked Maybe" : o.filter === "ask" ? "Every member has an answer" : o.filter === "yours" ? "Nobody on this count is yours" : "No members",
        body: String(o.q || "").trim() ? "Try a last name or a district number." : o.filter === "yours" ? "Assign a member from their row." : "" });
    if (tab === "floor" && M.res) {
      /* the roll call landed: the record leads, grouped by recorded vote; the team mark stays on each row */
      const vg = { yes: [], no: [], excused: [], not_voting: [], present: [], unknown: [], vacant: [] };
      list.forEach((r) => {
        if (r.vacant) { vg.vacant.push(r); return; }
        const a = M.actual.get(r.m.legislator_id);
        (vg[(a && a.pos) || "unknown"] || vg.unknown).push(r);
      });
      const vs = M.res.vote.src;
      const vsec = (k, label, rs) => `<section class="count-group" data-group="v-${k}"><h3 class="count-group-h"><span data-ui>${label}</span><span class="count-group-n"${tag(vs)}>${rs.length}</span></h3>` +
        `<ul class="sg-list count-rows">${rs.map((r) => ui.countRow(M, r, { tab })).join("")}</ul></section>`;
      return `<div class="count-blk" data-blk="vote"><div class="count-blk-h"><h2 class="count-blk-t" data-ui>Roll call<span class="count-blk-n">${list.filter((r) => !r.vacant).length}</span></h2>${o.head ? o.head() : ""}</div>` +
        [["yes", "Voted yes"], ["no", "Voted no"], ["excused", "Excused"], ["not_voting", "Did not vote"], ["present", "Voted present"], ["unknown", "Not in the roll call"], ["vacant", "Vacant"]]
        .map(([k, label]) => (vg[k].length ? vsec(k, label, vg[k]) : "")).join("") + `</div>`;
    }
    /* redesign B: "Still to ask" (the unmarked, by expected vote, the reader's first) and "Marked" (maybe, yes, no).
       A mark just made stays in its group (pins) until the next repaint; long groups show six with "Show all N" */
    const g = { maybe: [], none: [], yes: [], no: [], vacant: [] };
    list.forEach((r) => {
      if (r.vacant) { g.vacant.push(r); return; }
      const k = (pins && pins.get(r.key)) || ((M.marks[tab].get(r.key) || {}).pos || "none");
      g[k].push(r);
    });
    const now = (k, rs) => (k === "vacant" ? rs.length : list.filter((r) => !r.vacant && ((M.marks[tab].get(r.key) || {}).pos || "none") === k).length);
    const more = o.more || new Set();
    const rowsOf = (k, rs) => {
      const all = more.has(k) || rs.length <= 8 || !!String(o.q || "").trim();
      return `<ul class="sg-list count-rows">${(all ? rs : rs.slice(0, 6)).map((r) => ui.countRow(M, r, { tab })).join("")}</ul>` +
        (all ? "" : `<button type="button" class="count-all" data-act="count-all" data-val="${esc(k)}" data-ui>Show all ${rs.length}</button>`);
    };
    const sec = (k, label, rs, n) => `<section class="count-group" data-group="${k}"><h3 class="count-group-h"><span data-ui>${label}</span><span class="count-group-n"${tag(M.teamSrc)}>${n != null ? n : now(k, rs)}</span></h3>${rowsOf(k, rs)}</section>`;
    const mineFirst = (rs) => [...rs.filter((r) => L.isMine(M, r)), ...rs.filter((r) => !L.isMine(M, r))];
    const ex = { yes: [], no: [], other: [] };
    g.none.forEach((r) => ex[r.m.pos === "yes" || r.m.pos === "no" ? r.m.pos : "other"].push(r));
    const ask = (ex.yes.length ? sec("none-yes", "Expected yes", mineFirst(ex.yes), ex.yes.length) : "") +
      (ex.no.length ? sec("none-no", "Expected no", mineFirst(ex.no), ex.no.length) : "") +
      (ex.other.length ? sec("none-other", "No record", mineFirst(ex.other), ex.other.length) : "");
    const marked = ["maybe", "yes", "no"].map((k) => (g[k].length ? sec(k, POS[k], g[k]) : "")).join("");
    const nMarked = g.maybe.length + g.yes.length + g.no.length;
    const blk = (k, title, n, body, head) => `<div class="count-blk" data-blk="${k}"><div class="count-blk-h"><h2 class="count-blk-t" data-ui>${title}<span class="count-blk-n">${n}</span></h2>${head || ""}</div>${body}</div>`;
    if (o.filter === "maybe") return blk("marked", "Marked maybe", list.length, rowsOf("maybe", list), o.head?.());
    return (g.none.length || o.head ? blk("ask", "Still to ask", g.none.length, ask, o.head ? o.head() : "") : "") +
      (nMarked ? blk("marked", "Marked", nMarked, marked) : "") + (g.vacant.length ? sec("vacant", "Vacant", g.vacant) : "");
  };

  ui.countStart = (M) => {
    const n = M.marks.committee.size;
    const lead = M.mode === "whip" ? (M.whip.committee ? M.mate(M.whip.committee.created_by) : null) : M.mate((M.seed.events.find((e) => e.tab === "committee") || {}).by);
    /* rule 40: data's basis label when it has one; with none, the method lives in Sources */
    const basis = M.c.basis && M.c.basis.label ? M.c.basis.label.replace(/^From/, "Starts from") : "";
    return `<section class="count-start">` +
      `<p class="count-start-t" data-ui>${solo(M) ? "You have not started this count." : "Your team has not started this count."}</p>` +
      (basis ? `<p class="count-start-b"${tag(M.c.basis && M.c.basis.src)}>${esc(basis)}.</p>` : "") +
      (n ? `<label class="count-start-carry"${tag(lead && lead.src)}><input type="checkbox" data-count-carry checked><span>Carry in ${n} committee marks from ${esc(lead ? String(lead.name || "").replace(/ /g, "\u00a0") : "the committee count")}</span></label>` : "") +
      ui.button("Start count", { kind: "primary", icon: "count", act: "count-start" }) + `</section>`;
  };
  ui.countCarry = (M) => {
    const n = L.carryable(M);
    if (!n) return "";
    return `<section class="count-carry"><p${tag(M.teamSrc)}>${n} committee ${n === 1 ? "mark is" : "marks are"} not on the floor count.</p>` +
      ui.button(`Carry in ${n}`, { kind: "secondary", size: "s", act: "count-carry" }) + `</section>`;
  };

  /* a catalog count's committee picker: the chamber's standing committees (SG.db.committees), the one counted selected */
  ui.countComPick = (M) => {
    if (!M || !M.c || !M.c.catalog || M.mode === "whip") return "";
    const cur = (M.com && M.com.slug) || "";
    const list = L.comChoices(M.c.chamber);
    if (cur && !list.some((x) => x.slug === cur)) list.unshift({ slug: cur, short: comName(M) });
    /* W102C: the shared W101A select (.sg-select): 32 high and 13px on the desk, 16px only where the pointer is coarse */
    return `<label class="count-com"${tag(M.com ? M.com.src : allComs().filter((x) => x.chamber === M.c.chamber).slice(0, 1).map((x) => x.src))}>` +
      `<span class="count-com-k">Committee</span>` +
      ui.select([{ value: "", label: "None" }, ...list.map((x) => ({ value: x.slug, label: x.short }))], cur, { cls: "count-com-s", disabled: L.readOnly(M), attrs: "class=\"count-com-sel\" data-count-com" }) +
      (M.com ? `<span class="count-com-n"${tag(M.com.src, "derived:threshold-committee")}>${L.comMajority(M)} of ${M.comRows.length} to report</span>` : "") +
      `</label>`;
  };
  /* on the Committee tab: the committee's marks the floor count does not have yet, copied over in one press */
  ui.countComCarry = (M) => {
    const n = L.carryable(M);
    if (!n) return "";
    return `<section class="count-carry" data-count-com-carry><p${tag(M.teamSrc)}>${n} committee ${n === 1 ? "mark is" : "marks are"} not on the floor count.</p>` +
      ui.button("Carry committee marks to floor", { kind: "secondary", size: "s", act: "count-carry" }) + `</section>`;
  };
  /* the hallway whip sheet: what prints from a count page. The bill, the session, where it is counted, the votes needed,
     the tally, the marks by position, and every member with their mark or a blank line to write one in. Hidden on screen */
  ui.countSheet = (M, o = {}) => {
    if (!M || !M.c) return "";
    const tab = o.tab === "committee" && M.comRows.length ? "committee" : "floor", c = M.c, t = L.tally(M, tab), mk = M.marks[tab];
    const list = (tab === "committee" ? M.comRows : M.rows).filter((r) => !r.vacant);
    const ar = db(() => (c.catalog ? c.ar : L.arRule(M)), null);
    const ses = c.catalog ? sessionWords(M) : (M.bill && M.bill.session_name) || "";
    const where = tab === "committee" ? comName(M) : `${c.chamber_name} floor`;
    const need = tab === "committee" ? `${t.needed} of ${t.members}, committee majority` : `${M.needed} of ${M.seats}, ${RULE_WORD[M.rule].toLowerCase()}`;
    const needSrc = tab === "committee" ? ids(M.com && M.com.src, "derived:threshold-committee") : M.needSrc;
    const ec = tab === "floor" && ar && ar.ec ? `${ar.ec.H} / ${ar.ec.S}` : "";
    const tl = t.needed == null ? `${t.yes} yes of ${t.members}` : `${t.yes} of ${t.needed} yes · ${t.has ? `${t.yes - t.needed} to spare` : `${t.short} short`}`;
    const line = (k, v, src) => `<li class="count-sheet-f"><span class="count-sheet-k" data-ui>${k}:</span> <span${tag(src)}>${esc(v)}</span></li>`;
    const byPos = (p) => list.filter((r) => (mk.get(r.key) || {}).pos === p);
    const sum = ["yes", "maybe", "no"].map((p) => {
      const rs = byPos(p);
      return `<li class="count-sheet-s" data-pos="${p}"><b${tag(M.teamSrc)}>${POS0[p]} ${rs.length}</b>${rs.length ? ` <span${tag(M.teamSrc)}>${esc(rs.map((r) => nm(r.m)).join(", "))}</span>` : ""}</li>`;
    }).join("") + `<li class="count-sheet-s" data-pos="none"><b${tag(M.teamSrc)}>${POS0.none} ${t.none}</b></li>`;
    const rows = list.map((r) => {
      const m = r.m, x = mk.get(r.key), dist = m.district ? `${m.chamber === "H" ? "HD" : "SD"} ${m.district}` : "";
      return `<li class="count-sheet-r" data-pos="${x ? x.pos : "none"}"><span class="count-sheet-nm"${tag(m.id)}>${esc(nm(m))}</span>` +
        `<span class="count-sheet-d"${tag(m.src)}>${esc(dist)}</span>` +
        (x ? `<span class="count-sheet-m"${tag(M.teamSrc)}>${esc(POS0[x.pos] || x.pos)}</span>` : `<span class="count-sheet-m is-blank" data-ui aria-label="Unmarked"></span>`) + `</li>`;
    }).join("");
    return `<section class="count-sheet" data-count-sheet="${tab}">` +
      `<header class="count-sheet-h"><h2 class="count-sheet-t"${tag(c.bill_ref, c.src)}>${esc(c.bill)} in the ${esc(c.chamber_name)}</h2>` +
      (M.bill && M.bill.title_plain ? `<p class="count-sheet-sub"${tag(c.bill_ref, c.src)}>${esc(M.bill.title_plain)}</p>` : "") + `</header>` +
      `<ul class="count-sheet-fs">` + (ses ? line("Session", ses, ids(c.bill_ref, c.src)) : "") + line(tab === "committee" ? "Committee" : "Chamber", where, tab === "committee" ? M.com && M.com.src : c.src) +
      line("Needed", need, needSrc) + (ec ? line("Emergency clause", ec, ar.ec.src) : "") + line("Tally", tl, ids(M.teamSrc, needSrc)) + `</ul>` +
      `<ul class="count-sheet-sum">${sum}</ul>` +
      `<ol class="count-sheet-rows">${rows}</ol></section>`;
  };

  /* the record's reason a higher rule does not apply, said short when it names both ("no emergency clause", "lowers rates") */
  const higherLine = (t) => {
    const s = String(t || "");
    if (/no emergency clause/i.test(s) && /lowers rates/i.test(s)) return "Two-thirds and three-fourths do not apply: no emergency clause, and it lowers rates";
    return s.replace(/^Not needed:\s*/i, "");
  };
  /* the constitution's rule for this bill: passage in each house, the emergency clause's own roll call, the committee */
  const arBlock = (M) => {
    const a = L.arRule(M), p = a.pass;
    const row = (k, v, src, attr) => `<li class="sg-prop-row count-prop"${attr || ""}><span class="sg-prop-k" data-ui>${k}</span><span class="sg-prop-v"${tag(src)}>${esc(v)}</span></li>`;
    return `<ul class="sg-prop-list count-props count-ar" data-count-ar="${esc(a.kind)}">` +
      row("Recommended", `${p.label}: House ${p.H} \u00b7 Senate ${p.S}`, p.src, ` data-ar-pass="${p.H}/${p.S}"`) +
      row("Rule", p.cite, p.src) +
      (a.carve ? row("Exception", "Education, highways and debt service pass by majority", AR["three-fourths"].src, " data-ar-carve") : "") +
      (a.ec ? row("Emergency clause", `Separate roll call, two-thirds: House ${a.ec.H} \u00b7 Senate ${a.ec.S}`, a.ec.src, ` data-ar-ec="${a.ec.H}/${a.ec.S}"`) : "") +
      (a.com ? row("Committee", `Majority: ${a.com.needed} of ${a.com.n}`, a.com.src, ` data-ar-com="${a.com.needed}/${a.com.n}"`) : "") + `</ul>`;
  };
  /* votes needed: the record's rule, and the team's choice of a higher one */
  ui.countRule = (M) => `<div class="count count-rule" data-mark-scope>` +
    `<p class="count-rule-now"${tag(M.needSrc)}>${esc(ruleLine(M))}</p>` +
    `<div class="count-rule-opts" role="group" aria-label="Votes needed">` +
    RULES.map((r) => `<button type="button" class="count-rule-opt" data-act="count-rule-set" data-val="${esc(r.value)}" aria-pressed="${String(r.value === M.rule)}"${roAttr(M)}${r.value === L.arRule(M).kind ? ` data-recommended title="Recommended"` : ""} data-ui>${esc(r.label)}</button>`).join("") + `</div>` +
    arBlock(M) +
    /* rule 61 (OWN-O25): three short rows, the fact and never the method: the record's rule and number, the seats, and why
       a higher rule does not apply. The constitution's text and the full note sit behind Sources */
    /* the record's own rule shows only when the team picked a higher one (the line above already says it otherwise) */
    (() => {
      const row = (k, v) => `<li class="sg-prop-row count-prop"><span class="sg-prop-k" data-ui>${k}</span><span class="sg-prop-v"${tag(M.th.src)}>${esc(v)}</span></li>`;
      const rule = String(M.th.rule || "majority");
      const rows = (M.c.synthetic || rule.toLowerCase().startsWith(String(M.rule || "majority")) ? ""
        : row("On record", `${rule.charAt(0).toUpperCase()}${rule.slice(1)}, ${M.th.needed} of ${M.seats}`)) +
        (M.c.synthetic ? "" : row("Seats", M.th.sitting != null && M.th.sitting < M.seats ? `${M.seats - M.th.sitting} of ${M.seats} empty on the roll calls` : `All ${M.seats} filled`)) +
        (M.th.higher_votes ? row("Higher rules", higherLine(M.th.higher_votes).replace(/^Two-thirds and three-fourths do not apply/, "Do not apply")) : "");
      return rows ? `<ul class="sg-prop-list count-props count-rule-props">${rows}</ul>` : "";
    })() +
    `</div>`;

  /* the row detail: the public record on this bill, the team's marks and their history, holder, notes */
  ui.countDetail = (M, r, o = {}) => {
    const m = r.m, tab = o.tab || "floor";
    const h = L.holder(M, r);
    const a = M.res ? M.actual.get(m.legislator_id) : null;
    const mv = M.res ? M.moved.get(m.legislator_id) : null;
    const basisText = m.basis || L.basisShort(M, r);
    const rec = (basisText ? [`<li${tag(m.src, M.c.basis && M.c.basis.src)}>${esc(dateFix(basisText))}</li>`] : [])
      .concat(sponsorLines(M, r).map((x) => `<li${tag(x.src)}>${esc(x.text)}</li>`))
      .concat(r.onCom ? [`<li${tag(M.com && M.com.src)}>${esc(ROLE[r.role] || "Member")}, ${esc(comName(M))}</li>`] : [])
      .concat(a ? [`<li class="${mv ? "is-moved" : ""}"${tag(M.res.vote.src)}>${esc(VOTED[a.pos] || "Not in the roll call")} on ${esc(M.c.bill)}, ${esc(when(M.res.vote.at))}${mv ? ` ${ui.reason(`Expected ${mv.expected}`, { src: mv.src })}` : ""}</li>`] : []);
    const cell = (t, label) => {
      const mk = M.marks[t].get(r.key);
      const by = mk ? M.mate(mk.by) : null;
      return `<div class="count-d-cell"><span class="count-d-k" data-ui>${label}</span>` +
        (mk ? `<span class="count-d-pos" data-pos="${mk.pos}"${tag(by && by.src)}>${POS[mk.pos]}</span><span class="count-d-by"${tag(by && by.src)}>${esc(`${mk.how === "carry" ? "Copied by" : "Marked by"} ${who(M, by)}`)}</span><span class="count-d-by count-d-at"${tag(by && by.src)}>${esc(when(mk.at))}</span>`
          : `<span class="count-d-pos" data-pos="none" data-ui>${POS.none}</span>`) + `</div>`;
    };
    const cur = (M.marks[tab].get(r.key) || {}).pos || null;
    /* rule 66 (round 6): the picker below already shows this tab's mark (its pressed button), so this tab's cell goes and
       its who and when sit under the picker; only the other tab's mark keeps a cell */
    const curMk = M.marks[tab].get(r.key);
    const curBy = curMk ? M.mate(curMk.by) : null;
    const pickBy = curMk && curMk.pos ? `<p class="count-d-by count-d-pickby"${tag(curBy && curBy.src)}>${esc(`${curMk.how === "carry" ? "Copied by" : "Marked by"} ${who(M, curBy)}`)}<span class="count-d-at"> \u00b7 ${esc(String(when(curMk.at) || "").replace(/ /g, "\u00a0"))}</span></p>` : "";
    const otherTab = tab === "committee" ? "floor" : r.onCom ? "committee" : "";
    const pick = `<div class="count-pick" role="group" aria-label="Mark ${esc(nm(m))}">` +
      ["yes", "maybe", "no"].map((p) => `<button type="button" data-act="count-set" data-val="${p}" data-key="${esc(r.key)}" data-pos="${p}" aria-pressed="${cur === p}"${roAttr(M)} data-ui>${POS[p]}</button>`).join("") + `</div>`;
    /* rule 56: each mark once. A tab's newest entry is the mark its cell above already prints, so History keeps the earlier ones */
    const seenTab = new Set();
    const hist = [...(M.hist.get(r.key) || [])].reverse().filter((e) => {
      const t = e.tab === "committee" ? "committee" : "floor";
      if (seenTab.has(t)) return true;
      seenTab.add(t);
      const c = M.marks[t].get(r.key);
      return !(c && e.pos && c.pos === e.pos);
    }).slice(0, 6).map((e) => {
      const by = M.mate(e.by);
      const tabW = e.tab === "committee" ? "Committee" : "Floor";
      const verb = e.how === "carry" ? "Copied from committee by" : e.how === "clear" ? "Cleared by" : "Set by";
      const name = by && M.me && by.id === M.me.id ? "you" : by ? by.name : "a teammate";
      /* rule 52: the name and the stamp stay whole ("Owen Pace, Tue 10:41 AM"); the 1440 rail split "Tue" / "10:41 AM" */
      return `<li${tag(by && by.src)}><span class="count-h-pos" data-pos="${e.pos || "none"}">${tabW} · ${e.pos ? POS[e.pos] : "Cleared"}</span><span>${esc(verb)} ${esc(String(name).replace(/ /g, "\u00a0"))}, ${esc(String(when(e.at) || "").replace(/ /g, "\u00a0"))}</span></li>`;
    }).join("");
    const mates = M.mates.map((t) => `<button type="button" class="count-mate" data-act="count-assign" data-val="${esc(t.id)}" data-key="${esc(r.key)}" aria-pressed="${!!(h && h.teammate && h.teammate.id === t.id)}"${tag(t.src)}>` +
      `${initials(t)}<span class="count-mate-n">${esc(M.me && t.id === M.me.id ? "You" : t.name.split(" ")[0])}</span></button>`).join("");
    const first = nm(m).split(" ")[0] || nm(m);
    const notes = L.memberNotes(M, r).map((n) => `<li class="count-note" data-note="${esc(n.id)}"${tag(n.src)}><p class="count-note-t">${esc(n.text)}</p><p class="count-note-by"><span>${esc(Who(M, n.by))}</span>${ui.time(n.at, { src: n.src })}` +
      (n.canDelete ? `<button type="button" class="count-note-del" data-act="count-note-del" data-val="${esc(n.id)}" data-key="${esc(r.key)}" data-ui>Delete</button>` : "") + `</p></li>`).join("");
    const noteBox = `<p class="count-d-k" data-ui>${M.mode === "whip" ? "Notes on" : "Your notes on"} ${esc(first)}</p>` +
      `<form class="count-note-form" data-count-note data-key="${esc(r.key)}"><textarea name="note"${roAttr(M)} rows="2" maxlength="${M.mode === "whip" ? 2000 : 280}" placeholder="Note on ${esc(nm(m))}" aria-label="Note on ${esc(nm(m))}"></textarea>` +
      `<div class="count-note-foot">${ui.button("Save note", { kind: "secondary", size: "s", type: "submit" })}</div></form>` +
      (notes ? `<ul class="count-notes">${notes}</ul>` : "");
    return `<div class="count count-detail${o.rail ? " is-rail" : " is-sheet"}" data-mark-scope data-key="${esc(r.key)}">` +
      (o.rail ? `<div class="count-d-bar"><span class="count-d-bar-t" data-ui>Member on this count</span><button class="sg-btn sg-btn--quiet sg-btn--icon sg-btn--s" type="button" data-act="count-close" aria-label="Close">${ui.icon("x")}</button></div>` : "") +
      `<header class="count-d-head">${ui.portrait(m, { size: "l", alt: m.portrait && m.portrait.alt })}<div class="count-d-who">` +
      `<p class="count-d-name"${tag(m.id)}>${esc(nm(m))}</p><p class="count-d-seat"${tag(m.id)}>${esc(m.district_label)}</p>` +
      (m.route && can("people") ? `<a class="count-d-link" href="${esc(m.route)}" data-ui>Profile${ui.icon("chev-r")}</a>` : "") + `</div></header>` +
      (rec.length ? `<section class="count-d-sec"><div class="count-d-h"><h3 class="count-d-t" data-ui>On the record</h3>` +
      `</div><ul class="count-d-rec">${rec.join("")}</ul></section>` : "") +
      `<section class="count-d-sec count-d-team"><div class="count-d-h"><h3 class="count-d-t" data-ui>${solo(M) ? "Your mark" : "Your team"}</h3>${demoFlag(M)}</div>` +
      (otherTab ? `<div class="count-d-cells">${cell(otherTab, otherTab === "committee" ? "Committee" : "Floor")}</div>` : "") +
      `<p class="count-d-k" data-ui>${tab === "committee" ? "Mark in committee" : "Mark on the floor"}</p>${pick}${pickBy}` +
      noteBox +
      (solo(M) || !M.mates.length ? "" : `<p class="count-d-k" data-ui>Assigned to</p><div class="count-mates">${mates}</div>`) +
      (hist ? `<p class="count-d-k" data-ui>History</p><ul class="count-d-hist">${hist}</ul>` : "") +
      `</section></div>`;
  };

  /* the page's Notes section: the viewer's notes on members of this count (each opens its member) and the team's notes on
     the bill, newest first. Notes are demo and live on this device */
  ui.countNotes = (M) => {
    const all = L.allNotes(M);
    const item = (n) => {
      const r = n.row;
      const on = r ? `<button type="button" class="count-note-on" data-act="count-open" data-key="${esc(r.key)}"${tag(r.m.id)}>${ui.portrait(r.m, { size: "s", alt: "", cls: "count-note-face" })}<span>${esc(nm(r.m))}</span>${ui.icon("chev-r")}</button>`
        : `<span class="count-note-on is-bill"${tag(M.c.bill_ref)}>On ${esc(M.c.bill)}</span>`;
      return `<li class="count-note${n.mine ? " is-mine" : ""}" data-note="${esc(n.id)}"${tag(n.src)}>${on}<p class="count-note-t">${esc(n.text)}</p>` +
        `<p class="count-note-by">${n.by ? initials(n.by) : ""}<span>${esc(Who(M, n.by))}</span>${ui.time(n.at, { src: n.src })}` +
        (n.canDelete && r ? `<button type="button" class="count-note-del" data-act="count-note-del" data-val="${esc(n.id)}" data-key="${esc(r.key)}" data-ui>Delete</button>` : "") + `</p></li>`;
    };
    return `<div class="pg-sec-h"><h2 class="sg-sec" data-ui>Notes</h2>${demoFlag(M)}<span class="count-group-n"${tag(M.teamSrc)}>${all.length}</span></div>` +
      (all.length ? `<ul class="sg-list count-notes count-notes--page">${all.map(item).join("")}</ul>` : `<p class="count-none" data-ui>No notes yet. Tap a member to leave one.</p>`);
  };
  /* the in-page section bar: Members and Notes, sticky under the header, so the list never has to be scrolled through */
  ui.countJump = (M, o = {}) => {
    const n = L.allNotes(M).length, cur = o.at === "notes" ? "notes" : "members";
    const b = (k, label, num, src) => `<button type="button" class="count-jump-b" data-act="count-jump" data-val="${k}" aria-current="${cur === k ? "true" : "false"}"${src ? tag(src) : " data-ui"}>${label}<span class="count-jump-n">${num}</span></button>`;
    return `<nav class="count-jump" aria-label="On this page">` + b("members", "Members", o.members != null ? o.members : M.rows.filter((r) => !r.vacant).length, M.c.src) + b("notes", "Notes", n, M.teamSrc) +
      `<span class="count-kick-sp"></span><button type="button" class="count-jump-top" data-act="count-jump" data-val="top" aria-label="Back to the count" data-ui>${ui.icon("arrow-up")}</button></nav>`;
  };

  /* the team side: latest marks, who is on the team */
  const logLine = (M, e) => {
    /* names stay whole at 360 (OWN-E32): the spaces inside a name do not break */
    const keep = (x) => String(x).replace(/ /g, "\u00a0");
    const t = M.mate(e.by), name = keep(Who(M, t));
    const rows = e.keys.map((k) => M.byKey.get(k)).filter(Boolean);
    /* one member by full name, two or three by last name: "Owen Pace marked Ben Gilmore yes", "You marked Leding and Love no" */
    /* a last name two members share ("Johnson") prints in full, from the roster, so the line names which one (OWN-E11) */
    const last = (m) => String(m.last_name || nm(m).split(" ").pop());
    if (!M.dupLast) {
      const n = new Map();
      for (const r of M.byKey.values()) if (r && r.m) n.set(last(r.m), (n.get(last(r.m)) || 0) + 1);
      M.dupLast = new Set([...n].filter(([, k]) => k > 1).map(([w]) => w));
    }
    const names = rows.map((r) => keep(rows.length > 1 && !M.dupLast.has(last(r.m)) ? last(r.m) : nm(r.m)));
    const list = names.join(" and ").replace(/ and (?=.* and )/g, ", ");
    const tabW = e.tab === "committee" ? " in committee" : "";
    let text;
    if (e.kind === "carry") text = `${name} copied ${e.keys.length} ${e.keys.length === 1 ? "mark" : "marks"} from committee`;
    else if (names.length > 3) text = `${name} marked ${names.length} ${e.tab === "committee" ? "committee members" : "members"} ${e.pos || "clear"}`;
    else text = e.kind === "clear" ? `${name} cleared ${list}` : `${name} marked ${list} ${e.pos}${tabW}`;
    return `<li class="count-log-i" data-log="${esc(e.at)}"${tag(t && t.src, e.keys.map((k) => (M.byKey.get(k) || { m: {} }).m.id))}><span>${esc(text)}</span>${ui.time(e.at, { src: t && t.src })}</li>`;
  };
  /* redesign B: the rail is where the bill stands, the votes needed with its three rules, and the count's record with the
     latest marks behind "Show history" */
  ui.countSide = (M, o = {}) => {
    const log = [...M.log].reverse().slice(0, o.max || 5);
    const TL = SG.lane && SG.lane.team;
    const st = TL && TL.status ? db(() => TL.status(M.c.bill_ref), null) : null;
    /* each card is the raised surface with its hairline and key and value rows (sg-prop-list), as Bill and Feedback read */
    const card = (cls, title, body) => `<section class="count-card ${cls}"><h3 class="count-card-h" data-ui>${title}</h3>${body}</section>`;
    const row = (k, v, src, cls = "") => `<li class="sg-prop-row count-prop${cls}"><span class="sg-prop-k" data-ui>${k}</span><span class="sg-prop-v"${src ? tag(src) : " data-ui"}>${v}</span></li>`;
    const where = st && st.head ? card("count-where", "Where it stands", `<ul class="sg-prop-list count-props">` +
      row("Status", st.live ? ui.kind(st.head, { live: true, src: st.src }) : esc(st.head), st.src) +
      (st.next ? row("Next", esc(st.next.text), st.next.src) : "") + `</ul>`) : "";
    const need = card("count-need-p", "Votes needed", ui.countRule(M));
    const g = notAsked(M, "floor"), exp = M.c.totals || {};
    const held = new Map();
    M.rows.forEach((r) => { const h = L.holder(M, r); const tm = h && h.teammate; if (tm) (held.get(tm.id) || held.set(tm.id, { tm, n: 0 }).get(tm.id)).n++; });
    const num = (k, v, src) => row(k, v, src, " count-prop--num");
    const rec = `<ul class="sg-prop-list count-props count-rec">` +
      (exp.yes != null ? num("Expected", esc(`${exp.yes} yes, ${exp.no} no`), M.c.basis && M.c.basis.src) : "") +
      (M.c.basis && M.c.basis.label ? row("Based on", esc(String(M.c.basis.label).replace(/^From /, "")), M.c.basis.src) : "") +
      (g.yes + g.no + g.other ? num("Unmarked", esc(`${g.yes + g.no + g.other}`), M.teamSrc) : "") +
      (held.size && !solo(M) ? [...held.values()].map(({ tm, n }) => `<li class="sg-prop-row count-team-i"${tag(tm.src)}>${initials(tm)}<span class="count-team-n">${esc(tm.name)}${M.me && tm.id === M.me.id ? `<span class="count-you" data-ui>You</span>` : ""}</span><span class="count-team-r">${n} ${n === 1 ? "seat" : "seats"}</span></li>`).join("") : "") +
      `</ul>` +
      `<details class="count-hist"><summary data-ui>Show history</summary>` +
      (log.length ? `<ul class="count-log">${log.map((e) => logLine(M, e)).join("")}</ul>` : `<p class="count-none" data-ui>No marks yet.</p>`) + `</details>`;
    return `<div class="count count-side" data-mark-scope>` +
      `<div class="count-side-h"><h2 class="count-side-t" data-ui>${solo(M) ? "Your marks" : "Your team"}</h2>${demoFlag(M)}</div>` +
      where + need + card("count-record", "Record", rec) + `</div>`;
  };

  /* a personal count (Pro): every count kept on this device the reader has started, marked or noted (the record's and any
     catalog bill's), newest first, and the bills to start one on: the record's counts, then the newest session's bills */
  const chWord = (ch) => (ch === "H" ? "House" : "Senate");
  L.ownCounts = () => {
    const marks = store.get(K.marks, {}) || {}, cn = store.get(K.cnotes, {}) || {}, add = store.get(K.add, []) || [];
    const refs = new Set([...Object.keys(marks), ...add, ...Object.keys(cn)]);
    const out = [];
    refs.forEach((ref) => {
      const x = L.parse(ref);
      if (!x) return;
      const M = db(() => L.model(`${x.session}:${x.bill}`, x.ch), null);
      if (!M || M.mode === "whip" || M.ref !== ref) return;
      const noted = Object.values(cn[ref] || {}).some((l) => Array.isArray(l) && l.length);
      const marked = M.marks.floor.size + M.marks.committee.size > 0;
      if (!marked && !noted && !add.includes(ref)) return;
      const last = Math.max(0, ...(marks[ref] || []).map((e) => msOf(e.at) || 0), ...Object.values(cn[ref] || {}).flat().map((n) => msOf(n.at) || 0));
      out.push({ bill: x.bill, ch: x.ch, session: x.session, ref, M, last });
    });
    return out.sort((a, b) => b.last - a.last);
  };
  L.available = () => Object.values(db(() => SG.data.state.count, {}) || {}).filter((x) => x && x.bill).map((x) => ({ bill: x.bill, ch: x.chamber === "H" ? "H" : "S" }));
  /* the newest session's bills in the Bills catalog (the 2027 pre-filed bills), each in the chamber it starts in */
  L.prefiled = () => {
    const all = (window.__BILLS__ && Array.isArray(window.__BILLS__.bills) ? window.__BILLS__.bills : []).filter((b) => b && b.key && b.session && b.id);
    const top = all.map((b) => b.session).sort().pop();
    if (!top) return [];
    return all.filter((b) => b.session === top && L.billThreshold(b)).sort((a, b) => String(a.chamber).localeCompare(String(b.chamber)) || (a.number || 0) - (b.number || 0))
      .map((b) => ({ bill: b.key, id: b.id, ch: L.originOf(b), session: b.session, src: ids(b.src) }));
  };
  const SMALL_W = new Set(["of", "and", "for", "on", "in", "to", "the", "by", "at", "or", "a", "an", "with"]);
  const KEEP_ACRO = new Set(["ALC", "JBC", "II", "III", "IV", "VA", "DHS", "IT", "US", "AR", "FY"]);
  const normWhere = (raw) => {
    const s = String(raw || "").replace(/\s+/g, " ").trim();
    if (!s) return "";
    /* Normalize ALL CAPS shouting committee/chamber names into clean Title Case */
    if (s !== s.toUpperCase() || !/[A-Z]{2}/.test(s)) return s;
    return s.split(" ").map((w, i) => {
      const m = /^([^A-Za-z]*)([A-Za-z]+)([^A-Za-z]*)$/.exec(w);
      if (!m) return w;
      const [, pre, core, post] = m;
      if (KEEP_ACRO.has(core)) return pre + core + post;
      const low = core.toLowerCase();
      if (i > 0 && SMALL_W.has(low)) return pre + low + post;
      return pre + low.charAt(0).toUpperCase() + low.slice(1) + post;
    }).join(" ");
  };
  const countListRow = (o) => {
    const yes = Number(o.yes) || 0;
    const need = o.need != null && Number.isFinite(Number(o.need)) ? Number(o.need) : null;
    const hasVotes = need != null ? (o.has != null ? !!o.has : yes >= need) : false;
    const shortN = need != null ? Math.max(0, o.short != null ? Number(o.short) : need - yes) : null;
    const pct = need && need > 0 ? Math.max(0, Math.min(100, Math.round((yes / need) * 100))) : 0;
    const badge = need != null
      ? (hasVotes ? `<span class="count-whip-pill count-whip-pill--ok">Has the votes</span>` : `<span class="count-whip-pill">${shortN}\u00a0short</span>`)
      : "";
    const meta = [o.session, o.nickname && o.nickname !== o.billId ? o.nickname : ""].filter(Boolean).join(" \u00b7 ");
    return `<li${o.liAttrs || ""}><a class="count-whip-a" href="${esc(o.href)}">` +
      `<span class="count-whip-id">${esc(o.billId)}</span>` +
      `<span class="count-whip-main"><span class="count-whip-where">${esc(normWhere(o.where))}</span>` +
      (meta ? `<span class="count-whip-sub">${esc(meta)}</span>` : "") + `</span>` +
      `<span class="count-whip-tally" data-count-line${o.lineAttrs || ""}>` +
      `<span class="count-whip-nums"><b>${yes} yes</b>${need != null ? `<span> / ${need}</span>` : ""}${badge}</span>` +
      (need != null && need > 0 ? `<span class="count-whip-bar" aria-hidden="true"><i style="--pct:${pct}%"${hasVotes ? ' data-ok' : ""}></i></span>` : "") +
      `</span>${ui.icon("chev-r", "count-whip-chev")}</a></li>`;
  };
  ui.countPersonal = (whipList) => {
    const own = L.ownCounts().map((x) => {
      const M = x.M, t = L.tally(M, "floor");
      const href = M.catalog ? L.chamberHref(M, x.ch) : `#/count/${encodeURIComponent(x.bill)}?chamber=${x.ch}`;
      return countListRow({
        href, billId: x.bill, where: `${chWord(x.ch)} floor`, session: x.session,
        yes: t.yes, need: t.needed, short: t.short, has: t.has,
        liAttrs: ` data-count-ref="${esc(x.ref)}"${tag(M.c.src)}`,
        lineAttrs: tag(M.teamSrc, M.needSrc),
      });
    }).join("");
    const list = ui.countWhipList(whipList) + (own ? `<ul class="count-team-l count-whip-l" data-count-own>${own}</ul>` : "");
    const opts = L.available(), pre = L.prefiled().filter((p) => !opts.some((o) => o.bill === p.id && L.split(p.bill).session === ((SG.db && SG.db.session) || {}).code));
    const B = lane.bills;
    const sw = (code) => (B && typeof B.sessionWords === "function" ? db(() => B.sessionWords(B.session(code), code), "") : "") || code;
    const opt = (v, label) => `<option value="${esc(v)}">${esc(label)}</option>`;
    const preG = pre.length ? `<optgroup label="${esc(sw(pre[0].session))}">${pre.map((p) => opt(`${p.bill}|${p.ch}`, `${p.id} in the ${chWord(p.ch)}`)).join("")}</optgroup>` : "";
    const recG = opts.map((o) => opt(`${o.bill}|${o.ch}`, `${o.bill} in the ${chWord(o.ch)}`)).join("");
    const pick = opts.length || pre.length ? `<form class="count-open" data-count-pick><span class="sg-select count-open-sel"><select name="count" aria-label="Bill to count" data-ui>` +
      (preG && recG ? `<optgroup label="${esc(sw(((SG.db && SG.db.session) || {}).code || ""))}">${recG}</optgroup>` : recG) + preG + `</select>${ui.icon("chev")}</span>` +
      ui.button("Open count", { kind: "primary", size: "s", icon: "count", type: "submit" }) + `</form>` : "";
    return (list || ui.empty({ icon: "count", title: "No counts yet" })) + pick;
  };

  /* the firm's live counts on the Whip, newest change first: one link per count (Team, and a bare #/count) */
  L.whipRoute = (t) => `#/count/${encodeURIComponent(`${t.session_code}:${t.bill_number}`)}?chamber=${t.chamber}${t.kind === "committee" ? "&tab=committee" : ""}`;
  ui.countWhipList = (list) => {
    const ts = [...(list || [])].sort((a, b) => String(b.last_change_at || b.updated_at).localeCompare(String(a.last_change_at || a.updated_at)));
    if (!ts.length) return "";
    return `<ul class="count-team-l count-whip-l">` + ts.map((t) => {
      const where = t.kind === "committee" ? t.committee_name || "Committee" : `${t.chamber === "S" ? "Senate" : "House"} floor`;
      const y = t.tally || {};
      return countListRow({
        href: L.whipRoute(t),
        billId: t.bill_number || t.bill_nickname || "",
        nickname: t.bill_nickname && t.bill_nickname !== t.bill_number ? t.bill_nickname : "",
        where,
        session: t.session_code || "",
        yes: y.yes || 0,
        need: y.need,
        short: y.short,
        has: y.need != null && !y.short,
        liAttrs: tag(t.id ? SG.whip.trackerSrc(t.id) : t.src),
      });
    }).join("") + `</ul>`;
  };

  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    const sen = () => db(() => L.model("HB1001", "S"), null);
    const house = () => db(() => L.model("SB1", "H"), null);
    const page = (html) => `<div class="count count-kit" data-mark-scope>${html}</div>`;
    kit.add({ id: "count-summary", group: "Blocks", name: "Floor count summary", frame: "phone",
      helper: "SG.ui.countSummary(model, {tab})",
      variants: ["Marked seats", "Votes needed", "Unmarked assignments"],
      demo: () => { const M = sen(); return M ? page(ui.countSummary(M, { tab: "floor" }) + demoFlag(M)) : ""; } });
    /* the firm's floor and committee trackers for the example bill, shaped like the Whip's list */
    const trackersOf = (M) => ["floor", "committee"].map((tab) => {
      const tally = L.tally(M, tab);
      return { session_code: M.bill.session_code, bill_number: M.c.bill, chamber: M.c.chamber, kind: tab,
        committee_name: M.com && M.com.name, src: ids(M.teamSrc, M.needSrc),
        last_change_at: M.log.findLast((e) => e.tab === tab)?.at, tally: { yes: tally.yes, need: tally.needed, short: tally.short } };
    });
    kit.add({ id: "count-whip-list", group: "Blocks", name: "Active counts", frame: "phone",
      helper: "SG.ui.countWhipList(trackers)",
      variants: ["Floor", "Committee", "Latest change first"],
      demo: () => { const M = sen(); return M ? page(ui.countWhipList(trackersOf(M)) + demoFlag(M)) : ""; } });
    kit.add({ id: "count-personal", group: "Blocks", name: "Your counts", frame: "phone", after: "count-whip-list",
      helper: "SG.ui.countPersonal(trackers) · a bare #/count",
      variants: ["the firm's counts, then the counts kept on this device", "Open count: a bill the record counts", "no counts yet: the empty state"],
      demo: () => { const M = sen(); return M ? page(ui.countPersonal(trackersOf(M)) + demoFlag(M)) + page(ui.countPersonal([])) : ""; } });
    kit.add({ id: "count-tally", group: "Blocks", name: "Count head and tally", frame: "phone",
      helper: "SG.ui.countHead(model) · SG.ui.countChambers(model) · SG.ui.countTally(model, {tab: 'floor' | 'committee', animate}) · SG.lane.count.model(bill, chamber)",
      variants: ["team tally: firm yes, maybes, expected yes unmarked, the notch at votes needed", "committee tally", "not started: the record's expectation", "the roll call landed: voted against expected, moved members", "a catalog bill (2027R:SB6): House | Senate, the chamber's members"],
      demo: () => {
        const M = sen(), H = house(), P = db(() => L.model("2027R:SB6", "S"), null);
        const band = (html) => `<div class="count-band count-band-card">${html}</div>`;
        return M ? page(ui.countHead(M) + band(ui.countTally(M, { tab: "floor" })) + band(ui.countTally(M, { tab: "committee" })) + (H ? band(ui.countTally(H, { tab: "floor" })) : "") + (P ? ui.countHead(P) : "")) : "";
      } });
    kit.add({ id: "count-rows", group: "Blocks", name: "Count rows", frame: "phone",
      helper: "SG.ui.countList(model, {tab, filter: 'yours', pins}) · SG.ui.countRow(model, row, {tab})",
      variants: ["groups Maybe, Unmarked, Yes, No", "record basis with its source", "holder from the people lane's store", "mark button cycles Yes, Maybe, No, clear"],
      demo: () => { const M = sen(); return M ? page(`<div class="count-list">${ui.countList(M, { tab: "floor" })}</div>`) : ""; } });
    kit.add({ id: "count-detail", group: "Blocks", name: "Count row detail", frame: "phone",
      helper: "SG.ui.countDetail(model, row, {tab, rail})",
      variants: ["public record on the bill with Sources", "floor and committee marks side by side", "history: set by, when", "held by (demo teammates)", "notes (demo)"],
      demo: () => { const M = sen(); const r = M && M.bySlug.get("sen-greg-leding"); return r ? ui.countDetail(M, r, { tab: "floor" }) : ""; } });
    kit.add({ id: "count-side", group: "Blocks", name: "Count team side, start, carry, votes needed", frame: "phone",
      helper: "SG.ui.countSide(model, {max}) · SG.ui.countStart(model) · SG.ui.countCarry(model) · SG.ui.countRule(model)",
      variants: ["latest marks grouped", "notes on this bill", "start a floor count, carrying committee marks", "carry card", "votes needed: majority, two-thirds, three-fourths"],
      demo: () => { const M = sen(), H = house(); return M ? ui.countSide(M) + (H ? page(ui.countStart(H)) : "") + ui.countRule(M) : ""; } });
    /* a catalog count in a committee the reader picked: the Senate's standing committees, the committee's own majority */
    const comExample = () => {
      const P = db(() => L.model("2027R:SB6", "S"), null);
      const pick = P && L.comChoices("S").find((x) => { const f = db(() => SG.db.committee(x.slug), null); return f && (f.roster || []).length; });
      if (!P || !pick) return P;
      const full = db(() => SG.db.committee(pick.slug), null), here = new Set(P.rows.map((r) => r.key));
      const com = { ...full, roster: (full.roster || []).filter((r) => here.has(r.legislator_id)) };
      const on = new Set(com.roster.map((r) => r.legislator_id));
      const rows = P.rows.map((r) => ({ ...r, onCom: on.has(r.key) }));
      return { ...P, com, rows, comRows: rows.filter((r) => r.onCom) };
    };
    kit.add({ id: "count-committee", group: "Blocks", name: "Count committee and whip sheet", frame: "phone", after: "count-side",
      helper: "SG.ui.countComPick(model) · SG.ui.countComCarry(model) · SG.ui.countSheet(model, {tab}) · SG.lane.count.comChoices(chamber) · SG.lane.count.setCom(model, slug)",
      variants: ["a catalog bill's committee: the chamber's standing committees, the majority to report", "carry committee marks to floor", "the hallway whip sheet that prints from a count (screen hides it)"],
      demo: () => {
        const M = comExample();
        if (!M) return "";
        return page(`<div class="count-controls">${ui.countComPick(M)}</div>` + ui.countComCarry(M)) +
          page(ui.countSheet(M, { tab: "floor" }).replace('class="count-sheet"', 'class="count-sheet is-kit"'));
      } });
    /* the example model: the Senate roll call already on the record (the count's twin vote), with the team's floor marks
       an hour before it disagreeing for one member who voted no and one who voted yes. No clock is moved. */
    const landedExample = () => {
      const M = sen();
      const vote = M && M.c.twin_vote ? db(() => SG.db.vote(M.c.twin_vote), null) : null;
      if (!vote || !vote.members) return null;
      const actual = new Map(vote.members.map((x) => [x.legislator_id, x]));
      const at = new Date(msOf(vote.at) - 36e5).toISOString();
      const hist = new Map(M.hist);
      for (const [voted, marked] of [["no", "yes"], ["yes", "no"]]) {
        const r = M.rows.find((x) => !x.vacant && (actual.get(x.m.legislator_id) || {}).pos === voted);
        if (r) hist.set(r.key, [...(hist.get(r.key) || []), { tab: "floor", pos: marked, at }]);
      }
      return { ...M, res: { vote }, actual, hist };
    };
    kit.add({ id: "count-delta", group: "Blocks", name: "Changed from your count", frame: "phone", after: "count-tally",
      helper: "SG.ui.countDelta(model) · the count page once the roll call lands",
      variants: ["one chip per member whose floor mark differs from the vote", "each chip opens that member's row", "nothing differs: no section"],
      demo: () => { const M = landedExample(); return M ? page(ui.countDelta(M) + demoFlag(M)) : ""; } });
  }
})();
