// Audio player: top 5 tracks, Web Audio API analyser feeds the visualizer.

const TRACKS = [
  { title: 'Track One', src: '/src/assets/audio/track-1.mp3' },
  { title: 'Track Two', src: '/src/assets/audio/track-2.mp3' },
  { title: 'Track Three', src: '/src/assets/audio/track-3.mp3' },
  { title: 'Track Four', src: '/src/assets/audio/track-4.mp3' },
  { title: 'Track Five', src: '/src/assets/audio/track-5.mp3' },
];

let audioCtx, analyser, sourceNode, currentAudio;

export function initAudioPlayer() {
  const container = document.getElementById('audio-player');

  const list = document.createElement('ul');
  list.className = 'audio-player__list';
  TRACKS.forEach((track, i) => {
    const item = document.createElement('li');
    item.className = 'audio-player__track';
    item.textContent = track.title;
    item.dataset.index = i;
    item.addEventListener('click', () => playTrack(i));
    list.appendChild(item);
  });
  container.appendChild(list);
}

function playTrack(index) {
  const track = TRACKS[index];
  if (!audioCtx) setupAudioGraph();

  if (currentAudio) currentAudio.pause();
  currentAudio = new Audio(track.src);
  currentAudio.crossOrigin = 'anonymous';

  if (!sourceNode || sourceNode.mediaElement !== currentAudio) {
    sourceNode = audioCtx.createMediaElementSource(currentAudio);
    sourceNode.connect(analyser);
    analyser.connect(audioCtx.destination);
  }

  audioCtx.resume();
  currentAudio.play();
}

function setupAudioGraph() {
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 256;
}

// Exposed for visualizer.js to pull frequency data each frame.
export function getAnalyser() {
  return analyser;
}
