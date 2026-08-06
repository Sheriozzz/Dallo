import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
gsap.registerPlugin(ScrollTrigger);

// ===========================================================================
// HERO — portrait entrance, SVG-mask photo reveal, hero-wide grain flicker
// ===========================================================================

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function initHero() {
  const tl = gsap.timeline();
  tl.from('.hero-portrait', { opacity: 0, duration: 1.2, ease: 'power2.out' });

  if (prefersReducedMotion) return; // skip all loops below entirely

  initHeroReveal();
  animateHeroColorCycle();
  animateHeroGrain();
}

// Everything about the hero "light" is computed here, every frame, as a
// blend of three inputs — same as before:
//   1. idle ambient drift/breathe (per-blob sine waves) so it's alive even
//      with no audio and the mouse elsewhere
//   2. audio — each of the 3 reveal points is assigned its OWN frequency
//      band (low/mid/high) rather than all reading the same bass average,
//      so they don't pulse in lockstep
//   3. mouse position over the hero, which nudges the cluster toward the
//      cursor once it's outside the cluster's current visual edge
// The output, though, is completely different from the old version: instead
// of writing a `transform` string onto 3 blurred/photo-cropped DOM divs
// every frame (which both caused the warping — each div was re-cropping its
// OWN copy of the photo as its box's aspect changed — and was the main
// performance cost, since a big CSS `filter: blur()` was being recalculated
// on a large region 60x/sec), this now only sets cx/cy/r on 3 <circle>
// elements inside #hero-reveal-mask (defined in index.html). The blur lives
// once, statically, in that mask's feGaussianBlur. The actual background
// photo (.hero-bg-photo) is never touched at all — it's one static image,
// which is what makes the reveal read as a real photo instead of a warping
// crop.
function initHeroReveal() {
  // Touch/no-hover devices get a completely separate reveal implementation
  // (see initMobileHeroReveal in the MOBILE APPEND-ONLY section) — this
  // hover/mousemove-driven system doesn't work on touch anyway, and running
  // both at once would fight over the same SVG circles every frame. This
  // check only ever matches touch-primary devices; a real mouse always
  // satisfies (hover: hover) and (pointer: fine), so desktop behavior here
  // is completely unaffected.
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const heroEl = document.getElementById('hero');
  const circles = ['reveal-c1', 'reveal-c2', 'reveal-c3'].map((id) => document.getElementById(id));
  const fadeCircles = ['reveal-pf1', 'reveal-pf2', 'reveal-pf3'].map((id) => document.getElementById(id));
  const blurFe = document.getElementById('reveal-blur-fe');
  const heroBaseRect = document.getElementById('hero-reveal-base');
  if (!heroEl || circles.some((c) => !c)) return;

  if (fadeCircles.some((c) => !c)) {
    console.warn('[hero reveal] portrait fade-mask circles not found — check index.html for #hero-portrait-fade-mask / reveal-pf1/2/3');
  }

  // Blur amount now differs by mute state — bigger/softer feather when
  // unmuted than when muted, set on the shared <feGaussianBlur> each frame
  // (cheap single attribute write, and it affects all 6 circles at once
  // since they share one filter).
  const MUTED_BLUR = 34; // was 20 — bigger, softer feather so it reads more like a natural light falloff than a defined-edge circle
  const UNMUTED_BLUR = 52; // was 32 — same idea, kept proportionally bigger than muted

  // Position is now ALWAYS the cursor (muted or not) — the old fixed cluster
  // center + "reach toward cursor" system is gone. That's what fixes "audio
  // reactivity doesn't reach the top": there's no longer a fixed vertical
  // anchor point at all, so wherever you actually hover, that's where it
  // reveals. Audio (when unmuted) only pumps the RADIUS bigger/smaller.
  // Both the muted and unmuted branches now draw the 3 mask circles fully
  // concentric (same cx/cy/r) rather than at individually offset positions/
  // sizes — that per-circle variation used to read as one merged shape only
  // when the blur was much bigger; smaller blur made the mismatch visible
  // as a lopsided cluster instead of a clean circle.
  const BASE_RADIUS_FRAC = 0.18;

  // Unmuted radius: idle floor raised (bigger default/resting size, per
  // request), peak unchanged (max stays the same, per request).
  const UNMUTED_IDLE_SCALE = 1.5; // was 0.35 — bigger default/resting size
  const UNMUTED_PEAK_SCALE = 3; // unchanged — max stays the same per request

  // Muted cursor was matching the unmuted default exactly — now 20% smaller
  // than that, per request.
  const MUTED_HOVER_SCALE = UNMUTED_IDLE_SCALE * 0.8;

  const SHRINK_TRIGGER = 0.9;
  const SHRINK_STRENGTH = 0.55;
  const SHRINK_HOLD_FRAMES = 5;
  const shrinkHold = [0, 0, 0];

  const LEVEL_FLOOR = 0.04;
  const LEVEL_GAIN = 2.8; // was 4.5 — less sensitive to overall loudness; the actual min/max size (UNMUTED_IDLE_SCALE/PEAK_SCALE) is untouched
  const BEAT_THRESHOLD = 1.2; // was 1.12 — needs a clearer transient to register as a beat
  const BEAT_REF_SMOOTHING = 0.012;
  const BEAT_PUNCH = 0.4; // was 0.65 — each registered beat contributes less toward the max
  const DECAY = 0.776;
  const REFRACTORY_FRAMES = 6;

  const levelSmoothed = [0.1, 0.1, 0.1];
  const beatRef = [0.15, 0.15, 0.15];
  const punchEnv = [0, 0, 0];
  const refractory = [0, 0, 0];

  const audioResp = [
    { bandStart: 0.0, bandEnd: 0.85 },
    { bandStart: 0.05, bandEnd: 0.9 },
    { bandStart: 0.1, bandEnd: 1.0 },
  ];

  const PEAK_GRAY = 13; // full reveal — always used now, cutout fade is no longer audio-reactive

  // Light-reflection halo: a second, bigger, much weaker circle around the
  // main one, like how real light doesn't have a hard edge — it has a dim
  // ambient spread beyond the main bright spot. Reuses circles[1]/
  // fadeCircles[1] (previously just a redundant duplicate of circles[0]
  // now that everything's concentric) instead of adding new DOM/mask
  // elements. circles[2]/fadeCircles[2] are unused (r=0) — 3 circles were
  // left over from the old per-band cluster system, only 2 roles needed now.
  const HALO_RADIUS_MULT = 1.3; // was 1.2, per request
  const HALO_STRENGTH = 0.25;
  // HALO_COVER_GRAY/FILL removed as fixed constants — the halo's fill is
  // now computed dynamically inside applyReveal below, proportional to the
  // CURRENT outer/base reveal level (see initHeroBaseReveal, which sets
  // #hero-reveal-base's fill-opacity based on mute state). A fixed value
  // here was creating a visible dark ring once that outer level became
  // dynamic — the halo would end up darker than the (now lighter, 40%
  // see-through) background around it whenever unmuted.

  // Applies one main + one halo circle to both masks at once. mainFadeGray
  // is the numeric 0-255 fill for the portrait fade mask's main circle
  // (lower = more faded/more color showing); the halo gets a fill blended
  // 25% of the way from white toward that same color.
  //
  // Paint order matters here: SVG siblings paint in DOM order, later on
  // top. circles[0]/fadeCircles[0] (reveal-c1/reveal-pf1) come FIRST in
  // index.html, so they're used for the HALO (bigger, underneath); index 1
  // (reveal-c2/reveal-pf2) comes after, so it's the MAIN circle (smaller,
  // painted on top) — that's what lets the strong small core actually show
  // instead of being completely overpainted by the bigger, weaker halo.
  function applyReveal(cx, cy, mainR, mainFadeGray) {
    const cxs = cx.toFixed(1), cys = cy.toFixed(1);
    const haloR = mainR * HALO_RADIUS_MULT;

    // Matches #hero-reveal-base's current fill-opacity (see
    // initHeroBaseReveal) — 1 when muted, 0.6 when unmuted (40%
    // see-through). Computed every frame so it always tracks mute state
    // correctly, same reasoning as MUTED_BLUR/UNMUTED_BLUR just above.
    const outerAlpha = isMuted ? 1 : 0.6;
    const haloGray = Math.round(255 * outerAlpha * (1 - HALO_STRENGTH));
    const haloFill = `rgb(${haloGray}, ${haloGray}, ${haloGray})`;

    circles[0].setAttribute('cx', cxs);
    circles[0].setAttribute('cy', cys);
    circles[0].setAttribute('r', Math.max(0, haloR).toFixed(1));
    circles[0].setAttribute('fill', haloFill);

    circles[1].setAttribute('cx', cxs);
    circles[1].setAttribute('cy', cys);
    circles[1].setAttribute('r', Math.max(0, mainR).toFixed(1));
    // circles[1]'s fill is never touched — stays the static #000000 from
    // index.html (full-strength reveal for the main circle).

    circles[2].setAttribute('r', '0');

    if (fadeCircles[0]) {
      const haloFadeGray = Math.round(255 - (255 - mainFadeGray) * HALO_STRENGTH);
      fadeCircles[0].setAttribute('cx', cxs);
      fadeCircles[0].setAttribute('cy', cys);
      fadeCircles[0].setAttribute('r', Math.max(0, haloR).toFixed(1));
      fadeCircles[0].setAttribute('fill', `rgb(${haloFadeGray}, ${haloFadeGray}, ${haloFadeGray})`);
    }
    if (fadeCircles[1]) {
      fadeCircles[1].setAttribute('cx', cxs);
      fadeCircles[1].setAttribute('cy', cys);
      fadeCircles[1].setAttribute('r', Math.max(0, mainR).toFixed(1));
      fadeCircles[1].setAttribute('fill', `rgb(${mainFadeGray}, ${mainFadeGray}, ${mainFadeGray})`);
    }
    if (fadeCircles[2]) fadeCircles[2].setAttribute('r', '0');
  }

  let isHovering = false;
  // Raw viewport coordinates from the mousemove event — cheap to store, no
  // geometry read happens on the event itself anymore (see below).
  let rawClientX = 0, rawClientY = 0;
  // Smoothed (eased) local position, updated once per tick — this is what
  // actually drives the circles. Easing toward the raw target instead of
  // snapping to it every event is what removes the jittery feel, since raw
  // mousemove events don't fire in sync with the display's frame timing.
  let smoothX = 0, smoothY = 0, smoothInit = false;

  // rect is refreshed on resize AND scroll now (previously only resize) —
  // rect.top/left are viewport-relative, and this section is much taller
  // than one viewport, so scroll position matters. Refreshing here (a
  // handful of times per scroll gesture) instead of on every single
  // mousemove event (which could fire 100+ times/sec) is the other half of
  // the smoothness fix — it removes a layout read from the hot path.
  let rect = heroEl.getBoundingClientRect();
  function refreshRect() { rect = heroEl.getBoundingClientRect(); }
  window.addEventListener('resize', refreshRect);
  window.addEventListener('scroll', refreshRect, { passive: true });
  if ('ResizeObserver' in window) new ResizeObserver(refreshRect).observe(heroEl);

  let heroVisible = true;
  let tickScheduled = false;
  function scheduleTick() {
    if (tickScheduled || !heroVisible) return;
    tickScheduled = true;
    requestAnimationFrame(tick);
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      heroVisible = entries[0].isIntersecting;
      if (heroVisible) scheduleTick();
    }, { threshold: 0 }).observe(heroEl);
  }

  heroEl.addEventListener('mousemove', (e) => {
    rawClientX = e.clientX;
    rawClientY = e.clientY;
  });
  heroEl.addEventListener('mouseenter', (e) => {
    isHovering = true;
    // Snap smoothing to the entry point immediately — otherwise the circle
    // would visibly glide in from wherever it last was (e.g. 0,0).
    rawClientX = e.clientX;
    rawClientY = e.clientY;
    smoothX = e.clientX - rect.left;
    smoothY = e.clientY - rect.top;
    smoothInit = true;
  });
  heroEl.addEventListener('mouseleave', () => { isHovering = false; });

  let audioFreqData;
  let t = 0;

  function tick() {
    tickScheduled = false;
    t += 0.01;

    // Synced every frame, before any branching below, so this is always
    // correct regardless of HOW isMuted last changed — a click on the mute
    // button, or the hero-scope observer's force-mute when scrolling away
    // (which sets isMuted programmatically, not via a click). The previous
    // approach (a separate click-only listener) missed that second case
    // entirely, leaving this stuck at a stale value and mismatched against
    // the halo's own per-frame computation below — that mismatch was
    // exactly the "halo returns with this glitch" bug on scroll back.
    if (heroBaseRect) heroBaseRect.setAttribute('fill-opacity', isMuted ? '1' : '0.6');

    if (!isHovering) {
      // Fully dark, regardless of mute state — position/radius only exist
      // while actively hovering now.
      circles.forEach((c) => c.setAttribute('r', '0'));
      fadeCircles.forEach((c) => { if (c) c.setAttribute('r', '0'); });
      scheduleTick();
      return;
    }

    const targetX = rawClientX - rect.left;
    const targetY = rawClientY - rect.top;
    if (!smoothInit) { smoothX = targetX; smoothY = targetY; smoothInit = true; }
    smoothX += (targetX - smoothX) * 0.3;
    smoothY += (targetY - smoothY) * 0.3;

    const muted = isMuted;
    if (blurFe) blurFe.setAttribute('stdDeviation', muted ? MUTED_BLUR : UNMUTED_BLUR);

    if (muted) {
      // Muted: fixed comfortable radius, gentle breathe only, no audio work
      // at all (skips getAnalyser()/getByteFrequencyData entirely — no
      // point paying for FFT reads nobody's driving anything with).
      const breathe = 1 + Math.sin(t * 1.2) * 0.06;
      const r = rect.width * BASE_RADIUS_FRAC * MUTED_HOVER_SCALE * breathe;
      applyReveal(smoothX, smoothY, r, PEAK_GRAY);
      scheduleTick();
      return;
    }

    // Unmuted + hovering: position is the cursor (same as muted branch),
    // but radius is audio-driven — same band/beat-detection approach as
    // before, just feeding radius instead of an independent cluster position.
    const currentAnalyser = getAnalyser();
    let freqData = null;
    if (currentAnalyser) {
      if (!audioFreqData) audioFreqData = new Uint8Array(currentAnalyser.frequencyBinCount);
      currentAnalyser.getByteFrequencyData(audioFreqData);
      freqData = audioFreqData;
    }

    let scaleSum = 0;

    circles.forEach((circle, i) => {
      const a = audioResp[i];

      let level = 0;
      if (freqData) {
        const start = Math.max(0, Math.floor(freqData.length * a.bandStart));
        const end = Math.max(start + 1, Math.floor(freqData.length * a.bandEnd));
        let sum = 0;
        for (let j = start; j < end; j++) sum += freqData[j];
        level = (sum / (end - start)) / 255;
      }

      levelSmoothed[i] += (level - levelSmoothed[i]) * 0.4;
      const normLevel = Math.max(0, (levelSmoothed[i] - LEVEL_FLOOR) / (1 - LEVEL_FLOOR));

      if (refractory[i] > 0) refractory[i]--;
      if (level > beatRef[i] * BEAT_THRESHOLD && level > LEVEL_FLOOR * 2 && refractory[i] === 0) {
        punchEnv[i] = Math.min(1, punchEnv[i] + BEAT_PUNCH);
        refractory[i] = REFRACTORY_FRAMES;
      } else {
        punchEnv[i] *= DECAY;
      }
      beatRef[i] += (level - beatRef[i]) * BEAT_REF_SMOOTHING;

      let drive = Math.min(1, normLevel * LEVEL_GAIN * 0.3 + punchEnv[i] * 0.9);

      if (drive >= SHRINK_TRIGGER && shrinkHold[i] === 0) {
        shrinkHold[i] = SHRINK_HOLD_FRAMES;
      }
      if (shrinkHold[i] > 0) {
        drive *= 1 - SHRINK_STRENGTH;
        punchEnv[i] *= 0.5;
        shrinkHold[i]--;
      }

      const clampedScale = Math.min(
        UNMUTED_PEAK_SCALE,
        Math.max(UNMUTED_IDLE_SCALE, UNMUTED_IDLE_SCALE + (UNMUTED_PEAK_SCALE - UNMUTED_IDLE_SCALE) * drive)
      );
      scaleSum += clampedScale;
    });

    const avgScale = scaleSum / circles.length;
    const r = rect.width * BASE_RADIUS_FRAC * avgScale;

    // Cutout fade is no longer audio-reactive — always fully reveals inside
    // the circle bounds now, same as the muted branch, instead of fading
    // in/out with loudness.
    applyReveal(smoothX, smoothY, r, PEAK_GRAY);

    scheduleTick();
  }
  scheduleTick();
}

// The hero color-grade is now a single static brand red (#cd010c) rather
// than a BPM-timed hue cycle — set once from the --color-hero-tint token so
// it stays in sync if the theme color changes. (Kept as a function so the
// initHero call site doesn't need touching; it just no longer animates.)
function animateHeroColorCycle() {
  const el = document.querySelector('.hero-color-filter');
  if (!el) return;
  const tint = getComputedStyle(document.documentElement)
    .getPropertyValue('--color-hero-tint')
    .trim();
  el.style.background = tint || '#cd010c';
}

// Re-seeds the hero-wide SVG grain filter a few times a second — cheap
// flicker without re-rendering every frame. Separate from the canvas's own
// per-frame grain further down, which is real pixel noise, not an SVG filter.
function animateHeroGrain() {
  const turbulence = document.getElementById('grain-turbulence');
  if (!turbulence) return;

  // Was 90ms, then 130ms. Slowed further to 160ms for a calmer, smoother
  // flicker rather than a busy one — still restarts numOctaves=4 (see
  // index.html) frequently enough to read as film-grain flicker, not a
  // static texture.
  setInterval(() => {
    turbulence.setAttribute('seed', String(Math.floor(Math.random() * 300)));
  }, 160);
}

// ===========================================================================
// AUDIO PLAYER — single track (Dallo - Feh Eh), Web Audio API analyser feeds
// the visualizer (already wired below, ahead of the dedicated reactivity pass)
// ===========================================================================

// Assumed filename — spaces in the original title cause URL/encoding
// headaches, so this expects the file saved as feh-eh.mp3. Rename the file
// (or this path) to match if you kept the original name.
const TRACK = { title: 'Feh Eh', src: '/assets/audio/feh-eh.mp3' };
const TRACK_VOLUME = 0.66; // was 0.6 — 10% louder

let audioCtx, analyser, sourceNode, audioEl, isMuted = true;

function initAudioPlayer() {
  const container = document.getElementById('audio-player');
  container.innerHTML = `
    <button id="mute-toggle" class="audio-player__mute is-muted" type="button" aria-pressed="true" aria-label="Unmute">
      <svg viewBox="0 0 24 24" class="icon-muted" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M11 5 6 9H2v6h4l5 4V5z" />
        <line x1="23" y1="9" x2="17" y2="15" />
        <line x1="17" y1="9" x2="23" y2="15" />
      </svg>
      <svg viewBox="0 0 24 24" class="icon-unmuted" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M11 5 6 9H2v6h4l5 4V5z" />
        <path d="M15.5 8.5a5 5 0 0 1 0 7" />
        <path d="M18.5 5.5a9 9 0 0 1 0 13" />
      </svg>
    </button>
    <span class="audio-player__hint">Unmute for<br>better experience</span>
  `;

  audioEl = new Audio(TRACK.src);
  audioEl.loop = true;
  audioEl.volume = TRACK_VOLUME;
  audioEl.crossOrigin = 'anonymous';
  audioEl.muted = true; // starts muted — browsers block unmuted autoplay; the
                        // mute button is the "please let me hear this" gesture

  const TRACK_START_TIME = 5; // skips the first 5 seconds
  audioEl.currentTime = TRACK_START_TIME; // works in most browsers even pre-metadata
  audioEl.addEventListener('loadedmetadata', () => {
    // fallback: some browsers ignore currentTime set before metadata loads
    if (audioEl.currentTime < TRACK_START_TIME) audioEl.currentTime = TRACK_START_TIME;
  }, { once: true });

  setupAudioGraph();

  // Autoplay muted is generally allowed without a user gesture; if the
  // browser still blocks it, fall back to starting on first click anywhere.
  audioEl.play().catch(() => {
    document.addEventListener('click', () => audioEl.play(), { once: true });
  });

  const muteBtn = document.getElementById('mute-toggle');
  const hint = container.querySelector('.audio-player__hint');
  muteBtn.addEventListener('click', () => {
    // Core toggle + UI update happens FIRST and unconditionally — this is
    // what actually fixes "mute button stops responding after leaving and
    // returning to the hero a few times": previously, if audioCtx.resume()
    // or audioEl.play() threw (both touch the AudioContext, which can end
    // up in an unexpected state after repeated pause/mute cycles), the
    // uncaught error would silently kill the REST of this handler —
    // meaning isMuted never flipped and the button's UI never updated, so
    // it looked and behaved as if the click did nothing at all, on every
    // click after that point. Now the button's own state can never get
    // stuck regardless of what the audio side effects below do.
    isMuted = !isMuted;
    muteBtn.setAttribute('aria-pressed', String(isMuted));
    muteBtn.setAttribute('aria-label', isMuted ? 'Unmute' : 'Mute');
    muteBtn.classList.toggle('is-muted', isMuted);
    if (hint) hint.style.display = isMuted ? '' : 'none'; // no longer needed once sound is on

    try {
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) { /* button state above already updated regardless */ }

    audioEl.muted = isMuted;
    if (isMuted) {
      // Matches the scroll-out force-mute logic in initHeroAudioScope below
      // exactly (which reliably works, per report) — that one always calls
      // pause() too, this one previously didn't. Muting via the button was
      // leaving the element actively playing in the background (silently,
      // since .muted was true) rather than actually pausing it, which is
      // the real discrepancy between the two mute paths and the likely
      // cause of it eventually getting stuck.
      audioEl.pause();
    } else {
      // This was the actual cause of "unmute doesn't always work": toggling
      // .muted alone does nothing if the element happens to be PAUSED (e.g.
      // the initial autoplay attempt was blocked, or the hero-scope observer
      // below had paused it) — unmuting a paused element is still silent.
      // Explicitly (re)start playback whenever unmuting.
      audioEl.play().catch(() => {});
    }
  });

  initHeroAudioScope(container);
}

// Scopes the background track — and the mute button itself — to the hero:
// pauses playback and hides the button once the hero scrolls out of view.
// Leaving the hero also force-MUTES it (not just pauses) — otherwise
// returning would auto-resume sound from wherever it left off, which reads
// as "unmuting itself." Muting on exit means a return to the hero always
// requires an explicit, fresh click on the mute button, regardless of what
// state it was in before leaving.
function initHeroAudioScope(playerEl) {
  const heroEl = document.getElementById('hero');
  if (!heroEl || !('IntersectionObserver' in window)) return;

  const observer = new IntersectionObserver(
    (entries) => {
      const inHero = entries[0].isIntersecting;
      playerEl.classList.toggle('is-visible', inHero);
      if (!inHero) {
        audioEl.pause();
        if (!isMuted) {
          isMuted = true;
          audioEl.muted = true;
          const muteBtn = document.getElementById('mute-toggle');
          if (muteBtn) {
            muteBtn.classList.add('is-muted');
            muteBtn.setAttribute('aria-pressed', 'true');
            muteBtn.setAttribute('aria-label', 'Unmute');
          }
        }
      }
    },
    { threshold: 0.15 }
  );
  observer.observe(heroEl);
}

function setupAudioGraph() {
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 256;
  sourceNode = audioCtx.createMediaElementSource(audioEl);
  sourceNode.connect(analyser);
  analyser.connect(audioCtx.destination);
}

function getAnalyser() {
  return analyser;
}

// ===========================================================================
// HERO GRAIN — random noise tile, redrawn at a shifting offset every frame
// so it flickers like film grain instead of sitting static
// ===========================================================================

let grainCtx, grainPattern, grainTileSize;

function initHeroGrain() {
  const canvas = document.getElementById('visualizer-canvas');
  grainCtx = canvas.getContext('2d');

  const resize = () => {
    canvas.width = canvas.clientWidth * window.devicePixelRatio;
    canvas.height = canvas.clientHeight * window.devicePixelRatio;
  };
  resize();
  window.addEventListener('resize', resize);

  grainTileSize = 150;

  // Raw noise generated close to the tile's own size (110 vs 150), then
  // scaled up slightly + lightly blurred. The previous version (40→150,
  // ~3.75x upscale) softened way too much and made the grain look like huge
  // blobs — this is a much smaller upscale, just enough to round off sharp
  // single-pixel edges.
  const rawSize = 110;
  const raw = document.createElement('canvas');
  raw.width = raw.height = rawSize;
  const rawCtx = raw.getContext('2d');
  const imageData = rawCtx.createImageData(rawSize, rawSize);
  for (let i = 0; i < imageData.data.length; i += 4) {
    const v = Math.random() * 165;
    imageData.data[i] = imageData.data[i + 1] = imageData.data[i + 2] = v;
    imageData.data[i + 3] = Math.random() * 255; // uneven alpha = grainy, not flat
  }
  rawCtx.putImageData(imageData, 0, 0);

  const tile = document.createElement('canvas');
  tile.width = tile.height = grainTileSize;
  const tileCtx = tile.getContext('2d');
  tileCtx.filter = 'blur(1px)';
  tileCtx.drawImage(raw, 0, 0, grainTileSize, grainTileSize);
  grainPattern = grainCtx.createPattern(tile, 'repeat');

  const draw = () => {
    requestAnimationFrame(draw);
    grainCtx.clearRect(0, 0, canvas.width, canvas.height);
    grainCtx.save();
    grainCtx.globalAlpha = 0.18;
    grainCtx.globalCompositeOperation = 'overlay';
    grainCtx.translate(-Math.random() * grainTileSize, -Math.random() * grainTileSize);
    grainCtx.fillStyle = grainPattern;
    grainCtx.fillRect(0, 0, canvas.width + grainTileSize, canvas.height + grainTileSize);
    grainCtx.restore();
  };
  requestAnimationFrame(draw);
}

// ===========================================================================
// FEATURED TRACKS — horizontal carousel of hit songs (CD cover + title,
// each linking out to Spotify)
// ===========================================================================

const FEATURED_TRACKS = [
  { title: 'Tager El Henna', cover: '/assets/images/Henna.png', url: 'https://open.spotify.com/track/07CZ7WPMPK1ZKMb9GW49qE' },
  { title: 'El Segn Law Kan Genena', cover: '/assets/images/segn.png', url: 'https://open.spotify.com/track/0TZNS87SGYRescCC4U8kAT' },
  { title: 'Skoun - Remix', cover: '/assets/images/skoun.png', url: 'https://open.spotify.com/track/3I1J2S1l2eKXRqSJ9zXLCq' },
  { title: 'Taht El Shebak', cover: '/assets/images/Shebak.png', url: 'https://open.spotify.com/track/7eenr2BCCviQd0z5RgOh2n' },
  { title: 'Rehla', cover: '/assets/images/rehla.png', url: 'https://open.spotify.com/track/7yUFuNPZBVvrmUiO56a9ev' },
  { title: 'Be3younek El Soda', cover: '/assets/images/be3younek.png', url: 'https://open.spotify.com/track/6cEnO7AOW2HUh4FuQmYXg2' },
];

function initFeaturedTracks() {
  const list = document.getElementById('track-list');
  if (!list) return;

  // Fixed slots at offsets -3..3 relative to the current center track.
  // Only -2..2 are meant to be visually "in view" (clipped/faded by the
  // viewport CSS) — the +-3 pair exist purely as buffer so a slide has real
  // content to reveal, then get folded back into +-2 after each shift. This
  // is what makes the loop infinite: currentIndex just keeps incrementing
  // or decrementing and is wrapped modulo the track count on every render.
  const OFFSETS = [-3, -2, -1, 0, 1, 2, 3];
  let currentIndex = 0;
  let animating = false;

  const slots = OFFSETS.map((offset) => {
    const li = document.createElement('li');
    li.className = 'track-slot';
    const a = document.createElement('a');
    a.className = 'track-card';
    a.innerHTML = `<img class="track-card__cover" alt="" loading="lazy" /><p class="track-card__title"></p><span class="track-card__hint">&bull; Listen Now</span>`;
    li.appendChild(a);
    list.appendChild(li);

    // Hint follows the cursor within this card's own bounds — only does
    // anything while this card is the center one (CSS also gates its
    // visibility to .is-center:hover, this just needs to not do wasted work
    // otherwise).
    const hintEl = a.querySelector('.track-card__hint');
    a.addEventListener('mousemove', (e) => {
      if (!a.classList.contains('is-center')) return;
      const rect = a.getBoundingClientRect();
      hintEl.style.left = `${e.clientX - rect.left}px`;
      hintEl.style.top = `${e.clientY - rect.top}px`;
    });

    return { offset, a, img: a.querySelector('img'), title: a.querySelector('p') };
  });

  const trackAt = (i) => {
    const n = FEATURED_TRACKS.length;
    return FEATURED_TRACKS[((i % n) + n) % n];
  };

  function render() {
    slots.forEach(({ offset, a, img, title }) => {
      const track = trackAt(currentIndex + offset);
      if (img.dataset.src !== track.cover) {
        img.src = track.cover;
        img.dataset.src = track.cover;
        img.alt = `${track.title} cover`;
      }
      title.textContent = track.title;

      const isCenter = offset === 0;
      a.classList.toggle('is-center', isCenter);

      if (isCenter) {
        a.href = track.url;
        a.target = '_blank';
        a.rel = 'noopener';
        a.onclick = null;
        applyGlow(img, track);
      } else {
        a.removeAttribute('href');
        a.removeAttribute('target');
        const stepsToCenter = offset; // clicking a side card brings it to center
        a.onclick = (e) => {
          e.preventDefault();
          go(stepsToCenter);
        };
      }
    });
  }

  // Slides the whole row by `steps` slot-widths, then — once the slide
  // finishes — resets the transform to zero AND advances currentIndex/
  // re-renders in the exact same synchronous callback (the last rAF frame),
  // so there's no gap where the two could be out of sync for a frame.
  //
  // This is driven manually (transform written directly each frame) rather
  // than via the Web Animations API's fill:'forwards' + .cancel(): that
  // approach raced in practice — compositor-driven transform animations
  // aren't guaranteed to release in perfect lockstep with the JS call that
  // cancels them, which is exactly what produced the "wrong card flashes
  // center, then snaps to the right one" glitch. A plain rAF loop gives full
  // synchronous control over both the position and the content update.
  let queued = 0;

  function easeInOutCubic(x) {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  function go(steps) {
    if (steps === 0) return;
    if (animating) {
      // remember the click instead of dropping it, so rapid presses still
      // advance rather than being swallowed mid-animation
      queued += steps;
      return;
    }
    animating = true;

    // offsetWidth (not getBoundingClientRect) — the latter includes any
    // transform scale, which would give a wrong step distance if a card
    // happened to be hovered/scaled at click time.
    // Gap read from the actual CSS instead of a hardcoded 40px — the mobile
    // @media block (style.css) sets a different gap than desktop's 2.5rem,
    // and the hardcoded value was silently wrong there: the slide distance
    // was too long, so cards overshot past their correct resting position
    // before snapping back on render() — that's what looked like "gets
    // partly out of frame then readjusts." Reading it live gives the exact
    // same 40px on desktop (still 2.5rem there), so this changes nothing
    // there — it only fixes the value that was actually wrong.
    const trackGap = parseFloat(getComputedStyle(list).columnGap) || 40;
    const stepPx = slots[0].a.offsetWidth + trackGap;
    const distance = -steps * stepPx;
    const duration = 480;
    const start = performance.now();

    // hand the center highlight to the incoming slot NOW so its scale-up
    // (and the outgoing one's scale-down) eases during the slide instead of
    // popping at the end
    slots.forEach(({ offset, a }) => {
      a.classList.toggle('is-center', offset === steps);
    });

    function frame(now) {
      const t = Math.min(1, (now - start) / duration);
      list.style.transform = `translateX(${(distance * easeInOutCubic(t)).toFixed(2)}px)`;

      if (t < 1) {
        requestAnimationFrame(frame);
        return;
      }

      // final step: reset position and update content/index together,
      // synchronously — the browser can't paint in between these lines.
      //
      // Force the is-center swap inside render() to be instant: .track-card
      // has its own `transition: transform` for hover, and that transition
      // doesn't know or care that the list itself just snapped back — so
      // without this, the outgoing card would keep gently EASING its scale
      // back down at its now-revealed side position for another ~400ms
      // after the slide already finished. That lingering independent ease
      // is what read as "a second card flashes highlighted, then corrects."
      slots.forEach(({ a }) => { a.style.transition = 'none'; });
      list.style.transform = 'translateX(0)';
      currentIndex += steps;
      render();
      void list.offsetHeight; // force the transition:none to commit before undoing it
      requestAnimationFrame(() => {
        slots.forEach(({ a }) => { a.style.transition = ''; }); // hand back to the CSS-declared transition for normal hover use
      });

      animating = false;

      if (queued !== 0) {
        const nextSteps = queued;
        queued = 0;
        go(nextSteps);
      }
    }
    requestAnimationFrame(frame);
  }

  const prev = document.querySelector('.track-carousel__nav--prev');
  const next = document.querySelector('.track-carousel__nav--next');
  if (prev) prev.addEventListener('click', () => go(-1));
  if (next) next.addEventListener('click', () => go(1));

  render();
}

// Extracts the 2 most prominent colors from a cover image (via a small
// offscreen canvas + coarse color-bucketing) and applies their blend as the
// center card's glow, replacing the flat brand-red drop-shadow with
// something that matches each individual cover. Falls back to no glow at
// all if extraction fails for any reason (cross-origin, decode error, etc.)
// rather than showing a mismatched color.
const glowCache = new Map();

function applyGlow(imgEl, track) {
  if (glowCache.has(track.cover)) {
    setGlow(imgEl, glowCache.get(track.cover));
    return;
  }
  extractDominantBlend(track.cover)
    .then((color) => {
      glowCache.set(track.cover, color);
      setGlow(imgEl, color);
    })
    .catch(() => {
      glowCache.set(track.cover, null);
      setGlow(imgEl, null);
    });
}

function setGlow(imgEl, color) {
  if (!color) {
    imgEl.style.filter = '';
    return;
  }
  imgEl.style.setProperty('--glow-color', color);
  imgEl.classList.add('has-glow');
}

function extractDominantBlend(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Sample only the CENTER of the cover — these images are CD cases,
        // and the outer band is mostly transparent/gray plastic that was
        // dominating the old result. The disc art in the middle is what
        // should drive the color.
        const inset = Math.floor(size * 0.28);
        const buckets = new Map();

        for (let y = inset; y < size - inset; y++) {
          for (let x = inset; x < size - inset; x++) {
            const i = (y * size + x) * 4;
            const r = data[i], g = data[i + 1], b = data[i + 2], alpha = data[i + 3];
            if (alpha < 200) continue;

            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            const lum = (r + g + b) / 3;
            const sat = max === 0 ? 0 : (max - min) / max;

            // drop near-black, blown-out white, and washed-out grays — the
            // plastic case and drop shadows live here and aren't "the color"
            if (lum < 30 || lum > 235) continue;
            if (sat < 0.18) continue;

            const key = `${Math.round(r / 24)},${Math.round(g / 24)},${Math.round(b / 24)}`;
            const prev = buckets.get(key) || { weight: 0, r: 0, g: 0, b: 0, n: 0 };
            // weight by saturation AND mid-range luminance: a vivid mid-tone
            // counts far more than a large area of dull or very dark pixels,
            // which is what makes this pick the artwork instead of the case
            const midBias = 1 - Math.abs(lum - 140) / 140;
            prev.weight += sat * Math.max(0.15, midBias);
            prev.r += r; prev.g += g; prev.b += b; prev.n++;
            buckets.set(key, prev);
          }
        }

        const sorted = [...buckets.values()].sort((a, b) => b.weight - a.weight);
        if (sorted.length === 0) return resolve(null);

        // blend the top 2 weighted buckets, using each bucket's true average
        // color (not the quantized key) so the result isn't posterized
        const avg = (bk) => [bk.r / bk.n, bk.g / bk.n, bk.b / bk.n];
        const [r1, g1, b1] = avg(sorted[0]);
        const [r2, g2, b2] = sorted[1] ? avg(sorted[1]) : [r1, g1, b1];
        // top bucket weighted more heavily than the second
        const mixR = r1 * 0.65 + r2 * 0.35;
        const mixG = g1 * 0.65 + g2 * 0.35;
        const mixB = b1 * 0.65 + b2 * 0.35;

        // alpha 0.5 => was 0.4, raised 25% per request
        resolve(`rgba(${mixR.toFixed(0)}, ${mixG.toFixed(0)}, ${mixB.toFixed(0)}, 0.5)`);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = reject;
    img.src = src;
  });
}

// ===========================================================================
// LIVE EVENTS — old-TV YouTube player: videos embed inside the TV frame
// PNG's transparent screen hole, with an old-Sony channel-switch effect
// (blue screen + rolling dark strip + green OSD label + procedural static
// noise) and a thumbnail playlist below.
// ===========================================================================

const LIVE_VIDEOS = [
  { id: '0AAG-q1YJts' },
  { id: 'DOMeSqvdotA' },
  { id: 'm2qwqR6gxpk' },
  { id: 'uQ9aAu80gCA' },
  { id: 'QCbrN38qZGI' },
  { id: 'ySxDYJqLSaQ' },
  { id: 'PjAbQE_-nRw' },
  { id: '0LTJBNyIewE' },
  { id: 'kHbbbEzojBU' },
  { id: 'a2hmbjA0zlw' },
];

let tvCurrent = 0;
let tvSwitching = false;
let tvSoundEl = null;
let ytPlayer = null;
let tvIsPlaying = false; // driven by the real YouTube Player API — see initYtPlayer

// Sets .tv-wrap's height explicitly in pixels from its actual rendered
// width x the PNG's real ratio (1238/1336) — see the CSS comment on
// .tv-wrap for why this is JS-driven rather than a CSS-only aspect-ratio
// trick. Re-run on resize since the width is responsive (min(760px, 92vw)).
const TV_RATIO = 1238 / 1336;

function sizeTvWrap() {
  const wrap = document.querySelector('.tv-wrap');
  if (!wrap) return;
  const w = wrap.getBoundingClientRect().width;
  if (w > 0) wrap.style.height = `${(w * TV_RATIO).toFixed(2)}px`;
}

function initLiveEvents() {
  const playlist = document.getElementById('tv-playlist');
  const iframe = document.getElementById('tv-iframe');
  if (!playlist || !iframe) return;

  LIVE_VIDEOS.forEach((video, i) => {
    const li = document.createElement('li');
    li.className = 'tv-playlist__item';
    // thumbnails come straight from YouTube's thumbnail service — no local
    // image assets needed. Title starts as "Video N" (matching the on-screen
    // OSD) and is swapped for the real YouTube title once fetched below.
    li.innerHTML = `
      <img src="https://img.youtube.com/vi/${video.id}/hqdefault.jpg" alt="Video ${i + 1} thumbnail" loading="lazy" />
      <span>Video ${i + 1}</span>
    `;
    li.addEventListener('click', () => switchChannel(i));
    playlist.appendChild(li);
    fetchYoutubeTitle(video.id, li.querySelector('span'));
  });

  loadChannel(0, false); // initial video loads paused — the visitor presses play
  updateTvPlaylistUI();
  showTvLabel(0); // brief "VIDEO 1" OSD on load, like the TV just turned on

  sizeTvWrap();
  requestAnimationFrame(sizeTvWrap); // re-measure once layout/fonts have settled
  window.addEventListener('resize', sizeTvWrap);

  // up/down nav for the scroll-limited playlist (more videos than fit at once)
  const navUp = document.querySelector('.tv-playlist__nav--up');
  const navDown = document.querySelector('.tv-playlist__nav--down');
  const scrollStep = () => {
    const item = playlist.querySelector('.tv-playlist__item');
    return item ? item.getBoundingClientRect().height + 17.6 : 100; // 17.6px = the 1.1rem gap
  };
  if (navUp) navUp.addEventListener('click', () => playlist.scrollBy({ top: -scrollStep(), behavior: 'smooth' }));
  if (navDown) navDown.addEventListener('click', () => playlist.scrollBy({ top: scrollStep(), behavior: 'smooth' }));

  initTvGrain();
  initTvAura();
  initYtPlayer();
}

// Simulated ambient "TV glow in a dark room" — slowly cycles through a set
// of plausible on-screen hues rather than sampling the actual video's real
// colors, which isn't technically possible for a cross-origin YouTube
// iframe (canvas pixel access to iframe content is blocked by the browser's
// same-origin policy, not something that can be worked around client-side).
// White ambient glow by default (a TV's normal light in a dark room);
// briefly shifts blue in sync with the channel-switch blue screen, then
// back to white for the new video. No JS loop needed here at all — it's
// just a CSS custom property toggled at the same two moments switchChannel
// already toggles .tv-switch-fx's .is-active class.
function initTvAura() {
  const aura = document.querySelector('.tv-aura');
  if (!aura) return;
  aura.style.setProperty('--aura-color', '#ffffff');

  // Subtle flicker: small opacity jitter around the CSS base (0.32), like
  // real light from a screen rather than a perfectly flat glow. Random
  // interval (not a fixed CSS keyframe loop) so it doesn't read as an
  // obviously repeating pattern.
  const BASE_OPACITY = 0.32;
  const JITTER = 0.05; // stays subtle — +/-0.05 around the base

  function flicker() {
    // tvIsPlaying comes from the real YouTube Player API (see
    // initYtPlayer/attachYtPlayer) — holds steady at the base opacity
    // while paused instead of flickering regardless of playback state.
    aura.style.opacity = tvIsPlaying
      ? (BASE_OPACITY + (Math.random() - 0.5) * 2 * JITTER).toFixed(3)
      : BASE_OPACITY.toFixed(3);
    setTimeout(flicker, 90 + Math.random() * 160); // irregular timing, ~90-250ms
  }
  flicker();
}

// Same per-frame film-grain technique as the hero's grain (see
// initHeroGrain): a small tile of random noise, redrawn at a random offset
// every frame with 'overlay' blending so it flickers like real film/analog
// grain rather than sitting as a static texture. Separate canvas/context
// from the hero's — this one overlays the TV's video instead.
let tvGrainCanvas, tvGrainCtx, tvNoisePattern, tvNoiseTileSize;

function initTvGrain() {
  tvGrainCanvas = document.getElementById('tv-grain-canvas');
  if (!tvGrainCanvas) return;
  tvGrainCtx = tvGrainCanvas.getContext('2d');
  resizeTvGrainCanvas();
  window.addEventListener('resize', resizeTvGrainCanvas);
  setupTvGrainNoise();
  requestAnimationFrame(drawTvGrain);
}

function resizeTvGrainCanvas() {
  if (!tvGrainCanvas) return;
  tvGrainCanvas.width = tvGrainCanvas.clientWidth * window.devicePixelRatio;
  tvGrainCanvas.height = tvGrainCanvas.clientHeight * window.devicePixelRatio;
}

function setupTvGrainNoise() {
  tvNoiseTileSize = 150;
  const noiseCanvas = document.createElement('canvas');
  noiseCanvas.width = tvNoiseTileSize;
  noiseCanvas.height = tvNoiseTileSize;
  const nctx = noiseCanvas.getContext('2d');
  const imageData = nctx.createImageData(tvNoiseTileSize, tvNoiseTileSize);

  for (let i = 0; i < imageData.data.length; i += 4) {
    const v = Math.random() * 255;
    imageData.data[i] = v;
    imageData.data[i + 1] = v;
    imageData.data[i + 2] = v;
    imageData.data[i + 3] = Math.random() * 255;
  }
  nctx.putImageData(imageData, 0, 0);
  tvNoisePattern = tvGrainCtx.createPattern(noiseCanvas, 'repeat');
}

function drawTvGrain() {
  requestAnimationFrame(drawTvGrain);
  if (!tvGrainCtx || !tvNoisePattern) return;

  tvGrainCtx.clearRect(0, 0, tvGrainCanvas.width, tvGrainCanvas.height);
  tvGrainCtx.save();
  tvGrainCtx.globalAlpha = 0.16;
  tvGrainCtx.globalCompositeOperation = 'overlay';
  const offsetX = Math.floor(Math.random() * tvNoiseTileSize);
  const offsetY = Math.floor(Math.random() * tvNoiseTileSize);
  tvGrainCtx.translate(-offsetX, -offsetY);
  tvGrainCtx.fillStyle = tvNoisePattern;
  tvGrainCtx.fillRect(0, 0, tvGrainCanvas.width + tvNoiseTileSize, tvGrainCanvas.height + tvNoiseTileSize);
  tvGrainCtx.restore();
}

// Real titles for the playlist come from YouTube's public oEmbed endpoint —
// no API key needed. The on-screen TV label stays "VIDEO N" regardless (see
// showTvLabel) — only the playlist card text is replaced here. Falls back
// to leaving "Video N" in place if the fetch fails for any reason.
function fetchYoutubeTitle(videoId, span) {
  fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`)
    .then((res) => (res.ok ? res.json() : Promise.reject()))
    .then((data) => {
      if (data && data.title) span.textContent = data.title;
    })
    .catch(() => {
      /* leave the "Video N" fallback already in place */
    });
}

function loadChannel(i, autoplay) {
  const videoId = LIVE_VIDEOS[i].id;
  // Once the YouTube Player API has attached (see initYtPlayer), route
  // through it instead of setting src directly — loadVideoById/cueVideoById
  // keep the player's own state tracking (onStateChange) correctly in sync,
  // which a raw src swap would silently break.
  if (ytPlayer && typeof ytPlayer.loadVideoById === 'function') {
    if (autoplay) ytPlayer.loadVideoById(videoId);
    else ytPlayer.cueVideoById(videoId);
    return;
  }
  // Fallback for the very first load, before the API script has finished
  // loading — enablejsapi=1 is required for the Player API to be able to
  // attach to this iframe once it's ready. playsinline=1 is what actually
  // fixes "can't tap to pause/mute" on mobile — without it, iOS Safari
  // force-launches the video into the native OS fullscreen player on tap
  // instead of playing inline, which breaks in-page tap controls and jumps
  // straight past the TV frame visual entirely. Ignored on desktop/Android
  // (no effect there), so this is safe in the shared code.
  const iframe = document.getElementById('tv-iframe');
  iframe.src = `https://www.youtube.com/embed/${videoId}?rel=0&enablejsapi=1&playsinline=1&autoplay=${autoplay ? 1 : 0}`;
}

// Loads YouTube's IFrame Player API (once) and attaches it to the existing
// #tv-iframe — this is what makes real play/pause state available at all;
// a plain cross-origin <iframe> gives zero playback info by default. Used
// specifically so the TV aura's flicker (see initTvAura) can stop while the
// video is paused instead of flickering regardless of playback state.
function initYtPlayer() {
  if (window.YT && window.YT.Player) {
    attachYtPlayer();
    return;
  }
  if (!document.getElementById('youtube-iframe-api')) {
    const tag = document.createElement('script');
    tag.id = 'youtube-iframe-api';
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  }
  const prevReady = window.onYouTubeIframeAPIReady;
  window.onYouTubeIframeAPIReady = () => {
    if (typeof prevReady === 'function') prevReady();
    attachYtPlayer();
  };
}

function attachYtPlayer() {
  try {
    ytPlayer = new YT.Player('tv-iframe', {
      // playsinline explicitly set here too (not just in the fallback src
      // in loadChannel) — loadVideoById/cueVideoById don't go through that
      // URL at all once the player's attached, so if this player ever
      // initializes before the first channel load sets it via the URL,
      // playsinline could otherwise default to 0 (fullscreen-forcing) on
      // iOS. No effect on desktop/Android either way.
      playerVars: { playsinline: 1 },
      events: {
        onStateChange: (e) => {
          tvIsPlaying = e.data === YT.PlayerState.PLAYING;
        },
      },
    });
  } catch (e) {
    /* if this fails for any reason, the aura just flickers continuously
       instead of tracking play state — a reasonable degradation, not a
       broken experience */
  }
}

function updateTvPlaylistUI() {
  document.querySelectorAll('.tv-playlist__item').forEach((item, i) => {
    // no longer touches the span's text here — it holds the real fetched
    // YouTube title (or the "Video N" fallback) and must not be overwritten.
    // The .is-current class + its CSS (border + accent color) is what shows
    // which one is playing.
    item.classList.toggle('is-current', i === tvCurrent);
  });
}

// Scrolls the (scroll-limited) playlist so the selected item is centered in
// its visible window — covers clicking an item that's only partially
// visible (cut off by the top/bottom edge of the list frame), which
// otherwise stayed cut off after being selected.
function centerPlaylistItem(i) {
  const playlist = document.getElementById('tv-playlist');
  const items = playlist ? playlist.querySelectorAll('.tv-playlist__item') : null;
  const item = items ? items[i] : null;
  if (!playlist || !item) return;
  const target = item.offsetTop - (playlist.clientHeight - item.clientHeight) / 2;
  playlist.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
}

function showTvLabel(i) {
  const label = document.getElementById('tv-label');
  if (!label) return;
  label.textContent = `VIDEO ${i + 1}`;
  label.classList.add('is-visible');
  clearTimeout(showTvLabel._t);
  showTvLabel._t = setTimeout(() => label.classList.remove('is-visible'), 3000);
}

function switchChannel(i) {
  if (tvSwitching || i === tvCurrent) return;
  tvSwitching = true;
  tvCurrent = i;

  // Sound fires FIRST and unconditionally, before anything else in this
  // function — previously it ran after updateTvPlaylistUI()/
  // centerPlaylistItem(), so if either of those ever threw, the sound (and
  // everything after it) would silently never run. Wrapping those two in
  // try/catch as well so a future addition can't take the audio down again.
  playTvSwitchNoise();

  try {
    updateTvPlaylistUI();
    centerPlaylistItem(i);
  } catch (e) {
    /* cosmetic UI sync — must never block the actual channel switch */
  }

  // the hero's background track would talk over the performance video — if
  // it's audible, mute it (and keep the mute button's UI in sync)
  if (typeof audioEl !== 'undefined' && audioEl && !audioEl.muted) {
    isMuted = true;
    audioEl.muted = true;
    const muteBtn = document.getElementById('mute-toggle');
    if (muteBtn) {
      muteBtn.classList.add('is-muted');
      muteBtn.setAttribute('aria-pressed', 'true');
      muteBtn.setAttribute('aria-label', 'Unmute');
    }
  }

  const fx = document.querySelector('.tv-switch-fx');
  const aura = document.querySelector('.tv-aura');
  if (fx) fx.classList.add('is-active');
  if (aura) aura.style.setProperty('--aura-color', '#1d5df2'); // same blue as the switch screen
  showTvLabel(i);

  // swap the channel underneath the blue screen, then lift the effect —
  // timing tuned so the new video is already loading before the blue drops
  setTimeout(() => loadChannel(i, true), 450);
  setTimeout(() => {
    if (fx) fx.classList.remove('is-active');
    if (aura) aura.style.setProperty('--aura-color', '#ffffff');
    tvSwitching = false;
  }, 1150);
}

// Plays the 0:02-0:03 second of TV_Sound.mp3 — the real recorded channel-
// switch noise instead of the earlier procedurally-generated static.
// Reuses one <audio> element across switches rather than creating a new one
// each time. Wrapped in try/catch throughout: this is a nicety and must
// never block the actual channel switch.
const TV_SOUND_START = 2;
const TV_SOUND_END = 3;

function playTvSwitchNoise() {
  try {
    if (!tvSoundEl) {
      tvSoundEl = new Audio('/assets/audio/TV_Sound.mp3');
      tvSoundEl.preload = 'auto';
      tvSoundEl.volume = 0.51; // was 0.6 — 15% quieter still
    }

    const playClip = () => {
      try {
        tvSoundEl.currentTime = TV_SOUND_START;
        tvSoundEl.play().catch(() => {});
        clearTimeout(playTvSwitchNoise._stopTimer);
        playTvSwitchNoise._stopTimer = setTimeout(() => {
          tvSoundEl.pause();
        }, (TV_SOUND_END - TV_SOUND_START) * 1000);
      } catch (e) {
        /* never block the switch over sound */
      }
    };

    // seeking (currentTime) needs metadata loaded first; on the very first
    // switch the file may not have loaded yet
    if (tvSoundEl.readyState >= 1) {
      playClip();
    } else {
      tvSoundEl.addEventListener('loadedmetadata', playClip, { once: true });
    }
  } catch (e) {
    /* never block the switch over sound */
  }
}

// ===========================================================================
// UPCOMING SHOWS — date, venue/city, ticket link
// ===========================================================================

const EVENTS = [
  { date: '2026-09-12', city: 'Cairo, EG', venue: 'TBD', ticketUrl: '#' },
  { date: '2026-10-03', city: 'Milan, IT', venue: 'TBD', ticketUrl: '#' },
];

function initEvents() {
  const list = document.getElementById('events-list');
  EVENTS.forEach((ev) => {
    const li = document.createElement('li');
    li.className = 'events-list__item';
    li.innerHTML = `
      <span class="events-list__date">${formatDate(ev.date)}</span>
      <span class="events-list__location">${ev.venue} — ${ev.city}</span>
      <a class="events-list__link" href="${ev.ticketUrl}" target="_blank" rel="noopener">Get Tickets</a>
    `;
    list.appendChild(li);
  });
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

// ===========================================================================
// CONTACT — collab inquiry form
// ===========================================================================

function initContact() {
  const form = document.getElementById('contact-form');
  const success = document.getElementById('contact-success');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));

    // TODO: replace with real endpoint
    console.log('Contact form submitted', data);
    form.reset();

    form.hidden = true;
    if (success) success.hidden = false;
  });
}

// ===========================================================================
// SITE NAV — logo hover swap
// ===========================================================================

function initSiteNav() {
  const logoLink = document.querySelector('.site-logo-link');
  const logoImg = document.getElementById('site-logo');
  if (!logoLink || !logoImg) return;

  const DEFAULT_LOGO = '/assets/images/Dallo_Logo.svg';
  const HOVER_LOGO = '/assets/images/Dallo_Logo_White.svg';

  logoLink.addEventListener('mouseenter', () => { logoImg.src = HOVER_LOGO; });
  logoLink.addEventListener('mouseleave', () => { logoImg.src = DEFAULT_LOGO; });
}

// ===========================================================================
// DESKTOP CORE (locked) — append mobile-only fixes below the marker, not above
// ===========================================================================

initSiteNav();
initHero();
initAudioPlayer();
initHeroGrain();
initFeaturedTracks();
initLiveEvents();
initEvents();
initContact();

// --- MOBILE APPEND-ONLY ------------------------------------------------
// Add mobile bug fixes / overrides below this line only.

// Burger menu open/close + scroll-triggered gradient backdrop. The burger
// button and all its open-state styling are display:none outside the
// mobile @media block in style.css, so this is inert on desktop even
// though the listeners are always attached — clicking a hidden button is
// impossible, and toggling classes with no matching desktop CSS has no
// visible effect.
function initMobileNav() {
  const nav = document.querySelector('.site-nav');
  const burger = document.querySelector('.nav-burger');
  if (!nav || !burger) return;

  burger.addEventListener('click', () => {
    const isOpen = nav.classList.toggle('is-menu-open');
    burger.setAttribute('aria-expanded', String(isOpen));
    document.body.style.overflow = isOpen ? 'hidden' : '';
  });

  // Tapping a link closes the menu — otherwise the full-screen overlay
  // would still be covering the page after the jump-to-section happens.
  nav.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      nav.classList.remove('is-menu-open');
      burger.setAttribute('aria-expanded', 'false');
      document.body.style.overflow = '';
    });
  });

  window.addEventListener('scroll', () => {
    nav.classList.toggle('is-scrolled', window.scrollY > 20);
  }, { passive: true });
}

// Mobile hero reveal: touch devices don't have a persistent hover state, so
// the desktop cursor-driven system (initHeroReveal, guarded off for
// non-hover devices above) doesn't apply here at all. This is a self-
// contained replacement — same underlying SVG circles/masks, completely
// different driving logic:
//   - idle: slow automatic drift + "breathing" radius pulse, always running
//   - touch: the glow follows the touch point directly while held
//   - on release: eases from the touch point back to the idle drift over
//     ~1s instead of snapping, per request
//   - unmuted: radius becomes audio-reactive (same band/beat-detection
//     approach as the desktop version), same idle/touch position logic
function initMobileHeroReveal() {
  // Real desktop/mouse devices are fully handled by initHeroReveal above —
  // this only runs for touch-primary devices.
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const heroEl = document.getElementById('hero');
  const heroBgCover = document.querySelector('.hero-bg-cover');
  const heroPortrait = document.getElementById('hero-portrait');
  if (!heroEl || !heroBgCover || !heroPortrait) return;

  // Mobile-only fix: builds a CSS mask-image radial-gradient directly
  // instead of manipulating the SVG <circle>/<mask> elements desktop uses
  // (initHeroReveal above, untouched). That SVG-mask-reference technique
  // (mask: url(#id) pointing at an inline SVG <mask>) has long had
  // unreliable support in Safari/WebKit specifically — up to silently not
  // applying at all on real iPhones (it worked fine in Chrome DevTools'
  // phone emulation, which is still Chrome's own engine, not real WebKit,
  // so it never actually tested this). Setting mask-image via inline style
  // here overrides the shared CSS rule's mask: url(#...) for these two
  // elements ONLY on mobile — desktop keeps using the SVG circles exactly
  // as before, completely unaffected, since initHeroReveal never runs on a
  // touch device (guarded above) and this only ever touches these elements
  // from the mobile code path.
  function buildMaskGradient(cx, cy, mainR, haloR, alphaMain, alphaHalo, blurPx, outerAlpha = 1) {
    const p0 = Math.max(0, mainR);
    const p1 = p0 + blurPx;
    const p2 = Math.max(p1, haloR);
    const p3 = p2 + blurPx;
    return `radial-gradient(circle at ${cx.toFixed(1)}px ${cy.toFixed(1)}px, rgba(0,0,0,${alphaMain}) 0px, rgba(0,0,0,${alphaMain}) ${p0.toFixed(1)}px, rgba(0,0,0,${alphaHalo}) ${p1.toFixed(1)}px, rgba(0,0,0,${alphaHalo}) ${p2.toFixed(1)}px, rgba(0,0,0,${outerAlpha}) ${p3.toFixed(1)}px)`;
  }
  function setMask(el, gradient) {
    el.style.maskImage = gradient;
    el.style.webkitMaskImage = gradient;
    el.style.maskRepeat = 'no-repeat';
    el.style.webkitMaskRepeat = 'no-repeat';
  }
  function clearMask(el) {
    el.style.maskImage = 'none';
    el.style.webkitMaskImage = 'none';
  }

  const PEAK_GRAY = 13;
  const HALO_RADIUS_MULT = 1.3; // was 1.4 — matches desktop's ratio between the big/small beam, per request
  const HALO_STRENGTH = 0.25;
  // HALO_COVER_GRAY removed — the bg-cover halo's alpha is now computed
  // dynamically inside applyMobileReveal (proportional to bgOuterAlpha) —
  // see the comment there for why a fixed value created a visible dark
  // ring once the outer/base level became dynamic. The portrait layer's
  // halo is untouched (that layer's outer level is still fixed at 1, so a
  // constant is still correct there).
  const HALO_FADE_GRAY = Math.round(255 - (255 - PEAK_GRAY) * HALO_STRENGTH);
  const MOBILE_BLUR = 50; // back (bg-cover) layer — user-tuned value, keep as-is
  const FRONT_LAYER_BLUR = 70; // front (portrait) layer — user-tuned value, keep as-is

  // Portrait/top layer uses mainR directly as the baseline. The back beam
  // (bg-cover, revealing the red background) stays marginally bigger, per
  // request — but 10% (was flipped from smaller to bigger in the last pass)
  // read as a visibly separate second ring AND as the whole effect getting
  // bigger overall, since bgHaloR scales off it too. Desktop's version has
  // literally zero difference between its two layers (same mainR for both),
  // which is exactly why its two layers blend into what reads as one beam —
  // their edges coincide exactly.
  //
  // Fixed pixel offset instead of a multiplier — mainR fluctuates constantly
  // (breathing, touch, screen width), so a % ratio's actual pixel gap never
  // stays put either, which is why nailing an exact px target with a
  // multiplier was unreliable. This stays exactly 10px of diameter (5px of
  // radius) apart no matter what mainR currently is.
  const BG_LAYER_RADIUS_OFFSET_PX = 1; // was 3 — down to a flat 1px gap, per request
  const FRONT_LAYER_RADIUS_OFFSET_PX = 0; // was 1 — front stays at baseline, so the gap is exactly 1px

  function applyMobileReveal(cx, cy, mainR) {
    const frontMainR = mainR + FRONT_LAYER_RADIUS_OFFSET_PX;
    const bgMainR = mainR + BG_LAYER_RADIUS_OFFSET_PX;
    const bgHaloR = bgMainR * HALO_RADIUS_MULT;
    // Clamped to bgMainR/bgHaloR: the portrait sits ON TOP of the black
    // cover, so fading it only reveals color where the cover has ALSO
    // punched through underneath — if the portrait's own fade radius were
    // ever bigger than the cover's reveal radius, that outer ring would
    // fade into a still-opaque (black) cover instead of the red photo,
    // which is exactly the "back beam went dark and stayed big" bug. This
    // clamp makes the portrait's fade never outrun what's actually been
    // revealed beneath it.
    const portraitMainR = Math.min(frontMainR, bgMainR);
    const portraitHaloR = Math.min(frontMainR * HALO_RADIUS_MULT, bgHaloR);
    // Base-level red reveal, per request: while unmuted, the area OUTSIDE
    // the beam is 60% opaque (40% see-through to the red photo, was 25%)
    // instead of fully opaque — only affects the black-cover layer's
    // far-field "outer" gradient stop, so the beam's own near-field reveal
    // (fully punched through close to its center) is completely unaffected
    // either way. Portrait layer isn't touched at all — this is
    // specifically about the red background, not the portrait fade.
    const bgOuterAlpha = isMuted ? 1 : 0.6;
    // Proportional to bgOuterAlpha instead of a fixed value — this is the
    // actual fix for the black-ring artifact: the halo now always
    // represents "25% of the way from full reveal (0) to whatever the
    // CURRENT outer level is", so it stays correctly between the beam and
    // the background no matter what bgOuterAlpha currently is, rather than
    // occasionally being darker than the (now dynamic) background around it.
    const bgHaloAlpha = bgOuterAlpha * (1 - HALO_STRENGTH);
    setMask(heroBgCover, buildMaskGradient(cx, cy, bgMainR, bgHaloR, 0, bgHaloAlpha, MOBILE_BLUR, bgOuterAlpha));
    setMask(heroPortrait, buildMaskGradient(cx, cy, portraitMainR, portraitHaloR, PEAK_GRAY / 255, HALO_FADE_GRAY / 255, FRONT_LAYER_BLUR));
  }

  let rect = heroEl.getBoundingClientRect();
  const refreshRect = () => { rect = heroEl.getBoundingClientRect(); };
  window.addEventListener('resize', refreshRect);
  if ('ResizeObserver' in window) new ResizeObserver(refreshRect).observe(heroEl);

  // Shrunk from 0.26 — at the old value the beam was already ~88% of a
  // typical phone's screen width before any back/front size difference was
  // even applied, which is why no ratio in a reasonable range could ever
  // look different (both ends were already saturating past the screen
  // edge). This lands the base beam around ~48% of screen width instead,
  // leaving real room for a size difference to actually be visible.
  const BASE_RADIUS_FRAC = 0.14; // was 0.26
  const IDLE_SCALE = 1.7;
  const UNMUTED_PEAK_SCALE = 3.8; // was 4.5 — audio reactivity (the idle-to-peak swing) reduced 25%: 1.7 + (4.5-1.7)*0.75 = 3.8
  const FIXED_BEAM_TOP_PX = 150; // STARTING position only — the wander below never returns here

  let touchActive = false;
  let touchX = 0, touchY = 0;

  // Continuous random wander: the beam picks a new random point within the
  // hero every few seconds and eases toward it. touchend hands off the
  // current position directly into this system (see touchend below) instead
  // of easing back to a fixed home — so motion always continues from
  // wherever the touch left off, never "returns to default" as requested.
  let wanderX = 0, wanderY = 0; // set to the fixed start point on first tick, see below
  let wanderInitialized = false;
  let wanderTargetX = 0, wanderTargetY = 0;
  let lastWanderPick = 0;
  let wanderInterval = 3000;
  let holdUntil = 0; // touchend sets this 0.5s in the future — wander stays paused until then
  let wasHolding = false;
  // Faster than the radius "breathe" pulse (which takes ~35s for a full
  // cycle) but still "not too fast" — a new target every 2.5-4.5s, eased
  // toward continuously so the motion itself stays smooth rather than
  // jumping between points.
  const WANDER_EASE = 0.02;

  function pickWanderTarget() {
    const marginX = rect.width * 0.15;
    const marginTop = 60;
    const marginBottom = rect.height * 0.3;
    wanderTargetX = marginX + Math.random() * Math.max(1, rect.width - marginX * 2);
    wanderTargetY = marginTop + Math.random() * Math.max(1, rect.height - marginTop - marginBottom);
    lastWanderPick = performance.now();
    wanderInterval = 2500 + Math.random() * 2000;
  }

  function localTouchPoint(e) {
    const t = e.touches[0] || e.changedTouches[0];
    const r = heroEl.getBoundingClientRect();
    return { x: t.clientX - r.left, y: t.clientY - r.top };
  }

  heroEl.addEventListener('touchstart', (e) => {
    touchActive = true;
    const p = localTouchPoint(e);
    touchX = p.x; touchY = p.y;
  }, { passive: true });

  heroEl.addEventListener('touchmove', (e) => {
    const p = localTouchPoint(e);
    touchX = p.x; touchY = p.y;
  }, { passive: true });

  heroEl.addEventListener('touchend', (e) => {
    touchActive = false;
    const p = localTouchPoint(e);
    // Hand off directly into the wander system from the release point —
    // this is what makes it "continue moving in random directions" instead
    // of easing back to the fixed starting position. holdUntil pauses the
    // wander for 0.5s first (per request) before it starts picking/easing
    // toward new targets.
    wanderX = p.x;
    wanderY = p.y;
    holdUntil = performance.now() + 500;
  }, { passive: true });

  const levelSmoothed = [0.1, 0.1, 0.1];
  const beatRef = [0.15, 0.15, 0.15];
  const punchEnv = [0, 0, 0];
  const refractory = [0, 0, 0];
  const audioResp = [
    { bandStart: 0.0, bandEnd: 0.85 },
    { bandStart: 0.05, bandEnd: 0.9 },
    { bandStart: 0.1, bandEnd: 1.0 },
  ];
  let audioFreqData;

  let t = 0;
  let smoothedScale = IDLE_SCALE; // eased toward the target scale each frame — this is what removes the hard jump when leaving the hold/touch state
  function tick() {
    requestAnimationFrame(tick);
    t += 0.01;

    if (!wanderInitialized) {
      // Starting position only, per request — everything after this is
      // free-roaming and never returns here.
      wanderX = rect.width * 0.5;
      wanderY = FIXED_BEAM_TOP_PX;
      pickWanderTarget();
      wanderInitialized = true;
    }

    const breathe = 1 + Math.sin(t * 0.5) * 0.18;
    let cx, cy;
    // Size is always this same breathing formula now, touching or not —
    // touch only ever changes POSITION, never size, per request.
    const idleLikeScale = IDLE_SCALE * breathe;

    if (touchActive) {
      cx = touchX;
      cy = touchY;
    } else if (performance.now() < holdUntil) {
      // Holding still at the release point for 0.5s before wandering
      // resumes, per request.
      cx = wanderX;
      cy = wanderY;
      wasHolding = true;
    } else {
      // Force a fresh target right as the hold ends, rather than relying on
      // the timer below — otherwise it could ease toward a stale target
      // that was picked before the touch even started.
      if (wasHolding) {
        pickWanderTarget();
        wasHolding = false;
      } else if (performance.now() - lastWanderPick > wanderInterval) {
        pickWanderTarget();
      }
      wanderX += (wanderTargetX - wanderX) * WANDER_EASE;
      wanderY += (wanderTargetY - wanderY) * WANDER_EASE;
      cx = wanderX;
      cy = wanderY;
    }

    let scale = idleLikeScale;

    if (!isMuted) {
      const currentAnalyser = getAnalyser();
      let freqData = null;
      if (currentAnalyser) {
        if (!audioFreqData) audioFreqData = new Uint8Array(currentAnalyser.frequencyBinCount);
        currentAnalyser.getByteFrequencyData(audioFreqData);
        freqData = audioFreqData;
      }
      let scaleSum = 0;
      audioResp.forEach((a, i) => {
        let level = 0;
        if (freqData) {
          const start = Math.max(0, Math.floor(freqData.length * a.bandStart));
          const end = Math.max(start + 1, Math.floor(freqData.length * a.bandEnd));
          let sum = 0;
          for (let j = start; j < end; j++) sum += freqData[j];
          level = (sum / (end - start)) / 255;
        }
        levelSmoothed[i] += (level - levelSmoothed[i]) * 0.4;
        const normLevel = Math.max(0, (levelSmoothed[i] - 0.04) / 0.96);
        if (refractory[i] > 0) refractory[i]--;
        if (level > beatRef[i] * 1.5 && level > 0.1 && refractory[i] === 0) { // was 1.2 / 0.08 — +25%, per request
          punchEnv[i] = Math.min(1, punchEnv[i] + 0.4);
          refractory[i] = 6;
        } else {
          punchEnv[i] *= 0.776;
        }
        beatRef[i] += (level - beatRef[i]) * 0.012;
        const drive = Math.min(1, normLevel * 2.8 * 0.3 + punchEnv[i] * 0.9);
        scaleSum += IDLE_SCALE + (UNMUTED_PEAK_SCALE - IDLE_SCALE) * drive;
      });
      scale = scaleSum / audioResp.length;
    }

    smoothedScale += (scale - smoothedScale) * 0.1875; // was 0.15 — +25%, per request (desktop applies its scale directly with no equivalent smoothing at all, which is why mobile was reading as noticeably slower/laggier by comparison)
    const r = rect.width * BASE_RADIUS_FRAC * smoothedScale;
    applyMobileReveal(cx, cy, r);
  }
  requestAnimationFrame(tick);
}

// Mobile TV playlist: the up/down nav buttons are re-purposed (via CSS
// rotation) as left/right arrows for the horizontal swipe list. Desktop's
// own click handlers do playlist.scrollBy({ top }) — harmless no-ops here
// since overflow-y is hidden on mobile, so this just adds a second listener
// for the horizontal axis rather than needing to touch the desktop one.
// Centering the current item on selection also needs its own version:
// desktop's centerPlaylistItem() scrolls vertically (offsetTop/scrollTop),
// which wouldn't do anything useful for a horizontal list — a
// MutationObserver watching for .is-current changes triggers a horizontal
// scrollIntoView instead, completely decoupled from the desktop function.
function initMobileTvPlaylist() {
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const playlist = document.getElementById('tv-playlist');
  if (!playlist) return;

  const navPrev = document.querySelector('.tv-playlist__nav--up');
  const navNext = document.querySelector('.tv-playlist__nav--down');
  const scrollStep = () => {
    const item = playlist.querySelector('.tv-playlist__item');
    return item ? item.getBoundingClientRect().width + 14.4 : 140; // 14.4px = the 0.9rem gap
  };
  if (navPrev) navPrev.addEventListener('click', () => playlist.scrollBy({ left: -scrollStep(), behavior: 'smooth' }));
  if (navNext) navNext.addEventListener('click', () => playlist.scrollBy({ left: scrollStep(), behavior: 'smooth' }));

  const centerCurrent = () => {
    const current = playlist.querySelector('.tv-playlist__item.is-current');
    if (current) current.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  };
  const items = playlist.querySelectorAll('.tv-playlist__item');
  if (items.length) {
    const observer = new MutationObserver(centerCurrent);
    items.forEach((item) => observer.observe(item, { attributes: true, attributeFilter: ['class'] }));
    // No initial centerCurrent() call here — calling it immediately on page
    // load was the actual bug behind "site loads directly to Dallo TV":
    // scrollIntoView() on an element that's off-screen (below the tall
    // hero, before the user has scrolled at all) forces the page to jump
    // straight to it. Now it only fires when the current item genuinely
    // changes later (via the observer), by which point the user is
    // actually looking at that section.
  }
}

initMobileNav();
initMobileHeroReveal();
// Touch swipe for the Tracks carousel, additive to the existing arrow
// buttons (both work). Reuses the arrow buttons' own click handlers by
// simulating a click rather than reaching into go()/slots/etc., which are
// private to initFeaturedTracks()'s closure — this stays fully decoupled
// from that locked function.
function initMobileTrackSwipe() {
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const viewport = document.querySelector('.track-carousel__viewport');
  const prevBtn = document.querySelector('.track-carousel__nav--prev');
  const nextBtn = document.querySelector('.track-carousel__nav--next');
  if (!viewport || !prevBtn || !nextBtn) return;

  let startX = 0, startY = 0, tracking = false;
  const SWIPE_THRESHOLD = 40;

  viewport.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    startX = t.clientX;
    startY = t.clientY;
    tracking = true;
  }, { passive: true });

  viewport.addEventListener('touchend', (e) => {
    if (!tracking) return;
    tracking = false;
    const t = e.changedTouches[0];
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;
    if (Math.abs(dx) < SWIPE_THRESHOLD || Math.abs(dx) < Math.abs(dy)) return; // not a clear horizontal swipe
    if (dx < 0) nextBtn.click(); else prevBtn.click();
  }, { passive: true });
}

// Swaps the track-card hint text to "Tap To Listen" on mobile — desktop's
// hint stays "• Listen Now" completely untouched (this never runs there).
// Done here rather than in initFeaturedTracks() (locked/desktop) since it's
// just a text content change with no dependency on that function's own
// cursor-tracking logic.
function initMobileTrackHint() {
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  document.querySelectorAll('.track-card__hint').forEach((el) => {
    el.textContent = 'Tap To Listen';
  });
}

initMobileTvPlaylist();
initMobileTrackSwipe();
// Touch-hint: stays visible (flashing) until the user's first touch on the
// hero, then hides permanently. Mobile-only (same guard as everything else
// in this section) — desktop never sees this element at all (display:none
// as a base rule in style.css).
function initMobileTouchHint() {
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const hint = document.querySelector('.touch-hint');
  const heroEl = document.getElementById('hero');
  if (!hint || !heroEl) return;
  heroEl.addEventListener('touchstart', () => {
    hint.classList.add('is-hidden');
  }, { once: true, passive: true });
}

initMobileTrackHint();
// Only one audio source should ever play at once: if the TV is currently
// playing and the hero gets unmuted, pause the TV. This is a general fix
// (not mobile-only, unlike everything else in this section) — added as a
// SEPARATE click listener on the same #mute-toggle button rather than
// touching initAudioPlayer()'s own locked listener. Since this listener is
// registered after that one runs, `isMuted` here already reflects the
// post-toggle state by the time this fires.
function initTvHeroAudioExclusivity() {
  const muteBtn = document.getElementById('mute-toggle');
  if (!muteBtn) return;
  muteBtn.addEventListener('click', () => {
    // Not checking tvIsPlaying here on purpose — it can get stuck false if
    // the video started via the fallback raw-iframe-src path (before the
    // YouTube Player API finished attaching), which silently breaks its
    // own state tracking (see loadChannel's comment on this). Calling
    // pauseVideo() when nothing's actually playing is a harmless no-op, so
    // skipping that check makes this more reliable, not less safe.
    if (!isMuted && ytPlayer && typeof ytPlayer.pauseVideo === 'function') {
      ytPlayer.pauseVideo();
    }
  });

  // Reverse direction: TV starting to play mutes+pauses the hero. The
  // YouTube Player API only accepts ONE onStateChange callback per player
  // (set once, inside the locked attachYtPlayer()) — there's no
  // addEventListener-style way to attach a second one from here without
  // touching that function. Polling tvIsPlaying for a false->true edge is
  // the safe, non-invasive way to detect "TV just started playing"
  // regardless of what triggered it (autoplay, channel switch, playlist
  // click...). The actual mute logic below mirrors initHeroAudioScope's own
  // force-mute pattern exactly, so isMuted/audioEl.muted/the button's UI
  // all stay in sync the same reliable way. This likely also explains the
  // "hero sound gets stuck on tv" and the mute-button glitch reported after
  // visiting TV — two audio sources fighting for the browser's media
  // session at once is a known source of exactly that kind of state
  // confusion, so preventing the overlap in the first place should reduce
  // or eliminate both.
  let wasTvPlaying = false;
  setInterval(() => {
    if (tvIsPlaying && !wasTvPlaying && !isMuted && audioEl) {
      isMuted = true;
      audioEl.muted = true;
      audioEl.pause();
      muteBtn.classList.add('is-muted');
      muteBtn.setAttribute('aria-pressed', 'true');
      muteBtn.setAttribute('aria-label', 'Unmute');
    }
    wasTvPlaying = tvIsPlaying;
  }, 400);
}

initMobileTouchHint();
// Desktop's version of the same base-level red reveal mobile has (see
// applyMobileReveal's bgOuterAlpha) — while unmuted, the area OUTSIDE the
// beam is 60% opaque (40% see-through to the red photo) instead of fully
// opaque. Desktop's reveal is SVG-mask-based (not the gradient mobile
// uses): #hero-reveal-base is the mask's base rect (see index.html), and
// its fill-opacity is what governs "outside the beam" opacity, completely
// separate from the beam circles themselves.
// initHeroBaseReveal was removed — #hero-reveal-base's fill-opacity is now
// synced every frame directly inside initHeroReveal's tick() loop (see the
// heroBaseRect sync at the top of that function), which correctly covers
// the force-mute-on-scroll-away case a click-only listener could never
// catch.
// Defensive fix for "beam sometimes isn't audio-reactive after scrolling
// away and back": the shared AudioContext can end up suspended by browser
// policy during an extended period away, and previously only a mute-button
// click ever tried to resume it. This gives it another chance right when
// the hero re-enters view, regardless of whether the user touches the
// button at all.
function initAudioContextResumeOnReturn() {
  const heroEl = document.getElementById('hero');
  if (!heroEl || !('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries[0].isIntersecting && typeof audioCtx !== 'undefined' && audioCtx && audioCtx.state === 'suspended') {
        try { audioCtx.resume(); } catch (e) { /* best-effort */ }
      }
    },
    { threshold: 0.15 }
  );
  observer.observe(heroEl);
}

initTvHeroAudioExclusivity();
initAudioContextResumeOnReturn();

// Scroll-hint: a one-time hint on both platforms now (this was a repeatable
// show/hide tied to hero visibility for desktop in an earlier pass, and
// mobile-only before that — reversed/unified per later request). Visible
// immediately by default; permanently hides itself (disconnecting its own
// observer) the first time the hero scrolls out of view, and never
// reappears even if the user scrolls back up.
function initScrollHintOnce() {
  const heroEl = document.getElementById('hero');
  const hint = document.querySelector('.scroll-hint');
  if (!heroEl || !hint || !('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries[0].isIntersecting) {
        hint.classList.add('is-hidden');
        observer.disconnect();
      }
    },
    { threshold: 0.15 }
  );
  observer.observe(heroEl);
}

initScrollHintOnce();