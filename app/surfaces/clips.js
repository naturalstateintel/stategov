/* The clip service's pages (core/clipapi.js), all under Watch. Clips is the feature (making and sharing a clip), not a place.
   Watch's tabs (surfaces/watch.js draws the frame and calls SG.lane.watchClips.mount):
     #/watch?tab=moments   the legislator's own picks (each asked "Is this you?"), then the moments grid under one Filter
     #/watch?tab=clips     every clip the reader has made, grouped by the day it was made
   Pages:
     /watch/member/:id     one member's moments
     /watch/m/:hearing     one moment: the speaker as the title, the player and its words, the transcript around it,
                           more moments; the record in the rail. ?s=&e= in ms into the hearing video, &back= the page it came from
     /watch/clip/:id       Your clips with that clip's row open (its frame, download, share, the public link switch)
   The old /clips (core/sg.js sends it to Watch's clips tab), /clips/mine, /clips/member/:id, /clips/m/:hearing and
   /clips/r/:id redirect to these.
   SG.lane.watchClips.mount(host, "moments" | "clips", route, {on}) draws either tab inside any host (Watch's frame does)
   A moment plays here first; "Clip this" opens the Clip stage on the live record (#/clip/live/...).
   Nothing here posts anywhere on its own. */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui, esc = SG.esc;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const C = () => SG.clipapi;
  const L = () => (SG.lane || {}).clip;
  const tag = (...xs) => { const l = ui.ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const ME = "clips_me";
  const VOL = "clip_volume"; /* the moment player's volume, 0 to 1 */
  const me = () => { const v = SG.store.get(ME, null); return v && v.id ? v : null; };

  const span = (d) => (L() ? L().span(d) : `${Math.round(d / 1000)}s`);
  const trim = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : t; };
  /* the member's own meetings are account dates (SG.ui.accountDate): a plain date in Past, so a replay never shows a second clock */
  const accountDate = (iso) => SG.ui.accountDate(iso);
  const day = (ymd) => (ymd ? accountDate(`${String(ymd).slice(0, 10)}T12:00:00-06:00`) || String(ymd) : "");
  /* the one short date (rule 49), for the chip on a poster */
  const dshort = (ymd) => { try { return ymd ? SG.time.date(`${ymd}T12:00:00-06:00`) : ""; } catch (e) { return String(ymd || ""); } };
  /* Watch's Moments and Your clips tabs: where a moment or a clip goes back to */
  const HOME = "#/watch?tab=moments", MINE = "#/watch?tab=clips";
  const clipHref = (mo, back) =>
    `#/clip/live/${encodeURIComponent(mo.hearingId)}?s=${Math.round(mo.startMs)}&e=${Math.round(mo.endMs)}&back=${encodeURIComponent(back || location.hash || HOME)}`;
  const shareHref = (mo) => `#/watch/m/${encodeURIComponent(mo.hearingId)}?s=${Math.round(mo.startMs)}&e=${Math.round(mo.endMs)}`;
  const watchHref = (mo, back) =>
    `#/watch/m/${encodeURIComponent(mo.hearingId)}?s=${Math.round(mo.startMs)}&e=${Math.round(mo.endMs)}&back=${encodeURIComponent(back || location.hash || HOME)}`;
  /* every moment a list has drawn, so the watch view paints at once; LIST is the list the reader came from (Up next) */
  const MO = new Map();
  let LIST = [];
  const moKey = (hid, s) => `${hid}:${Math.round(+s || 0)}`;
  const keepMo = (ms) => { (ms || []).forEach((m) => { if (m && m.hearingId) MO.set(moKey(m.hearingId, m.startMs), m); }); return ms || []; };

  /* ---------- the pieces ---------- */
  /* a moment as a poster: the room's still under a scrim, the words on it, the way Today shows moments */
  const still = (url, src) => (url
    ? `<span class="sg-photo cl-ph" aria-hidden="true"><img src="${esc(url)}" alt="" loading="lazy" decoding="async"${tag(src)}></span>`
    : `<span class="sg-photo cl-ph cl-ph--none" aria-hidden="true">${ui.icon("play")}</span>`);
  const momentBits = (mo) => {
    const c = C(), sp = c.person(mo.speaker) || {};
    const mid = c.momentSrc(mo.hearingId, mo.startMs), hs = c.hearingSrc(mo.hearingId);
    const d = dshort(mo.hearingDate);
    return { sp, mid, hs, dur: `<span class="cl-dur">${d ? `<span${tag(hs)}>${esc(d)}</span><span aria-hidden="true" data-ui> · </span>` : ""}<span${tag(mid)}>${esc(span(mo.endMs - mo.startMs))}</span></span>`,
      who: sp.display_name ? `<span class="cl-who"${tag(sp.src)}>${esc(sp.display_name)}</span>` : "",
      where: `<span class="cl-where"${tag(hs)}>${esc(C().title(mo.hearingTitle))}</span>` };
  };
  /* a moment as a video card: the room's still at 16:9 with its length, then the speaker, the words and where and when,
     then Play, Clip and Share, always in view. The card plays the moment (#/watch/m); Clip goes straight to the Clip
     stage, or to the upgrade on a plan without clips */
  const avatar = (sp) => (sp && sp.display_name ? ui.portrait(sp, { size: "s", alt: "", square: true, cls: "cl-vc-av" })
    : `<span class="cl-vc-av cl-vc-av--room" aria-hidden="true">${ui.icon("hearings")}</span>`);
  const acts = (mo, back, small) => {
    const sp = C().person(mo.speaker) || {};
    return L() && L().acts ? L().acts({ play: watchHref(mo, back), clip: can("clips") ? clipHref(mo, back) : "", share: shareHref(mo),
      title: sp.display_name || C().title(mo.hearingTitle), label: sp.display_name ? `Moment: ${sp.display_name}` : "Moment", small }) : "";
  };
  const videoCard = (mo, back, o = {}) => {
    const b = momentBits(mo), d = dshort(mo.hearingDate);
    const dateEl = d ? `<span${tag(b.hs)}>${esc(d)}</span>` : "";
    const lines = b.who ? `<span class="cl-vc-m">${b.who}</span><span class="cl-vc-m">${b.where}${dateEl ? `<span aria-hidden="true" data-ui> · </span>${dateEl}` : ""}</span>`
      : `<span class="cl-vc-m">${b.where}</span><span class="cl-vc-m">${dateEl || "&nbsp;"}</span>`;
    return `<li class="cl-vc-i"><a class="cl-vc" href="${esc(watchHref(mo, back))}">` +
      `<span class="cl-vc-th">${still(mo.stillUrl, b.hs)}<span class="cl-vc-play" aria-hidden="true">${ui.icon("play")}</span><span class="cl-vc-dur"${tag(b.mid)}>${esc(span(mo.endMs - mo.startMs))}</span></span>` +
      `<span class="cl-vc-b">${avatar(b.sp)}<span class="cl-vc-tx"><q class="cl-vc-t" data-quote${tag(b.mid)}>${o.hit ? hitQuote(mo.quote, o.hit, 170) : esc(trim(mo.quote, 170))}</q>` +
      `${lines}</span></span></a>${acts(mo, back, true)}</li>`;
  };
  const videoGrid = (ms, back, o = {}) => `<ol class="cl-vgrid" role="list">${keepMo(ms).map((m) => videoCard(m, back, o)).join("")}</ol>`;
  /* the cards still on their way: the same markup with no words, so nothing moves when they land */
  const ghostCard = `<li class="cl-vc-i"><span class="cl-vc cl-vc--ghost"><span class="cl-vc-th"></span><span class="cl-vc-b"><span class="cl-vc-av"></span>` +
    `<span class="cl-vc-tx"><span class="cl-vc-t">&nbsp;</span><span class="cl-vc-m">&nbsp;</span><span class="cl-vc-m">&nbsp;</span></span></span></span><span class="cl-vc-gacts"></span></li>`;
  const videoGhosts = (n) => `<ol class="cl-vgrid cl-ghosts" aria-hidden="true">${ghostCard.repeat(n)}</ol>`;
  /* the reader's newest moment leads the page, large, with the one action */
  const leadCard = (mo, back) => {
    const b = momentBits(mo);
    const cut = can("clips");
    return `<a class="cl-lead" href="${esc(cut ? clipHref(mo, back) : watchHref(mo, back))}">${still(mo.stillUrl, b.hs)}` +
      `<span class="cl-lead-top"><span class="sg-photo-cap" data-ui>Your newest moment</span>${b.dur}</span>` +
      `<span class="cl-lead-body"><q class="cl-lead-q" data-quote${tag(b.mid)}>${esc(trim(mo.quote, 220))}</q>` +
      `<span class="cl-lead-foot"><span class="cl-mo-by">${b.who}${b.where}</span>` +
      `<span class="sg-btn sg-btn--clip cl-lead-btn" data-ui>${ui.icon(cut ? "clip" : "play")}<span>${cut ? "Clip this" : "Play"}</span></span></span></span></a>`;
  };

  const sec = (key, title, body, o = {}) =>
    `<section class="cl-sec${o.cls ? " " + o.cls : ""}" data-sec="${key}" aria-label="${esc(title)}"${o.hidden ? " hidden" : ""}><header class="cl-sec-h"><h2 class="sg-sec" data-ui>${esc(title)}</h2>${o.aside || ""}</header>` +
    `<div class="cl-sec-b" data-fill="${key}">${body}</div></section>`;
  const loading = `<p class="cl-wait" data-ui>Loading…</p>`;
  const note = (text) => `<p class="cl-note" data-ui>${esc(text)}</p>`;
  const fill = (root, key, promise, draw, alive) => promise.then((r) => {
    if (!alive()) return;
    const box = root.querySelector(`[data-fill="${key}"]`);
    if (box) box.innerHTML = draw(r, box);
  }, (err) => {
    if (!alive()) return;
    const box = root.querySelector(`[data-fill="${key}"]`);
    if (box) box.innerHTML = note(C().say(err));
  });

  /* signed out, or off app.stategov.io: the one way in, as the kit's empty state on one raised card (.sg-list with one
     child). Signed out it is the sign-in button alone; the three steps it used to list explained the page, so they went */
  const gate = () => {
    const c = C();
    const cfg = window.SG_CONFIG || {};
    const appUrl = String(cfg.appUrl || "").replace(/\/+$/, "");
    if (!c || !c.available()) {
      if (cfg.edition === "community" || !appUrl) {
        return `<div class="cl-gate sg-list">${ui.empty({ icon: "clip", title: "Clip rendering is not configured", body: "Configure clipApi and authentication in config.js to render and share video clips." })}</div>`;
      }
      return `<div class="cl-gate sg-list">${ui.empty({ icon: "clip", title: "Clips require hosted service", body: "Open your configured StateGov app host to make and share clips.", action: { label: "Open StateGov", href: appUrl + "/#/watch?tab=moments", icon: "link" } })}</div>`;
    }
    return `<div class="cl-gate sg-list"><div class="sg-empty" data-ui><span class="sg-empty-i">${ui.icon("clip")}</span><p class="sg-empty-t">Clips</p>` +
      `${ui.button("Sign in to make clips", { kind: "clip", icon: "person", act: "signin" })}</div></div>`;
  };
  /* a page of its own (a member, a moment, a clip) when the reader cannot open it here: the kit's page head, then the gate */
  const gated = (root) => { root.innerHTML = ui.page({ title: "Watch", cls: "cl-pg", body: `<div class="cl">${gate()}</div>` }); };

  /* ---------- "Your moments": after each of the member's meetings, up to three picks ----------
     Who the member is: the account's own setting (the service reads it), else the member the app knows
     (SG.member), else the one the reader picked here ("Are you a member?"). A pick names nobody until the member
     answers "Is this you?" with yes; only then does it show their name and become a clip. Nothing posts. */
  /* the same question, in the same words, as Settings: one identity for the whole app (core/member.js) */
  const meCard = () =>
    `<section class="cl-sec cl-who" aria-labelledby="cl-who-h"><header class="cl-sec-h"><h2 class="sg-sec" id="cl-who-h" data-ui>Who you are</h2></header>` +
    `<div class="ob-card">${ui.settingsRow({ icon: "person", label: "Are you a legislator?", attrs: 'data-cl="who" aria-haspopup="dialog"' })}</div></section>`;
  const appMember = () => {
    let v = null;
    try { v = SG.member && typeof SG.member.id === "function" ? SG.member.id() : null; } catch (e) { v = null; }
    return v ? String(v) : null;
  };
  /* "Who you are", from here: the app's own sheet; a change redraws the page that asked */
  const pickMe = (from, done) => {
    if (SG.member && typeof SG.member.pick === "function") SG.member.pick(from, () => { SG.store.set(ME, null); done(); });
  };
  /* the members to ask the service about, best first; null asks with the account's own setting only */
  /* an older choice made on this device before Clips used the app's own setting is still read, never written */
  const candidates = () => {
    const out = [], a = appMember(), w = me();
    if (a) out.push({ id: a, from: "app" });
    if (w && w.id !== a) out.push({ id: w.id, from: "here" });
    out.push({ id: null, from: null });
    return out;
  };
  let PK = null; /* {r: the service's answer, sent: the member id the app sent, from: where it came from} */
  const loadPicks = async () => {
    const c = C();
    let last = null;
    for (const x of candidates()) {
      try { const r = await c.myMoments(x.id); return { r, sent: x.id, from: r.identity === "account" ? "account" : x.from }; } catch (e) {
        last = e;
        /* a member the service does not know: ask about the next one */
        if (!(e && e.code === "legislatorId invalid")) throw e;
      }
    }
    throw last;
  };
  const findPick = (id) => {
    for (const g of (PK && PK.r.hearings) || []) for (const p of g.picks || []) if (p.id === id) return { g, p };
    return null;
  };
  const pickRow = (g, p) => {
    const c = C(), mid = c.momentSrc(g.hearingId, p.startMs), hs = c.hearingSrc(g.hearingId);
    const yes = p.verdict === "yes";
    const sp = yes ? c.person(p.speaker) || {} : null;
    /* only the reasons that are about the member ("Your bill HB1001"), never how the pick was scored */
    const meta = [`At ${span(p.startMs)}`, ...(p.reasons || []).filter((x) => /^Your /.test(x))].join(" · ");
    const by = yes
      ? `<div class="cl-pk-yes">${ui.portrait(sp, { size: "s", alt: "" })}<span class="cl-pk-who"><span class="cl-pk-n"${tag(sp.src)}>${esc(sp.display_name || "")}</span>` +
        `<span class="cl-pk-ok" data-ui>${ui.icon("check")}<span>You said this is you</span></span></span>` +
        ui.button("Make clip", { kind: "clip", size: "s", icon: "clip", href: `${clipHref(p, HOME)}&pick=1`, cls: "cl-pk-make" }) + `</div>`
      : `<div class="cl-pk-ask"><span class="cl-pk-askq" data-ui>Is this you?</span><span class="cl-pk-acts">` +
        ui.button("Yes, it's me", { kind: "secondary", size: "s", icon: "check", attrs: `data-cl="yes" data-pk="${esc(p.id)}"` }) +
        ui.button("No", { kind: "quiet", size: "s", icon: "x", attrs: `data-cl="no" data-pk="${esc(p.id)}" aria-label="No, this is not me"` }) + `</span></div>`;
    return `<li class="cl-pk${yes ? " is-yes" : ""}" data-pk="${esc(p.id)}">` +
      `<span class="cl-pk-th">${still(p.stillUrl, hs)}<span class="cl-pk-top"><span class="cl-dur"${tag(mid)}>${esc(span(p.durationMs))}</span></span></span>` +
      `<div class="cl-pk-b"><q class="cl-pk-q" data-quote${tag(mid)}>${esc(trim(p.quote, 260))}</q>` +
      `<p class="cl-pk-m"${tag(mid)}>${esc(meta)}</p>${by}</div></li>`;
  };
  const pickGroup = (g) => {
    const hs = C().hearingSrc(g.hearingId);
    return `<section class="cl-pkg" aria-label="${esc(C().title(g.hearingTitle))}"><header class="cl-pkg-h">` +
      `<h3 class="cl-pkg-t"${tag(hs)}>${esc(C().title(g.hearingTitle))}</h3><p class="cl-pkg-d"${tag(hs)}>${esc(day(g.hearingDate))}</p></header>` +
      `<ol class="cl-pks" role="list">${(g.picks || []).map((p) => pickRow(g, p)).join("")}</ol></section>`;
  };
  /* the email of these picks, as Settings draws "Email me alerts": a row with Off and On. It shows only when the
     service says its email is on, so it never offers an email that will not come */
  const digestRow = (set) => {
    if (!(set && set.email)) return "";
    return `<div class="ob-card cl-pk-set"><div class="ib-set-lvl"><span class="ib-set-lvl-t"><span class="ib-set-lvl-n" data-ui>Email me my best moments</span>` +
      `<span class="ib-set-lvl-s" data-ui>After each meeting</span></span>` +
      ui.seg([{ value: "off", label: "Off" }, { value: "on", label: "On" }], set.digest ? "on" : "off", { name: "digest", aria: "Email me my best moments", attrs: 'data-cl="digest"' }) + `</div></div>`;
  };
  const drawPicks = (root) => {
    const box = root.querySelector('[data-fill="picks"]');
    if (!box || !PK) return;
    const r = PK.r;
    if (!r.legislatorId) { box.innerHTML = meCard(); return; }
    const gs = r.hearings || [];
    const aside = `<span class="cl-pk-aside">${PK.from === "here" ? `<button class="clip-textbtn" type="button" data-cl="notme-home" aria-haspopup="dialog" data-ui>Not you?</button>` : ""}` +
      `<a class="cl-aside" href="#/legislator/${esc(r.legislatorId)}" data-ui>See all</a></span>`;
    box.innerHTML = `<section class="cl-sec cl-picks" data-sec="picks" aria-label="Your moments"><header class="cl-sec-h"><h2 class="sg-sec" data-ui>Your moments</h2>${aside}</header>` +
      digestRow(r.settings) +
      (gs.length ? gs.map(pickGroup).join("") : note("No moments for you yet.")) +
      `</section>`;
  };
  const ghostRow = `<li class="cl-pk"><span class="cl-pk-th"></span><span class="cl-pk-b"><span class="cl-pk-q"><span class="cl-gh">&nbsp;</span><br><span class="cl-gh">&nbsp;</span></span><span class="cl-pk-m"><span class="cl-gh">&nbsp;</span></span></span></li>`;
  const picksGhost = `<div class="cl-sec cl-picks cl-picks--ghost" aria-hidden="true"><header class="cl-sec-h"><h2 class="sg-sec"><span class="cl-gh">&nbsp;</span></h2></header>` +
    `<div class="cl-pkg"><header class="cl-pkg-h"><span class="cl-pkg-t">&nbsp;</span></header><ol class="cl-pks">${ghostRow.repeat(2)}</ol></div></div>`;
  /* the service before this section existed (404): the reader's newest moment leads, as it did */
  const oldLead = (root, alive, who) => {
    const box = root.querySelector('[data-fill="picks"]');
    if (!box) return;
    if (!who) { box.innerHTML = meCard(); return; }
    box.innerHTML = `<span class="cl-lead cl-lead--ghost" aria-hidden="true"></span>`;
    fill(root, "picks", C().member(who.id), (r) => {
      const m = (r.moments || [])[0];
      return m ? leadCard(m, HOME) : `<div class="cl-lead-none">${note("No moments for you yet.")}</div>`;
    }, alive);
  };
  const picks = (root, alive) => {
    const box = root.querySelector('[data-fill="picks"]');
    if (box && !PK) box.innerHTML = picksGhost;
    return loadPicks().then((x) => { if (!alive()) return; PK = x; drawPicks(root); }, (err) => {
      if (!alive()) return;
      if (err && err.status === 404) { const a = appMember(); oldLead(root, alive, a ? { id: a } : me()); return; }
      const b = root.querySelector('[data-fill="picks"]');
      if (b) b.innerHTML = `<section class="cl-sec cl-picks" aria-label="Your moments"><header class="cl-sec-h"><h2 class="sg-sec" data-ui>Your moments</h2></header>${note(C().say(err))}</section>`;
    });
  };

  /* ---------- "Moments for you": every seat but the legislator's ----------
     A lobbyist, an organization or a reporter never speaks in the room, so "Is this you?" means nothing to them. What
     they clip is what was said about what they track: the bills they follow, the bills on their watch lists and, for an
     organization, its own name. Each of those is one search of the clip service; a bill's hits are kept to the dates
     the bill was alive, since bill numbers repeat every session. The speaker is still confirmed on the Clip stage. */
  const seatId = () => { try { return SG.lane.onboarding.current().id; } catch (e) { return null; } };
  const legislatorSeat = () => seatId() === "legislator" || !!appMember();
  const FY_SEARCHES = 8, FY_PER = 12, FY_MIX = 3, DAY = 864e5;
  const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
  const orgName = () => {
    if (seatId() !== "organization") return "";
    const n = String(((SG.account || {}).firm) || ((db0(() => SG.db.team.firm)) || {}).name || "").trim();
    return n.length >= 4 && !/@/.test(n) ? n : "";
  };
  function db0(fn) { try { return fn(); } catch (e) { return null; } }
  /* what the reader tracks, best first: followed bills, then watch-list bills, each list newest-moving first */
  const topics = () => {
    const out = [], seen = new Set();
    const Co = SG.lane && SG.lane.college, Bl = SG.lane && SG.lane.bills;
    const get = (k) => db0(() => (Co && Co.bill ? Co.bill(k) : Bl && Bl.get(k)));
    const bills = [];
    const add = (k, why, rank) => {
      const b = get(k);
      if (!b || !b.id || seen.has(b.key || b.id)) return;
      seen.add(b.key || b.id);
      const from = String(b.filed || "").slice(0, 10);
      const last = String(b.last_at || "").slice(0, 10);
      if (!from) return;
      bills.push({ kind: "bill", q: b.id, label: b.id, title: db0(() => Bl.title(b)) || b.title || "", why, rank,
        from, to: last ? ymd(SG.time.ms(`${last}T12:00:00-06:00`) + 2 * DAY) : ymd(SG.time.ms(`${from}T12:00:00-06:00`) + 200 * DAY),
        href: db0(() => (Co && Co.route ? Co.route(b.key || b.id) : Bl.route(b))) || "#/bills" });
    };
    (db0(() => SG.db.follows()) || []).filter((f) => f.type === "bill").forEach((f) => add(f.ref, "You follow it", 0));
    (db0(() => Co.lists()) || []).forEach((l) => (l.keys || []).forEach((k) => add(k, `On ${l.name}`, 1)));
    bills.sort((a, b) => a.rank - b.rank || b.to.localeCompare(a.to));
    const org = orgName();
    if (org) out.push({ kind: "org", q: org, label: org, title: "", why: "Your organization" });
    return out.concat(bills).slice(0, FY_SEARCHES);
  };
  let FY = null; /* {sig, at, groups} kept while the page is open, so coming back is instant */
  const loadForYou = async (ts) => {
    const sig = ts.map((t) => t.q).join("|");
    if (FY && FY.sig === sig && Date.now() - FY.at < 5 * 60e3) return FY.groups;
    const c = C(), used = new Set(), groups = [];
    const one = (t) => c.search(t.q).then((r) => ({ t, ms: r.moments || [] }), () => ({ t, ms: [] }));
    const res = [];
    for (let i = 0; i < ts.length; i += 4) res.push(...(await Promise.all(ts.slice(i, i + 4).map(one))));
    for (const { t, ms } of res) {
      const dated = ms.filter((m) => m && m.hearingDate && (t.kind !== "bill" || (m.hearingDate >= t.from && m.hearingDate <= t.to)));
      /* a reader should see why a moment is here: keep the ones whose words name the bill or the organization. A bill's
         moments the record ties to it without saying its number are the fallback; a name never is */
      const re = hitRe(t), said = dated.filter((m) => re.test(String(m.quote || "").replace(/\s+/g, " ")));
      const live = said.length || t.kind !== "bill" ? said : dated;
      /* a clip stops at 1:30, so longer passages only fill in when nothing shorter came back */
      const fits = live.filter((m) => m.endMs - m.startMs <= 90000);
      const keep = (fits.length ? fits : live.sort((a, b) => (a.endMs - a.startMs) - (b.endMs - b.startMs)).slice(0, 1))
        .sort((a, b) => String(b.hearingDate).localeCompare(String(a.hearingDate)) || a.startMs - b.startMs)
        .filter((m) => { const k = `${m.hearingId}:${Math.round(m.startMs / 15000)}`; if (used.has(k)) return false; used.add(k); return true; })
        .slice(0, FY_PER);
      if (keep.length) groups.push({ t, ms: keep, newest: keep[0].hearingDate, more: ms.length > keep.length });
    }
    /* the organization's own name leads; then whichever bill was talked about most recently */
    groups.sort((a, b) => (a.t.kind === "org" ? -1 : b.t.kind === "org" ? 1 : String(b.newest).localeCompare(String(a.newest))));
    FY = { sig, at: Date.now(), groups };
    return FY.groups;
  };
  /* the words that put a moment here, as people say them: "HB1001", "HB 1001", "House Bill 1001"; or the organization's name */
  const BILL_WORDS = { HB: "House Bill", SB: "Senate Bill", HJR: "House Joint Resolution", SJR: "Senate Joint Resolution", HR: "House Resolution", SR: "Senate Resolution", HCR: "House Concurrent Resolution", SCR: "Senate Concurrent Resolution" };
  const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const hitRe = (t) => {
    if (t.kind !== "bill") return new RegExp(reEsc(t.q).replace(/\s+/g, "\\s+"), "i");
    const m = /^([A-Z]+)(\d+)$/.exec(String(t.q).toUpperCase());
    if (!m) return new RegExp(reEsc(t.q), "i");
    const long = BILL_WORDS[m[1]] ? `|${BILL_WORDS[m[1]].replace(/ /g, "\\s+")}\\s+${m[2]}` : "";
    return new RegExp(`\\b(?:${m[1].split("").join("\\.?\\s?")}\\.?\\s?${m[2]}${long})\\b`, "i");
  };
  /* the quote cut so the matching words show, with those words marked; a quote with no match reads as it was said */
  const hitQuote = (text, t, n) => {
    const s = String(text || "").replace(/\s+/g, " ").trim(), re = hitRe(t), m = re.exec(s);
    let body = s, lead = "";
    /* the phone shows about four short lines, so the matching words must come early: within the first ~70 characters */
    if (m && m.index > 70 && s.length > 150) {
      const back = s.lastIndexOf(". ", Math.max(0, m.index - 2));
      const from = back > -1 && m.index - back < 70 ? back + 2 : Math.max(0, s.indexOf(" ", m.index - 45) + 1);
      body = s.slice(from); lead = from > 0 ? "…" : "";
    }
    body = trim(body, n);
    const g = new RegExp(re.source, "gi");
    let out = "", at = 0, x;
    while ((x = g.exec(body))) { out += esc(body.slice(at, x.index)) + `<mark class="cl-fy-hit">${esc(x[0])}</mark>`; at = x.index + x[0].length; if (!x[0]) g.lastIndex++; }
    return lead + out + esc(body.slice(at));
  };
  /* "For you" mixes the newest few from each topic; a topic's chip shows all it found */
  const mixFor = (gs) => {
    const out = [], seen = new Set();
    for (let i = 0; i < FY_MIX; i++) gs.forEach((g) => { const m = g.ms[i]; const k = m && moKey(m.hearingId, m.startMs); if (m && !seen.has(k)) { seen.add(k); out.push({ m, t: g.t }); } });
    return out.sort((x, y) => String(y.m.hearingDate).localeCompare(String(x.m.hearingDate)));
  };
  /* an older Clips-only member choice stops counting once the reader takes another seat (core/member.js does the same) */
  SG.on("seat", (p) => { if (p && p.seat !== "legislator") SG.store.set(ME, null); });

  /* ---------- Watch, Moments tab (#/watch?tab=moments) ----------
     The legislator's own picks lead, then the grid. One Filter control at the end of Watch's tab row holds every filter:
     Room (House or Senate), Kind (floor or committee) and About (for you, or one of the bills or the organization the
     reader tracks). What is set shows as removable chips over the grid; with nothing set there is no chip row. With About
     unset the grid is the service's own feed, a page at a time ("Show more moments"); with About set it is that topic's
     search, narrowed here by room and kind. The choice is kept on this device. */
  const GRID_N = 12;
  const FKEY = "watch_filter";
  const ROOMS = [{ value: "", label: "All" }, { value: "H", label: "House" }, { value: "S", label: "Senate" }];
  const KINDS = [{ value: "", label: "All" }, { value: "floor", label: "Floor" }, { value: "committee", label: "Committee" }];
  const filt = () => { const v = SG.store.get(FKEY, null) || {}; return { room: v.room || "", kind: v.kind || "", about: v.about || "" }; };
  const setFilt = (f) => SG.store.set(FKEY, { room: f.room || "", kind: f.kind || "", about: f.about || "" });
  /* what About offers: nothing for a legislator (their picks lead instead), else For you and each topic */
  const abouts = () => {
    if (legislatorSeat()) return [];
    const ts = topics();
    return ts.length ? [{ k: "you", label: "For you" }].concat(ts.map((t) => ({ k: `t:${t.q}`, label: t.label, t }))) : [];
  };
  const filterCount = (f) => (f.room ? 1 : 0) + (f.kind ? 1 : 0) + (f.about ? 1 : 0);
  const filterBtn = (f) => {
    const n = filterCount(f);
    return `<button class="sg-btn sg-btn--secondary sg-btn--s wt-filter" type="button" data-cl="filter" aria-haspopup="dialog"${n ? ` aria-label="Filter, ${n} set"` : ""} data-ui>` +
      `<span>Filter</span>${n ? `<span class="wt-filter-n" aria-hidden="true">${n}</span>` : ""}</button>`;
  };
  const chipX = (label, key) => `<span class="sg-chip sg-chip--on wt-chip" data-ui><span>${esc(label)}</span>` +
    `<button class="wt-chip-x" type="button" data-cl="unf" data-k="${key}" aria-label="Remove ${esc(label)}">${ui.icon("x")}</button></span>`;
  const activeHTML = (f) => {
    if (!filterCount(f)) return "";
    const ab = f.about ? abouts().find((a) => a.k === f.about) : null;
    return (f.room ? chipX(ROOMS.find((x) => x.value === f.room).label, "room") : "") +
      (f.kind ? chipX(KINDS.find((x) => x.value === f.kind).label, "kind") : "") +
      (ab ? chipX(ab.label, "about") : "") +
      `<button class="clip-textbtn wt-clear" type="button" data-cl="unf-all" data-ui>Clear</button>`;
  };
  /* the Filter panel: a popover on the desk, a sheet on the phone. Each choice applies at once */
  const filterPanel = (f) => {
    const ab = abouts();
    const group = (h, body) => `<div class="wt-f-g"><h3 class="wt-f-h" data-ui>${h}</h3>${body}</div>`;
    return `<div class="wt-f">` +
      group("Room", ui.seg(ROOMS, f.room, { name: "wt-room", aria: "Room", wide: true })) +
      group("Kind", ui.seg(KINDS, f.kind, { name: "wt-kind", aria: "Kind", wide: true })) +
      (ab.length ? group("About", `<div class="wt-f-chips">${ab.map((a) => `<button class="sg-chip${a.k === f.about ? " sg-chip--on" : ""}" type="button" data-wt-about="${esc(a.k)}" aria-pressed="${a.k === f.about}" data-ui>${esc(a.label)}</button>`).join("")}</div>`) : "") +
      `<div class="wt-f-foot"><button class="clip-textbtn" type="button" data-wt-clear data-ui${filterCount(f) ? "" : " disabled"}>Clear all</button></div></div>`;
  };
  const roomOf = (m) => {
    const ch = m && m.speaker && m.speaker.chamber;
    if (ch === "H" || ch === "S") return ch;
    return /\bsenate\b/i.test(m.hearingTitle || "") ? "S" : /\bhouse\b/i.test(m.hearingTitle || "") ? "H" : "";
  };
  const fits = (f) => (m) => (!f.room || roomOf(m) === f.room) && (!f.kind || m.kind === f.kind);
  let feedSeq = 0, feedNext = null;
  const moreBtn = (label) => ui.button(label, { kind: "secondary", attrs: 'data-cl="feed-more"' });
  const noneHTML = (f) => (filterCount(f)
    ? `<div class="cl-more">${note("No moments match these filters.")}${ui.button("Show all moments", { kind: "quiet", attrs: 'data-cl="unf-all"' })}</div>`
    : note("No moments yet."));
  /* the grid: the service's feed, a page at a time; more adds the next page under the cards already shown */
  const loadFeed = (root, alive, more) => {
    const c = C(), box = root.querySelector("[data-feed]");
    if (!c || !box) return;
    const f = filt(), slot = box.querySelector("[data-more]");
    const mine = more ? feedSeq : ++feedSeq;
    if (more) {
      if (!feedNext || !slot) return;
      slot.innerHTML = `<button class="sg-btn sg-btn--secondary" type="button" disabled data-ui><span>Loading…</span></button>`;
    } else {
      feedNext = null;
      box.innerHTML = videoGhosts(GRID_N);
    }
    c.feed({ chamber: f.room || undefined, kind: f.kind || undefined, cursor: more ? feedNext : undefined }).then((r) => {
      if (!alive() || mine !== feedSeq) return;
      const ms = r.moments || [];
      feedNext = r.nextCursor || null;
      if (!more) {
        LIST = ms;
        box.innerHTML = ms.length ? `${videoGrid(ms, HOME)}<div class="cl-more" data-more>${feedNext ? moreBtn("Show more moments") : ""}</div>` : noneHTML(f);
        return;
      }
      LIST = LIST.concat(ms);
      const ol = box.querySelector(".cl-vgrid");
      const n = ol ? ol.children.length : 0;
      if (ol) ol.insertAdjacentHTML("beforeend", keepMo(ms).map((m) => videoCard(m, HOME)).join(""));
      slot.innerHTML = feedNext ? moreBtn("Show more moments") : "";
      /* the reader's place: the first new moment takes focus, so a keyboard carries on from where the list grew */
      const first = ol && ol.children[n] && ol.children[n].querySelector("a");
      if (first) first.focus({ preventScroll: true });
    }, (err) => {
      if (!alive() || mine !== feedSeq) return;
      if (more && slot) slot.innerHTML = note(C().say(err)) + moreBtn("Try again");
      else box.innerHTML = note(C().say(err));
    });
  };
  /* About set: that topic's moments (or the For you mix), narrowed by room and kind */
  const loadAbout = (root, alive) => {
    const box = root.querySelector("[data-feed]");
    if (!box) return;
    const f = filt(), mine = ++feedSeq, ts = topics();
    box.innerHTML = videoGhosts(GRID_N);
    loadForYou(ts).then((gs) => {
      if (!alive() || mine !== feedSeq) return;
      let xs;
      if (f.about === "you") xs = mixFor(gs);
      else {
        const g = gs.find((x) => `t:${x.t.q}` === f.about);
        xs = g ? g.ms.map((m) => ({ m, t: g.t })) : [];
      }
      xs = xs.filter((x) => fits(f)(x.m));
      LIST = xs.map((x) => x.m);
      box.innerHTML = xs.length ? `<ol class="cl-vgrid" role="list">${xs.map((x) => videoCard(keepMo([x.m])[0], HOME, { hit: x.t })).join("")}</ol>`
        : f.about === "you" && !f.room && !f.kind
          ? `<div class="cl-fy-none"><p class="cl-fy-none-t" data-ui>Nothing said yet about what you follow.</p>` +
            (can("bills") ? `<div class="cl-fy-none-a">${ui.button("Find bills to follow", { kind: "secondary", size: "s", icon: "doc", href: "#/bills" })}</div>` : "") + `</div>`
          : noneHTML(f);
    }, (err) => { if (alive() && mine === feedSeq) box.innerHTML = note(C().say(err)); });
  };
  const loadGrid = (root, alive) => (filt().about ? loadAbout(root, alive) : loadFeed(root, alive, false));
  const moments = (root, alive) => {
    const c = C();
    if (!(c && c.available() && c.signedIn())) { root.innerHTML = `<div class="cl">${gate()}</div>`; return; }
    const f = filt();
    /* a topic the reader no longer tracks drops out of the filter */
    if (f.about && !abouts().some((a) => a.k === f.about)) { f.about = ""; setFilt(f); }
    const leg = legislatorSeat();
    root.innerHTML = `<div class="cl">` +
      (leg ? `<div class="cl-picks-slot" data-fill="picks"${filterCount(f) ? " hidden" : ""}>${picksGhost}</div>` : "") +
      `<section class="cl-feed" aria-label="Moments"><div class="wt-active" data-wt-active>${activeHTML(f)}</div>` +
      `<div data-feed>${videoGhosts(GRID_N)}</div></section></div>`;
    PK = null;
    if (leg) picks(root, alive);
    loadGrid(root, alive);
  };
  /* a filter changed (the panel or a chip): the chips, the button's count and the grid follow */
  const refilter = (root, alive, f) => {
    setFilt(f);
    const act = root.querySelector("[data-wt-active]");
    if (act) act.innerHTML = activeHTML(f);
    const slot = root.querySelector('[data-fill="picks"]');
    if (slot) slot.hidden = filterCount(f) > 0;
    const page = root.closest(".pg") || root;
    /* the button stays in place (an open popover hangs from it); only its count changes */
    const btn = page.querySelector('[data-cl="filter"]');
    if (btn) {
      const n = filterCount(f);
      btn.innerHTML = `<span>Filter</span>${n ? `<span class="wt-filter-n" aria-hidden="true">${n}</span>` : ""}`;
      if (n) btn.setAttribute("aria-label", `Filter, ${n} set`); else btn.removeAttribute("aria-label");
    }
    loadGrid(root, alive);
  };

  /* ---------- Your clips: every clip the reader has made, grouped by the day it was made, newest first ----------
     The service returns the whole list for the active office (no paging), so the page draws all of it. Each clip is one
     row: its frame, who, the words, where and when it was made, its status, length and layout. A row opens in place to
     the frame, Share and Download, the public link switch and the post text (detail()); a clip being made shows its step and bar
     in the row, a failed one says so with Try again. #/watch/clip/:id is this list with that row open. */
  const LAYOUT = { "1x1": "1:1", "9x16": "9:16", "16x9": "16:9" };
  const SHAPE = { "1x1": "square", "16x9": "wide" };
  const stOf = (r) => (r.status === "failed" ? "bad" : r.status === "done" ? (r.publicUrl ? "pub" : "ok") : "busy");
  const ST = { bad: "Did not finish", pub: "Public link on", ok: "Ready" };
  const stepOf = (r) => { const p = Math.round(Math.max(0, Math.min(1, r.progress || 0)) * 100); return { p, say: r.status === "queued" ? "Waiting its turn" : p < 8 ? "Cutting the video" : p < 90 ? "Drawing the captions" : "Finishing the file" }; };
  const madeAt = (r) => { try { return r.createdAt ? SG.time.clock(r.createdAt) : ""; } catch (e) { return ""; } };
  const clipRow = (r) => {
    const c = C(), rid = c.renderSrc(r.id), st = stOf(r), shape = SHAPE[r.layout] || "tall";
    const where = [c.title(r.hearingTitle), r.hearingDate ? dshort(r.hearingDate) : ""].filter(Boolean).join(", ");
    const meta = [where, madeAt(r) ? `made ${madeAt(r)}` : ""].filter(Boolean).join(" · ");
    const len = span(r.durationMs || Math.max(0, (r.endMs || 0) - (r.startMs || 0)));
    const s = st === "busy" ? stepOf(r) : null;
    const stTxt = s ? (r.status === "queued" ? "Waiting" : `Making ${s.p}%`) : ST[st];
    return `<div class="cl-row" id="clip-${esc(r.id)}" data-row="${esc(r.id)}" data-st="${st}">` +
      `<button class="cl-row-b" type="button" aria-expanded="false" data-cl="row" data-id="${esc(r.id)}">` +
      `<span class="cl-row-th" data-shape="${shape}">${r.thumbUrl ? `<img src="${esc(r.thumbUrl)}" alt="" loading="lazy" decoding="async"${tag(rid)}>` : ui.icon("clip")}` +
      `<span class="cl-row-fmt" data-ui>${esc(LAYOUT[r.layout] || "9:16")}</span><span class="cl-row-dur"${tag(rid)}>${esc(len)}</span></span>` +
      `<span class="cl-row-t"><span class="cl-row-n"${tag(rid)}>${esc(r.speakerName || "Other speaker")}</span>` +
      (r.quote ? `<q class="cl-row-q" data-quote${tag(rid)}>${esc(trim(r.quote, 200))}</q>` : "") +
      (s ? `<span class="cl-row-m" data-ui>${esc(s.say)} · ${s.p}%</span><span class="cl-row-bar" aria-hidden="true"><i style="width:${Math.max(4, s.p)}%"></i></span>`
        : meta ? `<span class="cl-row-m"${tag(rid)}>${esc(meta)}</span>` : "") + `</span>` +
      `<span class="cl-row-s"><span class="cl-row-st" data-st="${st}" data-ui>${st === "pub" ? ui.icon("link") : ""}<span>${esc(stTxt)}</span></span></span>` +
      `<span class="cl-row-chev" aria-hidden="true">${ui.icon("chev")}</span></button>` +
      (st === "bad" ? `<div class="cl-row-fail"><span data-ui>The clip could not be made</span>${r.hearingId ? ui.button("Try again", { kind: "primary", size: "s", icon: "clip", href: clipHref(r, MINE) }) : ""}</div>` : "") +
      `<div class="cl-row-ev" hidden></div></div>`;
  };
  /* the day each clip was made, on the reader's own clock (SG.ui.accountDate: "Today", "Yesterday", then the date) */
  const byDay = (rs) => {
    const out = [];
    rs.forEach((r) => {
      const k = r.createdAt ? SG.time.ymd(r.createdAt) : "";
      const last = out[out.length - 1];
      if (last && last.k === k) last.rs.push(r);
      else out.push({ k, label: (r.createdAt && accountDate(r.createdAt)) || "Date not known", rs: [r] });
    });
    return out;
  };
  const nClips = (n) => `${n} ${n === 1 ? "clip" : "clips"}`;
  const daysHTML = (rs) => byDay(rs).map((g) => `<section class="pg-sec cl-day" aria-label="${esc(g.label)}" id="cl-day-${esc(g.k || "x")}">` +
    `<div class="pg-sec-h cl-day-hd"><h2 class="sg-sec cl-day-h" data-ui>${esc(g.label)}</h2><span class="cl-day-n" data-ui>${esc(nClips(g.rs.length))}</span></div>` +
    `<div class="cl-rows">${g.rs.map(clipRow).join("")}</div></section>`).join("");
  /* the rail: where the clips being made are in the service, then a count by status */
  const mineRail = (rs) => {
    const busy = rs.filter((r) => stOf(r) === "busy");
    const n = { busy: busy.length, pub: 0, ok: 0, bad: 0 };
    rs.forEach((r) => { const s = stOf(r); if (s !== "busy") n[s] += 1; });
    const STEPS = ["Waiting its turn", "Cutting the video", "Drawing the captions", "Finishing the file"];
    const making = busy.length ? ui.panel({ title: "Being made", cls: "cl-rail-p", body: busy.map((r) => {
      const s = stepOf(r), at = STEPS.indexOf(s.say);
      return `<p class="cl-rail-now"><span class="cl-rail-now-t">${esc(r.speakerName || "Other speaker")}, ${esc(span(r.durationMs || Math.max(0, (r.endMs || 0) - (r.startMs || 0))))}</span>` +
        `<span class="cl-rail-now-s" data-ui>${esc(s.say)} · ${s.p}%</span></p>` +
        `<ol class="cl-path" role="list">${STEPS.map((x, i) => `<li class="${i < at ? "is-done" : i === at ? "is-here" : ""}"><span class="cl-pip" aria-hidden="true"></span><span data-ui>${esc(x)}</span></li>`).join("")}</ol>`;
    }).join("") }) : "";
    const rows = [["busy", "Making"], ["pub", "Public link on"], ["ok", "Ready"], ["bad", "Did not finish"]].filter(([k]) => n[k])
      .map(([k, l]) => `<dt data-ui>${esc(l)}</dt><dd data-ui>${n[k]}</dd>`).join("");
    return making + ui.panel({ title: "By status", cls: "cl-rail-p", body: `<dl class="cl-facts">${rows}</dl>` });
  };
  /* W106D: find a clip by who spoke, what was said or the hearing; narrow by status. Shown once there are enough clips
     to need it */
  const FILTS = [{ value: "all", label: "All" }, { value: "ok", label: "Ready" }, { value: "pub", label: "Public link on" }, { value: "busy", label: "In progress" }, { value: "bad", label: "Did not finish" }];
  const hay = (r) => [r.speakerName, r.quote, r.hearingTitle, r.hearingDate, LAYOUT[r.layout]].filter(Boolean).join(" ").toLowerCase();
  const mineTools = (v, rs) => {
    const have = new Set(rs.map(stOf));
    const opts = FILTS.filter((f) => f.value === "all" || have.has(f.value) || f.value === v.st);
    return `<div class="cl-tools"><label class="cl-q-w">${ui.icon("search", "cl-q-i")}<input class="cl-q" type="search" data-cl-q placeholder="Search your clips" aria-label="Search your clips" autocomplete="off" value="${esc(v.q)}"></label>` +
      (opts.length > 2 ? ui.seg(opts, v.st, { name: "cl-st", aria: "Status", attrs: "data-cl-st" }) : "") + `</div>`;
  };
  /* o.page: the standalone page (#/watch/clip/:id) draws the frame, the counts and the rail; on Watch the list sits in its section */
  const mine = (root, alive, onCleanup, o = {}) => {
    const c = C();
    if (!(c && c.available() && c.signedIn())) { if (o.page) gated(root); else root.innerHTML = `<div class="cl">${gate()}</div>`; return; }
    const body = `<div class="cl cl--mine" data-fill="mine"><p class="cl-wait" data-ui>Loading…</p></div>`;
    root.innerHTML = o.page ? ui.page({ title: "Your clips", cls: "cl-pg cl-mine-pg", kicker: `<span class="pg-kick-n" data-ui>Watch</span>`, body,
      actions: ui.button("New clip", { kind: "secondary", icon: "clip", href: "#/watch" }) }) : body;
    if (o.page && SG.shell && SG.shell.back) SG.shell.back(MINE);
    let rs = [], view = { q: "", st: "all" }, timer = 0;
    const opened = new Map();
    const close = (id) => { const x = opened.get(id); if (x) { x.forEach((f) => { try { f(); } catch (e) { /* gone */ } }); opened.delete(id); } };
    onCleanup(() => { clearTimeout(timer); [...opened.keys()].forEach(close); });
    const box = () => root.querySelector('[data-fill="mine"]');
    const shown = () => { const w = view.q.trim().toLowerCase().split(/\s+/).filter(Boolean); return rs.filter((r) => (view.st === "all" || stOf(r) === view.st) && w.every((t) => hay(r).includes(t))); };
    const head = () => {
      if (!o.page) return;
      const k = root.querySelector(".pg-kick");
      const pubN = rs.filter((x) => stOf(x) === "pub").length;
      if (k && rs.length) k.innerHTML = `<span class="pg-kick-n" data-ui>Watch</span><span class="pg-kick-i" data-ui>${esc(nClips(rs.length))}</span>` +
        (pubN ? `<span class="pg-kick-i" data-ui>${pubN} public ${pubN === 1 ? "link" : "links"} on</span>` : "");
      if (SG.shell && SG.shell.rail) SG.shell.rail(rs.length ? mineRail(rs) : "");
    };
    const listHTML = () => {
      const hit = shown();
      if (hit.length) return daysHTML(hit);
      return `<div class="cl-none">${ui.empty({ icon: "search", title: "Nothing matches", body: view.q ? `No clip matches “${view.q}”.` : "No clip has this status.", action: { label: "Show every clip", attrs: 'data-cl="clear"' } })}</div>`;
    };
    /* a row that is open keeps its node (its video may be playing): the list is redrawn only where it changed */
    const paintList = () => {
      const el = box() && box().querySelector("[data-cl-list]");
      if (!el) return;
      const keep = new Map([...opened.keys()].map((id) => [id, el.querySelector(`.cl-row[data-row="${CSS.escape(id)}"]`)]).filter(([, n]) => n));
      el.innerHTML = listHTML();
      keep.forEach((node, id) => {
        const fresh = el.querySelector(`.cl-row[data-row="${CSS.escape(id)}"]`);
        if (fresh) fresh.replaceWith(node); else close(id);
      });
    };
    const paint = () => {
      const b = box();
      if (!b) return;
      head();
      if (!rs.length) { b.innerHTML = ui.empty({ icon: "clip", title: "Your clips land here", body: "Open a moment and pick the words.", action: { label: "Find a moment", href: "#/watch", icon: "clip" } }); return; }
      b.innerHTML = (rs.length > 3 ? mineTools(view, rs) : "") + `<div class="cl-days" data-cl-list>${listHTML()}</div>`;
    };
    /* W106D: a clip still being made moves on its own: the list asks again every few seconds until none is busy, and a
       row's step, bar and status change in place */
    const sorted = (list) => (list || []).slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const watch = () => {
      clearTimeout(timer);
      if (!rs.some((r) => stOf(r) === "busy")) return;
      timer = setTimeout(() => {
        if (!alive()) return;
        if (document.hidden) { watch(); return; }
        c.mine().then((r) => {
          if (!alive()) return;
          const next = sorted(r.renders), was = JSON.stringify(rs.map((x) => [x.id, x.status, Math.round((x.progress || 0) * 100), x.publicUrl || ""]));
          rs = next;
          if (JSON.stringify(rs.map((x) => [x.id, x.status, Math.round((x.progress || 0) * 100), x.publicUrl || ""])) !== was) { head(); paintList(); }
          watch();
        }, () => { if (alive()) watch(); });
      }, 4000);
    };
    const toggle = (id, scroll) => {
      const row = root.querySelector(`.cl-row[data-row="${CSS.escape(id)}"]`);
      if (!row) return;
      const b = row.querySelector(".cl-row-b"), ev = row.querySelector(".cl-row-ev");
      const on = b.getAttribute("aria-expanded") !== "true";
      b.setAttribute("aria-expanded", String(on));
      row.classList.toggle("is-open", on);
      ev.hidden = !on;
      if (on) {
        const offs = [];
        opened.set(id, offs);
        detail(ev, id, alive, (f) => offs.push(f), {
          changed: (x) => { const i = rs.findIndex((y) => y.id === x.id); if (i >= 0) rs[i] = { ...rs[i], ...x }; head(); },
          removed: (rid) => { close(rid); rs = rs.filter((y) => y.id !== rid); paint(); },
        });
      } else { close(id); ev.innerHTML = ""; }
      if (o.page && on) { try { history.replaceState(history.state, "", `#/watch/clip/${encodeURIComponent(id)}`); } catch (e) { /* file:// */ } }
      if (on && scroll) requestAnimationFrame(() => row.scrollIntoView({ block: "start", behavior: "auto" }));
    };
    let qt = 0;
    root.addEventListener("input", (e) => {
      if (!e.target || !e.target.hasAttribute || !e.target.hasAttribute("data-cl-q")) return;
      view.q = e.target.value;
      clearTimeout(qt);
      qt = setTimeout(() => { if (alive()) paintList(); }, 90);
    });
    root.addEventListener("click", (e) => {
      const t = e.target && e.target.closest ? e.target : null;
      if (!t) return;
      const b = t.closest('[data-cl="row"]');
      if (b && root.contains(b)) { e.preventDefault(); toggle(b.getAttribute("data-id")); return; }
      const f = t.closest("[data-cl-st]");
      if (f && root.contains(f)) {
        e.preventDefault();
        view.st = f.getAttribute("data-val") || "all";
        root.querySelectorAll("[data-cl-st]").forEach((x) => x.setAttribute("aria-pressed", String(x === f)));
        paintList();
        return;
      }
      if (t.closest('[data-cl="clear"]')) { e.preventDefault(); view = { q: "", st: "all" }; paint(); const q = root.querySelector("[data-cl-q]"); if (q) q.focus(); }
    });
    c.mine().then((r) => {
      if (!alive()) return;
      rs = sorted(r.renders);
      paint();
      if (o.open) setTimeout(() => { if (alive()) toggle(o.open, true); }, 0);
      watch();
    }, (err) => { if (alive() && box()) box().innerHTML = note(c.say(err)); });
  };

  /* ---------- #/watch/member/:id ---------- */
  const member = (root, id, alive) => {
    const c = C();
    if (!(c && c.available() && c.signedIn())) { gated(root); return; }
    root.innerHTML = `<div class="cl"><div data-fill="member"><span class="cl-mhead cl-mhead--ghost" aria-hidden="true"></span>${videoGhosts(8)}</div></div>`;
    fill(root, "member", c.member(id), (r) => {
      const x = r.member || {}, p = c.person(x) || {};
      const mine = (appMember() || (me() || {}).id) === x.legislatorId;
      const ms = r.moments || [];
      const back = `#/watch/member/${x.legislatorId}`;
      /* the kit's head, as the member page draws it: a square portrait beside the kicker (seat, district, count) and the plain name */
      const seat = p.role_title || (p.chamber === "S" ? "Senator" : p.chamber === "H" ? "Representative" : "");
      const kick = [seat ? `<span class="pg-kick-n"${tag(p.src)}>${esc(seat)}</span>` : "",
        p.district_label ? `<span class="${seat ? "pg-kick-i" : "pg-kick-n"}"${tag(p.src)}>${esc(p.district_label)}</span>` : "",
        ms.length ? `<span class="pg-kick-i"${tag(ms.map((m) => c.momentSrc(m.hearingId, m.startMs)))}>${esc(`${ms.length} ${ms.length === 1 ? "moment" : "moments"}`)}</span>` : ""].join("");
      return `<header class="cl-mhead">${ui.portrait(p, { size: "l", square: true, alt: "" })}<div class="cl-mh">` +
        (kick ? `<p class="pg-kick">${kick}</p>` : "") +
        `<h1 class="pg-title" data-head="content"${tag(p.src)}>${esc(p.display_name || x.name || "")}</h1>` +
        `</div></header>` +
        (ms.length ? sec("moments", "Moments", (LIST = ms, videoGrid(ms, back))) : note("No moments in the record yet."));
    }, alive);
  };

  /* ---------- #/watch/m/:hearing?s=&e=: one moment, played ----------
     The way a video site plays one video: the room's own recording at 16:9 with its controls on it, the words as the
     title, who said them beside the one action (Clip this), the passage's words lighting up as they are said, and the
     rest of the list the reader came from beside it (under it on a phone). It starts at once with sound when the
     browser lets it, and stops at the passage's last second. */
  const reduceMotion = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
  const mmss = (ms) => { const t = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
  const nextRow = (mo, back, cur) => {
    const b = momentBits(mo);
    return `<li class="cl-nx-i"><a class="sg-list-i cl-nx${cur ? " is-cur" : ""}" href="${esc(watchHref(mo, back))}"${cur ? ' aria-current="true"' : ""}>` +
      `<span class="cl-vc-th cl-nx-th">${still(mo.stillUrl, b.hs)}<span class="cl-vc-dur"${tag(b.mid)}>${esc(span(mo.endMs - mo.startMs))}</span></span>` +
      `<span class="cl-nx-tx"><q class="cl-nx-t" data-quote${tag(b.mid)}>${esc(trim(mo.quote, 120))}</q>` +
      `<span class="cl-vc-m">${b.who || b.where}</span><span class="cl-vc-m">${b.who ? b.where : ""}</span></span></a></li>`;
  };
  const watchOne = (root, hid, q, alive, onCleanup) => {
    const c = C();
    if (!(c && c.available() && c.signedIn())) { gated(root); return; }
    const s0 = Math.max(0, +q.s || 0), e0 = Math.max(s0 + 1000, +q.e || s0 + 30000);
    const back = q.back && /^#\//.test(q.back) ? q.back : HOME;
    let mo = MO.get(moKey(hid, s0)) || { hearingId: hid, startMs: s0, endMs: e0 };
    const self = watchHref(mo, back);
    const P = { v: null, raf: 0, words: [], spans: [], wi: -1, dur: e0 - s0, drag: false, done: false };
    /* the head: the speaker's name as the title (the hearing's when no one is named), the room, day and length over it,
       who and where beside the actions */
    const head1 = () => {
      const b = momentBits(mo), d = mo.hearingDate ? day(mo.hearingDate) : "";
      const name = b.sp.display_name || c.title(mo.hearingTitle) || "Moment";
      const t = root.querySelector("[data-w-title]");
      if (t) t.innerHTML = b.sp.display_name ? `<span${tag(b.sp.src)}>${esc(name)}</span>` : `<span${tag(b.hs)}>${esc(name)}</span>`;
      const k = root.querySelector(".pg-kick");
      if (k) k.innerHTML = [c.title(mo.hearingTitle) ? `<span class="pg-kick-n"${tag(b.hs)}>${esc(c.title(mo.hearingTitle))}</span>` : `<span class="pg-kick-n" data-ui>Moment</span>`,
        d ? `<span class="pg-kick-i"${tag(b.hs)}>${esc(d)}</span>` : "",
        `<span class="pg-kick-i"${tag(c.momentSrc(hid, s0))}>${esc(span(e0 - s0))}</span>`].join("");
      /* the title already names the speaker: beside the portrait, the seat (a link to the member), then the room and day */
      const ch = root.querySelector("[data-w-ch]");
      const seat = b.sp.district_label || (b.sp.display_name ? "" : c.title(mo.hearingTitle));
      const where = [c.title(mo.hearingTitle), d].filter(Boolean).join(", ");
      if (ch) ch.innerHTML = `${avatar(b.sp)}<span class="cl-w-who">` +
        (seat ? (b.sp.route && allow(b.sp.route) ? `<a class="cl-w-name" href="${esc(b.sp.route)}"${tag(b.sp.src)}>${esc(seat)}</a>` : `<span class="cl-w-name"${tag(b.sp.src)}>${esc(seat)}</span>`) : "") +
        (where ? `<span class="cl-w-seat"${tag(b.hs)}>${esc(where)}</span>` : "") + `</span>`;
      const poster = root.querySelector("[data-w-poster]");
      if (poster && mo.stillUrl && !poster.getAttribute("src")) poster.setAttribute("src", mo.stillUrl);
      paintRail();
    };
    /* the rail: the record of this moment, all from the service */
    const paintRail = () => {
      if (!(SG.shell && SG.shell.rail)) return;
      const b = momentBits(mo), d = mo.hearingDate ? day(mo.hearingDate) : "";
      const row = (k, v, src) => (v ? `<dt data-ui>${esc(k)}</dt><dd${tag(src)}>${esc(v)}</dd>` : "");
      SG.shell.rail(ui.panel({ title: "The record", cls: "cl-rail-p", body: `<dl class="cl-facts cl-facts--rec">` +
        row("Hearing", c.title(mo.hearingTitle), b.hs) + row("Day", d, b.hs) + row("Speaker", b.sp.display_name, b.sp.src) +
        row("In the hearing", mmss(s0), b.mid) + row("Length", span(e0 - s0), b.mid) + `</dl>` }));
    };
    const wordsHTML = () => P.words.length
      ? `<p class="cl-w-words" data-verbatim${tag(c.momentSrc(hid, s0))}>${P.words.map((w, i) => `<span class="cl-w-w" data-i="${i}">${esc(w.w)}</span>`).join(" ")}</p>`
      : mo.quote ? `<p class="cl-w-words" data-verbatim${tag(c.momentSrc(hid, s0))}>${esc(mo.quote)}</p>` : "";
    const paintDesc = () => {
      const box = root.querySelector("[data-w-desc]");
      if (!box) return;
      box.innerHTML = `${wordsHTML()}<p class="cl-w-meta"><span${tag(c.momentSrc(hid, s0))}>${esc(span(e0 - s0))}</span><span aria-hidden="true" data-ui> · </span>` +
        `<span${tag(c.hearingSrc(hid))}>At ${esc(mmss(s0))} in the hearing</span></p>`;
      P.spans = [...box.querySelectorAll(".cl-w-w")];
      P.wi = -1;
    };
    /* In context: the transcript around the moment, one line per turn, the moment's own lines marked from start to end */
    const PAD = 30000;
    const paintContext = (segs) => {
      const box = root.querySelector("[data-w-ctx]");
      if (!box) return;
      const ls = (segs || []).filter((sg) => (sg.words || []).some((x) => String(x.text || "").trim()));
      box.closest(".cl-ctx").hidden = !ls.length;
      jumpTo();
      if (!ls.length) return;
      let started = false, ended = false;
      box.innerHTML = `<div class="cl-tx">` + ls.map((sg) => {
        const ws = (sg.words || []).filter((x) => String(x.text || "").trim());
        const inside = sg.endMs > s0 && sg.startMs < e0;
        const p = c.person(sg.speaker) || {};
        const who = p.display_name || (sg.speaker && sg.speaker.name) || "";
        const words = ws.map((x) => `<span class="${x.startMs >= s0 - 50 && x.startMs < e0 ? "cl-tx-in" : "cl-tx-out"}">${esc(String(x.text).trim())}</span>`).join(" ");
        const mkS = inside && !started && sg.startMs <= s0 + 50 ? (started = true, `<span class="cl-tx-mk" data-ui>Start of this moment</span>`) : "";
        const mkE = inside && !ended && sg.endMs >= e0 - 50 ? (ended = true, `<span class="cl-tx-mk" data-ui>End of this moment</span>`) : "";
        return `<div class="cl-tx-l${inside ? " is-this" : ""}"><span class="cl-tx-t" data-ui>${esc(mmss(sg.startMs))}</span><div>` +
          (who ? `<span class="cl-tx-by"${tag(p.src)}>${esc(who)}</span>` : "") + mkS + `<p class="cl-tx-p" data-verbatim${tag(c.momentSrc(hid, sg.startMs))}>${words}</p>` + mkE + `</div></div>`;
      }).join("") + `</div>`;
    };
    const paintNext = () => {
      const box = root.querySelector("[data-w-next]");
      if (!box) return;
      const ms = LIST.length ? LIST : [];
      const cur = moKey(hid, s0);
      box.innerHTML = ms.length ? `<ol class="sg-list cl-nxl" role="list">${ms.map((m) => nextRow(m, back, moKey(m.hearingId, m.startMs) === cur)).join("")}</ol>` : "";
      box.closest("[data-w-rail]").hidden = !ms.length;
      jumpTo();
    };
    /* the jump bar names only the sections that are showing */
    const jumpTo = () => root.querySelectorAll(".cl-jump > a").forEach((a) => { const x = root.querySelector(a.getAttribute("href")); a.hidden = !!(x && x.hidden); });
    const player = `<div class="cl-player is-idle" data-player>` +
        `<img class="cl-player-poster" data-w-poster alt="">` +
        `<video class="cl-player-v" playsinline preload="metadata" aria-label="This moment"></video>` +
        `<button class="cl-player-big" type="button" data-w="play" aria-label="Play">${ui.icon("play")}</button>` +
        `<div class="cl-player-bar">` +
          `<input class="cl-player-r" type="range" min="0" max="${Math.round(e0 - s0)}" step="100" value="0" data-w-scrub aria-label="Position in this moment">` +
          `<div class="cl-player-row"><button class="cl-player-b" type="button" data-w="play" aria-label="Play">${ui.icon("play")}</button>` +
          `<span class="cl-player-time" data-ui><span data-w-pos>0:00</span> / ${esc(mmss(e0 - s0))}</span>` +
          `<button class="cl-player-b cl-player-snd" type="button" data-w="sound" aria-pressed="true" aria-label="Sound"><span class="cl-snd-on">${ui.icon("sound")}</span><span class="cl-snd-off">${ui.icon("mute")}</span></button>` +
          `<input class="cl-player-vol" type="range" min="0" max="100" step="5" value="100" data-w-vol aria-label="Volume"></div>` +
        `</div></div>`;
    root.innerHTML = ui.page({ title: "Moment", cls: "cl-pg cl-mo-pg", kicker: `<span class="pg-kick-n" data-ui>Moment</span>`, titleAttrs: "data-w-title",
      body: `<div class="cl cl--watch cl-mo">` +
        `<div class="cl-w-row cl-mo-by"><div class="cl-w-ch" data-w-ch></div><div class="cl-w-acts">` +
          ui.button("Clip this", { kind: "primary", icon: "clip", href: clipHref(mo, self), cls: "cl-w-clip" }) +
          ui.button("Copy link", { kind: "secondary", icon: "link", attrs: 'data-w="copy"' }) +
        `</div></div>` +
        `<nav class="cl-jump" aria-label="On this page"><a href="#cl-said" data-ui>What was said</a><a href="#cl-ctx" data-ui hidden>In context</a><a href="#cl-more" data-ui hidden>More moments</a></nav>` +
        `<section class="cl-said" id="cl-said" aria-label="What was said">${player}<div class="cl-w-desc" data-w-desc></div></section>` +
        `<section class="pg-sec cl-ctx" id="cl-ctx" aria-label="In context" hidden><div class="pg-sec-h"><h2 class="sg-sec" data-ui>In context</h2></div><div data-w-ctx></div></section>` +
        `<section class="pg-sec cl-w-rail" id="cl-more" data-w-rail aria-label="More moments" hidden><div class="pg-sec-h"><h2 class="sg-sec" data-ui>More moments</h2></div><div data-w-next></div></section>` +
      `</div>` });
    if (SG.shell && SG.shell.back) SG.shell.back(back);
    head1(); paintDesc(); paintNext();
    const el = root.querySelector("[data-player]"), v = el.querySelector("video");
    const scrub = el.querySelector("[data-w-scrub]"), pos = el.querySelector("[data-w-pos]");
    P.v = v;
    const label = (playing) => el.querySelectorAll('[data-w="play"]').forEach((b) => { b.setAttribute("aria-label", playing ? "Pause" : P.done ? "Play again" : "Play"); if (b.classList.contains("cl-player-b")) b.innerHTML = ui.icon(playing ? "pause" : P.done ? "again" : "play"); });
    const sync = () => {
      const at = Math.max(0, v.currentTime * 1000 - s0);
      if (v.currentTime * 1000 >= e0 && !v.paused) { P.done = true; v.pause(); }
      if (!P.drag) { scrub.value = String(Math.round(Math.min(at, P.dur))); scrub.style.setProperty("--at", `${Math.min(100, at / P.dur * 100).toFixed(2)}%`); pos.textContent = mmss(Math.min(at, P.dur)); }
      if (P.spans.length) {
        let wi = -1;
        const t = v.currentTime * 1000;
        for (let i = 0; i < P.words.length; i++) { if (P.words[i].s <= t) wi = i; else break; }
        if (wi !== P.wi) { P.spans.forEach((sp, i) => sp.classList.toggle("is-said", i <= wi)); P.wi = wi; }
      }
    };
    const loop = () => { cancelAnimationFrame(P.raf); const step = () => { P.raf = requestAnimationFrame(step); sync(); }; P.raf = requestAnimationFrame(step); };
    const setSound = (on) => { v.muted = !on; el.querySelector('[data-w="sound"]').setAttribute("aria-pressed", String(on)); el.classList.toggle("is-muted", !on); };
    /* the volume is the reader's, kept from moment to moment; at zero the player reads as muted */
    const vol = el.querySelector("[data-w-vol]");
    const setVol = (x, keep) => {
      const n = Math.max(0, Math.min(1, Math.round(x * 20) / 20));
      v.volume = n;
      vol.value = String(Math.round(n * 100));
      vol.setAttribute("aria-valuetext", `${Math.round(n * 100)}%`);
      vol.style.setProperty("--at", `${n * 100}%`);
      if (n > 0 && v.muted) setSound(true); else if (n === 0 && !v.muted) setSound(false);
      if (keep) SG.store.set(VOL, n);
    };
    setVol(+SG.store.get(VOL, 1) || 0, false);
    if (!v.volume) setSound(false);
    vol.addEventListener("input", () => setVol((+vol.value || 0) / 100, true));
    const go = (atMs) => {
      if (!mo.videoUrl) return;
      if (!v.getAttribute("src")) v.src = `${mo.videoUrl}#t=${(s0 / 1000).toFixed(2)}`;
      const at = atMs != null ? atMs : P.done ? 0 : null;
      if (at != null) { try { v.currentTime = (s0 + at) / 1000; } catch (e) { /* not seekable yet */ } P.done = false; }
      el.classList.remove("is-idle");
      const p = v.play();
      if (p && p.catch) p.catch(() => { if (!v.muted) { setSound(false); v.play().catch(() => { el.classList.add("is-idle"); }); } else el.classList.add("is-idle"); });
    };
    const toggle = () => { if (!v.getAttribute("src") || v.paused || P.done) go(); else v.pause(); };
    v.addEventListener("loadedmetadata", () => { if (Math.abs(v.currentTime * 1000 - s0) > 400) { try { v.currentTime = s0 / 1000; } catch (e) { /* later */ } } });
    v.addEventListener("playing", () => { el.classList.add("is-playing"); el.classList.remove("is-paused"); label(true); loop(); });
    v.addEventListener("pause", () => { el.classList.remove("is-playing"); el.classList.add("is-paused"); label(false); cancelAnimationFrame(P.raf); sync(); });
    v.addEventListener("error", () => { el.classList.add("is-idle", "is-broken"); });
    scrub.addEventListener("input", () => { P.drag = true; const at = +scrub.value || 0; scrub.style.setProperty("--at", `${(at / P.dur * 100).toFixed(2)}%`); pos.textContent = mmss(at); });
    scrub.addEventListener("change", () => { P.drag = false; go(+scrub.value || 0); });
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-w]");
      if (b) { const k = b.getAttribute("data-w"); if (k === "play") toggle(); else if (k === "sound") { if (v.muted && !v.volume) setVol(0.5, true); else setSound(v.muted); } return; }
      if (e.target === v || e.target.closest(".cl-player-poster")) toggle();
    });
    const onKey = (e) => {
      if (!alive() || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || "") || (e.target && e.target.isContentEditable)) return;
      if (e.key === "k" || (e.key === " " && !(e.target.closest && e.target.closest("button, a")))) { e.preventDefault(); toggle(); }
      else if (e.key === "m") { e.preventDefault(); if (v.muted && !v.volume) setVol(0.5, true); else setSound(v.muted); }
    };
    window.addEventListener("keydown", onKey);
    onCleanup(() => { cancelAnimationFrame(P.raf); window.removeEventListener("keydown", onKey); try { v.pause(); v.removeAttribute("src"); v.load(); } catch (e) { /* gone */ } });
    root.addEventListener("click", (e) => {
      /* the hash is the route: a jump scrolls to its section and leaves the address alone */
      const j = e.target.closest && e.target.closest(".cl-jump > a");
      if (j) { e.preventDefault(); const x = root.querySelector(j.getAttribute("href")); if (x) x.scrollIntoView({ block: "start", behavior: reduceMotion() ? "auto" : "smooth" }); return; }
      const b = e.target.closest && e.target.closest('[data-w="copy"]');
      if (!b) return;
      const url = `${location.origin}${location.pathname}#/watch/m/${encodeURIComponent(hid)}?s=${Math.round(s0)}&e=${Math.round(e0)}`;
      (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(url).then(() => true, () => false) : Promise.resolve(false))
        .then((ok) => ui.toast(ok ? "Link copied" : "Copy is blocked in this browser", { icon: "check", from: b }));
    });
    /* the passage's own words and speaker from the record; a moment opened from a link learns its title and video here */
    c.window(hid, Math.max(0, s0 - PAD), e0 + PAD).then((w) => {
      if (!alive()) return;
      paintContext(w.segments);
      const ws = [];
      (w.segments || []).forEach((sg) => (sg.words || []).forEach((x) => { if (x && String(x.text || "").trim() && x.startMs >= s0 - 50 && x.startMs < e0) ws.push({ w: String(x.text).trim(), s: x.startMs }); }));
      ws.sort((a, b) => a.s - b.s);
      const lead = (w.segments || []).find((sg) => sg.endMs > s0) || {};
      mo = { ...mo, hearingTitle: mo.hearingTitle || w.hearingTitle, hearingDate: mo.hearingDate || w.hearingDate, videoUrl: mo.videoUrl || w.videoUrl,
        speaker: mo.speaker || lead.speaker || null, quote: mo.quote || ws.map((x) => x.w).join(" ") };
      P.words = ws;
      head1(); paintDesc();
      if (!v.getAttribute("src") && !el.dataset.started) { el.dataset.started = "1"; go(); }
    }, () => { if (alive() && mo.videoUrl && !el.dataset.started) { el.dataset.started = "1"; go(); } });
    /* a moment the app already has plays now, with sound when the browser allows */
    if (mo.videoUrl) { el.dataset.started = "1"; go(); }
    if (!LIST.length) c.feed().then((r) => { if (!alive() || LIST.length) return; LIST = keepMo((r.moments || []).slice(0, GRID_N)); paintNext(); }, () => {});
  };

  /* ---------- one of the reader's clips, open in its row on Your clips ----------
     The frame beside what the reader does with it: Download, Share, the public link switch and the post text
     (ui.clipReady, the same block the studio shows). W106D: the MP4 is fetched only when the reader plays, downloads or
     shares the file; opening a row to copy a link costs one status call, not the whole video. Its frame keeps the clip's
     own shape (9:16, 16:9 or 1:1). o.changed(render) and o.removed(id) tell the list. */
  const detail = (root, id, alive, onCleanup, o = {}) => {
    const c = C(), K = L();
    let r = null, pub = null, pubBusy = false, pubErr = "", mp4 = null, mp4Url = "", fileP = null, polling = null, playing = false;
    const toast = (text, from) => ui.toast(text, { icon: "check", from });
    const desk = () => (SG.shell && SG.shell.isDesk ? SG.shell.isDesk(root) : window.innerWidth >= 1024);
    const post = () => [r.quote ? `“${r.quote}”` : "", r.shareText || "", pub && pub.publicUrl ? pub.publicUrl : ""].filter(Boolean).join("\n");
    const fname = () => `clip-${String(r.speakerName || "hearing").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "hearing"}-${r.hearingDate || ""}.mp4`;
    const drop = () => { if (mp4Url) { try { URL.revokeObjectURL(mp4Url); } catch (e) { /* gone */ } } mp4Url = ""; mp4 = null; fileP = null; };
    onCleanup(() => { drop(); if (polling) { try { polling.abort(); } catch (e) { /* done */ } } });
    const frame = () => {
      const v = root.querySelector("[data-mp4]");
      if (!v || !r) return;
      v.setAttribute("data-shape", K.shapeOf(r.layout));
      if (mp4Url) {
        if (!v.querySelector("video")) v.innerHTML = `<video class="cl-v" src="${esc(mp4Url)}" controls playsinline preload="metadata" aria-label="Your clip"></video>`;
        return;
      }
      const img = r.thumbUrl ? `<img class="cl-v" src="${esc(r.thumbUrl)}" alt=""${tag(c.renderSrc(r.id))}>` : "";
      v.innerHTML = r.status === "done"
        ? `<button class="cl-done-play" type="button" data-clip="play" aria-label="Play your clip"${playing ? ' aria-busy="true" disabled' : ""}>${img}<span class="cl-done-pi" aria-hidden="true">${ui.icon("play")}</span></button>`
        : img;
    };
    const draw = () => {
      if (!r) return;
      const box = root.querySelector("[data-ready]");
      if (box) box.innerHTML = ui.clipReady(r, { pub, publishing: pubBusy, pubError: pubErr, post: post() }) +
        (c.canRemove() && r.status !== "queued" && r.status !== "rendering" ? `<p class="cl-del">${ui.button("Delete clip", { kind: "quiet", size: "s", icon: "x", attrs: 'data-clip="delete"' })}</p>` : "");
      frame();
    };
    const getFile = () => fileP || (fileP = c.file(r.id).then((blob) => {
      if (!alive()) return false;
      if (mp4Url) { try { URL.revokeObjectURL(mp4Url); } catch (e) { /* gone */ } }
      mp4Url = URL.createObjectURL(blob);
      try { mp4 = new File([blob], fname(), { type: "video/mp4" }); } catch (e) { mp4 = null; }
      return true;
    }, (err) => { fileP = null; throw err; }));
    /* resolves to the public link, or "" when there is none */
    const publish = () => {
      if (pub && pub.publicUrl) return Promise.resolve(pub.publicUrl);
      if (pubBusy || !r || r.status !== "done") return Promise.resolve("");
      pubBusy = true; pubErr = ""; draw();
      return c.publish(r.id).then((p) => { if (!alive()) return ""; pubBusy = false; pub = p; r.publicUrl = p.publicUrl; draw(); if (o.changed) o.changed(r); return p.publicUrl || ""; },
        (err) => { if (!alive()) return ""; pubBusy = false; pubErr = err && err.status === 404 ? "Public links are not turned on yet. Download the video or share the file." : c.say(err); draw(); return ""; });
    };
    const ready = () => { pub = r.publicUrl ? { publicUrl: r.publicUrl } : null; draw(); if (o.changed) o.changed(r); };
    root.innerHTML = `<div class="cl-done"><div class="cl-done-v" data-mp4 data-shape="tall"></div><div class="cl-done-p"><div class="cl-one-p" data-ready>${loading}</div>` +
      `<p class="cl-again" data-again hidden><a class="sg-btn sg-btn--quiet sg-btn--s" href="#/watch" data-ui>${ui.icon("clip")}<span>Cut it again from the hearing</span></a></p></div></div>`;
    c.renderStatus(id).then((x) => {
      if (!alive()) return;
      r = x;
      ready();
      /* still being made: wait for it here */
      if (r.status === "queued" || r.status === "rendering") {
        polling = new AbortController();
        c.poll(r.id, (s) => { if (alive()) { r = s; draw(); } }, { signal: polling.signal }).then((s) => { if (alive()) { r = s; ready(); } }, () => {});
      }
      const again = root.querySelector("[data-again]");
      if (again && r.hearingId) { again.querySelector("a").setAttribute("href", clipHref(r, `#/watch/clip/${r.id}`)); again.hidden = false; }
    }, (err) => {
      if (!alive()) return;
      const box = root.querySelector("[data-ready]");
      if (box) box.innerHTML = note(c.say(err));
    });
    root.addEventListener("click", (e) => {
      const b = e.target && e.target.closest && e.target.closest("[data-clip]");
      if (!b || !r) return;
      const act = b.getAttribute("data-clip");
      const say = (res, from) => { if (res && K.SHARE_SAY[res]) toast(K.SHARE_SAY[res], from); };
      const fail = (err) => { if (alive() && !c.isDenied(err)) toast(c.say(err), b); };
      if (act === "play") {
        if (playing) return;
        playing = true; frame();
        getFile().then(() => {
          playing = false;
          if (!alive()) return;
          frame();
          const v = root.querySelector("[data-mp4] video");
          if (v) { v.focus({ preventScroll: true }); const p = v.play(); if (p && p.catch) p.catch(() => {}); }
        }, (err) => { playing = false; if (alive()) frame(); fail(err); });
      }
      else if (act === "copylink") { if (pub && pub.publicUrl) K.copyText(pub.publicUrl).then((ok) => toast(ok ? "Link copied" : "Copy is blocked in this browser", b)); }
      else if (act === "copy") K.copyText(post()).then((ok) => toast(ok ? "Post text copied" : "Copy is blocked in this browser", b));
      else if (act === "publish") publish().then(() => { const sw = root.querySelector('[role="switch"][data-clip]'); if (sw) sw.focus({ preventScroll: true }); });
      else if (act === "unpublish") c.unpublish(r.id).then(() => { if (!alive()) return; pub = null; r.publicUrl = null; pubErr = ""; draw(); if (o.changed) o.changed(r); toast("Link turned off", root.querySelector('[role="switch"][data-clip]') || undefined); }, fail);
      else if (act === "make") location.hash = clipHref(r, MINE);
      else if (act === "download") {
        const save = () => { K.saveFile(mp4Url, fname()); toast(desk() ? "Video downloaded" : "Downloading. To save it to Photos, use Share, then Save Video.", b); };
        if (mp4Url) save();
        else { b.disabled = true; getFile().then(() => { b.disabled = false; if (alive() && mp4Url) { frame(); save(); } }, (err) => { b.disabled = false; fail(err); }); }
      } else if (act === "share") {
        /* the file when the reader already holds it (a phone's share sheet takes it), else the link that is on, else the words */
        K.shareClip({ file: desk() ? null : mp4, url: pub && pub.publicUrl, title: r.speakerName || "Clip", text: post() }).then((res) => say(res, b));
      } else if (act === "delete") {
        const html = `<div class="cl-confirm"><p data-ui>This removes the clip from Your clips${pub && pub.publicUrl ? " and turns off its public link" : ""}. It cannot be undone.</p>` +
          `<div class="cl-confirm-acts">${ui.button("Delete clip", { kind: "primary", attrs: "data-cl-del" })}${ui.button("Keep it", { kind: "secondary", attrs: "data-cl-keep" })}</div></div>`;
        const rec = ui.sheet(html, { title: "Delete this clip?", label: "Delete this clip", from: b, dialog: true });
        const panel = rec && rec.panel;
        if (!panel) return;
        panel.addEventListener("click", (ev) => {
          const t = ev.target && ev.target.closest ? ev.target : null;
          if (!t) return;
          if (t.closest("[data-cl-keep]")) { ui.closeLayer(rec); return; }
          const d = t.closest("[data-cl-del]");
          if (!d || d.disabled) return;
          d.disabled = true;
          c.remove(r.id).then(() => { ui.closeLayer(rec); if (!alive()) return; ui.toast("Clip deleted", { icon: "check" }); if (o.removed) o.removed(r.id); },
            (err) => { d.disabled = false; ui.closeLayer(rec); if (alive()) toast(err && (err.status === 404 || err.status === 405) ? "The clip service cannot delete clips yet." : c.say(err), b); });
        });
      }
    });
  };

  /* ---------- the pages ---------- */
  /* the Filter control: a popover on the desk, a sheet on the phone; each choice applies at once */
  const openFilter = (b, root, alive) => {
    const html = filterPanel(filt());
    const rec = SG.shell.isDesk(b) ? ui.popover(b, html, { label: "Filter", align: "end" }) : ui.sheet(html, { title: "Filter", from: b, as: "sheet" });
    const panel = rec && rec.panel;
    if (!panel) return;
    const apply = (f) => { refilter(root, alive, f); const clr = panel.querySelector("[data-wt-clear]"); if (clr) clr.disabled = !filterCount(f); };
    const off = SG.on("seg", (e) => {
      if (!e || !panel.contains(e.el) || (e.name !== "wt-room" && e.name !== "wt-kind")) return;
      const f = filt();
      f[e.name === "wt-room" ? "room" : "kind"] = e.value || "";
      apply(f);
    });
    panel.addEventListener("click", (e) => {
      const a = e.target.closest("[data-wt-about]"), clr = e.target.closest("[data-wt-clear]");
      if (a) {
        e.preventDefault();
        const f = filt(), k = a.getAttribute("data-wt-about");
        f.about = f.about === k ? "" : k;
        panel.querySelectorAll("[data-wt-about]").forEach((x) => { const on = x.getAttribute("data-wt-about") === f.about; x.classList.toggle("sg-chip--on", on); x.setAttribute("aria-pressed", String(on)); });
        apply(f);
      } else if (clr && !clr.disabled) {
        e.preventDefault();
        const f = { room: "", kind: "", about: "" };
        panel.querySelectorAll("[data-seg] button").forEach((x) => x.setAttribute("aria-pressed", String(x.getAttribute("data-val") === "")));
        panel.querySelectorAll("[data-wt-about]").forEach((x) => { x.classList.remove("sg-chip--on"); x.setAttribute("aria-pressed", "false"); });
        apply(f);
        const first = panel.querySelector("[data-seg] button");
        if (first) first.focus({ preventScroll: true });
      }
    });
    const prev = rec.onClose;
    rec.onClose = () => { off(); if (prev) prev(); };
  };

  /* one page of the clip service inside a host: page is moments | clips (Watch's tabs) or member | moment | clip.
     o.on: the element whose clicks this page answers (the Watch frame, so the Filter button in its tab row counts).
     Returns {title, cleanup}. */
  const mount = (root, page, route, o = {}) => {
    const offs = [];
    let live = true;
    const alive = () => live && root.isConnected;
    const view = SG.h(`<div class="cl-page"></div>`);
    root.appendChild(view);
    if (!C() || !L()) { view.innerHTML = ui.empty({ icon: "clip", title: "Clips", body: "The clip tools did not load." }); return { title: "Watch", cleanup() {} }; }
    let title = "Watch";
    if (page === "member") { if (SG.shell && SG.shell.back) SG.shell.back(HOME); member(view, route.params.id, alive); title = "Member"; }
    else if (page === "clips") mine(view, alive, (f) => offs.push(f), { open: (route.query || {}).clip || null });
    else if (page === "clip") { mine(view, alive, (f) => offs.push(f), { page: true, open: route.params.id || null }); title = "Your clips"; }
    else if (page === "moment") { watchOne(view, route.params.hid, route.query || {}, alive, (f) => offs.push(f)); title = "Moment"; }
    else moments(view, alive);

    /* one message at a time: a new one closes the one before, so they never stack over the page */
    let last = null;
    const say = (text, opt) => { if (last && last.close) { try { last.close(); } catch (e) { /* gone */ } } last = ui.toast(text, opt) || null; return last; };
    /* "Is this you?": a yes names the member on the pick and opens it to a clip; a no takes it away and the next
       best fills in. Either answer stays with this account and never changes the public transcript */
    const answer = (b, v) => {
      const hit = findPick(b.getAttribute("data-pk"));
      if (!hit || !PK) return;
      const row = b.closest(".cl-pk");
      if (row) row.querySelectorAll(".cl-pk-acts button").forEach((x) => { x.disabled = true; });
      const p = hit.p;
      C().verdict({ hearingId: p.hearingId, startMs: p.startMs, endMs: p.endMs, pickToken: p.pickToken, verdict: v, legislatorId: PK.sent || undefined }).then((r) => {
        if (!alive()) return;
        if (v === "yes") {
          p.verdict = "yes";
          p.speaker = r.speaker || null;
          drawPicks(view);
          const mk = view.querySelector(`.cl-pk[data-pk="${CSS.escape(p.id)}"] .cl-pk-make`);
          say("Saved. Make the clip when you are ready.", { icon: "check", from: mk || undefined });
          if (mk) mk.focus({ preventScroll: true });
        } else {
          say("Taken off your moments", { icon: "check" });
          picks(view, alive);
        }
      }, (err) => {
        if (!alive()) return;
        if (!C().isDenied(err)) say(C().say(err), { icon: "x", from: b });
        if (err && (err.code === "pick_changed" || err.code === "review_changed")) picks(view, alive);
        else if (row) row.querySelectorAll(".cl-pk-acts button").forEach((x) => { x.disabled = false; });
      });
    };
    /* Off or On: the control shows the choice, so a save needs no toast; a failed save puts it back and says why */
    const digest = (b) => {
      if (!PK || !PK.r.legislatorId || b.disabled) return;
      const on = b.getAttribute("data-val") === "on";
      if (on === !!(PK.r.settings && PK.r.settings.digest)) return;
      const group = b.closest(".sg-seg");
      const btns = group ? [...group.querySelectorAll("button")] : [b];
      btns.forEach((x) => { x.disabled = true; });
      C().setMomentSettings({ digest: on, legislatorId: PK.sent || undefined }).then((r) => {
        if (!alive()) return;
        PK.r.settings = r.settings;
        drawPicks(view);
      }, (err) => {
        if (!alive()) return;
        drawPicks(view);
        if (!C().isDenied(err)) say(C().say(err), { icon: "x", from: view.querySelector('[data-cl="digest"][aria-pressed="true"]') || undefined });
      });
    };
    const onClick = (e) => {
      const b = e.target && e.target.closest && e.target.closest("[data-cl]");
      if (!b) return;
      const k = b.getAttribute("data-cl");
      if (k === "yes" || k === "no") { e.preventDefault(); answer(b, k); return; }
      if (k === "digest") { e.preventDefault(); digest(b); return; }
      if (k === "filter") { e.preventDefault(); openFilter(b, view, alive); return; }
      /* a chip's x takes that filter off; Clear (or "Show all moments") takes them all off. Focus goes to the next chip, else Filter */
      if (k === "unf" || k === "unf-all") {
        e.preventDefault();
        const f = filt(), chip = b.closest(".wt-chip");
        const nx = chip && chip.nextElementSibling && chip.nextElementSibling.classList.contains("wt-chip") ? chip.nextElementSibling.querySelector("[data-k]") : null;
        const next = nx ? nx.getAttribute("data-k") : null;
        if (k === "unf") f[b.getAttribute("data-k")] = ""; else { f.room = ""; f.kind = ""; f.about = ""; }
        refilter(view, alive, f);
        const host = o.on || view;
          const to = (next && host.querySelector(`.wt-chip-x[data-k="${next}"]`)) || host.querySelector('[data-cl="filter"]');
          if (to) to.focus({ preventScroll: true });
          return;
        }
        if (k === "feed-more") { e.preventDefault(); loadFeed(view, alive, true); return; }
        /* who the reader is lives in one place, the app's own setting: these open its sheet or save to it */
        if (k === "who" || k === "notme-home") { e.preventDefault(); pickMe(b, () => { if (alive()) moments(view, alive); }); return; }
        if (k === "notme") { e.preventDefault(); pickMe(b, () => { if (alive()) member(view, route.params.id, alive); }); return; }
        if (k === "isme") {
          e.preventDefault();
          if (!SG.member || typeof SG.member.set !== "function" || b.disabled) return;
          b.disabled = true;
          SG.member.set(b.getAttribute("data-id")).then((r) => {
            if (!alive()) return;
            if (!r.ok) { b.disabled = false; say(r.code === "unknown_legislator" ? "That member is not in the record." : "That did not save. Try again.", { icon: "x", from: b }); return; }
            SG.store.set(ME, null);
            const name = b.getAttribute("data-name") || "";
            say(name ? (r.where === "account" ? `You are ${name}` : `You are ${name}, on this device`) : "Saved", { icon: "check", from: b });
            member(view, b.getAttribute("data-id"), alive);
          });
        }
      };
    const host = o.on || view;
    host.addEventListener("click", onClick);
    return {
      title,
      cleanup: () => {
        live = false;
        if (last && last.close) { try { last.close(); } catch (e) { /* gone */ } }
        host.removeEventListener("click", onClick);
        offs.forEach((f) => { try { f(); } catch (e) { /* gone */ } });
      },
    };
  };

  /* the reader's clip count on Watch's "Your clips" tab, once the service answers (nothing while it is zero or unknown) */
  const countMine = (page, alive) => {
    const c = C();
    if (!(c && c.available() && c.signedIn())) return;
    c.mine().then((r) => {
      if (!alive()) return;
      const n = (r.renders || []).length, tab = page.querySelector('.pg-tab[data-tab="clips"]');
      if (!tab || !n) return;
      const el = tab.querySelector(".pg-tab-n") || tab.appendChild(SG.h(`<span class="pg-tab-n"></span>`));
      el.textContent = String(n);
    }, () => { /* the tab stays without a count */ });
  };
  const signedIn = () => { const c = C(); return !!(c && c.available() && c.signedIn()); };
  SG.lane = SG.lane || {};
  SG.lane.watchClips = { mount, countMine, signedIn, filterButton: () => filterBtn(filt()) };

  /* old #/clips links (bookmarks, links in sent emails, and the web host's /clips, /feed, /render and /members redirects)
     land on the same thing under Watch; the query (?s=&e=&back=) rides along */
  const OLD = [
    [/^\/clips\/?$/, () => "/watch?tab=clips"],
    [/^\/clips\/mine\/?$/, () => "/watch?tab=clips"],
    [/^\/clips\/m\/([^/?]+)/, (x) => `/watch/m/${x[1]}`],
    [/^\/clips\/r\/([^/?]+)/, (x) => `/watch/clip/${x[1]}`],
    [/^\/clips\/member\/([^/?]+)/, (x) => `/watch/member/${x[1]}`],
  ];
  SG.surface("clips", {
    routes: ["/clips", "/clips/mine", "/clips/member/:id", "/clips/m/:hid", "/clips/r/:id", "/watch/member/:id", "/watch/m/:hid", "/watch/clip/:id"],
    render(route, root) {
      const raw = String(location.hash || "").replace(/^#/, ""), qi = raw.indexOf("?");
      const path = qi < 0 ? raw : raw.slice(0, qi), qs = qi < 0 ? "" : raw.slice(qi + 1);
      for (const [re, to] of OLD) {
        const x = re.exec(path);
        if (!x) continue;
        const t = to(x);
        location.replace(`#${t}${qs ? (t.indexOf("?") < 0 ? "?" : "&") + qs : ""}`);
        return { title: "Watch", tab: "watch" };
      }
      const page = /^\/watch\/member\//.test(path) ? "member" : /^\/watch\/clip\//.test(path) ? "clip" : "moment";
      const m = mount(root, page, route);
      return { title: m.title, tab: "watch", cleanup: m.cleanup };
    },
  });
})();
