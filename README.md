# Dallo — Personal Website

Composer site for Dallo (Egypt), targeting Middle East + European audiences.

## Stack
- Vite + vanilla JS
- GSAP (ScrollTrigger for scroll-driven sections)
- Three.js (available if the visualizer moves from 2D canvas to a 3D reactive scene)
- Web Audio API (AnalyserNode) for audio-reactive visuals

## Sections
- **Hero** — headshot/video, top-5-track audio player, audio-reactive canvas (`src/sections/hero.js`, `audioPlayer.js`, `visualizer.js`)
- **Work / Gallery** — live performance + music video clips (`src/sections/work.js`)
- **Upcoming Shows** — dates, venues, ticket links (`src/sections/events.js`)
- **Contact** — collab inquiry form (`src/sections/contact.js`)

## Getting started
```bash
npm install
npm run dev
```

## Conventions
- `src/main.js` has a marked line separating desktop core from mobile-only
  appends, mirroring the append-only pattern used on the main portfolio repo.
- Placeholder assets live in `src/assets/{audio,video,images}` — swap in real
  headshot/performance footage and the 5 tracks before shipping.
- Design tokens in `src/style.css` (`:root`) are placeholders. Next step is a
  proper design pass: palette, type pairing, and one signature visual moment
  for the hero, informed by Dallo's actual visual identity/Instagram.

## Not yet wired
- Contact form has no backend — pick Formspree / Resend / a serverless
  function and point `contact.js` at it.
- Real track files, event data, and gallery clips are placeholders.
