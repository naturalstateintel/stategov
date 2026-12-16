/* SG.auth: sign-in, and the one write this app makes.
   The app is read-only except for one thing: a signed-in reader's answer to "We think this is ..." goes to the
   Speaker ID review queue as a proposal (decision D24, 2026-10-26). A proposal is a tip, never a fact: a person on
   staff accepts it before anyone else sees the name, and it never teaches the voice library. The server decides who
   may send (a firm account), the daily limits and the pause after rejected tips; this file only signs the reader in
   and forwards the answer with their own session token.
   Sign-in is the one StateGov account, on its own page (signin.html). Its script loads only when the reader asks to sign in,
   or has signed in on this device before; a reader who never signs in never loads it.

   The account in the app. Signed out, the app is the sample account (the Demo firm, its clients, team and follows).
   Signed in, the reader is themselves: their name and firm, none of the sample team, clients or follows, and their
   own saved things (SG.account and the store prefix, core/sg.js). The switch is a page reload: SG.auth.remember
   writes the account, this file swaps the sample team out of the data before core/data.js reads it. */
(function () {
  "use strict";
  const SG = window.SG;
  const CFG = window.SG_CONFIG || {};
  /* which Clerk instance: one setting for the whole app (core/clerk.js) */
  const CLERK = window.SG_CLERK || {};
  const API = typeof CFG.mediaApi === "string" ? CFG.mediaApi.replace(/\/+$/, "") : "";
  const SEEN = "auth_seen";
  const A = (SG.auth = {});
  let loading = null;

  /* SG.referral: the partner code a link carried (?ref=CODE or ?code=CODE; index.html and signin.html keep it before
     anything else runs) or the reader typed on #/upgrade. It is kept on the device, not under the account, so it is
     there before sign-up and after it, for 30 days (sg1:referral_code). An entry past that is removed when read.
       get()      the kept code, or ""
       set(raw)   keeps a well-formed code (uppercase) and returns it, or "" for anything else
       clear()    removes it
       clean(raw) the code as it is kept, or "" when it is not well formed */
  const REF = "sg1:referral_code", REF_TTL = 30 * 86400e3;
  const R = (SG.referral = {});
  R.clean = (raw) => { const c = String(raw == null ? "" : raw).trim().toUpperCase(); return /^[A-Z0-9_-]{2,32}$/.test(c) ? c : ""; };
  R.clear = () => { try { localStorage.removeItem(REF); } catch (e) { /* storage blocked: nothing kept */ } };
  R.get = () => {
    let kept = null;
    try { kept = JSON.parse(localStorage.getItem(REF) || "null"); } catch (e) { /* unreadable: removed below */ }
    const code = kept && typeof kept.at === "number" && Date.now() - kept.at < REF_TTL ? R.clean(kept.code) : "";
    if (!code) R.clear();
    return code;
  };
  R.set = (raw) => {
    const code = R.clean(raw);
    if (!code) return "";
    try { localStorage.setItem(REF, JSON.stringify({ code, at: Date.now() })); } catch (e) { return ""; }
    return code;
  };

  /* a signed-in reader: take the sample team out of the data before anything reads it (this file loads before
     core/data.js). No client, teammate, note, follow or save here is theirs, so none is shown as theirs */
  (function own() {
    const a = SG.account, D = window.__DATA__;
    if (!a || !D) return;
    const t = (D.team = D.team || {});
    t.me = { id: "account:me", name: a.name, initials: a.initials, role: a.email && a.email !== a.name ? a.email : "", account: true };
    t.firm = { id: "account:firm", name: a.firm || "", account: true };
    t.teammates = []; t.clients = []; t.notes = []; t.assignments = []; t.follows = []; t.saved = [];
    /* the college desk's sample watch lists, outside reviewers, sends and shares go with the sample account; the
       amendments and bill records under them are the public record and stay */
    const c = window.__COLLEGE__;
    if (c) { c.lists = []; c.demo = { reviewers: [], sends: [], shares: [] }; }
    /* the bill desk's sample teammates: who reads which bill numbers, and their reviews */
    const k = window.__BILLS__ && window.__BILLS__.desk;
    if (k) { k.digits = {}; k.reviews = []; }
    document.documentElement.setAttribute("data-account", "1");
  })();
  /* the organization the reader works in. A reader in more than one picks it on the sign-in page (signin.html), and
     the choice is kept on this device per account (sg1:auth_org). One membership needs no choice. No choice kept yet:
     the organization Clerk has active, then the first membership */
  let claimedMembership = null;
  const memberships = (u) => {
    const ms = (u?.organizationMemberships || []).filter(m => m?.organization?.id);
    // Clerk may update its active organization before the embedded membership list catches up.
    const claim = claimedMembership;
    if (claim && u?.id === claim.user && window.Clerk.organization?.id === claim.organization.id &&
        !ms.some(m => m.organization.id === claim.organization.id)) ms.push(claim);
    return ms;
  };
  const chosen = (u) => {
    try { const c = JSON.parse(localStorage.getItem(CLERK.orgKey) || "null"); return c && u && c.u === u.id ? c.o : null; } catch (e) { return null; }
  };
  const orgOf = (u) => {
    const ms = memberships(u);
    const has = (id) => id && ms.some((m) => m.organization.id === id);
    const active = window.Clerk && window.Clerk.organization && window.Clerk.organization.id;
    const id = has(chosen(u)) ? chosen(u) : has(active) ? active : ms[0] && ms[0].organization.id;
    return ((ms.filter((m) => m.organization.id === id)[0]) || {}).organization || null;
  };
  /* the entitlement fields Clerk's publicMetadata may carry on an organization or a user (core/features.js reads them),
     and nothing else: plan, then features, tags, products and deny as sorted lists without repeats, so two reads of the
     same metadata compare equal. A list may be typed as an array, a comma-separated string or a map ({ clips: true,
     whip: false }: true keys grant, false keys deny). null when none is set. The same rule as pickMeta() in signin.html */
  const pickMeta = (raw) => {
    if (!raw || typeof raw !== "object") return null;
    const out = {}, deny = [];
    const list = (v, k) => {
      if (v == null || v === false) return [];
      if (Array.isArray(v)) return v.flatMap((x) => list(x, k));
      if (typeof v === "string") return v.split(",");
      if (typeof v === "object") return Object.keys(v).filter((x) => { const on = v[x] === true || v[x] === "true"; if (!on && k !== "deny" && (v[x] === false || v[x] === "false")) deny.push(x); return on; });
      return [];
    };
    const clean = (l) => [...new Set(l.map((x) => String(x).trim()).filter(Boolean))].sort();
    if (raw.plan != null && String(raw.plan).trim()) out.plan = String(raw.plan).trim();
    ["features", "tags", "products"].forEach((k) => { const l = clean(list(raw[k], k)); if (l.length) out[k] = l; });
    const d = clean(list(raw.deny, "deny").concat(deny));
    if (d.length) out.deny = d;
    return Object.keys(out).length ? out : null;
  };
  /* the account as the app keeps it: who, and the firm the review queue checks (the same shape signin.html writes).
     meta (the entitlement metadata above) is kept only when the organization or the user carries some, and operator
     only for a reader whose Clerk publicMetadata.role is "operator" (Settings then shows Access diagnostics) */
  const profile = (u) => {
    const mail = (u.primaryEmailAddress && u.primaryEmailAddress.emailAddress) || "";
    const name = String(u.fullName || [u.firstName, u.lastName].filter(Boolean).join(" ") || mail || "Your account").trim();
    const words = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
    const org = orgOf(u);
    const p = { id: u.id, name, email: mail, firm: (org && org.name) || "", org: (org && org.id) || "", orgs: memberships(u).length,
      initials: ((words[0] || "")[0] || "").concat((words.length > 1 ? words[words.length - 1][0] : (words[0] || "")[1]) || "").toUpperCase() };
    const orgMeta = pickMeta(org && org.publicMetadata), userMeta = pickMeta(u && u.publicMetadata);
    if (orgMeta || userMeta) p.meta = { org: orgMeta, user: userMeta };
    if (u && u.publicMetadata && String(u.publicMetadata.role || "").trim().toLowerCase() === "operator") p.operator = true;
    return p;
  };
  const RAW = "sg1:auth_me";
  const same = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);
  const stored = () => { try { return JSON.parse(localStorage.getItem(RAW) || "null"); } catch (e) { return null; } };
  /* write (or clear) the account; true when it changed and the write held, so a reload will show it */
  A.remember = (u) => {
    const next = u ? profile(u) : null, was = stored();
    if (same(next, was)) return false;
    try { if (next) localStorage.setItem(RAW, JSON.stringify(next)); else localStorage.removeItem(RAW); } catch (e) { return false; }
    return same(stored(), next);
  };
  let gone = false, stale = false, reloading = false;
  const reload = () => { if (reloading) return; reloading = true; try { location.reload(); } catch (e) { /* stays as drawn */ } };

  /* the review queue answers configured hosted sites and local test servers only; disabled when auth is local or unconfigured */
  A.available = () => {
    try {
      if (!CLERK.key || !CLERK.script || CFG.authMode === "local") return false;
      if (!/^https?:$/.test(location.protocol)) return false;
      const host = location.hostname.replace(/\.$/, "").toLowerCase();
      const wallHost = String(CFG.authWallHost || "").toLowerCase();
      if (CFG.edition === "community") return true;
      return (wallHost && host === wallHost) || /^(127\.0\.0\.1|localhost)$/.test(host);
    }
    catch (e) { return false; }
  };
  A.load = () => {
    if (!CLERK.key || !CLERK.script) return Promise.reject(new Error("sign-in is not configured"));
    return loading || (loading = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = CLERK.script;
      s.async = true; s.crossOrigin = "anonymous";
      s.setAttribute("data-clerk-publishable-key", CLERK.key);
      s.onload = () => { Promise.resolve(window.Clerk.load()).then(() => resolve(window.Clerk), fail); };
      s.onerror = () => fail(new Error("sign-in did not load"));
      function fail(e) { loading = null; reject(e); }
      document.head.appendChild(s);
    }));
  };
  A.user = () => (window.Clerk && window.Clerk.loaded && window.Clerk.user) || null;
  /* signed in on this device before? Then load quietly and say whether the session still stands. Never opens a dialog */
  A.ready = async () => {
    if (!A.available()) return false;
    if (!A.user() && !SG.store.get(SEEN, false)) return false;
    try { const c = await A.load(); if (!c.user) SG.store.set(SEEN, false); return !!c.user; } catch (e) { return false; }
  };
  /* signs the reader in. Signed in already: resolves with them. If not, the reader goes to the sign-in page
     (signin.html) and comes back to this screen signed in, so this never resolves here. Sign-in is a page, not a dialog
     over the app, because Google, Apple and emailed links leave the page, and only a page of ours brings them back */
  A.signIn = async () => {
    const c = await A.load();
    if (c.user) { SG.store.set(SEEN, true); A.remember(c.user); return c.user; }
    SG.store.set(SEEN, true); /* on return, A.sync reads the session and the page becomes the account */
    location.assign("signin.html?back=" + encodeURIComponent(location.href));
    return new Promise(() => {});
  };
  /* the free sign-up front door (signin.html?up=1). With no screen of its own to come back to, a brand-new account with
     no organization lands on the Free plan's welcome (#/onboarding?welcome=free); o.back names a screen to return to */
  A.signUpHref = (o = {}) => {
    const ref = R.get();
    return "signin.html?up=1" + (o.back ? "&back=" + encodeURIComponent(o.back) : "") + (ref ? "&ref=" + encodeURIComponent(ref) : "");
  };
  A.signUp = (o = {}) => { SG.store.set(SEEN, true); location.assign(A.signUpHref(o)); };
  /* sign in and become the account: the page reloads as the reader (Settings, the sidebar, the You sheet) */
  A.enter = async () => { await A.signIn(); if (!same(stored(), SG.account)) reload(); };
  /* a reader in more than one organization switches on the sign-in page, which keeps the choice and comes back here */
  A.switchOrg = () => { try { sessionStorage.removeItem("sg1:whip_denied"); } catch (e) { /* storage blocked */ } location.assign("signin.html?step=org&back=" + encodeURIComponent(location.href)); };
  /* what an account leaves on this device. Signing out removes all of it: everything SG.store kept under the account
     (core/sg.js), and the organization choice when it is theirs. A session that ended on its own (A.sync) removes only
     the organization's copy and the calendar feed's private address, which the server gives back on the next sign-in,
     and keeps the reader's own things on the device. The entitlements GET /me gave (workspace_entitlements, core/features.js)
     go in both cases: the server gives them back on the next sign-in */
  const ORG_COPY = /^(bill_review|bill_status|org_notes|report_brand|saved_reports|feedback|list_routing|my_lists|my_lists_removed|list_alerts|bill_marks|bill_priority|org_marks|sync_state(@.*)?|feedback_sync(@.*)?|calendar_feed_url|calendar_push_on|workspace_.*)$/;
  const purge = (id, all, feedOnly) => {
    if (!id) return;
    try {
      const pre = `sg1:u:${id}:`, keys = [];
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(pre) && (all || (feedOnly ? k === pre + "calendar_feed_url" || k === pre + "calendar_push_on" || k === pre + "workspace_entitlements" : ORG_COPY.test(k.slice(pre.length))))) keys.push(k); }
      keys.forEach((k) => localStorage.removeItem(k));
      const o = JSON.parse(localStorage.getItem(CLERK.orgKey) || "null");
      if (all && o && o.u === id) localStorage.removeItem(CLERK.orgKey);
    } catch (e) { /* storage blocked: nothing kept to remove */ }
  };
  /* unsent edits go to the server first, for at most a few seconds, so signing out offline never hangs */
  const flush = () => Promise.race([
    Promise.all([SG.workspace && SG.workspace.flush, SG.sync && SG.sync.push].filter((f) => typeof f === "function").map((f) => Promise.resolve().then(f).catch(() => null))),
    new Promise((r) => setTimeout(r, 4000)),
  ]);
  let signingOut = null;
  A.signOut = (opts = {}) => {
    if (signingOut) return signingOut;
    const { button } = opts;
    button?.setAttribute("aria-busy", "true");
    signingOut = endSession(opts).finally(() => {
      signingOut = null;
      button?.removeAttribute("aria-busy");
    });
    return signingOut;
  };
  async function endSession({ back, button }) {
    const id = SG.account && SG.account.id;
    await flush();
    if (stale || gone) return false;
    if (id && stored()?.id !== id) { stale = true; reload(); return false; }
    gone = true;
    try {
      const c = await A.load();
      if ((c.user && c.user.id !== id) || (id && stored()?.id !== id)) { stale = true; reload(); return false; }
      /* Suppress the SDK's default redirect until the account copy has been cleared. */
      await c.signOut(() => {});
    } catch (e) {
      gone = false;
      SG.ui?.toast?.("Sign-out failed. Check your connection and try again.", { near: button });
      return false;
    }
    purge(id, true);
    try { sessionStorage.removeItem("sg1:whip_denied"); sessionStorage.removeItem("sg1:attr"); } catch (e) { /* storage blocked */ }
    const now = stored();
    if (now && now.id !== id) { reload(); return false; }
    SG.store.set(SEEN, false);
    const changed = A.remember(null);
    if (back) location.replace("signin.html?back=" + encodeURIComponent(back));
    else if (CLERK.publicHome) location.replace(CLERK.publicHome);
    else if (changed || SG.account) reload();
    return true;
  }
  /* Clerk's user.deleted webhook purges personal server records on installations without /me/account. */
  let deleting = false;
  A.deleteAccount = async () => {
    const id = SG.account?.id;
    if (!id || !A.available() || deleting || gone || stale) throw new Error("Account unavailable");
    deleting = true;
    try {
      const c = await A.load();
      const current = () => !stale && !gone && c.user?.id === id && stored()?.id === id;
      if (!current() || typeof c.user.delete !== "function") throw new Error("Sign in again");
      const sessionId = c.session?.id;
      if (SG.platform?.signedIn()) {
        const r = await SG.platform.del("/me/account", { timeout: 15000 });
        if (!r.ok && r.status !== 404) throw new Error(r.code || "Account unavailable");
      }
      if (!current()) throw new Error("Sign in again");
      await c.user.delete();
      gone = true;
      purge(id, true);
      try { sessionStorage.removeItem("sg1:whip_denied"); sessionStorage.removeItem("sg1:attr"); } catch (e) { /* storage blocked */ }
      const kept = stored();
      if (!kept || kept.id === id) {
        for (const k of Object.keys(localStorage)) {
          if (/^sg1:(auth_|signin_|workspace_)/.test(k)) localStorage.removeItem(k);
        }
      }
      SG.ui.toast("Account deleted", { icon: "check" });
      setTimeout(() => {
        // Discard any account cache written by a request already in flight during deletion.
        purge(id, true);
        if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
          history.replaceState(null, "", "#/today");
          reload();
        } else location.replace("signin.html");
      }, 1200);
      if (sessionId && c.session?.id === sessionId) {
        try { await c.signOut(() => {}, { sessionId }); } catch (e) { /* deleting the user also ends their session */ }
      }
    } finally { deleting = false; }
  };
  /* on open: a reader who signed in here before is checked quietly. A session that ended returns the page to the sample
     account; a session with no account kept (signed in from Watch, or a changed name or firm) becomes the account.
     Offline or a failed load changes nothing */
  A.sync = async () => {
    if (!A.available() || (!SG.account && !SG.store.get(SEEN, false))) return;
    let c;
    try { c = await A.load(); } catch (e) { return; }
    if (gone || stale) return;
    SG.store.set(SEEN, !!c.user); /* backed out of sign-in, or the session ended: stop loading it on open */
    if (SG.account && (!c.user || c.user.id !== SG.account.id)) {
      /* the organization's copy goes only when it is one; a personal account's own lists stay for its next sign-in */
      let owner = null;
      try { owner = JSON.parse(localStorage.getItem(`sg1:u:${SG.account.id}:workspace_owner`) || "null"); } catch (e) { /* none */ }
      purge(SG.account.id, false, !/^org:/.test(String(owner || "")));
      if (!c.user) { try { sessionStorage.removeItem("sg1:attr"); } catch (e) { /* storage blocked */ } }
    }
    if (A.remember(c.user || null)) { try { sessionStorage.removeItem("sg1:whip_denied"); } catch (e) { /* storage blocked */ } reload(); }
    else if (c.user && SG.account && c.user.id === SG.account.id) {
      if (profile(c.user).operator) { verified = true; A.loadDesk(); }
      syncAttribution(c.user);
    }
  };
  /* First-touch campaign attribution sync (untrusted reporting hint only). Sends sg_attr / sg1:attr once per user
     to platform-api POST /me/attribution so OAuth signups never drop attribution; the server keeps first-touch immutable. */
  const ATTR_KEYS = ["utm_source","utm_medium","utm_campaign","utm_content","utm_term","fbclid","gclid","ref","src","landing_path","referrer_host"];
  const ATTR_MAX_AGE = 24 * 60 * 60 * 1000;
  const ownAttrHost = (h) => !h || h === String(location.hostname || "").toLowerCase() || /(^|\.)stategov\.io\.?$/i.test(h);
  const readStoredAttribution = () => {
    const clean = (v) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200) : "");
    const pick = (obj) => {
      const out = {};
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
      for (const k of ATTR_KEYS) {
        const v = clean(obj[k]);
        if (!v || (k === "referrer_host" && ownAttrHost(v.toLowerCase()))) continue;
        out[k] = v;
      }
      return out;
    };
    let fromCookie = {}, kept = {};
    try { const m = /(?:^|;\s*)sg_attr=([^;]*)/.exec(document.cookie || ""); if (m && m[1]) fromCookie = pick(JSON.parse(decodeURIComponent(m[1]))); } catch (e) {}
    try { kept = pick(JSON.parse(sessionStorage.getItem("sg1:attr") || "null")); } catch (e) {}
    const merged = {};
    for (const k of ATTR_KEYS) { const v = fromCookie[k] || kept[k]; if (v) merged[k] = v; }
    return Object.keys(merged).length ? merged : null;
  };
  let attrSynced = false;
  const syncAttribution = (user) => {
    const uid = user && user.id;
    if (attrSynced || !uid || CFG.edition !== "hosted" || !SG.platform || typeof SG.platform.post !== "function") return;
    const sentKey = `sg1:attr_sent:${uid}`;
    try { if (localStorage.getItem(sentKey)) { attrSynced = true; return; } } catch (e) {}
    const createdMs = user.createdAt ? new Date(user.createdAt).getTime() : 0;
    if (!createdMs || !Number.isFinite(createdMs) || Date.now() - createdMs > ATTR_MAX_AGE) {
      attrSynced = true;
      if (createdMs && Number.isFinite(createdMs)) { try { localStorage.setItem(sentKey, "1"); } catch (e) {} }
      return;
    }
    const attribution = readStoredAttribution();
    if (!attribution) return;
    attrSynced = true;
    const src = String(attribution.src || "").toLowerCase();
    const m = /(?:^|-)(meta-reels-(?:03-transcript|02-amendment|06-free)|(?:li|fb|x)-4hr-video|facebook|linkedin|meta|google|instagram|x|newsletter|seo)$/.exec(src);
    const sg_acquisition = m ? m[1] : /^(?:card-)?seo-/.test(src) ? "seo" : null;
    const payload = sg_acquisition ? { attribution, sg_acquisition } : { attribution };
    SG.platform.post("/me/attribution", payload, { timeout: 6000 }).then((r) => {
      if (r && r.ok) { try { localStorage.setItem(sentKey, "1"); } catch (e) {} }
    }).catch(() => {});
  };
  /* The editorial desk is operator only. Its bundle (app/operator/) is never named in index.html: it is requested here,
     once Clerk confirmed this page's account carries publicMetadata.role "operator", and never for anyone else. The
     platform service still answers 403 on every desk route for any other account. */
  let verified = false, deskRequested = false;
  A.isOperator = () => verified && SG.account?.operator === true && !!SG.account.id && !A.stale();
  const DESK_BUNDLE = ["operator/desk.css", "operator/desk-command.js", "operator/analytics.js", "operator/desk.js"];
  A.loadDesk = () => {
    if (deskRequested || !A.isOperator()) return false;
    deskRequested = true;
    for (const href of DESK_BUNDLE) {
      const el = document.createElement(href.endsWith(".css") ? "link" : "script");
      if (el.tagName === "LINK") { el.rel = "stylesheet"; el.href = href; } else { el.src = href; el.async = false; }
      el.setAttribute("data-desk-bundle", "");
      document.head.appendChild(el);
    }
    return true;
  };
  A.sync();
  /* Only a personal session may accept a newly granted membership in place. Reserve the
     attempt before reloading Clerk so concurrent responses and repeated signals cannot loop. */
  let activating = false;
  const attempted = new Set();
  A.activateClaim = async (claim) => {
    const account = SG.account, org = claim?.org_id;
    if (!account?.id || account.org || !org || activating || A.stale()) return false;
    const c = await A.load();
    const current = () => !A.stale() && SG.account === account && c.user?.id === account.id && !account.org;
    if (!current() || !c.session || c.organization || activating) return false;
    const key = "sg1:claim:" + JSON.stringify([account.id, c.session.id, org]);
    if (attempted.has(key)) return false;
    attempted.add(key);
    try {
      if (sessionStorage.getItem(key)) return false;
      sessionStorage.setItem(key, "1");
    } catch (e) { /* the in-memory guard still applies */ }
    activating = true;
    try {
      await c.user.reload?.();
      if (!current()) return false;
      if (!memberships(c.user).some(m => m.organization.id === org)) await c.user.getOrganizationMemberships?.();
      if (!current() || c.organization && c.organization.id !== org) return false;
      await c.setActive({ organization: org });
      if (!current() || c.organization?.id !== org) return false;
      claimedMembership = { user: account.id, organization: c.organization };
      try { localStorage.setItem(CLERK.orgKey, JSON.stringify({ u: account.id, o: org })); } catch (e) { /* storage blocked */ }
      SG.account = profile(c.user);
      A.remember(c.user);
      if (window.__DATA__?.team?.firm) window.__DATA__.team.firm.name = SG.account.firm;
      return true;
    } catch (e) { return false; }
    finally { activating = false; }
  };
  /* the session token, for the account and organization this page was drawn for and no other. The organization
     choice is shared by every tab on the device (sg1:auth_org), so a tab never takes it from there: another tab may
     have switched since this one drew. A page whose account or organization is no longer the one signed in gets no
     token and reloads as the current one; its unsent edits stay under their own workspace on this device */
  let switching = null, lastReloadCheck = 0;
  const token = async ({ activate = true } = {}) => {
    if (gone) return null;
    const c = await A.load();
    if (activating || gone || stale || !c.session || !c.user) return null;
    const a = SG.account;
    let want;
    if (a) {
      const now = orgOf(c.user);
      if (c.user.id !== a.id || ((now && now.id) || "") !== (a.org || "")) { stale = true; reload(); return null; }
      want = a.org || null;
    } else {
      const org = orgOf(c.user); /* the sample page, signed in a moment ago: A.enter reloads it as the account */
      want = org && org.id;
    }
    if (activate && want && (!c.organization || c.organization.id !== want)) {
      if (!switching || switching.want !== want) {
        const p = (async () => {
          try {
            await c.setActive({ organization: want });
          } catch (e) {
            /* if membership was revoked on the server, refresh Clerk once and reload into the remaining workspace */
            if (a && !gone && !stale && c.user && typeof c.user.reload === "function" && Date.now() - lastReloadCheck > 15000) {
              lastReloadCheck = Date.now();
              try { await c.user.reload(); } catch (re) { /* offline or unavailable */ }
              if (gone || stale || !c.user) return;
              const now = orgOf(c.user);
              if (c.user.id !== a.id || ((now && now.id) || "") !== (a.org || "")) {
                const cur = stored();
                if (c.user.id === a.id && cur && cur.id === a.id && (cur.org || "") === (a.org || "")) {
                  if (chosen(c.user) === a.org) {
                    try { localStorage.removeItem(CLERK.orgKey); } catch (ce) { /* storage blocked */ }
                  }
                  A.remember(c.user);
                }
                stale = true;
                reload();
              }
            }
          }
        })().finally(() => { if (switching && switching.p === p) switching = null; });
        switching = { want, p };
      }
      await switching.p;
      if (activating || gone || stale || !c.session || !c.user) return null;
    }
    if (a && want && (!c.organization || c.organization.id !== want)) return null;
    if (a && (!c.user || c.user.id !== a.id)) return null;
    return c.session.getToken();
  };
  /* another tab signed in, out, or switched organization: this tab reloads as the account now on the device rather
     than write under it. Storage events reach only the other tabs */
  window.addEventListener("storage", (e) => {
    if (gone || (e.key !== RAW && e.key !== CLERK.orgKey && e.key !== null)) return;
    const a = SG.account, me = stored();
    let pick = null;
    try { pick = JSON.parse(localStorage.getItem(CLERK.orgKey) || "null"); } catch (x) { /* none */ }
    /* a change to the entitlement metadata (core/features.js) reloads too, so every tab draws the same places */
    const changed = a ? !me || me.id !== a.id || (me.org || "") !== (a.org || "") || (pick && pick.u === a.id && pick.o && pick.o !== a.org)
      || JSON.stringify((me && me.meta) || null) !== JSON.stringify((a && a.meta) || null)
      || !!(me && me.operator) !== !!(a && a.operator) : !!me;
    if (changed) { stale = true; reload(); }
  });
  /* true once this page's account or organization is no longer the one on the device, or it is signing out:
     workspace calls stop and keep their edits (core/platform.js) */
  A.stale = () => stale || gone;
  /* the platform service refused a write from this page: its session now names another account or organization */
  A.ownerChanged = () => { if (gone) return; stale = true; reload(); };
  const call = async (method, path, body) => {
    if (!API) return { status: 0, body: null };
    const t = await token();
    if (!t) return { status: 401, body: null };
    const r = await fetch(API + path, { method, headers: Object.assign({ authorization: `Bearer ${t}` }, body ? { "content-type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined });
    let j = null;
    try { j = await r.json(); } catch (e) { /* no body */ }
    return { status: r.status, body: j };
  };
  /* the session token for the other StateGov services this app calls with the reader's own account (core/clipapi.js) */
  A.token = token;
  /* the members of the reader's organization, from Clerk: [{userId, name, email, role}], or null when Clerk cannot say.
     Clerk answers only for an organization the reader belongs to */
  A.members = async () => {
    if (!A.available()) return null;
    let c;
    try { c = await A.load(); } catch (e) { return null; }
    /* only the account this page drew, in the organization it drew: a session that changed since waits for the reload */
    const a = SG.account || {};
    const org = c.user && c.user.id === a.id ? orgOf(c.user) : null;
    if (!org || org.id !== a.org || typeof org.getMemberships !== "function") return null;
    const out = [];
    try {
      for (let page = 1; page <= 10; page++) {
        const r = await org.getMemberships({ initialPage: page, pageSize: 100 });
        const list = (r && r.data) || [];
        for (const m of list) {
          const u = m.publicUserData || {};
          if (!u.userId) continue;
          const name = [u.firstName, u.lastName].filter(Boolean).join(" ").trim();
          out.push({ userId: u.userId, name: name || u.identifier || "", email: u.identifier || "", role: /(^|:)admin$/.test(String(m.role || "")) ? "Admin" : /(^|:)viewer$/.test(String(m.role || "")) ? "Viewer" : "Member" });
        }
        if (list.length < 100) break;
      }
    } catch (e) { return null; }
    const now = c.user ? orgOf(c.user) : null;
    return c.user && c.user.id === a.id && now && now.id === org.id ? out : null;
  };
  A.propose = (body) => call("POST", "/speaker-proposals", body);
  A.withdraw = (id) => call("DELETE", `/speaker-proposals/${encodeURIComponent(id)}`);
  A.proposals = (hearingId) => call("GET", `/speaker-proposals?hearing_id=${encodeURIComponent(hearingId)}`);
})();
