// stage.js: what the two pinned pictures share. Loads the one a page asks for when it comes near,
// follows the scroll through its track, and keeps a canvas as sharp as the screen.
import { animate, createEased, prefersReducedMotion } from './frame.js';

const NEAR = '150% 0px';
const HOLD = 0.82;     // the picture is finished here; the rest of the pinned scroll is for the controls
const MAX_DPR = 2;
const QUIET_MS = 700;  // a spoken summary waits until the control rests
const FINE = 1000;     // eased shares run from 0 to 1000, because an eased number stops at 0.05

export const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const whole = new Intl.NumberFormat('en-US');
export const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Calls `onShare` with 0 to 1 while the page scrolls through the track. A stage that is not pinned is finished. */
export function followScroll(track, onShare) {
  const pin = track.querySelector('.stage__pin');
  const eased = createEased(0, 0.22);
  let isFirst = true;
  const measure = () => {
    if (getComputedStyle(pin).position !== 'sticky') return 1;
    const box = track.getBoundingClientRect();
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
  const still = track.querySelector('noscript');
  if (still) still.outerHTML = still.textContent;
}

function initStages() {
  for (const track of document.querySelectorAll('[data-stage]')) {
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
