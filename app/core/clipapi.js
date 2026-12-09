/* SG.clipapi: the clip service (clip-api.stategov.io), called with the reader's own signed-in session.
   The service holds the live record a clip is cut from (hearing words, word timing, speakers, room video) and makes
   the finished MP4. This file is the only place the app talks to it. It never decides who may make a clip: the
   service checks the session, the firm and the reviewed passage, and this file turns its answers into plain words.

   Everything the service sends is registered as a source record (window.__PROV__) when it arrives, so every word,
   time and name drawn from it on screen points at the record it came from, the same as the bundled data. */
(function () {
  "use strict";
  const SG = window.SG;
  const CFG = window.SG_CONFIG || {};
  const C = (SG.clipapi = {});
  const DEFAULT = typeof CFG.clipApi === "string" ? CFG.clipApi.replace(/\/+$/, "") : "";
  const OVERRIDE = "sg1:clip_api";
  /* on the live site the endpoint is fixed; a test server named in localStorage counts only off the hosted wall host */
  const LIVE = (() => { try { return !!(CFG.authWallHost && location.hostname.replace(/\.$/, "").toLowerCase() === String(CFG.authWallHost).toLowerCase()); } catch (e) { return false; } })();

  /* a test server can be named in this browser (localStorage sg1:clip_api); otherwise the configured service */
  C.base = () => {
    if (!LIVE) try { const o = localStorage.getItem(OVERRIDE); if (o && /^https?:\/\/[^\s]+$/.test(o)) return o.replace(/\/+$/, ""); } catch (e) { /* storage blocked */ }
    return DEFAULT;
  };
  /* the service answers when configured and auth is available */
  C.available = () => !!C.base() && !!(SG.auth && typeof SG.auth.available === "function" && SG.auth.available());
  C.signedIn = () => !!SG.account;

  const owner = () => JSON.stringify([SG.account?.id, SG.account?.org]);
  let state;
  C.resetEntitlementState = () => { state = { owner: owner(), denial: null }; };
  const current = () => {
    if (state?.owner !== owner()) C.resetEntitlementState();
    return state;
  };
  C.isDenied = (err) => err?.code === "feature_not_entitled" || err?.code === "not_available";
  C.entitled = () => !current().denial && (!SG.features || SG.features.has("clips"));

  const fail = (status, code, body) => {
    const e = new Error(code);
    e.status = status;
    e.code = code;
    e.body = body || null;
    return e;
  };

  const call = async (method, path, body, o = {}) => {
    const scope = current();
    /* Watch can ask for owned clips after a downgrade. A service refusal stops every path. */
    if (scope.denial) throw scope.denial;
    if (!o.owned && !C.entitled()) throw fail(403, "feature_not_entitled");
    if (o.signal && o.signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
    let t = null;
    try { t = await SG.auth.token(); } catch (e) { t = null; }
    if (o.signal && o.signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
    if (scope !== current()) throw fail(403, "not_available");
    if (scope.denial) throw scope.denial;
    if (!t) throw fail(401, "unauthorized");
    let r;
    try {
      r = await fetch(C.base() + path, {
        method,
        headers: Object.assign({ authorization: `Bearer ${t}` }, body ? { "content-type": "application/json" } : {}),
        body: body ? JSON.stringify(body) : undefined,
        signal: o.signal,
      });
    } catch (e) {
      if (e && e.name === "AbortError") throw e;
      throw fail(0, "offline");
    }
    if (o.blob && r.ok) return r.blob();
    let j = null;
    try { j = await r.json(); } catch (e) { /* no body */ }
    if (!r.ok) {
      const err = fail(r.status, (j && j.error) || (r.status === 404 ? "not_found" : `http_${r.status}`), j);
      if (r.status === 403 && C.isDenied(err) && scope === current()) scope.denial = err;
      throw err;
    }
    return j;
  };
  const q = (o) => {
    const p = new URLSearchParams();
    Object.keys(o).forEach((k) => { if (o[k] != null && o[k] !== "") p.set(k, String(o[k])); });
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  const enc = encodeURIComponent;

  /* ---------- reads ---------- */
  /* the words around a passage, padded a minute each side, plus a review token bound to exactly startMs..endMs */
  C.window = (hid, startMs, endMs, o) => call("GET", `/v1/hearings/${enc(hid)}/window${q({ startMs: Math.round(startMs), endMs: Math.round(endMs) })}`, null, o).then((w) => { register(w); return w; });
  C.feed = (o = {}) => call("GET", `/v1/feed${q({ legislatorId: o.legislatorId, cursor: o.cursor, chamber: o.chamber, kind: o.kind })}`).then((r) => { (r.moments || []).forEach(registerMoment); return r; });
  C.members = (text) => call("GET", `/v1/members${q({ q: text })}`).then((r) => { (r.members || []).forEach((x) => regSpeaker(x)); return r; });
  C.member = (id) => call("GET", `/v1/members/${enc(id)}`).then((r) => { regSpeaker(r.member); (r.moments || []).forEach(registerMoment); return r; });
  C.search = (text) => call("GET", `/v1/search${q({ q: text })}`).then((r) => { (r.members || []).forEach((x) => regSpeaker(x)); (r.moments || []).forEach(registerMoment); return r; });

  /* ---------- the reader's own clips ---------- */
  /* W106H: who is speaking stays on the reader's own clip. The service keeps one confirmation index for every account,
     so nothing is posted to it until it keeps them per organization (SG_CONFIG.clipOrgAttribution turns it on) */
  C.sharedAttribution = () => CFG.clipOrgAttribution === true;
  C.confirm = (body, o) => (C.sharedAttribution() ? call("POST", "/v1/confirmations", body, o) : Promise.resolve({ local: true }));
  C.render = (body, o) => call("POST", "/v1/renders", body, o).then((r) => { registerRender(r); return r; });
  C.renderStatus = (id, o) => call("GET", `/v1/renders/${enc(id)}`, null, { ...o, owned: true }).then((r) => { registerRender(r); return r; });
  C.mine = () => call("GET", "/v1/me/renders", null, { owned: true }).then((r) => { (r.renders || []).forEach(registerRender); return r; });
  C.publish = (id, o) => call("POST", `/v1/renders/${enc(id)}/publish`, null, o);
  C.unpublish = (id) => call("DELETE", `/v1/renders/${enc(id)}/publish`);
  C.file = (id) => call("GET", `/v1/renders/${enc(id)}/file`, null, { blob: true, owned: true });
  /* W106D: take a clip off the reader's list for good. Offered only where the service says it can (SG_CONFIG.clipDelete) */
  C.canRemove = () => !!CFG.clipDelete;
  C.remove = (id) => call("DELETE", `/v1/renders/${enc(id)}`, null, { owned: true });
  C.createClientRender = (body, o = {}) => call("POST", "/v1/renders/client", body, o).then((res) => {
    const rec = res && res.render ? res.render : res;
    registerRender(rec);
    return {
      render: rec,
      uploadUrl: res && res.uploadUrl ? res.uploadUrl : null,
      maxBytes: res && res.maxBytes ? res.maxBytes : null,
    };
  });
  C.uploadClientRender = async (id, blob, o = {}) => {
    if (!id) throw fail(400, "invalid_render_id");
    const scope = current();
    if (scope.denial) throw scope.denial;
    if (!C.entitled()) throw fail(403, "feature_not_entitled");
    if (o.signal && o.signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
    let t = null;
    try { t = await SG.auth.token(); } catch (e) { t = null; }
    if (o.signal && o.signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
    if (scope !== current()) throw fail(403, "not_available");
    if (scope.denial) throw scope.denial;
    if (!t) throw fail(401, "unauthorized");
    let r;
    try {
      r = await fetch(C.base() + `/v1/renders/${enc(id)}/upload`, {
        method: "PUT",
        headers: { authorization: `Bearer ${t}`, "content-type": "video/mp4" },
        body: blob,
        signal: o.signal,
      });
    } catch (e) {
      if (e && e.name === "AbortError") throw e;
      throw fail(0, "offline");
    }
    let j = null;
    try { j = await r.json(); } catch (e) { /* no body */ }
    if (!r.ok) {
      const err = fail(r.status, (j && j.error) || (r.status === 404 ? "not_found" : `http_${r.status}`), j);
      if (r.status === 403 && C.isDenied(err) && scope === current()) scope.denial = err;
      throw err;
    }
    if (j && j.id) registerRender(j);
    return j || { id, status: "done" };
  };

  /* ---------- "After each of your meetings": the member's own picks ----------
     The service names the member from the account's own setting first, else from the member the app passes. A pick
     carries no name until the member answers "Is this you?" with yes; only then can it become a named clip. */
  C.myMoments = (legislatorId) => call("GET", `/v1/me/moments${q({ legislatorId })}`).then((r) => { (r.hearings || []).forEach(registerPicks); return r; });
  C.verdict = (body) => call("POST", "/v1/me/moments/verdict", body).then((r) => { if (r && r.speaker) regSpeaker(r.speaker); return r; });
  C.momentSettings = (legislatorId) => call("GET", `/v1/me/moments/settings${q({ legislatorId })}`);
  C.setMomentSettings = (body) => call("PUT", "/v1/me/moments/settings", body);

  /* wait for a render: queued, rendering, then done or failed. Calls back with each status; resolves with the last */
  C.poll = (id, onStep, o = {}) => new Promise((resolve, reject) => {
    let tries = 0;
    const tick = () => {
      if (o.signal && o.signal.aborted) { reject(fail(0, "aborted")); return; }
      C.renderStatus(id, o).then((r) => {
        tries = 0;
        if (onStep) { try { onStep(r); } catch (e) { /* the view went away */ } }
        if (r.status === "done" || r.status === "failed") { resolve(r); return; }
        setTimeout(tick, r.status === "queued" ? 1500 : 1000);
      }, (e) => {
        if (e && e.name === "AbortError") { reject(e); return; }
        /* a dropped poll is retried a few times before the wait gives up */
        if (++tries > 4 || (e && e.status && e.status !== 503 && e.status !== 0)) { reject(e); return; }
        setTimeout(tick, 2000 * tries);
      });
    };
    tick();
  });

  /* ---------- plain words for each answer ---------- */
  const SAY = {
    unauthorized: "Sign in to make clips.",
    no_active_org: "Sign in to a workspace to make clips.",
    feature_not_entitled: "Clips are not turned on for this account.",
    not_available: "Clips are not turned on for this account yet. Ask StateGov to turn them on.",
    try_again: "The clip service did not answer. Try again in a moment.",
    offline: "The clip service could not be reached. Check the connection and try again.",
    too_long: "Clips stop at 1:30.",
    range_invalid: "Pick at least a second of speech.",
    "range invalid": "Pick at least a second of speech.",
    no_speech: "No one speaks in that stretch.",
    out_of_bounds: "That stretch runs past the end of the hearing video.",
    timing_unreliable: "The word timing in this stretch is too rough to cut a clip. Pick another passage.",
    too_many_renders: "You have clips still being made. Wait for one to finish, then try again.",
    not_found: "The clip service does not have this hearing or clip.",
    speaker_not_confirmed: "Confirm who is speaking first.",
    name_card_local: "A clip with a name card cannot get a public link yet. Download the MP4 instead.",
    pick_changed: "This moment has changed since it was shown. Reload your moments and try again.",
    already_confirmed: "You already said this is you.",
    member_unknown: "We could not tell which member you are, so there are no moments to show.",
    "legislatorId invalid": "We could not tell which member you are, so there are no moments to show.",
    "captionEdits invalid": "A wording change falls outside the clip. Reset the wording and try again.",
    "layout invalid": "The clip service cannot make this format yet. Choose 9:16.",
    aborted: "Stopped.",
  };
  C.say = (e) => {
    if (!e) return "Something went wrong.";
    const b = e.body || {};
    if ((e.code === "review_changed" || e.code === "review_required" || e.code === "timing_unreliable" || e.code === "pick_changed") && b.message) return String(b.message);
    return SAY[e.code] || (e.status >= 500 ? SAY.try_again : "The clip could not be made. Try again.");
  };

  /* a hearing title as people write it: the record often shouts ("SENATE EDUCATION COMMITTEE"). Mixed case stays as given */
  const SMALL = new Set(["a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to", "with"]);
  C.title = (t) => {
    const s = String(t || "").replace(/\s+/g, " ").trim();
    if (!s || /[a-z]/.test(s)) return s;
    return s.toLowerCase().split(" ").map((w, i) => (i > 0 && SMALL.has(w) ? w : /^(i|ii|iii|iv|alc|blr|dhs|ade|ar)$/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
  };

  /* ---------- source records ---------- */
  const P = () => (window.__PROV__ = window.__PROV__ || {});
  const pulled = () => new Date().toISOString();
  const short = (hid) => String(hid || "").slice(0, 8);
  C.hearingSrc = (hid) => `clipapi:hearing:${hid}`;
  C.segSrc = (hid, idx) => `seg:${hid}:${idx}`;
  C.momentSrc = (hid, s) => `clipapi:moment:${hid}:${s}`;
  C.renderSrc = (id) => `clipapi:render:${id}`;
  C.legSrc = (id) => `clipapi:leg:${id}`;
  const put = (id, rec) => { const p = P(); if (!p[id]) p[id] = rec; return id; };
  const regSpeaker = (sp) => {
    if (!sp || !sp.legislatorId) return null;
    return put(C.legSrc(sp.legislatorId), { kind: "record", title: `${sp.name || "Member"}: member record in the clip service`, tool: "clip-api", url: `${C.base()}/v1/members/${sp.legislatorId}`, pulled_at: pulled() });
  };
  const register = (w) => {
    if (!w || !w.hearingId) return;
    const hid = w.hearingId;
    put(C.hearingSrc(hid), { kind: "record", title: `${w.hearingTitle || "Hearing"}, ${w.hearingDate || ""}: hearing record in the clip service`, tool: "clip-api window", url: w.videoUrl || `${C.base()}/v1/hearings/${hid}/window`, pulled_at: pulled() });
    (w.segments || []).forEach((s) => {
      put(C.segSrc(hid, s.idx), {
        kind: "record", title: `${w.hearingTitle || "Hearing"}: transcript segment ${s.idx} at ${Math.floor(s.startMs / 60000)}:${String(Math.floor((s.startMs % 60000) / 1000)).padStart(2, "0")}${s.timing === "estimated" ? " (word times estimated)" : ""}`,
        tool: "clip-api window", args: { hearing_id: hid, segment: s.idx }, url: w.videoUrl ? `${w.videoUrl}#t=${Math.floor(s.startMs / 1000)}` : undefined, start_ms: s.startMs, end_ms: s.endMs, pulled_at: pulled(),
      });
      regSpeaker(s.speaker);
    });
  };
  function registerMoment(mo) {
    if (!mo || !mo.hearingId) return;
    put(C.hearingSrc(mo.hearingId), { kind: "record", title: `${mo.hearingTitle || "Hearing"}, ${mo.hearingDate || ""}: hearing record in the clip service`, tool: "clip-api", url: mo.videoUrl, pulled_at: pulled() });
    put(C.momentSrc(mo.hearingId, mo.startMs), { kind: "record", title: `${mo.hearingTitle || "Hearing"}: passage at ${Math.floor(mo.startMs / 1000)} s, from the automatic transcript`, tool: "clip-api", url: mo.videoUrl ? `${mo.videoUrl}#t=${Math.floor(mo.startMs / 1000)}` : undefined, pulled_at: pulled() });
    regSpeaker(mo.speaker);
  }
  function registerRender(r) {
    if (!r || !r.id) return;
    const p = P(), id = C.renderSrc(r.id);
    p[id] = { kind: "record", title: `Your clip from ${r.hearingTitle || "the hearing"}${r.hearingDate ? ", " + r.hearingDate : ""}, made by the clip service`, tool: "clip-api render", url: r.publicUrl || undefined, pulled_at: pulled() };
    if (r.hearingId) put(C.hearingSrc(r.hearingId), { kind: "record", title: `${r.hearingTitle || "Hearing"}, ${r.hearingDate || ""}: hearing record in the clip service`, tool: "clip-api", pulled_at: pulled() });
  }
  /* a pick is a passage of the record, cited like any moment; its quote is the transcript's own words */
  function registerPicks(g) {
    if (!g || !g.hearingId) return;
    (g.picks || []).forEach((p) => {
      registerMoment({ hearingId: g.hearingId, hearingTitle: g.hearingTitle, hearingDate: g.hearingDate, startMs: p.startMs, videoUrl: p.videoUrl, speaker: p.speaker });
    });
  }
  C.registerMoment = registerMoment;

  /* ---------- the service's speaker as the app draws one ---------- */
  const TITLE = { H: "Rep.", S: "Sen." };
  const slugify = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-") || "speaker";
  C.person = (sp) => {
    if (!sp) return null;
    let p = null;
    if (sp.legislatorId) { try { p = SG.db.person(sp.legislatorId); } catch (e) { p = null; } }
    if (p) return { ...p, status: sp.status, legislatorId: sp.legislatorId };
    if (!sp.name) return { display_name: "", status: sp.status || "unidentified", legislatorId: null };
    const src = sp.legislatorId ? [C.legSrc(sp.legislatorId)] : [];
    const display = /^(Rep|Sen)\.\s/.test(sp.name) ? sp.name : `${TITLE[sp.chamber] || ""} ${sp.name}`.trim();
    const label = sp.district ? `${sp.chamber === "S" ? "Senate" : sp.chamber === "H" ? "House" : ""} District ${sp.district}`.trim() : "";
    return {
      display_name: display, name: sp.name, slug: slugify(display), district_label: label, chamber: sp.chamber,
      portrait: sp.photoUrl ? { file: sp.photoUrl, thumb: sp.photoUrl, full: sp.photoUrl, alt: `Portrait of ${display}`, src } : null,
      route: sp.legislatorId ? `#/legislator/${sp.legislatorId}` : null, src, status: sp.status, legislatorId: sp.legislatorId,
    };
  };

  /* ---------- a window as a moment the clip stage can draw ----------
     Word times stay in milliseconds into the hearing video (cut_offset_ms 0), so the stage's seek, play and ?t= link
     all read the hearing's own clock. o.base is the hearing video's start on the wall clock when known (a Watch
     pointer carries it); without it the stage prints times as time into the hearing. */
  C.toMoment = (w, o = {}) => {
    const hid = w.hearingId, words = [], segs = new Map();
    (w.segments || []).forEach((s) => {
      segs.set(s.idx, { idx: s.idx, s: s.startMs, e: s.endMs, timing: s.timing, speaker: s.speaker, source: s.sourceSpeaker || null });
      /* k: the word's key for a caption change, "<segment>:<index in the segment's words>", as the service counts them */
      (s.words || []).forEach((x, j) => {
        if (x && String(x.text || "").trim()) {
          const ws = Number(x.startMs) || 0;
          const we = x.endMs != null ? Number(x.endMs) : ws;
          words.push({ w: String(x.text).trim(), s: ws, e: we, seg: s.idx, k: `${s.idx}:${j}` });
        }
      });
    });
    words.sort((a, b) => a.s - b.s);
    /* the passage asked for, as words: the opening selection */
    const s0 = o.startMs != null ? o.startMs : (w.review && w.review.startMs), e0 = o.endMs != null ? o.endMs : (w.review && w.review.endMs);
    let a = -1, b = -1;
    words.forEach((x, i) => {
      const seg = segs.get(x.seg);
      if (seg && !(seg.s < e0 && seg.e > s0)) return;
      const mid = (x.s + x.e) / 2;
      if (mid >= s0 && mid <= e0) {
        if (a < 0) a = i;
        b = i;
      }
    });
    let navIdx = a >= 0 ? a : words.findIndex((x) => x.s >= s0);
    if (navIdx < 0) navIdx = Math.max(0, words.length - 1);
    const segOf = (i) => segs.get((words[i] || {}).seg) || null;
    const lead = (a >= 0 ? segOf(a) : [...segs.values()].find((seg) => seg.s < e0 && seg.e > s0)) || {};
    const sp = C.person(lead.speaker);
    const senate = (lead.speaker && lead.speaker.chamber === "S") || /senate/i.test(w.hearingTitle || "");
    const hearingSrc = C.hearingSrc(hid);
    const id = put(C.momentSrc(hid, s0), { kind: "record", title: `${w.hearingTitle || "Hearing"}: passage at ${Math.floor(s0 / 1000)} s, from the automatic transcript`, tool: "clip-api window", url: w.videoUrl ? `${w.videoUrl}#t=${Math.floor(s0 / 1000)}` : undefined, pulled_at: pulled() });
    return {
      id,
      live: true,
      base: o.base || 0,
      hearing_id: hid,
      hearing_title: C.title(w.hearingTitle),
      date: w.hearingDate,
      kind: w.kind,
      chamber_name: senate ? "Senate" : "House",
      cut_offset_ms: 0,
      start_ms: s0,
      words,
      segs,
      segOf,
      sel: a >= 0 ? { a, b } : null,
      navIdx,
      /* the passage exactly as asked for: a pick the member confirmed is cut at these times, so the confirmation holds */
      ask: { s: s0, e: e0, pick: !!o.pick },
      speaker: sp,
      speaker_name: sp ? sp.display_name : "",
      speaker_status: lead.speaker ? lead.speaker.status : "unidentified",
      video: w.videoUrl,
      full_hearing: { url: w.videoUrl },
      excerpt: "",
      route: o.back || "#/watch?tab=moments",
      src: [...segs.keys()].map((i) => C.segSrc(hid, i)),
      caption_src: [...segs.keys()].map((i) => C.segSrc(hid, i)),
      timing_src: [hearingSrc],
      video_src: [hearingSrc],
      hearing_ref: hearingSrc,
      speaker_src: sp && sp.src ? sp.src : [],
    };
  };
})();
