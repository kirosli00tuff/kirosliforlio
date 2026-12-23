// luck.js: "The more I try, the better luck looks". Made-up accounts grow to the right; the best so far is blue.
import { animate, createEased, prefersReducedMotion } from './frame.js';
import { MAX_TRIES, STEPS, YEARS, createRun, drawNewYears, expectedBest } from './luck-engine.js';
import { clamp, createPen, createSpeaker, fitCanvas, followScroll, token, whole } from './stage.js';

const FIRST_SEED = MAX_TRIES; // the first run always uses this one, whatever it shows
const GROWS_UNTIL = 24;       // up to this many tries each new curve grows from left to right
const CURVES_A_FRAME = 240;
const KEEP_AT = [30, 120, 400]; // copies of the grey curves, for scrolling back
const LOW = -15;
const HIGH = 16;
const FINE = 1000;
const NOTE = 54;            // px at the top for the label "Made-up random curves" and one number
const NUMBER = 56;          // px, the width of a number at the end of a curve
const DRAWN = 0.985;        // a curve that is this far along counts as drawn
const SCROLLED_ON = 0.02;   // the scroll takes over again after this share
const NOTHING = '–';
const FIRST_LIMIT = 100; // the third caption starts here

// The first curve grows while the stage comes in. From there each step of the scroll multiplies the tries.
const countAt = (share) => (share < 0 ? 1 + share : MAX_TRIES ** share);
const sharpeText = (value) => value.toFixed(2).replace('-', '−').replace('−0.00', '0.00');

/** The grey curves. They are drawn once and kept, so a frame only adds the new ones. */
function createCrowd(color) {
  const layer = document.createElement('canvas');
  const context = layer.getContext('2d');
  const copies = new Map();
  let drawn = 0;
  let run = null;

  const reset = () => { context.setTransform(1, 0, 0, 1, 0, 0); context.clearRect(0, 0, layer.width, layer.height); };
  const drawOne = (index) => {
    const curve = run.curve(index);
    context.globalAlpha = Math.max(0.07, 0.55 / Math.sqrt(index + 1));
    context.beginPath();
    for (let step = 0; step <= STEPS; step += 1) context.lineTo((step / STEPS) * layer.width, ((HIGH - curve[step]) / (HIGH - LOW)) * layer.height);
    context.stroke();
  };

  return {
    layer,
    restart(nextRun, width, height) {
      run = nextRun;
      layer.width = Math.max(1, Math.round(width));
      layer.height = Math.max(1, Math.round(height));
      copies.clear();
      drawn = 0;
    },
    /** Draws up to `count` curves, a slice at a time. Returns true while some are missing. */
    fill(count, lineWidth) {
      if (count < drawn) {
        const at = KEEP_AT.findLast((size) => size <= count && copies.has(size)) ?? 0;
        reset();
        context.globalAlpha = 1;
        if (at) context.drawImage(copies.get(at), 0, 0);
        drawn = at;
      }
      context.strokeStyle = color;
      context.lineWidth = lineWidth;
      const end = Math.min(count, drawn + CURVES_A_FRAME);
      while (drawn < end) {
        drawOne(drawn);
        drawn += 1;
        if (!KEEP_AT.includes(drawn) || copies.has(drawn)) continue;
        const copy = document.createElement('canvas');
        copy.width = layer.width;
        copy.height = layer.height;
        copy.getContext('2d').drawImage(layer, 0, 0);
        copies.set(drawn, copy);
      }
      return drawn < count;
    },
  };
}

function createCaption(count, best, fresh) {
  if (fresh) return `On 14 new years the same account gets ${sharpeText(fresh.sharpe)}. It never had an edge, so this is luck again.`;
  if (count < 2) return 'One try with no edge. Where it ends is luck.';
  if (count < FIRST_LIMIT) return 'I keep trying. The best curve so far is blue.';
  if (count < MAX_TRIES) return 'The longer I try, the better the best one looks. None of them has an edge.';
  return `After ${whole.format(MAX_TRIES)} tries, my own count on 19 December, the best one reaches ${sharpeText(best)} by luck.`;
}

export function start(track) {
  const find = (name) => track.querySelector(`[data-${name}]`);
  const [main, side, slider, again, fresh, say, tries, best, computed, summary] =
    ['main', 'side', 'slider', 'again', 'fresh', 'say', 'tries', 'best', 'computed', 'summary'].map(find);
  const speak = createSpeaker(find('status'));
  const colors = { blue: token('--blue'), ink: token('--ink'), soft: token('--ink-3'), line: token('--line'), ground: '#f0f4f9' };

  let run = createRun(FIRST_SEED);
  let newYears = null;
  let count = 0;          // whole tries plus the grown part of the next one
  let isByHand = false;   // a control has taken over from the scroll
  let share = 0;
  let heldShare = 0;
  let shownBest = -1;
  let oldBest = -1;
  const growth = createEased(FINE, 0.18); // how far the blue curve has been drawn
  const width14 = createEased(0, 0.1);    // 0: 14 years fill the picture, 1000: 28 do
  const freshGrowth = createEased(0, 0.05);
  const curve = Array.from({ length: 61 }, (_, i) => MAX_TRIES ** (i / 60)).map((n) => [n, expectedBest(n)]);

  const crowd = createCrowd(colors.soft);
  const big = fitCanvas(main, () => { crowd.restart(run, (big.width - 1) * Math.min(big.dpr, 1.5), big.height * Math.min(big.dpr, 1.5)); refresh(); });
  const small = fitCanvas(side, () => refresh());
  const penBig = createPen(big);
  const penSmall = createPen(small);

  function drawMain() {
    const { context, width, height } = big;
    if (!width) return false;
    const wide = width14.value / FINE;
    const years = YEARS * (1 + wide);
    const done = Math.floor(count);
    const isBusy = crowd.fill(done, Math.min(big.dpr, 1.5));
    const bestIndex = done ? run.best(done) : -1;
    const usual = bestIndex < 0 ? HIGH : Math.max(HIGH, ...run.curve(bestIndex)); // a very lucky curve raises the ceiling
    const top = newYears ? Math.max(usual, run.curve(bestIndex)[STEPS] + Math.max(...newYears.walk)) : usual;
    const ceiling = usual + (top - usual) * wide;
    const x = (year) => (year / years) * width;
    const y = (level) => NOTE + ((ceiling - level) / (ceiling - LOW)) * (height - NOTE);
    // A number stands above the last part of its curve, as wide as the number is
    const above = (values, base) => y(base + Math.max(...values.slice(-1 - Math.ceil((NUMBER / x(YEARS)) * STEPS)))) - 12;
    const stroke = (values, from, until, base, color, lineWidth, alpha = 1) => {
      const last = clamp(until) * STEPS;
      context.globalAlpha = alpha;
      context.strokeStyle = color;
      context.lineWidth = lineWidth;
      context.lineJoin = 'round';
      context.beginPath();
      for (let step = 0; step <= last; step += 1) context.lineTo(x(from + (step / STEPS) * YEARS), y(base + values[step]));
      if (last < STEPS) {
        const step = Math.floor(last);
        context.lineTo(x(from + (last / STEPS) * YEARS), y(base + values[step] + (values[step + 1] - values[step]) * (last - step)));
      }
      context.stroke();
      context.globalAlpha = 1;
    };
    const dot = (year, level, color) => {
      context.beginPath();
      context.arc(x(year), y(level), 4.5, 0, 2 * Math.PI);
      context.fillStyle = color;
      context.fill();
      context.strokeStyle = colors.ground;
      context.lineWidth = 2;
      context.stroke();
    };

    context.clearRect(0, 0, width, height);
    context.fillStyle = colors.line;
    context.fillRect(0, Math.round(y(0)), width, 1);
    context.globalAlpha = 1 - 0.6 * wide;
    context.drawImage(crowd.layer, 0, y(HIGH), x(YEARS), y(LOW) - y(HIGH));
    context.globalAlpha = 1;
    if (done < GROWS_UNTIL && done < MAX_TRIES) stroke(run.curve(done), 0, count - done, 0, colors.soft, 1.5, 0.8);

    if (bestIndex !== shownBest) {
      oldBest = shownBest;
      shownBest = bestIndex;
      if (done > 1 && !prefersReducedMotion()) { growth.jump(0); growth.to(FINE); }
    }
    const isGrowing = growth.step() && growth.value < DRAWN * FINE;
    if (bestIndex >= 0) {
      const values = run.curve(bestIndex);
      if (isGrowing && oldBest >= 0 && oldBest < done) stroke(run.curve(oldBest), 0, 1, 0, colors.blue, 1.5, 0.35);
      stroke(values, 0, growth.value / FINE, 0, colors.blue, 2.75);
      if (!isGrowing) {
        const end = values[STEPS];
        if (newYears && wide > 0.5) {
          const from = x(YEARS);
          context.setLineDash([4, 4]);
          context.strokeStyle = colors.soft;
          context.lineWidth = 1;
          context.beginPath();
          context.moveTo(from, 0);
          context.lineTo(from, height);
          context.moveTo(from, y(end));
          context.lineTo(width, y(end));
          context.stroke();
          context.setLineDash([]);
          penBig('14 years I searched', from - 10, height - 10, { color: colors.soft, align: 'right', halo: colors.ground });
          penBig('14 new years', from + 10, height - 10, { color: colors.soft, halo: colors.ground });
          stroke(newYears.walk, YEARS, freshGrowth.value / FINE, end, colors.ink, 2.75);
          if (freshGrowth.value > DRAWN * FINE) {
            const level = end + newYears.walk[STEPS];
            dot(2 * YEARS - 0.15, level, colors.ink);
            penBig(sharpeText(newYears.sharpe), width - 12, above(newYears.walk, end), { size: 17, weight: 600, color: colors.ink, align: 'right', halo: colors.ground });
          }
        }
        const inset = wide > 0.5 ? 0 : 0.12;
        dot(YEARS - inset, end, colors.blue);
        penBig(sharpeText(run.sharpes[bestIndex]), x(YEARS) - 12, above(values, 0), { size: 17, weight: 600, color: colors.blue, align: 'right', halo: colors.ground });
      }
    }
    if (wide < 0.5) {
      if (done < 10) penBig('Start', 0, y(0) + 18, { color: colors.soft, halo: colors.ground });
      penBig(`After ${YEARS} years`, width, height - 10, { color: colors.soft, align: 'right', halo: colors.ground });
    }
    const isWidening = width14.step();
    const isFresh = wide > 0.9 && freshGrowth.step();
    return isBusy || isGrowing || isWidening || isFresh || (newYears !== null && wide <= 0.9);
  }

  function drawSide() {
    const { context, width, height } = small;
    if (!width) return;
    const left = 30;
    const bottom = height - 22;
    const x = (n) => left + (Math.log(n) / Math.log(MAX_TRIES)) * (width - left - 6);
    const y = (value) => bottom - (value / 1.2) * (bottom - 20);
    context.clearRect(0, 0, width, height);
    for (const value of [0, 0.4, 0.8]) {
      context.fillStyle = colors.line;
      context.fillRect(left, Math.round(y(value)), width - left, 1);
      penSmall(value ? value.toFixed(1) : '0', left - 8, y(value) + 4, { size: 12, color: colors.soft, align: 'right' });
    }
    for (const n of [1, 10, 100]) penSmall(whole.format(n), x(n), height - 5, { size: 12, color: colors.soft, align: n === 1 ? 'left' : 'center' });
    penSmall(whole.format(MAX_TRIES), width, height - 5, { size: 12, color: colors.soft, align: 'right' });
    context.lineWidth = 2;
    context.setLineDash([2, 4]);
    context.lineCap = 'round';
    context.strokeStyle = colors.soft;
    context.beginPath();
    for (const [n, value] of curve) context.lineTo(x(n), y(value));
    context.stroke();
    context.setLineDash([]);
    const done = Math.floor(count);
    if (!done) return;
    context.strokeStyle = colors.blue;
    context.lineWidth = 2.5;
    context.beginPath();
    let level = null;
    for (let n = 1; n <= done; n += 1) {
      const next = Math.max(run.sharpes[run.best(n)], -0.05);
      if (level !== null && next !== level) context.lineTo(x(n), y(level));
      if (next !== level) context.lineTo(x(n), y(next));
      level = next;
    }
    context.lineTo(x(done), y(level));
    context.stroke();
    context.beginPath();
    context.arc(x(done), y(level), 4.5, 0, 2 * Math.PI);
    context.fillStyle = colors.blue;
    context.fill();
  }

  function write() {
    const done = Math.floor(count);
    if (!done) {
      say.textContent = createCaption(0);
      tries.textContent = '0';
      best.textContent = NOTHING;
      computed.textContent = NOTHING;
      return;
    }
    const sharpe = run.sharpes[run.best(done)];
    const words = createCaption(done, sharpe, newYears);
    if (say.textContent !== words) say.textContent = words;
    tries.textContent = whole.format(done);
    best.textContent = sharpeText(sharpe);
    computed.textContent = sharpeText(expectedBest(done));
    slider.setAttribute('aria-valuetext', `${whole.format(done)} ${done === 1 ? 'try' : 'tries'}, best Sharpe ratio ${sharpeText(sharpe)}`);
    summary.textContent = `${whole.format(done)} made-up ${done === 1 ? 'account' : 'accounts'} with no edge, over 14 years. The best has a yearly Sharpe ratio of ${sharpeText(sharpe)}. Luck alone is expected to give ${sharpeText(expectedBest(done))}.${newYears ? ` On 14 new years the same account gets ${sharpeText(newYears.sharpe)}.` : ''}`;
  }

  const paint = () => drawMain();
  function refresh() {
    drawSide();
    animate(paint);
  }

  function setCount(next) {
    if (next === count) return;
    count = next;
    write();
    refresh();
  }

  function setNewYears(isOn) {
    fresh.setAttribute('aria-checked', String(isOn));
    newYears = isOn ? drawNewYears(run.seed, run.best(Math.max(1, Math.floor(count)))) : null;
    const isStill = prefersReducedMotion();
    width14.to(isOn ? FINE : 0);
    freshGrowth.jump(0);
    freshGrowth.to(FINE);
    if (isStill) { width14.jump(isOn ? FINE : 0); freshGrowth.jump(FINE); }
    write();
    refresh();
  }

  const takeOver = () => { isByHand = true; heldShare = share; };

  followScroll(track, (next) => {
    share = next;
    if (isByHand && Math.abs(share - heldShare) < SCROLLED_ON) return;
    isByHand = false;
    if (newYears) setNewYears(false);
    setCount(share === 1 ? MAX_TRIES : countAt(share));
    slider.value = Math.round((Math.log(Math.max(1, count)) / Math.log(MAX_TRIES)) * FINE);
  });

  slider.addEventListener('input', () => {
    takeOver();
    if (newYears) setNewYears(false);
    setCount(Math.round(MAX_TRIES ** (slider.value / FINE)));
  });
  again.addEventListener('click', () => {
    takeOver();
    if (newYears) setNewYears(false);
    run = createRun(crypto.getRandomValues(new Uint32Array(1))[0]);
    shownBest = -1;
    oldBest = -1;
    crowd.restart(run, crowd.layer.width, crowd.layer.height);
    write();
    refresh();
    if (!prefersReducedMotion()) { growth.jump(0); growth.to(FINE); }
    speak(summary.textContent);
  });
  fresh.addEventListener('click', () => {
    takeOver();
    setNewYears(!newYears);
    speak(summary.textContent);
  });
  document.fonts?.ready.then(refresh);
}
