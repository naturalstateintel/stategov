/* #/upgrade and #/plans: the three StateGov plans side by side, opened from a locked place.

   ?stream=pro|enterprise names the plan the reader reached for and ?from= the feature that sent them (clips, connect_ai,
   watch_lists, alerts_email, alerts_sms, whip, team, reports, feedback); the hero speaks to that feature and its plan. The comparison grid marks the
   reader's current plan. Web checkout uses the signed-in account; the phone apps never link out to it (App Store and Google Play
   rules), so there the paid cards name where a subscription is managed instead.
   A partner code (SG.referral, core/auth.js) rides along with web checkout as referral_code; #/upgrade shows the one
   in use, or a field to type one, above the plans.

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

  /* the list prices, and what a partner code takes off them (the service applies the same amounts at checkout) */
  const LIST = { pro: 297, enterprise_session: 5000, enterprise_annual: 7500 };
  const OFF = { pro: 50, enterprise: 250 };
  const PER = { enterprise_session: "session", enterprise_annual: "year" };
  const usd = (n) => "$" + n.toLocaleString("en-US");

  const TIERS = [
    {
      id: "free", name: "Free", note: "No card needed",
      items: ["Watch every hearing live", "Follow every bill and amendment", "In-app alerts on bills you follow", "2 watch lists"],
    },
    {
      id: "pro", name: "Pro", note: "Billed monthly",
      items: ["Everything in Free", "Email and SMS alerts", "Personal whip counts", "Clips from any hearing", "Connect your AI over MCP", "Unlimited watch lists"],
    },
    {
      id: "enterprise", name: "Enterprise", note: "Unlimited seats on your domain",
      items: ["Everything in Pro", "Shared team whip counts", "Team seats and shared lists", "Branded reports", "Feedback rounds"],
    },
  ];

  const HERO = {
    pro: { kicker: "Pro", title: "StateGov Pro", price: "$297/month", line: "Email and SMS alerts, personal whip counts, Clips, MCP AI and unlimited watch lists" },
    enterprise: { kicker: "Enterprise", title: "Enterprise Firm & Association Suite", price: "$5,000/session or $7,500/year", line: "Shared team whip counts, Team, Reports and Feedback for your whole shop" },
  };
  /* a hero title per feature; Clip Studio is Pro's name only where Clips sent the reader (W101A: #/plans and the plan
     line read "StateGov Pro") */
  const HERO_TITLE = { clips: "Pro Clip Studio", connect_ai: "Connect your AI with Pro", watch_lists: "Unlimited watch lists with Pro", alerts_email: "Email alerts with Pro", alerts_sms: "SMS alerts with Pro", whip: "Whip counts with Pro" };

  /* either phone app (SG.native.storeApp). The store copy keeps its data-up-ios hook, which the funnel QA reads. */
  const ios = () => !!(SG.native && typeof SG.native.storeApp === "function" ? SG.native.storeApp() : window.SG_NATIVE && window.SG_NATIVE.platform === "ios");
  const community = () => !!(window.SG_CONFIG && String(window.SG_CONFIG.edition || "").toLowerCase() === "community");
  const fromOf = (raw) => { const k = String(raw || "").toLowerCase().replace(/[\s-]+/g, "_"); return FROMS.includes(k) ? k : k === "count" ? "whip" : k === "watch_lists_limit" ? "watch_lists" : ""; };
  const streamOf = (raw, from) => { const s = String(raw || "").toLowerCase(); return STREAMS.includes(s) ? s : FROM_STREAM[from] || ""; };
  /* the reader's plan as a grid column: All access sits with Enterprise; the sample and community have none */
  const currentTier = () => { const t = fn("tier", () => "sample")(); return t === "all_access" ? "enterprise" : t; };
  const signedIn = () => !!SG.account;

  /* the way back (W101A): the screen the reader left for the plans is kept for this tab (SG.features.rememberReturn,
     sessionStorage sg:upgrade_return), so Stripe checkout's round trip, a cancel or the welcome can bring them back to it */
  const PLACE = { today: "Today", alerts: "Alerts", watch: "Watch", calendar: "Calendar", hearings: "Hearings", hearing: "the hearing",
    bills: "Bills", bill: "the bill", amendments: "Amendments", drafts: "Draft room", draft: "the draft", people: "People",
    legislator: "the legislator", committees: "Committees", committee: "the committee", lists: "Watch lists", list: "the watch list",
    feedback: "Reviews", reviews: "Reviews", team: "Team", count: "Count", reports: "Reports", clips: "Clips", clip: "the clip",
    connect: "Connect your AI", settings: "Settings", following: "Following", search: "Search", local: "Local", changelog: "What's new" };
  const keptReturn = () => fn("upgradeReturn", () => "")() || "";
  const remember = (hash) => fn("rememberReturn", () => false)(hash);
  const backLabel = (hash) => {
    const place = PLACE[String(hash || "").replace(/^#\//, "").split(/[/?]/)[0].toLowerCase()];
    return place ? "Back to " + place : "Back to where you were";
  };
  const backCta = (kind) => {
    const h = keptReturn();
    return h ? ui.button(backLabel(h), { kind, href: h, attrs: "data-up-return-cta" }) : "";
  };
  /* following the way back spends it */
  const bindReturn = (scope) => scope.addEventListener("click", (e) => {
    if (e.target.closest && e.target.closest("[data-up-return-cta]")) fn("clearReturn", () => {})();
  });

  const terms = [
    { value: "enterprise_session", label: "Per session" },
    { value: "enterprise_annual", label: "Per year" },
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

  /* off: what a partner code the service knows takes off each paid plan ({ pro, enterprise } in dollars), or null.
     A paid plan's button says the price it will charge, less that amount */
  const cut = (off, id) => (off && off[id] > 0 ? off[id] : 0);
  const ctaLabel = (id, term, off) => id === "enterprise"
    ? "Pay " + usd(LIST[term] - cut(off, "enterprise")) + " / " + PER[term]
    : cut(off, "pro") ? "Upgrade to Pro · " + usd(LIST.pro - cut(off, "pro")) : "Upgrade to Pro";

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
    const toggle = enterprise ? ui.seg(terms, terms[0].value, { name: "billing-term", aria: "Enterprise billing term", wide: true, cls: "sg-seg--contrast" }) : "";
    const name = enterprise && !SG.account.org ? `<label class="up-workspace"><span class="sg-form-l" data-ui>Workspace name</span><input class="sg-input" name="org_name" maxlength="80" autocomplete="organization" placeholder="Your firm or organization" data-ui></label>` : "";
    return `<form class="up-checkout" data-up-checkout="${id}">${toggle}${name}` +
      ui.button(ctaLabel(id, terms[0].value, false), { kind, attrs, type: "submit" }) +
      `<p class="up-message" role="alert" data-ui></p></form>`;
  };

  /* a plan's price block. A partner code the service knows shows its amount on the price itself: the list price struck
     through, what the reader pays, and where the saving lands. Enterprise follows the term picked in its checkout */
  const was = (n) => `<s class="up-price-was" data-ui><span class="vh">Regular price </span>${usd(n)}</s>`;
  const priceInner = (id, term, off) => {
    const row = (n, per, old) => `<p class="up-price-row" data-ui>${old ? was(old) : ""}<span class="up-price-n">${usd(n)}</span>${per ? `<span class="up-price-per">${per}</span>` : ""}</p>`;
    const note = (text, save) => `<p class="up-price-note${save ? " up-price-note--save" : ""}" data-ui>${save ? ui.icon("check") : ""}<span>${esc(text)}</span></p>`;
    if (id === "free") return row(0, "");
    if (id === "pro") {
      const c = cut(off, "pro");
      return c ? row(LIST.pro - c, "/first mo", LIST.pro) + note(`Then ${usd(LIST.pro)}/mo`) + note(`${usd(c)} partner savings applied`, true) : row(LIST.pro, "/mo");
    }
    const other = term === "enterprise_annual" ? "enterprise_session" : "enterprise_annual";
    const c = cut(off, "enterprise");
    return row(LIST[term] - c, "/" + PER[term], c && LIST[term]) +
      note(`or ${usd(LIST[other] - c)}/${PER[other]}`) +
      (c ? note(`${usd(c)} partner savings applied`, true) : "");
  };
  const heroPrice = (stream, off) => {
    const c = cut(off, stream);
    return stream === "pro"
      ? (c ? `${usd(LIST.pro - c)} first month, then ${usd(LIST.pro)}/month` : `${usd(LIST.pro)}/month`)
      : `${usd(LIST.enterprise_session - c)}/session or ${usd(LIST.enterprise_annual - c)}/year`;
  };

  /* the term an Enterprise checkout has picked: the button just pressed (the shell flips aria-pressed after this
     listener runs), else the pressed one */
  const termOf = (scope) => {
    const form = scope.querySelector('[data-up-checkout="enterprise"]');
    if (!form) return terms[0].value;
    return form.dataset.upTerm || form.querySelector('[data-seg="billing-term"] [aria-pressed="true"]')?.dataset.val || terms[0].value;
  };
  /* every price and paid button in a scope, with or without a partner code (the page's data-up-off, set from perk) */
  let perk = null;
  const paint = (scope, given) => {
    const off = given !== undefined ? given : scope.closest("[data-up-off]") ? perk : null;
    const term = termOf(scope);
    scope.querySelectorAll("[data-up-checkout]").forEach((form) => {
      const button = form.querySelector("[data-up-cta]");
      if (!button || button.getAttribute("aria-busy") === "true") return;
      const id = form.dataset.upCheckout;
      button.querySelector("span").textContent = ctaLabel(id, id === "enterprise" ? (form.dataset.upTerm || term) : "", off);
    });
    scope.querySelectorAll("[data-up-price]").forEach((el) => { el.innerHTML = priceInner(el.dataset.upPrice, term, off); });
    scope.querySelectorAll("[data-up-hero-price]").forEach((el) => { el.textContent = heroPrice(el.dataset.upHeroPrice, off); });
  };

  function bindCheckout(container) {
    container.addEventListener("click", (e) => {
      const term = e.target.closest('[data-seg="billing-term"] button');
      if (!term || !term.form) return;
      term.form.dataset.upTerm = term.dataset.val;
      paint(container);
    });
    container.addEventListener("submit", (e) => {
      const form = e.target.closest("[data-up-checkout]");
      if (!form) return;
      e.preventDefault();
      const term = form.querySelector('[aria-pressed="true"]');
      const body = { plan: term ? term.dataset.val : "pro" };
      const code = SG.referral.get();
      if (code) body.referral_code = code;
      const name = form.elements.org_name?.value.trim();
      if (name) body.org_name = name;
      openBilling(form.querySelector("[data-up-cta]"), form.querySelector('[role="alert"]'), "checkout", body);
    });
  }

  /* the partner code service's word on a code: what it takes off ({ pro, enterprise } in dollars, the standard amounts
     when the answer does not say), false for a code it does not know, or null when it cannot say (down, slow) */
  const amounts = (p) => {
    const d = (v, n) => (typeof v === "number" && v >= 0 ? Math.round(v / 100) : n);
    return { pro: d(p?.pro_off_cents, OFF.pro), enterprise: d(p?.enterprise_off_cents, OFF.enterprise) };
  };
  const checkCode = async (code) => {
    try {
      const api = window.SG_CONFIG.entitlementsApi;
      if (!api) return null;
      const token = await SG.auth.token().catch(() => null);
      const response = await fetch(api.replace(/\/+$/, "") + "/v1/billing/partner-code/" + encodeURIComponent(code), {
        headers: token ? { Authorization: "Bearer " + token } : {}, signal: AbortSignal.timeout(8000),
      });
      const answer = await response.json();
      return answer.valid === false ? false : response.ok && answer.valid === true ? amounts(answer.perks) : null;
    } catch (_) { return null; }
  };

  /* the partner code bar on #/upgrade, across the top of the plans. A kept code is a bar with Remove, and says what it
     is worth once the service knows it (the plans then show their partner prices, onChange); no code is a quiet
     toggle at the right that opens a field in line. A code the service does not know leaves the device, so checkout
     never sends it. A code the service could not check stays: checkout sends it and the service decides there */
  const perkLine = (off) => [cut(off, "pro") && `${usd(off.pro)} off Pro month 1`, cut(off, "enterprise") && `${usd(off.enterprise)} off Enterprise`].filter(Boolean).join(" · ");
  const TAG = '<svg class="sg-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3.5 12.2V4.5a1 1 0 011-1h7.7l8.3 8.3a1 1 0 010 1.4l-7.3 7.3a1 1 0 01-1.4 0z"/><circle cx="8" cy="8" r="1.4"/></svg>';
  function partner(slot, onChange = () => {}) {
    let turn = 0;
    /* applied: the amounts the service gave, or false for a kept code it has not confirmed */
    const strip = (code, applied) => {
      const line = applied ? perkLine(applied) : "";
      slot.setAttribute("data-up-partner-state", applied ? "applied" : "kept");
      slot.innerHTML = `<div class="up-partner-on" data-up-partner="${applied ? "applied" : "kept"}">` +
        `<span class="up-partner-i" aria-hidden="true">${applied ? ui.icon("check") : TAG}</span>` +
        `<p class="up-partner-t" id="up-partner-t" data-ui><span class="up-partner-h">Partner code <strong>${esc(code)}</strong>${applied ? " applied" : ""}</span>` +
        (line ? `<span class="up-partner-v">${esc(line)}</span>` : "") + `</p>` +
        ui.button("Remove", { kind: "quiet", size: "s", attrs: 'data-up-partner-remove aria-describedby="up-partner-t"' }) + `</div>`;
      onChange(applied || null);
    };
    const entry = (open, value = "", message = "") => {
      slot.setAttribute("data-up-partner-state", "input");
      slot.innerHTML = `<div class="up-partner-entry" data-up-partner="input">` +
        `<button class="up-partner-toggle" type="button" data-up-partner-toggle aria-expanded="${open}" aria-controls="up-partner-f" data-ui>${TAG}<span>Have a partner code?</span></button>` +
        `<form class="up-partner-f" id="up-partner-f" novalidate${open ? "" : " hidden"}>` +
        `<label class="vh" for="up-partner-code" data-ui>Partner code</label>` +
        `<div class="up-partner-row"><input class="sg-input" id="up-partner-code" name="partner_code" maxlength="32" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Partner code" aria-describedby="up-partner-m" value="${esc(value)}" data-ui>` +
        ui.button("Apply", { type: "submit", attrs: "data-up-partner-apply" }) + `</div>` +
        `<p class="up-message" id="up-partner-m" role="alert" data-ui></p></form></div>`;
      if (message) refuse(message);
      onChange(null);
    };
    const refuse = (message) => {
      const input = slot.querySelector("input");
      input.setAttribute("aria-invalid", "true");
      slot.querySelector('[role="alert"]').textContent = message;
    };
    const unknown = "Code not recognized";
    const check = async (code) => {
      const mine = ++turn;
      const valid = await checkCode(code);
      if (mine !== turn || !slot.isConnected) return;
      if (valid) strip(code, valid);
      else if (valid === false) { SG.referral.clear(); entry(true, code, unknown); }
    };
    slot.addEventListener("click", (e) => {
      if (e.target.closest("[data-up-partner-remove]")) {
        turn++;
        SG.referral.clear();
        entry(false);
        slot.querySelector("[data-up-partner-toggle]").focus();
        return;
      }
      const toggle = e.target.closest("[data-up-partner-toggle]");
      if (!toggle) return;
      const form = slot.querySelector("form");
      form.hidden = !form.hidden;
      toggle.setAttribute("aria-expanded", String(!form.hidden));
      if (!form.hidden) form.elements.partner_code.focus();
    });
    slot.addEventListener("input", (e) => {
      e.target.removeAttribute("aria-invalid");
      slot.querySelector('[role="alert"]').textContent = "";
    });
    slot.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = e.target.elements.partner_code, apply = slot.querySelector("[data-up-partner-apply]");
      if (!input.value.trim()) return input.focus();
      const code = SG.referral.clean(input.value);
      if (!code) return refuse(unknown);
      const mine = ++turn;
      apply.disabled = input.disabled = true;
      apply.setAttribute("aria-busy", "true");
      const valid = await checkCode(code);
      if (mine !== turn || !slot.isConnected) return;
      if (valid && SG.referral.set(code)) {
        strip(code, valid);
        slot.querySelector("[data-up-partner-remove]").focus();
        return;
      }
      apply.disabled = input.disabled = false;
      apply.removeAttribute("aria-busy");
      refuse(valid === false ? unknown : "The code could not be checked. Try again shortly.");
      input.focus();
    });
    const kept = SG.referral.get();
    if (!kept) return entry(false);
    strip(kept, false);
    check(kept);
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
      `<p class="up-hero-p" data-ui><strong data-up-hero-price="${esc(stream)}">${esc(heroPrice(stream, false))}</strong><span aria-hidden="true"> · </span><span>${esc(h.line)}</span></p>` +
      `<div class="up-hero-acts">${ctaFor(stream, true, src)}</div></section>`;
  };

  const cardHtml = (t, cur, stream, src) => {
    const on = t.id === cur;
    const pick = t.id === stream;
    const badge = on ? `<span class="up-badge" data-up-current data-ui>Current plan</span>` : "";
    const items = `<ul class="up-list">${t.items.map((x) => `<li data-ui>${ui.icon("check")}<span>${esc(x)}</span></li>`).join("")}</ul>`;
    const cta = (on && !signedIn()) || (pick && signedIn() && t.id === "enterprise") ? "" : ctaFor(t.id, t.id !== "free", src);
    return `<article class="up-card up-card--${esc(t.id)}${pick ? " up-card--pick" : ""}${on ? " up-card--on" : ""}" data-up-tier="${esc(t.id)}" aria-labelledby="up-t-${esc(t.id)}">` +
      `<header class="up-card-h"><div class="up-card-ht"><h3 class="up-card-t" id="up-t-${esc(t.id)}" data-ui>${esc(t.name)}</h3>${badge}</div>` +
      `<p class="up-card-d" data-ui>${esc(t.note)}</p></header>` +
      `<div class="up-price" data-up-price="${esc(t.id)}">${priceInner(t.id, terms[0].value, false)}</div>` +
      items + `<div class="up-card-acts">${cta}</div></article>`;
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
      const start = !keptReturn() && SG.can("watch_lists") && !SG.lane.college.mineCount()
        ? btn("Build a watch list", { href: "#/onboarding?guided=1", kind: "primary" }) : "";
      body = start + '<ol class="up-steps">' + steps.map(([key, label, links]) =>
        `<li class="up-card"><label class="up-step" data-ui><input type="checkbox" data-step-key="${key}" ${progress()[key] ? "checked" : ""}>${label}</label><div class="up-hero-acts">` +
        links.map(([name, href]) => btn(name, { href })).join("") + "</div></li>").join("") + "</ol>" +
        (backCta("fill") || btn("Open StateGov", { href: "#/today" }));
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
    bindReturn(page);
    if (state === "confirming") {
      page.querySelector(".pg-title-row").setAttribute("role", "status");
      refreshPlan(page, true);
      page.querySelector("[data-welcome-refresh]").onclick = () => SG.render();
    }
    if (state === "wrong-account") bindCheckout(page);
    const swap = page.querySelector("[data-welcome-switch]");
    if (swap) swap.onclick = () => SG.auth.signOut({ back: welcomeBack, button: swap });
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
    SG.shell.back(keptReturn() || "#/today");
    return { title, tab: "settings" };
  }

  SG.surface("upgrade", {
    routes: ["/upgrade", "/plans"],
    render(route, root) {
      const q = route.query || {};
      /* the screen this one was opened from (the router's last hash, before it moves on); a reload or a return from
         checkout has none and keeps what was kept */
      const fromStart = q.src === "watch_start" && /^#\/onboarding\?/.test(SG._current || "") && keptReturn();
      if (!q.checkout && !q.welcome && !fromStart) remember(SG._current);
      if (q.welcome === "pro" || (q.checkout === "success" && q.plan === "pro")) return welcome(root, q);
      const src = /^[a-z0-9_-]{1,40}$/i.test(q.src || "") ? q.src : "";
      const from = fromOf(q.from);
      const stream = streamOf(q.stream, from);
      const notice = q.checkout === "success" ? "Payment received. Updating your workspace..."
        : q.checkout === "cancel" ? "Checkout canceled. No charge was made." : "";
      /* a partner link opened inside the app: the code is kept and leaves the address, as index.html does on load */
      if (SG.referral.set(q.ref || q.code)) {
        const [path, qs] = location.hash.split("?");
        const rest = new URLSearchParams(qs || "");
        rest.delete("ref"); rest.delete("code");
        try { history.replaceState(history.state, "", location.pathname + location.search + path + (rest.toString() ? `?${rest}` : "")); } catch (_) { /* the address stays as typed */ }
      }
      const hero = heroHtml(stream, from, src), grid = gridHtml(stream, src);
      /* the code slot shows only where this page can start a web checkout: signed in, not a store app, a plan to buy */
      const slot = (hero + grid).includes("data-up-checkout") ? `<div class="up-partner" data-up-partner-slot></div>` : "";
      /* back from checkout: the way back to the screen that sent the reader leads the page */
      const back = q.checkout === "success" || q.checkout === "cancel" ? backCta(q.checkout === "success" ? "fill" : "secondary") : "";
      root.innerHTML = ui.page({
        title: "Plans",
        cls: "up",
        facts: ['<span class="up-facts" data-ui>Arkansas General Assembly<span aria-hidden="true"> · </span>Free, Pro and Enterprise</span>'],
        actions: back || undefined,
        attrs: `data-up-page data-up-stream="${esc(stream)}"`,
        body: (notice ? `<p class="up-receipt" role="status" data-up-return data-ui>${notice}</p>` : "") + hero + slot + grid,
      });
      const page = root.querySelector("[data-up-page]");
      bindCheckout(page);
      bindReturn(page);
      if (slot) partner(root.querySelector("[data-up-partner-slot]"), (off) => { perk = off; page.toggleAttribute("data-up-off", !!off); paint(page); });
      if (q.checkout === "success") refreshPlan(root.querySelector("[data-up-return]"));
      if (SG.shell && typeof SG.shell.back === "function") SG.shell.back(keptReturn() || "#/today");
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
  /* the partner line in the dialog: the code, and what it takes off once the service has said */
  const modalPerk = (code, off) => {
    const line = off ? perkLine(off) : "";
    return `<span class="up-partner-i" aria-hidden="true">${off ? ui.icon("check") : TAG}</span>` +
      `<p class="up-partner-t" data-ui><span class="up-partner-h">Partner code <strong>${esc(code)}</strong>${off ? " applied" : ""}</span>` +
      (line ? `<span class="up-partner-v">${esc(line)}</span>` : "") + `</p>`;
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
    const cta = ctaFor(stream, true);
    /* W101A: a partner code this reader keeps rides into the dialog too: its line over the price, then the partner price
       on the price and the button once the service confirms it. Read only: the code is managed on #/upgrade */
    const code = cta.includes("data-up-checkout") && SG.referral ? SG.referral.get() : "";
    const perkHtml = code ? `<div class="up-partner-on up-m-partner" data-up-modal-partner="kept" role="status">${modalPerk(code, null)}</div>` : "";
    const html = `<div class="up-m" data-up-modal="${esc(key)}">${lead}${perkHtml}` +
      `<p class="up-m-p" data-ui><strong data-up-hero-price="${esc(stream)}">${esc(heroPrice(stream, false))}</strong><span aria-hidden="true"> · </span><span>${esc(h.line)}</span></p>` +
      `<div class="up-m-acts">${cta}${compare}</div></div>`;
    /* the paywall's own screen is the way back after checkout */
    remember(location.hash);
    const rec = ui.sheet(html, { title: opts.title || m.title || h.title, label: "Upgrade", from: opts.from, dialog: true });
    const layer = rec && rec.layer;
    if (layer) bindCheckout(layer);
    if (layer && code) {
      checkCode(code).then((off) => {
        const box = layer.querySelector("[data-up-modal-partner]");
        if (!box || !box.isConnected) return;
        if (off === false) { SG.referral.clear(); box.remove(); return; }
        if (!off) return;
        box.setAttribute("data-up-modal-partner", "applied");
        box.innerHTML = modalPerk(code, off);
        paint(layer.querySelector("[data-up-modal]"), off);
      });
    }
    if (layer) layer.addEventListener("click", (e) => { const a = e.target.closest && e.target.closest("a[href]"); if (a && typeof ui.closeLayer === "function") ui.closeLayer(rec); });
    return rec || null;
  };
})();
