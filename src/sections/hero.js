// Hero section: headshot/video background, entrance animation.
import gsap from 'gsap';

export function initHero() {
  const tl = gsap.timeline();
  tl.from('.hero-name', { y: 40, opacity: 0, duration: 1, ease: 'power3.out' })
    .from('.hero-tag', { y: 20, opacity: 0, duration: 0.8, ease: 'power3.out' }, '-=0.5');

  // TODO: swap hero-loop.mp4 for a real headshot/performance clip,
  // or fall back to a static portrait on slow connections / reduced motion.
  const video = document.getElementById('hero-video');
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReducedMotion && video) {
    video.pause();
    video.removeAttribute('autoplay');
  }
}
