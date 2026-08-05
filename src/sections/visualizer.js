// Audio-reactive visuals: reads frequency data from audioPlayer's analyser
// and draws to the hero canvas. Swap the draw loop for a Three.js/shader
// version later if you want a 3D reactive scene instead of 2D.
import { getAnalyser } from './audioPlayer.js';

let canvas, ctx, dataArray;

export function initVisualizer() {
  canvas = document.getElementById('visualizer-canvas');
  ctx = canvas.getContext('2d');
  resize();
  window.addEventListener('resize', resize);
  requestAnimationFrame(draw);
}

function resize() {
  canvas.width = canvas.clientWidth * window.devicePixelRatio;
  canvas.height = canvas.clientHeight * window.devicePixelRatio;
}

function draw() {
  requestAnimationFrame(draw);
  const analyser = getAnalyser();
  if (!analyser) return; // nothing playing yet

  if (!dataArray) dataArray = new Uint8Array(analyser.frequencyBinCount);
  analyser.getByteFrequencyData(dataArray);

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const barWidth = canvas.width / dataArray.length;

  dataArray.forEach((value, i) => {
    const barHeight = (value / 255) * canvas.height;
    ctx.fillRect(i * barWidth, canvas.height - barHeight, barWidth * 0.8, barHeight);
  });
}
