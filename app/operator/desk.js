/* Operator bundle: the editorial desk (Wave 105C).
   core/auth.js requests this file, desk-command.js and desk.css only once Clerk confirmed the reader carries the
   operator role (SG.auth.isOperator()). Nobody else downloads it, so readers carry zero desk nodes and no desk keys.

   What it adds, for the operator only:
     the Desk mark     one quiet pill in the sidebar foot ("Desk 3" while held actions wait), via SG.shell's foot hook
     Cmd/Ctrl+Shift+K  opens and closes the drawer (core/shell.js routes the key here once SG.desk exists)
     the drawer        Inbox (BLR quarantine), Bills (hide_bill), Notes and events (manual events, desk notes, 24h
                       reconcile), Log (every overlay with Undo), plus the desk command line and the Desk mode switch
     Desk mode         a handle on the bill head, each History action, each Bills row and each hearing row, with
                       Suppress, Override and Note. Off by default; nothing is drawn while it is off.

   Writes go to the platform's editorial overlays (POST /admin/editorial-overlays, DELETE /admin/editorial-overlays/:id).
   Moderation kinds (suppress_action, approve_quarantined, hide_bill) need a platform admin; the service answers 403
   otherwise and the drawer says so. Readers only ever see the result: a "Desk update" stamp with a time. */
(() => {
  "use strict";
  const SG = window.SG;
  const { ui, esc } = SG;
  const db = SG.db, E = SG.lane?.bill?.editorial;
  if (!db || !E || SG.desk) return;
  const ENDPOINT = "/admin/editorial-overlays";
  const STATE = "AR";
  const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
  const KEYS = MAC ? "⌘⇧K" : "Ctrl Shift K";
  const active = () => SG.auth?.isOperator?.() === true;
  const stamp = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const when = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? stamp.format(t) : ""; };
  const age = (iso) => {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return "";
    const h = Math.max(0, Math.floor((Date.now() - t) / 36e5));
    return h < 1 ? "under 1h" : h < 48 ? `${h}h` : `${Math.floor(h / 24)}d`;
  };
  const ICON = (name) => ui.icon(name);

  const D = {
    mode: false, layer: null, tab: "inbox", dirty: false,
    inbox: { st: "idle", items: [] }, ov: { st: "idle", rows: [] },
    q: "", hide: null, re: null, kind: "event", busy: false,
  };
  const TABS = [["inbox", "Inbox"], ["bills", "Bills"], ["notes", "Notes & events"], ["log", "Log"], ["usage", "Usage"]];
  const UA = () => SG._opAnalytics || null;
  const hmOn = () => !!UA()?.heatmapOn?.();

  /* ---------- labels: overlays carry only record ids, so the desk remembers what it named ---------- */
  const LABELS = "desk_labels";
  const labels = () => SG.store.get(LABELS, {}) || {};
  const remember = (id, label) => { if (id && label) SG.store.set(LABELS, { ...labels(), [id]: label }); };
  const labelOf = (row) => {
    const known = labels()[row.target_id] || D.inbox.items.find((i) => i.action_id === row.target_id)?.bill;
    if (known) return known;
    return row.target_type === "bill_action" ? "Held action" : row.target_type === "meeting" ? "Meeting" : "Bill record";
  };

  /* ---------- platform calls ---------- */
  const fail = (r, what) => new Error(r.status === 403 ? "A platform admin account is required for this desk change."
    : r.status === 401 ? "Sign in again to use the desk." : `Could not ${what}.`);
  const write = async (body, label) => {
    const r = await SG.platform.post(ENDPOINT, { jurisdiction: STATE, note: null, ...body });
    if (!r.ok) throw fail(r, "save the desk change");
    const saved = r.body?.editorial_overlay || r.body || {};
    if (!saved.id) throw new Error("The desk did not return an override ID.");
    const row = { jurisdiction: STATE, ...body, status: "active", created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      operator_name: SG.account?.name || "", ...saved };
    remember(row.target_id, label);
    D.ov.rows = [...D.ov.rows.filter((x) => x.id !== row.id), row];
    D.dirty = true;
    return row;
  };
  const revoke = async (id) => {
    const r = await SG.platform.del(ENDPOINT + "/" + encodeURIComponent(id));
    if (!r.ok && r.status !== 404) throw fail(r, "undo the desk change");
    D.ov.rows = D.ov.rows.map((x) => (x.id === id ? { ...x, status: "revoked", updated_at: new Date().toISOString() } : x));
    D.dirty = true;
  };
  const loadInbox = async () => {
    D.inbox.st = "loading";
    const r = await SG.platform.get(`/anomalies?rule=blr_action_quarantine&jurisdiction=${STATE}&limit=200`, { timeout: 8000 });
    if (!r.ok || !Array.isArray(r.body)) { D.inbox.st = "error"; return; }
    const seen = new Set();
    D.inbox.items = r.body.flatMap((a) => {
      const p = a.payload || {}, s = p.suspect_row || {};
      const key = s.action_id || a.id;
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ id: a.id, rule: p.blr_rule || "BLR", held: p.mode === "live", bill: p.bill_id || s.bill || "", session: p.session || s.session || "",
        action_id: s.action_id || null, text: s.action_description || "", date: s.action_date || "", why: p.detail || "",
        prior: p.prior_state || null, candidates: (p.candidate_bills || []).filter((c) => typeof c === "string"), at: a.surfaced_at }];
    });
    D.inbox.st = "ok";
  };
  const loadOverlays = async () => {
    D.ov.st = "loading";
    const r = await SG.platform.get(`${ENDPOINT}?jurisdiction=${STATE}`, { timeout: 8000 });
    if (!r.ok || !Array.isArray(r.body)) { D.ov.st = "error"; return; }
    D.ov.rows = r.body;
    D.ov.st = "ok";
  };
  const refresh = async () => { await Promise.all([loadInbox(), loadOverlays()]); paint(); };

  /* the held action's resolution, read from the moderation overlay on it */
  const MOD = { suppress_action: "Suppressed", approve_quarantined: "Approved" };
  const resolution = (item) => {
    const row = item.action_id && D.ov.rows.find((r) => r.status === "active" && r.target_type === "bill_action" &&
      r.target_id === item.action_id && MOD[r.overlay_kind]);
    if (!row) return null;
    const re = /^Re-attributed to (\S+)/.exec(row.payload?.reason || "");
    return { row, text: re ? `Moved to ${re[1]}` : MOD[row.overlay_kind] };
  };
  const pending = () => D.inbox.items.filter((i) => !resolution(i));
  const heldN = () => (D.inbox.st === "ok" ? pending().filter((i) => i.held).length : 0);

  /* ---------- the Desk mark in the sidebar foot ---------- */
  const footMark = () => {
    if (!active()) return "";
    const n = heldN();
    return `<button type="button" class="op-mark" data-op data-desk-a="open" data-mode="${D.mode ? 1 : 0}" data-held="${n ? 1 : 0}" aria-haspopup="dialog"` +
      ` aria-keyshortcuts="Control+Shift+K Meta+Shift+K" aria-label="${n ? `Desk, ${n} held` : "Desk"}" title="Desk · ${KEYS}">` +
      `<span>Desk</span>${n ? `<span class="op-mark-n" aria-hidden="true">${n}</span>` : ""}</button>`;
  };
  const paintMark = () => {
    const html = footMark();
    document.querySelectorAll(".sg-foot").forEach((foot) => {
      if (foot.closest("[data-device]")) return;
      const old = foot.querySelector(":scope > .op-mark");
      if (!html) { old?.remove(); return; }
      if (old) { old.outerHTML = html; return; }
      const end = foot.querySelector(":scope > .sg-foot-set, :scope > .sg-foot-in");
      if (end) end.insertAdjacentHTML("beforebegin", html); else foot.insertAdjacentHTML("beforeend", html);
    });
  };

  /* ---------- drawer ---------- */
  const tabs = () => TABS.map(([k, l]) => `<button type="button" role="tab" id="op-tab-${k}" aria-controls="op-panel" aria-selected="${D.tab === k}" tabindex="${D.tab === k ? 0 : -1}" data-desk-a="tab" data-v="${k}">` +
    `${esc(l)}${k === "inbox" && heldN() ? `<span class="op-tab-n">${heldN()}</span>` : ""}</button>`).join("");
  const btn = (label, kind, attrs, icon) => ui.button(label, { kind, size: "s", icon, attrs });
  const empty = (title, retry) => `<div class="op-empty"><b>${esc(title)}</b>${retry ? btn("Try again", "secondary", `data-desk-a="retry"`, "again") : ""}</div>`;
  const loading = (what) => `<div class="op-empty" aria-busy="true"><b>Loading ${esc(what)}</b></div>`;
  const stage = (p) => p && (p.stage || p.location_chamber) ? [p.stage && String(p.stage).replace(/_/g, " "), p.location_chamber && `${p.location_chamber === "S" ? "Senate" : p.location_chamber === "H" ? "House" : p.location_chamber}`].filter(Boolean).join(", ") : "";

  const tabInbox = () => {
    if (D.inbox.st === "loading" || D.inbox.st === "idle") return loading("the inbox");
    if (D.inbox.st === "error") return empty("The inbox did not load", true);
    if (!D.inbox.items.length) return empty("Inbox clear");
    const open = pending(), done = D.inbox.items.filter(resolution);
    return (open.length ? "" : empty("Inbox clear")) + `<ul class="op-list">` + open.map((h) => {
      const at = `data-id="${esc(h.id)}"`, likely = h.candidates[0];
      const noId = h.action_id ? "" : " disabled";
      const acts = D.re === h.id
        ? `<input class="sg-input op-in-s" data-f="re" aria-label="Move to bill" placeholder="Bill" value="${esc(likely || "")}">` +
          btn("Move", "primary", `data-desk-a="q-move" ${at}${noId}`) + btn("Cancel", "quiet", `data-desk-a="q-re" data-id=""`)
        : btn("Suppress", "secondary", `data-desk-a="q-sup" ${at}${noId}`) + btn("Approve", "secondary", `data-desk-a="q-ok" ${at}${noId}`) +
          btn(likely ? `Re-attribute to ${likely}` : "Re-attribute", likely ? "primary" : "secondary", `data-desk-a="${likely ? "q-move" : "q-re"}" ${at}${noId}`) +
          (likely ? ui.button("Choose another bill", { kind: "quiet", size: "s", iconOnly: true, icon: "chev", attrs: `data-desk-a="q-re" ${at}${noId}` }) : "");
      const prior = stage(h.prior);
      return `<li class="op-q"><div class="op-q-top"><span class="op-q-id">${esc(h.rule)}</span><span>${h.held ? "Held" : "Flagged"} ${esc(age(h.at))}</span></div>` +
        `<p class="op-q-t"><b>${esc(h.bill)}</b>${esc(h.text || "Action")}</p>` +
        `<p class="op-q-why"><b>${h.held ? "Held" : "Flagged"}</b> ${esc(h.why)}${prior ? ` Prior: ${esc(prior)}.` : ""}${likely ? ` Likely ${esc(likely)}.` : ""}</p>` +
        `<div class="op-q-acts">${acts}</div></li>`;
    }).join("") + done.map((h) => {
      const r = resolution(h);
      return `<li class="op-q" data-done="1"><span><b>${esc(h.rule)}</b> · ${esc(h.bill)} ${esc(h.text)} · ${esc(r.text)}</span>` +
        `<button type="button" class="op-undo" data-desk-a="undo" data-id="${esc(r.row.id)}">Undo</button></li>`;
    }).join("") + `</ul>`;
  };

  const catalog = () => { try { return SG.lane.bills.all() || []; } catch (e) { return []; } };
  const titleOf = (b) => { try { return SG.lane.bills.title(b) || b.title || ""; } catch (e) { return b.title || ""; } };
  const hiddenRows = () => D.ov.rows.filter((r) => r.overlay_kind === "hide_bill" && r.status === "active");
  const REASONS = ["Test record", "Duplicate record", "Filed in error", "Other"];
  const hideForm = (key) => `<div class="op-hb-f"><select class="sg-input" data-f="why" aria-label="Reason">${REASONS.map((r) => `<option>${r}</option>`).join("")}</select>` +
    `<input class="sg-input" data-f="hnote" placeholder="Note" aria-label="Note">${btn("Hide bill", "primary", `data-desk-a="b-do" data-id="${esc(key)}"`)}${btn("Cancel", "quiet", `data-desk-a="b-hide" data-id=""`)}</div>`;
  const billResults = () => {
    const q = D.q.trim().toLowerCase();
    if (!q) return "";
    const hidden = new Set(hiddenRows().map((r) => labels()[r.target_id]));
    const res = catalog().filter((b) => !hidden.has(b.id) && (b.id.toLowerCase().startsWith(q) || titleOf(b).toLowerCase().includes(q))).slice(0, 8);
    if (!res.length) return `<p class="op-meta op-pad">No bill matches</p>`;
    return `<ul class="op-list">` + res.map((b) => `<li class="op-hb"><p class="op-hb-t"><b>${esc(b.id)}</b>${esc(titleOf(b))}<span class="op-meta"> · ${esc(b.key.split(":")[0])}</span></p>` +
      (D.hide === b.key ? hideForm(b.key) : btn("Hide", "secondary", `data-desk-a="b-hide" data-id="${esc(b.key)}"`)) + `</li>`).join("") + `</ul>`;
  };
  const tabBills = () => {
    const hidden = hiddenRows();
    return `<div class="op-pad"><input class="sg-input" type="search" data-f="q" value="${esc(D.q)}" placeholder="Bill number or title" aria-label="Find a bill" autocomplete="off"></div>` +
      `<div data-desk-res>${billResults()}</div>` +
      `<h3 class="op-sec">Hidden from readers · ${D.ov.st === "ok" ? hidden.length : "…"}</h3>` +
      (D.ov.st === "error" ? empty("The hidden bills did not load", true) : !hidden.length ? "" : `<ul class="op-list">` + hidden.map((h) =>
        `<li class="op-hb"><p class="op-hb-t"><b>${esc(labelOf(h))}</b></p>${btn("Restore", "secondary", `data-desk-a="undo" data-id="${esc(h.id)}"`, "undo")}` +
        `<p class="op-meta">${esc([h.payload?.reason, h.operator_name, when(h.created_at || h.updated_at), h.note].filter(Boolean).join(" · "))}</p></li>`).join("") + `</ul>`);
  };

  const EVENTS = [["vote pass", "Committee vote, passed"], ["vote fail", "Committee vote, failed"], ["amend adopted", "Amendment adopted"],
    ["amend filed", "Amendment filed"], ["amend failed", "Amendment failed"], ["amend withdrawn", "Amendment withdrawn"]];
  const noteRows = () => D.ov.rows.filter((r) => r.overlay_kind === "manual_event" || r.overlay_kind === "editorial_note")
    .sort((a, b) => Date.parse(b.created_at || b.updated_at) - Date.parse(a.created_at || a.updated_at));
  const reconcile = (n) => {
    if (n.status === "reconciled") return `<div class="op-rc-st" data-st="ok">${ICON("check")}<span>Official record matched · retired</span></div>`;
    if (n.status === "revoked") return `<div class="op-rc-st" data-st="off"><span>Retired</span></div>`;
    const end = Date.parse(n.expires_at) || (Date.parse(n.created_at || n.updated_at) + 864e5);
    const left = Math.ceil((end - Date.now()) / 36e5);
    if (n.status === "expired" || left <= 0) return `<div class="op-rc-st" data-st="late"><span>No official match at 24h</span>` +
      `<button type="button" class="op-undo" data-desk-a="n-keep" data-id="${esc(n.id)}">Keep 24h</button><button type="button" class="op-undo" data-desk-a="undo" data-id="${esc(n.id)}">Retire</button></div>`;
    const pct = Math.max(0, Math.min(100, Math.round(((24 - Math.min(24, left)) / 24) * 100)));
    return `<div class="op-rc-st" data-st="wait"><span class="op-rc-bar" role="img" aria-label="${pct}% of 24 hours"><i style="width:${pct}%"></i></span>` +
      `<span>Waiting on the official record · ${left}h left</span><button type="button" class="op-undo" data-desk-a="undo" data-id="${esc(n.id)}">Retire</button></div>`;
  };
  const tabNotes = () => `<form class="op-nw" data-desk-form="note"><div class="op-seg" role="group" aria-label="Kind">` +
    [["event", "Manual event"], ["note", "Desk note"]].map(([v, l]) => `<button type="button" data-desk-a="kind" data-v="${v}" aria-pressed="${D.kind === v}">${l}</button>`).join("") + `</div>` +
    `<div class="op-nw-r"><input class="sg-input op-in-s" data-f="nbill" placeholder="Bill" aria-label="Bill" autocomplete="off">` +
    (D.kind === "event" ? `<select class="sg-input" data-f="ntype" aria-label="Event">${EVENTS.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>` : "") + `</div>` +
    `<div class="op-nw-r"><input class="sg-input" data-f="ntext" placeholder="${D.kind === "event" ? "Tally 12-3 or amendment H1" : "Note"}" aria-label="Detail" autocomplete="off">` +
    `${ui.button("Publish", { kind: "primary", size: "s", type: "submit" })}</div><p class="op-err" role="alert" hidden></p></form>` +
    (D.ov.st === "loading" || D.ov.st === "idle" ? loading("notes and events") : D.ov.st === "error" ? empty("Notes and events did not load", true)
      : `<ul class="op-list">` + noteRows().map((n) => `<li class="op-rc" data-st="${esc(n.status)}"><div class="op-rc-top"><b>${esc(labelOf(n))}</b>` +
        `<span>${n.overlay_kind === "manual_event" ? "Manual event" : "Desk note"}</span><span>${esc(when(n.created_at || n.updated_at))}</span></div>` +
        `<p class="op-rc-x">${esc(n.overlay_kind === "editorial_note" ? n.payload?.note || "" : E.value(n.payload))}</p>${reconcile(n)}</li>`).join("") + `</ul>`);

  const KIND = { suppress_action: "Suppressed a held action", approve_quarantined: "Approved a held action", hide_bill: "Hid", manual_event: "Manual event on",
    editorial_note: "Desk note on", status_override: "Override on", field_override: "Override on" };
  const logText = (r) => {
    const p = r.payload || {};
    const what = r.overlay_kind === "editorial_note" ? p.note : r.overlay_kind === "manual_event" ? E.value(p)
      : r.overlay_kind === "status_override" ? E.value(p.disposition ?? p.is_deferred ?? p.is_cancelled) : r.overlay_kind === "field_override" ? `${p.field}: ${E.value(p.value)}` : p.reason;
    return `${KIND[r.overlay_kind] || r.overlay_kind} ${labelOf(r)}${what ? `: ${what}` : ""}`;
  };
  const tabLog = () => {
    if (D.ov.st === "loading" || D.ov.st === "idle") return loading("the log");
    if (D.ov.st === "error") return empty("The log did not load", true);
    const rows = [...D.ov.rows].sort((a, b) => Date.parse(b.updated_at || b.created_at) - Date.parse(a.updated_at || a.created_at));
    if (!rows.length) return empty("No desk changes yet");
    const STATUS = { revoked: "Undone", reconciled: "Matched the official record", expired: "Expired" };
    return `<ul class="op-list">` + rows.map((r) => `<li class="op-lg" data-undone="${r.status === "revoked" ? 1 : 0}"><time datetime="${esc(r.updated_at || r.created_at || "")}">${esc(when(r.updated_at || r.created_at))}</time>` +
      `<p>${esc(logText(r))}<br><small>${esc([r.operator_name, STATUS[r.status]].filter(Boolean).join(" · "))}</small></p>` +
      (r.status === "active" ? `<button type="button" class="op-undo" data-desk-a="undo" data-id="${esc(r.id)}">Undo</button>` : `<span></span>`) + `</li>`).join("") + `</ul>`;
  };
  const PANELS = { inbox: tabInbox, bills: tabBills, notes: tabNotes, log: tabLog, usage: () => UA()?.renderTab?.() || "" };

  const drawerHTML = () => `<aside class="op-dr" data-op data-tab="${D.tab}" role="dialog" aria-modal="true" aria-labelledby="op-dr-t" tabindex="-1">` +
    `<header class="op-dr-h"><div class="op-dr-hd"><h2 class="op-dr-t" id="op-dr-t">Desk</h2><p class="op-dr-s">${esc(SG.account?.name || "")} · operator</p></div>` +
    `<div class="op-dr-sws">` +
    `<button type="button" class="op-sw" role="switch" aria-checked="${D.mode}" data-desk-a="mode"><span class="op-sw-k" aria-hidden="true"></span>Desk mode</button>` +
    `<button type="button" class="op-sw" role="switch" aria-checked="${hmOn()}" data-desk-a="heatmap"><span class="op-sw-k" aria-hidden="true"></span>Heatmap</button>` +
    `</div>` +
    ui.button("Close", { kind: "quiet", size: "s", iconOnly: true, icon: "x", attrs: "data-close" }) + `</header>` +
    `<form class="op-cmd" data-desk-form="cmd"><input class="sg-input" name="c" data-desk-cmd aria-label="Desk command" placeholder="HB1001 vote pass 12-3" autocomplete="off" spellcheck="false">` +
    `${ui.button("Apply", { kind: "primary", size: "s", type: "submit", attrs: "disabled" })}</form><div class="op-cmd-st" role="status" aria-live="polite"></div>` +
    `<div class="op-tabs" role="tablist" aria-label="Desk workflows" data-desk-tabs>${tabs()}</div>` +
    `<div class="op-b" role="tabpanel" id="op-panel" aria-labelledby="op-tab-${D.tab}" tabindex="0" data-desk-panel>${PANELS[D.tab]()}</div></aside>`;

  /* repaint the drawer in place; focus goes back to the same control when it is still there */
  const paint = () => {
    paintMark();
    const dr = D.layer && D.layer.panel;
    if (!dr || !dr.isConnected) return;
    dr.dataset.tab = D.tab;
    const a = document.activeElement, inPanel = a && dr.contains(a) && a.closest("[data-desk-panel],[data-desk-tabs]");
    const key = inPanel && (a.dataset.f ? `[data-f="${a.dataset.f}"]`
      : a.dataset.uaF ? `[data-ua-f="${a.dataset.uaF}"]`
      : a.dataset.ua ? `[data-ua="${a.dataset.ua}"]${a.dataset.v ? `[data-v="${CSS.escape(a.dataset.v)}"]` : ""}`
      : a.dataset.deskA ? `[data-desk-a="${a.dataset.deskA}"]${a.dataset.id ? `[data-id="${CSS.escape(a.dataset.id)}"]` : a.dataset.v ? `[data-v="${a.dataset.v}"]` : ""}` : null);
    const caret = a && a.dataset?.f && typeof a.selectionStart === "number" ? a.selectionStart : null;
    dr.querySelector("[data-desk-tabs]").innerHTML = tabs();
    const panel = dr.querySelector("[data-desk-panel]");
    panel.setAttribute("aria-labelledby", `op-tab-${D.tab}`);
    panel.innerHTML = PANELS[D.tab]();
    const sw = dr.querySelector('.op-sw[data-desk-a="mode"]');
    if (sw) sw.setAttribute("aria-checked", String(D.mode));
    const hsw = dr.querySelector('.op-sw[data-desk-a="heatmap"]');
    if (hsw) hsw.setAttribute("aria-checked", String(hmOn()));
    if (inPanel) {
      const next = (key && dr.querySelector(key)) || (a.dataset.deskA === "tab" ? dr.querySelector(`#op-tab-${D.tab}`) : panel);
      next.focus({ preventScroll: true });
      if (caret != null && next.setSelectionRange) try { next.setSelectionRange(caret, caret); } catch (e) { /* not a text field */ }
    }
  };
  const open = (from, tab) => {
    if (!active()) return;
    if (tab) D.tab = tab;
    if (D.tab === "usage") UA()?.ensureLoaded?.();
    if (D.layer && D.layer.panel.isConnected) { paint(); return; }
    D.layer = ui.layer("dialog", drawerHTML(), { from: from || document.activeElement, focus: "[data-desk-cmd]", onClose: () => {
      D.layer = null;
      paintMark();
      if (D.dirty) { D.dirty = false; SG.render(); }
    } });
    D.layer.layer.classList.add("op-layer");
    refresh();
  };
  const close = () => { if (D.layer) ui.closeLayer(D.layer); };
  const toggle = () => (D.layer && D.layer.panel.isConnected ? close() : open(document.activeElement));

  /* ---------- Desk mode: handles on records ---------- */
  const handle = (kind, ref, label, extra = "") => `<button type="button" class="op-h" data-op data-desk-a="handle" data-kind="${kind}" data-ref="${esc(ref)}"${extra}` +
    ` aria-haspopup="dialog" aria-label="Desk actions, ${esc(label)}" title="Desk actions">${ICON("more")}</button>`;
  const rec = (kind, ref, label) => `<div class="op-rec" data-op>${handle(kind, ref, label)}</div>`;
  const decorate = () => {
    if (!D.mode || !active()) return;
    const view = document.getElementById("view");
    if (!view) return;
    const art = view.querySelector("article.bill[data-record-ref]");
    if (art && !art.querySelector(":scope > .op-rec")) {
      const id = art.querySelector(':scope > [data-part="id"]');
      if (id) id.insertAdjacentHTML("afterend", rec("bill", art.dataset.recordRef, art.dataset.bill || "this bill"));
      art.querySelectorAll('.bill-tl-row:not([data-kind="moment"]):not([data-kind="next"]):not([data-kind="live"])').forEach((row) => {
        if (row.querySelector(":scope > .op-h")) return;
        const text = row.querySelector(".bill-tl-t")?.textContent.trim() || "";
        row.insertAdjacentHTML("beforeend", handle("action", art.dataset.recordRef, text.slice(0, 60) || "this action", ` data-text="${esc(text)}"`));
      });
    }
    view.querySelectorAll(".bl-row-w > a.bl-row[data-bill-key]").forEach((a) => {
      const w = a.parentElement;
      if (w.querySelector(":scope > .op-h")) return;
      const key = a.dataset.billKey;
      w.insertAdjacentHTML("beforeend", handle("bill", "bill:" + key, key.split(":").pop()));
    });
    view.querySelectorAll('.cal-r[data-kind="hearing"][data-ref^="hearing:"]').forEach((row) => {
      if (row.querySelector(":scope > .op-rec")) return;
      const b = row.querySelector(":scope > .cal-r-b");
      if (b) b.insertAdjacentHTML("afterend", rec("meeting", row.dataset.ref, row.querySelector(".cal-r-n b")?.textContent.trim() || "this hearing"));
    });
    view.querySelectorAll('.editorial-badge[data-src^="editorial:"]').forEach((badge) => {
      if (badge.nextElementSibling?.matches(".op-badge-undo")) return;
      const id = decodeURIComponent(badge.dataset.src.slice("editorial:".length));
      badge.insertAdjacentHTML("afterend", `<button type="button" class="op-undo op-badge-undo" data-op data-desk-a="undo-badge" data-id="${esc(id)}">Undo override</button>`);
    });
  };
  const undecorate = () => document.querySelectorAll("#view [data-op]").forEach((el) => el.remove());
  let watch = null, queued = false;
  const setMode = (on) => {
    D.mode = !!on && active();
    document.body.toggleAttribute("data-desk-mode", D.mode);
    if (D.mode) {
      decorate();
      if (!watch) {
        watch = new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; decorate(); }); });
        const view = document.getElementById("view");
        if (view) watch.observe(view, { childList: true, subtree: true });
      }
    } else {
      watch?.disconnect();
      watch = null;
      undecorate();
    }
    paint();
  };

  /* the handle's actions: Suppress, Override, Note */
  const heldFor = (ref, text) => {
    const number = ref.split(":").pop();
    return D.inbox.items.find((i) => i.action_id && i.bill === number && !resolution(i) && (!text || i.text === text)) || null;
  };
  const menu = (b) => {
    const kind = b.dataset.kind, ref = b.dataset.ref, text = b.dataset.text || "";
    const held = kind === "action" ? heldFor(ref, text) : null;
    const item = (label, a, icon, off) => `<button type="button" class="sg-menu-i op-mi" data-desk-a="${a}" data-kind="${kind}" data-ref="${esc(ref)}"` +
      `${text ? ` data-text="${esc(text)}"` : ""}${held ? ` data-id="${esc(held.id)}"` : ""}${off ? ` disabled title="${esc(off)}"` : ""}>${ICON(icon)}<span>${label}</span></button>`;
    const sup = kind === "meeting" ? "" : item("Suppress", kind === "action" ? "row-sup" : "hide-open", "x",
      kind === "action" && !held ? "Only a held action can be suppressed from here" : "");
    return `<div class="op-menu" role="group" aria-label="Desk actions">${sup}${item("Override", "row-ovr", "amend")}${item("Note", "row-note", "comment")}</div>`;
  };

  /* the override form (formerly the page head's Desk override button), now opened from a record handle */
  const options = (entries) => entries.map(([key, name]) => `<option value="${esc(key)}">${esc(name)}</option>`).join("");
  function overrideForm(target, from, preset) {
    if (!active()) return;
    const meeting = target.type === "meeting";
    const meetings = meeting ? [] : db.editorialMeetings(target.jurisdiction);
    const subjects = target.bills;
    const fields = Object.entries(E.fields).filter(([key]) => {
      if (key === "is_cancelled") return meeting;
      if (key === "disposition") return !meeting;
      if (key === "is_deferred") return meeting ? subjects.length : meetings.length;
      return key !== "manual_event" || !meeting || subjects.length;
    });
    const formHtml = `<form class="editorial-form"><label>Field<select name="field">${options(fields)}</select></label>` +
      `<label data-part-field="subject" hidden>Agenda bill<select name="subject">${options(subjects.map((b) => [b.ref, b.label]))}</select></label>` +
      `<label data-part-field="meeting" hidden>Meeting<select name="meeting"><option value="">Choose meeting</option>${options(meetings.map((m) => [m.id, m.label]))}</select></label>` +
      '<label data-part-field="value">Desk update<input name="value"></label>' +
      '<label data-part-field="flag" hidden><span data-flag-label>Deferred</span><select name="flag"><option value="">Choose</option><option value="yes">Yes</option><option value="no">No</option></select></label>' +
      `<label data-part-field="motion" hidden>Motion<select name="motion"><option value="">Choose motion</option>${options(Object.entries(E.motions))}</select></label>` +
      '<label data-part-field="outcome" hidden>Outcome<select name="outcome"><option value="">Choose outcome</option><option value="passed">Passed</option><option value="failed">Failed</option></select></label>' +
      '<label>Operator note (optional)<textarea name="note" rows="2"></textarea></label>' +
      '<dl class="editorial-preview"><div><dt data-ui>Official record</dt><dd data-official></dd></div><div><dt data-ui>Desk update</dt><dd data-preview data-ui></dd></div></dl>' +
      '<p class="editorial-error" role="alert" hidden></p><button type="submit" class="sg-btn sg-btn--primary">Save override</button></form>';
    const sheet = ui.sheet(formHtml, { title: "Desk override", from, focus: '[name="field"]' });
    sheet.layer.classList.add("op-layer");
    const form = sheet.panel.querySelector("form");
    if (preset && fields.some(([k]) => k === preset)) form.elements.field.value = preset;
    const get = (name) => form.elements.namedItem(name).value.trim();
    const show = (name, visible) => { form.querySelector(`[data-part-field="${name}"]`).hidden = !visible; };
    const entry = () => {
      const field = get("field"), note = get("note");
      const subject = meeting && ["is_deferred", "manual_event"].includes(field) ? subjects.find((b) => b.ref === get("subject")) : null;
      const selected = meetings.find((m) => m.id === get("meeting"));
      let value = get("value"), kind = "status_override", payload, official = target.status;
      if (field === "is_deferred" || field === "is_cancelled") {
        value = get("flag") === "yes";
        payload = { [field]: value };
        if (field === "is_deferred") payload.meeting_id = meeting ? target.id : selected?.id;
        official = field === "is_cancelled" ? target.cancelled : subject?.deferred ?? selected?.bills.find((b) => b.ref === target.ref)?.deferred;
      } else if (field === "manual_event") {
        kind = "manual_event";
        value = payload = { event_type: "committee_vote", motion_type: get("motion"), outcome: get("outcome"), ...(meeting && target.date ? { date: target.date } : {}) };
        official = null;
      } else if (field === "editorial_note") {
        kind = "editorial_note";
        payload = { note: value };
        official = null;
      } else payload = { disposition: value };
      const previous = db.editorialRows(target).find((r) => r.field === field && (!subject || r.bill_ref === subject.ref));
      return { field, value, kind, payload, subject, note, official_value: previous ? previous.official_value : official };
    };
    const preview = () => {
      const field = get("field"), vote = field === "manual_event", defer = field === "is_deferred", flag = defer || field === "is_cancelled";
      show("subject", meeting && (vote || defer));
      show("meeting", !meeting && defer);
      show("flag", flag);
      show("value", !flag && !vote);
      show("motion", vote);
      show("outcome", vote);
      form.querySelector("[data-flag-label]").textContent = defer ? "Deferred" : "Cancelled";
      const edit = entry();
      const valid = vote ? !!(edit.value.motion_type && edit.value.outcome) : flag ? !!get("flag") && (!defer || !!edit.payload.meeting_id) : edit.value !== "";
      form.querySelector("[data-official]").textContent = E.value(edit.official_value);
      form.querySelector("[data-preview]").textContent = valid ? E.value(edit.value) : "";
      form.querySelector("[type=submit]").disabled = !valid;
    };
    form.oninput = preview;
    preview();
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (form.inert || !active()) return;
      form.inert = true;
      try {
        const row = await db.saveEditorial(target, entry());
        remember(target.id, target.ref.split(":").pop());
        if (sheet.layer.isConnected) ui.closeLayer(sheet, true);
        loadOverlays().then(paint);
        SG.render();
        ui.toast(row.local ? "Override saved on this device" : "Override saved");
      } catch (error) {
        const msg = form.querySelector('[role="alert"]');
        msg.textContent = error.message;
        msg.hidden = false;
      } finally { form.inert = false; }
    };
  }

  /* hide_bill: the record leaves every reader surface the platform serves until Restore */
  const recordId = async (ref) => {
    const t = db.editorialTarget(ref);
    if (t.id) return t.id;
    const [, session, number] = ref.split(":");
    const r = await SG.platform.get(db.billEndpoint(t), { timeout: 8000 });
    return r.ok && r.body?.session_code === session && r.body.bill_id === number ? r.body.id : null;
  };
  const hideBill = async (ref, reason, note) => {
    const id = await recordId(ref);
    if (!id) throw new Error("The official record ID is unavailable.");
    const row = await write({ target_type: "bill", target_id: id, overlay_kind: "hide_bill", payload: { reason }, note: note || null }, ref.split(":").pop());
    ui.toast(`Hid ${ref.split(":").pop()} from readers`, { undo: () => revoke(row.id).then(paint).catch((e) => ui.toast(e.message)) });
    return row;
  };
  const hideSheet = (ref, from) => {
    const sheet = ui.sheet(`<form class="editorial-form" data-desk-form="hide"><label>Reason<select name="why">${REASONS.map((r) => `<option>${r}</option>`).join("")}</select></label>` +
      `<label>Note (optional)<input name="note"></label><p class="editorial-error" role="alert" hidden></p>` +
      `<button type="submit" class="sg-btn sg-btn--primary">Hide ${esc(ref.split(":").pop())}</button></form>`,
      { title: "Hide bill from readers", from, focus: '[name="why"]' });
    sheet.layer.classList.add("op-layer");
    const form = sheet.panel.querySelector("form");
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (form.inert) return;
      form.inert = true;
      try {
        await hideBill(ref, form.elements.why.value, form.elements.note.value.trim());
        if (sheet.layer.isConnected) ui.closeLayer(sheet, true);
        paint();
      } catch (error) {
        const msg = form.querySelector('[role="alert"]');
        msg.textContent = error.message;
        msg.hidden = false;
      } finally { form.inert = false; }
    };
  };
  const settle = async (item, kind, reason) => {
    if (!item?.action_id) throw new Error("The held action ID is unavailable.");
    await write({ target_type: "bill_action", target_id: item.action_id, overlay_kind: kind, payload: reason ? { reason } : {} }, item.bill);
  };

  /* ---------- the desk command line ---------- */
  const cmdUpdate = (form) => {
    const input = form.elements.c, st = form.parentElement.querySelector(".op-cmd-st"), submit = form.querySelector("[type=submit]");
    const text = input.value.trim();
    const parsed = text ? SG.deskCommand.parse(text) : { error: "" };
    submit.disabled = !!parsed.error || !text;
    if (parsed.error) st.textContent = parsed.error; else st.innerHTML = parsed.html || "";
    return parsed;
  };
  const publish = async (text) => {
    const parsed = SG.deskCommand.parse(text);
    if (parsed.error) throw new Error(parsed.error);
    const row = await SG.deskCommand.apply(parsed, text, { render: false });
    if (parsed.bill) remember(parsed.target?.id, parsed.bill.split(":").pop());
    D.dirty = true;
    await loadOverlays();
    if (row && !D.ov.rows.some((r) => r.id === row.id)) {
      D.ov.rows.push({ id: row.id, overlay_kind: parsed.edit.kind, target_type: parsed.target.type, target_id: parsed.target.id, payload: parsed.edit.payload,
        status: "active", created_at: new Date().toISOString(), updated_at: new Date().toISOString(), operator_name: SG.account?.name || "" });
    }
    return row;
  };

  /* a bare number outside the current session's catalog names its session when only one session has it ("2026F:HB1010") */
  const qualify = (bill) => {
    if (!bill || bill.includes(":")) return bill;
    let now = [];
    try { now = SG.lane.bills.now() || []; } catch (e) { now = []; }
    if (now.some((b) => b.id === bill)) return bill;
    const keys = catalog().filter((b) => b.id === bill);
    return keys.length === 1 ? keys[0].key : bill;
  };

  /* ---------- events ---------- */
  const run = async (b, fn) => {
    if (D.busy) return;
    D.busy = true;
    b.disabled = true;
    try { await fn(); } catch (error) { ui.toast(error.message); } finally { D.busy = false; if (b.isConnected) b.disabled = false; paint(); }
  };
  const val = (f) => { const el = D.layer?.panel.querySelector(`[data-f="${f}"]`); return el ? el.value.trim() : ""; };
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-desk-a]");
    if (!b || !active() || b.disabled) return;
    const a = b.dataset.deskA, id = b.dataset.id, v = b.dataset.v;
    const item = D.inbox.items.find((h) => h.id === id);
    if (a === "open") { e.preventDefault(); open(b); return; }
    if (a === "mode") { setMode(!D.mode); return; }
    if (a === "heatmap") { UA()?.heatmap?.(!hmOn()); return; }
    if (a === "tab") { D.tab = v; D.re = D.hide = null; if (v === "usage") UA()?.ensureLoaded?.(); paint(); return; }
    if (a === "retry") { refresh(); paint(); return; }
    if (a === "q-sup") return run(b, () => settle(item, "suppress_action", "Suppressed from the desk inbox"));
    if (a === "q-ok") return run(b, () => settle(item, "approve_quarantined", "Approved from the desk inbox"));
    if (a === "q-re") { D.re = id || null; paint(); return; }
    if (a === "q-move") {
      const to = (D.re === id ? val("re") : item?.candidates[0] || "").toUpperCase();
      if (!/^(HB|SB|HCR|SCR|HJR|SJR|HR|SR)\d+$/.test(to)) { ui.toast("Enter a bill number, like SB100"); return; }
      return run(b, async () => { await settle(item, "suppress_action", `Re-attributed to ${to}`); D.re = null; });
    }
    if (a === "b-hide") { D.hide = id || null; paint(); return; }
    if (a === "b-do") return run(b, async () => { await hideBill("bill:" + id, val("why") || REASONS[0], val("hnote")); D.hide = null; });
    if (a === "undo" || a === "undo-badge") return run(b, async () => {
      await revoke(id);
      if (!D.layer) { D.dirty = false; SG.render(); }
      ui.toast(a === "undo-badge" ? "Override undone" : "Desk change undone");
    });
    if (a === "n-keep") return run(b, async () => {
      const r = await SG.platform.patch(ENDPOINT + "/" + encodeURIComponent(id), { expires_at: new Date(Date.now() + 864e5).toISOString() });
      if (!r.ok) throw fail(r, "keep the event");
      D.ov.rows = D.ov.rows.map((x) => (x.id === id ? { ...x, ...(r.body || {}), status: "active", expires_at: r.body?.expires_at || new Date(Date.now() + 864e5).toISOString() } : x));
    });
    if (a === "kind") { D.kind = v; paint(); return; }
    if (a === "handle") { ui.popover(b, menu(b), { label: "Desk actions", focus: ".op-mi:not([disabled])" }); return; }
    const ref = b.dataset.ref;
    if (a === "hide-open" || a === "row-ovr" || a === "row-note" || a === "row-sup") {
      const top = ui.topLayer();
      const from = top?.prev || b;
      if (top && top.type === "pop") ui.closeLayer(top, true);
      if (a === "hide-open") hideSheet(ref, from);
      else if (a === "row-sup") run(from, async () => { await settle(item, "suppress_action", "Suppressed from the bill history"); ui.toast("Action suppressed"); });
      else overrideForm(db.editorialTarget(ref), from, a === "row-note" ? "editorial_note" : b.dataset.kind === "meeting" ? "is_cancelled" : "disposition");
    }
  });
  document.addEventListener("input", (e) => {
    const t = e.target;
    if (!D.layer || !D.layer.panel.contains(t)) return;
    if (t.dataset.f === "q") { D.q = t.value; D.hide = null; const res = D.layer.panel.querySelector("[data-desk-res]"); if (res) res.innerHTML = billResults(); }
    if (t.name === "c" && t.form?.dataset.deskForm === "cmd") cmdUpdate(t.form);
  });
  document.addEventListener("keydown", (e) => {
    const t = e.target.closest?.('[role="tab"][data-desk-a="tab"]');
    if (!t || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const i = TABS.findIndex(([k]) => k === D.tab);
    const n = e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length;
    D.tab = TABS[n][0];
    if (D.tab === "usage") UA()?.ensureLoaded?.();
    paint();
    D.layer?.panel.querySelector(`#op-tab-${D.tab}`)?.focus({ preventScroll: true });
  });
  document.addEventListener("submit", async (e) => {
    const form = e.target;
    if (!form.dataset?.deskForm || !D.layer || !D.layer.panel.contains(form)) return;
    e.preventDefault();
    if (form.inert || !active()) return;
    if (form.dataset.deskForm === "cmd") {
      const parsed = cmdUpdate(form);
      if (parsed.error) return;
      form.inert = true;
      try {
        await publish(form.elements.c.value.trim());
        form.elements.c.value = "";
        cmdUpdate(form);
        D.tab = parsed.undo ? "log" : "notes";
        paint();
      } catch (error) { form.parentElement.querySelector(".op-cmd-st").textContent = error.message; }
      finally { form.inert = false; }
      return;
    }
    if (form.dataset.deskForm === "note") {
      const err = form.querySelector(".op-err");
      const bill = qualify(val("nbill").toUpperCase()), detail = val("ntext");
      const show = (m) => { err.textContent = m; err.hidden = !m; };
      if (!bill || !detail && D.kind === "note") { show("Enter a bill and the detail."); return; }
      let cmd;
      if (D.kind === "note") cmd = `${bill} note ${detail}`;
      else {
        const [verb, word] = val("ntype").split(" ");
        cmd = verb === "vote" ? `${bill} vote ${word}${/^\d+-\d+$/.test(detail) ? ` ${detail}` : ""}` : `${bill} amend ${detail.toUpperCase()} ${word}`;
      }
      form.inert = true;
      try { await publish(cmd); show(""); paint(); } catch (error) { show(error.message); } finally { form.inert = false; }
    }
  });

  const heatmap = (on) => UA()?.heatmap?.(on) ?? false;
  UA()?.bind?.({ paint, open, close });
  SG.desk = { active, open, close, toggle, footMark, setMode, mode: () => D.mode, heatmap, heatmapOn: hmOn, refresh, state: () => D };
  if (!active()) return;
  paintMark();
  refresh();
})();
