/* SG.pdfPages(box, src, o): an official PDF drawn in the page, one paper sheet per page.

   The PDF lives on arkleg.state.ar.us, which refuses to be framed but answers a fetch with CORS, and a phone's browser
   shows a framed PDF as one page or a blank box. So the page draws it itself with pdf.js (core/vendor/pdfjs, loaded the
   first time a PDF is shown): each page a canvas at the width of its column, with pdf.js's text layer over it, so the
   words select, copy and read aloud. Page 1 draws at once; the rest as they near the view. A change in the column's
   width redraws at the new size.

   src is {url} (pdf.js fetches it) or {data} (an ArrayBuffer already fetched). o:
     max     the largest scale (default 1.6), so a wide column never blows the type up past print size
     label   the document's name, read before each page's number ("HB1021, page 2 of 4")
     onPage  fn(n) once page n is drawn
   Returns {ready, destroy, count}: ready resolves {pages} once page 1 is drawn and rejects when the PDF cannot be
   read; the caller shows its own fallback. Styles: .sg-pdf in styles/components.css. */
(function () {
  "use strict";
  const SG = (window.SG = window.SG || {});
  const BASE = "core/vendor/pdfjs/";
  let lib = null;
  const load = () => lib || (lib = import(new URL(`${BASE}pdf.min.js`, document.baseURI).href).then((m) => {
    m.GlobalWorkerOptions.workerSrc = new URL(`${BASE}pdf.worker.min.js`, document.baseURI).href;
    return m;
  }, (e) => { lib = null; throw e; }));
  SG.pdfLib = load;

  SG.pdfPages = (box, src, o = {}) => {
    let alive = true, doc = null, io = null, ro = null, pdf = null, pages = [], lastW = 0;
    const max = o.max || 1.6;
    box.classList.add("sg-pdf");
    const width = () => {
      const cs = getComputedStyle(box);
      return Math.max(200, box.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0));
    };
    const scaleFor = (p) => Math.min(max, width() / p.w);
    const size = (p) => {
      const s = scaleFor(p);
      p.el.style.width = `${Math.floor(p.w * s)}px`;
      p.el.style.height = `${Math.floor(p.h * s)}px`;
      return s;
    };
    const draw = async (p) => {
      if (p.drawn || !alive) return;
      p.drawn = true;
      const turn = (p.turn = (p.turn || 0) + 1), live = () => alive && p.turn === turn;
      try {
        const page = p.page || (p.page = await doc.getPage(p.n));
        const s = size(p), vp = page.getViewport({ scale: s });
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const cv = document.createElement("canvas");
        cv.width = Math.floor(vp.width * dpr); cv.height = Math.floor(vp.height * dpr);
        cv.style.width = `${Math.floor(vp.width)}px`; cv.style.height = `${Math.floor(vp.height)}px`;
        cv.setAttribute("aria-hidden", "true");
        await page.render({ canvasContext: cv.getContext("2d"), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
        if (!live()) return;
        const tl = document.createElement("div");
        tl.className = "textLayer";
        p.el.style.setProperty("--scale-factor", String(s));
        try {
          const tc = p.tc || (p.tc = await page.getTextContent());
          await new pdf.TextLayer({ textContentSource: tc, container: tl, viewport: vp }).render();
        } catch (e) { /* the picture still reads; only selection is lost */ }
        if (!live()) return;
        p.el.replaceChildren(cv, tl);
        p.el.classList.remove("sg-pdf-pg--wait");
        if (typeof o.onPage === "function") o.onPage(p.n);
      } catch (e) {
        if (p.turn !== turn) return;
        p.drawn = false;
        if (p.n === 1) throw e;
      }
    };
    const watch = () => {
      if (io) io.disconnect();
      if (!("IntersectionObserver" in window)) { pages.slice(1).forEach((p) => draw(p).catch(() => {})); return; }
      io = new IntersectionObserver((es) => es.forEach((x) => {
        if (!x.isIntersecting) return;
        const p = pages.find((q) => q.el === x.target);
        if (p) draw(p).catch(() => {});
      }), { rootMargin: "900px 0px" });
      pages.forEach((p) => { if (!p.drawn) io.observe(p.el); });
    };
    const redraw = () => {
      if (!alive || !pages.length) return;
      for (const p of pages) { p.drawn = false; p.turn = (p.turn || 0) + 1; p.el.replaceChildren(); p.el.classList.add("sg-pdf-pg--wait"); size(p); }
      draw(pages[0]).catch(() => {});
      watch();
    };
    const ready = (async () => {
      pdf = await load();
      if (!alive) throw new Error("closed");
      const opts = { isEvalSupported: false, enableXfa: false };
      doc = await pdf.getDocument(src && src.data ? { ...opts, data: src.data } : { ...opts, url: src.url }).promise;
      if (!alive) { doc.destroy(); throw new Error("closed"); }
      const first = await doc.getPage(1), v1 = first.getViewport({ scale: 1 });
      const n = doc.numPages, name = o.label ? `${o.label}, ` : "";
      box.replaceChildren();
      pages = Array.from({ length: n }, (_, i) => {
        const el = document.createElement("div");
        el.className = "sg-pdf-pg sg-pdf-pg--wait";
        el.setAttribute("role", "group");
        el.setAttribute("aria-label", `${name}page ${i + 1} of ${n}`);
        box.appendChild(el);
        return { n: i + 1, el, w: v1.width, h: v1.height, page: i === 0 ? first : null };
      });
      pages.forEach(size);
      await draw(pages[0]);
      if (!alive) throw new Error("closed");
      lastW = width();
      watch();
      if ("ResizeObserver" in window) {
        ro = new ResizeObserver(() => {
          const w = width();
          if (Math.abs(w - lastW) < 24 || !box.isConnected || !box.getClientRects().length) return;
          lastW = w;
          redraw();
        });
        ro.observe(box);
      }
      return { pages: n };
    })();
    const destroy = () => {
      alive = false;
      if (io) io.disconnect();
      if (ro) ro.disconnect();
      if (doc) { try { doc.destroy(); } catch (e) { /* gone */ } }
    };
    return { ready, destroy, redraw, count: () => pages.length };
  };
})();
