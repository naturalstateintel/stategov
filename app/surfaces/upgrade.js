/* #/upgrade and #/plans: the three StateGov plans side by side, opened from a locked place.

   ?stream=pro|enterprise names the plan the reader reached for and ?from= the feature that sent them (clips, connect_ai,
   watch_lists, alerts_email, alerts_sms, whip, team, reports, feedback); the hero speaks to that feature and its plan. The comparison grid marks the
   reader's current plan. Web checkout uses the signed-in account; the phone apps never link out to it (App Store and Google Play
   rules), so there the paid cards name where a subscription is managed instead.

     SG.ui.openUpgradeModal(featureKey, opts)   the same offer in a dialog (a sheet on the phone), for a limit hit in place:
                                               the third watch list on Free ("watch_lists_limit"). Returns the layer, or
                                               null when there is nothing to sell (community edition, an unlocked key) */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = SG.esc || ((s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])));
  const F = () => SG.features || {};
  const fn = (name, fallback) => { const f = F()[name]; return typeof f === "function" ? f : fallback; };

  const STREAMS = ["pro", "enterprise"];
  const FROMS = ["clips", "connect_ai", "watch_lists", "alerts_email", "alerts_sms", "whip", "team", "reports", "feedback"];
  const FROM_LABEL = { clips: "Clips", connect_ai: "Connect your AI", watch_lists: "Unlimited watch lists", alerts_email: "Email alerts", alerts_sms: "SMS alerts", whip: "Count", team: "Team", reports: "Reports", feedback: "Feedback" };
  const FROM_STREAM = { clips: "pro", connect_ai: "pro", watch_lists: "pro", alerts_email: "pro", alerts_sms: "pro", whip: "pro", team: "enterprise", reports: "enterprise", feedback: "enterprise" };

  const TIERS = [
    {
      id: "free", name: "Free", price: "$0", per: "",
      items: ["Watch every hearing live", "Follow every bill and amendment", "In-app alerts on the bills you follow", "2 watch lists"],
    },
    {
      id: "pro", name: "Pro", price: "$297", per: "/mo",
      items: ["Everything in Free", "Email and SMS alerts", "Personal whip counts", "Clips from any hearing", "Connect your AI over MCP", "Unlimited watch lists"],
    },
    {
      id: "enterprise", name: "Enterprise", price: "$5,000", per: "/session", alt: "or $7,500/year",
      items: ["Everything in Pro", "Shared team whip counts", "Team seats and shared lists", "Branded reports", "Feedback rounds"],
    },
  ];

  const HERO = {
    pro: { kicker: "Pro", title: "Pro Clip Studio", price: "$297/month", line: "Email and SMS alerts, personal whip counts, Clips, MCP AI and unlimited watch lists" },
    enterprise: { kicker: "Enterprise", title: "Enterprise Firm & Association Suite", price: "$5,000/session or $7,500/year", line: "Shared team whip counts, Team, Reports and Feedback for your whole shop" },
  };
  const HERO_TITLE = { connect_ai: "Connect your AI with Pro", watch_lists: "Unlimited watch lists with Pro", alerts_email: "Email alerts with Pro", alerts_sms: "SMS alerts with Pro", whip: "Whip counts with Pro" };

  /* either phone app (SG.native.storeApp). The store copy keeps its data-up-ios hook, which the funnel QA reads. */
  const ios = () => !!(SG.native && typeof SG.native.storeApp === "function" ? SG.native.storeApp() : window.SG_NATIVE && window.SG_NATIVE.platform === "ios");
  const community = () => !!(window.SG_CONFIG && String(window.SG_CONFIG.edition || "").toLowerCase() === "community");
  const fromOf = (raw) => { const k = String(raw || "").toLowerCase().replace(/[\s-]+/g, "_"); return FROMS.includes(k) ? k : k === "count" ? "whip" : k === "watch_lists_limit" ? "watch_lists" : ""; };
  const streamOf = (raw, from) => { const s = String(raw || "").toLowerCase(); return STREAMS.includes(s) ? s : FROM_STREAM[from] || ""; };
  /* the reader's plan as a grid column: All access sits with Enterprise; the sample and community have none */
  const currentTier = () => { const t = fn("tier", () => "sample")(); return t === "all_access" ? "enterprise" : t; };
  const signedIn = () => !!SG.account;

  const terms = [
    { value: "enterprise_session", label: "$5,000 / session" },
    { value: "enterprise_annual", label: "$7,500 / year" },
  ];
  const returnKey = () => "sg:checkout:" + SG.account.id;
  const unavailable = "Online checkout is temporarily unavailable. Email sales@stategov.io or try again shortly.";
  let requesting = false;

  // Checkout and the billing portal use the same organization-aware Clerk session.
  const openBilling = async (button, error, action, body) => {
    if (requesting || ios() || community() || !signedIn()) return;
    requesting = true;
    const portal = action === "portal";
    const caption = button.querySelector(portal ? ".st-r-l" : "span") || button;
    const label = caption.textContent;
    const fields = button.form?.querySelectorAll("input, [data-val]") || [];
    const route = location.href;
    fields.forEach(field => { field.disabled = true; });
    const fallback = portal ? "Billing is temporarily unavailable. Try again shortly." : unavailable;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    caption.textContent = portal ? "Opening billing..." : "Starting checkout...";
    error.textContent = "";
    try {
      const api = window.SG_CONFIG.entitlementsApi;
      if (!api) throw new Error();
      const token = await SG.auth.token();
      if (!token) {
        error.textContent = "Sign in again to continue.";
        return;
      }
      const response = await fetch(api.replace(/\/+$/, "") + "/v1/billing/" + action, {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        error.textContent = response.status === 403 ? (portal ? "Ask your organization admin to manage billing." : "Ask your organization admin to upgrade this workspace.")
          : portal && response.status === 404 ? "No billing account was found for this workspace." : fallback;
        return;
      }
      const url = new URL((await response.json()).url);
      if (url.origin !== (portal ? "https://billing.stripe.com" : "https://checkout.stripe.com")) throw new Error();
      if (location.href !== route || SG.auth.stale()) return;
      if (!portal && !button.isConnected) return;
      if (!portal) {
        try { sessionStorage.setItem(returnKey(), body.plan === "pro" ? "pro" : "enterprise"); } catch (_) { /* storage unavailable */ }
      }
      window.location.assign(url.href);
    } catch (_) {
      error.textContent = fallback;
    } finally {
      requesting = false;
      button.disabled = false;
      button.removeAttribute("aria-busy");
      caption.textContent = label;
      fields.forEach(field => { field.disabled = false; });
    }
  };
  SG.billing = { storeApp: ios, portal: (button, error) => openBilling(button, error, "portal", {}) };

  const ctaFor = (id, lead = false, src = "") => {
    const kind = lead ? "fill" : "secondary";
    const attrs = `data-up-cta="${id}"`;
    if (id !== "free" && ios()) return `<p class="up-ios" data-up-ios="${id}" data-ui>Manage your subscription at stategov.io</p>`;
    if (community()) return "";
    if (!signedIn()) {
      const label = { free: "Create free account", pro: "Upgrade to Pro", enterprise: "Get Enterprise" }[id];
      const back = id === "free" ? "" : "#/upgrade?stream=" + id + (src ? "&src=" + encodeURIComponent(src) : "");
      return ui.button(label, { kind, attrs, href: SG.auth.signUpHref({ back }) });
    }
    // A legacy organization can have Enterprise access before it has a billing plan.
    const tier = currentTier();
    const needsPlan = id === "enterprise" && tier === "enterprise" && !F().info().plan;
    if (id === "free" || (!needsPlan && (id === tier || tier === "enterprise"))) return "";
    const enterprise = id === "enterprise";
    const toggle = enterprise ? ui.seg(terms, terms[0].value, { name: "billing-term", aria: "Enterprise billing term", wide: true }) : "";
    const name = enterprise && !SG.account.org ? `<label class="up-workspace"><span class="sg-form-l" data-ui>Workspace name</span><input class="sg-input" name="org_name" maxlength="80" autocomplete="organization" placeholder="Your firm or organization" data-ui></label>` : "";
    return `<form class="up-checkout" data-up-checkout="${id}">${toggle}${name}` +
      ui.button(enterprise ? "Pay " + terms[0].label : "Upgrade to Pro", { kind, attrs, type: "submit" }) +
      `<p class="up-message" role="alert" data-ui></p></form>`;
  };

  function bindCheckout(container) {
    container.addEventListener("click", (e) => {
      const term = e.target.closest('[data-seg="billing-term"] button');
      if (term) term.form.querySelector("[data-up-cta] span").textContent = "Pay " + term.textContent;
    });
    container.addEventListener("submit", (e) => {
      const form = e.target.closest("[data-up-checkout]");
      if (!form) return;
      e.preventDefault();
      const term = form.querySelector('[aria-pressed="true"]');
      const body = { plan: term ? term.dataset.val : "pro" };
      const name = form.elements.org_name?.value.trim();
      if (name) body.org_name = name;
      openBilling(form.querySelector("[data-up-cta]"), form.querySelector('[role="alert"]'), "checkout", body);
    });
  }

  async function refreshPlan(banner, proWelcome = false) {
    if (!signedIn() || !banner) return;
    let expected;
    try { expected = sessionStorage.getItem(returnKey()); } catch (_) { /* storage unavailable */ }
    // Stripe can return before the webhook updates the workspace.
    let delay = 1000;
    while (banner.isConnected) {
      try {
        const clerk = await SG.auth.load();
        await clerk.user?.reload?.();
        await clerk.organization?.reload?.();
        await SG.auth.sync();
        if (!banner.isConnected || clerk.user?.id !== SG.account.id) return;
        const me = await SG.platform.get("/me", { timeout: 5000 });
        if (!banner.isConnected) return;
        const matched = me.ok && me.body?.user_id === SG.account.id && (me.body.org?.id || "") === (SG.account.org || "");
        if (matched) {
          SG.features.syncFromMe(me.body);
        }
        const tier = currentTier();
        const info = F().info();
        const fresh = matched || (info.source === "clerk-user" && clerk.user?.reload) || (info.source === "clerk-org" && clerk.organization?.reload);
        if (proWelcome && STREAMS.includes(tier)) {
          if (banner.isConnected) SG.render();
          return;
        }
        if (!proWelcome && fresh && info.plan && (expected ? tier === expected : STREAMS.includes(tier))) {
          banner.textContent = "Your plan is active.";
          return;
        }
      } catch (_) { /* keep the receipt while the services catch up */ }
      await new Promise(resolve => setTimeout(resolve, delay));
      delay = Math.min(30000, delay * 2);
    }
  }

  const heroHtml = (stream, from, src) => {
    const h = HERO[stream];
    if (!h) return "";
    const title = (stream === "pro" && HERO_TITLE[from]) || h.title;
    const chip = from ? `<span class="up-hero-from" data-up-from="${esc(from)}" data-ui>${ui.icon("lock")}<span>${esc(FROM_LABEL[from])}</span></span>` : "";
    return `<section class="up-hero up-hero--${esc(stream)}" data-up-hero="${esc(stream)}" aria-labelledby="up-hero-t">` +
      `<div class="up-hero-top"><p class="up-hero-k" data-ui>${esc(h.kicker)}</p>${chip}</div>` +
      `<h2 class="up-hero-t" id="up-hero-t" data-ui>${esc(title)}</h2>` +
      `<p class="up-hero-p" data-ui><strong>${esc(h.price)}</strong><span aria-hidden="true"> · </span><span>${esc(h.line)}</span></p>` +
      `<div class="up-hero-acts">${ctaFor(stream, true, src)}</div></section>`;
  };

  const cardHtml = (t, cur, stream, src) => {
    const on = t.id === cur;
    const pick = t.id === stream;
    const badge = on ? `<span class="up-badge" data-up-current data-ui>Current plan</span>` : "";
    const price = `<p class="up-price" data-ui><span class="up-price-n">${esc(t.price)}</span>${t.per ? `<span class="up-price-per">${esc(t.per)}</span>` : ""}` +
      (t.alt ? `<span class="up-price-alt">${esc(t.alt)}</span>` : "") + `</p>`;
    const items = `<ul class="up-list">${t.items.map((x) => `<li data-ui>${ui.icon("check")}<span>${esc(x)}</span></li>`).join("")}</ul>`;
    const cta = (on && !signedIn()) || (pick && signedIn() && t.id === "enterprise") ? "" : ctaFor(t.id, pick, src);
    return `<article class="up-card${pick ? " up-card--pick" : ""}${on ? " up-card--on" : ""}" data-up-tier="${esc(t.id)}" aria-labelledby="up-t-${esc(t.id)}">` +
      `<header class="up-card-h"><h3 class="up-card-t" id="up-t-${esc(t.id)}" data-ui>${esc(t.name)}</h3>${badge}</header>` +
      price + items + (cta ? `<div class="up-card-acts">${cta}</div>` : "") + `</article>`;
  };

  const gridHtml = (stream, src) => {
    const cur = currentTier();
    return `<section class="up-grid-wrap" aria-labelledby="up-grid-h"><h2 class="up-grid-h vh" id="up-grid-h" data-ui>Compare plans</h2>` +
      `<div class="up-grid" data-up-grid>${TIERS.map((t) => cardHtml(t, cur, stream, src)).join("")}</div></section>`;
  };

  const welcomeBack = "#/upgrade?welcome=pro";
  const steps = [
    ["alerts", "Set your alerts", [["Alert settings", "#/settings?section=alerts"]]],
    ["count", "Start a whip count", [["Open Count", "#/count"]]],
    ["studio", "Try Clip Studio and Connect your AI", [["Clip Studio", "#/clips"], ["Connect your AI", "#/connect"]]],
  ];
  const progress = () => SG.store.get("pro_welcome_done", {});
  function markDone(step) {
    if (!progress()[step]) SG.store.set("pro_welcome_done", { ...progress(), [step]: true });
  }
  SG.on("route", route => {
    if (signedIn() && STREAMS.includes(currentTier()) && ["/clips", "/connect"].includes(route.path)) markDone("studio");
  });
  function welcome(root, q) {
    const active = STREAMS.includes(currentTier());
    const state = !signedIn() ? "signed-out" : active ? "active" : q.checkout === "success" ? "confirming" : "wrong-account";
    const title = { active: "Pro is active", confirming: "Confirming payment", "signed-out": "Sign in to open Pro", "wrong-account": "This account is on Free" }[state];
    const btn = (label, opts) => ui.button(label, { kind: "secondary", ...opts });
    let body = "";
    if (state === "active") {
      const personalTracker = SG.whip?.active() && SG.whip.scope() === "user" && SG.whip.list().length;
      if (personalTracker || SG.lane.count?.ownCounts().length) markDone("count");
      body = '<ol class="up-steps">' + steps.map(([key, label, links]) =>
        `<li class="up-card"><label class="up-step" data-ui><input type="checkbox" data-step-key="${key}" ${progress()[key] ? "checked" : ""}>${label}</label><div class="up-hero-acts">` +
        links.map(([name, href]) => btn(name, { href })).join("") + "</div></li>").join("") + "</ol>" +
        btn("Open StateGov", { href: "#/today" });
    } else if (state === "signed-out") {
      body = btn("Sign in", { href: "signin.html?back=" + encodeURIComponent(welcomeBack), kind: "fill" }) +
        btn("Create account", { href: SG.auth.signUpHref({ back: welcomeBack }) });
    } else {
      body = (state === "confirming" ? btn("Check again", { attrs: "data-welcome-refresh" }) : "") +
        btn("Switch account", { attrs: "data-welcome-switch" });
    }
    root.innerHTML = ui.page({ title, cls: "up", attrs: `data-up-page data-pro-welcome="${state}"`,
      body: `<div class="up-welcome${state === "active" ? " up-welcome--active" : ""}">${body}</div>` +
        (state === "wrong-account" ? cardHtml(TIERS[1], currentTier(), "pro") : "") });
    const page = root.querySelector("[data-up-page]");
    if (state === "confirming") {
      page.querySelector(".pg-title-row").setAttribute("role", "status");
      refreshPlan(page, true);
      page.querySelector("[data-welcome-refresh]").onclick = () => SG.render();
    }
    if (state === "wrong-account") bindCheckout(page);
    const swap = page.querySelector("[data-welcome-switch]");
    if (swap) swap.onclick = () => SG.auth.signOut({ back: welcomeBack });
    if (state === "active") {
      page.onchange = e => {
        const key = e.target.dataset.stepKey;
        if (key) SG.store.set("pro_welcome_done", { ...progress(), [key]: e.target.checked });
      };
      SG.alertPolicy.client("me").load().then(client => {
        if (!page.isConnected) return;
        const policy = client.model;
        const enabled = client.prefs?.email_enabled || (policy && Object.values(policy.cells).some(({ email, sms }) =>
          (client.mode === "live" && email.deliverable && email.cadence !== "off") ||
          (policy.readiness.sms.state === "ok" && sms.deliverable && sms.cadence !== "off")));
        if (enabled) {
          markDone("alerts");
          page.querySelector('[data-step-key="alerts"]').checked = true;
        }
      }).catch(() => {});
    }
    SG.shell.back("#/today");
    return { title, tab: "settings" };
  }

  SG.surface("upgrade", {
    routes: ["/upgrade", "/plans"],
    render(route, root) {
      const q = route.query || {};
      if (q.welcome === "pro" || (q.checkout === "success" && q.plan === "pro")) return welcome(root, q);
      const src = /^[a-z0-9_-]{1,40}$/i.test(q.src || "") ? q.src : "";
      const from = fromOf(q.from);
      const stream = streamOf(q.stream, from);
      const notice = q.checkout === "success" ? "Payment received. Updating your workspace..."
        : q.checkout === "cancel" ? "Checkout canceled. No charge was made." : "";
      root.innerHTML = ui.page({
        title: "Plans",
        cls: "up",
        attrs: `data-up-page data-up-stream="${esc(stream)}"`,
        body: (notice ? `<p class="up-receipt" role="status" data-up-return data-ui>${notice}</p>` : "") + heroHtml(stream, from, src) + gridHtml(stream, src),
      });
      bindCheckout(root.querySelector("[data-up-page]"));
      if (q.checkout === "success") refreshPlan(root.querySelector("[data-up-return]"));
      if (SG.shell && typeof SG.shell.back === "function") SG.shell.back("#/today");
      return { title: "Plans", tab: "settings" };
    },
  });

  /* the offer in place: a dialog on the desk, a sheet on the phone */
  const MODAL = {
    watch_lists_limit: { title: "Unlimited watch lists", from: "watch_lists" },
    watch_lists: { title: "Unlimited watch lists", from: "watch_lists" },
    clips: { title: "Clips are in Pro", from: "clips" },
    connect_ai: { title: "Connect your AI with Pro", from: "connect_ai" },
    alerts_email: { title: "Email alerts are in Pro", from: "alerts_email" },
    alerts_sms: { title: "SMS alerts are in Pro", from: "alerts_sms" },
    whip: { title: "Whip counts are in Pro", from: "whip" },
  };
  ui.openUpgradeModal = (featureKey, opts = {}) => {
    if (community() || typeof ui.sheet !== "function") return null;
    const key = String(featureKey || "").toLowerCase();
    const stream = opts.stream || fn("upgradeStream", () => null)(key) || fn("streamOf", () => null)(key);
    if (!STREAMS.includes(stream)) return null;
    const m = MODAL[key] || {};
    const from = fromOf(m.from || key) || "plans";
    const h = HERO[stream];
    const compare = ui.button("Compare plans", { kind: "secondary", href: `#/upgrade?stream=${stream}&from=${encodeURIComponent(from)}`, attrs: 'data-up-compare' });
    const lead = key === "watch_lists_limit" ? `<p class="up-m-k" data-ui>${esc(opts.note || "2 of 2 free watch lists")}</p>` : "";
    const html = `<div class="up-m" data-up-modal="${esc(key)}">${lead}` +
      `<p class="up-m-p" data-ui><strong>${esc(h.price)}</strong><span aria-hidden="true"> · </span><span>${esc(h.line)}</span></p>` +
      `<div class="up-m-acts">${ctaFor(stream, true)}${compare}</div></div>`;
    const rec = ui.sheet(html, { title: opts.title || m.title || h.title, label: "Upgrade", from: opts.from, dialog: true });
    const layer = rec && rec.layer;
    if (layer) bindCheckout(layer);
    if (layer) layer.addEventListener("click", (e) => { const a = e.target.closest && e.target.closest("a[href]"); if (a && typeof ui.closeLayer === "function") ui.closeLayer(rec); });
    return rec || null;
  };
})();
