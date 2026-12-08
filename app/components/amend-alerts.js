/* Amendment alerts: a new amendment on a bill in one of your watch lists, routed to the people who should hear about it.

   SG.lane.amendAlerts (AA) reads the college desk (SG.lane.college) and window.__COLLEGE__:
     amendments   every amendment on the record, gated by the clock (C.amendments())
     found        {"<bill key>|<designation>": iso}: when a Present build first saw each amendment. scripts/build_college.py
                  diffs every run's amendment records against the last build's (found_ledger). An amendment with no
                  stamp was on the record before the first diffing build, or is Past's replay: its filed day stands in.

   An alert is one amendment on one watch list whose alerts include amendments (the list's Alerts sheet: Every update,
   or Some stages with Amendments; a campus filter narrows it to bills that name a campus). The same amendment on two
   lists is one unread item, shown under each list.

   Routing, per watch list: who on the team hears about a new amendment, and how.
     Right away      an email as soon as a refresh finds it (a refresh runs every hour)
     Daily digest    one email at 7:00 AM with the day before's amendments
     In the app only the badge and the alert list, no email
     Off             nothing
   The list has a level for everyone ("def", Daily digest unless changed), and each person can have their own. You
   start at Right away. Kept on the list itself for your own lists (my_lists, so SG.sync carries it to the account with
   the list), and on this device for the sample lists (list_routing). People you add (a name and an email address) ride
   with the list the same way. Signed out, the sample university system's campus team is Demo.

   Email: AA.email() renders the instant alert and the daily digest as HTML and plain text, for the preview sheet.
   Nothing here sends anything. Signed in, the platform's org mail worker sends them from the routing kept on each
   list (apps/platform-api org_mail, the hourly record's found times), and logs every send (Settings, Email sent).

   Seen and done: each amendment alert is new until it is opened, then seen; Done clears it from the default view
   (core/alert-state.js, id "a:<amendment id>", kept on the reader's account). The count beside Amendments counts new
   ones only. amend_read (ms, this device) is the older "Mark all read" time: anything found before it counts as seen.

   Kept on this device: amend_read (ms), when you last marked everything read; list_routing {listId: routing} for the sample
   lists. In an organization, list_routing holds every list's routing and each person's level, saved to the
   organization by core/workspace.js (/org/alert-routing), and its members can be picked by their account. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const esc = (s) => SG.esc(s);
  /* an amendment's status as a 6px status dot in its tone: adopted yea, rejected or failed nay, withdrawn muted */
  const stDot = (st) => { const t = String(st || "").toLowerCase(); return "sg-status-dot aa-st-dot" + (/adopt/.test(t) ? " sg-status-dot--yea" : /reject|fail|tabled/.test(t) ? " sg-status-dot--nay" : /withdr/.test(t) ? " sg-status-dot--muted" : ""); };
  /* W104B: where an amendment stands, as a pro scans for it. Filed is still pending (it can be stopped before adoption),
     so it says so in a warm tone; Adopted is in the bill. Withdrawn and Rejected keep the record's word */
  const STAND = { filed: "Filed (pending)" };
  const standing = (st, base, src) => {
    const t = String(st || "Filed"), k = t.toLowerCase();
    const cls = (base || stDot(t)) + (k === "filed" ? " sg-status-dot--warn am-st am-st--pending" : /adopt/.test(k) ? " am-st am-st--adopted" : " am-st");
    return `<span class="${cls}" data-am-st="${esc(k)}"${src === undefined ? "" : tag(src)}>${esc(STAND[k] || t)}</span>`;
  };
  const db = (fn, fallback) => { try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("amend-alerts:", e && e.message); return fallback; } };
  const ids = (...xs) => ui.ids(...xs);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const C = () => (SG.lane && SG.lane.college && SG.lane.college.ready() ? SG.lane.college : null);
  const AA = ((SG.lane = SG.lane || {}).amendAlerts = {});
  SG.amendAlerts = AA;
  const D = () => window.__COLLEGE__ || {};
  const now = () => SG.clock.now();

  /* ---------- levels ---------- */
  AA.LEVELS = [
    { value: "now", label: "Right away", line: "An email as soon as a refresh finds it" },
    { value: "digest", label: "Daily digest", line: "One email at 7:00 AM with the day before's amendments" },
    { value: "app", label: "In the app only", line: "The badge and this list, no email" },
    { value: "off", label: "Off", line: "Nothing" },
  ];
  AA.levelWord = (v) => (AA.LEVELS.find((x) => x.value === v) || AA.LEVELS[1]).label;
  /* Right away and Daily digest are email, which rides Pro (SG.can("alerts_email")); without it every level reads In the app */
  const mail = () => can("alerts_email");
  const lv = (v) => (!mail() && (v === "now" || v === "digest") ? "app" : v);
  AA.levels = () => AA.LEVELS.filter((x) => mail() || lv(x.value) === x.value);
  const LIST_DEF = "digest", ME_DEF = "now";
  const okLevel = (v) => AA.LEVELS.some((x) => x.value === v);

  /* ---------- routing: on your own list (synced with it), on this device for a sample list ---------- */
  /* in an organization, every list's routing and each person's level are the organization's records (list_routing,
     saved by core/workspace.js), so a viewer can set their own level without changing the list */
  const W = () => SG.workspace;
  const inOrg = () => !!(W() && W().isOrg());
  const canEdit = () => !inOrg() || W().canWrite();
  AA.canEdit = canEdit;
  const mine = () => { if (inOrg()) return []; const v = SG.store.get("my_lists", []); return Array.isArray(v) ? v : []; };
  const devRoutes = () => { const v = SG.store.get("list_routing", {}); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; };
  const norm = (r) => {
    const x = r && typeof r === "object" ? r : {};
    const people = {};
    Object.entries(x.people || {}).forEach(([k, v]) => { if (okLevel(v)) people[String(k).slice(0, 80)] = v; });
    const added = (Array.isArray(x.added) ? x.added : []).filter((p) => p && p.id && p.name).slice(0, 50)
      .map((p) => ({ id: String(p.id).slice(0, 40), name: String(p.name).slice(0, 80), email: String(p.email || "").slice(0, 160) }));
    return { def: okLevel(x.def) && x.def !== "off" ? x.def : LIST_DEF, people, added };
  };
  AA.routing = (id) => {
    const own = mine().find((l) => l && l.id === id);
    return norm(own ? own.route : devRoutes()[id]);
  };
  AA.setRouting = (id, patch) => {
    const next = norm({ ...AA.routing(id), ...patch });
    const all = mine();
    const i = all.findIndex((l) => l && l.id === id);
    if (i >= 0) {
      all[i] = { ...all[i], route: next };
      SG.store.set("my_lists", all);
      /* the list changed: SG.sync writes it to the account with its routing */
      SG.emit("college", { what: "lists", key: null });
    } else {
      const d = devRoutes(); d[id] = next; SG.store.set("list_routing", d);
    }
    SG.emit("amend-alerts", { what: "routing", id });
  };
  AA.setLevel = (id, pid, v) => {
    const r = AA.routing(id), people = { ...r.people };
    if (v === "default") delete people[pid]; else if (okLevel(v)) people[pid] = v;
    AA.setRouting(id, { people });
  };
  AA.addPerson = (id, name, email) => {
    const n = String(name || "").replace(/\s+/g, " ").trim(), e = String(email || "").trim();
    if (!n) return { ok: false, why: "Add a name." };
    if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return { ok: false, why: "That email address does not look right." };
    const r = AA.routing(id);
    const pid = `p-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    AA.setRouting(id, { added: [...r.added, { id: pid, name: n, email: e }] });
    return { ok: true, id: pid };
  };
  AA.removePerson = (id, pid) => {
    const r = AA.routing(id), people = { ...r.people };
    delete people[pid];
    AA.setRouting(id, { added: r.added.filter((p) => p.id !== pid), people });
  };

  /* ---------- the team: you, the sample campus team (signed out), and the people you added ---------- */
  const initialsOf = (n) => String(n || "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
  AA.me = () => {
    const acct = SG.account;
    if (acct) return { id: "me", name: "You", line: acct.email || acct.name || "Your account", initials: initialsOf(acct.name || acct.email || "You"), src: "setting:college", me: true };
    return { id: "me", name: "You", line: "This device", initials: "Y", src: "setting:college", me: true };
  };
  AA.demoTeam = () => (SG.account ? [] : ((D().demo || {}).team || []).map((p) => ({ id: p.id, name: p.name, line: `${p.campus} · ${p.role}`, campus: p.campus, initials: p.initials, src: p.src || "demo:college-team", demo: true })));
  /* the organization's members, by their account (u:<id>), so a colleague's level follows them */
  AA.members = () => (inOrg() ? (W().members() || []).filter((m) => m && m.user_id && `u:${m.user_id}` !== W().person())
    .map((m) => ({ id: `u:${m.user_id}`, name: m.name || m.email || "A member", line: m.email || "", email: m.email || "", initials: initialsOf(m.name || m.email || ""), src: "setting:college", member: true })) : []);
  AA.people = (id) => [AA.me(), ...AA.demoTeam(), ...AA.members(), ...AA.routing(id).added.map((p) => ({ id: p.id, name: p.name, line: p.email || "No email address", email: p.email, initials: initialsOf(p.name), src: "setting:college", added: true }))];
  AA.person = (id, pid) => AA.people(id).find((p) => p.id === pid) || null;
  AA.levelFor = (id, pid) => { const r = AA.routing(id); return lv(r.people[pid] || (pid === "me" ? ME_DEF : r.def)); };
  AA.own = (id, pid) => pid in AA.routing(id).people;
  /* the people at each level, for a one-line summary */
  AA.summary = (id) => {
    const by = {};
    AA.people(id).forEach((p) => { const v = AA.levelFor(id, p.id); (by[v] = by[v] || []).push(p); });
    return AA.LEVELS.filter((x) => by[x.value]).map((x) => ({ level: x.value, label: x.label, people: by[x.value] }));
  };

  /* who hears a list's amendments, in one line: "You: right away. 5 people: daily digest." */
  AA.routeLine = (id) => AA.summary(id).map((g) => {
    const me = g.people.find((p) => p.me), others = g.people.filter((p) => !p.me);
    const who = [me ? "You" : null, others.length ? (others.length === 1 ? others[0].name : `${others.length} people`) : null].filter(Boolean).join(" and ");
    return `${who}: ${g.label.toLowerCase()}`;
  }).join(". ") + ".";
  /* AA.hearsPanel(lists, o): the Amendments rail's "Who gets alerts" (P2-5). The routing most lists share is said
     once; each list is a row that opens its routing sheet, and only a list that differs carries its own line. */
  AA.hearsPanel = (lists, o = {}) => {
    if (!lists || !lists.length) return "";
    const line = new Map(lists.map((l) => [l.id, AA.routeLine(l.id)]));
    const tally = new Map();
    line.forEach((v) => tally.set(v, (tally.get(v) || 0) + 1));
    const common = [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const all = tally.get(common) === lists.length;
    const head = `<p class="aa-hears-all"><span class="aa-hears-k" data-ui>${all ? (lists.length === 1 ? "This list" : `All ${lists.length} lists`) : "Most lists"}</span> <span data-src="setting:college">${esc(common)}</span></p>`;
    const rows = lists.map((l) => {
      const own = line.get(l.id) !== common;
      return `<li><button class="aa-hears-b" type="button" data-aa-open="${esc(l.id)}" aria-haspopup="dialog" aria-label="${esc(`Who gets alerts for ${l.name}`)}"><span class="aa-hears-t"><b${tag(l.src)}>${esc(l.name)}</b>` +
        (own ? `<small data-src="setting:college">${esc(line.get(l.id))}</small>` : "") + `</span>${ui.icon("chev", "aa-hears-i")}</button></li>`;
    }).join("");
    return ui.panel({ title: "Who gets alerts", cls: "aa-hears", flag: o.demo ? "demo" : null, body: head + `<ul class="aa-hears-l">${rows}</ul>` });
  };

  /* ---------- which lists alert on amendments ---------- */
  AA.amendOn = (id) => {
    const c = C(); if (!c) return false;
    const a = c.alerts(id);
    return a.mode === "all" || (a.mode === "stages" && a.stages.includes("amend"));
  };
  AA.turnOn = (id) => { const c = C(), a = c.alerts(id); c.setAlerts(id, a.mode === "off" ? { mode: "stages", stages: ["amend", ...a.stages.filter((s) => s !== "amend")] } : { stages: [...new Set([...a.stages, "amend"])] }); };
  const keysOf = (l) => {
    const c = C(), al = c.alerts(l.id);
    return new Set(al.campuses && al.campuses.length ? c.campusHits(l.id, al.campuses) : l.keys);
  };

  /* ---------- the alerts ---------- */
  const foundMap = () => D().found || {};
  /* when StateGov first saw it: the build's stamp, else 8:00 AM on its filed day (never after the clock) */
  AA.at = (a) => {
    const f = foundMap()[`${a.key}|${a.des}`];
    const t = f ? SG.time.ms(f) : SG.time.ms(SG.time.at(String(a.d).slice(0, 10), "08:00:00"));
    return Math.min(t, now());
  };
  AA.stamped = (a) => !!foundMap()[`${a.key}|${a.des}`];
  AA.WINDOW = 30;
  /* every alert in the last 30 days for one person (default you), newest first: {id, a, list, at} */
  AA.items = (o = {}) => {
    const c = C(); if (!c) return [];
    const pid = o.person || "me", t = now(), from = t - (o.days || AA.WINDOW) * 864e5;
    const out = [];
    const ams = c.amendments();
    for (const l of c.lists()) {
      if (o.list && l.id !== o.list) continue;
      if (!AA.amendOn(l.id)) continue;
      if (!o.any && AA.levelFor(l.id, pid) === "off") continue;
      const keys = keysOf(l);
      for (const a of ams) {
        if (!keys.has(a.key)) continue;
        const at = AA.at(a);
        if (at > t || at < from) continue;
        out.push({ id: `${a.id}@${l.id}`, a, list: l, at });
      }
    }
    return out.sort((x, y) => y.at - x.at || (x.a.key < y.a.key ? -1 : 1));
  };
  /* seen and done, per amendment (core/alert-state.js). amend_read: the older device-wide "all read" time */
  const AS = () => SG.alertState;
  AA.markId = (it) => `a:${it.a.id}`;
  AA.readAt = () => { const v = SG.store.get("amend_read", null); return Number.isFinite(v) && v <= now() ? v : now() - AA.WINDOW * 864e5; };
  AA.stateOf = (it) => (AS() ? AS().state(AA.markId(it), it.at <= AA.readAt()) : it.at > AA.readAt() ? "new" : "seen");
  AA.isNew = (it) => AA.stateOf(it) === "new";
  AA.unread = () => [...new Set(AA.items().filter(AA.isNew).map((x) => x.a.id))];
  /* Mark all seen: every amendment alert in the window, on the account */
  AA.markRead = () => {
    const xs = AA.items().filter(AA.isNew);
    if (AS()) AS().see(xs.map(AA.markId)); else SG.store.set("amend_read", now());
    paint(); SG.emit("amend-alerts", { what: "read" });
  };
  AA.setDone = (it, on) => { if (AS()) AS().setDone([AA.markId(it)], on); paint(); SG.emit("amend-alerts", { what: "done" }); };
  AA.unreadSrc = () => { const u = new Set(AA.unread()); return ids(AA.items().filter((x) => u.has(x.a.id)).slice(0, 40).map((x) => x.a.src), "setting:college"); };

  /* the link to the amendment on the desk: its list, its range, the row in focus */
  AA.deskHref = (it) => `#/bills/amendments?list=${encodeURIComponent(it.list.id)}&range=${C().inRange(it.a.d, "30") ? "30" : "all"}&focus=${encodeURIComponent(it.a.id)}`;
  AA.href = (o = {}) => `#/amendment-alerts${o.list ? `?list=${encodeURIComponent(o.list)}` : ""}`;

  /* ---------- the badge beside Amendments (sidebar and Menu sheet) ---------- */
  AA.badge = () => {
    const n = AA.unread().length;
    return n ? `<span class="sg-nav-n" data-amend-n data-src="${esc(AA.unreadSrc().join(" "))}" aria-label="${n} new amendment ${n === 1 ? "alert" : "alerts"}">${n > 99 ? "99+" : n}</span>` : `<span class="sg-nav-n" data-amend-n data-ui hidden></span>`;
  };
  const paint = () => {
    const n = C() ? AA.unread().length : 0;
    document.querySelectorAll("[data-amend-n]").forEach((el) => {
      if (!n) { el.hidden = true; el.textContent = ""; el.setAttribute("data-ui", ""); el.removeAttribute("data-src"); el.removeAttribute("aria-label"); return; }
      el.hidden = false; el.textContent = n > 99 ? "99+" : String(n);
      el.setAttribute("aria-label", `${n} new amendment ${n === 1 ? "alert" : "alerts"}`);
      el.removeAttribute("data-ui"); el.setAttribute("data-src", AA.unreadSrc().join(" "));
    });
  };
  AA.paint = paint;
  SG.on("route", () => requestAnimationFrame(paint));
  SG.on("college", () => requestAnimationFrame(paint));
  SG.on("amend-alerts", () => requestAnimationFrame(paint));
  SG.on("alert-marks", () => requestAnimationFrame(paint));
  let lastDay = null;
  SG.on("tick", () => { const d = SG.time.ymd(now()); if (d !== lastDay) { lastDay = d; paint(); } });

  /* ---------- email: the instant alert and the daily digest, as HTML and text (a preview; the platform sends) ---------- */
  /* the address the email's links open (the platform's org_mail_app_url) */
  AA.APP_URL = (window.SG_CONFIG && window.SG_CONFIG.appUrl) || (typeof location !== "undefined" && /^https?:$/.test(location.protocol) ? location.origin + "/" : "");
  const fDay = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" });
  const dayWord = (ymd) => fDay.format(new Date(SG.time.ms(SG.time.at(ymd, "12:00:00"))));
  /* the email palette is light paper whatever the app's theme: tokens.css --mail-* */
  const tok = (n) => getComputedStyle(document.documentElement).getPropertyValue(`--mail-${n}`).trim();
  /* inline style text: double quotes in a value (a font name) would end the style attribute, so they become single */
  const css = (o) => Object.entries(o).map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase())}:${String(v).replace(/"/g, "'")}`).join(";");
  const amendName = (a) => `${a.chamber} amendment ${a.des.replace(/^[HS]/, "")}`;
  const billId = (k) => { const b = C().bill(k); return b ? b.id : k.split(":")[1]; };
  /* group items by list, an amendment once per list */
  const byList = (items) => {
    const m = new Map();
    items.forEach((it) => { if (!m.has(it.list.id)) m.set(it.list.id, { list: it.list, items: [] }); m.get(it.list.id).items.push(it); });
    return [...m.values()];
  };
  /* kind "now": one refresh's finds (the latest batch); kind "digest": one calendar day's finds */
  AA.batch = (kind, pid, o = {}) => {
    const all = AA.items({ person: pid, any: true });
    const mineL = all.filter((it) => AA.levelFor(it.list.id, pid) !== "off");
    const want = mineL.filter((it) => AA.levelFor(it.list.id, pid) === kind);
    const pool = want.length ? want : mineL;
    if (!pool.length) return { kind, items: [], day: null, matches: false };
    if (kind === "digest") {
      const day = o.day || SG.time.ymd(pool[0].at);
      return { kind, day, items: pool.filter((it) => SG.time.ymd(it.at) === day), matches: !!want.length };
    }
    const t = pool[0].at;
    return { kind, day: SG.time.ymd(t), at: t, items: pool.filter((it) => it.at === t), matches: !!want.length };
  };
  AA.email = (kind, pid, o = {}) => {
    const c = C();
    const b = AA.batch(kind, pid, o);
    const p = AA.person(o.list || (b.items[0] && b.items[0].list.id) || "", pid) || AA.people((c.lists()[0] || {}).id).find((x) => x.id === pid) || AA.me();
    const groups = byList(b.items);
    const n = new Set(b.items.map((it) => it.a.id)).size;
    const first = b.items[0];
    const subject = !first ? (kind === "digest" ? "Daily digest: no new amendments" : "No new amendments")
      : kind === "digest" ? `Daily digest, ${dayWord(b.day)}: ${n} new ${n === 1 ? "amendment" : "amendments"} on your watch lists`
        : n === 1 ? `New amendment on ${groups[0].list.name}: ${billId(first.a.key)}, ${amendName(first.a)}`
          : `${n} new amendments on your watch lists`;
    const link = (it) => `${AA.APP_URL}${AA.deskHref(it)}`;
    const lede = !first ? "No amendment on your watch lists in this window."
      : kind === "digest" ? `Amendments StateGov found on ${dayWord(b.day)} on bills in your watch lists.`
        : `StateGov found ${n === 1 ? "a new amendment" : `${n} new amendments`} on bills in your watch lists.`;
    /* addressed to the reader, so it says "you"; the level named is the kind of email this is */
    const why = (g) => `${g.list.name}: ${AA.levelWord(kind).toLowerCase()} for you`;
    const settings = `${AA.APP_URL}${AA.href()}`;
    /* text */
    const text = [subject, "", lede, ""].concat(groups.flatMap((g) => [g.list.name.toUpperCase(), ...g.items.flatMap((it) => [
      `${billId(it.a.key)}, ${amendName(it.a)}. ${it.a.status}, filed ${c.short(it.a.d)}.`,
      `  ${c.title(it.a.key)}`,
      `  Open in StateGov: ${link(it)}`,
      `  Amendment PDF: ${it.a.pdf}`,
    ]), ""])).concat(["Why you got this:", ...groups.map((g) => `  ${why(g)}`), `Change who hears about amendments: ${settings}`, "", "StateGov · stategov.io"]).join("\n");
    /* html: one column, type and hairlines, light paper, links in ink */
    const P = { paper: tok("paper"), raised: tok("raised"), ink: tok("ink"), ink2: tok("ink2"), ink3: tok("ink3"), rule: tok("rule"), brass: tok("brass"), font: tok("font") };
    const s = {
      body: css({ margin: "0", padding: "24px 0", background: P.paper, fontFamily: P.font, color: P.ink }),
      wrap: css({ maxWidth: "600px", margin: "0 auto", padding: "0 24px" }),
      brand: css({ fontSize: "13px", fontWeight: "600", letterSpacing: ".02em", color: P.ink3, margin: "0 0 20px" }),
      h1: css({ fontSize: "22px", lineHeight: "1.25", fontWeight: "600", margin: "0 0 8px", color: P.ink }),
      lede: css({ fontSize: "15px", lineHeight: "1.5", color: P.ink2, margin: "0 0 24px" }),
      h2: css({ fontSize: "13px", fontWeight: "600", letterSpacing: ".04em", textTransform: "uppercase", color: P.ink3, margin: "24px 0 0", paddingBottom: "8px", borderBottom: `1px solid ${P.rule}` }),
      row: css({ padding: "14px 0", borderBottom: `1px solid ${P.rule}` }),
      no: css({ fontSize: "15px", fontWeight: "600", color: P.ink, textDecoration: "none", borderLeft: `3px solid ${P.brass}`, paddingLeft: "8px" }),
      des: css({ fontSize: "15px", color: P.ink2 }),
      title: css({ fontSize: "15px", lineHeight: "1.45", color: P.ink, margin: "6px 0 6px" }),
      meta: css({ fontSize: "13px", color: P.ink3, margin: "0" }),
      a: css({ color: P.ink, fontWeight: "600" }),
      a2: css({ color: P.ink3 }),
      foot: css({ fontSize: "13px", lineHeight: "1.5", color: P.ink3, margin: "24px 0 0" }),
    };
    const row = (it) => `<div style="${s.row}"><a href="${esc(link(it))}" style="${s.no}">${esc(billId(it.a.key))}</a> <span style="${s.des}">${esc(amendName(it.a))}</span>` +
      `<p style="${s.title}">${esc(c.title(it.a.key))}</p>` +
      `<p style="${s.meta}">${esc(it.a.status)}, filed ${esc(c.short(it.a.d))} · <a href="${esc(link(it))}" style="${s.a}">Open in StateGov</a> · <a href="${esc(it.a.pdf)}" style="${s.a2}">Amendment PDF</a></p></div>`;
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>` +
      `<body style="${s.body}"><div style="${s.wrap}"><p style="${s.brand}">StateGov · ${kind === "digest" ? "Daily digest" : "Amendment alert"}</p>` +
      `<h1 style="${s.h1}">${esc(subject)}</h1><p style="${s.lede}">${esc(lede)}</p>` +
      groups.map((g) => `<h2 style="${s.h2}">${esc(g.list.name)}</h2>${g.items.map(row).join("")}`).join("") +
      `<p style="${s.foot}">Why you got this: ${groups.map((g) => esc(why(g))).join("; ") || "no list"}.<br><a href="${esc(settings)}" style="${s.a2}">Change who hears about amendments</a></p>` +
      `</div></body></html>`;
    return { kind, subject, text, html, batch: b, person: p, groups, n };
  };

  /* ---------- the routing sheet: who hears about new amendments on one list ---------- */
  const SEL = (name, opts, val, attrs) => `<label class="bl-sel aa-sel"><span class="bl-vh" data-ui>${esc(name)}</span><select ${attrs} aria-label="${esc(name)}" data-ui>` +
    opts.map((o) => `<option value="${esc(o.value)}"${String(o.value) === String(val) ? " selected" : ""}>${esc(o.label)}</option>`).join("") + `</select>${ui.icon("chev", "bl-sel-i")}</label>`;
  ui.amendRouteRow = (listId, p) => {
    const r = AA.routing(listId), own = p.id in r.people;
    const val = own ? lv(r.people[p.id]) : "default";
    const opts = (p.me ? [] : [{ value: "default", label: `List default: ${AA.levelWord(lv(r.def))}` }]).concat(AA.levels().map((x) => ({ value: x.value, label: x.label })));
    /* a viewer sets only their own level; anyone else's reads as words */
    const ctl = p.me || canEdit() ? SEL(`${p.name}: amendment alerts`, opts, p.me ? AA.levelFor(listId, "me") : val, `data-aa-level data-list="${esc(listId)}" data-person="${esc(p.id)}"`)
      : `<span class="aa-p-v" data-ui>${esc(own ? AA.levelWord(val) : `List default: ${AA.levelWord(lv(r.def))}`)}</span>`;
    return `<li class="aa-p">${ui.initials({ id: p.id, initials: p.initials, src: p.src })}` +
      `<span class="aa-p-t"><span class="aa-p-n"${tag(p.src)}>${esc(p.name)}</span><span class="aa-p-l"${tag(p.src)}>${esc(p.line)}</span></span>` + ctl +
      (p.added && canEdit() ? ui.button("", { kind: "quiet", size: "s", icon: "x", aria: `Remove ${p.name}`, attrs: `data-aa="rm" data-list="${esc(listId)}" data-person="${esc(p.id)}"` }) : "") + `</li>`;
  };
  ui.amendRouting = (listId) => {
    const c = C(), l = c && c.list(listId);
    if (!l) return "";
    const r = AA.routing(listId), on = AA.amendOn(listId), people = AA.people(listId);
    const demo = people.some((p) => p.demo);
    const off = on ? "" : `<div class="aa-off"><p data-ui>Amendments are not among this list's alerts.</p>${!canEdit() ? "" : ui.button("Alert on amendments", { kind: "secondary", size: "s", icon: "bell", attrs: `data-aa="turn-on" data-list="${esc(listId)}"` })}</div>`;
    return `<div class="aa-route${on ? "" : " aa-route--off"}"${demo ? " data-mark-scope" : ""}>` + off +
      `<h3 class="cd-h3" data-ui>Everyone on this list, unless set below</h3>` +
      (canEdit() ? ui.seg(AA.levels().filter((x) => x.value !== "off").map((x) => ({ value: x.value, label: x.label })), lv(r.def), { name: "aa-def", aria: "List default", wide: true, attrs: `data-aa="def" data-list="${esc(listId)}"` })
        : `<p class="aa-p-v" data-ui>${esc(AA.levelWord(lv(r.def)))}</p>`) +
      `<p class="aa-hint" data-ui>${esc((AA.LEVELS.find((x) => x.value === lv(r.def)) || {}).line || "")}</p>` +
      (mail() ? "" : ui.button("Email alerts with Pro", { kind: "quiet", size: "s", icon: "lock", attrs: `data-aa="upgrade"` })) +
      `<h3 class="cd-h3 aa-h3"><span data-ui>People</span>${demo ? ui.flag("demo", { inline: true }) : ""}</h3>` +
      `<ul class="aa-ps">${people.map((p) => ui.amendRouteRow(listId, p)).join("")}</ul>` +
      (!canEdit() ? `<p class="aa-hint" data-ui>${esc(`Your role in ${W().orgName()} is ${W().role()}. You can set your own level here.`)}</p></div>` : "") +
      (!canEdit() ? "" : `<form class="aa-add" data-aa-add data-list="${esc(listId)}"><span class="aa-add-t" data-ui>Add a person</span>` +
      `<input class="sg-input aa-in" name="name" placeholder="Name" aria-label="Name" autocomplete="off" data-ui>` +
      `<input class="sg-input aa-in" name="email" type="email" placeholder="Email address" aria-label="Email address" autocomplete="off" data-ui>` +
      ui.button("Add", { kind: "secondary", size: "s", icon: "plus", type: "submit" }) + `<p class="aa-add-e" data-aa-err data-ui hidden></p></form></div>`);
  };
  const sheet = (html, title, from) => ui.sheet(`<div class="cd-sheet aa-sheet" data-mark-scope>${html}</div>`, { title, from, dialog: true });
  AA.openRouting = (listId, from) => {
    const c = C(), l = c && c.list(listId);
    if (!l) return null;
    const body = () => `<p class="cd-sh-lede"${tag(l.src)}>${esc(l.name)}</p>` + ui.amendRouting(listId) +
      (l.mine ? "" : `<p class="cd-sh-foot">${ui.flag("demo")}</p>`) +
      `<p class="aa-prev-l"><a class="cd-link" href="#/amendment-alerts?preview=1&list=${esc(encodeURIComponent(listId))}" data-ui>Preview the emails</a></p>`;
    const rec = sheet(body(), "Who gets amendment alerts", from);
    const panel = () => rec && rec.panel && rec.panel.querySelector(".aa-sheet");
    const repaint = () => { const p = panel(); if (p) { const f = document.activeElement, sel = f && p.contains(f) && f.getAttribute("data-person"); p.innerHTML = body(); if (sel) { const x = p.querySelector(`select[data-person="${CSS.escape(sel)}"]`); if (x) x.focus(); } } };
    const offs = [SG.on("amend-alerts", (e) => { if (e && (e.what === "routing" || e.from === "sync")) repaint(); }), SG.on("college", (e) => { if (e && e.what === "alerts") repaint(); }),
      SG.on("workspace", (e) => { if (e && e.what === "members") repaint(); })];
    if (inOrg()) W().loadMembers();
    const host = rec && rec.panel;
    if (host) {
      host.addEventListener("change", onChange);
      host.addEventListener("click", onClick);
      host.addEventListener("submit", onSubmit);
    }
    const prev = rec.onClose; rec.onClose = () => { offs.forEach((o) => o()); if (prev) prev(); };
    return rec;
  };
  /* the controls, wherever the routing block is drawn (the sheet, the alerts page) */
  function onChange(e) {
    const t = e.target;
    if (!t || !t.hasAttribute || !t.hasAttribute("data-aa-level")) return;
    AA.setLevel(t.getAttribute("data-list"), t.getAttribute("data-person"), t.value);
  }
  function onClick(e) {
    const t = e.target && e.target.closest ? e.target.closest("[data-aa]") : null;
    if (!t) return;
    const id = t.getAttribute("data-list"), k = t.getAttribute("data-aa");
    if (k === "def") { e.preventDefault(); AA.setRouting(id, { def: t.getAttribute("data-val") }); }
    else if (k === "rm") { e.preventDefault(); AA.removePerson(id, t.getAttribute("data-person")); }
    else if (k === "turn-on") { e.preventDefault(); AA.turnOn(id); }
    else if (k === "upgrade") { e.preventDefault(); ui.openUpgradeModal?.("alerts_email", { from: t }); }
  }
  function onSubmit(e) {
    const f = e.target && e.target.closest ? e.target.closest("[data-aa-add]") : null;
    if (!f) return;
    e.preventDefault();
    const r = AA.addPerson(f.getAttribute("data-list"), f.elements.name.value, f.elements.email.value);
    if (!r.ok) { const er = f.querySelector("[data-aa-err]"); if (er) { er.hidden = false; er.textContent = r.why; } }
  }
  /* "Who hears" anywhere outside the alerts page (a list's Alerts sheet): opens the routing sheet */
  document.addEventListener("click", (e) => {
    const t = e.target && e.target.closest ? e.target.closest("[data-aa-route]") : null;
    if (!t) return;
    e.preventDefault();
    AA.openRouting(t.getAttribute("data-aa-route"), t);
  });
  /* ---------- one alert row ---------- */
  /* new: brass rule, bold number and New; seen: plain; done: a check, Done, quieter type. o.acts adds Done / Not done */
  ui.amendAlertRow = (it, o = {}) => {
    const c = C(), a = it.a, b = c.bill(a.key);
    const st = o.fresh != null ? (o.fresh ? "new" : "seen") : AA.stateOf(it), fresh = st === "new";
    const when = AA.stamped(a) ? `Found ${SG.time.when(it.at)}` : `Filed ${c.day(a.d)}`;
    const id = AA.markId(it), name = `${b ? b.id : a.key} ${amendName(a)}`;
    const act = !o.acts ? "" : st === "done"
      ? ui.button("Not done", { kind: "quiet", size: "s", icon: "again", attrs: `data-aa-mark="undone" data-al-id="${esc(id)}" aria-label="${esc(`Not done: ${name}`)}"` })
      : ui.button("Done", { kind: "quiet", size: "s", icon: "check", attrs: `data-aa-mark="done" data-al-id="${esc(id)}" aria-label="${esc(`Done: ${name}`)}"` });
    return `<article class="aa-row aa-row--${st}" data-item data-ref="${esc(a.src)}" data-al-state="${st}">` +
      `<a class="aa-row-main" href="${esc(AA.deskHref(it))}" data-al-open="${esc(id)}"${tag(a.src)}>` +
      `<span class="aa-row-top"><span class="aa-row-no">${esc(b ? b.id : a.key)}</span><span class="aa-row-des">${esc(amendName(a))}</span>` +
      (fresh ? `<span class="aa-row-new">New</span>` : st === "done" ? `<span class="aa-row-done">${ui.icon("check", "aa-row-done-i")}Done</span>` : "") + `</span>` +
      `<span class="aa-row-t">${esc(c.title(a.key))}</span>` +
      `<span class="aa-row-m">${esc(when)}<span class="cd-dot" aria-hidden="true">·</span>${standing(a.status)}<span class="cd-dot" aria-hidden="true">·</span>${esc(c.sessionShort(a.key.split(":")[0]))}${ui.amendTriageSlot ? ui.amendTriageSlot(a) : ""}</span></a>` +
      `<span class="aa-row-side">${clToggle(it, name)}${c.hasAmendText(a) ? ui.amendmentReadButton(a, { attrs: `data-al-open="${esc(id)}"` }) : `<a class="aa-row-pdf cd-pdf" href="${esc(a.pdf)}" target="_blank" rel="noopener" aria-label="${esc(`${b ? b.id : ""} ${a.des} amendment PDF`)}" data-al-open="${esc(id)}"${tag(a.src)}>Amendment PDF</a>`}${act}</span>` +
      (clOpen.has(it.id) ? ui.amendChangedLines(it) : "") + `</article>`;
  };

  /* ---------- Changed lines: one amendment's changes, inline under its row (SG-79) ----------
     Collapsed by default. Open, it reads what the record holds about the amendment: its designation, status, filed
     day, the bill's sponsor and stage, and the text version posted after it (college bills[key].versions). Line by
     line changes show only when the app ships a version diff for the bill (window.__BILLTEXT__[...].diffs, the replay
     bills); otherwise the changed lines are in the amendment PDF, and the card says so instead of guessing. When the
     bill's latest text is built (data/billtext/<session>/<id>.js, loaded on open), its sections are offered as places
     to point reviewers at. Ask reviewers about this opens the feedback composer (SG.lane.feedback.openAsk) with the
     bill, an amendment note and the focus (the diff's lines, or the sections picked here), so review.html marks them. */
  const clOpen = new Set();
  const clPick = new Map();
  const clId = (it) => `aa-cl-${String(it.id).replace(/[^A-Za-z0-9_-]/g, "-")}`;
  const clToggle = (it, name) => {
    const on = clOpen.has(it.id);
    return `<button class="sg-btn sg-btn--quiet sg-btn--s aa-cl-b" type="button" data-aa-cl="${esc(it.id)}" aria-expanded="${on}" aria-controls="${clId(it)}" aria-label="${esc(`Changed lines: ${name}`)}" data-ui>` +
      `<span>Changed lines</span>${ui.icon("chev", "aa-cl-i")}</button>`;
  };
  const BT = () => window.__BILLTEXT__ || {};
  const P = () => window.__PROV__ || {};
  const BL = () => SG.lane && SG.lane.bills;
  const ymdNow = () => SG.time.ymd(now());
  /* the bill's built text: other sessions under their key, the replay bills under their number */
  const textOf = (a) => { const b = C().bill(a.key); return BT()[a.key] || (b && BT()[b.id] && BT()[b.id].versions && b.session === db(() => BL().CORE_SESSION, "") ? BT()[b.id] : null); };
  /* the version diff that covers this amendment: the first one into a version posted on or after its filed day */
  const diffOf = (a) => {
    const t = textOf(a), b = C().bill(a.key);
    if (!t || !(t.diffs || []).length || !b) return null;
    const vs = db(() => window.__DATA__.state.bills[b.id].versions, []) || [];
    const day = (doc) => String((vs.find((v) => v.doc_id === doc) || {}).filed_date || "");
    return t.diffs.filter((d) => P()[d.src] && day(d.to) >= a.d && day(d.to) <= ymdNow()).sort((x, y) => day(x.to).localeCompare(day(y.to)))[0] || null;
  };
  const diffFocus = (d) => {
    const at = (d.changes || []).map((c) => c.at).filter((x) => Array.isArray(x));
    if (!at.length || at.some((x) => x[0] !== at[0][0])) return null;
    const ns = at.map((x) => +x[1]);
    return { sections: [], lines: [Math.min(...ns), Math.max(...ns)] };
  };
  /* the latest built text's sections: "SECTION 3. APPROPRIATION ..." */
  const sectionsOf = (a) => {
    const t = textOf(a), v = t && t.versions && (t.versions.latest || Object.values(t.versions).pop());
    if (!v || !P()[v.src]) return null;
    const out = [];
    (v.lines || []).forEach((ln) => {
      if (ln.k !== "sec" || !ln.t || !ln.t[0]) return;
      const m = /^SECTION\s+(\d{1,4}[A-Z]?)\.\s*(.*)$/i.exec(String(ln.t[0][0]));
      if (m && !out.some((x) => x.n === m[1].toUpperCase())) out.push({ n: m[1].toUpperCase(), head: m[2].replace(/\.\s.*$/, "").slice(0, 60) });
    });
    return out.length ? { list: out, src: v.src } : null;
  };
  /* the text version the record posted after the amendment, gated by the clock */
  const versionAfter = (a) => {
    const vs = ((C().info(a.key) || {}).versions || []).filter((v) => v[1] && v[1] >= a.d && v[1] <= ymdNow() && /amend/i.test(v[0]));
    return vs[0] ? { name: vs[0][0], d: vs[0][1] } : null;
  };
  AA.changeNote = (it) => {
    const a = it.a, st = String(a.status || "Filed");
    return `Amendment ${a.des} was filed on ${billId(a.key)} on ${C().short(a.d)}${st !== "Filed" ? ` and ${st.toLowerCase()}` : ""}. Review the changes and share your stance.\nAmendment PDF: ${a.pdf}`;
  };
  AA.changeFocus = (it) => {
    const d = diffOf(it.a);
    const fromDiff = d ? diffFocus(d) : null;
    const picked = [...(clPick.get(it.id) || [])];
    if (!fromDiff && !picked.length) return null;
    return { sections: picked.slice(0, 8), lines: fromDiff ? fromDiff.lines : null };
  };
  const fact = (k, v, src, wide) => (v ? `<div${wide ? ' class="aa-cl-wide"' : ""}><dt data-ui>${esc(k)}</dt><dd${tag(src)}>${esc(v)}</dd></div>` : "");
  const diffHtml = (d) => {
    const rows = [];
    (d.changes || []).slice(0, 8).forEach((ch) => {
      const where = Array.isArray(ch.at) ? `Page ${ch.at[0]}, line ${ch.at[1]}` : "";
      (ch.old || []).forEach((x) => rows.push(`<li class="aa-cl-ln"><span class="aa-cl-at">${esc(where)}</span><del>${esc(x)}</del></li>`));
      (ch.new || []).forEach((x) => rows.push(`<li class="aa-cl-ln"><span class="aa-cl-at">${esc(where)}</span><ins>${esc(x)}</ins></li>`));
    });
    const more = (d.changes || []).length > 8 ? `<p class="aa-cl-more"${tag(d.src)}>${(d.changes.length - 8)} more changes in the text</p>` : "";
    return `<ul class="aa-cl-diff"${tag(d.src)}>${rows.join("")}</ul>` + more;
  };
  ui.amendChangedLines = (it) => {
    const c = C(), a = it.a, b = c.bill(a.key), bl = BL();
    const sp = c.sponsor(a.key), stg = c.stage(a.key), va = versionAfter(a);
    const d = diffOf(a), secs = sectionsOf(a), picked = clPick.get(it.id) || new Set();
    const hasText = !!(b && bl && db(() => bl.hasText(b), false));
    const facts = `<dl class="aa-cl-facts">` +
      fact("Amendment", `${a.des}, ${a.chamber}`, a.src) + fact("Status", a.status, a.src) + fact("Filed", c.day(a.d), a.src) +
      fact("Sponsor", sp && sp.text, sp && sp.src, true) + fact("Stage", stg && stg.text, stg && stg.src) +
      fact("Text after it", va ? `${va.name}, ${c.short(va.d)}` : "", c.ref(a.key)) + `</dl>`;
    const lines = d ? `<p class="aa-cl-h" data-ui>Changed lines</p>` + diffHtml(d)
      : `<p class="aa-cl-pdf"><span class="aa-cl-k" data-ui>Changed lines</span> <a class="cd-link" href="${esc(a.pdf)}" target="_blank" rel="noopener"${tag(a.src)}>In the amendment PDF</a></p>`;
    const secHtml = !can("feedback") ? "" : secs ? `<div class="aa-cl-secs"><p class="aa-cl-h" id="${clId(it)}-s" data-ui>Point reviewers at</p><div class="aa-cl-chips" role="group" aria-labelledby="${clId(it)}-s">` +
      secs.list.slice(0, 16).map((s) => `<button class="sg-chip aa-cl-chip${picked.has(s.n) ? " sg-chip--on" : ""}" type="button" data-aa-sec="${esc(s.n)}" data-aa-it="${esc(it.id)}" aria-pressed="${picked.has(s.n)}"${s.head ? ` title="${esc(s.head)}"` : ""}${tag(secs.src)}>Section ${esc(s.n)}</button>`).join("") + `</div></div>`
      : hasText ? `<p class="aa-cl-load" data-aa-cl-load data-ui>Loading the bill text</p>` : "";
    const read = b && bl ? db(() => bl.readRoute(b), null) : null;
    const acts = (can("feedback") ? ui.button("Ask reviewers about this", { kind: "secondary", size: "s", icon: "feedback", attrs: `data-aa-ask="${esc(it.id)}" aria-haspopup="dialog"` }) : "") +
      (read && allow(read) ? `<a class="cd-link aa-cl-read" href="${esc(read)}" data-ui>Read the bill</a>` : "");
    return `<div class="aa-cl" id="${clId(it)}" role="region" aria-label="${esc(`Changed lines: ${billId(a.key)} ${amendName(a)}`)}" data-aa-card="${esc(it.id)}">` +
      facts + lines + secHtml + (acts ? `<div class="aa-cl-acts">${acts}</div>` : "") + `</div>`;
  };
  const itemById = (id) => AA.items({ any: true }).find((x) => x.id === id) || null;
  const redrawCard = (art, it) => {
    const old = art.querySelector(".aa-cl");
    const f = document.activeElement, sec = f && old && old.contains(f) ? f.getAttribute("data-aa-sec") : null;
    if (old) old.outerHTML = ui.amendChangedLines(it); else art.insertAdjacentHTML("beforeend", ui.amendChangedLines(it));
    if (sec) { const x = art.querySelector(`[data-aa-sec="${CSS.escape(sec)}"]`); if (x) x.focus(); }
  };
  AA.toggleChanges = (id, btn) => {
    const it = itemById(id), art = btn && btn.closest(".aa-row");
    if (!it || !art) return;
    const on = !clOpen.has(id);
    if (on) clOpen.add(id); else clOpen.delete(id);
    btn.setAttribute("aria-expanded", String(on));
    if (!on) { const old = art.querySelector(".aa-cl"); if (old) old.remove(); return; }
    redrawCard(art, it);
    const b = C().bill(it.a.key), bl = BL();
    if (b && bl && !textOf(it.a) && db(() => bl.hasText(b), false)) {
      bl.loadText(b).then(() => { if (clOpen.has(id) && art.isConnected) redrawCard(art, it); });
    }
  };
  document.addEventListener("click", (e) => {
    const t = e.target && e.target.closest ? e.target.closest("[data-aa-cl], [data-aa-ask], [data-aa-sec]") : null;
    if (!t || !C()) return;
    e.preventDefault();
    if (t.hasAttribute("data-aa-cl")) { AA.toggleChanges(t.getAttribute("data-aa-cl"), t); return; }
    if (t.hasAttribute("data-aa-sec")) {
      const id = t.getAttribute("data-aa-it"), n = t.getAttribute("data-aa-sec");
      const s = new Set(clPick.get(id) || []);
      if (s.has(n)) s.delete(n); else s.add(n);
      clPick.set(id, s);
      t.setAttribute("aria-pressed", String(s.has(n)));
      t.classList.toggle("sg-chip--on", s.has(n));
      return;
    }
    const it = itemById(t.getAttribute("data-aa-ask"));
    const F = SG.lane && SG.lane.feedback;
    if (!it || !F || !F.openAsk) return;
    F.openAsk(it.a.key, t, { note: AA.changeNote(it), focus: AA.changeFocus(it), src: [C().ref(it.a.key), it.a.src] });
  });
  /* Escape inside an open card closes it and returns to its toggle */
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !e.target || !e.target.closest) return;
    const card = e.target.closest(".aa-cl");
    if (!card) return;
    const art = card.closest(".aa-row"), btn = art && art.querySelector("[data-aa-cl]");
    if (!btn) return;
    e.preventDefault(); e.stopPropagation();
    AA.toggleChanges(btn.getAttribute("data-aa-cl"), btn);
    btn.focus();
  });

  /* ---------- W104B: triage and standing on the desk's amendment rows ----------
     components/college.js draws the rows on #/amendments and the bill page; these wrap its renderers so every row says
     where the amendment stands (Filed (pending) or Adopted) and names a cosponsor-only change as one. */
  /* a Cosmetic pill whose reasons name a cosponsor change reads "Co-sponsor / cosmetic"; the reason leaves the row since
     the label says it, and the full summary stays in the title */
  const CO = /\bco-?sponsor/i;
  if (typeof ui.amendTriagePill === "function" && !ui.amendTriagePill.__w104b) {
    const basePill = ui.amendTriagePill;
    ui.amendTriagePill = (t, o = {}) => {
      const rs = t && Array.isArray(t.reasons) ? t.reasons : [];
      if (!t || String(t.level || "").toLowerCase() !== "cosmetic" || !rs.some((r) => CO.test(String(r)))) return basePill(t, o);
      return basePill({ ...t, label: "Co-sponsor / cosmetic", reasons: rs.filter((r) => !CO.test(String(r))) }, o)
        .replace(/^<span class="am-tri /, () => '<span data-tri-co class="am-tri ');
    };
    ui.amendTriagePill.__w104b = true;
  }
  const STATUS = "Filed|Adopted|Withdrawn|Rejected";
  /* a desk row: its status dot span becomes the standing badge */
  const ROW_ST = new RegExp(`<span class="(sg-status-dot cd-st-dot[^"]*)"([^>]*)>(${STATUS})</span>`, "g");
  /* the bill page's list: "Dec 3, 2026 · Filed" in one span becomes the day, a dot and the standing badge */
  const BILL_ST = new RegExp(`<span class="cd-ba-m"><span([^>]*)>([^<]*?) · (${STATUS})</span>`, "g");
  const restand = (html) => String(html || "")
    .replace(ROW_ST, (m, cls, attrs, st) => standing(st, cls).replace(/ data-am-st=/, () => `${attrs} data-am-st=`))
    .replace(BILL_ST, (m, attrs, day, st) => `<span class="cd-ba-m"><span${attrs}>${day}</span><span class="cd-dot" aria-hidden="true">·</span>` +
      standing(st, stDot(st).replace("aa-st-dot", "cd-st-dot")).replace(/ data-am-st=/, () => `${attrs} data-am-st=`));
  if (typeof ui.collegeAmendRow === "function" && !ui.collegeAmendRow.__w104b) {
    const baseRow = ui.collegeAmendRow;
    ui.collegeAmendRow = (...args) => restand(baseRow(...args));
    ui.collegeAmendRow.__w104b = true;
  }
  if (typeof ui.collegeBillBlock === "function" && !ui.collegeBillBlock.__w104b) {
    const baseBlock = ui.collegeBillBlock;
    ui.collegeBillBlock = (b, o = {}) => restand(baseBlock(b, o));
    ui.collegeBillBlock.__w104b = true;
    if (baseBlock.__fb) ui.collegeBillBlock.__fb = true;
  }

  /* ---------- the kit sheet ---------- */
  const kit = SG.kit;
  if (kit && kit.add) {
    const lid = () => { const c = C(); return c && (c.lists()[0] || {}).id; };
    kit.add({ id: "amend-alert-row", group: "Blocks", name: "Amendment alert", frame: "phone",
      helper: "SG.ui.amendAlertRow(item) · SG.lane.amendAlerts.items() · #/amendment-alerts",
      variants: ["new since you last looked: a brass rule and New", "read", "opens the amendment on the desk; the PDF is the second link"],
      demo: () => { const xs = AA.items().slice(0, 2); return xs.length ? `<div class="aa-rows sg-list">${ui.amendAlertRow(xs[0], { fresh: true })}${xs[1] ? ui.amendAlertRow(xs[1], { fresh: false }) : ""}</div>` : ""; } });
    kit.add({ id: "amend-routing", group: "Blocks", name: "Who hears about amendments", frame: "phone",
      helper: "SG.ui.amendRouting(listId) · SG.ui.amendRouteRow(listId, person) · a watch list's Alerts",
      variants: ["the list default: right away, daily digest or in the app", "each person's own level", "add a person by name and email"],
      demo: () => (lid() ? ui.amendRouting(lid()) : "") });
    kit.add({ id: "amend-changed-lines", group: "Blocks", name: "Amendment changed lines", frame: "phone", after: "amend-alert-row",
      helper: "SG.ui.amendChangedLines(item) · an amendment alert opened in place",
      variants: ["the amendment's facts: status, filed, sponsor, stage, the text after it", "changed lines from the text diff, or the amendment PDF", "sections to point reviewers at", "ask reviewers, read the bill"],
      demo: () => { const it = AA.items({ any: true })[0]; return it ? ui.amendChangedLines(it) : ""; } });
  }
})();
