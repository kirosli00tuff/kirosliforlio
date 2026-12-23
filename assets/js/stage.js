// stage.js: what the two pinned pictures share. Loads the one a page asks for when it comes near,
// follows the scroll through its track, and keeps a canvas as sharp as the screen.
import { animate, createEased, prefersReducedMotion } from './frame.js';

const NEAR = '150% 0px';
const HOLD = 0.76;     // the picture is finished here; the rest of the pinned scroll is for the controls
const APPROACH = 0.55; // share of the screen height over which the stage comes in
const MAX_DPR = 2;
const QUIET_MS = 700;  // a spoken summary waits until the control rests
const FINE = 1000;     // eased shares run from 0 to 1000, because an eased number stops at 0.05

export const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const whole = new Intl.NumberFormat('en-US');
export const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Calls `onShare` with -1 to 0 while the stage comes in and 0 to 1 while the page scrolls through the track.
    A stage that is not pinned is finished. */
export function followScroll(track, onShare) {
  const pin = track.querySelector('.stage__pin');
  const eased = createEased(0, 0.22);
  let isFirst = true;
  const measure = () => {
    if (getComputedStyle(pin).position !== 'sticky') return 1;
    const box = track.getBoundingClientRect();
    if (box.top > 0) return -clamp(box.top / (window.innerHeight * APPROACH));
    return clamp(-box.top / ((box.height - pin.offsetHeight) * HOLD));
  };
  const step = () => {
    const isMoving = eased.step();
    onShare(eased.value / FINE);
    return isMoving;
  };
  const look = () => {
    const share = measure() * FINE;
    if (isFirst || prefersReducedMotion()) eased.jump(share);
    else eased.to(share);
    isFirst = false;
    animate(step);
  };
  window.addEventListener('scroll', look, { passive: true });
  window.addEventListener('resize', look);
  look();
}

/** Keeps the canvas at the size of its box and calls `onSize` after each change. */
export function fitCanvas(canvas, onSize) {
  const context = canvas.getContext('2d');
  const surface = { context, width: 0, height: 0, dpr: 1 };
  new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    if (!width || !height || (width === surface.width && height === surface.height && dpr === surface.dpr)) return;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    Object.assign(surface, { width, height, dpr });
    onSize();
  }).observe(canvas);
  return surface;
}

/** Text on the canvas in the type of the page. */
export function createPen(surface) {
  const family = getComputedStyle(document.body).fontFamily;
  return (text, x, y, { size = 13, weight = 400, color, align = 'left', halo } = {}) => {
    const { context } = surface;
    context.font = `${weight} ${size}px ${family}`;
    context.textAlign = align;
    if (halo) {
      context.strokeStyle = halo;
      context.lineWidth = 4;
      context.lineJoin = 'round';
      context.strokeText(text, x, y);
    }
    context.fillStyle = color;
    context.fillText(text, x, y);
  };
}

/** Speaks the newest text once the visitor has stopped moving a control. */
export function createSpeaker(element) {
  let timer = 0;
  return (text) => {
    clearTimeout(timer);
    timer = setTimeout(() => { element.textContent = text; }, QUIET_MS);
  };
}

/** A stage that cannot run leaves the still picture and gives its extra height back. */
function giveUp(track, error) {
  console.error('stage.js: the picture did not start', error);
  document.documentElement.classList.remove('stage-live');
  track.classList.add('is-still');
}

/** Pins or frees the stages after the screen turned or a window changed size, and keeps the visitor's place.
    A phone's address bar changes only the height, so that alone does nothing on a touch screen. */
function watchShape(tracks) {
  const root = document.documentElement;
  const canPin = window.matchMedia(root.dataset.stagePin);
  const isTouch = window.matchMedia('(pointer: coarse)');
  let width = window.innerWidth;
  let place = null; // the stage on the screen and how far through it the page is
  const isPinned = () => root.classList.contains('stage-live');
  const note = () => {
    if (!isPinned() || window.innerWidth !== width) return;
    const track = tracks.find((one) => { const { top, bottom } = one.getBoundingClientRect(); return top <= 0 && bottom >= window.innerHeight; });
    place = track ? { track, share: -track.getBoundingClientRect().top / (track.offsetHeight - window.innerHeight) } : null;
  };
  const change = () => {
    const hasTurned = window.innerWidth !== width;
    if (!hasTurned && isTouch.matches) return;
    width = window.innerWidth;
    const wasPinned = isPinned();
    root.classList.toggle('stage-live', canPin.matches && !tracks.some((track) => track.classList.contains('is-still')));
    if (!place || (wasPinned === isPinned() && !hasTurned)) return;
    const { track, share } = place;
    const top = track.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: isPinned() ? top + share * (track.offsetHeight - window.innerHeight) : top, behavior: 'instant' });
  };
  window.addEventListener('scroll', note, { passive: true });
  window.addEventListener('resize', change);
  canPin.addEventListener('change', () => { if (!isTouch.matches || prefersReducedMotion()) change(); });
}

function initStages() {
  const tracks = [...document.querySelectorAll('[data-stage]')];
  watchShape(tracks);
  for (const track of tracks) {
    const watch = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting) return;
      watch.disconnect();
      try {
        const { start } = await import(`./${track.dataset.stage}.js`);
        start(track);
      } catch (error) {
        giveUp(track, error);
      }
    }, { rootMargin: NEAR });
    watch.observe(track);
  }
}

initStages();
