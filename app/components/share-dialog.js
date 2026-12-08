/* SG.share: the one Share dialog. Every surface that sends something to people (a draft, a bill for review, a team
   invite, a report) opens this, so sending looks and works the same everywhere. A dialog on desktop, a sheet on a phone.

   API (frozen at checkpoint A0; see PLAN 3.9 and section 4)
     SG.share.open(o) -> share
       o.kind          what is shared: "draft" | "bill" | "review" | "team" | "report" (a data attribute only)
       o.title         the dialog title (default "Share")
       o.from          the control that opened it; focus returns there on close
       o.suggest()     -> [{id, label, people: [{email, name, org}]}]   suggested groups shown as chips
       o.access        [{value, label}]; the first is the default. Empty or missing: no Access field
       o.options       {due, sections, watermark, printLock}; only the ones present appear under Options.
                       due: true or a default "YYYY-MM-DDTHH:MM"; sections: [{id, label}] or true (free text);
                       watermark, printLock: true or false (the default state)
       o.recipients()  -> rows [{id, name, email, org, status: "sent" | "opened" | "answered" | "revoked", at,
                       sentAt, due, version, noLink}]; when there are rows and no o.people the dialog opens on "Shared with".
                       noLink: true for someone never issued a link; that row has no Copy link and no Revoke (added 2026-11-30)
       o.onSend(payload)   may return a promise; payload = {people: [{email, name, org}], access, note,
                           due: "YYYY-MM-DDTHH:MM" | null, sections: [], watermark, printLock}.
                           A failed send keeps the dialog open with the message by Send: onSend throws or rejects
                           (an Error's message, or a string), or returns or resolves to {error: "message"}. A failure
                           with no message shows "Could not send. Try again."
       o.people        [{email, name, org}] people already picked when the dialog opens (added 2026-11-30)
                       A person (here, in o.suggest groups or in a recipients row) may carry src, the provenance ids of
                       their name: data-src on the name. Demo ids want a demo flag inside the dialog (data-mark-scope)
       o.note          the Note's starting text (added 2026-11-30)
       o.toast         what the toast says after a send: a string, or fn(payload) -> string; "" shows no toast.
                       Default "Sent to N" (added 2026-11-30)
       o.onRemind(row), o.onRevoke(row)   the row menu shows Remind and Revoke only when the caller passes these. Each may
                       return a promise; the dialog waits for it, then redraws. A throw, a rejection or {error: "message"}
                       shows as a toast and the row stays as it was. A row with no action has no menu button.
                       onRemind may resolve to {said: "words"}: the toast says them instead of "Reminder sent" ("" for none)
       o.copyLink(row?) -> string | promise. Without a row: the link the footer's Copy link copies (empty copies the page).
                       Declare the row parameter to get a per-recipient Copy link; for a row it returns that person's own
                       link, or "" when there is none, and then the dialog copies nothing and says the link is not available
       o.preview()     shows "Preview as recipient" ("Preview as reviewer" for kind "review") in the footer; the caller
                       opens what the recipient sees. kind "review" also names the row's link "Copy review link"
       o.directory()   -> [{email, name, org, src}] people the sender saved: typing in People suggests matches from it
                       (a combobox list under the field; arrows move, Enter or a tap adds) (added 2026-12-01)
       o.optionsOpen   true opens Options at first paint, so the due day and the sections show without a tap
       o.submitLabel, o.moreLabel, o.removeLabel override the default action labels.
       o.hideNote, o.hideCopyLink omit those controls. o.onClose runs after focus returns.
       o.noteLabel     the Note field's label (default "Note")
       o.sectionsHint  the placeholder of a free-text Sections field
       o.host, o.still, o.as ("dialog" | "sheet")   passed to SG.ui.sheet (the component sheet draws it at rest)
     share.el (the dialog section), share.close(), share.view("send" | "shared"), share.refresh(),
     share.people() -> [{email, name, org}] the current picks, copied (added 2026-11-30)
     SG.share.badge(rows) -> "opened/sent" (revoked rows not counted), or "" when nothing was sent

   Tab order in the Send view: People, Access, Note, Options, Copy link, Send. Group chips and token remove buttons
   are reached with the arrow keys and Backspace, so they do not add Tab stops. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const S = (SG.share = SG.share || {});
  const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
  /* emailed, held and unsent are what the platform's mail did with a hand-sent message (a share, a report sent now) */
  const STATUS = { sent: "Not opened", opened: "Opened", answered: "Answered", revoked: "Revoked", scheduled: "Scheduled", paused: "Paused", logged: "Logged", removed: "Removed",
    emailed: "Emailed", held: "Email on hold", unsent: "Not emailed" };
  let seq = 0;

  const call = (fn, ...a) => { if (typeof fn === "function") { try { return fn(...a); } catch (e) { console.error(e); } } return undefined; };
  const when = (at) => { const t = Date.parse(at); if (!Number.isFinite(t)) return ""; try { return SG.time.dateTime(t); } catch (e) { return ""; } };
  /* a due with no zone ("2026-12-03" or "2026-12-03T17:00") is a Chicago wall time, 5:00 PM when only a date */
  const dueWhen = (v) => {
    const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?$/.exec(String(v || ""));
    if (!m) return when(v);
    try { const t = SG.time.at(m[1], (m[2] || "17:00") + ":00"); return t == null ? "" : SG.time.dateTime(t); } catch (e) { return ""; }
  };
  const day = (at) => { const t = Date.parse(at); if (!Number.isFinite(t)) return ""; try { return SG.time.date(t); } catch (e) { return ""; } };
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  S.badge = (rows) => {
    const r = (Array.isArray(rows) ? rows : []).filter((x) => x && x.status !== "revoked");
    if (!r.length) return "";
    return `${r.filter((x) => x.status === "opened" || x.status === "answered").length}/${r.length}`;
  };

  S.open = (o = {}) => {
    const id = `share-${++seq}`;
    const access = Array.isArray(o.access) ? o.access.filter(Boolean) : [];
    const opt = o.options && typeof o.options === "object" ? o.options : {};
    const groups = (call(o.suggest) || []).filter((g) => g && Array.isArray(g.people) && g.people.length);
    const rowsOf = () => (call(o.recipients) || []).filter(Boolean);
    const people = [];
    let busy = false;

    const dueDefault = typeof opt.due === "string" ? opt.due : "";
    const optHTML = [];
    if (opt.due) {
      optHTML.push(`<div class="share-due"><label class="sg-form-l" for="${id}-due">Answer by</label>` +
        `<div class="share-due-in"><input class="sg-input" type="date" id="${id}-due" data-share-o="due-d" value="${esc(dueDefault.slice(0, 10))}">` +
        `<input class="sg-input" type="time" aria-label="Answer by time" data-share-o="due-t" value="${esc(dueDefault.slice(11, 16) || "17:00")}"></div></div>`);
    }
    if (Array.isArray(opt.sections) && opt.sections.length) {
      optHTML.push(`<fieldset class="share-secs"><legend class="sg-form-l">Sections to look at</legend>` +
        opt.sections.map((s) => `<label class="share-check"><input type="checkbox" data-share-o="section" value="${esc(s.id)}"><span>${esc(s.label)}</span></label>`).join("") + `</fieldset>`);
    } else if (opt.sections) {
      optHTML.push(`<div><label class="sg-form-l" for="${id}-secs">Sections to look at</label><input class="sg-input" type="text" id="${id}-secs" data-share-o="sections-t"${o.sectionsHint ? ` placeholder="${esc(o.sectionsHint)}"` : ""}></div>`);
    }
    if ("watermark" in opt) optHTML.push(`<label class="share-check"><input type="checkbox" data-share-o="watermark"${opt.watermark ? " checked" : ""}><span>Watermark each copy with the recipient's name</span></label>`);
    if ("printLock" in opt) optHTML.push(`<label class="share-check"><input type="checkbox" data-share-o="printLock"${opt.printLock ? " checked" : ""}><span>Print lock</span></label>`);

    const sendView =
      `<div class="share-view" data-share-view="send">` +
        `<div class="share-f"><label class="sg-form-l" for="${id}-people">People</label>` +
          `<div class="share-people" data-share-people><ul class="share-tokens" data-share-tokens aria-label="Added people"></ul>` +
          `<input class="share-people-in" id="${id}-people" type="text" inputmode="email" autocomplete="off" spellcheck="false" ` +
            `placeholder="${typeof o.directory === "function" ? "Add people by name or email" : "Add people by email"}" data-share-f="people" aria-describedby="${id}-err"` +
            (typeof o.directory === "function" ? ` role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-dir${groups.length ? ` ${id}-groups` : ""}"` : groups.length ? ` aria-controls="${id}-groups"` : "") + `></div>` +
          (typeof o.directory === "function" ? `<ul class="share-dir" id="${id}-dir" role="listbox" aria-label="Saved people" data-share-dir hidden></ul>` : "") +
          `<p class="sg-form-err share-err" id="${id}-err" data-share-err hidden></p>` +
          (groups.length ? `<div class="share-groups" id="${id}-groups" role="listbox" aria-label="Suggested">` +
            groups.map((g) => `<button class="sg-chip share-group" type="button" role="option" tabindex="-1" aria-selected="false" data-share-group="${esc(g.id)}">${ui.icon("team")}<span class="share-group-l">${esc(g.label)}</span><span class="share-group-n" data-ui>${g.people.length}</span></button>`).join("") +
            `</div>` : "") +
        `</div>` +
        (access.length ? `<div class="share-f"><label class="sg-form-l" for="${id}-access">Access</label>` +
          `<select class="sg-input share-select" id="${id}-access" data-share-f="access">${access.map((a) => `<option value="${esc(a.value)}">${esc(a.label)}</option>`).join("")}</select></div>` : "") +
        (o.hideNote ? "" : `<div class="share-f"><label class="sg-form-l" for="${id}-note">${esc(o.noteLabel || "Note")}</label>` +
          `<textarea class="sg-textarea share-note" id="${id}-note" rows="3" data-share-f="note">${esc(o.note == null ? "" : String(o.note))}</textarea></div>`) +
        (optHTML.length ? `<details class="share-opts" data-share-opts${o.optionsOpen ? " open" : ""}><summary class="share-opts-s" data-share-f="options">${ui.icon("chev")}<span>Options</span></summary>` +
          `<div class="share-opts-b">${optHTML.join("")}</div></details>` : "") +
        `<p class="sg-form-err share-err" id="${id}-send-err" role="alert" data-share-send-err hidden></p>` +
        `<footer class="share-foot">` +
          (o.hideCopyLink ? "" : ui.button("Copy link", { kind: "quiet", size: "s", icon: "link", cls: "share-copy", attrs: "data-share-f=\"copy\" data-share-act=\"copy\"" })) +
          (typeof o.preview === "function" ? ui.button(o.kind === "review" ? "Preview as reviewer" : "Preview as recipient", { kind: "quiet", size: "s", icon: "read", cls: "share-preview", attrs: "data-share-act=\"preview\"" }) : "") +
          ui.button(o.submitLabel || "Send", { kind: "primary", size: "s", icon: "share", cls: "share-send", attrs: "data-share-f=\"send\" data-share-act=\"send\" disabled" }) +
        `</footer>` +
      `</div>`;
    const sharedView = `<div class="share-view" data-share-view="shared" hidden><p class="share-head" data-share-head></p>` +
      `<ul class="share-rows" data-share-rows></ul>` +
      `<footer class="share-foot">` + ui.button(o.moreLabel || "Send to more people", { kind: "secondary", size: "s", icon: "plus", cls: "share-more", attrs: "data-share-act=\"more\"" }) + `</footer></div>`;

    const rec = ui.sheet(`<div class="share" data-share="${esc(o.kind || "")}" id="${id}" data-mark-scope>${sendView}${sharedView}</div>`, {
      title: o.title || "Share", label: o.title || "Share", from: o.from, host: o.host, still: o.still,
      dialog: true, as: o.as, onClose: o.onClose, focus: "[data-share-f=\"people\"]",
    });
    const panel = rec.panel;
    panel.setAttribute("data-share-dialog", o.kind || "");
    const root = panel.querySelector(".share");
    const $ = (sel) => root.querySelector(sel);
    const input = $("[data-share-f=\"people\"]");
    const tokens = $("[data-share-tokens]");
    const err = $("[data-share-err]");
    const sendErr = $("[data-share-send-err]");
    const sendBtn = $("[data-share-act=\"send\"]");

    const setErr = (el, text) => { el.textContent = text || ""; el.hidden = !text; input.setAttribute("aria-invalid", el === err && text ? "true" : "false"); };
    const label = (p) => p.name || p.email;
    const srcAttr = (x) => { const v = [].concat(x || []).join(" ").trim(); return v ? ` data-src="${esc(v)}"` : ""; };
    const drawTokens = () => {
      tokens.innerHTML = people.map((p, i) => `<li class="share-token" data-i="${i}"><span class="share-token-l"${p.name ? srcAttr(p.src) : ""}>${esc(label(p))}</span>` +
        `<button class="share-token-x" type="button" tabindex="-1" data-share-act="remove" data-i="${i}" aria-label="Remove ${esc(label(p))}">${ui.icon("x")}</button></li>`).join("");
      sendBtn.disabled = !people.length || busy;
      const s = sendBtn.querySelector("span");
      if (s) s.textContent = o.submitLabel || (people.length ? `Send to ${people.length}` : "Send");
      root.querySelectorAll("[data-share-group]").forEach((b) => {
        const g = groups.find((x) => x.id === b.getAttribute("data-share-group"));
        b.setAttribute("aria-selected", String(!!g && g.people.every((p) => people.some((q) => q.email === p.email))));
      });
    };
    const addPerson = (p) => {
      const email = String(p.email || "").trim().toLowerCase();
      if (!EMAIL.test(email) || people.some((q) => q.email === email)) return false;
      people.push({ email, name: p.name || "", org: p.org || "", ...(p.src ? { src: p.src } : {}) });
      return true;
    };
    const takeInput = () => {
      const parts = input.value.split(/[,;\s]+/).filter(Boolean);
      if (!parts.length) return true;
      const bad = parts.filter((x) => !EMAIL.test(x));
      parts.filter((x) => EMAIL.test(x)).forEach((x) => addPerson({ email: x }));
      input.value = bad.join(", ");
      setErr(err, bad.length ? "Enter an email address" : "");
      drawTokens();
      return !bad.length;
    };
    const addGroup = (gid) => {
      const g = groups.find((x) => x.id === gid);
      if (!g) return;
      g.people.forEach(addPerson);
      setErr(err, "");
      drawTokens();
    };

    const payload = () => {
      const d = $("[data-share-o=\"due-d\"]"), t = $("[data-share-o=\"due-t\"]");
      const st = $("[data-share-o=\"sections-t\"]");
      const acc = $("[data-share-f=\"access\"]");
      return {
        people: people.map(({ src, ...p }) => p),
        access: acc ? acc.value : null,
        note: $("[data-share-f=\"note\"]")?.value.trim() || "",
        due: d && d.value ? `${d.value}T${(t && t.value) || "17:00"}` : null,
        sections: st ? st.value.split(",").map((x) => x.trim()).filter(Boolean) : [...root.querySelectorAll("[data-share-o=\"section\"]:checked")].map((x) => x.value),
        watermark: !!($("[data-share-o=\"watermark\"]") || {}).checked,
        printLock: !!($("[data-share-o=\"printLock\"]") || {}).checked,
      };
    };

    // A per-recipient link exists only when copyLink takes the row; otherwise the row menu has no Copy link.
    const rowLinks = typeof o.copyLink === "function" && o.copyLink.length > 0;
    const rowItems = (row) => {
      const items = [];
      if (typeof o.onRemind === "function") items.push({ id: "remind", label: "Remind", icon: "bell" });
      if (rowLinks && !row.noLink) items.push({ id: "copy", label: o.kind === "review" ? "Copy review link" : "Copy link", icon: o.kind === "review" ? "copy" : "link" });
      if (row.status !== "revoked" && row.status !== "removed" && !row.noLink && typeof o.onRevoke === "function") items.push({ id: "revoke", label: o.removeLabel || "Revoke", icon: "x" });
      return items;
    };
    const rowHTML = (r, i) => {
      const st = STATUS[r.status] ? r.status : "sent";
      return `<li class="share-row" data-status="${st}" data-i="${i}">` +
        `<div class="share-row-who"><span class="share-row-n"${r.name ? srcAttr(r.src) : ""}>${esc(r.name || r.email || "")}</span>` +
          (r.org || (r.name && r.email) ? `<span class="share-row-o">${esc(r.org || r.email)}</span>` : "") + `</div>` +
        `<div class="share-row-st"><span class="share-dot" aria-hidden="true"></span><span class="share-row-w" data-ui>${STATUS[st]}</span>` +
          (r.at ? `<span class="share-row-t">${esc(when(r.at))}</span>` : "") +
          ((mixed.version && r.version) || (mixed.due && r.due) ? `<span class="share-row-t">${esc([mixed.version && r.version ? String(r.version) : "", mixed.due && r.due ? `Answer by ${dueWhen(r.due)}` : ""].filter(Boolean).join(" · "))}</span>` : "") + `</div>` +
        (rowItems(r).length ? ui.button(`Actions for ${r.name || r.email || "recipient"}`, { kind: "quiet", size: "s", icon: "more", iconOnly: true, cls: "share-row-m", attrs: `data-share-act="row" data-i="${i}" aria-haspopup="menu"` }) : "") +
      `</li>`;
    };
    let mixed = {}; /* the fields rows do not share: each row names its own version or deadline, the header the shared ones */
    let drawn = []; /* the rows as last drawn: a row button acts on the person it shows, even if the list moved since */
    const drawShared = () => {
      const rows = rowsOf();
      drawn = rows;
      /* the header names a sent day, deadline or version only when every row shares it; rows from different releases differ */
      const same = (f) => { const v = rows.map(f); return v.length && v.every((x) => x === v[0]) ? v[0] : ""; };
      const sentAt = same((r) => (r.sentAt ? day(r.sentAt) : "")), due = same((r) => r.due || ""), version = same((r) => String(r.version || ""));
      mixed = { due: rows.length > 1 && !due && rows.some((r) => r.due), version: rows.length > 1 && !version && rows.some((r) => r.version) };
      const head = [sentAt ? `Sent ${sentAt}` : "", due ? `Answer by ${dueWhen(due)}` : "", version || ""].filter(Boolean);
      const h = $("[data-share-head]");
      h.textContent = head.join(" · ");
      h.hidden = !head.length;
      $("[data-share-rows]").innerHTML = rows.map(rowHTML).join("");
      return rows;
    };
    const view = (name) => {
      const shared = name === "shared";
      if (shared) drawShared();
      root.querySelectorAll("[data-share-view]").forEach((v) => { v.hidden = v.getAttribute("data-share-view") !== (shared ? "shared" : "send"); });
      const f = shared ? $("[data-share-act=\"more\"]") : input;
      if (!o.still) requestAnimationFrame(() => { try { f.focus({ preventScroll: true }); } catch (e) { /* detached */ } });
    };

    /* a row copies only that person's own link, never the page */
    const copy = async (row) => {
      let link = "";
      try { link = await (row && o.copyLink ? o.copyLink(row) : call(o.copyLink)); } catch (e) { console.error(e); }
      if (!link && row) { ui.toast("That link is not available", { from: o.from }); return; }
      if (!link) link = location.href;
      try { await navigator.clipboard.writeText(String(link)); ui.toast(row && o.kind === "review" ? "Review link copied" : "Link copied", { from: o.from }); } catch (e) { ui.toast("Could not copy the link", { from: o.from }); }
    };
    const send = async () => {
      if (busy) return;
      if (!takeInput() || !people.length) { sendBtn.disabled = !people.length; return; }
      const p = payload();
      busy = true;
      sendBtn.disabled = true;
      setErr(sendErr, "");
      /* the caller's own words for a failure: an Error's message, a string, or {error} */
      const why = (x) => (typeof x === "string" ? x : x && typeof x.error === "string" ? x.error : x && typeof x.message === "string" ? x.message : "").trim();
      let failed = null;
      try {
        const r = await (typeof o.onSend === "function" ? o.onSend(p) : null);
        if (r && typeof r === "object" && "error" in r && r.error) failed = why(r) || true;
      } catch (e) {
        /* a failure the caller explains is shown by Send; only an unexplained one goes to the console */
        failed = why(e) || true;
        if (failed === true && e != null) console.error(e);
      }
      busy = false;
      if (failed) {
        drawTokens();
        setErr(sendErr, failed === true ? "Could not send. Try again." : failed);
        sendBtn.setAttribute("aria-describedby", sendErr.id);
        return;
      }
      sendBtn.removeAttribute("aria-describedby");
      const n = p.people.length;
      const said = typeof o.toast === "function" ? call(o.toast, p) : o.toast;
      const msg = said == null ? `Sent to ${n}` : String(said);
      people.length = 0;
      input.value = "";
      drawTokens();
      if (rowsOf().length) view("shared");
      else api.close();
      if (msg) ui.toast(msg, { from: o.from });
    };
    /* a row action's failure in the caller's words, or "" when it worked */
    const rowRun = async (fn, row, fallback) => {
      try {
        const r = await fn(row);
        return r && typeof r === "object" && r.error ? (typeof r.error === "string" ? r.error : fallback) : "";
      } catch (e) {
        if (!(e && e.message)) console.error(e);
        return (e && e.message) || (typeof e === "string" && e) || fallback;
      }
    };
    const rowMenu = (btn, row) => {
      const items = rowItems(row);
      if (!items.length) return;
      const pop = ui.popover(btn, `<div class="sg-menu" role="menu" aria-label="Recipient">` + items.map((m) =>
        `<button class="sg-menu-i" type="button" role="menuitem" data-share-row="${m.id}">${ui.icon(m.icon)}<span>${esc(m.label)}</span></button>`).join("") + `</div>`, { label: "Recipient", align: "end" });
      pop.panel.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-share-row]");
        if (!b) return;
        const act = b.getAttribute("data-share-row");
        ui.closeLayer(pop);
        if (act === "remind") {
          let said = null;
          const bad = await rowRun(async (r) => { const x = await o.onRemind(r); if (x && typeof x === "object" && typeof x.said === "string") said = x.said; return x; }, row, "Could not send the reminder. Try again.");
          const msg = bad || (said == null ? "Reminder sent" : said);
          if (msg) ui.toast(msg, { from: o.from });
          if (root.isConnected) drawShared();
        }
        else if (act === "copy") copy(row);
        else if (act === "revoke") {
          const bad = await rowRun(o.onRevoke, row, "Could not revoke. Try again.");
          if (bad) { ui.toast(bad, { from: o.from }); return; }
          if (!root.isConnected) return;
          drawShared();
          const again = root.querySelector(`[data-share-act="row"][data-i="${CSS.escape(btn.getAttribute("data-i") || "")}"]`) || $("[data-share-act=\"more\"]");
          if (again) requestAnimationFrame(() => again.focus({ preventScroll: true }));
        }
      });
    };

    root.addEventListener("click", (e) => {
      const g = e.target.closest("[data-share-group]");
      if (g) { addGroup(g.getAttribute("data-share-group")); input.focus(); return; }
      const b = e.target.closest("[data-share-act]");
      if (!b) { if (e.target.closest("[data-share-people]")) input.focus(); return; }
      const act = b.getAttribute("data-share-act");
      if (act === "remove") { people.splice(+b.getAttribute("data-i"), 1); drawTokens(); input.focus(); }
      else if (act === "send") send();
      else if (act === "copy") copy();
      else if (act === "preview") call(o.preview);
      else if (act === "more") view("send");
      else if (act === "row") { const row = drawn[+b.getAttribute("data-i")]; if (row) rowMenu(b, row); }
    });
    /* saved people as you type: name, email or office, the closest six, never someone already added */
    const dirEl = $("[data-share-dir]");
    let dirHits = [], dirAt = -1;
    const dirShow = (on) => { if (!dirEl) return; dirEl.hidden = !on; input.setAttribute("aria-expanded", String(on)); if (!on) { dirAt = -1; input.removeAttribute("aria-activedescendant"); } };
    const dirDraw = () => {
      if (!dirEl) return;
      const q = input.value.trim().toLowerCase();
      const all = q ? (call(o.directory) || []).filter((p) => p && EMAIL.test(String(p.email || "")) && !people.some((x) => x.email === String(p.email).toLowerCase())) : [];
      dirHits = all.filter((p) => [p.name, p.email, p.org].some((v) => String(v || "").toLowerCase().includes(q))).slice(0, 6);
      if (!dirHits.length) { dirEl.innerHTML = ""; dirShow(false); return; }
      dirAt = Math.min(Math.max(dirAt, 0), dirHits.length - 1);
      dirEl.innerHTML = dirHits.map((p, i) => `<li class="share-dir-i" role="option" id="${id}-dir-${i}" aria-selected="${i === dirAt}" data-share-dir-i="${i}">` +
        `<span class="share-dir-n"${p.name ? srcAttr(p.src) : ""}>${esc(p.name || p.email)}</span><span class="share-dir-o">${esc([p.org, p.name ? p.email : ""].filter(Boolean).join(" · "))}</span></li>`).join("");
      input.setAttribute("aria-activedescendant", `${id}-dir-${dirAt}`);
      dirShow(true);
    };
    const dirPick = (i) => { const p = dirHits[i]; if (!p) return; addPerson(p); input.value = ""; setErr(err, ""); dirShow(false); drawTokens(); input.focus(); };
    if (dirEl) {
      input.addEventListener("input", dirDraw);
      /* a press on a suggestion keeps focus in the field, so its blur never reads the half-typed name as an address */
      dirEl.addEventListener("mousedown", (e) => e.preventDefault());
      dirEl.addEventListener("click", (e) => { const li = e.target.closest("[data-share-dir-i]"); if (li) dirPick(+li.getAttribute("data-share-dir-i")); });
    }
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (dirEl && !dirEl.hidden && dirHits.length) {
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (step) { e.preventDefault(); dirAt = (dirAt + step + dirHits.length) % dirHits.length; dirDraw(); return; }
        if (e.key === "Enter" || e.key === "Tab" && input.value.trim() && !EMAIL.test(input.value.trim())) { e.preventDefault(); dirPick(dirAt); return; }
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); dirShow(false); return; }
      }
      if (e.key === "Enter" || e.key === ",") {
        if (!input.value.trim()) { if (e.key === ",") e.preventDefault(); return; }
        e.preventDefault();
        takeInput();
      } else if (e.key === "Backspace" && !input.value && people.length) {
        people.pop();
        drawTokens();
      } else if (e.key === "ArrowDown") {
        const c = root.querySelector("[data-share-group]");
        if (c) { e.preventDefault(); c.focus(); }
      }
    });
    input.addEventListener("blur", () => {
      setTimeout(() => { if (document.activeElement !== input) dirShow(false); }, 0);
      /* a half-typed saved name stays in the field; only something that looks like an address is read as one */
      if (input.value.trim() && (!dirEl || input.value.includes("@"))) takeInput();
    });
    input.addEventListener("input", () => { if (!err.hidden && !input.value) setErr(err, ""); });
    const chips = root.querySelector(".share-groups");
    if (chips) chips.addEventListener("keydown", (e) => {
      const all = [...chips.querySelectorAll("[data-share-group]")];
      const i = all.indexOf(document.activeElement);
      if (i < 0) return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); all[(i + 1) % all.length].focus(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); all[(i - 1 + all.length) % all.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); input.focus(); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); addGroup(all[i].getAttribute("data-share-group")); }
    });

    const api = {
      el: panel,
      close() { ui.closeLayer(rec); },
      view,
      refresh() { if (!$("[data-share-view=\"shared\"]").hidden) drawShared(); drawTokens(); },
      people: () => people.map((p) => ({ ...p })),
    };
    if (Array.isArray(o.people)) o.people.forEach((p) => { if (p) addPerson(p); });
    drawTokens();
    if (rowsOf().length && !people.length) view("shared");
    return api;
  };

  /* ---------- the component sheet ---------- */
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    const at = (h) => new Date(Date.now() - h * 36e5).toISOString();
    const due = (() => { const d = new Date(Date.now() + 4 * 864e5); return `${ymd(d)}T17:00`; })();
    const groups = () => [
      { id: "water", label: "Water users", people: [{ email: "chair@example.org", name: "Lee Chair", org: "Organization A" }, { email: "policy@example.org", name: "Ray Policy", org: "Organization B" }] },
      { id: "team", label: "Teammates", people: [{ email: "pat@example.com", name: "Pat Member", org: "" }] },
    ];
    const rows = [
      { id: "r1", name: "Lee Chair", email: "chair@example.org", org: "Organization A", status: "opened", at: at(5), sentAt: at(30), due, version: "Rev 3" },
      { id: "r2", name: "Ray Policy", email: "policy@example.org", org: "Organization B", status: "sent", at: at(30) },
      { id: "r3", name: "Pat Member", email: "pat@example.com", org: "", status: "answered", at: at(2) },
    ];
    const base = (extra = {}) => ({
      kind: "draft", title: "Share SB166", suggest: groups,
      access: [{ value: "comment", label: "Can comment" }, { value: "suggest", label: "Can suggest" }, { value: "view", label: "Can view" }],
      options: { due, sections: [{ id: "s1", label: "Section 1" }, { id: "s2", label: "Section 2" }], watermark: true, printLock: false },
      copyLink: (row) => `https://app.stategov.io/#/guest/demo${row ? `-${row.id}` : ""}`, preview: () => {}, ...extra,
    });
    kit.add({ id: "share-dialog", group: "Blocks", name: "Share dialog", frame: "phone", panes: "two",
      helper: "SG.share.open({kind, title, from, suggest, access, options: {due, sections, watermark, printLock}, recipients, people, note, toast, onSend, onRemind, onRevoke, copyLink, preview}) -> {el, close, view, refresh, people()} · SG.share.badge(rows)",
      variants: ["the trigger: one click opens the dialog (a dialog on desktop, a sheet on the phone)", "Send, opened with people and a note already in, and a failed send: the caller's message by Send, the dialog stays open", "Shared with: status per recipient, row menu Remind, Copy link, Revoke"],
      demo: (h) => {
        const sent = [];
        h.innerHTML = `<div class="doc-kit-cards"><div class="doc-kit-row">` +
          ui.button("Share", { kind: "primary", size: "s", icon: "share", attrs: "data-kit-share-open" }) +
          `<span class="doc-kit-badge" data-ui>${esc(S.badge(rows))}</span></div>` +
          `<div class="doc-kit-stage" data-kit-stage data-kit-share-stage="send"></div><div class="doc-kit-stage" data-kit-stage data-kit-share-stage="shared"></div></div>`;
        const trig = h.querySelector("[data-kit-share-open]");
        trig.addEventListener("click", () => S.open(base({
          from: trig, recipients: () => sent,
          onSend: (p) => { window.__sgShareKit = p; p.people.forEach((x, i) => sent.push({ id: `k${i}`, ...x, status: "sent", at: new Date().toISOString(), sentAt: new Date().toISOString(), due: p.due })); },
          onRemind: (r) => { window.__sgShareRemind = r && r.email; },
          onRevoke: (r) => { const x = sent.find((y) => y.id === r.id); if (x) { x.status = "revoked"; x.at = new Date().toISOString(); } },
        })));
        const rest = S.open(base({ host: h.querySelector("[data-kit-share-stage=send]"), still: true, as: "sheet", recipients: () => [],
          people: groups()[0].people, note: "Please look at section 1 by Friday.", onSend: () => ({ error: "Lee Chair's address bounced. Check it and send again." }) }));
        rest.el.querySelector("[data-share-act=\"send\"]").click();
        S.open(base({ host: h.querySelector("[data-kit-share-stage=shared]"), still: true, as: "sheet", recipients: () => rows }));
      } });
  }
})();
