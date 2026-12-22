// hero.js: Home only. The background pan plays once, after the page has loaded, and rests on its last frame.
// The <picture> decides who gets it: its hero-first source matches only a wide screen with motion allowed.
// Everyone else already sees the last view as a still, and this file does nothing.
import { prefersReducedMotion } from './frame.js';

const FIRST_FRAME_LIMIT = 4000; // ms to wait for a picture before giving up on the video
const SMALL_FILE_WIDTH = 1280;
const STRETCH = 1.1; // the small file may be enlarged this much
const RATIO = 16 / 9;
const STILL = { src: '/assets/img/hero-sunrise-1920.webp', srcset: '/assets/img/hero-sunrise-1920.webp 1920w, /assets/img/hero-sunrise-2880.webp 2880w' };
const ICON = '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path class="hero__bars" d="M4 2.5h3v11H4zM9 2.5h3v11H9z"/><path class="hero__play" d="M4.5 2v12l9-6z"/></svg>';

/** The file that fits the pixels really drawn: the picture covers the hero, so height can set its width. */
function pickFile(photo) {
  const drawn = Math.max(photo.clientWidth, photo.clientHeight * RATIO) * window.devicePixelRatio;
  return `/assets/video/hero-pan-${drawn <= SMALL_FILE_WIDTH * STRETCH ? 720 : 1080}.mp4`;
}

function createVideo(src) {
  const video = document.createElement('video');
  Object.assign(video, { muted: true, defaultMuted: true, playsInline: true, preload: 'auto', disableRemotePlayback: true, src });
  video.setAttribute('aria-hidden', 'true');
  return video;
}

function createControl(onToggle) {
  const group = document.createElement('div');
  group.className = 'hero__control';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Background video');
  group.tabIndex = -1; // takes over the focus when the button goes
  const button = document.createElement('button');
  button.className = 'hero__pause glass glass--chrome';
  button.type = 'button';
  button.innerHTML = ICON;
  button.addEventListener('click', onToggle);
  group.append(button);
  return {
    group,
    show(playing) {
      button.dataset.state = playing ? 'playing' : 'paused';
      button.setAttribute('aria-label', playing ? 'Pause video' : 'Play video');
    },
    /** Focus stays at this place in the page, so the next Tab goes on from here. */
    leave() {
      if (document.activeElement !== button) { group.remove(); return; }
      group.focus({ preventScroll: true });
      button.remove();
      group.addEventListener('blur', () => group.remove(), { once: true });
    },
  };
}

function playOnce(hero, photo) {
  const video = createVideo(pickFile(photo));
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const listening = new AbortController();
  const { signal } = listening;
  let isShown = false;
  let isOver = false;
  let isHeld = false; // paused by the visitor
  let limit = 0;

  const control = createControl(() => {
    isHeld = !video.paused;
    if (isHeld) video.pause();
    else play();
  });

  const finish = () => {
    isOver = true;
    clearTimeout(limit);
    listening.abort();
    control.leave();
  };

  /** No video, or no more video: fade to the still of the last view. */
  const settle = async () => {
    if (isOver) return;
    finish();
    video.pause();
    const still = Object.assign(new Image(), { alt: '', className: 'hero__still', sizes: '(min-aspect-ratio: 16/9) 100vw, 178vh', ...STILL });
    // If the still cannot load either, the picture that is there stays
    const isReady = await still.decode().then(() => true, () => false);
    if (isReady) {
      photo.append(still);
      still.getBoundingClientRect(); // so that the fade has a start
      still.classList.add('is-on');
      await Promise.all(still.getAnimations().map((fade) => fade.finished)).catch(() => {});
    }
    video.removeAttribute('src');
    video.load(); // stops the download
    video.remove();
  };

  const showVideo = () => {
    if (isShown || isOver) return;
    isShown = true;
    clearTimeout(limit);
    video.classList.add('is-on');
    control.show(!video.paused);
    hero.append(control.group);
  };

  function play() {
    if (!isShown) {
      clearTimeout(limit);
      limit = setTimeout(settle, FIRST_FRAME_LIMIT);
    }
    // A pause() before the first frame also rejects play(), and that is not a refusal
    video.play().catch((error) => { if (error.name !== 'AbortError') settle(); });
  }

  // The button follows the video, also when the browser pauses it
  for (const change of ['play', 'pause']) video.addEventListener(change, () => control.show(!video.paused), { signal });
  video.addEventListener('ended', finish, { signal });
  video.addEventListener('error', settle, { signal });
  reduced.addEventListener('change', settle, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(limit); video.pause(); }
    else if (!isHeld) play();
  }, { signal });
  if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(showVideo);
  else video.addEventListener('playing', showVideo, { once: true, signal });

  photo.append(video);
  play();
}

function start() {
  const hero = document.querySelector('.hero--film');
  const photo = hero?.querySelector('.photo');
  const isFirstView = photo?.querySelector('img')?.currentSrc.includes('hero-first');
  if (!isFirstView || prefersReducedMotion()) {
    // The last view stays, also when the window grows or motion is allowed later
    photo?.querySelector('source[media*=scripting]')?.remove();
    return;
  }
  playOnce(hero, photo);
}

/** A page opened in a background tab waits until someone looks at it. */
function whenSeen(task) {
  if (!document.hidden) { task(); return; }
  document.addEventListener('visibilitychange', task, { once: true });
}

if (document.readyState === 'complete') whenSeen(start);
else window.addEventListener('load', () => whenSeen(start), { once: true });
