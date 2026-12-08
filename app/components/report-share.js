/* Team reports (SG.lane.reportShare): a report shared with the reader's organization on the StateGov platform
   (/api/org/reports), so everyone on staff sees one copy, one history and one approval. surfaces/reports.js mounts it
   in two places:
     #/reports/<id>       a Team copy strip above the report: save it for the team, approve it, reopen it, and, once
                          approved, download it as a Word file (on the organization's template) or as text. Below it, the
                          report's versions and the team's other reports on the same client or list.
     #/report-branding    the organization's Word template: its letterhead, page setup, headers and footers go on every
                          Word file of an approved team report. Organization admins upload or remove it.
   Constant Contact (/api/org/constant-contact): an organization admin connects the organization's account on Branding.
   Then an approved team report can become a draft campaign there, from a confirmed sender. StateGov never sends: a person
   opens Constant Contact, picks the recipients and sends it there. The strip shows the draft already made for a version.
   It shows only when the reader is signed in with an organization and the platform answers. Signed out, on the sample
   account or offline it draws nothing (hide, don't fake).

   The team copy is the report as text: the statement, each group of bills (a line per bill with where it stands, its
   note and its arkleg.state.ar.us address), the session facts and the notes and sources. Which saved report goes with
   which team copy is kept on this device and account (report_team). */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const R = () => SG.lane && SG.lane.reports;
  const S = ((SG.lane = SG.lane || {}).reportShare = SG.lane.reportShare || {});
  const P = () => SG.platform;
  const LINKS = "report_team";
  const SRC = ' data-src="setting:report"';

  S.on = () => !!(P() && typeof P().signedIn === "function" && P().signedIn());
  const links = () => { const l = SG.store.get(LINKS, {}); return l && typeof l === "object" ? l : {}; };
  S.linked = (localId) => (localId && links()[localId]) || null;
  const setLink = (localId, teamId) => {
    const l = { ...links() };
    if (teamId) l[localId] = teamId; else delete l[localId];
    SG.store.set(LINKS, l);
  };
  const date = (iso) => (iso ? SG.time.date(iso) : "");
  const who = (x) => (x && x.name) || "someone on your team";
  const msg = (res, fallback) => {
    const d = res && res.body && res.body.detail;
    return (d && typeof d === "object" && d.message) || fallback;
  };
  const author = () => (SG.account && SG.account.name) || null;

  /* ---------- the report as text ---------- */
  const line = (xs) => xs.filter(Boolean).join(" · ");
  S.sections = (m) => {
    const out = [];
    const stmt = String((m.statement && m.statement.text) || "").trim();
    if (stmt) out.push({ heading: "Summary", text: stmt });
    if (m.facts && m.facts.length) out.push({ heading: "Session facts", text: m.facts.map((f) => `${f.label}: ${f.text}`).join("\n") });
    (m.groups || []).filter((g) => g.n).forEach((g) => {
      const cols = [...(g.pre || []), ...(g.cols || [])];
      const bills = g.rows.filter((r) => !r.left).map((r) => {
        const cells = line(cols.map((c) => { const v = r.cells && r.cells[c.id]; return v && v.text ? `${c.label}: ${c.id === "ec" && v.yes ? "Yes" : v.text}` : ""; }));
        return [`${r.id}: ${r.title}`, cells, r.note ? `Note: ${r.note}` : "", /^https:\/\//.test(r.pub || "") ? r.pub : ""].filter(Boolean).join("\n");
      });
      if (bills.length) out.push({ heading: g.name || m.title, text: bills.join("\n\n") });
    });
    const about = [...(m.notes || [])];
    if (m.srcs && m.srcs.length) about.push(`Sources: ${m.srcs.map(([a, x]) => `${a}: ${x}.`).join(" ")}`);
    if (about.length) out.push({ heading: "About this report", text: about.join("\n\n") });
    /* as the platform keeps it: one-line headings, \n line ends */
    return out.slice(0, 40).map((x) => ({ heading: x.heading.replace(/\s+/g, " ").trim(), text: x.text.replace(/\r\n?/g, "\n") }));
  };
  /* the platform keeps sections as JSON objects whose key order can change, so compare the values */
  const flat = (xs) => JSON.stringify((xs || []).map((x) => [x.heading, x.text]));
  const same = (a, b) => flat(a) === flat(b);
  const period = (m) => (m.kind === "weekly" || m.kind === "snapshot") && m.v && /^\d{4}-\d{2}-\d{2}$/.test(m.v.since || "") ? { start: m.v.since, end: R().today() } : null;
  const titleOf = (m) => `${m.kicker}: ${m.title}`.replace(/\s+/g, " ").trim().slice(0, 200);

  /* ---------- downloads, with the reader's session ---------- */
  const slug = (t) => String(t || "report").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "report";
  S.download = async (teamId, format, name) => {
    const file = `${slug(name)}.${format === "docx" ? "docx" : "txt"}`;
    const res = await P().download(`/org/reports/${encodeURIComponent(teamId)}/export?format=${format}`, file, { useServerName: false });
    if (res.ok) return { ok: true, file, template: res.body.template };
    const fallback = res.status === 401 ? "Sign in again to download it." :
      res.status === 0 ? "StateGov could not be reached. Try again." : "The file could not be made. Try again.";
    return { ...res, message: msg(res, fallback) };
  };

  /* ================= #/reports/<id>: the Team copy strip ================= */
  /* what the platform said for each saved report and scope, kept while the app is open */
  const state = { team: {}, hist: {}, scope: {}, drafts: {}, cc: null, ccOrg: "", ccOpen: false, off: false, busy: false };
  const curOrg = () => { try { return (SG.account && SG.account.org) || ""; } catch (e) { return ""; } };
  /* Constant Contact for this organization: null until asked, { enabled: false } when the server has it off */
  const ccOn = () => !!(state.cc && state.cc.enabled && state.cc.connected && state.ccOrg === curOrg());
  const ccLoad = async () => {
    const org = curOrg(), was = ccOn();
    const r = await P().get("/org/constant-contact");
    if (curOrg() !== org) return;
    state.cc = r.ok ? r.body : { enabled: false };
    state.ccOrg = org;
    if (ccOn() !== was && typeof SG.emit === "function") SG.emit("report-share:cc", { connected: ccOn() });
  };
  S.usesExternalMail = () => S.on() && ccOn();
  const draftsLoad = async (teamId) => { const r = await P().get(`/org/reports/${encodeURIComponent(teamId)}/constant-contact`); state.drafts[teamId] = r.ok ? r.body.drafts || [] : []; };
  const load = async (localId, scope) => {
    const teamId = S.linked(localId);
    const needCc = !state.cc || state.ccOrg !== curOrg();
    const [h, one] = await Promise.all([
      P().get(`/org/reports?scope=${encodeURIComponent(scope)}`),
      teamId ? P().get(`/org/reports/${encodeURIComponent(teamId)}`) : Promise.resolve(null),
      needCc ? ccLoad() : Promise.resolve(null),
    ]);
    if (!h.ok) { state.off = true; return; }
    state.off = false;
    state.scope[scope] = h.body.reports || [];
    if (one && one.ok) {
      state.team[localId] = one.body.report; state.hist[localId] = one.body.history || [];
      if (one.body.report.status === "approved") {
        if (!state.cc || state.ccOrg !== curOrg()) await ccLoad();
        if (ccOn()) await draftsLoad(one.body.report.id);
      }
    }
    else if (one && one.status === 404) { setLink(localId, null); delete state.team[localId]; delete state.hist[localId]; }
  };

  const statusWord = (s) => (s === "approved" ? "Approved" : s === "edited" ? "Edited" : "Draft");
  const actionWord = { drafted: "Saved", edited: "Edited", approved: "Approved", reopened: "Reopened" };
  const strip = (m, cur) => {
    const team = cur.id ? state.team[cur.id] : null;
    const secs = S.sections(m), changed = team ? !same(team.sections, secs) || team.title !== titleOf(m) : true;
    const busy = state.busy ? " disabled" : "";
    const b = (label, act, kind = "secondary", icon) => ui.button(label, { kind, size: "s", icon, attrs: `data-rs="${act}"${busy}` });
    let st, acts;
    if (!team) {
      st = "Only you have this report.";
      acts = b("Save for your team", "save") + b("Save and approve", "approve");
    } else if (team.status === "approved") {
      st = `Approved by ${who(team.approved)}, ${date(team.approved && team.approved.at)}. Version ${team.revision}.` + (changed ? " Changed since approval." : "");
      acts = b("Word file", "docx", "secondary", "download") + b("Text file", "text", "secondary", "download") + (changed ? b("Save changes", "save") : "") + b("Reopen", "reopen", "quiet");
    } else {
      st = `${statusWord(team.status)}, saved by ${who(team.updated)}, ${date(team.updated && team.updated.at)}. Version ${team.revision}.` + (changed ? " Changed since this version." : "");
      acts = (changed ? b("Save changes", "save") : "") + b(changed ? "Save and approve" : "Approve", "approve");
    }
    /* an organization viewer reads the team copy and takes its files; saving, approving and drafts are for editors */
    const w = SG.canWrite();
    if (!w) acts = team && team.status === "approved" ? b("Word file", "docx", "secondary", "download") + b("Text file", "text", "secondary", "download") : "";
    const cc = w && team && team.status === "approved" && !changed ? ccPart(team) : null;
    if (cc && cc.act) acts = cc.after ? acts + cc.act : cc.act + acts;
    const vers = (cur.id && state.hist[cur.id]) || [];
    const others = (state.scope[cur.scope] || []).filter((x) => !team || x.id !== team.id);
    const ver = vers.length ? `<h3 class="rs-sh" data-ui>This report</h3><ol class="rs-rows">${vers.map((x) => `<li class="rs-row"><span class="rs-k"${SRC}>${esc(actionWord[x.action] || x.action)}</span><span class="rs-n"${SRC}>${esc(who(x))}</span><span class="rs-w"${SRC}>${esc(date(x.at))}, version ${x.revision}</span></li>`).join("")}</ol>` : "";
    const oth = others.length ? `<h3 class="rs-sh" data-ui>Other team reports on ${esc(R().label(cur).what)}</h3><ol class="rs-rows">${others.map((x) =>
      `<li class="rs-row"><span class="rs-k${x.status === "approved" ? " rs-k--ok" : ""}"${SRC}>${esc(statusWord(x.status))}</span><span class="rs-n"${SRC}>${esc(x.title)}</span>` +
      `<span class="rs-w"${SRC}>${esc(x.status === "approved" ? `${who(x.approved)}, ${date(x.approved && x.approved.at)}` : `${who(x.updated)}, ${date(x.updated && x.updated.at)}`)}</span>` +
      (x.status === "approved" ? `<span class="rs-x">${ui.button("Word file", { kind: "quiet", size: "s", attrs: `data-rs="docx" data-rs-id="${esc(x.id)}" data-rs-name="${esc(x.title)}" aria-label="Word file of ${esc(x.title)}"` })}</span>` : "") + `</li>`).join("")}</ol>` : "";
    const n = vers.length + others.length;
    return `<section class="rs rp-noprint" aria-labelledby="rs-h"><div class="rs-top"><div class="rs-tt"><h2 class="rs-h" id="rs-h" data-ui>Team copy</h2>` +
      `<p class="rs-st"${team ? SRC : " data-ui"}>${esc(st)}</p></div><div class="rp-acts">${acts}</div></div>` + (cc ? cc.body : "") +
      (n ? `<details class="rs-more"><summary class="rs-sum" data-ui>History<span class="rs-n0">${n}</span></summary>${ver}${oth}</details>` : "") + `</section>`;
  };

  /* Constant Contact on an approved team copy: the draft already made for this version, or a way to make one */
  const ccPart = (team) => {
    const c = state.cc;
    if (!c || !c.enabled) return null;
    const busy = state.busy ? " disabled" : "";
    if (!c.connected) {
      return { body: `<p class="rs-cc" data-ui>${c.can_connect ? `Connect Constant Contact in <a href="#/report-branding">Branding</a> to make an email draft from this report.` : "An organization admin can connect Constant Contact in Branding, so approved reports can become email drafts."}</p>` };
    }
    if (c.problem) return { body: `<p class="rs-cc" data-ui>${esc(c.problem.message)} ${c.can_connect ? `Connect it again in <a href="#/report-branding">Branding</a>.` : "An organization admin can connect it again in Branding."}</p>` };
    const made = (state.drafts[team.id] || []).filter((d) => d.revision === team.revision);
    const d = made[0];
    const line = d ? `<p class="rs-cc"${SRC}>Draft made in Constant Contact ${esc(date(d.made && d.made.at))} by ${esc(who(d.made))}. Open Constant Contact to choose the recipients and send it.</p>` : "";
    const act = state.ccOpen ? "" : ui.button(d ? "Make another draft" : "Make a draft in Constant Contact", { kind: d ? "quiet" : "secondary", size: "s", attrs: `data-rs="cc-open"${busy}` });
    if (!state.ccOpen) return { act, after: !!d, body: line };
    const senders = Array.isArray(c.senders) ? c.senders : null;
    if (senders && !senders.length) return { body: line + `<p class="rs-cc" data-ui>Constant Contact has no confirmed sender address yet. Confirm one there, then come back.</p>` };
    const brand = (R().brand() || {}).name || "";
    const from = senders
      ? `<label class="rp-fl"><span class="rp-lab" data-ui>From address</span><span class="bl-sel rp-sel"><select data-rs-cc="from_email" aria-label="From address" data-ui>${senders.map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join("")}</select>${ui.icon("chev", "bl-sel-i")}</span></label>`
      : `<label class="rp-fl"><span class="rp-lab" data-ui>From address</span><input class="sg-input" type="email" maxlength="254" data-rs-cc="from_email" placeholder="A sender confirmed in Constant Contact" autocomplete="off" data-ui></label>`;
    return {
      body: line + `<form class="rs-ccf" data-rs-ccf onsubmit="return false"><h3 class="rs-sh" data-ui>Make a draft in Constant Contact</h3><div class="rs-ccg">` + from +
        `<label class="rp-fl"><span class="rp-lab" data-ui>From name</span><input class="sg-input" type="text" maxlength="100" data-rs-cc="from_name" value="${esc(brand)}" placeholder="Your organization" autocomplete="off" data-ui></label>` +
        `<label class="rp-fl rs-ccs"><span class="rp-lab" data-ui>Subject</span><input class="sg-input" type="text" maxlength="200" data-rs-cc="subject" value="${esc(team.title)}" autocomplete="off" data-ui></label></div>` +
        `<div class="rp-acts">${ui.button("Make the draft", { kind: "fill", size: "s", attrs: `data-rs="cc-make"${d ? ' data-rs-again="1"' : ""}${busy}` })}${ui.button("Cancel", { kind: "quiet", size: "s", attrs: `data-rs="cc-cancel"${busy}` })}</div></form>`,
    };
  };

  /* mount(slot, { cur, model, keep }): the surface calls it after every paint with the new slot.
     keep() saves the report on this device and returns it (a new report gets its id there) */
  const live = { slot: null, o: null, key: null, ready: false };
  const draw = () => { const { slot, o } = live; if (slot && slot.isConnected) slot.innerHTML = !live.ready || state.off ? "" : strip(o.model, o.cur); };
  const refresh = async () => { const o = live.o, key = live.key; await load(o.cur.id, o.cur.scope); if (key === live.key) { live.ready = true; draw(); } };
  const onClick = async (e) => {
    const t = e.target.closest && e.target.closest("[data-rs]");
    if (!t || state.busy || !live.o) return;
    const o = live.o, what = t.getAttribute("data-rs");
    if (what === "docx" || what === "text") {
      const id = t.getAttribute("data-rs-id") || (o.cur.id && S.linked(o.cur.id));
      if (!id) return;
      const got = await S.download(id, what, t.getAttribute("data-rs-name") || titleOf(o.model));
      if (got.error === "feature_not_entitled") return;
      ui.toast(got.ok ? `Downloaded ${got.file}${what === "docx" && got.template === "plain" ? " on a plain page. Add your Word template in Branding." : ""}` : got.message, { icon: got.ok ? "check" : "x", from: t, src: ["setting:report"] });
      return;
    }
    if (what === "cc-open" || what === "cc-cancel") { state.ccOpen = what === "cc-open"; draw(); const f = live.slot && live.slot.querySelector("[data-rs-cc]"); if (f && state.ccOpen) f.focus(); return; }
    if (what === "cc-make") {
      const team = o.cur.id && state.team[o.cur.id], f = live.slot.querySelector("[data-rs-ccf]");
      if (!team || !f) return;
      const val = (k) => { const x = f.querySelector(`[data-rs-cc="${k}"]`); return x ? x.value.trim() : ""; };
      const body = { from_email: val("from_email"), from_name: val("from_name"), subject: val("subject") || null, author: author(), again: t.hasAttribute("data-rs-again") };
      if (!body.from_email || !body.from_name) { ui.toast("Add the address and the name the email comes from.", { icon: "x" }); return; }
      state.busy = true; draw();
      const res = await P().post(`/org/reports/${encodeURIComponent(team.id)}/constant-contact`, body);
      state.busy = false;
      if (res.error === "feature_not_entitled") { draw(); return; }
      if (!res.ok) {
        if (res.code === "cc_reconnect" || res.code === "cc_not_connected") state.cc = null;
        ui.toast(msg(res, "Constant Contact did not take the draft. Try again."), { icon: "x" });
        if (!state.cc) await ccLoad();
        draw();
        return;
      }
      state.ccOpen = false;
      await draftsLoad(team.id);
      draw();
      ui.toast(res.body.existing ? "This version already has a draft in Constant Contact." : "Draft made in Constant Contact. Open it there to choose the recipients and send it.", { icon: "check", src: ["setting:report"] });
      return;
    }
    const kept = o.keep();
    if (!kept || !kept.id) return;
    o.cur = kept;
    live.key = `${kept.id}|${kept.scope}`;
    const m = o.model, teamId = S.linked(kept.id), team = state.team[kept.id];
    if (what === "reopen" && !(teamId && team)) return;
    const body = { title: titleOf(m), sections: S.sections(m), author: author() };
    state.busy = true; draw();
    const path = teamId ? `/org/reports/${encodeURIComponent(teamId)}` : "";
    const res = !teamId || !team
      ? await P().post("/org/reports", { scope: kept.scope, scope_label: R().label(kept).what, kind: kept.kind, period: period(m), approve: what === "approve", ...body })
      : what === "reopen" ? await P().put(path, { revision: team.revision, approve: false, author: author() })
        : await P().put(path, { revision: team.revision, ...body, ...(what === "approve" ? { approve: true } : {}) });
    state.busy = false;
    if (res.error === "feature_not_entitled") { draw(); return; }
    if (!res.ok) {
      ui.toast(res.code === "stale" ? "Someone on your team saved it first. Their version is showing now." : msg(res, "It did not save. Try again."), { icon: "x" });
      await refresh();
      return;
    }
    setLink(kept.id, res.body.report.id);
    await refresh();
    const r = res.body.report;
    ui.toast(r.status === "approved" ? "Approved for your team" : what === "reopen" ? "Reopened. It needs approving again." : "Saved for your team", { icon: "check", src: ["setting:report"] });
  };
  S.mount = (slot, o) => {
    if (!slot) return;
    if (!S.on() || !R()) { slot.innerHTML = ""; return; }
    const key = `${o.cur.id || ""}|${o.cur.scope}`;
    live.slot = slot; live.o = o;
    slot.addEventListener("click", onClick);
    if (key !== live.key) { live.key = key; live.ready = false; draw(); refresh(); } else draw();
  };
  /* a fresh visit reads the platform again */
  S.reset = () => { live.key = null; live.ready = false; live.slot = null; live.o = null; state.busy = false; state.cc = null; state.ccOpen = false; };

  /* ================= #/report-branding: the organization's Word template ================= */
  const tpl = { got: null, off: false, cc: null };
  const tplHtml = () => {
    const g = tpl.got;
    if (!g) return "";
    const t = g.template, can = g.can_edit;
    const now = t ? `<p class="rs-st"${SRC}><span class="rs-tn">${esc(t.name)}</span>${t.filename.replace(/\.docx$/i, "") === t.name ? "" : ` ${esc(t.filename)}`}, ${esc(Math.max(1, Math.round(t.bytes / 1024)).toLocaleString("en-US"))} KB, added ${esc(date(t.uploaded_at))}.</p>`
      : `<p class="rs-st" data-ui>No template yet.</p>`;
    const up = can ? `<div class="rp-acts"><label class="sg-btn sg-btn--secondary sg-btn--s rp-up">${ui.icon("plus")}<span data-ui>${t ? "Replace the template" : "Upload a Word template"}</span>` +
      `<input type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" data-rs-tpl class="rp-vh"></label>` +
      (t ? ui.button("Remove", { kind: "quiet", size: "s", attrs: 'data-rs-tplx="rm"' }) : "") + `</div>`
      : `<p class="rp-hint" data-ui>An organization admin can upload or change it.</p>`;
    return `<section class="rs rs--tpl" aria-labelledby="rs-tpl-h"><h2 class="rs-h" id="rs-tpl-h" data-ui>Word template</h2>` +
      `<p class="rp-hint" data-ui>A .docx under 4 MB, no macros.</p>` +
      now + up + `</section>` + ccHtml();
  };
  const ccHtml = () => {
    const c = tpl.cc;
    if (!c || !c.enabled) return "";
    const can = c.can_connect;
    let st, acts = "";
    if (!c.connected) {
      st = `<p class="rs-st" data-ui>Not connected.</p>`;
      acts = can ? ui.button("Connect Constant Contact", { kind: "secondary", size: "s", attrs: 'data-rs-ccx="connect"' }) : "";
    } else {
      const sends = Array.isArray(c.senders) ? (c.senders.length ? `Confirmed senders: ${c.senders.join(", ")}.` : "No confirmed sender address yet. Confirm one in Constant Contact.") : "";
      st = `<p class="rs-st"${SRC}>Connected ${esc(date(c.connected_at))}.${sends ? ` ${esc(sends)}` : ""}</p>` + (c.problem ? `<p class="rs-st" data-ui>${esc(c.problem.message)}</p>` : "");
      acts = can ? (c.problem ? ui.button("Connect again", { kind: "secondary", size: "s", attrs: 'data-rs-ccx="connect"' }) : "") + ui.button("Disconnect", { kind: "quiet", size: "s", attrs: 'data-rs-ccx="disconnect"' }) : "";
    }
    return `<section class="rs rs--tpl" aria-labelledby="rs-cc-h"><h2 class="rs-h" id="rs-cc-h" data-ui>Constant Contact</h2>` +
      st + (acts ? `<div class="rp-acts">${acts}</div>` : can ? "" : `<p class="rp-hint" data-ui>An organization admin can connect or disconnect it.</p>`) + `</section>`;
  };
  /* back from Constant Contact's own page: ?constantContact=connected | declined | error on the address */
  const ccReturn = () => {
    const m = /[?&]constantContact=(connected|declined|error)\b/.exec(location.hash || "");
    if (!m) return;
    try { history.replaceState(history.state, "", location.hash.replace(/[?&]constantContact=[a-z]+/, "").replace(/#\/report-branding&/, "#/report-branding?")); } catch (e) { /* the address keeps it */ }
    ui.toast(m[1] === "connected" ? "Constant Contact is connected" : m[1] === "declined" ? "Constant Contact was not connected. Nothing changed." : "Constant Contact could not be connected. Try again.", { icon: m[1] === "connected" ? "check" : "x" });
  };
  const b64 = (buf) => { const u = new Uint8Array(buf); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  S.mountTemplate = (slot) => {
    if (!slot) return;
    if (!S.on()) { slot.innerHTML = ""; return; }
    const draw = () => { if (slot.isConnected) slot.innerHTML = tpl.off ? "" : tplHtml(); };
    const fetchIt = async () => {
      const [r, c] = await Promise.all([P().get("/org/report-template"), P().get("/org/constant-contact")]);
      tpl.off = !r.ok; tpl.got = r.ok ? r.body : null; tpl.cc = c.ok ? c.body : null;
      draw();
    };
    draw();
    fetchIt();
    ccReturn();
    slot.addEventListener("change", async (e) => {
      const t = e.target;
      if (!t.matches("[data-rs-tpl]") || !t.files || !t.files[0]) return;
      const f = t.files[0];
      if (!/\.docx$/i.test(f.name)) { ui.toast("Choose a Word file (.docx).", { icon: "x" }); return; }
      if (f.size > 4 * 1024 * 1024) { ui.toast("That file is over 4 MB. Save a smaller copy and try again.", { icon: "x" }); return; }
      const name = f.name.replace(/\.docx$/i, "").slice(0, 120) || "Report template";
      const r = await P().put("/org/report-template", { name, filename: f.name.slice(0, 200), docx_base64: b64(await f.arrayBuffer()) });
      if (r.error === "feature_not_entitled") return;
      if (!r.ok) { ui.toast(msg(r, "The template did not upload. Try again."), { icon: "x" }); return; }
      ui.toast("Template saved for your organization", { icon: "check", src: ["setting:report"] });
      fetchIt();
    });
    slot.addEventListener("click", async (e) => {
      const x = e.target.closest && e.target.closest("[data-rs-ccx]");
      if (x) {
        x.disabled = true;
        if (x.getAttribute("data-rs-ccx") === "connect") {
          const r = await P().post("/org/constant-contact/connect", {});
          if (r.ok && r.body && /^https:\/\//.test(r.body.url || "")) { location.href = r.body.url; return; }
          if (r.error === "feature_not_entitled") { x.disabled = false; return; }
          ui.toast(msg(r, "Constant Contact could not be reached. Try again."), { icon: "x" });
        } else {
          const r = await P().del("/org/constant-contact");
          if (r.error === "feature_not_entitled") { x.disabled = false; return; }
          if (r.ok) { state.cc = { enabled: true, connected: false }; state.ccOrg = curOrg(); if (typeof SG.emit === "function") SG.emit("report-share:cc", { connected: false }); }
          ui.toast(r.ok ? "Constant Contact is disconnected" : msg(r, "It was not disconnected. Try again."), { icon: r.ok ? "check" : "x" });
        }
        fetchIt();
        return;
      }
      const t = e.target.closest && e.target.closest("[data-rs-tplx]");
      if (!t) return;
      const r = await P().del("/org/report-template");
      if (r.error === "feature_not_entitled") return;
      if (!r.ok) { ui.toast(msg(r, "It was not removed. Try again."), { icon: "x" }); return; }
      ui.toast("Template removed. Word files use a plain page.", { icon: "check" });
      fetchIt();
    });
  };
})();
