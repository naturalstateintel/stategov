/* #/connect: MCP setup, legislative tools and prompts, and the reader's OAuth connections. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const can = (k) => (SG.can ? SG.can(k) : true);

  const CFG = window.SG_CONFIG || {};
  const MCP_URL = typeof CFG.mcpUrl === "string" ? CFG.mcpUrl : "";
  const COMMUNITY = CFG.edition === "community";
  const PICK_KEY = "connect_ai";

  /* each step is a list of parts: a plain string is words, {m} is a menu or button name as the assistant shows it */
  const AIS = {
    claude: {
      label: "Claude",
      steps: [
        ["In Claude, open ", { m: "Customize" }, ", then ", { m: "Connectors" }, "."],
        ["Press ", { m: "+ Add" }, ", then ", { m: "Add custom connector" }, ". Name it StateGov, paste the address, and press ", { m: "Continue" }, "."],
        ["Choose ", { m: "Sign in now" }, ", sign in with your StateGov account, then press ", { m: "Add" }, ". In a chat, turn StateGov on under ", { m: "+" }, ", then ", { m: "Connectors" }, "."],
      ],
      note: ["On a Team or Enterprise plan, ask an owner to add the connector."],
    },
    chatgpt: {
      label: "ChatGPT",
      steps: [
        ["In ChatGPT, open ", { m: "Plugins" }, " at\u00a0chatgpt.com/plugins."],
        ["Press ", { m: "+" }, ", then ", { m: "Add custom MCP server" }, ". Name it StateGov, choose ", { m: "OAuth" }, " under ", { m: "Connection" }, ", and paste the address."],
        ["Sign in with your StateGov account, press ", { m: "I understand and want to continue" }, ", then ", { m: "Create as a plugin" }, ". In a chat, type @StateGov to use it."],
      ],
      note: ["Missing ", { m: "Add custom MCP server" }, "? Enable Developer mode or ask your admin."],
    },
    grok: {
      label: "Grok",
      steps: [
        ["Go to grok.com/connectors. In the Grok app, open ", { m: "Settings" }, ", then ", { m: "Connectors" }, "."],
        ["Press ", { m: "New Connector" }, ", then ", { m: "Custom" }, ", and paste the address."],
        ["Sign in with your StateGov account. In a chat, turn StateGov on under ", { m: "+" }, ", then ", { m: "Connectors" }, "."],
      ],
      note: ["On Grok Business, ask an admin to add the connector."],
    },
    cursor: {
      label: "Cursor",
      steps: [
        ["Open ", { m: "~/.cursor/mcp.json" }, " for all projects or ", { m: ".cursor/mcp.json" }, " inside one project."],
        ["Paste the configuration below. If the file already defines servers, add the ", { m: "stategov" }, " entry to ", { m: "mcpServers" }, "."],
        ["In ", { m: "Cursor Settings" }, ", open ", { m: "Tools & MCP" }, ". Under ", { m: "stategov" }, ", select ", { m: "Connect" }, " and sign in to StateGov. Use Agent to query the server."],
      ],
      snippet: { label: "mcp.json", text: () => JSON.stringify({ mcpServers: { stategov: { url: MCP_URL } } }, null, 2) },
    },
    copilot: {
      label: "M365 Copilot",
      steps: [
        ["In Copilot Studio, open your agent, then ", { m: "Tools" }, ". Press ", { m: "Add a tool" }, ", then ", { m: "New tool" }, ", then ", { m: "Model Context Protocol" }, "."],
        ["Name it StateGov and paste the address as the ", { m: "Server URL" }, " (Streamable HTTP). Under ", { m: "Authentication" }, ", choose ", { m: "OAuth 2.0" }, ", then ", { m: "Dynamic discovery" }, ", and press ", { m: "Create" }, "."],
        ["Press ", { m: "Add to agent" }, ", create a connection and sign in with your StateGov account. Publish the agent to Microsoft 365 Copilot."],
      ],
      note: ["IT admins approve custom connectors in the Power Platform admin center and agents in the Microsoft 365 admin center."],
    },
    /* W107B: the picker says "Claude Code" (the longer name ran into the control's edge on a phone); the accessible name
       keeps the whole of it */
    cli: {
      label: "Claude Code",
      aria: "Claude Code / CLI",
      steps: [
        ["Run the command below in your terminal to add StateGov to your user configuration."],
        ["Run ", { m: "claude" }, ". In the session, enter ", { m: "/mcp" }, ", select ", { m: "stategov" }, ", then select ", { m: "Authenticate" }, "."],
        ["Sign in with your StateGov account in the browser. Return to the session and ask about an Arkansas bill or hearing."],
      ],
      snippet: { label: "Terminal", text: () => `claude mcp add --transport http --scope user stategov '${MCP_URL.replace(/'/g, "'\\''")}'` },
    },
  };
  const ORDER = ["claude", "chatgpt", "copilot", "grok", "cursor", "cli"];
  const TOOLS = [
    ["read", "Live Bills & Full Text", "Bill status, sponsors and filed text by session.", ["search_bills", "get_bill"]],
    ["record", "Hearing Transcripts & Moments", "Transcript passages, verbatim quotes and video timestamps.", ["search_transcripts", "get_hearing_transcript", "suggest_clip_moments"]],
    ["person", "Roll Call Votes & Legislator Records", "Recorded votes, individual voting records and sponsored measures.", ["get_bill_votes", "get_legislator_votes", "get_legislator_sponsored_bills"]],
    ["calendar", "Committee Agendas & Schedule", "Posted meeting times, rooms, agenda items and revisions.", ["list_upcoming_hearings", "get_hearing_agenda", "get_committee_agenda_changes"]],
    ["list", "Personal Watch Lists & Alerts", "Read and update your lists. Check alerts on bills, committees and topics your workspace follows.", ["list_watch_lists", "create_watch_list", "get_recent_changes"]],
    ["amend", "Amendment Diffs", "Compare two filed bill versions and see what changed.", ["get_bill_version_diff"]],
  ];
  const ASKS = [
    ["Morning Committee Brief", "What Arkansas legislative committees meet today or on the next posted meeting day? Give me the start time in Central time, room, bills on the agenda and official agenda links. Flag any agenda revisions."],
    ["Bill Watch List Builder", "Find school funding bills from the latest Arkansas regular session. Propose a watch list with each bill's number, status and why it belongs. Show me the list and ask for confirmation before saving it.", "watch_lists"],
    ["Hearing Moment Finder", "Find the most recent recorded Arkansas Joint Budget Committee hearing. Pick three moments worth clipping, with exact quotes, start and end timestamps, and links to the recording.", "clips"],
    ["Sponsor & Vote History Check", "For the latest completed Arkansas regular session, find the lead sponsors of the Revenue Stabilization Act and show its House and Senate roll calls. Include vote totals, each lead sponsor's recorded vote where available, and official source links."],
  ];

  /* a menu or button name is a keycap (<kbd>): one box that never breaks across two lines (connect.css) */
  const parts = (xs) => xs.map((x) => (typeof x === "string" ? esc(x) : `<kbd class="cn-m">${esc(x.m)}</kbd>`)).join("");
  /* W107B: every copy on the page is the kit's morphing copy pill (SG.ui.copyBtn): it writes the clipboard and turns to
     "Copied" in place. data-cn-copy and data-cn-what stay on the button as the page's own hooks */
  const copyBtn = (text, what, o = {}) => ui.copyBtn({ text, label: o.label || "Copy", copiedLabel: "Copied", size: o.size == null ? "s" : o.size, kind: o.kind || "secondary",
    aria: o.aria || "", attrs: `data-cn-copy="${esc(text)}" data-cn-what="${esc(what)}"` });
  const pick = () => { const v = SG.store.get(PICK_KEY, "claude"); return ORDER.includes(v) ? v : "claude"; };
  const signedIn = () => !!SG.account;
  const canSign = () => !!(SG.auth && typeof SG.auth.available === "function" && SG.auth.available());
  const needsUpgrade = () => !COMMUNITY && signedIn() && !can("connect_ai");
  const showAddress = () => !!MCP_URL && !needsUpgrade() && (signedIn() || CFG.authMode === "local");
  /* either phone app: no price or plan link there (App Store and Google Play rules) */
  const onIOS = () => !!(SG.native && (typeof SG.native.storeApp === "function" ? SG.native.storeApp() : SG.native.isIOS && SG.native.isIOS()));

  const addressBar = () => {
    if (showAddress()) {
      return `<div class="cn-addr" aria-label="Your StateGov address"><code class="cn-url" data-cn-url data-ui>${esc(MCP_URL)}</code>` +
        copyBtn(MCP_URL, "Address", { label: "Copy address", size: "" }) +
        `</div>`;
    }
    if (!MCP_URL) return `<div class="cn-addr cn-addr--off"><span class="cn-url cn-url--off" data-ui>MCP server address unavailable</span></div>`;
    return `<div class="cn-addr cn-addr--off" aria-label="Your StateGov address"><span class="cn-url cn-url--off" data-ui>Server address requires sign-in</span>` +
      (canSign() ? ui.button("Sign in", { kind: "fill", icon: "person", act: "signin" }) : "") +
      `</div>`;
  };

  const stepList = (k) => {
    const a = AIS[k];
    const snippet = a.snippet && showAddress() ? a.snippet.text() : "";
    return `<ol class="cn-steps" data-cn-steps>` +
      a.steps.map((s, i) => `<li class="cn-step"><span class="cn-n" aria-hidden="true" data-ui>${i + 1}</span><span class="cn-t" data-ui>${parts(s)}</span></li>`).join("") +
      `</ol>` +
      (a.note ? `<p class="cn-note" data-cn-note data-ui>${parts(a.note)}</p>` : "") +
      (snippet ? `<div class="cn-config"><div class="cn-config-h"><strong data-ui>${esc(a.snippet.label)}</strong>` +
        copyBtn(snippet, "Configuration", { label: "Copy config" }) +
        `</div><pre><code data-ui>${esc(snippet)}</code></pre></div>` : "");
  };

  const upgradeCard = () => {
    const ios = onIOS();
    return `<section class="sg-panel cn-upgrade" data-cn-plan><div><h2 class="sg-panel-t" data-ui>${ios ? "StateGov Pro access required" : "Included in StateGov Pro · $297/mo"}</h2>` +
      (ios ? "" : `<p data-ui>MCP access and Clips</p>`) + `</div>` +
      (ios ? "" : ui.button("View Pro plan", { kind: "primary", attrs: "data-cn-upgrade" })) +
      `</section>`;
  };

  const catalog = () =>
    `<section class="pg-sec cn-sec" id="cn-tools" aria-labelledby="cn-tools-title"><div class="pg-sec-h"><h2 class="sg-sec" id="cn-tools-title" data-ui>What your AI can query</h2></div><div class="cn-tools">` +
    TOOLS.map(([icon, title, desc, names]) => `<details class="cn-tool"><summary>${ui.icon(icon)}<span class="cn-tool-t" data-ui>${esc(title)}</span>${ui.icon("chev")}</summary>` +
      `<p data-ui>${esc(desc)}</p><ul aria-label="MCP tools">${names.map((name) => `<li><code data-ui>${esc(name)}</code></li>`).join("")}</ul></details>`).join("") +
    `</div></section>`;

  /* Connected AI apps: each AI app the signed-in member connected by signing in at mcp.stategov.io (and any key made in an
     earlier app), from the platform API's /me/ai-connections, which relays the entitlements service. A connection keeps
     working until it is disconnected here. Drawn only when the list loaded; signed out, or when the call fails, the section
     is not there at all. Rows are the account's own records, never made up. */
  const fDay = (iso) => {
    const d = new Date(iso);
    if (isNaN(d)) return "";
    const same = d.getFullYear() === new Date().getFullYear();
    return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", ...(same ? {} : { year: "numeric" }) }).format(d);
  };
  /* the service labels a sign-in connection "<client name> (connected)"; the name is what the reader knows it by */
  const appName = (c) => String(c.label || "").replace(/\s*\(connected\)\s*$/i, "").trim().slice(0, 80) || "AI app";
  const connRow = (c) => {
    const on = fDay(c.created_at), used = c.last_used_at ? fDay(c.last_used_at) : "";
    const meta = [on ? `Connected ${on}` : "", used ? `last used ${used}` : "not used yet"].filter(Boolean).join(", ");
    return `<li class="cn-conn" data-cn-conn="${esc(c.id)}"><span class="cn-conn-t"><span class="cn-conn-n" data-ui>${esc(appName(c))}</span>` +
      `<span class="cn-conn-m" data-ui>${esc(meta.charAt(0).toUpperCase() + meta.slice(1))}<span class="cn-conn-k"> · ${esc(c.prefix)}</span></span></span>` +
      ui.button("Disconnect", { kind: "secondary", size: "s", attrs: `data-cn-off="${esc(c.id)}" aria-label="Disconnect ${esc(appName(c))}"` }) + `</li>`;
  };
  const connSection = (list) =>
    `<section class="sg-panel cn-panel" aria-label="Connected AI apps" data-cn-conns><header class="sg-panel-h"><h3 class="sg-panel-t" data-ui>Connected</h3></header>` +
    (list.length
      ? `<ul class="cn-conns">${list.map(connRow).join("")}</ul>`
      : `<p class="cn-none" data-ui>No AI apps are connected yet.</p>`) +
    `</section>`;
  const validConn = (c) => c && typeof c.id === "string" && c.id && typeof c.prefix === "string" && typeof c.created_at === "string";

  const prompts = () =>
    `<section class="pg-sec cn-sec" id="cn-asks" aria-label="What to ask"><div class="pg-sec-h"><h2 class="sg-sec" data-ui>What to ask</h2></div><ul class="cn-asks">` +
    ASKS.filter(([, , feature]) => !feature || can(feature)).map(([title, prompt]) => `<li class="cn-ask"><div><h3 data-ui>${esc(title)}</h3><p class="cn-q" data-ui>${esc(prompt)}</p></div>` +
      copyBtn(prompt, "Prompt", { aria: `Copy ${title}` }) +
      `</li>`).join("") +
    `</ul></section>`;

  const JUMPS = [["cn-add", "Setup"], ["cn-tools", "Tools"], ["cn-asks", "Prompts"]];
  const jump = (locked) => `<nav class="cn-jump" aria-label="On this page">` +
    JUMPS.slice(locked ? 1 : 0).map(([id, label]) => `<a href="#/connect" data-cn-jump="${id}" data-ui>${esc(label)}</a>`).join("") + `</nav>`;

  const page = (k, locked) => ui.page({
    cls: "cn",
    title: "Connect your AI",
    /* P2-9: the security page is a head action, not a rail card holding one button */
    actions: ui.button("Security and your data", { kind: "secondary", icon: "lock", href: "#/security", cls: "cn-sec-btn" }) +
      (SG.itHandoff ? ui.button("IT handoff sheet", { kind: "secondary", icon: "report", cls: "cn-sec-btn", attrs: "data-it-sheet" }) : ""),
    lead: (locked ? upgradeCard() : addressBar()) + jump(locked),
    body: (locked ? "" : `<section class="pg-sec cn-sec" id="cn-add" aria-label="Add StateGov"><div class="pg-sec-h"><h2 class="sg-sec" data-ui>Add StateGov</h2></div>` +
      `<div class="cn-pick" data-cn-pick>${ui.seg(ORDER.map((x) => ({ value: x, label: AIS[x].label, aria: AIS[x].aria })), k, { name: "connect-ai", aria: "Your assistant", wide: true })}</div>` +
      `<div class="cn-how" data-cn-how>${stepList(k)}</div></section>`) + catalog() + prompts() +
      /* the shell rail is hidden below 1024: the same panels sit here on a phone */
      `<div class="cn-rail-in" data-cn-rail-in></div>`,
  });

  /* the rail: what is connected and who it signs in as (signed in, once the list loads); empty, there is no rail */
  const who = () => { const a = SG.account || {}; return String(a.email || a.name || ""); };
  const rail = (list) => (list ? connSection(list) : "") +
    (signedIn() && who() ? `<section class="sg-panel cn-panel" aria-label="Account"><dl class="sg-prop-list cn-facts"><div class="sg-prop-row"><dt class="sg-prop-k" data-ui>Signs in as</dt><dd class="sg-prop-v" data-ui>${esc(who())}</dd></div></dl></section>` : "");


  SG.surface("connect", {
    routes: ["/connect"],
    render(route, root) {
      if (SG.shell && SG.shell.back) SG.shell.back("#/settings");
      let k = pick();
      root.innerHTML = page(k, needsUpgrade());
      ui.wire(root);
      /* W107B: on a phone the six assistants are one strip that scrolls sideways. The picked one is brought into view, and
         each end fades only while there is more of the strip past it */
      const strip = root.querySelector("[data-cn-pick]");
      const calm = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
      let fadeRaf = 0;
      const fade = () => {
        fadeRaf = 0;
        if (!strip || !strip.isConnected) return;
        const max = strip.scrollWidth - strip.clientWidth, x = strip.scrollLeft;
        const at = max <= 1 ? "none" : x <= 1 ? "end" : x >= max - 1 ? "start" : "both";
        if (strip.getAttribute("data-fade") !== at) strip.setAttribute("data-fade", at);
      };
      const onStrip = () => { if (!fadeRaf) fadeRaf = requestAnimationFrame(fade); };
      const reveal = (smooth) => {
        const b = strip && strip.querySelector('.sg-seg > button[aria-pressed="true"]');
        if (!b || strip.scrollWidth - strip.clientWidth <= 1) return;
        const sr = strip.getBoundingClientRect(), br = b.getBoundingClientRect(), pad = 24;
        const dx = br.left < sr.left + pad ? br.left - sr.left - pad : br.right > sr.right - pad ? br.right - sr.right + pad : 0;
        if (dx) strip.scrollBy({ left: dx, behavior: smooth && !calm() ? "smooth" : "auto" });
      };
      if (strip) {
        strip.addEventListener("scroll", onStrip, { passive: true });
        window.addEventListener("resize", onStrip, { passive: true });
        reveal(false);
        fade();
      }
      let live = true, list = [], loaded = false;
      const paintConns = () => {
        const html = rail(loaded ? list : null);
        const inl = root.querySelector("[data-cn-rail-in]");
        if (inl) inl.innerHTML = html;
        if (SG.shell && SG.shell.rail) SG.shell.rail(html || null);
      };
      /* Connected is drawn twice (rail and phone column); the toast sits by the one on screen */
      const connsShown = () => [...document.querySelectorAll("[data-cn-conns]")].find((x) => x.getClientRects().length) || null;
      paintConns();
      /* signed in on this site only; anything but a clean list leaves the section out */
      if (signedIn() && SG.platform && SG.platform.signedIn()) {
        SG.platform.get("/me/ai-connections").then((r) => {
          if (!live || !r.ok || !r.body || !Array.isArray(r.body.connections)) return;
          list = r.body.connections.filter(validConn);
          loaded = true;
          paintConns();
        });
      }
      /* Disconnect asks once in the row, then revokes; a connection already gone (404) leaves the list too */
      const disconnect = (id, btn) => {
        const row = btn.closest("[data-cn-conn]");
        if (!row) return;
        if (!row.hasAttribute("data-cn-asking")) {
          row.setAttribute("data-cn-asking", "");
          const c = list.find((x) => x.id === id);
          btn.outerHTML = `<span class="cn-conn-ask"><span class="cn-conn-q" data-ui>Revoke access now?</span>` +
            ui.button("Keep", { kind: "quiet", size: "s", attrs: `data-cn-keep="${esc(id)}"` }) +
            ui.button("Disconnect", { kind: "primary", size: "s", attrs: `data-cn-off="${esc(id)}" aria-label="Disconnect ${esc(c ? appName(c) : "this app")} now"` }) + `</span>`;
          const again = row.querySelector(`[data-cn-off]`);
          if (again) again.focus();
          return;
        }
        row.querySelectorAll("button").forEach((b) => { b.disabled = true; });
        SG.platform.del(`/me/ai-connections/${encodeURIComponent(id)}`).then((r) => {
          if (!live) return;
          /* only the relay's own not_found means it is already gone; a bare 404 (a missing route) is a failure */
          if (r.ok || (r.status === 404 && r.code === "not_found")) {
            const c = list.find((x) => x.id === id);
            list = list.filter((x) => x.id !== id);
            paintConns();
            ui.toast(`${c ? appName(c) : "AI app"} disconnected`, { icon: "check", near: connsShown() });
            return;
          }
          paintConns();
          ui.toast("Not disconnected. Try again when you are online.", { icon: "x", near: connsShown() });
        });
      };
      const onClick = (e) => {
        const upgrade = e.target.closest && e.target.closest("[data-cn-upgrade]");
        if (upgrade && root.contains(upgrade)) {
          if (SG.ui && SG.ui.openUpgradeModal) SG.ui.openUpgradeModal("connect_ai");
          else SG.go("#/upgrade?stream=pro&from=connect_ai");
          return;
        }
        const it = e.target.closest && e.target.closest("[data-it-sheet]");
        if (it && root.contains(it)) { e.preventDefault(); SG.itHandoff(it); return; }
        const off = e.target.closest && e.target.closest("[data-cn-off]");
        if (off) { e.preventDefault(); if (!off.disabled) disconnect(off.getAttribute("data-cn-off"), off); return; }
        const j = e.target.closest && e.target.closest("[data-cn-jump]");
        if (j) {
          e.preventDefault();
          const to = document.getElementById(j.getAttribute("data-cn-jump"));
          if (to) to.scrollIntoView({ behavior: "smooth", block: "start" });
          root.querySelectorAll("[data-cn-jump]").forEach((a) => {
            if (a === j) a.setAttribute("aria-current", "true");
            else a.removeAttribute("aria-current");
          });
          return;
        }
        const keep = e.target.closest && e.target.closest("[data-cn-keep]");
        if (keep) { e.preventDefault(); paintConns(); return; }
        const seg = e.target.closest && e.target.closest('[data-seg="connect-ai"] > button');
        if (seg) {
          const v = seg.getAttribute("data-val");
          if (!ORDER.includes(v) || v === k) return;
          k = v;
          SG.store.set(PICK_KEY, k);
          root.querySelectorAll('[data-seg="connect-ai"] > button').forEach((b) => { const on = String(b.getAttribute("data-val") === k); if (b.getAttribute("aria-pressed") !== on) b.setAttribute("aria-pressed", on); });
          const how = root.querySelector("[data-cn-how]");
          if (how) how.innerHTML = stepList(k);
          reveal(true);
        }
      };
      /* the connections sit in the shell rail, outside root, and in root on a phone */
      document.addEventListener("click", onClick);
      return { title: "Connect your AI", tab: "settings", cleanup: () => {
        live = false;
        document.removeEventListener("click", onClick);
        window.removeEventListener("resize", onStrip);
        cancelAnimationFrame(fadeRaf);
        if (SG.shell && SG.shell.rail) SG.shell.rail(null);
      } };
    },
  });
})();
