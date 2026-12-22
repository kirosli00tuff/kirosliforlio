// charts.js: the three lead charts that move. Every other chart is a still drawing.
//   data-motion="draw" and "grow": play once when 35 % of the chart is in view (the steps are in charts.css).
//   data-motion="dots": the trial counter; dots and count follow the scroll position.
import { animate, prefersReducedMotion } from './frame.js';

const IN_VIEW = 0.35;
const FAILSAFE_MS = 2900; // charts.css shows the finished chart at 3 s if this module has not started
const FILL_FROM = 0.58; // held stage: filling starts when its top passes this share of the screen height, or with the first scroll
const FILL_DONE = 0.85; // and ends after this share of the hold
const FRONT = 0.72; // free stage: dots above this share of the screen height are counted; the front starts at the first dot

function playOnce(charts) {
  const watch = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      target.classList.add('is-in');
      watch.unobserve(target);
    }
  }, { threshold: IN_VIEW });
  for (const chart of charts) {
    chart.classList.add('is-watched');
    watch.observe(chart);
  }
}

/** Splits one drawing's dots into single strokes and lays a pale copy of all of them underneath. */
function readDrawing(svg) {
  const path = svg.querySelector('.c-dots');
  const strokes = path.getAttribute('d').match(/M[^M]+/g);
  const ghost = path.cloneNode();
  ghost.setAttribute('class', 'c-ghost');
  path.before(ghost);
  const rows = strokes.map((stroke) => Number(stroke.match(/ ([\d.]+)h/)[1]));
  const byRow = rows.every((y, index) => index === 0 || y >= rows[index - 1]); // the wide drawing runs by column
  return { svg, path, strokes, rows, byRow, height: svg.viewBox.baseVal.height, shown: -1 };
}

const clamp = (value) => Math.max(0, Math.min(1, value));

function countHeld(chart, stage, total) {
  const view = window.innerHeight;
  const rest = parseFloat(getComputedStyle(stage).top);
  const hold = chart.offsetHeight - stage.offsetHeight;
  const top = chart.getBoundingClientRect().top + window.scrollY;
  const from = Math.max(0, top - view * FILL_FROM);
  const to = top - rest + hold * FILL_DONE;
  return Math.round(clamp((window.scrollY - from) / (to - from)) * total);
}

/** Dots whose row lies above the front; within a row the dots fill from the left. By column: an even share. */
function countPassing(drawing, total) {
  const box = drawing.svg.getBoundingClientRect();
  const unit = box.height / drawing.height;
  const pageEnds = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
  const line = window.innerHeight * FRONT;
  const opening = Math.min(line, box.top + window.scrollY); // where the first dot stands before any scroll
  const front = pageEnds ? Infinity : (Math.min(line, opening + window.scrollY) - box.top) / unit;
  if (!drawing.byRow) return Math.round(clamp(front / drawing.height) * total);
  const firstBelow = drawing.rows.findIndex((y) => y > front);
  if (firstBelow === -1) return total;
  const lastAbove = drawing.rows[firstBelow - 1];
  if (lastAbove === undefined) return 0;
  const rowStart = drawing.rows.indexOf(lastAbove);
  const share = clamp((front - lastAbove) / (drawing.rows[firstBelow] - lastAbove));
  return rowStart + Math.round(share * (firstBelow - rowStart));
}

function initDots(chart) {
  const stage = chart.querySelector('.dots__stage');
  const drawings = [...chart.querySelectorAll('.chart__svg')].map(readDrawing);
  const total = Number(chart.querySelector('[data-count]').dataset.count);

  const paper = window.matchMedia('print');

  const paint = () => {
    const drawing = drawings.find(({ svg }) => getComputedStyle(svg).display !== 'none');
    if (!drawing || paper.matches) return false; // printing also changes the window size; keep the finished drawing
    const held = chart.offsetHeight - stage.offsetHeight > 1;
    const count = held ? countHeld(chart, stage, total) : countPassing(drawing, total);
    if (count === drawing.shown) return false;
    drawing.shown = count;
    drawing.path.setAttribute('d', drawing.strokes.slice(0, count).join('') || 'M0 0');
    return false;
  };

  const update = () => animate(paint);
  paint();
  chart.classList.add('is-watched', 'is-in');
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  window.addEventListener('load', update); // late styles and fonts move the chart without a scroll
  new ResizeObserver(update).observe(document.body);

  const finish = () => {
    for (const drawing of drawings) {
      drawing.path.setAttribute('d', drawing.strokes.join(''));
      drawing.shown = total;
    }
  };
  window.addEventListener('beforeprint', finish);
  paper.addEventListener('change', () => (paper.matches ? finish() : update()));
}

const moving = [...document.querySelectorAll('.chart[data-motion]')];
const tooLate = performance.now() > FAILSAFE_MS;

if (moving.length > 0 && !prefersReducedMotion()) {
  const played = moving.filter((chart) => chart.dataset.motion !== 'dots');
  if (tooLate || !('IntersectionObserver' in window)) {
    // The finished chart is already on screen; do not hide it again.
    played.forEach((chart) => chart.classList.add('is-in'));
  } else {
    playOnce(played);
  }
  moving.filter((chart) => chart.dataset.motion === 'dots').forEach(initDots);
}
