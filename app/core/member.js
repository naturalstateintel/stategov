/* SG.member: the legislator the signed-in reader says they are ("I am Rep. Jane Doe").

   The choice is the reader's own setting, kept on their StateGov account (platform-api /me/preferences,
   legislator_id) so it follows them to every computer and phone, with a copy on this device so the first paint
   knows it. The sample account (signed out) has no member: SG.member() is null.

     SG.member()             the legislator record or null: { legislator_id, id, name, display_name, chamber,
                             district_label, route, portrait, committees: [{ committee_id, id, name, short,
                             chamber, role, route, src }], src }
     SG.member.id()          the legislator id or null
     SG.member.set(id)       saves the choice (null clears it); resolves { ok, where: "account" | "device", code }
     SG.member.pick(from, done)  the "Who you are" sheet; done(record or null) after a change
     SG.member.ready()       resolves once the account copy has been read (or could not be)

   Other screens read it defensively (SG.member && SG.member()). A change emits "member" with the new record.
   Picking a member also sets the legislator seat; moving to another seat clears the member. */
(function () {
  "use strict";
  const SG = window.SG;
  const esc = (s) => SG.esc(s);
  const KEY = "member_id";
  const SRC = "setting:member";
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { return fallback; }
  };

  /* the reader's own setting, cited where the app draws it (provcheck reads window.__PROV__ live) */
  if (SG.prov && !SG.prov[SRC]) {
    SG.prov[SRC] = { kind: "setting", title: "Who you are, as you set it in Settings" };
  }

  const signedIn = () => !!SG.account;
  let id = signedIn() ? SG.store.get(KEY, null) : null;
  let where = id ? "device" : null;
  let rec = null, recFor = null;

  /* a legislator's committees: the rosters in the record (every standing and joint committee), plus the
     committees on the legislator's own page where those carry one the rosters do not */
  const committeesOf = (legId) => {
    const out = new Map();
    const raw = db(() => ((window.__DATA__ || {}).state || {}).committees, []) || [];
    const lite = new Map((db(() => SG.db.committees(), []) || []).map((c) => [c.committee_id, c]));
    for (const c of raw) {
      const r = (c.roster || []).find((x) => x.legislator_id === legId);
      if (!r) continue;
      const l = lite.get(c.committee_id) || {};
      out.set(c.committee_id, { committee_id: c.committee_id, id: c.id, name: l.name || c.name_plain, short: l.short || l.name || c.name_plain, chamber: c.chamber || null, role: r.role || "member", route: l.route || null, src: [`roster:${c.committee_id}`, c.id].filter((i) => SG.prov && SG.prov[i]) });
    }
    const p = db(() => SG.db.person(legId), null);
    for (const c of (p && p.committees) || []) {
      if (!c || !c.committee_id || out.has(c.committee_id)) continue;
      const l = lite.get(c.committee_id) || {};
      out.set(c.committee_id, { committee_id: c.committee_id, id: `committee:${c.committee_id}`, name: l.name || c.display || c.name, short: l.short || c.display || c.name, chamber: l.chamber || null, role: c.role || "member", route: l.route || null, src: c.src || [] });
    }
    return [...out.values()];
  };

  const build = (legId) => {
    if (!legId) return null;
    const p = db(() => SG.db.people(), []).find((x) => x.legislator_id === legId);
    if (!p) return null;
    return { ...p, committees: committeesOf(legId), src: [SRC, ...(p.src || [])] };
  };

  const M = (SG.member = () => {
    if (!signedIn() || !id) return null;
    if (recFor !== id) { rec = build(id); recFor = id; }
    return rec;
  });
  M.id = () => (signedIn() ? id : null);
  M.where = () => where;
  M.label = () => { const m = M(); return m ? m.display_name || m.name : ""; };

  /* one identity: a reader who is a legislator sits in the legislator seat (components/onboarding.js), so Settings and
     every seat-shaped screen agree with the member they picked */
  const seatLane = () => db(() => SG.lane.onboarding, null);
  const agree = () => {
    const L = seatLane();
    if (!id || !L || db(() => L.current().id, null) === "legislator") return;
    db(() => L.apply({ seat: "legislator" }), null);
  };
  const keep = (next, how) => {
    const changed = next !== id;
    id = next || null;
    where = id ? how : null;
    SG.store.set(KEY, id);
    agree();
    if (changed) { recFor = null; SG.emit("member", M()); }
  };

  /* the account copy, read once a session; the device copy draws until it lands */
  let loading = null;
  M.ready = () => {
    if (loading) return loading;
    const P = SG.platform;
    if (!signedIn() || !P || !P.signedIn()) { loading = Promise.resolve(M()); return loading; }
    loading = P.get("/me/preferences").then((r) => {
      const b = r && r.ok ? r.body || {} : null;
      if (b && Object.prototype.hasOwnProperty.call(b, "legislator_id")) keep(b.legislator_id || null, "account");
      return M();
    }, () => M());
    return loading;
  };

  M.set = async (next) => {
    if (!signedIn()) return { ok: false, where: null, code: "signed_out" };
    next = next || null;
    const P = SG.platform;
    const r = P && P.signedIn() ? await P.patch("/me/preferences", { legislator_id: next }) : { ok: false, status: 0, code: "offline" };
    if (r.ok && r.body && Object.prototype.hasOwnProperty.call(r.body, "legislator_id")) {
      keep(r.body.legislator_id || null, "account");
      return { ok: true, where: "account", code: null };
    }
    if (r.status === 422) return { ok: false, where: null, code: r.code || "unknown_legislator" };
    /* the account could not take it (offline, or a service without the field yet): kept on this device */
    keep(next, "device");
    return { ok: true, where: "device", code: r.code || null };
  };

  /* ---------- the "Who you are" sheet ---------- */
  const tag = (...xs) => { const l = SG.ui.ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const row = (p, on) =>
    `<button class="mem-pick" type="button" data-mem-pick="${esc(p.legislator_id)}" aria-pressed="${on ? "true" : "false"}">` +
    (SG.ui.portrait ? SG.ui.portrait(p, { size: "s", alt: "" }) : "") +
    `<span class="mem-pick-t"><span class="mem-pick-n"${tag(p.src)}>${esc(p.display_name || p.name)}</span>` +
    `<span class="mem-pick-d"${tag(p.src)}>${esc(p.district_label || "")}</span></span>` +
    (on ? `<span class="mem-pick-on" aria-hidden="true">${SG.ui.icon("check")}</span>` : "") + `</button>`;

  M.pick = (from, done) => {
    const ui = SG.ui;
    if (!ui || !ui.sheet || !signedIn()) return null;
    const people = db(() => SG.db.people(), []) || [];
    const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]+/g, " ");
    const cur = M();
    const html = `<div class="mem-sheet">` +
      `<input class="sg-input mem-q" type="search" autocomplete="off" placeholder="Name or district" aria-label="Find a member by name or district">` +
      `<div class="mem-res" data-mem-res aria-live="polite"></div>` +
      `<p class="mem-err" data-mem-err data-ui hidden></p>` +
      (cur ? `<button class="mem-clear" type="button" data-mem-pick="" data-ui>I am not a legislator</button>` : "") + `</div>`;
    const sheet = ui.sheet(html, { title: "Who you are", label: "Who you are", from, as: SG.shell && SG.shell.isDesk && SG.shell.isDesk() ? "dialog" : "sheet", focus: ".mem-q" });
    const panel = sheet && sheet.panel;
    if (!panel) return null;
    const box = panel.querySelector("[data-mem-res]"), input = panel.querySelector(".mem-q"), err = panel.querySelector("[data-mem-err]");
    const paint = () => {
      const q = norm(input ? input.value : "").trim();
      const hits = q
        ? people.filter((p) => q.split(/\s+/).every((w) => norm(`${p.display_name} ${p.name} ${p.district_label} ${p.district}`).includes(w))).slice(0, 8)
        : cur ? [cur] : [];
      box.innerHTML = hits.length ? hits.map((p) => row(p, cur && p.legislator_id === cur.legislator_id)).join("")
        : q ? `<p class="mem-none" data-ui>No member by that name.</p>` : "";
    };
    paint();
    if (input) input.addEventListener("input", paint);
    let busy = false;
    panel.addEventListener("click", async (e) => {
      const b = e.target && e.target.closest && e.target.closest("[data-mem-pick]");
      if (!b || busy) return;
      e.preventDefault();
      busy = true;
      const r = await M.set(b.getAttribute("data-mem-pick") || null);
      busy = false;
      if (!r.ok) {
        err.textContent = r.code === "unknown_legislator" ? "That member is not in the record." : "That did not save. Try again.";
        err.hidden = false;
        return;
      }
      const x = panel.querySelector("[data-close]");
      if (x) x.click();
      const m = M();
      if (ui.toast) ui.toast(m ? (r.where === "account" ? `You are ${m.display_name}` : `You are ${m.display_name}, on this device`) : "Cleared", { icon: "check", from, src: m ? m.src : null });
      if (typeof done === "function") done(m);
    });
    return sheet;
  };

  /* a reader who moves to another seat (Settings or setup) is no longer the legislator they picked */
  SG.on("seat", (p) => {
    if (!id || !p || p.seat === "legislator") return;
    M.set(null);
  });

  if (signedIn()) { M.ready(); setTimeout(agree, 0); }
})();
