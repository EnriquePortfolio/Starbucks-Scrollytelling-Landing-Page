/* ============================================================
   TextPressure — vanilla-JS port of the React Bits component
   (ported from https://codepen.io/JuanFuentes/full/rgXKGQ)

   The characters flex to fill the container width and their
   variable-font axes (weight / width / italic) respond to how
   close the cursor is to each glyph. No React, no build step.

   Usage (auto-inits any element with [data-text-pressure]):
     <div class="hero__pressure" data-text-pressure data-text="STARBUCKS"></div>

   Or manually:  window.TextPressure(el, { weight:true, width:true });
   ============================================================ */
(function () {
  "use strict";

  const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  // proximity 1 at the cursor → 0 at/after maxDist
  const prox = (d, maxD) => (maxD <= 0 ? 0 : Math.max(0, 1 - d / maxD));
  const mix = (min, max, t) => min + (max - min) * t;
  const debounce = (fn, ms) => {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  };

  function TextPressure(container, options) {
    if (!container || container.dataset.tpReady === "1") return;
    container.dataset.tpReady = "1";

    const opts = Object.assign(
      {
        text: container.dataset.text || container.textContent.trim() || "Hello!",
        flex: true,
        width: true,
        weight: true,
        italic: false,
        alpha: false,
        scale: false,
        minFontSize: 42,
        maxFontSize: 240,
        // Axis ranges (far-from-cursor → at-cursor). Tuned for Roboto Flex
        // and for legibility: even the extremes stay readable.
        wghtMin: 320, wghtMax: 900,
        wdthMin: 64,  wdthMax: 151,
        italMin: 0,   italMax: 1,
        alphaMin: 0.35, alphaMax: 1,
      },
      options || {}
    );

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const chars = Array.from(opts.text);

    // ---- Build DOM: one <h1> with a <span> per character ----
    container.innerHTML = "";
    const title = document.createElement("h1");
    title.className = "text-pressure" + (opts.flex ? " flex" : "");
    title.setAttribute("aria-label", opts.text);
    const spans = chars.map((ch) => {
      const s = document.createElement("span");
      s.setAttribute("aria-hidden", "true");
      s.dataset.char = ch;
      s.textContent = ch === " " ? " " : ch;
      title.appendChild(s);
      return s;
    });
    container.appendChild(title);

    const mouse = { x: 0, y: 0 };   // eased pointer
    const cursor = { x: 0, y: 0 };  // raw pointer

    // ---- Fit the font-size to the container width ----
    function setSize() {
      const rect = container.getBoundingClientRect();
      if (!rect.width) return false;   // not laid out yet — try again later
      let fs = rect.width / (chars.length / 2);
      // Cap by both an absolute max and ~30% of viewport height so the
      // word stays balanced and never overflows short/landscape screens.
      const vhCap = window.innerHeight * 0.3;
      fs = Math.max(opts.minFontSize, Math.min(opts.maxFontSize, vhCap, fs));
      title.style.fontSize = fs + "px";
      title.style.lineHeight = "1";

      if (opts.scale) {
        requestAnimationFrame(() => {
          const tr = title.getBoundingClientRect();
          if (tr.height > 0) {
            const y = rect.height / tr.height;
            title.style.transform = `scale(1, ${y})`;
            title.style.transformOrigin = "center top";
          }
        });
      }
      return true;
    }

    // Size + repaint together, so the resting/reduced-motion state is correct
    // even on frames where the rAF loop isn't running.
    function refresh() { if (setSize()) { centre(); paint(); } }

    // ---- Pointer tracking ----
    const onMouse = (e) => { cursor.x = e.clientX; cursor.y = e.clientY; };
    const onTouch = (e) => {
      const t = e.touches[0];
      if (t) { cursor.x = t.clientX; cursor.y = t.clientY; }
    };

    // Rest at the container's centre so the middle glyphs are emphasised
    function centre() {
      const r = container.getBoundingClientRect();
      mouse.x = cursor.x = r.left + r.width / 2;
      mouse.y = cursor.y = r.top + r.height / 2;
    }

    function paint() {
      const tr = title.getBoundingClientRect();
      const maxDist = tr.width / 2;
      if (maxDist <= 0) return;   // no geometry yet — keep the CSS default rather than forcing min
      for (const span of spans) {
        const r = span.getBoundingClientRect();
        const c = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        const t = prox(dist(mouse, c), maxDist);

        const wght = opts.weight ? Math.round(mix(opts.wghtMin, opts.wghtMax, t)) : 400;
        const wdth = opts.width ? Math.round(mix(opts.wdthMin, opts.wdthMax, t)) : 100;
        const ital = opts.italic ? mix(opts.italMin, opts.italMax, t).toFixed(2) : 0;

        const fvs = `'wght' ${wght}, 'wdth' ${wdth}, 'ital' ${ital}`;
        if (span.style.fontVariationSettings !== fvs) span.style.fontVariationSettings = fvs;

        if (opts.alpha) {
          const a = mix(opts.alphaMin, opts.alphaMax, t).toFixed(2);
          if (span.style.opacity !== a) span.style.opacity = a;
        }
      }
    }

    function isVisible() {
      const r = container.getBoundingClientRect();
      return r.bottom > 0 && r.top < window.innerHeight;
    }

    let rafId = null;
    function animate() {
      // ease the pointer for that fluid, trailing follow
      mouse.x += (cursor.x - mouse.x) / 15;
      mouse.y += (cursor.y - mouse.y) / 15;
      if (isVisible()) paint();   // skip layout work when the hero is scrolled away
      rafId = requestAnimationFrame(animate);
    }

    function start() {
      refresh();
      // Re-fit whenever the container gets/changes a real width (0 → N on load,
      // orientation changes, font swap). More reliable than window 'resize'.
      if ("ResizeObserver" in window) {
        new ResizeObserver(() => refresh()).observe(container);
      }
      window.addEventListener("resize", debounce(refresh, 120), { passive: true });
      if (reduced) return;   // reduced-motion: static resting state, no cursor follow
      window.addEventListener("mousemove", onMouse, { passive: true });
      window.addEventListener("touchmove", onTouch, { passive: true });
      rafId = requestAnimationFrame(animate);
    }

    // Variable-font metrics need the font ready before we measure widths
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(start);
    } else {
      start();
    }

    return { destroy() { if (rafId) cancelAnimationFrame(rafId); } };
  }

  window.TextPressure = TextPressure;

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-text-pressure]").forEach((el) => TextPressure(el));
  });
})();
