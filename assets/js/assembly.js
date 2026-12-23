// assembly.js: the robot goes together as the page scrolls. Draws a pre-rendered frame sequence on a canvas.
import { animate, createEased } from './frame.js';

const LIVE = 'assembly-live';
const SMALL = '(max-width: 43.99rem)';
const TOO_LOW = '(max-height: 21.99rem)';
const MAX_DPR = 2;
const WINDOW = 5;       // decoded frames kept on each side of the current one
const KEEP_EVERY = 10;  // frames that stay decoded, so a fast jump always has something close
const PARALLEL = 4;     // downloads at a time
const HOLD = 0.1;       // share of a screen to scroll before the build starts, at least
const WORK = 0.8;       // screens of scroll for "See it work" after the last step, the same as in assembly.css
// Where each step starts, as a share of the sequence. Set by the render: at these frames of 60 no part is in the air.
const LAST_FRAME = 59;
const STARTS = [0, 7, 16, 24, 33, 41, 48].map((frame) => frame / LAST_FRAME);
const BUILD_SHARE = 0.55; // share of a step's scroll in which its parts move; then they hold still for reading

/** Shared with explore.js, which can put a 3D view over the frames: how far the build is (0 to 1), whether the
    frames are covered, `onChange` to hear about it, and `redraw` to bring the current frame back. And with work.js:
    `onWork` hears when the part after the last step starts (true) and ends (false), `toWork` scrolls there. */
export const build = { share: 1, isCovered: false, onChange: null, redraw: null, onWork: null, toWork: null };

const root = document.documentElement;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** First, last, every fourth, then the rest. */
export function loadOrder(count) {
  const all = Array.from({ length: count }, (_, index) => index);
  return [...new Set([0, count - 1, ...all.filter((index) => index % 4 === 0), ...all])];
}

/** Where the page is at a point of the scroll, 0 to 1: the step, the share of the frame sequence, and whether the
    parts hold still. Every step gets the same amount of scroll, however many frames it has. */
export function placeAt(progress, starts = STARTS) {
  const at = clamp(progress, 0, 1) * starts.length;
  const step = Math.min(Math.floor(at), starts.length - 1);
  const built = clamp((at - step) / BUILD_SHARE, 0, 1);
  const end = starts[step + 1] ?? 1;
  return { step, share: starts[step] + (end - starts[step]) * built, isHeld: built === 1 };
}

/** Downloads every frame once and keeps only the ones near the current frame decoded. */
function createFrames(count, urlOf, onReady) {
  const blobs = new Array(count).fill(null);
  const bitmaps = new Map();
  const decoding = new Set();
  let current = 0;
  let isStopped = false;

  const isWanted = (index) =>
    index % KEEP_EVERY === 0 || index === count - 1 || Math.abs(index - current) <= WINDOW;

  const decode = async (index) => {
    if (isStopped || !blobs[index] || bitmaps.has(index) || decoding.has(index) || !isWanted(index)) return;
    decoding.add(index);
    try {
      const bitmap = await createImageBitmap(blobs[index]);
      if (isStopped || !isWanted(index)) {
        bitmap.close();
        return;
      }
      bitmaps.set(index, bitmap);
      onReady(index);
    } finally {
      decoding.delete(index);
    }
  };

  const fetchOne = async (index) => {
    const response = await fetch(urlOf(index));
    if (!response.ok) throw new Error(`frame ${index}: HTTP ${response.status}`);
    blobs[index] = await response.blob();
    await decode(index);
  };

  return {
    async load() {
      const queue = loadOrder(count);
      await fetchOne(queue.shift()); // fails here when the browser cannot decode the format
      const failed = [];
      const worker = async () => {
        while (queue.length > 0 && !isStopped) {
          const index = queue.shift();
          await fetchOne(index).catch(() => failed.push(index));
        }
      };
      await Promise.all(Array.from({ length: PARALLEL }, worker));
      // One more try. A second failure ends the stage: the text must not describe a robot that is not on the screen.
      for (const index of failed) if (!isStopped) await fetchOne(index);
    },
    moveTo(index) {
      current = index;
      for (const [key, bitmap] of bitmaps) {
        if (isWanted(key)) continue;
        bitmap.close();
        bitmaps.delete(key);
      }
      for (let step = 0; step <= WINDOW; step += 1) {
        [index + step, index - step].forEach((near) => {
          if (near >= 0 && near < count) decode(near).catch((error) => console.warn('assembly.js:', error));
        });
      }
    },
    /** The decoded frame closest to `index`, or null before the first one. */
    nearest(index) {
      let best = null;
      for (const key of bitmaps.keys()) {
        if (best === null || Math.abs(key - index) < Math.abs(best - index)) best = key;
      }
      return best === null ? null : { index: best, bitmap: bitmaps.get(best) };
    },
    stop() {
      isStopped = true;
      bitmaps.forEach((bitmap) => bitmap.close());
      bitmaps.clear();
    },
  };
}

function initAssembly(section) {
  const canvas = section.querySelector('canvas');
  const track = section.querySelector('.assembly__track');
  const pin = section.querySelector('.assembly__pin');
  const intro = section.querySelector('.assembly__intro');
  const list = section.querySelector('.assembly__steps');
  const steps = [...section.querySelectorAll('.assembly__step')];
  const context = canvas.getContext('2d', { alpha: false });
  const count = Number(section.dataset.frames);
  if (!context || !count || steps.length !== STARTS.length || !('createImageBitmap' in window)) {
    throw new Error('the stage cannot run here');
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  const size = window.matchMedia(SMALL).matches ? 640 : 1200;
  const urlOf = (index) => `${section.dataset.path}${size}/${String(index).padStart(2, '0')}.avif`;
  const position = createEased(0, 0.2);
  let drawn = -1;
  let shown = '';
  let wanted = -1;
  let isAtWork = false;
  let isHere = false;     // at "See it work", and not scrolled past it
  let tall = track.offsetHeight;

  const draw = (isForced = false) => {
    const frame = frames.nearest(wanted);
    if (!frame || (!isForced && (build.isCovered || frame.index === drawn))) return;
    context.drawImage(frame.bitmap, 0, 0, canvas.width, canvas.height);
    drawn = frame.index;
    canvas.classList.add('is-drawn');
  };

  const frames = createFrames(count, urlOf, () => draw());

  const showStep = ({ step: index, isHeld }) => {
    const key = `${index} ${isHeld}`;
    if (key === shown) return;
    shown = key;
    list.classList.toggle('is-held', isHeld); // phones show the problem and its fix in the second half of a step
    steps.forEach((step, at) => {
      step.classList.toggle('is-current', at === index);
      step.classList.toggle('is-built', at < index);
    });
  };

  const render = () => {
    const index = clamp(Math.round(position.value), 0, count - 1);
    if (index !== wanted) {
      wanted = index;
      frames.moveTo(index);
    }
    draw();
    build.share = clamp(position.value / (count - 1), 0, 1);
    build.onChange?.();
  };

  const tick = () => {
    const isMoving = !signal.aborted && position.step();
    if (!signal.aborted) render();
    return isMoving;
  };

  /** `share`: how far the page is through the seven steps, from 1 on it is at "See it work". `rest`: px to get there. */
  const progress = () => {
    const { top, height } = track.getBoundingClientRect();
    const screen = pin.offsetHeight;
    // Where the title lies on the stage, the build waits until it has moved clear of the list.
    const titleEnd = intro.getBoundingClientRect().bottom - top;
    const listStart = list.getBoundingClientRect().top - pin.getBoundingClientRect().top;
    const hold = Math.max(screen * HOLD, titleEnd - listStart);
    const length = height - screen * (1 + WORK) - hold;
    return { share: (-top - hold) / length, rest: top + hold + length };
  };

  const showWork = (isNow) => {
    if (isNow === isAtWork) return;
    isAtWork = isNow;
    section.classList.toggle('is-at-work', isNow);
    build.onWork?.(isNow);
  };

  const onScroll = () => {
    // On wide screens the list waits until the title has moved out of its way.
    const isClear = intro.getBoundingClientRect().bottom < list.getBoundingClientRect().top;
    section.classList.toggle('is-under-way', isClear);
    const { share } = progress();
    isHere = share >= 1 && track.getBoundingClientRect().bottom > pin.offsetHeight / 2;
    const place = placeAt(share);
    showStep(place);
    showWork(share >= 1);
    position.to(place.share * (count - 1));
    animate(tick);
  };

  const goToWork = () => window.scrollBy({ top: progress().rest + (pin.offsetHeight * WORK) / 2, behavior: 'instant' });
  /** A phone is turned, or a window gets another size: the track has another length, and "See it work" stays in view. */
  const turn = () => {
    const before = tall;
    tall = track.offsetHeight;
    if (isHere && tall !== before) goToWork();
    onScroll();
  };

  const resize = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const side = Math.min(size, Math.round(canvas.clientWidth * ratio));
    if (side > 0 && side !== canvas.width) {
      canvas.width = side;
      canvas.height = side;
      context.imageSmoothingQuality = 'high';
      draw(true);
    }
    onScroll();
  };

  const stop = () => {
    listeners.abort();
    near.disconnect();
    sizes.disconnect();
    frames.stop();
    build.share = 1; // the still picture shows the finished robot
    build.redraw = null;
    build.toWork = null;
    // The page gets shorter here. What the reader is looking at below the stage stays where it is.
    const next = section.nextElementSibling;
    const before = next.getBoundingClientRect().top;
    root.classList.remove(LIVE);
    build.onChange?.();
    if (isHere) canvas.parentElement.scrollIntoView({ block: 'center', behavior: 'instant' });
    else if (before < window.innerHeight) window.scrollBy({ top: next.getBoundingClientRect().top - before, behavior: 'instant' });
  };

  const fail = (error) => {
    console.warn('assembly.js: showing the still picture instead', error);
    stop();
  };

  const near = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    near.disconnect();
    frames.load().then(() => {
      // Already in the cache by now; loaded so that a printout has the finished robot.
      section.querySelector('.assembly__final img').loading = 'eager';
    }).catch(fail);
  }, { rootMargin: '100% 0px' });
  const sizes = new ResizeObserver(resize);

  build.redraw = () => draw(true);
  build.toWork = () => {
    if (!isAtWork) goToWork();
  };
  position.jump(placeAt(progress().share).share * (count - 1));
  render();
  resize();
  near.observe(section);
  sizes.observe(canvas);
  window.addEventListener('scroll', onScroll, { passive: true, signal });
  window.addEventListener('resize', turn, { passive: true, signal });
  // Motion turned off, or a small phone turned on its side: the still picture and the full list
  for (const query of ['(prefers-reduced-motion: reduce)', TOO_LOW]) {
    window.matchMedia(query).addEventListener('change', ({ matches }) => {
      if (matches) stop();
    }, { signal });
  }
}

const section = document.querySelector('[data-assembly]');
if (section && root.classList.contains(LIVE)) {
  try {
    initAssembly(section);
  } catch (error) {
    build.share = 1;
    root.classList.remove(LIVE);
    console.warn('assembly.js: showing the still picture instead', error);
  }
}
