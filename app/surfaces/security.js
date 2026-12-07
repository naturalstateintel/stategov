/* #/security: "Security and your data". A plain statement of where an organization's work lives, who can see it,
   sign-in, encryption, export and deletion, public records, and the compliance plan. Reachable from Settings and by a
   link with no sign-in (index.html lets #/security past the sign-in door), so it can go in an email.

   Account sync and outside review are on main (core/platform.js, core/sync.js, core/review-page.js), saved per person.
   This page describes the organization version and ships in the same app deploy as phase 1 of
   docs/specs/org-workspace.md: watch lists, positions, bill status and notes saved to the organization's account in
   the platform API's database, readable only by the organization's members (the service checks the Clerk organization
   on every call). If any of that slips, the matching lines here must change
   before release. Anything not built on release day says "Planned" and carries no date.

   The vendor facts (certifications, hosting) are the vendors' own published claims, each linked to its trust page.
   The buyer handout in the sprint assets folder says the same things for a procurement reviewer. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);

  /* the date this statement was last checked against the code, and where security questions go (one place to change) */
  const CFG = window.SG_CONFIG || {};
  const UPDATED = "Nov 16, 2026";
  const CONTACT = (typeof CFG.securityContact === "string" && CFG.securityContact) || "security@stategov.io";

  const ext = (href, label) => `<a class="sec-a" href="${esc(href)}" target="_blank" rel="noopener">${esc(label)}</a>`;
  const mail = `mailto:${CONTACT}`;
  /* P1-19: a university procurement office asks for the HECVAT first; the head's first action asks for it by email */
  const hecvat = `mailto:${CONTACT}?subject=${encodeURIComponent("StateGov HECVAT request")}`;

  /* the vendors: what each holds, its own report, its trust page */
  const VENDORS = [
    { k: "Your work", who: "Railway", cert: "SOC 2 Type II", link: ["https://trust.railway.com", "Railway trust"] },
    { k: "Sign-in", who: "Clerk, in the US", cert: "SOC 2 Type II", link: ["https://clerk.com/security", "Clerk security"] },
    { k: "The app", who: "Vercel", cert: "SOC 2 Type II, ISO 27001", link: ["https://vercel.com/security", "Vercel security"] },
    { k: "Hearing video", who: "bunny.net", cert: "ISO 27001", link: ["https://trust.bunny.net", "bunny.net trust"] },
  ];

  /* the IT handoff sheet: the facts an IT or security team asks for first, as one list. SG.itHandoff(from) opens it
     here and on #/connect; Copy for IT puts the same lines on the clipboard as Markdown */
  const MCP = (typeof CFG.mcpUrl === "string" && CFG.mcpUrl) || "https://mcp.stategov.io/mcp";
  const OVERVIEW = String(CFG.appUrl || "https://app.stategov.io/").replace(/\/?$/, "/") + "#/security";
  const ZERO = ["Zero PHI (HIPAA)", "Zero FERPA records", "Zero PCI", "Web only"];
  const IT = [
    ["Endpoint and footprint", [
      ["MCP endpoint", `${MCP} (HTTPS, Streamable HTTP)`],
      ["Footprint", "Web only SaaS. No desktop agent, no browser extension, no inbound firewall rules."],
    ]],
    ["Sign-in and governance", [
      ["Sign-in", "Per-user OAuth 2.0 through Clerk, in the US."],
      ["Single sign-on", "Microsoft Entra ID (SAML or OIDC), on request."],
      ["Revoke", "Each user disconnects an AI app in Connect your AI."],
      ["Kill switch", "Org admins block every AI connector in Settings."],
      ["Activity log", "Org activity log that cannot be edited."],
    ]],
    ["Data boundary", [
      ["In scope", "Public Arkansas legislative records, plus the organization's watch lists and notes."],
      ["Out of scope", "Zero PHI (HIPAA), zero FERPA or student records, zero PCI, zero PII beyond work name and email."],
      ["Use", "No model training. No ads or third-party trackers."],
    ]],
    ["Subprocessors and questionnaires", VENDORS.map((v) => [v.who.replace(/, in the US$/, " (US)"), v.cert]).concat([
      ["HECVAT", `Completed questionnaire on request: ${CONTACT}`],
      ["Security overview", `${OVERVIEW} (public, no sign-in)`],
    ])],
  ];
  const zero = () => `<ul class="it-zero" aria-label="Data boundary">${ZERO.map((z) => `<li data-ui>${esc(z)}</li>`).join("")}</ul>`;
  const itText = () => ["# StateGov: IT and security handoff", ""].concat(
    ...IT.map(([h, rows]) => [`## ${h}`, ...rows.map(([k, v]) => `- ${k}: ${v}`), ""])).join("\n").trim() + "\n";
  const itSheet = () =>
    `<div class="it-sheet">${zero()}<div class="it-acts">` + ui.button("Copy for IT", { kind: "primary", icon: "copy", attrs: "data-it-copy" }) +
    ui.button("Print / PDF", { kind: "secondary", icon: "doc-out", attrs: "data-it-print" }) + `</div>` +
    IT.map(([h, rows]) => `<section class="it-sec"><h3 data-ui>${esc(h)}</h3><dl class="sg-prop-list">` +
      rows.map(([k, v]) => `<div class="sg-prop-row"><dt class="sg-prop-k" data-ui>${esc(k)}</dt><dd class="sg-prop-v" data-ui>${esc(v)}</dd></div>`).join("") +
      `</dl></section>`).join("") +
    `</div>`;
  SG.itHandoff = (from) => {
    const rec = ui.sheet(itSheet(), { title: "IT handoff sheet", from, dialog: true });
    rec.panel.addEventListener("click", (e) => {
      const c = e.target.closest("[data-it-copy]");
      if (c) {
        const said = (ok) => ui.toast(ok ? "Copied for IT" : "Copying is blocked here. Use Print / PDF.", { icon: ok ? "check" : "copy", from: c });
        try { navigator.clipboard.writeText(itText()).then(() => said(true), () => said(false)); } catch (err) { said(false); }
      } else if (e.target.closest("[data-it-print]")) window.print();
    });
    return rec;
  };

  /* the short version: six points, each to its section */
  const POINTS = [
    ["Keeps your organization's work on Railway, under your organization's account.", "The service checks membership on every request.", "where", "Where it lives"],
    ["Signs you in through Clerk.", "StateGov never sees or stores your password.", "signin", "Sign-in"],
    ["Never sends your lists, notes or positions to an AI model.", "Bill summaries are written from the public bill text.", "where", "AI"],
    ["Deletes your organization's data when your contract ends.", "Backup copies go as those backups expire.", "export", "Deletion"],
    ["Runs no ads, no analytics and no tracking scripts.", "", "where", "Vendors"],
    ["Has no SOC 2 report of its own yet.", "Each vendor that holds your data has a SOC 2 Type II report.", "compliance", "Compliance"],
  ];

  /* a row: label (and its source), the detail (a lead and a quieter tail), and the trailing fact, link or Planned badge.
     o.dot: "yes" | "no" puts the who-can-see dot before the label; o.id anchors an old section link on the row */
  const row = (o) => {
    const k = `<span class="sec-lr-k">${o.dot ? `<span class="sec-dot${o.dot === "no" ? " sec-dot--no" : ""}" aria-hidden="true"></span>` : ""}` +
      `<span>${esc(o.k)}${o.src ? `<small>${esc(o.src)}</small>` : ""}</span></span>`;
    const v = `<span class="sec-lr-v">${esc(o.v)}${o.more ? ` <span>${esc(o.more)}</span>` : ""}</span>`;
    const a = o.plan ? `<span class="sec-badge">Planned</span>`
      : o.href ? `<a class="sec-lr-a" href="${esc(o.href)}"${/^https?:/.test(o.href) ? ` target="_blank" rel="noopener"` : ""}>${esc(o.a)}${/^https?:/.test(o.href) ? ui.icon("chev-r") : ""}</a>`
      : o.a ? `<span class="sec-lr-a">${esc(o.a)}</span>` : "<span></span>";
    return `<div class="sec-lr${o.plan ? " sec-lr--plan" : ""}"${o.id ? ` id="sec-${esc(o.id)}"` : ""}>${k}${v}${a}</div>`;
  };

  const SECTIONS = [
    {
      id: "where", jump: "Where it lives", title: "Where your data lives",
      rows: [
        { k: "Your organization's work", src: "Railway", v: "Watch lists, positions, bill status, notes, the reviewers you asked and their comments, and alert settings.", more: "Also speaker names you suggest and clips you ask for, with your account ID.", a: "SOC 2 Type II", href: "https://trust.railway.com" },
        { k: "Your sign-in account", src: "Clerk, United States", v: "Name, email, organization membership and sign-in sessions.", a: "SOC 2 Type II", href: "https://clerk.com/security" },
        { k: "The app", src: "Vercel", v: "The app's pages and the public record they show.", more: "No account data.", a: "SOC 2, ISO 27001", href: "https://vercel.com/security" },
        { k: "Hearing video", src: "bunny.net", v: "The Legislature's public video.", more: "No account data.", a: "ISO 27001", href: "https://trust.bunny.net" },
        { k: "Bill summaries", src: "Claude, through OpenRouter", v: "Written from the public bill text only. Your lists, notes and positions are never sent to an AI model.", more: "\"Ask your AI\" on a watch list opens your own Claude or ChatGPT, and you choose what to send.", a: "Public text" },
        { k: "Each device you use", src: "Working copy", v: "A copy so the app opens fast.", more: "Signing out erases your account's copy, including your organization's work, from the browser.", a: "Your device" },
        { k: "Ads and tracking", v: "No ads, no analytics and no tracking scripts.", a: "None" },
      ],
    },
    {
      id: "who", jump: "Who sees it", title: "Who can see it",
      rows: [
        { dot: "yes", k: "Your organization", v: "Watch lists, positions, bill status and shared notes.", more: "Every member sees the same copy on any device.", a: "Members" },
        { dot: "yes", k: "Only you", v: "Personal notes, what you follow and how you get alerts.", a: "You" },
        { dot: "yes", id: "guests", k: "Guest reviewers", v: "One bill's text, who asked and why. Nothing else: no lists, notes, positions or other comments.", more: "Each reviewer gets a private link and needs no account. Comments go back only to the sender. Links expire, and the sender can close one at any time. With email sending off, you copy each link and send it yourself.", a: "One bill" },
        { dot: "no", k: "StateGov staff", v: "Only to help you, when you ask or give permission.", more: "A few staff can reach the database to run and repair the service.", a: "With permission" },
        { dot: "no", k: "Removed members", v: "Lose access the next time the app checks.", a: "No access" },
        { k: "Activity log", v: "Administrators see who changed what and when, with the IP address. It records what changed, not what was written.", more: "It cannot be edited and is kept for your contract term and one year after.", a: "Settings" },
        { k: "Finer roles", v: "Read-only members, and a view of every review request your organization sent.", plan: true },
      ],
    },
    {
      id: "signin", jump: "Sign-in and encryption", title: "Sign-in and encryption",
      rows: [
        { k: "Sign-in", v: "Password, a code sent to your email, or Google or Apple.", more: "Run by Clerk. StateGov never sees or stores your password.", a: "Clerk" },
        { k: "Members", v: "Your administrator invites members by email and can remove them.", a: "Admin" },
        { k: "Single sign-on", v: "Through your institution, with SAML or OIDC such as Microsoft Entra ID.", a: "On request" },
        { id: "encrypt", k: "In transit", v: "Every connection uses HTTPS.", more: "Browsers are told to always use HTTPS for the app.", a: "HTTPS, HSTS" },
        { k: "On your device", v: "Protected by the device's sign-in and disk encryption.", more: "Your institution's device policies apply.", a: "Your device" },
      ],
    },
    {
      id: "export", jump: "Export and deletion", title: "Export and deletion",
      rows: [
        { k: "One watch list", v: "PDF or Word, from the list's Export button.", a: "Any time" },
        { k: "Everything", v: "Your administrator exports all your organization saved, as one file, from Settings.", a: "Settings" },
        { k: "Contract ends", v: "Deleted from the database.", more: "Backup copies go as those backups expire.", a: "Automatic" },
        { k: "Your sign-in account", v: "Deleted when you email us.", a: "Email us", href: mail },
        { id: "records", k: "Public records requests", v: "Your organization owns its data, so you answer a FOIA request from your own export.", more: "The bills, hearings, video and votes are already public records of the Legislature.", a: "FOIA" },
      ],
    },
    {
      id: "compliance", jump: "Compliance", title: "Compliance",
      rows: [
        { k: "StateGov today", v: "No SOC 2 report yet.", more: "The vendors that hold your account and your work each hold a SOC 2 Type II report.", a: "None yet" },
        { k: "Readiness review", v: "The first step toward SOC 2.", plan: true },
        { k: "SOC 2 Type I", v: "An independent CPA firm checks that controls are designed well, on one date.", plan: true },
        { k: "SOC 2 Type II", v: "The same firm checks that the controls worked over a period, usually 3 to 12 months.", plan: true },
        { k: "Your questionnaire", v: "We answer your institution's security questionnaire, including the HECVAT.", a: "Send it", href: mail },
        { id: "contact", k: "A security problem", v: `Write to ${CONTACT}.`, a: "Report", href: mail },
      ],
    },
  ];
  const PHONE_ROWS = 2;

  const short = () =>
    `<section class="pg-sec sec-s" id="sec-short" aria-labelledby="sec-h-short"><div class="pg-sec-h"><h2 class="sg-sec" id="sec-h-short" data-ui>The short version</h2></div>` +
    zero() +
    `<p class="sec-lede" data-ui>Watch lists, positions and notes live in your organization's account. Only its members can read them. StateGov staff look only to help you, and only with your permission.</p>` +
    `<ul class="sec-points">${POINTS.map(([t, m, to, l]) => `<li><span class="sec-dot" aria-hidden="true"></span><p data-ui>${esc(t)}${m ? ` <span>${esc(m)}</span>` : ""}</p><a href="#/security" data-sec-jump="sec-${to}" data-ui>${esc(l)}</a></li>`).join("")}</ul></section>`;

  const section = (x) =>
    `<section class="pg-sec sec-s" id="sec-${esc(x.id)}" aria-labelledby="sec-h-${esc(x.id)}"><div class="pg-sec-h"><h2 class="sg-sec" id="sec-h-${esc(x.id)}" data-ui>${esc(x.title)}</h2></div>` +
    `<div class="sec-rows" data-ui>${x.rows.map(row).join("")}</div>` +
    (x.rows.length > PHONE_ROWS ? ui.button(`Show all ${x.rows.length}`, { kind: "secondary", size: "s", cls: "sec-more", attrs: "data-sec-all" }) : "") +
    `</section>`;

  const jump = () => `<nav class="sec-jump" aria-label="On this page">` +
    [["sec-short", "Short version"]].concat(SECTIONS.map((x) => ["sec-" + x.id, x.jump]))
      .map(([id, l], i) => `<a href="#/security" data-sec-jump="${id}"${i ? "" : ` aria-current="true"`} data-ui>${esc(l)}</a>`).join("") + `</nav>`;

  const actions = () =>
    ui.button("Request the HECVAT", { kind: "primary", icon: "doc", href: hecvat, cls: "sec-hecvat" }) +
    ui.button("IT handoff sheet", { kind: "secondary", icon: "report", attrs: "data-it-sheet" }) +
    ui.button("Copy link", { kind: "secondary", icon: "link", attrs: `data-sec-copy` }) +
    ui.button("Ask a question", { kind: "secondary", icon: "ask", href: mail });

  const page = () => ui.page({
    cls: "sec",
    title: "Security and your data",
    facts: [`<span data-ui>Checked against the app <b class="sec-b">${esc(UPDATED)}</b></span>`],
    actions: actions(),
    lead: jump(),
    body: short() + SECTIONS.map(section).join(""),
  });

  const fact = (k, v) => `<div class="sg-prop-row">${k}${v}</div>`;
  /* the rail: the SOC 2 path, led by Next, and the vendor record with its trust links */
  const rail = () =>
    `<section class="sg-panel sec-panel" aria-label="SOC 2"><header class="sg-panel-h"><h3 class="sg-panel-t" data-ui>SOC 2</h3></header>` +
    `<div class="sec-now"><span class="sec-now-l" data-ui>Next</span><span class="sec-now-t" data-ui>Readiness review</span><span class="sec-badge">Planned</span></div>` +
    `<ol class="sec-path">` +
    [["Vendor reports in place", "Now", "done"], ["Readiness review", "Next", "here"], ["SOC 2 Type I", "", ""], ["SOC 2 Type II", "3 to 12 mo later", ""]]
      .map(([t, w, c]) => `<li${c ? ` class="sec-path--${c}"` : ""}><span class="sec-pip" aria-hidden="true"></span><span data-ui>${esc(t)}</span><span class="sec-when" data-ui>${esc(w)}</span></li>`).join("") +
    `</ol></section>` +
    `<section class="sg-panel sec-panel" aria-label="The record"><header class="sg-panel-h"><h3 class="sg-panel-t" data-ui>The record</h3></header>` +
    /* W32D: the record as key and value rows between hairlines (.sg-prop-list) */
    `<dl class="sg-prop-list sec-facts">` +
    VENDORS.map((v) => fact(`<dt class="sg-prop-k" data-ui>${esc(v.k)}</dt>`, `<dd class="sg-prop-v" data-ui>${esc(v.who)}<small>${esc(v.cert)}</small></dd>`)).join("") +
    fact(`<dt class="sg-prop-k" data-ui>Ads, analytics</dt>`, `<dd class="sg-prop-v" data-ui>None</dd>`) +
    fact(`<dt class="sg-prop-k" data-ui>Questionnaires</dt>`, `<dd class="sg-prop-v"><a class="sec-a" href="${esc(hecvat)}" data-ui>HECVAT and yours</a></dd>`) +
    fact(`<dt class="sg-prop-k" data-ui>Contact</dt>`, `<dd class="sg-prop-v"><a class="sec-a" href="${esc(mail)}" data-ui>${esc(CONTACT)}</a></dd>`) +
    `</dl><div class="sec-links">${VENDORS.map((v) => ui.button(v.link[1], { kind: "secondary", size: "s", href: v.link[0], attrs: `target="_blank" rel="noopener"` })).join("")}</div></section>`;

  SG.surface("security", {
    routes: ["/security"],
    render(route, root) {
      /* a pushed page: Back in the phone header (history first, else Today) */
      if (SG.shell && SG.shell.back) SG.shell.back("#/today");
      root.innerHTML = page();
      if (ui.wire) ui.wire(root);
      /* signed out on the live site (index.html let this page past the door): no sidebar, top bar or tabs, only the
         statement, so the rail's cards fold into the column */
      const open = document.documentElement.hasAttribute("data-open-page");
      if (open) root.querySelector(".sec").insertAdjacentHTML("beforeend", `<div class="sec-railfold">${rail()}</div>`);
      else if (SG.shell && SG.shell.rail) SG.shell.rail(rail());
      const onClick = (e) => {
        const j = e.target.closest && e.target.closest("[data-sec-jump]");
        if (j) {
          e.preventDefault();
          const to = document.getElementById(j.getAttribute("data-sec-jump"));
          if (to) to.scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }
        const it = e.target.closest && e.target.closest("[data-it-sheet]");
        if (it) { e.preventDefault(); SG.itHandoff(it); return; }
        const all = e.target.closest && e.target.closest("[data-sec-all]");
        if (all) { e.preventDefault(); all.parentNode.classList.add("sec-s--all"); all.remove(); return; }
        const c = e.target.closest && e.target.closest("[data-sec-copy]");
        if (c) {
          e.preventDefault();
          const url = location.href.split("#")[0] + "#/security";
          const said = (ok) => ui.toast(ok ? "Link copied" : "Copying is blocked here. Press and hold the text to copy it.", { icon: ok ? "check" : "copy", from: c, near: c });
          try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => said(true), () => said(false)); else said(false); } catch (err) { said(false); }
        }
      };
      root.addEventListener("click", onClick);
      /* P1-19: the jump bar follows the reader. The current tab is the last section whose top has passed under the bar;
         at the foot of the page it is the last section. A tapped tab holds until the scroll it started settles. */
      const jumpNav = root.querySelector(".sec-jump");
      const secs = [...root.querySelectorAll(".sec-s[id]")];
      const scRoot = document.querySelector("[data-scroll-root]");
      const scEl = scRoot || document.scrollingElement || document.documentElement;
      const scTarget = scRoot || window;
      let held = null, heldT = 0, raf = 0;
      const mark = (id) => {
        if (!jumpNav) return;
        let on = null;
        jumpNav.querySelectorAll("[data-sec-jump]").forEach((a) => {
          if (a.getAttribute("data-sec-jump") === id) {
            a.setAttribute("aria-current", "true");
            on = a;
          } else {
            a.removeAttribute("aria-current");
          }
        });
        /* keep the current tab in view inside the bar (phones scroll it sideways) */
        if (on && jumpNav.scrollWidth > jumpNav.clientWidth) {
          const l = on.offsetLeft - jumpNav.offsetLeft, r = l + on.offsetWidth;
          if (l < jumpNav.scrollLeft) jumpNav.scrollLeft = l - 8;
          else if (r > jumpNav.scrollLeft + jumpNav.clientWidth) jumpNav.scrollLeft = r - jumpNav.clientWidth + 8;
        }
      };
      const spy = () => {
        raf = 0;
        if (held) return;
        if (!jumpNav || !secs.length) return;
        const line = jumpNav.getBoundingClientRect().bottom + 24;
        let cur = secs[0];
        secs.forEach((x) => { if (x.getBoundingClientRect().top <= line) cur = x; });
        if (scEl.scrollTop + scEl.clientHeight >= scEl.scrollHeight - 4 && scEl.scrollTop > 0) cur = secs[secs.length - 1];
        mark(cur.id);
      };
      const onScroll = () => {
        if (held) { clearTimeout(heldT); heldT = setTimeout(() => { held = null; }, 160); return; }
        if (!raf) raf = requestAnimationFrame(spy);
      };
      const onJump = (e) => {
        const j = e.target.closest && e.target.closest("[data-sec-jump]");
        if (!j) return;
        held = j.getAttribute("data-sec-jump");
        clearTimeout(heldT);
        heldT = setTimeout(() => { held = null; }, 900);
        mark(held);
      };
      scTarget.addEventListener("scroll", onScroll, { passive: true });
      root.addEventListener("click", onJump);
      /* a deep link to an old section id (#/security?at=sec-guests is not used; ids live on rows) scrolls once drawn */
      return { title: "Security and your data", tab: "today", chrome: open ? "none" : undefined,
        cleanup: () => {
          root.removeEventListener("click", onClick);
          root.removeEventListener("click", onJump);
          scTarget.removeEventListener("scroll", onScroll);
          clearTimeout(heldT);
          if (raf) cancelAnimationFrame(raf);
          if (!open && SG.shell && SG.shell.rail) SG.shell.rail(null); } };
    },
  });
})();
