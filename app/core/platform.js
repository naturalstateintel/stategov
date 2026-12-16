/* SG.platform: the StateGov platform API (the shared StateGov backend, stateleg-v2), called with the reader's own session.
   It keeps what a signed-in reader saves so it follows them to every computer and phone they sign in on: watch
   lists and their goals, followed bills and committees, alert settings, the alert inbox, calendar feeds and bill
   reviews. This file is the only place the app talks to it. It never decides who may do what: the service checks
   the session and answers, and this file turns its answers into a plain result.

   Signed out, nothing here runs: the sample account keeps its device-only data. Every call resolves (never throws)
   with { ok, status, body, code }, so a screen can draw the device copy and say plainly when the account copy
   could not be reached. */
(function () {
  "use strict";
  const SG = window.SG;
  const CFG = window.SG_CONFIG || {};
  const P = (SG.platform = {});
  const DEFAULT = typeof CFG.platformApi === "string" ? CFG.platformApi.replace(/\/+$/, "") : "";
  const OVERRIDE = "sg1:platform_api";
  /* on the live site the endpoint is fixed; a test server named in localStorage counts only off the hosted wall host */
  const LIVE = (() => { try { return !!(CFG.authWallHost && location.hostname.replace(/\.$/, "").toLowerCase() === String(CFG.authWallHost).toLowerCase()); } catch (e) { return false; } })();

  /* a test server can be named in this browser (localStorage sg1:platform_api); otherwise the configured service */
  P.base = () => {
    if (!LIVE) try { const o = localStorage.getItem(OVERRIDE); if (o && /^https?:\/\/[^\s]+$/.test(o)) return o.replace(/\/+$/, ""); } catch (e) { /* storage blocked */ }
    return DEFAULT;
  };
  /* the service answers when configured and auth is available */
  P.available = () => !!P.base() && !!(SG.auth && typeof SG.auth.available === "function" && SG.auth.available());
  P.signedIn = () => !!SG.account && P.available();

  const done = (status, body, code) => ({ ok: status >= 200 && status < 300, status, body: body === undefined ? null : body, code: code || null });

  const owner = () => JSON.stringify([SG.account?.id, SG.account?.org]);
  let refresh;
  const refreshEntitlements = (requestedBy, feature) => {
    const features = SG.features;
    if (!SG.account || owner() !== requestedBy || !features?.keyOf(feature) || !features.has(feature)) return;
    if (refresh?.owner !== requestedBy) refresh = { owner: requestedBy, seen: new Set(), pending: false };
    const batch = refresh;
    if (batch.seen.has(feature)) return;
    batch.seen.add(feature);
    if (batch.pending) return;
    batch.pending = true;
    setTimeout(async () => {
      try {
        if (batch !== refresh || owner() !== requestedBy) return;
        const me = await P.get("/me", { timeout: 5000 });
        if (me.ok && owner() === requestedBy && me.body?.user_id === SG.account?.id &&
            (me.body.org?.id || "") === (SG.account.org || "")) {
          features.syncFromMe(me.body);
          for (const key of batch.seen) if (!features.has(key)) batch.seen.delete(key);
        } else {
          // A later denial can retry a failed refresh. Nothing here restarts it.
          batch.seen.clear();
        }
      } finally { batch.pending = false; }
    }, 50);
  };
  const denial = (status, body, path, requestedBy) => {
    if (status !== 403 || body?.error !== "feature_not_entitled" || !/^\/(org|me)\//.test(path)) return null;
    const feature = body.feature;
    refreshEntitlements(requestedBy, feature);
    return { ...done(status, body, body.error), error: body.error, feature };
  };

  /* one call with the reader's session. o.anonymous skips the session (public routes, e.g. a reviewer's link);
     o.timeout (ms) gives up on a slow answer, which resolves as offline */
  P.call = async (method, path, body, o = {}) => {
    const requestedBy = owner();
    const hydration = !o.anonymous && method === "GET" && (path === "/me" || path === "/org/workspace/me");
    const pending = hydration && SG.workspace?.pendingInvites?.();
    if (!P.base()) return done(0, null, "unconfigured");
    const headers = {
      ...(o.headers && typeof o.headers === "object" ? o.headers : {}),
      ...(body !== undefined && body !== null ? { "content-type": "application/json" } : {}),
    };
    if (!o.anonymous) {
      let t = null;
      try { t = await SG.auth.token({ activate: !hydration || !!(SG.account && SG.account.org) }); } catch (e) { t = null; }
      if (owner() !== requestedBy) return done(409, null, "owner_changed");
      if (!t && SG.auth.stale && SG.auth.stale()) return done(409, null, "owner_changed"); /* kept: the tab reloads as the new owner */
      if (!t) return done(401, null, "unauthorized");
      headers.authorization = `Bearer ${t}`;
      /* the account and organization this page was drawn for ("-": the personal workspace). The service refuses a
         write whose token names another one (409 owner_changed): another tab switched after this one drew */
      const a = SG.account;
      if (a && a.id) { headers["x-sg-user"] = a.id; headers["x-sg-org"] = a.org || "-"; }
    }
    let r;
    try {
      const signal = o.timeout && typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(o.timeout) : undefined;
      r = await fetch(P.base() + path, { method, headers, body: body !== undefined && body !== null ? JSON.stringify(body) : undefined, credentials: "omit", signal });
    } catch (e) {
      return done(0, null, "offline");
    }
    let j = null;
    try { j = await r.json(); } catch (e) { /* no body */ }
    if (hydration) {
      if (requestedBy !== owner()) return done(409, null, "owner_changed");
      // An older read must not bring back an invitation just answered in this tab.
      if (path === "/me" && r.ok && SG.account && (!j?.user_id || j.user_id === SG.account.id) &&
          Array.isArray(j?.pending_invites) && pending === SG.workspace?.pendingInvites?.()) {
        SG.workspace?.updateInvites?.(j.pending_invites);
      }
    }
    const denied = denial(r.status, j, path, o.anonymous ? null : requestedBy);
    if (denied) return denied;
    const code = (j && (j.code || (j.detail && j.detail.code) || (typeof j.detail === "string" ? j.detail : null))) || null;
    /* the service saw a token for another account or organization than this page's: the tab reloads as the current one */
    if (r.status === 409 && code === "owner_changed" && !o.anonymous && SG.auth && SG.auth.ownerChanged) SG.auth.ownerChanged();
    return done(r.status, j, r.ok ? null : code || `http_${r.status}`);
  };
  /* a file the service sends as an attachment (an export), saved through the browser's download. Resolves like P.call */
  P.download = async (path, fallbackName, { useServerName = true } = {}) => {
    const requestedBy = owner();
    if (!P.base()) return done(0, null, "unconfigured");
    let t = null;
    try { t = await SG.auth.token(); } catch (e) { t = null; }
    if (!t) return done(401, null, "unauthorized");
    let r, blob;
    try {
      r = await fetch(P.base() + path, { headers: { authorization: `Bearer ${t}` }, credentials: "omit" });
      if (!r.ok) {
        const body = await r.json().catch(() => null);
        return denial(r.status, body, path, requestedBy) || done(r.status, body, `http_${r.status}`);
      }
      blob = await r.blob();
    } catch (e) {
      return done(0, null, "offline");
    }
    const m = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") || "");
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: (useServerName && m && m[1]) || fallbackName || "stategov-download" });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return done(r.status, { bytes: blob.size, template: r.headers.get("x-report-template") });
  };
  P.get = (path, o) => P.call("GET", path, null, o);
  const amendmentTexts = new Map();
  P.amendmentText = async (session, billId, chamber, number) => {
    if (!P.base() || !SG.can?.("amendments")) return null;
    const enc = encodeURIComponent;
    const path = `/bills/${enc(session)}/${enc(billId)}/amendments/${enc(chamber)}/${enc(number)}/text`;
    const key = JSON.stringify([P.base(), owner(), path]);
    if (!amendmentTexts.has(key)) {
      const request = P.get(path, { timeout: 10000, anonymous: !SG.account }).then(({ ok, body }) => {
        if (ok && (body?.text?.trim() || body?.lines?.length)) return body;
        amendmentTexts.delete(key);
        return null;
      });
      amendmentTexts.set(key, request);
    }
    return amendmentTexts.get(key);
  };
  const billVersionsCache = new Map();
  P.billVersions = async (session, billId) => {
    if (!P.base() || !session || !billId) return null;
    const enc = encodeURIComponent;
    const path = `/bills/${enc(billId)}/versions?session_code=${enc(session)}`;
    const key = JSON.stringify([P.base(), owner(), path]);
    if (!billVersionsCache.has(key)) {
      const request = P.get(path, { timeout: 10000, anonymous: !SG.account }).then(({ ok, status, body }) => {
        if (ok && Array.isArray(body?.versions)) return body;
        if (status !== 404) billVersionsCache.delete(key);
        return null;
      }).catch(() => {
        billVersionsCache.delete(key);
        return null;
      });
      billVersionsCache.set(key, request);
    }
    return billVersionsCache.get(key);
  };
  const billVersionTexts = new Map();
  P.billVersionText = async (session, billId, docId) => {
    if (!P.base() || !session || !billId || docId == null || docId === "") {
      return { ok: false, status: 0, data: null };
    }
    const enc = encodeURIComponent;
    const path = `/bills/${enc(billId)}/versions/${enc(String(docId))}/text?session_code=${enc(session)}`;
    const key = JSON.stringify([P.base(), owner(), path]);
    if (!billVersionTexts.has(key)) {
      const request = P.get(path, { timeout: 10000, anonymous: !SG.account }).then(({ ok, status, body }) => {
        if (ok && typeof body?.text === "string" && body.text.trim()) {
          return { ok: true, status, data: body };
        }
        if (status === 404 || (ok && body && typeof body === "object" && typeof body.text === "string" && !body.text.trim())) {
          return { ok: false, status: 404, data: null };
        }
        billVersionTexts.delete(key);
        return { ok: false, status: status || 0, data: null };
      }).catch(() => {
        billVersionTexts.delete(key);
        return { ok: false, status: 0, data: null };
      });
      billVersionTexts.set(key, request);
    }
    return billVersionTexts.get(key);
  };
  P.put = (path, body, o) => P.call("PUT", path, body || {}, o);
  P.post = (path, body, o) => P.call("POST", path, body || {}, o);
  P.patch = (path, body, o) => P.call("PATCH", path, body || {}, o);
  P.del = (path, o) => P.call("DELETE", path, null, o);
})();
