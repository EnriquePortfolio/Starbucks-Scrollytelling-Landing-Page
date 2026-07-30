/* ============================================================
   RITUAL — scroll-scrubbed video engine
   ------------------------------------------------------------
   Core idea:
   • A tall .scrolly section (620vh) provides scroll distance.
   • A sticky .stage pins one viewport of video in place.
   • Scroll progress (0..1) through the section maps to video.currentTime.
   • A rAF loop eases the *displayed* time toward the *target* time so
     scroll jitter never reaches the video — the pour feels liquid-smooth.
   • The source is re-encoded all-intra (every frame a keyframe), so any
     currentTime seek resolves on the exact frame with no decode lag.
   ============================================================ */

(() => {
  "use strict";

  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  const lerp  = (a, b, t) => a + (b - a) * t;
  // Smooth 0..1 ramp used for overlay envelopes
  const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const video     = document.getElementById("video");
  const scrolly   = document.getElementById("scrolly");
  const overlays  = Array.from(document.querySelectorAll(".overlay"));
  const railItems = Array.from(document.querySelectorAll("#rail-list li"));
  const topFill   = document.getElementById("topbar-fill");

  /* ----------------------------------------------------------
     Preloader — advance with real buffering progress
     ---------------------------------------------------------- */
  const preloader   = document.getElementById("preloader");
  const preFill     = document.getElementById("preloader-fill");
  const prePct      = document.getElementById("preloader-pct");
  let preloaderDone = false;

  function setPreload(pct) {
    pct = clamp(Math.round(pct), 0, 100);
    if (preFill) preFill.style.width = pct + "%";
    if (prePct)  prePct.textContent = pct;
  }

  function bufferedFraction() {
    try {
      if (video.duration && video.buffered.length) {
        return video.buffered.end(video.buffered.length - 1) / video.duration;
      }
    } catch (_) {}
    return 0;
  }

  function finishPreloader() {
    if (preloaderDone) return;
    preloaderDone = true;
    setPreload(100);
    setTimeout(() => {
      preloader.classList.add("is-done");
      // Trigger the masked hero text reveal once the stage is visible
      document.body.classList.add("is-ready");
    }, 350);
    // Nudge to the first frame so the poster→video handoff is seamless
    try { video.currentTime = 0.0001; } catch (_) {}
    if (!prefersReduced) onScroll(); // paint initial overlay state
  }

  // Poll buffering; resolve when we have a comfortable head start or the
  // browser reports it can play through. Hard timeout guards flaky networks.
  let preStart = performance.now();
  function pollPreload() {
    if (preloaderDone) return;
    const frac = bufferedFraction();
    const elapsed = performance.now() - preStart;
    // fake a little floor progress so the bar always feels alive
    const shown = Math.max(frac * 100, Math.min(96, elapsed / 60));
    setPreload(shown);
    if (frac >= 0.35 || video.readyState >= 4) { finishPreloader(); return; }
    if (elapsed > 9000 && video.readyState >= 2) { finishPreloader(); return; }
    requestAnimationFrame(pollPreload);
  }

  video.addEventListener("loadedmetadata", initEngine, { once: true });
  video.addEventListener("canplaythrough", finishPreloader);
  video.addEventListener("error", () => finishPreloader());
  // If the video was cached, metadata/ready state may already be here
  if (video.readyState >= 1) initEngine();
  if (video.readyState >= 3) finishPreloader();
  // Safety: never trap the user behind the loader
  setTimeout(finishPreloader, 12000);
  requestAnimationFrame(pollPreload);

  /* ----------------------------------------------------------
     iOS priming — Safari won't paint a <video> frame until it
     has played once. Prime it (muted) on first user gesture.
     ---------------------------------------------------------- */
  let primed = false;
  function primeVideo() {
    if (primed) return;
    primed = true;
    const p = video.play();
    if (p && p.then) p.then(() => video.pause()).catch(() => {});
    else video.pause();
  }
  ["touchstart", "pointerdown", "click", "keydown"].forEach((ev) =>
    window.addEventListener(ev, primeVideo, { once: true, passive: true })
  );

  /* ----------------------------------------------------------
     Scrub engine
     ---------------------------------------------------------- */
  let duration   = 0;
  let targetTime = 0;   // where scroll wants the video
  let shownTime  = 0;   // eased value actually seeked to
  let rafId      = null;
  let progress   = 0;
  let engineReady = false;

  function initEngine() {
    if (engineReady) return;   // metadata can arrive via event *or* be already present
    engineReady = true;
    duration = video.duration || 10;
    video.pause();

    if (prefersReduced) {
      enableReducedFallback();
      return;
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    onScroll();
  }

  function computeProgress() {
    const rect  = scrolly.getBoundingClientRect();
    const total = scrolly.offsetHeight - window.innerHeight;
    const scrolled = clamp(-rect.top, 0, total);
    return total > 0 ? scrolled / total : 0;
  }

  function onScroll() {
    progress   = computeProgress();
    targetTime = progress * duration;
    updateOverlays(progress);
    updateChrome(progress);
    if (rafId === null) rafId = requestAnimationFrame(tick);
  }

  function tick() {
    // Ease displayed time toward the scroll target.
    // 0.16 keeps it responsive yet silky; snap when close enough.
    const diff = targetTime - shownTime;
    if (Math.abs(diff) < 0.0016) {
      shownTime = targetTime;
    } else {
      shownTime = lerp(shownTime, targetTime, 0.16);
    }

    const t = clamp(shownTime, 0, duration - 1e-3);
    // Assign only on a meaningful delta; all-intra seeks are cheap & exact.
    if (Math.abs(video.currentTime - t) > 1e-3) {
      video.currentTime = t;
    }

    if (Math.abs(targetTime - shownTime) > 0.0016) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = null;
    }
  }

  /* ----------------------------------------------------------
     Overlay choreography — each overlay owns a scroll window
     [start,end]; opacity/translate/blur ride a trapezoid so it
     eases in, holds, and eases out precisely with the footage.
     ---------------------------------------------------------- */
  const timeline = overlays.map((el) => {
    const role = el.dataset.role;
    if (role === "hero") {
      return { el, role, start: 0, end: 0.09 };
    }
    return {
      el, role: "chapter",
      start: parseFloat(el.dataset.start),
      end:   parseFloat(el.dataset.end),
    };
  });

  function envelope(p, start, end, isHero) {
    if (p < start || p > end) return 0;
    const span = end - start;
    const local = (p - start) / span;
    if (isHero) {
      // Hero is fully visible at the very top, then fades out only
      return 1 - smooth(local);
    }
    const fade = 0.28; // portion used for in/out ramps
    const inA  = smooth(clamp(local / fade, 0, 1));
    const outA = 1 - smooth(clamp((local - (1 - fade)) / fade, 0, 1));
    return Math.min(inA, outA);
  }

  function updateOverlays(p) {
    for (const item of timeline) {
      const isHero = item.role === "hero";
      const a = envelope(p, item.start, item.end, isHero);
      item.el.style.opacity = a.toFixed(3);
      if (isHero) {
        const y = (1 - a) * -40;
        item.el.style.transform = `translate3d(0, ${y}px, 0)`;
        item.el.style.filter = a < 0.99 ? `blur(${(1 - a) * 6}px)` : "none";
        item.el.style.pointerEvents = a > 0.5 ? "auto" : "none";
      } else {
        // slight rise + depth as it comes and goes
        const y = (1 - a) * 30;
        item.el.style.transform = `translate3d(0, ${y}px, 0)`;
        item.el.style.filter = a < 0.98 ? `blur(${(1 - a) * 5}px)` : "none";
      }
    }
  }

  function updateChrome(p) {
    if (topFill) topFill.style.width = (p * 100).toFixed(2) + "%";
    // rail active state
    let activeIdx = -1;
    railItems.forEach((li, i) => {
      const at = parseFloat(li.dataset.at);
      const near = Math.abs(p - at) < 0.11;
      li.classList.toggle("is-active", near);
      li.classList.toggle("is-past", p > at + 0.11);
      if (near) activeIdx = i;
    });
  }

  /* ----------------------------------------------------------
     Reduced-motion / fallback: collapse the tall scroller, let
     the video breathe as a slow autoplay loop, reveal chapters
     as ordinary stacked sections. Full narrative preserved.
     ---------------------------------------------------------- */
  function enableReducedFallback() {
    scrolly.classList.add("is-static");
    // Offer the film as an accessible, user-controlled video — no autoplay,
    // no scroll-driven motion. The stacked chapters carry the full story.
    video.removeAttribute("aria-hidden");
    video.controls = true;
    video.setAttribute("aria-label", "Coffee film: the crema, the reveal, the icon, the cup, the ritual");
    video.currentTime = 0;
  }

  /* ----------------------------------------------------------
     Reveal-on-scroll for editorial sections
     ---------------------------------------------------------- */
  const revealEls = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && !prefersReduced) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("is-visible");
            io.unobserve(e.target);
            if (e.target.classList.contains("stat")) animateStat(e.target);
          }
        }
      },
      { threshold: 0.2, rootMargin: "0px 0px -8% 0px" }
    );
    revealEls.forEach((el) => io.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add("is-visible"));
    document.querySelectorAll(".stat").forEach(animateStat);
  }

  /* Count-up numbers */
  function animateStat(stat) {
    const num = stat.querySelector(".stat__num");
    if (!num || num.dataset.done) return;
    num.dataset.done = "1";
    const to = parseFloat(num.dataset.to) || 0;
    const suffix = num.dataset.suffix || "";
    if (prefersReduced) { num.textContent = to + suffix; return; }
    const dur = 1100;
    const t0 = performance.now();
    (function step(now) {
      const k = clamp((now - t0) / dur, 0, 1);
      const eased = 1 - Math.pow(1 - k, 3);
      num.textContent = Math.round(to * eased) + suffix;
      if (k < 1) requestAnimationFrame(step);
    })(performance.now());
  }

  /* ----------------------------------------------------------
     Replay: smooth-scroll back to the top of the story
     ---------------------------------------------------------- */
  document.querySelectorAll("[data-scroll-top]").forEach((a) =>
    a.addEventListener("click", (e) => {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: prefersReduced ? "auto" : "smooth" });
    })
  );

  document.getElementById("year").textContent = new Date().getFullYear();
})();
