// auto.js: controls and read-out of the autonomous run. work.js loads it with the first press.
import { animate, prefersReducedMotion } from './frame.js';
import { robot } from './explore.js';

const STYLES = '/assets/css/auto.css';
const PICTURES = '/assets/img/robot/work/auto-';
const LONGEST_FRAME = 0.1;  // s: a stall or a hidden tab does not skip ahead
const NEARLY = 0.01;

/** With a real minus sign, and never "−0". */
const signed = (value, digits = 0) => {
  const text = Math.abs(value).toFixed(digits);
  return value < 0 && Number(text) > 0 ? `−${text}` : text;
};
const inches = (value) => `${signed(value, 1)} in`;
const turns = (value) => `${signed(value)} rpm`;
const FORMATS = {
  time: (value) => `${signed(value, 1)} s`,
  heading: (value) => `${Math.round(value) % 360}°`,
  x: inches, y: inches, podF: inches, podS: inches,
  left: turns, right: turns, intake: turns, top: turns,
};
const format = (name, value) => {
  if (typeof value === 'boolean') return value ? 'up' : 'down';
  return (FORMATS[name] ?? signed)(value);
};

const addStyles = () => new Promise((resolve, reject) => {
  const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: STYLES, onload: resolve });
  link.onerror = () => {
    link.remove();
    reject(new Error('auto.css did not load'));
  };
  document.head.append(link);
});

/** `failed`: the sentence for a file that does not load. `no3d`: what to say without the 3D view. */
export async function createAuto(box, stage, { failed, no3d }) {
  await addStyles();
  const find = (name) => box.querySelector(`[data-auto-${name}]`);
  const [play, line, list, numbers, more] = ['play', 'line', 'steps', 'numbers', 'more'].map(find);
  const slider = box.querySelector('input');
  const fields = [...numbers.querySelectorAll('[data-n]')];
  const choices = (name) => [...box.querySelectorAll(`[data-${name}]`)];
  const [sides, colours, speeds] = ['side', 'colour', 'speed'].map(choices);
  const isWide = window.matchMedia('(min-width: 60rem)');
  const runs = {};        // each side loads once
  let routes = null;
  let misses = 0;         // see work.js
  let run = null;
  let side = sides[0].dataset.side;
  let colour = colours[0].dataset.colour;
  let speed = 1;
  let time = 0;
  let isPlaying = false;
  let isOpen = false;
  let has3d = true;
  let isSeen = true;      // the stage is on the screen
  let lastFrame = 0;
  let ticket = 0;         // only the last load counts
  let picture = null;     // without 3D

  const mark = (buttons, chosen) => buttons.forEach((button) => button.setAttribute('aria-pressed', button === chosen));
  const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const isAtEnd = () => time > run.length - NEARLY;
  const stepAt = (seconds) => run.steps.findLast(({ at }) => at <= seconds + NEARLY) ?? run.steps[0];

  const showPlayer = () => {
    const [first, again] = prefersReducedMotion() ? ['Next step', 'Start over'] : ['Play', 'Play again'];
    write(play, isPlaying ? 'Pause' : isAtEnd() ? again : first);
    play.dataset.state = isPlaying ? 'playing' : 'paused';
    slider.value = time;
    // A slider with the focus would be read out again and again while it runs
    if (isPlaying && document.activeElement === slider) return;
    slider.setAttribute('aria-valuetext', `${time.toFixed(1)} of ${run.length} seconds. ${stepAt(time).text}`);
  };

  const seek = (seconds) => {
    time = Math.min(Math.max(seconds, 0), run.length);
    if (isAtEnd()) [time, isPlaying] = [run.length, false];
    const now = run.at(time, colour);
    robot.show(now.state);
    fields.forEach((field) => {
      const { n: name } = field.dataset;
      write(field, format(name, now.numbers[name]));
      field.classList.toggle('is-up', now.numbers[name] === true);
    });
    write(line, stepAt(time).text);
    showPlayer();
  };

  const place = () => {
    if (isOpen && has3d && isWide.matches) stage.append(numbers);
    else box.prepend(numbers);
  };

  const frame = () => {
    if (!isPlaying) return false;
    const now = performance.now();
    const passed = Math.min((now - lastFrame) / 1000, LONGEST_FRAME);
    lastFrame = now;
    seek(time + passed * speed);
    return isPlaying;
  };
  const start = (from) => {
    isPlaying = !prefersReducedMotion();
    lastFrame = performance.now();
    seek(from);
    if (isPlaying) animate(frame);
  };
  const pause = () => {
    if (!isPlaying) return;
    isPlaying = false;
    showPlayer();
  };

  /** Returns false when something else was pressed meanwhile. */
  const loadSide = async (id) => {
    ticket += 1;
    const mine = ticket;
    routes ??= await import(`./robot-route.js${misses ? `?${misses}` : ''}`).catch((error) => {
      misses += 1;
      throw error;
    });
    const next = runs[id] ??= await routes.loadRun(id);
    let still = null;
    if (!has3d) {
      const { textContent: name } = sides.find((button) => button.dataset.side === id);
      still = Object.assign(new Image(1200, 1200), { className: 'work__stills', src: `${PICTURES}${id}.avif`, alt: `${name}, in four stills. The steps are in the list.` });
      await still.decode();
    }
    if (mine !== ticket) return false;
    [run, side] = [next, id];
    picture?.remove();
    picture = still;
    if (still) stage.append(still);
    mark(sides, sides.find((button) => button.dataset.side === id));
    // With 3D it only keeps the room for the longest step
    list.replaceChildren(...run.steps.map(({ text }) => Object.assign(document.createElement('li'), { textContent: text })));
    slider.max = run.length;
    return true;
  };

  const pickSide = async (button) => {
    pause();
    button.classList.add('is-waiting');
    try {
      if (await loadSide(button.dataset.side) && has3d) start(0);
    } catch (error) {
      console.warn('auto.js:', error);
      if (isOpen) write(line, failed);
    } finally {
      button.classList.remove('is-waiting');
    }
  };

  sides.forEach((button) => button.addEventListener('click', () => pickSide(button)));
  colours.forEach((button) => button.addEventListener('click', () => {
    ({ colour } = button.dataset);
    mark(colours, button);
    start(0);
  }));
  speeds.forEach((button) => button.addEventListener('click', () => {
    speed = Number(button.dataset.speed);
    mark(speeds, button);
  }));
  play.addEventListener('click', () => {
    if (isPlaying) pause();
    else if (isAtEnd()) start(0);
    else start(prefersReducedMotion() ? run.steps.find(({ at }) => at > time + NEARLY)?.at ?? run.length : time);
  });
  slider.addEventListener('input', () => {
    isPlaying = false;
    seek(Number(slider.value));
  });
  more.addEventListener('click', () => {
    const isAll = box.classList.toggle('shows-all');
    more.textContent = isAll ? 'Fewer numbers' : 'Show all numbers';
  });
  new IntersectionObserver(([entry]) => { isSeen = entry.isIntersecting; }).observe(stage);
  isWide.addEventListener('change', () => {
    place();
    if (!isOpen || !isSeen) return;
    // The run stays on the screen. Beside the panel the picture comes along by itself
    const lead = isWide.matches ? box : stage, { top, bottom } = lead.getBoundingClientRect();
    if (bottom < window.innerHeight / 4 || top > window.innerHeight / 2) lead.scrollIntoView({ block: 'center', behavior: 'instant' });
  });

  return {
    get isOpen() { return isOpen; },
    pause,
    async open(can3d) {
      has3d = can3d;
      if (!await loadSide(side)) return;
      isOpen = true;
      box.hidden = false;
      stage.parentElement.classList.add('is-in-run');
      place();
      list.tabIndex = has3d ? -1 : 0; // on a small screen it scrolls
      if (has3d) start(0);
      else write(line, no3d);
    },
    close() {
      ticket += 1;
      [isOpen, isPlaying] = [false, false];
      box.hidden = true;
      stage.parentElement.classList.remove('is-in-run');
      picture?.remove();
      picture = null;
      place();
    },
  };
}
