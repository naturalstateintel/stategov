/* StateGov data layer: SG.db.
   Classic script. Load order: data/bundle.js, data/transcripts.js, core/sg.js, core/data.js.
   Every accessor reads window.__DATA__ / __PROV__ / __TRANSCRIPTS__ and evaluates the clock
   (SG.clock.now()) at call time, so a clock change needs no reload. Every record keeps its src ids.
   Times are ISO strings with a -05:00 offset (CDT). See docs/DATA-API.md. */
(function () {
  "use strict";
  const SG = (window.SG = window.SG || {});
  const D = window.__DATA__ || {};
  const P = window.__PROV__ || {};
  const TX = window.__TRANSCRIPTS__ || {};
  const S = D.state || {};
  const PP = D.people || {};
  const MM = D.moments || {};
  const L = D.local || {};
  const T = D.team || {};
  const A = D.ask || null;
  const SESSION = (S.session && S.session.code) || "2026S1";
  const CDT = 5 * 3600e3;

  /* ---------- helpers ---------- */
  const ms = (x) => (x == null || x === "" ? NaN : typeof x === "number" ? x : Date.parse(x));
  const now = () => (SG.clock && SG.clock.now ? SG.clock.now() : ms((S.clock || {}).now));
  const past = (x) => { const t = ms(x); return Number.isFinite(t) && t <= now(); };
  /* ISO with Chicago's own offset at that instant (-05:00 in May, -06:00 after Nov 1) */
  const iso = (t) => (SG.time && SG.time.iso ? SG.time.iso(ms(t)) : new Date(ms(t) - CDT).toISOString().replace(/\.\d{3}Z$/, "-05:00"));
  const dayAt = (d, hms) => (SG.time && SG.time.at ? SG.time.at(d, hms) : `${d}T${hms}-05:00`);
  const uniq = (a) => [...new Set(a)];
  const ids = (...xs) => uniq(xs.flat(Infinity).flatMap((x) => (x == null || x === false ? [] : String(x).split(/\s+/))).filter(Boolean));
  const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
  const slugify = (s) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const num = (x) => { const n = parseInt(x, 10); return Number.isFinite(n) ? n : 9999; };
  const byDistrict = (a, b) => num(a.district) - num(b.district) || String(a.name || "").localeCompare(String(b.name || ""));
  const byAt = (a, b) => (ms(a.at) || 0) - (ms(b.at) || 0);
  const clock = (t) => (SG.time ? SG.time.clock(ms(t)) : new Date(ms(t) - CDT).toISOString().slice(11, 16));
  const weekday = (t) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "long" }).format(new Date(ms(t)));
  const ymd = (t) => iso(t).slice(0, 10);
  const span = (a, b) => { const x = clock(a), y = clock(b); const sx = x.slice(-2), sy = y.slice(-2); return sx === sy ? `${x.slice(0, -3)} to ${y}` : `${x} to ${y}`; };
  const words = (s) => String(s || "").trim().split(/\s+/).filter(Boolean);
  /* Record snapshots carry future flags as of 9:12 AM; recompute them against the live clock. */
  const fixFuture = (x, depth = 0) => {
    if (x == null || typeof x !== "object" || depth > 8) return x;
    if (Array.isArray(x)) { x.forEach((y) => fixFuture(y, depth + 1)); return x; }
    if ("future" in x) {
      const t = x.available_from || x.at || x.starts_at || (x.filed_date ? dayAt(x.filed_date, "00:00:00") : null) || (x.date && /^\d{4}-\d\d-\d\d$/.test(x.date) ? dayAt(x.date, "23:59:00") : null);
      if (t) x.future = !past(t);
    }
    for (const k of Object.keys(x)) if (x[k] && typeof x[k] === "object") fixFuture(x[k], depth + 1);
    return x;
  };
  const HTTPS_URL = (u) => (typeof u === "string" && /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : null);
  const PUBLIC_URL = (u) => typeof u === "string" && /^https:\/\//.test(u) && !/substrate|\/api\/|mcp\.stategov|localhost|127\.0\.0\.1/i.test(u);
  const CH = { S: "Senate", H: "House", J: "Joint" };

  /* ---------- corrections from provenance ("applies") ---------- */
  const SPONSOR_FIX = {};   // bill id -> applies
  const MOMENT_BILLS = {};  // moment id -> [{bill, src}]
  for (const [pid, e] of Object.entries(P)) {
    const ap = e && e.applies;
    if (!ap) continue;
    if (ap.type === "lead_sponsor") SPONSOR_FIX[ap.bill] = { ...ap, src: ids(ap.src || pid) };
    if (ap.type === "moment_bill") (MOMENT_BILLS[ap.moment] = MOMENT_BILLS[ap.moment] || []).push({ bill: ap.bill, src: pid });
  }

  /* ---------- committees ---------- */
  const COMMITTEE_META = {
    "aa3de96e-66f1-49da-a33c-6ee902f9b4fa": { slug: "senate-revenue-tax", short: "Senate Revenue & Tax", key: "rev-tax-senate" },
    "1ea0ce9a-7925-4945-9f08-2d664d91a75b": { slug: "house-revenue-taxation", short: "House Revenue & Taxation", key: "rev-tax-house" },
    "48089f93-3081-4496-b890-2c613e5c91a5": { slug: "joint-budget", short: "Joint Budget", key: "jbc" },
    "13dc4e7e-d16f-4fc4-a46b-fa1b184a2903": { slug: "senate-state-agencies", short: "Senate State Agencies", key: "state-agencies-senate" },
    "c73be374-b7c7-48c4-8634-fba047717c15": { slug: "house-state-agencies", short: "House State Agencies", key: "state-agencies-house" },
  };
  /* rule 26 (round 3), rule 62 (round 5): feeds and logs name a committee by its short name, the phrasebook's ("Senate Revenue & Tax",
     the record's own name, never "Taxation"; "House Revenue & Taxation";
     "Joint Budget", "State Agencies, joint meeting"); the build's event titles spell the long or clipped forms. The record's
     own title stays in title_record. */
  const EV_NAMES = [
    [/Senate Revenue (?:and|&) Tax(?:ation)?(?: Committee)?\b/g, "Senate Revenue & Tax"],
    [/House Revenue and Taxation(?: Committee)?\b/g, "House Revenue & Taxation"],
    [/Joint Budget Committee\b/g, "Joint Budget"],
    [/Senate and House State Agencies Committees, joint meeting\b/g, "State Agencies, joint meeting"],
  ];
  const EV_VERBS = [
    [/^(Senate|House) floor session starts$/, "$1 convenes"], [/^(Senate|House) floor session ends$/, "$1 adjourns"],
    [/^(Senate|House) floor session\b/, "$1 floor"],
    /* rule 57 (round 5): a referral in plain words, the bill first: "HB1001 sent to House Revenue & Taxation" */
    [/^(?:Senate|House) reads (\S+) twice and refers it to (.+)$/, "$1 sent to $2"],
  ];
  /* a record name title-cased by the feed keeps a lower-case word after a hyphen ("Council-joint Budget"): fix the casing */
  const caseFix = (t) => (typeof t === "string" ? t.replace(/-(joint|senate|house|legislative)\b/g, (m, w) => `-${w[0].toUpperCase()}${w.slice(1)}`) : t);
  EV_NAMES.unshift([/Arkansas Legislative Council-Joint Budget Committee (?=\S)/g, "Joint Budget, "]);
  const evName = (t) => EV_VERBS.concat(EV_NAMES).reduce((x, [rx, to]) => x.replace(rx, to), caseFix(t));
  for (const e of S.events || []) {
    if (!e || typeof e.title !== "string") continue;
    const t = evName(e.title);
    if (t !== e.title) { e.title_record = e.title; e.title = t; }
  }
  for (const b of Object.values(S.bills || {})) for (const e of (b && b.actions) || []) {
    if (!e || typeof e.title !== "string") continue;
    const t = evName(e.title);
    if (t !== e.title) { e.title_record = e.title; e.title = t; }
  }
  for (const m of [].concat((D.moments || {}).moments || [], (D.moments || {}).stills || [])) {
    if (m && typeof m.hearing_title === "string") { const t = evName(m.hearing_title); if (t !== m.hearing_title) { m.hearing_title_record = m.hearing_title; m.hearing_title = t; } }
  }
  /* a member's committees and the committee list: the phrasebook's short name in display (display_record keeps the build's) */
  {
    const PD = D.people || {}, L0 = Array.isArray(PD.legislators) ? PD.legislators : Object.values(PD.legislators || {});
    const fix = (c) => { const m = c && COMMITTEE_META[c.committee_id || c.id]; if (m && c.display && c.display !== m.short) { c.display_record = c.display; c.display = m.short; } };
    for (const l of L0) for (const c of (l && l.committees) || []) fix(c);
    for (const c of Array.isArray(PD.committees) ? PD.committees : Object.values(PD.committees || {})) fix(c);
  }
  /* the same for a meeting's plain title (the printed title stays in title_printed, the build's in title_record) */
  for (const h of S.hearings || []) {
    if (!h || typeof h.title_plain !== "string") continue;
    const t = evName(h.title_plain);
    if (t !== h.title_plain) { h.title_record = h.title_plain; h.title_plain = t; }
  }
  const COMMITTEES = (S.committees || []);
  /* the feed's title casing ("Council-joint Budget") fixed once, the record's string kept beside it */
  for (const c of COMMITTEES) { const f = caseFix(c.name_plain); if (c && f !== c.name_plain) { c.name_plain_record = c.name_plain; c.name_plain = f; } }
  const committeeRec = (x) => {
    if (!x) return null;
    const s = String(x).replace(/^(committee|roster):/, "");
    return COMMITTEES.find((c) => {
      const m = COMMITTEE_META[c.committee_id] || {};
      return c.committee_id === s || c.id === x || m.slug === s || m.key === s || slugify(c.name_plain) === s || c.committee_id.startsWith(s.length >= 8 ? s : "~");
    }) || null;
  };
  /* the short name a person would say, from the record's printed name: "Legislative Council, Review", "Senate Children and Youth" */
  const committeeShort = (t) => evName(t || "").replace(/\s+/g, " ").trim()
    .replace(/^(.+?) \(\1\)$/, "$1").replace(/ \(ALC\)$/, "")
    .replace(/^Arkansas Legislative Council-(?=\S)/, "Legislative Council, ")
    .replace(/^(Legislative Joint Auditing)-(?=\S)/, "$1, ")
    .replace(/, ([a-z])/, (m, a) => `, ${a.toUpperCase()}`)
    .replace(/, Peer$/, ", PEER")
    .replace(/^(.*?)(?: Committee)?, (Senate|House)$/, "$2 $1");
  const cMeta = (c) => COMMITTEE_META[c.committee_id] || { slug: slugify(c.name_plain), short: committeeShort(c.name_plain), key: null };
  const committeeLite = (c) => {
    c = typeof c === "string" ? committeeRec(c) : c;
    if (!c) return null;
    const m = cMeta(c);
    return { id: c.id, committee_id: c.committee_id, name: caseFix(c.name_plain), name_record: c.name, short: m.short, slug: m.slug, chamber: c.chamber, chamber_name: CH[c.chamber] || c.chamber, route: `#/committee/${m.slug}`, src: ids(c.src) };
  };

  /* ---------- people ---------- */
  const LEG = PP.legislators || [];
  const LEG_BY_ID = {};
  for (const l of LEG) LEG_BY_ID[l.id] = l;
  const BARE = {};
  for (const l of LEG) { const b = l.slug.replace(/^(rep|sen)-/, ""); BARE[b] = BARE[b] ? "dup" : l.id; }
  const legRec = (x) => {
    if (!x) return null;
    if (typeof x === "object") x = x.legislator_id || x.id || x.slug;
    const s = String(x).replace(/^(leg|portrait|snap):/, "");
    const idx = PP.index || {};
    if (LEG_BY_ID[s]) return LEG_BY_ID[s];
    if (idx.by_slug && idx.by_slug[s]) return LEG_BY_ID[idx.by_slug[s]];
    if (BARE[s] && BARE[s] !== "dup") return LEG_BY_ID[BARE[s]];
    if (idx.by_arkleg) {
      if (idx.by_arkleg[s]) return LEG_BY_ID[idx.by_arkleg[s]];
      const hits = ["S", "H"].map((c) => idx.by_arkleg[`${c}:${s}`]).filter(Boolean);
      if (hits.length === 1) return LEG_BY_ID[hits[0]];
    }
    return null;
  };
  /* rule 52: a name never breaks inside ("Rep. Les Eaves" keeps title, first and last name on one line). The one name
     helper: every display name SG.db hands out joins its words with no-break spaces (search keys stay plain) */
  const nbName = (x) => (x == null ? x : String(x).replace(/ +/g, "\u00a0"));
  const portraitOf = (l, size) => {
    const p = (l && l.portrait) || null;
    if (!p) return null;
    const thumb = size === "thumb";
    return { file: thumb ? p.thumb : p.file, w: thumb ? p.thumb_w : p.w, h: thumb ? p.thumb_h : p.h, thumb: p.thumb, full: p.file, alt: p.alt, src: ids(p.src) };
  };
  const personLite = (x) => {
    const l = legRec(x);
    if (!l) return null;
    const sen = Number.isInteger(l.seniority) && l.seniority > 0 ? l.seniority : null;
    return {
      id: "leg:" + l.id, legislator_id: l.id, arkleg_member_id: l.arkleg_member_id, slug: l.slug,
      name: l.full_name, display_name: nbName(l.display_name), first_name: l.first_name, last_name: l.last_name, title: l.title,
      chamber: l.chamber, chamber_name: l.chamber_name, district: l.district, district_label: l.district_label,
      role_title: l.role_title || null, roster_status: l.roster_status || null,
      seniority: sen,
      route: `#/legislator/${l.slug}`, portrait: portraitOf(l, "full"), src: ["leg:" + l.id],
      /* W106H: the member's party letter when the record carries one (R, D, I); the ink letter (people.js) reads it */
      ...(/^[RDI]$/.test(String(l.party || "").trim().toUpperCase()) ? { party: String(l.party).trim().toUpperCase() } : {}),
    };
  };

  /* ---------- hearings ---------- */
  const HEARINGS = S.hearings || [];
  /* ArkLeg stores a meeting with no posted time ("All Day", a note) at 12:37 PM Central, and some rows at midnight.
     Those are placeholders, not times: the meeting shows no time (the same rule as the build and the platform's
     calendar feed). */
  const PLACEHOLDER_CLOCK = /T(?:12:37|00:00):00-0[56]:00$/;
  for (const h of HEARINGS) {
    const sc = h && h.scheduled;
    if (sc && typeof sc.at === "string" && PLACEHOLDER_CLOCK.test(sc.at)) { sc.at = null; sc.text = null; }
  }
  const hearingRec = (x) => {
    if (!x) return null;
    if (typeof x === "object") x = x.hearing_id || x.id;
    const s = String(x).replace(/^(hearing|ev:hearing_start|ev:hearing_end):/, "");
    return HEARINGS.find((h) => h.hearing_id === s || (s.length >= 8 && h.hearing_id.startsWith(s))) || null;
  };
  const placeName = (loc) => (/^(Senate|House) Chamber$/.test(loc || "") ? loc : null);

  /* ---------- on air (Present) ----------
     The bundle knows a meeting is live only once its recording lands, and the platform's schedule drops a meeting once
     its start passes, so a meeting in session read "Nothing on air" (Nov 16, 2026: House Early Childhood at 1:53 PM).
     SG.onair polls the platform's live feed and hands it here: a meeting on the feed is live, the feed's agenda times
     give the call to order, and a meeting the bundle no longer carries comes back as a record of its own until it
     leaves the feed. SLIQ stamps agenda times in Central wall time with no offset. */
  const ONAIR = {};
  const onAirOf = (h) => (h && ONAIR[h.hearing_id]) || null;
  const sliqAt = (t) => {
    const m = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)/.exec(String(t || ""));
    return m ? dayAt(m[1], m[2]) : null;
  };
  /* "Presentation of Early Childhood Policy\r\n - Dr. Cynthia Osborne, ..." reads as a label and who presents it */
  const agendaLabel = (x) => {
    const [head, ...rest] = String(x || "").replace(/\s*\[Exhibit[^\]]*\]/gi, "").split(/\r?\n/).map((s) => s.trim().replace(/^-\s*/, "")).filter(Boolean);
    return { label: head || "", who: rest.join(", ") || null };
  };
  const setOnAir = (feed, meta = {}) => {
    const live = [...(feed.live || []), ...(feed.pending || [])].filter((f) => f && f.scheduled_meeting_id);
    const unavailable = new Set(feed.unavailable_ids || []);
    const ended = new Set(feed.ended_ids || []);
    const pulled = meta.pulled_at || iso(Date.now());
    const seen = new Set();
    for (const f of live) {
      const hid = String(f.scheduled_meeting_id), sid = `live:${hid}`;
      const status = !f.status || f.status === "live" ? "live" : f.status === "likely_ended" ? "likely_ended" : "uncertain";
      let h = hearingRec(hid);
      // A dated recording for this exact SLIQ session supersedes stale platform metadata.
      if (h && h.sliq_content_id && String(h.sliq_content_id) === String(f.sliq_content_id)
          && h.end?.at && past(h.end.at) && (h.video_url || h.transcript_provisional)) continue;
      seen.add(hid);
      const title = f.title || f.description || "Meeting";
      if (!h) {
        const at = ms(f.meeting_date), d = Number.isFinite(at) ? ymd(at) : ymd(now()), hsrc = `hearing:${hid}`;
        if (!P[hsrc]) P[hsrc] = { kind: "record", title: `${title}, ${d}: the platform's meeting record`, tool: "platform live feed", url: meta.url, pulled_at: pulled };
        h = { id: hsrc, hearing_id: hid, title_printed: f.description || title, title_plain: title, chamber: f.chamber || (f.committee && f.committee.chamber) || "J", date: d,
          scheduled: Number.isFinite(at) ? { text: clock(at), at: iso(at), src: [hsrc] } : { text: null, at: null, src: [] }, location: f.location || null,
          t0: { at: Number.isFinite(at) ? iso(at) : iso(now()), confidence: "low", src: [hsrc] }, duration_ms: null, end: null, video_url: null,
          arkleg_meeting_id: f.arkleg_meeting_id || null, platform_meeting_id: hid, sliq_content_id: f.sliq_content_id || null,
          committee_ids: f.committee && f.committee.id ? [f.committee.id] : [], bills: [], bills_on_agenda: [], has_agenda: false,
          agenda: { id: null, status: "not_posted", items: [], bills: [], bill_count: 0, documents: [], src: [] }, transcript: null, gaps: [], src: [hsrc], onair_only: true };
        HEARINGS.push(h);
      }
      /* the feed's stream links reach a video src and hrefs, so only https survives */
      const hls = HTTPS_URL(f.stream && f.stream.hls_url), pageUrl = HTTPS_URL(f.stream && f.stream.page_url);
      P[sid] = { kind: "record", title: `${title}: legislature stream and agenda activity`, tool: "platform live feed", url: pageUrl || meta.url, pulled_at: pulled };
      const activityId = `activity:${hid}`;
      if (f.activity) {
        P[activityId] = { kind: "record", title: `${title}: ${status === "likely_ended" ? "Closing words and at least five minutes of black, silent samples" : "Hearing activity"}`,
          tool: "platform hearing activity", url: meta.url, pulled_at: feed.as_of || pulled };
      }
      const cur = f.current_item || null, curAt = cur && cur.start_time ? sliqAt(cur.start_time) : null;
      const agenda = (f.agenda || []).map((a, i) => {
        const L = agendaLabel(a.label);
        return { idx: i, label: L.label, who: L.who, bill: a.bill || null, bill_ref: a.bill ? billRef(a.bill) : null, at: a.start_time ? sliqAt(a.start_time) : null, current: false, src: [sid] };
      });
      const reached = agenda.filter((a) => a.at);
      const ci = curAt ? agenda.findIndex((a) => a.at === curAt) : -1;
      const current = ci > -1 ? agenda[ci] : reached[reached.length - 1] || null;
      if (current && status === "live") current.current = true;
      const cto = reached.find((a) => /call to order/i.test(a.label)) || reached[0] || null;
      ONAIR[hid] = {
        hearing_id: hid, title, sliq_content_id: f.sliq_content_id ? String(f.sliq_content_id) : null,
        called: cto ? { at: cto.at, src: [sid] } : null, current, agenda,
        status, last_speech_at: f.activity?.last_speech_at || null, reason: f.activity?.reason,
        stream: hls || pageUrl ? { hls_url: hls, page_url: pageUrl } : null,
        pulled_at: pulled, src: f.activity ? [sid, activityId] : [sid],
      };
    }
    for (const [hid, oa] of Object.entries(ONAIR)) {
      if (seen.has(hid)) continue;
      const h = hearingRec(hid);
      const confirmed = ended.has(hid) || oa.status === "ended";
      if ((confirmed || feed.source_ok === false || unavailable.has(hid)) && h?.date === ymd(now())
          && !(h.end?.at && past(h.end.at))) {
        oa.status = confirmed ? "ended" : "uncertain";
        oa.reason = confirmed ? "provider_ended" : "source_unavailable";
        if (oa.current) oa.current.current = false;
        seen.add(hid);
      } else delete ONAIR[hid];
    }
    for (let i = HEARINGS.length - 1; i >= 0; i--) if (HEARINGS[i].onair_only && !seen.has(HEARINGS[i].hearing_id)) HEARINGS.splice(i, 1);
    return Object.keys(ONAIR);
  };
  const onAirLite = (h) => clone(onAirOf(h));

  /* a meeting with no recorded end is not recorded yet (Present data: t0 is only the posted time), so it stays upcoming
     after its posted start instead of reading as done with no end (Nov 9, 2026: the 1:00 PM meeting threw on h.end.at).
     The platform distinguishes current proceedings from uncertain or likely ended meetings. */
  const hStatus = (h) => {
    if (onAirOf(h)) return onAirOf(h).status;
    const n = now(), a = ms(h.t0 && h.t0.at), b = ms(h.end && h.end.at);
    return n < a || !Number.isFinite(b) ? "upcoming" : n < b ? "live" : "done";
  };
  const hCommittees = (h) => (h.committee_ids || []).map(committeeLite).filter(Boolean);
  const hShort = (h) => {
    const cs = hCommittees(h);
    if (!cs.length) return /floor/i.test(h.title_plain) ? `${CH[h.chamber]} floor` : h.title_plain;
    if (cs.length === 1) return cs[0].short;
    const tails = cs.map((c) => c.short.replace(/^(Senate|House)\s+/, ""));
    return tails.every((t) => t === tails[0]) ? `${tails[0]}, joint meeting` : h.title_plain;
  };
  /* the posted schedule, said the way a person would: "8:00 AM", "15 min after the Senate adjourns" (past: "adjourned") */
  const postedText = (t, { past: pastTense = false } = {}) => {
    if (!t) return null;
    const x = String(t).trim().replace(/\s+/g, " ");
    if (/^\d{1,2}:\d{2} ?[ap]\.?m\.?$/i.test(x)) return x.replace(/ ?([ap])\.?m\.?$/i, (_, a) => ` ${a.toUpperCase()}M`);
    const v = (one, many) => (pastTense ? "adjourned" : one ? "adjourns" : many);
    const cham = (c) => c.charAt(0).toUpperCase() + c.slice(1).toLowerCase();
    let m;
    if ((m = x.match(/^(\d+) minutes? (?:upon|after) adjournment of both chambers$/i))) return `${m[1]} min after both chambers ${v(false, "adjourn")}`;
    if (/^(?:upon|after) adjournment of both chambers$/i.test(x)) return `After both chambers ${v(false, "adjourn")}`;
    if ((m = x.match(/^(\d+) minutes? (?:upon|after) adjournment of (?:the )?(senate|house)$/i))) return `${m[1]} min after the ${cham(m[2])} ${v(true)}`;
    if ((m = x.match(/^(?:upon|after) adjournment of (?:the )?(senate|house)$/i))) return `After the ${cham(m[1])} ${v(true)}`;
    if (/^upon adjournment$/i.test(x)) return pastTense ? "After adjournment" : "Upon adjournment";
    return x.charAt(0).toUpperCase() + x.slice(1).toLowerCase().replace(/\b(senate|house)\b/g, (c) => cham(c));
  };
  /* when the meeting started, for display: exact or absent, never "about".
     basis "called": the call to order on a confident video clock (t0 medium or high), shown plain: "8:57 AM".
     basis "posted": only the posting fixes the start (t0 low, or no call to order heard), shown as the
       posting in the phrasebook's one verb (OWN-O52): "Set for 8:00 AM", "Set 15 min after the House adjourns".
     basis "unknown": nothing posted and no confident call to order: no time at all (W106K-A: the line omits it).
     `at` places the meeting on the clock (sorting); only basis "called" shows it as the start.
     Nothing after the clock. */
  const START_NONE = "";
  /* a posted start in one verb (OWN-O52): a clock reads "Set for 8:00 AM", a relative posting "Set 15 min after both
     chambers adjourn", "Set after the Senate adjourns"; d is a day tag ("Thu") or "" */
  const setFor = (d, t) => {
    const x = String(t || "");
    if (/^\d{1,2}:\d{2}\s?[AP]M$/i.test(x)) return `Set for ${d ? `${d} ` : ""}${x}`;
    return `Set ${d ? `${d}, ` : ""}${x.charAt(0).toLowerCase() + x.slice(1)}`;
  };
  const lowerFirst = (x) => (x ? x.charAt(0).toLowerCase() + x.slice(1) : x);
  const startOf = (h) => {
    /* on air, the feed's call to order is a sure start: SLIQ stamps it as the clerk marks the agenda */
    const oa = onAirOf(h), t0 = h.t0 || {}, c = h.called && h.called.at ? h.called : oa && oa.called;
    const sc = h.scheduled || {};
    const n = now(), low = t0.confidence === "low" && !(oa && c === oa.called);
    const posted = postedText(sc.text);
    const cp = c && ms(c.at) <= n ? c : null;
    if (cp && !low) { const t = clock(cp.at); return { at: cp.at, text: t, label: t, exact: true, basis: "called", posted, src: ids(cp.src) }; }
    const at = sc.at || (cp ? cp.at : null);
    /* a start is exact (the call to order on a sure clock) or the posting; show label, never "about" */
    if (sc.at || posted) {
      const label = setFor("", sc.at ? clock(sc.at) : posted);
      return { at, text: label, label, exact: false, basis: "posted", posted, src: ids(sc.src, cp && cp.src) };
    }
    return { at, text: null, label: START_NONE, exact: false, basis: "unknown", posted: null, src: ids(cp && cp.src) };
  };
  /* when a meeting ended (rule 15: a meeting ends after its last recorded action). The video's end is the end only
     when it comes at or after the meeting's last recorded action. A report stamped after the video stops means the
     video did not run to the end: the end is unknown and the last recorded action is shown, labelled as such
     (Senate Revenue & Tax, Tue: video to 10:17 AM, do-pass report 10:31 AM). ended_at stays the video's end, for
     ordering and live or done only: show `ended` (or when_label, met_label), never ended_at. */
  /* OWN-E43 (round 3): a desk action stamped before the call to order is not the meeting's business. The build ties
     HB1001's 9:25 AM enrolment (and SB1's 9:30 AM receipt on Tuesday) to the House sitting that began at 9:32 AM; such an
     action leaves the meeting (hearing null, before_session names it) and stays in the bill's news. */
  for (const e of S.events || []) {
    if (!e || !e.hearing || e.kind !== "action") continue;
    const h = HEARINGS.find((x) => x.hearing_id === e.hearing), ca = h && h.called && h.called.at;
    if (ca && ms(e.at) < ms(ca)) { e.before_session = e.hearing; e.hearing = null; }
  }
  const LAST_ACT = {};
  for (const e of S.events || []) {
    if (e.hearing && (e.kind === "action" || e.kind === "vote") && (!LAST_ACT[e.hearing] || ms(e.at) > ms(LAST_ACT[e.hearing].at))) LAST_ACT[e.hearing] = e;
  }
  /* what a room did, from the record's event, in the past tense (rule 57: never "Last action"): "Recommended SB1",
     "HB1001 sent to House Revenue & Taxation"; o.bill false: "Recommended for passage" (the row is about that bill) */
  const didOf = (e, o = {}) => {
    if (!e) return null;
    const t = String(e.title || ""), bill = e.bill || ((t.match(/\b((?:HB|SB|HJR|SJR|HR|SR|HCR|SCR)\d+)\b/) || [])[1]) || null;
    let m;
    if ((m = t.match(/\brecommends (\S+) for passage\b/))) return o.bill === false ? "Recommended for passage" : `Recommended ${m[1]}`;
    if ((m = t.match(/^(Senate|House) passes (\S+), (\d+-\d+)$/))) return o.bill === false ? `Passed ${m[1]} ${m[3]}` : `${m[2]} \u00b7 Passed ${m[1]} ${m[3]}`;
    return t || (bill ? `${bill} action` : null);
  };
  const endKnown = (h) => { const la = LAST_ACT[h.hearing_id], end = h.end && h.end.at; return !!end && (!la || ms(la.at) <= ms(end)); };
  const endedOf = (h) => {
    if (!h.end || !h.end.at || !past(h.end.at)) return null;
    /* text is the rule 25 row without the day (the phrasebook's met, short form): "Met 9:00 to 9:23 AM", "Met until 8:37 AM",
       "Met 5:15 PM · Recommended HB1001 6:12 PM", "Recommended SB1 · 1:51 PM" (rule 57: what the room did, never "Last action") */
    const s0 = startOf(h);
    if (endKnown(h)) return { at: h.end.at, known: true, text: s0.exact ? `Met ${span(s0.at, h.end.at)}` : `Met until ${clock(h.end.at)}`, short: `until ${clock(h.end.at)}`, last_action: null, src: ids(h.end.src) };
    const la = LAST_ACT[h.hearing_id], lp = la && past(la.at) ? la : null;
    const did = lp ? didOf(lp) : null;
    return { at: null, known: false, text: lp ? (s0.exact ? `Met ${clock(s0.at)} \u00b7 ${did} ${clock(lp.at)}` : `${did} \u00b7 ${clock(lp.at)}`) : null, short: lp ? `${lowerFirst(did)} \u00b7 ${clock(lp.at)}` : null,
      last_action: lp ? { id: lp.id, at: lp.at, title: lp.title, did, src: ids(lp.src) } : null, src: lp ? ids(lp.src) : [] };
  };
  /* a hearing_end event whose video stops before the meeting's last recorded action is the video's end, not the meeting's */
  const evEnd = (e) => {
    if (e.kind !== "hearing_end") return {};
    const h = hearingRec(e.hearing);
    return h && !endKnown(h) ? { title: `${h.title_plain} video ends`, end_known: false } : { end_known: true };
  };
  /* rule 1, a tight row, worded by rule 25 (the phrasebook's met, short form, no day): "Met 8:57 to 10:27 AM",
     "Met until 8:37 AM" (posting-only start), "Recommended HB1001 · 10:31 AM" (end unknown: what the room did); null while live or upcoming */
  /* rule 25 (round 3): the labels below are the phrasebook's, so a lane that prints when_label or met_label shows one grammar */
  const metSay = (h, short) => { try { return sayOf("met", h.hearing_id, { short }); } catch (err) { return null; } };
  /* a meeting's end said in one sentence with its room first (rule 49): "Joint Budget met until 8:37 AM" */
  const metRoom = (hid) => { try { return sayOf("met", hid, { room: true }); } catch (err) { return null; } };
  const metOf = (h, start) => {
    const e = endedOf(h);
    if (!e) return null;
    const p = metSay(h, true);
    if (p) return { text: p.text, src: p.src };
    if (!e.known) return e.short ? { text: e.short, src: e.src } : null;
    return start.exact ? { text: `met ${span(start.at, e.at)}`, src: ids(start.src, e.src) } : { text: `met ${e.short}`, src: e.src };
  };
  /* the whole span of a meeting as one line, worded by rule 25 (the phrasebook's met; another day leads with the day):
     "Met Tue 9:00 to 9:23 AM", "Met until 8:37 AM", "Recommended SB1 · Tue 1:51 PM", "Since 8:57 AM", "Set for 9:30 AM",
     no time. The old composition below is the fallback only. */
  const whenOf = (h, st, start) => {
    const p = metSay(h, false);
    if (p) return { text: p.text, src: p.src };
    const end = h.end && h.end.at;
    if (st === "done" && end) {
      const e = endedOf(h);
      if (e && !e.known) return { text: [start.exact ? `Started ${start.label}` : start.label, e.short].filter(Boolean).join(", "), src: ids(start.src, e.src) };
      return start.exact ? { text: span(start.at, end), src: ids(start.src, h.end.src) } : { text: start.label ? `${start.label}, ended ${clock(end)}` : `Ended ${clock(end)}`, src: ids(start.src, h.end.src) };
    }
    if (st === "live") return start.exact ? { text: `Since ${start.label}`, src: start.src } : { text: start.label, src: start.src };
    const sc = h.scheduled || {}, posted = postedText(sc.text);
    return posted ? { text: sc.at ? clock(sc.at) : posted, src: ids(sc.src) } : { text: START_NONE, src: [] };
  };
  /* OWN-O52: a meeting's name for a card title. The record's own where it says more than its committee ("State
     Agencies, joint meeting", "Senate floor"); else the bill it took up ("Income tax cut, SB1"); else the room where the
     record spells one out ("Senate Chamber"); null when there is none. name_basis says which (record | bill | room),
     and name_src cites it. A committee page titles its own meeting cards with this, never with a time. */
  const meetName = (h) => {
    const cs = hCommittees(h), t = hShort(h), lc = (x) => String(x || "").toLowerCase();
    if (cs.length !== 1 || !cs.some((c) => lc(c.short) === lc(t) || lc(c.name) === lc(t))) return { name: t || null, name_basis: t ? "record" : null, name_src: t ? ids(h.src) : [] };
    const bills = uniq(((h.agenda && h.agenda.items) || []).map(agendaKey).filter(Boolean));
    if (bills.length) {
      const tp = uniq(bills.map((k) => BILLS[k].title_plain).filter(Boolean));
      const nums = bills.length === 2 ? bills.join(" and ") : bills.join(", ");
      return { name: tp.length === 1 ? `${tp[0]}, ${nums}` : nums, name_basis: "bill", name_src: ids(h.agenda.id, bills.map((k) => BILLS[k].src || `bill:${k}`)).filter((i) => P[i]) };
    }
    const room = placeName(h.location);
    return room ? { name: room, name_basis: "room", name_src: ids(h.src) } : { name: null, name_basis: null, name_src: [] };
  };
  const hearingLite = (h) => {
    h = typeof h === "string" ? hearingRec(h) : h;
    if (!h) return null;
    const st = hStatus(h), start = startOf(h);
    return {
      id: h.id, hearing_id: h.hearing_id, title: h.title_plain, title_printed: h.title_printed, short: hShort(h), ...meetName(h),
      /* a room name only where the record spells it out (OWN-E14): "Senate Chamber"; a code ("OSC", "Room B, MAC") is null */
      chamber: h.chamber, chamber_name: CH[h.chamber], date: h.date, location: placeName(h.location), location_record: h.location || null,
      scheduled: clone(h.scheduled), status: st, posted_text: postedText((h.scheduled || {}).text),
      /* started_at is the call to order (or the posted time when the video clock is uncertain), never the video start;
         while the stream runs before the call to order it stays the stream start */
      started_at: st === "upcoming" ? null : (start.at && ms(start.at) <= now() ? start.at : h.t0.at),
      start_text: st === "upcoming" ? null : start.text,
      start_basis: st === "upcoming" ? null : start.basis, start_src: st === "upcoming" ? [] : start.src,
      /* show these, never compose "about": start_label is exact or the posting; when_label is the whole span */
      start_label: st === "upcoming" ? null : start.label, start_exact: st === "upcoming" ? false : start.exact,
      when_label: whenOf(h, st, start).text, when_src: whenOf(h, st, start).src,
      called_at: st !== "upcoming" && h.called && ms(h.called.at) <= now() ? h.called.at : null,
      ended_at: st === "done" && h.end ? h.end.at : null,
      /* show these for the end: ended {at|null, known, text: "Met until 8:37 AM" | "Recommended HB1001 · 10:31 AM", short, last_action, src};
         met_label the tight row ("Met until 8:37 AM"); better still, SG.say("met", h) */
      ended: st === "done" ? endedOf(h) : null, end_known: st === "done" ? endKnown(h) : null,
      met_label: st === "done" ? (metOf(h, start) || {}).text || null : null, met_src: st === "done" ? (metOf(h, start) || {}).src || [] : [],
      committees: hCommittees(h), route: `#/hearing/${h.hearing_id}`,
      /* on the platform's live feed: {called, current, agenda, stream, sliq_content_id, src}; null otherwise */
      on_air: onAirLite(h),
      src: ids(h.src, st !== "upcoming" && h.t0 && h.t0.src, st !== "upcoming" && start.src),
    };
  };

  /* ---------- moments ---------- */
  const MOMENTS = MM.moments || [];
  const MOMENT_BY_ID = {};
  for (const m of MOMENTS) MOMENT_BY_ID[m.id] = m;
  const momentRec = (x) => {
    if (!x) return null;
    if (typeof x === "object") x = x.id;
    const s = String(x);
    return MOMENT_BY_ID[s] || MOMENT_BY_ID["moment:" + s] || null;
  };
  /* a moment's wall time, rounded to the whole second like the build's segment times (7:59:59.87 reads 8:00 AM) */
  const mAt = (m) => { const h = hearingRec(m.hearing_id); return h ? Math.round((ms(h.t0.at) + m.start_ms) / 1000) * 1000 : NaN; };
  const mEnd = (m) => { const h = hearingRec(m.hearing_id); return h ? Math.round((ms(h.t0.at) + m.end_ms) / 1000) * 1000 : NaN; };
  const mDone = (m) => past(mEnd(m));
  const mBills = (m) => {
    const fixes = MOMENT_BILLS[m.id] || [];
    return { refs: uniq([...(m.bills || []), ...fixes.map((f) => f.bill)]), src: fixes.map((f) => f.src) };
  };
  /* Curated excerpts, each checked at runtime as a verbatim substring of the caption. */
  const EXCERPTS = {
    /* Love on the bill itself (9:12:23), not the farewell line before it. The recording's text then reads "to the average
       Arkansas." where he says "the average Arkansan" twice later in the passage, so the line ends at "about $50", verbatim,
       and the cut is marked (tail). Never a word the transcript does not have. */
    "moment:a7a8e837-949760": { parts: ["I understand that we're trying to provide relief to Arkansans, but this tax bill, really, you all, will only provide about $50"], tail: true },
    "moment:c82dcf93-1170320": { parts: ["Bill lowers the top personal income tax rate down to 3.7 and the corporate rate down to 4.1. That's what it does."] },
    "moment:02a12e02-955860": { parts: ["Members, I know what the votes are for this and I'll be brief.", "we're cutting $180 million from our revenue that we could spend on other items."] },
    "moment:80bcc764-261329": { parts: ["we're just talking about a $300,000 contract, whereas this looks more like a near a $2.1 million contract."], lead: true },
    "moment:02a12e02-1162950": { parts: ["Yeah, there were better odds that the sun would not rise today than this bill fail on this floor this morning."] },
    /* McKee on SB1 past his courtesy opening ("Thank you, governor, colleagues..."): his own case for the cut, one whole
       sentence, verbatim (OWN-O55) */
    "moment:02a12e02-1226620": { parts: ["I believe it's putting it back in the hands of the people that produce it so that they can make those good decisions and help their neighbors."] },
  };
  const curated = (m) => !!(m && EXCERPTS[m.id] && EXCERPTS[m.id].parts.every((p) => String(m.caption || "").includes(p)));
  /* OWN-O55: procedure, not a point anyone made. Each id checked against its own caption: a prayer, a call to order, an
     adjournment, the day's logistics, a motion to suspend the rules, a chair asking for questions or recognizing a witness,
     guests in the gallery. A clip pick skips these (SG.db.clipOrder); Watch and the transcript still play them. */
  const PROCEDURAL = new Set([
    "moment:75f5fe63-369040", "moment:a7a8e837-535120",                              // prayers
    "moment:80bcc764-91870", "moment:a6788fab-87630", "moment:0938d74b-284910",       // called to order, convened
    "moment:80bcc764-2336200", "moment:f1ff7050-1742540",                            // adjourned
    "moment:02a12e02-1497690",                                                       // Hester: "the logistics of today"
    "moment:d9f45f6d-910590",                                                        // suspend House rules for the session
    "moment:80bcc764-182450", "moment:80bcc764-633830",                              // chair asks for questions, recognizes a witness
    "moment:c82dcf93-1057130", "moment:a7a8e837-616630",                             // guests in the gallery
  ]);
  const COURTESY = /^(thank you|thanks|good (morning|afternoon)|members|colleagues|madam (president|chair)|mr\.? (president|speaker|chair)|governor)\b/i;
  /* the speaker as the record names the person: the legislator's display name through the person id, never the raw speech-recognition string */
  const speakerName = (x) => {
    if (!x) return null;
    if (typeof x === "object" && (x.speaker_legislator_id || x.speaker_name)) { const l = legRec(x.speaker_legislator_id); return l ? nbName(l.display_name) : (x.speaker_name || null); }
    const l = legRec(x);
    return l ? nbName(l.display_name) : null;
  };
  const excerptOf = (m) => {
    const cap = m.caption || "";
    const cur = EXCERPTS[m.id];
    if (cur && cur.parts.every((p) => cap.includes(p))) {
      const startsAt0 = cap.indexOf(cur.parts[0]) === 0;
      return (cur.lead && !startsAt0 ? "... " : "") + cur.parts.join(" ... ") + (cur.tail ? " ..." : "");
    }
    const sents = cap.split(/(?<=[.?!])\s+/);
    while (sents.length > 1 && COURTESY.test(sents[0]) && words(sents[0]).length < 8) sents.shift();
    const w = words(sents.join(" "));
    const cut = w.length > 30;
    const lead = sents.length && cap.indexOf(sents[0]) > 0 ? "... " : "";
    return lead + w.slice(0, 30).join(" ") + (cut ? " ..." : "");
  };
  /* the excerpt's own time: its first and last word on the video clock (word timings), rounded to the second */
  const excerptTimes = (m, ex) => {
    const h = hearingRec(m.hearing_id), W = m.words || [], cap = m.caption || "";
    if (!h || !W.length || !ex) return null;
    const parts = ex.replace(/^\.\.\. /, "").replace(/ \.\.\.$/, "").split(" ... ");
    const first = parts[0], last = parts[parts.length - 1], i = cap.indexOf(first), j = cap.lastIndexOf(last);
    if (i < 0 || j < 0) return null;
    const nw = (x) => x.trim().split(/\s+/).filter(Boolean).length;
    const a = nw(cap.slice(0, i)), b = nw(cap.slice(0, j)) + nw(last) - 1;
    if (!W[a] || !W[b]) return null;
    const base = ms(h.t0.at) + m.start_ms, r = (x) => iso(Math.round((base + x) / 1000) * 1000);
    return { at: r(W[a].s), end: r(W[b].e) };
  };
  const quoteLine = (m) => (EXCERPTS[m.id] && EXCERPTS[m.id].parts.length === 1 && (/[.?!]$/.test(EXCERPTS[m.id].parts[0]) || EXCERPTS[m.id].tail) && excerptTimes(m, excerptOf(m)) && /^[A-Z]/.test(excerptOf(m))
    ? { text: excerptOf(m), at: excerptTimes(m, excerptOf(m)).at, end: excerptTimes(m, excerptOf(m)).end, src: ids(m.caption_src, m.timing_src) } : null);
  const quoteAt = (m) => { const q = quoteLine(m); return q ? q.at : iso(mAt(m)); };
  const momentLite = (m) => {
    m = typeof m === "string" ? momentRec(m) : m;
    if (!m) return null;
    const h = hearingRec(m.hearing_id);
    const b = mBills(m);
    const short = m.id.replace(/^moment:/, "");
    return {
      id: m.id, hearing_id: m.hearing_id, hearing_ref: "hearing:" + m.hearing_id, hearing_title: m.hearing_title,
      chamber: h ? h.chamber : null, chamber_name: h ? CH[h.chamber] : null,
      at: iso(mAt(m)), ends_at: iso(mEnd(m)), start_ms: m.start_ms, end_ms: m.end_ms, dur_ms: m.end_ms - m.start_ms,
      cut_offset_ms: m.cut_offset_ms,
      speaker: personLite(m.speaker_legislator_id), speaker_name: speakerName(m), speaker_name_record: m.speaker_name, speaker_status: m.speaker_status,
      speaker_src: ids(m.speaker_src),
      caption: m.caption, caption_src: ids(m.caption_src), excerpt: excerptOf(m),
      /* the quote's own timestamp (rule 4): show this beside the excerpt, not the moment's start */
      excerpt_at: (excerptTimes(m, excerptOf(m)) || {}).at || null, excerpt_end: (excerptTimes(m, excerptOf(m)) || {}).end || null,
      excerpt_src: ids(m.caption_src, m.timing_src),
      /* a curated full sentence on the bill, verbatim, with its own time: the hero quote (today.js reads quote_line) */
      quote_line: quoteLine(m),
      /* rule 34 / 35: the moment's one time is the minute of its key quote (quote_line), else its start. Print it with
         SG.say("moment-time", m), never from at or excerpt_at, so Today, Watch, Ask, Team and Clip agree. */
      quote_at: quoteAt(m),
      topic: m.topic, topic_src: ids(m.topic_src),
      /* OWN-O55: excerpt_curated (a hand-checked verbatim excerpt) and procedural (procedure, not a point), for clip picks */
      excerpt_curated: curated(m), procedural: PROCEDURAL.has(m.id),
      bills: b.refs, bill_src: ids(b.src, (m.bill_basis || []).map((x) => x.seg)),
      video: m.video, video_src: ids(m.video_src), poster: m.poster, poster_src: ids(m.poster_src),
      poster_kind: m.poster_kind || null, slate_end_s: m.slate_end_s == null ? null : m.slate_end_s,
      full_hearing: clone(m.full_hearing),
      route: `#/watch?m=${short}`,
      /* the generated topic keeps its own topic_src; the moment itself cites only records */
      src: ids(m.src, b.src, h ? `derived:t0-${m.hearing_id.slice(0, 8)}` : null).filter((id) => P[id] && !/^gen:/.test(id)),
    };
  };
  const momentList = ({ hearing, speaker, bill, pastOnly = true } = {}) => {
    const hid = hearing ? (hearingRec(hearing) || {}).hearing_id : null;
    const lid = speaker ? (legRec(speaker) || {}).id : null;
    const bref = bill ? billRef(bill) : null;
    return MOMENTS.filter((m) =>
      (!hid || m.hearing_id === hid) && (!lid || m.speaker_legislator_id === lid) &&
      (!bref || mBills(m).refs.includes(bref)) && (!pastOnly || mDone(m)))
      .sort((a, b) => mAt(a) - mAt(b)).map(momentLite);
  };

  /* ---------- bills ---------- */
  const BILLS = S.bills || {};
  /* a bill's key in the core session ("HB1001"), or null. A bare number ("HB1001", "bill:HB1001") means the core
     session. A session-qualified reference ("bill:2027R:HB1001", "2026F:HB1001") names its own session and resolves
     only when that session is the core one: bill numbers restart every session, so HB1001 of 2027 is never HB1001 of
     2026 (scripts/qa/session-identity.mjs) */
  const sameSession = (code) => String(code || "").toUpperCase() === String(SESSION).toUpperCase();
  const billKey = (x) => {
    if (!x) return null;
    if (typeof x === "object") {
      const ses = x.session_code || x.session;
      if (ses && !sameSession(ses)) return null;
      x = x.bill_id || x.id;
      if (!x) return null;
    }
    const s = String(x).replace(/^bill:/, "").replace(/^count:/, "");
    const parts = s.split(":");
    if (parts.length > 1 && !sameSession(parts[0])) return null;
    const id = parts.length > 1 ? parts[1] : s;
    const k = String(id).toUpperCase().replace(/\s+/g, "");
    return BILLS[k] ? k : null;
  };
  const billRef = (x) => { const k = billKey(x); return k ? `bill:${SESSION}:${k}` : null; };
  /* an agenda item's bill in the core session, or null: an item from another session (it.session, it.bill_ref
     "bill:2027R:HB1001") never resolves to the core bill with the same number */
  const agendaKey = (it) => (!it || !it.bill ? null : it.bill_ref ? billKey(it.bill_ref) : it.session && !sameSession(it.session) ? null : billKey(it.bill));
  const evCode = (e) => String(e.id || "").split(":").pop();
  const billEvents = (k, pastOnly = true) => (S.events || []).filter((e) => e.bill === k && (!pastOnly || past(e.at))).sort(byAt);
  const voteRec = (x) => {
    if (!x) return null;
    const s = String(typeof x === "object" ? x.id : x).replace(/^vote:/, "");
    return (S.votes || []).find((v) => v.vote_id === s) || null;
  };
  const normTally = (t) => ({ yes: t.yeas || 0, no: t.nays || 0, present: t.present || 0, not_voting: t.non_voting || 0, excused: t.excused || 0 });
  const POS = { Y: "yes", N: "no", NV: "not_voting", E: "excused", P: "present" };
  const voteLite = (v) => {
    v = typeof v === "string" ? voteRec(v) : v;
    if (!v) return null;
    const t = normTally(v.tally || {});
    return {
      id: v.id, vote_id: v.vote_id, bill: v.bill, bill_ref: billRef(v.bill), chamber: v.chamber, chamber_name: v.chamber_name,
      at: v.at, date: v.date, motion: v.motion, result: v.result, tally: t, tally_record: clone(v.tally), margin: v.margin,
      /* one wording per vote result (rule 35): "Passed Senate 27-6", the same words SG.say("result", v) prints */
      label: `${v.result === "passed" ? "Passed" : "Failed in"} ${v.chamber_name} ${t.yes}-${t.no}`,
      route: `#/bill/${SESSION}:${v.bill}?vote=${v.vote_id}`, src: ids(v.src),
    };
  };
  const twinRef = (k) => { const b = BILLS[k]; return b && b.twin ? billRef(b.twin.bill) : null; };

  const liveBillInfo = (k) => {
    const cal = (S.clock || {}).calibration || {};
    const b = BILLS[k];
    if (!b || !b.live_at_now || !cal.bill_taken_up_at) return null;
    const h = hearingRec(b.live_at_now.hearing_id || cal.hearing_id);
    if (!h || (onAirOf(h) && hStatus(h) !== "live")) return null;
    const vote = (S.votes || []).find((v) => v.bill === k && v.chamber === h.chamber);
    const n = now();
    const from = ms(cal.bill_taken_up_at), to = vote ? ms(vote.at) : ms(h.end.at);
    if (!(n >= from && n < to)) return null;
    return {
      bill: k, bill_ref: billRef(k), hearing_id: h.hearing_id, chamber: h.chamber, chamber_name: CH[h.chamber],
      since: cal.bill_taken_up_at, text: `On the ${CH[h.chamber]} floor now`, route: `#/hearing/${h.hearing_id}`,
      src: ids(b.live_at_now.src, cal.src),
    };
  };

  /* step label for one event of a bill, or null when the step is noise */
  const stepOf = (e) => {
    const code = evCode(e);
    const h = e.hearing ? hearingRec(e.hearing) : null;
    if (e.kind === "vote") {
      const v = (S.votes || []).find((x) => x.bill === e.bill && x.at === e.at);
      const t = v ? normTally(v.tally) : null;
      return { stage: "passed_" + e.chamber, label: t ? `${v.result === "failed" ? "Failed in" : "Passed"} ${CH[e.chamber]} ${t.yes}-${t.no}` : e.title, vote: v ? v.id : null };
    }
    if (e.kind === "act") { const fs = (BILLS[e.bill] || {}).final_status || {}; return { stage: "enacted", label: fs.act_number ? `Act ${fs.act_number}` : e.title }; }
    if (code === "Z1") return { stage: "filed", label: "Filed" };
    if (code === "C1" || code === "C6") {
      const c = h ? hCommittees(h)[0] : null;
      /* the record's verb (rule 26): "Recommended for passage by House Revenue & Taxation" */
      return { stage: "committee_" + e.chamber, label: `Recommended for passage by ${c ? c.short : `the ${CH[e.chamber]} committee`}`, by: c ? c.short : null, committee: c ? c.id : null };
    }
    if (code === "E2" || code === "E3") return { stage: "to_governor", label: "Sent to the Governor" };
    return null;
  };
  const billStatus = (k) => {
    const live = liveBillInfo(k);
    const evs = billEvents(k).filter((e) => e.kind !== "hearing_start" && e.kind !== "hearing_end");
    const steps = evs.map((e) => ({ e, s: stepOf(e) })).filter((x) => x.s);
    const last = steps[steps.length - 1];
    let awaiting = null;
    if (last && /^committee_/.test(last.s.stage)) awaiting = last.e.chamber;
    if (live) return { text: live.text, stage: "on_floor", chamber: live.chamber, awaiting: null, at: live.since, src: live.src };
    if (!last) return { text: "Filed", stage: "filed", awaiting: null, at: null, src: [billRef(k)] };
    const passedBoth = ["S", "H"].every((c) => steps.some((x) => x.s.stage === "passed_" + c));
    const text = last.s.stage === "enacted" || last.s.stage === "to_governor" ? last.s.label
      : passedBoth ? "Passed both chambers"
      : awaiting ? `Awaiting ${CH[awaiting]} floor vote` : last.s.label;
    return { text, stage: passedBoth && /^passed_/.test(last.s.stage) ? "passed_both" : last.s.stage, awaiting, at: last.e.at, src: ids(last.e.src) };
  };

  const trimmed = (value) => typeof value === "string" ? value.trim() || null : null;
  // The catalog and detail feeds can acquire these optional fields independently.
  let catalogRows, catalogByKey;
  const catalogRecord = bill => {
    const rows = window.__BILLS__?.bills;
    if (!rows || !bill) return null;
    if (rows !== catalogRows) {
      catalogRows = rows;
      catalogByKey = new Map(rows.map(row => [row.key, row]));
    }
    const key = bill.key || String(bill.ref || bill.id || "").replace(/^bill:/, "");
    return catalogByKey.get(key);
  };
  const plainCaption = bill => trimmed(bill?.plain_caption) || trimmed(BILLS[billKey(bill)]?.plain_caption)
    || trimmed(catalogRecord(bill)?.plain_caption);
  const fiscalPdf = (value) => {
    const raw = trimmed(value);
    if (!raw || !/^https:\/\/[^/\s]/i.test(raw) || /[\s\\]/.test(raw)) return null;
    try {
      const url = new URL(raw);
      return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
    } catch { return null; }
  };
  const fiscalImpacts = (r) => {
    const ref = r.ref || (r.key ? `bill:${r.key}` : r.id);
    const catalog = catalogRecord(r);
    const own = Array.isArray(r.fiscal_impacts) ? r.fiscal_impacts : [];
    const indexed = catalog !== r && Array.isArray(catalog?.fiscal_impacts) ? catalog.fiscal_impacts : [];
    const shared = Array.isArray(S.fiscal_impacts) ? S.fiscal_impacts.filter(a => {
      if (!a?.bill_id) return false;
      const id = String(a.bill_id).replace(/^bill:/, "");
      const session = a.session_code || a.session || SESSION;
      return `bill:${id.includes(":") ? id : session + ":" + id}` === ref;
    }) : [];
    const seen = new Set();
    const rows = [];
    for (const a of [...own, ...indexed, ...shared]) {
      if (!a || (a.id != null && seen.has(a.id))) continue;
      const posted_at = trimmed(a.posted_at);
      const at = posted_at && (/^\d{4}-\d{2}-\d{2}$/.test(posted_at) ? dayAt(posted_at, "00:00:00") : posted_at);
      if (at && !past(at)) continue;
      const title = trimmed(a.title), agency = trimmed(a.agency), cost_summary = trimmed(a.cost_summary), pdf_url = fiscalPdf(a.pdf_url);
      if (!title && !agency && !posted_at && !cost_summary && !pdf_url) continue;
      seen.add(a.id);
      rows.push({ id: a.id ?? null, title, agency, posted_at, cost_summary, pdf_url, src: ids(a.src, r.src, ref) });
    }
    return rows;
  };

  const billObj = (x) => {
    const k = billKey(x);
    if (!k) return null;
    const r = BILLS[k];
    const out = clone(r);
    delete out.search_listing;  // its primary_sponsor repeats the uncorrected record field
    out.ref = r.id;
    out.label = k;
    out.route = `#/bill/${SESSION}:${k}`;
    out.actions = (r.actions || []).filter((a) => past(a.at));
    out.versions = (r.versions || []).filter((v) => past(v.available_from || dayAt(v.filed_date, "00:00:00")));
    out.final_status = r.final_status && past(r.final_status.at) ? clone(r.final_status) : null;
    out.status_record = clone(r.status_at_now);
    out.live_record = clone(r.live_at_now);
    delete out.status_at_now;
    delete out.live_at_now;
    out.status = billStatus(k);
    out.live = liveBillInfo(k);
    out.sponsors = (r.sponsors || []).map((s) => ({ ...s, slug: (legRec(s.legislator_id) || {}).slug || null, route: legRec(s.legislator_id) ? `#/legislator/${legRec(s.legislator_id).slug}` : null, src: [r.id] }));
    const fix = SPONSOR_FIX[r.id];
    out.primary_sponsor_record = clone(r.primary_sponsor);
    if (fix) {
      out.lead_sponsor = { ...personLite(fix.lead), printed: fix.lead_printed, src: fix.src };
      out.other_primary_sponsors = (fix.other_primary || []).map((id, i) => ({ ...personLite(id), printed: (fix.other_primary_printed || [])[i], src: fix.src }));
    } else if (r.primary_sponsor) {
      out.lead_sponsor = { ...personLite(r.primary_sponsor.legislator_id), src: ids(r.primary_sponsor.src) };
      out.other_primary_sponsors = [];
    }
    out.primary_sponsor = out.lead_sponsor;
    out.votes = (S.votes || []).filter((v) => v.bill === k && past(v.at)).map(voteLite);
    out.fiscal_impacts = fiscalImpacts(r);
    out.plain_caption = plainCaption(r);
    out.committee_actions = committeeActions(k, r);
    out.twin_ref = twinRef(k);
    return fixFuture(out);
  };

  /* ---------- committee actions (F-123, platform B-08) ----------
     The platform reads each committee hearing's transcript for what the committee did with a bill: the motion, how it
     came out, the vote, the members who voted no, and where in the video it happened. Rows ride on the bill record
     (bill.committee_actions) or in state.committee_actions with a bill_id; both shapes read the same:
       {hearing_id, bill_id, committee_name, date, motion_type, outcome, vote_type, yeas, nays, named_nays, start_ms,
        cited_segs, src}
     An action shows once the clock has passed it (the hearing's start plus start_ms, else the end of its day).
     Nothing is filled in: a vote with no count prints no count, and an unknown motion keeps the record's own words. */
  const MOTION = {
    do_pass: "Do pass", do_pass_as_amended: "Do pass as amended", do_pass_amended: "Do pass as amended", do_not_pass: "Do not pass",
    amend: "Amendment adopted", amendment: "Amendment adopted", amendment_adopted: "Amendment adopted", adopt_amendment: "Amendment adopted",
    refer: "Referred", re_refer: "Referred", rerefer: "Referred", defer: "Deferred", deferred: "Deferred", withdraw: "Withdrawn", withdrawn: "Withdrawn",
    table: "Tabled", tabled: "Tabled", expunge: "Vote expunged", reconsider: "Reconsidered",
  };
  const caWords = (x) => { const t = String(x || "").trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ").toLowerCase(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : ""; };
  const slugOf = (x) => String(x || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const caLabel = (a) => {
    const o = slugOf(a.outcome), mo = slugOf(a.motion_type);
    if (/^(failed|fail|not_adopted|rejected)$/.test(o)) return mo && MOTION[mo] && !/^(defer|deferred)$/.test(mo) ? `${MOTION[mo]} failed` : "Failed";
    if (/^(deferred|defer|held|held_in_committee)$/.test(o) || /^(defer|deferred)$/.test(mo)) return "Deferred";
    if (/^(withdrawn|withdraw)$/.test(o)) return "Withdrawn";
    if (mo && MOTION[mo]) return MOTION[mo];
    return caWords(a.motion_type) || caWords(a.outcome);
  };
  const caOutcome = (a) => {
    const o = slugOf(a.outcome), mo = slugOf(a.motion_type);
    if (/^(failed|fail|not_adopted|rejected)$/.test(o) || mo === "do_not_pass") return "failed";
    if (/^(deferred|defer|held|held_in_committee)$/.test(o) || /^(defer|deferred)$/.test(mo)) return "deferred";
    if (/^(passed|pass|adopted|carried|approved|reported)$/.test(o) || /^do_pass/.test(mo)) return "passed";
    return "other";
  };
  const caNum = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(+x) ? null : Math.max(0, Math.round(+x)));
  const caVote = (a) => {
    const t = slugOf(a.vote_type), y = caNum(a.yeas), n = caNum(a.nays);
    if (y != null && n != null) return { type: t || "roll_call", yeas: y, nays: n, text: `${y}-${n}` };
    if (/voice|sounding/.test(t)) return { type: "voice", yeas: null, nays: null, text: "Voice vote" };
    if (/unanim/.test(t)) return { type: "unanimous", yeas: null, nays: null, text: "Unanimous" };
    return null;
  };
  const caNays = (a) => (Array.isArray(a.named_nays) ? a.named_nays : []).map((x) => {
    if (!x) return null;
    /* a member the roster knows ({legislator_id}, an id or a slug) reads by their display name and links to their page;
       a plain name the record carries reads as given */
    const lp = personLite(x);
    const name = lp ? lp.display_name : nbName(String(typeof x === "string" ? x : x.name || x.display_name || "").trim());
    if (!name) return null;
    return { name, slug: lp ? lp.slug : null, route: lp ? lp.route : null, src: lp ? lp.src : [] };
  }).filter(Boolean);
  const committeeActions = (k, r) => {
    const own = Array.isArray(r && r.committee_actions) ? r.committee_actions : [];
    const shared = (S.committee_actions || []).filter((a) => a && a.bill_id != null && billKey(String(a.bill_id)) === k);
    const seen = new Set();
    return [...own, ...shared].map((a, i) => {
      if (!a || typeof a !== "object") return null;
      const h = a.hearing_id ? hearingRec(a.hearing_id) : null;
      const t0 = h && h.t0 && h.t0.at ? ms(h.t0.at) : NaN;
      const sm = caNum(a.start_ms);
      const date = a.date ? String(a.date).slice(0, 10) : h ? h.date : null;
      const at = Number.isFinite(t0) && sm != null ? iso(t0 + sm) : date ? dayAt(date, "23:59:59") : null;
      if (!at || !past(at)) return null;
      const label = caLabel(a);
      if (!label) return null;
      const id = a.id || `ca:${a.hearing_id || "x"}:${k}:${sm != null ? sm : i}`;
      if (seen.has(id)) return null;
      seen.add(id);
      const cm = a.committee_id ? committeeRec(a.committee_id) : null;
      const committee = String(a.committee_name || (cm && ((COMMITTEE_META[cm.committee_id] || {}).short || cm.name)) || (h && (h.title_plain || h.title_printed)) || "").trim();
      const hid = h ? h.hearing_id : a.hearing_id ? String(a.hearing_id) : null;
      const route = hid && sm != null ? `#/hearing/${hid}?t=${Math.floor(sm / 1000)}` : hid ? `#/hearing/${hid}` : null;
      return {
        id, hearing_id: hid, bill: k, committee, date, at, label, outcome: caOutcome(a), motion_type: a.motion_type || null,
        vote: caVote(a), named_nays: caNays(a), start_ms: sm, route,
        cited_segs: ids(a.cited_segs || []), src: ids(a.src, a.cited_segs || []),
      };
    }).filter(Boolean).sort((x, y) => ms(x.at) - ms(y.at));
  };

  /* ---------- follows ---------- */
  const normRef = (x) => {
    if (!x) return null;
    if (typeof x === "object") return normRef(x.ref || x.id);
    const s = String(x);
    if (/^count:/.test(s)) return s;
    /* another session's bill ("2027R:HB1001", "bill:2026F:HB1001") keeps its own session: its canonical ref, never
       the core session's bill of the same number */
    const other = s.match(/^(?:bill:)?(\d{4}[A-Z]\d*):([HS][A-Z]*\d+)$/i);
    if (/^bill:/.test(s) || other || /^[HS][BJRCM]*\d+$/i.test(s)) return billRef(s) || (other ? `bill:${other[1].toUpperCase()}:${other[2].toUpperCase()}` : s);
    if (/^committee:/.test(s)) { const c = committeeRec(s); return c ? c.id : s; }
    if (/^(sq-body:|place:)/.test(s)) { const b = bodyRec(s.replace(/^place:/, "")); return b ? b.src : s; }
    if (/^(leg:|portrait:)/.test(s)) { const l = legRec(s); return l ? "leg:" + l.id : s; }
    if (/^(hearing:|moment:|vote:|sq-meeting:|sq-item:|seg:|action:|ev:|demo:|gen:|ask-)/.test(s)) return s;
    if (billRef(s)) return billRef(s);
    if (committeeRec(s)) return committeeRec(s).id;
    if (bodyRec(s)) return bodyRec(s).src;
    if (legRec(s)) return "leg:" + legRec(s).id;
    if (hearingRec(s)) return hearingRec(s).id;
    if (momentRec(s)) return momentRec(s).id;
    return s;
  };
  const followMap = () => {
    const m = {};
    for (const f of T.follows || []) m[normRef(f.ref)] = f.level;
    const over = (SG.store && SG.store.get("follows", {})) || {};
    for (const [k, v] of Object.entries(over)) m[normRef(k)] = v;
    return m;
  };
  const followLevel = (ref) => { const v = followMap()[normRef(ref)]; return v === "All" || v === "Major" || v === "Off" ? v : null; };
  const isFollowed = (ref) => { const v = followLevel(ref); return v === "All" || v === "Major"; };

  /* ---------- local ---------- */
  const BODIES = L.bodies || [];
  const MEETINGS = L.meetings || [];
  const bodyRec = (x) => {
    if (!x) return null;
    if (typeof x === "object") x = x.body_id || x.id;
    const s = String(x).replace(/^sq-body:/, "");
    return BODIES.find((b) => b.id === s || slugify(b.name) === s || (s === "pope-county" && /pope county/i.test(b.name))) || null;
  };
  const meetingRec = (x) => {
    if (!x) return null;
    const s = String(typeof x === "object" ? x.id : x).replace(/^sq-meeting:/, "");
    return MEETINGS.find((m) => m.id === s) || null;
  };
  const meetingWhen = (m) => m.starts_at || dayAt(m.date, "23:59:00");
  const meetingPast = (m) => (m.starts_at ? past(m.starts_at) : m.date < ymd(now()));
  const meetingLite = (m, b) => {
    const d = meetingRec(m.id);
    const src = d ? d.src : m.src;
    /* archive rows (no detail record) carry the time and place the record has: starts_at, time_local, time_known, location */
    const r = d || m;
    const isPast = d ? meetingPast(d) : (m.starts_at ? past(m.starts_at) : m.date < ymd(now()));
    /* detail false: no item list to show, e.g. an upcoming Quorum Court meeting whose items exist only in the later journal */
    const detail = !!d && d.detail !== false && m.detail !== false;
    const known = !!(r.time_known && r.time_local);
    return {
      id: m.id, ref: ids(src)[0], body_id: (b && b.id) || (d && d.body_id), body: (b && b.name) || (d && d.body),
      date: m.date, title: m.title, starts_at: r.starts_at || null,
      time_text: known ? r.time_local : "", time_known: known, time_local: known ? r.time_local : null,
      location: r.location || null,
      status: isPast ? "held" : "upcoming", detail, counts: detail ? clone(d.counts) : null,
      items_withheld: !!(d && d.items_withheld),
      /* upcoming agenda with no posting date on record: a short tag for the row, the record's sentence for Sources */
      /* rule 57 (round 5): no tag on screen; posting_src is the derived source whose title is the record's note, so the
         agenda's source mark carries it ("The record has no posting date for this agenda, so ...") */
      posting_tag: null, posting_unknown: !!(d && d.posting_unknown), posting_note: (d && d.posting_note) || null, posting_src: (d && d.posting_src) || null,
      /* items_from "agenda" with an agenda_url is a posted agenda; "journal" items were written after the meeting */
      items_from: d ? d.items_from || null : null, agenda_url: d ? d.agenda_url || null : null,
      route: detail ? `#/local/meeting/${m.id}` : (b ? `#/local/${slugify(b.name)}` : null), src: ids(src, r.time_src),
    };
  };
  const bodyLite = (b) => {
    b = typeof b === "string" ? bodyRec(b) : b;
    if (!b) return null;
    const ms_ = (b.meetings || []).map((m) => meetingLite(m, b));
    const held = ms_.filter((m) => m.status === "held").sort((x, y) => x.date.localeCompare(y.date));
    const up = ms_.filter((m) => m.status === "upcoming").sort((x, y) => x.date.localeCompare(y.date));
    return {
      id: b.id, ref: b.src, name: b.name, kind: b.kind, level: b.level, government: b.government, seats: b.seats,
      schedule: b.schedule, slug: slugify(b.name), route: `#/local/${slugify(b.name)}`,
      last: held[held.length - 1] || null, next: up[0] || null, src: ids(b.src),
    };
  };
  const itemOut = (it) => { const m = meetingRec(it.meeting_id); return { ...clone(it), future: m ? !meetingPast(m) : it.future, route: `#/local/item/${it.id}` }; };
  const meetingOut = (d) => {
    const out = clone(d);
    out.ref = ids(d.src)[0];
    out.status = meetingPast(d) ? "held" : "upcoming";
    if (d.minutes_after_clock) { out.minutes_url = null; out.minutes_note = "Minutes posted after the clock."; }
    out.items = (d.items || []).map(itemOut);
    out.route = `#/local/meeting/${d.id}`;
    out.body_route = `#/local/${slugify(d.body)}`;
    out.future = out.status === "upcoming";
    (out.items || []).forEach((it) => { it.future = out.future; });
    return out;
  };

  /* ---------- transcripts ---------- */
  const txFor = (hid) => { const h = hearingRec(hid); return h ? TX[h.hearing_id] || null : null; };
  /* a transcript segment names a speaker only when it lies wholly inside a confirmed moment (within 2 s) and is one of
     that moment's cited segments; the name is the legislator's display name. Everything else stays unnamed. */
  let SEG_SPK = null;
  const segSpeaker = (sid) => {
    if (!SEG_SPK) {
      SEG_SPK = {};
      for (const m of MOMENTS) {
        if (!/^confirmed/.test(m.speaker_status || "") || !legRec(m.speaker_legislator_id)) continue;
        const tx = txFor(m.hearing_id);
        if (!tx) continue;
        for (const id of ids(m.src)) {
          const mt = /^seg:([^:]+):(\d+)$/.exec(id);
          if (!mt) continue;
          const sg = tx.segments.find((x) => String(x.idx) === mt[2]);
          if (sg && sg.start_ms >= m.start_ms - 2000 && sg.end_ms <= m.end_ms + 2000) SEG_SPK[id] = m;
        }
      }
    }
    return SEG_SPK[sid] || null;
  };
  /* The passage text stays exactly as recorded. A corrected member name rides beside it (s.corrections:
     [{at, from, to, basis, src}]); parts splits the text so a view can show the corrected name with a visible mark:
     [{text}, {text: "Dismang", from: "Disman", basis: "sponsor", src: ["leg:...", "bill:..."]}, {text}]. */
  const segParts = (s) => {
    const text = s.text || "", cs = s.corrections || [];
    if (!cs.length) return [{ text }];
    const out = [];
    let i = 0;
    for (const c of cs) {
      if (c.at < i || text.substr(c.at, c.from.length) !== c.from) continue;
      if (c.at > i) out.push({ text: text.slice(i, c.at) });
      out.push({ text: c.to, from: c.from, basis: c.basis, src: ids(c.src).filter((x) => P[x]) });
      i = c.at + c.from.length;
    }
    if (i < text.length) out.push({ text: text.slice(i) });
    return out;
  };
  const segOut = (t, s) => {
    const id = `seg:${t.hearing_id}:${s.idx}`, m = past(s.at) ? segSpeaker(id) : null;
    return {
      ...s, parts: segParts(s), corrected: !!(s.corrections && s.corrections.length), hearing_id: t.hearing_id, future: !past(s.at), partial: past(s.at) && !past(ms(s.at) + (s.end_ms - s.start_ms)),
      id, route: `#/hearing/${t.hearing_id}?t=${Math.floor(s.start_ms / 1000)}`, src: [id],
      speaker: m ? personLite(m.speaker_legislator_id) : null, speaker_name: m ? speakerName(m) : null,
      speaker_moment: m ? m.id : null, speaker_src: m ? ids(m.id, m.speaker_src, "leg:" + m.speaker_legislator_id).filter((i) => P[i]) : [],
      /* speaker ID's name for the passage (Present): verified only when a person confirmed it; never a moment */
      voice: s.voice && s.voice.name && past(s.at) ? { name: s.voice.name, verified: s.voice.verified === true, speaker: personLite(s.voice.leg), src: ids(t.voice_src, s.voice.leg ? "leg:" + s.voice.leg : null).filter((i) => P[i]) } : null,
    };
  };
  /* OWN-O37: a transcript paragraph never ends on an honorific. The recognizer splits "Thank you, Mr. Chair." into
     "Thank you, Mr." and "Chair."; the words stay exactly as recorded and only the break moves. A segment that ends on
     Mr., Mrs., Ms., Dr., Sen. or Rep. takes the next segment's first sentence when it runs 4 words or fewer and more
     follows; otherwise the next segment folds in whole (its end becomes this one's end). A segment a moment starts at
     is never folded away, and a correction never splits. joined lists the idx of each segment whose words the
     paragraph holds; its src carries their ids. db.transcript only: segmentAt and seg: refs keep the record's segments. */
  const HON_END = /(?:^|\s)(?:Mr|Mrs|Ms|Dr|Sen|Rep)\.$/;
  const joinHon = (hid, segs) => {
    const starts = new Set(MOMENTS.filter((m) => m.hearing_id === hid).map((m) => m.start_ms));
    const list = segs.slice(), out = [];
    const shift = (cs, d) => (cs || []).map((c) => ({ ...c, at: c.at + d }));
    for (let i = 0; i < list.length; i++) {
      const a = list[i], b = list[i + 1];
      const at = String(a.text || "");
      if (!b || !HON_END.test(at.trim()) || starts.has(b.start_ms)) { out.push(a); continue; }
      const bt = String(b.text || ""), lead = bt.length - bt.trimStart().length, sep = /\s$/.test(at) ? "" : " ";
      const m = /^\S+(?:\s+\S+){0,3}?[.!?](?=\s|$)/.exec(bt.slice(lead));
      const cut = m ? lead + m[0].length : 0, rest = m ? bt.slice(cut) : "";
      const bc = b.corrections || [];
      if (m && rest.trim() && at.trim().split(/\s+/).length > 1 && !bc.some((c) => c.at < cut)) {
        /* the next segment's short first sentence moves up ("Thank you Mr." + "Chair." / "Representative Beatty, ...") */
        const restLead = rest.length - rest.trimStart().length;
        out.push({ ...a, text: at + sep + m[0], joined: [...(a.joined || []), b.idx] });
        list[i + 1] = { ...b, text: rest.slice(restLead), ...(bc.length ? { corrections: shift(bc, -(cut + restLead)) } : {}) };
        continue;
      }
      /* the next segment folds in whole ("Thank you, Mr." + "Chair.", or "Mr." + "Chair, when you look at ...") */
      const cs = [...(a.corrections || []), ...shift(bc, at.length + sep.length - lead)];
      list[i + 1] = { ...a, text: at + sep + bt.slice(lead), end_ms: b.end_ms, joined: [...(a.joined || []), b.idx, ...(b.joined || [])], ...(cs.length ? { corrections: cs } : {}) };
    }
    return out;
  };
  const segmentAt = (hid, t) => {
    const tx = txFor(hid);
    if (!tx) return null;
    const off = t > 1e11 ? t - ms(tx.t0) : t;   // epoch ms or offset into the video
    let hit = null;
    for (const s of tx.segments) { if (s.start_ms <= off) hit = s; else break; }
    return hit ? segOut(tx, hit) : null;
  };

  /* ---------- stills ---------- */
  /* A still is a real frame of the hearing video. at: its own clock time. from: the first moment it may show
     (a frame of a vote result counts from the vote's recorded time). shows: room | person | board | card
     (a broadcast title card, never a room photo). cap says what it shows ("Senate floor", "Sen. Fredrick Love",
     "Senate board"); caption adds the frame's own time, "Senate floor · 9:11 AM" (rule 11). */
  const STILLS = MM.stills || [];
  const STILL_TIE = { "board-final": 2, board: 1 };             // same moment: the result board leads
  const stillAt = (s) => { if (s.at) return ms(s.at); const h = hearingRec(s.hearing_id); return h ? ms(h.t0.at) + s.t_ms : NaN; };
  const stillFrom = (s) => (s.from_at ? ms(s.from_at) : stillAt(s));
  const stillOrder = (a, b) => stillFrom(a) - stillFrom(b) || (STILL_TIE[a.kind] || 0) - (STILL_TIE[b.kind] || 0) || a.t_ms - b.t_ms;
  /* rule 30 (round 3): what each frame shows, from a look at all 46 frames (a contact sheet of app/media/stills, Nov 4).
     A frame not listed here shows the room in session: a speaker, the dais, the members or the vote board. */
  const FRAME_KIND = {
    "02a12e02-10": "title card", "75f5fe63-10": "title card",          // "Arkansas Senate Convenes, May 5, 2026 at 9 a.m." over the empty chamber
    "0938d74b-10": "slate", "0938d74b-40": "slate",                    // "The House Caucus will begin shortly"
    "c82dcf93-10": "slate", "f1ff7050-10": "slate",                    // "The House of Representatives will convene at 9:30 a.m."
    "d9f45f6d-10": "slate", "d9f45f6d-40": "slate",                    // "...First Extraordinary Session will convene at 3:00 p.m."
    "5e590d32-10": "exterior",                                         // the Capitol at dusk under the committee's name
  };
  /* near-identical frames of one camera shot: a row keeps the first only (no two near-identical stills in one row) */
  const FRAME_SAME = { "39c14be1-40": "39c14be1-10", "39c14be1-70": "39c14be1-10", "c1a71e39-40": "c1a71e39-10", "c1a71e39-70": "c1a71e39-10" };
  const frameKey = (s) => String(s.file || s.id || "").replace(/^.*\//, "").replace(/\.jpe?g$/, "");
  const frameOf = (s) => FRAME_KIND[frameKey(s)] || "in session";
  const stillCap = (s, h) => {
    const p = s.shows === "person" && s.person ? legRec(s.person) : null;
    if (p) return nbName(p.display_name);
    if (s.shows === "board") return `${CH[h.chamber] || hShort(h)} board`;
    if (frameOf(s) !== "in session") return `${hShort(h)}, ${frameOf(s)}`;
    return hShort(h);
  };
  const stillOut = (s) => {
    const h = hearingRec(s.hearing_id);
    const at = stillAt(s);
    const cap = h ? stillCap(s, h) : s.hearing_title;
    const when = SG.time && SG.clock ? SG.time.when(at) : clock(at);
    const frame = frameOf(s), same = FRAME_SAME[frameKey(s)];
    return { id: s.id, hearing_id: s.hearing_id, file: s.file, kind: s.kind, shows: s.shows || "room", t_ms: s.t_ms, at: iso(at),
      /* rule 30: frame is "in session", "slate", "title card", "exterior" or "seal"; pre_roll marks every frame that is not the room in session */
      frame, in_session: frame === "in session", pre_roll: frame !== "in session", same_as: same ? `media:stills/${same}.jpg` : null,
      from: iso(stillFrom(s)), width: s.width, height: s.height, cap, caption: `${cap} · ${when}`,
      person: s.shows === "person" && s.person ? personLite(s.person) : null, moment: s.moment || null, vote: s.vote || null,
      alt: `${cap}, ${h ? SG.time ? SG.time.date(at) : ymd(at) : s.date}, ${clock(at)}`, src: ids(s.src) };
  };
  /* a meeting's frames up to `at`, oldest first. Rule 30: once the meeting has a frame of the room in session, its slates,
     title cards and exterior shots drop out, and so do near-identical repeats of one shot; `all` keeps every frame. */
  const stillsFor = (hid, pastOnly = true, at = now(), all = false) => {
    const h = hearingRec(hid);
    if (!h) return [];
    const list = STILLS.filter((s) => s.hearing_id === h.hearing_id && (!pastOnly || stillFrom(s) <= ms(at))).sort(stillOrder).map(stillOut);
    if (all || !list.some((s) => s.in_session)) return list;
    const have = new Set(list.map((s) => s.id));
    return list.filter((s) => s.in_session && !(s.same_as && have.has(s.same_as)));
  };
  /* the room at a moment: the latest floor frame of that chamber at or before `at` that shows the room, a speaker
     or the board (never a title card) */
  const FLOOR_STILLS = (c) => STILLS.filter((s) => { const h = hearingRec(s.hearing_id); return h && h.chamber === c && /floor/i.test(h.title_plain) && frameOf(s) === "in session" && !FRAME_SAME[frameKey(s)]; });
  const roomStillAt = (chamber, at = now()) => {
    const c = String(chamber || "").toUpperCase().slice(0, 1);
    const t = ms(at);
    const st = FLOOR_STILLS(c).filter((s) => stillFrom(s) <= t).sort(stillOrder);
    return st.length ? stillOut(st[st.length - 1]) : null;
  };
  /* a meeting's own room frame at a moment (title cards skipped), or null: each event its own thumbnail */
  const hearingStillAt = (hid, at = now()) => {
    const st = stillsFor(hid, true, at).filter((s) => s.in_session);
    return st[st.length - 1] || null;
  };

  /* ---------- count ---------- */
  const countObj = (bill, chamber) => {
    const k = billKey(bill);
    const c = String(chamber || "").toUpperCase().slice(0, 1);
    if (!k || !CH[c]) return null;
    const rec = (S.count || {})[`${k.toLowerCase()}_${c === "S" ? "senate" : "house"}`];
    if (!rec) return null;
    const members = (rec.members || []).map((m) => ({
      ...(personLite(m.legislator_id) || { name: m.name, district: m.district }),
      name: m.name, district: m.district, pos: m.pos, basis: m.basis, via: m.via, sponsor_of: m.sponsor_of,
      twin_vote_position: m.twin_vote_position, src: ids(m.src),
    }));
    for (const v of PP.vacancies || []) if (v.chamber === c) members.push({ vacant: true, name: null, district: v.district, district_label: v.district_label, chamber: c, pos: "vacant", basis: "Vacant seat", src: ids(v.src) });
    members.sort(byDistrict);
    const tv = voteRec(rec.twin_vote);
    /* FC-8: a cosponsor who did not vote counts as yes, so the label names sponsorship when it adds any */
    const bySp = (rec.members || []).filter((m) => m.via === "sponsorship" && m.pos === "yes");
    const tot = rec.totals || {}, sp = tot.yes_by_sponsorship != null ? tot.yes_by_sponsorship : bySp.length;
    const out = {
      ref: `count:${SESSION}:${k}:${c}`, bill: k, bill_ref: billRef(k), chamber: c, chamber_name: CH[c],
      twin_bill: rec.twin_bill, twin_vote: rec.twin_vote, as_of: rec.as_of,
      members, order: "district", order_basis: "No seat chart in the record",
      lamps: members.map((m) => ({ pos: m.pos, district: m.district, slug: m.slug || null, src: m.src })),
      totals: clone(rec.totals),
      /* rule 40: how the count was made is not a line on screen; label is null and the words live in Sources
         (sources_label, text). Print SG.say("expected", count) for the number. */
      basis: { label: null, sources_label: tv ? `From ${weekday(tv.at)}'s ${rec.twin_bill} vote${sp ? " and sponsorship" : ""}` : "From the twin bill",
        text: rec.method, by_vote: tot.yes_by_vote != null ? tot.yes_by_vote : null, by_sponsor: sp,
        src: ids(rec.twin_vote, rec.src, sp ? bySp.map((m) => m.src) : null) },
      threshold: { ...clone(rec.threshold), src: ids((rec.threshold || {}).src || "derived:threshold-majority") },
      route: `#/count/${SESSION}:${k}?chamber=${c}`, src: ids(rec.src),
    };
    const actual = (S.votes || []).find((v) => v.bill === k && v.chamber === c && past(v.at));
    if (actual) {
      const pos = {};
      for (const m of actual.members || []) pos[m.legislator_id] = POS[m.position] || m.position;
      out.result = {
        vote: voteLite(actual),
        moved: members.filter((m) => m.legislator_id && pos[m.legislator_id] && pos[m.legislator_id] !== m.pos)
          .map((m) => ({ legislator_id: m.legislator_id, name: m.name, slug: m.slug, expected: m.pos, actual: pos[m.legislator_id], src: ids(m.src, actual.id) })),
        src: ids(actual.src),
      };
    } else out.result = null;
    return out;
  };

  /* ---------- since / live / next / thread ---------- */
  const reasonFor = (name) => (words(`You follow ${name}`).length <= 4 ? `You follow ${name}` : name);
  const leadMomentForVote = (v) => {
    const h = hearingRec(v.hearing);
    if (!h) return null;
    const bref = billRef(v.bill);
    const c = MOMENTS.filter((m) => m.hearing_id === h.hearing_id && mBills(m).refs.includes(bref) && mEnd(m) <= ms(v.at) && mDone(m));
    c.sort((a, b) => (b.end_ms - b.start_ms) - (a.end_ms - a.start_ms));
    return c[0] || null;
  };
  const CHAIR = /chair/;
  const leadMomentForHearing = (h) => {
    const roles = {};
    for (const cid of h.committee_ids || []) for (const r of ((committeeRec(cid) || {}).roster || [])) roles[r.legislator_id] = r.role;
    const c = MOMENTS.filter((m) => m.hearing_id === h.hearing_id && mDone(m)).sort((a, b) => a.start_ms - b.start_ms);
    return c.find((m) => !CHAIR.test(roles[m.speaker_legislator_id] || "")) || c[0] || null;
  };
  const KIND_RANK = { vote: 0, committee: 1, action: 2, moment: 3, hearing: 4, local: 5 };

  const since = (opts = {}) => {
    const from = ms(opts.from || (S.clock || {}).last_checked), to = now();
    const inWin = (t) => { const x = ms(t); return x > from && x <= to; };
    const items = [];
    const coveredHearings = new Set();
    for (const e of (S.events || []).filter((e) => inWin(e.at))) {
      const bref = e.bill ? billRef(e.bill) : null;
      const code = evCode(e);
      if (e.kind === "vote" && bref && isFollowed(bref)) {
        const v = (S.votes || []).find((x) => x.bill === e.bill && x.at === e.at);
        const vl = voteLite(v);
        items.push({ id: `since:${v.id}`, kind: "vote", at: e.at, title: `${e.bill} ${vl.label.replace(/^Passed/, "passed").replace(/^Failed/, "failed")}`,
          reason: reasonFor(e.bill), ref: v.id, bill: bref, chamber: e.chamber, tally: vl.tally, vote: vl, route: vl.route, src: ids(e.src, v.src) });
        const lm = leadMomentForVote(e);
        if (lm) {
          const ml = momentLite(lm);
          items.push({ id: `since:${lm.id}`, kind: "moment", at: ml.at, title: `${ml.speaker_name} on ${e.bill}`, reason: reasonFor(e.bill),
            ref: lm.id, bill: bref, moment: ml, quote: ml.excerpt, route: ml.route, src: ids(ml.src) });
        }
      } else if (e.kind === "action" && (code === "C1" || code === "C6") && bref) {
        const h = hearingRec(e.hearing);
        const c = h ? hCommittees(h)[0] : null;
        const cf = c && isFollowed(c.id);
        if (!cf && !isFollowed(bref)) continue;
        if (h) coveredHearings.add(h.hearing_id);
        items.push({ id: `since:${e.id}`, kind: "committee", at: e.at, title: `${e.bill} recommended for passage`,
          /* rule 62 (OWN-O71): a followed bill is the reason ("You follow SB1"; the committee is in the outcome line); the
             committee's short name is the reason only when the bill is not followed */
          outcome: `By ${c ? c.short : `the ${CH[e.chamber]} committee`}`, reason: isFollowed(bref) ? reasonFor(e.bill) : reasonFor(c.short), ref: e.id, bill: bref, committee: c,
          hearing: h ? hearingLite(h) : null, route: `#/bill/${SESSION}:${e.bill}`, src: ids(e.src, c && c.src) });
      } else if ((e.kind === "act" || (e.kind === "action" && (code === "E2" || code === "E3"))) && bref && isFollowed(bref)) {
        const st = stepOf(e);
        items.push({ id: `since:${e.id}`, kind: "action", at: e.at, title: e.kind === "act" ? `${e.bill} became ${st.label}` : e.title,
          reason: reasonFor(e.bill), ref: e.id, bill: bref, route: `#/bill/${SESSION}:${e.bill}`, src: ids(e.src) });
      }
    }
    for (const e of (S.events || []).filter((e) => e.kind === "hearing_end" && inWin(e.at))) {
      const h = hearingRec(e.hearing);
      if (!h || coveredHearings.has(h.hearing_id)) continue;
      const fc = hCommittees(h).find((c) => isFollowed(c.id));
      if (!fc) continue;
      const lm = leadMomentForHearing(h);
      const ml = lm ? momentLite(lm) : null;
      const so = startOf(h);
      /* exact or absent: "Senate met 8:57 to 10:27 AM" from a confident call to order; otherwise the recorded
         end only ("Joint Budget met until 8:37 AM"), with the posting in start_label for the meta line */
      const en = endedOf(h), met = metOf(h, so);
      const when = en && en.known ? (so.exact ? span(so.at, h.end.at) : `until ${clock(h.end.at)}`) : null;
      items.push({ id: `since:${h.id}`, kind: "hearing", at: h.end.at, started_at: so.at, start_text: so.text, start_basis: so.basis,
        ended_at: en && en.known ? h.end.at : null, ended: en, met_label: met ? met.text : null, met_src: met ? met.src : [],
        start_label: so.label, start_exact: so.exact, when_label: whenOf(h, "done", so).text,
        /* rule 25: the name is the head and the met label the outcome line ("Joint Budget" / "Met until 8:37 AM") */
        title: fc.short, outcome: (metSay(h, true) || {}).text || (when ? `Met ${when}` : null), reason: reasonFor(fc.short), ref: h.id, committee: fc,
        /* rule 49: the feed row says the end in one sentence, SG.say("met", ref, { room: true }): "Joint Budget met until 8:37 AM" */
        met_room: ((() => { try { return sayOf("met", h.hearing_id, { room: true }); } catch (err) { return null; } })() || {}).text || null,
        hearing: hearingLite(h), moment: ml, quote: ml ? ml.excerpt : null, route: `#/hearing/${h.hearing_id}`,
        src: ids(h.src, so.src, en && en.known ? h.end.src : en && en.src, ml && ml.src) });
    }
    for (const b of BODIES) {
      if (!isFollowed(b.src)) continue;
      for (const m of MEETINGS.filter((m) => m.body_id === b.id && m.starts_at && inWin(m.starts_at))) {
        items.push({ id: `since:${m.src}`, kind: "local", at: m.starts_at, title: `${b.name} met`, reason: reasonFor(b.name.replace(/^Russellville\s+/, "")),
          ref: m.src, body: bodyLite(b), meeting: meetingLite(m, b), route: `#/local/meeting/${m.id}`, src: ids(m.src, m.time_src) });
      }
    }
    if (opts.order === "time") items.sort(byAt);
    else items.sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || byAt(a, b));
    return items;
  };

  const liveHearings = () => HEARINGS.filter((h) => hStatus(h) === "live");
  const live = () => {
    const hs = liveHearings();
    const pending = HEARINGS.filter((h) => onAirOf(h) && onAirOf(h).status !== "live").map(hearingLite);
    const lb = Object.keys(BILLS).map(liveBillInfo).find(Boolean) || null;
    const h = (lb && hearingRec(lb.hearing_id)) || hs.find((x) => /floor/i.test(x.title_plain)) || hs[0] || null;
    const out = { at: iso(now()), label: SG.clock ? SG.clock.label() : null, hearings: hs.map(hearingLite), pending, hearing: null,
      chamber: null, chamber_name: null, bill: null, bill_live: null, moments: [], bill_moments: [], latest: null, in_progress: null,
      segment: null, last_vote: null, still: null, reason: null, headline: null, src: [] };
    if (!h) return out;
    out.hearing = hearingLite(h);
    out.chamber = h.chamber;
    out.chamber_name = CH[h.chamber];
    const mom = momentList({ hearing: h.hearing_id }).reverse();
    out.moments = mom;
    out.latest = mom[0] || null;
    const t0 = ms(h.t0.at), n = now();
    const ip = MOMENTS.find((m) => m.hearing_id === h.hearing_id && mAt(m) <= n && n < mEnd(m));
    if (ip) {
      const elapsed = n - (t0 + ip.cut_offset_ms);
      const heard = (ip.words || []).filter((w) => w.e <= elapsed).map((w) => w.w).join(" ");
      out.in_progress = { moment: momentLite(ip), heard, heard_src: ids(ip.caption_src, ip.timing_src) };
    }
    out.segment = segmentAt(h.hearing_id, n - t0);
    const lv = (S.votes || []).filter((v) => past(v.at) && (S.events || []).some((e) => e.kind === "vote" && e.bill === v.bill && e.at === v.at && e.hearing === h.hearing_id)).sort(byAt).pop();
    out.last_vote = lv ? voteLite(lv) : null;
    out.still = (/floor/i.test(h.title_plain) ? roomStillAt(h.chamber) : null) || hearingStillAt(h.hearing_id);
    if (lb) {
      out.bill = billObj(lb.bill);
      out.bill_live = lb;
      out.bill_moments = mom.filter((m) => m.bills.includes(lb.bill_ref) && ms(m.at) >= ms(lb.since) - 60e3);
      out.reason = isFollowed(lb.bill_ref) ? reasonFor(lb.bill) : null;
      out.headline = `${CH[h.chamber]} floor. ${lb.bill} is up.`;
    } else out.headline = `${hShort(h)} in session.`;
    out.src = ids(out.hearing.src, lb && lb.src, out.segment && out.segment.src);
    return out;
  };

  const next = ({ hours = 2 } = {}) => {
    const n = now(), until = n + hours * 3600e3, today = ymd(n);
    const items = [];
    for (const h of HEARINGS) {
      if (hStatus(h) !== "upcoming") continue;
      const sc = h.scheduled || {};
      const at = ms(sc.at);
      const timed = Number.isFinite(at);
      if (timed && !(at > n - 30 * 60e3 && at <= until)) continue;
      if (!timed && h.date !== today) continue;
      /* the record's own phrase, never collapsed: "15 min after both chambers adjourn" (FC-3, FC-40) */
      const basis = timed ? "Scheduled" : /adjournment/i.test(sc.text || "") ? (postedText(sc.text) || "Upon adjournment") : "";
      const awaiting = Object.keys(BILLS).filter((k) => isFollowed(billRef(k)) && billStatus(k).awaiting === h.chamber && /floor/i.test(h.title_plain))
        .map((k) => ({ bill: k, ref: billRef(k), text: say.text("status", k, { bill: true }), src: ids(billStatus(k).src) }));
      items.push({
        id: `next:${h.id}`, kind: "hearing", at: timed ? sc.at : null, time_text: timed ? clock(at) : (postedText(sc.text) || basis), basis,
        basis_text: sc.text || null, title: /floor/i.test(h.title_plain) ? `${CH[h.chamber]} convenes` : hShort(h),
        ref: h.id, hearing: hearingLite(h), awaiting, route: `#/hearing/${h.hearing_id}`, src: ids(sc.src, h.id),
      });
    }
    for (const m of MEETINGS) {
      if (!m.starts_at) continue;
      const at = ms(m.starts_at);
      if (!(at > n && at <= until)) continue;
      items.push({ id: `next:${m.src}`, kind: "local", at: m.starts_at, time_text: clock(at), basis: "Scheduled", title: `${m.body}`,
        ref: m.src, route: `#/local/meeting/${m.id}`, src: ids(m.src, m.time_src) });
    }
    items.sort((a, b) => (a.at ? 0 : 1) - (b.at ? 0 : 1) || byAt(a, b));
    return items;
  };

  /* the working week (Mon to Fri) around the clock: this week */
  const weekDays = () => {
    const d = SG.time ? SG.time.ymd(now()) : ymd(now());
    const [y, mo, da] = d.split("-").map(Number);
    const base = Date.UTC(y, mo - 1, da), dow = new Date(base).getUTCDay();
    const mon = base - ((dow + 6) % 7) * 864e5;
    return [0, 1, 2, 3, 4].map((i) => new Date(mon + i * 864e5).toISOString().slice(0, 10));
  };
  const thread = (ref) => {
    const r = normRef(ref);
    const k = billKey(r);
    if (k) {
      const evs = billEvents(k).filter((e) => e.kind !== "hearing_start" && e.kind !== "hearing_end");
      const moms = momentList({ bill: k });
      const items = [
        ...evs.map((e) => ({ type: "event", kind: e.kind, at: e.at, title: e.title, ref: e.id, step: stepOf(e), route: `#/bill/${SESSION}:${k}`, src: ids(e.src) })),
        ...moms.map((m) => ({ type: "moment", kind: "moment", at: m.at, title: `${m.speaker_name} on ${k}`, quote: m.excerpt, ref: m.id, moment: m, route: m.route, src: m.src })),
      ].sort(byAt);
      const steps = evs.map((e) => ({ e, s: stepOf(e) })).filter((x) => x.s).map(({ e, s }) => ({ label: s.label, stage: s.stage, at: e.at, day: SG.time ? SG.time.day(e.at) : null, ref: e.id, src: ids(e.src) }));
      const lb = liveBillInfo(k);
      const st = billStatus(k);
      let hint = null;
      if (st.awaiting) {
        const nx = next({ hours: 12 }).find((x) => x.hearing && x.hearing.chamber === st.awaiting);
        if (nx) hint = { text: `${nx.title} ${nx.time_text}`, at: nx.at, ref: nx.ref, src: nx.src };
      }
      const days = weekDays().map((d) => ({
        date: d, label: SG.time ? SG.time.day(dayAt(d, "12:00:00")) : d,
        /* lit only by a recorded action that day; a bill being live on the floor does not light the day until its action lands */
        lit: evs.some((e) => e.at.slice(0, 10) === d), live: !!lb && ymd(now()) === d && !evs.some((e) => e.at.slice(0, 10) === d),
        src: ids(evs.filter((e) => e.at.slice(0, 10) === d).map((e) => e.src), lb && ymd(now()) === d ? lb.src : null),
      }));
      return { ref: billRef(k), bill: k, title: BILLS[k].subtitle, items, steps, head: lb ? { text: lb.text, src: lb.src } : { text: st.text, src: st.src }, next: hint, days, route: `#/bill/${SESSION}:${k}`, src: [billRef(k)] };
    }
    const c = committeeRec(r);
    if (c) {
      const items = HEARINGS.filter((h) => (h.committee_ids || []).includes(c.committee_id) && hStatus(h) !== "upcoming")
        .flatMap((h) => { const so = startOf(h), began = so.at && ms(so.at) <= now(); return [{ type: "hearing", kind: "hearing", at: began ? so.at : h.t0.at, start_text: began ? so.text : null, title: hShort(h), ref: h.id, route: `#/hearing/${h.hearing_id}`, src: ids(h.src, began && so.src) },
          ...momentList({ hearing: h.hearing_id }).map((m) => ({ type: "moment", kind: "moment", at: m.at, title: m.speaker_name, quote: m.excerpt, ref: m.id, moment: m, route: m.route, src: m.src }))]; }).sort(byAt);
      return { ref: c.id, items, src: ids(c.src) };
    }
    const l = legRec(r);
    if (l) {
      const items = [
        ...momentList({ speaker: l.id }).map((m) => ({ type: "moment", kind: "moment", at: m.at, title: m.hearing_title, quote: m.excerpt, ref: m.id, moment: m, route: m.route, src: m.src })),
        ...(S.votes || []).filter((v) => past(v.at) && (v.members || []).some((x) => x.legislator_id === l.id))
          .map((v) => { const p = v.members.find((x) => x.legislator_id === l.id); return { type: "vote", kind: "vote", at: v.at, title: `${POS[p.position] || p.position} on ${v.bill}`, ref: v.id, position: POS[p.position] || p.position, route: voteLite(v).route, src: ids(v.src) }; }),
      ].sort(byAt);
      return { ref: "leg:" + l.id, items, src: ["leg:" + l.id] };
    }
    return { ref: r, items: [], src: [] };
  };

  /* ---------- person ---------- */
  const personObj = (x) => {
    const l = legRec(x);
    if (!l) return null;
    const out = clone(l);
    Object.assign(out, personLite(l));
    out.votes = Object.entries(l.votes || {}).filter(([, v]) => past(v.at)).map(([vid, v]) => ({ vote_id: vid, ref: "vote:" + vid, ...v, pos: POS[v.position] || v.position, route: `#/bill/${SESSION}:${v.bill_id}?vote=${vid}` })).sort(byAt);
    out.moments = momentList({ speaker: l.id });
    out.moments_record = clone(l.moments);
    out.committees = (l.committees || []).map((c) => ({ ...c, ...(committeeLite(c.committee_id) || {}), role: c.role, role_label: c.role_label, src: ids(c.src), agendas: agendasFor(c.committee_id) }));
    out.portrait_thumb = portraitOf(l, "thumb");
    return fixFuture(out);
  };

  /* the agendas posted for a committee's meetings, oldest first: what is listed in the member's rooms */
  const agendasFor = (cid) => HEARINGS.filter((h) => (h.committee_ids || []).includes(cid) && h.agenda && (h.agenda.items || []).length)
    .sort((a, b) => ms((a.scheduled && a.scheduled.at) || a.t0.at) - ms((b.scheduled && b.scheduled.at) || b.t0.at))
    .map((h) => {
      const hl = hearingLite(h);
      return {
        hearing_id: h.hearing_id, hearing_ref: h.id, date: h.date, status: hl.status, scheduled: clone(h.scheduled), posted_text: hl.posted_text,
        start_text: hl.start_text, location: placeName(h.location), route: hl.route, pdf_url: h.agenda.pdf_url || null,
        items: (h.agenda.items || []).map((it) => ({ ...clone(it), bill_ref: agendaKey(it) ? billRef(agendaKey(it)) : it.bill_ref || null })),
        src: ids(h.agenda.id, (h.scheduled || {}).src).filter((i) => P[i]),
      };
    });

  /* ---------- team, saves ---------- */
  const team = {
    firm: T.firm || null,
    me: T.me || null,
    teammates: T.teammates || [],
    clients: T.clients || [],
    get notes() { return (T.notes || []).filter((n) => past(n.at)); },
    assignments: T.assignments || [],
    client(id) { return (T.clients || []).find((c) => c.id === id || c.short === id) || null; },
    teammate(id) { return (T.teammates || []).find((c) => c.id === id) || null; },
  };
  /* who on the (demo) team holds which member: one store every lane reads and writes.
     sg1:people_assign = { "leg:<id>": { teammate: "demo:teammate-*", at: ISO, by: "you" | "seed", src?: [ids] } }
     (the key and shape the people and count lanes already wrote). A pick counts once the clock passes its
     time; with no pick, the teammate whose beat is the member's chamber holds them. Emits "people:team" {ref}. */
  const ASSIGN_KEY = "people_assign";
  const assignRef = (x) => { const l = legRec(x && typeof x === "object" ? (x.legislator_id || x.id || x.slug) : x); return l ? "leg:" + l.id : null; };
  const assignAll = () => { const v = SG.store ? SG.store.get(ASSIGN_KEY, {}) : {}; return v && typeof v === "object" ? v : {}; };
  const assignPick = (all, r) => (r ? all[r] || all[r.replace(/^leg:/, "")] || null : null);
  team.assignee = (x) => {
    const r = assignRef(x);
    if (!r) return null;
    const l = legRec(r), mates = T.teammates || [];
    const pick = assignPick(assignAll(), r);
    if (pick && pick.teammate && past(pick.at)) {
      const t = mates.find((m) => m.id === pick.teammate);
      if (t) return { ref: r, teammate: t, how: pick.by === "you" ? "set" : "held", by: pick.by || "seed", at: pick.at, src: ids(t.src, pick.src) };
    }
    const beat = l.chamber === "S" ? "Senate" : l.chamber === "H" ? "House" : null;
    const t = mates.find((m) => m.role === beat);
    return t ? { ref: r, teammate: t, how: "beat", by: null, at: null, src: ids(t.src) } : null;
  };
  team.assign = (x, teammateId, o = {}) => {
    const r = assignRef(x);
    if (!r) return null;
    const all = assignAll(), prev = assignPick(all, r);
    delete all[r.replace(/^leg:/, "")];
    if (teammateId) all[r] = { teammate: teammateId, at: o.at || iso(now()), by: o.by || "you", ...(o.src ? { src: [].concat(o.src) } : {}) };
    else delete all[r];
    SG.store.set(ASSIGN_KEY, all);
    SG.emit && SG.emit("people:team", { ref: r, teammate: teammateId || null });
    return prev;
  };
  team.restoreAssign = (x, prev) => {
    const r = assignRef(x);
    if (!r) return;
    const all = assignAll();
    delete all[r.replace(/^leg:/, "")];
    if (prev) all[r] = prev; else delete all[r];
    SG.store.set(ASSIGN_KEY, all);
    SG.emit && SG.emit("people:team", { ref: r, teammate: prev ? prev.teammate : null });
  };
  /* every pick and seeded hold the clock has reached: [{ref, teammate, at, by, src}] */
  team.assigned = () => Object.entries(assignAll()).map(([k, v]) => ({ ref: assignRef(k), ...v }))
    .filter((a) => a.ref && a.teammate && past(a.at)).map((a) => ({ ...a, src: ids((team.teammate(a.teammate) || {}).src, a.src) }));
  const saveKey = (ref, client) => `${normRef(ref)}|${client || ""}`;
  const saved = () => {
    const del = new Set((SG.store && SG.store.get("saved_del", [])) || []);
    const base = (T.saved || []).filter((s) => past(s.at)).map((s) => ({ ...s, ref: normRef(s.ref) }));
    const add = ((SG.store && SG.store.get("saved_add", [])) || []);
    const all = [...base, ...add].filter((s) => !del.has(saveKey(s.ref, s.client)));
    const seen = new Set();
    return all.filter((s) => { const k = saveKey(s.ref, s.client); if (seen.has(k)) return false; seen.add(k); return true; })
      .map((s) => ({ ...s, title: titleOf(s.ref), route: route(s.ref), client_name: (team.client(s.client) || {}).name || null }));
  };
  const save = (ref, clientId) => {
    const r = normRef(ref);
    const add = (SG.store.get("saved_add", []) || []).filter((s) => saveKey(s.ref, s.client) !== saveKey(r, clientId));
    add.push({ ref: r, client: clientId || null, by: (T.me || {}).id || null, at: iso(now()), src: "demo:saved-by-you" });
    SG.store.set("saved_add", add);
    SG.store.set("saved_del", (SG.store.get("saved_del", []) || []).filter((k) => k !== saveKey(r, clientId)));
    SG.emit && SG.emit("saved", { ref: r, client: clientId, saved: true });
    return true;
  };
  const unsave = (ref, clientId) => {
    const r = normRef(ref);
    SG.store.set("saved_add", (SG.store.get("saved_add", []) || []).filter((s) => saveKey(s.ref, s.client) !== saveKey(r, clientId)));
    const del = new Set(SG.store.get("saved_del", []) || []);
    del.add(saveKey(r, clientId));
    SG.store.set("saved_del", [...del]);
    SG.emit && SG.emit("saved", { ref: r, client: clientId, saved: false });
    return true;
  };
  const clientWeek = (clientId) => {
    const c = team.client(clientId);
    if (!c) return null;
    const WEEK_START = dayAt(weekDays()[0], "00:00:00");
    const refs = (c.follows || []).map(normRef);
    const evs = [];
    for (const r of refs) {
      const k = billKey(r);
      if (k) evs.push(...billEvents(k).filter((e) => ms(e.at) >= ms(WEEK_START) && e.kind !== "hearing_start" && e.kind !== "hearing_end").map((e) => ({ ...e, follow: r })));
      const cm = committeeRec(r);
      if (cm) evs.push(...(S.events || []).filter((e) => e.kind === "hearing_end" && past(e.at) && ms(e.at) >= ms(WEEK_START) && ((hearingRec(e.hearing) || {}).committee_ids || []).includes(cm.committee_id)).map((e) => ({ ...e, follow: r })));
    }
    evs.sort(byAt);
    const movedRefs = uniq(evs.map((e) => e.follow));
    return { client: c.id, name: c.name, from: WEEK_START, to: iso(now()), moved: movedRefs.length, count: evs.length, refs: movedRefs,
      events: evs.map((e) => ({ id: e.id, at: e.at, kind: e.kind, title: e.title, ...evEnd(e), ...(e.kind === "hearing_end" ? { hearing: e.hearing, met_room: (metRoom(e.hearing) || {}).text || null } : {}), follow: e.follow, src: ids(e.src) })),
      src: ids(c.src, evs.map((e) => e.src)) };
  };

  /* the generated paragraphs a client's report carries: what each followed bill does (and its identical twin), then the
     latest meeting of each followed committee this week; at most two sentences of 50 words or fewer each, never one
     whose record is dated after the clock. The same list Team's report draws (SG.lane.team.paras mirrors it). */
  const wordCount = (x) => String(x || "").split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
  const clientParas = (clientId) => {
    const c = team.client(clientId);
    if (!c) return [];
    const w = clientWeek(c.id) || { events: [] };
    const out = [], seen = new Set();
    const add = (g) => { if (g && !seen.has(g.id) && g.checked !== false) { seen.add(g.id); out.push(g); } };
    for (const r0 of c.follows || []) {
      const r = normRef(r0);
      if (/^bill:/.test(r)) {
        add(ask.summary(r));
        const k = billKey(r), tw = k && BILLS[k] && BILLS[k].twin;
        if (tw && BILLS[tw.bill]) add(ask.summary(billRef(tw.bill)));
      } else if (/^committee:/.test(r)) {
        const ends = (w.events || []).filter((e) => e.follow === r && e.kind === "hearing_end");
        const ev = ends[ends.length - 1];
        const h = ev && ids(ev.src).find((x) => /^hearing:/.test(x));
        if (h) add(ask.summary(h));
      }
    }
    const billFirst = (g) => (/^bill:/.test((g.from || [])[0] || "") ? 0 : 1);
    return out.map((g, i) => ({ g, i })).sort((a, b) => billFirst(a.g) - billFirst(b.g) || a.i - b.i).map(({ g }) => {
      const p = provOut(g.id) || {};
      if (p.as_of && !past(p.as_of)) return null;
      const sentences = (g.sentences || []).filter((x) => x && x.text && wordCount(x.text) <= 50).slice(0, 2);
      return sentences.length ? { key: g.id, title: p.title || "Summary", sentences: clone(sentences), src: ids(g.id), about: (g.from || [])[0] || null } : null;
    }).filter(Boolean);
  };
  /* one client's numbers, read alike by the sidebar, Team and the report (rule 15: a client shows one number).
     n = followed items that moved since the viewer's last visit, worded by `label` ("2 bills changed since Tue 8:40 AM", the phrasebook's client-number);
     fresh.events are those moves, newest first; week = the same count for the whole week; review = the report's
     generated paragraphs still to review (browser-only review marks, the same store Team writes). */
  /* the one wording of a client's number (rule 35): "2 bills changed since Tue 8:40 AM", "Nothing new this week" */
  const cnText = (n, refs, since, short) => {
    const noun = (refs || []).every((r) => /^bill:/.test(r)) ? (n === 1 ? "bill" : "bills") : n === 1 ? "item" : "items";
    if (short) return n ? `${n} ${noun} changed` : "Nothing new";
    return n ? `${n} ${noun} changed ${since}` : `Nothing new ${since}`;
  };
  const clientNumbers = (clientId) => {
    const c = team.client(clientId);
    if (!c) return null;
    const w = clientWeek(c.id);
    const ck = S.clock || {};
    const lc = SG.clock && Number.isFinite(SG.clock.lastChecked) ? SG.clock.lastChecked : ms(ck.last_checked);
    const since = Number.isFinite(lc) ? lc : null;
    const sinceSrc = ids(ck.last_checked_src || "demo:last-checked");
    const sinceLabel = since == null ? null : `${SG.time ? SG.time.day(since) : ""} ${clock(since)}`.trim();
    const fresh = since == null ? [] : (w.events || []).filter((e) => ms(e.at) > since);
    const refs = uniq(fresh.map((e) => e.follow));
    const freshSrc = ids(c.src, sinceSrc, fresh.map((e) => e.src));
    const label = since == null ? null : cnText(refs.length, refs, `since ${sinceLabel}`);
    const ps = clientParas(c.id);
    const marks = ((SG.store && SG.store.get("team_review", {})) || {})[c.id] || {};
    const exAll = (SG.store && SG.store.get("team_export", {})) || {};
    const done = ps.filter((p) => marks[p.key]).length, left = Math.max(0, ps.length - done), ready = done >= ps.length;
    const exported = Number.isFinite(exAll[c.id]) ? exAll[c.id] : null;
    return {
      client: c.id, name: c.name, short: c.short || c.name, as_of: iso(now()),
      n: since == null ? null : refs.length, label, src: freshSrc,
      fresh: { n: refs.length, refs, events: fresh.slice().reverse(), count: fresh.length, since: since == null ? null : iso(since), since_label: sinceLabel, since_src: sinceSrc, src: freshSrc },
      week: { n: w.moved, refs: w.refs, from: w.from, label: cnText(w.moved, w.refs, "this week"), src: ids(c.src, w.src) },
      review: { total: ps.length, done, left, ready, exported, keys: ps.map((p) => p.key),
        label: exported != null && ready ? `Exported ${clock(exported)}` : left ? `${left} to review` : "Ready to export", src: ids(c.src) },
    };
  };

  /* ---------- checked bill summaries (data/build/ask.json's generated records) ----------
     The app has no question answering: AI questions go through the MCP connection (#/connect). */
  const normQ = (q) => String(q || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  const ask = {
    get available() { return !!(A && (A.generated || []).length); },
    summary(ref) {
      if (!A) return null;
      const r = normRef(ref);
      const G = A.generated || [];
      const own = G.find((g) => (g.from || [])[0] === r);
      if (own) return own;
      /* an identical twin bill (operative text compared character for character) shares the twin's "what it does" record */
      const k = billKey(r), tw = k && BILLS[k] && BILLS[k].twin;
      const g = tw && tw.relation === "identical" && BILLS[tw.bill] ? G.find((x) => (x.from || [])[0] === billRef(tw.bill)) : null;
      if (g) return { ...clone(g), twin: { bill: tw.bill, ref: billRef(tw.bill), relation: tw.relation, src: ids(tw.src) }, src: ids(g.src || g.id, tw.src) };
      return G.find((x) => (x.from || []).includes(r)) || null;
    },
    /* One checked line for a bill, for a client report: { id, text, src, generated: true } or null.
       HB1001 (and its identical twin SB1): "Top rates drop to 3.7% for individuals from 2026 and 4.1% for corporations from 2027."
       src is the generated record and the bill text it was checked against; print it with the Generated mark. */
    short(ref) {
      if (!A) return null;
      const r = normRef(ref), k = billKey(r), tw = k && BILLS[k] && BILLS[k].twin;
      const want = [r, tw && tw.relation === "identical" && BILLS[tw.bill] ? billRef(tw.bill) : null].filter(Boolean);
      const g = (A.generated || []).find((x) => /-in-short$/.test(x.id) && want.some((w) => (x.from || []).includes(w)));
      return g ? { id: g.id, text: g.text, src: ids(g.id, g.from).filter((i) => P[i]), generated: true } : null;
    },
  };

  /* ---------- routes, titles, resolve ---------- */
  const route = (x) => {
    const r = typeof x === "object" && x ? (x.route || normRef(x)) : normRef(x);
    if (!r) return null;
    if (typeof r === "string" && r.startsWith("#/")) return r;
    let m;
    if ((m = r.match(/^count:([^:]+):([^:]+):([SH])$/))) return `#/count/${m[1]}:${m[2]}?chamber=${m[3]}`;
    if ((m = r.match(/^bill:([^:]+):(.+)$/))) return `#/bill/${m[1]}:${m[2]}`;
    if (/^(leg|portrait|snap):/.test(r)) { const l = legRec(r); return l ? `#/legislator/${l.slug}` : null; }
    if (/^(committee|roster):/.test(r)) { const c = committeeRec(r); return c ? `#/committee/${cMeta(c).slug}` : null; }
    if (/^sq-body:/.test(r)) { const b = bodyRec(r); return b ? `#/local/${slugify(b.name)}` : null; }
    if ((m = r.match(/^sq-meeting:(.+)$/))) return `#/local/meeting/${m[1]}`;
    if ((m = r.match(/^sq-item:(.+)$/))) return `#/local/item/${m[1]}`;
    if ((m = r.match(/^seg:([^:]+):(\d+)$/))) { const tx = txFor(m[1]); const s = tx && tx.segments.find((x) => x.idx === +m[2]); return `#/hearing/${m[1]}${s ? `?t=${Math.floor(s.start_ms / 1000)}` : ""}`; }
    if (/^(hearing|ev:hearing_start|ev:hearing_end):/.test(r)) { const h = hearingRec(r); return h ? `#/hearing/${h.hearing_id}` : null; }
    if ((m = r.match(/^moment:(.+)$/))) return `#/watch?m=${m[1]}`;
    if (/^vote:/.test(r)) { const v = voteRec(r); return v ? `#/bill/${SESSION}:${v.bill}?vote=${v.vote_id}` : null; }
    if ((m = r.match(/^(?:action|ev):([^:]+):([A-Z]+\d+):/))) return `#/bill/${m[1]}:${m[2]}`;
    if (/^demo:client-/.test(r)) return `#/report?client=${encodeURIComponent(r)}`;
    if (/^demo:teammate-/.test(r)) return "#/team";
    return null;
  };
  const resolve = (x) => {
    const r = normRef(x);
    if (!r) return null;
    if (/^count:/.test(r)) { const p = r.split(":"); return countObj(p[2], p[3]); }
    if (billKey(r) && /^bill:/.test(r)) return billObj(r);
    if (/^committee:/.test(r)) return db.committee(r);
    if (/^sq-body:/.test(r)) return db.local.body(r);
    if (/^sq-meeting:/.test(r)) return db.local.meeting(r);
    if (/^sq-item:/.test(r)) { const id = r.slice(8); for (const m of MEETINGS) { const it = (m.items || []).find((i) => i.id === id); if (it) return itemOut(it); } return null; }
    if (/^leg:/.test(r)) return personObj(r);
    if (/^hearing:/.test(r)) return db.hearing(r);
    if (/^moment:/.test(r)) return db.moment(r);
    if (/^vote:/.test(r)) return db.vote(r);
    if (/^seg:/.test(r)) { const [, h, i] = r.split(":"); const tx = txFor(h); const s = tx && tx.segments.find((x) => x.idx === +i); return s ? segOut(tx, s) : null; }
    if (/^demo:client-/.test(r)) return team.client(r);
    if (/^demo:teammate-/.test(r)) return team.teammate(r);
    return null;
  };
  const titleOf = (x) => {
    const r = normRef(x);
    if (!r) return null;
    /* a bill from another session has no bundle model here: its number, read off the ref, is still its name */
    if (/^bill:/.test(r)) return billKey(r) || (r.match(/^bill:[^:]+:([A-Z]+\d+)$/) || [])[1] || null;
    if (/^vote:/.test(r)) { const v = voteLite(r); return v ? `${v.bill} ${v.label.replace(/^P/, "p").replace(/^F/, "f")}` : null; }
    if (/^moment:/.test(r)) { const m = momentRec(r); return m ? `${speakerName(m)}, ${m.hearing_title}` : null; }
    if (/^committee:/.test(r)) { const c = committeeLite(r); return c ? c.short : null; }
    if (/^sq-body:/.test(r)) { const b = bodyRec(r); return b ? b.name : null; }
    if (/^sq-item:/.test(r)) { const id = r.slice(8); for (const m of MEETINGS) { const it = (m.items || []).find((i) => i.id === id); if (it) return it.decided_title || it.title || null; } return null; }
    if (/^leg:/.test(r)) { const l = legRec(r); return l ? nbName(l.display_name) : null; }
    if (/^hearing:/.test(r)) { const h = hearingRec(r); return h ? h.title_plain : null; }
    return r;
  };

  /* ---------- "Has anyone filed this?": a topic search over the bills' own words ----------
     The words come from the text the app ships (app/data/billtext/<session>/search.js, one file per session, written by
     scripts/build_billtext_all.py and loaded on the first text search) and the bundle bills' own versions. Each hit is
     one or two printed lines, verbatim, with their page and line; struck words show struck and are never matched.
     Sessions the app has no text for yet (2027 pre-files before their text is built) are asked of the platform's text
     search, and a hit there is kept only when the excerpt it returns holds the words. Resolves { available, hits, web }:
     available false means the text could not be read (offline, or the files are missing), never "no bill says this". */
  const TXT = { load: null, rows: null, at: null };
  const STOP = new Set("a an and are as at be by for from has have in is it its of on or that the this to was were will with any all bill act law state arkansas".split(" "));
  const DEL_A = "\u0001", DEL_B = "\u0002";
  const textTerms = (q) => {
    const words = String(q || "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9\- ]+/g, " ").split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w));
    return [...new Set(words)].slice(0, 6);
  };
  const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  /* a word matches itself and its plain endings ("teacher" finds "teachers", "salary" finds "salaries"), never a longer
     word that starts the same ("wage" does not find "wagers") */
  const termRe = (w) => {
    if (/\d/.test(w)) return new RegExp(`\\b${reEsc(w)}`, "i");
    let base = w, tail = "(?:s|es|ed|d|ing|er|ers)?";
    if (/ies$/.test(w) && w.length > 4) { base = w.slice(0, -3); tail = "(?:y|ies|ied)"; }
    else if (/[^aeiou]y$/.test(w) && w.length > 3) { base = w.slice(0, -1); tail = "(?:y|ies|ied)"; }
    else if (/s$/.test(w) && !/ss$/.test(w) && w.length > 3) base = w.slice(0, -1);
    return new RegExp(`\\b${reEsc(base)}${tail}\\b`, "i");
  };
  const loadSearchText = () => {
    if (TXT.load) return TXT.load;
    const sessions = [...new Set(Object.keys(window.__BILLTEXT_IDX__ || {}).map((k) => k.split(":")[0]))];
    TXT.load = Promise.all(sessions.map((s) => ((window.__BILLSEARCH__ || {})[s] ? true : SG.loadData(`data/billtext/${encodeURIComponent(s)}/search.js`, () => (window.__BILLSEARCH__ || {})[s]))))
      .then((oks) => {
        TXT.rows = null;
        /* a session that did not load is asked again on the next search */
        if (oks.some((x) => !x)) TXT.load = null;
        return { sessions: sessions.filter((s, i) => oks[i]), missing: sessions.filter((s, i) => !oks[i]) };
      });
    return TXT.load;
  };
  /* every searchable bill: its lines (as printed, struck words marked) and the same lines with struck words out */
  const textRows = () => {
    const BC = SG.lane && SG.lane.bills;
    const day = SG.time ? SG.time.ymd(SG.clock.now()) : null;
    if (TXT.rows && TXT.at === day) return TXT.rows;
    const rows = [];
    const shown = (b) => !!b && !!b.filed && (!day || b.filed <= day);
    const strip = (t) => t.replace(/\u0001[^\u0002]*\u0002/g, " ");
    const all = window.__BILLSEARCH__ || {};
    for (const s of Object.keys(all)) for (const id of Object.keys(all[s])) {
      const e = all[s][id], key = `${s}:${id}`;
      const b = BC && typeof BC.get === "function" ? BC.get(key) : null;
      if (!shown(b) || !e || !e.t || !P[e.s]) continue;
      const lines = e.t.split("\n");
      const live = lines.map(strip);
      rows.push({ key, b, src: e.s, refs: e.r.split(" "), lines, live, all: live.join("\n") });
    }
    /* the bundle's own bills: their latest version posted by the clock */
    const BL = SG.lane && SG.lane.bill;
    for (const id of Object.keys(window.__BILLTEXT__ || {})) {
      if (id.includes(":") || !BL || typeof BL.model !== "function" || typeof BL.pickVersion !== "function") continue;
      const b = BC && BC.get ? BC.get(id) : null;
      const m = b ? (() => { try { return BL.model(id); } catch (e) { return null; } })() : null;
      const v = m ? BL.pickVersion(m) : null;
      if (!shown(b) || !v || !v.available || !v.text || !Array.isArray(v.text.lines)) continue;
      const src = (v.src || []).find((x) => P[x]);
      if (!src) continue;
      const refs = [], lines = [];
      for (const ln of v.text.lines) {
        if (ln.n == null || !ln.t) continue;
        const t = ln.t.map((x) => (x[1] === "del" ? DEL_A + x[0] + DEL_B : x[0])).join("").replace(/\s+/g, " ").trim();
        if (!strip(t).trim()) continue;
        refs.push(`${ln.p}-${ln.n}`); lines.push(t);
      }
      const live = lines.map(strip);
      rows.push({ key: b.key, b, src, refs, lines, live, all: live.join("\n"), replay: true });
    }
    TXT.rows = rows; TXT.at = day;
    return rows;
  };
  /* a printed line as parts: [text, "del" | "hit" | null], the query's words marked where they are live */
  const lineParts = (line, res) => {
    const out = [];
    const live = (x) => {
      if (!x) return;
      const marks = [];
      for (const re of res) { const g = new RegExp(re.source, "gi"); let m; while ((m = g.exec(x))) { marks.push([m.index, m.index + m[0].length]); if (!m[0].length) g.lastIndex++; } }
      marks.sort((a, b) => a[0] - b[0]);
      let at = 0;
      for (const [a, z] of marks) { if (a < at) continue; if (a > at) out.push([x.slice(at, a), null]); out.push([x.slice(a, z), "hit"]); at = z; }
      if (at < x.length) out.push([x.slice(at), null]);
    };
    line.split(/(\u0001[^\u0002]*\u0002)/).forEach((p) => { if (p.startsWith(DEL_A)) out.push([p.slice(1, -1), "del"]); else live(p); });
    return out;
  };
  const searchLocalText = (q, limit) => {
    const terms = textTerms(q);
    if (!terms.length) return [];
    const res = terms.map(termRe);
    const phrase = terms.length > 1 ? new RegExp(res.map((re) => re.source).join("[^a-z0-9]+(?:[a-z0-9]+[^a-z0-9]+){0,2}"), "i") : null;
    const hits = [];
    for (const r of textRows()) {
      if (!res.every((re) => re.test(r.all))) continue;
      const n = r.live.length;
      const seen = new Array(terms.length).fill(false);
      const per = new Array(n);
      let count = 0;
      for (let i = 0; i < n; i++) {
        let mask = 0;
        for (let j = 0; j < res.length; j++) if (res[j].test(r.live[i])) { mask |= 1 << j; seen[j] = true; }
        per[i] = mask;
        if (mask) count++;
      }
      if (!seen.every(Boolean)) continue;
      /* the best place: two lines together holding the words as a phrase, else the most of the words. The words must
         sit together somewhere (three lines running hold all of them, or all but one of four or more), so a bill that
         only mentions each word in passing is not an answer */
      const bits = (x) => { let c = 0; while (x) { c += x & 1; x >>= 1; } return c; };
      const need = terms.length > 3 ? terms.length - 1 : terms.length;
      let bestScore = -1, bestAt = null;
      for (let i = 0; i < n; i++) {
        if (!per[i]) continue;
        const win = [i - 1, i, i + 1].filter((k) => k >= 0 && k < n && per[k]);
        const all = win.reduce((x, k) => x | per[k], 0);
        if (bits(all) < need) continue;
        /* the fewest lines that still hold the words */
        let at = win;
        if (bits(per[i]) >= bits(all)) at = [i];
        else if (i + 1 < n && bits(per[i] | per[i + 1]) >= bits(all)) at = [i, i + 1];
        else if (i > 0 && bits(per[i - 1] | per[i]) >= bits(all)) at = [i - 1, i];
        else at = [win[0]].concat(win.length > 1 ? [win[win.length - 1]] : []).filter((k, j, l) => l.indexOf(k) === j);
        if (at.length > 1) at = Array.from({ length: at[at.length - 1] - at[0] + 1 }, (_, j) => at[0] + j);
        const near = phrase && phrase.test(at.map((k) => r.live[k]).join(" "));
        const sc = (near ? 100 : 0) + bits(all) * 10 - (at.length - 1) * 3 + bits(per[i]);
        if (sc > bestScore) { bestScore = sc; bestAt = at; }
      }
      if (!bestAt) continue;
      const at = bestAt;
      hits.push({ key: r.key, b: r.b, src: r.src, score: bestScore + Math.min(count, 20), count,
        lines: at.map((i) => ({ at: r.refs[i], parts: lineParts(r.lines[i], res) })) });
    }
    hits.sort((a, b) => b.score - a.score || String(b.b.filed || "").localeCompare(String(a.b.filed || "")) || a.key.localeCompare(b.key));
    return hits.slice(0, limit);
  };
  /* the platform's text search, for sessions the app has no text for: each hit is a real bill and a real excerpt */
  const WEB_SESSIONS = ["2027R"];
  const webPut = (id, rec) => { const p = window.__PROV__ = window.__PROV__ || {}; if (!p[id]) p[id] = rec; return id; };
  const searchWebText = async (q, have, limit) => {
    const PL = SG.platform;
    if (!PL || typeof PL.get !== "function" || (PL.available && !PL.available())) return { available: false, hits: [] };
    const terms = textTerms(q);
    if (!terms.length) return { available: true, hits: [] };
    const res = terms.map(termRe);
    const BC = SG.lane && SG.lane.bills;
    const sessions = WEB_SESSIONS.filter((s) => !have.includes(s));
    if (!sessions.length) return { available: true, hits: [] };
    const out = [];
    let ok = false;
    for (const s of sessions) {
      const path = `/search/semantic?q=${encodeURIComponent(String(q).slice(0, 200))}&session_code=${encodeURIComponent(s)}&limit=20`;
      const r = await PL.get(path, { anonymous: true });
      if (!r.ok || !r.body || !Array.isArray(r.body.hits)) continue;
      ok = true;
      const pulled = new Date().toISOString().replace(/\.\d+Z$/, "Z");
      for (const h of r.body.hits) {
        if (h.matched_on !== "version_text" || !h.snippet) continue;
        const flat = String(h.snippet).replace(/\s+/g, " ").trim();
        if (!res.every((re) => re.test(flat))) continue;
        const key = `${h.session_code}:${h.bill_id}`;
        const b = BC && BC.get ? BC.get(key) : null;
        if (!b) continue;
        /* the words around the first match, cut at word edges */
        const m0 = res.map((re) => flat.search(re)).filter((i) => i >= 0).sort((a, b) => a - b)[0] || 0;
        let a = Math.max(0, m0 - 90), z = Math.min(flat.length, m0 + 150);
        if (a > 0) a = flat.indexOf(" ", a) + 1;
        if (z < flat.length) z = flat.lastIndexOf(" ", z);
        const id = webPut(`bill-text-search:${key}`, { kind: "record", title: `${b.id} (${h.session_code}) bill text, as the StateGov platform's text search returns it`,
          tool: "platform-api GET /api/search/semantic", url: b.pdf || `https://www.arkleg.state.ar.us/Home/FTPDocument?path=${encodeURIComponent(`/Bills/${s}/Public/${h.bill_id}.pdf`)}`, pulled_at: pulled });
        out.push({ key, b, src: id, web: true, cut: [a > 0, z < flat.length], lines: [{ at: null, parts: lineParts(flat.slice(a, z), res) }] });
        if (out.length >= limit) break;
      }
    }
    return { available: ok, hits: out };
  };
  /* ---------- typo tolerance ----------
     A word the record never uses is corrected to the closest word it does use, so "anesthesioligist" still finds the
     anesthesiologist bills. The rules: no edits for words of 4 characters or fewer or with a digit (abbreviations and
     bill numbers stay exact), one edit up to 8 characters, two beyond; a swap of neighbors counts as one edit. Ties go
     to fewer edits, then the more common word, then alphabetical order. A vocabulary is built once per word list, so a
     correction scans the distinct words, never the bills. Callers correct only after the typed words matched nothing. */
  const typoBudget = (w) => (w.length <= 4 || /\d/.test(w) ? 0 : w.length <= 8 ? 1 : 2);
  const editsWithin = (a, b, max) => {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > max) return null;
    let before = [];
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let best = i;
      for (let j = 1; j <= b.length; j++) {
        let cell = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cell = Math.min(cell, before[j - 2] + 1);
        cur[j] = cell;
        if (cell < best) best = cell;
      }
      if (best > max) return null;
      before = prev;
      prev = cur;
    }
    return prev[b.length] <= max ? prev[b.length] : null;
  };
  /* counts: each distinct lowercase letter word of 3 or more characters and its count; byLength: the same words by length */
  const vocabFrom = (counts) => {
    const byLength = new Map();
    for (const w of [...counts.keys()].sort()) { if (!byLength.has(w.length)) byLength.set(w.length, []); byLength.get(w.length).push(w); }
    return { counts, byLength };
  };
  const vocabularyOf = (texts) => {
    const counts = new Map();
    for (const t of texts) for (const w of String(t || "").toLowerCase().match(/[a-z]+/g) || []) if (w.length >= 3) counts.set(w, (counts.get(w) || 0) + 1);
    return vocabFrom(counts);
  };
  /* a typed word some vocabulary word contains is known: the Bills list matches inside words */
  const inVocab = (w, vocab) => {
    if (vocab.counts.has(w)) return true;
    for (const [n, list] of vocab.byLength) if (n > w.length && list.some((x) => x.includes(w))) return true;
    return false;
  };
  const correctWord = (word, vocab) => {
    const typed = String(word || "").toLowerCase();
    const max = typoBudget(typed);
    if (!max || !/^[a-z]+$/.test(typed) || inVocab(typed, vocab)) return null;
    let best = null;
    for (let n = typed.length - max; n <= typed.length + max; n++) {
      for (const c of vocab.byLength.get(n) || []) {
        const d = editsWithin(typed, c, max);
        if (d === null) continue;
        const count = vocab.counts.get(c) || 0;
        if (!best || d < best.d || (d === best.d && count > best.count)) best = { word: c, d, count };
      }
    }
    return best ? best.word : null;
  };
  /* the query with each unknown word corrected, or null when no word changed */
  const correctQuery = (q, vocab) => {
    let changed = false;
    const out = String(q || "").trim().split(/\s+/).filter(Boolean).map((w) => {
      const f = correctWord(w, vocab);
      if (f === null) return w;
      changed = true;
      return f;
    });
    return changed ? out.join(" ") : null;
  };
  /* the bill text's words: only words two or more bills use, so one bill's own misprint is never offered as the fix */
  const textVocab = () => {
    const rows = textRows();
    if (TXT.vocab && TXT.vocabRows === rows) return TXT.vocab;
    const docs = new Map();
    for (const r of rows) for (const w of new Set(r.all.toLowerCase().match(/[a-z]{3,}/g) || [])) docs.set(w, (docs.get(w) || 0) + 1);
    for (const [w, n] of docs) if (n < 2) docs.delete(w);
    TXT.vocab = vocabFrom(docs);
    TXT.vocabRows = rows;
    return TXT.vocab;
  };
  /* fix: when the typed words are in no bill's text, search again with the closest words the text does use; the result
     then carries correctedQuery, so the page can say what it searched for */
  const searchText = async (q, { limit = 30, web = true, fix = false } = {}) => {
    const terms = textTerms(q);
    if (!terms.length) return { available: true, hits: [], web: { available: true, hits: [] } };
    const got = await loadSearchText();
    const hasLocal = !!(got.sessions.length || Object.keys(window.__BILLTEXT__ || {}).length);
    let local = hasLocal ? searchLocalText(q, limit) : [];
    let corrected = null;
    if (fix && hasLocal && !local.length) {
      const c = correctQuery(q, textVocab());
      const again = c ? searchLocalText(c, limit) : [];
      if (again.length) { local = again; corrected = c; }
    }
    const available = got.sessions.length > 0 || !Object.keys(window.__BILLTEXT_IDX__ || {}).length;
    const w = web ? await searchWebText(corrected || q, got.sessions, 12) : { available: false, hits: [] };
    const seen = new Set(local.map((h) => h.key));
    const out = { available, hits: local, terms: corrected ? textTerms(corrected) : terms, web: { available: w.available, hits: w.hits.filter((h) => !seen.has(h.key)) } };
    if (corrected) out.correctedQuery = corrected;
    return out;
  };

  /* the printed line ("2-14") where a passage of a bill's text starts: the platform's search returns its own copy of the
     text (from the same ArkLeg PDF), so the passage is found by a run of eight of its words, tried from each of its first
     40 words, that occurs once in the app's lines. Null when the app has no text for the bill or no run is found once */
  const textLine = async (key, passage) => {
    const toks = String(passage || "").toLowerCase().match(/[a-z0-9]+/g) || [];
    if (toks.length < 4) return null;
    await loadSearchText();
    const r = textRows().find((x) => x.key === key);
    if (!r) return null;
    const flat = [], at = [];
    r.live.forEach((ln, i) => { for (const w of ln.toLowerCase().match(/[a-z0-9]+/g) || []) { flat.push(w); at.push(i); } });
    const RUN = 8;
    for (let from = 0; from + Math.min(RUN, toks.length) <= toks.length && from < 40; from++) {
      const need = toks.slice(from, from + RUN);
      let hit = -1, n = 0;
      for (let i = 0; i + need.length <= flat.length && n < 2; i++) {
        let k = 0;
        while (k < need.length && flat[i + k] === need[k]) k++;
        if (k === need.length) { hit = i; n++; }
      }
      if (n === 1) return r.refs[at[hit]] || null;
    }
    return null;
  };

  /* ---------- Arkansas Code sections a bill touches (F-124, platform B-09) ----------
     The platform reads each bill's text for the Arkansas Code sections it cites and ships them on the bill record as
     bill.code_citations: [{title, chapter, section, action_verb, src}] (or in state.code_citations with a bill_id).
     Until a bill carries them, the app reads the same citations from the text it already holds (never fetching any):
     "Arkansas Code § 26-51-201", "A.C.A. § 6-18-713", "§§ 6-60-214 and 6-60-205", "Arkansas Code Title 6, Chapter 18".
     A citation in a SECTION's opening sentence takes that sentence's verb ("is amended" amends, "is amended to add"
     adds, "is repealed" repeals, "is enacted" enacts); one anywhere else is cited with no verb. Struck words are never
     read. Every citation carries the source it was read from; a bill that cites none has none. */
  const ACA_TITLES = 28;
  const CODE_RE = /(§§?\s*|\bA\.\s?C\.\s?A\.\s*(?:§§?\s*)?|\bArk(?:ansas|\.)\s+Code(?:\s+Ann(?:otated|\.))?(?:\s+of\s+1987)?\s*(?:§§?\s*)?|\bSections?\s+)?\b(\d{1,2})-(\d{1,3})-(\d{1,4})(?![\d])(?!-\d)/g;
  const CODE_TC_RE = /\bArk(?:ansas|\.)\s+Code(?:\s+Ann(?:otated|\.))?,?\s+Title\s+(\d{1,2}),?\s+Chapter\s+(\d{1,3})\b/g;
  const CODE_VERBS = [[/\b(?:is|are)\s+(?:hereby\s+)?repealed\b/i, "repeals"], [/\bamended\s+to\s+add\b|\bamended\s+by\s+adding\b/i, "adds"],
    [/\bamended\b/i, "amends"], [/\b(?:is|are)\s+(?:hereby\s+)?(?:enacted|created)\b/i, "enacts"]];
  const CODE_VERB_OK = new Set(["amends", "enacts", "repeals", "adds"]);
  const codePart = (x) => { const s = String(x == null ? "" : x).trim(); return /^[1-9]\d{0,3}$/.test(s) ? s : null; };
  const codeOut = (t, ch, sec, verb, src, from) => {
    const key = sec ? `${t}-${ch}-${sec}` : `${t}-${ch}`;
    return { title: t, chapter: ch, section: sec || null, action_verb: verb || null, key, q: key,
      cite: sec ? `§ ${key}` : `Title ${t}, Chapter ${ch}`, src: ids(src), from };
  };
  const codeVerb = (s) => { for (const [re, v] of CODE_VERBS) if (re.test(s)) return v; return null; };
  /* the citations in one run of text ("text" lines joined by newlines). bare: a bare 26-51-201 counts only in a text that
     also cites the Code by name or by §, so a date or a phone number in a bill that cites nothing is never read as one */
  const codeScan = (text, src, from, o = {}) => {
    const out = [];
    const s = String(text || "");
    if (!s) return out;
    const named = /§|\bA\.\s?C\.\s?A\.|\bArk(?:ansas|\.)\s+Code\b/.test(s);
    /* each SECTION's opening sentence, to its first colon or full stop (the stop after "A.C.A." is not one) */
    const heads = [];
    const sre = /(^|\n)\s*SECTION\s+\d+[A-Z]?\.\s/g;
    let m;
    while ((m = sre.exec(s))) {
      const at = m.index + m[0].length;
      const rest = s.slice(at, at + 1200);
      const end = rest.search(/:|(?<![A-Z])\.(?=\s|$)/);
      const head = end < 0 ? rest : rest.slice(0, end);
      heads.push({ from: m.index, to: at + head.length, verb: codeVerb(head), next: s.length });
      if (heads.length > 1) heads[heads.length - 2].next = m.index;
    }
    const verbAt = (i, len) => {
      const h = heads.filter((x) => x.from <= i && i < x.next).pop();
      if (!h) return null;
      if (i < h.to) return h.verb;
      /* a new or amended section's own heading in the body ("6-18-713. Duty to report.") takes its SECTION's verb */
      const lineStart = s.lastIndexOf("\n", i - 1) + 1;
      return !s.slice(lineStart, i).trim() && /^\.\s/.test(s.slice(i + len, i + len + 2)) ? h.verb : null;
    };
    CODE_RE.lastIndex = 0;
    while ((m = CODE_RE.exec(s))) {
      const pre = m[1];
      if (!pre && !named && !o.bare) continue;
      const t = codePart(m[2]), ch = codePart(m[3]), sec = codePart(m[4]);
      if (!t || !ch || !sec || +t > ACA_TITLES) continue;
      out.push(codeOut(t, ch, sec, verbAt(m.index + (pre ? pre.length : 0), m[0].length - (pre ? pre.length : 0)), src, from));
    }
    CODE_TC_RE.lastIndex = 0;
    while ((m = CODE_TC_RE.exec(s))) {
      const t = codePart(m[1]), ch = codePart(m[2]);
      if (!t || !ch || +t > ACA_TITLES) continue;
      const h = heads.filter((x) => x.from <= m.index && m.index < x.to).pop();
      out.push(codeOut(t, ch, null, h ? h.verb : null, src, from));
    }
    return out;
  };
  /* one entry per section (or chapter); a later citation of the same one adds its source, and its verb when the first
     had none. Sections the bill acts on come first, in the bill's order, then the ones it only cites */
  const codeMerge = (list) => {
    const by = new Map();
    for (const c of list) {
      const k = c.key;
      const was = by.get(k);
      if (!was) { by.set(k, { ...c, src: ids(c.src) }); continue; }
      if (!was.action_verb && c.action_verb) was.action_verb = c.action_verb;
      was.src = ids(was.src, c.src);
    }
    const all = [...by.values()];
    return [...all.filter((c) => c.action_verb), ...all.filter((c) => !c.action_verb)];
  };

  /* a bill in any session: "HB1001", "bill:2026F:HB1103", "2026F:HB1103", a SG.db.bill or a Bills catalog record */
  const codeBill = (x) => {
    if (!x) return null;
    const rec = typeof x === "object" ? x : null;
    let s = null;
    if (rec) {
      if (rec.key && String(rec.key).includes(":")) s = String(rec.key);
      else if (rec.ref && /^bill:/.test(rec.ref)) s = String(rec.ref).replace(/^bill:/, "");
      else { const k = billKey(rec); if (k) s = `${SESSION}:${k}`; }
    } else s = String(x).replace(/^bill:/, "").trim();
    if (!s) return null;
    if (!s.includes(":")) { const k = billKey(s); if (!k) return null; s = `${SESSION}:${k}`; }
    const [session, raw] = s.split(":");
    const id = String(raw || "").toUpperCase().replace(/\s+/g, "");
    if (!session || !id) return null;
    const key = `${session}:${id}`;
    const BC = SG.lane && SG.lane.bills;
    let cat = null;
    try { cat = BC && typeof BC.get === "function" ? BC.get(key) : null; } catch (e) { cat = null; }
    const replay = sameSession(session) && BILLS[id] ? id : null;
    if (!replay && !cat && !rec) return null;
    return { key, session, id, replay, cat, rec, ref: `bill:${key}` };
  };
  const codeBillSrc = (c) => {
    const cand = [c.cat && c.cat.src, c.replay ? (BILLS[c.replay] || {}).src : null, c.ref].flat().filter(Boolean);
    return cand.find((i) => P[i]) || cand[0] || c.ref;
  };
  const DEL_RUN = /\u0001[^\u0002]*\u0002/g;
  const textOfLine = (ln) => {
    if (!ln) return "";
    if (ln.t) return ln.t.filter((x) => x[1] !== "del").map((x) => x[0]).join("");
    if (ln.c && ln.m !== "del") return ln.c.map((x) => x[1]).join(" ");
    return "";
  };
  /* SG.db.billText(bill): the text of a bill the app already holds, its latest version the clock has reached:
     { key, src, lines, title }. lines are the printed lines with struck words left out. Null when the app holds none
     yet (the bundle's own bills ship theirs; another session's loads with its page or the first text search) */
  const billText = (x) => {
    const c = codeBill(x);
    if (!c) return null;
    const BT = window.__BILLTEXT__ || {};
    const fromVer = (v) => (v && Array.isArray(v.lines) ? { key: c.key, src: v.src && P[v.src] ? v.src : codeBillSrc(c), lines: v.lines.map(textOfLine).filter((t) => t.trim()),
      title: v.front ? [v.front.title, v.front.subtitle].filter(Boolean).join("\n") : "" } : null);
    if (c.replay && BT[c.replay]) {
      const vs = BT[c.replay].versions || {};
      const rec = (BILLS[c.replay].versions || []).filter((v) => past(v.available_from || dayAt(v.filed_date, "00:00:00")) && vs[String(v.doc_id)])
        .sort((a, b) => String(a.filed_date).localeCompare(String(b.filed_date)) || a.doc_id - b.doc_id);
      const v = rec.length ? vs[String(rec[rec.length - 1].doc_id)] : null;
      if (v) return fromVer(v);
    }
    if (BT[c.key]) {
      const vs = BT[c.key].versions || {};
      const v = vs.latest || vs[Object.keys(vs).pop()];
      if (v) return fromVer(v);
    }
    const e = ((window.__BILLSEARCH__ || {})[c.session] || {})[c.id];
    if (e && e.t) return { key: c.key, src: P[e.s] ? e.s : codeBillSrc(c), lines: String(e.t).replace(DEL_RUN, " ").split("\n").filter((t) => t.trim()), title: "" };
    return null;
  };
  const CODE_CACHE = new Map();
  /* SG.db.codeCitations(bill): the Arkansas Code sections the bill touches, [{title, chapter, section, action_verb, key,
     cite, q, src, from}]: the platform's own (from "record") when the bill carries them, else read from its text
     ("text") and its official title ("title"). [] for a bill that cites none or whose text the app does not hold yet */
  const codeCitations = (x) => {
    const c = codeBill(x);
    if (!c) return [];
    const recs = [c.rec, c.cat, c.replay ? BILLS[c.replay] : null].filter(Boolean);
    let given = recs.map((r) => r.code_citations).find((a) => Array.isArray(a) && a.length);
    if (!given) {
      const rows = (S.code_citations || []).filter((r) => r && r.bill_id && (codeBill(r.bill_id) || {}).key === c.key);
      if (rows.length) given = rows;
    }
    if (given) {
      return codeMerge(given.map((r) => {
        const t = codePart(r.title), ch = codePart(r.chapter), sec = r.section == null || r.section === "" ? null : codePart(r.section);
        if (!t || !ch || +t > ACA_TITLES || (r.section != null && r.section !== "" && !sec)) return null;
        const v = String(r.action_verb || "").toLowerCase();
        const src = ids(r.src).filter((i) => P[i]);
        return codeOut(t, ch, sec, CODE_VERB_OK.has(v) ? v : null, src.length ? src : codeBillSrc(c), "record");
      }).filter(Boolean));
    }
    const tx = billText(c.key);
    const head = recs.map((r) => [r.title_official, r.subtitle, r.title].filter(Boolean).join("\n")).join("\n");
    const sig = `${tx ? tx.src : ""}|${tx ? tx.lines.length : 0}|${head.length}`;
    const hit = CODE_CACHE.get(c.key);
    if (hit && hit.sig === sig) return hit.list.map((x) => ({ ...x, src: x.src.slice() }));
    const bsrc = codeBillSrc(c);
    const list = codeMerge([
      ...(tx ? codeScan(tx.lines.join("\n"), tx.src, "text") : []),
      ...(tx && tx.title ? codeScan(tx.title, tx.src, "title") : []),
      ...codeScan(head, bsrc, "title"),
    ]);
    CODE_CACHE.set(c.key, { sig, list });
    return list.map((x) => ({ ...x, src: x.src.slice() }));
  };
  const stakeholderKinds = ["witness", "lobbyist", "principal", "association", "agency", "university"];
  const byStakeholderKind = (a, b) => stakeholderKinds.indexOf(a.kind) - stakeholderKinds.indexOf(b.kind);
  function stakeholderRow(row, ownerSrc) {
    const name = trimmed(row?.name), kind = trimmed(row?.kind)?.toLowerCase();
    if (!name || !stakeholderKinds.includes(kind)) return null;
    const via = trimmed(row.matched_via)?.toLowerCase();
    const source = ids(row.src).filter(id => P[id]);
    return { name, kind, matched_via: ["code", "subject", "witness", "registry"].includes(via) ? via :
      row.citation ? "code" : row.subject ? "subject" : kind === "witness" ? "witness" : "registry",
      citation: trimmed(row.citation), subject: trimmed(row.subject), committee: trimmed(row.committee),
      clients: Array.isArray(row.clients) ? uniq(row.clients.map(trimmed).filter(Boolean)) : [],
      src: source.length ? source : ownerSrc };
  }

  function hearingWitnesses(ref) {
    if (!ref) return [];
    const rows = [];
    for (const m of MOMENTS) {
      if (m.speaker_legislator_id || !m.speaker_name || !/^confirmed/.test(m.speaker_status) ||
          legRec(slugify(m.speaker_name)) || !mBills(m).refs.includes(ref) || !mDone(m)) continue;
      const h = hearingRec(m.hearing_id);
      if (h?.committee_ids?.length) rows.push({ name: m.speaker_name, kind: "witness", matched_via: "witness",
        committee: h.title_plain, src: ids(h.id, m.id, m.speaker_src).filter(id => P[id]) });
    }
    for (const h of HEARINGS) {
      if (!h.committee_ids?.length) continue;
      const refs = uniq((h.bills || []).map(b => String(b).startsWith("bill:") ? b :
        "bill:" + (String(b).includes(":") ? b : (h.session_code || SESSION) + ":" + b)));
      if (!refs.includes(ref)) continue;
      const tx = txFor(h.hearing_id);
      for (const s of tx?.segments || []) {
        const v = s.voice;
        if (!v?.name || v.leg || s.speaker_legislator_id || legRec(slugify(v.name)) || !past(ms(s.at) + s.end_ms - s.start_ms)) continue;
        // Speaker ID alone can be tentative. Accept a confirmed voice or a recorded self-introduction.
        if (!v.verified && !("-" + slugify(s.text) + "-").includes("-my-name-is-" + slugify(v.name) + "-")) continue;
        if (refs.length > 1 && !(window.__FEED__?.pointers || []).some(p => p.hearing_id === h.hearing_id &&
          p.kind === "testimony" && p.bills?.includes(ref) && p.start_ms < s.end_ms && p.end_ms > s.start_ms)) continue;
        rows.push({ name: v.name, kind: "witness", matched_via: "witness", committee: h.title_plain,
          src: ids(h.id, `seg:${h.hearing_id}:${s.idx}`, tx.voice_src).filter(id => P[id]) });
      }
    }
    return rows;
  }

  function impactedStakeholders(record) {
    if (!record) return [];
    const draft = typeof record === "object" && ("rev" in record || "target" in record || "billKey" in record);
    const bill = codeBill(draft ? record.billKey : record);
    const own = typeof record === "object" ? record : bill?.cat || BILLS[bill?.replay];
    const ownerSrc = ids(own?.src, own?.source, draft ? (P["draft:" + record.id] ? "draft:" + record.id : "setting:drafts") : bill?.ref).filter(id => P[id]);
    const records = draft ? [own] : [own, bill?.cat, BILLS[bill?.replay]];
    const given = records.find(r => Array.isArray(r?.impacted_stakeholders));
    if (given) return given.impacted_stakeholders.map(row => stakeholderRow(row, ownerSrc)).filter(Boolean).sort(byStakeholderKind);

    const rows = hearingWitnesses(bill?.ref);
    const byName = new Map();
    for (const raw of rows) {
      const row = stakeholderRow(raw, ownerSrc);
      if (!row) continue;
      const key = row.kind + ":" + row.name.toLowerCase();
      const prev = byName.get(key);
      if (!prev) byName.set(key, row);
      else if (row.clients.length) prev.clients = uniq([...prev.clients, ...row.clients]);
    }
    return [...byName.values()].sort(byStakeholderKind);
  }

  /* SG.db.codeQuery(q): a search that names the Code, or null. "Title 26", "26-51", "Title 26, Chapter 51",
     "§ 26-51-201", "A.C.A. 26-51-201", "Ark. Code Ann. § 19-11-265", "19-11-265(a)(2)" */
  const codeQuery = (q) => {
    let s = String(q || "").replace(/\u00a0/g, " ").trim();
    if (!s || s.length > 60) return null;
    s = s.replace(/^(?:A\.?\s?C\.?\s?A\.?|Ark(?:ansas|\.)?\s+Code(?:\s+Ann(?:otated|\.)?)?)\s*,?\s*/i, "").replace(/^(?:§+|Sections?\b|Sec\.)\s*/i, "").trim();
    let m = /^(\d{1,2})-(\d{1,3})-(\d{1,4})(?:\([0-9a-z]{1,4}\))*$/i.exec(s);
    const out = (t, ch, sec) => {
      const T = codePart(t), C = ch == null ? null : codePart(ch), X = sec == null ? null : codePart(sec);
      if (!T || +T > ACA_TITLES || (ch != null && !C) || (sec != null && !X)) return null;
      return { title: T, chapter: C, section: X, key: X ? `${T}-${C}-${X}` : C ? `${T}-${C}` : T,
        label: X ? `§ ${T}-${C}-${X}` : C ? `Title ${T}, Chapter ${C}` : `Title ${T}` };
    };
    if (m) return out(m[1], m[2], m[3]);
    if ((m = /^(\d{1,2})-(\d{1,3})$/.exec(s))) return out(m[1], m[2], null);
    if ((m = /^Title\s+(\d{1,2})(?:\s*,?\s*(?:Chapter|Ch\.?)\s*(\d{1,3}))?(?:\s*,?\s*Subchapter\s+\d{1,3})?$/i.exec(s))) return out(m[1], m[2] == null ? null : m[2], null);
    return null;
  };
  const codeMatch = (Q, c) => c.title === Q.title && (!Q.chapter || c.chapter === Q.chapter) && (!Q.section || c.section === Q.section);
  /* SG.db.billsByCode(q): the bills a reader can open whose citations match a Code query, the bundle's own bills first:
     [{key, ref, id, session, route, title, title_src, src, cites}] (cites: the matching citations). [] when q names no
     section */
  const billsByCode = (q) => {
    const Q = typeof q === "object" && q && q.title ? q : codeQuery(q);
    if (!Q) return [];
    const BC = SG.lane && SG.lane.bills;
    const hides = (code) => (typeof SG.hidesSession === "function" ? SG.hidesSession(code) : false);
    const keys = new Map();
    for (const k of Object.keys(BILLS)) if (!hides(SESSION)) keys.set(`${SESSION}:${k}`, null);
    let cat = [];
    try { cat = BC && typeof BC.now === "function" ? BC.now() : []; } catch (e) { cat = []; }
    for (const b of cat || []) if (b && b.key && !keys.has(b.key)) keys.set(b.key, b);
    /* the bills whose text the app holds from earlier sessions (the text search lists the same ones): kept when their
       page opens (SG.lane.bills.shown) and the reader has not hidden their session */
    const day = SG.time ? SG.time.ymd(now()) : null;
    const held = [...Object.keys(window.__BILLTEXT_IDX__ || {}), ...Object.entries(window.__BILLSEARCH__ || {}).flatMap(([s, o]) => Object.keys(o || {}).map((id) => `${s}:${id}`))];
    for (const key of held) {
      if (keys.has(key)) continue;
      let b = null;
      try { b = BC && typeof BC.get === "function" ? BC.get(key) : null; } catch (e) { b = null; }
      if (!b || !b.filed || (day && b.filed > day) || hides(b.session)) continue;
      let ok = false;
      try { ok = typeof BC.shown === "function" ? !!BC.shown(b) : BC.all().includes(b); } catch (e) { ok = false; }
      if (ok) keys.set(key, b);
    }
    const out = [];
    for (const [key, b] of keys) {
      const cites = codeCitations(b || key).filter((c) => codeMatch(Q, c));
      if (!cites.length) continue;
      const c = codeBill(b || key);
      const rb = c.replay ? BILLS[c.replay] : null;
      const route = c.replay ? `#/bill/${c.replay}` : `#/bill/${c.key}`;
      const title = (c.cat && c.cat.title) || (rb && (rb.title_plain || rb.subtitle)) || "";
      const tsrc = codeBillSrc(c);
      out.push({ key: c.key, ref: c.ref, id: c.id, session: c.session, route, title, title_src: tsrc, src: ids(tsrc, cites.map((x) => x.src)), cites, replay: !!c.replay });
    }
    return out.sort((a, b) => (b.replay - a.replay) || b.session.localeCompare(a.session) || a.id.localeCompare(b.id, undefined, { numeric: true }));
  };
  /* the other sessions' text, for a Code search over every bill: true once it is in (the text search loads the same) */
  const codeIndexReady = () => {
    const want = [...new Set(Object.keys(window.__BILLTEXT_IDX__ || {}).map((k) => k.split(":")[0]))];
    return want.every((s) => !!(window.__BILLSEARCH__ || {})[s]);
  };
  const codeIndexLoad = () => (codeIndexReady() ? Promise.resolve(true) : loadSearchText().then((r) => !!r && !(r.missing || []).length));

  /* ---------- search ---------- */
  let INDEX = null;
  const buildIndex = () => {
    const ix = [];
    for (const k of Object.keys(BILLS)) { const b = BILLS[k]; ix.push({ type: "bill", key: [k, k.replace(/(\D+)(\d+)/, "$1 $2"), b.title_plain, b.subtitle].join(" | "), title: k, sub: b.title_plain, ref: b.id, route: `#/bill/${SESSION}:${k}`, src: [b.id], ses: SESSION }); }
    for (const l of LEG) ix.push({ type: "person", key: [l.full_name, l.display_name, l.last_name, l.district_label].join(" | "), title: nbName(l.display_name), sub: l.district_label, ref: "leg:" + l.id, route: `#/legislator/${l.slug}`, src: ["leg:" + l.id], portrait: portraitOf(l, "thumb") });
    for (const c of COMMITTEES) { const m = cMeta(c); ix.push({ type: "committee", key: [m.short, c.name_plain, c.name].join(" | "), title: m.short, sub: `${CH[c.chamber] || "Joint"} committee`, ref: c.id, route: `#/committee/${m.slug}`, src: ids(c.src) }); }
    for (const b of BODIES) ix.push({ type: "local", key: [b.name, b.government, b.kind].join(" | "), title: b.name, sub: b.government, ref: b.src, route: `#/local/${slugify(b.name)}`, src: ids(b.src) });
    for (const m of MEETINGS) for (const it of m.items || []) if (it.kind !== "housekeeping") ix.push({ type: "local-item", key: [it.decided_title || it.title, m.body].join(" | "), title: it.decided_title || it.title, title_src: ids(it.decided_title ? it.decided_title_src || it.src : it.title_src || it.src).filter((i) => P[i]), sub: `${m.body}, ${m.date}`, ref: ids(it.src)[0], route: `#/local/item/${it.id}`, src: ids(it.src, it.decided_title ? it.decided_title_src : it.title_src).filter((i) => P[i]), when: meetingWhen(m) });
    INDEX = ix;
    return ix;
  };
  const search = (q, { limit = 20 } = {}) => {
    const nq = normQ(q);
    if (!nq) return [];
    const ix = INDEX || buildIndex();
    const qw = nq.split(" ");
    const score = (key) => {
      const k = normQ(key);
      if (!k) return 0;
      if (String(key).split(" | ").some((p) => normQ(p) === nq)) return 100;
      const parts = k.split(" ");
      let s = 0;
      for (const w of qw) {
        if (parts.includes(w)) s += 30;
        else if (parts.some((p) => p.startsWith(w))) s += 20;
        else if (k.includes(w)) s += 8;
        else return 0;
      }
      return s;
    };
    const dyn = [];
    for (const h of HEARINGS) if (hStatus(h) !== "upcoming") dyn.push({ type: "hearing", key: [h.title_plain, hShort(h), h.date].join(" | "), title: hShort(h), sub: SG.time ? SG.time.date(h.t0.at) : h.date, ref: h.id, route: `#/hearing/${h.hearing_id}`, src: ids(h.src) });
    for (const m of MOMENTS) if (mDone(m)) dyn.push({ type: "moment", key: [speakerName(m), m.speaker_name, m.caption].join(" | "), title: speakerName(m), title_src: ids(m.speaker_legislator_id ? "leg:" + m.speaker_legislator_id : null, m.speaker_src).filter((i) => P[i]), sub: excerptOf(m), ref: m.id, route: `#/watch?m=${m.id.replace(/^moment:/, "")}`, src: ids(m.src, m.speaker_legislator_id ? "leg:" + m.speaker_legislator_id : null).filter((i) => P[i] && !/^gen:/.test(i)), weight: -5 });
    /* the catalog's other sessions (components/bills.js): a bill number exists once per session, so the row names its
       session, and the newest session's bill comes first when a number is typed */
    const BC = SG.lane && SG.lane.bills;
    if (BC && typeof BC.all === "function") for (const b of BC.all()) {
      if (b.session === SESSION) continue;
      const ses = BC.session(b.session);
      dyn.push({ type: "bill", key: [b.id, b.id.replace(/(\D+)(\d+)/, "$1 $2"), b.title, b.sponsor].join(" | "), title: b.id, sub: [ses ? ses.name : b.session, BC.title(b)].filter(Boolean).join(", "),
        ref: BC.ref(b), route: BC.route(b), src: ids(b.src), weight: b.session > SESSION ? 2 : 0, ses: b.session });
    }
    const out = [];
    /* a bill of a session Past sessions hides (core/sg.js) stays out */
    const hides = typeof SG.hidesSession === "function" ? SG.hidesSession : () => false;
    /* a hit whose page this reader's plan does not include (core/features.js) never shows */
    const open = (r) => !SG.features || typeof SG.features.routeAllowed !== "function" || SG.features.routeAllowed(r);
    for (const e of [...ix, ...dyn]) {
      if (e.ses && hides(e.ses)) continue;
      if (e.route && !open(e.route)) continue;
      const s = score(e.key);
      if (s > 0) out.push({ ...e, score: s + (e.weight || 0) });
    }
    const typeRank = { bill: 0, person: 1, committee: 2, hearing: 3, local: 4, ask: 5, moment: 6, "local-item": 7 };
    out.sort((a, b) => b.score - a.score || typeRank[a.type] - typeRank[b.type] || String(a.title).localeCompare(String(b.title)));
    return out.slice(0, limit).map(({ key, score, weight, when, ses, ...r }) => r);
  };

  /* ---------- provenance ---------- */
  const provOut = (id) => {
    const e = P[id];
    if (!e) return null;
    const out = clone(e);
    if (out.url && !PUBLIC_URL(out.url)) delete out.url;
    out.id = id;
    return out;
  };
  const sources = (list) => ids(list).map((id) => {
    const e = P[id];
    if (!e) return { id, kind: null, title: null, missing: true };
    const s = { id, kind: e.kind, title: e.title || null };
    if (PUBLIC_URL(e.url)) s.url = e.url;
    return s;
  });

  /* ---------- the API ---------- */
  /* ---------- the phrasebook (rule 35): one wording per fact, on every surface and width ----------
     SG.say(kind, x, opts) returns the HTML for one phrase, <span data-say="<kind>:<id>" data-src="..."> words </span>,
     with a no-break space before AM and PM. SG.say.text(...) gives the words, SG.say.of(...) { key, text, src, form },
     SG.say.attrs(...) the attributes for a lane's own element. A lane never words these facts itself.
     opts.short: the tight-row form, only where a kind offers one (drops the day when the row sits under a day label).
     opts.cls: a class for the span. Kinds: moment-time, latest, met, expected (opts.landed: "" once the vote lands),
     voted ({count, member}: "Expected no", then "Voted no · Passed Senate 27-6"), rollcall ("9:17 AM roll call"),
     business ("Business not posted", or null), result (opts.form "tile": "27-6"), outcome (opts.bill: "Recommended SB1 ·
     Mon 4:09 PM"), room (opts.long: "Arkansas House floor"), committee, client, client-number (opts.form "n": the bare
     number), position, next, status. SG.say.count(list, { key, one, many, none }) prints a header count from its list. */
  const dayTag = (t) => {
    if (!SG.time || t == null || !Number.isFinite(ms(t))) return "";
    const x = ms(t), n = now();
    if (SG.time.ymd(x) === SG.time.ymd(n)) return "";
    return Math.abs(n - x) < 6 * 864e5 ? SG.time.day(x) : SG.time.date(x);
  };
  /* a day tag before a time: "Tue 9:13 AM" this week, "Thu, Apr 16, 9:13 AM" earlier (the one date-with-time format) */
  const withDay = (d, t) => (!d ? t : /,/.test(d) ? `${d}, ${t}` : `${d} ${t}`);
  const countOf = (x) => {
    if (!x) return null;
    if (typeof x === "object" && !Array.isArray(x) && x.totals) return x;
    let b = null, c = null;
    if (Array.isArray(x)) [b, c] = x;
    else { const m = String(x).match(/^count:([^:]+):([^:]+):([SH])$/); if (m) { b = `bill:${m[1]}:${m[2]}`; c = m[3]; } }
    return b && c ? db.count(b, c) : null;
  };
  const POS_WORDS = { yes: "Yes", no: "No", maybe: "Maybe", none: "Unmarked", excused: "Excused", not_voting: "Did not vote", present: "Present" };
  /* the count's own roll call once it has landed on the clock (rule 56), else null */
  const landedVote = (c) => (c ? (S.votes || []).find((v) => v.bill === c.bill && v.chamber === c.chamber && past(v.at)) || null : null);
  const PH = {
    /* "9:13 AM" on the clock's day, "Tue 9:13 AM" this week, short drops the day */
    "moment-time"(x, o) {
      const m = momentRec(x);
      if (!m) return null;
      /* FC1: o.start labels the moment's first word (its caption's start), for a card that shows the caption, not the key quote */
      const at = o.start ? iso(mAt(m)) : quoteAt(m), d = dayTag(at), t = clock(at);
      return { id: m.id.replace(/^moment:/, ""), text: d && !o.short ? withDay(d, t) : t,
        form: [d && o.short ? "short" : "", o.start ? "start" : ""].filter(Boolean).join(" "),
        src: o.start ? ids(m.id, m.caption_src, `derived:t0-${m.hearing_id.slice(0, 8)}`) : ids(m.id, m.timing_src) };
    },
    /* "Latest 9:06 AM" (never "Latest clip") */
    latest(x, o) { const p = PH["moment-time"](x, o); return p ? { ...p, text: `Latest ${p.text}` } : null; },
    /* rule 25: one sentence-case label per meeting state.
       opts.room (rule 49): the feed and report row of a meeting's end names the room first, one sentence:
       "Joint Budget met until 8:37 AM", "Senate floor met 8:57 to 10:27 AM", "Senate Revenue & Tax recommended HB1001 Tue 10:31 AM" */
    met(x, o) {
      const h = hearingRec(x && typeof x === "object" && x.kind && /^hearing_/.test(x.kind) ? x.hearing : x);
      if (!h) return null;
      const st = hStatus(h), start = startOf(h), sc = h.scheduled || {};
      const d = o.short ? "" : dayTag((h.t0 && h.t0.at) || sc.at || dayAt(h.date, "12:00:00"));
      /* rule 67 (round 6), opts.today: a room that met on the clock's day says so where no day head sits above it (the
         committee rail): "Met today until 8:37 AM", "Met today 8:57 to 10:27 AM"; another day keeps its day, "Met Tue ..." */
      const T = !d && o.today && !o.short && st !== "upcoming" && st !== "live" ? "today " : "";
      const D = d ? `${d} ` : T;
      const room = o.room ? hShort(h) : null;
      const roomed = (t) => (!room ? t : !t ? room : /^Live now/.test(t) ? `${room}, ${lowerFirst(t)}` : `${room} ${lowerFirst(t)}`);
      /* the form carries the meeting's state, so phrasecheck compares a label only with the same state: "Since 8:57 AM"
         at 9:12 and "Met 8:57 to 10:27 AM" after it ends are one meeting at two clock times, not two wordings */
      const out = (text, src) => ({ id: h.hearing_id, text: roomed(text), form: `${st}${o.short && dayTag((h.t0 && h.t0.at) || sc.at || dayAt(h.date, "12:00:00")) ? " short" : ""}${room ? " room" : ""}${T && /^Met today/.test(text) ? " today" : ""}`, src: ids(src, h.id) });
      if (st === "upcoming") {
        const posted = postedText(sc.text);
        if (sc.at) return out(setFor(d, clock(sc.at)), sc.src);
        if (posted) return out(setFor(d, posted), sc.src);
        return out(START_NONE, []);
      }
      if (st === "ended") return out("Ended · Recording pending", onAirOf(h).src);
      if (st === "likely_ended" || st === "uncertain") return out(st === "likely_ended" ? "Likely ended" : "Status uncertain", onAirOf(h).src);
      if (st === "live") return start.exact ? out(`Since ${clock(start.at)}`, start.src) : out("Live now", []);
      const e = endedOf(h);
      if (e && e.known) return start.exact ? out(`Met ${D}${span(start.at, e.at)}`, [start.src, e.src]) : out(`Met ${D}until ${clock(e.at)}`, e.src);
      /* rule 57 (round 5): the end is not in the record, so the line says what the room did, with its day when it is not
         today: "Recommended SB1 · Tue 1:51 PM"; a sure start keeps it: "Met Mon 5:15 PM · Recommended HB1001 6:12 PM" */
      if (e && e.last_action) {
        const did = e.last_action.did || "Met";
        /* the short form (a day's column, a two-up card) names the event only, like the rooms beside it:
           "Recommended HB1001 · 6:12 PM" (rule 58: "Met 5:15 PM ·" ended a line at 390) */
        return start.exact && !(o.short && e.last_action.did) ? out(`Met ${D}${clock(start.at)} \u00b7 ${did} ${clock(e.last_action.at)}`, [start.src, e.src]) : out(`${did} \u00b7 ${d ? `${d} ` : ""}${clock(e.last_action.at)}`, e.src);
      }
      return start.exact ? out(`Met ${D}from ${clock(start.at)}`, start.src) : out(START_NONE, []);
    },
    /* "Expected 29 yes, 6 no · 18 needed", exactly; "Expected 80 yes, 17 no · 51 needed" (rule 67, round 6: the line
       names the yes and the no only; "2 unmarked" beside "Not started" implied the other 97 were marked, so the members the
       team has not marked stay in the count itself, its "Unmarked" group). opts.unmarked: the old long form, "Expected 80
       yes, 17 no, 2 unmarked · 51 needed" (form "unmarked"), for a place that lists no groups. opts.landed (rule 56): once
       the roll call has landed the forecast leaves (null), so a member page or count card prints the vote and the result in
       its place (SG.say "voted") */
    expected(x, o) {
      const c = countOf(x);
      if (!c || !c.totals) return null;
      if (o.landed && landedVote(c)) return null;
      const t = c.totals, need = c.threshold && c.threshold.needed;
      const long = !!(o.unmarked && t.unknown);
      const parts = [`${t.yes} yes`, `${t.no} no`].concat(long ? [`${t.unknown} unmarked`] : []);
      return { id: `${c.bill}:${c.chamber}`, text: `Expected ${parts.join(", ")}${need ? ` · ${need} needed` : ""}`, form: long ? "unmarked" : "", src: ids(c.src, c.basis && c.basis.src, c.threshold && c.threshold.src) };
    },
    /* "Passed Senate 27-6"; the tile form is "27-6" */
    result(x, o) {
      let v = voteLite(typeof x === "object" && x ? x.vote_id || x.id : x);
      /* rule 67 (round 6): x may be a bill (its ref, key or record): its latest roll call on the clock, so a search
         row says "Passed House 79-17" (never "House 79-17") and turns to "Passed Senate 27-6" at 9:17:04 */
      if (!v) {
        const k = billKey(normRef(x));
        const vs = k ? (S.votes || []).filter((y) => y.bill === k && past(y.at)).sort(byAt) : [];
        v = vs.length ? voteLite(vs[vs.length - 1]) : null;
      }
      if (!v || !past(v.at)) return null;
      const nums = `${v.tally.yes}-${v.tally.no}`;
      if (o.form === "tile") return { id: v.vote_id, text: nums, form: "tile", src: v.src };
      const said = `${v.result === "passed" ? "Passed" : "Failed in"} ${v.chamber_name} ${nums}`;
      /* opts.bill (round 5, the caught-up card's week results): "SB1 · Passed Senate 29-6 · Tue 9:21 AM", the vote as source */
      if (o.bill) return { id: v.vote_id, text: `${v.bill} \u00b7 ${said} \u00b7 ${withDay(dayTag(v.at), clock(v.at))}`, form: "bill", src: v.src };
      return { id: v.vote_id, text: said, src: v.src };
    },
    /* rule 56 (round 5), a member's line on a count: before the roll call the forecast, "Expected no" (form "expected");
       once it has landed the vote and the result replace it, "Voted no · Passed Senate 27-6" (form "voted"), and
       "Excused · Passed Senate 27-6", "Did not vote · ...". opts.short: the vote alone, "Voted no".
       x: { count (a count or its ref), member (legislator_id or slug) } or [countRef, member] */
    voted(x, o) {
      const c = countOf(x && !Array.isArray(x) && typeof x === "object" ? x.count : Array.isArray(x) ? x[0] : null);
      const who = x && !Array.isArray(x) && typeof x === "object" ? x.member : Array.isArray(x) ? x[1] : null;
      if (!c || !who) return null;
      const key = String(who).replace(/^(legislator|person):/, "");
      const m = (c.members || []).find((y) => y.legislator_id === key || y.slug === key || y.id === key || y.id === who);
      if (!m) return null;
      const id = `${c.bill}:${c.chamber}:${m.legislator_id || m.slug}`;
      const v = landedVote(c);
      if (!v) {
        const w = POS_WORDS[m.pos];
        return w && m.pos !== "none" && m.pos !== "unknown" ? { id, text: `Expected ${w.toLowerCase()}`, form: "expected", src: ids(m.src, c.basis && c.basis.src) }
          : { id, text: "Unmarked", form: "expected", src: ids(m.src) };
      }
      const vm = (v.members || []).find((y) => y.legislator_id === m.legislator_id);
      const pos = vm ? POS[vm.position] || vm.position : null;
      const VW = { yes: "Voted yes", no: "Voted no", excused: "Excused", not_voting: "Did not vote", present: "Voted present" };
      const w = pos ? VW[pos] || String(pos).replace(/_/g, " ") : "Not in the roll call";
      const lite = voteLite(v);
      return { id, text: o.short ? w : `${w} \u00b7 ${lite.label}`, form: o.short ? "voted short" : "voted", src: ids(v.src, lite.src) };
    },
    /* OWN-O50, one roll-call form for every roll-call chip: "9:17 AM roll call" (another day: "Tue 9:21 AM roll call");
       the chip's Source button follows it. x: a vote id or vote */
    rollcall(x, o) {
      const v = voteRec(typeof x === "object" && x ? x.vote_id || x.id : x);
      if (!v || !past(v.at)) return null;
      const d = o.short ? "" : dayTag(v.at);
      return { id: v.vote_id, text: `${withDay(d, clock(v.at))} roll call`, form: d ? "" : o.short ? "short" : "", src: ids(v.src) };
    },
    /* rule 61: a live room whose business the record does not give says so in three words, "Business not posted";
       null when the record names what is up (print that instead) */
    business(x) {
      const h = hearingRec(x);
      if (!h) return null;
      const bs = (S.events || []).filter((e) => e.hearing === h.hearing_id && e.bill && past(e.at));
      if ((h.bills || []).length || bs.length || (h.agenda && (h.agenda.items || h.agenda).length)) return null;
      return { id: h.hearing_id, text: "Business not posted", form: "none", src: ids(h.id) };
    },
    /* one name per sitting: "Senate floor", "House floor", "Joint Budget", "State Agencies, joint meeting";
       long (a post read outside the app): "Arkansas House floor" */
    room(x, o) {
      const h = hearingRec(x);
      if (!h) return null;
      const name = hShort(h);
      return { id: h.hearing_id, text: o.long ? `Arkansas ${name}` : name, form: o.long ? "long" : "", src: ids(h.id) };
    },
    /* one committee naming style for both chambers: "Senate Revenue & Tax" (the record's name), "House State Agencies" */
    committee(x) { const c = committeeLite(x); return c ? { id: c.committee_id, text: c.short, src: c.src } : null; },
    /* one name per client: "Manufacturers", "Hospitals", "Banks" */
    client(x) { const c = team.client(x); return c ? { id: String(c.id).replace(/^demo:client-/, ""), text: c.short || c.name, src: ids(c.src) } : null; },
    /* a client's one number, what it counts: "2 bills changed since Tue 8:40 AM"; short "2 bills changed"; form "n": "2" */
    "client-number"(x, o) {
      const cn = clientNumbers(x);
      if (!cn) return null;
      const id = String(cn.client).replace(/^demo:client-/, "");
      const f = cn.fresh || {}, n = cn.n == null ? (cn.week || {}).n || 0 : cn.n, refs = (cn.n == null ? (cn.week || {}).refs : f.refs) || [];
      const src = cn.n == null ? (cn.week || {}).src : cn.src;
      if (o.form === "n") return { id, text: String(n), form: "n", src };
      const since = cn.n == null ? "this week" : `since ${f.since_label}`;
      if (o.short) return { id, text: cnText(n, refs, since, true), form: "short", src };
      return { id, text: cnText(n, refs, since), src };
    },
    /* a member's position: "Yes", "No", "Maybe", "Unmarked" (the team has not marked the member), "Excused" */
    position(x) {
      const pos = typeof x === "object" && x ? x.pos : x;
      const w = POS_WORDS[pos] || POS_WORDS[String(pos || "").toLowerCase()];
      return w ? { id: String(pos), text: w, src: typeof x === "object" && x ? ids(x.src) : [] } : null;
    },
    /* a bill's next step (rule 49): the step alone, "House convenes 9:30 AM", no period; the label "Next" comes apart
       (SG.say.of(...).label, or SG.say("next", bill, { label: "<class>" }) prints the label in that class, no colon) */
    next(x) {
      const k = billKey(normRef(x)), st = k ? billStatus(k) : null;
      /* a bill taken up on a floor: its next step is that floor's vote ("Senate floor vote"), from the floor's record */
      if (st && st.stage === "on_floor" && st.chamber) return { id: k, text: `${CH[st.chamber]} floor vote`, form: "live", label: "Next", src: st.src };
      if (!st || !st.awaiting) return null;
      const h = HEARINGS.filter((y) => y.chamber === st.awaiting && /floor/i.test(y.title_plain) && hStatus(y) === "upcoming")
        .sort((a, b) => (ms((a.scheduled || {}).at || a.t0.at) || 0) - (ms((b.scheduled || {}).at || b.t0.at) || 0))[0];
      if (!h) return null;
      const sc = h.scheduled || {}, t = sc.at ? clock(sc.at) : postedText(sc.text), d = dayTag(sc.at || dayAt(h.date, "12:00:00"));
      return { id: k, text: `${CH[h.chamber]} convenes${d ? ` ${d}` : ""}${t ? ` ${sc.at ? t : lowerFirst(t)}` : ""}`, label: "Next", src: ids(sc.src, h.id, st.src) };
    },
    /* a bill's standing in the record's words: "Awaiting House floor vote"; opts.bill: "SB1, awaiting House floor vote".
       form names the stage ("passed_both", "enacted", "live" on a floor), so one bill at two stages is two forms, not two wordings */
    status(x, o) {
      const k = billKey(normRef(x)), st = k ? billStatus(k) : null;
      if (!st || !st.text) return null;
      /* a bill on a floor now says since when (rule 49, one wording): "On the Senate floor since 9:11 AM" */
      const text = st.stage === "on_floor" && st.at && st.chamber ? `On the ${CH[st.chamber]} floor since ${clock(st.at)}` : st.text;
      return { id: k, text: o.bill ? `${k}, ${lowerFirst(text)}` : text, form: [o.bill ? "bill" : "", st.stage === "on_floor" ? "live" : st.stage || ""].filter(Boolean).join(" "), src: st.src };
    },
    /* the one date format (rule 49): "Tue, May 5"; opts.time: "Thu, May 7, 5:30 PM". x is a time (ISO or ms) or
       { at, src }; opts.src names the record the date comes from (a date never prints without one) */
    date(x, o) {
      const at = x && typeof x === "object" && !Array.isArray(x) ? x.at : x;
      const t = ms(at);
      if (at == null || !Number.isFinite(t) || !SG.time) return null;
      const src = ids(o.src, x && typeof x === "object" ? x.src : null);
      const y = SG.time.ymd(t);
      return o.time ? { id: `${y}T${clock(t).replace(/\s+/g, "")}`, text: SG.time.dateTime(t), form: "time", src }
        : { id: y, text: SG.time.date(t), src };
    },
    /* a meeting card titled by its outcome (rule 49): the record's verb for the meeting's last recorded action, then
       when: "Recommended for passage, Tue 10:31 AM", "Passed Senate 27-6, 9:17 AM". null when nothing was recorded */
    outcome(x, o) {
      const h = hearingRec(x);
      if (!h) return null;
      const acts = (S.events || []).filter((e) => e.hearing === h.hearing_id && (e.kind === "action" || e.kind === "vote") && past(e.at)).sort(byAt);
      const e = acts[acts.length - 1];
      if (!e) return null;
      /* rule 62 (round 5), opts.bill: the row is not about that one bill, so the outcome names it, in the met line's words:
         "Recommended HB1001 · Tue 10:31 AM", "HB1001 sent to House Revenue & Taxation · Mon 3:08 PM"; opts.short drops the
         day (a row inside a day's column): "Recommended SB1 · 4:09 PM" */
      if (o.bill) {
        const did = didOf(e), d = o.short ? "" : dayTag(e.at);
        return did ? { id: h.hearing_id, text: `${did} \u00b7 ${withDay(d, clock(e.at))}`, form: `bill${o.short ? " short" : ""}`, src: ids(e.src, h.id) } : null;
      }
      const st = stepOf(e);
      /* the title in the phrasebook's committee names ("House Revenue & Taxation"), never title_record's build spelling */
      const verb = st && /^committee_/.test(st.stage) ? "Recommended for passage" : st && st.label ? st.label : (e.title || e.title_record);
      if (!verb) return null;
      return { id: h.hearing_id, text: `${verb}, ${withDay(dayTag(e.at), clock(e.at))}`, src: ids(e.src, h.id) };
    },
    /* "4 sources" (rule 49): counts the sources a card cites and lists, from a list of record ids, by the rows the Sources sheet lists */
    sources(x) {
      const rows = sources(x).filter((r) => r && !r.missing && r.kind);
      if (!rows.length) return null;
      const n = rows.length;
      return { id: `list-${rows[0].id}-${n}`, text: n === 1 ? "1 source" : `${n} sources`, form: String(n), src: rows.map((r) => r.id) };
    },
    /* rule 66 (round 6), a photo's pill: the still's caption with its own time, "Senate floor · Tue 9:15 AM" (rule 11: a
       live card keeps the frame's time, so a past frame never reads as live). opts.card, on a card whose own line gives a
       time (the SB1 card's status "Tue 9:21 AM"): the place word alone, "Senate floor", "Senate board", "Sen. Fredrick
       Love" (one time per card; the frame's time stays behind the pill's Sources). x: a still from SG.db or its id */
    photo(x, o) {
      const raw = x && typeof x === "object" ? x : STILLS.find((y) => y.id === x);
      const s = raw && typeof raw.cap === "string" ? raw : raw ? stillOut(raw) : null;
      if (!s || !s.cap) return null;
      return { id: s.id, text: o.card ? s.cap : s.caption || s.cap, form: o.card ? "card" : "", src: ids(s.src) };
    },
    /* rule 67 (round 6): a person's confirmed speeches as a count, "1 speech", "3 speeches" (never "1 moment").
       x: the moments (records or ids); opts.of: whose (a person or legislator id), for the key */
    speeches(x, o) {
      const list = (Array.isArray(x) ? x : x ? [x] : []).filter(Boolean);
      if (!list.length) return null;
      const n = list.length, mids = list.map((m) => (typeof m === "object" ? m.id : m)).filter(Boolean);
      return { id: o.of ? String(o.of).replace(/^(legislator|person|leg):/, "") : `list-${mids[0]}-${n}`, text: n === 1 ? "1 speech" : `${n} speeches`, form: String(n), src: mids };
    },
    /* rule 67 (round 6): a local body's roster in the body's own member word, from the record's roles: "13 justices" (the
       Quorum Court's justices of the peace), "10 commissioners", "5 directors", "7 board members", "Mayor and 8 council
       members" (the council's list carries the mayor too). x: a body (id, ref or record) */
    members(x) {
      const b = bodyRec(x && typeof x === "object" ? x.id || x.body_id : x);
      const r = (b && b.roster) || [];
      if (!r.length) return null;
      const W = MEMBER_WORD[b.kind] || ["member", "members"];
      const head = r.filter((y) => /^mayor$/i.test(String(y.role || "")));
      const n = r.length - head.length;
      return { id: b.id, text: `${head.length === 1 ? "Mayor and " : ""}${n} ${n === 1 ? W[0] : W[1]}`, form: String(r.length), src: ids(b.roster_src, b.src) };
    },
    /* rule 67 (round 6): the roll calls by name a local body recorded before the clock, "20 roll-call votes": every one is
       a vote the minutes or journals list member by member (roll_call.votes in the build, derived:local-vote-count). null
       when the body records counts or voice votes only. x: a body (id, ref or record) */
    rollcalls(x) {
      const b = bodyRec(x && typeof x === "object" ? x.id || x.body_id : x);
      if (!b) return null;
      const items = new Set();
      for (const r of b.roster || []) for (const i of ((r.votes || {}).src || [])) if (/^sq-item:/.test(i)) items.add(i);
      const n = items.size;
      if (!n) return null;
      return { id: b.id, text: n === 1 ? "1 roll-call vote" : `${n} roll-call votes`, form: String(n), src: [...items, "derived:local-vote-count"] };
    },
  };
  /* a local body's member word, by the record's body kind (the roster's roles: "Justice of the Peace", "Council Member",
     "Commissioner"; the board's name: "Board of Directors", "Board of Education") */
  const MEMBER_WORD = { council: ["council member", "council members"], planning: ["commissioner", "commissioners"], utility: ["director", "directors"],
    "quorum court": ["justice", "justices"], "school board": ["board member", "board members"] };
  const sayOf = (kind, x, o = {}) => {
    const f = PH[kind];
    if (!f) throw new Error(`SG.say: unknown kind ${kind}`);
    const p = f(x, o || {});
    return p ? { key: `${kind}:${p.id}`, text: p.text, src: ids(p.src).filter((i) => P[i]), form: p.form || "", ...(p.label ? { label: p.label } : {}) } : null;
  };
  const escA = (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const escT = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  /* rule 52 and 58: a time keeps its AM and the word before it ("Tue\u00a01:51\u00a0PM"), a date keeps month and day
     ("May\u00a05"), and a middle dot never starts or ends a line: the dot keeps the word before it, and a short part after
     it (a time with its day, "18 needed") joins it too, so "SB1 · 4:09 PM" wraps as one piece (OWN-O16, round 5) */
  const nbOne = (t) => t.replace(/(\d) (AM|PM)\b/g, "$1\u00a0$2").replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2})\b/g, "$1\u00a0$2")
    .replace(/(\S) (\d{1,2}:\d{2}\u00a0(?:AM|PM))/g, "$1\u00a0$2");
  const nbAm = (t) => String(t).split(" \u00b7 ").map((p, i) => !i ? nbOne(p)
    : p.length <= 12 ? "\u00a0\u00b7\u00a0" + nbOne(p).replace(/ /g, "\u00a0") : "\u00a0\u00b7 " + nbOne(p)).join("");
  const sayAttrs = (p, cls) => `data-say="${escA(p.key)}"${p.form ? ` data-say-form="${escA(p.form)}"` : ""}${p.src.length ? ` data-src="${escA(p.src.join(" "))}"` : " data-ui"}${cls ? ` class="${escA(cls)}"` : ""}`;
  /* opts.label: "<class>" prints the kind's label first in that class with no colon (rule 49: "Next" then the step);
     the label and the step's first word share a no-break space, so the pair never splits */
  const say = (kind, x, o = {}) => {
    const p = sayOf(kind, x, o);
    if (!p) return "";
    const lab = o.label && p.label ? `<span class="${escA(typeof o.label === "string" ? o.label : "")}" data-ui>${escT(p.label)}</span>\u00a0` : "";
    return `${lab}<span ${sayAttrs(p, o.cls)}>${escT(nbAm(p.text))}</span>`;
  };
  say.of = sayOf;
  /* SG.say.nb(text): the plain-text form of the no-break rule every SG.say HTML line follows (rule 58): a time keeps its AM
     and the word before it, and a middle dot keeps the word before it, with a short part after it ("HB1001 · Tue 10:31 AM"
     wraps as one piece). For a lane that prints SG.say's .text inside its own markup. */
  say.nb = (t) => nbAm(String(t == null ? "" : t));
  say.text = (kind, x, o = {}) => { const p = sayOf(kind, x, o); return p ? p.text : ""; };
  say.attrs = (kind, x, o = {}) => { const p = sayOf(kind, x, o); return p ? ` ${sayAttrs(p, null)}` : ""; };
  say.kinds = () => Object.keys(PH);
  /* the label a kind prints apart from its words: SG.say.label("next") -> "Next" (no colon) */
  say.label = (kind) => (kind === "next" ? "Next" : "");
  /* a header count computed from the list under it: SG.say.count(rows, { key: "team-counts", one: "count open", many: "counts open" })
     -> <span data-say="count:team-counts" data-say-form="2" data-count-of="team-counts" data-count="2" data-ui>2 counts open</span>.
     data-say-form is the number, so phrasecheck compares "2 counts open" only with other 2s (one wording per number).
     Every row of that list carries SG.say.item("team-counts") (a row standing for several, like "and 2 more", passes n). */
  say.count = (list, o = {}) => {
    const n = Array.isArray(list) ? list.length : Math.max(0, +list || 0), key = o.key || "list";
    const text = n === 0 && o.none ? o.none : `${n} ${n === 1 ? o.one || "item" : o.many || `${o.one || "item"}s`}`;
    return `<span data-say="count:${escA(key)}" data-say-form="${n}" data-count-of="${escA(key)}" data-count="${n}" data-ui${o.cls ? ` class="${escA(o.cls)}"` : ""}>${escT(text)}</span>`;
  };
  say.item = (key, n) => ` data-count-in="${escA(key)}"${n != null && n !== 1 ? ` data-count-n="${+n || 0}"` : ""}`;
  SG.say = say;

  /* the phrasecheck's page probe (scripts/qa/shoot-app.mjs writes it per shot; scripts/qa/phrasecheck.mjs reads it):
     every visible [data-say] with its words, every [data-count-of] header against its list, and the visible text */
  SG.qa = SG.qa || {};
  SG.qa.say = () => {
    const doc = window.document;
    if (!doc || !doc.querySelectorAll || !doc.body) return null;
    const norm = (t) => String(t || "").replace(/\s+/g, " ").trim();
    const vis = (el) => !!(el.getClientRects && el.getClientRects().length) && getComputedStyle(el).visibility !== "hidden";
    const says = [...doc.querySelectorAll("[data-say]")].filter(vis).map((el) => ({ key: el.dataset.say, form: el.dataset.sayForm || "", text: norm(el.textContent) }));
    const counts = [...doc.querySelectorAll("[data-count-of]")].filter(vis).map((el) => {
      const key = el.dataset.countOf;
      const items = [...doc.querySelectorAll("[data-count-in]")].filter((x) => x.dataset.countIn === key).reduce((a, x) => a + (x.dataset.countN != null ? +x.dataset.countN || 0 : 1), 0);
      return { key, n: +el.dataset.count, items, text: norm(el.textContent) };
    });
    /* verbatim speech (quotes, transcript lines, a search hit's transcript line, anything marked data-verbatim): phrasecheck's
       doubled-word check skips words a speaker said twice ("that that"), because guest words stand */
    const verbatim = [...doc.querySelectorAll("[data-quote], [data-verbatim], .hearing-seg-x, .ask-snip")].filter(vis).map((el) => norm(el.innerText || el.textContent)).filter(Boolean);
    /* one line per rendered line: a column head ("Mon" over "May 4") never runs into the row under it */
    return { route: location.hash, says, counts, verbatim, wraps: SG.qa.wraps(), text: String(doc.body.innerText || "").split(/\n+/).map(norm).filter(Boolean).join("\n") };
  };
  /* rule 58's wrap scan (phrasecheck reports it): every visible line in the viewport, built from each word's own boxes, flags
     a lone separator or chevron, a line that starts or ends on "·", a word broken inside, a short label whose last line is
     one word, and a word cut by the edge of a box that clips it. Returns [{kind, line, ctx}] (at most 60). */
  SG.qa.wraps = () => {
    const doc = window.document, out = [], vh = window.innerHeight, vw = window.innerWidth;
    if (!doc.createTreeWalker || !doc.createRange) return out;
    const shown = (el) => (typeof el.checkVisibility === "function" ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : !!el.getClientRects().length);
    const name = (el) => `${el.tagName.toLowerCase()}${el.classList && el.classList.length ? "." + [...el.classList].slice(0, 2).join(".") : ""}`;
    const blockOf = (el) => {
      for (let x = el; x && x !== doc.body; x = x.parentElement) {
        const d = getComputedStyle(x).display;
        if (d === "inline" || d === "contents") continue;
        const p = x.parentElement, pd = p ? getComputedStyle(p) : null;
        if (pd && /flex/.test(pd.display) && pd.flexWrap === "wrap") return p;
        return x;
      }
      return doc.body;
    };
    const clipOf = (el) => {
      for (let x = el; x && x !== doc.body; x = x.parentElement) {
        const s = getComputedStyle(x);
        if (s.overflowX !== "visible" || s.overflowY !== "visible") return { el: x, ell: s.textOverflow === "ellipsis", sx: /auto|scroll/.test(s.overflowX) && x.scrollWidth > x.clientWidth + 1 };
      }
      return null;
    };
    const groups = new Map(), rg = doc.createRange();
    const tw = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      const p = n.parentElement;
      if (!p || !/\S/.test(n.data) || p.closest("script, style, [aria-hidden='true'], .sg-sr, [data-quote], [data-verbatim]")) continue;
      if (!shown(p)) continue;
      const re = /\S+/g;
      let m;
      while ((m = re.exec(n.data))) {
        rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length);
        const rs = [...rg.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
        if (!rs.length || rs[0].bottom < 0 || rs[0].top > vh || rs[0].right < 0 || rs[0].left > vw) continue;
        const b = blockOf(p);
        if (!groups.has(b)) groups.set(b, []);
        groups.get(b).push({ w: m[0], rs, p });
      }
    }
    const hit = (kind, line, el) => { if (out.length < 60) out.push({ kind, line: String(line).slice(0, 80), ctx: `${name(el)} "${String(el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 48)}"` }); };
    /* rule 56 on phones: a pushed screen names itself once at rest; the bar's title and a heading in view with the same words
       both showing is a hit. A heading counts as showing when at least half of it stands below the bar: one scrolled up under
       the bar is hidden there (ask-answered@390: the question's h1 at 63-112 under a bar to 123), which is what puts the
       title in the bar */
    const tt = vw < 1024 ? doc.querySelector(".sg-phead .sg-phead-tt") : null;
    const ttx = tt && shown(tt) ? String(tt.textContent || "").replace(/\s+/g, " ").trim() : "";
    if (ttx) {
      const barB = (tt.closest(".sg-phead") || tt).getBoundingClientRect().bottom;
      const same = [...doc.querySelectorAll("#view h1, #view h2, #view [data-nav-title]")].filter((h) => shown(h) && String(h.innerText || "").replace(/\s+/g, " ").trim() === ttx)
        .filter((h) => { const r = h.getBoundingClientRect(); return r.bottom > 0 && r.top < vh && r.height > 1 && r.bottom - Math.max(r.top, barB) >= r.height / 2; });
      if (same.length) hit("name twice", ttx, tt.closest(".sg-phead") || tt);
    }
    for (const [b, toks] of groups) {
      const lines = [];
      for (const t of toks) {
        const tops = new Set(t.rs.map((r) => Math.round(r.top)));
        if (tops.size > 1) hit("word broken", t.w, b);
        const r = t.rs[0], L = lines[lines.length - 1];
        if (!L || r.top >= L.bottom - 2) lines.push({ top: r.top, bottom: r.bottom, words: [t.w] });
        else { L.words.push(t.w); L.bottom = Math.max(L.bottom, r.bottom); }
        const c = clipOf(t.p);
        if (c) {
          const cr = c.el.getBoundingClientRect(), last = t.rs[t.rs.length - 1];
          /* a cut is a word the edge crosses; a word wholly past it is hidden, not cut (Watch's Up next keeps only the rows
             that fit whole by wrapping the rest into a column out of view), and a scroller's peeking row is reachable */
          const crossR = last.left < cr.right - 1 && last.right > cr.right + 1, crossB = last.top < cr.bottom - 1 && last.bottom > cr.bottom + 1;
          if ((crossR || crossB) && c.el.scrollHeight <= c.el.clientHeight + 1 && !c.sx && !c.ell && cr.bottom < vh) hit("cut at edge", t.w, c.el);
        }
      }
      const nWords = toks.length;
      lines.forEach((L, i) => {
        const s = L.words.join(" ");
        if (/^[·•›‹>|]$/.test(s)) hit("lone separator", s, b);
        else if (lines.length > 1 && /^·/.test(s)) hit("starts on ·", s, b);
        else if (lines.length > 1 && /·$/.test(s)) hit("ends on ·", s, b);
        else if (i > 0 && i === lines.length - 1 && L.words.length === 1 && nWords <= 8 && nWords > 1) hit("lone last word", s, b);
      });
    }
    return out;
  };

  /* how fresh the live data is: "Updated 2 hours ago", and which parts kept an earlier copy because the record could
     not be read on the last check (state.meta.coverage, written by build_present.py). */
  const ago = (t, at) => {
    const m = Math.max(0, Math.round((at - t) / 60000));
    if (m < 2) return "just now";
    if (m < 60) return `${m} minutes ago`;
    const h = Math.round(m / 60);
    if (h < 36) return h === 1 ? "1 hour ago" : `${h} hours ago`;
    const d = Math.round(h / 24);
    return d === 1 ? "1 day ago" : `${d} days ago`;
  };
  const freshness = (at = Date.now()) => {
    const T = window.__SG_TIME__ || {};
    const m = S.meta || {}, cov = m.coverage || null, st = SG.liveStatus, ptr = window.__SG_DATA__ || {};
    /* the publisher's heartbeat (core/live.js): while the set this page loaded is still the live one, its sources were
       last checked at st.checked_at, which is newer than the build */
    const checked = st && ptr.v && st.v === ptr.v ? ms(st.checked_at) : NaN;
    const built0 = ms(D.built_at || (S.clock || {}).built_at), built = Number.isFinite(checked) && !(checked < built0) ? checked : built0;
    const fams = cov ? Object.values(cov.families || {}) : [];
    const kept = fams.filter((f) => f.state !== "fresh").map((f) => ({ label: f.label, state: f.state, as_of: f.as_of || null,
      text: f.state === "missing" ? `${f.label} could not be read` : `${f.label} last read ${f.as_of ? ago(ms(f.as_of), at) : "on an earlier check"}` }));
    const files = (T.partial || []).slice();
    const oldest = cov && cov.oldest_as_of ? ms(cov.oldest_as_of) : built;
    return {
      built_at: Number.isFinite(built) ? new Date(built).toISOString() : null,
      updated_text: Number.isFinite(built) ? `Updated ${ago(built, at)}` : null,
      oldest_as_of: Number.isFinite(oldest) ? new Date(oldest).toISOString() : null,
      oldest_text: Number.isFinite(oldest) ? ago(oldest, at) : null,
      complete: !kept.length && !files.length && (!cov || cov.complete !== false),
      known: !!cov, parts: kept, files_missing: files,
    };
  };

  /* A bundled record stays immutable. Only unpublished 404 fallbacks persist on this
     operator's device. Successful writes and revocations bridge the current snapshot. */
  const deskEdits = new Map();
  const deskKey = (ref, jurisdiction) => JSON.stringify(["editorial", jurisdiction, SG.account?.org || "local", ref]);
  const deskCacheKey = (ref, jurisdiction) => JSON.stringify([SG.account?.id, deskKey(ref, jurisdiction)]);
  const deskOwner = () => SG.account?.operator === true && SG.account.id && !SG.auth?.stale?.()
    ? JSON.stringify([SG.account.id, SG.account.org || "local"]) : null;
  const recordOverlays = r => r?.editorial_overlays?.length ? r.editorial_overlays : r?.editorial_overlay ? [r.editorial_overlay] : [];
  const officialField = (record, field) => {
    const overlay = recordOverlays(record).find(r => r.status === "active" && r.field === field);
    return overlay ? overlay.official_value : record?.[field];
  };
  const agendaBills = h => (h?.bills || []).flatMap(b => {
    if (typeof b === "string") {
      const number = b.split(":").pop();
      const session = b.startsWith("bill:") ? b.split(":")[1] : h.session_code || SESSION;
      return [{ ref: `bill:${session}:${number}`, label: number }];
    }
    return b?.bill_id && b.session_code ? [{ ref: `bill:${b.session_code}:${b.bill_id}`, label: b.bill_id, id: b.id,
      deferred: officialField(b, "is_deferred") }] : [];
  });
  const projectedRows = record => [
    ...recordOverlays(record), ...(record?.bills || []).flatMap(b => recordOverlays(b).map(row =>
      ({ ...row, subject: b.bill_id, bill_ref: `bill:${b.session_code}:${b.bill_id}` }))),
  ];
  const editorialTarget = (ref, record = {}) => {
    const meeting = ref.startsWith("hearing:");
    const bill = meeting ? null : codeBill(ref);
    const raw = meeting ? hearingRec(ref) : bill?.replay ? BILLS[bill.replay] : bill?.cat;
    const rows = projectedRows(record);
    const source = rows.length ? rows : projectedRows(raw);
    return { ref, type: meeting ? "meeting" : "bill", rows: source.length ? source : recordOverlays(bill?.cat),
      id: meeting ? raw?.platform_meeting_id : record.record_id || raw?.record_id,
      jurisdiction: record.jurisdiction || raw?.jurisdiction || "AR", date: raw?.date,
      bills: meeting ? agendaBills(raw) : [],
      status: officialField(record, "disposition") ?? record.stage ?? record.status?.text ?? raw?.status_at_now?.text,
      cancelled: officialField(record, "is_cancelled") ?? officialField(raw, "is_cancelled"), deferred: officialField(record, "is_deferred") ?? officialField(raw, "is_deferred") };
  };
  const editorialMeetings = jurisdiction => HEARINGS.filter(h => h.platform_meeting_id && (h.jurisdiction || "AR") === jurisdiction)
    .map(h => ({ id: h.platform_meeting_id, label: h.date + " · " + (h.title_plain || h.title_printed),
      bills: agendaBills(h), date: h.date })).sort((a, b) => b.date.localeCompare(a.date));
  const editorialRows = target => {
    const rows = new Map(target.rows.filter(r => r.status === "active").map(r => [r.id, r]));
    if (deskOwner()) {
      for (const [id, row] of deskEdits.get(deskCacheKey(target.ref, target.jurisdiction)) || []) {
        if (row) rows.set(id, row);
        else rows.delete(id);
      }
      for (const row of SG.store.get(deskKey(target.ref, target.jurisdiction), []) || []) rows.set(row.id, row);
    }
    return [...rows.values()].filter(r => r.status === "active").sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at));
  };
  const editorialOverlay = ref => editorialRows(editorialTarget(ref)).at(-1) || null;
  const deskEndpoint = "/admin/editorial-overlays";
  /* Present can be reading a bundle published before the desk filed its correction.
     Read the scoped public record, never the admin list. Keep the response on this visit. */
  const readEditorial = async (path, targets) => {
    if (!SG.platform?.base() || !targets.length) return false;
    const account = SG.account;
    const keys = targets.map(t => deskCacheKey(t.ref, t.jurisdiction));
    const pending = keys.map(key => deskEdits.get(key));
    const result = await SG.platform.get(path, { anonymous: !account, timeout: 6000 });
    if (!result.ok || account !== SG.account) return false;
    const rows = Array.isArray(result.body?.hearings) ? result.body.hearings : [result.body];
    let changed = false;
    for (const [i, target] of targets.entries()) {
      const row = rows.find(r => r && (target.type === "meeting" ? r.id === target.id :
        target.ref === `bill:${r.session_code}:${r.bill_id}`));
      if (!row || (row.jurisdiction && row.jurisdiction !== target.jurisdiction)) continue;
      target.id ||= row.id;
      target.status = officialField(row, "disposition") ?? row.status ?? target.status;
      target.deferred = officialField(row, "is_deferred") ?? target.deferred;
      if (target.type === "meeting" && Array.isArray(row.bills)) target.bills = agendaBills(row);
      target.cancelled = officialField(row, "is_cancelled") ?? target.cancelled;
      if (!Object.hasOwn(row, "editorial_overlay") || deskEdits.get(keys[i]) !== pending[i]) continue;
      const before = editorialRows(target);
      deskEdits.delete(keys[i]);
      target.rows = projectedRows(row);
      if (JSON.stringify(before) !== JSON.stringify(editorialRows(target))) changed = true;
    }
    return changed;
  };
  const billEndpoint = target => {
    const [, session, number] = target.ref.split(":");
    return "/bills/" + encodeURIComponent(number) + "?session_code=" + encodeURIComponent(session) +
      "&jurisdiction=" + encodeURIComponent(target.jurisdiction);
  };
  const rememberEdit = (ref, jurisdiction, id, row) => {
    const key = deskCacheKey(ref, jurisdiction);
    const next = new Map(deskEdits.get(key));
    next.set(id, row);
    deskEdits.set(key, next);
  };
  const saveEditorial = async (target, edit) => {
    const owner = deskOwner();
    if (!owner) throw new Error("Operator access required.");
    const { field, value, official_value, note, payload, kind, subject } = edit;
    const destination = subject ? editorialTarget(subject.ref) : target;
    let id = subject?.id || destination.id;
    if (!id && destination.type === "bill") {
      const [, session, number] = destination.ref.split(":");
      const lookup = await SG.platform.get(billEndpoint(destination));
      if (lookup.ok && lookup.body?.session_code === session && lookup.body.bill_id === number) id = lookup.body.id;
    }
    if (!id) throw new Error("The official record ID is unavailable.");
    if (deskOwner() !== owner) throw new Error("Account changed.");
    const data = { jurisdiction: target.jurisdiction, target_type: destination.type, target_id: id, overlay_kind: kind, payload, note: note || null };
    const res = await SG.platform.post(deskEndpoint, data);
    if (deskOwner() !== owner) throw new Error("Account changed.");
    const at = new Date().toISOString();
    const draft = { operator_name: SG.account.name, updated_at: at, field, value, official_value, note, status: "active",
      ...(subject ? { subject: subject.label, bill_ref: subject.ref } : {}), host_ref: target.ref };
    const refs = [...new Set([target.ref, destination.ref])];
    const key = deskKey(target.ref, target.jurisdiction);
    const slot = JSON.stringify([destination.ref, field, payload.meeting_id || "", payload.motion_type, payload.outcome, payload.date]);
    if (res.status === 404 && (!res.body?.detail || res.body.detail === "Not Found")) {
      const local = { ...draft, id: crypto.randomUUID(), local: true, slot };
      for (const ref of refs) {
        const localKey = deskKey(ref, target.jurisdiction);
        const rows = SG.store.get(localKey, []) || [];
        SG.store.set(localKey, [...rows.filter(r => r.slot !== slot), local]);
      }
      if (!SG.store.get(key, [])?.some(r => r.id === local.id)) throw new Error("Could not save the override on this device.");
      return local;
    }
    if (!res.ok) throw new Error("Could not save the override.");
    const saved = res.body?.editorial_overlay || res.body;
    if (!saved?.id) throw new Error("The desk did not return an override ID.");
    const row = { ...draft, ...saved };
    for (const ref of refs) {
      const localKey = deskKey(ref, target.jurisdiction);
      const locals = SG.store.get(localKey, []);
      if (locals?.some(r => r.slot === slot)) SG.store.set(localKey, locals.filter(r => r.slot !== slot));
      rememberEdit(ref, target.jurisdiction, row.id, row);
    }
    return row;
  };
  const undoEditorial = async (target, row) => {
    const owner = deskOwner();
    if (!owner || !row?.id) throw new Error("Operator access required.");
    const refs = [...new Set([target.ref, row.bill_ref, row.host_ref].filter(Boolean))];
    if (row.local) {
      for (const ref of refs) {
        const key = deskKey(ref, target.jurisdiction);
        const rows = SG.store.get(key, []) || [];
        SG.store.set(key, rows.filter(r => r.id !== row.id));
        if (SG.store.get(key, [])?.some(r => r.id === row.id)) throw new Error("Could not undo the override on this device.");
      }
      return;
    }
    const res = await SG.platform.del(deskEndpoint + "/" + encodeURIComponent(row.id));
    if (!res.ok) throw new Error("Could not undo the override.");
    if (deskOwner() !== owner) throw new Error("Account changed.");
    for (const ref of refs) rememberEdit(ref, target.jurisdiction, row.id, null);
  };

  const db = (SG.db = {
    editorialTarget, editorialRows, editorialMeetings, editorialOverlay, readEditorial, billEndpoint, saveEditorial, undoEditorial,
    freshness,
    get clock() {
      const c = S.clock || {};
      return { now: iso(now()), start: c.now, last_checked: c.last_checked, last_checked_src: ids(c.last_checked_src || "demo:last-checked"), play_until: c.play_until, tz: c.tz,
        label: SG.clock ? SG.clock.label() : c.label, calibration: clone(c.calibration), src: ids((c.calibration || {}).src) };
    },
    get session() {
      const s = clone(S.session) || {};
      if (s.adjourned_sine_die && !past(s.adjourned_sine_die.senate_at || s.adjourned_sine_die.house_at)) delete s.adjourned_sine_die;
      else if (s.adjourned_sine_die) s.adjourned_sine_die.future = false;
      return s;
    },
    bill: billObj,
    plainCaption,
    fiscalImpacts,
    bills: () => Object.keys(BILLS).map(billObj).filter((b) => !(b && SG.isHiddenBill && SG.isHiddenBill(`${SESSION}:${b.label}`))),
    vote(id, { pastOnly = true } = {}) {
      const v = voteRec(id);
      if (!v || (pastOnly && !past(v.at))) return null;
      const out = voteLite(v);
      out.members = (v.members || []).map((m) => ({ ...(personLite(m.legislator_id) || {}), name: m.name, district: m.district, position: m.position, pos: POS[m.position] || m.position, src: [v.id] })).sort(byDistrict);
      return out;
    },
    votes({ bill, chamber, pastOnly = true } = {}) {
      const k = bill ? billKey(bill) : null;
      return (S.votes || []).filter((v) => (!k || v.bill === k) && (!chamber || v.chamber === chamber) && (!pastOnly || past(v.at))).sort(byAt).map(voteLite);
    },
    events({ from, to, bill, kinds, pastOnly = true } = {}) {
      const k = bill ? billKey(bill) : null;
      const ks = kinds ? [].concat(kinds) : null;
      return (S.events || []).filter((e) => (!k || e.bill === k) && (!ks || ks.includes(e.kind)) && (!from || ms(e.at) >= ms(from)) && (!to || ms(e.at) <= ms(to)) && (!pastOnly || past(e.at)))
        .sort(byAt).map((e) => ({ ...clone(e), ...evEnd(e), ...(e.kind === "hearing_end" && past(e.at) ? { met_room: (metRoom(e.hearing) || {}).text || null } : {}), future: !past(e.at), code: e.kind === "action" || e.kind === "vote" || e.kind === "act" ? evCode(e) : null, bill_ref: e.bill ? billRef(e.bill) : null, route: route(e.id), src: ids(e.src) }));
    },
    since,
    live,
    next,
    /* SG.onair hands the platform's live feed here ({live, next}, meta {url, pulled_at}); returns the ids on air */
    setOnAir,
    onAir: (x) => { const h = hearingRec(x); return h ? onAirLite(h) : null; },
    thread,
    hearing(id) {
      const h = hearingRec(id);
      if (!h) return null;
      const st = hStatus(h);
      const out = clone(h);
      delete out.transcript;
      out.transcript = { segment_count: (h.transcript || {}).segment_count || 0, speakers_confirmed: (h.transcript || {}).speakers_confirmed || 0 };
      Object.assign(out, hearingLite(h));
      out.future = st === "upcoming";
      delete out.status_at_now;
      if (st === "upcoming") { delete out.t0; delete out.end; delete out.duration_ms; delete out.video_url; }
      if (out.called && !(st !== "upcoming" && past(out.called.at))) out.called = null;
      if (st === "live") { out.end = null; delete out.duration_ms; }
      const lb = Object.keys(BILLS).map(liveBillInfo).find((x) => x && x.hearing_id === h.hearing_id);
      out.bills = uniq([...(S.events || []).filter((e) => e.hearing === h.hearing_id && e.bill && past(e.at)).map((e) => e.bill), ...(lb ? [lb.bill] : [])]).map(billRef);
      out.bills_record = clone(h.bills);
      out.moments = momentList({ hearing: h.hearing_id });
      out.stills = stillsFor(h.hearing_id);
      out.agenda = h.agenda ? clone(h.agenda) : null;
      return out;
    },
    hearings({ date, from, to } = {}) {
      return HEARINGS.filter((h) => {
        const at = ms((h.scheduled && h.scheduled.at) || h.t0.at);
        return (!date || h.date === date) && (!from || at >= ms(from)) && (!to || at <= ms(to));
      }).sort((a, b) => ms(a.t0.at) - ms(b.t0.at)).map(hearingLite);
    },
    transcript(hid) {
      const tx = txFor(hid);
      if (!tx) return null;
      const { segments, ...rest } = tx;
      /* OWN-O37: paragraphs never end on an honorific (joinHon); a joined paragraph cites each segment it holds */
      return { ...clone(rest), segments: joinHon(tx.hearing_id, segments).map((s) => { const o = segOut(tx, s); if (s.joined) o.src = [o.id, ...s.joined.map((j) => `seg:${tx.hearing_id}:${j}`)]; return o; }), src: ids(tx.src) };
    },
    segmentAt,
    committee(x) {
      const c = committeeRec(x);
      if (!c) return null;
      const out = clone(c);
      Object.assign(out, committeeLite(c));
      out.roster = (c.roster || []).map((r) => ({ ...(personLite(r.legislator_id) || {}), name: r.name, district: r.district, role: r.role, listed_by: r.listed_by, src: ids(r.src) }));
      out.hearings = HEARINGS.filter((h) => (h.committee_ids || []).includes(c.committee_id)).sort((a, b) => ms(a.t0.at) - ms(b.t0.at)).map(hearingLite);
      out.bills = uniq((S.events || []).filter((e) => e.bill && past(e.at) && e.hearing && ((hearingRec(e.hearing) || {}).committee_ids || []).includes(c.committee_id)).map((e) => billRef(e.bill)));
      return out;
    },
    committees: () => COMMITTEES.map(committeeLite),
    person: personObj,
    people({ chamber } = {}) {
      const o = PP.order || {};
      const list = chamber === "S" ? o.senate : chamber === "H" ? o.house : [...(o.senate || []), ...(o.house || [])];
      return (list || LEG.map((l) => l.id)).map(personLite).filter(Boolean);
    },
    portrait(p, size = "full") { return portraitOf(legRec(p), size); },
    moments: momentList,
    /* OWN-O55: a clip pick's order. Drops procedural moments, puts curated excerpts first, then the latest. Takes moments
       or rows that carry one (row.moment): SG.db.clipOrder(rows) */
    clipOrder(list, get = (x) => (x && x.moment) || x) {
      const ok = (x) => { const m = get(x); return !!m && !m.procedural && !PROCEDURAL.has(m.id); };
      const cur = (x) => { const m = get(x); return m && (m.excerpt_curated != null ? m.excerpt_curated : curated(momentRec(m.id))) ? 1 : 0; };
      return (list || []).filter(ok).sort((a, b) => cur(b) - cur(a) || ms(get(b).at) - ms(get(a).at));
    },
    moment(id, { pastOnly = true } = {}) {
      const m = momentRec(id);
      if (!m || (pastOnly && !mDone(m))) return null;
      const out = momentLite(m);
      out.words = clone(m.words);
      out.timing = m.timing;
      out.timing_src = ids(m.timing_src);
      out.quote_check = clone(m.quote_check);
      return out;
    },
    stills: (hid, pastOnly, at, all) => stillsFor(hid, pastOnly === undefined ? true : pastOnly, at === undefined ? now() : at, !!all),
    roomStill: (chamber, at) => roomStillAt(chamber, at === undefined ? now() : at),
    hearingStill: (hid, at) => hearingStillAt(hid, at === undefined ? now() : at),
    count: countObj,
    local: {
      get place() { const p = (L.meta || {}).place || {}; return { ...clone(p), src: ids(BODIES.map((b) => b.src)) }; },
      bodies: () => BODIES.map(bodyLite),
      body(x) {
        const b = bodyRec(x);
        if (!b) return null;
        const out = clone(b);
        Object.assign(out, bodyLite(b));
        out.meetings = (b.meetings || []).map((m) => meetingLite(m, b)).sort((x, y) => x.date.localeCompare(y.date));
        return out;
      },
      meetings({ body, from, to } = {}) {
        const b = body ? bodyRec(body) : null;
        return MEETINGS.filter((m) => (!b || m.body_id === b.id) && (!from || ms(meetingWhen(m)) >= ms(from)) && (!to || ms(dayAt(m.date, "00:00:00")) <= ms(to)))
          .sort((x, y) => x.date.localeCompare(y.date)).map((m) => meetingLite(m, bodyRec(m.body_id)));
      },
      meeting(id) { const m = meetingRec(id); return m ? meetingOut(m) : null; },
      items(id) { const m = meetingRec(id); return m ? (m.items || []).map(itemOut) : []; },
      threads: () => clone(L.threads || []),
      contested: () => (L.contested || []).map((c) => ({ ...clone(c), route: `#/local/item/${c.item}` })),
      bridge: () => clone(L.bridge || null),
    },
    team,
    follows() {
      const m = followMap();
      return Object.entries(m).filter(([, lv]) => lv !== "Off").map(([ref, level]) => ({
        ref, level, type: ref.split(":")[0], name: titleOf(ref), route: route(ref), src: ids(ref, "demo:follows").filter((i) => P[i]),
      }));
    },
    followLevel,
    follow(ref, level) {
      const r = normRef(ref);
      const over = SG.store.get("follows", {}) || {};
      if (level == null) delete over[r]; else over[r] = level;
      SG.store.set("follows", over);
      SG.emit && SG.emit("follows", { ref: r, level: level == null ? null : level });
      return followLevel(r);
    },
    saved,
    save,
    unsave,
    clientWeek,
    clientNumbers,
    clientParas,
    ask,
    search,
    searchText,
    textLine,
    billText,
    codeCitations,
    impactedStakeholders,
    codeQuery,
    billsByCode,
    codeIndexReady,
    codeIndexLoad,
    typo: { budget: typoBudget, edits: editsWithin, vocabularyOf, correctWord, correctQuery },
    route,
    ref: normRef,
    resolve,
    title: titleOf,
    speakerName,
    posted: postedText,
    start(x) { const h = hearingRec(x); return h && hStatus(h) !== "upcoming" ? startOf(h) : null; },
    prov: provOut,
    sources,
  });
})();
