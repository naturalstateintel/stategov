/* People lane: the parts of the legislator and committee pages.
   SG.lane.people shapes the records (one member, one committee, the viewer's demo assignments and notes);
   SG.ui.people* draw them as HTML strings that keep the house rules:
   - every fact carries data-src with ids that resolve in __PROV__, interface words carry data-ui;
   - quotes are verbatim moment excerpts with a speaker and a time, shown only after the words end;
   - count positions come only from the public record, each with its basis and source, and appear only
     inside "On your counts", which is the team layer (slate, one Demo flag, data-mark-scope);
   - teammates, assignments and notes are fictional and marked Demo;
   - nothing after SG.clock.now() is shown as having happened.
   The surfaces in surfaces/legislator.js and surfaces/committee.js lay these out and re-render them on tick. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const P = () => SG.prov || window.__PROV__ || {};
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("people:", e && e.message); return fallback; }
  };
  const ids = (...xs) => ui.ids(...xs);
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const noGen = (...xs) => ids(...xs).filter((i) => (P()[i] || {}).kind !== "generated");
  const srcAttr = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : ""; };
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const msOf = (at) => SG.time.ms(at);
  const now = () => SG.clock.now();
  const past = (at) => !!at && SG.clock.isPast(at);
  const uniq = (a) => [...new Set(a.filter(Boolean))];
  const ymd = (at) => SG.time.ymd(at);
  const sameDay = (a, b) => ymd(a) === ymd(b);

  const ROLE = { chair: "Chair", vice_chair: "Vice chair", co_chair: "Co-chair", member: "Member" };
  const ROLE_RANK = { chair: 0, co_chair: 1, vice_chair: 2, member: 3 };
  const POS_WORD = { yes: "Yes", no: "No", excused: "Excused", not_voting: "Did not vote", present: "Present", unknown: "Unknown", vacant: "Vacant" };
  const POS_CLS = { yes: "is-yes", no: "is-no" };
  const COUNTS = [["HB1001", "S"], ["SB1", "H"], ["HB1001", "H"], ["SB1", "S"]];
  const SESSION_NAME = { "2026F": "2026 fiscal session" };
  const posWord = (p) => POS_WORD[p] || (p ? String(p).replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : "Unknown");
  /* the small label over a recorded position: only a yes or a no is a vote; excused or present is how the roll call marked them */
  const bare = (r) => String((r && (r.display_name || r.name)) || "").replace(/^(Sen\.|Rep\.)\s+/, "");
  /* SG-65 phone header: the bar shows its own title at rest, so the h1 carries no data-nav-title */
  const navT = () => "";
  const lower1 = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
  /* rule 49: a roll-call state is one chip in one wording: "Voted no", "Voted yes", "Excused" */
  const chipWord = (p) => (p === "yes" || p === "no" ? `Voted ${p}` : posWord(p));
  /* the record's scheduled text ("15 Minutes Upon Adjournment of Senate") in sentence case, words unchanged */
  const calm = (s) => {
    if (!s) return s;
    const w = String(s).split(" ");
    const out = w.map((x, i) => (i && /^[A-Z][a-z]+$/.test(x) && !/^(Senate|House|Room|MAC|OSC)$/.test(x) ? x.toLowerCase() : x)).join(" ");
    /* the posted "15 minutes upon adjournment of both chambers", said the way a person would */
    return out
      .replace(/^(\d+) minutes upon adjournment of both chambers$/i, "$1 min after both chambers adjourn")
      .replace(/^upon adjournment of both chambers$/i, "After both chambers adjourn")
      .replace(/^(\d+) minutes upon adjournment of the (Senate|House)$/i, "$1 min after the $2 adjourns")
      .replace(/^upon adjournment of the (Senate|House)$/i, "After the $1 adjourns")
      .replace(/^upon adjournment$/i, "After adjournment");
  };
  /* when a meeting is set, in its posted wording: SG.db hearings carry posted_text ("15 min after both chambers adjourn") */
  /* one way to write a roll call across the app: the bill lane's "Passed Senate 27-6" */
  /* SG-65: a roll-call score ("29-6") is one word: it never breaks at its hyphen ("Passed Senate 29-" / "6") */
  const scoreHTML = (t) => esc(t).replace(/\b(\d+-\d+(?:-\d+)?)\b/g, '<span class="people-score">$1</span>');
  const voteLine = (v) => { const f = SG.lane && SG.lane.bill && SG.lane.bill.voteLine; return (typeof f === "function" && v ? f(v) : (v && v.label)) || ""; };
  const posted = (x) => (x && (x.posted_text || (x.h && x.h.posted_text))) || (x && x.scheduled && x.scheduled.text ? calm(x.scheduled.text) : "");

  /* ---------- the viewer's demo team layer, kept in the browser ---------- */
  const store = {
    get: (k) => (SG.store.get(k, {}) || {}),
    set: (k, v) => SG.store.set(k, v),
  };

  const lane = (SG.lane = SG.lane || {});
  const L = (lane.people = lane.people || {});

  /* committees of a member from the five pulled rosters, including members the agenda lists */
  L.bare = bare;
  L.committeesOf = (p) => {
    if (!p) return [];
    const out = [];
    for (const lite of db(() => SG.db.committees(), []) || []) {
      const c = db(() => SG.db.committee(lite.slug), null);
      if (!c) continue;
      const r = (c.roster || []).find((x) => x.legislator_id === p.legislator_id);
      if (!r) continue;
      out.push({ ...lite, role: r.role, role_label: ROLE[r.role] || "Member", listed_by: r.listed_by, src: ids(r.src, c.src), rec: c });
    }
    return out.sort((a, b) => (ROLE_RANK[a.role] ?? 9) - (ROLE_RANK[b.role] ?? 9) || a.name.localeCompare(b.name));
  };

  /* the next or current meeting of a committee, relative to the clock */
  L.meetingState = (c) => {
    const hs = ((c && c.hearings) || []).filter(Boolean);
    const live = hs.find((h) => h.status === "live") || null;
    const up = hs.filter((h) => h.status === "upcoming").sort((a, b) => msOf((a.scheduled && a.scheduled.at) || a.date) - msOf((b.scheduled && b.scheduled.at) || b.date))[0] || null;
    const done = hs.filter((h) => h.status === "done").sort((a, b) => msOf(b.started_at) - msOf(a.started_at));
    return { live, next: up, last: done[0] || null, done };
  };

  /* roll calls with this member's position, newest first */
  L.votesOf = (p) => ((p && p.votes) || []).slice().sort((a, b) => msOf(b.at) - msOf(a.at)).map((v) => {
    const vote = db(() => SG.db.vote(v.ref), null);
    const bill = db(() => SG.db.bill(v.bill_id), null);
    return { ref: v.ref, at: v.at, bill: v.bill_id, pos: v.pos, label: v.label, route: v.route, vote, title: bill ? bill.title_plain : null, src: ids(v.src, vote && vote.src) };
  });

  /* moments this member said, confirmed speaker only, words ended before now; newest first */
  L.momentsOf = (p) => ((p && p.moments) || []).filter((m) => /^confirmed/i.test(m.speaker_status || "") && m.excerpt && past(m.ends_at))
    .sort((a, b) => msOf(b.at) - msOf(a.at));

  /* the public-record count rows this member is on */
  L.countsOf = (p) => {
    if (!p) return [];
    const out = [];
    for (const [b, ch] of COUNTS) {
      if (p.chamber !== ch) continue;
      const k = db(() => SG.db.count(b, ch), null);
      if (!k) continue;
      const m = (k.members || []).find((x) => x.legislator_id === p.legislator_id);
      if (!m) continue;
      const res = k.result || null;
      let actual = null, moved = null;
      if (res && res.vote) {
        const v = db(() => SG.db.vote(res.vote.id), null);
        const mm = v && (v.members || []).find((x) => x.legislator_id === p.legislator_id);
        if (mm) actual = { pos: mm.pos, at: res.vote.at, label: voteLine(v.result ? v : res.vote), route: res.vote.route, vote: res.vote.id, src: ids(res.vote.src) };
        moved = (res.moved || []).find((x) => x.legislator_id === p.legislator_id) || null;
      }
      out.push({
        ref: k.ref, member: p.legislator_id, bill: k.bill, bill_ref: k.bill_ref, chamber: ch, chamber_name: k.chamber_name, route: k.route,
        expected: { pos: m.pos, basis: m.basis, via: m.via, src: ids(m.src, k.basis && k.basis.src) },
        basis_label: k.basis && k.basis.label, totals: k.totals, needed: k.threshold && k.threshold.needed,
        threshold_src: ids(k.threshold && k.threshold.src), actual, moved: moved ? { ...moved, src: ids(moved.src) } : null, src: ids(k.src),
      });
    }
    return out;
  };

  /* who on the (demo) team holds this member: the viewer's pick, else the teammate whose beat is the member's chamber.
     SG.db.team owns the store (sg1:people_assign, event people:team) so the count lane reads the same holder;
     the local rule below only runs on a data layer without it. */
  const T = () => db(() => SG.db.team, null);
  L.assignee = (p) => {
    if (!p) return null;
    const team = T();
    if (!team) return null;
    if (typeof team.assignee === "function") return db(() => team.assignee(p), null);
    const mates = team.teammates || [];
    const pick = store.get("people_assign")[p.id];
    if (pick && pick.teammate) {
      const t = mates.find((x) => x.id === pick.teammate);
      /* only a pick made on this device says "by you"; a demo hold seeded by the count lane reads like a beat */
      if (t && past(pick.at)) return { teammate: t, how: pick.by === "you" ? "set" : "held", by: pick.by || "seed", at: pick.at, src: ids(t.src, pick.src) };
    }
    const beat = p.chamber === "S" ? "Senate" : p.chamber === "H" ? "House" : null;
    const t = mates.find((x) => x.role === beat);
    return t ? { teammate: t, how: "beat", src: ids(t.src) } : null;
  };
  L.assign = (p, teammateId) => {
    const team = T();
    if (team && typeof team.assign === "function") return team.assign(p, teammateId);
    const all = store.get("people_assign");
    const prev = all[p.id] || null;
    if (teammateId) all[p.id] = { teammate: teammateId, at: new Date(now()).toISOString(), by: "you" };
    else delete all[p.id];
    store.set("people_assign", all);
    SG.emit("people:team", { ref: p.id });
    return prev;
  };
  L.restoreAssign = (p, prev) => {
    const team = T();
    if (team && typeof team.restoreAssign === "function") return team.restoreAssign(p, prev);
    const all = store.get("people_assign");
    if (prev) all[p.id] = prev; else delete all[p.id];
    store.set("people_assign", all);
    SG.emit("people:team", { ref: p.id });
  };

  /* team notes on the bills this member is counted on (demo), plus the viewer's notes on the member */
  L.notesOf = (p, counts) => {
    if (!p) return [];
    const team = db(() => SG.db.team, null);
    const mates = (team && team.teammates) || [];
    const bills = uniq((counts || []).map((c) => c.bill_ref));
    const byId = (id) => mates.find((t) => t.id === id) || null;
    const onBills = ((team && team.notes) || []).filter((n) => bills.includes(n.on)).map((n) => ({
      id: n.id, at: n.at, text: n.text, by: byId(n.by), on: n.on, on_label: (n.on || "").split(":").pop(), src: ids(n.src), mine: false,
    }));
    const me = (team && team.me) || null;
    const own = (store.get("people_notes")[p.id] || []).filter((n) => past(n.at)).map((n) => ({
      /* a note typed here: written by the demo user, stamped with the clock */
      /* written under "On your counts": with one bill on the count it says which, like the team's notes ("On HB1001") */
      id: n.id, at: n.at, text: n.text, by: me, on: p.id, on_label: bills.length === 1 ? String(bills[0] || "").split(":").pop() || null : null,
      src: [...ids(me && me.src), "derived:clock-calibration", ...(bills.length === 1 ? [bills[0]] : [])], mine: true,
    }));
    return [...own, ...onBills].sort((a, b) => msOf(b.at) - msOf(a.at));
  };
  L.addNote = (p, text) => {
    const t = String(text || "").trim().slice(0, 280);
    if (!t) return null;
    const all = store.get("people_notes");
    const list = all[p.id] || [];
    const n = { id: `note-${now()}-${list.length}`, text: t, at: new Date(now()).toISOString() };
    all[p.id] = [...list, n];
    store.set("people_notes", all);
    SG.emit("people:team", { ref: p.id });
    return n;
  };
  L.removeNote = (p, id) => {
    const all = store.get("people_notes");
    all[p.id] = (all[p.id] || []).filter((n) => n.id !== id);
    store.set("people_notes", all);
    SG.emit("people:team", { ref: p.id });
  };

  /* the next meetings in a member's rooms (their chamber's floor and their committees) */
  const roomsMatch = (p, cms, it) => {
    const h = it.hearing || {};
    const cids = (h.committees || []).map((c) => c.committee_id);
    if (cids.length) return cids.some((id) => cms.some((c) => c.committee_id === id));
    return h.chamber === p.chamber;
  };
  L.nextFor = (p, cms, hours = 12) => (db(() => SG.db.next({ hours }), []) || []).filter((it) => roomsMatch(p, cms || [], it));

  /* the live still only when it was taken in that same room */
  const stillOf = (live, h) => (live && live.still && h && live.still.hearing_id === h.hearing_id && live.still.file && !live.still.pre_roll ? live.still : null);
  /* what this member is doing on the clock: speaking, in a live room, or next */
  L.nowOf = (p, cms) => {
    if (!p) return null;
    const live = db(() => SG.db.live(), null) || {};
    const ip = live.in_progress;
    const lh = live.hearings || [];
    if (ip && ip.moment && ip.moment.speaker && ip.moment.speaker.slug === p.slug) {
      const h = lh.find((x) => x.hearing_id === ip.moment.hearing_id) || lh[0] || null;
      const bills = (ip.moment.bills || []).map((r) => r.split(":").pop());
      /* a room still taken before they rose shows someone else: while speaking, only a frame from their own turn */
      const st = stillOf(live, h);
      const own = st && st.at && ip.moment.at && msOf(st.at) >= msOf(ip.moment.at) ? st : null;
      return { kind: "speaking", hearing: h, since: ip.moment.at, bills, bill_src: ids(ip.moment.bill_src), still: own, src: ids(ip.moment.speaker_src, h && h.src) };
    }
    const mine = lh.find((h) => {
      const cids = (h.committees || []).map((c) => c.committee_id);
      return cids.length ? cids.some((id) => (cms || []).some((c) => c.committee_id === id)) : h.chamber === p.chamber;
    });
    if (mine) {
      const bl = live.bill_live && live.bill_live.hearing_id === mine.hearing_id ? live.bill_live : null;
      const floor = !(mine.committees || []).length;
      return { kind: "room", hearing: mine, floor, bill: bl ? bl.bill : null, bill_src: bl ? ids(bl.src) : [], still: stillOf(live, mine), src: ids(mine.src) };
    }
    const nx = L.nextFor(p, cms, 12)[0];
    return nx ? { kind: "next", item: nx, src: ids(nx.src) } : null;
  };

  /* sponsored bills: this session with live status, and earlier sessions as the record lists them */
  L.sponsoredOf = (p) => {
    const sp = (p && p.sponsored) || null;
    if (!sp) return { known: false };
    const session = db(() => SG.db.session, {}) || {};
    const code = session.code || session.session_code || "2026S1";
    const items = sp.items || [];
    const cur = items.filter((i) => i.session_code === code).map((i) => {
      const b = db(() => SG.db.bill(i.bill_id), null);
      const lead = b && b.lead_sponsor && b.lead_sponsor.legislator_id === p.legislator_id;
      const st = b && b.status;
      return {
        bill: i.bill_id, ref: b ? b.ref : null, route: b ? b.route : null, title: b ? b.title_plain : i.title,
        role: lead || i.sponsor_type === "primary" ? `Sponsor in the ${p.chamber === "S" ? "Senate" : "House"}` : "Cosponsor",
        role_src: ids(i.src, lead ? b.lead_sponsor.src : null),
        status: st && past(st.at) ? st.text : null, status_at: st ? st.at : null, status_src: ids(st && st.src), src: ids(i.src, b && b.src),
      };
    });
    const bySes = sp.by_session || {};
    const other = Object.keys(bySes).filter((k) => k !== code).map((k) => ({
      code: k, name: SESSION_NAME[k] || k, total: bySes[k].total, primary: bySes[k].primary, cosponsor: bySes[k].cosponsor,
      items: items.filter((i) => i.session_code === k).map((i) => ({ ...i, status: i.status_at && !past(i.status_at) ? null : i.status, src: ids(i.src) })),
      src: ids(`sponsored:${p.legislator_id}:${k}`),
    }));
    return {
      known: true, code, session_name: session.name || session.title || null, total: (bySes[code] || {}).total, cur, other, src: ids(sp.src),
      in_session: session.bills_in_session || null, session_src: ids(session.src),
      session_bills: (db(() => SG.db.bills(), []) || []).map((b) => ({ id: b.id, label: String(b.id || "").split(":").pop() })).filter((b) => b.label),
    };
  };
  /* "Not a sponsor of SB1 or HB1001": names the session's bills instead of counting them */
  L.notSponsor = (s) => {
    const n = (s.session_bills || []).map((b) => b.label);
    if (n.length === 1) return `Not a sponsor of ${n[0]}.`;
    if (n.length > 1 && n.length <= 3) return `Not a sponsor of ${n.slice(0, -1).join(", ")} or ${n[n.length - 1]}.`;
    return `None of this session's ${s.in_session} bills.`;
  };

  L.member = (id) => {
    const p = db(() => SG.db.person(id), null);
    if (!p) return null;
    const cms = L.committeesOf(p);
    const counts = L.countsOf(p);
    return {
      p, committees: cms, votes: L.votesOf(p), moments: L.momentsOf(p), counts,
      assignee: L.assignee(p), notes: L.notesOf(p, counts), sponsored: L.sponsoredOf(p), sponsorship: L.sponsorship(p), now: L.nowOf(p, cms),
    };
  };

  /* ---------- W106D: one roster, one profile ----------
     The party is one quiet ink letter (R, D, I), read from the record when it carries one. Sponsored bills are grouped by
     session: the record's own sponsor rows, then the bills the catalog names the member on as sponsor (the live session's
     pre-filed bills). The latest activity is the newest thing the record dates for the member: a roll call, a move on a
     bill they sponsor, a confirmed moment on video. */
  const PARTY = { r: ["R", "Republican"], d: ["D", "Democrat"], i: ["I", "Independent"], l: ["L", "Libertarian"], g: ["G", "Green"] };
  L.partyOf = (rec) => {
    const s = rec && typeof rec.party === "string" ? rec.party.trim() : "";
    const hit = s ? PARTY[s.charAt(0).toLowerCase()] : null;
    return hit ? { letter: hit[0], name: hit[1], src: ids(rec.party_src, rec.src) } : null;
  };
  ui.peopleParty = (rec) => { const x = L.partyOf(rec); return x ? `<abbr class="people-party" title="${esc(x.name)}"${tag(x.src)}>${x.letter}</abbr>` : ""; };
  const BB = () => (SG.lane && SG.lane.bills) || null;
  const plainName = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
  const liveCode = () => (typeof SG.liveSession === "function" ? db(() => SG.liveSession(), "") : "") || "";
  const sponsorMemo = new Map();
  L.sponsorship = (p) => {
    if (!p || !p.legislator_id) return { sessions: [], by: {}, total: 0, live: liveCode() };
    const key = `${p.legislator_id}|${Math.floor(now() / 60000)}`;
    if (sponsorMemo.has(key)) return sponsorMemo.get(key);
    const B = BB(), by = {}, seen = new Set();
    const add = (code, row) => { if (!code || seen.has(row.key)) return; seen.add(row.key); (by[code] = by[code] || []).push(row); };
    for (const i of ((p.sponsored || {}).items) || []) {
      const k = `${i.session_code}:${i.bill_id}`;
      const moved = i.status_at && past(i.status_at);
      add(i.session_code, { key: k, id: i.bill_id, b: B && B.get ? db(() => B.get(k), null) : null, title: i.title, primary: i.sponsor_type === "primary",
        status: moved ? i.status : null, at: moved ? i.status_at : null, url: i.url || null, src: ids(i.src) });
    }
    const mine = new Set([p.full_name, p.plain_name, p.name].map(plainName).filter(Boolean));
    for (const b of B && B.catalog ? db(() => B.catalog(), []) || [] : []) {
      if (!b || !b.key || !b.sponsor || !mine.has(plainName(b.sponsor))) continue;
      const moved = b.last_at && past(b.last_at);
      add(b.session, { key: b.key, id: b.id, b, title: b.title, primary: true, status: moved ? b.stage || "Filed" : "Filed", at: moved ? b.last_at : b.filed ? `${b.filed}T12:00:00-06:00` : null, url: null, src: ids(b.src) });
    }
    const live = liveCode();
    const codes = Object.keys(by);
    if (live && !codes.includes(live)) codes.push(live);
    const sessions = SG.sessions && SG.sessions.order ? SG.sessions.order(codes) : codes;
    for (const c of sessions) (by[c] = by[c] || []).sort((a, b) => Number(b.primary) - Number(a.primary) || msOf(b.at || 0) - msOf(a.at || 0) || String(a.id).localeCompare(String(b.id), "en", { numeric: true }));
    const out = { sessions, by, total: seen.size, live };
    if (sponsorMemo.size > 400) sponsorMemo.clear();
    sponsorMemo.set(key, out);
    return out;
  };
  L.activityOf = (p, sp) => {
    if (!p) return null;
    const out = [];
    const v = (p.votes || []).filter((x) => x && past(x.at)).sort((a, b) => msOf(b.at) - msOf(a.at))[0];
    if (v) out.push({ at: v.at, kind: "vote", text: v.pos === "yes" ? "Voted Yea" : v.pos === "no" ? "Voted Nay" : posWord(v.pos), what: v.bill_id || "", src: ids(v.src) });
    let top = null;
    for (const rows of Object.values((sp || L.sponsorship(p)).by)) for (const r of rows) if (r.at && (!top || msOf(r.at) > msOf(top.at))) top = r;
    if (top) out.push({ at: top.at, kind: "bill", text: top.id, what: top.status || "", src: top.src });
    const m = L.momentsOf(p)[0];
    if (m) out.push({ at: m.at, kind: "spoke", text: "Spoke", what: m.hearing_title || "", src: ids(m.id, m.speaker_src) });
    out.sort((a, b) => msOf(b.at) - msOf(a.at));
    return out.length ? { ...out[0], all: out } : null;
  };
  /* what the reader last saw of a followed record ("sg1:follow_seen", ref to the clock time it was opened): the brass
     dot beside it shows only for what moved after that, and opening its page clears it (core/shell.js writes it) */
  const SEEN = "follow_seen";
  L.seenAt = (ref) => { const m = SG.store.get(SEEN, {}) || {}; const t = Number(m[ref]); return Number.isFinite(t) && t > 0 ? t : (SG.clock && SG.clock.lastChecked) || 0; };
  L.isNew = (ref, at) => { const l = db(() => SG.db.followLevel(ref), null); return !!at && (l === "All" || l === "Major") && msOf(at) > L.seenAt(ref) && past(at); };
  /* the roll call on video: the chamber's own meeting whose recording covers the vote's time, opened at that second */
  L.voteMoment = (v) => {
    const at = v && v.at ? msOf(v.at) : NaN, ch = v && v.vote && v.vote.chamber;
    if (!Number.isFinite(at) || !ch) return null;
    for (const h of db(() => SG.db.hearings(), []) || []) {
      if (h.chamber !== ch || h.status !== "done" || (h.committees || []).length) continue;
      const full = db(() => SG.db.hearing(h.hearing_id), null);
      const t0 = full && full.t0 && full.t0.at ? msOf(full.t0.at) : NaN;
      const end = msOf(h.ended_at || (full && full.end && full.end.at) || 0);
      if (!full || !full.video_url || !Number.isFinite(t0) || !(at >= t0 && at <= (end || t0 + (full.duration_ms || 0)))) continue;
      /* the tally is read out before the clerk records it: open a few seconds ahead of the stamp */
      return { route: `#/hearing/${h.hearing_id}?t=${Math.max(0, Math.floor((at - t0) / 1000) - 20)}`, title: h.short || h.title || "", src: ids(h.src) };
    }
    return null;
  };

  /* ---------- committee ---------- */
  const outcomeOf = (e) => {
    const t = e.title || "";
    if (/recommends .* for passage/i.test(t)) return "Recommended for passage";
    if (/^.* passes /i.test(t)) return "Passed";
    return t;
  };
  L.meetingsOf = (c) => (((c && c.hearings) || []).map((lite) => {
    const h = db(() => SG.db.hearing(lite.hearing_id), null);
    if (!h) return null;
    const evs = (db(() => SG.db.events({ kinds: ["action", "vote"] }), []) || []).filter((e) => e.hearing === h.hearing_id && e.bill);
    const outcomes = {};
    for (const e of evs) (outcomes[e.bill] = outcomes[e.bill] || []).push({ text: outcomeOf(e), title: e.title, at: e.at, src: ids(e.src) });
    return {
      h, id: h.hearing_id, status: h.status, short: h.short, title: h.title, chamber: h.chamber, location: h.location, date: h.date,
      scheduled: h.scheduled || null, started_at: h.started_at, ended_at: h.ended_at,
      agenda: h.agenda, outcomes, stills: (h.stills || []).filter((x) => x && !x.pre_roll), moments: h.moments || [], route: h.route, src: ids(h.src),
      posted_text: h.posted_text || null, start_text: h.start_text || null,
      start_label: h.start_label || null, start_exact: !!h.start_exact, start_src: h.start_src || [], when_label: h.when_label || null, when_src: h.when_src || [],
    };
  }).filter(Boolean));

  L.committee = (slug) => {
    const c = db(() => SG.db.committee(slug), null);
    if (!c) return null;
    const meetings = L.meetingsOf(c);
    const st = L.meetingState(c);
    const moments = meetings.flatMap((m) => m.moments).filter((m) => /^confirmed/i.test(m.speaker_status || "") && m.excerpt && past(m.ends_at))
      .sort((a, b) => msOf(b.at) - msOf(a.at));
    const bills = (c.bills || []).map((ref) => {
      const b = db(() => SG.db.bill(ref), null);
      if (!b) return null;
      const out = meetings.flatMap((m) => (m.outcomes[b.bill_id] || []).map((o) => ({ ...o, meeting: m })));
      return { bill: b.bill_id, ref: b.ref, route: b.route, title: b.title_plain, status: b.status && past(b.status.at) ? b.status.text : null, status_src: ids(b.status && b.status.src), outcomes: out, src: ids(b.src) };
    }).filter(Boolean);
    const leaders = (c.roster || []).filter((r) => r.role && r.role !== "member").sort((a, b) => (ROLE_RANK[a.role] ?? 9) - (ROLE_RANK[b.role] ?? 9));
    const members = (c.roster || []).filter((r) => !r.role || r.role === "member");
    return { c, meetings, state: st, moments, bills, leaders, members, on_roster: (c.roster || []).filter((r) => r.listed_by !== "agenda").length };
  };

  /* landed: ids whose time fell between two clock readings; the surfaces keep the set while the page lives */
  L.landedBetween = (prev, cur, list, key = "at") => (list || []).filter((x) => x && x[key] && msOf(x[key]) > prev && msOf(x[key]) <= cur).map((x) => x.ref || x.id);

  /* posters that are the Senate's on-screen bill card (black frame, printed title) are not a picture of the room;
     the card shows the speaker's official portrait instead */
  const darkFrame = (img) => {
    try {
      const cv = document.createElement("canvas");
      cv.width = 32; cv.height = 18;
      const cx = cv.getContext("2d", { willReadFrequently: true });
      cx.drawImage(img, 0, 0, 32, 18);
      const d = cx.getImageData(0, 0, 32, 18).data;
      let dark = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 96) dark++;
      return dark / (d.length / 4) > 0.62;
    } catch (e) { return false; }
  };
  L.wirePosters = (root) => {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("img[data-people-poster]").forEach((img) => {
      const go = () => {
        const card = img.closest("[data-people-mo]");
        if (card && darkFrame(img)) card.classList.add("is-slide");
        img.removeAttribute("data-people-poster");
      };
      if (img.complete && img.naturalWidth) go();
      else { img.addEventListener("load", go, { once: true }); img.addEventListener("error", () => img.removeAttribute("data-people-poster"), { once: true }); }
    });
  };

  /* ---------- small parts ---------- */
  /* "Watch live" is the one live action: the shared spruce button with the live dot, as on Today and Bill */
  const watchLive = (href) => (can("watch") && allow(href || "#/watch") ? ui.button("Watch live", { kind: "spruce", live: true, size: "s", href: href || "#/watch" }) : "");
  /* the live strip's action row; empty when Watch is walled off */
  const nowAct = (href) => { const b = watchLive(href); return b ? `<div class="people-now-act">${b}</div>` : ""; };
  const sec = (title, o = {}) =>
    `<div class="people-sec-h"><h2 class="sg-sec"${o.id ? ` id="${esc(o.id)}"` : ""} data-ui>${esc(title)}</h2>${o.aside || ""}</div>`;
  /* each teammate in their own hue: kit-ui's ui.initials (same call count.js makes) */
  const initials = (t, o = {}) => (!t ? "" : typeof ui.initials === "function" ? ui.initials(t, { size: o.lg ? "lg" : "md" }) : `<span class="people-ini${o.lg ? " people-ini--lg" : ""}" aria-hidden="true"${srcAttr(t.src)}>${esc(t.initials || "")}</span>`);
  const quiet = (text, o = {}) => `<p class="people-quiet"${tag(o.src)}>${esc(text)}</p>`;
  const chev = () => ui.icon("chev-r", "people-chev");
  const dayLabel = (at) => (sameDay(at, now()) ? "Today" : SG.time.date(at));
  /* when a committee last met, as a sentence start: "Met earlier today" or "Last met Tue, May 5" */
  /* a start the record placed: plain when called to order, the posting when only posted, else not posted */
  const startText = (m) => {
    if (m.start_exact && m.started_at) return { text: `Started ${clockOf(m.started_at)}`, src: m.start_src };
    if (m.start_label) return { text: m.start_label, src: m.start_src };
    return { text: "Start time not posted", src: [] };
  };
  const startLine = (h, m) => {
    const x = startText({ ...m, started_at: m.started_at || h.started_at, start_exact: m.start_exact != null ? m.start_exact : h.start_exact, start_label: m.start_label || h.start_label, start_src: (m.start_src && m.start_src.length ? m.start_src : h.start_src) || [] });
    return `<span class="people-now-since"${tag(x.src, h.src)}>${esc(x.text)}</span>`;
  };
  /* rooms print as the record names them, without building codes nobody outside the Capitol reads ("OSC", ", MAC");
     a bare code prints nothing (OWN-E14) */
  /* a committee's name in data's one style (SG.say "committee", rule 35); the short name is the fallback */
  /* SG-65: the record's committee names come in sentence case after a hyphen or slash ("Joint Budget-peer Review",
     "Claims Review/litigation"); a committee name reads in title case, so the word after the mark takes its capital.
     Text only: SG.people.cmCase(html) leaves tags and attributes as they are. */
  const cmCaseText = (t) => String(t || "").replace(/([A-Za-z]{2,})([-/])([a-z])/g, (m, a, s, c) => `${a}${s}${c.toUpperCase()}`);
  const cmCase = (html) => String(html == null ? "" : html).replace(/(^|>)([^<]*)/g, (m, a, t) => a + cmCaseText(t));
  const cmName = (c) => cmCase((c && SG.say ? db(() => SG.say("committee", c.id || c.committee_id), "") : "") || esc((c && (c.short || c.name)) || ""));
  const roomName = (h) => (h && SG.say ? db(() => SG.say("room", h), "") : "") || esc((h && (h.short || h.title)) || "");
  const place = (loc) => String(loc || "").split(/,\s*/).filter((x) => x && !/^[A-Z]{2,5}$/.test(x.trim())).join(", ");
  /* when a committee last met: data's one label (rule 25, "Met until 8:37 AM"), sentence case; another day leads with the day */
  const cap1 = (x) => String(x || "").replace(/^./, (c) => c.toUpperCase());
  const metLine = (at, h) => {
    const said = h && SG.say && SG.say.text ? db(() => SG.say.text("met", h), "") : "";
    if (said) return said;
    return h && h.met_label ? cap1(h.met_label) : sameDay(at, now()) ? "Met today" : `Last met ${SG.time.date(at)}`;
  };
  const clockOf = (at) => SG.time.clock(at);


  /* ---------- sponsor chips (SG-71): a bill's sponsors as the People pages draw a member ----------
     SG.people.find(x) turns a slug, a sponsor entry ({slug, name}), a person or a printed name ("Jonathan Dismang",
     "Rep. Les Eaves") into the member's record (portrait, route, display name), or null when the record has no
     such member (a committee as sponsor: "Joint Budget Committee").
     SG.people.sponsorsOf(bill) gives {lead, co, src} for a bill: a SG.db bill record (lead_sponsor,
     other_primary_sponsors, sponsors), a Bills lane record ({sponsor: "Bryan King"}) or a bill key ("2026S1:HB1001").
     SG.people.sponsorChips(sp, o) (also SG.ui.peopleSponsorChips) draws them: each a rectangular portrait (SG.ui.portrait)
     and the name, linked to the member's page; a member with no photo keeps the empty portrait with their initials.
       o.max      chips before the rest fold into "+N" (lead sponsors always show)
       o.moreHref where "+N" goes (else it is plain text); o.moreAttrs makes it a button with those attributes;
                  o.moreWord follows the count ("+73 co-sponsors")
       o.lead     false leaves the lead sponsors out (o.co false the co-sponsors)
       o.layout   "wrap" (default: one flowing line) or "grid" (columns, for a full list)
       o.bare     drop "Rep." and "Sen." (a heading already names the chamber)
       o.label    a quiet label before the chips ("By") */
  const PN = (SG.people = SG.people || {});
  let PEOPLE_BY = null;
  const SUFFIX_RX = /^(?:jr|sr|ii|iii|iv)\.?$/i;
  const nameKey = (s) => {
    const w = String(s || "").replace(/^(?:Rep|Sen|Representative|Senator)\.?\s+/i, "").replace(/,/g, " ").split(/\s+/).filter((x) => x && !SUFFIX_RX.test(x) && !/^[A-Z]\.?$/.test(x));
    return w.length >= 2 ? `${w[0]} ${w[w.length - 1]}`.toLowerCase() : "";
  };
  const peopleIndex = () => {
    if (PEOPLE_BY) return PEOPLE_BY;
    const slug = new Map(), name = new Map();
    for (const p of db(() => SG.db.people(), []) || []) {
      if (!p || !p.slug) continue;
      slug.set(p.slug, p);
      for (const k of uniq([nameKey(p.name), nameKey(p.display_name), nameKey(p.full_name)])) name.set(k, name.has(k) && name.get(k) !== p ? null : p);
    }
    PEOPLE_BY = { slug, name };
    return PEOPLE_BY;
  };
  const photoOf = (p) => !!(p && (p.portrait ? p.portrait.thumb || p.portrait.file || p.portrait.full : p.file || p.full));
  PN.find = (x) => {
    if (!x) return null;
    const ix = peopleIndex();
    if (typeof x === "string") return ix.slug.get(x) || ix.name.get(nameKey(x)) || null;
    const hit = (x.slug && ix.slug.get(x.slug)) || ix.name.get(nameKey(x.display_name || x.name)) || null;
    /* the record's own entry keeps its words and sources; the member's record fills in the portrait and the page */
    return hit ? { ...hit, ...x, portrait: photoOf(x) ? x.portrait : hit.portrait, route: x.route || hit.route, display_name: x.display_name || hit.display_name } : (x.route || x.slug ? x : null);
  };
  PN.sponsorsOf = (bill) => {
    let b = bill;
    if (typeof b === "string") {
      const BL = SG.lane && SG.lane.bills;
      const rec = BL && typeof BL.get === "function" ? db(() => BL.get(b), null) : null;
      const m = rec && typeof BL.model === "function" ? BL.model(rec) : null;
      b = (m && m.bill) || rec;
    }
    if (b && b.bill && !b.lead_sponsor && !b.sponsor) b = b.bill;
    if (!b) return { lead: [], co: [], src: [] };
    if (b.lead_sponsor || (b.sponsors && b.sponsors.length)) {
      const lead = [b.lead_sponsor, ...(b.other_primary_sponsors || [])].map(PN.find).filter(Boolean);
      const has = new Set(lead.map((p) => p.slug));
      const co = (b.sponsors || []).filter((s) => s && !has.has(s.slug)).map(PN.find).filter(Boolean)
        .sort((a, c) => String(a.last_name || nameKey(a.name).split(" ").pop()).localeCompare(String(c.last_name || nameKey(c.name).split(" ").pop())));
      return { lead, co, src: ids(b.ref || b.src) };
    }
    const p = b.sponsor ? PN.find(b.sponsor) : null;
    return { lead: p ? [{ ...p, src: ids(b.src, p.src) }] : [], co: [], src: ids(b.src), text: p ? "" : b.sponsor || "" };
  };
  const initialsOf = (p) => { const w = bare(p).replace(/,.*$/, "").split(/\s+/).filter((x) => x && !SUFFIX_RX.test(x)); return w.length ? (w[0][0] + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase() : ""; };
  /* the face: the member's portrait, or the same empty portrait with their initials when the record has no photo */
  PN.face = (p, o = {}) => {
    const img = ui.portrait(p, { size: o.size || "s", square: true, alt: "" });
    return photoOf(p) ? img : `<span class="people-spc-face" aria-hidden="true">${img}<span class="people-spc-ini">${esc(initialsOf(p))}</span></span>`;
  };
  PN.chip = (p, o = {}) => {
    if (!p) return "";
    /* the record joins first and last names with a no-break space; a narrow grid cell needs to wrap between them */
    const nm = String(o.bare ? bare(p) : p.display_name || p.name || "").replace(/\u00a0/g, " ").replace(/^(Rep\.|Sen\.) /, "$1\u00a0");
    const inner = `${PN.face(p)}<span class="people-spc-n">${esc(nm)}</span>`;
    return p.route && allow(p.route) ? `<a class="people-spc" href="${esc(p.route)}"${tag(p.src)}>${inner}</a>` : `<span class="people-spc"${tag(p.src)}>${inner}</span>`;
  };
  PN.sponsorChips = (sp, o = {}) => {
    if (!sp) return "";
    if (Array.isArray(sp)) sp = { lead: [], co: sp.map(PN.find).filter(Boolean) };
    const lead = o.lead === false ? [] : sp.lead || [];
    const co = o.co === false ? [] : sp.co || [];
    if (!lead.length && !co.length) return sp.text ? `<span class="people-spc-txt"${tag(sp.src)}>${esc(sp.text)}</span>` : "";
    const max = o.max == null ? Infinity : Math.max(0, o.max);
    const shown = co.slice(0, max), rest = co.length - shown.length;
    const n = `+${rest}${o.moreWord ? ` ${esc(o.moreWord)}` : ""}`;
    const more = !rest ? "" : o.moreAttrs ? `<button type="button" class="people-spc-more" ${o.moreAttrs}${tag(sp.src)}>${n}</button>`
      : o.moreHref ? `<a class="people-spc-more" href="${esc(o.moreHref)}"${tag(sp.src)}>${n}</a>` : `<span class="people-spc-more"${tag(sp.src)}>${n}</span>`;
    const items = [...lead.map((p) => PN.chip(p, o)), ...shown.map((p) => PN.chip(p, o))].map((h) => `<li>${h}</li>`).join("") + (more ? `<li>${more}</li>` : "");
    return `<div class="people-spcs people-spcs--${o.layout === "grid" ? "grid" : "wrap"}${o.cls ? " " + esc(o.cls) : ""}">` +
      (o.label ? `<span class="people-spcs-l" data-ui>${esc(o.label)}</span>` : "") + `<ul class="people-spcs-ul">${items}</ul></div>`;
  };
  ui.peopleSponsorChips = PN.sponsorChips;
  PN.cmCase = cmCase;

  /* ---------- the member's head: portrait, kicker, name, seat, follow ---------- */
  /* B: the kit's kicker (seat, district, committee count) over the plain name, then the gavels they hold and their
     ArkLeg page on one line */
  ui.peopleHead = (p, o = {}) => {
    if (!p) return "";
    const level = o.level || db(() => SG.db.followLevel(p.id), null) || "Off";
    const seat = p.role_title || (p.chamber === "S" ? "Senator" : p.chamber === "H" ? "Representative" : "");
    const link = p.arkleg_url ? `<a class="people-ext" href="${esc(p.arkleg_url)}" target="_blank" rel="noopener noreferrer" data-ui>ArkLeg page${ui.icon("link")}</a>` : "";
    const board = o.board || "";
    const cms = o.committees || [];
    const kick = [
      seat ? `<span class="pg-kick-n"${tag(p.src)}>${esc(seat)}</span>` : "",
      p.district_label ? `<span class="pg-kick-i"${tag(p.src)}>${esc(p.district_label)}</span>` : "",
      cms.length ? `<span class="pg-kick-i"${tag(cms.map((c) => c.src))}>${esc(cms.length === 1 ? "1 committee" : `${cms.length} committees`)}</span>` : "",
    ].join("");
    const gavels = cms.filter((c) => c.role === "chair" || c.role === "co_chair").map((c) =>
      `<span class="people-lead-i"${tag(c.src)}><span class="people-lead-r">${esc(ROLE[c.role])}</span> <a href="${esc(c.route)}">${cmName(c.rec && (c.rec.id || c.rec.committee_id) ? c.rec : c)}</a></span>`).join("");
    return `<header class="people-head${board ? " has-seat" : ""}" data-ref="${esc(p.id)}">` +
      `<div class="people-head-face">${ui.portrait(p, { size: "l", square: true, alt: (p.portrait && p.portrait.alt) || "" })}</div>` +
      `<div class="people-head-txt">` +
      (kick ? `<p class="pg-kick">${kick}</p>` : "") +
      `<h1 class="pg-title people-name"${navT()}${tag(p.src)}>${esc(bare(p) || p.name || p.full_name)}</h1>` +
      (gavels || link ? `<p class="people-seat${gavels ? " people-lead" : ""}">${gavels}${link}</p>` : "") +
      `</div>` + board +
      `<div class="people-head-act" data-follow="${esc(p.id)}">` +
      `<span class="people-follow-l" data-ui>Follow</span>${ui.seg(["All", "Major", "Off"], level, { name: "follow", aria: `Follow level for ${p.display_name || p.name}` })}` +
      `</div></header>`;
  };

  /* the member's seat on their chamber's board: the latest roll call they sat in, their seat ringed and lit with their
     own vote (ui.rollCall o.me), so the page leads with the person and the lit seat (rule 44) */
  ui.peopleSeat = (v = {}) => {
    const p = v.p || {};
    const x = (v.votes || []).filter((r) => r && r.at && SG.clock.isPast(r.at) && r.vote && r.vote.members && r.vote.members.length)
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
    if (!x || !ui.rollCall) return "";
    const vote = x.vote;
    const me = p.slug || p.legislator_id || "";
    if (!vote.members.some((m) => String(m.slug || m.legislator_id || "") === String(me))) return "";
    const arc = ui.rollCall(vote, { layout: "arc", state: "after", me, line: false, tallies: false, cls: "people-seat-arc" });
    if (!arc) return "";
    const ch = vote.chamber_name || p.chamber_name || "";
    /* rule 57: the caption names the event, "SB1 roll call · Tue 9:21 AM" ("HB1001 roll call · 9:17 AM" today); the dot sits
       in the gap before the time and is clipped when the time wraps, so no line starts or ends on it (rule 58) */
    return `<figure class="people-head-seat" data-vote="${esc(String(vote.id || ""))}" aria-label="${esc(`${ch ? ch + " seat on the " : "Seat on the "}${x.bill || ""} roll call`)}">${arc}` +
      `<figcaption class="people-seat-cap"><span${tag(x.src)}>${esc(`${x.bill || ""} roll call`.trim())}</span><span class="people-seat-at">${ui.time(x.at, { src: x.src })}</span></figcaption></figure>`;
  };

  /* ---------- now: speaking, in a live room, or next ---------- */
  const stillBox = (st, o = {}) => (st && st.file
    ? `<div class="people-now-ph"><img src="${esc(st.file)}" alt="${esc(o.alt || st.alt || "")}" decoding="async"${srcAttr(st.src)}>` +
      (st.at ? `<span class="sg-photo-cap sg-still-cap"${tag(st.src)}>${esc(ui.stillCaption ? ui.stillCaption(st, st.caption ? null : o.cap || "Video still") : `${o.cap || "Video still"}, ${clockOf(st.at)}`)}</span>` : "") + `</div>` : "");
  /* OWN-O50: the roll call in data's one chip form ("9:17 AM roll call", "Tue 9:21 AM roll call"; SG.say "rollcall") */
  const exRoll = (x) => {
    const vid = x && x.vote && x.vote.id;
    const said = vid && SG.say ? db(() => SG.say("rollcall", vid), "") : "";
    return said || `<span${tag(x && x.src)}>${esc(`${clockOf(x.at)} roll call`)}</span>`;
  };
  ui.peopleNow = (n, o = {}) => {
    if (!n) return o.empty ? `<div class="people-now people-now--quiet${o.cls ? " " + o.cls : ""}">${quiet(o.empty)}</div>` : "";
    if (n.kind === "speaking" || n.kind === "room") {
      const h = n.hearing || {};
      /* the room in data's one wording ("Senate floor", "Joint Budget"; SG.say "room") */
      const room = h.short || h.title || "";
      const roomH = h.hearing_id || h.id ? roomName(h) : esc(room);
      const kicker = n.kind === "speaking" ? "Speaking now" : n.floor ? (h.chamber_name ? `${h.chamber_name} in session` : "In session now") : "Committee meeting now";
      const line = n.kind === "speaking"
        ? (n.bills && n.bills.length ? `<p class="people-now-t"${tag(n.bill_src, n.src)}>On ${esc(n.bills.join(", "))}, ${roomH}</p>` : `<p class="people-now-t"${tag(n.src)}>${roomH}</p>`)
        : o.excused && n.floor ? `<p class="people-now-t"><span${tag(o.excused.src)}>Excused</span> \u00b7 ${exRoll(o.excused)}</p>`
        : `<p class="people-now-t"${tag(n.src)}>${roomH}${n.bill ? `<span${tag(n.bill_src)}>. ${esc(n.bill)} is up.</span>` : ""}</p>`;
      const since = n.kind === "speaking" ? n.since : h.started_at;
      /* a room frame shows whoever had the floor, and stills carry no speaker. Beside this member's name and portrait
         it reads as a picture of them, so only a frame taken during their own turn (the speaking case) is shown. */
      const still = n.kind === "speaking" ? n.still : null;
      const alt = still ? `${room}, ${SG.time.date(still.at || since)}, ${clockOf(still.at || since)}` : "";
      const cap = n.floor || (!(h.committees || []).length && h.chamber_name) ? `${h.chamber_name || "Floor"} floor video` : "Meeting room video";
      return `<section class="people-now is-live${still && still.file ? " has-ph" : ""}" aria-label="${esc(kicker)}"${srcAttr(n.src)}>` + stillBox(still, { alt, cap }) +
        `<div class="people-now-b"><div class="people-now-k">${ui.kind(kicker, { live: true })}${since ? `<span class="people-now-since" data-ui>since ${ui.time(since, { fmt: "clock", src: n.src })}</span>` : ""}</div>` +
        line +
        nowAct(h.route || "#/watch") + `</div></section>`;
    }
    const it = n.item || {};
    const when = it.at ? clockOf(it.at) : it.time_text || "";
    const day = it.at && !sameDay(it.at, now()) ? `${SG.time.date(it.at)}, ` : "";
    const where = it.hearing && it.hearing.location ? place(it.hearing.location) : "";
    const nxH = it.route || "#/calendar", nxA = allow(nxH);
    return `<${nxA ? "a" : "div"} class="people-now people-now--next${o.cls ? " " + o.cls : ""}"${nxA ? ` href="${esc(nxH)}"` : ""}${srcAttr(it.src)}>` +
      `${ui.tile({ kind: it.at ? "time" : "icon", icon: "calendar", at: it.at, tone: "ink", src: it.src })}` +
      `<span class="people-now-b"><span class="people-now-k" data-ui>Next in their rooms</span>` +
      `<span class="people-now-t"${tag(it.src)}>${esc(it.title || "")}</span>` +
      `<span class="people-now-s"${tag(it.src)}>${esc(day + when)}${where ? ` · ${esc(where)}` : ""}</span></span>${nxA ? `${chev()}</a>` : "</div>"}`;
  };

  /* ---------- moments strip: confirmed speaker, verbatim words, each opens Watch at that moment ---------- */
  /* a moment's room in data's one wording ("Senate floor"; SG.say "room"), never "Senate floor session" */
  const roomOf = (m) => (SG.say && SG.say.text ? db(() => SG.say.text("room", m.hearing_id || m.hearing_ref), "") : "") || m.hearing_title || "";
  /* a still from the moment's own span whose record names its speaker in frame (st.person), or null */
  const ownFrame = (m) => {
    const sp = m.speaker || {};
    const want = new Set([sp.id, sp.legislator_id, sp.legislator_id ? `leg:${sp.legislator_id}` : null].filter(Boolean).map(String));
    if (!want.size) return null;
    const h = db(() => SG.db.hearing(m.hearing_id || m.hearing_ref), null);
    const t0 = msOf(m.at), t1 = msOf(m.ends_at || m.at);
    return ((h && h.stills) || []).find((st) => {
      if (!st || !st.file || !st.person || !st.at) return false;
      const pid = typeof st.person === "object" ? st.person.id || st.person.legislator_id : st.person;
      return want.has(String(pid)) && msOf(st.at) >= t0 && msOf(st.at) <= t1 && past(st.at);
    }) || null;
  };
  const momentCard = (m, o = {}) => {
    const sp = m.speaker || {};
    const src = noGen(m.id, m.caption_src, m.speaker_src, sp.src);
    const isNew = o.landed && o.landed.has(m.id);
    const room = roomOf(m);
    const at = m.at;
    const alt = `${room}, ${SG.time.date(at)}, ${clockOf(at)}`;
    /* SG.db says what the poster frame is (poster_kind room, slate or pre_roll); only a room frame shows. Without it,
       L.wirePosters checks the loaded frame for the dark bill slide. */
    const pk = m.poster_kind || "";
    /* OWN-O51: where the card prints the speaker's name (a committee's page), a room frame is not known to show that
       speaker (it can show the witness table), so a still that names the speaker inside the moment's own span leads, or,
       with none in the record, the speaker's public portrait on the spruce field. Never a frame of other people beside a name */
    const own = o.speaker ? ownFrame(m) : null;
    const usePoster = o.speaker ? !!own : !!m.poster && (!pk || pk === "room");
    const poster = own ? `<img src="${esc(own.file)}" alt="${esc(alt)}" decoding="async"${srcAttr(own.src)}>`
      : usePoster ? `<img src="${esc(m.poster)}" alt="${esc(alt)}" decoding="async"${pk ? "" : " data-people-poster"}${srcAttr(m.poster_src)}>` : "";
    /* round 6 (OWN-O5): with no frame of the speaker inside the moment, the slide is designed, not flat: the speaker's
       portrait, larger and centred, on a dimmed, blurred crop of the room (too soft for any face in it to read beside the name) */
    const roomBg = o.speaker && !own && m.poster && (!pk || pk === "room")
      ? `<img class="people-mo-room" src="${esc(m.poster)}" alt="" aria-hidden="true" decoding="async"${srcAttr(m.poster_src)}>` : "";
    /* shown only when the poster is the chamber's bill slide: the bill it names, set on the spruce field */
    const bills = (m.bills || []).map((r) => String(r).split(":").pop()).filter(Boolean);
    const billMark = bills.length ? `<span class="people-mo-bill"${tag(m.bill_src, m.id)}>${esc(bills.join(" "))}</span>` : "";
    return `<a class="people-mo${isNew ? " is-landed" : ""}${usePoster ? "" : " is-slide"}${!usePoster && roomBg ? " is-room" : ""}" href="${esc(m.route)}" data-people-mo data-quote data-ref="${esc(m.id)}"${src.length ? ` data-src="${esc(src.join(" "))}"` : ""}>` +
      `<span class="people-mo-ph">${poster}${!usePoster ? roomBg : ""}${billMark}<span class="people-mo-face">${ui.portrait(sp, { size: !usePoster && roomBg ? "xl" : "l", alt: "" })}</span>` +
      `<span class="people-mo-dur"${tag(m.src && noGen(m.src))}>${ui.icon("play")}${esc(SG.time.mmss(m.dur_ms || 0))}</span></span>` +
      `<span class="people-mo-b">` +
      `<span class="people-mo-k">${ui.kind(room, { tick: "spruce", src: noGen(m.hearing_ref, m.src) })}<span class="people-mo-tm">${ui.time(at, { src: noGen(m.src) })}</span></span>` +
      (o.speaker ? `<span class="people-mo-by"${tag(sp.src)}>${esc(sp.display_name || m.speaker_name || "")}</span>` : "") +
      `<blockquote class="people-mo-q"${srcAttr(m.caption_src)}>${esc(m.excerpt)}</blockquote>` +
      `</span></a>`;
  };
  /* the member page opens on their latest moment: that moment's own poster (the speaker at that time) with the quote on
     a scrim and the speaker's portrait byline. Verbatim, 30 words or fewer, cut at a full stop; a line that starts
     mid-sentence opens with an ellipsis. Shown only once the moment has ended by the clock. */
  L.heroQuote = (m) => {
    const ql = m.quote_line && m.quote_line.text ? m.quote_line : null;
    let text = String((ql && ql.text) || m.excerpt || "").trim();
    if (!text) return null;
    const w = text.split(/\s+/);
    if (w.length > 30) {
      const cut = w.slice(0, 30).join(" ");
      const stop = cut.lastIndexOf(". ");
      if (stop < 0 && !/[.?!]$/.test(cut)) return null;
      text = stop > 0 ? cut.slice(0, stop + 1) : cut;
    }
    if (/^[a-z]/.test(text)) text = `...${text}`;
    return { text, at: (ql && ql.at) || null, end: (ql && ql.end) || m.ends_at, src: (ql && ql.src) || [] };
  };
  L.heroMoment = (v) => {
    const m = (v.moments || []).filter((x) => x.poster && x.ends_at && past(x.ends_at)).sort((a, b) => msOf(b.at) - msOf(a.at))[0];
    const q = m ? L.heroQuote(m) : null;
    return m && q && !(q.end && !past(q.end)) ? { m, q } : null;
  };
  L.hero = (v) => {
    if (!can("watch")) return "";
    const hm = L.heroMoment(v);
    if (!hm) return "";
    const { m, q } = hm;
    /* quote_line carries the line's own clock from word timing, exact to the second: no "about" */
    const fig0 = ui.quote(m, { text: q.text, at: q.at || undefined, about: q.at ? false : undefined, size: "l" });
    if (!fig0) return "";
    /* the page's h1 already names the member and its head says the seat ("Senate District 15"): the quote band keeps
       only the time (rule 39; rule 66, one statement of each fact per screen) */
    const fig = fig0.replace(/<span class="sg-quote-name">[^<]*<\/span>/, "")
      .replace(/(<span class="sg-quote-seat">)<span>[^<]*<\/span>/, "$1")
      .replace('<span class="sg-quote-at"><span class="sg-quote-sep" aria-hidden="true">·</span>', '<span class="sg-quote-at">');
    /* the speaker's own frame from this moment's recording when there is one (a clip can open on the chamber's title
       card, so its poster shows no face; Today keeps the frame list), else the moment's poster */
    const T = SG.lane.today;
    let f = null;
    try { f = T && typeof T.frameOf === "function" ? T.frameOf(m) : null; } catch (e) { f = null; }
    const img = f && f.file && past(f.at) ? { file: f.file, src: f.src, pos: f.pos, posDesk: f.posDesk } : { file: m.poster, src: ids(m.poster_src, m.id) };
    const billName = (b) => { try { const x = SG.db.bill(b); if (x && x.label) return x.label; } catch (e) { /* not a bill */ } return String(b).replace(/^bill:[^:]+:/, ""); };
    const topic = (m.bills && m.bills.length) ? `<span${tag(m.bill_src, m.bills, m.id)}>On ${esc(m.bills.map(billName).join(", "))}</span>` : "";
    return `<section class="people-hero sg-field sg-field--spruce" aria-label="Latest moment">` +
      `<a class="people-hero-ph" href="${esc(m.route)}" aria-label="${esc(`Play the moment, ${m.speaker_name || ""}`)}"><img src="${esc(img.file)}" alt="${esc(`${m.speaker_name || ""}, ${m.hearing_title || ""}`)}" decoding="async"${img.pos ? ` style="--pos:${esc(img.pos)};--pos-d:${esc(img.posDesk || img.pos)}"` : ""}${srcAttr(img.src)}></a>` +
      `<div class="people-hero-on"><p class="people-hero-k">${ui.kind(roomOf(m) || "On video", { src: m.src })}${topic}</p><div class="people-hero-q"${srcAttr(q.src)}>${fig}</div></div></section>`;
  };
  ui.peopleMoments = (list = [], o = {}) => {
    if (!can("watch")) return "";
    if (!list.length) return quiet(o.empty || "No moments on video yet.", { src: o.emptySrc });
    const shown = list.slice(0, o.max || 6);
    const more = o.more ? `<a class="people-more people-more--mos" href="${esc(o.more.href)}"${tag(o.more.src)}><span>${esc(o.more.label)}</span>${chev()}</a>` : "";
    /* the quotes are machine transcript with a confirmed speaker: say so once, under the section head (rule 24) */
    /* rule 18: a list says its order; the moments run newest first */
    const ord = shown.length > 1 ? `<span data-ui>Newest first</span> · ` : "";
    const mach = ord ? `<p class="people-mos-k">${ord.replace(/ · $/, "")}</p>` : "";
    return `${mach}<div class="people-mos${shown.length === 1 ? " is-one" : ""}" role="list">${shown.map((m) => `<div class="people-mos-i" role="listitem">${momentCard(m, o)}</div>`).join("")}</div>${more}`;
  };

  /* ---------- roll calls with the member's position ---------- */
  ui.peopleVotes = (list = [], o = {}) => {
    if (!list.length) return quiet(o.empty || "No roll calls for this member in the record this week.");
    return `<div class="people-votes${o.rail ? " people-votes--rail" : " sg-list"}">${list.map((v) => {
      const t = (v.vote && v.vote.tally) || {};
      const isNew = o.landed && o.landed.has(v.ref);
      const ch = (v.vote && v.vote.chamber_name) || "";
      return `<a class="people-vote${o.rail ? "" : " sg-list-i people-vote--i"}${isNew ? " is-landed" : ""}" href="${esc(v.route)}" data-ref="${esc(v.ref)}"${srcAttr(v.src)}>` +
        /* rule 43: the lamp tile from the vote record, so its seats light in call order (the member's own among them) */
        ui.tile({ kind: "vote", ...(v.vote && v.vote.tally ? { vote: v.vote } : { yes: t.yes, no: t.no }), tone: isNew ? "brass" : "slate", src: v.src }) +
        `<span class="people-vote-txt"><span class="people-vote-meta">${ui.kind(`${ch} vote`, { tick: "slate", src: v.src })}${ui.time(v.at, { src: v.src })}</span>` +
        `<span class="people-vote-h"${tag(v.src)}>${esc(v.bill)}${v.title ? `<span class="people-vote-sub">${esc(v.title)}</span>` : ""}</span>` +
        `<span class="people-vote-dek"${tag(v.vote && v.vote.src)}>${scoreHTML(voteLine(v.vote))}</span></span>` +
        `<span class="people-vote-pos ${POS_CLS[v.pos] || "is-other"}"${tag(v.src)}>${esc(chipWord(v.pos))}</span></a>`;
    }).join("")}</div>`;
  };

  /* ---------- on your counts: the team layer ---------- */
  /* the expected count in the phrasebook's one wording ("Expected 29 yes, 6 no · 18 needed") */
  const expSaid = (k) => (SG.say ? db(() => SG.say("expected", k.ref) || SG.say("expected", k), "") : "");
  const whenLine = (a) => {
    /* OWN-O50: an excused member's line is the roll call in data's one form ("9:17 AM roll call") */
    const rc = a.pos === "excused" && a.vote && SG.say && SG.say.of ? db(() => SG.say.of("rollcall", a.vote), null) : null;
    if (rc && rc.text) return rc.text;
    const day = sameDay(a.at, now()) ? "" : `${SG.time.date(a.at)}, `;
    return `${day}${clockOf(a.at)}${a.pos === "excused" ? " roll call" : ""}`;
  };
  /* the team's marks on this member for one count, newest first (the count's own History, SG.lane.count.model): who
     marked them, which tab, what, and when. Nothing marked yet: no list. The words match the count page's History. */
  const MARK_WORD = { yes: "Yes", maybe: "Maybe", no: "No" };
  const markWord = (p) => (SG.say && SG.say.text ? db(() => SG.say.text("position", p), "") : "") || MARK_WORD[p] || "";
  const markTrail = (k) => {
    const C = SG.lane && SG.lane.count;
    const M = C && typeof C.model === "function" ? db(() => C.model(k.bill, k.chamber), null) : null;
    const list = M && M.hist ? [...(M.hist.get(k.member) || [])].reverse() : [];
    if (!list.length) return "";
    const team = db(() => SG.db.team, null) || {};
    const rows = list.slice(0, 6).map((e) => {
      const by = M.mate ? M.mate(e.by) : null;
      /* the name stays whole on a phone line ("Owen Pace", never "Owen" / "Pace") */
      const name = String(by && team.me && by.id === team.me.id ? "you" : by ? by.name : "a teammate").replace(/ /g, " ");
      const verb = e.how === "carry" ? "Copied from committee by" : e.how === "clear" ? "Cleared by" : "Marked by";
      const when = e.at ? `${dayLabel(e.at)}, ${clockOf(e.at)}` : "";
      return `<li class="people-mk"${tag(by && by.src)}><span class="people-mk-pos" data-pos="${esc(e.pos || "none")}">${esc(`${e.tab === "committee" ? "Committee" : "Floor"} · ${e.pos ? markWord(e.pos) : "Cleared"}`)}</span>` +
        `<span class="people-mk-by">${esc(`${verb} ${name}`)}${when ? `<span class="people-mk-at">${esc(when)}</span>` : ""}</span></li>`;
    }).join("");
    const more = list.length > 6 ? `<li class="people-mk people-mk--more" data-ui>${esc(`${list.length - 6} earlier on the count page`)}</li>` : "";
    return `<div class="people-mks"><h3 class="people-team-t" data-ui>Team marks</h3><ol class="people-mk-list">${rows}${more}</ol></div>`;
  };
  const countRow = (k, o = {}) => {
    const e = k.expected;
    const a = k.actual;
    const landed = o.landed && o.landed.has(k.ref);
    const moved = k.moved;
    /* rule 56, data's one wording: "Voted no · Passed Senate 27-6" (SG.say "voted"): the vote on the chip, the result beside it */
    const vSaid = a && SG.say && SG.say.of ? db(() => SG.say.of("voted", { count: k.ref, member: k.member }), null) : null;
    const vShort = a && SG.say && SG.say.of ? db(() => SG.say.of("voted", { count: k.ref, member: k.member }, { short: true }), null) : null;
    const vRes = vSaid && vShort && vSaid.text.startsWith(vShort.text) ? vSaid.text.slice(vShort.text.length).replace(/^\s*\u00b7\s*/, "").trim() : "";
    /* rule 66 (round 6): when the page's Roll calls list already says the vote and the result ("Voted no", "Passed Senate
       27-6"), the team's card says only the team's side: whether the member voted as the count expected */
    const inList = !!(a && a.vote && o.listed && o.listed.has(a.vote));
    const held = inList && !moved && e && e.pos && e.pos === a.pos;
    const state = inList
      ? `<span class="people-cnt-state is-exp is-one is-held"${tag(e && e.src, a.src)}>${held ? "As expected" : "Not as expected"}</span>`
      : a
      ? `<span class="people-cnt-state is-voted is-one ${POS_CLS[a.pos] || "is-other"}" data-people-flip${tag((vShort && vShort.src) || a.src)}>${scoreHTML((vShort && vShort.text) || chipWord(a.pos))}</span>`
      : `<span class="people-cnt-state is-exp"${tag(e.src)}><span class="people-cnt-sl" data-ui>Expected</span> ${esc(posWord(e.pos))}</span>`;
    /* rule 56: once the vote lands, the vote and the result replace the forecast: "Voted no · Passed Senate 27-6", with no
       "Expected no." and no expected count; a member who moved keeps the brass "Expected yes" that marks the surprise */
    const after = a && moved ? `<p class="people-cnt-moved"${tag(moved.src, e.src)}>Expected ${esc(lower1(posWord(moved.expected)))}</p>` : "";
    const res = a ? vRes || String(a.label || "").trim() : "";
    const t = k.totals || {};
    return `<article class="people-cnt${landed ? " is-landed" : ""}${moved ? " is-moved" : ""}" data-ref="${esc(k.ref)}"${landed && a && a.vote ? ` data-vote="${esc(a.vote)}"` : ""}${srcAttr(k.src)}>` +
      `<a class="people-cnt-h" href="${esc(k.route)}"><span class="people-cnt-name"${tag(k.src)}>${esc(`${k.bill} ${k.chamber_name} count`)}</span>${chev()}</a>` +
      /* OWN-E56: after the roll call the line beside the chip is that roll call ("Voted no on HB1001 · 9:17 AM", "Excused from
         the 9:17 AM roll call"); the earlier vote the expectation came from stays behind Source */
      `<div class="people-cnt-row">${state}<div class="people-cnt-why${a ? " is-after" : ""}">` +
      (inList ? "" : a ? `<p class="people-cnt-basis"${tag((vRes && vSaid.src) || a.src)}>${scoreHTML(res || (ui.nbTime ? ui.nbTime(whenLine(a)) : whenLine(a)))}</p><span class="people-cnt-dot" data-ui aria-hidden="true">\u00b7</span>` : `<p class="people-cnt-basis"${tag(e.src)}>${esc(e.basis || "")}</p>`) +
      `${ui.button("Source", { kind: "quiet", size: "s", icon: "sources", act: "sources", cls: "people-cnt-src", attrs: `data-ids="${esc(ids(a && a.src, e.src).join(" "))}"` })}</div></div>` +
      after +
      (a ? "" : `<p class="people-cnt-tot"${tag(k.src, k.threshold_src, e.src)}>${expSaid(k) || esc(`Expected ${t.yes} yes, ${t.no} no${k.needed ? ` \u00b7 ${k.needed} needed` : ""}`)}</p>`) +
      (o.trail ? markTrail(k) : "") +
      `</article>`;
  };
  ui.peopleCounts = (v = {}, o = {}) => {
    if (!can("whip")) return "";
    const team = db(() => SG.db.team, null) || {};
    const firm = team.firm || null;
    const as = v.assignee;
    const notes = v.notes || [];
    const counts = v.counts || [];
    const who = as && as.teammate
      ? `<div class="people-as"${srcAttr(as.src)}>${initials(as.teammate)}<span class="people-as-t"><span class="people-as-n"${tag(as.src)}>${esc(as.teammate.name)}${team.me && as.teammate.id === team.me.id ? `<span class="people-you" data-ui>You</span>` : ""}</span>` +
        `<span class="people-as-s"${as.how === "set" ? " data-ui" : tag(as.src)}>${as.how === "set" ? "Assigned by you" : esc(as.teammate.role || as.teammate.covers || "")}</span></span>` +
        `${ui.button("Reassign", { kind: "secondary", size: "s", attrs: 'data-people-assign aria-haspopup="menu"' })}</div>`
      : `<div class="people-as"><span class="people-as-t"><span class="people-as-n" data-ui>Nobody assigned</span></span>${ui.button("Assign", { kind: "secondary", size: "s", attrs: 'data-people-assign aria-haspopup="menu"' })}</div>`;
    const noteRows = notes.slice(0, o.maxNotes || 4).map((n) => {
      const by = n.by || {};
      return `<li class="people-note${n.mine ? " is-mine" : ""}" data-note="${esc(n.id || "")}" data-mark="demo"${srcAttr(n.src)}>${initials(by)}<div class="people-note-b">` +
        `<p class="people-note-meta"><span${tag(by.src)}>${esc(team.me && by.id && by.id === team.me.id ? "You" : by.name || "")}</span>${ui.time(n.at, { src: n.src })}${n.on_label ? `<span class="people-note-on"${tag(n.src)}>On ${esc(n.on_label)}</span>` : ""}</p>` +
        `<p class="people-note-t"${n.mine ? " data-ui" : tag(n.src)}>${esc(n.text)}</p>` +
        (n.mine ? `<button class="people-note-x" type="button" data-people-note-del="${esc(n.id)}" data-ui>Delete</button>` : "") +
        `</div></li>`;
    }).join("");
    return `<section class="people-team" data-mark-scope aria-labelledby="people-counts-h">` +
      `<div class="people-team-h"><h2 class="sg-sec" id="people-counts-h" data-ui>On your counts</h2>${ui.flag("demo")}` +
      (firm ? `<span class="people-team-firm"${tag(firm.src)}>${esc(firm.name)}</span>` : "") + `</div>` +
      (counts.length ? counts.map((k) => countRow(k, { ...o, listed: new Set((v.votes || []).map((x) => x && x.vote && x.vote.id).filter(Boolean)) })).join("") : quiet(o.emptyCounts || "This member is not on a count your team keeps.")) +
      `<div class="people-team-sub"><h3 class="people-team-t" data-ui>Assigned to</h3>${who}</div>` +
      `<div class="people-team-sub"><h3 class="people-team-t" data-ui>Team notes</h3>` +
      (noteRows ? `<ul class="people-notes">${noteRows}</ul>` : quiet("No notes yet.")) +
      `<form class="people-note-new" data-people-note-form autocomplete="off"><label class="people-vh" for="people-note-in" data-ui>Write a note on this member</label>` +
      `<textarea id="people-note-in" class="people-note-in" rows="2" maxlength="280" placeholder="Write a note for the team" data-people-note-in></textarea>` +
      `${ui.button("Add note", { kind: "primary", size: "s", type: "submit" })}</form></div>` +
      `</section>`;
  };
  /* the teammate picker for the Reassign button: a menu inside its own Demo scope */
  ui.peopleAssignMenu = (cur, o = {}) => {
    const team = db(() => SG.db.team, null) || {};
    /* the current holder is on: ui.menu draws its check and aria-checked; the sheet has its own title, so only the popover repeats it as a heading */
    const items = (team.teammates || []).map((t) => {
      const on = !!(cur && cur.teammate && cur.teammate.id === t.id);
      return { label: t.name, val: t.id, on, icon: "person", src: t.src, aside: esc(t.role || "") };
    });
    return `<div data-mark-scope class="people-menu">${ui.menu([o.sheet ? null : { heading: "Assign to a teammate" }, ...items], { sheet: o.sheet, label: "Assign to a teammate" })}` +
      `<div class="sg-menu-foot">${ui.flag("demo")}</div></div>`;
  };

  /* ---------- committees a member sits on ---------- */
  ui.peopleCommittees = (list = [], o = {}) => {
    if (!list.length) return o.empty ? `<p class="people-quiet">${ui.unknown(o.empty, { src: o.emptySrc })}</p>` : "";
    return `<ul class="people-cms sg-list">${list.map((c) => {
      const st = L.meetingState(c.rec || {});
      let when = "";
      if (st.live) when = `<span class="people-cm-w is-live"${tag(st.live.src)}>${ui.dot()}Meeting now</span>`;
      /* rule 49: "Next" is a label beside the time, never "Next:" */
      else if (st.next) when = `<span class="people-cm-w"><span class="people-cm-k" data-ui>${esc((SG.say && SG.say.label && db(() => SG.say.label("next"), "")) || "Next")}</span><span${tag(st.next.src, st.next.scheduled && st.next.scheduled.src)}>${esc(st.next.scheduled && st.next.scheduled.at ? `${dayLabel(st.next.scheduled.at)}, ${clockOf(st.next.scheduled.at)}` : posted(st.next))}</span></span>`;
      else if (st.last) when = `<span class="people-cm-w"${tag(st.last.met_src, st.last.src)}>${esc(metLine(st.last.started_at, st.last))}</span>`;
      return `<li><a class="people-cm sg-list-i" href="${esc(c.route)}"${srcAttr(c.src)}>` +
        `<span class="people-cm-t"><span class="people-cm-n"${tag(c.src)}>${cmName(c.rec && (c.rec.id || c.rec.committee_id) ? c.rec : c)}</span>${when}</span>` +
        `<span class="people-cm-role${c.role !== "member" ? " is-lead" : ""}"${tag(c.src)}>${esc(c.role_label)}</span>${chev()}</a></li>`;
    }).join("")}</ul>`;
  };

  /* ---------- sponsored bills ---------- */
  /* a list that reads as live (a bill "on the Senate floor now", a meeting under "Now") once carried its own replay
     label; the phone header and the desktop top bar both show the replay line now, so a second label stays out */
  L.billsAir = () => "";
  /* rule 43: a bill row leads with its lamp tile (kit-ui's SG.ui.billTile), its number on the first line beside it. Only where
     the row says where the bill stands (a member's sponsored bills): on a committee's agenda and its bill list the tile's floor
     tally ("79-17") would sit beside the committee's own outcome and read as the committee's vote, so those keep the number */
  const tiles = () => typeof ui.billTile === "function";
  const billLead = (code, src) => (tiles() ? ui.billTile(String(code || "").replace(/\s+/g, ""), { src }) : `<span class="people-bill-id"${tag(src)}>${esc(code)}</span>`);
  const billNum = (code, src) => (tiles() ? `<span class="people-bill-id"${tag(src)}>${esc(code)}</span>` : "");
  ui.peopleBills = (s = {}, o = {}) => {
    if (!s.known) return ui.unknown("Sponsored bills not known", {});
    const rows = (s.cur || []).map((b) =>
      `<a class="people-bill sg-list-i" href="${esc(b.route || "#/today")}"${srcAttr(b.src)}>` +
      billLead(b.bill, b.src) +
      `<span class="people-bill-t">${billNum(b.bill, b.src)}<span class="people-bill-n"${tag(b.src)}>${esc(b.title || "")}</span>` +
      (b.status ? `<span class="people-bill-s"${tag(b.status_src)}>${esc(b.status)}</span>` : "") + `</span>` +
      `<span class="people-bill-r"${tag(b.role_src)}>${esc(b.role)}</span>${chev()}</a>`).join("");
    const none = !rows
      ? (s.total === 0 && s.in_session
        ? quiet(L.notSponsor(s), { src: [...ids(s.src), ...s.session_src, ...(s.session_bills || []).map((b) => b.id)] })
        : quiet(s.total === 0 ? "None this session." : "Not known for this session.", { src: s.src }))
      : "";
    const other = (s.other || []).filter((x) => x.total).map((x) =>
      `<button class="people-more" type="button" data-people-session="${esc(x.code)}"${srcAttr(x.src)}><span${tag(x.src)}>${esc(`${x.total} ${x.total === 1 ? "measure" : "measures"} in the ${x.name}`)}</span>${chev()}</button>`).join("");
    const air = (s.cur || []).some((b) => b.status && /\bnow$/i.test(String(b.status))) ? L.billsAir() : "";
    /* when an earlier session's count follows, the list says which session it is, so "1 measure in the 2026 fiscal session"
       never reads as the count of the rows above it */
    const which = rows && other && s.session_name ? `<p class="people-bills-k"${tag(s.session_src)}>${esc(s.session_name)}</p>` : "";
    return air + which + (rows ? `<div class="people-bills sg-list">${rows}</div>` : "") + (none || other ? `<div class="people-bills people-bills--more">${none}${other}</div>` : "");
  };
  /* the earlier session's list, opened in a sheet: titles as the record prints them, each linked to ArkLeg; the link names
     the measure's kind from its number (SB and HB a bill; SR, SCR, SJR, SMR, HCMR and the like a resolution) */
  const onArkLeg = (id) => `${/^[SH]B\d/.test(id || "") ? "Bill" : /^[SH][A-Z]*R\d/.test(id || "") ? "Resolution" : "Measure"} on ArkLeg`;
  ui.peopleSessionSheet = (x) => {
    if (!x) return "";
    const rows = (x.items || []).map((i) =>
      `<li class="people-ses-i"${srcAttr(i.src)}><div class="people-ses-top"><span class="people-bill-id"${tag(i.src)}>${esc(i.bill_id)}</span>` +
      `<span class="people-ses-r"${tag(i.src)}>${esc(i.sponsor_label || "")}</span>${i.disposition_label ? `<span class="people-ses-d"${tag(i.src)}>${esc(i.disposition_label)}</span>` : ""}</div>` +
      `<p class="people-ses-t"${tag(i.src)}>${esc(i.title || "")}</p>` +
      (i.url ? `<a class="people-ext" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer" data-ui>${esc(onArkLeg(i.bill_id))}${ui.icon("link")}</a>` : "") + `</li>`).join("");
    const shown = (x.items || []).length;
    return `<div class="people-ses"><p class="people-ses-sum"${tag(x.src)}>${esc(`${x.primary} as sponsor, ${x.cosponsor} as cosponsor.`)}${shown < x.total ? ` ${esc(`Showing ${shown} of ${x.total}.`)}` : ""}</p><ol class="people-ses-l">${rows}</ol></div>`;
  };

  /* ---------- committee: head, roster, meetings, bills ---------- */
  /* rule 56: the committee's name is printed once at the top (its title over the still), so the still's pill keeps only the
     time ("Meeting video · Tue 10:16 AM"), never "Senate Revenue & Tax · Tue 10:16 AM" over "Senate Revenue & Tax" */
  const heroCap = (hero, c) => {
    const cap = String(ui.stillCaption ? ui.stillCaption(hero.s) : "");
    const names = [hero.m && hero.m.short, c.short, c.name].filter(Boolean).map(String);
    for (const n of names) if (cap.startsWith(`${n} \u00b7 `)) return `Meeting video \u00b7 ${cap.slice(n.length + 3)}`;
    return cap || `Meeting video \u00b7 ${clockOf(hero.s.at)}`;
  };
  ui.peopleCommitteeHead = (v, o = {}) => {
    if (!v || !v.c) return "";
    const c = v.c;
    const level = o.level || db(() => SG.db.followLevel(c.id), null) || "Off";
    const lead = v.leaders || [];
    const leadLine = lead.length ? lead.map((r) => `<span class="people-lead-i"${tag(r.src)}><span class="people-lead-r">${esc(ROLE[r.role] || "Member")}</span> <a href="${esc(r.route || "#/today")}">${esc(bare(r))}</a></span>`).join("") : "";
    const kick = c.chamber === "J" ? "Joint committee" : `${c.chamber_name} committee`;
    const n = (v.leaders || []).length + (v.members || []).length;
    const title = `<p class="pg-kick"><span class="pg-kick-n"${tag(c.src)}>${esc(kick)}</span>` +
      (n ? `<span class="pg-kick-i"${tag(c.src)}>${esc(n === 1 ? "1 member" : `${n} members`)}</span>` : "") + `</p>` +
      `<h1 class="pg-title people-name people-name--cm"${navT()}${tag(c.src)}>${cmName(c)}</h1>`;
    /* the room itself: the latest frame from its own hearing video, under the head on the phone and beside it on desktop */
    const hero = o.hero === false ? null : L.heroStill(v);
    const fig = hero
      ? `<figure class="people-cm-hero"><span class="people-cm-hero-ph"><img src="${esc(hero.s.file)}" alt="${esc(`${hero.m.short || c.short || ""}, ${SG.time.date(hero.s.at)}, ${clockOf(hero.s.at)}`)}" decoding="async"${srcAttr(hero.s.src)}>` +
        (allow(hero.m.route) ? `<a class="sg-photo-cap sg-still-cap people-cm-cap" href="${esc(`${hero.m.route}?t=${Math.round((hero.s.t_ms || 0) / 1000)}`)}"${tag(hero.s.src)}>${esc(heroCap(hero, c))}</a>` : `<span class="sg-photo-cap sg-still-cap people-cm-cap"${tag(hero.s.src)}>${esc(heroCap(hero, c))}</span>`) + `</span>` +
        `</figure>`
      : "";
    return `<header class="people-head people-head--cm${fig ? " has-hero" : ""}" data-ref="${esc(c.id)}">` + fig +
      `<div class="people-head-txt">${title}` +
      (leadLine ? `<p class="people-seat people-lead">${leadLine}</p>` : "") +
      `</div><div class="people-head-act" data-follow="${esc(c.id)}"><span class="people-follow-l" data-ui>Follow</span>` +
      `${ui.seg(["All", "Major", "Off"], level, { name: "follow", aria: `Follow level for ${c.short || c.name}` })}` +
      `</div></header>`;
  };

  /* the latest past still among the committee's own meetings that names who is in it (a person's frame) or shows
     no one (a board or a title card). A room frame of the dais carries no names in the record, so it never leads the
     page: no unnamed faces in the head. With no such frame the head is the committee's name on paper. */
  L.heroStill = (v) => {
    let best = null;
    ((v && v.meetings) || []).filter((m) => m.status !== "upcoming").forEach((m) => (m.stills || []).forEach((st) => {
      /* rule 44: the committee page opens on its room; a room frame names no one, so it can carry the committee's name */
      if (!st || !(st.person || st.shows === "board" || st.shows === "card" || st.shows === "room")) return;
      if (st.file && st.at && past(st.at) && (!best || msOf(st.at) > msOf(best.s.at))) best = { s: st, m };
    }));
    return best;
  };

  /* committee now: in session, next meeting, or last met */
  ui.peopleCommitteeNow = (v, o = {}) => {
    if (!v) return "";
    const st = v.state || {};
    o = { ...o, cls: [o.cls, o.rail ? "people-now--rail" : ""].filter(Boolean).join(" ") };
    if (st.live) {
      const h = st.live;
      /* in the rail the panel title already says "Meeting now": the card leads with the start time instead,
         hedged the same way the Meetings list hedges it */
      const k = o.rail
        ? `<div class="people-now-k">${startLine(h, ((v.meetings || []).find((m) => m.id === h.hearing_id) || {}))}</div>`
        : `<div class="people-now-k">${ui.kind("Meeting now", { live: true })}<span class="people-now-since" data-ui>since ${ui.time(h.started_at, { fmt: "clock", src: h.src })}</span></div>`;
      return `<section class="people-now is-live${o.cls ? " " + o.cls : ""}" aria-label="Meeting now"${srcAttr(h.src)}><div class="people-now-b">` +
        k +
        `<p class="people-now-t"${tag(h.src)}>${esc(h.short || h.title)}${place(h.location) ? `, ${esc(place(h.location))}` : ""}</p>` +
        nowAct(h.route) + `</div></section>`;
    }
    if (st.next) {
      const h = st.next;
      const s = h.scheduled || {};
      /* OWN-O52: the posted start in data's one verb ("Set for 8:00 AM", "Set 15 min after both chambers adjourn") */
      const said = SG.say && SG.say.text ? db(() => SG.say.text("met", h.hearing_id || h.id), "") : "";
      const when = said || (s.at ? `${dayLabel(s.at)}, ${clockOf(s.at)}` : posted(h));
      /* OWN-O52: in the rail the card is titled by the meeting, never by its time; the time and day sit under it */
      const name = o.rail ? String(h.name || h.short || h.title || "").trim() : "";
      const day = esc(dayLabel(`${h.date}T12:00:00-05:00`));
      const nxA = allow(h.route);
      return `<${nxA ? "a" : "div"} class="people-now people-now--next${o.cls ? " " + o.cls : ""}"${nxA ? ` href="${esc(h.route)}"` : ""}${srcAttr(h.src, s.src)}>` +
        ui.tile({ kind: s.at ? "time" : "icon", icon: "hearings", at: s.at, tone: "ink", src: s.src }) +
        `<span class="people-now-b">${o.rail ? "" : `<span class="people-now-k" data-ui>Next meeting</span>`}` +
        (name ? `<span class="people-now-t"${tag(h.src)}>${esc(name).replace(/ (\S+)$/, "\u00a0$1")}</span><span class="people-now-s"${tag(s.src, h.src)}>${esc(when)} · ${day}</span>`
          : `<span class="people-now-t"${tag(s.src, h.src)}>${esc(when)}</span><span class="people-now-s"${tag(h.src)}>${day}${place(h.location) ? ` · ${esc(place(h.location))}` : ""}</span>`) +
        `</span>${nxA ? `${chev()}</a>` : "</div>"}`;
    }
    if (st.last) {
      const h = st.last;
      /* no next sitting posted: the card says it is the last meeting, with data's label, and opens that hearing */
      /* rule 49: the meeting card below is titled by its outcome and time; this card names the day and the room, not the time again */
      const day = SG.say && h.started_at ? db(() => SG.say("date", h.started_at, { src: ids(h.met_src, h.src) }), "") : "";
      const where = place(h.location);
      /* r4w2: the day reads as the Meetings list heads it ("Today, Fri, Nov 6"), one wording for the same day */
      const today = day && sameDay(h.started_at, now()) ? `<span data-ui>Today, </span>` : "";
      /* rule 67 (round 6): a room that met on the day says it in data's one line, "Met today until 8:37 AM", in place
         of "Last meeting" over "Today, Fri, Nov 6" (committee.js drops the rail panel's title for it) */
      const metId = h.hearing_id || h.id;
      const metOf = SG.say && SG.say.of && metId ? db(() => SG.say.of("met", metId, { today: true }), null) : null;
      const met = metOf && / today/.test(metOf.form || "") ? db(() => SG.say("met", metId, { today: true }), "") : "";
      const txt = met ? `${met}${where ? `<span${tag(h.src)}> · ${esc(where)}</span>` : ""}`
        : day ? `${today}${day}${where ? `<span${tag(h.src)}> · ${esc(where)}</span>` : ""}` : esc(metLine(h.started_at, h));
      const lab = `<span class="people-now-b">${o.rail || met ? "" : `<span class="people-now-k" data-ui>Last meeting</span>`}<span class="people-now-t"${met ? "" : tag(h.met_src, h.src)}>${txt}</span></span>`;
      return h.route && allow(h.route)
        ? `<a class="people-now people-now--next${o.cls ? " " + o.cls : ""}" href="${esc(h.route)}"${srcAttr(h.src)}>${lab}${chev()}</a>`
        : `<div class="people-now people-now--next${o.cls ? " " + o.cls : ""}"${srcAttr(h.src)}>${lab}</div>`;
    }
    return `<div class="people-now people-now--quiet${o.cls ? " " + o.cls : ""}">${quiet("No meeting on record yet.", { src: o.emptySrc })}</div>`;
  };

  /* a member known only from an agenda says which one: "Member per the May 5 agenda" (the date from the agenda's own record) */
  const agendaLabel = (r) => {
    const t = ids(r.src).map((i) => { const x = db(() => SG.db.prov(i), null); return x && x.title ? String(x.title) : ""; }).join(" ");
    const d = /([A-Z][a-z]+ \d{1,2}), \d{4}/.exec(t);
    return d ? `Member per the ${d[1]} agenda` : "Member per the agenda";
  };
  const rosterCard = (r, o = {}) =>
    `<li><a class="people-rc sg-list-i${o.lead ? " is-lead" : ""}" href="${esc(r.route || "#/today")}"${srcAttr(r.src, r.id)}>` +
    ui.portrait(r, { size: "m", square: true, alt: "" }) +
    `<span class="people-rc-t">${o.lead || r.listed_by === "agenda" ? `<span class="people-rc-k"${tag(r.src)}>${esc(o.lead ? ROLE[r.role] || "Member" : agendaLabel(r))}</span>` : ""}` +
    `<span class="people-rc-n"${tag(r.id, r.src)}>${esc(r.display_name || r.name || "")}</span>` +
    `<span class="people-rc-d"${tag(r.id, r.src)}>${esc(r.district_label || (r.district ? `District ${r.district}` : ""))}</span></span></a></li>`;
  ui.peopleRoster = (v, o = {}) => {
    if (!v) return "";
    const max = o.max || 12;
    const all = v.members || [];
    const open = !!o.open;
    const shown = open ? all : all.slice(0, max);
    return `<div class="people-roster">` +
      `<ul class="people-rs sg-list">${v.leaders.map((r) => rosterCard(r, { lead: true })).join("")}${shown.map((r) => rosterCard(r)).join("")}</ul>` +
      (all.length > max ? `<button class="people-more people-more--roster" type="button" data-people-roster aria-expanded="${open}"${open ? " data-ui" : tag(v.leaders.map((r) => r.src), all.map((r) => r.src))}>${open ? "Show fewer" : `Show all ${all.length + v.leaders.length}`}</button>` : "") +
      `</div>`;
  };

  const agendaItem = (it, m, o = {}) => {
    const agSrc = (m.agenda && m.agenda.src) || [];
    if (it.kind === "bill" && it.bill) {
      /* an agenda bill is looked up in its own session (bill_ref "bill:2027R:HB1001"): the core record only for the core
         session, the bill catalog for another one, so a number never borrows another session's bill */
      const own = db(() => SG.db.bill(it.bill_ref || it.bill), null);
      const cat = !own && it.bill_ref && SG.lane && SG.lane.bills ? db(() => SG.lane.bills.get(it.bill_ref), null) : null;
      const b = own || (cat ? { route: SG.lane.bills.route(cat), title_plain: SG.lane.bills.title(cat) || it.caption, src: cat.src } : null);
      /* rule 49: an outcome the card's title already says ("Recommended for passage, Tue 10:31 AM") is not said again on its item */
      const outs = (m.outcomes[it.bill] || []).filter((x) => !(o.said && o.said.includes(String(x.text || "").toLowerCase())));
      /* one time per meeting: the meeting's own label carries it, so an outcome does not print "recorded 10:31 AM" again */
      const out = outs.length ? outs.map((x) => `<span class="people-ag-out"${tag(x.src)}>${ui.icon("check")}${esc(x.text)}</span>`).join("") : "";
      /* the agenda prints a last name ("Eaves"); the bill record names the same sponsor in full */
      const ls = b && b.lead_sponsor, pr = String(it.sponsor_printed || "").trim();
      const full = !!(ls && ls.display_name && pr && ls.last_name && pr.toLowerCase().includes(String(ls.last_name).toLowerCase()));
      const spName = full ? ls.display_name : pr;
      const spSrc = full ? tag(agSrc, ls.src || b.src) : tag(agSrc);
      return `<li class="people-ag-i is-bill">` +
        `<a class="people-ag-bill" href="${esc((b && b.route) || "#/today")}"${srcAttr(agSrc, b && b.src)}><span class="people-bill-id"${tag(agSrc)}>${esc(it.bill)}</span>` +
        `<span class="people-ag-t"><span class="people-ag-n"${tag(b && b.src)}>${esc((b && b.title_plain) || "")}</span>` +
        `${spName ? `<span class="people-ag-s"${spSrc}>${esc(spName)}</span>` : ""}</span></a>${out}</li>`;
    }
    const subs = (it.sub_items || []).map((s) => `<li${tag(agSrc)}>${esc(s)}</li>`).join("");
    return `<li class="people-ag-i"><span class="people-ag-l"${tag(agSrc)}>${esc(it.letter || it.order || "")}</span>` +
      `<span class="people-ag-t"><span class="people-ag-n"${tag(agSrc)}>${esc(it.text || "")}</span>${subs ? `<ul class="people-ag-sub">${subs}</ul>` : ""}</span></li>`;
  };
  const stillsRow = (m) => {
    /* one still per clock minute: a short meeting's stills would otherwise repeat the same caption */
    const seen = new Set();
    const st = (m.stills || []).filter((s) => past(s.at)).filter((s) => {
      const k = clockOf(s.at);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (!st.length || !allow(m.route)) return "";
    return `<div class="people-stills">${st.slice(0, 3).map((s) => {
      const alt = `${m.short}, ${SG.time.date(s.at)}, ${clockOf(s.at)}`;
      return `<a class="people-still" href="${esc(`${m.route}?t=${Math.round((s.t_ms || 0) / 1000)}`)}"${srcAttr(s.src)}>` +
        `<img src="${esc(s.file)}" alt="${esc(alt)}" width="${esc(s.width || 854)}" height="${esc(s.height || 480)}" loading="lazy" decoding="async"${srcAttr(s.src)}>` +
        `<span class="people-still-t"${tag(s.src)}>${esc(clockOf(s.at))}</span></a>`;
    }).join("")}</div>`;
  };
  /* a day and its time stay on one line ("Mon 4:09 PM" never breaks after "Mon") */
  const keepT = (h) => String(h).replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?=\d)/g, "$1\u00a0").replace(/(\d) (?=[AP]M\b)/g, "$1\u00a0");
  const meetingCard = (m, o = {}) => {
    const s = m.scheduled || {};
    const live = m.status === "live";
    const up = m.status === "upcoming";
    /* the meeting's name leads; its time sits in the meta line under it */
    let when = "";
    /* rule 25 and 35: when the meeting ran is data's one phrase (SG.say "met"), the same words on every surface */
    const said = SG.say ? db(() => SG.say("met", m.h || m.id), "") : "";
    if (said) when = said;
    else if (up) when = `<span${tag(s.src)}>${esc(s.at ? `Set for ${clockOf(s.at)}` : posted(m))}</span>`;
    else {
      /* times are exact or absent: the data's own line ("8:00 to 8:37 AM", "Posted for 3:00 PM, ended 3:09 PM") */
      const st0 = m.status === "done" && m.when_label ? { text: m.when_label, src: m.when_src } : startText(m);
      when = `<span${tag(st0.src, m.src)}>${esc(st0.text)}</span>`;
    }
    const nm = String(m.short || m.title || "").toLowerCase();
    const sameName = !!nm && (o.same || []).some((x) => String(x || "").toLowerCase() === nm);
    /* rule 49: a met meeting is titled by what it did, "Recommended for passage, Tue 10:31 AM" (SG.say outcome) */
    /* rule 62 (OWN-O30): the title names the bill, "Recommended HB1001 · Tue 10:31 AM" (SG.say outcome, bill form) */
    /* rule 66 and 67 (round 6): the card sits under its day's head ("Tue, May 5"), so the outcome drops the day:
       "Recommended HB1001 · 10:31 AM" (data's short form) */
    const outc = sameName && !up && !live && SG.say ? db(() => SG.say("outcome", m.h || m.id, { bill: true, short: true }), "") : "";
    const outc0 = outc && SG.say && SG.say.text ? db(() => SG.say.text("outcome", m.h || m.id), "") : "";
    /* rule 49: a card titled "Met until 8:37 AM" does not say "Met" again in its kicker */
    const saysMet = sameName && !outc && !up && !live && /^met\b/i.test(String(when).replace(/<[^>]+>/g, "").trim());
    const nmRec = sameName && !outc && m.h && m.h.name ? { text: m.h.name, src: ids(m.h.name_src) } : null;
    /* rule 57: no "Met" with nothing after it. The record gives these rooms no start or end, so a met card leads with what
       the room did (or its own times line) and carries no status word */
    const kicker = live ? ui.kind("Meeting now", { live: true }) : up ? ui.kind("Scheduled", { tick: "slate" }) : "";
    void saysMet;
    const where = place(m.location);
    const said0 = outc ? `${String(outc).replace(/<[^>]+>/g, "")} ${outc0}`.toLowerCase() : "";
    const items = ((m.agenda && m.agenda.items) || []).map((it) => agendaItem(it, m, said0 ? { ...o, said: said0 } : o)).join("");
    const nMo = (m.moments || []).filter((x) => past(x.ends_at)).length;
    const links = [
      allow(m.route) && (!live || can("watch")) ? `<a class="people-meet-link" href="${esc(m.route)}" data-ui>${live ? "Watch live" : "Hearing page"}${chev()}</a>` : "",
      nMo ? `<span class="people-meet-mo"${tag(m.src)}>${esc(`${nMo} ${nMo === 1 ? "moment" : "moments"} on video`)}</span>` : "",
      m.agenda && m.agenda.pdf_url ? `<a class="people-ext" href="${esc(m.agenda.pdf_url)}" target="_blank" rel="noopener noreferrer" data-ui>Agenda PDF${ui.icon("link")}</a>` : "",
    ].filter(Boolean).join("");
    return `<article class="people-meet is-${esc(m.status)}" data-ref="${esc(m.h.id)}"${srcAttr(m.src)}>` +
      /* FC6 to FC9 (rule 8): the room's frames lead the card, so no name sits above or below a frame whose record has no
         confirmed person; the text under the frames is the meeting's own line, and a sponsor stays in the agenda below it */
      stillsRow(m) +
      (kicker || where ? `<div class="people-meet-top">${kicker}<span class="people-meet-where"${tag(m.src)}>${esc(where)}</span></div>` : "") +
      /* E42: on the committee's own page (o.same: its names) the page title already names it, so the meeting's time heads the card */
      /* OWN-O52: with no outcome yet, the record's meeting name heads it ("State Agencies, joint meeting"), never a time */
      (sameName && outc ? `<h3 class="people-meet-h">${keepT(outc)}</h3>` : sameName && when && !nmRec ? `<h3 class="people-meet-h">${keepT(when)}</h3>` : `<h3 class="people-meet-h"${tag(nmRec ? nmRec.src : m.src)}>${esc(nmRec ? nmRec.text : m.short || m.title)}</h3>` +
        (when ? `<p class="people-meet-when">${keepT(when)}</p>` : "")) +
      (items ? `<ol class="people-ag">${items}</ol>` : quiet("No agenda posted.")) +
      `<div class="people-meet-foot">${links}</div></article>`;
  };
  /* meetings by day: what is coming first, then each day's record with its stills */
  ui.peopleMeetings = (list = [], o = {}) => {
    if (!list.length) return quiet("No meetings on record yet.");
    const up = list.filter((m) => m.status === "upcoming");
    const live = list.filter((m) => m.status === "live");
    const done = list.filter((m) => m.status === "done").sort((a, b) => msOf(b.started_at) - msOf(a.started_at));
    const days = [];
    for (const m of done) {
      const d = ymd(m.started_at);
      let g = days.find((x) => x.d === d);
      if (!g) { g = { d, at: m.started_at, list: [], src: [] }; days.push(g); }
      g.list.push(m);
      g.src.push(...m.src);
    }
    const group = (label, src, ms) => `<div class="people-day"><h3 class="people-day-h"${tag(src)}>${esc(label)}</h3>${ms.map((m) => meetingCard(m, o)).join("")}</div>`;
    return `<div class="people-meets">` +
      (live.length ? `<div class="people-day"><h3 class="people-day-h" data-ui>Now</h3>${L.billsAir()}${live.map((m) => meetingCard(m, o)).join("")}</div>` : "") +
      (up.length ? `<div class="people-day"><h3 class="people-day-h" data-ui>Coming up</h3>${up.map((m) => meetingCard(m, o)).join("")}</div>` : "") +
      days.map((g) => group(sameDay(g.at, now()) ? `Today, ${SG.time.date(g.at)}` : SG.time.date(g.at), uniq(g.src), g.list)).join("") +
      `</div>`;
  };
  ui.peopleCommitteeBills = (list = [], o = {}) => {
    if (!list.length) return quiet(o.empty || "No bills on its agendas yet.", { src: o.emptySrc });
    const live = list.some((b) => b.status && /\bnow$/i.test(String(b.status)));
    const air = live ? L.billsAir() : "";
    return air + `<div class="people-bills sg-list">${list.map((b) => {
      const outs = (b.outcomes || []).map((o) =>
        `<span class="people-bill-o"${tag(o.src)}>${ui.icon("check")}${keepT(esc(`${o.text}, ${SG.time.day(o.at)} ${clockOf(o.at)}`))}</span>`).join("");
      return `<a class="people-bill people-bill--cm sg-list-i" href="${esc(b.route)}"${srcAttr(b.src)}><span class="people-bill-id"${tag(b.src)}>${esc(b.bill)}</span>` +
        `<span class="people-bill-t"><span class="people-bill-n"${tag(b.src)}>${esc(b.title || "")}</span>` +
        (b.status ? `<span class="people-bill-s"${tag(b.status_src)}>${esc(b.status)}</span>` : "") + outs + `</span>${chev()}</a>`;
    }).join("")}</div>`;
  };

  /* OWN-O23: the committee rail's second panel, the bills before it and where each is now, in data's words (SG.say
     "status": "On the Senate floor since 9:11 AM", "Awaiting House floor vote"); "" when none has a status */
  ui.peopleCommitteeRailBills = (list = []) => {
    const rows = list.slice(0, 4).map((b) => {
      const ref = b.ref || b.bill_ref || b.id;
      const said = ref && SG.say && SG.say.of ? db(() => SG.say.of("status", ref), null) : null;
      const text = (said && said.text) || b.status || "";
      if (!text) return "";
      const src = said && said.text ? said.src : b.status_src;
      return `<a class="people-rbill" href="${esc(b.route)}"${srcAttr(b.src)}><span class="people-rbill-id"${tag(b.src)}>${esc(b.bill)}</span>` +
        `<span class="people-rbill-s"${tag(src)}>${esc(text).replace(/(\d) (AM|PM)\b/g, "$1\u00a0$2")}</span>${chev()}</a>`;
    }).filter(Boolean);
    return rows.length ? `<div class="people-rbills">${rows.join("")}</div>` : "";
  };

  /* the rail panel for a member or a committee: the next items in their rooms, from the shared next-items list */
  ui.peopleRailNext = (items = [], o = {}) => {
    /* SG.db.next() items carry the posted wording in time_text ("15 min after both chambers adjourn") */
    if (items.length) return ui.railNext(items.slice(0, o.max || 3), { title: o.title || "Next in their rooms", week: false });
    /* rule 49: an empty rail card is left out; a caller that wants the quiet line passes o.none */
    return o.none ? ui.panel({ title: o.title || "Next in their rooms", cls: "people-rail-none", body: quiet(o.none) }) : "";
  };

  /* ---------- legislator page, redesign B (2026-11-16) ----------
     Head with the gavels in the byline, a jump bar, what they said (confirmed moments, then transcript passages the
     speaker ID matched to their voice but no person has confirmed: SG-17), how they vote, the team call and the
     committees grouped by role. The rail holds their next meetings and the record. */
  /* "Nov 16" in rows; "Mon, Nov 30, 1:30 PM" where a meeting is named on its own; "Nov 30 · 1:30" on the rail path */
  const legDay = (at) => String(SG.time.date(at) || "").replace(/^[A-Z][a-z]{2}, /, "");
  const legWhen = (h) => (h && h.scheduled && h.scheduled.at ? `${SG.time.date(h.scheduled.at)}, ${clockOf(h.scheduled.at)}` : posted(h));
  const legPathWhen = (h) => (h && h.scheduled && h.scheduled.at ? `${legDay(h.scheduled.at)} · ${String(clockOf(h.scheduled.at) || "").replace(/ [AP]M$/, "")}` : posted(h));
  /* transcript passages the speaker ID gave this member's voice (Present), newest first; cached per member and minute */
  const voiceCache = new Map();
  L.voiceOf = (p) => {
    if (!p || !SG.db.transcript) return [];
    const key = `${p.slug}|${Math.floor(now() / 60000)}`;
    if (voiceCache.has(key)) return voiceCache.get(key);
    const out = [];
    for (const h of db(() => SG.db.hearings(), []) || []) {
      const t = db(() => SG.db.transcript(h.hearing_id), null);
      if (!t || !t.segments) continue;
      for (const s of t.segments) {
        const v = s.voice;
        if (!v || v.verified || !v.speaker || v.speaker.slug !== p.slug || s.future || !s.text) continue;
        out.push({ id: s.id, at: s.at, start_ms: s.start_ms, end_ms: s.end_ms, text: s.text, route: s.route, hearing: h, src: ids(s.src, v.src) });
      }
    }
    out.sort((a, b) => msOf(b.at) - msOf(a.at));
    voiceCache.clear();
    voiceCache.set(key, out);
    return out;
  };
  const LEG_CUT = 5;
  /* W106D: Follow and its alert level are one control: the Follow button, and once following, the alert level beside
     it in the same cluster. One click follows (all alerts); the level narrows it to major moves */
  ui.legFollow = (p) => {
    const level = db(() => SG.db.followLevel(p.id), null) || "Off";
    const on = level === "All" || level === "Major";
    const name = p.display_name || p.name || "";
    return `<div class="leg-fol${on ? " is-on" : ""}" data-leg-follow="${esc(p.id)}">` +
      `<button type="button" class="sg-btn sg-btn--${on ? "secondary" : "primary"} sg-btn--s leg-fol-b" data-leg-fol aria-pressed="${on}" aria-label="${esc(on ? `Following ${name}` : `Follow ${name}`)}" data-ui>${ui.icon(on ? "check" : "plus")}<span>${on ? "Following" : "Follow"}</span></button>` +
      (on ? ui.select([{ value: "All", label: "Alerts: all moves" }, { value: "Major", label: "Alerts: major only" }], level, { label: `Alerts for ${name}`, cls: "leg-fol-s", attrs: "data-leg-alerts" }) : "") + `</div>`;
  };
  ui.legHead = (v) => {
    const p = v.p;
    const seat = p.role_title || (p.chamber === "S" ? "Senator" : p.chamber === "H" ? "Representative" : "");
    const cms = v.committees || [];
    const leads = cms.filter((c) => c.role === "chair" || c.role === "co_chair");
    const lead = (c) => `<a href="${esc(c.route)}"${tag(c.src)}><b>${cmName(c.rec && (c.rec.id || c.rec.committee_id) ? c.rec : c)}</b></a>`;
    const chairs = leads.filter((c) => c.role === "chair"), co = leads.filter((c) => c.role === "co_chair");
    const join = (l) => (l.length < 3 ? l.map(lead).join(" and ") : `${l.slice(0, -1).map(lead).join(", ")} and ${lead(l[l.length - 1])}`);
    const by = [chairs.length ? `<span data-ui>Chairs</span> ${join(chairs)}` : "", co.length ? `<span data-ui>${chairs.length ? "co-chairs" : "Co-chairs"}</span> ${join(co)}` : ""].filter(Boolean).join("<span data-ui>, </span>");
    const party = ui.peopleParty(p);
    const kick = [
      seat ? `<span class="leg-kick-n"${tag(p.src)}>${esc(seat)}</span>` : "",
      p.district_label ? `<span class="leg-dot"${tag(p.src)}>${esc(String(p.district_label).replace(/^(Senate|House) /, ""))}</span>` : "",
      party ? `<span class="leg-dot">${party}</span>` : "",
    ].join("");
    return `<header class="leg-head" data-ref="${esc(p.id)}">` +
      `<div class="leg-who"><div class="leg-face">${ui.portrait(p, { size: "l", square: true, cls: "leg-face-p", alt: (p.portrait && p.portrait.alt) || "" })}</div>` +
      `<div><p class="leg-kick">${kick}</p><h1 class="leg-title"${navT()}${tag(p.src)}>${esc(bare(p) || p.name || p.full_name)}</h1></div></div>` +
      `<div class="leg-byline">${by ? `<p class="leg-chairs">${by}</p>` : ""}` +
      `<div class="leg-acts">${ui.legFollow(p)}<span class="leg-acts-b">` +
      (p.arkleg_url ? `<a class="sg-btn sg-btn--quiet sg-btn--s leg-ark" href="${esc(p.arkleg_url)}" target="_blank" rel="noopener noreferrer"${tag(p.src)}>${ui.icon("link")}<span>ArkLeg page</span></a>` : "") +
      ui.button("Print", { kind: "quiet", size: "s", icon: "doc", attrs: "data-leg-print" }) +
      `</span></div></div></header>`;
  };
  ui.legJump = (v, said) => {
    const n = (v.committees || []).length;
    const items = [
      said ? ["clips", "Ready to clip"] : null,
      ["bills", "Bills sponsored"],
      ["votes", "Recent votes"],
      can("whip") ? ["team", "Team call"] : null,
      n ? ["committees", "Committees", n] : null,
    ].filter(Boolean);
    return `<nav class="leg-jump" aria-label="On this page">${items.map(([id, t, c], i) =>
      `<button type="button" class="leg-jump-i" data-leg-jump="${id}"${i ? "" : ' aria-current="true"'} data-ui>${esc(t)}${c ? `<span class="leg-jump-n">${c}</span>` : ""}</button>`).join("")}</nav>`;
  };
  const legSecH = (t, extra = "") => `<div class="leg-sec-h"><h2 class="leg-h2" data-ui>${esc(t)}</h2>${extra}</div>`;
  const legExcerpt = (t, n = 120) => { const s = String(t || "").trim(); return s.length > n ? s.slice(0, s.lastIndexOf(" ", n) > 40 ? s.lastIndexOf(" ", n) : n) + "…" : s; };
  const legShortH = (h) => (h ? (h.short || h.name || h.title || "") : "");
  /* what they said: confirmed moments first in time order with the passages, each row opens to the words and a Watch link */
  ui.legSaid = (v, o = {}) => {
    const rows = [];
    for (const m of v.moments || []) rows.push({ id: m.id, at: m.at, verb: /\?/.test(m.excerpt || "") ? "Asked" : "Said", text: m.caption || m.excerpt, hearing: { short: m.hearing_title }, route: m.route || `#/watch?m=${String(m.id).replace(/^moment:/, "")}`, src: ids(m.src, m.speaker_src), confirmed: true, offset: m.start_ms });
    for (const s of o.voice || []) rows.push({ id: s.id, at: s.at, verb: /\?/.test(s.text) ? "Asked" : "Said", text: s.text, hearing: s.hearing, route: s.route, src: s.src, confirmed: false, offset: s.start_ms });
    if (!rows.length) return "";
    rows.sort((a, b) => msOf(b.at) - msOf(a.at));
    const open = o.open || {};
    const all = !!open.said;
    const unconf = rows.some((r) => !r.confirmed);
    const C = SG.clipapi, lid = v.p && v.p.legislator_id;
    /* W106K-A: the member's clips are the profile's own Ready to clip reel (one Watch, no separate member engine) */
    const clips = lid && C && C.available() && can("clips") && can("watch") ? `<button type="button" class="leg-aside" data-leg-jump="clips" data-ui>Clips of ${esc(bare(v.p))}</button>` : "";
    const body = rows.map((r, i) => {
      const isOpen = open.row === r.id;
      return `<div class="leg-row${i >= LEG_CUT && !all ? " leg-cut" : ""}"${isOpen ? " data-open" : ""}>` +
        `<button type="button" class="leg-row-b leg-row-b--said" data-leg-row="${esc(r.id)}" aria-expanded="${isOpen}">` +
        `<span class="leg-n"${tag(r.src)}>${esc(legDay(r.at))}</span><span class="leg-cite"${tag(r.hearing && r.hearing.src, r.src)}>${esc(legShortH(r.hearing))}</span>` +
        `<span class="leg-verb" data-ui>${esc(r.verb)}</span><span class="leg-what" data-verbatim${tag(r.src)}>${esc(legExcerpt(r.text))}</span>${ui.icon("chev", "leg-chev")}</button>` +
        (isOpen ? `<div class="leg-diff"><p class="leg-quote" data-verbatim${tag(r.src)}><time${tag(r.src)}>${esc(SG.time.mmss ? SG.time.mmss(r.offset) : "")}</time>${esc(r.text)}</p>` +
          `<div class="leg-law-cite"><span${tag(r.src)}>${esc(legShortH(r.hearing))} · ${esc(legDay(r.at))}${r.confirmed ? "" : ` · <span class="leg-tag-q" data-ui>Voice match unconfirmed</span>`}</span>` +
          (can("watch") && allow(r.route) ? `<a href="${esc(r.route)}" data-ui>${ui.icon("play")}<span>Watch</span></a>` : "") + `</div></div>` : "") +
        `</div>`;
    }).join("");
    const more = rows.length > LEG_CUT ? `<div class="leg-more"><button type="button" class="leg-more-b" data-leg-said aria-expanded="${all}" data-ui>${esc(all ? "Show fewer" : `Show all ${rows.length}`)}</button></div>` : "";
    return legSecH("What they've said", (unconf ? `<span class="leg-tag-q" data-ui>Voice match unconfirmed</span>` : "") + clips) + `<div class="leg-rows">${body}${more}</div>`;
  };
  /* ---------- W106D: the profile hub ----------
     Four summary tiles (bills sponsored in the picked session, recent votes, committees, ready to clip), each a jump to
     its section and each a numeral with no sentence under it. Then the moments as frames in one sideways row per
     committee, the sponsored bills as the Bills list draws a bill (SG.ui.billsRow) under the one Session picker, and the
     roll calls with every part a link: the vote opens the roll call on video (or on the bill's record), the number the bill. */
  const sesWords = (c) => { const t = SG.sessions && SG.sessions.label ? SG.sessions.label(c) : String(c || ""); return t.charAt(0).toUpperCase() + t.slice(1); };
  L.sessionOf = (sp, want) => (want === "all" || (want && sp.sessions.includes(want)) ? want : sp.live || sp.sessions[0] || "all");
  const billRows = (sp, code) => (code === "all" ? sp.sessions.flatMap((c) => sp.by[c] || []) : sp.by[code] || []);
  /* the moments a clip can be cut from, as one list: the clip service's passages for the member when it answered (o.api),
     else the record's confirmed moments and the passages the speaker ID matched to their voice (badged Voice match) */
  const stillAt = (hid, t) => {
    const ss = (db(() => SG.db.stills(hid), []) || []).filter((x) => x && x.file && (x.t_ms == null || x.t_ms <= t) && (!x.at || past(x.at)));
    const st = ss.length ? ss[ss.length - 1] : null;
    return st && !st.pre_roll ? st : null;
  };
  const clipBack = () => encodeURIComponent(location.hash || "#/people");
  L.clipReady = (v, api) => {
    const p = v.p, out = [];
    if (api && api.length) {
      const C = SG.clipapi;
      for (const mo of api) {
        if (!mo || !mo.hearingId) continue;
        const st = String((mo.speaker && mo.speaker.status) || "");
        const hs = C.hearingSrc(mo.hearingId), mid = C.momentSrc(mo.hearingId, mo.startMs);
        const q = `?s=${Math.round(mo.startMs)}&e=${Math.round(mo.endMs)}&back=${clipBack()}`;
        out.push({ key: `${mo.hearingId}:${Math.round(mo.startMs)}`, group: C.title(mo.hearingTitle) || "Hearing", gsrc: [hs], at: mo.hearingDate ? `${String(mo.hearingDate).slice(0, 10)}T12:00:00-06:00` : null,
          dur: Math.max(0, mo.endMs - mo.startMs), text: mo.quote || "", confirmed: /^confirmed/i.test(st), still: kfOf(mo) || mo.stillUrl || null, ssrc: [hs], src: [mid],
          /* W106K-A: play opens the meeting itself at the moment (#/hearing/:id?t=), not the old member engine */
          play: `#/hearing/${encodeURIComponent(mo.hearingId)}?t=${Math.max(0, Math.floor(mo.startMs / 1000))}`, clip: `#/clip/live/${encodeURIComponent(mo.hearingId)}${q}` });
      }
      return out;
    }
    for (const m of v.moments || []) {
      const room = m.poster && (!m.poster_kind || m.poster_kind === "room");
      out.push({ key: m.id, group: m.hearing_title || roomOf(m) || "Hearing", gsrc: ids(m.hearing_ref), at: m.at, dur: m.dur_ms || 0, text: m.caption || m.excerpt || "", confirmed: true,
        still: kfOf(m) || (room ? m.poster : null), ssrc: ids(m.poster_src), src: noGen(m.id, m.caption_src, m.speaker_src),
        play: m.route || `#/watch?m=${String(m.id).replace(/^moment:/, "")}`, clip: `#/clip/${encodeURIComponent(String(m.id).replace(/^moment:/, ""))}` });
    }
    /* a voice-matched passage is worth a clip when it runs long enough to say something: eight seconds or more, the
       strongest first (the Watch lane's salience), twelve to a committee. Its frame is the recording's own only when
       the record holds one from inside the passage; otherwise the card shows the member's portrait */
    const W = SG.lane && SG.lane.watch;
    const frames = W && W.pointers ? db(() => W.pointers(), []) || [] : [];
    const frameIn = (hid, a, b) => { const x = frames.find((f) => f.hearing_id === hid && f.frame && f.frame.file && f.start_ms >= a - 5000 && f.start_ms <= b); return x ? x.frame : null; };
    const score = (s) => (W && W.salienceOf ? db(() => W.salienceOf(s.text, s.end_ms - s.start_ms), 0) : (s.end_ms - s.start_ms) / 1000);
    const per = new Map();
    for (const s of (v.voice || []).filter((x) => x.hearing && x.hearing.hearing_id && x.end_ms - x.start_ms >= 8000).map((x) => ({ x, n: score(x) })).sort((a, b) => b.n - a.n)) {
      const h = s.x.hearing, hid = h.hearing_id, x = s.x;
      const n = per.get(hid) || 0;
      if (n >= 12) continue;
      per.set(hid, n + 1);
      const st = stillAt(hid, x.start_ms) || frameIn(hid, x.start_ms, x.end_ms);
      out.push({ key: x.id, group: legShortH(h) || "Hearing", gsrc: ids(h.src), at: x.at, dur: x.end_ms - x.start_ms, text: x.text, confirmed: false,
        still: kfOf(x) || (st ? st.file : null), ssrc: st ? ids(st.src || st.id) : [], src: x.src, play: x.route || h.route,
        clip: `#/clip/live/${encodeURIComponent(hid)}?s=${Math.round(x.start_ms)}&e=${Math.round(x.end_ms)}&back=${clipBack()}` });
    }
    return out;
  };
  const clipGroups = (items) => {
    const by = new Map();
    for (const it of items) { if (!by.has(it.group)) by.set(it.group, { name: it.group, src: it.gsrc, items: [] }); by.get(it.group).items.push(it); }
    return [...by.values()];
  };
  ui.legTiles = (v, o = {}) => {
    const sp = v.sponsorship || L.sponsorship(v.p), code = L.sessionOf(sp, o.session);
    const bills = billRows(sp, code), votes = v.votes || [], cms = v.committees || [], clips = o.clips || [];
    const leads = cms.filter((c) => c.role === "chair" || c.role === "co_chair").length;
    const lamps = votes.slice(0, 8).map((x) => `<i class="leg-lamp ${POS_CLS[x.pos] || "is-other"}"></i>`).join("");
    const tile = (key, icon, label, n, src, extra) =>
      `<button type="button" class="leg-tile" data-leg-jump="${key}"><span class="leg-tile-l">${ui.icon(icon)}<span data-ui>${label}</span></span>` +
      `<span class="leg-tile-n"${tag(src)}>${n}</span>${extra ? `<span class="leg-tile-x">${extra}</span>` : ""}</button>`;
    return `<div class="leg-tiles">` +
      tile("bills", "doc", "Bills sponsored", bills.length, bills.map((r) => r.src), `<span data-ui>${esc(code === "all" ? "All sessions" : sesWords(code))}</span>`) +
      tile("votes", "count", "Recent votes", votes.length, votes.map((x) => x.src), lamps ? `<span class="leg-lamps" aria-hidden="true">${lamps}</span>` : "") +
      tile("committees", "committee", "Committees", cms.length, cms.map((c) => c.src), leads ? `<span data-ui>${leads === 1 ? "1 gavel" : `${leads} gavels`}</span>` : "") +
      (can("watch") ? tile("clips", "clip", "Ready to clip", clips.length, clips.map((c) => c.src), "") : "") + `</div>`;
  };
  /* W106H: the media API's still of a moment (SG.lane.watch.keyframe), before any local frame */
  const kfOf = (x) => { const W = SG.lane && SG.lane.watch; return W && W.keyframe ? W.keyframe(x) : ""; };
  const clipCard = (it, p) => {
    const quote = legExcerpt(it.text, 96);
    const when = it.at ? legDay(it.at) : "";
    const frame = it.still
      ? `<img class="leg-clipc-img" src="${esc(it.still)}" alt="" loading="lazy" decoding="async"${srcAttr(it.ssrc)}>`
      : p.portrait && (p.portrait.full || p.portrait.file)
        ? `<img class="leg-clipc-img leg-clipc-img--face" src="${esc(p.portrait.full || p.portrait.file)}" alt="" loading="lazy" decoding="async"${srcAttr(p.portrait.src)}>`
        : `<span class="leg-clipc-slide" aria-hidden="true"></span>`;
    return `<li class="leg-clipc" data-clip-key="${esc(it.key)}"><a class="leg-clipc-th" href="${esc(it.play || it.clip)}">${frame}` +
      `<span class="leg-clipc-top">${it.confirmed ? "" : `<span class="leg-clipc-badge" data-ui>Voice match</span>`}<span class="leg-clipc-dur"${tag(it.src)}>${esc(SG.time.mmss(it.dur))}</span></span>` +
      `<span class="leg-clipc-play" aria-hidden="true">${ui.icon("play")}</span>` +
      (quote ? `<q class="leg-clipc-q" data-verbatim${tag(it.src)}>${esc(quote)}</q>` : "") + `</a>` +
      `<div class="leg-clipc-f"><span class="leg-clipc-when"${tag(it.src)}>${esc(when)}</span>` +
      (can("clips") && allow(it.clip) ? `<a class="sg-btn sg-btn--clip sg-btn--s" href="${esc(it.clip)}" data-ui>${ui.icon("clip")}<span>Clip</span></a>`
        : `<a class="sg-btn sg-btn--secondary sg-btn--s" href="${esc(it.play || it.clip)}" data-ui>${ui.icon("play")}<span>Watch</span></a>`) + `</div></li>`;
  };
  ui.legClips = (v, o = {}) => {
    if (!can("watch")) return "";
    const items = o.clips || [];
    const head = legSecH("Ready to clip", items.length ? `<span class="leg-count"${tag(items.map((i) => i.src))}>${items.length}</span>` : "");
    if (!items.length) return head + quiet(o.loading ? "Loading moments" : "No moments on video yet.");
    return head + clipGroups(items).map((g, gi) =>
      `<section class="leg-reel" aria-label="${esc(g.name)}"><div class="leg-reel-h"><h3${tag(g.src)}>${esc(g.name)}</h3><span class="leg-reel-n"${tag(g.items.map((i) => i.src))}>${g.items.length}</span>` +
      `<span class="leg-reel-nav"><button type="button" class="sg-btn sg-btn--quiet sg-btn--icon sg-btn--s" data-leg-reel="-1" aria-label="${esc(`Earlier moments, ${g.name}`)}">${ui.icon("back")}</button>` +
      `<button type="button" class="sg-btn sg-btn--quiet sg-btn--icon sg-btn--s" data-leg-reel="1" aria-label="${esc(`More moments, ${g.name}`)}">${ui.icon("chev-r")}</button></span></div>` +
      `<ol class="leg-reel-row" role="list" data-leg-reel-row="${gi}">${g.items.map((it) => clipCard(it, v.p)).join("")}</ol></section>`).join("");
  };
  ui.legBills = (v, o = {}) => {
    const sp = v.sponsorship || L.sponsorship(v.p), code = L.sessionOf(sp, o.session);
    const rows = billRows(sp, code);
    const counts = Object.fromEntries(sp.sessions.map((c) => [c, (sp.by[c] || []).length]));
    const pick = typeof ui.sessionSelect === "function" ? ui.sessionSelect(counts, code, { all: sp.total, cls: "leg-ses", attrs: "data-leg-session" }) : "";
    const plain = (r) => `<div class="bl-row-w"><a class="bl-row" href="${esc(r.url || "#/bills")}"${r.url ? ' target="_blank" rel="noopener noreferrer"' : ""}${tag(r.src)}><span class="bl-row-id"${tag(r.src)}>${esc(r.id)}</span>` +
      `<span class="bl-row-sp" data-ui></span><span class="bl-verb sg-status-dot"${tag(r.src)}>${esc(r.status || "Filed")}</span><span class="bl-row-main"><span class="bl-row-t"${tag(r.src)}>${esc(r.title || "")}</span></span>${ui.icon("chev", "bl-row-chev")}</a></div>`;
    const body = rows.length
      ? `<div class="bl-list sg-list leg-bills">${rows.map((r) => (r.b && typeof ui.billsRow === "function" ? ui.billsRow(r.b) : plain(r))).join("")}</div>`
      : quiet(code === "all" ? "No sponsored bills on the record." : `No bills sponsored in the ${SG.sessions.label(code)} session.`);
    return legSecH("Bills sponsored", `<span class="leg-sec-tools">${pick}</span>`) + body;
  };
  ui.legVotes = (v, o = {}) => {
    const votes = v.votes || [];
    const head = legSecH("Recent votes", votes.length ? `<span class="leg-count"${tag(votes.map((x) => x.src))}>${votes.length}</span>` : "");
    if (!votes.length) return head + quiet("No roll calls for this member on the record.");
    const WORD = { yes: "Yea", no: "Nay" };
    return head + `<div class="sg-list leg-vts">${votes.map((x) => {
      const mo = can("watch") ? L.voteMoment(x) : null;
      const billHref = String(x.route || "").replace(/\?.*$/, "");
      const to = mo && allow(mo.route) ? mo.route : x.route;
      const isNew = o.landed && o.landed.has(x.ref);
      const word = WORD[x.pos] || posWord(x.pos);
      const ch = (x.vote && x.vote.chamber_name) || "";
      return `<div class="sg-list-i leg-vt${isNew ? " is-landed" : ""}" data-ref="${esc(x.ref)}">` +
        `<a class="leg-vt-pos ${POS_CLS[x.pos] || "is-other"}" href="${esc(to)}" aria-label="${esc(`${word} on ${x.bill}: ${mo ? "watch the roll call" : "open the roll call"}`)}"${tag(x.src)}>` +
        `<i class="leg-lamp ${POS_CLS[x.pos] || "is-other"}" aria-hidden="true"></i><b>${esc(word)}</b>${mo ? ui.icon("play", "leg-vt-play") : ""}</a>` +
        `<a class="leg-vt-bill" href="${esc(billHref || x.route)}"${tag(x.src)}>${esc(x.bill)}</a>` +
        `<span class="leg-vt-ctx">${x.title ? `<span class="leg-vt-t"${tag(x.src)}>${esc(x.title)}</span>` : ""}<small${tag(x.vote && x.vote.src, x.src)}>${scoreHTML(voteLine(x.vote) || (x.vote && x.vote.label) || `${ch} vote`)}</small></span>` +
        `<time class="leg-vt-at"${tag(x.src)}>${esc(legDay(x.at))}</time></div>`;
    }).join("")}</div>`;
  };
  const LEG_GRP = [["lead", "Gavels"], ["member", "Member"]];
  ui.legCommittees = (v, o = {}) => {
    const all = v.committees || [];
    if (!all.length) return "";
    const open = !!(o.open && o.open.cms);
    const groups = { lead: all.filter((c) => c.role !== "member"), member: all.filter((c) => c.role === "member") };
    let i = 0;
    const body = LEG_GRP.filter(([k]) => groups[k].length).map(([k, t]) =>
      `<div class="leg-grp"><div class="leg-grp-h"><h3 data-ui>${t}</h3><span data-ui>${groups[k].length}</span></div><div class="leg-rows">${groups[k].map((c) => {
        const st = L.meetingState(c.rec || {});
        const end = st.live ? `<span class="leg-live"${tag(st.live.src)}>${ui.dot()}Meeting now</span>` : st.next ? `<span${tag(st.next.src)}>${esc(legWhen(st.next))}</span>` : st.last ? `<span${tag(st.last.met_src, st.last.src)}>${esc(metLine(st.last.started_at, st.last))}</span>` : "";
        const size = c.rec && c.rec.roster ? c.rec.roster.length : 0;
        const cut = i++ >= 8 && !open;
        return `<div class="leg-row${cut ? " leg-cut-all" : ""}"><a class="leg-row-b leg-row-b--com" href="${esc(c.route)}"${srcAttr(c.src)}>` +
          `<span class="leg-verb${c.role !== "member" ? " leg-verb--lead" : ""}"${tag(c.src)}>${esc(c.role_label)}</span>` +
          `<span class="leg-what"${tag(c.src)}>${cmName(c.rec && (c.rec.id || c.rec.committee_id) ? c.rec : c)}${size ? `<small${tag(c.rec.src)}>${size} members</small>` : ""}</span>` +
          `<span class="leg-end">${end}</span></a></div>`;
      }).join("")}</div></div>`).join("");
    const more = all.length > 8 ? `<div class="leg-more leg-more--all"><button type="button" class="sg-btn sg-btn--secondary sg-btn--s" data-leg-cms aria-expanded="${open}" data-ui>${esc(open ? "Show fewer committees" : `Show all ${all.length} committees`)}</button></div>` : "";
    return legSecH("Committees", `<span class="leg-aside"${tag(all.map((c) => c.src))}>${all.length} seats</span>`) + body + more;
  };
  /* the rail: next meetings in their rooms as a path, then the record */
  ui.legRail = (v, items, o = {}) => {
    const p = v.p;
    const cms = v.committees || [];
    const byCid = new Map(cms.map((c) => [c.committee_id, c]));
    const rows = (items || []).slice(0, 5);
    let next = "";
    if (rows.length) {
      const it0 = rows[0], h0 = it0.hearing || {};
      const cm0 = (h0.committees || []).map((c) => byCid.get(c.committee_id)).find(Boolean);
      next = `<div class="leg-now"><span class="leg-now-l" data-ui>Next</span><span class="leg-now-t"${tag(it0.src)}>${esc(h0.short || h0.name || h0.title || it0.title || "")}</span>` +
        `<span class="leg-now-s"${tag(it0.src)}>${esc(legWhen(h0))}${cm0 ? ` · ${esc(cm0.role_label)}` : ""}</span>` +
        (can("calendar") ? `<div class="leg-now-a"><a class="sg-btn sg-btn--secondary sg-btn--s" href="#/calendar" data-ui>${ui.icon("calendar")}<span>Calendar</span></a></div>` : "") + `</div>` +
        `<ol class="leg-path">${rows.map((it, i) => {
          const h = it.hearing || {};
          const cm = (h.committees || []).map((c) => byCid.get(c.committee_id)).find(Boolean);
          const t = esc(h.short || h.name || h.title || it.title || "");
          const sub = cm && cm.role !== "member" ? `<small data-ui>${cm.role === "chair" ? "Chairs" : cm.role_label}</small>` : "";
          const when = legPathWhen(h);
          const ph = h.route || it.route || "#/calendar";
          return `<li${i === 0 ? ' class="leg-here"' : ""}><span class="leg-pip"></span>${allow(ph) ? `<a class="leg-path-t" href="${esc(ph)}"${tag(it.src)}>${t}${sub}</a>` : `<span class="leg-path-t"${tag(it.src)}>${t}${sub}</span>`}<span class="leg-when"${tag(it.src)}>${esc(when)}</span></li>`;
        }).join("")}</ol>`;
    }
    const s = v.sponsored || {};
    const lead = cms.filter((c) => c.role !== "member");
    const nCh = lead.filter((c) => c.role === "chair").length, nCo = lead.filter((c) => c.role === "co_chair").length, nV = lead.filter((c) => c.role === "vice_chair").length;
    const gav = [nCh ? `${nCh} chair${nCh > 1 ? "s" : ""}` : "", nCo ? `${nCo} co-chair${nCo > 1 ? "s" : ""}` : "", nV ? `${nV} vice chair${nV > 1 ? "s" : ""}` : ""].filter(Boolean).join(", ");
    const ses = [];
    if (s.known) {
      if (s.total != null) ses.push([s.session_name || s.code, s.total ? `${s.total} sponsored` : "None", s.src]);
      for (const x of s.other || []) ses.push([x.name, x.total ? `${x.total} sponsored` : "None", x.src]);
    }
    const facts = [
      p.district_label ? ["Seat", esc(p.district_label), p.src] : null,
      Number.isInteger(p.seniority) && p.seniority > 0
        ? ["Seniority", esc(`#${p.seniority} in ${p.chamber_name || (p.chamber === "S" ? "Senate" : "House")}`), p.src]
        : null,
      gav ? ["Gavels", esc(gav), lead.map((c) => c.src)] : null,
      ...ses.map(([k, val, src]) => [esc(k), esc(val), src]),
    ].filter(Boolean);
    const C = SG.clipapi, lid = p.legislator_id;
    const links = [
      lid && C && C.available() && can("clips") && can("watch") ? `<button type="button" class="sg-btn sg-btn--secondary sg-btn--s" data-leg-jump="clips" data-ui>${ui.icon("clip")}<span>Clips</span></button>` : "",
    ].join("");
    return (next ? `<div class="leg-card leg-card--next">${next}</div>` : "") +
      /* W32C: the record as flat key and value rows between hairlines (sg-prop-list), as the bill page's Your status reads */
      `<div class="leg-card"><h2 class="leg-card-h" data-ui>The record</h2><ul class="sg-prop-list leg-props">${facts.map(([k, val, src]) => `<li class="sg-prop-row leg-prop"><span class="sg-prop-k" data-ui>${k}</span><span class="sg-prop-v"${tag(src)}>${val}</span></li>`).join("")}</ul>` +
      (links ? `<div class="leg-links">${links}</div>` : "") + `</div>`;
  };

  /* ---------- page machinery shared by the two surfaces ----------
     Sections render into [data-people-sec] boxes. On each clock tick a box is replaced only when its HTML changed,
     and the reader's place is kept by holding the first visible box still. Votes, moments and counts that land
     between two clock readings are kept as "landed" for the life of the page and drawn in brass. */
  L.page = (root, o) => {
    const ctx = { view: null, landed: new Map(), animated: new Set(), open: {}, root };
    const names = o.order.filter((n) => n !== "fold");
    const offs = [];
    const run = (name) => {
      try { return (o.sections[name] && o.sections[name](ctx)) || ""; } catch (e) { console.error("people:", name, e); return ""; }
    };
    const keep = (fn) => {
      const sc = root.closest ? root.closest("[data-scroll-root]") : null;
      if (!sc || !sc.scrollTop) { fn(); return; }
      const top = sc.getBoundingClientRect().top;
      const anchor = [...root.querySelectorAll("[data-people-sec]")].find((b) => !b.hidden && b.getBoundingClientRect().bottom > top + 1);
      const before = anchor ? anchor.getBoundingClientRect().top : 0;
      fn();
      if (anchor && anchor.isConnected) {
        const d = anchor.getBoundingClientRect().top - before;
        if (Math.abs(d) > 0.5) sc.scrollTop += d;
      }
    };
    const paint = (list) => {
      for (const name of list) {
        const box = root.querySelector(`[data-people-sec="${name}"]`);
        if (!box) continue;
        const html = run(name);
        if (box.__html === html) continue;
        box.__html = html;
        box.innerHTML = html;
        box.hidden = !html;
      }
    };
    let railHTML = null;
    const rail = () => {
      if (!o.rail || !SG.shell || typeof SG.shell.rail !== "function") return;
      let html = "";
      try { html = o.rail(ctx) || ""; } catch (e) { console.error("people: rail", e); }
      if (html === railHTML) return;
      railHTML = html;
      SG.shell.rail(html);
    };
    /* the vote's words roll in on the clock with the head: in over the second part of the 160 ms roll, as the kit's head
       roll brings its new words in (56 to 160 ms), so they read with the tile's head and are final at the head beat */
    const rollIn = (words) => {
      const roll = +ui.motion("dur-1") || 0, lead = Math.round(roll * 0.35);
      words.forEach((w) => {
        w.style.visibility = "";
        if (roll > 0) ui.anim(w, [{ opacity: 0, transform: "translateY(35%)" }, { opacity: 1, transform: "none" }], { dur: roll - lead, delay: lead, ease: "ease-out" });
      });
    };
    const animate = () => {
      /* the rail's roll calls and counts (desktop) land on the same clock as the column's, never by a cut */
      const rl = [...document.querySelectorAll(".sg-rail[data-shell-rail]")].find((r) => !r.closest("[data-ghost]")) || null;
      const els = [...root.querySelectorAll(".is-landed[data-ref]"), ...(rl ? [...rl.querySelectorAll(".people-vote.is-landed[data-ref], .people-cnt.is-landed[data-ref]")] : [])];
      els.forEach((el) => {
        const k = el.getAttribute("data-ref");
        const key = rl && rl.contains(el) ? `rail ${k}` : k;
        if (ctx.animated.has(key)) return;
        ctx.animated.add(key);
        /* rule 53: a count card that was already on the page holds still; its vote and result roll in place on the vote's
           one clock (from "turn", so they read at "head", with the lamp tile above), and nothing else moves */
        const vid = el.matches(".people-cnt") ? el.getAttribute("data-vote") : null;
        if (el.matches(".people-cnt")) {
          /* the whole after line waits (chip, result, dot and Source), so no part of the new card shows through the old one */
          const words = [...el.querySelectorAll("[data-people-flip], .people-cnt-why.is-after > *")];
          const held = vid && ui.landingHeld && ui.afterLanding && ui.landingHeld(vid, "turn");
          if (held) {
            words.forEach((w) => { w.style.visibility = "hidden"; });
            ui.afterLanding(vid, "turn", () => rollIn(words));
          }
          /* rules 53 and 60: the forecast leaves by fading in place over one tick (--dur-tick, 200 ms): the card as it was
             lies over the new one and fades out while the card keeps its old height; only then does the empty foot close
             to the new height, over half a lamp (60 ms, gone by about 260 ms), and the card holds; the vote and the result
             roll in on the clock with the tile's head */
          const pre = held && ctx.preH ? ctx.preH.get(k) : null;
          const h0 = pre ? pre.h : 0, h1 = el.getBoundingClientRect().height;
          const tick = +ui.motion("dur-tick") || 0, shut = (+ui.motion("dur-lamp") || 0) / 2;
          let faded = null;
          if (pre && pre.html && tick > 0) {
            const tmp = document.createElement("div");
            tmp.innerHTML = pre.html;
            const ghost = tmp.firstElementChild;
            if (ghost) {
              const cs = getComputedStyle(el);
              ghost.removeAttribute("data-ref");
              ghost.classList.remove("is-landed");
              ghost.setAttribute("aria-hidden", "true");
              ghost.setAttribute("inert", "");
              if (cs.position === "static") el.style.position = "relative";
              Object.assign(ghost.style, { position: "absolute", left: `${-parseFloat(cs.borderLeftWidth || 0)}px`, top: `${-parseFloat(cs.borderTopWidth || 0)}px`, width: `${el.offsetWidth}px`, margin: "0", pointerEvents: "none" });
              el.appendChild(ghost);
              const f = ui.anim(ghost, [{ opacity: 1 }, { opacity: 0 }], { dur: tick, ease: "ease-linear", fill: "forwards" });
              const rm = () => { if (ghost.parentNode) ghost.remove(); };
              if (f && f.finished) { faded = f.finished; f.finished.then(rm, rm); } else rm();
            }
          }
          if (h0 && h0 - h1 > 1 && tick > 0) {
            /* the card keeps its old height while the old words fade (an inline hold, so no easing curve can start the
               close early and clip them), then closes its empty foot */
            Object.assign(el.style, { overflow: "hidden", boxSizing: "border-box", height: `${h0}px` });
            const done = () => { Object.assign(el.style, { overflow: "", boxSizing: "", height: "" }); };
            const close = () => {
              if (!el.isConnected) return;
              el.style.height = "";
              const g = shut > 0 ? ui.anim(el, [{ height: `${h0}px` }, { height: `${h1}px` }], { dur: shut, ease: "ease-out", fill: "none" }) : null;
              if (g && g.finished) g.finished.then(done, done); else done();
            };
            if (faded) faded.then(close, close); else setTimeout(close, tick);
          }
          return;
        }
        /* rules 53 and 60: a landed roll-call row opens in place over the first 280 ms (kit-ui's reveal: its words show once
           it has most of its height), then holds; its result and the member's vote wait for the vote's one clock and roll in
           at "turn", so the tile's head is the first thing on the page to say the result */
        if (el.matches(".people-vote")) {
          const x = ((ctx.view && ctx.view.votes) || []).find((r) => r && r.ref === k);
          const rv = x && x.vote && x.vote.id ? String(x.vote.id) : null;
          const open = ui.reveal ? ui.reveal(el) : null;
          /* rule 66: once the row is open and says the result, it tells the shell (as Today's rows do), so chrome that
             would say the same result on this screen (the live dock) stands down while the row is in view */
          const told = () => { if (el.isConnected && SG.emit) SG.emit("arrived", { el }); };
          const words = [...el.querySelectorAll(".people-vote-dek, .people-vote-pos")];
          if (rv && ui.landingHeld && ui.afterLanding && ui.landingHeld(rv, "turn")) {
            /* held by visibility: the reveal animates its children's opacity, which would show them before the turn */
            words.forEach((w) => { w.style.visibility = "hidden"; });
            ui.afterLanding(rv, "turn", () => { rollIn(words); told(); });
          } else Promise.resolve(open && open.finished).then(told, told);
          return;
        }
        ui.anim(el, [{ opacity: 0, transform: "translateY(-12px)" }, { opacity: 1, transform: "none" }], { dur: "dur-3" });
        const flip = el.querySelector("[data-people-flip]");
        if (flip) ui.anim(flip, [{ opacity: 0, transform: "perspective(400px) rotateX(70deg)" }, { opacity: 1, transform: "none" }], { dur: "dur-3", delay: "dur-2" });
      });
      /* the lit seat names the last roll call: while a landing plays, the board keeps the roll call before it (laid over
         the new one) and turns to the new roll call in place with the head, on the same clock (rule 53: no cut) */
      const seat = root.querySelector(".people-head-seat[data-vote]");
      const sv = seat && seat.getAttribute("data-vote");
      if (seat && sv && ctx.preSeat && ctx.preSeat.vote !== sv && !ctx.animated.has(`seat ${sv}`) && ui.landingHeld && ui.afterLanding && ui.landingHeld(sv, "turn")) {
        ctx.animated.add(`seat ${sv}`);
        const tmp = document.createElement("div");
        tmp.innerHTML = ctx.preSeat.html;
        const ghost = tmp.firstElementChild;
        if (ghost) {
          ghost.removeAttribute("data-vote");
          ghost.setAttribute("aria-hidden", "true");
          ghost.setAttribute("inert", "");
          if (getComputedStyle(seat).position === "static") seat.style.position = "relative";
          /* the ghost stands exactly where the old board stood, at its old size, so its caption keeps its old line breaks */
          const nr = seat.getBoundingClientRect(), o = ctx.preSeat;
          Object.assign(ghost.style, { position: "absolute", left: `${o.x - (nr.left + scrollX) - seat.clientLeft}px`, top: `${o.y - (nr.top + scrollY) - seat.clientTop}px`,
            width: `${o.w}px`, height: `${o.h}px`, boxSizing: "border-box", gridArea: "auto", margin: "0", pointerEvents: "none" });
          const kids = [...seat.children];
          kids.forEach((c) => { c.style.visibility = "hidden"; });
          seat.appendChild(ghost);
          ui.afterLanding(sv, "turn", () => {
            const roll = +ui.motion("dur-1") || 0, lead = Math.round(roll * 0.35);
            const out = roll > 0 ? ui.anim(ghost, [{ opacity: 1 }, { opacity: 0 }], { dur: Math.round(roll * 0.6), ease: "ease-out", fill: "forwards" }) : null;
            const rm = () => { if (ghost.parentNode) ghost.remove(); };
            if (out && out.finished) out.finished.then(rm, rm); else rm();
            kids.forEach((c) => { c.style.visibility = ""; if (roll > 0) ui.anim(c, [{ opacity: 0 }, { opacity: 1 }], { dur: roll - lead, delay: lead, ease: "ease-out" }); });
          });
        }
      }
    };
    /* rule 43 and item 11: a landed roll call's lamp tile lights on the one clock (ui.tilePlay), in the column and the rail */
    const plays = () => {
      if (!ui.tilePlay || !ctx.view) return;
      document.querySelectorAll(".people-vote.is-landed[data-ref]").forEach((row) => {
        const tile = row.querySelector(".sg-tile");
        if (!tile || tile.hasAttribute("data-rc-played")) return;
        const ref = row.getAttribute("data-ref");
        const x = (ctx.view.votes || []).find((r) => r && r.ref === ref);
        const vote = x && x.vote && x.vote.id ? x.vote : null;
        if (vote) { try { ui.tilePlay(tile, { vote }); } catch (e) { console.error("people: tilePlay", e); } }
      });
    };
    /* the tiles start the vote's clock first, so a count card's words can wait on its "turn" beat */
    const settle = () => { L.wirePosters(root); plays(); animate(); };
    const update = (list, view) => {
      const v = view || o.view(ctx);
      if (!v) return;
      ctx.view = v;
      /* the count cards' heights before the repaint, so a landed card can glide to its new height (rule 53) */
      ctx.preH = new Map([...root.querySelectorAll(".people-cnt[data-ref]")].map((el) => [el.getAttribute("data-ref"), { h: el.getBoundingClientRect().height, html: el.outerHTML }]));
      const ps = root.querySelector(".people-head-seat[data-vote]");
      const pr = ps && ps.getBoundingClientRect();
      ctx.preSeat = ps ? { vote: ps.getAttribute("data-vote"), html: ps.outerHTML, x: pr.left + scrollX, y: pr.top + scrollY, w: pr.width, h: pr.height } : null;
      keep(() => paint(list || names));
      rail();
      settle();
    };
    ctx.view = o.view(ctx);
    root.innerHTML = `<div class="people-page${o.cls ? " " + o.cls : ""}">` +
      o.order.map((n) => (n === "fold" ? "<div data-rail-fold></div>" : `<div class="people-sec people-sec--${n}" data-people-sec="${n}"></div>`)).join("") + `</div>`;
    paint(names);
    rail();
    settle();

    const onTick = (ev) => {
      const cur = ev && ev.now != null ? ev.now : now();
      const prev = ev && ev.prev != null ? ev.prev : cur;
      for (const [k, t] of ctx.landed) if (t > cur) { ctx.landed.delete(k); ctx.animated.delete(k); ctx.animated.delete(`rail ${k}`); }
      /* a rewind lets the seat turn again when its roll call lands again */
      if (cur < prev) for (const k of [...ctx.animated]) if (k.startsWith("seat ")) ctx.animated.delete(k);
      const v = o.view(ctx);
      if (v && cur > prev && o.landed) for (const [k, t] of o.landed(v, prev, cur)) ctx.landed.set(k, t);
      update(null, v);
    };
    const toast = (text, x = {}) => ui.toast(text, x);
    const openAssign = (btn) => {
      const p = ctx.view && ctx.view.p;
      if (!p) return;
      const desk = SG.shell && SG.shell.isDesk ? SG.shell.isDesk(btn) : false;
      const html = ui.peopleAssignMenu(ctx.view.assignee, { sheet: !desk });
      const rec = desk ? ui.popover(btn, html, { label: "Assign to a teammate" }) : ui.sheet(html, { title: "Assign to a teammate", from: btn });
      const panel = rec && rec.panel;
      if (!panel) return;
      panel.addEventListener("click", (e) => {
        const b = e.target && e.target.closest ? e.target.closest("button[data-val]") : null;
        if (!b) return;
        e.preventDefault();
        const id = b.getAttribute("data-val");
        const prev = L.assign(p, id);
        ui.closeLayers();
        const t = (db(() => SG.db.team.teammates, []) || []).find((x) => x.id === id);
        toast(`Assigned to ${t ? t.name : "a teammate"}`, { icon: "team", src: [id], from: btn, near: root.querySelector(".people-as") || null, undo: () => L.restoreAssign(p, prev) });
      });
    };
    const onClick = (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      const ses = t.closest("[data-people-session]");
      if (ses) {
        e.preventDefault();
        const x = ((ctx.view && ctx.view.sponsored && ctx.view.sponsored.other) || []).find((s) => s.code === ses.getAttribute("data-people-session"));
        if (x) ui.sheet(ui.peopleSessionSheet(x), { title: `Sponsored in the ${x.name}`, titleSrc: x.src, from: ses, dialog: true });
        return;
      }
      const ros = t.closest("[data-people-roster]");
      if (ros) { e.preventDefault(); ctx.open.roster = !ctx.open.roster; update(["roster"]); return; }
      const as = t.closest("[data-people-assign]");
      if (as) { e.preventDefault(); openAssign(as); return; }
      const del = t.closest("[data-people-note-del]");
      if (del && ctx.view && ctx.view.p) {
        e.preventDefault();
        const p = ctx.view.p;
        const id = del.getAttribute("data-people-note-del");
        const all = store.get("people_notes");
        const keepList = (all[p.id] || []).slice();
        L.removeNote(p, id);
        toast("Note deleted", { icon: "x", from: del, undo: () => { const a = store.get("people_notes"); a[p.id] = keepList; store.set("people_notes", a); SG.emit("people:team", { ref: p.id }); } });
      }
    };
    const onSubmit = (e) => {
      const f = e.target && e.target.closest ? e.target.closest("[data-people-note-form]") : null;
      if (!f || !ctx.view || !ctx.view.p) return;
      e.preventDefault();
      const input = f.querySelector("[data-people-note-in]");
      const n = L.addNote(ctx.view.p, input ? input.value : "");
      if (!n) { if (input) input.focus(); return; }
      if (input) input.value = "";
      const p = ctx.view.p;
      /* rule 63 (OWN-O75): once the page has painted the note, it scrolls into view and the toast sits beside it */
      const show = () => {
        const el = [...root.querySelectorAll("[data-note]")].find((x) => x.getAttribute("data-note") === String(n.id)) || null;
        if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: "nearest", behavior: ui.motion("dur-2") ? "smooth" : "auto" }); } catch (e2) { el.scrollIntoView(false); } }
        toast("Note added for your team", { icon: "check", from: el || f, near: el || root.querySelector(".people-notes, .people-team") || null, undo: () => L.removeNote(p, n.id) });
      };
      requestAnimationFrame(() => requestAnimationFrame(show));
    };
    const onKey = (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && e.target && e.target.matches && e.target.matches("[data-people-note-in]")) {
        e.preventDefault();
        const f = e.target.closest("form");
        if (f && f.requestSubmit) f.requestSubmit();
      }
    };
    offs.push(SG.on("tick", onTick));
    offs.push(SG.on("follows", () => update(["head"])));
    offs.push(SG.on("people:team", () => update(o.teamSections || names)));
    root.addEventListener("click", onClick);
    root.addEventListener("submit", onSubmit);
    root.addEventListener("keydown", onKey);
    return {
      ctx, update,
      cleanup() {
        offs.forEach((f) => { try { if (typeof f === "function") f(); } catch (e) { /* already gone */ } });
        root.removeEventListener("click", onClick);
        root.removeEventListener("submit", onSubmit);
        root.removeEventListener("keydown", onKey);
      },
    };
  };

  /* Each seat keeps its district position, including a recorded vacancy. Spread large
     committee rosters across concentric tracks so adjacent marks stay distinguishable. */
  const capitolRings = (people, vacancies, committees) => {
    const position = (record, radius, i, n) => {
      const angle = ((i + 0.5) / n) * Math.PI * 2;
      return { record, radius, angle, x: 50 + radius * Math.sin(angle), y: 50 - radius * Math.cos(angle) };
    };
    const seats = [...people, ...vacancies];
    const chamber = (code, radius) => {
      const rows = seats.filter(p => p.chamber === code).sort((a, b) => +a.district - +b.district);
      return rows.map((p, i) => position(p, radius, i, rows.length));
    };
    const tracks = Math.max(1, Math.ceil(committees.length / 32));
    return {
      committee: committees.map((c, i) => {
        const track = i % tracks;
        return position(c, tracks === 1 ? 19 : 13 + 12 * track / (tracks - 1),
          Math.floor(i / tracks), Math.ceil((committees.length - track) / tracks));
      }),
      S: chamber("S", 34), H: chamber("H", 43),
    };
  };
  const capitolPeek = (p, c, memberships, counts) => {
    const link = (record, label) => allow(record.route) ? ui.button(label, { href: record.route, kind: "primary", src: record.src }) : "";
    if (p) {
      const record = SG.db.person(p.legislator_id);
      const sponsored = L.sponsoredOf(record);
      const party = typeof record?.party === "string" ? record.party.trim() : "";
      return `<div class="cap-person"${tag(p.src)}>${PN.face(p, { size: "l" })}<div><h3>${esc(p.name)}</h3><p>${esc(p.chamber_name)} · District ${esc(p.district)}${party ? ` · ${esc(party)}` : ""}</p></div></div>` +
        link(p, "Open profile") +
        `<div class="cap-stat"${tag(sponsored.src, p.src)}><span>Sponsored bills${sponsored.session_name ? `<small${tag(sponsored.session_src)}>${esc(sponsored.session_name)}</small>` : ""}</span><strong>${sponsored.total == null ? "Unavailable" : esc(sponsored.total)}</strong></div>` +
        `<div class="cap-members"><h4 data-ui>Committees</h4>${memberships.length ? memberships.map(m =>
          `<button type="button" data-cap-committee="${esc(m.slug)}"${tag(m.src)}>${esc(m.short)}${ui.icon("chev")}</button>`).join("") : '<p data-ui>None listed</p>'}</div>`;
    }
    if (c) {
      const roster = c.roster || [];
      const chairs = roster.filter(r => r.role === "chair" || r.role === "co_chair");
      return `<h3${tag(c.src)}>${esc(c.short || c.name)}</h3>` +
        `<div class="cap-stat"${tag(c.src, chairs.map(r => r.src))}><span data-ui>${chairs.length > 1 ? "Chairs" : "Chair"}</span><strong>${esc(chairs.map(r => r.name || r.display_name).join(", ") || "Not listed")}</strong></div>` +
        `<div class="cap-stat"${tag(c.src, roster.map(r => r.src))}><span data-ui>Members listed</span><strong>${roster.length}</strong></div>` + link(c, "Open committee");
    }
    return `<h3 data-ui>General Assembly</h3>` + counts.map(([label, list, key]) =>
      `<div class="cap-stat"${tag(list.map(n => n.record.src))}><span><i class="cap-key cap-key--${key}"></i>${label}</span><strong>${list.length}</strong></div>`).join("");
  };

  ui.peopleCapitolMap = ({ people, vacancies, committees, matches = people, committee, selected, nearby = [] }) => {
    const rings = capitolRings(people, vacancies, committees);
    const hit = new Set(matches.map(p => p.legislator_id));
    const p = people.find(p => p.slug === selected);
    const c = committees.find(c => c.slug === selected) || (!p && committee);
    const members = new Set((c?.roster || []).map(r => r.legislator_id));
    const memberships = p ? committees.filter(cm => cm.roster?.some(r => r.legislator_id === p.legislator_id)) : [];
    const related = new Set(memberships);
    const counts = [["House seats", rings.H, "H"], ["Senate seats", rings.S, "S"], ["Committees", rings.committee, "committee"]];
    const label = r => r.legislator_id ? `${r.name}, ${r.district_label}` : r.short || r.name || r.district_label;
    const seat = rings[p?.chamber]?.find(n => n.record === p);
    const edges = rings.committee.filter(n => related.has(n.record)).map(n =>
      `<path data-cap-edge="${esc(n.record.slug)}" d="M${seat.x} ${seat.y} Q50 50 ${n.x} ${n.y}"${tag(p.src, n.record.roster.find(r => r.legislator_id === p.legislator_id)?.src)}/>`).join("");
    const draw = (n, key) => {
      const r = n.record, vacant = !r.slug, isCommittee = key === "committee";
      const pressed = r === p || r === c;
      const connected = isCommittee ? related.has(r) : members.has(r.legislator_id);
      const match = isCommittee ? (hit.size === people.length || r.roster?.some(m => hit.has(m.legislator_id))) : hit.has(r.legislator_id);
      const dim = !match || (isCommittee && p && !connected) || (c && !pressed && !connected);
      const attrs = vacant ? `aria-label="Vacant seat, ${esc(r.district_label)}"` :
        `data-cap-node="${esc(r.slug)}" data-track="${n.radius}" tabindex="0" role="button" aria-label="${esc(label(r))}" aria-pressed="${!!pressed}"`;
      const glyph = isCommittee ? '<circle/>' : `<rect transform="rotate(${n.angle * 180 / Math.PI})"/>`;
      return `<svg x="${n.x}%" y="${n.y}%" width="1" height="1" class="cap-site"><g ${attrs}${tag(r.src)}${dim ? " data-dim" : ""}${connected ? " data-connected" : ""}>` +
        `<title>${esc(vacant ? "Vacant seat, " + r.district_label : label(r))}</title>` +
        (vacant ? "" : '<rect class="cap-target"/>') +
        `<g class="cap-mark">${glyph}</g></g></svg>`;
    };
    const group = ([key, nodes]) => `<g data-cap-ring="${key}">${nodes.map(n => draw(n, key)).join("")}</g>`;
    const options = counts.map(([name, nodes]) => `<optgroup label="${name}">${nodes.filter(n => n.record.slug).map(({ record }) =>
      `<option value="${esc(record.slug)}"${tag(record.src)}${record === p || record === c ? " selected" : ""}>${esc(label(record))}</option>`).join("")}</optgroup>`).join("");
    const near = nearby.length > 1 ? `<optgroup label="Near your tap">${nearby.map(n => `<option value="${esc(n.id)}"${tag(n.src)}>${esc(n.label)}</option>`).join("")}</optgroup>` : "";
    return `<section class="cap-map" aria-label="Capitol map"><div class="cap-chart"><header><h2 data-ui>Capitol map</h2>` +
      `<span class="cap-count" role="status"${tag(people.map(p => p.src), vacancies.map(v => v.src))}>${matches.length} of ${people.length + vacancies.length} matching</span></header>` +
      `<div class="cap-figure"><svg class="cap-plot" role="group" aria-label="Arkansas General Assembly seats and committees"><svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true" class="cap-guides">` +
      [...new Set(Object.values(rings).flat().map(n => n.radius))].map(r => `<circle cx="50" cy="50" r="${r}"/>`).join("") +
      `<g class="cap-edges">${edges}</g></svg><g aria-hidden="true" class="cap-center"${tag(committees.map(c => c.src))}><circle cx="50%" cy="50%" r="11%"/><text x="50%" y="50%">${committees.length}</text><text class="cap-hub-label" x="50%" y="55%">Committees</text></g>` +
      Object.entries(rings).map(group).join("") + `</svg></div>` +
      `<label class="cap-picker"><span data-ui>Seat or committee</span><select data-cap-picker><option value="">Choose a record</option>${near}${options}</select></label></div>` +
      `<aside class="cap-peek" aria-label="Quick peek" aria-live="polite">${capitolPeek(p, c, memberships, counts)}</aside></section>`;
  };

  /* Marks remain at district scale. Within overlapping touch squares the nearest mark
     wins, and the picker offers every record under the finger as a named alternative. */
  L.bindCapitolMap = (root, change) => {
    const choose = (id, { picker = false, nearby = [] } = {}) => {
      const node = root.querySelector(`[data-cap-node="${CSS.escape(id)}"]`);
      if (!node) return;
      change(id, node.closest("[data-cap-ring]").dataset.capRing === "committee", nearby);
      const selector = picker ? "[data-cap-picker]" : `[data-cap-node="${CSS.escape(id)}"]`;
      root.querySelector(selector)?.focus({ preventScroll: true });
    };
    const click = e => {
      const membership = e.target.closest("[data-cap-committee]");
      if (membership) return choose(membership.dataset.capCommittee);
      const plot = e.target.closest(".cap-plot");
      if (!plot) return;
      const direct = e.target.closest("[data-cap-node]");
      if (!e.detail) { if (direct) choose(direct.dataset.capNode); return; }
      const nearby = [];
      for (const node of plot.querySelectorAll("[data-cap-node]")) {
        const box = node.querySelector(".cap-target").getBoundingClientRect();
        const dx = e.clientX - (box.left + box.width / 2), dy = e.clientY - (box.top + box.height / 2);
        if (Math.abs(dx) <= box.width / 2 && Math.abs(dy) <= box.height / 2)
          nearby.push({ id: node.dataset.capNode, label: node.getAttribute("aria-label"), src: node.dataset.src, distance: dx * dx + dy * dy });
      }
      nearby.sort((a, b) => a.distance - b.distance);
      const id = direct?.dataset.capNode || nearby[0]?.id;
      if (id) {
        choose(id, { nearby });
        if (matchMedia("(max-width: 1023px) and (pointer: coarse)").matches)
          root.querySelector(".cap-peek h3")?.scrollIntoView({ block: "nearest", behavior: "instant" });
      }
    };
    const key = e => {
      const node = e.target.closest("[data-cap-node]");
      if (!node) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const ring = [...node.closest("[data-cap-ring]").querySelectorAll(`[data-track="${node.dataset.track}"]`)];
        const step = e.key === "ArrowRight" ? 1 : -1;
        ring[(ring.indexOf(node) + step + ring.length) % ring.length].focus();
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        choose(node.dataset.capNode);
      }
    };
    const pick = e => {
      if (e.target.matches("[data-cap-picker]") && e.target.value) choose(e.target.value, { picker: true });
    };
    root.addEventListener("click", click);
    root.addEventListener("keydown", key);
    root.addEventListener("change", pick);
    return () => {
      root.removeEventListener("click", click);
      root.removeEventListener("keydown", key);
      root.removeEventListener("change", pick);
    };
  };

  /* ---------- kit entries: real records at the kit's clock ---------- */
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    const love = () => db(() => L.member("sen-fredrick-love"), null);
    const eaves = () => db(() => L.member("rep-les-eaves"), null);
    const page = (html) => `<div class="people-kit">${html}</div>`;
    kit.add({ id: "people-capitol-map", group: "Blocks", name: "Capitol map", frame: "desktop",
      helper: "SG.ui.peopleCapitolMap({people, vacancies, committees, matches, committee, selected})",
      variants: ["Assembly seats by district", "Committee connections", "Member and committee details"],
      demo: host => {
        const model = { people: SG.db.people(), vacancies: window.__DATA__.people.vacancies || [],
          committees: SG.db.committees().map(c => SG.db.committee(c.committee_id)) };
        L.bindCapitolMap(host, (id, filter, nearby) => {
          if (filter) {
            model.committee = model.committees.find(c => c.slug === id);
            model.matches = model.people.filter(p => model.committee.roster.some(r => r.legislator_id === p.legislator_id));
          }
          host.innerHTML = ui.peopleCapitolMap({ ...model, selected: id, nearby });
        });
        return ui.peopleCapitolMap(model);
      } });
    kit.add({ id: "people-head", group: "Blocks", name: "Member head", frame: "phone",
      helper: "SG.ui.peopleHead(person, {level, board}) · SG.ui.peopleSeat(view): the lit seat on the board · Back is SG.shell.back(fallback) in the phone header",
      variants: ["portrait xl from the person's portrait field", "seat and district from the record", "the seat on the board: the latest roll call, their seat ringed (ui.rollCall o.me)", "Follow All / Major / Off", "Sources and the ArkLeg page"],
      demo: () => { const v = love(); return page(v ? ui.peopleHead(v.p, { board: ui.peopleSeat(v) }) : ""); } });
    kit.add({ id: "people-now", group: "Blocks", name: "Member now and rail panel", frame: "phone",
      helper: "SG.ui.peopleNow(state, {empty, cls}) · SG.ui.peopleRailNext(items, {title, none, max}) · SG.lane.people.nowOf(person, committees) · SG.lane.people.nextFor(person, committees, hours)",
      variants: ["speaking now, no words until they end", "in session in their chamber", "next in their rooms"],
      demo: () => { const v = love(); const e = eaves(); return page((v ? ui.peopleNow(v.now, { empty: "Nothing posted in their rooms." }) : "") + (e ? ui.peopleNow(e.now, { empty: "Nothing posted in their rooms." }) : "") + (e ? ui.peopleRailNext(L.nextFor(e.p, e.committees, 12)) : "")); } });
    kit.add({ id: "people-moments", group: "Blocks", name: "Moments strip", frame: "phone",
      helper: "SG.ui.peopleMoments(moments, {landed, speaker, max, empty})",
      variants: ["confirmed speaker only", "verbatim excerpt", "opens Watch at that moment", "title-card posters fall back to the portrait"],
      demo: () => { const e = eaves(); return page(e ? ui.peopleMoments(e.moments) : ""); } });
    kit.add({ id: "people-votes", group: "Blocks", name: "Roll calls with the member's position", frame: "phone",
      helper: "SG.ui.peopleVotes(votes, {landed, empty})",
      variants: ["slate tally tile", "yes in yea ink, no in nay ink", "a vote that just landed turns brass"],
      demo: () => { const v = love(); return page(v ? ui.peopleVotes(v.votes) : ""); } });
    kit.add({ id: "people-counts", group: "Blocks", name: "On your counts", frame: "phone",
      helper: "SG.ui.peopleCounts({counts, assignee, notes}, {landed}) · SG.ui.peopleAssignMenu(assignee, {sheet})",
      variants: ["position with its public basis and source", "expected flips to voted when the roll call lands", "assigned teammate (demo)", "team notes and a note box (demo)"],
      demo: () => { const v = love(); return page(v ? ui.peopleCounts(v) : ""); } });
    kit.add({ id: "people-committees", group: "Blocks", name: "Committees and sponsored bills", frame: "phone",
      helper: "SG.ui.peopleCommittees(list, {empty}) · SG.ui.peopleBills(sponsored) · SG.ui.peopleSessionSheet(session)",
      variants: ["role per committee, linked", "next or last meeting", "lead sponsor, sponsor, cosponsor", "earlier session in a sheet"],
      demo: () => { const e = eaves(); return page(e ? ui.peopleCommittees(e.committees) + ui.peopleBills(e.sponsored) : ""); } });
    kit.add({ id: "people-committee", group: "Blocks", name: "Committee head, roster and bills", frame: "phone",
      helper: "SG.ui.peopleCommitteeHead(view, {level}) · SG.ui.peopleCommitteeNow(view, {rail}) · SG.ui.peopleRoster(view, {max, open}) · SG.ui.peopleCommitteeBills(bills) · SG.ui.peopleCommitteeRailBills(bills)",
      variants: ["chair and vice chair first", "members linked with portraits", "agenda-listed members marked", "bills with the committee's outcome", "rail: its bills now, each with its status by the clock"],
      demo: () => { const v = db(() => L.committee("senate-revenue-tax"), null); return page(v ? ui.peopleCommitteeHead(v) + ui.peopleCommitteeNow(v) + ui.peopleRoster(v, { max: 4 }) + ui.peopleCommitteeBills(v.bills) + ui.peopleCommitteeRailBills(v.bills) : ""); } });
    kit.add({ id: "people-meetings", group: "Blocks", name: "Meetings by day with stills", frame: "phone",
      helper: "SG.ui.peopleMeetings(meetings) · SG.lane.people.committee(slug)",
      variants: ["scheduled from the agenda", "met: start, length, agenda, outcomes", "three stills from the hearing video", "start as posted when the call to order is not exact"],
      demo: () => { const v = db(() => L.committee("house-revenue-taxation"), null); return page(v ? ui.peopleMeetings(v.meetings) : ""); } });
    kit.add({ id: "people-sponsor-chips", group: "Blocks", name: "Sponsor chips", frame: "phone",
      helper: "SG.ui.peopleSponsorChips(sp, {max, moreWord, moreHref, label, layout, bare}) · SG.people.sponsorsOf(bill) · SG.people.find(x)",
      variants: ["lead sponsors always show", "co-sponsors fold into +N past o.max", "wrap: one flowing line with a quiet label", "grid: columns for a full list, chamber dropped"],
      demo: () => {
        const sp = db(() => SG.people.sponsorsOf("2026S1:HB1001"), null);
        return page(sp ? ui.peopleSponsorChips(sp, { max: 2, moreWord: "co-sponsors", label: "By" }) + ui.peopleSponsorChips(sp, { lead: false, max: 8, layout: "grid", bare: true }) : "");
      } });
    /* the legislator page's blocks read a member view with the voice-matched passages attached, as the page does */
    const leg = (slug) => db(() => { const v = L.member(slug); if (v) v.voice = L.voiceOf(v.p); return v; }, null);
    kit.add({ id: "leg-head", group: "Blocks", name: "Legislator head and jump bar", frame: "phone",
      helper: "SG.ui.legHead(view) · SG.ui.legJump(view, said)",
      variants: ["square portrait, seat, district and committee count over the name", "the gavels they hold in the byline", "Follow All / Major / Off, ArkLeg page, Sources", "jump bar: What they've said only when there is something said, Committees with its count"],
      demo: () => { const v = leg("sen-jimmy-hickey"); return page(v ? ui.legHead(v) + ui.legJump(v, (v.moments || []).length + (v.voice || []).length) : ""); } });
    kit.add({ id: "leg-said", group: "Blocks", name: "What they've said", frame: "phone",
      helper: "SG.ui.legSaid(view, {voice, open}) · SG.lane.people.voiceOf(person)",
      variants: ["confirmed moments and voice-matched passages, newest first", "unconfirmed passages badged", "a row opens to the words and a Watch link", "five rows, then Show all"],
      demo: () => { const v = leg("rep-les-eaves"); return page(v ? ui.legSaid(v, { voice: v.voice, open: { row: v.voice[0] && v.voice[0].id } }) : ""); } });
    kit.add({ id: "leg-votes", group: "Blocks", name: "How they vote", frame: "phone",
      helper: "SG.ui.legVotes(view, {landed})",
      variants: ["roll calls with their position", "bills sponsored, with the cosponsor count", "a vote that just landed turns brass"],
      demo: () => { const v = leg("rep-les-eaves"); return page(v ? ui.legVotes(v) : ""); } });
    kit.add({ id: "leg-committees", group: "Blocks", name: "Committees by role", frame: "phone",
      helper: "SG.ui.legCommittees(view, {open})",
      variants: ["Gavels first, then Member", "roster size under the name", "meeting now, next meeting or last met", "past eight seats, Show all"],
      demo: () => { const v = leg("sen-jimmy-hickey"); return page(v ? ui.legCommittees(v) : ""); } });
    kit.add({ id: "leg-rail", group: "Blocks", name: "Legislator rail", frame: "phone",
      helper: "SG.ui.legRail(view, items, {said}) · SG.lane.people.nextFor(person, committees, hours)",
      variants: ["next meeting in their rooms, then the path", "chairs marked on the path", "the record: seat, gavels, sessions", "Clips"],
      demo: () => { const v = leg("rep-frances-cavenaugh"); return page(v ? ui.legRail(v, L.nextFor(v.p, v.committees, 12), { said: (v.moments || []).length + (v.voice || []).length }) : ""); } });
  }
})();
