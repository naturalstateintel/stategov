/* Reports (components/reports.js holds the lane, SG.lane.reports):
     #/reports            the reader's saved reports (open, duplicate, delete) and a way to start one of each kind
     #/reports/<id>       one report, full screen: the report itself, a bar to pick its kind, what it covers and the
                          session, and a Shape panel that can be hidden (grouping, columns, summary line, statement).
                          It prints as the report (save as PDF), copies as an email body for a mailer, downloads as
                          .html, or exports a Word document. Every change saves it.
     #/reports/new        a new report: ?scope=<list or every>&kind=brief|final|weekly|snapshot|list&session=<code>. It is saved,
                          and its address becomes #/reports/<id>, the first time the reader changes or uses it.
     #/session-report     the old address: opens #/reports/new with the same list and kind
     #/report-branding    the organization's branding for every report: name, logo, one accent color, a header line,
                          a footer line and the default executive statement. ?from=<id> returns to that report.
   On screen a bill links its page in the app; the printed and mailed report links the Legislature's public page, since
   a recipient has no StateGov login. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const esc = (s) => SG.esc(s);
  const ids = (...xs) => ui.ids(...xs);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const R = () => SG.lane && SG.lane.reports;
  const C = () => SG.lane && SG.lane.college;
  // The page, print view and exports all consume these same bill rows.
  const reportModel = (settings) => {
    const model = R().model(settings);
    for (const row of new Set(model.groups.flatMap(g => g.rows).concat(model.brief?.rows || []))) {
      const caption = SG.db.plainCaption(C().bill(row.key));
      if (caption) {
        row.plain_caption = caption;
        row.title = caption;
      }
    }
    return byListOnce(model);
  };
  /* W106J: grouped by watch list, the sections read A to Z (case aside), and Show each bill once (v.once) keeps a bill
     on two or more lists in its first section only; its row still says "Also on" the others, so nothing hides */
  const byList = (m) => m && m.v && m.v.group === "scope" && !R().GROUPS(m.v.kind).some((g) => g.value === "sections");
  const byListOnce = (m) => {
    if (!byList(m) || !Array.isArray(m.groups)) return m;
    m.groups = m.groups.slice().sort((a, b) => R().alpha(a.name, b.name));
    if (m.v.once !== true) return m;
    const seen = new Set();
    m.groups = m.groups.map((g) => {
      const rows = g.rows.filter((r) => (seen.has(r.key) ? false : (seen.add(r.key), true)));
      return rows.length === g.rows.length ? g : { ...g, rows, n: rows.filter((r) => !r.left).length };
    }).filter((g) => g.rows.length || g.none);
    m.once = true;
    return m;
  };
  // The email template identifies bills by their public record links. Keep that source
  // on caption paragraphs in the iframe, copied email and downloadable HTML.
  const reportMail = model => {
    const mail = R().mail(model);
    const sources = new Map(model.groups.flatMap(g => g.rows).filter(r => r.plain_caption).map(r => [r.pub, r]));
    if (!sources.size) return mail;
    const fragment = document.createElement("template");
    fragment.innerHTML = mail.body;
    for (const link of fragment.content.querySelectorAll("p > a[href]")) {
      const row = sources.get(link.getAttribute("href"));
      const paragraph = link.parentElement.nextElementSibling;
      if (row && paragraph?.textContent === row.plain_caption) paragraph.dataset.src = ids(row.src).join(" ");
    }
    const body = fragment.innerHTML;
    return { body, doc: mail.doc.replace(mail.body, () => body) };
  };
  const Team = () => SG.lane && SG.lane.reportShare; /* components/report-share.js: the organization's copy */
  const flag = () => ui.flag("demo");
  const n = (x, one, many) => `${Number(x).toLocaleString("en-US")} ${x === 1 ? one : many || one + "s"}`;
  const opt = (o, val) => `<option value="${esc(o.value)}"${String(o.value) === String(val) ? " selected" : ""}>${esc(o.label)}</option>`;
  const sel = (name, opts, val, attr, cls = "") => `<label class="rp-fl${cls}"><span class="rp-lab" data-ui>${esc(name)}</span><span class="bl-sel rp-sel"><select ${attr} aria-label="${esc(name)}" data-ui>` +
    opts.map((o) => (o.group ? `<optgroup label="${esc(o.group)}">${o.opts.map((x) => opt(x, val)).join("")}</optgroup>` : opt(o, val))).join("") + `</select>${ui.icon("chev", "bl-sel-i")}</span></label>`;
  const paras = (t) => String(t || "").trim().split(/\n\s*\n/).filter(Boolean).map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`).join("");
  const missing = (root, title) => {
    root.innerHTML = `<div class="bl">${ui.empty({ icon: "doc", title, body: "The watch lists did not load." })}</div>`;
    return { title, tab: "reports" };
  };
  /* in an organization (core/workspace.js), reports and branding are its own, shared with its members */
  const WS = () => { try { return SG.workspace && SG.workspace.isOrg() ? SG.workspace : null; } catch (e) { return null; } };
  const brandLocked = () => !!(WS() && !WS().canAdmin());
  const when = (iso) => { const d = String(iso || "").slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? R().date(d) : ""; };
  /* the view, kept on this device only: full screen and the Shape panel */
  const viewPref = () => ({ full: true, panel: true, ...(SG.store.get("report_view", {}) || {}) });
  const setView = (p) => SG.store.set("report_view", { ...viewPref(), ...p });
  const wide = () => window.matchMedia && window.matchMedia("(min-width: 1024px)").matches;
  /* a phone: the report's controls fold into the Customize sheet so the paper starts on the first screen */
  const narrow = () => !!(window.matchMedia && window.matchMedia("(max-width: 700px)").matches);
  /* typing in the statement, a note or an Impact line saves once the reader pauses this long (or leaves the field) */
  const HOLD_MS = 2500;
  const save = (blob, name) => {
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  /* the accent as a custom property on the report; text in it only when it reads on white */
  const accVars = (b) => {
    const r = R(), a = b.accent;
    return `--rp-acc:${a};--rp-acc-text:${r.readable(a) ? a : "var(--rp-ink)"}`;
  };

  /* the organization's mark: its logo, else its name set as a wordmark. o.edit: on screen, a way into the branding */
  const mast = (b, o = {}) => {
    const logo = b.logo ? `<img class="rp-logo" src="${esc(b.logo)}" alt="${esc(b.name || "Logo")}"${tag(b.src)}>` : "";
    const word = !b.logo && b.name ? `<p class="rp-word"${tag(b.src)}>${esc(b.name)}</p>` : "";
    const none = !logo && !word && (o.hint || o.edit) ? `<p class="rp-word rp-word--none" data-ui>Your organization</p>` : "";
    const body = `${logo}${word}${none}${b.header ? `<p class="rp-hline"${tag(b.src)}>${esc(b.header)}</p>` : ""}`;
    if (!o.edit) return `<header class="rp-mast">${body}</header>`;
    return `<header class="rp-mast"><a class="rp-mast-a" href="${esc(o.edit)}"><div class="rp-mast-id">${body}</div>` +
      `<span class="rp-mast-e rp-noprint" data-ui><span>Edit branding</span>${b.demo ? flag() : ""}</span></a></header>`;
  };

  /* ================= the report on paper ================= */
  let editing = null; /* the bill whose note is open */
  let editingImpact = null; /* the bill whose Impact line is open (weekly reports) */
  let view = "page"; /* page | email */

  /* a standing's trailing date never splits ("May 5" or "May 5, 2025" stays on one line under "In second committee,") */
  const nbDate = (t) => String(t).replace(/([A-Z][a-z]{2}) (\d{1,2})(?:, (\d{4}))?$/, (m, a, d, y) => `${a}\u00a0${d}${y ? `,\u00a0${y}` : ""}`);
  /* W105D (#104): on screen, a writer's Position and Priority cells are buttons that open the picker at the row. Print,
     the email, the downloads and a reader who cannot write get the plain cell */
  const ppCell = (c, v, r) => {
    const none = !v || v.none || !v.text;
    const label = c.id === "position" ? (none ? "No position" : v.text) : none ? "None" : v.text;
    const tone = c.id === "priority" && !none ? ` rp-pp-b--${esc(v.v)}` : "";
    return `<td class="rp-c rp-c--${c.id}" data-l="${esc(c.label)}"><div class="rp-cv"><button type="button" class="rp-pp-b${none ? " rp-pp-b--none" : ""}${tone}" data-rp="pp" data-key="${esc(r.key)}" data-col="${c.id}" ` +
      `aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(`${c.id === "position" ? "Position" : "Priority"} on ${r.id}: ${label}. Change`)}"${none ? " data-ui" : tag(v.src)}>` +
      `<span class="rp-v">${esc(label)}</span>${ui.icon("chev", "rp-pp-i")}</button></div></td>`;
  };
  const cell = (c, v, r, o) => {
    if (o && o.edit && r && (c.id === "position" || c.id === "priority") && R().canSet()) return ppCell(c, v, r);
    if (!v || !v.text) return `<td class="rp-c rp-c--${c.id}" data-l="${esc(c.label)}"><span class="rp-blank" data-ui><span class="rp-vh">None</span>&nbsp;</span></td>`;
    const tone = c.id === "status" && (v.tone === "law" || v.tone === "act") ? " rp-law" : c.id === "status" && (v.tone === "died" || v.tone === "stop") ? " rp-died" : "";
    let inner = c.id === "act" && v.href && !v.unknown ? `<a class="rp-v rp-actl" href="${esc(v.href)}" target="_blank" rel="noopener" aria-label="${esc(v.full)}, the act's text"${tag(v.src)}>${esc(v.text)}</a>`
      : `<span class="rp-v${v.unknown ? " rp-unk" : ""}${tone}"${tag(v.src)}${c.id === "threshold" && v.how ? ` title="${esc(v.how)}"` : ""}>${esc(c.id === "ec" && v.yes ? "Yes" : c.id === "status" ? nbDate(v.text) : c.id === "threshold" ? v.pass : v.text)}</span>`;
    if (c.id === "threshold" && v.ec) inner += `<span class="rp-how rp-ec"${tag(v.src)}>${esc(v.ec)}</span>`;
    if (c.id === "ec" && v.yes) inner += `<span class="rp-how"${tag(v.src)}>${esc(v.sec)}</span>`;
    if (c.id === "effective" && v.how) inner += `<span class="rp-how"${tag(v.src)}>${esc(v.how)}</span>`;
    return `<td class="rp-c rp-c--${c.id}" data-l="${esc(c.label)}"><div class="rp-cv">${inner}</div></td>`;
  };
  /* a brief's proof under a bill: next week's calendar, the review answers, the clips (on paper the words, no links) */
  const briefProof = (r) => {
    const li = (k, body, src) => `<li class="rp-pf"><span class="rp-pf-k" data-ui>${esc(k)}</span><span class="rp-pf-v"${tag(src)}>${body}</span></li>`;
    const items = [
      ...r.next.map((x) => li("Next", allow(x.route) ? `<a href="${esc(x.route)}" class="rp-pf-a">${esc(x.text)}</a>` : esc(x.text), x.src)),
      r.review && can("feedback") ? li("Review", esc(r.review.text), r.review.src) : "",
      r.clips.length && can("clips") ? `<li class="rp-pf"><span class="rp-pf-k" data-ui>Clips</span><span class="rp-pf-v">${r.clips.map((x) => `<a class="rp-clip" href="${esc(x.href)}"${tag(x.src)}><span class="rp-clip-n">Clip \u00b7 ${esc(x.len)}</span><span class="rp-clip-w">${esc(x.where)}, ${esc(C().short(x.d))}</span></a>`).join("")}</span></li>` : "",
    ].filter(Boolean);
    return items.length ? `<ul class="rp-proof">${items.join("")}</ul>` : "";
  };
  const billCell = (r, m, o) => {
    const bf = !!r.brief, word = bf ? "takeaway" : "note";
    const note = r.note ? `<p class="rp-note${bf ? " rp-take" : ""}" data-src="setting:report">${bf ? `<span class="rp-take-k">Takeaway</span> ` : ""}${esc(r.note)}</p>` : "";
    const ed = !o.edit ? "" : editing === r.k
      ? `<div class="rp-noted rp-noprint"><label class="rp-vh" for="rp-n-${esc(r.id)}" data-ui>${bf ? "Takeaway for" : "Note on"} ${esc(r.id)}</label><textarea id="rp-n-${esc(r.id)}" class="sg-textarea rp-nta" rows="${bf ? 2 : 3}" maxlength="${R().NOTE_MAX}" data-rp-note="${esc(r.k)}" placeholder="${bf ? "One line: what this means for your readers" : "What this bill means for your readers"}" data-ui>${esc(r.note)}</textarea>` +
        ui.button("Done", { kind: "secondary", size: "s", attrs: `data-rp="note-done" data-key="${esc(r.k)}"` }) + `</div>`
      : ui.button(r.note ? `Edit ${word}` : bf ? "Add a takeaway" : "Add a note", { kind: "quiet", size: "s", cls: "rp-noprint rp-addn", attrs: `data-rp="note" data-key="${esc(r.k)}" aria-label="${esc(r.note ? `Edit the ${word} on ` : `Add a ${word} to `)}${esc(r.id)}"` });
    /* a weekly report's Impact line: what the bill means for the reader's institutions */
    const weekly = m.kind === "weekly";
    const impact = weekly && r.impact ? `<p class="rp-impact" data-src="setting:report"><span class="rp-impact-k">Impact</span> ${esc(r.impact)}</p>` : "";
    const impEd = !weekly || !o.edit ? "" : editingImpact === r.k
      ? `<div class="rp-noted rp-noprint"><label class="rp-vh" for="rp-i-${esc(r.id)}" data-ui>Impact of ${esc(r.id)}</label><textarea id="rp-i-${esc(r.id)}" class="sg-textarea rp-nta" rows="3" maxlength="${R().NOTE_MAX}" data-rp-impact="${esc(r.k)}" placeholder="How this bill affects your institutions" data-ui>${esc(r.impact)}</textarea>` +
        ui.button("Done", { kind: "secondary", size: "s", attrs: `data-rp="impact-done" data-key="${esc(r.k)}"` }) + `</div>`
      : ui.button(r.impact ? "Edit impact" : "Add impact", { kind: "quiet", size: "s", cls: "rp-noprint rp-addn", attrs: `data-rp="impact" data-key="${esc(r.k)}" aria-label="${esc(r.impact ? "Edit the impact of " : "Add the impact of ")}${esc(r.id)}"` });
    /* a new filing: the lists it is already on (a quiet line), why it may matter, and a way onto a list */
    const fresh = Array.isArray(r.lists);
    const onLists = fresh && !m.scope && r.lists.length ? `<p class="rp-on"${tag(r.lists.map((l) => l.src))}>Already on ${esc(r.lists.map((l) => l.name).join(", "))}</p>` : "";
    const rel = fresh && r.rel && r.rel.length && !r.lists.length ? `<p class="rp-rel rp-noprint"${tag(r.rel.map((x) => x.list.src))}>Title matches ${esc(r.rel[0].words.join(" and "))} in the goals of ${esc(r.rel.map((x) => x.list.name).slice(0, 2).join(" and "))}</p>` : "";
    const addable = fresh && !m.scope && !m.some && o.edit ? (C().lists() || []).filter((l) => !r.lists.some((x) => x.id === l.id)) : [];
    const add = addable.length ? `<label class="rp-addl rp-noprint"><span class="rp-vh" data-ui>Add ${esc(r.id)} to a list</span><span class="bl-sel rp-sel rp-sel--s"><select data-rp-add="${esc(r.key)}" data-ui><option value="">Add to a list</option>` +
      addable.map((l) => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join("") + `</select>${ui.icon("chev", "bl-sel-i")}</span></label>` : "";
    /* W106F: grouped by watch list, a bill in more than one section names the other lists, so the counts add up */
    const others = o.g && m.onLists && m.onLists.has(r.key) ? m.onLists.get(r.key).filter((x) => x !== o.g.name) : [];
    const also = others.length ? `<p class="rp-also" data-rp-also data-ui>Also on ${esc(others.join(", "))}</p>` : "";
    const moves = r.moves.length ? `<ul class="rp-moves">${r.moves.map((x) => `<li${tag(x.src)}><span class="rp-md">${esc(C().short(x.d))}</span><span>${esc(x.text)}</span></li>`).join("")}</ul>` : "";
    const inc = o.edit ? `<label class="rp-inc-hit rp-noprint"><input class="rp-inc" type="checkbox" data-rp-inc="${esc(r.key)}"${r.left ? "" : " checked"} aria-label="Include ${esc(r.id)} in the report"></label>` : "";
    /* the title and its summary are the bill's own words, verbatim from the record (data-verbatim): an official title that
       doubles a word ("to to", "the the") prints as filed, and phrasecheck's doubled-word rule passes it */
    return `<td class="rp-c rp-c--bill">` +
      `<p class="rp-bh">${inc}<a class="rp-id" href="${esc(r.app)}" data-pub="${esc(r.pub)}"${tag(r.src)}>${esc(r.id)}</a>` +
      (r.pdf ? `<a class="rp-pdf" href="${esc(r.pdf)}" target="_blank" rel="noopener"${tag(r.src)}>${esc(r.pdfLabel)}</a>` : "") + `</p>` +
      `<p class="rp-name"${r.plain_caption ? "" : " data-verbatim"}${tag(r.src)}>${esc(r.title)}</p>` +
      (r.recommendations || []).map(x => `<p class="rp-sum" data-verbatim${tag(SG.lane.desk.SRC)}><strong>Reviewer</strong> ${esc(x)}</p>`).join("") +
      (r.summary ? `<p class="rp-sum" data-verbatim${tag(r.summary.src)}>${esc(r.summary.text)}</p>` : "") +
      (r.left ? `<p class="rp-lefty rp-noprint" data-ui>Left out of the report</p>` : "") +
      (R().moving(m.kind) ? moves : "") + (bf && !r.left ? briefProof(r) : "") + (r.left ? "" : also + onLists + rel + impact + note + `<div class="rp-rowx rp-noprint">${impEd}${fresh && !r.note ? "" : ed}${add}</div>`) + `</td>`;
  };
  /* the brief's unchanged bills: one line, which opens on screen to the bills it counts */
  const stillHtml = (m, o) => {
    const x = m.brief;
    if (!x || !x.n) return "";
    const list = x.rows.filter((r) => !r.left).map((r) => `<li><a class="rp-unch-a" href="${esc(r.app)}" data-pub="${esc(r.pub)}"${tag(r.src)}>${esc(r.id)}</a></li>`).join("");
    if (!o.edit) return `<p class="rp-unch-p"${tag(x.src)}>${esc(x.text)}.</p>`;
    return `<details class="rp-unch" data-sec="still"><summary class="rp-unch-s"><span${tag(x.src)}>${esc(x.text)}</span>${ui.icon("chev", "rp-unch-i rp-noprint")}</summary>` +
      `<ul class="rp-unch-l rp-noprint">${list}</ul></details>`;
  };
  const draftsHtml = () => {
    return "";
    const rows = x.rows.map((d) => {
      const name = d.bill || d.title;
      const head = `<p class="rp-dr-t"><a class="rp-dr-a" href="${esc(d.route)}"${tag(d.src)}>${esc(name)}${d.demo ? flag() : ""}</a>` +
        `<span class="rp-dot" aria-hidden="true">·</span><span class="rp-dr-rev"${tag(d.revSrc)}>Rev ${esc(d.rev)}</span></p>`;
      const title = d.bill ? `<p class="rp-dr-n"${tag(d.src)}>${esc(d.title)}</p>` : "";
      const rel = d.release;
      const status = [
        d.catches ? `<span class="rp-dr-c"${tag(d.revSrc)}>${esc(d.catches)}</span>` : "",
        d.stances ? `<span class="rp-dr-st${d.stances.lead ? " rp-dr-st--" + d.stances.lead : ""}" data-stance-cue${tag(d.stances.src)}>${esc(d.stances.text)}</span>` : "",
        rel ? `<span class="rp-dr-rel"><span${tag(rel.src)}>${esc(rel.text)}</span> <span class="rp-dr-who"${tag(rel.whoSrc)}>${esc(rel.who)}${rel.whoDemo ? flag() : ""}</span></span>` : "",
      ].filter(Boolean).join(`<span class="rp-dot" aria-hidden="true">·</span>`);
      return `<li class="rp-dr" data-mark-scope>${head}${title}<p class="rp-dr-s">${status}</p>` +
        (rel && rel.ahead ? `<p class="rp-dr-new"${tag(rel.src)}>${esc(rel.ahead)}</p>` : "") + `</li>`;
    }).join("");
    return `<section class="rp-grp rp-drs" data-sec="drafts"><h3 class="rp-gh" data-ui><span>Draft room</span><span class="rp-gn">${x.n}</span></h3><ul class="rp-dr-l">${rows}</ul></section>`;
  };
  /* the lists a report covers, as sources */
  const scopeTag = (m) => (m.scope ? tag(m.scope.src) : m.some ? tag(...m.some.map((s) => s.src)) : " data-ui");
  const stmtHtml = (m) => (m.statement.text.trim() ? `<div class="rp-stmt"${tag(m.statement.src)}>${paras(m.statement.text)}</div>` : "");
  const doc = (m, o = {}) => {
    const b = m.brand;
    const th = (c) => `<th scope="col" class="rp-c--${c.id}" data-ui>${esc(c.id === "status" && R().moving(m.kind) ? "Where it stands" : c.label)}</th>`;
    const headRow = (g) => `<tr>${g.pre.map(th).join("")}<th scope="col" class="rp-c--bill" data-ui>${m.kind === "final" && g.pre.length ? "Bill and title" : "Bill"}</th>${g.cols.map(th).join("")}</tr>`;
    /* on screen a bill the reader left out stays, greyed, so it can go back in; on paper and in mail it is gone */
    const groups = m.groups.filter((g) => o.edit || g.n || g.none).map((g) => `<section class="rp-grp${g.name ? "" : " rp-grp--one"}${g.n || g.none ? "" : " rp-noprint"}"${g.id ? ` data-sec="${esc(g.id)}"` : ""}>` +
      (g.name ? `<h3 class="rp-gh"${g.src ? tag(g.src) : " data-ui"}><span>${esc(g.name)}</span><span class="rp-gn">${g.n}</span>${g.n < g.rows.length && o.edit ? `<span class="rp-gl rp-noprint">${g.rows.length - g.n} left out</span>` : ""}</h3>` : "") +
      (g.intro ? `<p class="rp-gi" data-ui>${esc(g.intro)}</p>` : "") +
      (g.none ? `<p class="rp-gi rp-gnone" data-ui>${esc(g.none)}</p>` : "") +
      (!g.rows.length ? "" : `<table class="rp-t rp-t--${m.kind} rp-t--n${g.cols.length + g.pre.length}"><thead>${headRow(g)}</thead><tbody>${g.rows.filter((r) => o.edit || !r.left).map((r) => `<tr${r.left ? ' class="rp-left rp-noprint"' : ""}>${g.pre.map((c) => cell(c, r.cells[c.id], r, o)).join("")}${billCell(r, m, { ...o, g })}${g.cols.map((c) => cell(c, r.cells[c.id], r, o)).join("")}</tr>`).join("")}</tbody></table>`) + `</section>`).join("");
    const facts = m.facts.length ? `<section class="rp-facts" data-sec="facts"><h3 class="rp-gh" data-ui><span>Session facts</span></h3><dl>` +
      m.facts.map((f) => `<div class="rp-fact"><dt data-ui>${esc(f.label)}</dt><dd${tag(f.src)}>${esc(f.text)}</dd></div>`).join("") + `</dl></section>` : "";
    const tally = m.inn.length && m.tally.length ? `<dl class="rp-tally">${m.tally.map((t) => `<div class="rp-tl${t.tone ? " rp-tl--" + t.tone : ""}"><dt data-ui>${t.n}</dt><dd data-ui>${esc(t.label)}</dd></div>`).join("")}</dl>` : "";
    return `<article class="rp-doc" style="${accVars(b)}" aria-label="The report">` + mast(b, { edit: o.brandHref }) +
      `<p class="rp-kick" data-ui>${esc(m.kicker)}</p><h2 class="rp-title" data-ui>${esc(m.title)}</h2>` +
      `<p class="rp-sub">${m.sub.map((x, i) => `<span${i === 0 && (m.scope || m.some) && m.kind !== "list" ? scopeTag(m) : " data-ui"}>${esc(x)}</span>`).join(`<span class="rp-dot" aria-hidden="true">·</span>`)}</p>` +
      stmtHtml(m) + tally + facts +
      (m.notice ? `<p class="rp-notice" data-ui>${esc(m.notice)}</p>` : "") + groups + stillHtml(m, o) + draftsHtml(m) +
      (m.empty ? `<p class="rp-none" data-ui>${esc(m.empty)}${m.priOut ? " Pick another priority." : m.kind === "snapshot" ? " Pick an earlier day." : m.kind === "final" ? " Pick another session." : ""}</p>` : "") +
      (!m.empty && !m.inn.length && !m.fresh.some((r) => !r.left) ? `<p class="rp-none" data-ui>Every bill is left out. Tick a bill to put it back.</p>` : "") +
      `<footer class="rp-foot">` + m.notes.map((x) => `<p data-ui>${esc(x)}</p>`).join("") +
      `<p data-src="derived:college-stages${m.groups.some((g) => g.n && (g.id === "ec" || g.id === "general")) ? " derived:bill-facts" : ""}">Sources: ${m.srcs.map(([a, x]) => `${esc(a)}: ${esc(x)}.`).join(" ")} Bill numbers link to each bill's official PDF on arkleg.state.ar.us.</p>` +
      (b.footer ? `<p class="rp-fline"${tag(b.src)}>${esc(b.footer)}</p>` : "") + `</footer></article>`;
  };

  /* ================= #/reports/<id>: one report, full screen ================= */
  /* W105D (#103): the watch lists a report covers, as checkboxes. All watch lists leads (the default); any subset of
     the lists; Every bill StateGov tracks last. The last list ticked cannot be unticked, so a report always covers one */
  const scopeChecks = (m) => {
    const r = R(), v = m.v, lists = m.scopes, every = v.scope === "every";
    const p = r.pick(v), on = new Set(every ? [] : p || lists.map((s) => s.id));
    const allOn = !every && lists.length > 0 && lists.every((s) => on.has(s.id)), mixed = !every && !allOn && on.size > 0;
    const only = on.size === 1 ? [...on][0] : null;
    const ck = (attrs, checked, body, o = {}) => `<label class="rp-ck${o.cls ? " " + o.cls : ""}"${o.title ? ` title="${esc(o.title)}"` : ""}><input type="checkbox" ${attrs}${checked ? " checked" : ""}${o.disabled ? " disabled" : ""}>${body}</label>`;
    return `<div class="rp-cks rp-scope-l">` +
      ck(`data-rp-scope="all" data-val="all"${mixed ? ' data-mixed="1"' : ""}`, allOn, `<span data-ui>${esc(m.words.all)}</span>`, { cls: "rp-ck--all" }) +
      lists.map((s) => ck(`data-rp-scope="list" data-val="${esc(s.id)}"`, on.has(s.id), `<span class="rp-scope-n"${tag(s.src)}>${esc(s.name)}</span><span class="rp-ckn"${tag(s.src)}>${s.keys.length}</span>`,
        { disabled: only === s.id, title: only === s.id ? "A report covers at least one list" : "" })).join("") +
      ck('data-rp-scope="every" data-val="every"', every, `<span data-ui>${esc(r.EVERY)}</span>`, { cls: "rp-ck--every" }) + `</div>`;
  };
  /* a checkbox can only be mixed from script */
  const mixedMarks = (el) => el && el.querySelectorAll('[data-rp-scope="all"]').forEach((x) => { x.indeterminate = x.dataset.mixed === "1"; });
  /* on a desk, one button in the bar opens the checkboxes; in the phone's Customize sheet they sit in the sheet */
  const scopeField = (m) => (narrow()
    ? `<fieldset class="rp-fs rp-scope-fs"><legend class="rp-lab" data-ui>Watch lists</legend>${scopeChecks(m)}</fieldset>`
    : `<div class="rp-fl rp-fl--scope"><span class="rp-lab" data-ui>Watch lists</span><button type="button" class="sg-btn sg-btn--secondary sg-btn--s rp-scope-b" data-rp="scope" ` +
      `aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(`Watch lists: ${m.scopeSummary}`)}"${m.scope || m.some ? scopeTag(m) : " data-ui"}><span class="rp-scope-t">${esc(m.scopeSummary)}</span>${ui.icon("chev", "rp-dd-i")}</button></div>`);
  /* a brief's own controls: how far back it reaches, the day it was last sent, and Mark brief sent */
  /* the day the brief was last marked sent: a fact under the title */
  const sentFact = (m) => {
    const ls = m.lastSent;
    return `<span class="pg-fact rp-sentf"><span class="rp-sentl" data-ui>Last sent</span> <span data-rp-sentd${tag(ls.src)}>${esc(ls.none ? "Not marked yet" : R().date(ls.d))}</span>${ls.demo ? flag() : ""}</span>`;
  };
  const briefBar = (m) => {
    const r = R(), v = m.v;
    return sel("Since", r.LOOK, v.look, 'data-rp-sel="look"', " rp-fl--look") +
      (v.look === "custom" ? `<label class="rp-fl rp-fl--since"><span class="rp-lab" data-ui>Day</span><input class="sg-input rp-date" type="date" data-rp-since value="${esc(v.since)}" max="${esc(r.today())}"></label>` : "") +
      `<div class="rp-fl rp-fl--mark">${ui.button("Mark brief sent", { kind: "secondary", size: "s", icon: "check", attrs: 'data-rp="mark-sent"' })}</div>`;
  };
  const bar = (m) => {
    if (m.v.member) return "";
    const v = m.v, r = R();
    const sessOpts = (v.kind === "final" ? [] : [{ value: "all", label: "All sessions" }]).concat(m.sessions.map((s) => ({ value: s.value, label: s.n || s.value === r.current() ? s.label : `${s.label} (none on it)` })));
    /* one row on a desk: kind, what it covers and the session, then Needs action, the count and Page or Email */
    return `<div class="rp-bar rp-noprint" role="group" aria-label="What the report covers">` +
      sel("Kind", r.KINDS, v.kind, 'data-rp-sel="kind"', " rp-fl--kind") +
      scopeField(m) +
      (v.committee ? "" : sel("Session", sessOpts, m.session, 'data-rp-sel="session"', " rp-fl--sess")) +
      (v.kind === "brief" ? briefBar(m) : "") +
      (v.kind === "snapshot" ? `<label class="rp-fl rp-fl--since"><span class="rp-lab" data-ui>Moved since</span><input class="sg-input rp-date" type="date" data-rp-since value="${esc(v.since)}" max="${esc(r.today())}"></label>` : "") +
      `<div class="rp-fl rp-fl--na"><button type="button" class="sg-chip${v.pri === "action" ? " sg-chip--on" : ""}" data-rp="needs-action" aria-pressed="${v.pri === "action"}" data-ui>${v.pri === "action" ? ui.icon("check") : ""}Needs action</button></div></div>`;
  };
  /* the desk's own line over the paper: how many bills are in, and Page or Email */
  /* on a phone Customize leads it, and opens the sheet with the bar and Shape */
  const deskHead = (m) => `<div class="rp-deskh rp-noprint">` +
    (narrow() ? ui.button("Customize", { kind: "secondary", size: "s", icon: "settings", cls: "rp-custb", attrs: 'data-rp="customize" aria-haspopup="dialog" aria-controls="rp-cust"' }) : "") +
    `<div class="rp-selection">` +
    `<span class="rp-count" role="status" data-src="setting:report">${n(m.included, "bill")} included${m.multi ? ` · ${m.multi} on more than one list` : ""}${m.left ? ` · ${m.left} left out` : ""}</span>` +
    (m.left ? ui.button("Include all", { kind: "quiet", size: "s", attrs: 'data-rp="inc-all"' }) : "") + `</div>` +
    `<div class="rp-fl rp-fl--view">${ui.seg([{ value: "page", label: "Page" }, { value: "email", label: "Email" }], view, { name: "rp-view", aria: "Show the report as", attrs: 'data-rp="view"' })}</div></div>`;
  /* a weekly report, signed in: StateGov emails it every week to the people its owner lists (platform org mail).
     When an organization sends reports through Constant Contact instead, hide StateGov direct-email controls so staff
     never accidentally bypass their Constant Contact draft and approval flow. */
  const sendOn = () => { try { return !!(SG.platform && SG.platform.signedIn()); } catch (e) { return false; } };
  const extMail = () => { try { const T = Team(); return !!(T && typeof T.usesExternalMail === "function" && T.usesExternalMail()); } catch (e) { return false; } };
  const scheduleTime = (send) => `${R().DAYS[send.day - 1]} after ${R().clock(send.at)} CT`;
  const scheduleFact = (send) => !send.on ? "Weekly email off" : send.to.length
    ? `Weekly email · ${scheduleTime(send)} · ${n(send.to.length, "recipient")}`
    : "Weekly email: add recipients";
  const sendBox = (m) => {
    const r = R(), v = m.v, x = v.send;
    if (v.kind !== "weekly" || !sendOn() || extMail()) return "";
    const days = r.DAYS.map((d, i) => ({ value: String(i + 1), label: d }));
    const times = []; for (let h = 7; h <= 18; h++) times.push({ value: `${String(h).padStart(2, "0")}:00`, label: r.clock(`${h}:00`) });
    if (!times.some((t) => t.value === x.at)) times.push({ value: x.at, label: r.clock(x.at) });
    return `<fieldset class="rp-fs rp-send"><legend class="rp-lab" data-ui>Email it every week</legend>` +
      `<div class="rp-cks"><label class="rp-ck"><input type="checkbox" data-rp-send-on${x.on ? " checked" : ""}><span data-ui>Send this report by email</span></label></div>` +
      (x.on ? sel("Day", days, String(x.day), 'data-rp-send="day"') + sel("After", times, x.at, 'data-rp-send="at"') +
        `<div class="rp-fl"><span class="rp-lab" data-ui>To</span>${ui.button(x.to.length ? n(x.to.length, "person", "people") : "Add people", { kind: "secondary", size: "s", icon: "person", attrs: 'data-rp-recipients data-rp="share" aria-haspopup="dialog"' })}</div>` : "") +
      `<p class="rp-hint" data-rp-send-line data-ui>${esc(scheduleFact(x))}</p>` +
      (x.on ? `<p class="rp-hint">${ui.button("Preview this week's email", { kind: "quiet", size: "s", attrs: 'data-rp="send-preview"' })}</p>` : "") + `</fieldset>`;
  };
  const noteScopeSel = (m) => sel("Note scope", [{ value: "all", label: "General notes" }, ...(m.scope ? [{ value: m.scope.id, label: m.scope.name }] : [])],
    m.v.noteScope, 'data-rp-sel="noteScope"', " rp-fl--notes");
  /* o.sheet: inside the phone's Customize sheet, which has its own head and Done */
  const panel = (m, brandHref, o = {}) => {
    const r = R(), v = m.v, b = m.brand;
    const cols = r.colsFor(v.kind).map((x) => `<label class="rp-ck"><input type="checkbox" data-rp-col="${esc(x.id)}"${v.colsOn.includes(x.id) ? " checked" : ""}><span data-ui>${esc(x.label)}</span></label>`).join("");
    const count = (id) => { if (id === "still" && m.brief) return m.brief.n; if (id === "drafts") return m.draftsAll || 0; const g = m.groups.find((x) => x.id === id); return g ? g.n : 0; };
    const S = r.SECTIONS(v.kind).filter((x) => x.id !== "drafts");
    const secs = S.map((x) => `<label class="rp-ck"><input type="checkbox" data-rp-sec="${esc(x.id)}"${r.secOn(v, x.id) ? " checked" : ""}><span data-ui>${esc(x.label)}${x.id !== "facts" && r.secOn(v, x.id) ? `<span class="rp-ckn">${count(x.id)}</span>` : ""}</span></label>`).join("");
    return `<aside class="rp-set rp-noprint" id="rp-shape" aria-label="Shape the report">` +
      (o.sheet ? `<h3 class="rp-set-t rp-set-t--sheet" data-ui>Shape</h3>` : `<div class="rp-set-h"><h2 class="rp-set-t" data-ui>Shape</h2>${ui.button("Hide", { kind: "quiet", size: "s", attrs: 'data-rp="panel" aria-controls="rp-shape"' })}</div>`) +
      noteScopeSel(m) +
      (r.GROUPS(v.kind).length > 1 ? sel("Group by", r.GROUPS(v.kind), v.group, 'data-rp-sel="group"') : "") +
      (byList(m) && m.multi ? `<div class="rp-cks rp-once"><label class="rp-ck"><input type="checkbox" data-rp-once${v.once === true ? " checked" : ""}><span data-ui>Show each bill once</span></label></div>` : "") +
      (r.PRI_FILTER ? sel("Priority", r.PRI_FILTER, v.pri || "all", 'data-rp-sel="pri"') + sel("Sort by", r.SORTS, v.sort || "default", 'data-rp-sel="sort"') : "") +
      (secs ? `<fieldset class="rp-fs"><legend class="rp-lab" data-ui>Sections</legend><div class="rp-cks">${secs}</div></fieldset>` : "") +
      (v.kind === "weekly" && r.secOn(v, "new") && m.canRel ? `<fieldset class="rp-fs"><legend class="rp-lab" data-ui>Newly filed</legend>` +
        `<div class="rp-cks"><label class="rp-ck"><input type="checkbox" data-rp-rel${v.newRel ? " checked" : ""}><span data-ui>Only likely relevant</span></label></div></fieldset>` : "") +
      `<fieldset class="rp-fs"><legend class="rp-lab" data-ui>${v.kind === "final" ? "Add columns" : "Columns"}</legend><div class="rp-cks">${cols}</div></fieldset>` +
      `<fieldset class="rp-fs"><legend class="rp-lab" data-ui>Under each bill</legend><div class="rp-cks"><label class="rp-ck"><input type="checkbox" data-rp-sum${v.summary ? " checked" : ""}><span data-ui>Summary, from the bill's full title</span></label></div></fieldset>` +
      `<div class="rp-fs"><label class="rp-fl"><span class="rp-lab" data-ui>Executive statement</span><textarea class="sg-textarea rp-sta" rows="7" maxlength="${r.FIELDS.statement}" data-rp-stmt placeholder="A few sentences for the top of the report" data-ui>${esc(m.statement.text)}</textarea></label>` +
      (v.statement != null ? `<p class="rp-hint">${ui.button("Use the default statement", { kind: "quiet", size: "s", attrs: 'data-rp="stmt-reset"' })}</p>` : "") + `</div>` +
      sendBox(m) +
      `<div class="rp-fs rp-brandln"><span class="rp-lab" data-ui>Branding</span><p class="rp-bname"><span${tag(b.src)}>${esc(b.name || "No name yet")}</span>${b.demo ? flag() : ""}</p>` +
      ui.button("Edit branding", { kind: "secondary", size: "s", icon: "settings", href: brandHref }) + `</div></aside>`;
  };
  /* the header's three menus (W102B): Export, Send & Share, and a quiet "..." for the rest */
  const menuHtml = (label, items) => `<div class="sg-menu" role="menu" aria-label="${esc(label)}">` + items.filter(Boolean).map((it) => (it.sep
    ? `<div class="sg-menu-sep" role="separator"></div>`
    : `<button class="sg-menu-i" type="button" role="menuitem" data-rp="${esc(it.id)}">${ui.icon(it.icon)}<span>${esc(it.label)}</span></button>`)).join("") + `</div>`;
  const exportItems = () => {
    const ext = extMail();
    return [
      { id: "print", label: "Export PDF", icon: "doc" },
      { id: "word", label: "Word (.docx)", icon: "download" },
      { id: "copy", label: "Copy email", icon: "copy" },
      { id: "markdown", label: "Copy Markdown", icon: "copy" },
      { id: "download", label: "Download .html", icon: "download" },
      ...(ext && SG.canWrite() ? [{ sep: true }, { id: "cc", label: "Constant Contact draft", icon: "report" }] : []),
    ];
  };
  /* Send & Share keeps the Constant Contact guard: an organization that sends through Constant Contact never gets
     StateGov's direct email here, but a public link (report.html?t=...) is one click either way */
  const sendItems = (cur) => {
    if (cur.committee || cur.member) return [];
    const ext = extMail(), w = SG.canWrite(), weekly = cur.kind === "weekly" && sendOn() && !ext;
    return [
      w && can("reports") && !ext ? { id: "send-email", label: "Send via email", icon: "share" } : null,
      w && can("reports") && sendOn() ? { id: "public-link", label: "Copy public link", icon: "link" } : null,
      w && ext ? { id: "cc", label: "Constant Contact draft", icon: "report" } : null,
      w && !(cur.kind === "weekly" && ext) ? { id: "share", label: weekly ? "Email schedule" : "Recipient log", icon: weekly ? "calendar" : "person" } : null,
    ].filter(Boolean);
  };
  const moreItems = (cur, vp) => [
    SG.canWrite() && !cur.id && !["weekly", "brief"].includes(cur.kind) ? { id: "edition", label: "Save dated copy", icon: "doc" } : null,
    SG.canWrite() && cur.id ? { id: "dup", label: "Duplicate", icon: "plus" } : null,
    SG.canWrite() && cur.id ? { id: "del", label: "Delete", icon: "x" } : null,
    SG.canWrite() ? { sep: true } : null,
    ...(wide() && !narrow() ? [{ id: "full", label: vp.full ? "Show the sidebar" : "Full screen", icon: "sidebar" }] : []),
    { id: "shape", label: narrow() ? "Customize" : "Shape", icon: "settings" },
  ];
  /* a menu button: the label, then a chevron */
  const ddBtn = (label, act, kind) => `<button class="sg-btn sg-btn--${kind} sg-btn--s rp-dd" type="button" data-rp="${act}" aria-haspopup="menu" aria-expanded="false" data-ui>` +
    `<span>${esc(label)}</span>${ui.icon("chev", "rp-dd-i")}</button>`;
  /* who a report was shared with on this device (SG.store "report_shares"); nothing is emailed from here */
  const sharesOf = (id) => { const all = SG.store.get("report_shares", {}) || {}; return Array.isArray(all[id]) ? all[id] : []; };
  const setShares = (id, list) => { const all = SG.store.get("report_shares", {}) || {}; all[id] = list.slice(-100); SG.store.set("report_shares", all); };
  const savedLine = (cur) => (cur.id ? `Saved${when(cur.at) ? ` ${when(cur.at)}` : ""}` : "");
  const editor = (m, cur, vp, brandHref) => {
    const lab = R().label(cur);
    const ext = extMail(), small = narrow();
    const weekly = !cur.committee && cur.kind === "weekly" && sendOn() && !ext;
    const schedule = weekly ? ui.button(scheduleFact(cur.send), { kind: "quiet", size: "s",
      src: ["setting:report"], attrs: 'data-rp="schedule"' }) : "";
    const shaping = SG.canWrite();
    const keepDated = cur.id || cur.kind === "weekly" || cur.kind === "brief";
    const saveLabel = keepDated ? "Save dated copy" : "Save report";
    /* three calm actions: Export, Send & Share (the one filled button) and "..." */
    const acts = `<div class="rp-acts rp-hacts" role="group" aria-label="Export and share">` +
      /* Weekly reports keep a dated copy. Editable reports also offer a copy after the first save. */
      (SG.canWrite() || cur.member ? ui.button(small ? "Save" : saveLabel, { kind: "secondary", size: "s", cls: "rp-save", ...(small ? {} : { icon: "check" }), attrs: `data-rp="save"${small ? ` aria-label="${saveLabel}"` : ""}` }) : "") +
      ddBtn("Export", "export", "secondary") +
      (sendItems(cur).length ? ddBtn("Send & Share", "send", "fill") : "") +
      (cur.member ? "" : ui.button("More report actions", { kind: "quiet", size: "s", icon: "more", iconOnly: true, cls: "rp-more", attrs: 'data-rp="more" aria-haspopup="menu" aria-expanded="false"' })) + `</div>`;
    /* on a phone the bar and Shape wait in the Customize sheet (a modal dialog, opened by Customize) */
    const cust = !small || cur.member ? "" : `<dialog class="rp-cust rp-noprint" id="rp-cust" aria-labelledby="rp-cust-t"><div class="rp-cust-in">` +
      `<div class="rp-cust-h"><span class="rp-cust-grab" aria-hidden="true"></span><h2 class="rp-cust-t" id="rp-cust-t" tabindex="-1" autofocus data-ui>Customize</h2>` +
      ui.button("Done", { kind: "secondary", size: "s", attrs: 'data-rp="cust-done"' }) + `</div>` +
      `<div class="rp-cust-b">${bar(m)}${shaping ? panel(m, brandHref, { sheet: true }) : ""}</div></div></dialog>`;
    return `<div class="rp rp-ed${vp.panel && !small ? " rp-ed--panel" : ""}${small ? " rp-ed--small" : ""}" data-mark-scope>` +
      /* the kit's page head (the markup of ui.page's): the kind as the kicker (the bar above already says Reports), the
         report as the title, when it was saved as the fact, the three actions */
      `<header class="pg-head rp-noprint"><div class="pg-head-t"><p class="pg-kick"><span class="pg-kick-n" data-ui>${esc(lab.kind)}</span></p>` +
      `<div class="pg-title-row"><h1 class="pg-title" data-nav-title${m.scope || m.some ? scopeTag(m) : " data-ui"}>${esc(lab.what)}</h1>${m.demo ? flag() : ""}</div>` +
      `<div class="pg-facts"><span class="pg-fact rp-saved" data-src="setting:report">${esc([savedLine(cur), cur.lost ? `Its ${m.words.one.toLowerCase()} is gone, so it covers ${m.words.all.toLowerCase()}` : ""].filter(Boolean).join(". "))}</span>${cur.kind === "brief" ? sentFact(m) : ""}${schedule}</div></div>${acts}</header>` +
      (small ? "" : bar(m)) +
      /* the paper leads on a recessed desk mat; the rail holds the team copy card, then Shape (under a long paper Shape
         would sit hundreds of rows down, so it stays beside it) */
      `<div class="rp-body"><div class="rp-main">${deskHead(m)}<div class="rp-paper">` +
      (view === "email" ? `<iframe class="rp-mail" title="The report as an email" data-rp-mail></iframe>` : doc(m, { edit: SG.canWrite(), brandHref: shaping ? brandHref : null })) +
      `</div></div><div class="rp-rail rp-noprint"><div class="rs-slot" data-rs-slot></div>${vp.panel && shaping && !small ? panel(m, brandHref) : ""}</div></div>${cust}</div>`;
  };

  /* plain text on the clipboard (a public link, Markdown) */
  const copyText = async (text) => {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* fall through */ }
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.className = "rp-vh";
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  };
  /* the report as Markdown: title, the line under it, the statement, each group's bills with their public links */
  const mdEsc = (t) => String(t == null ? "" : t).replace(/([\\`*_[\]<>|#])/g, "\\$1");
  const markdown = (m) => {
    const L = [], b = m.brand;
    L.push(`# ${mdEsc(m.title)}`, "", mdEsc([b.name, m.kicker, ...m.sub].filter(Boolean).join(" \u00b7 ")));
    const st = m.statement.text.trim();
    if (st) st.split(/\n\s*\n/).forEach((x) => L.push("", mdEsc(x.replace(/\s*\n\s*/g, " "))));
    if (m.inn.length && m.tally.length) L.push("", m.tally.map((t) => `**${t.n}** ${mdEsc(t.label)}`).join(" \u00b7 "));
    if (m.facts.length) { L.push("", "## Session facts", ""); m.facts.forEach((f) => L.push(`- ${mdEsc(f.label)}: ${mdEsc(f.text)}`)); }
    if (m.notice) L.push("", mdEsc(m.notice));
    for (const g of m.groups.filter((x) => x.n || x.none)) {
      L.push("", `## ${mdEsc(g.name || m.title)}`, "");
      if (g.none && !g.n) L.push(mdEsc(g.none));
      for (const r of g.rows.filter((x) => !x.left)) {
        const id = /^https:\/\//.test(r.pub || "") ? `[${mdEsc(r.id)}](${r.pub})` : mdEsc(r.id);
        L.push(`- **${id}** ${mdEsc(r.title)}`);
        for (const c of [...g.pre, ...g.cols]) {
          const val = r.cells[c.id];
          if (val && val.text) L.push(`  - ${mdEsc(c.id === "status" && R().moving(m.kind) ? "Where it stands" : c.label)}: ${mdEsc(c.id === "ec" && val.yes ? "Yes" : val.full || val.text)}`);
        }
        for (const review of r.recommendations || []) L.push(`  - Reviewer: ${mdEsc(review)}`);
        if (r.impact) L.push(`  - Impact: ${mdEsc(r.impact)}`);
        if (r.note) L.push(`  - ${r.brief ? "Takeaway" : "Note"}: ${mdEsc(r.note)}`);
      }
    }
    if (m.brief && m.brief.n) L.push("", `${mdEsc(m.brief.text)}.`);
    L.push("", "---", "", mdEsc(`Sources: ${m.srcs.map(([x, y]) => `${x}: ${y}.`).join(" ")}`));
    if (b.footer) L.push("", mdEsc(b.footer));
    return L.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  };

  const copyHtml = async (body, docText) => {
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([new window.ClipboardItem({ "text/html": new Blob([body], { type: "text/html" }), "text/plain": new Blob([docText], { type: "text/plain" }) })]);
        return true;
      }
    } catch (e) { /* fall through */ }
    const ta = document.createElement("textarea");
    ta.value = docText; ta.setAttribute("readonly", ""); ta.className = "rp-vh";
    document.body.appendChild(ta); ta.select();
    const onCopy = (e) => {
      if (!e.clipboardData) return;
      e.clipboardData.setData("text/html", body);
      e.clipboardData.setData("text/plain", docText);
      e.preventDefault();
    };
    document.addEventListener("copy", onCopy);
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    finally { document.removeEventListener("copy", onCopy); }
    ta.remove();
    return ok;
  };

  /* ---------- Send via email (W98C, issue 91): StateGov mails the report, as it reads now, to the people picked ----------
     POST /me/org-mail/reports/<id>/send takes the bills the page shows (a bill left out is not sent), stores one
     read-only copy, and mails each person a link to it (report.html?t=..., no login). The answer names what happened to
     each address, and the toast and the recipient log repeat only that. */
  const KIND_OUT = { weekly: "weekly", final: "session" };
  const cut = (v, max) => { const t = String(v == null ? "" : v).trim(); return t ? t.slice(0, max) : null; };
  const mailBills = (m) => {
    const seen = new Set(), out = [];
    for (const g of m.groups) for (const r of g.rows) {
      if (r.left || seen.has(r.key)) continue;
      seen.add(r.key);
      const pos = r.cells.position && !r.cells.position.none ? r.cells.position.text : null;
      /* an amendment filed in the report's days goes as an amendment with its PDF, not as one more action line */
      const days = new Set(r.moves.filter((x) => x.amend).map((x) => x.d));
      const ams = days.size ? C().amendmentsOf(r.key).filter((a) => days.has(a.d)).slice(0, 12)
        .map((a) => ({ name: `${a.chamber} Amendment ${String(a.des).replace(/^[A-Z]+/, "")}`.slice(0, 120), status: cut(a.status, 80), pdf: cut(a.pdf, 600) })) : [];
      out.push({
        bill_id: String(r.id).slice(0, 20), session: cut(String(r.key).split(":")[0], 12), title: cut(r.title, 1000), status: cut(r.cells.status && r.cells.status.text, 300),
        priority: cut(r.cells.priority && r.cells.priority.v, 20), position: cut(pos, 60),
        note: cut([r.note, r.impact ? `Impact: ${r.impact}` : ""].filter(Boolean).join("\n\n"), 2000),
        moved: r.moves.length > 0, moves: r.moves.filter((x) => !x.amend || !ams.length).slice(0, 12).map((x) => ({ day: String(x.d).slice(0, 40), text: String(x.text).slice(0, 600) })),
        amendments: ams, arkleg_url: cut(r.pub, 600),
      });
    }
    return out;
  };
  /* the organization's members (signed in), or the sample team; never the reader */
  const mates = () => {
    const c = C();
    if (WS()) return (c.orgMates ? c.orgMates() : []).map((m) => ({ email: m.email, name: m.name, org: "", uid: m.uid }));
    if (SG.account) return [];
    return (c.mates() || []).map((m) => ({ email: c.mateEmail(m), name: m.name, org: m.role || m.campus || "", src: ids(m.src) }));
  };
  const SENT_AS = { sent: "emailed", held: "held" };

  const datedPage = (root, report) => {
    SG.shell?.back?.("#/reports", { label: "Reports" });
    const actions = ui.button("Copy text", { kind: "secondary", size: "s", icon: "copy", attrs: 'data-copy-edition' }) +
      ui.button("Print / PDF", { kind: "secondary", size: "s", icon: "doc", attrs: 'data-print-edition' });
    root.innerHTML = ui.page({ title: report.name, titleAttrs: "data-src=\"setting:report\"", cls: "rp rp-home", actions,
      body: '<article class="rp-doc rp-edition" data-src="setting:report" aria-busy="true"></article>' });
    const paper = root.querySelector(".rp-edition");
    let text = "";
    R().editionText(report.edition).then((value) => {
      text = value;
      const logo = report.edition.logo || (report.member ? R().brand().logo : "");
      const mark = /^data:image\/(png|webp|jpeg);base64,/.test(logo) ? `<img class="rp-logo" src="${esc(logo)}" alt="">` : "";
      paper.innerHTML = mark + text.split(/\n\n+/).map((p) => {
        const [first, ...lines] = p.split("\n");
        // A dated copy stores plain text. Keep its original session when a bill number recurs.
        const link = (url, label) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`;
        const body = [];
        let heading = esc(first);
        for (const line of lines) {
          const url = line.trim();
          if (!/^https:\/\/(?:www\.)?arkleg\.state\.ar\.us\//i.test(url)) { body.push(esc(line)); continue; }
          const id = /^- ([A-Z]+\d+):/.exec(first)?.[1];
          let href = url, matchBill = false;
          try {
            const u = new URL(url);
            if (/^\/Bills\/Detail$/i.test(u.pathname) && id && u.searchParams.get("id") === id) {
              const biSess = String(u.searchParams.get("ddBienniumSession") || "");
              const sess = biSess.includes("/") ? biSess.split("/").pop().toUpperCase() : "";
              if (/^\d{4}[A-Z][A-Z0-9]{0,3}$/.test(sess)) {
                href = `https://www.arkleg.state.ar.us/Home/FTPDocument?path=${encodeURIComponent(`/Bills/${sess}/Public/${id}.pdf`)}`;
              }
              matchBill = true;
            } else if (/^\/Home\/FTPDocument$/i.test(u.pathname) && id) {
              const p = String(u.searchParams.get("path") || "");
              if (new RegExp(`^/Bills/[^/]+/Public/${id}\.pdf$`, "i").test(p)) matchBill = true;
            } else if (/^\/Acts\/FTPDocument$/i.test(u.pathname) && id) {
              matchBill = true;
            }
          } catch (e) { /* keep fallback */ }
          if (id && matchBill) {
            heading = "- " + link(href, id) + esc(first.slice(id.length + 2));
          } else body.push(link(href, "Official PDF on arkleg.state.ar.us"));
        }
        return `<p><strong>${heading}</strong>${body.length ? "\n" + body.join("\n") : ""}</p>`;
      }).join("");
    }).catch(() => { paper.textContent = "This saved copy could not be opened."; })
      .finally(() => paper.removeAttribute("aria-busy"));
    const click = async (e) => {
      if (text && e.target.closest("[data-print-edition]")) window.print();
      if (text && e.target.closest("[data-copy-edition]")) ui.toast(await copyText(text) ? "Report copied" : "Could not copy the report.");
    };
    root.addEventListener("click", click);
    return { title: "Saved report", tab: "reports", cleanup() { root.removeEventListener("click", click); } };
  };

  // Meeting records use the actual vote and referral events. A bill can be acted on
  // repeatedly between filings. Keep every change, including withdrawals, in order.
  SG.surface("meeting-actions", {
    routes: ["/reports/meeting/actions"],
    render(route, root) {
      SG.shell?.back?.("#/reports", { label: "Reports" });
      const desk = SG.lane.desk, today = R().today(), account = SG.account;
      const title = "Meeting actions";
      if (!SG.canWrite() || !SG.workspace?.isOrg()) {
        root.innerHTML = ui.empty({ title: "Staff access required", icon: "doc", action: { label: "Reports", href: "#/reports" } });
        return { title, tab: "reports" };
      }
      const time = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" });
      const military = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Chicago", hourCycle: "h23", hour: "2-digit", minute: "2-digit" });
      const button = (name, act, icon) => ui.button(name, { kind: "secondary", size: "s", icon, attrs: `data-minutes="${act}" disabled` });
      const field = (label, name, type, value) => `<label class="rp-fl"><span class="rp-lab" data-ui>${label}</span><input class="sg-input" name="${name}" type="${type}" value="${value}"${type === "date" ? ' required max="' + today + '"' : ""}></label>`;
      const controls = '<form class="rp-bar rp-noprint" data-period>' + field("Meeting date", "day", "date", today) +
        field("From (CT)", "start", "time", "") + field("Through (CT)", "end", "time", "") +
        '<button class="sg-btn sg-btn--secondary sg-btn--s" type="submit" data-ui>Refresh</button></form>';
      root.innerHTML = ui.page({ title, titleAttrs: "data-nav-title", cls: "rp rp-home rp-meeting", attrs: "data-mark-scope",
        actions: button("Copy text", "copy", "copy") + button("Print / PDF", "print", "doc") + button("Save dated copy", "save", "check"),
        body: controls + '<div data-decisions aria-live="polite"></div>' });
      const form = root.querySelector("[data-period]"), paper = root.querySelector("[data-decisions]");
      let generation = 0, report = null;
      const status = (message) => {
        report = null;
        root.querySelectorAll("[data-minutes]").forEach(b => { b.disabled = true; });
        paper.innerHTML = `<p class="rp-center" data-ui>${esc(message)}</p>`;
      };
      const load = async (e) => {
        e?.preventDefault();
        const turn = ++generation, { day, start, end } = Object.fromEntries(new FormData(form));
        if (!day || day > today || (start && end && start > end)) return status("Check the date and time range.");
        status("Loading actions");
        const result = await SG.platform.get(`/org/review/actions?start=${day}&end=${day}`).catch(() => null);
        if (turn !== generation || account !== SG.account) return;
        if (!result?.ok || !Array.isArray(result.body?.actions)) return status("Actions could not be loaded. Refresh to try again.");
        const rows = result.body.actions.filter(a => {
          const minute = military.format(new Date(a.at));
          return (!start || minute >= start) && (!end || minute <= end) && !SG.isHiddenBill?.(a.key);
        });
        if (!rows.length) return status("No committee decisions recorded for this period.");
        const when = R().date(day) + (start || end ? " · " + (start || "00:00") + " to " + (end || "23:59") + " CT" : " · Central time");
        const brand = R().brand(), lines = [brand.name, title, when, ""], keys = new Set();
        const items = rows.map(a => {
          const [session, id] = a.key.split(":"), b = C().bill(a.key);
          keys.add(a.key);
          const timestamp = time.format(new Date(a.at));
          const label = b && (SG.db.plainCaption(b) || C().title(a.key));
          let action;
          if ("position" in a) {
            action = a.position ? "Position · " + a.position[0].toUpperCase() + a.position.slice(1) : "Position cleared";
          } else {
            const names = a.sections.map(s => desk.sectionName(s) || s);
            action = names.length ? "Referred to " + names.join(", ") : "Referral cleared";
            if (names.length && a.kind) action += a.kind === "information" ? " · For information" : " · For comment";
            if (a.respondBy) action += " · Reply by " + R().date(a.respondBy);
          }
          const url = desk.billLink(session, id);
          lines.push([timestamp, id, session, action].join(" · "), label || "", url || "", "");
          return `<li><time datetime="${esc(a.at)}">${esc(timestamp)}</time><div><a href="#/bill/${esc(a.key)}"${url ? ' class="rp-noprint"' : ""}>${esc(id)}</a>${url ? `<a class="rp-print-bill" href="${esc(url)}">${esc(id)}</a>` : ""} · ${esc(session)}
            <strong>${esc(action)}</strong>${label ? esc(label) : ""}</div></li>`;
        }).join("");
        report = { meeting: true, title: title + " · " + when, date: when, count: keys.size, text: lines.join("\n").trim() };
        paper.innerHTML = `<article class="rp-doc rp-minutes"${tag(desk.CALL_SRC)}>${brand.logo ? '<img class="rp-logo" src="' + esc(brand.logo) + '" alt="' + esc(brand.name) + '">' : esc(brand.name)}
          <h2>${title}</h2><p>${esc(when)} · ${n(rows.length, "action")} · ${n(keys.size, "bill")}</p><ol>${items}</ol></article>`;
        root.querySelectorAll("[data-minutes]").forEach(b => { b.disabled = false; });
      };
      const click = async e => {
        const act = e.target.closest("[data-minutes]")?.dataset.minutes;
        if (!act || !report || account !== SG.account || !SG.canWrite()) return;
        if (act === "copy") ui.toast(await copyText(report.text) ? "Meeting actions copied" : "Copy failed");
        if (act === "print") window.print();
        if (act === "save") {
          const { title: name, ...edition } = report;
          const copy = R().save({ name, kind: "weekly", scope: "all", edition });
          if (copy) SG.go("#/reports/" + copy.id);
          else ui.toast("Could not save this copy. Try Print / PDF.");
        }
      };
      root.addEventListener("click", click);
      form.addEventListener("submit", load);
      form.addEventListener("change", load);
      const off = SG.on("desk", () => load());
      load();
      return { title, tab: "reports", cleanup() {
        generation++; off(); root.removeEventListener("click", click);
        form.removeEventListener("submit", load); form.removeEventListener("change", load);
      } };
    },
  });

  SG.surface("report-edit", {
    routes: ["/reports/:id", "/session-report"],
    render(route, root) {
      if (!C() || !C().ready() || !R()) return missing(root, "Reports");
      const q = route.query || {};
      /* the old address: a new report on the same list and kind */
      if (route.path === "/session-report" || !(route.params && route.params.id)) {
        const p = new URLSearchParams();
        if (q.list || q.scope) p.set("scope", q.scope || q.list);
        if (q.kind) p.set("kind", q.kind);
        location.replace(`#/reports/new${p.toString() ? `?${p}` : ""}`);
        return { title: "Reports", tab: "reports" };
      }
      const id = route.params.id;
      let cur, pendingScope = null;
      /* Remember a requested list scope if lists have not finished syncing yet, so college sync restores it instead of staying on "all" */
      const trackPending = (raw, norm) => {
        if (!raw) return null;
        const asked = Array.isArray(raw.scopes) ? raw.scopes.filter((x) => typeof x === "string" && x) : [];
        if (asked.length && (norm.lost || ((norm.scopes || []).length < asked.length && !(asked.length === 1 && norm.scope === asked[0])))) {
          return { scope: raw.scope || "all", scopes: asked.slice(), noteScope: raw.noteScope, notes: raw.notes };
        }
        if (norm.lost && raw.scope && raw.scope !== "all" && raw.scope !== "every") {
          return { scope: raw.scope, scopes: [], noteScope: raw.noteScope, notes: raw.notes };
        }
        return null;
      };
      if (id === "new") {
        const kind = q.kind === "session" ? "final" : q.kind;
        const rawDraft = { member: q.member === "1" && !SG.canWrite(), committee: q.committee === "1", scope: q.scope || q.list, kind, session: q.session || (kind === "list" ? "all" : ""),
          since: q.since, pri: q.needsAction === "1" ? "action" : "all", secs: q.kind === "session" ? { notlaw: true } : {} };
        cur = R().draft(rawDraft);
        pendingScope = trackPending(rawDraft, cur);
      } else {
        const got = R().get(id);
        if (!got) {
          root.innerHTML = `<div class="bl rp">${ui.empty({ icon: "doc", title: "This report is not here", body: "It was deleted, or it was saved on another device or account." })}` +
            `<p class="rp-center">${ui.button("All reports", { kind: "secondary", size: "s", href: "#/reports" })}</p></div>`;
          if (SG.shell && SG.shell.back) SG.shell.back("#/reports", { label: "Reports" });
          return { title: "Reports", tab: "reports" };
        }
        if (got.edition) return datedPage(root, got);
        cur = R().norm(got);
        pendingScope = trackPending(got, cur);
        if (cur.lost && got.notes && !got.committee) SG.store.clientNotes.remember(got.noteScope || got.scope, got.notes);
      }
      if (SG.shell && SG.shell.back) SG.shell.back("#/reports", { label: "Reports" });
      const chrome = () => { if (SG.shell && SG.shell.chrome) SG.shell.chrome(viewPref().full && wide() ? "focus" : null); };
      chrome();
      if (Team()) Team().reset();
      const brandHref = () => `#/report-branding${cur.id ? `?from=${encodeURIComponent(cur.id)}` : ""}`;
      let model = null;
      const fillMail = () => {
        const f = root.querySelector("[data-rp-mail]");
        if (!f) return;
        f.srcdoc = reportMail(model).doc;
        f.addEventListener("load", () => { try { f.style.height = `${f.contentDocument.documentElement.scrollHeight}px`; } catch (e) { /* cross-origin */ } }, { once: true });
      };
      /* the phone's Customize sheet: open across a repaint, at the same scroll */
      let custOpen = false, small = narrow();
      const cust = () => root.querySelector("#rp-cust");
      const openCust = (focus) => {
        const d = cust();
        if (!d) return;
        if (!d.open) { try { d.showModal(); } catch (e) { d.setAttribute("open", ""); } }
        custOpen = true;
        const f = focus && d.querySelector(focus);
        if (f) f.focus();
      };
      const closeCust = () => { const d = cust(); if (d && d.open) d.close(); custOpen = false; };
      const wireCust = (reopen, top) => {
        const d = cust();
        if (!d) { custOpen = false; return; }
        d.addEventListener("close", () => {
          if (!d.isConnected) return;
          custOpen = false;
          if (!root.contains(document.activeElement) || document.activeElement === document.body) root.querySelector("[data-rp=customize]")?.focus({ preventScroll: true });
        });
        /* a tap on the dimmed page outside the sheet closes it */
        d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
        if (reopen) { openCust(); const b = d.querySelector(".rp-cust-b"); if (b) b.scrollTop = top; }
      };
      const paint = () => {
        const a = document.activeElement, key = a && root.contains(a) ? [...a.attributes].find((x) => /^data-rp/.test(x.name)) : null;
        const value = a?.dataset.val;
        const reopen = custOpen && small, top = cust()?.querySelector(".rp-cust-b")?.scrollTop || 0;
        if (cur.member && !pendingScope && !C().assigned(C().list(cur.scope))) {
          root.innerHTML = ui.empty({ icon: "doc", title: "Assigned list unavailable", action: { label: "Watch lists", href: "#/lists" } });
          return;
        }
        if (cur.committee && (pendingScope || !SG.lane.desk?.live())) {
          const loading = pendingScope || SG.lane.desk?.pending();
          root.innerHTML = ui.empty({ icon: "doc", title: loading ? "Loading committee report" : "Committee report unavailable", action: { label: "Reports", href: "#/reports" } });
          return;
        }
        if (cur.committee) cur = R().norm(cur);
        model = reportModel(cur);
        root.innerHTML = editor(model, cur, viewPref(), brandHref());
        ui.wire && ui.wire(root);
        wireCust(reopen, top);
        mixedMarks(root);
        fillMail();
        if (Team() && !cur.committee) Team().mount(root.querySelector("[data-rs-slot]"), { cur, model, keep: () => (persist({}, { quiet: true }) ? cur : null) });
        if (key) { const el = root.querySelector(`[${key.name}${key.value ? `="${CSS.escape(key.value)}"` : ""}]${value ? `[data-val="${CSS.escape(value)}"]` : ""}`); if (el) try { el.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
      };
      /* every change saves the report; the first one gives a new report its id and its address */
      const persist = (patch, o = {}) => {
        if (held && !o.held) flush();
        const next = R().norm({ ...cur, ...patch });
        // The email worker reads the saved document, including immediately after a bill note edit.
        if (cur.member) return false;
        const notes = next.committee ? {} : SG.store.clientNotes.forScope(next.noteScope, next.notes);
        next.notes = { ...next.notes };
        for (const key of R().keysOf(next)) {
          const text = notes[C().ref(key)];
          if (text) next.notes[key] = text;
        }
        if (o.note) Object.assign(next, R().notePatch(next, o.note.key, o.note.text));
        const kept = R().save(next, { quiet: true });
        if (!kept) { ui.toast("This report holds as much as it can keep. Shorten a note or start another report.", { icon: "x" }); return false; }
        if (o.note && !next.committee) SG.store.clientNotes.set(o.note.key, next.noteScope, o.note.text.trim().slice(0, R().NOTE_MAX));
        const was = cur.id;
        cur = R().norm(kept);
        if (!was && !leaving) { try { history.replaceState(history.state, "", `#/reports/${cur.id}`); SG._current = location.hash; } catch (e) { /* the address stays new */ } }
        if (!o.quiet) paint();
        else {
          const saved = root.querySelector(".rp-saved");
          if (saved) saved.textContent = savedLine(cur);
          const schedule = root.querySelector('[data-rp="schedule"] span');
          if (schedule) schedule.textContent = scheduleFact(cur.send);
        }
        return true;
      };
      /* W106F: a new report is a draft until the reader saves it (Save report), writes in it, or shares it. Shape and
         view changes redraw a draft without saving it, so trying Group by or Sort by never leaves a pile of untitled
         copies in Saved reports; on a saved report they update it in place, as before */
      const shape = (patch) => {
        if (cur.id) return persist(patch);
        if (held) flush();
        if (cur.id) return persist(patch);
        cur = R().norm({ ...cur, ...patch });
        paint();
        return true;
      };
      /* before an export: a saved report keeps what typing holds; a draft stays a draft */
      const keep = () => (cur.id ? persist({}, { quiet: true }) : true);
      /* typing waits (HOLD_MS) before it is saved, so a burst of keystrokes is one save and one write to the
         organization (PUT /api/org/saved-reports/<id>), not one per key. The paper follows every key at once. Any
         action, leaving the field, leaving the report or hiding the tab saves at once */
      let held = null, heldT = 0, gone = false, leaving = false;
      const flush = () => {
        clearTimeout(heldT); heldT = 0;
        if (!held || gone) { held = null; return true; }
        const h = held;
        held = null;
        return persist(h.patch, { quiet: true, note: h.note, held: true });
      };
      const hold = (patch, note) => {
        if (held && note && held.note && held.note.key !== note.key) flush();
        held = { patch: { ...(held ? held.patch : {}), ...patch }, note: note || (held ? held.note : null) };
        clearTimeout(heldT);
        heldT = setTimeout(flush, HOLD_MS);
      };
      /* leaving: save what is held and hand it to the organization now, before the page goes */
      const flushOut = () => {
        if (!held) return;
        flush();
        try { const W = WS(); if (W && typeof W.flush === "function") W.flush(); } catch (e) { /* kept on this device */ }
      };
      const onHide = () => { if (document.visibilityState === "hidden") flushOut(); };
      paint();
      /* the organization's email frame, when it has one, redraws the Email view */
      R().loadLayout().then((changed) => { if (changed && root.isConnected) fillMail(); }).catch(() => { /* the plain column stays */ });
      const ta = () => root.querySelector("[data-rp-note]");
      /* Share: the one Share dialog. A weekly report, signed in, lists the people StateGov emails each week;
         any other report records who it was shared with on this device */
      const openShare = (from) => {
        if (!SG.share || typeof SG.share.open !== "function") return;
        if (!persist({}, { quiet: true })) return;
        const weekly = cur.kind === "weekly" && sendOn();
        const iso = (t) => new Date(Number.isFinite(t) ? t : Date.now()).toISOString();
        SG.share.open({
          kind: "report", title: weekly ? "Weekly email recipients" : "Recipient log", from,
          submitLabel: weekly ? "Add to weekly email" : "Log recipients", moreLabel: "Add recipients",
          removeLabel: "Remove recipient", hideNote: weekly, hideCopyLink: true,
          toast: (p) => {
            const who = p.people.length === 1 ? p.people[0].name || p.people[0].email : `${p.people.length} people`;
            return weekly ? `Added ${who} to weekly email · ${scheduleTime(cur.send)}` : `Logged ${who} · use Copy email or Export PDF to send`;
          },
          recipients: () => (weekly ? (cur.send.to || []).map((e) => ({ id: e, name: "", email: e, status: cur.send.on ? "scheduled" : "paused" }))
            : sharesOf(cur.id).map((x) => ({ id: x.mail ? `${x.email}:${x.at}` : x.email, name: x.name || "", email: x.email, at: iso(x.at), noLink: !!x.mail,
              status: x.revoked ? "removed" : x.mail ? SENT_AS[x.mail] || "unsent" : "logged" }))),
          onSend: (p) => {
            const add = p.people.map((x) => x.email);
            if (weekly) {
              const to = [...new Set([...cur.send.to, ...add])];
              if (to.length > R().SEND_MAX) return { error: `Choose up to ${R().SEND_MAX} recipients.` };
              if (to.some(email => email.length > 160)) return { error: "Email addresses must be 160 characters or fewer." };
              if (!persist({ send: { ...cur.send, on: true, to, title: R().label(cur).name } }, { quiet: true }))
                return { error: "Could not save the email schedule." };
              return;
            }
            const had = sharesOf(cur.id).filter((x) => x.mail || !add.includes(x.email));
            setShares(cur.id, [...had, ...p.people.map((x) => ({ email: x.email, name: x.name || "", note: p.note, at: Date.now() }))]);
          },
          onRevoke: (row) => {
            if (weekly) {
              const to = cur.send.to.filter(email => email !== row.email);
              if (!persist({ send: { ...cur.send, on: cur.send.on && to.length > 0, to } }, { quiet: true }))
                return { error: "Could not remove the recipient." };
              return;
            }
            setShares(cur.id, sharesOf(cur.id).map((x) => (x.email === row.email && !x.mail ? { ...x, revoked: true } : x)));
          },
          onClose: () => {
            if (!weekly || !root.isConnected || !root.contains(from)) return;
            paint();
            if (document.activeElement === document.body) root.querySelector(".rp-hacts [data-rp=send]")?.focus({ preventScroll: true });
          },
        });
      };
      /* Send via email: the one Share dialog with a Subject line. Signed in, Send email posts the report to the mail
         service; on the sample account nothing leaves the device and the toast says so */
      const openSend = (from) => {
        if (!SG.share || typeof SG.share.open !== "function") return;
        if (!persist({}, { quiet: true })) return;
        model = reportModel(cur);
        const live = sendOn(), lab = R().label(cur), max = R().SEND_MAX;
        const team = mates(), weekly = (cur.send && cur.send.to) || [];
        const known = new Map(team.map((x) => [x.email, x]));
        const groups = [team.length ? { id: "team", label: "Teammates", people: team.map(({ uid, ...x }) => x) } : null,
          weekly.length ? { id: "weekly", label: "Weekly email recipients", people: weekly.map((e) => ({ email: e, name: (known.get(e) || {}).name || "", org: "" })) } : null].filter(Boolean);
        const iso = (t) => new Date(Number.isFinite(t) ? t : Date.now()).toISOString();
        let said = "";
        const share = SG.share.open({
          kind: "report", title: "Send via email", from,
          submitLabel: "Send email", moreLabel: "Send to more people", noteLabel: "Intro note", hideCopyLink: true,
          suggest: () => groups,
          directory: () => [...team.map(({ uid, ...x }) => x), ...weekly.filter((e) => !known.has(e)).map((e) => ({ email: e, name: "", org: "" }))],
          recipients: () => sharesOf(cur.id).filter((x) => x.mail).map((x) => ({ id: `${x.email}:${x.at}`, name: x.name || "", email: x.email, status: SENT_AS[x.mail] || "unsent", at: iso(x.at), noLink: true })),
          toast: () => said,
          onSend: async (p) => {
            if (p.people.length > max) return { error: `Choose up to ${max} recipients.` };
            if (p.people.some((x) => x.email.length > 160)) return { error: "Email addresses must be 160 characters or fewer." };
            if (!persist({}, { quiet: true })) return { error: "Could not save the report." };
            model = reportModel(cur);
            const field = share.el.querySelector("[data-rp-subject]");
            const subject = cut(field && field.value, 200) || model.title;
            const count = n(p.people.length, "recipient");
            const log = (status) => setShares(cur.id, [...sharesOf(cur.id), ...p.people.map((x) => ({ email: x.email, name: x.name || "", note: p.note, at: Date.now(), mail: status(x.email.toLowerCase()) }))]);
            if (!live) {
              /* the sample account: nothing is emailed, and the log says so */
              log(() => "preview");
              said = `Preview only: no email was sent. Sign in to send to ${count}`;
              return;
            }
            const res = await SG.platform.post(`/me/org-mail/reports/${encodeURIComponent(cur.id)}/send`, {
              recipients: p.people.map((x) => ({ email: x.email, name: x.name || (known.get(x.email) || {}).name || null, user_id: (known.get(x.email) || {}).uid || null })),
              subject, note: cut(p.note, 4000), title: cut(model.title || lab.what, 300), kind: KIND_OUT[cur.kind] || "custom",
              statement: cut(model.statement.text, 4000), bills: mailBills(model),
            });
            if (res.error === "feature_not_entitled") return { error: "Sending reports by email is not part of this plan." };
            if (!res.ok) return { error: C().mailError(res) };
            const out = C().mailOutcome(res.body);
            /* nothing left StateGov: the dialog stays open and says why, and nothing is logged as sent */
            if (!out.sent) return { error: out.test ? "Email is in test mode for this account, so nothing was sent." : `No email was sent. ${C().mailNot(out) || "Try again."}` };
            const by = new Map(out.not.map((x) => [x.email.toLowerCase(), x.status]));
            log((email) => by.get(email) || "sent");
            said = out.sent === out.total ? `Sent to ${n(out.sent, "recipient")}` : `Sent to ${out.sent} of ${n(out.total, "recipient")}. Not sent: ${C().mailNot(out)}`;
          },
        });
        /* Subject sits between People and the note, filled from the report's title */
        const note = share.el.querySelector("[data-share-f=note]"), sid = `${share.el.querySelector(".share").id}-subject`;
        const subjectField = `<div class="share-f"><label class="sg-form-l" for="${sid}">Subject</label><input class="sg-input rp-send-subject" type="text" id="${sid}" maxlength="200" autocomplete="off" data-rp-subject value="${esc(model.title || lab.text)}"></div>`;
        if (note) note.closest(".share-f").insertAdjacentHTML("beforebegin", subjectField);
        if (!live) C().shareFlag(share);
        return share;
      };
      /* Copy public link: one read-only copy of the report as it reads now, at report.html?t=... (the token rides in the
         query, so a mail gateway that rewrites links keeps it). The platform makes that copy when it mails a report, so
         the link is mailed to the reader's own address and copied here; it works with Constant Contact connected too */
      let linking = false;
      const publicLink = async (from) => {
        if (linking) return;
        if (!persist({}, { quiet: true })) return;
        const me = SG.account || {};
        if (!sendOn() || !me.email) { ui.toast("Sign in to make a public link.", { icon: "x", from }); return; }
        linking = true;
        try {
          model = reportModel(cur);
          const lab = R().label(cur);
          const res = await SG.platform.post(`/me/org-mail/reports/${encodeURIComponent(cur.id)}/send`, {
            recipients: [{ email: me.email, name: me.name || null, user_id: me.id || null }],
            subject: cut(`Public link: ${model.title || lab.what}`, 200), title: cut(model.title || lab.what, 300), kind: KIND_OUT[cur.kind] || "custom",
            statement: cut(model.statement.text, 4000), bills: mailBills(model),
          });
          if (res.error === "feature_not_entitled") return;
          const url = res.ok && res.body && typeof res.body.report_url === "string" ? res.body.report_url : "";
          if (!/^https?:\/\/[^\s"<>]+\/report\.html\?t=[A-Za-z0-9._~-]{8,400}$/.test(url)) {
            ui.toast(res.ok ? "The link did not come back. Try again." : C().mailError(res), { icon: "x", from });
            return;
          }
          const status = ((res.body.results || [])[0] || {}).status || "sent";
          setShares(cur.id, [...sharesOf(cur.id), { email: me.email, name: me.name || "", note: "", at: Date.now(), mail: status === "dry_run" ? "sent" : status, link: true }]);
          const ok = await copyText(url);
          ui.toast(ok ? "Public link copied" : `Copy did not work here. The link: ${url}`, { icon: ok ? "check" : "x", from, src: ["setting:report"] });
        } finally { linking = false; }
      };
      /* the Constant Contact draft lives on the approved team copy, in the rail */
      const ccDraft = (from) => {
        const slot = root.querySelector("[data-rs-slot]");
        const make = slot && slot.querySelector('[data-rs="cc-open"]:not([disabled])');
        const strip = slot && slot.querySelector(".rs");
        if (make) { make.scrollIntoView({ block: "center" }); make.click(); return; }
        if (strip) {
          strip.scrollIntoView({ block: "center" });
          strip.querySelector("[data-rs]:not([disabled])")?.focus({ preventScroll: true });
        }
        ui.toast("Save and approve the team copy, then make its Constant Contact draft.", { icon: "check", from });
      };
      const openMenu = (t, label, items) => {
        const pop = ui.popover(t, menuHtml(label, items), { label, align: "end", focus: ".sg-menu-i", onClose: () => t.setAttribute("aria-expanded", "false") });
        t.setAttribute("aria-expanded", "true");
        pop.panel.addEventListener("click", (ev) => {
          const b = ev.target.closest("[data-rp]");
          if (!b) return;
          ui.closeLayer(pop);
          onClick(null, { t, what: b.getAttribute("data-rp") });
        });
      };
      /* W105D (#103): a change to the watch lists. One list is the old single scope (its own notes); two or more, or
         all, use the general notes, and a list's notes are remembered before they leave the report */
      const setScope = (patch) => {
        pendingScope = null;
        const one = patch.scopes && patch.scopes.length ? null : R().scope(patch.scope);
        const noteScope = one ? one.id : "all";
        editing = null;
        if (noteScope !== cur.noteScope) SG.store.clientNotes.remember(cur.noteScope, cur.notes);
        if (!shape({ ...patch, noteScope, notes: noteScope === cur.noteScope ? cur.notes : {} })) paint();
      };
      /* the ids a ticked or unticked box leaves, or null when the box cannot change (the last list, All unticked) */
      const scopeOf = (t) => {
        const r = R(), all = r.scopes().map((s) => s.id), kind = t.dataset.rpScope;
        if (kind === "all") return t.checked ? "all" : null;
        if (kind === "every") return t.checked ? "every" : "all";
        const set = new Set(cur.scope === "every" ? [] : r.pick(cur) || all);
        if (t.checked) set.add(t.dataset.val); else set.delete(t.dataset.val);
        return set.size ? [...set] : null;
      };
      const pickScope = (t) => {
        const next = scopeOf(t);
        if (next === null) { t.checked = !t.checked; mixedMarks(t.closest(".rp-scope-l")); return false; }
        setScope(next === "all" ? { scope: "all", scopes: [] } : R().scopePatch(next));
        return true;
      };
      const openScope = (t) => {
        const body = () => `<fieldset class="rp-scope-fs rp-scope-fs--pop"><legend class="rp-lab" data-ui>Watch lists</legend>${scopeChecks(model)}</fieldset>`;
        const pop = ui.popover(t, `<div class="rp-scope-pop">${body()}</div>`, { label: "Watch lists in the report", align: "start", focus: "input:checked:not(:disabled), input",
          onClose: () => { const x = root.querySelector("[data-rp=scope]"); x?.setAttribute("aria-expanded", "false"); x?.focus({ preventScroll: true }); } });
        t.setAttribute("aria-expanded", "true");
        const box = pop.panel.querySelector(".rp-scope-pop");
        mixedMarks(box);
        pop.panel.addEventListener("change", (ev) => {
          const x = ev.target.closest && ev.target.closest("[data-rp-scope]");
          if (!x || !pickScope(x)) return;
          /* the report behind has repainted; the boxes follow, and focus stays on the same box */
          const kind = x.dataset.rpScope, val = x.dataset.val;
          box.innerHTML = body();
          mixedMarks(box);
          pop.prev = root.querySelector("[data-rp=scope]") || pop.prev;
          pop.prev?.setAttribute("aria-expanded", "true");
          box.querySelector(`[data-rp-scope="${CSS.escape(kind)}"][data-val="${CSS.escape(val)}"]`)?.focus({ preventScroll: true });
        });
      };
      /* W105D (#104): Position and Priority at the row. Each pick saves at once through the Bills lane; the report
         repaints behind (a bill grouped by position moves to its group) and the picker stays open for the other one */
      const ppHtml = (key) => {
        const r = R(), BB = SG.lane.bills, pos = r.position(key), pri = r.priority(key), on = pos.none ? "" : pos.text;
        const stances = !on || r.STANCES.includes(on) ? r.STANCES : [...r.STANCES, on];
        const chip = (grp, val, label, pressed, o = {}) => `<button type="button" class="sg-chip rp-pp-c${pressed ? " sg-chip--on" : ""}${o.cls ? " " + o.cls : ""}" data-rp-pp="${grp}" data-val="${esc(val)}" ` +
          `aria-pressed="${pressed}"${o.disabled ? " disabled" : ""} data-ui>${pressed ? ui.icon("check") : ""}${esc(label)}</button>`;
        const id = esc(String(key).split(":")[1] || key);
        return `<div class="rp-pp" data-rp-pp-key="${esc(key)}">` +
          `<div class="rp-pp-g" role="group" aria-labelledby="rp-pp-pos"><p class="rp-lab rp-pp-l" id="rp-pp-pos" data-ui>Position on ${id}</p><div class="rp-pp-cs">` +
          stances.map((x) => chip("action", x, x, x === on)).join("") + chip("action", "", "Clear", false, { cls: "rp-pp-x", disabled: !on }) + `</div></div>` +
          `<div class="rp-pp-g" role="group" aria-labelledby="rp-pp-pri"><p class="rp-lab rp-pp-l" id="rp-pp-pri" data-ui>Priority</p><div class="rp-pp-cs">` +
          (BB.PRIORITIES || []).map((x) => chip("priority", x.value, x.label, x.value === pri.v)).join("") + chip("priority", "", "Clear", false, { cls: "rp-pp-x", disabled: !pri.v }) + `</div></div></div>`;
      };
      const openPP = (t) => {
        const key = t.dataset.key, col = t.dataset.col;
        if (!key || !R().canSet()) return;
        const sel = (k) => `[data-rp=pp][data-key="${CSS.escape(key)}"][data-col="${k}"]`;
        const pop = ui.popover(t, ppHtml(key), { label: `Position and priority on ${key.split(":")[1] || key}`, align: "start",
          focus: `[data-rp-pp="${col === "priority" ? "priority" : "action"}"][aria-pressed=true], [data-rp-pp="${col === "priority" ? "priority" : "action"}"]`,
          onClose: () => { root.querySelectorAll("[data-rp=pp][aria-expanded=true]").forEach((x) => x.setAttribute("aria-expanded", "false")); root.querySelector(sel(col))?.focus({ preventScroll: true }); } });
        t.setAttribute("aria-expanded", "true");
        pop.panel.addEventListener("click", (ev) => {
          const b = ev.target.closest && ev.target.closest("[data-rp-pp]");
          if (!b || b.disabled) return;
          const grp = b.dataset.rpPp, val = b.dataset.val;
          const was = grp === "action" ? R().position(key) : R().priority(key);
          const again = grp === "action" ? !was.none && was.text === val : was.v === val;
          /* the pressed one again clears it, as the Bills pills do */
          if (grp === "action") R().setPosition(key, again ? null : val || null);
          else R().setPriority(key, again ? "" : val);
          const inner = pop.panel.querySelector(".rp-pp");
          if (inner) inner.outerHTML = ppHtml(key);
          pop.prev = root.querySelector(sel(col)) || pop.prev;
          pop.prev?.setAttribute("aria-expanded", "true");
          (pop.panel.querySelector(`[data-rp-pp="${grp}"][data-val="${CSS.escape(again ? "" : val)}"]:not(:disabled)`) || pop.panel.querySelector(`[data-rp-pp="${grp}"]`))?.focus({ preventScroll: true });
        });
      };
      const onClick = async (e, over) => {
        const t = over ? over.t : e.target.closest && e.target.closest("[data-rp]");
        if (!t || (!over && !root.contains(t))) return;
        const what = over ? over.what : t.getAttribute("data-rp");
        /* an action saves what typing holds first */
        flush();
        if (what === "export") { openMenu(t, "Export the report", exportItems()); return; }
        if (what === "send") { openMenu(t, "Send and share the report", sendItems(cur)); return; }
        if (what === "customize") { openCust(); return; }
        if (what === "scope") { openScope(t); return; }
        if (what === "pp") { openPP(t); return; }
        if (what === "cust-done") { closeCust(); return; }
        if (what === "public-link") { publicLink(t); return; }
        if (what === "cc") { ccDraft(t); return; }
        if (what === "save" && !cur.id && !["weekly", "brief"].includes(cur.kind)) {
          if (persist({})) ui.toast("Report saved", { icon: "check", from: t, src: ["setting:report"] });
          return;
        }
        if (what === "save" || what === "edition") {
          if ((!SG.canWrite() && !cur.member) || t.disabled) return;
          if (pendingScope) { ui.toast("Wait for the watch lists to load."); return; }
          t.disabled = true;
          try {
            const dated = await R().saveEdition(reportModel(cur));
            if (!gone) SG.go("#/reports/" + dated.id);
          } catch (err) { ui.toast(err.message || "The report could not be saved.", { icon: "x" }); }
          finally { t.disabled = false; }
          return;
        }
        if (what === "markdown") {
          keep();
          model = reportModel(cur);
          const ok = await copyText(markdown(model));
          ui.toast(ok ? "Markdown copied" : "Copy did not work here. Use Download .html instead.", { icon: ok ? "check" : "x", from: t, src: ["setting:report"] });
          return;
        }
        if (what === "dup") {
          if (!persist({}, { quiet: true })) return;
          const copy = R().duplicate(cur.id);
          if (copy) { ui.toast(`Duplicated. ${R().label(copy).text}`, { icon: "check", persist: true, src: ["setting:report"] }); location.hash = `#/reports/${encodeURIComponent(copy.id)}`; }
          return;
        }
        if (what === "del") {
          held = null; gone = true;
          const out = cur.id ? R().remove(cur.id) : null;
          location.hash = "#/reports";
          if (out) ui.toast("Report deleted", { icon: "check", persist: true, undo: () => { R().restore(out); location.hash = `#/reports/${encodeURIComponent(out.id)}`; }, src: ["setting:report"] });
          return;
        }
        if (what === "share") { openShare(t); return; }
        if (what === "send-email") {
          /* the organization's members answer once per visit; the dialog waits for them so Teammates is whole */
          const W = WS();
          if (W && W.loadMembers && !mates().length) await Promise.resolve(W.loadMembers()).catch(() => null);
          if (root.isConnected) openSend(t);
          return;
        }
        if (what === "more") { openMenu(t, "More report actions", moreItems(cur, viewPref())); return; }
        if (what === "kind" && t.getAttribute("data-val")) { const k = t.getAttribute("data-val"); if (k !== cur.kind) shape({ kind: k, group: "" }); return; }
        if (what === "view" && t.getAttribute("data-val")) { view = t.getAttribute("data-val"); paint(); return; }
        if (what === "needs-action") { shape({ pri: cur.pri === "action" ? "all" : "action" }); return; }
        if (what === "schedule") {
          if (small) { openCust("[data-rp-send-on]"); return; }
          if (!viewPref().panel) { setView({ panel: true }); paint(); }
          root.querySelector("[data-rp-send-on]")?.focus();
          return;
        }
        if (what === "shape") {
          if (small) { openCust(); return; }
          if (!viewPref().panel) { setView({ panel: true }); paint(); }
          root.querySelector("#rp-shape [data-rp=panel]")?.focus();
          return;
        }
        if (what === "panel") { setView({ panel: !viewPref().panel }); paint(); const f = root.querySelector(viewPref().panel ? "#rp-shape [data-rp=panel]" : "[data-rp=more]"); if (f) f.focus({ preventScroll: true }); return; }
        if (what === "full") { setView({ full: !viewPref().full }); chrome(); paint(); return; }
        if (what === "print") { keep(); window.print(); return; }
        if (what === "copy") {
          keep();
          model = reportModel(cur);
          const mm = reportMail(model);
          const ok = await copyHtml(mm.body, R().plain(model));
          ui.toast(ok ? "Email copied" : "Copy did not work here. Use Download .html instead.", { icon: ok ? "check" : "x", from: t, src: ["setting:report"] });
          return;
        }
        if (what === "download") {
          keep();
          model = reportModel(cur);
          save(new Blob([reportMail(model).doc], { type: "text/html" }), R().fileName(model));
          ui.toast(`Downloaded ${R().fileName(model)}`, { icon: "check", from: t, src: ["setting:report"] });
          return;
        }
        if (what === "word") {
          keep();
          model = reportModel(cur);
          const name = R().fileName(model, "docx");
          save(await R().word(model), name);
          ui.toast(`Downloaded ${name}`, { icon: "check", from: t, src: ["setting:report"] });
          return;
        }
        if (what === "send-preview") {
          persist({}, { quiet: true });
          const res = await SG.platform.get(`/me/org-mail/reports/${encodeURIComponent(cur.id)}/preview`);
          if (res.error === "feature_not_entitled") return;
          if (!res.ok || !res.body) { ui.toast("The preview did not load. It needs your account to have this report, so try again in a moment.", { icon: "x", from: t }); return; }
          const w = window.open("", "_blank");
          if (w) { w.document.open(); w.document.write(res.body.html); w.document.close(); }
          else ui.toast("Your browser blocked the preview window.", { icon: "x", from: t });
          return;
        }
        if (what === "mark-sent") {
          /* the next brief starts from today; this one keeps the day it covers, so the page does not empty */
          const ls = R().markSent(R().sentKey(cur));
          shape({ look: "custom", since: cur.since });
          ui.toast(`Marked sent ${R().date(ls.d)}`, { icon: "check", from: root.querySelector("[data-rp=mark-sent]") || t, src: ["setting:brief-sent"] });
          return;
        }
        if (what === "stmt-reset") { shape({ statement: null }); return; }
        if (what === "inc-all") { shape({ drop: [] }); return; }
        if (what === "note") { editing = t.getAttribute("data-key"); paint(); if (ta()) ta().focus(); return; }
        if (what === "impact") { editingImpact = t.getAttribute("data-key"); paint(); const x = root.querySelector("[data-rp-impact]"); if (x) x.focus(); return; }
        if (what === "impact-done") {
          const x = root.querySelector("[data-rp-impact]");
          if (x && !persist(R().impactPatch(cur, x.getAttribute("data-rp-impact"), x.value), { quiet: true })) return;
          editingImpact = null; paint(); return;
        }
        if (what === "note-done") {
          const x = ta();
          if (x && x.value !== x.defaultValue &&
              !persist({}, { quiet: true, note: { key: x.dataset.rpNote, text: x.value } })) return;
          const key = editing;
          editing = null;
          paint();
          root.querySelector(`[data-rp="note"][data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
        }
      };
      const onInput = (e) => {
        const t = e.target;
        if (t.matches("[data-rp-stmt]")) {
          /* the paper follows the key at once; the save waits for a pause */
          cur = R().norm({ ...cur, statement: t.value });
          hold({ statement: t.value });
          model = reportModel(cur);
          const d = root.querySelector(".rp-doc");
          if (d) {
            const old = d.querySelector(".rp-stmt"), html = stmtHtml(model);
            if (old) { if (html) old.outerHTML = html; else old.remove(); } else if (html) d.querySelector(".rp-sub").insertAdjacentHTML("afterend", html);
          }
          if (view === "email") fillMail();
        } else if (t.matches("[data-rp-note]")) hold({}, { key: t.dataset.rpNote, text: t.value });
        else if (t.matches("[data-rp-impact]")) hold(R().impactPatch(cur, t.getAttribute("data-rp-impact"), t.value));
      };
      const onBlur = (e) => { if (e.target.matches && e.target.matches("[data-rp-stmt], [data-rp-note], [data-rp-impact]")) flush(); };
      const onChange = (e) => {
        const t = e.target;
        if (t.matches("[data-rp-scope]")) pickScope(t);
        else if (t.matches('[data-rp-sel="noteScope"]')) {
          const scope = cur.scope;
          const noteScope = t.value;
          editing = null;
          if (noteScope !== cur.noteScope) {
            // Preserve notes from reports saved before scoped storage existed.
            SG.store.clientNotes.remember(cur.noteScope, cur.notes);
          }
          if (!shape({ scope, noteScope, notes: noteScope === cur.noteScope ? cur.notes : {} })) paint();
        } else if (t.matches('[data-rp-sel="kind"]')) shape({ kind: t.value, group: "" });
        else if (t.matches("[data-rp-sel]")) shape({ [t.getAttribute("data-rp-sel")]: t.value });
        else if (t.matches("[data-rp-col]")) shape(R().colsPatch(cur, t.getAttribute("data-rp-col")));
        else if (t.matches("[data-rp-sum]")) shape({ summary: t.checked });
        else if (t.matches("[data-rp-once]")) shape({ once: t.checked });
        else if (t.matches("[data-rp-rel]")) shape({ newRel: t.checked });
        else if (t.matches("[data-rp-add]") && t.value) {
          const k = t.getAttribute("data-rp-add"), l = C().list(t.value), id = k.split(":")[1] || k;
          keep();
          if (l && C().setMembership(l.id, k, true)) C().notifyAdded(l, k, { toast: ui.toast(`Added ${id} to ${l.name}`, { icon: "check", from: t, src: ids(l.src) }) });
          paint();
        }
        else if (t.matches("[data-rp-sec]")) shape(R().secPatch(cur, t.getAttribute("data-rp-sec")));
        else if (t.matches("[data-rp-inc]")) shape(R().dropPatch(cur, t.getAttribute("data-rp-inc"), !t.checked));
        else if (t.matches("[data-rp-send-on]")) persist({ send: { ...cur.send, on: t.checked, title: R().label(cur).name } });
        else if (t.matches("[data-rp-send]")) {
          const k = t.getAttribute("data-rp-send");
          persist({ send: { ...cur.send, [k]: k === "day" ? Number(t.value) : t.value, title: R().label(cur).name } });
        }
        else if (t.matches("[data-rp-since]") && /^\d{4}-\d{2}-\d{2}$/.test(t.value)) shape({ since: t.value > R().today() ? R().today() : t.value });
      };
      const before = () => {
        model = reportModel(cur);
        root.querySelector(".rp-paper").innerHTML = doc(model);
        root.querySelectorAll(".rp-doc a[data-pub]").forEach(a => { a.href = a.dataset.pub; });
      };
      const after = () => paint();
      const onResize = () => {
        chrome();
        if (narrow() !== small) { small = narrow(); if (!small) custOpen = false; paint(); }
      };
      root.addEventListener("click", onClick);
      root.addEventListener("input", onInput);
      root.addEventListener("change", onChange);
      root.addEventListener("focusout", onBlur);
      document.addEventListener("visibilitychange", onHide);
      window.addEventListener("pagehide", flushOut);
      window.addEventListener("beforeunload", flushOut);
      window.addEventListener("beforeprint", before);
      window.addEventListener("afterprint", after);
      window.addEventListener("resize", onResize);
      const resolvePending = () => {
        if (!pendingScope) return;
        const next = R().norm({ ...cur, scope: pendingScope.scope, scopes: pendingScope.scopes,
          ...(pendingScope.noteScope ? { noteScope: pendingScope.noteScope } : {}),
          ...(pendingScope.notes ? { notes: pendingScope.notes } : {}) });
        if (!next.lost || (next.scopes || []).length > (cur.scopes || []).length) {
          cur = next;
          pendingScope = trackPending(pendingScope, cur);
        }
      };
      /* the account's copy arrived, or the branding changed elsewhere: read it again (never while a note is open) */
      const onReports = (p) => {
        if (!p || p.quiet || editing || editingImpact) return;
        if (p.from === "sync") flush();
        if (p.from === "sync" && cur.id) { const got = R().get(cur.id); if (!got) { location.replace("#/reports"); return; } cur = R().norm(got); pendingScope = trackPending(got, cur); }
        if (p.from === "sync" || p.what === "brand") paint();
      };
      const offs = [SG.on("desk", () => { if (cur.committee && !editing && !editingImpact) paint(); }), SG.on("reports", onReports), SG.on("college", () => { resolvePending(); if (!editing && !editingImpact) paint(); }), SG.on("bills:review", () => { if (!editing && !editingImpact) paint(); }), SG.on("report-share:cc", () => { if (!editing && !editingImpact) paint(); })];
      return {
        title: "Reports", tab: "reports",
        cleanup() {
          leaving = true; flushOut(); gone = true; clearTimeout(heldT);
          editing = null; editingImpact = null; view = "page";
          root.removeEventListener("click", onClick); root.removeEventListener("input", onInput); root.removeEventListener("change", onChange);
          root.removeEventListener("focusout", onBlur); document.removeEventListener("visibilitychange", onHide);
          window.removeEventListener("pagehide", flushOut); window.removeEventListener("beforeunload", flushOut);
          window.removeEventListener("beforeprint", before); window.removeEventListener("afterprint", after); window.removeEventListener("resize", onResize);
          offs.forEach((off) => { try { off(); } catch (e) { /* gone */ } });
        },
      };
    },
  });

  /* ================= #/reports: the saved reports ================= */
  const templates = [
    ["brief", "Weekly / Friday Brief", "Since last sent: decisions, changes and next week’s calendar.", "brief"],
    ["list&needsAction=1", "Needs Action Report", "Top or High priority, or on an upcoming committee agenda.", "action"],
    ["list", "Full Watch List Status", "Every bill on the watch list, grouped by position.", "status"],
    ["session", "Session Summary", "Session outcomes, enacted acts and effective dates.", "session"],
  ];
  /* each starter's page in miniature, drawn in the report's own paper tones (the --rp-* tokens): what the first page of
     that report looks like, so the four read apart at a glance */
  const sk = (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" class="rp-sk-${c}"/>`;
  const skRows = (y0, n, step, row) => Array.from({ length: n }, (_, i) => row(y0 + i * step, i)).join("");
  const SKETCH = {
    /* the brief: a statement, three tallies, then what moved, each with its day */
    brief: () => sk(52, 30, 74, 2, "ink2") + sk(52, 35, 70, 2, "ink2") + sk(52, 40, 44, 2, "ink2") +
      sk(52, 48, 96, 1, "rule") + [0, 1, 2].map((i) => sk(52 + i * 26, 53, 10, 7, i === 1 ? "law" : "ink") + sk(52 + i * 26, 62, 18, 1.5, "ink3")).join("") +
      sk(52, 70, 96, 1.5, "ink") + skRows(76, 4, 9, (y) => sk(52, y, 9, 2, "acc") + sk(66, y, 60, 2, "ink2") + sk(66, y + 4, 40, 1.5, "ink3") + sk(52, y + 7.5, 96, 0.75, "rule")),
    /* Needs action: one priority list, a mark beside each bill */
    action: () => sk(52, 30, 84, 2, "ink2") + sk(52, 35, 52, 2, "ink2") +
      sk(52, 44, 30, 3, "ink") + sk(52, 49, 96, 1.5, "ink") +
      skRows(54, 5, 10, (y, i) => sk(52, y + 0.5, 3, 3, i < 2 ? "died" : "acc") + sk(59, y, 14, 2.5, "ink") + sk(76, y, 64, 2, "ink2") + sk(76, y + 4, 44, 1.5, "ink3") + sk(52, y + 8, 96, 0.75, "rule")),
    /* the full list: a table, column heads over hairline rows */
    status: () => sk(52, 30, 80, 2, "ink2") +
      [[52, 14], [72, 34], [112, 18], [134, 14]].map(([x, w]) => sk(x, 40, w * 0.7, 1.5, "ink3")).join("") + sk(52, 44, 96, 1.5, "ink") +
      skRows(48, 7, 7.5, (y, i) => sk(52, y, 12, 2, "ink") + sk(72, y, 34 - (i % 3) * 6, 2, "ink2") + sk(112, y, 16, 2, i % 3 === 0 ? "law" : "ink3") + sk(134, y, 12, 2, "ink3") + sk(52, y + 5, 96, 0.75, "rule")),
    /* the session: the big outcome counts, then what became law and what did not */
    session: () => sk(52, 30, 78, 2, "ink2") + sk(52, 35, 60, 2, "ink2") +
      sk(52, 42, 16, 11, "law") + sk(52, 55, 20, 1.5, "ink3") + sk(80, 42, 12, 11, "died") + sk(80, 55, 20, 1.5, "ink3") + sk(108, 42, 12, 11, "ink") + sk(108, 55, 18, 1.5, "ink3") +
      sk(52, 63, 30, 3, "ink") + sk(52, 68, 96, 1.5, "ink") + skRows(72, 2, 8, (y) => sk(52, y, 12, 2, "law") + sk(68, y, 56, 2, "ink2") + sk(52, y + 5.5, 96, 0.75, "rule")) +
      sk(52, 91, 34, 3, "ink") + sk(52, 96, 96, 1.5, "ink") + skRows(100, 2, 8, (y) => sk(52, y, 12, 2, "died") + sk(68, y, 50, 2, "ink2") + sk(52, y + 5.5, 96, 0.75, "rule")),
  };
  /* a letter page on the desk mat: the organization's accent across the top, its masthead, kicker and title, then the body */
  const sketch = (kind) => `<svg class="rp-start-sk" viewBox="0 0 200 120" preserveAspectRatio="xMidYMin slice" aria-hidden="true" focusable="false">` +
    `<rect x="40" y="8" width="120" height="124" class="rp-sk-page"/>` + sk(40, 8, 120, 2.5, "acc") +
    sk(52, 16, 22, 2.5, "ink") + sk(52, 21, 30, 1.5, "ink3") + sk(52, 24.5, 64, 3.5, "ink") + SKETCH[kind]() + `</svg>`;
  /* the desk's weekly bill report rides beside Branding for every seat but an organization (a university system) */
  /* W106F: copies that differ only in id and time (an earlier build saved a new untitled report on every visit) fold
     under the newest one, on screen only. Storage keeps every copy, and each can still be opened or deleted. A copy with
     any writing, a left-out bill, a schedule, a recipient log or a team copy never folds */
  const stable = (v) => (Array.isArray(v) ? `[${v.map(stable).join(",")}]` : v && typeof v === "object"
    ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}` : JSON.stringify(v === undefined ? null : v));
  const bare = (x) => {
    const has = (o) => !!o && typeof o === "object" && Object.keys(o).length > 0;
    const team = (() => { try { const T = Team(); return !!(T && typeof T.linked === "function" && T.linked(x.id)); } catch (e) { return false; } })();
    return !x.edition && !x.name && x.statement == null && !has(x.notes) && !has(x.impact) && !(Array.isArray(x.drop) && x.drop.length) &&
      !(x.send && (x.send.on || (Array.isArray(x.send.to) && x.send.to.length))) && !sharesOf(x.id).length && !team;
  };
  const fold = (saved) => {
    const out = [], by = new Map();
    for (const x of saved) {
      if (!bare(x)) { out.push({ x, twins: [] }); continue; }
      const { id, created, at, ...rest } = x, k = stable(rest);
      const g = by.get(k);
      if (g) g.twins.push(x); else { const ng = { x, twins: [] }; by.set(k, ng); out.push(ng); }
    }
    return out;
  };
  const listPage = () => {
    const r = R(), saved = r.saved(), b = r.brand();
    const row = (x, twins = []) => {
      const l = r.label(x), count = x.edition ? x.edition.count : r.model(x).included;
      return `<li class="rp-row"><a class="rp-row-a" href="#/reports/${esc(x.id)}" data-src="setting:report"><span class="rp-row-k">${esc(l.kind)}</span>` +
        `<span class="rp-row-n">${esc(l.what)}</span><span class="rp-row-w">${esc(l.when)}</span></a>` +
        `<p class="rp-row-m" data-src="setting:report">${esc([when(x.at) ? `${x.edition ? "Saved" : "Changed"} ${when(x.edition ? x.created : x.at)}` : "", n(count, "bill")].filter(Boolean).join(" · "))}</p>` +
        (!SG.canWrite() ? "" : `<div class="rp-row-x">${ui.button("Rename", { kind: "quiet", size: "s", attrs: `data-rl="rename" data-id="${esc(x.id)}" aria-label="Rename ${esc(l.text)}"` })}${x.edition ? "" : ui.button("Duplicate", { kind: "quiet", size: "s", attrs: `data-rl="dup" data-id="${esc(x.id)}" aria-label="Duplicate ${esc(l.text)}"` })}` +
        ui.button("Delete", { kind: "quiet", size: "s", attrs: `data-rl="del" data-id="${esc(x.id)}" aria-label="Delete ${esc(l.text)}"` }) + `</div>`) +
        (twins.length ? `<details class="rp-dups" data-rl-dups="${twins.length}"><summary class="rp-dups-s" data-ui>${esc(n(twins.length, "identical copy", "identical copies"))}${ui.icon("chev", "rp-dups-i")}</summary>` +
          `<ol class="rp-rows rp-rows--dups">${twins.map((t) => row(t)).join("")}</ol></details>` : "") + `</li>`;
    };
    /* The four templates lead. Saved reports follow. */
    return ui.page({
      title: "Reports", titleAttrs: "data-nav-title", flag: b.demo ? "demo" : null, cls: "rp rp-home", attrs: "data-mark-scope",
      actions: (SG.workspace?.isOrg() && SG.canWrite() && SG.lane.desk?.live() ?
        ui.button("Weekly committee report", { kind: "secondary", size: "s", icon: "report", href: "#/reports/new?kind=weekly&committee=1" }) +
        ui.button("Meeting actions", { kind: "secondary", size: "s", icon: "doc", href: "#/reports/meeting/actions" }) : "") +
        (SG.lane.desk?.live() && SG.lane.desk.sections().length ?
        ui.button("Section sheet", { kind: "secondary", size: "s", icon: "doc", href: "#/reports/sections/weekly" }) : "") +
        ui.button("Branding", { kind: "secondary", size: "s", icon: "settings", href: "#/report-branding" }),
      body: (!SG.canWrite() ? "" : ui.section({ title: "Start a report", cls: "rp-sec", body: `<ul class="rp-starts" style="${accVars(b)}">` +
        templates.map(([query, title, description, kind]) => `<li><a class="rp-start-card" href="#/reports/new?kind=${esc(query)}" data-kind="${kind}" data-ui>` +
          `<span class="rp-start-fig">${sketch(kind)}</span><span class="rp-start-x"><span class="rp-start-t">${esc(ui.keepLast(title))}</span>` +
          `<span class="rp-start-d">${esc(description)}</span><span class="rp-start-go" aria-hidden="true">Start${ui.icon("back", "rp-start-gi")}</span></span></a></li>`).join("") + `</ul>` })) +
        ui.section({ title: "Saved reports", cls: "rp-sec", body: saved.length ? `<ol class="rp-rows">${fold(saved).map((g) => row(g.x, g.twins)).join("")}</ol>`
          : ui.empty({ icon: "report", title: "No saved reports yet", action: SG.canWrite() ? { label: "Start a weekly brief", href: "#/reports/new?kind=brief", icon: "plus" } : null }) }),
    });
  };
  SG.surface("reports", {
    routes: ["/reports"],
    render(route, root) {
      if (!C() || !C().ready() || !R()) return missing(root, "Reports");
      if (SG.shell && SG.shell.back) SG.shell.back("#/today");
      const paint = () => { root.innerHTML = listPage(); ui.wire && ui.wire(root); };
      paint();
      const onClick = (e) => {
        const t = e.target.closest && e.target.closest("[data-rl]");
        if (!t) return;
        const id = t.getAttribute("data-id");
        if (!SG.canWrite()) return;
        if (t.getAttribute("data-rl") === "rename") {
          const record = R().get(id);
          if (!record) return;
          const input = `<form class="cd-sheet"><label class="rp-fl"><span class="rp-lab" data-ui>Report name</span><input class="sg-input" required maxlength="160" value="${esc(record.name || R().label(record).what)}"></label>` +
            '<button type="submit" class="sg-btn sg-btn--primary sg-btn--s" data-ui>Save name</button></form>';
          const sheet = ui.sheet(input, { title: "Rename report", from: t, dialog: true, focus: "input" });
          const field = sheet.panel.querySelector("input");
          field.select();
          sheet.panel.querySelector("form").addEventListener("submit", (ev) => {
            ev.preventDefault();
            const name = field.value.trim(), latest = R().get(id);
            if (!name || !latest || !SG.canWrite()) return;
            if (R().save({ ...latest, name })) sheet.close();
            else ui.toast("The report name could not be saved.");
          });
        }
        if (t.getAttribute("data-rl") === "dup") { const r = R().duplicate(id); if (r) ui.toast(`Duplicated. ${R().label(r).text}`, { icon: "check", src: ["setting:report"] }); }
        if (t.getAttribute("data-rl") === "del") { const gone = R().remove(id); if (gone) ui.toast("Report deleted", { icon: "check", undo: () => R().restore(gone), src: ["setting:report"] }); }
      };
      root.addEventListener("click", onClick);
      const offDesk = SG.on("desk", paint);
      const off = SG.on("reports", () => paint());
      return {
        title: "Reports", tab: "reports",
        cleanup() { root.removeEventListener("click", onClick); offDesk(); try { off(); } catch (e) { /* gone */ } },
      };
    },
  });

  /* ================= #/report-branding ================= */
  const field = (label, key, val, o = {}) => `<label class="rp-fl"><span class="rp-lab" data-ui>${esc(label)}</span>` +
    (o.area ? `<textarea class="sg-textarea" rows="${o.rows || 4}" maxlength="${R().FIELDS[key]}" data-rb="${key}" placeholder="${esc(o.ph || "")}" data-ui>${esc(val)}</textarea>`
      : `<input class="sg-input" type="${o.type || "text"}" maxlength="${R().FIELDS[key] || 200}" data-rb="${key}" value="${esc(val)}" placeholder="${esc(o.ph || "")}" autocomplete="off" data-ui>`) +
    (o.hint ? `<span class="rp-hint" data-ui>${esc(o.hint)}</span>` : "") + `</label>`;
  const accNote = (a) => (R().readable(a) ? "" : "Too light to read on white.");
  /* the top of the report the reader came from, else a new end of session report */
  const brandPreview = (b, m) => `<article class="rp-doc rp-doc--head" style="${accVars(b)}" aria-label="Preview of a report's top">${mast(b, { hint: true })}` +
    `<p class="rp-kick" data-ui>${esc(m ? m.kicker : "End of session report")}</p><h2 class="rp-title" data-ui>${esc(m ? m.title : R().sessName(R().current()))}</h2>` +
    `<p class="rp-sub">${(m ? m.sub : [R().words().all, `Prepared ${R().date(R().today())}`]).map((x) => `<span data-ui>${esc(x)}</span>`).join(`<span class="rp-dot" aria-hidden="true">·</span>`)}</p>` +
    (b.statement ? `<div class="rp-stmt"${tag(b.src)}>${paras(b.statement)}</div>` : `<div class="rp-stmt rp-stmt--none">${paras(R().words().stmt)}</div>`) +
    `<footer class="rp-foot">${b.footer ? `<p class="rp-fline"${tag(b.src)}>${esc(b.footer)}</p>` : `<p data-ui>Your footer line goes here.</p>`}</footer></article>`;
  const brandPage = (from) => {
    const b = R().brand();
    const back = from && R().get(from) ? `#/reports/${encodeURIComponent(from)}` : "";
    const fromM = back ? R().model(R().norm(R().get(from))) : null;
    const logo = `<div class="rp-fl"><span class="rp-lab" data-ui>Logo</span><div class="rp-logo-row">` +
      (b.logo ? `<img class="rp-logo rp-logo--s" src="${esc(b.logo)}" alt="Your logo"${tag(b.src)}>` : "") +
      `<label class="sg-btn sg-btn--secondary sg-btn--s rp-up">${ui.icon("plus")}<span data-ui>${b.logo ? "Replace" : "Upload a logo"}</span><input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" data-rb-logo class="rp-vh"></label>` +
      (b.logo ? ui.button("Remove", { kind: "quiet", size: "s", attrs: 'data-rbx="logo-rm"' }) : "") + `</div>` +
      `<span class="rp-hint" data-ui>PNG, JPG or SVG.</span></div>`;
    const acc = `<div class="rp-fl"><span class="rp-lab" data-ui>Accent color</span><div class="rp-acc-row">` +
      `<input class="rp-swatch" type="color" value="${esc(b.accent)}" data-rb-acc aria-label="Accent color">` +
      `<input class="sg-input rp-hex" type="text" maxlength="7" value="${esc(b.accent)}" data-rb-hex aria-label="Accent color as a hex code" spellcheck="false" data-ui></div>` +
      `<span class="rp-hint" data-rb-accn data-ui>${esc(accNote(b.accent))}</span></div>`;
    return ui.page({
      title: "Branding", titleAttrs: "data-nav-title", flag: b.demo ? "demo" : null, wide: true, cls: "rp rp-bp", attrs: "data-mark-scope",
      kicker: `<span class="pg-kick-n" data-ui>Reports</span>`,
      facts: brandLocked() ? `<span data-ui>Only an admin can change it.</span>` : "",
      actions: (back ? ui.button("Back to the report", { kind: "fill", size: "s", icon: "doc", href: back }) : ui.button("Reports", { kind: "fill", size: "s", icon: "doc", href: "#/reports" })) +
        (b.saved && !brandLocked() ? ui.button(R().sample() ? "Back to the sample" : "Clear branding", { kind: "quiet", size: "s", icon: "again", attrs: 'data-rbx="reset"' }) : ""),
      body:
      `<div class="rp-grid rp-grid--brand"><form class="rp-set rp-bform" data-rb-form onsubmit="return false">` + (brandLocked() ? `<fieldset class="rp-lock" disabled>` : "") +
      field("Organization name", "name", b.name, { ph: "Your organization" }) + logo +
      field("Logo address for email", "logoUrl", b.logoUrl, { type: "url", ph: "https://" }) +
      acc +
      field("Header line", "header", b.header, { ph: "Office of Government Relations" }) +
      field("Footer line", "footer", b.footer, { ph: "Who prepared it and how to reach you" }) +
      field("Default executive statement", "statement", b.statement, { area: true, rows: 6, ph: R().words().stmt }) +
      (brandLocked() ? `</fieldset>` : "") + `</form><div class="rp-paper rp-bprev" data-rb-prev>${brandPreview(b, fromM)}</div></div><div data-rs-tpl-slot></div>`,
    });
  };

  SG.surface("report-branding", {
    routes: ["/report-branding"],
    render(route, root) {
      if (!R()) return missing(root, "Branding");
      const from = (route.query || {}).from || "";
      const fromM = from && R().get(from) ? R().model(R().norm(R().get(from))) : null;
      if (SG.shell && SG.shell.back) SG.shell.back(fromM ? `#/reports/${encodeURIComponent(from)}` : "#/reports", { label: fromM ? "Report" : "Reports" });
      const paint = () => { root.innerHTML = brandPage(from); ui.wire && ui.wire(root); if (Team()) Team().mountTemplate(root.querySelector("[data-rs-tpl-slot]")); };
      paint();
      const prev = () => { const p = root.querySelector("[data-rb-prev]"); if (p) p.innerHTML = brandPreview(R().brand(), fromM); };
      const accent = (v) => {
        if (!/^#[0-9a-f]{6}$/i.test(v)) return;
        R().saveBrand({ accent: v.toLowerCase() }, { quiet: true });
        const sw = root.querySelector("[data-rb-acc]"), hx = root.querySelector("[data-rb-hex]"), nt = root.querySelector("[data-rb-accn]");
        if (sw && sw.value !== v.toLowerCase()) sw.value = v.toLowerCase();
        if (hx && document.activeElement !== hx) hx.value = v.toLowerCase();
        if (nt) nt.textContent = accNote(v);
        prev();
      };
      const onInput = (e) => {
        const t = e.target;
        if (t.matches("[data-rb]")) { R().saveBrand({ [t.getAttribute("data-rb")]: t.value }, { quiet: true }); prev(); }
        else if (t.matches("[data-rb-acc]")) accent(t.value);
        else if (t.matches("[data-rb-hex]")) accent(t.value.trim().replace(/^([0-9a-f]{6})$/i, "#$1"));
      };
      const onChange = async (e) => {
        const t = e.target;
        if (t.matches("[data-rb-logo]") && t.files && t.files[0]) {
          try { const url = await R().readLogo(t.files[0]); R().saveBrand({ logo: url }); ui.toast("Logo saved", { icon: "check", src: ["setting:report"] }); }
          catch (err) { ui.toast(err.message, { icon: "x" }); }
        } else if (t.matches("[data-rb]")) {
          const v = R().brand()[t.getAttribute("data-rb")];
          if (t.value !== v) t.value = v; /* what was kept: a logo address must start with https:// */
          if (!root.querySelector("[data-rbx='reset']")) paint();
        }
      };
      const onClick = (e) => {
        const t = e.target.closest && e.target.closest("[data-rbx]");
        if (!t) return;
        const what = t.getAttribute("data-rbx");
        if (what === "logo-rm") R().saveBrand({ logo: "" });
        if (what === "reset") { R().resetBrand(); ui.toast(R().sample() ? "Back to the sample branding" : "Branding cleared", { icon: "check" }); }
      };
      root.addEventListener("input", onInput);
      root.addEventListener("change", onChange);
      root.addEventListener("click", onClick);
      const off = SG.on("reports", (p) => { if (p && (p.from === "sync" || (p.what === "brand" && !p.quiet))) paint(); });
      return {
        title: "Branding", tab: "reports",
        cleanup() {
          root.removeEventListener("input", onInput); root.removeEventListener("change", onChange); root.removeEventListener("click", onClick);
          try { off(); } catch (e) { /* gone */ }
        },
      };
    },
  });
})();
