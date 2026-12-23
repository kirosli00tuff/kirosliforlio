// rain.js: "One headline tells you nothing". Made-up outcomes fall, pile up and settle around their average.
import { animate, createEased, prefersReducedMotion } from './frame.js';
import { BAR, MAX_HEADLINES, REPEATS, createOutcomes, createRepeats, required, uncertainty } from './rain-engine.js';
import { clamp, createPen, createSpeaker, fitCanvas, followScroll, token, whole } from './stage.js';

const EFFECT = 0.3;           // %, the size the real test looks for
const GOAL = required(EFFECT);
const FIRST_SEED = GOAL;      // the first made-up test always uses this one, whatever it shows
const CHECKS = [[5363, 'my count on 28 October'], [10309, 'my count on 16 December'], [GOAL, 'required on 16 December']];
// The scroll slows down to a stop at each of my counts: [share of the scroll, headlines]
const STOPS = [[0.05, 1], [0.46, 5363], [0.56, 5363], [0.7, 10309], [0.8, 10309], [1, GOAL]];
const POWER = 0.8;            // share of repeats that see the effect when there are enough headlines
const REACH = 16;             // %: the picture shows outcomes from -16 to +16
const BIN = 0.5;              // %: the width of one column of dots
const BINS = (2 * REACH) / BIN;
const LENS = 1;               // %: the magnified part goes from -1 to +1
const FALL_MS = 520;
const DROPS_A_FRAME = 14;
const MAX_DROPS = 160;
const FINE = 1000;
const SCROLLED_ON = 0.02;
const PEAK_SHARE = 0.0405;    // share of all outcomes in the fullest column
const TEXT_WIDTH = 104;       // px, "true effect 0.30%"
const STEADY = 1000;          // headlines: from here on the band is the story

function countAt(share) {
  const next = STOPS.findIndex(([at]) => share <= at);
  if (next === 0) return 1;
  const [from, low] = STOPS[next - 1];
  const [to, high] = STOPS[next];
  const part = (share - from) / (to - from);
  return Math.round(low + (high - low) * (next === 1 ? part ** 2.5 : part)); // the first dots fall one by one
}
const signed = (value, digits = 2) => `${value < 0 ? '−' : '+'}${Math.abs(value).toFixed(digits)}%`;
const sliderAt = (count) => Math.round(Math.sqrt(count / MAX_HEADLINES) * FINE);

export function start(track) {
  const find = (name) => track.querySelector(`[data-${name}]`);
  const [main, side, slider, again, say, headlines, average, seen, seenLabel, needs, summary] =
    ['main', 'side', 'slider', 'again', 'say', 'headlines', 'average', 'seen', 'seen-label', 'needs', 'summary'].map(find);
  const sizes = [...track.querySelectorAll('[name="effect"]')];
  const speak = createSpeaker(find('status'));
  const colors = { blue: token('--blue'), ink: token('--ink'), soft: token('--ink-3'), dot: '#8b95a5', ground: '#f0f4f9' };

  let outcomes = createOutcomes(FIRST_SEED);
  let repeat = createRepeats(FIRST_SEED);
  const bins = new Int32Array(BINS);
  let effect = EFFECT;
  let count = 0;
  let counted = 0;       // headlines that are in the bins
  let drops = [];        // dots in the air
  let isByHand = false;
  let share = 0;
  let heldShare = 0;
  let results = [];
  const middle = createEased(0, 0.3);   // the average and its band as drawn, in 1/1000 %
  const spread = createEased(FINE * REACH, 0.3);

  const big = fitCanvas(main, () => animate(paint));
  const small = fitCanvas(side, () => drawSide());
  const penBig = createPen(big);

  const binOf = (index) => Math.floor((outcomes.noise[index] + effect + REACH) / BIN);

  /** Brings the bins to `count`. New headlines fall in; a sample of them when there are many. */
  function sort(isFalling) {
    const from = counted;
    while (counted < count) { const bin = binOf(counted); if (bin >= 0 && bin < BINS) bins[bin] += 1; counted += 1; }
    while (counted > count) { counted -= 1; const bin = binOf(counted); if (bin >= 0 && bin < BINS) bins[bin] -= 1; }
    if (!isFalling || count <= from) { if (count < from) drops = []; return; }
    const fresh = Math.min(count - from, DROPS_A_FRAME, MAX_DROPS - drops.length);
    const now = performance.now();
    for (let i = 0; i < fresh; i += 1) {
      const bin = binOf(from + Math.floor(((i + 0.5) / fresh) * (count - from)));
      if (bin >= 0 && bin < BINS) drops.push({ bin, from: now + (i / fresh) * 90 });
    }
  }

  function recount() {
    bins.fill(0);
    counted = 0;
    drops = [];
    sort(false);
  }

  function drawPile(x, top, floor, radius, pitch) {
    const { context } = big;
    const room = Math.floor(((floor - top) * 0.9) / pitch);
    const most = Math.max(60, Math.round(room / PEAK_SHARE)); // as many dots as the height holds
    const scale = Math.min(1, most / Math.max(1, count));
    const now = performance.now();
    drops = drops.filter((drop) => now - drop.from < FALL_MS);
    const inAir = new Uint16Array(BINS);
    if (scale === 1) for (const { bin } of drops) inAir[bin] += 1;
    context.fillStyle = colors.dot;
    context.beginPath();
    const put = (bin, y) => { const cx = x(-REACH + (bin + 0.5) * BIN); context.moveTo(cx + radius, y); context.arc(cx, y, radius, 0, 2 * Math.PI); };
    const heights = Array.from(bins, (inBin, bin) => Math.max(0, Math.round(inBin * scale) - inAir[bin]));
    heights.forEach((height, bin) => { for (let k = 0; k < height; k += 1) put(bin, floor - radius - k * pitch); });
    for (const { bin, from } of drops) {
      const fall = clamp((now - from) / FALL_MS) ** 2;
      const land = floor - radius - heights[bin] * pitch;
      put(bin, -radius + (land + radius) * fall);
    }
    context.fill();
    return 1 / scale;
  }

  function drawLens(x, floor, top, bottom, width) {
    const { context } = big;
    const left = 8;
    const right = width - 8;
    const zoom = (value) => width / 2 + (value / LENS) * ((right - left) / 2);
    const at = middle.value / FINE;
    const half = spread.value / FINE;
    // From the narrow piece of the scale above down to its magnified copy
    context.fillStyle = 'rgb(255 255 255 / 0.75)';
    context.beginPath();
    context.moveTo(x(-LENS), floor + 1);
    context.lineTo(x(LENS), floor + 1);
    context.lineTo(right, top);
    context.lineTo(right, bottom);
    context.lineTo(left, bottom);
    context.lineTo(left, top);
    context.fill();
    const row = (top + bottom) / 2;
    const upright = (value, color, dash) => {
      context.setLineDash(dash);
      context.strokeStyle = color;
      context.lineWidth = 1.5;
      context.beginPath();
      context.moveTo(zoom(value), top + 4);
      context.lineTo(zoom(value), bottom - 4);
      context.stroke();
      context.setLineDash([]);
    };
    upright(0, colors.ink, []);
    if (effect) upright(effect, colors.blue, [3, 4]);
    const from = clamp(zoom(at - half), left, right);
    const to = clamp(zoom(at + half), left, right);
    context.fillStyle = colors.blue;
    context.globalAlpha = 0.22;
    context.fillRect(from, row - 9, to - from, 18);
    context.globalAlpha = 1;
    if (Math.abs(at) <= LENS) {
      context.beginPath();
      context.arc(zoom(at), row, 6, 0, 2 * Math.PI);
      context.fill();
    }
    const label = bottom + 16;
    penBig(signed(-LENS, 0), left, label, { size: 12, color: colors.soft });
    const isNear = effect > 0 && zoom(effect) - zoom(0) < 70;
    if (right - zoom(effect) > (isNear ? 130 : 90)) penBig(signed(LENS, 0), right, label, { size: 12, color: colors.soft, align: 'right' });
    penBig('0', zoom(0) - (isNear ? 6 : 0), label, { size: 12, color: colors.ink, weight: 600, align: isNear ? 'right' : 'center' });
    if (effect) {
      const words = `true effect ${effect.toFixed(2)}%`;
      const room = TEXT_WIDTH / 2;
      if (isNear) penBig(words, Math.min(zoom(effect) - 8, right - TEXT_WIDTH), label, { size: 12, weight: 600, color: colors.blue });
      else penBig(words, clamp(zoom(effect), left + room, right - room), label, { size: 12, weight: 600, color: colors.blue, align: 'center' });
    }
    penBig('Band: the true average is probably in here', width / 2, top - 8, { size: 12, color: colors.soft, align: 'center' });
  }

  function paint() {
    const { context, width, height } = big;
    if (!width) return false;
    context.clearRect(0, 0, width, height);
    const x = (value) => ((value + REACH) / (2 * REACH)) * width;
    const isLow = height < 260;
    const lensHeight = isLow ? 34 : 46;
    const bottom = height - 24;
    const top = bottom - lensHeight;
    const floor = top - (isLow ? 40 : 58);
    const column = width / BINS;
    const radius = clamp(column * 0.4, 1.8, 4.2);
    const at = middle.value / FINE;
    const half = spread.value / FINE;
    context.fillStyle = colors.blue;
    context.globalAlpha = 0.14;
    context.fillRect(x(at - half), 0, x(at + half) - x(at - half), floor);
    context.globalAlpha = 1;
    const isNarrow = width < 560; // the label takes two lines there
    const unit = drawPile(x, isNarrow ? 48 : 36, floor, radius, radius * 2.05);
    context.fillStyle = colors.blue;
    context.fillRect(x(at) - 1, 0, 2, floor);
    context.fillStyle = colors.soft;
    context.fillRect(0, floor, width, 1);
    for (const value of [-10, 10]) penBig(signed(value, 0), x(value), floor + 17, { size: 12, color: colors.soft, align: 'center' });
    penBig(unit === 1 ? '1 dot = 1 headline' : `1 dot = about ${unit < 3 ? unit.toFixed(1) : Math.round(unit)}${isNarrow ? '' : ' headlines'}`, width, isNarrow ? 62 : 17, { size: 12, color: colors.soft, align: 'right', halo: colors.ground });
    drawLens(x, floor, top, bottom, width);
    const isMoving = middle.step();
    const isSpreading = spread.step();
    return isMoving || isSpreading || drops.length > 0;
  }

  function drawSide() {
    const { context, width, height } = small;
    if (!width || !results.length) return;
    const columns = width > height * 2.4 ? 40 : 20;
    const rows = REPEATS / columns;
    const gap = Math.min(width / columns, height / rows);
    const radius = gap * 0.36;
    context.clearRect(0, 0, width, height);
    results.forEach((isSeen, index) => {
      context.beginPath();
      context.arc((index % columns + 0.5) * gap, (Math.floor(index / columns) + 0.5) * gap, radius, 0, 2 * Math.PI);
      context.fillStyle = isSeen ? colors.blue : '#fff';
      context.fill();
      context.strokeStyle = isSeen ? colors.blue : '#8a92a0';
      context.lineWidth = 1;
      context.stroke();
    });
  }

  function createCaption(value, error, hits) {
    const isSeen = value / error >= BAR;
    const isBelow = value / error <= -BAR;
    if (count === 1) return `One made-up headline moved ${signed(value, 1)}. ${effect ? 'Nearly all' : 'All'} of it is noise.`;
    if (count < STEADY) return 'The average still jumps around.';
    const check = effect === EFFECT && CHECKS.find(([size]) => count === size);
    const first = check ? `${whole.format(count)} headlines, ${check[1]}. ` : '';
    if (isBelow) return `${first}In this made-up test the band is below zero. That is luck, and it points the wrong way.`;
    if (!effect) return `${first}${isSeen ? 'This is a false alarm, because there is no effect. At a fixed count, luck does it in about 1 of 160 tests.' : 'The band reaches zero, and there is no effect to see.'}`;
    if (!isSeen) return `${first}In this made-up test the band still reaches zero, so it could be noise.`;
    if (hits < POWER * REPEATS) return `${first}In this made-up test the band is clear of zero, but only ${hits} of ${REPEATS} such tests see it.`;
    return `${first}The band is clear of zero, so this made-up test sees the effect.`;
  }

  function write() {
    const value = outcomes.average(count, effect);
    const error = uncertainty(count);
    results = repeat(count, effect);
    const hits = results.filter(Boolean).length;
    middle.to(value * FINE);
    spread.to(BAR * error * FINE);
    const words = createCaption(value, error, hits);
    if (say.textContent !== words) say.textContent = words;
    headlines.textContent = whole.format(count);
    average.textContent = signed(value);
    seen.textContent = `${hits} of ${REPEATS}`;
    seenLabel.textContent = effect ? 'Tests that see it' : 'False alarms';
    const need = effect ? `An effect of ${effect.toFixed(2)}% needs ${whole.format(required(effect))} headlines.` : 'There is nothing to see, so more headlines do not help.';
    needs.textContent = `Each circle is one made-up test. A blue one ${effect ? 'sees the effect' : 'raises a false alarm'}. ${need}`;
    slider.setAttribute('aria-valuetext', `${whole.format(count)} ${count === 1 ? 'headline' : 'headlines'}, ${hits} of ${REPEATS} made-up tests ${effect ? 'see the effect' : 'raise a false alarm'}`);
    summary.textContent = `${whole.format(count)} made-up ${count === 1 ? 'outcome' : 'outcomes'} with ${effect ? `a true effect of ${effect.toFixed(2)}%` : 'no true effect'}. The average is ${signed(value)}, give or take ${(BAR * error).toFixed(2)}%. Of ${REPEATS} made-up tests, ${hits} ${effect ? 'see the effect' : 'raise a false alarm'}. ${need}`;
  }

  function setCount(next) {
    if (next === count) return;
    count = next;
    const isStill = prefersReducedMotion();
    sort(!isStill);
    write();
    if (isStill) { middle.jump(outcomes.average(count, effect) * FINE); spread.jump(BAR * uncertainty(count) * FINE); }
    drawSide();
    animate(paint);
  }

  const takeOver = () => { isByHand = true; heldShare = share; };

  followScroll(track, (next) => {
    share = next;
    if (isByHand && Math.abs(share - heldShare) < SCROLLED_ON) return;
    isByHand = false;
    if (effect !== EFFECT) setEffect(EFFECT);
    setCount(countAt(Math.max(0, share)));
    slider.value = sliderAt(count);
  });

  function setEffect(next) {
    effect = next;
    for (const option of sizes) option.checked = Number(option.value) === effect;
    recount();
    write();
    drawSide();
    animate(paint);
  }

  slider.addEventListener('input', () => {
    takeOver();
    const near = [...CHECKS.map(([size]) => size), ...sizes.map(({ value }) => (Number(value) ? required(Number(value)) : 0))].find((size) => sliderAt(size) === Number(slider.value));
    setCount(near || Math.max(1, Math.round(MAX_HEADLINES * (slider.value / FINE) ** 2)));
  });
  for (const option of sizes) {
    option.addEventListener('change', () => {
      takeOver();
      setEffect(Number(option.value));
      if (prefersReducedMotion()) { middle.jump(outcomes.average(count, effect) * FINE); }
      speak(summary.textContent);
    });
  }
  again.addEventListener('click', () => {
    takeOver();
    const [seed] = crypto.getRandomValues(new Uint32Array(1));
    outcomes = createOutcomes(seed);
    repeat = createRepeats(seed);
    setEffect(effect);
    if (prefersReducedMotion()) middle.jump(outcomes.average(count, effect) * FINE);
    speak(summary.textContent);
  });
  document.fonts?.ready.then(() => animate(paint));
}
