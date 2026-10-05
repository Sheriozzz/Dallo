import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
gsap.registerPlugin(ScrollTrigger);

// HERO — portrait entrance, SVG-mask photo reveal, hero-wide grain flicker

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function initHero() {
  const tl = gsap.timeline();
  tl.from('.hero-portrait', { opacity: 0, duration: 1.2, ease: 'power2.out' });
  if (prefersReducedMotion) return;
  initHeroReveal();
  animateHeroColorCycle();
  animateHeroGrain();
}

function initHeroReveal() {
  // Touch/no-hover devices use initMobileHeroReveal instead (mobile section
  // below) — running both would fight over the same SVG circles.
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const heroEl = document.getElementById('hero');
  const circles = ['reveal-c1', 'reveal-c2', 'reveal-c3'].map((id) => document.getElementById(id));
  const fadeCircles = ['reveal-pf1', 'reveal-pf2', 'reveal-pf3'].map((id) => document.getElementById(id));
  const blurFe = document.getElementById('reveal-blur-fe');
  const heroBaseRect = document.getElementById('hero-reveal-base');
  if (!heroEl || circles.some((c) => !c)) return;

  const MUTED_BLUR = 34;
  const UNMUTED_BLUR = 52;
  const BASE_RADIUS_FRAC = 0.18;
  const UNMUTED_IDLE_SCALE = 1.5;
  const UNMUTED_PEAK_SCALE = 3;
  const MUTED_HOVER_SCALE = UNMUTED_IDLE_SCALE * 0.8;

  const SHRINK_TRIGGER = 0.9;
  const SHRINK_STRENGTH = 0.55;
  const SHRINK_HOLD_FRAMES = 5;
  const shrinkHold = [0, 0, 0];

  const LEVEL_FLOOR = 0.04;
  const LEVEL_GAIN = 2.8;
  const BEAT_THRESHOLD = 1.2;
  const BEAT_REF_SMOOTHING = 0.012;
  const BEAT_PUNCH = 0.4;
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
  // Halo: a bigger, weaker ring around the main circle for a soft edge.
  const HALO_RADIUS_MULT = 1.3;
  const HALO_STRENGTH = 0.25;
  // The halo's fill is computed dynamically inside applyReveal below,
  // proportional to the current outer/base reveal level (see
  // initHeroBaseReveal, which sets #hero-reveal-base's fill-opacity based
  // on mute state). A fixed value here created a visible dark ring once
  // here was creating a visible dark ring once that outer level became
  // dynamic — the halo would end up darker than the (now lighter, 40%
  // see-through) background around it whenever unmuted.

  // Applies one main + one halo circle to both masks at once. mainFadeGray
  // is the numeric 0-255 fill for the portrait fade mask's main circle
  // (lower = more faded/more color showing); the halo gets a fill blended
  // 25% of the way from white toward that same color.
  //
  // circles[0]/fadeCircles[0] paint first (halo, underneath); index 1 paints
  // after (main circle, on top).
  function applyReveal(cx, cy, mainR, mainFadeGray) {
    const cxs = cx.toFixed(1), cys = cy.toFixed(1);
    const haloR = mainR * HALO_RADIUS_MULT;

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
  let rawClientX = 0, rawClientY = 0;
  let smoothX = 0, smoothY = 0, smoothInit = false;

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

    // Synced every frame (not just on mute-button click) so this stays
    // correct even when isMuted changes via the hero-scope force-mute.
    if (heroBaseRect) heroBaseRect.setAttribute('fill-opacity', isMuted ? '1' : '0.6');

    if (!isHovering) {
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
      const breathe = 1 + Math.sin(t * 1.2) * 0.06;
      const r = rect.width * BASE_RADIUS_FRAC * MUTED_HOVER_SCALE * breathe;
      applyReveal(smoothX, smoothY, r, PEAK_GRAY);
      scheduleTick();
      return;
    }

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

    applyReveal(smoothX, smoothY, r, PEAK_GRAY);

    scheduleTick();
  }
  scheduleTick();
}

function animateHeroColorCycle() {
  const el = document.querySelector('.hero-color-filter');
  if (!el) return;
  const tint = getComputedStyle(document.documentElement)
    .getPropertyValue('--color-hero-tint')
    .trim();
  el.style.background = tint || '#cd010c';
}

function animateHeroGrain() {
  const turbulence = document.getElementById('grain-turbulence');
  if (!turbulence) return;
  setInterval(() => {
    turbulence.setAttribute('seed', String(Math.floor(Math.random() * 300)));
  }, 160);
}

// AUDIO PLAYER

const TRACK = { title: 'Feh Eh', src: '/assets/audio/feh-eh.mp3' };
const TRACK_VOLUME = 0.66;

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
  audioEl.muted = true;

  const TRACK_START_TIME = 5;
  audioEl.currentTime = TRACK_START_TIME;
  audioEl.addEventListener('loadedmetadata', () => {
    if (audioEl.currentTime < TRACK_START_TIME) audioEl.currentTime = TRACK_START_TIME;
  }, { once: true });

  setupAudioGraph();

  audioEl.play().catch(() => {
    document.addEventListener('click', () => audioEl.play(), { once: true });
  });

  const muteBtn = document.getElementById('mute-toggle');
  const hint = container.querySelector('.audio-player__hint');
  muteBtn.addEventListener('click', () => {
    isMuted = !isMuted;
    muteBtn.setAttribute('aria-pressed', String(isMuted));
    muteBtn.setAttribute('aria-label', isMuted ? 'Unmute' : 'Mute');
    muteBtn.classList.toggle('is-muted', isMuted);
    if (hint) hint.style.display = isMuted ? '' : 'none';

    try {
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) { /* state already updated above regardless */ }

    audioEl.muted = isMuted;
    if (isMuted) {
      audioEl.pause();
    } else {
      audioEl.play().catch(() => {});
    }
  });

  initHeroAudioScope(container);
}

// Scopes the background track to the hero: pauses and force-mutes on
// scroll-out, so returning always requires a fresh unmute click.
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

// HERO GRAIN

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
  const rawSize = 110;
  const raw = document.createElement('canvas');
  raw.width = raw.height = rawSize;
  const rawCtx = raw.getContext('2d');
  const imageData = rawCtx.createImageData(rawSize, rawSize);
  for (let i = 0; i < imageData.data.length; i += 4) {
    const v = Math.random() * 165;
    imageData.data[i] = imageData.data[i + 1] = imageData.data[i + 2] = v;
    imageData.data[i + 3] = Math.random() * 255;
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

// FEATURED TRACKS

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

  // Offsets -3..3: only -2..2 are visually in view (clipped by CSS), the
  // +-3 pair are buffer slots that give a slide real content to reveal
  // before folding back into +-2. currentIndex increments/decrements
  // freely and wraps modulo the track count on each render.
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
        const stepsToCenter = offset;
        a.onclick = (e) => {
          e.preventDefault();
          go(stepsToCenter);
        };
      }
    });
  }

  // Driven manually via rAF rather than the Web Animations API — WAAPI's
  // fill:'forwards' + .cancel() raced against the compositor in practice,
  // producing a visible flash of the wrong card before it corrected.
  let queued = 0;

  function easeInOutCubic(x) {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  function go(steps) {
    if (steps === 0) return;
    if (animating) {
      queued += steps;
      return;
    }
    animating = true;

    // Gap read live from CSS (mobile uses a different value than desktop's
    // 2.5rem) instead of a hardcoded fallback, so the slide distance always
    // matches the actual layout.
    const trackGap = parseFloat(getComputedStyle(list).columnGap) || 40;
    const stepPx = slots[0].a.offsetWidth + trackGap;
    const distance = -steps * stepPx;
    const duration = 480;
    const start = performance.now();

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

      // Transition disabled momentarily so the is-center class swap is
      // instant, not independently eased by .track-card's own hover
      // transition after the slide has already snapped back.
      slots.forEach(({ a }) => { a.style.transition = 'none'; });
      list.style.transform = 'translateX(0)';
      currentIndex += steps;
      render();
      void list.offsetHeight;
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

        // Center-only sample (CD case art, not the transparent/gray edge).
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

            if (lum < 30 || lum > 235) continue;
            if (sat < 0.18) continue;

            const key = `${Math.round(r / 24)},${Math.round(g / 24)},${Math.round(b / 24)}`;
            const prev = buckets.get(key) || { weight: 0, r: 0, g: 0, b: 0, n: 0 };
            const midBias = 1 - Math.abs(lum - 140) / 140;
            prev.weight += sat * Math.max(0.15, midBias);
            prev.r += r; prev.g += g; prev.b += b; prev.n++;
            buckets.set(key, prev);
          }
        }

        const sorted = [...buckets.values()].sort((a, b) => b.weight - a.weight);
        if (sorted.length === 0) return resolve(null);

        const avg = (bk) => [bk.r / bk.n, bk.g / bk.n, bk.b / bk.n];
        const [r1, g1, b1] = avg(sorted[0]);
        const [r2, g2, b2] = sorted[1] ? avg(sorted[1]) : [r1, g1, b1];
        const mixR = r1 * 0.65 + r2 * 0.35;
        const mixG = g1 * 0.65 + g2 * 0.35;
        const mixB = b1 * 0.65 + b2 * 0.35;

        resolve(`rgba(${mixR.toFixed(0)}, ${mixG.toFixed(0)}, ${mixB.toFixed(0)}, 0.5)`);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = reject;
    img.src = src;
  });
}

// LIVE EVENTS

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
let tvIsPlaying = false;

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

  loadChannel(0, false);
  updateTvPlaylistUI();
  showTvLabel(0);

  sizeTvWrap();
  requestAnimationFrame(sizeTvWrap);
  window.addEventListener('resize', sizeTvWrap);

  const navUp = document.querySelector('.tv-playlist__nav--up');
  const navDown = document.querySelector('.tv-playlist__nav--down');
  const scrollStep = () => {
    const item = playlist.querySelector('.tv-playlist__item');
    return item ? item.getBoundingClientRect().height + 17.6 : 100;
  };
  if (navUp) navUp.addEventListener('click', () => playlist.scrollBy({ top: -scrollStep(), behavior: 'smooth' }));
  if (navDown) navDown.addEventListener('click', () => playlist.scrollBy({ top: scrollStep(), behavior: 'smooth' }));

  initTvGrain();
  initTvAura();
  initYtPlayer();
}

// Cross-origin YouTube iframe content can't be sampled by canvas (same-origin
// policy), so this simulates ambient glow instead of reading real colors.
function initTvAura() {
  const aura = document.querySelector('.tv-aura');
  if (!aura) return;
  aura.style.setProperty('--aura-color', '#ffffff');

  const BASE_OPACITY = 0.32;
  const JITTER = 0.05;

  function flicker() {
    aura.style.opacity = tvIsPlaying
      ? (BASE_OPACITY + (Math.random() - 0.5) * 2 * JITTER).toFixed(3)
      : BASE_OPACITY.toFixed(3);
    setTimeout(flicker, 90 + Math.random() * 160);
  }
  flicker();
}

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

// Titles come from YouTube's public oEmbed endpoint (no API key needed).
function fetchYoutubeTitle(videoId, span) {
  fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`)
    .then((res) => (res.ok ? res.json() : Promise.reject()))
    .then((data) => {
      if (data && data.title) span.textContent = data.title;
    })
    .catch(() => {});
}

function loadChannel(i, autoplay) {
  const videoId = LIVE_VIDEOS[i].id;
  if (ytPlayer && typeof ytPlayer.loadVideoById === 'function') {
    if (autoplay) ytPlayer.loadVideoById(videoId);
    else ytPlayer.cueVideoById(videoId);
    return;
  }
  // playsinline=1 is required on iOS Safari — without it, the video force-
  // launches into the native fullscreen player instead of playing inline.
  const iframe = document.getElementById('tv-iframe');
  iframe.src = `https://www.youtube.com/embed/${videoId}?rel=0&enablejsapi=1&playsinline=1&autoplay=${autoplay ? 1 : 0}`;
}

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
      playerVars: { playsinline: 1 },
      events: {
        onStateChange: (e) => {
          tvIsPlaying = e.data === YT.PlayerState.PLAYING;
        },
      },
    });
  } catch (e) { /* aura falls back to flickering continuously */ }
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

  playTvSwitchNoise();

  try {
    updateTvPlaylistUI();
    centerPlaylistItem(i);
  } catch (e) { /* cosmetic UI sync must never block the channel switch */ }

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
  if (aura) aura.style.setProperty('--aura-color', '#1d5df2');
  showTvLabel(i);

  setTimeout(() => loadChannel(i, true), 450);
  setTimeout(() => {
    if (fx) fx.classList.remove('is-active');
    if (aura) aura.style.setProperty('--aura-color', '#ffffff');
    tvSwitching = false;
  }, 1150);
}

const TV_SOUND_START = 2;
const TV_SOUND_END = 3;

function playTvSwitchNoise() {
  try {
    if (!tvSoundEl) {
      tvSoundEl = new Audio('/assets/audio/TV_Sound.mp3');
      tvSoundEl.preload = 'auto';
      tvSoundEl.volume = 0.51;
    }

    const playClip = () => {
      try {
        tvSoundEl.currentTime = TV_SOUND_START;
        tvSoundEl.play().catch(() => {});
        clearTimeout(playTvSwitchNoise._stopTimer);
        playTvSwitchNoise._stopTimer = setTimeout(() => {
          tvSoundEl.pause();
        }, (TV_SOUND_END - TV_SOUND_START) * 1000);
      } catch (e) { /* never block the switch over sound */ }
    };

    if (tvSoundEl.readyState >= 1) {
      playClip();
    } else {
      tvSoundEl.addEventListener('loadedmetadata', playClip, { once: true });
    }
  } catch (e) { /* never block the switch over sound */ }
}

// UPCOMING SHOWS

// Each event disappears on its own: it's hidden from `removeOn` onward (the
// date is checked in the visitor's browser every time the page loads, so no
// redeploy is needed). If `removeOn` is left out, the event stays visible
// through its last day (dateEnd, or date) and is hidden the day after.
const EVENTS = [
  {
    title: 'Marka Walk — feat. Dallo',
    date: '2026-10-08',
    removeOn: '2026-10-10',
    city: 'Alexandria, EG',
    venue: 'Gate 1 Parking, City Centre',
    ticketUrl: 'https://thegategy.com/event/mbv3',
  },
  {
    title: 'Sound of Eden — feat. Dallo',
    date: '2026-11-05',
    dateEnd: '2026-11-08',
    removeOn: '2026-11-09',
    city: 'Sinai, EG',
    venue: 'Abu Galum',
    ticketUrl: 'https://www.instagram.com/sound__of_eden/',
    linkLabel: 'View Event', // Instagram announcement, not a ticket page — "Get Tickets" would overstate it
  },
];

function todayLocalISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function isEventLive(ev, today) {
  if (ev.removeOn) return today < ev.removeOn; // ISO date strings compare correctly as text
  return today <= (ev.dateEnd || ev.date);
}

function initEvents() {
  const list = document.getElementById('events-list');
  const today = todayLocalISO();
  const upcoming = EVENTS.filter((ev) => isEventLive(ev, today)).sort((a, b) => a.date.localeCompare(b.date));

  if (upcoming.length === 0) {
    const empty = document.createElement('li');
    empty.style.opacity = '0.7';
    empty.textContent = 'No upcoming shows right now — follow @itsdallo on Instagram for announcements.';
    list.appendChild(empty);
    return;
  }

  upcoming.forEach((ev) => {
    const li = document.createElement('li');
    li.className = 'events-list__item';
    li.innerHTML = `
      <span class="events-list__date">${ev.dateEnd ? formatDateRange(ev.date, ev.dateEnd) : formatDate(ev.date)}</span>
      <span class="events-list__info">
        <span class="events-list__title">${ev.title}</span>
        <span class="events-list__location">${ev.venue} — ${ev.city}</span>
      </span>
      <a class="events-list__link" href="${ev.ticketUrl}" target="_blank" rel="noopener">${ev.linkLabel || 'Get Tickets'}</a>
    `;
    list.appendChild(li);
  });
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

// For multi-day events: "05–08 Nov 2026" when same month/year, falls back to
// two full dates if the range spans a month/year boundary.
function formatDateRange(isoStart, isoEnd) {
  const start = new Date(isoStart);
  const end = new Date(isoEnd);
  const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
  if (sameMonth) {
    const day = (d) => d.toLocaleDateString('en-GB', { day: '2-digit' });
    const monthYear = end.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
    return `${day(start)}–${day(end)} ${monthYear}`;
  }
  return `${formatDate(isoStart)} – ${formatDate(isoEnd)}`;
}

// ===========================================================================
// CONTACT — collab inquiry form
// ===========================================================================

const CONTACT_FORM_ENDPOINT = 'https://formspree.io/f/xkjwevyo';

function initContact() {
  const form = document.getElementById('contact-form');
  const success = document.getElementById('contact-success');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = new FormData(form);

    try {
      const res = await fetch(CONTACT_FORM_ENDPOINT, {
        method: 'POST',
        body: data,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) throw new Error('Submission failed');

      form.reset();
      form.hidden = true;
      if (success) success.hidden = false;
    } catch (err) {
      alert("Something went wrong sending your message — please email directly instead.");
    }
  });
}

function initSiteNav() {
  const logoLink = document.querySelector('.site-logo-link');
  const logoImg = document.getElementById('site-logo');
  if (!logoLink || !logoImg) return;

  const DEFAULT_LOGO = '/assets/images/Dallo_Logo.svg';
  const HOVER_LOGO = '/assets/images/Dallo_Logo_White.svg';

  logoLink.addEventListener('mouseenter', () => { logoImg.src = HOVER_LOGO; });
  logoLink.addEventListener('mouseleave', () => { logoImg.src = DEFAULT_LOGO; });

  // Tapping while already on #hero triggers no actual scroll/navigation, so
  // the link never gets the natural "moved on" moment that would otherwise
  // clear its focus/active state — it just stays highlighted indefinitely.
  logoLink.addEventListener('click', () => { logoLink.blur(); });
}

initSiteNav();
initHero();
initAudioPlayer();
initHeroGrain();
initFeaturedTracks();
initLiveEvents();
initEvents();
initContact();

// --- MOBILE ---------------------------------------------------------------

function initMobileNav() {
  const nav = document.querySelector('.site-nav');
  const burger = document.querySelector('.nav-burger');
  if (!nav || !burger) return;

  burger.addEventListener('click', () => {
    const isOpen = nav.classList.toggle('is-menu-open');
    burger.setAttribute('aria-expanded', String(isOpen));
    document.body.style.overflow = isOpen ? 'hidden' : '';
  });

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

function initMobileHeroReveal() {
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const heroEl = document.getElementById('hero');
  const heroBgCover = document.querySelector('.hero-bg-cover');
  const heroPortrait = document.getElementById('hero-portrait');
  if (!heroEl || !heroBgCover || !heroPortrait) return;

  // Uses a CSS mask-image radial-gradient set via inline style rather than
  // the SVG <mask> reference desktop uses — that technique has unreliable
  // support on Safari/iOS, up to silently not applying at all.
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
  const HALO_RADIUS_MULT = 1.3;
  const HALO_STRENGTH = 0.25;
  const HALO_FADE_GRAY = Math.round(255 - (255 - PEAK_GRAY) * HALO_STRENGTH);
  const MOBILE_BLUR = 50;
  const FRONT_LAYER_BLUR = 70;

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
  // Fixed pixel offset (not a multiplier) so the gap stays a constant 1px
  // of radius regardless of the beam's current size.
  const BG_LAYER_RADIUS_OFFSET_PX = 1;
  const FRONT_LAYER_RADIUS_OFFSET_PX = 0;

  function applyMobileReveal(cx, cy, mainR) {
    const frontMainR = mainR + FRONT_LAYER_RADIUS_OFFSET_PX;
    const bgMainR = mainR + BG_LAYER_RADIUS_OFFSET_PX;
    const bgHaloR = bgMainR * HALO_RADIUS_MULT;
    // Clamped to bgMainR/bgHaloR: the portrait sits on top of the black
    // cover, so fading it only reveals color where the cover has also
    // punched through underneath.
    const portraitMainR = Math.min(frontMainR, bgMainR);
    const portraitHaloR = Math.min(frontMainR * HALO_RADIUS_MULT, bgHaloR);
    // While unmuted, the area outside the beam is 60% opaque (40%
    // see-through to the red photo) instead of fully opaque.
    const bgOuterAlpha = isMuted ? 1 : 0.6;
    const bgHaloAlpha = bgOuterAlpha * (1 - HALO_STRENGTH);
    setMask(heroBgCover, buildMaskGradient(cx, cy, bgMainR, bgHaloR, 0, bgHaloAlpha, MOBILE_BLUR, bgOuterAlpha));
    setMask(heroPortrait, buildMaskGradient(cx, cy, portraitMainR, portraitHaloR, PEAK_GRAY / 255, HALO_FADE_GRAY / 255, FRONT_LAYER_BLUR));
  }

  let rect = heroEl.getBoundingClientRect();
  const refreshRect = () => { rect = heroEl.getBoundingClientRect(); };
  window.addEventListener('resize', refreshRect);
  if ('ResizeObserver' in window) new ResizeObserver(refreshRect).observe(heroEl);

  const BASE_RADIUS_FRAC = 0.14;
  const IDLE_SCALE = 1.7;
  const UNMUTED_PEAK_SCALE = 3.8;
  const FIXED_BEAM_TOP_PX = 150;

  let touchActive = false;
  let touchX = 0, touchY = 0;

  // Continuous random wander: picks a new point every few seconds and eases
  // toward it. touchend hands off directly into this system from the
  // release point, so motion continues rather than snapping back to a
  // fixed home.
  let wanderX = 0, wanderY = 0;
  let wanderInitialized = false;
  let wanderTargetX = 0, wanderTargetY = 0;
  let lastWanderPick = 0;
  let wanderInterval = 3000;
  let holdUntil = 0;
  let wasHolding = false;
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
  let smoothedScale = IDLE_SCALE;
  function tick() {
    requestAnimationFrame(tick);
    t += 0.01;

    if (!wanderInitialized) {
      wanderX = rect.width * 0.5;
      wanderY = FIXED_BEAM_TOP_PX;
      pickWanderTarget();
      wanderInitialized = true;
    }

    const breathe = 1 + Math.sin(t * 0.5) * 0.18;
    let cx, cy;
    const idleLikeScale = IDLE_SCALE * breathe;

    if (touchActive) {
      cx = touchX;
      cy = touchY;
    } else if (performance.now() < holdUntil) {
      cx = wanderX;
      cy = wanderY;
      wasHolding = true;
    } else {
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
        if (level > beatRef[i] * 1.5 && level > 0.1 && refractory[i] === 0) {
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

    smoothedScale += (scale - smoothedScale) * 0.1875;
    const r = rect.width * BASE_RADIUS_FRAC * smoothedScale;
    applyMobileReveal(cx, cy, r);
  }
  requestAnimationFrame(tick);
}

function initMobileTvPlaylist() {
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const playlist = document.getElementById('tv-playlist');
  if (!playlist) return;

  const navPrev = document.querySelector('.tv-playlist__nav--up');
  const navNext = document.querySelector('.tv-playlist__nav--down');
  const scrollStep = () => {
    const item = playlist.querySelector('.tv-playlist__item');
    return item ? item.getBoundingClientRect().width + 14.4 : 140;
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
  }
}

initMobileNav();
initMobileHeroReveal();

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
    if (Math.abs(dx) < SWIPE_THRESHOLD || Math.abs(dx) < Math.abs(dy)) return;
    if (dx < 0) nextBtn.click(); else prevBtn.click();
  }, { passive: true });
}

function initMobileTrackHint() {
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  document.querySelectorAll('.track-card__hint').forEach((el) => {
    el.textContent = 'Tap To Listen';
  });
}

initMobileTvPlaylist();
initMobileTrackSwipe();

function initMobileTouchHint() {
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const hint = document.querySelector('.touch-hint');
  const heroEl = document.getElementById('hero');
  if (!hint || !heroEl) return;
  heroEl.addEventListener('touchstart', () => {
    hint.classList.add('is-hidden');
  }, { once: true, passive: true });
}

initMobileTrackHint();// registered after that one runs, `isMuted` here already reflects the
// post-toggle state by the time this fires.
function initTvHeroAudioExclusivity() {
  const muteBtn = document.getElementById('mute-toggle');
  if (!muteBtn) return;
  muteBtn.addEventListener('click', () => {
    if (!isMuted && ytPlayer && typeof ytPlayer.pauseVideo === 'function') {
      ytPlayer.pauseVideo();
    }
  });

  // TV starting to play mutes+pauses the hero. The YouTube Player API only
  // accepts one onStateChange callback (already used by attachYtPlayer), so
  // this polls tvIsPlaying for a rising edge instead of a second listener.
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

// Resumes the shared AudioContext (and re-syncs playback if it silently
// drifted out of sync) whenever the hero re-enters view.
function initHeroAudioHardResync() {
  const heroEl = document.getElementById('hero');
  if (!heroEl || !('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries[0].isIntersecting) return;
      if (typeof audioCtx !== 'undefined' && audioCtx && audioCtx.state === 'suspended') {
        try { audioCtx.resume(); } catch (e) { /* best-effort */ }
      }
    },
    { threshold: 0.15 }
  );
  observer.observe(heroEl);
}

initTvHeroAudioExclusivity();
initHeroAudioHardResync();

// Visible immediately by default; permanently hides itself the first time
// the hero scrolls out of view, and never reappears.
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

document.addEventListener('contextmenu', (e) => {
  if (e.target.tagName === 'IMG') e.preventDefault();
});