/* Expert feedback: ask the people who know an area how a bill affects you, track who answered, and write one position
   from what they said (docs/specs/system-sharing.md, phase 1, for one organization).

   SG.lane.feedback (F) holds the model; the screens are the bill page's "Expert feedback" block (added after the
   college desk's block, so both bill pages show it), the Feedback page (#/feedback, surfaces/feedback.js) and the
   expert's page.

   How a request travels:
   - Signed in, each person gets a real link through the platform's review links (api/reviews.py, the same route Send
     for review uses). The link needs no account and opens review.html, which sees the question "How does this affect
     us?" and shows the expert form (core/review-page.js). The server only ever shows a link its own person's answers,
     so no expert sees another's. The answer comes back as that link's comment: its first line is the stance
     ("Stance: Concerns"), the rest is the comment. The due day rides in the question.
   - Signed out (the sample account), the experts are the Demo reviewers and the expert's page is a preview inside the
     app (#/feedback/answer/<request>/<person>). Nothing is emailed.
   - Signed in, StateGov emails each person their request (purpose "feedback" on api/reviews.py, platform org mail),
     and the nudge sheet's Send reminder emails a reminder with the same link. Every send is logged (Settings, Email
     sent); in the platform's test mode they are logged and not sent, and the reader copies the links instead.
   The request itself (who was asked, the due day, the note, the bill as sent) and the position written from the answers
   are kept by SG.feedbackStore (core/feedback-store.js), on the account when signed in.

   An answer heard by phone, on a Zoom or video call, in person or in an email can be logged by the liaison: the same
   four answers, a comment, how it was given and the day. It is kept on the person's record on the request (people[].
   logged: {stance, comment, how, on, at}), saved with the request through SG.feedbackStore, and always shows as logged
   by the liaison, never as the expert's own answer. Someone who was never sent a link can be added to a request with
   a logged answer (people[].added: true); they have no link, so no nudge or expert view.

   The position written from the answers is the reader's position on the bill (SG.lane.bills.setMine), so it shows on
   Bills, in the bill report and in client reports like any position. A stance never becomes a position by itself:
   "Concerns" is not "Oppose". The liaison picks. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const esc = (s) => SG.esc(s);
  const F = ((SG.lane = SG.lane || {}).feedback = {});
  const FS = () => SG.feedbackStore;
  const C = () => SG.lane && SG.lane.college;
  const B = () => SG.lane && SG.lane.bills;
  const db = (fn, d = null) => { try { const v = fn(); return v == null ? d : v; } catch (e) { return d; } };
  const ids = (...xs) => ui.ids(...xs);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const flag = () => ui.flag("demo");
  const dot = `<span class="fb-dot" aria-hidden="true">·</span>`;

  F.QUESTION = "How does this affect us?";
  F.STANCES = [
    { value: "supports", label: "Supports" },
    { value: "amended", label: "Support as amended" },
    { value: "concerns", label: "Concerns" },
    { value: "opposes", label: "Opposes" },
    { value: "none", label: "No impact" },
  ];
  /* how an answer the liaison logged was given */
  F.HOW = [
    { value: "phone", label: "Phone call", said: "phone call" },
    { value: "video", label: "Zoom or video call", said: "Zoom or video call" },
    { value: "person", label: "In person", said: "in person" },
    { value: "email", label: "Email", said: "email" },
  ];
  F.howLabel = (v) => (F.HOW.find((h) => h.value === v) || {}).label || "";
  F.howSaid = (v) => (F.HOW.find((h) => h.value === v) || {}).said || "";
  F.stanceLabel = (v) => (F.STANCES.find((s) => s.value === v) || {}).label || "";
  /* a person's initials: from their name, else from the part of their email before the @ only (never the domain, so
     "user@school.edu" is "US", not "UE"). A local part in pieces ("dana.tester", "d_tester+gr") takes one letter from
     each of the first two; one piece takes its first two letters. */
  /* a person's name, never an email address: older records saved the address as the name; they read as no name */
  F.nameOf = (n) => { const x = String(n || "").trim(); return x && !x.includes("@") ? x : ""; };
  F.initials = (name, email) => {
    const pick = (w) => (String(w).match(/[\p{L}\p{N}]/u) || [""])[0];
    const nm = String(name || "").trim();
    if (nm && !nm.includes("@")) {
      const ws = nm.replace(/\(.*?\)/g, " ").split(/\s+/).map(pick).filter(Boolean);
      if (ws.length) return (ws.length > 1 ? ws[0] + ws[ws.length - 1] : ws[0]).toUpperCase();
    }
    const local = String((nm.includes("@") ? nm : email) || "").trim().split("@")[0];
    const parts = local.split(/[._+-]+/).filter((x) => pick(x));
    if (parts.length > 1) return (pick(parts[0]) + pick(parts[1])).toUpperCase();
    if (parts.length === 1) return (parts[0].match(/[\p{L}\p{N}]/gu) || []).slice(0, 2).join("").toUpperCase() || "?";
    return "?";
  };
  F.NOTE = "Before we take a position, I need your take on how this bill affects your area. Read the summary and share your stance.";

  F.live = () => !!db(() => C().live(), false);
  F.now = () => (F.live() ? Date.now() : SG.clock.now());
  const today = () => SG.time.ymd(F.now());

  /* ---------- due days: business days, Monday to Friday ---------- */
  F.addWorkdays = (ymd, n) => {
    const d = new Date(`${ymd}T12:00:00Z`);
    let left = n;
    while (left > 0) { d.setUTCDate(d.getUTCDate() + 1); const w = d.getUTCDay(); if (w !== 0 && w !== 6) left--; }
    return d.toISOString().slice(0, 10);
  };
  F.defaultDue = () => F.addWorkdays(today(), 2);
  /* due by the end of the working day, 5 PM Central */
  F.dueMs = (ymd) => SG.time.ms(SG.time.at(ymd, "17:00:00"));
  F.dueText = (ymd) => (ymd ? SG.time.date(SG.time.at(ymd, "12:00:00")) : "");
  const dayText = (ms) => (ms ? SG.time.date(ms) : "");
  const whenText = (ms) => (ms ? `${SG.time.date(ms)}, ${SG.time.clock(ms)}` : "");

  /* ---------- the answer as the review link carries it ---------- */
  const STANCE_RE = /^Stance: (Supports|Support as amended|Concerns|Opposes|No impact)[ \t]*(?:\r?\n+|$)/;
  F.encode = (stance, comment) => `Stance: ${F.stanceLabel(stance)}${comment ? `\n\n${comment}` : ""}`;
  F.parse = (body) => {
    const m = STANCE_RE.exec(String(body || ""));
    if (!m) return { stance: null, comment: String(body || "").trim() };
    return { stance: (F.STANCES.find((s) => s.label === m[1]) || {}).value || null, comment: String(body).slice(m[0].length).trim() };
  };
  /* the sections or lines the sender points at ride in the question in plain words, the way Send for review writes them,
     so the email and review.html read the same: "Look at sections 3 and 5. Look at lines 12 to 18." */
  const andList = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  F.focusText = (fo) => {
    if (!fo) return "";
    const out = [];
    if (fo.sections && fo.sections.length) out.push(`Look at ${fo.sections.length === 1 ? "section" : "sections"} ${andList(fo.sections)}.`);
    if (fo.lines) out.push(fo.lines[1] && fo.lines[1] !== fo.lines[0] ? `Look at lines ${fo.lines[0]} to ${fo.lines[1]}.` : `Look at line ${fo.lines[0]}.`);
    return out.join(" ");
  };
  /* the short form on a request card: "Section 3, lines 12 to 18" */
  F.focusShort = (fo) => {
    if (!fo) return "";
    const out = [];
    if (fo.sections && fo.sections.length) out.push(`${fo.sections.length === 1 ? "Section" : "Sections"} ${andList(fo.sections)}`);
    if (fo.lines) out.push(fo.lines[1] && fo.lines[1] !== fo.lines[0] ? `lines ${fo.lines[0]} to ${fo.lines[1]}` : `line ${fo.lines[0]}`);
    const t = out.join(", ");
    return t ? t[0].toUpperCase() + t.slice(1) : "";
  };
  /* what the sender typed: "3, 5", "Section 3", "lines 12-18", "line 14", "sections 2 and 4, lines 3 to 9" */
  F.parseFocus = (text) => {
    const raw = String(text || "").trim();
    if (!raw) return { focus: null };
    let rest = raw.toLowerCase();
    let lines = null;
    const lm = /\blines?\s*(\d{1,4})(?:\s*(?:-|to|through)\s*(\d{1,4}))?/.exec(rest);
    if (lm) {
      const a = +lm[1], b = lm[2] ? +lm[2] : a;
      if (!a || !b) return { error: "Line numbers start at 1." };
      lines = a <= b ? [a, b] : [b, a];
      if (lines[1] - lines[0] > 200) return { error: "Point at 200 lines or fewer." };
      rest = rest.replace(lm[0], " ");
    }
    const sections = [...new Set((rest.replace(/\bsections?\b|\band\b|&/g, " ").match(/\b\d{1,4}[a-z]?\b/g) || []).map((x) => x.toUpperCase()))].slice(0, 8);
    const left = rest.replace(/\bsections?\b|\band\b|&|[\s,.;]+|\b\d{1,4}[a-z]?\b/g, "");
    if (left || (!sections.length && !lines)) return { error: "Write sections like 3, 5 or lines like 12-18." };
    return { focus: { sections, lines } };
  };
  /* the same focus on the review link, so review.html marks and scrolls to it: ?sections=3,5&lines=12-18 */
  F.withFocus = (link, fo) => {
    if (!link || !fo || (!(fo.sections || []).length && !fo.lines)) return link;
    try {
      const u = new URL(link, location.href);
      if ((fo.sections || []).length) u.searchParams.set(fo.sections.length === 1 ? "section" : "sections", fo.sections.join(","));
      if (fo.lines) u.searchParams.set(fo.lines[0] === fo.lines[1] ? "line" : "lines", fo.lines[0] === fo.lines[1] ? String(fo.lines[0]) : `${fo.lines[0]}-${fo.lines[1]}`);
      return u.href;
    } catch (e) { return link; }
  };
  /* the question line carries the focus and the day only: the sender's own note is what the reviewer reads first, and
     review.html falls back to F.QUESTION when the sender wrote nothing (older requests still open with it) */
  F.question = (due, fo) => [F.focusText(fo), `Please answer by ${F.dueText(due)}.`].filter(Boolean).join(" ");

  /* ---------- the bill as it is sent ---------- */
  F.key = (b) => (b && b.key) || String(b || "").replace(/^bill:/, "");
  F.bill = (key) => db(() => C().bill(key), null) || db(() => B().get(key), null);
  F.summary = (key) => {
    const b = F.bill(key), a = b && db(() => B().analysis(b), null);
    return a && a.lead ? String(a.lead) : "";
  };
  const snapshot = (key) => {
    const b = F.bill(key), c = C();
    const v = db(() => c.version(key), null), st = db(() => c.stage(key), null);
    return {
      id: (b && b.id) || key.split(":")[1] || key,
      title: db(() => c.title(key), "") || db(() => B().title(b), "") || "",
      session: db(() => c.sessionShort(key.split(":")[0]), "") || key.split(":")[0],
      version: v ? v.label : "",
      vcount: v && v.count ? v.count : 0,
      stage: st ? st.text : "",
      summary: F.summary(key),
      pdf: db(() => c.actPdf(key), null) || db(() => c.pdf(key), null) || (b && b.pdf) || "",
    };
  };

  /* ---------- amended since review: the bill has a newer text than the one the request was sent with ---------- */
  const countOf = (value) => value != null && /^\d+$/.test(String(value)) ? Number(value) : null;
  const billRevision = (key, version, serverBill) => {
    const bill = F.bill(key);
    const detail = SG.db?.bill?.(key);
    return {
      id: serverBill?.version_id ?? bill?.version_id ?? detail?.version_id ?? version?.version_id,
      count: countOf(serverBill?.amendment_count) ?? countOf(bill?.amendment_count) ?? countOf(detail?.amendment_count) ??
        (Array.isArray(bill?.amendments) ? bill.amendments.length : countOf(version?.n)),
      amendedAt: serverBill?.latest_amendment_at ?? bill?.latest_amendment_at ?? detail?.latest_amendment_at,
    };
  };
  F.amendedSince = (r) => {
    if (!r) return null;
    const version = db(() => C().version(r.key), null), review = rvOf(r);
    const current = billRevision(r.key, version, review?.bill);
    const id = review?.reviewed_version_id ?? r.reviewed_version_id;
    const count = countOf(review?.reviewed_amendment_count ?? r.reviewed_amendment_count);
    const hasId = id != null && current.id != null, hasCount = count != null && current.count != null;
    const at = review?.reviewed_at ?? r.reviewed_at ?? review?.updated_at ?? r.at;
    const reviewed = typeof at === "number" ? at : Date.parse(at);
    const snapshotChanged = version && r.bill?.version &&
      (version.label !== r.bill.version || (r.bill.vcount && version.count > r.bill.vcount));
    const changed = (hasId && String(id) !== String(current.id)) || (hasCount && current.count > count) ||
      (!hasId && snapshotChanged) || (!hasId && !hasCount && Date.parse(current.amendedAt || version?.d) > reviewed);
    return changed ? { ...version, label: version?.label || "Updated text" } : null;
  };
  /* the note for asking the same people again about the newer text */
  F.againNote = (r, v) => `${r.bill?.id || r.key} changed after I asked on ${dayText(r.at)}. It is now ${v.label}${v.d ? ` as of ${F.dueText(String(v.d).slice(0, 10))}` : ""}. Read the updated version and share your stance again.`;

  /* ---------- provenance: each request is the reader's own record ---------- */
  const prov = () => SG.prov || (window.__PROV__ = window.__PROV__ || {});
  F.src = (r) => {
    const id = `feedback:${r.id}`;
    if (!prov()[id]) prov()[id] = { kind: r.review_id ? "account" : "setting", title: `Your request for expert feedback on ${(r.bill && r.bill.id) || r.key}, sent ${dayText(r.at)}${r.review_id ? ", kept in your StateGov account" : ", kept on this device"}`, tool: "SG.feedbackStore", pulled_at: new Date().toISOString() };
    return id;
  };
  F.synSrc = (key) => {
    const id = `feedback-position:${key}`;
    if (!prov()[id]) prov()[id] = { kind: "setting", title: "The position you wrote from the expert answers", tool: "SG.feedbackStore", pulled_at: new Date().toISOString() };
    return id;
  };
  const demoExpertSrc = "demo:college-reviewers";
  if (!prov()["setting:feedback-experts"]) prov()["setting:feedback-experts"] = { kind: "setting", title: "People you saved to ask for expert feedback", tool: "SG.feedbackStore" };
  if (!prov()["setting:feedback-groups"]) prov()["setting:feedback-groups"] = { kind: "setting", title: "Reviewer groups you named and saved", tool: "SG.store feedback_groups" };
  if (!prov()["demo:feedback-groups"]) prov()["demo:feedback-groups"] = { kind: "demo", title: "Sample reviewer groups", note: "Made-up groups of the Demo reviewers. Name your own to replace them." };

  /* ---------- requests ---------- */
  F.requests = () => (FS() ? FS().requests() : []);
  F.request = (id) => (FS() ? FS().request(id) : null);
  F.forBill = (key) => F.requests().filter((r) => r.key === F.key(key));
  /* the review request behind a live request, once the platform's list has loaded */
  const rvOf = (r) => (r.review_id ? (db(() => C().rv().items, []) || []).find((x) => String(x.id) === String(r.review_id)) || null : null);
  F.rvLoaded = () => db(() => C().rv().state, "idle") === "ok";

  /* one person's state on a request: answered (stance, comment, when), opened, overdue, link revoked */
  F.state = (r, p) => {
    let a = null, opened = null, closed = false, link = null, pending = false, notes = [];
    if (r.review_id) {
      const rv = rvOf(r);
      if (!rv) pending = !F.rvLoaded();
      const rc = rv && (rv.recipients || []).find((x) => String(x.id) === String(p.rid));
      if (rc) { opened = rc.opened_at ? SG.time.ms(rc.opened_at) : null; closed = rc.status !== "open"; link = rc.link ? F.withFocus(rc.link, r.focus) : null; }
      /* every comment from this person's link, newest first: the newest whole-bill stance speaks for them, and each
         comment on a line or a section stays beside it as a note */
      const cs = rv ? (rv.comments || []).filter((c) => String(c.recipient_id) === String(p.rid))
        .sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))
        .map((c) => { const x = F.parse(c.body); return { id: c.id, anchor: c.anchor || "bill", page: c.page, line: c.line, section: c.section, where: c.where, quote: c.quote, body: x.comment, stance: x.stance, at: SG.time.ms(c.created_at), src: db(() => C().rvCommentSrc(c), null) }; }) : [];
      const whole = cs.filter((c) => c.anchor === "bill"), stances = whole.filter((c) => c.stance);
      const hit = stances[0] || whole[0] || null;
      notes = cs.filter((c) => c.anchor !== "bill").reverse();
      if (hit) a = { id: hit.id, stance: hit.stance, comment: hit.body, at: hit.at, src: hit.src, changed: stances.length > 1 };
      else if (cs.length) a = { stance: null, comment: "", at: cs[0].at, src: cs[0].src, changed: false };
    } else {
      const d = FS() ? FS().answer(p.id) : null;
      /* a stance is optional: a comment alone is an answer on the whole bill */
      if (d) { opened = d.opened || null; if (d.stance || (d.comment && d.at)) a = { stance: d.stance || null, comment: d.comment || "", at: d.at, changed: !!d.changed }; }
      /* the expert view on this device can carry comments on lines and sections too, the same shape as a link's */
      if (d && Array.isArray(d.notes)) notes = d.notes.filter((c) => c && (c.anchor === "line" || c.anchor === "section")).slice(0, 40)
        .map((c, i) => ({ id: c.id || `${p.id}-n${i}`, anchor: c.anchor, page: c.page, line: c.line, section: c.section, where: c.where, quote: c.quote || "", body: String(c.body || ""), at: c.at || d.at, src: F.src(r) }));
    }
    if (p.revoked) closed = true;
    /* an answer the liaison logged: it speaks for the person when it is newer than anything from their link */
    const lg = p.logged && (p.logged.stance || p.logged.comment) ? p.logged : null;
    if (lg && (!a || (lg.at || 0) >= (a.at || 0))) a = { stance: lg.stance || null, comment: lg.comment || "", at: lg.at, on: lg.on, how: lg.how, logged: true, changed: false };
    if (p.added && !a) pending = false;
    const late = !a && !r.closed && F.now() > F.dueMs(r.due);
    let text, tone;
    if (a) { text = a.stance ? F.stanceLabel(a.stance) : "Answered"; tone = a.stance || "done"; }
    else if (pending) { text = "Checking"; tone = "new"; }
    else if (closed) { text = "Link revoked"; tone = "new"; }
    else if (late) { text = opened ? "Overdue, opened" : "Overdue, not opened"; tone = "late"; }
    else if (opened) { text = "Opened, not answered"; tone = "open"; }
    else { text = "Not opened yet"; tone = "new"; }
    return { answered: !!a, a, notes, opened, closed, late, link, pending, text, tone };
  };
  /* a comment on a line or a section: where it sits in words, and the bill reader opened at that place */
  F.anchored = (c) => !!c && ((c.anchor === "line" && c.page != null && c.line != null) || (c.anchor === "section" && !!c.section));
  F.whereText = (c) => (c.anchor === "line" && c.page != null && c.line != null ? `Page ${c.page}, line ${c.line}${c.section ? ` · Section ${c.section}` : ""}`
    : c.anchor === "section" && c.section ? `Section ${c.section}` : "On the whole bill");
  /* the bill reader opened at a comment's printed line or section, with Comments open there (surfaces/bill.js reads
     ?read=1&line= and ?read=1&section=); a comment on the whole bill opens the reader at the top */
  F.noteHref = (key, c) => {
    const base = db(() => C().route(key), "#/bills");
    if (base === "#/bills") return "";
    return c && c.anchor === "line" && c.page != null && c.line != null ? `${base}?read=1&line=${encodeURIComponent(`${c.page}-${c.line}`)}`
      : c && c.anchor === "section" && c.section ? `${base}?read=1&section=${encodeURIComponent(c.section)}` : "";
  };
  F.readHref = (key) => {
    const base = db(() => C().route(key), "#/bills");
    return base === "#/bills" ? "" : `${base}?read=1&markup=1`;
  };

  /* ---------- every outside reviewer's comment on one bill, for the bill reader's Comments panel (components/marks.js) ----------
     Signed in, each review link's comments on the bill (GET /org/reviews or /me/reviews, every request sent on it);
     on the sample account, each answer given in the expert view on this device. Newest first within a place.
     [{id, who, role, stance, anchor, page, line, section, quote, body, at (ms), src, demo}]
     anchor is "bill" (a whole-bill answer or comment, including every comment sent from the review page's PDF view;
     page, line, section and quote are null or empty), "line" (page, line, quote) or "section" (section, quote). stance
     is null when the reviewer wrote a comment without picking one. */
  F.billComments = (key) => {
    const k = F.key(String(key || "").replace(/^bill:/, ""));
    const out = [], c = C();
    const reqs = F.forBill(k);
    const byRid = new Map();
    reqs.forEach((r) => r.people.forEach((p) => { if (p.rid) byRid.set(String(p.rid), p); }));
    if (F.live() && c) {
      (db(() => c.liveFor(k), []) || []).forEach((rv) => {
        const rs = rv.recipients || [];
        (rv.comments || []).forEach((cm) => {
          const x = F.parse(cm.body), rc = rs.find((y) => String(y.id) === String(cm.recipient_id)) || {}, p = byRid.get(String(cm.recipient_id)) || {};
          if (!x.stance && !x.comment) return;
          out.push({ id: `rv-${cm.id}`, who: p.name || cm.reviewer_name || rc.reviewer_name || rc.name || p.email || rc.email || cm.recipient_email || "A reviewer",
            role: p.role || "", stance: x.stance, anchor: cm.anchor || "bill", page: cm.page, line: cm.line, section: cm.section, quote: cm.quote || "",
            body: x.comment, at: SG.time.ms(cm.created_at), src: db(() => c.rvCommentSrc(cm), null), demo: false });
        });
      });
    }
    reqs.filter((r) => !r.review_id).forEach((r) => r.people.forEach((p) => {
      const d = FS() ? FS().answer(p.id) : null;
      if (!d) return;
      const src = p.demo ? demoExpertSrc : F.src(r), base = { who: p.name || p.email || "A reviewer", role: p.role || "", demo: !!p.demo };
      if (d.stance || (d.comment && d.at)) out.push({ ...base, id: `fa-${p.id}`, stance: d.stance || null, anchor: "bill", quote: "", body: d.comment || "", at: d.at, src: [src, F.src(r)] });
      F.state(r, p).notes.forEach((n) => out.push({ ...base, id: `fa-${n.id}`, stance: null, anchor: n.anchor, page: n.page, line: n.line, section: n.section, quote: n.quote, body: n.body, at: n.at, src: [src, F.src(r)] }));
    }));
    return out.sort((x, y) => (y.at || 0) - (x.at || 0));
  };
  /* the notes as plain lines for a pasted summary */
  F.notesText = (s) => (s.notes || []).map((c) => `  ${F.whereText(c)}:${c.quote ? ` "${String(c.quote).trim()}"` : ""}${c.body ? ` ${String(c.body).trim()}` : ""}`);
  /* a request's counts: asked, answered, overdue, each stance */
  F.counts = (r) => {
    const out = { asked: r.people.length, answered: 0, late: 0, waiting: 0, logged: 0, stances: {} };
    r.people.forEach((p) => {
      const s = F.state(r, p);
      if (s.answered) { out.answered++; if (s.a.logged) out.logged++; if (s.a.stance) out.stances[s.a.stance] = (out.stances[s.a.stance] || 0) + 1; }
      else if (s.late) out.late++;
      else out.waiting++;
    });
    return out;
  };
  F.tallyText = (c) => {
    const how = { supports: "in support", amended: "in support as amended", concerns: "with concerns", opposes: "opposed", none: "with no impact" };
    const parts = F.STANCES.filter((s) => c.stances[s.value]).map((s) => `${c.stances[s.value]} ${how[s.value] || s.label.toLowerCase()}`);
    const left = c.asked - c.answered;
    if (left) parts.push(`${left} not answered`);
    const txt = parts.join(", ");
    return c.logged ? `${txt}. ${c.logged} logged by you from a call, meeting or email.` : txt;
  };
  F.link = (r, p) => {
    if (r.review_id) return F.state(r, p).link;
    const u = new URL(location.href);
    u.search = "";
    u.hash = `#/feedback/answer/${encodeURIComponent(r.id)}/${encodeURIComponent(p.id)}`;
    return u.href;
  };

  /* ---------- the people to ask ---------- */
  /* the saved list, and on the sample account the Demo reviewers ahead of it */
  F.experts = () => {
    const saved = (FS() ? FS().experts() : []).map((e) => ({ ...e, demo: false }));
    if (SG.account) return saved;
    const demo = (db(() => C().reviewers(), []) || []).map((r) => ({ id: `demo:${r.id}`, name: r.name, email: "", role: [r.role, r.office].filter(Boolean).join(", "), demo: true }));
    return [...demo, ...saved];
  };
  const EMAIL = /^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$/;
  F.addExpert = (o) => {
    const name = String(o.name || "").trim().slice(0, 80), email = String(o.email || "").trim().toLowerCase().slice(0, 320), role = String(o.role || "").trim().slice(0, 120);
    if (!name && !email) return { error: "Add a name or an email address." };
    if (email && !EMAIL.test(email)) return { error: "Check the email address." };
    if (F.live() && !email) return { error: "Add an email address. Each person gets their own link." };
    const have = F.experts().find((e) => (email && e.email === email) || (!email && e.name === name));
    if (have) return { expert: have };
    return { expert: FS().saveExpert({ id: `x-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name: F.nameOf(name), email, role }) };
  };

  /* ---------- reviewer groups: a named set of people, picked in one tap ----------
     Kept in SG.store "feedback_groups" (on this device, per account): [{ id, name, members: [expert id], upd }]. A general
     counsel's office, a bar section, a policy team or a committee's staff are all just a group. On the sample
     account three sample groups of the Demo reviewers ride ahead of your own. */
  const GKEY = "feedback_groups";
  const DEMO_GROUPS = [
    { id: "demo-g-counsel", name: "General Counsel & Finance", members: ["demo:rv-counsel", "demo:rv-budget"] },
    { id: "demo-g-section", name: "Tax & Business Section", members: ["demo:rv-budget", "demo:rv-athletics", "demo:rv-counsel"] },
    { id: "demo-g-client", name: "Policy Team", members: ["demo:rv-medicine", "demo:rv-athletics"] },
  ];
  const savedGroups = () => { const g = SG.store.get(GKEY, []); return Array.isArray(g) ? g.filter((x) => x && x.id && x.name && Array.isArray(x.members)) : []; };
  F.groups = () => {
    const have = new Set(F.experts().map((e) => e.id));
    const mine = savedGroups().map((g) => ({ ...g, demo: false }));
    const demo = SG.account ? [] : DEMO_GROUPS.map((g) => ({ ...g, demo: true }));
    return [...demo, ...mine].map((g) => ({ ...g, members: g.members.filter((m) => have.has(m)) })).filter((g) => g.members.length);
  };
  F.saveGroup = (name, members) => {
    const n = String(name || "").trim().replace(/\s+/g, " ").slice(0, 60);
    const ms = [...new Set(members || [])].slice(0, 20);
    if (!n) return { error: "Name the group." };
    if (!ms.length) return { error: "Pick the people for this group first." };
    const all = savedGroups();
    const same = all.find((g) => g.name.toLowerCase() === n.toLowerCase());
    const g = { id: same ? same.id : `g-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name: n, members: ms, upd: Date.now() };
    SG.store.set(GKEY, [...all.filter((x) => x.id !== g.id), g].slice(-30));
    return { group: g };
  };
  F.removeGroup = (id) => SG.store.set(GKEY, savedGroups().filter((g) => g.id !== id));

  /* ---------- sending ---------- */
  const noteFor = (note, summary) => {
    const s = summary ? `What the bill does: ${summary}` : "";
    return [String(note || "").trim(), s].filter(Boolean).join("\n\n").slice(0, 1000);
  };
  F.send = async (o) => {
    const key = F.key(o.key), bill = snapshot(key);
    const due = /^\d{4}-\d{2}-\d{2}$/.test(o.due || "") ? o.due : F.defaultDue();
    const picked = o.experts;
    const focus = o.focus && ((o.focus.sections || []).length || o.focus.lines) ? { sections: o.focus.sections || [], lines: o.focus.lines || null } : null;
    const id = `fb-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    const revision = billRevision(key, db(() => C().version(key), null));
    const reviewed = {
      ...(revision.id != null ? { reviewed_version_id: revision.id } : {}),
      ...(revision.count != null ? { reviewed_amendment_count: revision.count } : {}),
    };
    const base = { ...reviewed, id, key, at: Date.now(), due, note: String(o.note || "").trim().slice(0, 600), bill, closed: false, ...(focus ? { focus } : {}), ...(o.again ? { again: o.again } : {}) };
    if (!F.live()) {
      const r = FS().saveRequest({ ...base, at: F.now(), people: picked.map((e, i) => ({ id: `${id}-p${i}`, name: F.nameOf(e.name), email: e.email || "", role: e.role || "", demo: !!e.demo })) });
      return { ok: true, request: r };
    }
    const [session, num] = key.split(":");
    const me = SG.account || {};
    const res = await SG.platform.post("/reviews", {
      bill_id: num, session_code: session,
      recipients: picked.map((e) => ({ email: e.email, name: F.nameOf(e.name) || null })),
      note: noteFor(base.note, bill.summary) || null,
      question: F.question(due, focus),
      sender_name: me.name || null,
      /* sent by StateGov on behalf of your organization (platform org mail), logged in Settings, Email sent */
      purpose: "feedback",
      due_text: F.dueText(due),
    });
    if (!res.ok || !res.body) return { ok: false, res };
    const rs = res.body.recipients || [];
    const people = picked.map((e, i) => {
      const rc = rs.find((x) => String(x.email).toLowerCase() === String(e.email).toLowerCase()) || {};
      const st = ((res.body.mail || {}).status || {})[rc.id] || null;
      return { id: `${id}-p${i}`, rid: rc.id || null, name: F.nameOf(e.name), email: e.email, role: e.role || "", mailed: st };
    });
    const r = FS().saveRequest({ ...base, review_id: res.body.id, reviewed_version_id: res.body.reviewed_version_id ?? base.reviewed_version_id,
      reviewed_amendment_count: res.body.reviewed_amendment_count ?? base.reviewed_amendment_count, people });
    db(() => C().loadReviews(true));
    return { ok: true, request: r, review: res.body };
  };
  F.sendError = (res) => db(() => C().sendError(res), null) || "That did not send. Try again.";
  F.close = (id) => { const r = F.request(id); if (r) FS().saveRequest({ ...r, closed: !r.closed }); };

  /* ---------- an answer heard by phone, on a call, in person or by email, logged by the liaison ---------- */
  /* o: {pid} for someone on the request, or {name, role} for someone who was never sent a link; a: {stance, comment, how, on} */
  F.logAnswer = (rid, o, a) => {
    const r = F.request(rid);
    if (!r) return { error: "That request is gone." };
    if (a.stance && !F.STANCES.some((s) => s.value === a.stance)) return { error: "Pick their answer again." };
    if (!a.stance && !String(a.comment || "").trim()) return { error: "Pick their answer or write what they said." };
    if (!F.HOW.some((h) => h.value === a.how)) return { error: "Pick how they gave it." };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a.on || "") || a.on > today()) return { error: "Pick the day they gave it, today or earlier." };
    const logged = { stance: a.stance || null, comment: String(a.comment || "").trim().slice(0, 4000), how: a.how, on: a.on, at: Date.now() };
    let people = r.people, pid = o.pid;
    if (pid) {
      if (!people.some((p) => p.id === pid)) return { error: "That person is not on this request." };
      people = people.map((p) => (p.id === pid ? { ...p, logged } : p));
    } else {
      const name = String(o.name || "").trim().slice(0, 80);
      if (!name) return { error: "Add their name." };
      if (people.length >= 40) return { error: "This request has as many people as it can hold." };
      pid = `${r.id}-l${Date.now().toString(36)}`;
      people = [...people, { id: pid, name, email: "", role: String(o.role || "").trim().slice(0, 120), added: true, logged }];
    }
    return { request: FS().saveRequest({ ...r, people }), pid };
  };
  F.clearLogged = (rid, pid) => {
    const r = F.request(rid);
    if (!r) return;
    const p = r.people.find((x) => x.id === pid);
    /* someone added only to log an answer leaves the request with it */
    const people = p && p.added ? r.people.filter((x) => x.id !== pid) : r.people.map((x) => (x.id === pid ? { ...x, logged: null } : x));
    FS().saveRequest({ ...r, people });
  };

  /* ---------- the nudge: signed in, StateGov sends a reminder with the person's own link (platform org mail);
     either way the drafted message can be copied or opened in your own email ---------- */
  F.nudge = (r, p) => {
    const first = F.nameOf(p.name).split(/\s+/)[0] || "there";
    const me = SG.account ? SG.account.name : db(() => SG.db.team.me.name, "");
    const link = F.link(r, p);
    const subject = `Reminder: how does ${r.bill.id} affect us?`;
    const body = `Hi ${first},\n\nA reminder that I asked how ${r.bill.id} affects your area. Please answer by ${F.dueText(r.due)}. ` +
      `It takes about a minute: pick one answer and add a comment if you have one.\n\n${link || "(Use the link from my first message.)"}\n\nThank you${me ? `,\n${me}` : "."}`;
    return { to: p.email || "", subject, body };
  };
  F.markNudged = (rid, pid, sent) => {
    const r = F.request(rid);
    if (!r) return;
    FS().saveRequest({ ...r, people: r.people.map((p) => (p.id === pid ? { ...p, nudged: F.now(), nudgeSent: !!sent } : p)) });
  };
  /* can StateGov send this person's reminder: a signed-in request with their own platform link */
  F.canSend = (r, p) => !!(F.live() && r && r.review_id && p && p.rid && p.email);
  /* what the platform said, in words */
  F.MAIL_WORD = {
    sent: "Reminder sent.",
    duplicate: "A reminder already went to them today.",
    dry_run: "Email is in test mode, so the reminder was logged but not sent.",
    killed: "Email is switched off, so nothing was sent.",
    held: "That address is not on the test list, so nothing was sent.",
    suppressed: "They unsubscribed from StateGov email, so nothing was sent.",
    failed: "That did not send. Try again in a few minutes.",
  };
  F.sendNudge = async (rid, pid) => {
    const r = F.request(rid), p = r && r.people.find((x) => x.id === pid);
    if (!F.canSend(r, p)) return { ok: false, word: "This reminder can only be copied." };
    const res = await SG.platform.post(`/me/reviews/${encodeURIComponent(r.review_id)}/recipients/${encodeURIComponent(p.rid)}/nudge`, { due_text: F.dueText(r.due) });
    const st = res.ok && res.body ? res.body.status : "failed";
    if (st === "sent") F.markNudged(rid, pid, true);
    return { ok: st === "sent", status: st, word: F.MAIL_WORD[st] || F.MAIL_WORD.failed };
  };

  /* ---------- the position written from the answers ---------- */
  F.POSITIONS = () => (db(() => B().ACTIONS, []) || []).filter((x) => x !== "No action" && x !== "Refer");
  F.synthesis = (key) => (FS() ? FS().synthesis(F.key(key)) : null);
  F.saveSynthesis = (key, o) => {
    const k = F.key(key), b = F.bill(k);
    const from = F.forBill(k).flatMap((r) => r.people.filter((p) => F.state(r, p).answered).map((p) => p.id));
    FS().saveSynthesis(k, { position: o.position, note: String(o.note || "").trim().slice(0, 1000), at: F.now(), from });
    /* the position and note become your position on the bill: Bills, the bill report and client reports read it */
    if (b && B() && B().setMine) B().setMine(b, { action: o.position || null, note: String(o.note || "").trim() });
  };
  /* a position written on another device: bring it to this one's bill position when it is newer */
  const applySyntheses = () => {
    if (!FS() || !B() || !B().mine) return;
    F.requests().map((r) => r.key).filter((k, i, a) => a.indexOf(k) === i).forEach((k) => {
      const s = FS().synthesis(k), b = F.bill(k);
      if (!s || !b) return;
      const m = B().mine(b);
      const mAt = m && m.at ? Date.parse(m.at) : 0;
      if ((!m || !m.action) && s.position || (s.upd && s.upd > mAt + 1000 && m && m.action !== s.position)) B().setMine(b, { action: s.position, note: s.note || (m && m.note) || "" });
    });
  };
  SG.on("feedback", (p) => { if (p && p.what === "pull") applySyntheses(); });

  /* every change to feedback repaints what the college desk repaints (both bill pages listen for it) */
  SG.on("feedback", (p) => { if (!p || p.what !== "sync") SG.emit("college", { what: "feedback" }); });

  /* =================== views =================== */
  const drafts = {}; /* the position note you are writing, per bill, kept through a repaint */

  /* a reviewer's comment on a line or a section as one excerpt: where it sits (a link into the bill reader, opened and
     lit at that line), the bill's own words they pointed at, verbatim, then their comment and Open in bill text */
  ui.feedbackExcerpt = (key, c, o = {}) => {
    const href = F.noteHref(key, c), w = esc(F.whereText(c)), El = o.tag || "li";
    return `<${El} class="${o.cls || "fb-pr-note"} fb-xc"${o.attrs || ""}><p class="fb-pr-at fb-xc-at">${href ? `<a class="fb-xc-w" href="${esc(href)}"${tag(c.src)}>${w}</a>` : `<span class="fb-xc-w"${tag(c.src)}>${w}</span>`}</p>` +
      (c.quote ? `<blockquote class="fb-pr-q fb-xc-q" data-verbatim${tag(c.src)}>${esc(String(c.quote).trim())}</blockquote>` : "") +
      (c.body ? `<p class="fb-pr-nb fb-xc-b"${tag(c.src)}>${esc(c.body)}</p>` : "") +
      (href ? `<p class="fb-xc-go"><a class="fb-link fb-xc-l" href="${esc(href)}" data-fb-open="${esc(c.anchor === "line" ? `${c.page}-${c.line}` : `s${c.section}`)}" data-ui>Open in bill text</a></p>` : "") + `</${El}>`;
  };
  /* a reviewer's comments on lines and sections, each an excerpt */
  ui.feedbackNotes = (r, s) => {
    if (!s.notes || !s.notes.length) return "";
    return `<ul class="fb-pr-notes">${s.notes.map((c) => ui.feedbackExcerpt(r.key, c)).join("")}</ul>`;
  };
  /* a comment on the whole bill says so, with the way into the text */
  ui.feedbackWhole = (key, src) => {
    const href = F.readHref(key);
    return `<p class="fb-pr-gen"><span class="fb-on-bill"${tag(src)}>On the whole bill</span>${href ? `<a class="fb-link fb-xc-l" href="${esc(href)}" data-ui>Read bill text</a>` : ""}</p>`;
  };

  /* one person on a request: who, their state, their answer, and what you can do */
  ui.feedbackPerson = (r, p, o = {}) => {
    const s = F.state(r, p), src = F.src(r);
    const who = `<span class="fb-p-n"${tag(p.demo ? demoExpertSrc : src)}>${esc(p.name || p.email)}</span>${p.demo ? flag() : ""}` +
      (p.role ? `<span class="fb-p-r"${tag(p.demo ? demoExpertSrc : src)}>${esc(p.role)}</span>` : "") +
      (p.added ? `<span class="fb-p-r"${tag(src)}>No link sent</span>` : "");
    const logBtn = (label) => ui.button(label, { kind: "quiet", size: "s", icon: "check", attrs: `data-fb="log" data-req="${esc(r.id)}" data-p="${esc(p.id)}" aria-haspopup="dialog" aria-label="${esc(label)} for ${esc(p.name || p.email)}"` });
    const w = SG.canWrite();
    const links = p.added ? "" : !r.review_id ? ui.button("Expert view", { kind: "quiet", size: "s", icon: "link", href: `#/feedback/answer/${encodeURIComponent(r.id)}/${encodeURIComponent(p.id)}` })
      : (s.link && !s.closed ? F.linkButtons(r, s.link, p.name || p.email) : "");
    const acts = !s.answered && !r.closed && !s.closed
      ? `<span class="fb-p-acts">${w && !p.added ? ui.button("Nudge", { kind: "quiet", size: "s", icon: "bell", attrs: `data-fb="nudge" data-req="${esc(r.id)}" data-p="${esc(p.id)}" aria-haspopup="dialog"` }) : ""}` +
        (w ? logBtn("Log an answer") : "") + links + `</span>`
      : w && s.answered && s.a.logged && !r.closed ? `<span class="fb-p-acts">${logBtn("Edit logged answer")}</span>` : "";
    /* a logged answer says so, every time: who logged it, how it was given and the day */
    const when = s.answered && s.a.logged ? `<span class="fb-p-w fb-p-lg"${tag(src)}>Logged by you${s.a.how ? `, ${esc(F.howSaid(s.a.how))}` : ""}${s.a.on ? `, ${esc(F.dueText(s.a.on))}` : ""}</span>`
      : s.answered ? `<span class="fb-p-w"${tag(s.a.src || src)}>${esc(whenText(s.a.at))}${s.a.changed ? ", changed" : ""}</span>`
      : p.nudged ? `<span class="fb-p-w"${tag(src)}>${p.nudgeSent ? "Reminded" : "Nudge drafted"} ${esc(dayText(p.nudged))}</span>` : "";
    return `<li class="fb-p fb-p--${esc(s.tone)}" data-mark-scope><div class="fb-p-h"><p class="fb-p-who">${who}</p>` +
      `<p class="fb-p-s"><span class="fb-st fb-st--${esc(s.tone)}"${tag(s.a && s.a.src ? s.a.src : src)}>${esc(s.text)}</span>${when ? dot + when : ""}</p></div>` +
      (s.answered && s.a.comment ? ui.feedbackWhole(r.key, s.a.src || src) + `<p class="fb-p-c"${tag(s.a.src || src)}>${esc(s.a.comment)}</p>` : "") + ui.feedbackNotes(r, s) + acts + `</li>`;
  };
  /* a person's review link: the two things a sender does with it, each named */
  F.linkButtons = (r, link, name) => (link ? ui.button("Copy review link", { kind: "quiet", size: "s", icon: "copy", aria: name ? `Copy review link for ${name}` : "", attrs: `data-fb="copy" data-link="${esc(link)}"` }) : "") +
    ui.button("Preview as reviewer", { kind: "quiet", size: "s", icon: "read", href: F.previewRequestUrl(r), aria: name ? `Preview as reviewer, ${name}` : "", attrs: `data-fb="preview" data-req="${esc(r.id)}" target="_blank" rel="noopener"` });

  /* one request: when it was asked, when it is due, the count, and each person */
  ui.feedbackRequest = (r, o = {}) => {
    const c = F.counts(r), src = F.src(r);
    const head = o.bill
      ? `<header class="fb-rq-h"><a class="fb-rq-no" href="${esc(db(() => C().route(r.key), "#/bills"))}"${tag(C() ? C().ref(r.key) : src)}>${esc(r.bill.id)}</a>` +
        (r.bill.title ? `<span class="fb-rq-t"${tag(C() ? C().ref(r.key) : src)}>${esc(r.bill.title)}</span>` : "") + `</header>` : "";
    const meta = `<p class="fb-rq-m"><span${tag(src)}>Asked ${esc(dayText(r.at))}</span>${dot}<span${tag(src)}>${r.closed ? "Closed" : `Due ${esc(F.dueText(r.due))}`}</span>` +
      `${dot}<span${tag(src)}>${c.answered} of ${c.asked} answered</span>` + (c.late ? `${dot}<span class="fb-late"${tag(src)}>${c.late} overdue</span>` : "") +
      (r.focus ? `${dot}<span${tag(src)}>${esc(F.focusShort(r.focus))}</span>` : "") + `</p>` + F.amendedRow(r);
    const syn = o.bill ? synLine(r.key) : "";
    return `<article class="fb-rq" data-mark-scope${tag(src)}>${head}${meta}` +
      (r.note && o.note !== false ? `<p class="fb-rq-note"${tag(src)}>${esc(r.note)}</p>` : "") +
      `<ul class="fb-ps">${r.people.map((p) => ui.feedbackPerson(r, p, o)).join("")}</ul>${syn}` +
      (SG.canWrite() ? `<p class="fb-rq-acts">${r.closed ? "" : ui.button("Log an answer from someone else", { kind: "quiet", size: "s", icon: "plus", attrs: `data-fb="log" data-req="${esc(r.id)}" aria-haspopup="dialog"` })}${ui.button(r.closed ? "Reopen" : "Close request", { kind: "quiet", size: "s", attrs: `data-fb="close" data-req="${esc(r.id)}"` })}</p>` : "") + `</article>`;
  };
  /* the bill changed after the request went out: a quiet mark and one tap to ask the same people about the new text */
  F.amendedRow = (r) => {
    const v = F.amendedSince(r);
    if (!v) return "";
    const bill = C() ? C().ref(r.key) : F.src(r);
    return `<p class="fb-amd"><span class="fb-amd-b"${tag(bill, F.src(r))}>Amended since review</span>` +
      `<span class="fb-amd-v"${tag(bill)}>${esc(v.label)}</span>` + (!SG.canWrite() ? "" :
      ui.button("Ask again", { kind: "quiet", size: "s", icon: "person", attrs: `data-fb="again" data-req="${esc(r.id)}" aria-haspopup="dialog" aria-label="Ask again about ${esc(r.bill?.id || r.key)}, ${esc(v.label)}"` })) + `</p>`;
  };
  /* the Feedback page's line under a request: the position, or the way to write it */
  const synLine = (key) => {
    const s = F.synthesis(key);
    const route = db(() => C().route(key), "#/bills");
    return s && s.position
      ? `<p class="fb-rq-pos"><span class="fb-k" data-ui>Position</span> <b${tag(F.synSrc(key))}>${esc(s.position)}</b>${s.note ? `<span class="fb-rq-pos-n"${tag(F.synSrc(key))}>${esc(s.note)}</span>` : ""}</p>`
      : SG.canWrite() ? `<p class="fb-rq-pos"><a class="fb-link" href="${esc(route)}#fb" data-ui>Write the position from these answers</a></p>` : "";
  };

  /* the position form on the bill page */
  const synForm = (key) => {
    const rs = F.forBill(key);
    const s = F.synthesis(key) || {};
    const all = { asked: 0, answered: 0, stances: {} };
    rs.forEach((r) => { const c = F.counts(r); all.asked += c.asked; all.answered += c.answered; Object.entries(c.stances).forEach(([k, v]) => { all.stances[k] = (all.stances[k] || 0) + v; }); });
    const note = drafts[key] != null ? drafts[key] : s.note || "";
    const pos = s.position || "";
    const id = `fb-pos-${esc(key.replace(/[^A-Za-z0-9]/g, ""))}`;
    return `<div class="fb-syn" data-mark-scope><h3 class="fb-h3" data-ui>Team position</h3>` +
      `<p class="fb-syn-t"${tag(rs.map(F.src))}>${esc(all.answered ? F.tallyText(all) : "No answers yet. You can still write a position.")}</p>` +
      `<div class="fb-syn-row"><label class="fb-k" for="${id}" data-ui>Position</label><span class="fb-sel"><select id="${id}" data-fb-pos="${esc(key)}">` +
      [{ value: "", label: "Pick one" }, ...F.POSITIONS().map((x) => ({ value: x, label: x }))].map((x) => `<option value="${esc(x.value)}"${x.value === pos ? " selected" : ""}>${esc(x.label)}</option>`).join("") +
      `</select>${ui.icon("chev", "fb-sel-i")}</span></div>` +
      `<label class="fb-k" for="${id}-n" data-ui>Note</label><textarea class="sg-textarea fb-syn-ta" id="${id}-n" rows="3" maxlength="1000" data-fb-note="${esc(key)}" placeholder="How this affects you, in a few lines">${esc(note)}</textarea>` +
      `<div class="fb-syn-acts">${ui.button(s.position ? "Update team position" : "Record team position", { kind: "secondary", size: "s", icon: "check", attrs: `data-fb="syn" data-key="${esc(key)}"` })}` +
      (s.at ? `<span class="fb-note"${tag(F.synSrc(key))}>${esc(`Saved ${dayText(s.at)}`)}</span>` : "") + `</div></div>`;
  };

  /* the position form, for the Feedback page's bill blocks */
  ui.feedbackPositionForm = (key) => synForm(F.key(key));

  /* the bill page block */
  ui.feedbackBillBlock = (b) => {
    if (!can("feedback") || !FS() || !b) return "";
    const key = F.key(b);
    const rs = F.forBill(key);
    if (!rs.length && (!SG.canWrite() || SG.sectionDelivery?.())) return "";
    if (F.live()) db(() => C().freshen());
    const ask = !SG.canWrite() || SG.sectionDelivery?.() ? "" : ui.button(rs.length ? "Ask more people" : "Ask for feedback", { kind: "secondary", size: "s", icon: "person", attrs: `data-fb="ask" data-key="${esc(key)}" aria-haspopup="dialog"` });
    const body = rs.length
      ? rs.map((r) => ui.feedbackRequest(r, { note: false })).join("") + (SG.canWrite() ? synForm(key) : synLine(key))
      : "";
    return `<section class="bill-sec fb-bill" id="fb" aria-labelledby="fb-h-${esc(b.id)}" data-k="fb"><div class="bill-sec-h"><h2 class="sg-sec" id="fb-h-${esc(b.id)}" data-ui>Reviews</h2>${ask}</div>` +
      body + (rs.length ? `<a class="fb-link" href="#/feedback" data-ui>All feedback</a>` : "") + `</section>`;
  };
  /* the bill pages draw the college desk's block and repaint it on its changes; this block rides after it */
  if (typeof ui.collegeBillBlock === "function" && !ui.collegeBillBlock.__fb) {
    const base = ui.collegeBillBlock;
    ui.collegeBillBlock = (b, o = {}) => base(b, o) + (o.part && o.part !== "review" ? "" : ui.feedbackBillBlock(b));
    ui.collegeBillBlock.__fb = true;
  }

  /* =================== sheets =================== */
  const sheet = (html, title, from, o = {}) => ui.sheet(`<div class="cd-sheet fb-sheet" data-mark-scope>${html}</div>`, { title, from, dialog: true, ...o });
  const toast = (t, from) => { if (ui.toast) ui.toast(t, { from }); };
  const copy = (text) => { try { if (navigator.clipboard) return navigator.clipboard.writeText(text).then(() => true, () => false); } catch (e) { /* none */ } return Promise.resolve(false); };

  /* Ask for feedback: the one Share dialog (SG.share.open). Reviewer groups are its group chips; a typed address is
     saved as a new person when the ask goes out. On the sample account the Demo reviewers carry example.org
     placeholder addresses so they can show as people; nothing leaves the browser. */
  const xEmail = (e) => (e.email ? String(e.email).toLowerCase() : !F.live() ? db(() => C().reviewerEmail({ name: e.name }), "") : "");
  /* the name cites where the person comes from: the Demo reviewers, or the people the reader saved */
  const xPerson = (e) => ({ email: xEmail(e), name: F.nameOf(e.name), org: e.role || "", src: ids(e.demo ? demoExpertSrc : "setting:feedback-experts") });
  const focusValue = (fo) => (fo ? `${(fo.sections || []).length ? `Section ${fo.sections.join(", ")}` : ""}${(fo.sections || []).length && fo.lines ? ", " : ""}${fo.lines ? (fo.lines[0] === fo.lines[1] ? `line ${fo.lines[0]}` : `lines ${fo.lines[0]}-${fo.lines[1]}`) : ""}` : "");
  const askRows = (key) => F.forBill(key).flatMap((r) => r.people.map((p) => {
    const s = F.state(r, p);
    /* someone added only to log an answer, or a live recipient the service gave no id, never got a link */
    return { id: `${r.id}:${p.id}`, req: r.id, pid: p.id, name: p.name || p.email, email: p.email || "", org: p.role || "", noLink: !!p.added || (!!r.review_id && !p.rid),
      status: p.revoked || s.closed ? "revoked" : s.answered ? "answered" : s.opened ? "opened" : "sent",
      at: new Date((s.a && s.a.at) || s.opened || r.at).toISOString(), sentAt: new Date(r.at).toISOString(), due: new Date(F.dueMs(r.due)).toISOString() };
  }));
  /* the old ask sheet's hooks, kept on the dialog for callers and suites that look for them */
  const legacyAsk = (share, key, o) => {
    const el = share.el, q = (s) => el.querySelector(s);
    el.setAttribute("data-fb-ask", key);
    const note = q("[data-share-f=\"note\"]"); if (note) { note.setAttribute("data-fb-msg", ""); if (o.note) note.setAttribute("data-src", [].concat(o.src || []).filter(Boolean).join(" ")); }
    const secs = q("[data-share-o=\"sections-t\"]"); if (secs) { secs.setAttribute("data-fb-focus", ""); secs.setAttribute("placeholder", "Point reviewers at sections 3, 5"); secs.value = focusValue(o.focus); }
    const send = q("[data-share-act=\"send\"]"); if (send) { send.setAttribute("data-fb", "send"); send.setAttribute("data-key", key); if (o.again) send.setAttribute("data-again", o.again); }
    el.querySelectorAll("[data-share-group]").forEach((b) => { b.classList.add("fb-grp"); const n = b.querySelector(".share-group-n"); if (n) n.classList.add("fb-grp-n"); });
    const toks = q("[data-share-tokens]");
    const mark = () => toks.querySelectorAll(".share-token:not(.fb-pick-i)").forEach((li) => { li.classList.add("fb-pick-i"); li.setAttribute("aria-pressed", "true"); });
    if (toks) { new MutationObserver(mark).observe(toks, { childList: true }); mark(); }
  };
  /* Save as group under People: the dialog's current picks (share.people()) become a reviewer group, a chip the
     next time Ask opens. ids() gives their expert ids */
  const groupSave = (share, ids) => {
    const f = share.el.querySelector("[data-share-people]");
    const field = f && f.closest(".share-f");
    if (!field) return;
    const id = `${share.el.querySelector("[data-share-f=\"people\"]").id || "fb"}-gs`;
    field.insertAdjacentHTML("beforeend", `<div class="fb-gsave" data-fb-gsave>` +
      ui.button("Save as group", { kind: "quiet", size: "s", icon: "team", cls: "sg-clip", attrs: `data-sg-act="fb-grp-open" aria-expanded="false" aria-controls="${id}"` }) +
      `<div class="fb-gsave-f" id="${id}" hidden><label class="sg-form-l" for="${id}-n">Group name</label><div class="fb-gsave-row">` +
      `<input class="sg-input" id="${id}-n" data-fb-gname maxlength="60" autocomplete="off" placeholder="For example, Tax section">` +
      ui.button("Save group", { kind: "secondary", size: "s", icon: "check", cls: "sg-clip", attrs: 'data-sg-act="fb-grp-save"' }) + `</div>` +
      `<p class="sg-form-err" role="alert" data-fb-gerr hidden></p></div></div>`);
    const box = field.querySelector("[data-fb-gsave]"), q = (s) => box.querySelector(s);
    const opener = q("[data-sg-act=\"fb-grp-open\"]"), form = q(".fb-gsave-f"), name = q("[data-fb-gname]");
    const err = (t) => { const e = q("[data-fb-gerr]"); e.textContent = t || ""; e.hidden = !t; name.setAttribute("aria-invalid", t ? "true" : "false"); };
    const show = (on) => { form.hidden = !on; opener.setAttribute("aria-expanded", String(on)); if (on) name.focus(); else err(""); };
    const save = () => {
      const out = F.saveGroup(name.value, ids());
      if (out.error) { err(out.error === "Pick the people for this group first." ? "Add people first, then save them as a group." : out.error); name.focus(); return; }
      name.value = "";
      show(false);
      opener.focus();
      toast(`Saved group ${out.group.name}`, opener);
    };
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-sg-act]");
      if (!b) return;
      if (b.getAttribute("data-sg-act") === "fb-grp-open") show(form.hidden);
      else if (b.getAttribute("data-sg-act") === "fb-grp-save") save();
    });
    name.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); save(); }
      else if (e.key === "Escape" && name.value) { e.stopPropagation(); name.value = ""; err(""); }
    });
  };
  /* ---------- the guest view, as the recipient will see it ----------
     review.html?preview=1 draws the real review page from the app's own bill text with no link and no server: the
     sender's note, the due day and the sections ride in the address. Nothing it takes is sent anywhere. */
  F.sender = () => (SG.account && SG.account.name) || db(() => SG.db.team.me.name, "") || "";
  F.previewUrl = (key, o = {}) => {
    key = F.key(key);
    const b = (o.bill && o.bill.id ? o.bill : null) || snapshot(key);
    const u = new URL("review.html", location.href);
    u.search = ""; u.hash = "";
    const q = u.searchParams;
    q.set("preview", "1");
    q.set("bill", key);
    if (/^\d{4}-\d{2}-\d{2}$/.test(o.due || "")) q.set("due", o.due);
    const fo = o.focus || null;
    if (fo && (fo.sections || []).length) q.set("sections", fo.sections.join(","));
    if (fo && fo.lines) q.set("lines", fo.lines[0] === fo.lines[1] ? String(fo.lines[0]) : `${fo.lines[0]}-${fo.lines[1]}`);
    const note = String(o.note == null ? F.NOTE : o.note).trim().slice(0, 600);
    if (note) q.set("note", note);
    const who = o.sender != null ? o.sender : F.sender();
    if (who) q.set("sender", String(who).slice(0, 80));
    if (b.title) q.set("title", String(b.title).slice(0, 400));
    if (b.summary) q.set("sum", String(b.summary).slice(0, 600));
    if (b.version) q.set("ver", String(b.version).slice(0, 60));
    if (b.pdf && /^https?:/i.test(b.pdf)) q.set("pdf", b.pdf);
    return u.href;
  };
  F.openPreview = (key, o = {}) => {
    const url = F.previewUrl(key, o);
    const w = window.open(url, "_blank", "noopener");
    if (!w && !window.__sgPreviewUrl) window.__sgPreviewUrl = url;
    return url;
  };
  /* a request's guest view: its own bill as sent, due day, sections and note */
  const reqPreview = (r) => ({ bill: r.bill, due: r.due, focus: r.focus || null, note: r.note || "" });
  F.previewRequest = (r) => F.openPreview(r.key, reqPreview(r));
  F.previewRequestUrl = (r) => F.previewUrl(r.key, reqPreview(r));

  /* o: { picked: [expert id], note, focus, again: request id, src } for Ask again and the amendment alerts */
  F.openAsk = (key, from, o = {}) => {
    if (SG.sectionDelivery?.()) return;
    key = F.key(key);
    const b = snapshot(key);
    const xs = () => F.experts().filter((e) => xEmail(e));
    const byEmail = () => new Map(xs().map((e) => [xEmail(e), e]));
    const picked = o.previousPeople || xs().filter((e) => (o.picked || []).includes(e.id));
    /* the dialog shows a thrown message by Send and stays open */
    const fail = (msg) => { throw new Error(msg); };
    /* a picked person as an expert id, adding one for a typed address */
    const expertOf = (known, x) => known.get(x.email) || F.addExpert({ name: x.name, email: x.email, role: x.org }).expert;
    const share = SG.share.open({
      kind: "review", title: `Ask about ${b.id}`, from,
      suggest: () => {
        const all = xs(), by = new Map(all.map((e) => [e.id, e]));
        const gs = F.groups().map((g) => ({ id: g.id, label: g.name, people: g.members.map((m) => by.get(m)).filter(Boolean).map(xPerson) }));
        const loose = all.filter((e) => !e.demo && !F.groups().some((g) => g.members.includes(e.id)));
        return [...gs, ...(loose.length ? [{ id: "saved", label: "Saved people", people: loose.map(xPerson) }] : [])];
      },
      people: picked.map(xPerson),
      /* typing a name finds the people you saved and the Demo reviewers, so no one retypes an address */
      directory: () => xs().map(xPerson),
      note: o.note || F.NOTE,
      noteLabel: "Question or note",
      optionsOpen: true,
      sectionsHint: "Point reviewers at sections 3, 5",
      toast: (p) => `Asked ${p.people.length === 1 ? p.people[0].name || p.people[0].email : `${p.people.length} people`}`,
      access: [{ value: "comment", label: "Can comment" }],
      options: { due: `${F.defaultDue()}T17:00`, sections: true },
      recipients: () => askRows(key),
      onSend: async (p) => {
        if (p.people.length > 20) fail("Ask 20 people or fewer at a time.");
        const due = String(p.due || "").slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || due < today()) fail("Pick a due day from today on.");
        const fo = F.parseFocus((p.sections || []).join(", "));
        if (fo.error) fail(fo.error);
        const known = byEmail();
        const chosen = p.people.map((x) => expertOf(known, x)).filter(Boolean);
        if (!chosen.length) fail("Add at least one person.");
        const out = await F.send({ key, experts: chosen, due, note: p.note, focus: fo.focus, again: o.again || null });
        if (!out.ok) fail(F.sendError(out.res));
      },
      /* a live link is marked revoked only once the service has closed it (closeLink says why when it fails) */
      onRevoke: async (row) => {
        const r = F.request(row.req), pp = r && r.people.find((x) => x.id === row.pid);
        if (!r || !pp) return { error: "That request is gone." };
        if (r.review_id) {
          if (!pp.rid) return { error: "This person has no link to revoke." };
          const c = C(), res = c ? await c.closeLink(r.review_id, pp.rid, from) : null;
          if (!res) return { error: "That link was not revoked. Try again." };
          if (!res.ok) return;
        }
        const now = F.request(row.req) || r;
        FS().saveRequest({ ...now, people: now.people.map((x) => (x.id === pp.id ? { ...x, revoked: true } : x)) });
      },
      /* Remind: signed in, StateGov emails the reminder with their own link; otherwise the drafted reminder opens */
      onRemind: async (row) => {
        const r = F.request(row.req), pp = r && r.people.find((x) => x.id === row.pid);
        if (!r || !pp) return { error: "That request is gone." };
        if (F.canSend(r, pp)) { const out = await F.sendNudge(r.id, pp.id); return out.ok ? { said: out.word } : { error: out.word }; }
        F.openNudge(r.id, pp.id, from);
        return { said: "" };
      },
      /* the real review page, drawn as this person will see it, with what is in the dialog now */
      preview: () => {
        const el = share && share.el, q = (sel) => el && el.querySelector(sel);
        const d = q('[data-share-o="due-d"]'), n = q('[data-share-f="note"]'), sx = q('[data-share-o="sections-t"]');
        const fo = F.parseFocus(sx ? sx.value : "");
        F.openPreview(key, { due: d && d.value ? d.value : F.defaultDue(), note: n ? n.value : F.NOTE, focus: fo.focus || null });
      },
      /* a row copies that person's own review link or nothing; no footer link, since each reviewer has their own */
      hideCopyLink: true,
      copyLink: (row) => { const r = row && F.request(row.req), pp = r && r.people.find((x) => x.id === row.pid); return (r && pp && F.link(r, pp)) || ""; },
    });
    if (!share || !share.el) return share;
    if (!SG.account) db(() => C().shareFlag(share));
    legacyAsk(share, key, o);
    groupSave(share, () => { const known = byEmail(); return share.people().map((x) => expertOf(known, x)).filter(Boolean).map((e) => e.id); });
    if (picked.length) db(() => C().sharePrefill(share, { focus: "[data-share-act=\"send\"]" }));
    return share;
  };
  /* Send a bill for review from the Review desk: pick the bill, then the same Ask dialog the bill page opens */
  F.pickable = (q) => {
    const bb = B(), all = (bb && db(() => bb.now(), [])) || [];
    const raw = String(q || "").trim().toLowerCase(), t = raw.replace(/\s+/g, "");
    const asked = new Set(F.requests().map((r) => r.key));
    const rank = (b) => (asked.has(b.key) ? 0 : 1) + db(() => bb.priorityRank(b), 4);
    const list = t
      ? all.filter((b) => String(b.id || "").toLowerCase().replace(/\s+/g, "").includes(t) || String(db(() => bb.title(b), "") || "").toLowerCase().includes(raw))
      : all.slice().sort((a, b) => rank(a) - rank(b) || String(b.filed || "").localeCompare(String(a.filed || "")));
    return list.slice(0, 8);
  };
  const pickRows = (q) => {
    const list = F.pickable(q);
    if (!list.length) return `<li class="fb-pk-none" data-ui>No bill matches. Try a number like HB1001.</li>`;
    return list.map((b) => {
      const ref = db(() => C().ref(b.key), `bill:${b.key}`);
      const title = db(() => B().title(b), "") || "";
      const sess = db(() => C().sessionShort(b.key.split(":")[0]), "") || "";
      return `<li><button type="button" class="fb-pk-i" data-fb="pick" data-key="${esc(b.key)}"><span class="fb-pk-k"><b class="fb-pk-no"${tag(ref)}>${esc(b.id)}</b>` +
        (sess ? `<span class="fb-pk-s"${tag(ref)}>${esc(sess)}</span>` : "") + `</span>` +
        (title ? `<span class="fb-pk-t"${tag(ref)}>${esc(title)}</span>` : "") + `</button></li>`;
    }).join("");
  };
  let pickFrom = null;
  F.openPick = (from) => {
    pickFrom = from || null;
    const html = `<div data-fb-pick><label class="cd-fl"><span class="cd-h3" data-ui>Bill</span>` +
      `<input class="sg-input fb-pk-q" type="search" data-fb-pq maxlength="80" autocomplete="off" spellcheck="false" placeholder="Number or words in the title"></label>` +
      `<ul class="fb-pk" data-fb-pl>${pickRows("")}</ul></div>`;
    return sheet(html, "Send a bill for review", from, { focus: "[data-fb-pq]" });
  };

  /* Ask again: the same bill and the same people, with a note about the newer text */
  F.openAgain = (rid, from) => {
    const r = F.request(rid);
    if (!r) return null;
    const v = F.amendedSince(r) || { label: "the updated version" };
    const xs = F.experts();
    const previousPeople = r.people.map(p =>
      xs.find(e => (p.email && e.email === String(p.email).toLowerCase()) || (!p.email && e.name === p.name)) || p
    ).filter(p => xEmail(p));
    return F.openAsk(r.key, from, { previousPeople, note: F.againNote(r, v), src: [C() ? C().ref(r.key) : null, F.src(r)], focus: r.focus || null, again: r.id });
  };
  F.stanceButtons = (value, attr) => F.STANCES.map((s, i) => {
    const on = value === s.value;
    return `<button type="button" class="fb-x-s fb-x-s--${esc(s.value)}" role="radio" aria-checked="${on}" tabindex="${on || (!value && !i) ? 0 : -1}" ${attr} data-val="${esc(s.value)}" data-ui>` +
      `<span class="fb-x-s-dot" aria-hidden="true"></span><span>${esc(s.label)}</span></button>`;
  }).join("");
  F.selectStance = (button) => {
    button.parentElement.querySelectorAll('[role="radio"]').forEach((option) => {
      option.setAttribute("aria-checked", String(option === button));
      option.tabIndex = option === button ? 0 : -1;
    });
  };
  /* a stance is optional: a press on the one already picked clears it. Returns the value now picked, or null */
  F.toggleStance = (button) => {
    if (button.getAttribute("aria-checked") !== "true") { F.selectStance(button); return button.getAttribute("data-val"); }
    button.parentElement.querySelectorAll('[role="radio"]').forEach((option) => { option.setAttribute("aria-checked", "false"); option.tabIndex = option === button ? 0 : -1; });
    return null;
  };
  /* Enter in the bill search takes the first match */
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !e.target.matches?.("[data-fb-pq]")) return;
    const b = e.target.closest("[data-fb-pick]")?.querySelector(".fb-pk-i");
    if (b) { e.preventDefault(); b.click(); }
  });
  document.addEventListener("keydown", (e) => {
    if (!e.target.matches?.('[data-fbx="stance"], [data-fb="log-stance"]') || e.ctrlKey || e.altKey || e.metaKey) return;
    const options = [...e.target.parentElement.children], i = options.indexOf(e.target);
    const index = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: options.length - 1 }[e.key];
    if (index == null) return;
    e.preventDefault();
    const next = options[(index + options.length) % options.length];
    next.focus();
    next.click();
  });

  /* the log sheet: who, their answer, a comment, how they gave it and the day */
  const logHtml = (r, p) => {
    const lg = (p && p.logged) || {};
    const stances = F.stanceButtons(lg.stance, 'data-fb="log-stance"');
    const how = lg.how || "phone";
    const who = p
      ? `<p class="cd-sh-p fb-log-who"${tag(p.demo ? demoExpertSrc : F.src(r))}><b>${esc(p.name || p.email)}</b>${p.role ? `${dot}${esc(p.role)}` : ""}${p.demo ? " " + ui.flag("demo", { inline: true }) : ""}</p>`
      : `<label class="cd-fl"><span class="cd-h3" data-ui>Name</span><input class="sg-input" data-fb-l="name" maxlength="80" autocomplete="off"></label>` +
        `<label class="cd-fl"><span class="cd-h3" data-ui>Role or office</span><input class="sg-input" data-fb-l="role" maxlength="120" autocomplete="off" placeholder="For example, Policy director"></label>`;
    return `<div data-fb-log="${esc(r.id)}"${p ? ` data-p="${esc(p.id)}"` : ""}><p class="cd-sh-lede"${tag(C() ? C().ref(r.key) : F.src(r))}>${esc(r.bill.id)}: ${esc(r.bill.title || "")}</p>` + who +
      `<fieldset class="fb-x-fs"><legend class="cd-h3 fb-log-l" data-ui>Their answer</legend><div class="fb-x-ss fb-log-ss" role="radiogroup" aria-label="Their answer">${stances}</div></fieldset>` +
      `<label class="cd-fl"><span class="cd-h3" data-ui>What they said</span><textarea class="sg-textarea" data-fb-l="comment" rows="4" maxlength="4000" placeholder="Optional: their words, as close as you can">${esc(lg.comment || "")}</textarea></label>` +
      `<div class="fb-log-row"><label class="cd-fl"><span class="cd-h3" data-ui>How they gave it</span><span class="fb-sel"><select data-fb-l="how">${F.HOW.map((h) => `<option value="${esc(h.value)}"${h.value === how ? " selected" : ""}>${esc(h.label)}</option>`).join("")}</select>${ui.icon("chev", "fb-sel-i")}</span></label>` +
      `<label class="cd-fl"><span class="cd-h3" data-ui>Day</span><input class="sg-input fb-due" type="date" data-fb-l="on" value="${esc(lg.on || today())}" max="${esc(today())}"></label></div>` +
      `<p class="cd-sh-err" role="alert" data-fb-lerr hidden></p>` +
      `<div class="cd-sh-acts cd-sh-acts--foot">${p && (lg.stance || lg.comment) ? ui.button(p.added ? "Remove" : "Clear logged answer", { kind: "quiet", attrs: `data-fb="log-clear" data-req="${esc(r.id)}" data-p="${esc(p.id)}"` }) : ""}` +
      `${ui.button("Save answer", { kind: "fill", icon: "check", attrs: 'data-fb="log-save"' })}</div></div>`;
  };
  F.openLog = (rid, pid, from) => {
    const r = F.request(rid), p = r && pid ? r.people.find((x) => x.id === pid) : null;
    if (!r || (pid && !p)) return null;
    return sheet(logHtml(r, p), p ? (p.logged ? "Edit logged answer" : "Log an answer") : "Log an answer", from, { focus: p ? '.fb-x-s[tabindex="0"]' : "[data-fb-l=name]" });
  };
  F.openNudge = (rid, pid, from) => {
    const r = F.request(rid), p = r && r.people.find((x) => x.id === pid);
    if (!r || !p) return null;
    const n = F.nudge(r, p), can = F.canSend(r, p);
    const mail = `mailto:${encodeURIComponent(n.to)}?subject=${encodeURIComponent(n.subject)}&body=${encodeURIComponent(n.body)}`;
    const html = `<p class="cd-sh-lede"${tag(F.src(r))}>To ${esc(p.name || p.email)}${p.email ? ` &lt;${esc(p.email)}&gt;` : ""}</p>` +
      `<label class="cd-fl"><span class="cd-h3" data-ui>Subject</span><input class="sg-input" data-fb-ns value="${esc(n.subject)}"></label>` +
      `<label class="cd-fl"><span class="cd-h3" data-ui>Message</span><textarea class="sg-textarea" data-fb-nb rows="9">${esc(n.body)}</textarea></label>` +
      `<p class="cd-sh-p fb-nudge-said" data-fb-said role="status" hidden></p>` +
      `<div class="cd-sh-acts">${ui.button("Copy message", { kind: can ? "quiet" : "secondary", icon: "copy", attrs: `data-fb="nudge-copy" data-req="${esc(rid)}" data-p="${esc(pid)}"` })}` +
      (p.email ? ui.button("Open in email", { kind: can ? "secondary" : "fill", icon: "link", href: mail, attrs: `data-fb="nudge-mail" data-req="${esc(rid)}" data-p="${esc(pid)}"` }) : "") +
      (can ? ui.button("Send reminder", { kind: "fill", icon: "bell", attrs: `data-fb="nudge-send" data-req="${esc(rid)}" data-p="${esc(pid)}"` }) : "") + `</div>`;
    return sheet(html, "Nudge", from, { focus: "[data-fb-nb]" });
  };

  /* =================== one click handler =================== */
  const inSheet = (el, sel) => { const s = el.closest(".fb-sheet"); return s ? s.querySelector(sel) : null; };
  document.addEventListener("click", (e) => {
    const t = e.target && e.target.closest ? e.target.closest("[data-fb]") : null;
    if (!t) return;
    const act = t.getAttribute("data-fb");
    const top = ui.topLayer ? ui.topLayer() : null;
    switch (act) {
      case "ask": e.preventDefault(); F.openAsk(t.getAttribute("data-key"), t); break;
      case "pick-open": e.preventDefault(); F.openPick(t); break;
      case "pick": {
        e.preventDefault();
        const key = t.getAttribute("data-key"), back = pickFrom && pickFrom.isConnected ? pickFrom : null;
        if (top && t.closest(".fb-sheet")) ui.closeLayer(top, true);
        F.openAsk(key, back);
        break;
      }
      case "preview": e.preventDefault(); { const r = F.request(t.getAttribute("data-req")); if (r) F.previewRequest(r); } break;
      case "again": e.preventDefault(); F.openAgain(t.getAttribute("data-req"), t); break;
      case "done": if (top && t.closest(".fb-sheet")) ui.closeLayer(top); break;
      case "copy": copy(t.getAttribute("data-link") || "").then((ok) => toast(ok ? "Review link copied" : "Could not copy. Press and hold the link to copy it.", t)); break;
      case "nudge": e.preventDefault(); F.openNudge(t.getAttribute("data-req"), t.getAttribute("data-p"), t); break;
      case "nudge-send": {
        if (t.getAttribute("aria-busy") === "true") break;
        const said = inSheet(t, "[data-fb-said]");
        t.setAttribute("aria-busy", "true"); t.disabled = true;
        F.sendNudge(t.getAttribute("data-req"), t.getAttribute("data-p")).then((out) => {
          t.removeAttribute("aria-busy"); t.disabled = out.ok;
          if (said) { said.textContent = out.word; said.hidden = false; }
          if (out.ok) toast(out.word, t);
        });
        break;
      }
      case "nudge-copy": {
        const s = inSheet(t, "[data-fb-ns]"), b = inSheet(t, "[data-fb-nb]");
        copy(`Subject: ${s ? s.value : ""}\n\n${b ? b.value : ""}`).then((ok) => {
          toast(ok ? "Message copied. Paste it into your email." : "Could not copy. Select the message and copy it.", t);
          if (ok) F.markNudged(t.getAttribute("data-req"), t.getAttribute("data-p"));
        });
        break;
      }
      case "nudge-mail": {
        /* the edited words go into the draft */
        const s = inSheet(t, "[data-fb-ns]"), b = inSheet(t, "[data-fb-nb]"), r = F.request(t.getAttribute("data-req"));
        const p = r && r.people.find((x) => x.id === t.getAttribute("data-p"));
        if (p && s && b) t.setAttribute("href", `mailto:${encodeURIComponent(p.email)}?subject=${encodeURIComponent(s.value)}&body=${encodeURIComponent(b.value)}`);
        F.markNudged(t.getAttribute("data-req"), t.getAttribute("data-p"));
        break;
      }
      case "close": F.close(t.getAttribute("data-req")); break;
      case "log": e.preventDefault(); F.openLog(t.getAttribute("data-req"), t.getAttribute("data-p"), t); break;
      case "log-stance": {
        F.toggleStance(t);
        break;
      }
      case "log-save": {
        const wrap = t.closest("[data-fb-log]"), err = wrap && wrap.querySelector("[data-fb-lerr]");
        if (!wrap) break;
        const get = (k) => { const x = wrap.querySelector(`[data-fb-l="${k}"]`); return x ? x.value : ""; };
        const pick = wrap.querySelector('[data-fb=log-stance][aria-checked="true"]');
        const pid = wrap.getAttribute("data-p");
        const out = F.logAnswer(wrap.getAttribute("data-fb-log"), pid ? { pid } : { name: get("name"), role: get("role") },
          { stance: pick ? pick.getAttribute("data-val") : "", comment: get("comment"), how: get("how"), on: get("on") });
        if (out.error) { if (err) { err.textContent = out.error; err.hidden = false; } break; }
        if (top && t.closest(".fb-sheet")) ui.closeLayer(top);
        const p = out.request.people.find((x) => x.id === out.pid);
        toast(`Logged ${p ? (p.name || p.email) : "their"} answer${p && p.logged.stance ? `: ${F.stanceLabel(p.logged.stance)}` : ""}`, t);
        break;
      }
      case "log-clear": {
        F.clearLogged(t.getAttribute("data-req"), t.getAttribute("data-p"));
        if (top && t.closest(".fb-sheet")) ui.closeLayer(top);
        toast("Logged answer removed", t);
        break;
      }
      case "syn": {
        const key = t.getAttribute("data-key"), box = t.closest(".fb-syn");
        const pos = box && box.querySelector("[data-fb-pos]"), note = box && box.querySelector("[data-fb-note]");
        if (!pos || !pos.value) { toast("Pick a position first.", t); if (pos) pos.focus(); break; }
        delete drafts[key];
        F.saveSynthesis(key, { position: pos.value, note: note ? note.value : "" });
        toast(`Recorded. The team position on ${(F.bill(key) || {}).id || "the bill"} is ${pos.value}.`, t);
        break;
      }
      default: break;
    }
  });
  document.addEventListener("input", (e) => {
    const k = e.target && e.target.getAttribute && e.target.getAttribute("data-fb-note");
    if (k) drafts[k] = e.target.value;
    if (e.target && e.target.matches && e.target.matches("[data-fb-pq]")) {
      const l = e.target.closest("[data-fb-pick]")?.querySelector("[data-fb-pl]");
      if (l) l.innerHTML = pickRows(e.target.value);
    }
  });

  /* ---------- the master sheet ---------- */
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    kit.add({ id: "feedback-position-form", group: "Blocks", name: "Bill position", frame: "phone", panes: "one",
      helper: "SG.ui.feedbackPositionForm(billKey)",
      variants: ["Position", "Supporting note"],
      demo: () => {
        const bill = C().bill("2026S1:HB1001");
        return bill ? `<div class="fb-posf">${ui.feedbackPositionForm(bill.key)}</div>` : "";
      } });
    kit.add({ id: "feedback-bill-block", group: "Blocks", name: "Expert feedback", frame: "phone",
      helper: "SG.ui.feedbackBillBlock(bill) · SG.ui.feedbackRequest(request) · SG.ui.feedbackPerson(request, person) · #/feedback",
      variants: ["no request yet", "asked, answers coming back", "position written"],
      demo: () => { const b = db(() => C().bill("2025R:SB545"), null); return b ? `<div class="bill">${ui.feedbackBillBlock(b)}</div>` : ""; } });
    kit.add({ id: "feedback-notes", group: "Blocks", name: "Reviewer notes", frame: "phone", after: "feedback-bill-block",
      helper: "SG.ui.feedbackNotes(request, state)",
      variants: ["a line: page and line, opens the bill reader there", "a section", "the words quoted, verbatim", "no notes: nothing"],
      demo: () => {
        const b = db(() => C().bill("2026S1:HB1001"), null);
        if (!b) return "";
        const src = "demo:feedback-groups";
        const notes = [
          { anchor: "line", page: 2, line: 14, section: "3", quote: "within thirty days of the effective date", body: "Thirty days is tight for campus offices. Sixty would work.", src },
          { anchor: "section", section: "5", body: "The reporting duty needs a named office.", src },
        ];
        return `<ul class="fb-ps"><li class="fb-p" data-mark-scope>${ui.feedbackNotes({ key: b.key }, { notes })}${ui.flag("demo")}</li></ul>`;
      } });
  }
})();
