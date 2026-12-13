/* The bill review page (review.html): what a person opens from a "Send for review" link.

   No account and no sign-in. The token after # in the link is the whole credential; it is read here and sent only to
   the platform API's public review routes (api/reviews.py), never to a server log or a referrer. In-page links are
   buttons, so the address never changes. The page keeps the sender's ask in view (their question, the answer-by day
   and the sections they pointed at), shows the bill's text with its printed page and line numbers with those sections
   marked, and takes an answer (a verdict, a comment, a name) plus comments on one line or a section. Each comment goes
   back to the person who sent the link, and only to them.

   Every link reads the same way, a plain review or a "How does this affect us?" request from the expert desk
   (components/feedback.js): the bill's context strip, its text, and a rail with the ask and the answer.

   ?preview=1&bill=<session:id> is the sender's own look at this page (F.openPreview): the bill's title, summary and
   text come from the bundled data files, the ask from the query, and nothing is sent anywhere.

   A revoked or expired link is one plain line. Beside the text sit two views, Official PDF and Text, and the page opens
   on the official ArkLeg PDF whenever there is one (version.pdf_url, else the ArkLeg FTPDocument path built from the
   session and the bill number; never the ArkLeg Bills/Detail page), drawn in the page one sheet per page, with a direct
   Open official PDF link. When the PDF cannot be shown the page falls back to the text. If the bill's text is not in the
   record yet, the PDF view still takes comments on the whole bill.

   Where a comment lands: the rail's answer form posts with no anchor, so the service keeps it as a whole-bill comment
   (anchor "bill"); that includes everything written while the PDF view is up, since a PDF has no line numbers here. A
   line's form posts anchor "line:<page>-<line>", or "section:<n>" when "About all of Section n" is checked. A stance is
   optional: picked, it rides as the body's first line ("Stance: Concerns"); left alone, the body is the comment as typed. */
(function () {
  "use strict";
  const SG = window.SG || {};
  const P = SG.platform;
  const main = document.getElementById("rv-main");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const NAME_KEY = "sg1:review_name";
  const fDay = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric" });
  const fWhen = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const day = (iso) => { try { return fDay.format(new Date(iso)); } catch (e) { return ""; } };
  const when = (iso) => { try { return fWhen.format(new Date(iso)); } catch (e) { return ""; } };
  const dayOnly = (ymd) => (ymd ? day(`${String(ymd).slice(0, 10)}T12:00:00-06:00`) : "");

  const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;
  const token = (() => {
    const h = String(location.hash || "").replace(/^#\/?/, "").trim();
    if (TOKEN_RE.test(h)) return h;
    /* Proofpoint-safe ?t=<token>: read once, then scrub into # so the credential never lingers in the query or history */
    let q;
    try { q = new URLSearchParams(location.search); } catch (e) { return null; }
    const t = String(q.get("t") || "").trim();
    if (!TOKEN_RE.test(t)) return null;
    q.delete("t");
    const qs = q.toString();
    try { history.replaceState(null, "", location.pathname + (qs ? `?${qs}` : "") + `#${t}`); } catch (e) { /* history unavailable */ }
    return t;
  })();
  /* the sender's preview: a bill key in the query and no token. A real link always wins. */
  const PREVIEW = (() => {
    if (token) return null;
    let q;
    try { q = new URLSearchParams(location.search); } catch (e) { return null; }
    const key = String(q.get("bill") || "").trim();
    if (q.get("preview") !== "1" || !/^[0-9]{4}[A-Z0-9]{0,4}:[A-Z]{1,4}[0-9]{1,5}$/i.test(key)) return null;
    const g = (k, n) => String(q.get(k) || "").trim().slice(0, n);
    return { key, due: /^\d{4}-\d{2}-\d{2}$/.test(g("due", 10)) ? g("due", 10) : "", note: g("note", 600), sender: g("sender", 80),
      title: g("title", 400), sum: g("sum", 600), ver: g("ver", 60), pdf: /^https?:\/\//i.test(g("pdf", 400)) ? g("pdf", 400) : "" };
  })();

  const line = (text) => {
    main.innerHTML = `<p class="rv-line" data-ui>${esc(text)}</p>`;
    const el = document.getElementById("rv-live");
    if (el) el.textContent = text;
  };
  const CLOSED = {
    revoked: "This review link was revoked by the person who sent it.",
    expired: "This review link has expired. Ask the person who sent it for a new one.",
    not_found: "This review link is not valid. Check that the whole link was copied.",
  };

  /* a name, never an email: an address stored as someone's name reads as no name here (nothing stored is changed) */
  const nameOnly = (n) => { const x = String(n || "").trim(); return x && !x.includes("@") ? x : ""; };
  const st = { data: null, name: "", sent: [], at: null, focus: new Set(), view: "text", pdf: "", pane: "text", last: null };
  try { st.name = nameOnly(localStorage.getItem(NAME_KEY)); } catch (e) { /* storage blocked */ }
  /* ---------- a draft of the answer, kept on this device per link, so a reload or a closed tab loses nothing ----------
     Keyed by a hash of the token (the token itself, the credential, is never written to storage); cleared once the
     answer is sent. The preview keeps no draft. */
  const hashOf = (x) => { let h = 2166136261; for (let i = 0; i < x.length; i++) { h ^= x.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
  const DRAFT_KEY = token ? `sg1:review_draft:${hashOf(token)}` : "";
  const draftGet = () => { if (!DRAFT_KEY) return null; try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null"); return d && typeof d === "object" ? d : null; } catch (e) { return null; } };
  const draftClear = () => { if (DRAFT_KEY) { try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* storage blocked */ } } };
  const draftSave = (f) => {
    if (!DRAFT_KEY || !f) return;
    const body = f.elements.body.value, pick = f.querySelector('input[name="verdict"]:checked'), verdict = pick ? pick.value : "";
    try { if (body.trim() || verdict) localStorage.setItem(DRAFT_KEY, JSON.stringify({ body: body.slice(0, 4000), verdict, at: Date.now() })); else localStorage.removeItem(DRAFT_KEY); } catch (e) { /* storage blocked or full */ }
  };
  const draftFill = (f) => {
    const d = draftGet();
    if (!f || !d) return;
    if (typeof d.body === "string") f.elements.body.value = d.body.slice(0, 4000);
    const r = d.verdict && f.querySelector(`input[name="verdict"][value="${CSS.escape(String(d.verdict))}"]`);
    if (r) r.checked = true;
  };
  let draftT = 0;
  main.addEventListener("input", (e) => {
    const f = e.target && e.target.closest ? e.target.closest('form[data-form="bill"]') : null;
    if (!f || e.target.name === "website") return;
    clearTimeout(draftT);
    draftT = setTimeout(() => draftSave(f), 250);
  });
  main.addEventListener("change", (e) => { const f = e.target && e.target.closest ? e.target.closest('form[data-form="bill"]') : null; if (f) draftSave(f); });

  const remember = (n) => { st.name = n; try { localStorage.setItem(NAME_KEY, n); } catch (e) { /* storage blocked */ } };

  const first = (name) => {
    const n = String(name || "").trim();
    return !n || /^a stategov reader$/i.test(n) ? "" : n.split(/\s+/)[0];
  };
  const whereText = (c) => (c.anchor === "line" ? `Page ${c.page}, line ${c.line}` : c.anchor === "section" ? `Section ${c.section}` : "Whole bill");

  /* one quiet live region for the page: what was sent, said once to a screen reader */
  const say = (msg) => {
    const el = document.getElementById("rv-live");
    if (!el) return;
    el.textContent = "";
    setTimeout(() => { el.textContent = msg; }, 60);
  };

  /* ---------- the ask: what the sender wants, by when, and which sections ----------
     The service carries one free question line (api/reviews.py, `question`). The Send for review sheet writes the
     sections and the day into it in plain words, so the invitation email reads the same: "Look at sections 3 and 5.
     Please answer by Fri, Nov 20." This reads them back out; anything else in the line is the question itself. */
  const SEC_RE = /(?:^|\s)Look at sections? ([0-9]{1,4}[A-Za-z]?(?:(?:,? and |, )[0-9]{1,4}[A-Za-z]?)*)\.(?=\s|$)/i;
  const DUE_RE = /(?:^|\s)Please answer by ([^.]{3,40})\.(?=\s|$)/i;
  const LINES_RE = /(?:^|\s)Look at lines? ([0-9]{1,4})(?: to ([0-9]{1,4}))?(?: on page ([0-9]{1,3}))?\.(?=\s|$)/i;
  /* the link itself can point too, so a sender can paste a deep link: ?lines=12-18, ?line=14, ?section=3, ?sections=3,5,
     and ?page=2 for lines past the first page. Only the part before # is read; the token after # never changes. */
  const linkFocus = (() => {
    let q;
    try { q = new URLSearchParams(location.search); } catch (e) { return { sections: [], lines: null }; }
    const secs = [q.get("sections"), q.get("section")].filter(Boolean).join(",").split(/[\s,]+/)
      .map((x) => x.trim().toUpperCase()).filter((x) => /^[0-9]{1,4}[A-Z]?$/.test(x));
    const lm = /^([0-9]{1,4})(?:\s*-\s*([0-9]{1,4}))?$/.exec(String(q.get("lines") || q.get("line") || "").trim());
    const pg = /^[0-9]{1,3}$/.test(String(q.get("page") || "")) ? +q.get("page") : null;
    const a = lm ? +lm[1] : 0, b = lm && lm[2] ? +lm[2] : a;
    return { sections: [...new Set(secs)].slice(0, 12), lines: a && b ? { a: Math.min(a, b), b: Math.min(Math.max(a, b), Math.min(a, b) + 200), page: pg } : null };
  })();
  const readAsk = (q) => {
    let rest = String(q || "");
    const sm = SEC_RE.exec(rest);
    const sections = sm ? sm[1].split(/,? and |, /).map((s) => s.trim().toUpperCase()).filter(Boolean) : [];
    if (sm) rest = rest.replace(sm[0], " ");
    const lm = LINES_RE.exec(rest);
    if (lm) rest = rest.replace(lm[0], " ");
    const dm = DUE_RE.exec(rest);
    if (dm) rest = rest.replace(dm[0], " ");
    const a = lm ? +lm[1] : 0, b = lm && lm[2] ? +lm[2] : a;
    const fromQ = a ? { a: Math.min(a, b), b: Math.max(a, b), page: lm[3] ? +lm[3] : null } : null;
    /* older expert requests open the question with the stock "How does this affect us?"; it is only the fallback now */
    const boiler = rest.trim().indexOf(ASK) === 0;
    if (boiler) rest = rest.replace(ASK, " ");
    return { sections: [...new Set([...sections, ...linkFocus.sections])], lines: linkFocus.lines || fromQ, due: dm ? dm[1].trim() : "", text: rest.replace(/\s+/g, " ").trim(), boiler };
  };
  /* the printed lines the ask points at, as "page-line" keys: the page named, else the first page with that line */
  const focusLines = (lines, fo) => {
    const out = new Set();
    if (!fo || !lines) return out;
    const page = fo.page || ((lines.find((x) => x.p != null && x.n === fo.a)) || {}).p;
    if (page == null) return out;
    lines.forEach((x) => { if (x.p === page && x.n >= fo.a && x.n <= fo.b) out.add(`${x.p}-${x.n}`); });
    return out;
  };
  const linesText = (fo) => `${fo.page ? `Page ${fo.page}, l` : "L"}${fo.b > fo.a ? `ines ${fo.a} to ${fo.b}` : `ine ${fo.a}`}`;

  /* where each section starts in the text: "3" -> "2-14" */
  const sectionStarts = (lines) => {
    const out = new Map();
    (lines || []).forEach((ln) => { if (ln.s && ln.p != null && !out.has(String(ln.s))) out.set(String(ln.s), `${ln.p}-${ln.n}`); });
    return out;
  };

  /* the sections and lines the sender pointed at, as jump pills for the bill's context strip */
  const askedHTML = () => {
    const d = st.data, a = st.ask, has = d.lines && d.lines.length;
    const pills = a.sections.map((s) => (st.starts.has(s)
      ? `<button type="button" class="rv-pill" data-sec-jump="${esc(s)}" data-src="review-link">Section ${esc(s)}</button>`
      : `<span class="rv-pill rv-pill--off" data-src="review-link">Section ${esc(s)}${has ? `<span class="rv-vh"> (not in this text)</span>` : ""}</span>`));
    if (a.lines) {
      const fl = [...st.focus][0];
      pills.push(fl ? `<button type="button" class="rv-pill" data-jump="${esc(fl)}" data-src="review-link">${esc(linesText(a.lines))}</button>`
        : `<span class="rv-pill rv-pill--off" data-src="review-link">${esc(linesText(a.lines))}</span>`);
    }
    return pills.length ? `<div class="rv-asked"><span class="rv-asked-l" data-ui>Asked about</span>${pills.join("")}</div>` : "";
  };

  const askHTML = (v) => {
    const d = st.data, a = st.ask, who = d.sender_name || "Someone";
    /* the sender's own question or note is the headline; the stock question only when they wrote nothing */
    const lead = a.text || st.note || (a.boiler ? ASK : "");
    const extra = a.text && st.note ? st.note : "";
    const Label = v === "rail" ? "h2" : "p";
    return `<section class="rv-ask rv-ask--${v}" aria-labelledby="rv-ask-${v}">` +
      `<${Label} class="rv-ask-who" id="rv-ask-${v}"><b data-src="review-link">${esc(who)}</b> <span data-ui>${lead ? "asks" : "asked for your comments on this bill."}</span></${Label}>` +
      (lead ? `<p class="rv-ask-q" data-src="review-link">${esc(lead)}</p>` : "") +
      (extra ? `<p class="rv-ask-note" data-src="review-link">${esc(extra)}</p>` : "") +
      (a.due ? `<p class="rv-due"><span class="rv-due-l" data-ui>Answer by</span> <b data-src="review-link">${esc(a.due)}</b></p>` : "") +
      (v === "top" ? `<p class="rv-ask-go"><button type="button" class="sg-btn sg-btn--fill" data-go-answer data-ui><span>Answer now</span></button></p>` : "") +
      `</section>`;
  };

  /* ---------- the answer: where the reader lands, a comment and a name ----------
     The verdicts are the four stances the expert form and the sender's tracker already read (components/feedback.js):
     the answer goes back as one comment on the whole bill, "Stance: Concerns" then the comment. The service stores
     comments, not verdicts, so these five are the whole set. A verdict is optional; a comment alone still sends. */
  const VERDICTS = [["supports", "Supports"], ["amended", "Support as amended"], ["concerns", "Concerns"], ["opposes", "Opposes"], ["none", "No impact"]];
  const VERDICT_RE = /^Stance: (Supports|Support as amended|Concerns|Opposes|No impact)[ \t]*(?:\r?\n+|$)/;
  const readBody = (body) => {
    const m = VERDICT_RE.exec(String(body || ""));
    return m ? { verdict: m[1], text: String(body).slice(m[0].length).trim() } : { verdict: "", text: String(body || "") };
  };
  const nameNow = () => {
    const f = main.querySelector('form[data-form="bill"]');
    const typed = f && f.elements.name ? f.elements.name.value.trim() : "";
    return nameOnly(typed) || st.name || nameOnly(st.data && st.data.recipient_name);
  };

  const answerHTML = () => {
    const d = st.data;
    const last = st.sent.map((c) => ({ c, r: readBody(c.body) })).filter((x) => x.r.verdict).pop();
    return `<section class="rv-answer" id="rv-answer" aria-labelledby="rv-answer-h" tabindex="-1">` +
      `<h2 class="rv-h2" id="rv-answer-h" data-ui>Your answer</h2>` +
      `<form class="rv-form" data-form="bill"${DRAFT_KEY ? ` data-draft-key="${esc(DRAFT_KEY)}"` : ""} novalidate>` +
        `<fieldset class="rv-verdict"><legend class="rv-f-l" data-ui>Where you land <span class="rv-soft">(optional)</span></legend>` +
        `<div class="rv-vs">${VERDICTS.map(([k, l]) => `<label class="rv-v rv-v--${k}"><input type="radio" name="verdict" value="${k}"><span class="rv-v-dot" aria-hidden="true"></span><span data-ui>${esc(l)}</span></label>`).join("")}</div>` +
        (last ? `<p class="rv-last"><span data-src="review-comment">You answered ${esc(last.r.verdict)}, ${esc(when(last.c.created_at))}.</span></p>` : "") +
        `</fieldset>` +
        `<label class="rv-f"><span class="rv-f-l" data-ui>Comment</span>` +
        `<textarea class="sg-textarea rv-ta" name="body" rows="4" maxlength="3900" placeholder="What it means for you, and what should change"></textarea></label>` +
        `<label class="rv-f"><span class="rv-f-l" data-ui>Your name</span><input class="sg-input rv-in" name="name" maxlength="80" autocomplete="name" value="${esc(st.name || nameOnly(d.recipient_name))}" placeholder="Optional"></label>` +
        /* a person never sees or fills this; a form bot does, and the server keeps nothing it sends */
        `<div class="rv-hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></div>` +
        `<p class="rv-err" role="alert" hidden></p>` +
        `<button class="sg-btn sg-btn--fill rv-send" type="submit" data-ui><span>Send feedback</span></button>` +
      `</form>` +
      `<div class="rv-done" data-answered tabindex="-1" hidden></div>` +
      `<div data-sent>${sentHTML()}</div>` +
      `</section>`;
  };

  /* ---------- the bill text: printed page and line numbers, a page rule where a new page starts ----------
     The rows carry the document canvas's line contract (.doc-lines > .doc-ln[data-ln="page-line"], doc-canvas.js), so
     marks and checks read this page and the app's canvas the same way; review.html sets the canvas type size and leading.
     The line numbers are one stop for Tab: the arrow keys move between them, Enter opens a comment (a roving tab stop,
     so a keyboard reader does not tab through every line to reach the answer). */
  /* a bundled line keeps its marks: underlined words are added to present law, struck words are deleted from it */
  const wordsHTML = (ln) => (ln.r && ln.r.length
    ? ln.r.map(([w, m]) => (m === "ins" ? `<u class="rv-ins">${esc(w)}</u>` : m === "del" ? `<s class="rv-del">${esc(w)}</s>` : esc(w))).join("")
    : esc(ln.t));
  const textHTML = (lines) => {
    let page = null, sec = null;
    const asked = new Set(st.ask.sections);
    return lines.map((ln) => {
      if (ln.p == null) return `<p class="rv-cap" data-src="bill-text" data-verbatim>${esc(ln.t)}</p>`;
      if (ln.s) sec = String(ln.s);
      const rule = page !== null && ln.p !== page ? `<p class="rv-pg" data-ui>Page ${esc(ln.p)}</p>` : "";
      page = ln.p;
      const at = `${ln.p}-${ln.n}`;
      const isAsked = sec && asked.has(sec);
      const isFocus = st.focus.has(at);
      const cls = `${isAsked ? " rv-ln--asked" : ""}${isFocus ? " rv-ln--focus" : ""}`;
      if (!String(ln.t).trim()) return `${rule}<div class="rv-ln doc-ln rv-ln--blank${cls}" data-ln="${at}" aria-hidden="true"><span class="rv-ln-n">${esc(ln.n)}</span><span class="rv-ln-t"></span></div>`;
      const flag = ln.s && isAsked ? `<span class="rv-flag" data-ui>Asked about</span>` : "";
      return `${rule}<div class="rv-ln doc-ln${ln.s ? " rv-ln--sec" : ""}${cls}" data-ln="${at}"${sec ? ` data-sec="${esc(sec)}"` : ""}>` +
        `<button type="button" class="rv-ln-n" data-at="${at}" tabindex="-1" aria-label="Comment on page ${esc(ln.p)}, line ${esc(ln.n)}${ln.s ? `, start of section ${esc(ln.s)}` : ""}${(isAsked && ln.s) || isFocus ? ", asked about" : ""}" aria-describedby="rv-keys" data-ui>${esc(ln.n)}</button>` +
        `<span class="rv-ln-t"><span data-src="bill-text" data-verbatim>${wordsHTML(ln)}</span>${flag}</span></div>`;
    }).join("");
  };

  const sentHTML = () => {
    const all = st.sent;
    if (!all.length) return "";
    return `<section class="rv-sent" aria-labelledby="rv-sent-h"><h3 class="rv-h3" id="rv-sent-h" data-ui>What you sent</h3><ul class="rv-sent-l">${all.slice().reverse().map((c) => {
      const r = readBody(c.body);
      const where = c.anchor === "line" ? `<button type="button" class="rv-link" data-jump="${esc(`${c.page}-${c.line}`)}" data-src="review-comment">${esc(whereText(c))}</button>`
        : c.anchor === "section" && st.starts.has(String(c.section)) ? `<button type="button" class="rv-link" data-sec-jump="${esc(c.section)}" data-src="review-comment">${esc(whereText(c))}</button>`
        : `<span data-src="review-comment">${esc(whereText(c))}</span>`;
      return `<li class="rv-sent-i"><p class="rv-sent-m">${where}<span class="rv-dot" aria-hidden="true">·</span><span data-src="review-comment">${esc(when(c.created_at))}</span></p>` +
        (c.quote && c.anchor !== "bill" ? `<blockquote class="rv-form-q rv-sent-q" data-src="review-comment" data-verbatim>${esc(c.quote)}</blockquote>` : "") +
        (r.verdict ? `<p class="rv-sent-v" data-src="review-comment">${esc(r.verdict)}</p>` : "") +
        (r.text ? `<p class="rv-sent-b" data-src="review-comment">${esc(r.text)}</p>` : "") + `</li>`;
    }).join("")}</ul></section>`;
  };

  /* a "How does this affect us?" request carries the bill's summary after the sender's note (components/feedback.js) */
  const SUM_SPLIT = /\n\nWhat the bill does: /;
  const paint = () => {
    const d = st.data, b = d.bill || {}, v = d.version;
    const parts = String(d.note || "").split(SUM_SPLIT);
    st.note = parts[0].trim();
    st.sum = String(b.summary || parts[1] || "").trim();
    st.ask = readAsk(d.question);
    st.starts = sectionStarts(d.lines);
    st.focus = focusLines(d.lines, st.ask.lines);
    const meta = [
      `<span data-src="bill-record">${esc(b.session_name || b.session_code || "")}</span>`,
      v ? `<span data-src="bill-record">${esc(v.label)}${v.filed_date ? `, ${esc(dayOnly(v.filed_date))}` : ""}</span>` : "",
    ].filter(Boolean).join(`<span class="rv-dot" aria-hidden="true">·</span>`);
    if (!Array.isArray(d.lines)) d.lines = null;
    const has = !!(d.lines && d.lines.length);
    st.pdf = pdfFor(d);
    /* W106I (Tal): the official PDF is the default view whenever there is one; ?view=text, or a link to exact lines
       (?lines=12-18), opens on the printed lines */
    const toLines = !PREVIEW && !!linkFocus.lines && st.focus.size > 0;
    st.view = st.pdf && (!has || (linkView !== "text" && !toLines)) ? "pdf" : "text";
    const asked = askedHTML();
    const text = textSection(has);
    /* the organization that sent the link, when the payload names one */
    const org = String(d.org_name || (d.org && d.org.name) || d.organization_name || d.sender_org || "").trim();
    const orgEl = document.querySelector("[data-rv-org]");
    if (orgEl) { orgEl.textContent = org; orgEl.title = org; orgEl.hidden = !org; }
    main.innerHTML =
      /* a phone shows one pane at a time: the answer or the bill */
      `<div class="sg-seg rv-panes" role="group" aria-label="Show" data-rv-panes>` +
        `<button type="button" data-pane-to="answer" aria-pressed="${st.pane === "answer"}" data-ui>Your response</button>` +
        `<button type="button" data-pane-to="text" aria-pressed="${st.pane === "text"}" data-ui>Bill text</button></div>` +
      `<div class="rv-page" data-pane="${st.pane}">` +
        askHTML("top") +
        `<div class="rv-doc">` +
          `<header class="rv-bill">` +
            `<p class="rv-meta"><span class="rv-no-k" data-src="bill-record">${esc(b.bill_id || "")}</span>${meta ? `<span class="rv-dot" aria-hidden="true">·</span>${meta}` : ""}</p>` +
            `<h1 class="rv-title" data-src="bill-record">${esc(b.title || b.bill_id || "")}</h1>` +
            (st.sum ? `<p class="rv-sum"><span class="rv-sum-l" data-ui>What it does</span> <span data-src="review-link">${esc(st.sum)}</span></p>` : "") +
            (asked ? `<div class="rv-bill-acts">${asked}</div>` : "") +
          `</header>` + text +
        `</div>` +
        `<div class="rv-rail">${askHTML("rail")}${answerHTML()}</div>` +
      `</div>` +
      (d.expires_at ? `<footer class="rv-foot"><p data-src="review-link">This link works until ${esc(day(d.expires_at))}. Anyone with it can comment as you, so keep it to yourself.</p></footer>` : "") +
      ((st.ask.due || st.note || st.ask.text) ? `<div class="rv-dock" data-dock><p class="rv-dock-t" data-src="review-link">${st.ask.due ? `Answer by <b>${esc(st.ask.due)}</b>` : `${esc(first(d.sender_name) || "The sender")} is waiting on your answer`}</p>` +
        `<button type="button" class="sg-btn sg-btn--fill" data-go-answer data-ui><span>Answer</span></button></div>` : "");
    draftFill(main.querySelector('form[data-form="bill"]'));
    rove(firstStop());
    markCommented();
    watchDock();
    if (st.view === "pdf") showPdf();
    else preScroll();
  };

  /* ---------- Official PDF and Text: the official PDF drawn in the page, or the bill's printed lines ----------
     The PDF is fetched (ArkLeg answers with CORS but refuses to be framed) and only a reply that starts as a PDF is
     drawn. */
  const linkView = (() => { try { const v = new URLSearchParams(location.search).get("view"); return v === "pdf" || v === "text" ? v : ""; } catch (e) { return ""; } })();
  const DETAIL = /arkleg\.state\.ar\.us\/Bills\/Detail/i;
  const pdfFor = (d) => {
    const v = d.version || {}, b = d.bill || {};
    const own = String(v.pdf_url || "").trim();
    if (/^https?:\/\//i.test(own) && !DETAIL.test(own)) return own;
    if (b.jurisdiction && !/^(ar|arkansas|us-ar)$/i.test(String(b.jurisdiction).trim())) return "";
    const sess = String(b.session_code || "").trim().toUpperCase(), no = String(b.bill_id || "").replace(/\s+/g, "").toUpperCase();
    if (!/^[0-9]{4}[A-Z0-9]{1,4}$/.test(sess) || !/^[A-Z]{1,4}[0-9]{1,5}$/.test(no)) return "";
    return `https://www.arkleg.state.ar.us/Home/FTPDocument?path=${encodeURIComponent(`/Bills/${sess}/Public/${no}.pdf`)}`;
  };
  const PDF_MAX = 60 * 1024 * 1024;
  /* only ArkLeg is fetched: it answers with CORS. Any other host gets Open PDF alone, never a request from this page */
  const CORS_PDF = /^(www\.)?arkleg\.state\.ar\.us$/i;
  const pdfCopies = new Map();
  const pdfCopy = (url) => {
    let host = "";
    try { const u = new URL(url); host = u.protocol === "https:" ? u.hostname : ""; } catch (e) { host = ""; }
    if (!CORS_PDF.test(host)) return Promise.resolve(null);
    if (pdfCopies.has(url)) return pdfCopies.get(url);
    const job = (async () => {
      try {
        const r = await fetch(url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" });
        if (!r.ok || +(r.headers.get("content-length") || 0) > PDF_MAX) return null;
        const buf = await r.arrayBuffer();
        if (buf.byteLength < 5 || buf.byteLength > PDF_MAX || String.fromCharCode(...new Uint8Array(buf, 0, 5)) !== "%PDF-") return null;
        return buf;
      } catch (e) { return null; }
    })();
    pdfCopies.set(url, job);
    job.then((x) => { if (!x) pdfCopies.delete(url); });
    return job;
  };
  const openPdfLink = (cls) => `<a class="${cls}" href="${esc(st.pdf)}" target="_blank" rel="noopener noreferrer" data-open-pdf data-src="bill-record"><span class="rv-pdf-t">Open official PDF</span><span class="rv-arrow" aria-hidden="true">\u2197</span><span class="rv-vh"> (opens in a new tab)</span></a>`;
  const textSection = (has) => {
    const d = st.data, b = d.bill || {}, pdf = st.pdf, onText = st.view === "text";
    const tab = (k, l) => `<button type="button" data-view-to="${k}" aria-pressed="${st.view === k}" aria-controls="rv-pane-${k}" data-ui>${l}</button>`;
    /* the document bar: Official PDF or the printed lines, and the PDF itself in a new tab */
    const head = `<div class="rv-text-hd"><h2 class="rv-vh" id="rv-text-h" data-ui>Bill text</h2>` +
      (pdf ? `<div class="sg-seg rv-views" role="group" aria-label="Show the bill as" data-rv-views>${tab("pdf", "Official PDF")}${tab("text", "Text")}</div>` +
        `<span class="rv-text-end"><span class="rv-pages" data-rv-pages data-src="bill-record" hidden></span>${openPdfLink("rv-pdf")}</span>` : `<p class="rv-text-k" data-ui>Bill text</p>`) + `</div>`;
    const body = has
      ? `<p class="rv-vh" id="rv-keys" data-ui>Up and down arrows move between lines. Enter opens a comment.</p>` +
        `<div class="rv-lines doc-lines" id="rv-pane-text" data-doc-canvas aria-label="Bill text"${onText ? "" : " hidden"}>${textHTML(d.lines)}</div>`
      : `<p class="rv-line rv-line--soft rv-pending" id="rv-pane-text" data-text-pending data-ui${onText ? "" : " hidden"}>The text of this version is not in the record yet.${pdf ? "" : " You can still answer here."}</p>`;
    const pane = pdf ? `<div class="rv-pdfv" id="rv-pane-pdf" data-pdf="idle"${onText ? " hidden" : ""}><div class="rv-pdfv-box sg-pdf" data-pdf-box aria-label="${esc(`Official PDF of ${b.bill_id || "the bill"}`)}" role="region"></div>` +
      `<p class="rv-pdfv-acts"><button type="button" class="sg-btn sg-btn--quiet" data-go-answer data-pdf-comment data-ui><span>Comment on the whole bill</span></button></p></div>` : "";
    return `<section class="rv-text" aria-labelledby="rv-text-h" data-view="${st.view}" data-bill-no="${esc(b.bill_id || "")}">${head}<div class="rv-well">${body}${pane}</div></section>`;
  };
  /* the PDF is drawn in the page (SG.pdfPages, core/pdf-pages.js), one paper sheet per page. When it cannot be fetched
     or read, the page falls back to the printed lines and keeps Open official PDF in the bar: never an empty box */
  let pdfView = null;
  const pdfFailed = () => {
    const pane = main.querySelector("#rv-pane-pdf"), sec = main.querySelector(".rv-text");
    if (!pane || !sec) return;
    pane.setAttribute("data-pdf", "error");
    sec.setAttribute("data-pdf", "error");
    const views = sec.querySelector("[data-rv-views]");
    if (views) views.hidden = true;
    const box = pane.querySelector("[data-pdf-box]");
    if (box) box.replaceChildren();
    if (st.data && st.data.lines && st.data.lines.length) { setView("text"); return; }
    /* no printed lines either: the pending line stands in the PDF's place, with the link beside it in the bar */
    st.view = "text";
    sec.setAttribute("data-view", "text");
    const t = sec.querySelector("#rv-pane-text");
    if (t) t.hidden = false;
    pane.hidden = true;
  };
  const showPdf = () => {
    const pane = main.querySelector("#rv-pane-pdf"), box = pane && pane.querySelector("[data-pdf-box]");
    if (!box || ["loading", "ok", "error"].includes(pane.getAttribute("data-pdf"))) return;
    const url = st.pdf, no = (st.data.bill || {}).bill_id || "the bill";
    pane.setAttribute("data-pdf", "loading");
    box.setAttribute("aria-busy", "true");
    box.innerHTML = `<div class="sg-pdf-pg sg-pdf-pg--wait" aria-hidden="true"></div><p class="rv-vh" role="status" data-ui>Loading the official PDF</p>`;
    pdfCopy(url).then((buf) => {
      if (!pane.isConnected || url !== st.pdf) return;
      if (!buf || !SG.pdfPages) { pdfFailed(); return; }
      if (pdfView) pdfView.destroy();
      pdfView = SG.pdfPages(box, { data: buf.slice(0) }, { label: no, max: 1.5 });
      pdfView.ready.then((r) => {
        if (!pane.isConnected) return;
        pane.setAttribute("data-pdf", "ok");
        box.removeAttribute("aria-busy");
        const n = main.querySelector("[data-rv-pages]");
        if (n && r && r.pages) { n.textContent = `${r.pages} ${r.pages === 1 ? "page" : "pages"}`; n.hidden = false; }
      }, () => { if (pane.isConnected) pdfFailed(); });
    });
  };
  const setView = (v, focus) => {
    const sec = main.querySelector(".rv-text");
    if (!sec || !st.pdf || (v !== "text" && v !== "pdf")) return;
    if (v === "pdf") closeInline();
    st.view = v;
    sec.setAttribute("data-view", v);
    sec.querySelectorAll("[data-view-to]").forEach((b) => b.setAttribute("aria-pressed", String(b.getAttribute("data-view-to") === v)));
    const t = sec.querySelector("#rv-pane-text"), p = sec.querySelector("#rv-pane-pdf");
    if (t) t.hidden = v !== "text";
    if (p) p.hidden = v !== "pdf";
    if (v === "pdf") showPdf();
    if (focus) { const b = sec.querySelector(`[data-view-to="${v}"]`); if (b) b.focus(); }
  };

  /* ---------- a deep link (?lines=, ?section=) or an ask for lines: bring the first marked line into view on load ----------
     The scroll only moves the page; focus stays at the top so Tab order is unchanged. */
  const preScroll = () => {
    /* the preview opens at the top, as the guest's own link does; its sections ride in the query only to mark them */
    const viaLink = !PREVIEW && (linkFocus.sections.length || linkFocus.lines);
    if (!viaLink && !st.ask.lines) return;
    const s = st.ask.sections.find((x) => st.starts.has(x));
    const at = [...st.focus][0] || (s ? st.starts.get(s) : null);
    const row = at && main.querySelector(`.rv-ln[data-ln="${at}"]`);
    if (!row) return;
    const calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => { try { row.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" }); } catch (e) { row.scrollIntoView(); } });
  };

  /* ---------- the roving tab stop on the line numbers ---------- */
  const lineBtns = () => Array.from(main.querySelectorAll(".rv-ln-n[data-at]"));
  const firstStop = () => {
    const s = st.ask.sections.find((x) => st.starts.has(x));
    const fl = [...st.focus].find((x) => main.querySelector(`.rv-ln-n[data-at="${x}"]`));
    return fl || (s ? st.starts.get(s) : ((lineBtns()[0] || { getAttribute: () => null }).getAttribute("data-at")));
  };
  const rove = (at, focus) => {
    if (!at) return;
    let hit = null;
    lineBtns().forEach((el) => { const on = el.getAttribute("data-at") === at; el.tabIndex = on ? 0 : -1; if (on) hit = el; });
    if (hit && focus) { try { hit.focus({ preventScroll: false }); } catch (e) { hit.focus(); } }
  };
  main.addEventListener("keydown", (e) => {
    const t = e.target;
    if (t && t.closest && t.closest(".rv-form--inline") && e.key === "Escape") { e.preventDefault(); const at = openAt; closeInline(); rove(at, true); return; }
    if (!t || !t.classList || !t.classList.contains("rv-ln-n")) return;
    const all = lineBtns(), i = all.indexOf(t);
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key];
    let j = null;
    if (step) j = Math.max(0, Math.min(all.length - 1, i + step));
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = all.length - 1;
    if (j === null) return;
    e.preventDefault();
    rove(all[j].getAttribute("data-at"), true);
  });

  const markCommented = () => {
    const on = new Set(st.sent.filter((c) => c.anchor === "line").map((c) => `${c.page}-${c.line}`));
    main.querySelectorAll(".rv-ln[data-ln]").forEach((el) => el.toggleAttribute("data-done", on.has(el.getAttribute("data-ln"))));
  };
  const repaintSent = () => {
    const box = main.querySelector("[data-sent]");
    if (box) box.innerHTML = sentHTML();
    markCommented();
  };

  /* ---------- the phone's answer bar: hidden while the answer is on screen or a field has the keyboard ---------- */
  let dockIO = null;
  const watchDock = () => {
    const dock = main.querySelector("[data-dock]"), ans = main.querySelector("#rv-answer");
    if (dockIO) { dockIO.disconnect(); dockIO = null; }
    if (!dock || !ans || !("IntersectionObserver" in window)) return;
    /* away while the answer or the ask card above the bill (with its own Answer now) is on screen */
    const seen = new Map();
    dockIO = new IntersectionObserver((es) => {
      es.forEach((x) => seen.set(x.target, x.isIntersecting));
      dock.toggleAttribute("data-away", [...seen.values()].some(Boolean));
    });
    dockIO.observe(ans);
    const top = main.querySelector(".rv-ask--top");
    if (top) dockIO.observe(top);
  };
  const typing = () => {
    const dock = main.querySelector("[data-dock]"), a = document.activeElement;
    /* away while a field has the keyboard, and while focus stays in a line's comment form: tapping its Send must not
       bring the bar back up under the finger */
    if (dock) dock.toggleAttribute("data-typing", !!(a && a.matches && (a.matches("textarea, input:not([type=radio]):not([type=checkbox])") || a.closest(".rv-form--inline"))));
  };
  document.addEventListener("focusin", typing);
  document.addEventListener("focusout", () => setTimeout(typing, 0));

  const narrow = () => !!(window.matchMedia && window.matchMedia("(max-width: 600px)").matches);
  const setPane = (v) => {
    const pg = main.querySelector(".rv-page");
    if (!pg || (v !== "answer" && v !== "text")) return;
    st.pane = v;
    pg.setAttribute("data-pane", v);
    main.querySelectorAll("[data-pane-to]").forEach((b) => b.setAttribute("aria-pressed", String(b.getAttribute("data-pane-to") === v)));
    if (narrow()) { const bar = main.querySelector("[data-rv-panes]"); if (bar && bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: "start" }); }
  };
  const goAnswer = () => {
    const ans = main.querySelector("#rv-answer");
    if (!ans) { main.focus(); return; }
    if (narrow()) setPane("answer");
    try { ans.scrollIntoView({ block: "start", behavior: "smooth" }); } catch (e) { ans.scrollIntoView(); }
    try { ans.focus({ preventScroll: true }); } catch (e) { ans.focus(); }
  };

  /* ---------- a line: open the form under it ---------- */
  let openAt = null;
  const closeInline = () => {
    const f = main.querySelector(".rv-form--inline");
    const row = openAt && main.querySelector(`.rv-ln[data-ln="${openAt}"]`);
    if (row) row.removeAttribute("data-on");
    const btn = row && row.querySelector(".rv-ln-n");
    if (btn) btn.setAttribute("aria-expanded", "false");
    if (f) f.remove();
    openAt = null;
  };
  const inlineHTML = (at, ln, sec) => {
    const [p, n] = at.split("-");
    const who = nameNow();
    /* the words the comment rides on, verbatim, so the reviewer sees exactly what the sender will see beside it */
    const words = String(ln.t || "").replace(/\s+/g, " ").trim();
    return `<form class="rv-form rv-form--inline" data-form="line" data-at="${esc(at)}" aria-label="Comment on page ${esc(p)}, line ${esc(n)}" novalidate>` +
      (words ? `<blockquote class="rv-form-q" data-src="bill-text" data-verbatim>${esc(words)}</blockquote>` : "") +
      `<label class="rv-f"><span class="rv-f-l" data-ui>Comment on page ${esc(p)}, line ${esc(n)}</span>` +
      `<textarea class="sg-textarea rv-ta" name="body" rows="3" maxlength="4000" placeholder="What should change, and why"></textarea></label>` +
      (sec ? `<label class="rv-check"><input type="checkbox" name="whole_sec" value="${esc(sec)}"><span data-ui>About all of Section ${esc(sec)}</span></label>` : "") +
      `<div class="rv-hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></div>` +
      `<p class="rv-err" role="alert" hidden></p>` +
      `<div class="rv-acts"><button class="sg-btn sg-btn--fill" type="submit" data-ui><span>Send</span></button>` +
      `<button class="sg-btn sg-btn--quiet" type="button" data-cancel data-ui><span>Cancel</span></button>` +
      (who ? `<span class="rv-as" data-ui>As ${esc(who)}</span>` : "") + `</div></form>`;
  };
  /* the "Sent to" line under a commented line stays until the reader opens another line: a timed removal would pull
     everything below it up mid-tap, and on a phone the answer is below it */
  const clearOk = () => main.querySelectorAll(".rv-ok--inline").forEach((x) => x.remove());
  const openLine = (at) => {
    const d = st.data;
    if (openAt === at) { closeInline(); rove(at, true); return; }
    const keep = (main.querySelector(".rv-form--inline textarea") || {}).value || "";
    closeInline();
    clearOk();
    const row = main.querySelector(`.rv-ln[data-ln="${at}"]`);
    const ln = (d.lines || []).find((x) => `${x.p}-${x.n}` === at);
    if (!row || !ln) return;
    row.insertAdjacentHTML("afterend", inlineHTML(at, ln, row.getAttribute("data-sec")));
    row.setAttribute("data-on", "");
    const btn = row.querySelector(".rv-ln-n");
    if (btn) btn.setAttribute("aria-expanded", "true");
    rove(at);
    openAt = at;
    const ta = main.querySelector(".rv-form--inline textarea");
    if (ta) { ta.value = keep; try { ta.focus({ preventScroll: true }); } catch (e) { ta.focus(); } }
    const f = main.querySelector(".rv-form--inline");
    if (f && f.getBoundingClientRect().bottom > window.innerHeight) { try { f.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (e) { f.scrollIntoView(); } }
  };

  const calm = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const jump = (at, focus) => {
    const row = main.querySelector(`.rv-ln[data-ln="${at}"]`);
    if (!row) return;
    if (st.view !== "text") setView("text");
    if (st.pane !== "text") setPane("text");
    try { row.scrollIntoView({ block: "center", behavior: calm() ? "auto" : "smooth" }); } catch (e) { row.scrollIntoView(); }
    row.setAttribute("data-hit", "");
    setTimeout(() => row.removeAttribute("data-hit"), 1600);
    if (focus) { const b = row.querySelector(".rv-ln-n"); rove(at); if (b) { try { b.focus({ preventScroll: true }); } catch (e) { b.focus(); } } }
  };

  /* in-page links are buttons: a change to the address after # would drop the token */
  document.addEventListener("click", (e) => {
    const sk = e.target && e.target.closest ? e.target.closest("[data-skip]") : null;
    if (!sk) return;
    e.preventDefault();
    goAnswer();
  });

  main.addEventListener("click", (e) => {
    const t = e.target && e.target.closest ? e.target : null;
    if (!t || !st.data) return;
    if (t.closest("[data-go-answer]")) { goAnswer(); return; }
    const pn = t.closest("[data-pane-to]");
    if (pn) { setPane(pn.getAttribute("data-pane-to")); return; }
    if (t.closest("[data-edit-last]")) { editLast(); return; }
    const vw = t.closest("[data-view-to]");
    if (vw) { setView(vw.getAttribute("data-view-to")); return; }
    if (t.closest("[data-cancel]")) { const at = openAt; closeInline(); rove(at, true); return; }
    if (t.closest("[data-again]")) { showForm(); return; }
    const sj = t.closest("[data-sec-jump]");
    if (sj) { const at = st.starts.get(sj.getAttribute("data-sec-jump")); if (at) jump(at, true); return; }
    const j = t.closest("[data-jump]");
    if (j) { e.preventDefault(); jump(j.getAttribute("data-jump"), true); return; }
    const num = t.closest(".rv-ln-n[data-at]");
    if (num) { openLine(num.getAttribute("data-at")); return; }
    /* a tap on the line's words opens it too, unless the reader is selecting text to copy */
    const row = t.closest(".rv-ln[data-ln]:not(.rv-ln--blank)");
    if (row && !t.closest("form")) {
      const sel = window.getSelection ? window.getSelection() : null;
      if (sel && !sel.isCollapsed) return;
      openLine(row.getAttribute("data-ln"));
    }
  });

  /* ---------- send ---------- */
  const errText = (r) => {
    if (r.code === "offline") return "No connection. Your comment is still here; try again.";
    if (r.status === 429) return "Too many comments in a few minutes. Try again shortly.";
    if (r.status === 413) return "That comment is too long.";
    const m = r.body && r.body.detail && r.body.detail.message;
    return m || "That did not send. Try again.";
  };
  /* the service has no route to change a comment (api/reviews.py: GET the page, POST a comment), so an edit is sent as
     a new whole-bill comment; the sender's tracker reads the newest whole-bill answer as the reviewer's answer */
  const sendLabel = (f, edit) => { const b = f.querySelector(".rv-send span"); if (b) b.textContent = edit ? "Send update" : "Send feedback"; f.toggleAttribute("data-editing", !!edit); };
  const editLast = () => {
    const f = main.querySelector('form[data-form="bill"]'), L = st.last;
    if (!f || !L) return;
    showForm();
    f.elements.body.value = L.text || "";
    f.querySelectorAll('input[name="verdict"]').forEach((x) => { x.checked = x.value === L.verdict; });
    sendLabel(f, true);
    draftSave(f);
    try { f.elements.body.focus({ preventScroll: false }); } catch (e) { f.elements.body.focus(); }
  };
  const showForm = () => {
    const f = main.querySelector('form[data-form="bill"]'), done = main.querySelector("[data-answered]");
    if (!f) return;
    f.hidden = false;
    sendLabel(f, false);
    if (done) { done.hidden = true; done.innerHTML = ""; }
    const r0 = f.querySelector('input[name="verdict"]');
    if (r0) r0.focus(); else f.elements.body.focus();
  };
  main.addEventListener("submit", async (e) => {
    const f = e.target && e.target.closest ? e.target.closest('form.rv-form[data-form="bill"], form.rv-form[data-form="line"]') : null;
    if (!f) return;
    e.preventDefault();
    const isLine = f.getAttribute("data-form") === "line";
    const err = f.querySelector(".rv-err"), btn = f.querySelector('button[type="submit"]');
    if (btn.disabled) return;
    const text = f.elements.body.value.trim();
    const pick = !isLine ? f.querySelector('input[name="verdict"]:checked') : null;
    const verdict = pick ? (VERDICTS.find((x) => x[0] === pick.value) || [])[1] : "";
    const show = (msg) => { err.textContent = msg; err.hidden = !msg; f.elements.body.setAttribute("aria-invalid", msg ? "true" : "false"); };
    if (!text && !verdict) { show(isLine ? "Write a comment first." : "Pick where you land or write a comment."); f.elements.body.focus(); return; }
    show("");
    const name = isLine ? nameNow() : f.elements.name.value.trim();
    const at = isLine ? f.getAttribute("data-at") : null;
    const whole = isLine && f.elements.whole_sec && f.elements.whole_sec.checked ? f.elements.whole_sec.value : "";
    const anchor = isLine ? (whole ? `section:${whole}` : `line:${at}`) : null;
    const body = verdict ? `Stance: ${verdict}${text ? `\n\n${text}` : ""}` : text;
    btn.disabled = true;
    const label = btn.querySelector("span"), was = label.textContent;
    label.textContent = "Sending";
    const r = PREVIEW ? previewPost(body, name, anchor) : await P.post(`/reviews/public/${encodeURIComponent(token)}/comments`, { body, name: name || null, anchor, website: f.elements.website.value || null }, { anonymous: true });
    btn.disabled = false;
    label.textContent = was;
    if (r.status === 410 || r.status === 404) { line(CLOSED[r.code] || CLOSED.expired); return; }
    if (!r.ok) { show(errText(r)); return; }
    if (nameOnly(name) && !isLine) remember(nameOnly(name));
    st.sent.push(r.body);
    const to = first(st.data.sender_name) || "the sender";
    if (isLine) {
      const row = main.querySelector(`.rv-ln[data-ln="${at}"]`);
      closeInline();
      clearOk();
      const msg = PREVIEW ? PREVIEW_SENT : `Sent to ${to}.`;
      if (row) row.insertAdjacentHTML("afterend", `<p class="rv-ok rv-ok--inline" data-ui>${esc(msg)}</p>`);
      repaintSent();
      rove(at, true);
      say(PREVIEW ? PREVIEW_SENT : `Comment sent to ${to}.`);
      return;
    }
    const editing = f.hasAttribute("data-editing");
    st.last = { verdict: pick ? pick.value : "", text };
    clearTimeout(draftT);
    draftClear();
    f.elements.body.value = "";
    f.querySelectorAll('input[name="verdict"]').forEach((x) => { x.checked = false; });
    const lastP = f.querySelector(".rv-last");
    if (lastP && verdict) lastP.remove();
    const done = main.querySelector("[data-answered]");
    const full = String(st.data.sender_name || "").trim() || "the sender";
    if (done) {
      done.innerHTML = `<p class="rv-done-h" data-done-msg data-ui><span class="rv-done-i" aria-hidden="true"></span>${esc(PREVIEW ? PREVIEW_SENT : `${editing ? "Update sent" : "Sent"} to ${full}`)}</p>` +
        (verdict ? `<p class="rv-done-p"><span data-ui>Your answer:</span> <b data-src="review-comment">${esc(verdict)}</b></p>` : "") +
        (text ? `<p class="rv-done-p rv-done-b" data-done-body data-src="review-comment">${esc(text)}</p>` : "") +
        `<p class="rv-done-acts"><button class="sg-btn sg-btn--secondary" type="button" data-edit-last data-ui><span>Edit your answer</span></button>` +
        `<button class="sg-btn sg-btn--quiet" type="button" data-again data-ui><span>Add another comment</span></button></p>`;
      done.hidden = false;
      f.hidden = true;
      try { done.focus({ preventScroll: true }); } catch (x) { done.focus(); }
    }
    say(PREVIEW ? PREVIEW_SENT : `Sent to ${full}.`);
    repaintSent();
  });

  /* ---------- the sender's preview: bundled bill text, the ask from the query, nothing sent ---------- */
  const PREVIEW_SENT = "Preview only. Real links send replies straight back to the sender.";
  const ASK = "How does this affect us?";
  const fDue = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" });
  let fakeId = 0;
  /* the service quotes the line (or the section's heading) itself; the preview does the same from the bundled text */
  const previewPost = (body, name, anchor) => {
    const m = /^line:(\d+)-(\d+)$/.exec(anchor || ""), sc = /^section:(\w+)$/.exec(anchor || "");
    const ls = (st.data && st.data.lines) || [];
    const hit = m ? ls.find((x) => x.p === +m[1] && x.n === +m[2]) : sc ? ls.find((x) => x.s && String(x.s) === sc[1].toUpperCase()) : null;
    fakeId += 1;
    return { ok: true, status: 201, body: { id: `preview-${fakeId}`, anchor: m ? "line" : sc ? "section" : "bill", page: m ? +m[1] : null, line: m ? +m[2] : null,
      section: sc ? sc[1] : null, quote: hit ? String(hit.t).replace(/\s+/g, " ").trim().slice(0, 400) : null, body, reviewer_name: name || null, created_at: new Date().toISOString() } };
  };
  const script = (src) => new Promise((res) => {
    const el = document.createElement("script");
    el.src = src; el.async = true;
    el.onload = () => res(true); el.onerror = () => res(false);
    document.head.appendChild(el);
  });
  /* the bundled text: the replay session's bills sit in data/billtext.js by bare id, every other session's in
     data/billtext/<session>/<id>.js by key, listed in data/billtext/index.js */
  const CORE = "2026S1";
  const bundled = async (key) => {
    const [sess, id] = key.split(":");
    if (sess === CORE) {
      if (!(window.__BILLTEXT__ || {})[id]) await script("data/billtext.js");
      return (window.__BILLTEXT__ || {})[id] || null;
    }
    if (!window.__BILLTEXT_IDX__) await script("data/billtext/index.js");
    if (!(window.__BILLTEXT_IDX__ || {})[key]) return null;
    if (!(window.__BILLTEXT__ || {})[key]) await script(`data/billtext/${encodeURIComponent(sess)}/${encodeURIComponent(id)}.js`);
    return (window.__BILLTEXT__ || {})[key] || null;
  };
  /* a bundled line as this page reads it: { p, n, t, s } plus its marked words, a table row's cells joined */
  const SEC_NO = /^SECTION\s+([0-9]{1,4}[A-Z]?)\./i;
  const toLines = (ver) => (ver && ver.lines ? ver.lines.map((x) => {
    const r = x.k === "row" ? [[(x.c || []).map((c) => c[1]).join("    "), x.m || null]] : (x.t || []).map(([w, m]) => [w, m || null]);
    const t = r.map((w) => w[0]).join("");
    const sm = x.k === "sec" ? SEC_NO.exec(t.trim()) : null;
    return { p: x.p, n: x.n, t, s: sm ? sm[1].toUpperCase() : null, r: r.some((w) => w[1]) ? r : null };
  }) : null);
  const loadPreview = async () => {
    const q = PREVIEW, [sess, id] = q.key.split(":");
    const doc = await bundled(q.key);
    const vers = doc && doc.versions ? Object.values(doc.versions) : [];
    const ver = vers.find((x) => q.ver && (x.label === q.ver || x.version_label === q.ver)) || vers[vers.length - 1] || null;
    const front = (ver && ver.front) || {};
    const due = q.due ? (() => { try { return fDue.format(new Date(`${q.due}T12:00:00-06:00`)); } catch (e) { return ""; } })() : "";
    st.data = {
      sender_name: q.sender || "Your team",
      recipient_name: null,
      question: `${q.note ? "" : ASK}${due ? ` Please answer by ${due}.` : ""}`.trim(),
      note: q.note,
      bill: { bill_id: id.toUpperCase(), title: q.title || front.title || "", summary: q.sum, session_name: front.session || sess, session_code: sess },
      version: ver || q.pdf ? { label: (ver && ver.label) || q.ver || "Latest", pdf_url: q.pdf || null } : null,
      lines: toLines(ver),
      comments: [],
    };
    st.sent = [];
    const tag = document.querySelector("[data-rv-mode]");
    if (tag) tag.hidden = false;
    document.title = `Preview: ${st.data.bill.bill_id} | StateGov`;
    paint();
  };

  /* ---------- light and dark: the reader's pick, kept with the app's own key ---------- */
  const THEME_KEY = "sg1:theme";
  const darkNow = () => {
    const t = document.documentElement.getAttribute("data-theme");
    if (t) return t === "dark";
    return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  };
  const themeBtn = document.querySelector("[data-theme-toggle]");
  const drawTheme = () => { if (themeBtn) themeBtn.setAttribute("aria-pressed", String(darkNow())); };
  if (themeBtn) {
    drawTheme();
    themeBtn.addEventListener("click", () => {
      const next = darkNow() ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try { localStorage.setItem(THEME_KEY, JSON.stringify(next)); } catch (e) { /* storage blocked */ }
      drawTheme();
    });
  }

  /* ---------- opened: a quiet POST once the page has drawn in a real browser ----------
     Mail link scanners (Proofpoint and the like) fetch the link with GET and run no script, so a scan never marks the
     review opened. Once per token per tab; the answer and any network error are ignored. */
  const markOpened = () => {
    if (!P || !token || PREVIEW) return;
    const key = `sg1:review_opened:${hashOf(token)}`;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, "1"); } catch (e) { /* storage blocked */ }
    const go = () => { try { Promise.resolve(P.post(`/reviews/public/${encodeURIComponent(token)}/opened`, {}, { anonymous: true, timeout: 8000 })).catch(() => {}); } catch (e) { /* never in the way */ } };
    if (document.visibilityState === "hidden") document.addEventListener("visibilitychange", function once() { if (document.visibilityState !== "hidden") { document.removeEventListener("visibilitychange", once); go(); } });
    else setTimeout(go, 400);
  };

  /* ---------- load ---------- */
  const load = async () => {
    if (PREVIEW) { await loadPreview(); return; }
    if (!P || !token) { line(CLOSED.not_found); return; }
    const r = await P.get(`/reviews/public/${encodeURIComponent(token)}`, { anonymous: true });
    if (r.ok && r.body) {
      st.data = r.body;
      st.sent = (r.body.comments || []).slice();
      const ex = String(r.body.question || "").trim().indexOf(ASK) === 0 || SUM_SPLIT.test(String(r.body.note || ""));
      document.title = `${r.body.bill && r.body.bill.bill_id ? r.body.bill.bill_id + (ex ? " feedback" : " review") : "Bill review"} | StateGov`;
      paint();
      markOpened();
      return;
    }
    if (r.code === "offline") { line("No connection. Check your connection and reload this page."); return; }
    if (r.status === 410 || (r.status === 404 && CLOSED[r.code])) { line(CLOSED[r.code] || CLOSED.expired); return; }
    if (r.status === 429) { line("Too many tries in a minute. Wait a moment and reload."); return; }
    line("This review could not be opened right now. Try again in a few minutes.");
  };
  /* a new token after # is a new review; anything else (a stray in-page link) is ignored so the token stays */
  window.addEventListener("hashchange", () => {
    const h = String(location.hash || "").replace(/^#\/?/, "").trim();
    if (/^[A-Za-z0-9_-]{20,64}$/.test(h) && h !== token) location.reload();
  });
  load();
})();
