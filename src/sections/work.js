// Work / Gallery: live performance clips + music videos.
const WORKS = [
  { title: 'Live at ...', type: 'video', src: '/src/assets/video/live-1.mp4', poster: '/src/assets/images/live-1-poster.jpg' },
  { title: 'Music Video — ...', type: 'video', src: '/src/assets/video/mv-1.mp4', poster: '/src/assets/images/mv-1-poster.jpg' },
];

export function initWork() {
  const grid = document.getElementById('gallery-grid');
  WORKS.forEach((work) => {
    const item = document.createElement('div');
    item.className = 'gallery-item';
    item.innerHTML = `
      <video muted loop playsinline poster="${work.poster}">
        <source src="${work.src}" type="video/mp4" />
      </video>
      <p class="gallery-item__title">${work.title}</p>
    `;
    item.addEventListener('mouseenter', () => item.querySelector('video').play());
    item.addEventListener('mouseleave', () => item.querySelector('video').pause());
    grid.appendChild(item);
  });
}
