/* #/amendment-alerts: new amendments on bills in your watch lists, grouped by list (components/amend-alerts.js).
     ?list=<id>     one list
     ?preview=1     opens the email preview (the instant alert or the daily digest, for any person on the list)
   Each alert opens the amendment on the Amendments desk, in its list, with the row in focus; the official PDF is the
   second link. A list's name opens its page, where its Alerts say who hears about its amendments and how.
   Seen and done (core/alert-state.js): an alert is new until it is opened, from its row or its PDF. Done clears it from
   the default view; Show picks New and seen, New, Seen, Done or All. Mark all seen marks every new one seen. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const esc = (s) => SG.esc(s);
  const ids = (...xs) => ui.ids(...xs);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const C = () => SG.lane && SG.lane.college;
  const AA = () => SG.lane && SG.lane.amendAlerts;
  const n = (x, one, many) => `${Number(x).toLocaleString("en-US")} ${x === 1 ? one : many || one + "s"}`;
  /* a menu on the shared W101A select (.sg-select), its name for screen readers */
  const sel = (name, opts, val, attr) => `<label class="am-sel"><span class="bl-vh" data-ui>${esc(name)}</span>${ui.select(opts, val, { label: name, attrs: attr })}</label>`;

  const AS = () => SG.alertState;
  /* the session the Amendments page shows (#101, surfaces/college.js keeps it with the page's view): "all" or a code */
  const sessionOf = (a) => String(a.key).split(":")[0];
  const pageSession = () => {
    const s = (SG.store.get("amend_view", {}) || {}).session;
    /* W106K-A: with no choice kept, the live session (2027 regular), as #/amendments holds it; "all" only when the reader
       picked All sessions. The live session counts before its first amendment (W106F), as the page's Session picker does */
    const live = (typeof SG.liveSession === "function" && SG.liveSession()) || "";
    if (s === "all") return "all";
    if (s && (s === live || C().amendments().some((x) => sessionOf(x) === s))) return s;
    return live || "all";
  };
  /* a past session's day carries its year: "Mon, Apr 14, 2025" (W106A) */
  const dayY = (d) => (d && String(d).slice(0, 4) !== SG.time.ymd(SG.clock.now()).slice(0, 4) ? SG.time.long(`${d}T12:00:00-05:00`) : C().day(d));
  const page = (v) => {
    const c = C(), a = AA();
    const session = pageSession(), inS = (x) => session === "all" || sessionOf(x) === session;
    const sWord = session === "all" ? "" : c.sessionShort(session);
    const lists = c.lists();
    const alerting = lists.filter((l) => a.amendOn(l.id));
    const silent = lists.filter((l) => !a.amendOn(l.id));
    const mutedMe = alerting.filter((l) => a.levelFor(l.id, "me") === "off");
    const one = v.list ? c.list(v.list) : null;
    const every = a.items(one ? { list: one.id } : {}).filter((it) => inS(it.a));
    const show = AS() && AS().filterOk(v.show) ? v.show : "open";
    const items = every.filter((it) => !AS() || AS().match(a.stateOf(it), show));
    const unread = new Set(a.unread());
    const groups = [];
    (one ? [one] : alerting).forEach((l) => {
      const xs = items.filter((it) => it.list.id === l.id);
      if (xs.length || one) groups.push({ l, xs });
    });
    const quiet = one ? [] : alerting.filter((l) => !items.some((it) => it.list.id === l.id) && a.levelFor(l.id, "me") !== "off");
    const total = new Set(every.map((it) => it.a.id)).size;
    const newN = one || session !== "all" ? new Set(items.filter((it) => unread.has(it.a.id)).map((it) => it.a.id)).size : unread.size;
    const sec = ({ l, xs }) => {
      const nNew = xs.filter((it) => a.isNew(it)).length;
      return `<section class="aa-sec cd-sec" aria-label="${esc(l.name)}"${l.mine ? "" : " data-mark-scope"}>` +
        `<div class="aa-sec-h"><h2 class="aa-sec-t">${can("watch_lists") ? `<a class="aa-sec-a" href="#/list/${esc(encodeURIComponent(l.id))}"${tag(l.src)}>${esc(l.name)}</a>` : `<span${tag(l.src)}>${esc(l.name)}</span>`}</h2>` +
        `<span class="bl-sec-n"${tag(xs.slice(0, 40).map((it) => it.a.src))}>${xs.length ? `${n(xs.length, "amendment")}${nNew ? `, ${nNew} new` : ""}` : show === "open" || show === "all" ? "None in 30 days" : `None ${(AS().FILTERS.find((f) => f.value === show) || {}).label.toLowerCase()}`}</span>${l.mine ? "" : ui.flag("demo", { inline: true })}</div>` +
        (xs.length ? `<div class="aa-rows sg-list">${xs.map((it) => ui.amendAlertRow(it, { acts: !!AS() })).join("")}</div>` : "") + `</section>`;
    };
    const last = c.amendments().find((x) => inS(x) && (one ? [one] : alerting).some((l) => l.keys.includes(x.key)));
    const none = !groups.some((g) => g.xs.length);
    /* W106F: a list named in a quiet line opens its own page, where its Alerts are; this page opens no routing sheet */
    const listLink = (l) => can("watch_lists") ? `<a class="cd-link" href="#/list/${esc(encodeURIComponent(l.id))}"${tag(l.src)}>${esc(l.name)}</a>` : `<span${tag(l.src)}>${esc(l.name)}</span>`;
    /* W103A: a quiet window is one hairline strip, so All amendments starts above the fold on a desk and a phone */
    const jump = { label: "All amendments", href: "#am-all", attrs: 'data-am-jump="all"' };
    const empty = none && every.length
      ? `<p class="aa-quiet" data-ui>${esc(AS().emptyLine(show))}</p>`
      : none
      ? `<div class="aa-none">${ui.empty({ compact: true, icon: "bell", title: alerting.length ? "No new amendments in 30 days" : "Amendment alerts off",
        body: alerting.length ? [sWord, last ? `Last filed ${dayY(last.d)}` : ""].filter(Boolean).join(" · ")
          : "Turn on Amendments in a watch list's alert settings.",
        actions: !alerting.length ? (can("watch_lists") ? [{ label: "Watch lists", href: "#/lists", icon: "list" }] : [])
          : session !== "all" ? [{ label: "Show all sessions", attrs: 'data-am="session" data-val="all"' }] : [jump] })}</div>` : "";
    const showOpts = [{ value: "", label: "All watch lists" }, ...alerting.map((l) => ({ value: l.id, label: l.name }))];
    const anyDemo = (one ? [one] : alerting).some((l) => !l.mine);
    /* B (redesign 2026-11-16): the alerts live on Amendments, one group per watch list; Email preview and Mark all seen
       are the page's head actions. Who hears is set in a list's Alerts and in Settings (W106F) */
    /* nothing in the window on any list: the strip says so, with no menus over it */
    const filts = (alerting.length > 1 && (total || one)) || (AS() && total) ? `<div class="bl-tools aa-tools"><div class="bl-filts">${alerting.length > 1 && (total || one) ? sel("Watch list", showOpts, one ? one.id : "", 'data-aa-s="list"') : ""}` +
      (AS() && total ? sel("Show", AS().FILTERS, show, 'data-aa-s="show"') : "") + `</div></div>` : "";
    const lines = (quiet.length && !none ? `<p class="aa-quiet"><span data-ui>No amendments in 30 days ·</span> ${quiet.map(listLink).join(", ")}</p>` : "") +
      (!one && mutedMe.length ? `<p class="aa-quiet"><span data-ui>Your alerts off ·</span> ${mutedMe.map(listLink).join(", ")}</p>` : "") +
      (!one && silent.length ? `<p class="aa-quiet"><span data-ui>Amendment alerts off ·</span> ${silent.map(listLink).join(", ")}</p>` : "");
    return {
      newN, total, anyDemo, alerting,
      acts: ui.button("Email preview", { kind: "quiet", size: "s", icon: "doc", attrs: 'data-aa-p="preview" aria-haspopup="dialog"' }) +
        (newN ? ui.button("Mark all read", { kind: "secondary", size: "s", icon: "check", cls: "aa-seen-all", attrs: 'data-aa-p="read"' }) : ""),
      body: filts + empty + groups.filter((g) => g.xs.length || one).map(sec).join("") + lines,
    };
  };
  /* ---------- the email preview ---------- */
  /* whether these go out: signed in, the platform sends your own lists' alerts, unless email is in test mode or off */
  let mailMode = null;
  const MAIL_FOOT = {
    dry_run: "Test mode. See Emails sent in Settings.",
    killed: "Email delivery off",
  };
  const mailFoot = () => (SG.platform && SG.platform.signedIn() && MAIL_FOOT[mailMode]) || "";
  const preview = (from, listId) => {
    if (SG.platform && SG.platform.signedIn() && !mailMode) {
      SG.platform.get("/org-mail/status").then((r) => {
        if (!r.ok || !r.body) return;
        mailMode = r.body.mode;
        document.querySelectorAll("[data-aa-mailfoot]").forEach((el) => {
          const txt = mailFoot();
          if (el.textContent !== txt) el.textContent = txt;
          if (el.hidden !== !txt) el.hidden = !txt;
        });
      });
    }
    const c = C(), a = AA();
    const lists = c.lists().filter((l) => a.amendOn(l.id));
    let st = { kind: "now", list: listId && c.list(listId) ? listId : (lists[0] || {}).id, person: "me", fmt: "html" };
    if (!st.list) { ui.toast && ui.toast("Amendment alerts off", { icon: "bell" }); return null; }
    const previewContent = () => {
      const people = a.people(st.list);
      if (!people.some((p) => p.id === st.person)) st.person = "me";
      const p = people.find((x) => x.id === st.person);
      const m = a.email(st.kind, st.person, { list: st.list });
      const lv = a.levelFor(st.list, st.person);
      const note = `Delivery · ${a.levelWord(lv)}`;
      const frame = st.fmt === "html"
        ? `<iframe class="aa-mail-f" title="${esc(m.subject)}" sandbox srcdoc="${esc(m.html)}"></iframe>`
        : `<pre class="aa-mail-t">${esc(m.text)}</pre>`;
      return `<p class="aa-pv-note"${p.demo ? " data-mark-scope" : ""}><span data-src="${esc(ids(p.src, "setting:college").join(" "))}">${esc(note)}</span>${p.demo ? " " + ui.flag("demo", { inline: true }) : ""}</p>` +
        `<dl class="aa-pv-h"><dt data-ui>To</dt><dd${tag(p.src)}>${esc(p.me ? "You" : p.name)}${p.email ? ` &lt;${esc(p.email)}&gt;` : ""}</dd>` +
        `<dt data-ui>Subject</dt><dd${tag(m.batch.items.slice(0, 20).map((it) => it.a.src), "setting:college")}>${esc(m.subject)}</dd></dl>` +
        `<div class="aa-mail">${frame}</div>`;
    };
    const body = () => {
      const people = a.people(st.list);
      if (!people.some((p) => p.id === st.person)) st.person = "me";
      return `<div class="aa-pv-ctl">` +
        ui.seg([{ value: "now", label: "Instant alert" }, { value: "digest", label: "Daily digest" }], st.kind, { name: "aa-kind", segId: "aa-pv-kind", aria: "Email", attrs: 'data-aa-pv="kind"' }) +
        `<div class="aa-pv-sels">${sel("Watch list", lists.map((x) => ({ value: x.id, label: x.name })), st.list, 'data-aa-pv-s="list"')}` +
        `<span data-aa-pv-person>${sel("Person", people.map((x) => ({ value: x.id, label: x.name })), st.person, 'data-aa-pv-s="person"')}</span></div></div>` +
        `<div class="aa-pv-body" data-aa-pv-body>${previewContent()}</div>` +
        `<div class="aa-pv-foot">${ui.seg([{ value: "html", label: "Email" }, { value: "text", label: "Plain text" }], st.fmt, { name: "aa-fmt", segId: "aa-pv-fmt", aria: "Format", attrs: 'data-aa-pv="fmt"' })}` +
        `<p class="cd-sh-foot" data-aa-mailfoot data-ui${mailFoot() ? "" : " hidden"}>${esc(mailFoot())}</p></div>`;
    };
    const rec = ui.sheet(`<div class="cd-sheet aa-pv" data-mark-scope>${body()}</div>`, { title: "Email preview", from, dialog: true });
    const host = rec && rec.panel;
    const repaintBody = (syncPeople) => {
      if (!host) return;
      if (syncPeople) {
        const people = a.people(st.list);
        if (!people.some((p) => p.id === st.person)) st.person = "me";
        const slot = host.querySelector("[data-aa-pv-person]");
        if (slot) slot.innerHTML = sel("Person", people.map((x) => ({ value: x.id, label: x.name })), st.person, 'data-aa-pv-s="person"');
      }
      const slot = host.querySelector("[data-aa-pv-body]");
      if (slot) slot.innerHTML = previewContent();
    };
    if (host) {
      ui.syncSegs && ui.syncSegs(host);
      host.addEventListener("click", (e) => {
        const t = e.target && e.target.closest ? e.target.closest("[data-aa-pv]") : null;
        if (!t) return;
        e.preventDefault();
        const k = t.getAttribute("data-aa-pv"), v = t.getAttribute("data-val");
        if (st[k] === v) return;
        st = { ...st, [k]: v };
        host.querySelectorAll(`[data-aa-pv="${CSS.escape(k)}"]`).forEach((b) => {
          const on = String(b.getAttribute("data-val") === v);
          if (b.getAttribute("aria-pressed") !== on) b.setAttribute("aria-pressed", on);
        });
        ui.syncSegs && ui.syncSegs(host);
        repaintBody(false);
      });
      host.addEventListener("change", (e) => {
        const k = e.target && e.target.getAttribute && e.target.getAttribute("data-aa-pv-s");
        if (!k) return;
        st = { ...st, [k]: e.target.value };
        repaintBody(k === "list");
        host.querySelector(`[data-aa-pv-s="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
      });
    }
    return rec;
  };

  /* ---------- All amendments on #/amendments: the first FOLD bills on screen until Show all ----------
     surfaces/college.js draws the list; this folds it after every paint. A class, not [hidden], so @media print still
     lays out every bill. Every bill shows when the view is not the default one (a list or a range picked), and when an
     alert opened an amendment past the fold. */
  const FOLD = 12;
  let foldAll = false;
  const foldDefault = () => {
    const c = C();
    const v = { range: null, list: "all", ...(SG.store.get("amend_view", {}) || {}) };
    if (v.list !== "all" || v.all === false) return false;
    if (!v.range) return true;
    const all = c.amendments();
    const auto = (c.RANGES.find((r) => r.value !== "all" && all.some((a) => c.inRange(a.d, r.value))) || c.RANGES[3]).value;
    return v.range === auto;
  };
  const fold = (root) => {
    const sec = root.querySelector(".am-all");
    if (!sec) return;
    const gs = [...sec.querySelectorAll(".cd-amg")];
    const cut = gs.length > FOLD && foldDefault();
    const focus = new URLSearchParams(location.hash.split("?")[1] || "").get("focus");
    if (cut && focus && !foldAll) {
      const row = sec.querySelector(`[data-amid="${CSS.escape(focus)}"]`);
      if (row && gs.indexOf(row.closest(".cd-amg")) >= FOLD) foldAll = true;
    }
    const hide = cut && !foldAll;
    gs.forEach((g, i) => g.classList.toggle("aa-fold-x", hide && i >= FOLD));
    sec.querySelectorAll(".cd-sec").forEach((s) => s.classList.toggle("aa-fold-xs", hide && !!s.querySelector(".cd-amg") && !s.querySelector(".cd-amg:not(.aa-fold-x)")));
    sec.querySelectorAll(".bl-count").forEach((p) => p.classList.toggle("aa-fold-x", hide));
    let b = sec.querySelector("[data-aa-fold]");
    if (!cut) { if (b) b.remove(); return; }
    if (!b) {
      sec.insertAdjacentHTML("beforeend", ui.button("Show all", { kind: "secondary", size: "s", cls: "aa-fold-b bl-noprint", attrs: "data-aa-fold data-ui" }));
      b = sec.querySelector("[data-aa-fold]");
    }
    const exp = String(foldAll);
    if (b.getAttribute("aria-expanded") !== exp) b.setAttribute("aria-expanded", exp);
    const lbl = foldAll ? "Show fewer" : `Show all ${gs.length.toLocaleString("en-US")} bills`;
    const sp = b.querySelector("span");
    if (sp && sp.textContent !== lbl) sp.textContent = lbl;
  };

  /* W103A: a row's actions say what they do. The desk row (components/college.js) draws Read and the PDF as bare icons;
     on this page they carry their words, so nobody has to guess which opens the reader. The accessible names stay */
  const dress = (root) => {
    root.querySelectorAll(".am-b .cd-am-acts > .cd-am-ic.sg-btn--icon").forEach((b) => {
      const read = b.getAttribute("data-cd") === "am-read";
      b.classList.remove("sg-btn--icon");
      if (read) b.classList.replace("sg-btn--quiet", "sg-btn--secondary");
      b.classList.add(read ? "aa-act-read" : "aa-act-pdf");
      b.removeAttribute("title");
      b.insertAdjacentHTML("beforeend", `<span data-ui>${read ? "Read" : "PDF"}</span>`);
    });
    root.querySelectorAll(".am-b .cd-am-acts > .am-text-read:not(.aa-act-read)").forEach((b) => {
      b.classList.replace("sg-btn--quiet", "sg-btn--secondary");
      b.classList.add("sg-btn--s", "aa-act-read");
    });
  };
  const after = (root) => { dress(root); fold(root); };

  /* the alerts block on #/amendments (surfaces/college.js draws the page): its view, its parts and its clicks */
  const AV = { list: "", show: "open" };
  SG.amendAlertsPage = {
    ok: () => !!(C() && C().ready() && AA()),
    /* each entry starts from the defaults plus its own address, as the old page did: a list link does not stick */
    view: (q) => {
      AV.list = (q && q.alist) || "";
      AV.show = (q && q.show) || "open";
      if (AV.list && !C().list(AV.list)) AV.list = "";
      foldAll = false;
      return AV;
    },
    parts: () => page(AV),
    after: (root) => after(root),
    preview: (from) => preview(from, AV.list),
    /* wires the alert controls on root; paint redraws the page. Returns the cleanup */
    wire(root, paint) {
      const onClick = (e) => {
        const t = e.target && e.target.closest ? e.target.closest("[data-aa-p], [data-aa-mark], [data-aa-fold]") : null;
        if (!t || !root.contains(t)) return;
        e.preventDefault();
        if (t.hasAttribute("data-aa-fold")) {
          foldAll = !foldAll;
          fold(root);
          /* Show fewer puts the reader back on the button, not past the end of a shorter page */
          if (!foldAll) t.scrollIntoView({ block: "nearest" });
          return;
        }
        if (t.hasAttribute("data-aa-mark")) {
          const id = t.getAttribute("data-al-id"), on = t.getAttribute("data-aa-mark") === "done";
          const index = [...root.querySelectorAll("[data-aa-mark]")].indexOf(t);
          SG.alertState.setDone([id], on);
          if (ui.toast) ui.toast(on ? "Marked done" : "Marked not done", { from: t });
          paint();
          const marks = root.querySelectorAll("[data-aa-mark]");
          (marks[Math.min(index, marks.length - 1)] || root.querySelector('[data-aa-s="show"]'))?.focus({ preventScroll: true });
          return;
        }
        const k = t.getAttribute("data-aa-p");
        if (k === "read") {
          AA().markRead();
          paint();
          root.querySelector('[data-aa-s="show"], [data-aa-s="list"]')?.focus({ preventScroll: true });
        }
        else if (k === "preview") preview(t, AV.list);
      };
      const onChange = (e) => {
        const k = e.target && e.target.getAttribute && e.target.getAttribute("data-aa-s");
        if (k === "list") AV.list = e.target.value;
        else if (k === "show") AV.show = e.target.value;
        else return;
        paint();
        const back = root.querySelector(`[data-aa-s="${k}"]`);
        if (back) back.focus();
      };
      root.addEventListener("click", onClick);
      root.addEventListener("change", onChange);
      /* every paint replaces root's children: fold the new All amendments list before the frame is drawn */
      after(root);
      const mo = new MutationObserver(() => after(root));
      mo.observe(root, { childList: true });
      const offs = [SG.on("amend-alerts", (p) => { if (p && p.what === "routing") paint(); }), SG.on("alert-marks", paint)];
      return () => {
        root.removeEventListener("click", onClick); root.removeEventListener("change", onChange); mo.disconnect();
        offs.forEach((o) => { try { o(); } catch (x) { /* gone */ } });
      };
    },
  };

  /* #/amendment-alerts folds into Amendments (SG-12): the old address opens it, with its list and preview */
  SG.surface("amendment-alerts", {
    routes: ["/amendment-alerts"],
    render(route) {
      const q = new URLSearchParams();
      if (route.query && route.query.list) q.set("alist", route.query.list);
      if (route.query && route.query.show) q.set("show", route.query.show);
      if (route.query && route.query.preview) q.set("preview", "1");
      location.replace(`#/amendments${q.toString() ? `?${q}` : ""}`);
      return { title: "Amendments", tab: "amendments" };
    },
  });
})();
