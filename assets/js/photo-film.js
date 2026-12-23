// photo-film.js: the play button and the slider on a card that holds a video. Loaded by photo-card.js when it is needed.
const ICON = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path class="film__bars" d="M4 2.5h3v11H4zM9 2.5h3v11H9z"/><path class="film__arrow" d="M4.5 2v12l9-6z"/></svg>';
const STEPS = 1000; // positions of the slider

/** `playNow`: the visitor asked for the video already, so it starts without a second press. */
export function initFilm(box, playNow) {
  const video = box.querySelector('video');
  const button = Object.assign(document.createElement('button'), { className: 'film__play', type: 'button', innerHTML: ICON });
  const slider = Object.assign(document.createElement('input'), { className: 'film__slider', type: 'range', min: 0, max: STEPS, step: 1, value: 0 });
  slider.setAttribute('aria-label', 'Position in the video');
  video.controls = false; // the browser's own controls stay for visitors without this file
  box.append(button, slider);

  function showTime() {
    if (!video.duration) return;
    slider.value = (video.currentTime / video.duration) * STEPS;
    slider.setAttribute('aria-valuetext', `${Math.round(video.currentTime)} of ${Math.round(video.duration)} seconds`);
  }
  function follow() {
    showTime();
    if (!video.paused && video.isConnected) requestAnimationFrame(follow);
  }
  function showState() {
    const state = video.paused ? 'paused' : 'playing';
    if (state === 'playing') box.classList.add('is-started');
    box.dataset.film = state;
    button.setAttribute('aria-label', video.paused ? 'Play video' : 'Pause video');
    follow();
  }
  // A refused start (battery saver, for example) leaves the large button in place
  const toggle = () => { if (video.paused) video.play().catch(showState); else video.pause(); };

  button.addEventListener('click', toggle);
  video.addEventListener('click', toggle);
  slider.addEventListener('input', () => { if (video.duration) video.currentTime = (slider.value / STEPS) * video.duration; });
  for (const type of ['play', 'pause', 'ended']) video.addEventListener(type, showState);
  showState();
  if (playNow) toggle();
}
