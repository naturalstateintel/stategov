/* The public report page (report.html): what a recipient opens from a report email.

   No account and no sign-in. The token in ?t= is the whole credential. It rides in the query, never after #, because a
   mail gateway that rewrites links (Proofpoint URL Defense, Microsoft Safe Links) can turn "#/reports/<id>" into a path
   the app never sees. The token is read here and sent only to the platform API's public report route.

     GET <platformApi>/reports/public/<token>   (anonymous)
       200 { title, kind, org_name, week_label, generated_at, expires_at, statement, quiet_count,
             moved: [{ bill_id, session, title, status, priority, position, note, arkleg_url,
                       moves: [{ day, text }], amendments: [{ name, status, pdf, tag: { marker, summary } }] }],
             quiet: [the same rows, for the bills with no new action] }
       404: the link is closed, expired or was never valid (the service answers all three alike)

   That is the snapshot the service stores when a report is sent (stateleg-v2, org_mail/snapshots.py). The reader is
   forgiving about names (report_name for title, team_note for note, pdf_url for pdf, [day, text] pairs for moves), so
   an older or newer snapshot still reads.

   A bill number links the Legislature's own page, since the recipient has no StateGov login. Nothing here links into
   the app, and a link that is closed, expired or mistyped is one plain message: never a sign-in page and never sample
   data. ?demo=1 with no token draws a marked sample report (the QA fixture and a sender's look at the layout). */
(function () {
  "use strict";
  const SG = window.SG || {};
  const P = SG.platform;
  const main = document.getElementById("rpp-main");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const str = (v, max = 400) => (typeof v === "string" || typeof v === "number" ? String(v).replace(/\s+/g, " ").trim().slice(0, max) : "");
  const arr = (v) => (Array.isArray(v) ? v : []);
  const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const count = (x, one, many) => `${Number(x).toLocaleString("en-US")} ${x === 1 ? one : many || one + "s"}`;

  const fLong = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric", year: "numeric" });
  const fShort = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" });
  /* a calendar day stays that day in every time zone: noon Central */
  const at = (v) => {
    const s = str(v, 40);
    if (!/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(s)) return null;
    const d = new Date(s.length === 10 ? `${s}T12:00:00-06:00` : s);
    return Number.isFinite(d.getTime()) ? d : null;
  };
  const longDay = (v) => { const d = at(v); return d ? fLong.format(d) : ""; };
  /* a day the service already wrote in words ("Dec 2") prints as it came */
  const shortDay = (v) => { const d = at(v); return d ? fShort.format(d) : str(v, 24); };

  let q;
  try { q = new URLSearchParams(location.search); } catch (e) { q = new URLSearchParams(); }
  const raw = String(q.get("t") || q.get("token") || "").trim();
  const token = /^[A-Za-z0-9._~-]{8,400}$/.test(raw) ? raw : null;
  /* a real link always wins over the sample */
  const DEMO = !raw && q.get("demo") === "1";

  const say = (text) => { const el = document.getElementById("rpp-live"); if (el) el.textContent = text; };
  const printBtn = document.querySelector("[data-rpp-print]");
  /* one plain message in place of the report: a closed link, or a report that could not be read right now */
  const notice = (title, body, o = {}) => {
    if (printBtn) printBtn.hidden = true;
    main.innerHTML = `<section class="rpp-gone" data-rpp-state="${esc(o.state || "closed")}"><h1 class="rpp-gone-t" data-ui>${esc(title)}</h1>` +
      `<p class="rpp-gone-b" data-ui>${esc(body)}</p>` +
      (o.reload ? `<p class="rpp-gone-a"><button type="button" class="sg-btn sg-btn--secondary sg-btn--s" data-rpp-reload data-ui>Reload</button></p>` : "") + `</section>`;
    const rb = main.querySelector("[data-rpp-reload]");
    if (rb) rb.addEventListener("click", () => location.reload());
    document.title = "Report | StateGov";
    say(`${title} ${body}`);
  };
  const closed = () => notice("This report link is no longer active.", "Ask the sender for a fresh copy.");

  /* ---------- the service's answer, as the page's own rows ---------- */
  /* only a web address, and never one that opens the app: the recipient has no login there */
  const web = (v) => { const s = str(v, 600); return /^https?:\/\/[^\s"'<>]+$/i.test(s) && !/#\//.test(s) ? s : ""; };
  const billPdf = (v) => {
    const s = web(v);
    if (!s) return "";
    try {
      const u = new URL(s);
      if (/^(?:www\.)?arkleg\.state\.ar\.us$/i.test(u.hostname) && /^\/Bills\/Detail$/i.test(u.pathname)) {
        const id = String(u.searchParams.get("id") || "").trim().toUpperCase();
        const biSess = String(u.searchParams.get("ddBienniumSession") || "").trim();
        const sess = biSess.includes("/") ? biSess.split("/").pop().toUpperCase() : "";
        if (/^[A-Z]{1,4}\d{1,5}$/.test(id) && /^\d{4}[A-Z][A-Z0-9]{0,3}$/.test(sess)) {
          return `https://www.arkleg.state.ar.us/Home/FTPDocument?path=${encodeURIComponent(`/Bills/${sess}/Public/${id}.pdf`)}`;
        }
      }
    } catch (e) { /* keep original url */ }
    return s;
  };
  const image = (v) => { const s = String(v == null ? "" : v).trim(); return /^https:\/\/[^\s"'<>]+$/i.test(s) || /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : ""; };
  const PRI = { top: "Top priority", high: "High priority", watch: "Watch" };
  const KIND = { weekly: "Weekly report", session: "Session report", hearing: "Hearing report" };
  const POS = { support: "Support", oppose: "Oppose", neutral: "Neutral", monitor: "Monitor", amend: "Amend", refer: "Refer" };
  const word = (map, v) => map[str(v, 24).toLowerCase().replace(/\s+priority$/, "")] || "";
  const move = (m) => {
    const pair = Array.isArray(m), x = obj(m);
    const text = str(pair ? m[1] : x.text || x.description || x.action, 400);
    return text ? { d: shortDay(pair ? m[0] : x.date || x.day || x.d), text } : null;
  };
  const amend = (a) => {
    const pair = Array.isArray(a), x = obj(a);
    const name = str(pair ? a[0] : x.name || x.number || x.label, 120);
    return name ? { name, status: str(pair ? a[1] : x.status, 80), pdf: web(pair ? a[2] : x.pdf || x.pdf_url || x.url), says: str(obj(x.tag).summary, 300) } : null;
  };
  const bill = (b) => {
    const x = obj(b), id = str(x.bill_id || x.bill_number || x.id || x.number, 24);
    if (!id) return null;
    return {
      id, session: str(x.session_label || x.session || x.session_code, 40), title: str(x.title || x.short_title, 600), status: str(x.status || x.now, 200),
      pri: word(PRI, x.priority), pos: word(POS, x.position), note: String(x.note || x.team_note || "").trim().slice(0, 2000),
      href: billPdf(x.arkleg_url) || billPdf(x.official_url) || billPdf(x.public_url) || billPdf(x.url),
      moves: arr(x.moves || x.actions).map(move).filter(Boolean).slice(0, 8),
      amends: arr(x.amendments).map(amend).filter(Boolean).slice(0, 8),
    };
  };
  const model = (b) => {
    const x = obj(b), counts = obj(x.counts), brand = obj(x.brand);
    const moved = arr(x.moved).map(bill).filter(Boolean);
    const quiet = arr(x.quiet).map(bill).filter(Boolean);
    const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 && v !== null && v !== "" ? Math.floor(Number(v)) : d);
    const week = str(x.week_label, 60) || longDay(x.week_ending || x.week_end);
    const weekly = !x.kind || x.kind === "weekly";
    return {
      org: str(x.org_name || obj(x.org).name || brand.name, 160), logo: image(x.logo_url || brand.logo),
      title: str(x.title || x.report_name || x.name, 200) || "Report", kind: KIND[str(x.kind, 20)] || (weekly ? KIND.weekly : "Report"), weekly,
      week: !week ? "" : /^week\b/i.test(week) || !weekly ? week : `Week ending ${week}`,
      sender: str(x.sender_name || obj(x.sender).name, 120), made: longDay(x.generated_at || x.sent_at || x.created_at),
      statement: String(x.statement || x.intro || "").trim().slice(0, 6000), footer: str(x.footer || brand.footer, 300),
      moved, quiet, nMoved: num(counts.moved, moved.length), nQuiet: num(x.quiet_count, num(counts.quiet, typeof x.quiet === "number" ? x.quiet : quiet.length)),
    };
  };

  /* ---------- the report on paper ---------- */
  const paras = (t) => t.split(/\n\s*\n/).filter(Boolean).map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`).join("");
  const dot = `<span class="rpp-dot" aria-hidden="true">·</span>`;
  const idLink = (b) => (b.href
    ? `<a class="rpp-id" href="${esc(b.href)}" target="_blank" rel="noopener noreferrer">${esc(b.id)}</a>`
    : `<span class="rpp-id rpp-id--plain">${esc(b.id)}</span>`);
  const badges = (b) => (b.pri ? `<span class="rpp-badge rpp-badge--pri" data-pri="${esc(b.pri.split(" ")[0].toLowerCase())}">${esc(b.pri)}</span>` : "") +
    (b.pos ? `<span class="rpp-badge rpp-badge--pos" data-pos="${esc(b.pos.toLowerCase())}">${esc(b.pos)}</span>` : "");
  const movedRow = (b) => `<li class="rpp-bill"><p class="rpp-bh">${idLink(b)}${b.session ? `<span class="rpp-sess">${esc(b.session)}</span>` : ""}${badges(b)}</p>` +
    (b.title ? `<p class="rpp-name">${esc(b.title)}</p>` : "") +
    (b.status ? `<p class="rpp-now"><span class="rpp-k" data-ui>Now</span><span>${esc(b.status)}</span></p>` : "") +
    (b.moves.length ? `<ul class="rpp-moves" aria-label="Actions on ${esc(b.id)}">${b.moves.map((m) => `<li><span class="rpp-md">${esc(m.d)}</span><span>${esc(m.text)}</span></li>`).join("")}</ul>` : "") +
    (b.amends.length ? `<ul class="rpp-ams" aria-label="Amendments to ${esc(b.id)}">${b.amends.map((a) => `<li><span class="rpp-k" data-ui>Amendment</span><span>${esc(a.name)}${a.status ? `, ${esc(a.status)}` : ""}` +
      (a.pdf ? `${dot}<a class="rpp-pdf" href="${esc(a.pdf)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(a.name)}, PDF">PDF</a>` : "") +
      (a.says ? `<span class="rpp-am-says">${esc(a.says)}</span>` : "") + `</span></li>`).join("")}</ul>` : "") +
    (b.note ? `<div class="rpp-note"><span class="rpp-k" data-ui>Team note</span>${paras(b.note)}</div>` : "") + `</li>`;
  const quietRow = (b) => `<tr><th scope="row" class="rpp-q-id">${idLink(b)}</th><td class="rpp-q-t"><span class="rpp-q-name">${esc(b.title)}</span>` +
    (b.pri || b.pos ? `<span class="rpp-q-b">${badges(b)}</span>` : "") + `</td><td class="rpp-q-s">${esc(b.status)}</td></tr>`;
  const paint = (m, o = {}) => {
    const sub = [m.week, m.sender ? `Sent by ${m.sender}` : ""].filter(Boolean);
    const mast = m.logo ? `<img class="rpp-logo" src="${esc(m.logo)}" alt="${esc(m.org || "Logo")}">` : m.org ? `<p class="rpp-word">${esc(m.org)}</p>` : "";
    const movedWord = m.weekly ? "Moved this week" : "Moved";
    /* a report that is not about a week and has no bill with new action is one plain list of its bills */
    const flat = !m.weekly && !m.moved.length && m.quiet.length > 0;
    const tally = flat ? `<dl class="rpp-tally"><div class="rpp-tl"><dt>${m.nQuiet.toLocaleString("en-US")}</dt><dd data-ui>${m.nQuiet === 1 ? "Bill" : "Bills"}</dd></div></dl>`
      : `<dl class="rpp-tally"><div class="rpp-tl"><dt>${m.nMoved.toLocaleString("en-US")}</dt><dd data-ui>${movedWord}</dd></div>` +
      `<div class="rpp-tl"><dt>${m.nQuiet.toLocaleString("en-US")}</dt><dd data-ui>No new action</dd></div></dl>`;
    const movedSec = flat ? "" : `<section class="rpp-grp" data-rpp-sec="moved" aria-labelledby="rpp-h-moved"><h2 class="rpp-gh" id="rpp-h-moved"><span data-ui>${movedWord}</span><span class="rpp-gn">${m.moved.length}</span></h2>` +
      (m.moved.length ? `<ol class="rpp-bills">${m.moved.map(movedRow).join("")}</ol>` : `<p class="rpp-none" data-ui>${m.weekly ? "No bill on this report had new action this week." : "No bill on this report has new action."}</p>`) + `</section>`;
    const quietSec = !m.quiet.length ? "" : `<section class="rpp-grp" data-rpp-sec="quiet" aria-labelledby="rpp-h-quiet"><h2 class="rpp-gh" id="rpp-h-quiet"><span data-ui>${flat ? "Bills" : "Other bills tracked"}</span><span class="rpp-gn">${m.quiet.length}</span></h2>` +
      `<table class="rpp-t"><thead><tr><th scope="col" data-ui>Bill</th><th scope="col" data-ui>Title</th><th scope="col" data-ui>Status</th></tr></thead><tbody>${m.quiet.map(quietRow).join("")}</tbody></table></section>`;
    const anyLink = m.moved.concat(m.quiet).some((b) => b.href);
    main.innerHTML = `<article class="rpp-doc" aria-label="The report" data-rpp-state="${o.demo ? "sample" : "report"}">` +
      (mast ? `<header class="rpp-mast">${mast}</header>` : "") +
      `<p class="rpp-kick" data-ui>${esc(m.kind)}</p><h1 class="rpp-title">${esc(m.title)}</h1>` +
      (sub.length ? `<p class="rpp-sub">${sub.map((x) => `<span>${esc(x)}</span>`).join(dot)}</p>` : "") +
      (m.statement ? `<div class="rpp-stmt">${paras(m.statement)}</div>` : "") + tally + movedSec + quietSec +
      `<footer class="rpp-foot">` + (anyLink ? `<p data-ui>Source: Arkansas General Assembly, arkleg.state.ar.us. ${count(m.moved.length + m.quiet.length, "bill")}${m.made ? `, as of ${esc(m.made)}` : ""}.</p>` : "") +
      (m.footer ? `<p class="rpp-fline">${esc(m.footer)}</p>` : "") +
      `<p class="rpp-made"><a href="https://stategov.io" target="_blank" rel="noopener noreferrer" data-ui>Tracked with StateGov</a></p></footer></article>`;
    if (printBtn) printBtn.hidden = false;
    const mode = document.querySelector("[data-rpp-mode]");
    if (mode) mode.hidden = !o.demo;
    document.title = `${m.title}${m.org ? `, ${m.org}` : ""} | StateGov`;
    say(`${m.title}. ${count(m.nMoved + m.nQuiet, "bill")}.`);
  };

  /* ---------- the bar: print and the theme ---------- */
  if (printBtn) printBtn.addEventListener("click", () => window.print());
  const THEME_KEY = "sg1:theme";
  const darkNow = () => {
    const t = document.documentElement.getAttribute("data-theme");
    return t ? t === "dark" : !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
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

  /* ---------- the sample: a made-up office and made-up bills, marked Sample report in the bar ---------- */
  const SAMPLE = {
    kind: "weekly", org_name: "Larkspur University System", title: "Government relations watch list", week_ending: "2027-01-22", sender_name: "Nadia Okafor", generated_at: "2027-01-22T17:00:00-06:00",
    statement: "Two of our priority bills advanced this week. The fee notice bill cleared committee with an amendment we asked for, and the records bill is set for the Senate floor on Monday.",
    footer: "Office of Government Relations",
    moved: [
      { bill_id: "SB11", title: "To require notice of a mandatory fee increase at public institutions of higher education", status: "Recommended for passage as amended", priority: "top", position: "support",
        note: "The amendment moves the notice window from 60 to 90 days, which is what the campuses asked for.", arkleg_url: "https://www.arkleg.state.ar.us/Home/FTPDocument?path=%2FBills%2F2027R%2FPublic%2FSB11.pdf",
        moves: [["2027-01-21", "Recommended for passage as amended by the committee"], ["2027-01-19", "Amendment 1 read and adopted"]],
        amendments: [{ name: "Senate Amendment 1", status: "Adopted", pdf_url: "https://www.arkleg.state.ar.us/Home/FTPDocument?path=%2FAMEND%2F2027R%2FPublic%2FSB11-S1.pdf" }] },
      { bill_id: "HB1042", title: "To amend the law on public records held by institutions of higher education", status: "On the Senate calendar", priority: "high", position: "monitor",
        arkleg_url: "https://www.arkleg.state.ar.us/Home/FTPDocument?path=%2FBills%2F2027R%2FPublic%2FHB1042.pdf", moves: [["2027-01-20", "Read the third time and passed in the House"]] },
    ],
    quiet: [
      { bill_id: "HB1007", title: "To create a workforce scholarship for adult learners", status: "In House Education", priority: "watch", arkleg_url: "https://www.arkleg.state.ar.us/Home/FTPDocument?path=%2FBills%2F2027R%2FPublic%2FHB1007.pdf" },
      { bill_id: "SB23", title: "To change the membership of a board of trustees", status: "In Senate State Agencies", position: "oppose", arkleg_url: "https://www.arkleg.state.ar.us/Home/FTPDocument?path=%2FBills%2F2027R%2FPublic%2FSB23.pdf" },
      { bill_id: "HB1060", title: "To set a standard for transfer credit between public institutions", status: "Filed", arkleg_url: "https://www.arkleg.state.ar.us/Home/FTPDocument?path=%2FBills%2F2027R%2FPublic%2FHB1060.pdf" },
    ],
  };

  /* ---------- load ---------- */
  const load = async () => {
    if (DEMO) { paint(model(SAMPLE), { demo: true }); return; }
    if (!token || !P) { closed(); return; }
    const r = await P.get(`/reports/public/${encodeURIComponent(token)}`, { anonymous: true, timeout: 20000 });
    if (r.ok && r.body && typeof r.body === "object") { paint(model(r.body)); return; }
    /* closed, expired, revoked or never valid: the same plain message, so the page never says which */
    if ([400, 401, 403, 404, 410, 422].includes(r.status)) { closed(); return; }
    if (r.ok) { closed(); return; } /* an answer with no report in it */
    if (r.status === 429) { notice("Too many tries in a minute.", "Wait a moment and reload.", { state: "wait", reload: true }); return; }
    notice("This report did not load.", "Check your connection and reload.", { state: "offline", reload: true });
  };
  load();
})();
