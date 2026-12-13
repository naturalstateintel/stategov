/* SG.appFeedback: the Feedback button. A signed-in reader points at something on screen (or skips that), writes a note,
   and the note becomes a GitHub issue for the StateGov team through /api/feedback (scripts/deploy/api/feedback.mjs).
   The issue carries what a fix needs: a screenshot with the picked element outlined and a crop of it, the page, the
   element's selector, text and box, the records in view, and the last client errors. Readers never see GitHub.

   SG.appFeedback.on()        true once /api/feedback says this deployment files issues and the reader is signed in;
                              html[data-app-feedback-on] then shows every [data-app-feedback] entry (styles/feedback.css)
   SG.appFeedback.start(from) point at something (a pointer with hover), else straight to the note (touch)
   SG.appFeedback.open(o)     the note, o.el the picked element or none

   Loaded right after core/sg.js so its error ring hears the app's first errors. Tokens, keys and cookies are scrubbed
   from everything it sends; the server scrubs again.

   Opening is instant: the note opens first, and nothing heavy runs before it paints. The screenshot library starts
   loading when Feedback starts (select mode), and the capture itself (a copy of the whole page drawn to a canvas, about
   two seconds of main-thread work on a full page) waits until the note has painted and the reader has paused typing,
   or until Send if they never pause. Remove screenshot before it runs and it never runs; Send then waits on nothing
   but the post. The picked element's details and the page context are read once the note has painted. */
(function () {
  "use strict";
  const SG = window.SG;
  const F = (SG.appFeedback = {});
  const ENDPOINT = "/api/feedback";
  const LIB = "core/vendor/modern-screenshot/modern-screenshot.js";
  const MAX = 4000, MIN = 3, RING = 20, TIMEOUT = 45000, IMG_MAX = 2400000, WIDE = 1920;
  const KINDS = [{ value: "bug", label: "Problem" }, { value: "idea", label: "Idea" }, { value: "general", label: "Other" }];
  const ERR = {
    short: "Write a few words first.",
    auth: "Sign in again, then send.",
    large: "The screenshot is too large. Remove it and send again.",
    limit: "Too many notes from you just now. Try again later.",
    invalid: "The note was not accepted. Check it and try again.",
    failed: "Not sent. Your note is still here. Try again in a minute.",
  };

  /* ---------- scrubbing: tokens, keys, cookies and private links never leave the page ---------- */
  const SECRET_KEY = /(token|key|secret|auth|session|sig|signature|code|ticket|password|jwt|clerk)/i;
  const scrub = (s) => String(s == null ? "" : s)
    .replace(/(review\.html(?:#\/?|\?(?:[^#\s]*&)?t=|(?:\*|%2A)\/?))[A-Za-z0-9_-]{20,64}/gi, "$1[redacted]")
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "[jwt]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [redacted]")
    .replace(/\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9$]{8,}/g, "[key]")
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, "[key]")
    .replace(/((?:^|[?&#;\s])[^=&#\s]*(?:token|key|secret|auth|session|sig|signature|code|ticket|password|jwt|clerk)[^=&#\s]*=)[^&#\s]*/gi, "$1[redacted]")
    .replace(/\b((?:set-)?cookie)\s*[:=]\s*[^\n]*/gi, "$1: [redacted]");
  F.scrub = scrub;
  /* a URL as origin and path only: a query can carry a session or a share key */
  /* an attribute value that is a URL or a page path gets the same treatment as href: origin and path only */
  const URLISH = /^(?:[a-z][a-z0-9+.-]*:\/\/|\/|\.{0,2}\/|[^\s"'<>]+\.html(?:[?#]|$))/i;
  const bare = (u) => { try { const x = new URL(u, location.href); return scrub(x.origin + x.pathname); } catch (e) { return scrub(String(u || "").split(/[?#]/)[0]); } };
  /* the hash route, with a reviewer's or an expert's private link and any secret-looking query value redacted */
  const route = () => {
    let h = String(location.hash || "#/today");
    h = h.replace(/^#\/guest\/[^/?#]+/, "#/guest/[redacted]")
      .replace(/^#\/feedback\/answer\/[^/?#]+\/[^/?#]+/, "#/feedback/answer/[redacted]/[redacted]")
      .replace(/^#\/reviews\/public\/[^/?#]+/, "#/reviews/public/[redacted]");
    const q = h.indexOf("?");
    if (q > -1) {
      const p = new URLSearchParams(h.slice(q + 1));
      [...p.keys()].forEach((k) => { if (SECRET_KEY.test(k)) p.set(k, "[redacted]"); });
      h = h.slice(0, q) + (p.toString() ? "?" + p.toString() : "");
    }
    return scrub(h).slice(0, 400);
  };

  /* ---------- the error ring: the last console errors, script errors and failed fetches ---------- */
  const ring = [];
  const note = (kind, msg) => {
    ring.push({ t: new Date().toISOString(), kind, msg: scrub(msg).replace(/\s+/g, " ").slice(0, 500) });
    if (ring.length > RING) ring.shift();
  };
  const say = (x) => {
    if (x instanceof Error) return `${x.name}: ${x.message}${x.stack ? " | " + String(x.stack).split("\n").slice(1, 3).map((l) => l.trim()).join(" | ") : ""}`;
    if (typeof x === "string") return x;
    try { return JSON.stringify(x); } catch (e) { return String(x); }
  };
  F.errors = () => ring.slice();
  if (!F._wrapped) {
    F._wrapped = true;
    const ce = console.error;
    console.error = function () {
      try { note("console", [...arguments].map(say).join(" ")); } catch (e) { /* never in the way */ }
      return ce.apply(this, arguments);
    };
    window.addEventListener("error", (e) => {
      const t = e.target;
      if (t && t !== window && t.tagName) note("resource", `${t.tagName.toLowerCase()} did not load: ${bare(t.currentSrc || t.src || t.href || "")}`);
      else note("error", `${e.message || "error"}${e.filename ? ` at ${bare(e.filename)}:${e.lineno || 0}:${e.colno || 0}` : ""}`);
    }, true);
    window.addEventListener("unhandledrejection", (e) => note("rejection", say(e.reason)));
    const f0 = window.fetch;
    if (typeof f0 === "function") {
      window.fetch = function (input, init) {
        const url = typeof input === "string" ? input : input && input.url ? input.url : String(input);
        const method = ((init && init.method) || (input && input.method) || "GET").toUpperCase();
        const mine = bare(url).endsWith(ENDPOINT);
        return f0.apply(this, arguments).then((r) => {
          if (!r.ok && !mine) note("fetch", `${method} ${bare(url)} ${r.status}`);
          return r;
        }, (err) => {
          if (!mine && !(err && err.name === "AbortError")) note("fetch", `${method} ${bare(url)} failed: ${err && err.message ? err.message : err}`);
          throw err;
        });
      };
    }
  }

  /* ---------- on or off: the server says whether it can file issues; signed out, the button never shows ---------- */
  let state = false, probed = null;
  F.on = () => state;
  const set = (on) => {
    state = !!on;
    document.documentElement.toggleAttribute("data-app-feedback-on", state);
    if (SG.emit) SG.emit("app-feedback", { on: state });
  };
  F.probe = () => {
    if (probed) return probed;
    const signed = SG.platform && SG.platform.signedIn && SG.platform.signedIn();
    if (!signed) { set(false); return (probed = Promise.resolve(false)); }
    return (probed = fetch(ENDPOINT, { cache: "no-store", credentials: "omit" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { set(!!(j && j.on === true)); return state; })
      .catch(() => { set(false); return false; }));
  };
  const boot = () => setTimeout(F.probe, 0);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true }); else boot();

  /* ---------- point at something ---------- */
  const fine = () => { try { return matchMedia("(hover: hover) and (pointer: fine)").matches; } catch (e) { return false; } };
  const mine = (n) => !!(n && n.closest && n.closest("[data-fbx-ui]"));
  const pickable = (n) => n && n.nodeType === 1 && n !== document.documentElement && n !== document.body && !mine(n);
  /* what a pointer or Tab lands on, as a reader means it: a control or link as a whole, never an icon's path */
  const CONTROL = "a, button, input, select, textarea, label, summary, [role=button], [role=link], [role=tab], [data-act]";
  const meant = (n) => {
    if (!n || !n.closest) return n;
    const svg = n.closest("svg");
    const el = svg ? svg.parentElement : n;
    return (el && el.closest(CONTROL)) || el;
  };
  const nameOf = (el) => {
    const tag = el.tagName.toLowerCase();
    const label = (el.getAttribute("aria-label") || el.getAttribute("title") || String(el.textContent || "").slice(0, 200)).replace(/\s+/g, " ").trim();
    return label ? `${tag} \u00b7 ${label.length > 40 ? label.slice(0, 39) + "\u2026" : label}` : tag;
  };

  /* resolves with the element, null for the whole page, or false when the reader cancels */
  const pick = () => new Promise((resolve) => {
    const bar = SG.h(`<div class="fbx-bar" role="toolbar" aria-label="Feedback" data-fbx-ui>` +
      `<span class="fbx-bar-t" data-ui>Point at something</span>${SG.ui.kbd ? SG.ui.kbd("Esc") : ""}` +
      `${SG.ui.button("Whole page", { kind: "secondary", size: "s", attrs: "data-fbx-whole" })}${SG.ui.button("Cancel", { kind: "quiet", size: "s", attrs: "data-fbx-cancel" })}</div>`);
    const hi = SG.h(`<div class="fbx-hi" data-fbx-ui aria-hidden="true" hidden><span class="fbx-hi-l" data-ui></span></div>`);
    const live = SG.h(`<p class="vh" data-fbx-ui aria-live="polite" data-ui></p>`);
    document.body.append(hi, bar, live);
    document.documentElement.setAttribute("data-fbx-picking", "");
    let cur = null;
    const trail = [];
    const draw = () => {
      if (!cur || !cur.isConnected) { hi.hidden = true; return; }
      const r = cur.getBoundingClientRect();
      hi.hidden = false;
      hi.style.transform = `translate(${Math.round(r.left)}px, ${Math.round(r.top)}px)`;
      hi.style.width = `${Math.round(r.width)}px`;
      hi.style.height = `${Math.round(r.height)}px`;
      hi.toggleAttribute("data-low", r.top < 28);
      hi.firstChild.textContent = nameOf(cur);
    };
    const aim = (el, keep) => {
      if (!pickable(el) || el === cur) return;
      if (!keep) trail.length = 0;
      cur = el;
      draw();
      live.textContent = nameOf(el);
    };
    const done = (v) => {
      ["pointermove", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "auxclick", "dblclick", "contextmenu", "keydown", "focusin"]
        .forEach((t) => window.removeEventListener(t, on[t] || stop, true));
      window.removeEventListener("scroll", draw, true);
      window.removeEventListener("resize", draw);
      document.documentElement.removeAttribute("data-fbx-picking");
      bar.remove(); hi.remove(); live.remove();
      resolve(v);
    };
    const stop = (e) => { if (mine(e.target)) return; e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
    const on = {
      pointermove: (e) => { if (!mine(e.target)) aim(meant(e.target)); },
      click: (e) => {
        if (mine(e.target)) return;
        stop(e);
        const el = meant(e.target);
        if (pickable(el)) done(el);
      },
      keydown: (e) => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); done(false); return; }
        if (mine(e.target)) return;
        if (e.key === "Enter" || e.key === " ") { stop(e); if (cur) done(cur); return; }
        if (e.key === "ArrowUp" && cur && pickable(cur.parentElement)) { stop(e); trail.push(cur); aim(cur.parentElement, true); return; }
        if (e.key === "ArrowDown" && trail.length) { stop(e); aim(trail.pop(), true); }
      },
      focusin: (e) => { if (!mine(e.target)) aim(e.target); },
    };
    ["pointermove", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "auxclick", "dblclick", "contextmenu", "keydown", "focusin"]
      .forEach((t) => window.addEventListener(t, on[t] || stop, true));
    window.addEventListener("scroll", draw, true);
    window.addEventListener("resize", draw);
    bar.querySelector("[data-fbx-whole]").addEventListener("click", () => done(null));
    bar.querySelector("[data-fbx-cancel]").addEventListener("click", () => done(false));
    requestAnimationFrame(() => { try { bar.querySelector("[data-fbx-whole]").focus({ preventScroll: true }); } catch (e) { /* gone */ } });
  });

  /* ---------- what the picked element is ---------- */
  const HOOKS = ["data-act", "data-ob", "data-ref", "data-item", "data-tab", "data-seg", "data-st-sec", "data-more", "data-follow", "data-list", "data-bill"];
  const quoteAttr = (v) => `"${String(v).replace(/["\\]/g, "\\$&")}"`;
  const selectorOf = (el) => {
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && n !== document.documentElement; n = n.parentElement) {
      if (n.id && document.querySelectorAll(`[id=${quoteAttr(n.id)}]`).length === 1) { parts.unshift(`#${CSS.escape(n.id)}`); break; }
      let s = n.tagName.toLowerCase();
      const hook = HOOKS.find((a) => n.hasAttribute(a) && n.getAttribute(a).length <= 80);
      if (hook) s += `[${hook}${n.getAttribute(hook) ? "=" + quoteAttr(scrub(n.getAttribute(hook))) : ""}]`;
      else {
        const cls = [...n.classList].filter((c) => /^[a-z][\w-]*$/i.test(c)).slice(0, 2);
        if (cls.length) s += "." + cls.map((c) => CSS.escape(c)).join(".");
      }
      const p = n.parentElement;
      if (p && [...p.children].filter((x) => x !== n && x.matches(s)).length) s += `:nth-child(${[...p.children].indexOf(n) + 1})`;
      parts.unshift(s);
      try { if (parts.length > 1 && document.querySelectorAll(parts.join(" > ")).length === 1) break; } catch (e) { /* odd id */ }
      if (parts.length >= 8) break;
    }
    return parts.join(" > ");
  };
  /* ids of the records a node names: a link to a record's page, or the app's record hooks */
  const LINK = /^#\/(bill|hearing|list|report|reports|count|committee|legislator|member|watch\/m|local\/item|local\/meeting|clip|clips\/r)\/([^/?#]+)/;
  const KIND = /^(bill|hearing|moment|list|report|committee|legislator|member|meeting|event|clip|amendment|vote|item|local|watch|count|session)[a-z-]*:[A-Za-z0-9._:/-]{1,80}$/;
  const recordsOf = (n, into) => {
    const href = n.getAttribute && n.getAttribute("href");
    const m = href && LINK.exec(href);
    if (m) { try { into.add(`${m[1].replace(/\//g, "-")}:${decodeURIComponent(m[2])}`.slice(0, 100)); } catch (e) { into.add(`${m[1].replace(/\//g, "-")}:${m[2]}`.slice(0, 100)); } }
    ["data-ref", "data-src", "data-list", "data-bill", "data-follow", "data-more"].forEach((a) => {
      const v = n.getAttribute && n.getAttribute(a);
      if (v) v.split(/\s+/).forEach((x) => { if (KIND.test(x)) into.add(x); });
    });
  };
  const RECORD_SEL = "a[href^='#/'], [data-ref], [data-src], [data-list], [data-bill], [data-follow], [data-more]";
  const inView = () => {
    const out = new Set(), H = innerHeight, W = innerWidth;
    const nodes = document.querySelectorAll(RECORD_SEL);
    for (let i = 0; i < nodes.length && out.size < 80; i++) {
      const n = nodes[i];
      if (mine(n)) continue;
      const r = n.getBoundingClientRect();
      if (r.width && r.height && r.bottom > 0 && r.right > 0 && r.top < H && r.left < W) recordsOf(n, out);
    }
    return [...out];
  };
  const describe = (el) => {
    const r = el.getBoundingClientRect();
    const root = el.closest("[data-scroll-root]") || document.querySelector("[data-scroll-root]");
    const field = /^(input|textarea|select)$/i.test(el.tagName) || el.isContentEditable;
    const text = field ? "" : String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
    const component = [];
    for (let n = el; n && n !== document.body && component.length < 8; n = n.parentElement) {
      const c = [...n.classList].find((x) => /^[a-z][a-z0-9]*-[\w-]+$/.test(x) && !/^(is|has)-/.test(x));
      if (c && component[component.length - 1] !== c) component.push(c);
    }
    const box = el.closest("section, article, [data-item], [role=dialog], .sg-card, .st-sec") || null;
    const h = (box && box.querySelector("h1, h2, h3, [data-item-title]")) || document.querySelector("main h1, main h2");
    const records = new Set();
    for (let n = el; n && n !== document.body; n = n.parentElement) recordsOf(n, records);
    el.querySelectorAll(RECORD_SEL).forEach((n, i) => { if (i < 40) recordsOf(n, records); });
    const attrs = {};
    [...el.attributes].forEach((a) => {
      if (Object.keys(attrs).length >= 12) return;
      if (/^(data-|aria-|role$|href$|type$|name$)/.test(a.name) && !/^(aria-describedby|aria-controls|aria-labelledby)$/.test(a.name)) {
        attrs[a.name] = a.name === "href" ? (a.value.startsWith("#") ? a.value.split("?")[0] : bare(a.value))
          : URLISH.test(a.value) ? bare(a.value).slice(0, 160) : scrub(a.value).slice(0, 160);
      }
    });
    return {
      selector: selectorOf(el).slice(0, 500),
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute("role") || "",
      label: scrub(el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("alt") || el.getAttribute("placeholder") || "").slice(0, 200),
      text: scrub(text).slice(0, 300),
      box: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), pageY: Math.round(r.top + (root ? root.scrollTop : scrollY)) },
      component,
      heading: h ? scrub(h.textContent.replace(/\s+/g, " ").trim()).slice(0, 200) : "",
      records: [...records].slice(0, 40),
      attrs,
    };
  };

  /* ---------- the page ---------- */
  let build = null;
  const appBuild = () => build || (build = fetch(new URL("_deploy.json", location.href).href, { cache: "no-store", credentials: "omit" })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => ({ commit: j && typeof j.commit === "string" && /^[0-9a-f]{7,40}$/i.test(j.commit) ? j.commit : "", builtAt: j && typeof j.builtAt === "string" ? j.builtAt.slice(0, 40) : "" }))
    .catch(() => ({ commit: "", builtAt: "" })));
  const context = async () => {
    const r = SG.parse ? SG.parse() : null;
    const params = {};
    if (r && r.params) Object.keys(r.params).slice(0, 6).forEach((k) => { params[k] = scrub(r.params[k]).slice(0, 80); });
    let tz = "";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { /* old browser */ }
    const theme = document.documentElement.getAttribute("data-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "auto dark" : "auto light");
    return {
      route: route(),
      surface: (r && r.name) || document.body.dataset.tab || "",
      params,
      title: scrub(document.title).slice(0, 200),
      viewport: { w: innerWidth, h: innerHeight, dpr: Math.round((devicePixelRatio || 1) * 100) / 100 },
      ua: navigator.userAgent.slice(0, 400),
      build: await appBuild(),
      at: new Date().toISOString(),
      tz,
      mode: "present",
      theme,
      records: inView(),
      errors: ring.slice(),
    };
  };

  /* ---------- the screenshot: the viewport, the picked element outlined in the alert ink, and a crop of it ---------- */
  let libP = null;
  const lib = () => (window.modernScreenshot ? Promise.resolve(window.modernScreenshot) : libP || (libP = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = LIB;
    s.onload = () => (window.modernScreenshot ? resolve(window.modernScreenshot) : reject(new Error("no screenshot library")));
    s.onerror = () => { libP = null; reject(new Error("the screenshot library did not load")); };
    document.head.appendChild(s);
  })));
  const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const encode = (canvas, png) => {
    let q = 0.82, url = canvas.toDataURL(png ? "image/png" : "image/jpeg", q);
    while (url.length * 0.75 > IMG_MAX && q > 0.4) { q -= 0.14; url = canvas.toDataURL("image/jpeg", q); }
    return url.length * 0.75 > IMG_MAX ? "" : url;
  };
  const shrink = (canvas, w) => {
    if (canvas.width <= w) return canvas;
    const c = document.createElement("canvas");
    c.width = w; c.height = Math.round(canvas.height * (w / canvas.width));
    c.getContext("2d").drawImage(canvas, 0, 0, c.width, c.height);
    return c;
  };
  /* the screenshot library copies a ::before or ::after by its computed content, so `content: open-quote` (a quote's
     curly marks, and <q>) would print the words "open-quote". For the capture, each such mark is spelled out as the
     character its element's quotes property names; the page looks the same, and the sheet is gone right after. */
  const QUOTE_WORDS = { "open-quote": 0, "close-quote": 1 };
  const spellQuotes = () => {
    const rules = [];
    let n = 0;
    document.querySelectorAll("body *").forEach((el) => {
      if (el.closest("[data-fbx-ui]")) return;
      ["::before", "::after"].forEach((pseudo) => {
        const at = QUOTE_WORDS[getComputedStyle(el, pseudo).getPropertyValue("content")];
        if (at == null) return;
        const marks = (getComputedStyle(el).getPropertyValue("quotes").match(/"(?:\\.|[^"\\])*"/g) || []).map((q) => { try { return JSON.parse(q); } catch (e) { return q.slice(1, -1); } });
        const mark = marks[at] != null ? marks[at] : at ? "\u201D" : "\u201C";
        if (!el.hasAttribute("data-fbx-q")) el.setAttribute("data-fbx-q", String(++n));
        rules.push(`[data-fbx-q="${el.getAttribute("data-fbx-q")}"]${pseudo}{content:${JSON.stringify(mark)}}`);
      });
    });
    if (!rules.length) return () => {};
    const sheet = document.createElement("style");
    sheet.setAttribute("data-fbx-ui", "");
    sheet.textContent = rules.join("\n");
    document.head.appendChild(sheet);
    return () => { sheet.remove(); document.querySelectorAll("[data-fbx-q]").forEach((el) => el.removeAttribute("data-fbx-q")); };
  };
  F.spellQuotes = spellQuotes;
  const capture = async (rect) => {
    const ms = await lib();
    const scale = Math.min(devicePixelRatio || 1, 2);
    const unspell = spellQuotes();
    let canvas;
    try {
      canvas = await ms.domToCanvas(document.documentElement, {
        width: innerWidth, height: innerHeight, scale, workerNumber: 0, timeout: 20000,
        backgroundColor: getComputedStyle(document.body).backgroundColor || null,
        features: { restoreScrollPosition: true },
        filter: (n) => !(n && n.hasAttribute && n.hasAttribute("data-fbx-ui")),
      });
    } finally { unspell(); }
    let crop = "";
    if (rect && rect.width && rect.height) {
      const pad = 16;
      const x = Math.max(0, rect.left - pad), y = Math.max(0, rect.top - pad);
      const w = Math.min(innerWidth, rect.right + pad) - x, h = Math.min(innerHeight, rect.bottom + pad) - y;
      if (w > 0 && h > 0) {
        const c = document.createElement("canvas");
        c.width = Math.round(w * scale); c.height = Math.round(h * scale);
        c.getContext("2d").drawImage(canvas, x * scale, y * scale, w * scale, h * scale, 0, 0, c.width, c.height);
        crop = encode(shrink(c, WIDE), w * h < 360000);
      }
      const g = canvas.getContext("2d");
      const line = 3 * scale;
      g.lineJoin = "round";
      g.strokeStyle = token("--raised") || "transparent";
      g.lineWidth = line + 4 * scale;
      g.strokeRect(rect.left * scale - line, rect.top * scale - line, rect.width * scale + line * 2, rect.height * scale + line * 2);
      g.strokeStyle = token("--nay-ink") || token("--ink");
      g.lineWidth = line;
      g.strokeRect(rect.left * scale - line, rect.top * scale - line, rect.width * scale + line * 2, rect.height * scale + line * 2);
    }
    return { viewport: encode(shrink(canvas, WIDE), false), element: crop };
  };

  /* ---------- the note ---------- */
  const uuid = () => {
    try { if (crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* older browser */ }
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  };
  const draft = { message: "", kind: "bug" };
  const send = async (payload) => {
    let t = null;
    try { t = await SG.auth.token(); } catch (e) { t = null; }
    if (!t) return { ok: false, why: "auth" };
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT) : 0;
    try {
      const r = await fetch(ENDPOINT, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${t}` }, body: JSON.stringify(payload), credentials: "omit", signal: ctl ? ctl.signal : undefined });
      const j = await r.json().catch(() => null);
      if (r.ok && j && j.ok === true && j.number) return { ok: true, number: j.number };
      return { ok: false, why: r.status === 401 ? "auth" : r.status === 413 ? "large" : r.status === 429 ? "limit" : r.status === 400 ? "invalid" : "failed" };
    } catch (e) {
      return { ok: false, why: "failed" };
    } finally { if (timer) clearTimeout(timer); }
  };

  const form = (el, desk) => {
    const ui = SG.ui, esc = SG.esc;
    const pickLine = el
      ? `<div class="fbx-pick"><span class="fbx-pick-k" data-ui>Selected</span><span class="fbx-pick-v" data-ui>${esc(nameOf(el))}</span>${ui.button("Pick again", { kind: "quiet", size: "s", attrs: "data-fbx-again" })}</div>`
      : desk ? `<div class="fbx-pick">${ui.button("Point at something", { kind: "quiet", size: "s", icon: "feedback", attrs: "data-fbx-again" })}</div>` : "";
    return `<form class="ob-fb st-fb fbx" data-fbx-form novalidate>` +
      `<figure class="fbx-shot" data-fbx-shot aria-busy="true"><span class="fbx-shot-ph"></span>` +
      `<figcaption class="fbx-shot-c">${ui.button("Remove screenshot", { kind: "quiet", size: "s", attrs: "data-fbx-shot-toggle aria-pressed=\"false\"" })}</figcaption></figure>` +
      pickLine +
      `<span class="st-fb-k">${ui.seg(KINDS, draft.kind, { name: "fbx-kind", aria: "Kind of note", wide: true })}</span>` +
      `<div class="ob-fb-f"><label class="sg-form-l" for="fbx-m" data-ui>Your note</label>` +
      `<textarea class="sg-textarea ob-fb-m" id="fbx-m" rows="4" maxlength="${MAX}" data-fbx-m placeholder="What happened, and what you expected" data-ui>${esc(draft.message)}</textarea></div>` +
      `<p class="sg-form-err" data-fbx-err role="alert" data-ui hidden></p>` +
      `<div class="st-fb-foot">${ui.button("Send", { kind: "primary", size: "s", type: "submit", attrs: "data-fbx-send" })}</div>` +
      `</form>`;
  };

  /* resolves once the browser has painted what is on screen now: a frame, then a task after it */
  const painted = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  const whenIdle = (fn) => (typeof requestIdleCallback === "function" ? requestIdleCallback(fn, { timeout: 400 }) : setTimeout(fn, 0));
  const QUIET = 1200;

  /* o.el: the picked element, or none for the whole page; o.from: where the dialog grows from */
  F.open = (o = {}) => {
    const ui = SG.ui;
    const el = o.el && o.el.isConnected ? o.el : null;
    /* one layout read, before the dialog opens, so the outline matches what the reader picked */
    const rect = el ? el.getBoundingClientRect() : null;
    const desk = fine();
    let element = null, shots = null, shotErr = "", attach = true, rid = "", ridFor = "", busy = false, shooting = null, quiet = 0, gone = false;
    lib().catch(() => {});
    const rec = ui.sheet(form(el, desk), { title: "Feedback", dialog: true, from: o.from, focus: "[data-fbx-m]", onClose: () => { gone = true; clearTimeout(quiet); draft.message = (m && m.value) || ""; } });
    rec.layer.setAttribute("data-fbx-ui", "");
    const panel = rec.panel;
    const m = panel.querySelector("[data-fbx-m]"), err = panel.querySelector("[data-fbx-err]"), fig = panel.querySelector("[data-fbx-shot]");
    const tell = (k) => { err.textContent = k ? ERR[k] : ""; err.hidden = !k; };
    const first = painted();
    const ready = first.then(() => { element = el && el.isConnected ? describe(el) : null; });
    const ctx = first.then(context);
    /* the dialog is left out of the picture (data-fbx-ui), so the screenshot shows the page as the reader saw it */
    const shoot = () => shooting || (shooting = (clearTimeout(quiet), capture(rect)).then((s) => { shots = s; }, (e) => { shotErr = (e && e.message) || "the screenshot failed"; note("feedback", `screenshot: ${shotErr}`); })
      .then(() => {
        fig.removeAttribute("aria-busy");
        if (shots && shots.viewport) fig.querySelector(".fbx-shot-ph").replaceWith(SG.h(`<img class="fbx-shot-i" src="${shots.viewport}" alt="Screenshot of this page">`));
        else fig.hidden = true;
      }));
    /* the capture waits for a pause in the typing, so it never holds a keystroke */
    const later = () => {
      clearTimeout(quiet);
      if (shooting || !attach || gone) return;
      quiet = setTimeout(() => whenIdle(() => { if (!gone && attach && !busy) shoot(); }), QUIET);
    };
    first.then(later);
    panel.addEventListener("click", (e) => {
      const again = e.target.closest("[data-fbx-again]");
      if (again) {
        e.preventDefault();
        draft.message = m.value;
        ui.closeLayer(rec, true);
        pick().then((v) => { if (v !== false) F.open({ el: v, from: o.from }); });
        return;
      }
      const t = e.target.closest("[data-fbx-shot-toggle]");
      if (t) {
        e.preventDefault();
        attach = !attach;
        if (attach) later(); else clearTimeout(quiet);
        fig.toggleAttribute("data-off", !attach);
        t.setAttribute("aria-pressed", String(!attach));
        t.querySelector("span").textContent = attach ? "Remove screenshot" : "Attach screenshot";
      }
    });
    panel.addEventListener("input", () => { draft.message = m.value; later(); });
    panel.addEventListener("click", (e) => { const s = e.target.closest('[data-seg="fbx-kind"] > button'); if (s) draft.kind = s.getAttribute("data-val"); });
    panel.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (busy) return;
      const message = m.value.trim();
      if (message.length < MIN) { tell("short"); m.focus(); return; }
      busy = true; tell("");
      const f = panel.querySelector("[data-fbx-form]"), btn = panel.querySelector("[data-fbx-send]");
      f.setAttribute("aria-busy", "true");
      f.querySelectorAll("textarea, button").forEach((x) => { x.disabled = true; });
      /* only an attached screenshot is waited on; a removed one is never taken */
      if (attach) await shoot();
      await ready;
      const c = await ctx;
      if (shotErr) c.shotError = shotErr;
      const acct = SG.account || {};
      const body = {
        message: scrub(message), kind: draft.kind, org: acct.org || "",
        context: c, element,
        shots: attach && shots ? { viewport: shots.viewport || null, element: shots.element || null } : {},
      };
      const key = JSON.stringify([message, draft.kind, attach, !!element]);
      if (key !== ridFor) { rid = uuid(); ridFor = key; }
      body.requestId = rid;
      const res = await send(body);
      busy = false; f.removeAttribute("aria-busy");
      if (res.ok) {
        draft.message = ""; draft.kind = "bug";
        if (navigator.vibrate) { try { navigator.vibrate(10); } catch (x) { /* no haptics */ } }
        f.replaceWith(SG.h(`<div class="ob-fb-done st-fb-done fbx-done" role="status" tabindex="-1"><p class="ob-fb-ok" data-ui>Sent. Reference #${Number(res.number)}</p></div>`));
        const d = panel.querySelector(".fbx-done");
        if (d) try { d.focus({ preventScroll: true }); } catch (x) { /* gone */ }
        return;
      }
      f.querySelectorAll("textarea, button").forEach((x) => { x.disabled = false; });
      tell(res.why);
      if (btn) btn.focus();
    });
    return rec;
  };

  /* from the top bar, the Menu sheet or Settings: layers give way first, so the screenshot shows the page */
  let starting = false;
  F.start = (from) => {
    if (starting || !state) return;
    starting = true;
    lib().catch(() => {});
    const open = SG.ui.topLayer && SG.ui.topLayer();
    if (open) SG.ui.closeLayers();
    /* the note opens at once: its screenshot waits for a pause in typing, long after the layer has gone. Pointing at
       something still waits for the layer to leave, so the pick lands on the page */
    const point = fine();
    setTimeout(() => {
      starting = false;
      if (!point) { F.open({ from }); return; }
      pick().then((v) => { if (v !== false) F.open({ el: v, from: v ? null : from }); });
    }, open && point ? 350 : 0);
  };
})();
