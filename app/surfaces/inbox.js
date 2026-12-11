/* #/alerts: a signed-in reader's alerts, from their account (GET /me/alerts on the StateGov platform, SG.platform).
   What reaches it: what they follow (bills, committees, hearings) and their watch lists, at the level each is set to in
   Settings: an agenda posted, a bill added to or taken off an agenda, a hearing set, a status change, an amendment
   filed, a roll call. Each alert opens the hearing, the agenda or the bill it is about in the app.

   Seen and done (core/alert-state.js, id "p:<alert id>", kept on the reader's account): an alert is new until it is
   opened, then seen. All, Unread and Done filter the feed. Mark all seen marks every new one seen, and also tells the platform (POST /me/alerts/seen), whose own read mark counts as seen.
   The account's read mark (users.alerts_seen_at, GET /me/alerts/seen) heads the page as "Since <time>"; Today shows the same
   line and its own Mark all seen moves the same mark, so the two pages never disagree.
   Opening the page no longer marks anything. The count of new alerts rides beside Alerts in the desktop sidebar and
   the phone Menu sheet ([data-inbox-n]).
   The last list this device loaded is kept (store key inbox), so the page still shows it offline.

   The sample account previews bill activity from the replay. Every alert is cited to its record on the
   platform (platform:alert:<id>), registered in the source list when it arrives. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  /* W106J: the alert tiles' new kinds and the page's rhythm live in styles/alerts.css, linked once */
  if (!document.querySelector('link[href*="styles/alerts.css"]')) {
    const l = document.createElement("link");
    l.rel = "stylesheet"; l.href = "styles/alerts.css";
    document.head.appendChild(l);
  }
  const esc = (s) => SG.esc(s);
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  /* an alert about a place walled off for this org stays in the list, as a row that opens nothing */
  const reach = (h) => (allow(h) && (!/^#\/hearings?\b/.test(h) || can("hearings")) && (!/^#\/bills?\b/.test(h) || can("bills")) &&
    (!/^#\/committees?\b/.test(h) || can("committees")) && (!/^#\/(lists?|progress)\b/.test(h) || can("watch_lists")) &&
    (!/^#\/feedback\b/.test(h) || can("feedback")) ? h : null);
  const db = (fn, fallback) => { try { const v = fn(); return v == null ? fallback : v; } catch (e) { return fallback; } };
  const tag = (...xs) => { const l = ui.ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const IB = (SG.inbox = {});
  const CACHE = "inbox";
  const LIMIT = 100;
  const on = () => !!(SG.platform && SG.platform.signedIn());

  /* the tray glyph joins the kit's sprite (Following keeps the bell) */
  const glyph = () => {
    const sp = document.getElementById("sg-sprite");
    if (!sp || document.getElementById("i-inbox")) return;
    const s = document.createElementNS("http://www.w3.org/2000/svg", "symbol");
    s.setAttribute("id", "i-inbox"); s.setAttribute("viewBox", "0 0 24 24");
    s.innerHTML = '<path d="M4 13.5 6.6 5.5h10.8L20 13.5V18.5H4z"/><path d="M4 13.5h4.6l1.2 2.2h4.4l1.2-2.2H20"/>';
    (sp.querySelector("defs") || sp).appendChild(s);
  };
  if (document.body) glyph(); else document.addEventListener("DOMContentLoaded", glyph);

  /* ---------- the account's alerts ---------- */
  const PROV = () => (window.__PROV__ = window.__PROV__ || {});
  const put = (id, rec) => { const p = PROV(); if (!p[id]) p[id] = rec; return id; };
  const KIND = {
    hearing_start: "Hearing started", action: "Bill action", agenda_posted: "Agenda posted", agenda_published: "Agenda posted", agenda_revised: "Agenda changed", agenda_changed: "Agenda changed",
    hearing_scheduled: "Hearing set", status_changed: "Status", fiscal_impact_posted: "Fiscal impact", amendment_filed: "Amendment filed", agenda_amendment: "Amendment on an agenda",
    amendment_status_changed: "Amendment", vote_recorded: "Roll call", topic_match: "New bill", action_added: "Action", important_action: "Action",
    document_added: "Meeting document", document_removed: "Meeting document", document_revised: "Meeting document",
    review_comment: "Review reply", guest_review_comment: "Review reply", sponsor_changed: "Sponsor", version_added: "New version", committee_referred: "Referred", recommended_for_study: "Interim study",
    watchlist_bill_added: "Added to watch list", new_bill_filed: "New filing",
    bill_run_ping: "Bill called", topic_match_ping: "Topic match", hearing_recap_ready: "Meeting recap",
  };
  const kindOf = (a) => KIND[a.event_type] || String(a.event_type || "Update").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  /* Distinct at-a-glance icon & semantic category per alert type: Review reply, Added to watch list, New filing, New bill,
     Meeting document, Agenda, Hearing, Amendment, Bill move. */
  const categoryOf = (a) => {
    const t = String((a && a.event_type) || "");
    if (t === "watchlist_bill_added") return { cat: "list-add", icon: "plus", label: "Added to watch list", badge: "Added to watch list" };
    if (t === "new_bill_filed") return { cat: "new-filing", icon: "doc", label: "New filing", badge: "New filing" };
    if (t === "bill_run_ping") return { cat: "live", icon: "record", label: "Bill called" };
    if (t === "topic_match_ping") return { cat: "topic", icon: "bell", label: "Topic match" };
    if (t === "hearing_recap_ready") return { cat: "recap", icon: "doc", label: "Meeting recap" };
    if (/review|feedback|nudge/.test(t)) return { cat: "review", icon: "comment", label: "Review reply" };
    if (/^topic_match$|^bill_filed$|^new_bill/.test(t)) return { cat: "new", icon: "plus", label: "New bill" };
    if (/^document_|exhibit/.test(t)) return { cat: "doc", icon: "doc", label: "Meeting document" };
    if (/^hearing_/.test(t)) return { cat: "hearing", icon: "record", label: "Hearing" };
    if (/agenda/.test(t)) return { cat: "agenda", icon: "calendar", label: "Agenda" };
    if (/amend|version_added/.test(t)) return { cat: "amend", icon: "amend", label: "Amendment" };
    return { cat: "bill", icon: "count", label: "Bill move" };
  };
  const register = (a) => put(`platform:alert:${a.id}`, {
    kind: "record", title: `${kindOf(a)}: an alert on your account, from the StateGov platform`, tool: "platform-api /me/alerts",
    url: `${SG.platform.base()}/me/alerts`, pulled_at: a.pulled_at || new Date().toISOString(),
  });
  const countSrc = () => put("platform:alerts", { kind: "record", title: "Your alerts, from the StateGov platform", tool: "platform-api /me/alerts", url: `${SG.platform.base()}/me/alerts`, pulled_at: new Date().toISOString() });

  /* the same change reached through two lists is one alert, listing both */
  const keyOf = (a) => { const p = a.payload || {}; return [a.event_type, a.session_code, a.bill_id, a.committee_id, a.meeting_id, p.change, p.amendment_number, p.vote_id, p.action_id, p.doc_id, p.document_id, p.status, p.comment_id, p.fiscal_impact_id].join("|"); };
  const dedupe = (rows) => {
    const out = [], seen = new Map();
    for (const a of rows) {
      const k = keyOf(a), x = seen.get(k);
      if (x) { if (a.group_label && !x.groups.includes(a.group_label)) x.groups.push(a.group_label); x.read = x.read && a.read; continue; }
      const y = { ...a, groups: a.group_label ? [a.group_label] : [] };
      seen.set(k, y); out.push(y);
    }
    return out;
  };
  let items = null, loadState = "idle";
  const cached = () => { const v = SG.store.get(CACHE, null); return v && Array.isArray(v.items) ? v : null; };
  /* new, seen or done: the reader's mark, else the account's read mark counts as seen */
  const AS = () => SG.alertState;
  const markId = (a) => sampleAccount() ? a.markId || `p:demo:${a.id}` : `p:${a.id}`;
  const sampleAccount = () => !SG.account && location.hostname.replace(/\.$/, "") !== "app.stategov.io";
  const sampleAlerts = () => {
    const events = SG.db.events().reverse();
    const bills = events.filter(e => e.bill_ref && e.title).slice(0, 8);
    const hearings = events.filter(e => e.kind === "hearing_start" && e.hearing && e.title).slice(0, 2);
    const rows = [...bills, ...hearings].map(e => ({
      id: e.id, src: e.src, href: e.bill_ref ? SG.db.route(e.bill_ref) : `#/hearing/${e.hearing}`, bill_id: e.bill,
      event_type: e.kind === "vote" ? "vote_recorded" : e.kind, line: e.title, created_at: e.at, groups: [],
    }));
    const amendments = new Map();
    for (const { a, list, at } of db(() => SG.lane.amendAlerts.items(), [])) {
      if (amendments.has(a.id)) { amendments.get(a.id).groups.push(list.name); continue; }
      if (amendments.size >= 3) continue;
      amendments.set(a.id, { id: a.id, markId: `a:${a.id}`, src: a.src, href: `#/bill/${a.key}`, bill_id: a.key.split(":")[1],
        triage: SG.lane.college.triageOf(a), event_type: "amendment_filed", line: `${a.chamber} amendment ${a.des.replace(/^[HS]/, "")} filed`,
        created_at: new Date(at).toISOString(), groups: [list.name] });
    }
    return rows.concat([...amendments.values()]).sort((a, b) => SG.time.ms(b.created_at) - SG.time.ms(a.created_at));
  };
  const optimisticSeen = new Set();
  const stateOf = (a) => {
    const mid = markId(a);
    const base = AS() ? AS().state(mid, !!a.read) : a.read ? "seen" : "new";
    return base === "new" && optimisticSeen.has(mid) ? "seen" : base;
  };
  IB.stateOf = stateOf;
  const visible = (a) => AS().inApp(AS().eventId(a.event_type));
  const unread = () => (items || []).filter((a) => visible(a) && stateOf(a) === "new").length;
  IB.unread = () => (on() ? unread() : 0);
  IB.items = () => (items || []).slice();
  IB.state = () => loadState;
  IB.countSrc = () => countSrc();

  /* the account's read mark: when this reader last marked the inbox seen, on any device (GET and POST /me/alerts/seen) */
  const SEEN_KEY = "inbox_seen_at";
  let seenAt = (() => { const v = SG.store.get(SEEN_KEY, null); return typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null; })();
  const seenSrc = () => put("platform:alerts-seen", { kind: "record", title: "When you last marked your alerts seen, from the StateGov platform", tool: "platform-api /me/alerts/seen", url: `${SG.platform.base()}/me/alerts/seen`, pulled_at: new Date().toISOString() });
  const takeSeen = (v) => {
    if (typeof v !== "string" || !Number.isFinite(Date.parse(v)) || v === seenAt) return false;
    seenAt = v; SG.store.set(SEEN_KEY, v); return true;
  };
  IB.seenAt = () => (on() ? seenAt : null);
  IB.seenSrc = () => seenSrc();
  /* "Since 3:40 PM" today, "Since Tue 3:40 PM" this week, "Since Nov 28" before that; on the wall clock, Central time */
  const ymdC = (t) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
  IB.sinceLabel = () => {
    const at = IB.seenAt(), t = at ? Date.parse(at) : NaN;
    if (!Number.isFinite(t)) return null;
    const now = Date.now();
    if (ymdC(t) === ymdC(now)) return `Since ${SG.time.clock(at)}`;
    if (now - t < 6 * 864e5) return `Since ${new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short" }).format(new Date(t))} ${SG.time.clock(at)}`;
    return `Since ${new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" }).format(new Date(t))}`;
  };
  /* reviewers' replies not yet seen (the Team and reviews alerts), newest first, for Today's card */
  const REPLY = { review_comment: 1, guest_review_comment: 1 };
  IB.replies = () => (on() ? (items || []).filter((a) => REPLY[a.event_type] && visible(a) && stateOf(a) === "new")
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1)) : []);
  IB.replyLine = (a) => {
    const p = a.payload || {};
    return { who: p.reviewer_name || "Reviewer", bill: a.bill_id || "", snippet: p.snippet || "", src: `platform:alert:${a.id}` };
  };

  /* the count beside Alerts in the sidebar and the Menu sheet */
  const paintCounts = () => {
    const n = IB.unread();
    document.querySelectorAll("[data-inbox-n]").forEach((el) => {
      if (!n) { el.hidden = true; el.textContent = ""; el.setAttribute("data-ui", ""); el.removeAttribute("data-src"); el.removeAttribute("aria-label"); return; }
      el.hidden = false; el.textContent = n > 99 ? "99+" : String(n);
      el.setAttribute("aria-label", `${n} new`);
      el.removeAttribute("data-ui"); el.setAttribute("data-src", countSrc());
    });
  };
  /* the same count as markup, for a nav drawn after the last paint (the Menu sheet, a redrawn sidebar) */
  IB.badge = () => {
    const n = IB.unread();
    return n ? `<span class="sg-nav-n" data-inbox-n data-src="${countSrc()}" aria-label="${n} new">${n > 99 ? "99+" : n}</span>` : `<span class="sg-nav-n" data-inbox-n data-ui hidden></span>`;
  };
  const changed = () => { paintCounts(); SG.emit("inbox", { unread: IB.unread(), state: loadState }); };

  const take = (rows, at) => {
    rows.forEach((a) => { a.pulled_at = at; register(a); });
    items = dedupe(rows);
  };
  let busy = null;
  IB.refresh = () => {
    if (!on()) return Promise.resolve();
    if (busy) return busy;
    loadState = items ? loadState : "loading";
    /* the read mark rides beside the list; a server without the route keeps the last one this device saw */
    const mark = SG.platform.get("/me/alerts/seen").then((r) => (r && r.ok && r.body ? r.body.seen_at : undefined), () => undefined);
    busy = Promise.all([SG.platform.get(`/me/alerts?limit=${LIMIT}`), mark]).then(([r, at0]) => {
      if (at0) takeSeen(at0);
      busy = null;
      if (r.ok && Array.isArray(r.body)) {
        const at = new Date().toISOString();
        take(r.body, at);
        loadState = "ok";
        SG.store.set(CACHE, { at, items: r.body.slice(0, LIMIT) });
      } else {
        loadState = r.status === 0 ? "offline" : r.status === 404 ? "unavailable" : "error";
      }
      changed();
    });
    return busy;
  };
  /* Mark all seen: every new alert seen on the reader's account, and the platform's read mark moved up to the newest */
  IB.markSeen = () => {
    if (!on() || !items || !items.length) return Promise.resolve(false);
    if (AS()) AS().see(items.filter((a) => stateOf(a) === "new").map(markId));
    changed();
    const newest = items.reduce((m, a) => (a.created_at > m ? a.created_at : m), "");
    if (!newest || !items.some((a) => !a.read)) return Promise.resolve(false);
    return SG.platform.post("/me/alerts/seen", { at: newest }).then((r) => {
      if (!r.ok) return false;
      takeSeen((r.body && r.body.seen_at) || new Date().toISOString());
      items.forEach((a) => { if (a.created_at <= newest) a.read = true; });
      const c = cached();
      if (c) { c.items.forEach((a) => { if (a.created_at <= newest) a.read = true; }); SG.store.set(CACHE, c); }
      changed();
      return true;
    });
  };

  /* ---------- an alert, in words ---------- */
  const comName = (a) => {
    const c = a.committee_id ? db(() => SG.db.committee(`committee:${a.committee_id}`), null) : null;
    const raw = (a.payload && a.payload.committee_name) || a.committee_name || "";
    return (c && c.short) || raw.replace(/\s+/g, " ").trim() || "the committee";
  };
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  /* a bare date ("2026-05-04") is that day in Arkansas, not midnight UTC (the evening before there) */
  const dayOf = (a) => {
    let d = a.meeting_date || (a.payload && a.payload.meeting_date);
    if (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)) d = `${d}T12:00:00Z`;
    return d && Number.isFinite(Date.parse(d)) ? SG.time.date(d) : null;
  };
  const n = (x) => (Number.isFinite(+x) && x !== null && x !== "" ? +x : null);
  const lineOf = (a) => {
    const p = a.payload || {}, bill = a.bill_id || "A bill", com = comName(a), day = dayOf(a);
    const committee = /^the /i.test(com) ? com : `the ${com}`;
    const forDay = day ? ` for ${day}` : "";
    switch (a.event_type) {
      case "review_comment": {
        const who = p.reviewer_name || "Reviewer";
        const where = p.where ? ` on ${p.where}` : "";
        const snip = p.snippet ? `: ${p.snippet}` : "";
        return `${bill}: ${who} commented${where}${snip}`;
      }
      case "agenda_changed":
        return p.change === "removed" ? `${bill} taken off ${committee} agenda${forDay}` : `${bill} added to ${committee} agenda${forDay}`;
      case "agenda_posted": case "agenda_published": {
        const k = n(p.bill_count);
        return p.is_cancelled ? `${cap(com)} meeting${forDay} canceled` : `${cap(com)} posted its agenda${forDay}${k ? `, ${k} ${k === 1 ? "bill" : "bills"}` : ""}`;
      }
      case "agenda_revised": return `${cap(com)} revised its agenda${forDay}`;
      case "hearing_scheduled": return `${bill} set for ${com}${day ? ` on ${day}` : ""}`;
      case "status_changed": return `${bill}: ${p.status || p.new_disposition || "status changed"}`;
      case "fiscal_impact_posted": return `${bill}: fiscal impact posted${p.cost_summary ? ` (${p.cost_summary})` : ""}${p.agency ? ` by ${p.agency}` : ""}`;
      case "amendment_filed": return `${bill}: amendment${p.amendment_number ? ` ${p.amendment_number}` : ""} filed`;
      case "agenda_amendment": return `${bill}: amendment${p.amendment_number ? ` ${p.amendment_number}` : ""} on ${committee} agenda${forDay}`;
      case "amendment_status_changed": return `${bill}: amendment${p.amendment_number ? ` ${p.amendment_number}` : ""} ${p.new_status || "changed"}`;
      case "vote_recorded": {
        const y = n(p.yeas), no = n(p.nays);
        return `${bill}: roll call${y != null && no != null ? `, ${y} yea, ${no} nay` : ""}`;
      }
      case "watchlist_bill_added": {
        const list = p.watchlist_name || p.list_name || (a.groups && a.groups[0]) || "your watch list";
        const who = p.added_by_name ? ` by ${p.added_by_name}` : "";
        return `${bill} added to ${list}${who}`;
      }
      case "new_bill_filed": return `${bill}: ${p.title || p.bill_title || "new bill filed"}`;
      case "topic_match": return `${bill}: a new bill that matches ${a.groups && a.groups[0] ? a.groups[0] : "your list"}`;
      case "action_added": case "important_action": return `${bill}: ${p.action_description || "new action"}`;
      case "sponsor_changed": return `${bill}: ${p.sponsor_name || "a sponsor"} ${p.change === "removed" ? "removed as" : "added as"} sponsor`;
      case "version_added": return `${bill}: new version${p.version_label ? ` ${p.version_label}` : ""}`;
      case "committee_referred": return `${bill}: referred to ${p.to_committee_name || "a committee"}`;
      case "document_added": case "document_removed": case "document_revised": {
        const what = p.document_label || p.label || "a document";
        return `${cap(com)}: ${what} ${a.event_type === "document_removed" ? "taken down" : a.event_type === "document_revised" ? "revised" : "posted"}${forDay}`;
      }
      case "recommended_for_study": return `${bill}: recommended for interim study`;
      case "bill_run_ping": return `${bill} called in ${com}`;
      case "topic_match_ping": return `${p.watchlist_name || "Watch list"}: ${p.matched_topic || "topic match"} in ${com}`;
      case "hearing_recap_ready": return `${cap(com)}: cited meeting recap ready`;
      default: return a.bill_id ? `${bill}: ${kindOf(a).toLowerCase()}` : `${cap(com)}: ${kindOf(a).toLowerCase()}`;
    }
  };
  /* where it opens: the hearing (its agenda) for meeting news, else the bill, else the committee */
  const MEETING = { agenda_posted: 1, agenda_published: 1, agenda_revised: 1, agenda_changed: 1, hearing_scheduled: 1, agenda_amendment: 1, document_added: 1, document_removed: 1, document_revised: 1 };
  const hearingRoute = (a) => {
    if (!a.meeting_id && !a.arkleg_meeting_id) return null;
    const hs = ((window.__DATA__ || {}).state || {}).hearings || [];
    const h = hs.find((x) => (a.meeting_id && x.platform_meeting_id === a.meeting_id) || (a.arkleg_meeting_id && String(x.arkleg_meeting_id) === String(a.arkleg_meeting_id)));
    return h ? `#/hearing/${h.hearing_id}` : null;
  };
  /* a bill from a session the app does not carry has no page here: its alert opens the record instead */
  const billRoute = (a) => {
    if (!a.bill_id || !a.session_code) return null;
    const key = `${a.session_code}:${a.bill_id}`, BB = SG.lane && SG.lane.bills;
    if (BB && BB.isOther(key)) { const b = BB.get(key); if (!b || !(BB.shown ? BB.shown(b) : BB.all().includes(b))) return null; }
    return db(() => SG.db.route(`bill:${key}`), null);
  };
  const comRoute = (a) => (a.committee_id ? db(() => SG.db.route(`committee:${a.committee_id}`), null) : null);
  const web = (u) => (typeof u === "string" && /^https:\/\/(www\.)?arkleg\.state\.ar\.us\//.test(u) ? u : null);
  const billPage = (a) => {
    const m = /^(\d{4})[A-Z]\d?$/.exec(a.session_code || "");
    if (!a.bill_id || !m) return null;
    const y = +m[1];
    return `https://www.arkleg.state.ar.us/Bills/Detail?id=${encodeURIComponent(a.bill_id)}&ddBienniumSession=${encodeURIComponent(`${y % 2 ? y : y - 1}/${a.session_code}`)}`;
  };
  /* the record itself: the posted document, the new version's PDF, or the bill's page at the legislature */
  const recordOf = (a) => {
    const p = a.payload || {};
    if (a.event_type === "document_added" || a.event_type === "document_revised") return web(p.document_url);
    if (MEETING[a.event_type]) return null;
    return (a.event_type === "version_added" && web(p.pdf_url)) || billPage(a);
  };
  const markupRoute = (a) => {
    const p = a.payload || {};
    const listId = p.watchlist_id || p.list_id || "";
    const key = a.bill_id && a.session_code ? `${a.session_code}:${a.bill_id}` : "";
    const C = SG.lane && SG.lane.college;
    if (key && C && typeof C.markupRoute === "function") {
      const r = C.markupRoute(key, listId);
      if (r && r !== "#/bills") return r;
    }
    const base = billRoute(a) || (key ? `#/bill/${encodeURIComponent(key)}` : null);
    if (!base) return null;
    return `${base}?text=latest&full=1&markup=1${listId ? `&from=list:${encodeURIComponent(listId)}` : ""}`;
  };
  const routeOf = (a) => {
    if (a.event_type === "watchlist_bill_added") return markupRoute(a) || billRoute(a) || billPage(a);
    if (a.event_type === "new_bill_filed") return billRoute(a) || billPage(a);
    if ((a.event_type === "bill_run_ping" || a.event_type === "topic_match_ping") && a.payload && a.payload.hearing_key) {
      const off = a.payload.hearing_offset_sec;
      return off != null && Number.isFinite(Number(off))
        ? `#/hearing/${encodeURIComponent(a.payload.hearing_key)}?t=${Math.max(0, Math.floor(Number(off)))}`
        : `#/hearing/${encodeURIComponent(a.payload.hearing_key)}?live=1`;
    }
    if (a.event_type === "hearing_recap_ready" && a.payload && a.payload.hearing_key) return `#/hearing/${encodeURIComponent(a.payload.hearing_key)}#recap`;
    if (a.event_type === "review_comment") return "#/feedback";
    if (a.event_type === "fiscal_impact_posted") return billRoute(a) || web(a.payload?.pdf_url) || billPage(a);
    return MEETING[a.event_type] ? hearingRoute(a) || recordOf(a) || comRoute(a) || billRoute(a) : billRoute(a) || hearingRoute(a) || recordOf(a) || comRoute(a);
  };

  /* ---------- the page ---------- */
  /* alerts are account items on the wall clock: ui.accountDate keeps Today and Yesterday to Present and dates them in Past */
  const dayHead = (iso) => ui.accountDate(iso) || "Undated";
  const headline = (a) => {
    const line = sampleAccount() ? a.line : lineOf(a);
    if (a.bill_id && (line.startsWith(a.bill_id + ": ") || line.startsWith(a.bill_id + " ")))
      return cap(line.slice(a.bill_id.length).replace(/^:?\s+/, ""));
    return line;
  };
  const row = (a) => {
    const src = a.src || `platform:alert:${a.id}`;
    const href = reach(sampleAccount() ? a.href : routeOf(a)), st = stateOf(a), id = markId(a);
    const cat = categoryOf(a);
    const title = headline(a);
    const triage = a.triage || a.payload?.triage;
    const action = (label, value, icon) => ui.button(label, { kind: "quiet", size: "s", icon,
      attrs: `data-ib-mark="${value}" data-al-id="${esc(id)}" aria-label="${esc(label + ": " + title)}"` });
    const excerpt = a.payload && a.payload.excerpt ? `<span class="ib-live-excerpt">${esc(a.payload.excerpt)}</span>` : "";
    const badge = cat.badge ? `<span class="ib-badge ib-badge--${cat.cat}" data-ui>${esc(cat.badge)}</span>` : "";
    const markupHref = a.event_type === "watchlist_bill_added" ? reach(markupRoute(a) || href) : null;
    const body = `<span class="ib-dot${st === "new" ? " ib-dot--new" : ""}" aria-hidden="true"></span>` +
      `<span class="ib-tile ib-tile--${cat.cat}" data-ib-cat="${cat.cat}" title="${esc(cat.label)}" aria-hidden="true">${ui.icon(cat.icon)}</span><span class="ib-txt">` +
      `<span class="ib-headline">${a.bill_id ? `<b class="ib-subj">${esc(a.bill_id)}</b>` : ""}${badge}<span class="ib-name">${esc(title)}</span></span>` +
      excerpt +
      `<span class="ib-kind"${triage?.label ? ` data-print-triage="${esc(triage.label)}"` : ""}>${esc([...a.groups, kindOf(a), SG.time.clock(a.created_at)].join(" · "))}` +
      `<span class="vh" data-ui> ${st === "new" ? "New" : st === "done" ? "Done" : "Read"}</span></span></span>`;
    const main = href ? `<a class="ib-row" href="${esc(href)}" data-al-open="${esc(id)}"${href.startsWith("#") ? "" : ' target="_blank" rel="noopener"'}${tag(src)}>${body}</a>` :
      `<div class="ib-row"${tag(src)}>${body}</div>`;
    const markupAct = markupHref ? `<a class="sg-btn sg-btn--secondary sg-btn--s ib-markup-cta" href="${esc(markupHref)}" data-al-open="${esc(id)}" data-ui>Mark up</a>` : "";
    return `<div class="ib-item ib-item--${st}" data-al-state="${st}">${main}<span class="ib-acts">${markupAct}` +
      (st === "new" ? action("Mark read", "read", "read") : "") +
      (st === "done" ? action("Undo", "undone", "again") : action("Done", "done", "check")) + `</span></div>`;
  };
  const NOTE = {
    offline: "No connection.",
    unavailable: "Alerts did not load.",
    error: "Alerts did not load.",
  };
  const coverageAlerts = () => {
    const CV = SG.lane && SG.lane.coverage;
    if (!CV || typeof CV.allPings !== "function") return [];
    return CV.allPings()
      .filter((p) => p.ping_kind === "recap_ready")
      .map((p) => {
        const pid = `coverage:ping:${p.id}`;
        put(pid, {
          kind: "record",
          title: `${p.committee_name || "Committee"}: cited meeting recap`,
          tool: "platform-api /hearing-coverage/pings",
          pulled_at: p.created_at || new Date().toISOString(),
        });
        return {
          id: `cv-${p.id}`,
          markId: `p:cv:${p.id}`,
          src: pid,
          href: `#/hearing/${encodeURIComponent(p.hearing_key)}#recap`,
          bill_id: p.bill_id || "",
          event_type: "hearing_recap_ready",
          line: `${p.committee_name}: cited meeting recap ready`,
          created_at: p.created_at || new Date().toISOString(),
          groups: [p.committee_name].filter(Boolean),
          read: false,
          payload: {
            hearing_key: p.hearing_key,
            committee_name: p.committee_name,
            excerpt: p.excerpt || "",
          },
        };
      });
  };
  const livePingsDeckHtml = (query) => {
    const CV = SG.lane && SG.lane.coverage;
    if (!CV || typeof CV.livePings !== "function" || typeof CV.pingCardHtml !== "function") return "";
    const term = String(query || "").trim().toLowerCase();
    const active = CV.livePings({ activeOnly: true }).filter((p) => {
      if (!term) return true;
      return [p.bill_id, p.committee_name, p.watchlist_name, p.matched_topic, p.match_reason, p.excerpt]
        .join(" ").toLowerCase().includes(term);
    });
    if (!active.length) return "";
    const multi = active.length > 1;
    return `<section class="cv-pings-deck" aria-label="Live committee pings" data-cv-pings-deck>` +
      `<div class="cv-pings-deck-h"><h2 class="cv-pings-deck-t" data-ui><span class="cv-live-dot" aria-hidden="true"></span><span>Live pings</span></h2>` +
      `<span class="cv-sheet-badge" data-ui>${active.length}</span></div>` +
      `<div class="cv-pings-deck-grid${multi ? " cv-pings-deck-grid--multi" : ""}">${active.map((p) => CV.pingCardHtml(p, { dismissible: true })).join("")}</div>` +
    `</section>`;
  };
  const page = (show, category, query, opts = {}) => {
    const phone = !!opts.phone;
    const searchOpen = !!(opts.searchOpen || query);
    const demo = sampleAccount();
    const baseList = demo ? sampleAlerts() : items;
    const covRows = coverageAlerts();
    const list = baseList ? [...covRows, ...baseList].sort((a, b) => SG.time.ms(b.created_at) - SG.time.ms(a.created_at)).filter(visible) : (covRows.length ? covRows.filter(visible) : null);
    const liveDeck = show !== "done" ? livePingsDeckHtml(query) : "";
    const CV = SG.lane && SG.lane.coverage;
    const livePill = CV && typeof CV.statusPillHtml === "function" ? CV.statusPillHtml() : "";
    const cfg = window.SG_CONFIG || {};
    const appUrl = String(cfg.appUrl || "").replace(/\/+$/, "");
    const hasAuth = !!(SG.auth && SG.auth.available());
    const signin = hasAuth ? { kind: "primary", icon: "person", act: "signin" }
      : (cfg.edition !== "community" && appUrl ? { kind: "primary", icon: "person", href: appUrl + "/signin.html?back=" + encodeURIComponent(appUrl + "/#/alerts") } : null);
    const pg = (facts, body, busy, kicker, acts) => ui.page({ title: "Alerts", facts, kicker, body, cls: "ib", flag: demo, actions: acts || (demo && signin ? ui.button("Sign in", signin) : ""), attrs: demo ? "data-mark-scope" : busy ? 'aria-busy="true"' : "" });
    if (!demo && !on()) {
      return pg(null, `<div class="ib-empty">${ui.empty({ icon: "inbox", title: "Sign in for alerts" }) +
        (signin ? `<div class="ib-act">${ui.button("Sign in", signin)}</div>` : "")}</div>`);
    }
    if (!list) {
      if (loadState === "loading" || loadState === "idle") return pg(`<span data-ui>Loading alerts</span>`, "", true);
      return pg(null, `<div class="ib-empty">${ui.empty({ icon: "inbox", title: "Alerts did not load", body: loadState === "offline" ? "No connection." : "", action: { label: "Try again", icon: "again", attrs: "data-ib-retry" } })}</div>`);
    }
    const k = list.filter((a) => stateOf(a) === "new").length;
    const note = NOTE[loadState] ? `<span class="ib-note" data-ui>${esc(NOTE[loadState])}</span>` : "";
    const source = demo ? list.map(a => a.src) : countSrc();
    const since = demo ? null : IB.sinceLabel();
    const badge = `<span class="ib-unread"${tag(source)}>${k} unread</span>` +
      (since ? `<span class="ib-since" data-ib-since${tag(seenSrc())}>${esc(since)}</span>` : "");
    /* the sample inbox leads with Sign in on desktop; on mobile (<720px), secondary actions live in the More sheet so alert #1 sits cleanly above the fold */
    const actions = phone
      ? livePill +
        ui.button("Search alerts", { kind: "secondary", size: "s", icon: "search", iconOnly: true, cls: "ib-mob-btn", attrs: `data-ib-search-toggle aria-expanded="${searchOpen}"` }) +
        ui.button("More alert actions", { kind: "secondary", size: "s", icon: "more", iconOnly: true, cls: "ib-mob-btn", attrs: 'data-ib-more aria-haspopup="dialog"' })
      : (demo && signin ? ui.button("Sign in", { ...signin, size: "s" }) : "") +
        livePill +
        ui.button("Mark all seen", { kind: "quiet", size: "s", attrs: `data-ib-act="seen"${k ? "" : " disabled"}` }) +
        ui.button("Notification settings", { kind: "secondary", size: "s", icon: "settings", href: "#/settings?section=alerts", attrs: "data-ib-settings" });
    const tabs = ui.seg([{value: "all", label: "All"}, {value: "new", label: "Unread"}, {value: "done", label: "Done"}],
      show === "open" ? "all" : show, { aria: "Alert status", name: "ib-show", attrs: "data-ib-show" });
    const statusRows = list.filter(a => AS().match(stateOf(a), show));
    const typed = id => statusRows.filter(a => AS().eventId(a.event_type) === id);
    const active = category !== "all" && typed(category).length ? category : "all";
    const categories = [{ id: "all", filter: "All types" }, ...AS().events].map(({ id, filter }) => {
      const matches = id === "all" ? statusRows : typed(id);
      return matches.length || id === "all" ? `<button type="button" class="ib-filter" data-ib-category="${id}" aria-pressed="${active === id}" data-ui>${esc(filter)} <span${tag(demo ? matches.map(a => a.src) : countSrc())}>${matches.length}</span></button>` : "";
    }).join("");
    const searchClear = query ? `<button type="button" class="ib-search-x" data-ib-search-clear aria-label="Clear search" data-ui>${ui.icon("x")}</button>` : "";
    const searchField = `<label class="ib-search${phone && !searchOpen ? " ib-search--collapsed" : ""}">${ui.icon("search")}<input type="text" role="searchbox" aria-label="Search alerts" placeholder="Search alerts" data-ib-search value="${esc(query)}">${searchClear}</label>`;
    const tools = `<div class="ib-toolbar">${tabs}${!phone || searchOpen ? searchField : ""}</div>` +
      `<div class="ib-filters sg-scroll-x" role="group" aria-label="Event type">${categories}</div>`;
    const term = query.trim().toLowerCase();
    const rows = (active === "all" ? statusRows : typed(active)).filter(a =>
      [a.bill_id, a.title, headline(a), kindOf(a), ...a.groups].join(" ").toLowerCase().includes(term));
    const days = [];
    for (const a of rows) {
      const h = demo ? SG.time.date(a.created_at) : dayHead(a.created_at), last = days[days.length - 1];
      if (last && last.h === h) last.rows.push(a); else days.push({ h, rows: [a] });
    }
    const feed = days.map((d, i) => ui.section({ title: d.h, cls: "ib-sec", attrs: `data-ib-day="${i}"`,
      body: `<div class="ib-list">${d.rows.map(row).join("")}</div>` })).join("");
    const empty = term ? "No matching alerts" : show === "done" ? "No completed alerts" : "You're all caught up";
    return pg(note, tools + liveDeck + (feed || (liveDeck ? "" : ui.empty({ icon: "inbox", title: empty }))), false, badge, actions);
  };

  SG.surface("inbox", {
    routes: ["/alerts"],
    render(route, root) {
      if (SG.shell && SG.shell.back) SG.shell.back("#/today");
      glyph();
      const q = route.query || {};
      const mqPhone = typeof matchMedia === "function" ? matchMedia("(max-width: 719px)") : { matches: false, addEventListener() {}, removeEventListener() {} };
      let show = AS() && AS().filterOk(q.show) ? q.show : "all";
      let last = "", category = "all", lastShow = show, query = "", searchOpen = false, timer, dead = false;
      let pendingSeenCommit = null;
      const flushPendingSeen = () => {
        if (!pendingSeenCommit) return;
        const job = pendingSeenCommit;
        pendingSeenCommit = null;
        clearTimeout(job.timer);
        job.commit();
      };
      const revealChip = (chip) => {
        const strip = chip && chip.closest(".ib-filters");
        if (!strip || strip.scrollWidth <= strip.clientWidth) return;
        const cs = getComputedStyle(strip);
        const padL = parseFloat(cs.paddingLeft) || 0;
        const padR = parseFloat(cs.paddingRight) || 0;
        const sr = strip.getBoundingClientRect();
        const cr = chip.getBoundingClientRect();
        if (cr.left < sr.left + padL) strip.scrollLeft -= (sr.left + padL - cr.left);
        else if (cr.right > sr.right - padR) strip.scrollLeft += (cr.right - (sr.right - padR));
      };
      const paint = () => {
        if (dead) return;
        const html = page(show, category, query, { phone: mqPhone.matches, searchOpen });
        if (html === last) return;
        /* keep focus on the control that changed the page */
        const f = document.activeElement;
        const focused = root.contains(f);
        const selector = focused && (f.matches("[data-ib-search]") ? "[data-ib-search]" :
          f.matches("[data-ib-category]") ? `[data-ib-category="${f.dataset.ibCategory}"]` :
          f.matches("[data-ib-show]") ? `[data-ib-show][data-val="${f.dataset.val}"]` :
          f.dataset.alId ? `[data-ib-mark][data-al-id="${CSS.escape(f.dataset.alId)}"]` : "");
        const search = root.querySelector("[data-ib-search]");
        const selection = search && [search.selectionStart, search.selectionEnd];
        const prevFilters = root.querySelector(".ib-filters");
        const filtersScroll = prevFilters ? prevFilters.scrollLeft : 0;
        const prevPressed = prevFilters?.querySelector('[data-ib-category][aria-pressed="true"]')?.dataset.ibCategory || "";
        const statusChanged = show !== lastShow;
        lastShow = show;
        last = html;
        root.innerHTML = html;
        ui.wire(root);
        if (ui.syncSegs) ui.syncSegs(root);
        const nextFilters = root.querySelector(".ib-filters");
        const nextActive = nextFilters?.querySelector('[data-ib-category][aria-pressed="true"]') || null;
        const nextPressed = nextActive?.dataset.ibCategory || "";
        if (nextFilters && !statusChanged && filtersScroll) nextFilters.scrollLeft = filtersScroll;
        const field = root.querySelector("[data-ib-search]");
        if (search && field) field.value = search.value;
        const target = selector ? (root.querySelector(selector) || root.querySelector('[data-ib-show][aria-pressed="true"]')) : null;
        if (target) {
          target.focus({ preventScroll: true });
          if (f === search && field) field.setSelectionRange(...selection);
        }
        if (target && target.matches("[data-ib-category]")) revealChip(target);
        else if (nextActive && (statusChanged || (prevPressed && nextPressed && nextPressed !== prevPressed))) revealChip(nextActive);
      };
      const markAllSeen = (fromEl) => {
        const isDemo = sampleAccount();
        const covUnseenIds = coverageAlerts().filter(visible).filter((a) => stateOf(a) === "new").map(markId);
        const baseUnseenIds = (isDemo ? sampleAlerts() : (items || [])).filter(visible).filter((a) => stateOf(a) === "new").map(markId);
        const unseenIds = [...new Set([...covUnseenIds, ...baseUnseenIds])];
        if (!unseenIds.length) return;
        flushPendingSeen();
        unseenIds.forEach((mid) => optimisticSeen.add(mid));
        paintCounts();
        paint();
        const commit = () => {
          unseenIds.forEach((mid) => optimisticSeen.delete(mid));
          if (isDemo) AS().see(unseenIds);
          else {
            if (covUnseenIds.length) AS().see(covUnseenIds);
            if (baseUnseenIds.length) IB.markSeen();
          }
        };
        const commitTimer = setTimeout(() => {
          if (pendingSeenCommit && pendingSeenCommit.timer === commitTimer) {
            pendingSeenCommit = null;
            commit();
          }
        }, 6000);
        pendingSeenCommit = { timer: commitTimer, commit };
        if (ui.toast) {
          ui.toast("Marked all seen", {
            icon: "check",
            from: fromEl,
            undo: () => {
              if (pendingSeenCommit && pendingSeenCommit.timer === commitTimer) {
                clearTimeout(commitTimer);
                pendingSeenCommit = null;
              }
              unseenIds.forEach((mid) => optimisticSeen.delete(mid));
              paintCounts();
              paint();
            },
          });
        }
      };
      const openMoreSheet = (from) => {
        const demo = sampleAccount();
        const baseList = demo ? sampleAlerts() : (items || []);
        const covRows = coverageAlerts();
        const list = [...covRows, ...baseList].filter(visible);
        const k = list.filter((a) => stateOf(a) === "new").length;
        const cfg = window.SG_CONFIG || {};
        const appUrl = String(cfg.appUrl || "").replace(/\/+$/, "");
        const hasAuth = !!(SG.auth && SG.auth.available());
        const signinHref = !hasAuth && cfg.edition !== "community" && appUrl
          ? appUrl + "/signin.html?back=" + encodeURIComponent(appUrl + "/#/alerts")
          : "";
        const body = `<div class="sg-menu sg-menu--sheet" role="menu">` +
          (demo && (hasAuth || signinHref)
            ? (hasAuth
                ? `<button type="button" class="sg-menu-i" data-ib-sheet-signin data-ui>${ui.icon("person")}<span>Sign in</span></button>`
                : `<a class="sg-menu-i" href="${esc(signinHref)}" data-ui>${ui.icon("person")}<span>Sign in</span></a>`)
            : "") +
          `<button type="button" class="sg-menu-i" data-ib-sheet-seen${k ? "" : " disabled"} data-ui>${ui.icon("check")}<span>Mark all seen</span>${k ? `<span class="sg-menu-aside">${k}</span>` : ""}</button>` +
          `<a class="sg-menu-i" href="#/settings?section=alerts" data-ib-sheet-settings data-ui>${ui.icon("settings")}<span>Notification settings</span></a>` +
          `</div>`;
        const rec = ui.sheet(body, { title: "Alert actions", from, as: "sheet" });
        const panel = rec && rec.panel;
        if (!panel) return;
        panel.addEventListener("click", (ev) => {
          const el = ev.target && ev.target.closest ? ev.target.closest("[data-ib-sheet-seen],[data-ib-sheet-settings],[data-ib-sheet-signin]") : null;
          if (!el) return;
          if (el.hasAttribute("data-ib-sheet-seen")) {
            ev.preventDefault();
            ui.closeLayer(rec);
            markAllSeen(from);
            return;
          }
          if (el.hasAttribute("data-ib-sheet-signin")) {
            ev.preventDefault();
            ui.closeLayer(rec);
            if (SG.auth && SG.auth.enter) SG.auth.enter().catch(() => {});
            return;
          }
          if (el.hasAttribute("data-ib-sheet-settings")) {
            ui.closeLayer(rec);
          }
        });
      };
      const onInput = (e) => {
        if (!e.target.matches("[data-ib-search]")) return;
        clearTimeout(timer);
        timer = setTimeout(() => { query = e.target.value; paint(); }, 150);
      };
      const onClick = (e) => {
        if (e.target.closest("[data-ib-search-toggle]")) {
          e.preventDefault();
          searchOpen = !searchOpen;
          if (!searchOpen && query) query = "";
          paint();
          if (searchOpen) root.querySelector("[data-ib-search]")?.focus({ preventScroll: true });
          return;
        }
        if (e.target.closest("[data-ib-search-clear]")) {
          e.preventDefault();
          query = "";
          paint();
          root.querySelector("[data-ib-search]")?.focus({ preventScroll: true });
          return;
        }
        const moreBtn = e.target.closest("[data-ib-more]");
        if (moreBtn && root.contains(moreBtn)) {
          e.preventDefault();
          openMoreSheet(moreBtn);
          return;
        }
        if (e.target.closest("[data-ib-retry]")) {
          const refresh = IB.refresh();
          paint();
          refresh.then(paint);
          return;
        }
        const type = e.target.closest("[data-ib-category]");
        if (type) {
          category = type.dataset.ibCategory;
          paint();
          const chip = root.querySelector(`[data-ib-category="${CSS.escape(category)}"]`) || type;
          revealChip(chip);
          return;
        }
        const t = e.target && e.target.closest ? e.target.closest("[data-ib-mark], [data-ib-act]") : null;
        if (!t || !root.contains(t)) return;
        e.preventDefault();
        if (t.getAttribute("data-ib-act") === "seen") {
          markAllSeen(t);
          return;
        }
        if (t.dataset.ibMark === "read") { AS().see(t.dataset.alId); return; }
        const done = t.getAttribute("data-ib-mark") === "done";
        AS().setDone([t.getAttribute("data-al-id")], done);
        if (ui.toast) ui.toast(done ? "Marked done" : "Marked not done", { from: t });
      };
      const onSeg = (x) => { if (x && x.name === "ib-show" && root.contains(x.el) && AS().filterOk(x.value)) { show = x.value; category = "all"; paint(); } };
      root.addEventListener("input", onInput);
      root.addEventListener("click", onClick);
      if (mqPhone.addEventListener) mqPhone.addEventListener("change", paint);
      else if (mqPhone.addListener) mqPhone.addListener(paint);
      paint();
      if (on()) IB.refresh().then(paint);
      const offs = [
        () => {
          if (mqPhone.removeEventListener) mqPhone.removeEventListener("change", paint);
          else if (mqPhone.removeListener) mqPhone.removeListener(paint);
        },
        SG.on("seg", onSeg), SG.on("inbox", paint), SG.on("coverage:pings", paint), SG.on("alert-marks", () => { paintCounts(); paint(); }),
      ];
      return { title: "Alerts", tab: "alerts", cleanup: () => { flushPendingSeen(); dead = true; clearTimeout(timer); root.removeEventListener("input", onInput); root.removeEventListener("click", onClick); offs.forEach((off) => off()); if (SG.shell.rail) SG.shell.rail(null); } };
    },
  });

  /* ---------- keep the count current ---------- */
  const start = () => {
    glyph();
    if (!on()) return;
    const c = cached();
    if (c && !items) { take(c.items, c.at); loadState = "cached"; }
    paintCounts();
    IB.refresh();
    setInterval(() => { if (document.visibilityState === "visible") IB.refresh(); }, 5 * 60e3);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") IB.refresh(); });
    window.addEventListener("online", () => IB.refresh());
  };
  SG.on("route", () => requestAnimationFrame(paintCounts));
  SG.on("alert-marks", () => requestAnimationFrame(paintCounts));
  SG.on("alert-matrix", changed);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else setTimeout(start, 0);
})();
