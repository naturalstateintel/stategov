/* The page an older clip share link opens (clip-share.html): /c/<hearing id>?t=<start in ms>.

   Those links were handed out before clips had their own short public pages (/c/<10-character id>, served by the clip
   service). scripts/deploy/vercel.json sends only hearing-id links here; short ids still go to the clip service.

   No account and no sign-in. The page reads the public media API, the same two calls the old page made, and picks the
   moment the same way: an exact start match, else the nearest moment that starts within 3 seconds, else "not
   available". It never shows a different moment, a speaker's name or a machine-written title: only the hearing, the
   words from the automatic transcript and the recording itself. */
(function () {
  "use strict";
  const CFG = window.SG_CONFIG || {};
  const MEDIA = typeof CFG.mediaApi === "string" ? CFG.mediaApi.replace(/\/+$/, "") : "";
  const HOME = typeof CFG.homeUrl === "string" && CFG.homeUrl ? CFG.homeUrl : "./";
  const TOLERANCE_MS = 3000;
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const main = document.getElementById("cs-main");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const brand = document.querySelector(".cs-brand");
  if (brand && HOME) brand.setAttribute("href", HOME);

  const unavailable = () => {
    document.title = "Clip not available | StateGov";
    main.innerHTML = `<div class="cs-gone"><h1 class="cs-gone-h" data-ui>This clip is not available.</h1>` +
      `<p class="cs-gone-p" data-ui>The link may be cut short, or the recording is no longer in the public record.</p>` +
      `<p><a class="sg-btn sg-btn--secondary" href="${esc(HOME)}" data-ui>Go to StateGov</a></p></div>`;
  };

  /* an exact start, else the nearest start within the tolerance; never a moment further away */
  const pick = (moments, t) => {
    let best = null, gap = Infinity;
    for (const m of moments) {
      const d = Math.abs(Number(m.start_ms) - t);
      if (d === 0) return m;
      if (d <= TOLERANCE_MS && d < gap) { best = m; gap = d; }
    }
    return best;
  };

  /* "13:21" or "1:02:05": where the moment starts in the recording */
  const clock = (ms) => {
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
  };

  const longDate = (ymd) => {
    const p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || "").slice(0, 10));
    if (!p) return "";
    return new Date(Date.UTC(+p[1], +p[2] - 1, +p[3])).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
  };

  /* the record prints committee names in capitals ("JUDICIARY COMMITTEE - SENATE AND HOUSE"); read them in title case,
     keeping short joined codes ("ALC-JBC") as printed */
  const SMALL = new Set(["and", "of", "the", "on", "for", "to", "in", "a", "an", "or"]);
  const titleOf = (raw) => {
    const t = String(raw || "").replace(/\s+-\s+/g, ", ").replace(/\s+/g, " ").trim();
    if (!t || t !== t.toUpperCase()) return t;
    return t.split(" ").map((w, i) => {
      if (/^[A-Z]{2,4}(?:-[A-Z]{2,4})+$/.test(w.replace(/[,.]$/, ""))) return w;
      const lw = w.toLowerCase();
      return i > 0 && SMALL.has(lw.replace(/[,.]$/, "")) ? lw : lw.charAt(0).toUpperCase() + lw.slice(1);
    }).join(" ");
  };

  const json = (url) => fetch(url, { credentials: "omit" }).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });

  const id = (() => { try { return decodeURIComponent(location.pathname.replace(/^\/c\//, "").replace(/\/$/, "")); } catch (e) { return ""; } })();
  const tRaw = new URLSearchParams(location.search).get("t");
  const t = tRaw == null || tRaw === "" ? NaN : Number(tRaw);
  if (!MEDIA || !UUID.test(id) || !Number.isFinite(t) || t < 0) { unavailable(); return; }

  const base = `${MEDIA}/hearings/${encodeURIComponent(id)}`;
  Promise.all([json(`${base}/moments`), json(`${base}/transcript`)]).then(([mr, hearing]) => {
    const m = pick((mr && mr.moments) || [], t);
    const video = String((hearing && hearing.video_url) || "");
    if (!m || !/^https:\/\//.test(video) || !m.quote) { unavailable(); return; }

    const start = Number(m.start_ms) / 1000, end = Number(m.end_ms) / 1000;
    /* the record keeps a long passage cut at a fixed length, sometimes inside a word: end on a whole word and mark the cut */
    let quote = String(m.quote).replace(/\s+/g, " ").trim();
    if (quote.length > 120 && !/[.!?"'”’)]$/.test(quote)) quote = quote.replace(/\s+\S*$/, "").replace(/[,;:]$/, "") + "…";
    const title = titleOf(hearing.title) || "A hearing";
    const day = longDate(hearing.date);
    /* signed in, the reader can cut their own clip from the same words in the app */
    const inApp = `/#/clip/live/${encodeURIComponent(id)}?s=${Math.round(Number(m.start_ms))}&e=${Math.round(Number(m.end_ms))}`;
    document.title = `${title} | StateGov`;
    main.innerHTML = `<article class="cs-clip">` +
      `<div class="cs-stage"><video class="cs-video" controls playsinline preload="metadata"></video></div>` +
      `<div class="cs-about">` +
      `<p class="cs-kicker" data-ui>From the automatic transcript</p>` +
      `<blockquote class="cs-quote${quote.length > 200 ? " cs-quote--long" : ""}">“${esc(quote)}”</blockquote>` +
      `<div class="cs-from"><p class="cs-hearing">${esc(title)}</p>` +
      `<p class="cs-meta">${day ? `<span>${esc(day)}</span><span class="cs-dot" aria-hidden="true">·</span>` : ""}<span>${esc(clock(Number(m.start_ms)))} into the recording</span></p></div>` +
      `<div class="cs-acts">` +
      `<a class="sg-btn sg-btn--fill" href="${esc(`${video}#t=${Math.floor(start)}`)}" target="_blank" rel="noopener" data-ui>Watch the full hearing</a>` +
      `<a class="sg-btn sg-btn--secondary" href="${esc(inApp)}" data-ui>Open in StateGov</a>` +
      `</div></div></article>`;

    /* the moment plays on a loop inside the full recording */
    const v = main.querySelector("video");
    v.src = `${video}#t=${start}`;
    v.addEventListener("loadedmetadata", () => { try { v.currentTime = start; } catch (e) { /* not seekable yet */ } });
    v.addEventListener("timeupdate", () => { if (end > start && v.currentTime >= end) v.currentTime = start; });
  }).catch(unavailable);
})();
