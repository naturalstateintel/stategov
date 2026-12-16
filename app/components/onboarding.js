/* onboarding lane: the seat table from PRODUCT-MAP, the follows the session record suggests, the writes
   that apply a seat, and the blocks the set-up and settings screens share. Each block is an SG.ui helper
   with an SG.kit entry; lane data and writes live on SG.lane.onboarding.

   What other lanes can read (no writes needed):
     SG.lane.onboarding.prefs()  {seat, label, noun, teamTab, count, report, local, place}
       noun     "Watch lists" | "Following"               the word for lists
       teamTab  "Team" | "Office" | "Saved"              the fourth tab
       count, report  booleans                           team counts and reports
       local    boolean                                  false until a place is added
       place    {name, zip, county, src} | null
     SG.on("seat", fn)  fires with prefs() whenever a seat or place is applied. */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const can = (k) => (SG.can ? SG.can(k) : true);
  const db = (fn, fallback) => { try { const v = fn(); return v == null ? fallback : v; } catch (e) { return fallback; } };
  const srcAttr = (...xs) => { const l = ui.ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : ""; };
  const tag = (...xs) => { const l = ui.ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  /* rule 58: a label of three words or more keeps its last two together, so it wraps "Organization / or advocate" and
     "Russellville / Planning Commission", never a last word alone (kits wrap scan, onboarding@360, onboarding-place) */
  const keepTail = (t) => { const x = String(t == null ? "" : t); return x.trim().split(/\s+/).length >= 3 ? x.replace(/ (\S+)$/, "\u00a0$1") : x; };
  const lane = ((SG.lane = SG.lane || {}).onboarding = SG.lane.onboarding || {});

  /* ---------- seats: the role picked changes defaults, not the app ---------- */
  /* still: a real room from the session's video; crop cuts the broadcast caption off the bottom */
  const SEATS = [
    { id: "lobbyist", label: "Lobbyist or firm", crowd: "lobbyists and firms", line: "Watch lists and team counts",
      noun: "Watch lists", tab: "Team", count: true, report: true, local: "add",
      still: "39c14be1-10" },
    { id: "legislator", label: "Legislator or staff", crowd: "legislators and staff", line: "Bills, committees and district",
      noun: "Watch lists", tab: "Office", tabNote: "Office, for you and your staff", count: true, report: false, local: "district",
      still: "02a12e02-70", crop: ".27", pos: "50% 0%" },
    /* a university system, an association or an advocate: the organization's watch lists (the college desk) */
    { id: "organization", label: "University or organization", crowd: "universities and organizations", line: "Watch lists, amendments and campus reviews",
      noun: "Watch lists", tab: "Team", count: true, report: true, local: "add",
      still: "5e590d32-40", crop: ".27" },
    { id: "reporter", label: "Reporter or resident", crowd: "reporters and residents", line: "Bill updates and hearings",
      noun: "Following", tab: "Saved", count: false, report: false, local: "zip",
      still: "c82dcf93-40", crop: "0" },
    /* one person on their own: an advocate, a grassroots volunteer, a citizen following a few bills (the Free plan) */
    { id: "solo", label: "Just me", crowd: "grassroots and solo readers", line: "Grassroots or solo",
      noun: "Watch lists", tab: "Saved", count: false, report: false, local: "zip",
      still: "0938d74b-40", crop: "0" },
  ];
  const LOCAL = { add: "Off until you add a place", district: "Your district's town", zip: "Your zip" };
  const PLACE_ASK = {
    add: { title: "Add your town" },
    district: { title: "Your district's town" },
    zip: { title: "Your zip" },
  };
  /* the bodies a new place follows; with no place, every local body is set to Off */
  const PLACE_FOLLOWS = ["russellville-city-council", "pope-county-quorum-court"];
  /* Russellville's centre, for "Use my location"; Local covers this one town */
  const TOWN_AT = { lat: 35.2784, lng: -93.1338, km: 40 };
  const KEY = "seat", ALERTS = "alerts";

  lane.SEATS = SEATS;
  /* the words a seat link may carry (P1-1): "?seat=firm" is the lobbyist seat, "?seat=university" the organization seat */
  const SEAT_ALIAS = {
    firm: "lobbyist", "lobbyist-firm": "lobbyist", lobby: "lobbyist",
    university: "organization", college: "organization", org: "organization",
    press: "reporter", journalist: "reporter", resident: "reporter",
    grassroots: "solo", me: "solo", "just-me": "solo", individual: "solo", free: "solo",
  };
  /* the plan each seat is likely to grow into, kept as sg1:intent_stream for the upgrade offers: solo, pro or enterprise */
  const INTENT = { solo: "solo", reporter: "pro", lobbyist: "enterprise", legislator: "enterprise", organization: "enterprise" };
  lane.intentOf = (id) => { const s = lane.seatOf(id); return (s && INTENT[s.id]) || "enterprise"; };
  lane.setIntent = (v) => { const k = String(v || "").toLowerCase(); if (["solo", "pro", "enterprise"].includes(k)) SG.store.set("intent_stream", k); return k; };
  lane.seatOf = (id) => {
    const k = String(id == null ? "" : id).trim().toLowerCase();
    const want = SEAT_ALIAS[k] || k;
    return SEATS.find((s) => s.id === want) || null;
  };
  lane.placeAsk = (seat) => PLACE_ASK[(seat && seat.local) || "add"];
  lane.localText = (seat) => LOCAL[(seat && seat.local) || "add"];

  /* the covered town, as the record names it */
  lane.town = () => {
    const p = db(() => SG.db.local.place, null);
    return p ? { name: p.name, zip: p.zip, county: p.county, src: p.src } : null;
  };
  lane.zip = (z) => { const t = lane.town(); return t && String(z || "").trim() === t.zip ? t : null; };
  lane.near = (lat, lng) => {
    const r = Math.PI / 180, dLat = (lat - TOWN_AT.lat) * r, dLng = (lng - TOWN_AT.lng) * r;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat * r) * Math.cos(TOWN_AT.lat * r) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(a)) <= TOWN_AT.km ? lane.town() : null;
  };

  /* the seat in use. With nothing stored this is the demo account: a firm partner who follows
     Pope County, so Local starts on Russellville */
  lane.current = () => {
    const st = SG.store.get(KEY, null);
    const seat = (st && lane.seatOf(st.id)) || lane.seatOf("lobbyist");
    const place = st && st.place !== undefined ? st.place : SG.account ? null : lane.town();
    return { ...seat, place, stored: !!st };
  };
  lane.prefs = () => {
    const s = lane.current();
    return { seat: s.id, label: s.label, noun: s.noun, teamTab: s.tab, count: !!s.count && can("whip"), report: !!s.report && can("reports"), local: !!s.place, place: s.place || null };
  };
  lane.alerts = () => { const v = SG.store.get(ALERTS, "Major"); return ["All", "Major", "Off"].includes(v) ? v : "Major"; };
  lane.setAlerts = (v) => { if (["All", "Major", "Off"].includes(v)) SG.store.set(ALERTS, v); return lane.alerts(); };

  /* ---------- follows the session suggests: its bills, the committees that moved them or met
     today, and each bill's lead sponsor. Every line comes from a record and carries it. ---------- */
  /* between sessions: the newest bill action at or before the clock, from the record. When it is more than 30 days old
     nothing is moving, so the setup list is the committees that meet next and never a finished session's bills. */
  const LULL_DAYS = 30, DAY_MS = 864e5;
  lane.lull = () => {
    const now = SG.clock.now();
    let last = null;
    const see = (at, src) => { const t = at ? SG.time.ms(at) : 0; if (t && t <= now && (!last || t > last.ms)) last = { ms: t, at, src }; };
    (db(() => SG.db.bills(), []) || []).forEach((b) => { if (b.status) see(b.status.at, b.status.src); });
    (db(() => SG.db.events(), []) || []).forEach((e) => { if (e && e.bill && e.kind === "action") see(e.at, e.src); });
    return { quiet: !last || now - last.ms > LULL_DAYS * DAY_MS, last: last ? last.at : null, src: last ? ui.ids(last.src) : [] };
  };
  /* the committees that meet in the next 30 days, each once at its next meeting: the Legislative Council and its review
     committees, anything on education, then the soonest others, eight rows at most */
  const comingUp = (now) => {
    const rows = [], seen = new Set();
    (db(() => SG.db.hearings({ from: new Date(now).toISOString(), to: new Date(now + LULL_DAYS * DAY_MS).toISOString() }), []) || []).forEach((h) => {
      const c = h && h.status === "upcoming" && h.scheduled && h.scheduled.at && (h.committees || [])[0];
      if (!c || !c.id || seen.has(c.id)) return;
      seen.add(c.id);
      const names = `${c.name || ""} ${c.short || ""}`;
      const tags = ["upcoming"];
      if (/higher ed|educational institutions|universit|college/i.test(names) || (/educat/i.test(names) && !/early childhood|k-?12/i.test(names))) tags.push("campus");
      if (/^(Arkansas Legislative Council|Legislative Council, (Review|PEER))$/.test(c.short || "")) tags.push("council");
      rows.push({ ref: c.id, group: "Committees", tags, level: "Major", name: c.short, title: c.short, titleSrc: c.src,
        line: `Meets ${SG.time.date(h.scheduled.at)}, ${SG.time.clock(h.scheduled.at)}`.replace(/(\d) (AM|PM)/g, "$1\u00a0$2"),
        lineSrc: ui.ids(h.scheduled.src, h.src), room: null, at: SG.time.ms(h.scheduled.at) });
    });
    const keep = rows.filter((r) => r.tags.length > 1);
    const sub = (r) => (/subcommittee/i.test(r.name) ? 1 : 0);
    rows.filter((r) => r.tags.length === 1).sort((a, b) => sub(a) - sub(b) || a.at - b.at).slice(0, Math.max(0, 8 - keep.length)).forEach((r) => keep.push(r));
    return keep.sort((a, b) => a.at - b.at);
  };
  /* the next session's bills filed so far, from the bills catalog, in chamber and number order */
  const prefiled = () => {
    const nx = db(() => SG.db.session.next, null), BC = SG.lane && SG.lane.bills;
    if (!nx || !nx.code || !BC || typeof BC.all !== "function" || typeof BC.ref !== "function") return [];
    return (db(() => BC.all(), []) || []).filter((b) => b && b.session === nx.code && b.id)
      .sort((a, b) => String(a.chamber).localeCompare(String(b.chamber)) || (a.number || 0) - (b.number || 0));
  };
  /* a university's watch lists as follows (P0-1): the lists with bills, the busiest first; each row says how many bills it
     holds and how many amendments landed on them in 30 days, with the list's stage bar from the Lists page */
  lane.listSuggestions = () => {
    const C = SG.lane && SG.lane.college;
    if (!C || !C.ready || !C.ready() || !C.lists) return [];
    const am = db(() => C.amendments(), []) || [];
    return (db(() => C.lists(), []) || []).filter((l) => l && l.keys && l.keys.length)
      .sort((a, b) => b.keys.length - a.keys.length || String(a.name).localeCompare(String(b.name)))
      .map((l) => {
        const hits = am.filter((a) => l.keys.includes(a.key) && C.inRange(a.d, "30"));
        const n = l.keys.length;
        return { ref: `list:${l.id}`, list: l.id, group: "Watch lists", tags: ["lists"], level: "Major", name: l.name, title: l.name, titleSrc: l.src,
          line: `${n} ${n === 1 ? "bill" : "bills"} \u00b7 ${hits.length} ${hits.length === 1 ? "amendment" : "amendments"} in 30 days`,
          lineSrc: ui.ids(l.keys.slice(0, 30).map((k) => C.ref(k)), hits.slice(0, 30).map((a) => a.src), l.src), demo: !l.mine, mine: !!l.mine };
      });
  };
  /* seat: with the organization seat the watch lists lead the follows */
  lane.suggestions = (seat) => {
    const out = [], seen = new Set(), now = SG.clock.now();
    const quiet = lane.lull().quiet;
    const add = (s) => { if (s && s.ref && !seen.has(s.ref)) { seen.add(s.ref); out.push(s); } };
    if (seat && seat.id === "organization") lane.listSuggestions().forEach(add);
    /* a committee on budgets or education is a university's own room */
    const campus = (c) => (/budget|appropriat|higher ed|educat|universit|college/i.test(`${c.name || ""} ${c.short || ""}`) && !/early childhood|k-?12/i.test(`${c.name || ""} ${c.short || ""}`) ? ["campus"] : []);
    const live = (b) => !!(b.status && b.status.stage === "on_floor" && (!b.status.at || SG.time.ms(b.status.at) <= now));
    const bills = (db(() => SG.db.bills(), []) || []).slice().sort((a, b) => (live(b) - live(a)) || String(a.label).localeCompare(String(b.label)));
    /* the room a live bill is in, from the live record: its latest still at or before the clock */
    const lv = db(() => SG.db.live(), null);
    const liveRef = lv ? (lv.bill_live && lv.bill_live.bill_ref) || (lv.bill && lv.bill.ref) || null : null;
    const bl = lv && lv.bill_live;
    const chamberOf = (b) => (bl && bl.bill_ref === b.ref ? bl.chamber : (b.status && b.status.chamber) || null);
    /* the room now: the latest real frame at or before the replay minute, captioned "<who or what> · <time>" by the data */
    const roomOf = (b) => {
      if (liveRef !== b.ref) return null;
      const st = db(() => SG.db.roomStill(chamberOf(b)), null);
      return st && st.file ? st : null;
    };
    /* the live line in the one wording: "On the Senate floor since 9:11 AM" */
    const liveLine = (b) => {
      const t = (bl && bl.bill_ref === b.ref && bl.text) || (b.status && b.status.text) || "";
      const at = (bl && bl.bill_ref === b.ref && bl.since) || (b.status && b.status.at) || null;
      /* data's status line (SG.say status, rule 49) first; the old rebuild only if the phrasebook has none */
      const said = bl && bl.bill_ref === b.ref && SG.say && SG.say.text ? db(() => SG.say.text("status", b.ref), "") : "";
      if (said) return said;
      return at && /\snow$/i.test(t) ? `${t.replace(/\s+now$/i, "")} since ${SG.time.clock(at)}` : t;
    };
    /* a bill whose vote landed today at or before the clock keeps its room: the board at the vote and the roll call itself
       (OWN-E53: never "Passed both chambers" over the expected count) */
    const landedVote = (b) => {
      if (!b.status || !/^passed/.test(b.status.stage || "")) return null;
      const vid = ui.ids(b.status.src).find((x) => /^vote:/.test(x));
      const vr = vid ? db(() => SG.db.vote(vid), null) : null;
      if (!vr || !vr.at || SG.time.ymd(vr.at) !== SG.time.ymd(now) || SG.time.ms(vr.at) > now) return null;
      return vr;
    };
    const boardOf = (vr) => { const st = db(() => SG.db.roomStill(vr.chamber), null); return st && st.file ? st : null; };
    (quiet ? [] : bills).forEach((b) => {
      const on = live(b), vr = on ? null : landedVote(b), still = on ? roomOf(b) : vr ? boardOf(vr) : null;
      const ch = vr ? vr.chamber : chamberOf(b);
      add({
        ref: b.ref, group: "Bills", tags: ["bills"], level: "All", name: b.label,
        label: b.label, title: b.title_plain || "", titleSrc: b.src,
        line: on ? liveLine(b) : (b.status && b.status.text) || "Status not posted",
        lineSrc: on && bl && bl.bill_ref === b.ref ? ui.ids(bl.src, b.status && b.status.src) : b.status && b.status.src, live: on,
        still, count: still ? db(() => SG.db.count(b.label, ch), null) : null, landed: !!(vr && still),
        /* rule 31: a bill that shares its title with its identical twin says which version it is */
        ver: b.twin && b.twin.relation === "identical" && b.twin.bill ? { text: `Same text as ${b.twin.bill}`, src: ui.ids(b.twin.src, b.twin_ref) } : null,
      });
    });
    /* between sessions the next session's pre-filed bills lead, from the bills catalog (SG.lane.bills), with their sponsors */
    /* a pre-filed bill's sponsor is the legislator of that name, when exactly one has it */
    const pre = quiet ? prefiled() : [];
    const people = pre.length ? db(() => SG.db.people({}), []) || [] : [];
    const sponsorOf = (b) => { const m = people.filter((p) => p && p.name && p.name === b.sponsor); return m.length === 1 ? m[0] : null; };
    pre.forEach((b) => {
      const p = sponsorOf(b);
      add({
        ref: SG.lane.bills.ref(b), group: "Bills", tags: ["bills"], level: "All", name: b.id, label: b.id,
        title: String(b.title || "").replace(/\.$/, ""), titleSrc: b.src,
        line: [p ? p.display_name : b.sponsor, `${b.stage || "Filed"} ${SG.time.date(`${b.filed}T12:00:00-06:00`)}`].filter(Boolean).join(" \u00b7 "),
        lineSrc: ui.ids(b.src, p && p.src), catalog: b,
      });
    });
    const since = db(() => SG.db.since(), []) || [];
    /* a committee's own object: a still from its room, never one ahead of the clock */
    const committeeRoom = (h) => {
      const id = h ? String(h.hearing_id || h.id || "").replace(/^hearing:/, "").slice(0, 8) : "";
      if (!id) return null;
      const list = (db(() => SG.db.stills(id), []) || []).filter((x) => x && x.file && (!x.at || SG.time.ms(x.at) <= now));
      const st = list.find((x) => /-40\./.test(x.file)) || list[0];
      return st ? { file: st.file, src: st.src } : null;
    };
    /* rule 58: a dot never ends or starts a line. Data's no-break form (SG.say.nb) keeps the dot with the word before it and a
       short part after it, so the row wraps "Recommended / HB1001 · Tue 10:31 AM"; the lane's own form only without it */
    const keepTime = (t) => (SG.say && SG.say.nb ? SG.say.nb(t)
      : String(t).split(/(, | \u00b7 )/).map((part, i) => (i % 2 ? part.replace(/^ /, "\u00a0") : part.replace(/ /g, "\u00a0"))).join(""));
    /* a since item carries its committee as a record, or as an id in older shapes */
    const comm = (c) => (c && typeof c === "object" ? c : db(() => SG.db.committee(c), null));
    since.filter((x) => x.kind === "committee" && x.committee).forEach((x) => {
      const c = comm(x.committee), b = db(() => SG.db.bill(x.bill), null);
      const h = x.hearing && typeof x.hearing === "object" ? x.hearing : db(() => SG.db.hearing(x.hearing || x.hearing_id), null);
      /* rule 49 and 62 (OWN-O30): the row is titled by the committee, so its line names the bill, in the phrasebook's
         one wording ("Recommended HB1001 · Tue 10:31 AM"); the lane's own sentence only without the phrasebook */
      const oc = h && SG.say && SG.say.of ? db(() => SG.say.of("outcome", h.hearing_id || h.id || h, { bill: true }), null) : null;
      if (c && c.id && b) add({ ref: c.id, group: "Committees", tags: ["committees", "revenue", ...campus(c)], level: "Major", name: c.short,
        title: c.short, titleSrc: c.src, line: keepTime(oc && oc.text ? oc.text : `Recommended ${b.label} · ${SG.time.when(x.at)}`),
        /* r6 (onboarding-follows-scrolled@360): the line wraps by whole parts, "Recommended HB1001" kept together, the break
           at the dot and the dot clipped there (kit-ui's SG.ui.metaRow), never "Recommended" alone over the rest */
        lineParts: String(oc && oc.text ? oc.text : `Recommended ${b.label} · ${SG.time.when(x.at)}`).split(" \u00b7 "),
        lineSrc: oc && oc.text ? ui.ids(oc.src, x.src) : x.src, room: committeeRoom(h) });
    });
    since.filter((x) => x.kind === "hearing" && x.committee).forEach((x) => {
      const c = comm(x.committee), h = x.hearing || db(() => SG.db.hearing(x.ref), null);
      if (!c || !c.id || !h || !h.started_at) return;
      const today = SG.time.ymd(h.started_at) === SG.time.ymd(now);
      /* the record's own row: "met 8:57 to 10:27 AM", "met until 8:37 AM" (a posting-only start), "last action 10:31 AM";
         another day leads with the day. Before it ends, the start as the data words it. */
      const met = x.met_label || h.met_label || null, metSrc = x.met_src || h.met_src || [];
      const cap1 = (t) => String(t).charAt(0).toUpperCase() + String(t).slice(1);
      /* rule 25 and 35: data's one wording for a meeting's state (SG.say "met"), the local fallback only without the phrasebook */
      const said = SG.say && SG.say.of ? db(() => SG.say.of("met", h), null) : null;
      const line = said && said.text ? said.text : met ? (today ? cap1(met) : `${SG.time.day(h.started_at)}, ${met}`) : (x.start_label || h.start_label || "");
      add({ ref: c.id, group: "Committees", tags: ["committees", ...campus(c)], level: "Major", name: c.short,
        title: c.short, titleSrc: c.src, line: line.replace(/(\d) (AM|PM)/g, "$1\u00a0$2"), lineSrc: said && said.text ? ui.ids(said.src, h.src) : ui.ids(met ? metSrc : x.src, h.src), room: committeeRoom(h) });
    });
    if (quiet) comingUp(now).forEach(add);
    pre.forEach((b) => {
      const p = sponsorOf(b);
      if (!p || !p.id || seen.has(p.id)) return;
      /* one row per sponsor, naming each of their bills ("SB4 and SB5") */
      const theirs = pre.filter((x) => x.sponsor === b.sponsor);
      const ids = theirs.map((x) => x.id);
      const list = ids.length > 1 ? `${ids.slice(0, -1).join(", ")} and ${ids[ids.length - 1]}` : ids[0];
      add({ ref: p.id, group: "People", tags: ["people"], level: "Major", name: p.display_name,
        title: p.display_name, titleSrc: [p.id, p.src], line: `Sponsors ${list}`, lineSrc: ui.ids(p.src, theirs.map((x) => x.src)), person: p });
    });
    (quiet ? [] : bills).forEach((b) => {
      const p = b.lead_sponsor;
      if (p && p.id) add({ ref: p.id, group: "People", tags: ["people"], level: "Major", name: p.display_name,
        title: p.display_name, titleSrc: [p.id, p.src], line: `Sponsors ${b.label}`, lineSrc: ui.ids(p.src, b.src), person: p });
    });
    return out;
  };
  /* Keep the dated suggestions at the front, then let a reader search the
     same public records as the directory and bill catalog. A role never
     grants access, subscribes anyone or changes a shared list's alerts. */
  lane.choices = () => {
    const choices = new Map();
    const add = (row) => {
      if (!row.ref || choices.has(row.ref) || SG.isHiddenBill(row.ref)) return;
      choices.set(row.ref, row);
    };
    const bills = SG.lane.bills;
    for (const s of lane.suggestions()) {
      if (s.group === "Bills" && can("bills") && !SG.hidesSession(s.ref.split(":")[1])) add(s);
      if (s.group === "People" && can("people") || s.group === "Committees" && can("committees")) add(s);
    }
    if (can("bills") && bills) {
      const sessions = new Map();
      for (const b of bills.searchable()) {
        if (!sessions.has(b.session)) sessions.set(b.session, bills.sessionWords(bills.session(b.session), b.session));
        const line = [sessions.get(b.session), b.sponsor, b.stage].filter(Boolean).join(" · ");
        add({ ref: bills.ref(b), group: "Bills", level: "All", name: b.id, label: b.id,
          title: b.title || "", titleSrc: b.src, line, lineSrc: b.src, catalog: b });
      }
    }
    if (can("committees")) {
      for (const c of SG.db.committees()) {
        add({ ref: c.id, group: "Committees", level: "Major", name: c.short || c.name,
          titleSrc: c.src, line: c.chamber_name, lineSrc: c.src, keywords: c.name });
      }
    }
    if (can("people")) {
      for (const p of SG.db.people({})) {
        add({ ref: p.id, group: "People", level: "Major", name: p.display_name || p.name,
          titleSrc: p.src, line: p.district_label, lineSrc: p.src, person: p });
      }
    }
    return choices;
  };

  // Read the synced map once. Building bill detail models for every archived
  // session on each keystroke would make managing a small list expensive.
  lane.followedRefs = () => {
    const refs = new Set(SG.db.follows().map(f => f.ref));
    for (const [ref, tags] of Object.entries(SG.store.get("bills_tags", {}) || {})) {
      if (tags?.watch) refs.add(ref);
    }
    return refs;
  };
  lane.followed = (s) => {
    if (s.catalog) return SG.lane.bills.tags(s.catalog).follow;
    return ["All", "Major"].includes(SG.db.followLevel(s.ref));
  };
  lane.followOne = (s, on) => {
    if (lane.followed(s) === on) return;
    // Older catalog-only watches live in bills_tags. Clear that bit on
    // explicit removal. New follows use the same synced map as the sidebar.
    if (!on && s.catalog && SG.lane.bills.tags(s.catalog).own) {
      SG.lane.bills.toggleFollow(s.catalog);
      return;
    }
    SG.db.follow(s.ref, on ? s.level : "Off");
  };

  /* Only the requested role and optional place. Follows are independent. */
  lane.apply = (o = {}) => {
    const seat = lane.seatOf(o.seat) || lane.current();
    const cur = lane.current();
    const place = o.place === undefined ? cur.place : o.place;
    SG.store.set(KEY, { id: seat.id, place: place ? { name: place.name, zip: place.zip, county: place.county, src: place.src } : null });
    if (o.place !== undefined) {
      (db(() => SG.db.local.bodies(), []) || []).forEach((b) => {
        if (!place) db(() => SG.db.follow(b.ref, "Off"), null);
        else if (PLACE_FOLLOWS.includes(b.slug)) db(() => SG.db.follow(b.ref, "All"), null);
      });
    }
    const p = lane.prefs();
    SG.emit("seat", p);
    return p;
  };

  /* ---------- stills for the seat cards ---------- */
  const stillFor = (seat) => {
    if (!seat || !seat.still) return null;
    const [hid] = seat.still.split("-");
    const st = (db(() => SG.db.stills(hid), []) || []).find((x) => x.file && x.file.indexOf(seat.still) >= 0);
    if (!st) return null;
    const h = (db(() => SG.db.hearings(), []) || []).find((x) => String(x.id).indexOf(hid) >= 0);
    const alt = h ? `${h.title}, ${SG.time.date(st.at)}, ${SG.time.clock(st.at)}` : st.alt;
    /* the caption names the room and the moment, so nobody pictured reads as the seat itself */
    const today = SG.time.ymd(st.at) === SG.time.ymd(SG.clock.now());
    const room = h ? h.short || h.title : "";
    const day = today ? "today" : SG.time.day(st.at), clock = SG.time.clock(st.at).replace(/ /g, "\u00a0");
    return { file: st.file, alt, room, day, clock, src: st.src, roomSrc: ui.ids(st.src, h && h.src), crop: seat.crop || "var(--crop-senate)" };
  };

  /* ---------- blocks ---------- */

  /* a seat to pick: a real room, the seat, and what it sets */
  ui.onboardingSeat = (seat, o = {}) => {
    if (!seat) return "";
    const st = stillFor(seat);
    const photo = st
      ? ui.still(st, { crop: st.crop, pos: seat.pos || "50% 0%", cls: "ob-seat-ph", as: "span" })
      : `<span class="ob-seat-ph ob-seat-ph--none" aria-hidden="true"></span>`;
    return `<button class="ob-seat" type="button" data-ob-seat="${esc(seat.id)}" aria-pressed="${o.on ? "true" : "false"}">${photo}` +
      `<span class="ob-seat-t"><span class="ob-seat-l" data-ui>${esc(keepTail(seat.label))}</span><span class="ob-seat-d" data-ui>${esc(seat.line)}</span>` +
      (st && st.room ? `<span class="ob-seat-m"${srcAttr(st.roomSrc)}>${esc(st.room)}<span class="ob-seat-w">, ${esc(st.day)}\u00a0${esc(st.clock)}</span></span>` : "") + `</span>` +
      `<span class="ob-seat-go" aria-hidden="true">${ui.icon(o.on ? "check" : "chev-r")}</span></button>`;
  };

  /* where you are in set-up: words first, then one short bar per step */
  ui.onboardingSteps = (i, n = 3) => {
    const k = Math.max(1, Math.min(n, +i || 1));
    return `<div class="ob-steps"><span class="vh" data-ui>Step ${k} of ${n}</span><span class="ob-steps-bar" aria-hidden="true">` +
      Array.from({ length: n }, (_, j) => `<i${j < k ? " data-on" : ""}></i>`).join("") + `</span></div>`;
  };

  /* one suggested follow: a square check, the item, its record line and its sources */
  ui.onboardingPick = (s, o = {}) => {
    if (!s) return "";
    const on = !!o.on;
    const all = ui.ids(s.titleSrc, s.lineSrc);
    /* o.hero with a live room: the room's still under a scrim with its own time in the caption, the pick on the scrim */
    const st = o.hero ? o.still || s.still : null;
    /* every other row leads with the item's own object: a bill's number, a committee's room, a person's portrait */
    const bill = !st && s.group === "Bills" ? String(s.label || "").match(/^([A-Z]{1,3})\s?(\d+)$/) : null;
    const obj = st ? ""
      : s.person ? ui.portrait(s.person, { size: "s", cls: "ob-pick-face" })
      : bill ? (ui.billTile ? ui.billTile(bill[1] + bill[2]) : `<span class="ob-obj ob-obj--bill" aria-hidden="true"><span>${esc(bill[1])}</span><b>${esc(bill[2])}</b></span>`)
      : s.room && s.room.file ? `<span class="ob-obj ob-obj--room"><img src="${esc(s.room.file)}" alt="" decoding="async"${srcAttr(s.room.src)}></span>`
      : s.group === "Committees" ? `<span class="ob-obj" aria-hidden="true">${ui.icon("rooms")}</span>` : "";
    /* rule 44: a bill row says what it is, number and plain title ("SB1 · Income tax cut"), as the bill page's title block does */
    const dot = `<span class="ob-pick-dot" aria-hidden="true" data-ui>·</span>`;
    const title = bill
      ? `<b>${esc(s.label)}</b>${s.title ? `${dot}<span class="ob-pick-tt">${esc(s.title)}</span>` : ""}`
      : s.label ? `<b>${esc(s.label)}</b>${s.title ? `${s.group === "Bills" ? dot : ""}<span class="ob-pick-sub">${esc(s.title)}</span>` : ""}` : `<span class="ob-pick-tt">${esc(s.title)}</span>`;
    /* the hero is a small copy of the live Today card: the room now with its own caption, the bill, the seats with the
       expected vote as ghost rings and one line under them ("Expected 29 yes, 6 no · 18 needed") */
    /* rule 16: the room is a band at the top; the words and the seats sit under it on the field, never on a face */
    /* rule 56: the pill names the room only ("Senate floor"); the status line under it gives the time ("On the Senate floor since 9:11 AM") */
    /* the pill's words come from data's phrasebook (READY say-photo: "Senate floor" on a card whose own line gives the time) */
    const pillText = st && st.at ? db(() => SG.say && SG.say.text && SG.say.text("photo", st, { card: true }), "") || (ui.stillCaption ? ui.stillCaption(st, null, { time: false }) : "") : "";
    const pill = pillText ? Object.assign({}, st, { at: null, caption: pillText }) : st;
    /* OWN-O1: a vote board is never cut through a column or its title. It keeps its foot line (no lower-third crop), its
       top on the phone's band and its whole face on a desktop (onboarding.css), with no pill over its names, as on the bill page */
    const board = !!(st && (st.shows === "board" || /^board/.test(st.kind || "")));
    const photo = st ? ui.still(pill, board
      ? { crop: "none", pos: "50% 0%", cls: "ob-hero-ph ob-hero-ph--board", alt: st.alt || "" }
      : { crop: "senate", pos: "50% 30%", cls: "ob-hero-ph", cap: true, capSrc: st.src, alt: st.alt || "" }) : "";
    const c = st && s.count && s.count.totals ? s.count : null;
    let seats = "";
    if (c && ui.rollCall) {
      /* before the vote the seats with the expected vote as ghost lamps; once the vote is on record, the vote itself */
      const r = c.result, held = !!(r && r.vote && ui.landingHeld && ui.landingHeld(r.vote.id));
      const rv = r && r.vote && !held ? (SG.db.vote && SG.db.vote(r.vote.id)) || r.vote : null;
      const fake = { id: `seats:${c.ref || c.bill_ref}`, at: "", src: [],
        members: (c.members || []).map((m) => ({ legislator_id: m.legislator_id, slug: m.slug, name: m.name, last_name: m.last_name })) };
      seats = `<div class="ob-hero-arc">${rv && rv.members && rv.members.length
        ? ui.rollCall(rv, { count: c, field: true, cls: "ob-hero-seats" })
        : ui.rollCall(fake, { count: c, field: true, state: "before", cls: "ob-hero-seats" })}</div>`;
    }
    return `<div class="ob-pick${st ? " ob-pick--hero" : ""}"${on ? " data-on" : ""} data-ob-row="${esc(s.ref)}"${st ? " data-ob-hero" : ""}${st && s.landed ? " data-ob-landed" : ""}${srcAttr(all)}>` + photo +
      `<button class="ob-pick-b" type="button" data-ob-pick="${esc(s.ref)}" aria-pressed="${on ? "true" : "false"}">${obj}` +
      `<span class="ob-pick-t">${st ? `<span class="ob-pick-d"${tag(s.lineSrc)}>${s.live ? ui.dot() : ""}<span>${esc(s.line)}</span></span>` : ""}` +
      `<span class="ob-pick-n"${tag(s.titleSrc)}>${title}</span>` +
      (st ? "" : `<span class="ob-pick-d${s.ver ? " ob-pick-d--two" : ""}">${s.live ? ui.dot() : ""}${s.ver ? `<span${tag(s.ver.src)}>${esc(s.ver.text)}</span>` : ""}${Array.isArray(s.lineParts) && s.lineParts.length > 1 && ui.metaRow ? ui.metaRow(s.lineParts.map((t) => ({ text: t, src: s.lineSrc })), { cls: "ob-pick-meta" }) : `<span${tag(s.lineSrc)}>${esc(s.line)}</span>`}</span>`) + `</span>` +
      `<span class="ob-tick" aria-hidden="true">${ui.icon("check")}</span></button>${seats}</div>`;
  };
  /* a follow's own object, small: the live room, a bill's number, a committee's room, a person's portrait */
  const thumbOf = (s) => {
    const bill = s.group === "Bills" ? String(s.label || "").match(/^([A-Z]{1,3})\s?(\d+)$/) : null;
    /* rule 43: a bill is its lamp tile (kit-ui's SG.ui.billTile), sized to the ledger's slot, live or not, so HB1001 and
       SB1 read as the same kind of thing in "Your setup" */
    if (bill && ui.billTile) return `<span class="ob-obj ob-obj--tile">${ui.billTile(bill[1] + bill[2])}</span>`;
    if (s.still && s.still.file) return `<span class="ob-obj ob-obj--room"><img src="${esc(s.still.file)}" alt="" decoding="async"${srcAttr(s.still.src)}></span>`;
    /* a person fills the same slot as a bill tile or a room (r6: the portrait sat 24 px wide in a 48 px slot) */
    if (s.person) return ui.portrait(s.person, { size: "s", square: true, cls: "ob-led-face" });
    if (s.list) return `<span class="ob-obj" aria-hidden="true">${ui.icon("list")}</span>`;
    if (bill) return `<span class="ob-obj ob-obj--bill" aria-hidden="true"><span>${esc(bill[1])}</span><b>${esc(bill[2])}</b></span>`;
    if (s.room && s.room.file) return `<span class="ob-obj ob-obj--room"><img src="${esc(s.room.file)}" alt="" decoding="async"${srcAttr(s.room.src)}></span>`;
    return `<span class="ob-obj" aria-hidden="true">${ui.icon("rooms")}</span>`;
  };

  /* the covered town and what Local brings from it: each body's next meeting, soonest first */
  ui.onboardingPlace = (place, o = {}) => {
    if (!place) return "";
    const bodies = db(() => SG.db.local.bodies(), []) || [];
    const at = (b) => (b.next ? b.next.starts_at || (b.next.date ? `${b.next.date}T23:59:00-05:00` : null) : null);
    /* Local's own order (SG.lane.local.upcoming): two meetings at one time keep the order Local shows them in */
    const rank = new Map();
    (db(() => SG.lane.local.upcoming({}), []) || []).forEach((m, i) => { if (m && !rank.has(m.body_id)) rank.set(m.body_id, i); });
    const rk = (b) => (rank.has(b.id) ? rank.get(b.id) : Infinity);
    const rows = bodies.filter((b) => b.next && b.next.date)
      .sort((a, b) => (rk(a) - rk(b)) || SG.time.ms(at(a)) - SG.time.ms(at(b)) || a.name.localeCompare(b.name));
    const max = o.max || rows.length;
    const li = (b) => {
      const n = b.next, day = SG.time.date(n.starts_at || `${n.date}T12:00:00-05:00`);
      const time = n.starts_at ? SG.time.clock(n.starts_at) : n.time_text || "";
      /* an agenda with no posting date carries the record's note behind its source mark (FC40), as Local does (L.postSrc) */
      const pSrc = SG.lane && SG.lane.local && SG.lane.local.postSrc ? SG.lane.local.postSrc(n) : [n.src, n.posting_unknown && n.posting_src];
      return `<li class="ob-place-i"${srcAttr(pSrc, b.src)}><span class="ob-place-w"><span>${esc(day)}</span><span class="ob-place-c">${esc(time)}</span></span>` +
        `<span class="ob-place-b">${esc(keepTail(b.name))}</span></li>`;
    };
    return `<div class="ob-place"${srcAttr(place.src)}>` +
      /* OWN-O45: the label names the section; no walnut square that reads as a stray glyph */
      `<div class="ob-place-h">${ui.kind("Local")}` +
      `<span class="ob-place-n"${tag(place.src)}>${esc(place.name)}, ${esc(place.county)}</span>` +
      `<span class="ob-place-m"${tag(place.src)}>${bodies.length} local bodies · ${esc(place.zip)}</span></div>` +
      (rows.length ? `<p class="ob-place-s" data-ui>Next meetings</p><ul class="ob-place-l">${rows.slice(0, max).map(li).join("")}</ul>` : "") +
      `</div>`;
  };

  /* the desktop "Your setup": only what is picked, drawn as the app's own objects (the seat card, the follows as thumbnails,
     the town); nothing picked shows nothing but the heading's hint */
  ui.onboardingLedger = (o = {}) => {
    const seat = o.seat ? lane.seatOf(o.seat) : null;
    const head = `<p class="ob-led-h" data-ui>${o.preview ? "Preview" : "Your setup"}</p>`;
    if (!seat) return `<aside class="ob-ledger" aria-label="Your setup">${head}<p class="ob-led-f" data-ui>Pick a seat to start.</p></aside>`;
    const st = stillFor(seat);
    const card = `<div class="ob-led-seat">${st ? ui.still(st, { crop: st.crop, pos: seat.pos || "50% 0%", cls: "ob-led-ph" }) : ""}` +
      `<span class="ob-led-st"><span class="ob-led-sl" data-ui>${esc(seat.label)}</span><span class="ob-led-sd" data-ui>${esc(seat.line)}</span></span></div>`;
    let follow = "";
    if (Array.isArray(o.picks)) {
      const on = new Set(o.picks);
      const picked = lane.suggestions(seat).filter((s) => on.has(s.ref));
      follow = picked.length
        ? `<p class="ob-led-s" data-ui>Following</p><ul class="ob-led-fl">` +
          picked.map((s) => `<li class="ob-led-i">${thumbOf(s)}<span class="ob-led-nm"${tag(s.titleSrc)}>` +
            (s.group === "Bills" && s.ver ? `${esc(s.name)} <span class="ob-led-sub"${tag(s.ver.src)}>${esc(s.ver.text)}</span>`
              : s.group === "Bills" && typeof s.title === "string" && s.title !== s.name ? `${esc(s.name)} <span class="ob-led-sub">${esc(s.title)}</span>` : esc(s.name)) + `</span></li>`).join("") + `</ul>`
        : "";
    }
    const place = o.place ? `<p class="ob-led-s" data-ui>Local</p><p class="ob-led-pl"${tag(o.place.src)}>${esc(o.place.name)}, ${esc(o.place.county)}</p>` : "";
    return `<aside class="ob-ledger" aria-label="Your setup"${o.preview ? ' data-preview=""' : ""}>${head}${card}${follow}${place}</aside>`;
  };

  /* one settings row: a label, an optional value, and where it goes */
  ui.settingsRow = (o = {}) => {
    /* o.sub: one line under the label that belongs to this row alone (the seat's line sits under the seat, not under the card) */
    const lab = o.sub
      ? `<span class="ob-row-lt"><span class="ob-row-l" data-ui>${esc(o.label || "")}</span><span class="ob-row-sub" data-ui>${esc(o.sub)}</span></span>`
      : `<span class="ob-row-l" data-ui>${esc(o.label || "")}</span>`;
    const inner = `${o.icon ? `<span class="ob-row-ic" aria-hidden="true">${ui.icon(o.icon)}</span>` : ""}${lab}` +
      (o.value ? `<span class="ob-row-v"${tag(o.valueSrc)}>${esc(o.value)}</span>` : "") +
      (o.flag ? ui.flag(o.flag) : "") + `<span class="ob-row-go" aria-hidden="true">${ui.icon("chev-r")}</span>`;
    return o.href
      ? `<a class="ob-row" href="${esc(o.href)}">${inner}</a>`
      : `<button class="ob-row" type="button" data-ob="${esc(o.ob || "")}"${o.attrs ? " " + o.attrs : ""}>${inner}</button>`;
  };

  /* ---------- the master sheet ---------- */
  const box = (inner, w = "390px") => `<div style="display:grid;gap:var(--s-3);width:min(100%,${w})">${inner}</div>`;
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    [
      { id: "onboarding-seat", group: "Blocks", name: "Seat card", helper: "SG.ui.onboardingSeat",
        variants: ["picked", "not picked", "real room still, caption cropped"],
        demo: () => box(ui.onboardingSeat(lane.seatOf("reporter"), { on: true }) + ui.onboardingSeat(lane.seatOf("lobbyist"))) },
      { id: "onboarding-steps", group: "Blocks", name: "Setup steps", helper: "SG.ui.onboardingSteps",
        variants: ["step 1 of 3", "step 3 of 3"],
        demo: () => box(ui.onboardingSteps(1, 3) + ui.onboardingSteps(3, 3), "320px") },
      { id: "onboarding-pick", group: "Blocks", name: "Suggested follow", helper: "SG.ui.onboardingPick",
        variants: ["live bill on its room's still (hero), caption with the still's own time", "bill with its number", "committee with its room", "person with portrait", "unchecked"],
        demo: () => { const s = lane.suggestions(); return box(s.filter((x) => x.still).slice(0, 1).map((x) => ui.onboardingPick(x, { on: true, hero: true })).join("") + s.slice(0, 1).map((x) => ui.onboardingPick(x, { on: true })).join("") + s.filter((x) => x.group === "Committees").slice(0, 1).map((x) => ui.onboardingPick(x)).join("") + s.filter((x) => x.person).slice(0, 1).map((x) => ui.onboardingPick(x, { on: true })).join("")); } },
      { id: "onboarding-place", group: "Blocks", name: "Local town", helper: "SG.ui.onboardingPlace",
        variants: ["covered town with next meetings"],
        demo: () => box(ui.onboardingPlace(lane.town(), { max: 3 })) },
      { id: "onboarding-ledger", group: "Blocks", name: "Your setup", helper: "SG.ui.onboardingLedger",
        variants: ["nothing picked yet", "a seat and its follows", "a seat, its follows and its town"],
        demo: () => {
          const picks = lane.suggestions().slice(0, 3).map((s) => s.ref);
          return `<div style="display:flex;flex-wrap:wrap;gap:var(--s-4);align-items:start">${box(ui.onboardingLedger({}), "320px")}` +
            `${box(ui.onboardingLedger({ seat: "lobbyist", picks }), "320px")}${box(ui.onboardingLedger({ seat: "reporter", picks, place: lane.town() }), "320px")}</div>`;
        } },
      { id: "settings-row", group: "Blocks", name: "Settings row", helper: "SG.ui.settingsRow",
        variants: ["with value", "link", "Demo flag"],
        demo: () => { const s = lane.current(); return box(ui.settingsRow({ icon: "person", label: "Seat", value: s.label }) + ui.settingsRow({ icon: "sources", label: "Where this comes from" }) + ui.settingsRow({ icon: "again", label: "Run setup again", href: "#/onboarding" })); } },
    ].forEach((e) => kit.add(e));
  }
})();
