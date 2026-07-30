# RITUAL — a scroll-scrubbed cinematic coffee story

A premium, scroll-driven storytelling landing page where **a video is the hero and
the user controls it entirely by scrolling**. Built as vanilla HTML/CSS/JS — no
framework, no build step, no runtime dependencies.

> Scroll down and the pour advances; scroll up and it rewinds — frame-accurate,
> eased, and silky. Every section of copy is synchronized to the moment on screen.

---

## The source video, analyzed

The attached clip is a **10.04 s, 1280×720, 24 fps, H.264/bt709** product film: a
single continuous **pull-back reveal** of a steaming coffee cup.

| Time | Beat | What happens |
|------|------|--------------|
| 0–2 s | **The Crema** | Extreme macro on the espresso crema; steam; intimacy |
| 2–4 s | **The Reveal** | Camera dollies back; the rim and surface emerge from the dark |
| 4–6 s | **The Icon** | The siren logo rises into the light — recognition |
| 6–8 s | **The Cup** | The whole cup, resting on warm wood under a soft key light |
| 8–10 s | **The Ritual** | Steam settles into a final, inviting hero shot |

That single-shot arc is what makes it *perfect* for scrubbing: there are no cuts to
fight, so scroll position maps cleanly and continuously onto the timeline.

---

## Project structure

```
ritual/
├── index.html       # semantic markup: preloader, sticky stage, overlays, editorial sections
├── styles.css       # design system + layout + reduced-motion / static fallback
├── main.js          # scrub engine, overlay choreography, preloader, fallbacks
├── text-pressure.js # vanilla-JS port of the React Bits <TextPressure /> (hero word)
├── serve.mjs        # zero-dep static server with HTTP Range support (seeking)
├── README.md
└── assets/
    ├── ritual.mp4      # all-intra, scrub-optimized master (see below)
    ├── poster.jpg      # first frame (hero poster)
    ├── poster-mid.jpg  # social / og image
    └── poster-end.jpg  # CTA background
```

Run it:

```bash
node ritual/serve.mjs 4288      # → http://localhost:4288
```

A real static server (not `file://`) is required so the browser can issue **HTTP
Range** requests while seeking.

---

## Scroll → video synchronization (the core)

Three ideas working together:

**1. A pinned stage over a tall scroller.** `.scrolly` is `620vh` tall and provides
the scroll distance. Inside it, `.stage` is `position: sticky; top: 0; height:
100svh`, so one viewport of video stays pinned while you scroll ~5 screens. Progress
through the section is:

```js
progress = clamp(-scrolly.getBoundingClientRect().top, 0, total) / total;   // 0 … 1
targetTime = progress * video.duration;
```

**2. All-intra encoding for frame-perfect seeks.** A normal H.264 file only has a
keyframe every ~few seconds; seeking between them forces the decoder to walk from the
previous keyframe, which is exactly the jank you see on most "scrubby" sites. The
master is re-encoded so **every frame is a keyframe**:

```bash
ffmpeg -i source.mp4 -c:v libx264 -preset slow -crf 16 \
  -x264-params keyint=1:min-keyint=1:scenecut=0 \
  -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
  -movflags +faststart -an ritual.mp4
```

Now any `video.currentTime = t` resolves on the exact frame instantly. Quality is
kept at the source: native 1280×720, original aspect ratio, bt709 color, CRF 16
(visually lossless). The file grows (~2.9 MB → ~10.7 MB) because independent frames
don't share data — a deliberate quality-for-scrub trade, long-cached by the server.

**3. rAF easing so scroll jitter never reaches the video.** Scroll events are noisy
and bursty. Instead of seeking straight to `targetTime`, a `requestAnimationFrame`
loop eases a *displayed* time toward it:

```js
shownTime = lerp(shownTime, targetTime, 0.16);   // critically-damped feel
video.currentTime = shownTime;                    // exact frame, no decode lag
```

The lerp turns a staircase of scroll deltas into a continuous glide, and the loop
**stops itself** once `shownTime` reaches `targetTime` (`rafId = null`) so there is no
idle CPU when the user is still. This is the "perfectly smooth, no jumps" feel.

---

## Animation architecture

Everything is **progress-driven**, not time-driven, so motion is always locked to the
exact frame on screen — scrub backwards and it all reverses perfectly.

- **Overlay choreography.** Each chapter owns a scroll window `[start, end]` (data
  attributes). A trapezoidal *envelope* (`smoothstep` in, hold, `smoothstep` out)
  drives its `opacity`, a small `translateY`, and a `blur()` that resolves as it
  reaches full visibility — giving depth as chapters hand off. The hero has its own
  envelope that only fades *out*. Verified: at each beat exactly one overlay is at
  opacity 1, the rest at 0.
- **Interactive hero — TextPressure.** The hero word **STARBUCKS** is the React Bits
  `<TextPressure />` component ported to vanilla JS (`text-pressure.js`). Each letter is
  a `<span>` on the variable font **Roboto Flex**; a rAF loop eases a virtual pointer
  toward the cursor and sets each glyph's `font-variation-settings` (`wght` 320→900,
  `wdth` 64→151) by proximity — letters swell and stretch under the cursor and relax as
  it leaves. It fits its font-size to the container (capped at ~30vh so it never
  overflows), re-fits via `ResizeObserver`, gates its work when scrolled off-screen, and
  falls back to a calm static weight distribution under `prefers-reduced-motion`. The
  whole block fades up once the preloader clears (`body.is-ready`).
- **Editorial reveals.** Below the pin, an `IntersectionObserver` adds `.is-visible`
  for staggered fade-ups; the "in the cup" numbers count up once with cubic easing.
- **Chrome.** A top scroll-progress bar and a right-hand chapter rail (dot scales +
  label appears on the active beat) both read the same `progress` value.
- **Texture.** A tiny SVG `feTurbulence` grain (data-URI, `mix-blend: overlay`), a
  multiply color-grade, and an inset vignette add the cinematic finish.

---

## Performance

- **All-intra + rAF easing** keeps seeking on the GPU and off the main thread; the
  loop idles to zero when not scrolling.
- **Passive scroll listeners**; scroll reads are cheap (`getBoundingClientRect`),
  writes happen in rAF — no layout thrash.
- **No layout shift.** The video is absolutely positioned and `object-fit: cover`; the
  stage reserves its space; posters double as `poster`/`og:image`.
- **`content-visibility: auto`** on below-the-fold sections skips their render cost
  until needed.
- **GPU compositing** hints (`transform: translateZ(0)`, `backface-visibility`),
  `preload="auto"` + `<link rel=preload as=video>`, `+faststart` so playback metadata
  is at the front of the file, and a Range-capable server for partial fetches.
- **Smart caching** (`serve.mjs`): immutable media `max-age=86400`; HTML/CSS/JS
  `no-cache` so edits ship instantly (assets are also `?v=`-versioned).

---

## Responsive strategy

- Fluid everything via `clamp()` for type, spacing, and the vignette.
- `100svh` (small-viewport units) so mobile browser chrome never clips the stage.
- Layouts collapse: craft 3-up → 1 column, stats 4-up → 2, the rail hides its labels
  (then itself) on narrow screens, chapter alignment simplifies.
- Scrubbing works on modern mobile; an **iOS priming** step (`play().then(pause)` on
  first gesture) forces Safari to paint frames it otherwise withholds until playback.

---

## Accessibility

- **Semantic HTML**: real `<header>/<section>/<article>/<h1>…<h2>` carry the narrative,
  so the story is fully readable by assistive tech even though the video is
  `aria-hidden` decoration. A visually-hidden chapter summary anchors a skip link.
- **`prefers-reduced-motion`**: the tall scroller collapses to a normal document — a
  **user-controlled** `<video controls>` (no autoplay, no scroll-jacking) followed by
  the five chapters stacked as an editorial list. Full story, zero imposed motion.
- **Keyboard**: the page scrubs with the native scroll keys (Space, PgUp/PgDn,
  arrows); visible `:focus-visible` rings; a skip-to-story link.
- **Contrast & legibility**: a single, minimalist variable typeface (Roboto Flex for
  display, Inter for UI) at readable weights; near-white text with layered text-shadows
  and a grade layer guarantees contrast over the footage; generous whitespace throughout.

---

## Browser support

Chromium, Firefox, and Safari (desktop + modern mobile). The experience degrades
gracefully: no JS or reduced-motion → the static, readable narrative above; a slow
network → the preloader tracks real buffering and never traps the user (hard timeout).
