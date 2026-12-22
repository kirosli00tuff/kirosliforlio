// k03.js: draws the made-up day on the K03 page and runs its controls. The rule and the prices are in k03-engine.js.
// drawDay() and the wording functions are pure: the static example in the page comes from the same code.
import { animate, prefersReducedMotion } from './frame.js';
import { DEFAULT_SEED, MARK_STEP, MINUTES, RULES, clock, makeDay, runRule } from './k03-engine.js';

const PLAY_MS = 8000;
const MAX_FRAME_MS = 100;       // a hidden tab or a stall does not skip ahead
const SMALL = 560;              // px: below this the drawing has fewer labels
const MARKER = 9;               // radius of a numbered marker
const RUNS = Object.keys(RULES);

const points = (value) => value.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (value) => `${value < 0 ? '−' : '+'}${points(Math.abs(value))}`;
const count = (n) => ['no', 'one', 'two', 'three', 'four', 'five', 'six'][n] ?? String(n);

/* ---- drawing ---- */

const px = (value) => String(Math.round(value * 10) / 10);
const line = (kind, spots) => `<path class="${kind}" d="M${spots.map(([x, y]) => `${px(x)} ${px(y)}`).join('L')}"/>`;

function vwapLine(bars) {
  let [money, volume] = [0, 0];
  return bars.map((bar) => {
    money += ((bar.high + bar.low + bar.close) / 3) * bar.volume;
    volume += bar.volume;
    return money / volume;
  });
}

function areaOf({ width, height }) {
  const small = width < SMALL;
  return { small, left: small ? 54 : 62, right: width - (small ? 8 : 14), top: 14, bottom: height - 30 };
}

/** Both versions share one scale, so the picture stays still when the version changes. */
function scaleOf(day, runs, vwap, size) {
  const area = areaOf(size);
  const values = [
    ...day.bars.flatMap((bar) => [bar.high, bar.low]), ...vwap,
    ...runs.flatMap((run) => run.checks.flatMap((check) => [check.upper, check.lower])),
  ];
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const pad = (high - low) * 0.06;
  return {
    ...area,
    low: low - pad,
    high: high + pad,
    x: (minute) => area.left + (minute / MINUTES) * (area.right - area.left),
    y: (price) => area.bottom - ((price - low + pad) / (high - low + 2 * pad)) * (area.bottom - area.top),
  };
}

function drawAxes(s) {
  const step = [10, 20, 25, 50, 100, 200, 250, 500, 1000].find((size) => (s.high - s.low) / size <= 5) ?? 2000;
  const first = Math.ceil(s.low / step) * step;
  const levels = Array.from({ length: Math.floor((s.high - first) / step) + 1 }, (_, i) => first + i * step);
  const hours = [30, 90, 150, 210, 270, 330, 390].filter((_, i) => !s.small || i % 3 === 0);
  return [
    ...levels.map((level) => `<path class="c-grid" d="M${px(s.left)} ${px(s.y(level))}H${px(s.right)}"/><text class="c-m c-num" x="${px(s.left - 8)}" y="${px(s.y(level) + 4.5)}" text-anchor="end">${level.toLocaleString('en-CA')}</text>`),
    ...hours.map((minute) => `<text class="c-m c-num" x="${px(s.x(minute))}" y="${px(s.bottom + 22)}" text-anchor="${minute === MINUTES ? 'end' : 'middle'}">${clock(minute)}</text>`),
  ].join('');
}

function drawBand(s, day, run) {
  const open = day.bars[0].open;
  const edges = [{ minute: 0, upper: Math.max(open, day.prevClose), lower: Math.min(open, day.prevClose) }, ...run.checks];
  const upper = edges.map((e) => [s.x(e.minute), s.y(e.upper)]);
  const lower = edges.map((e) => [s.x(e.minute), s.y(e.lower)]);
  const ground = [...upper, ...[...lower].reverse()].map(([x, y]) => `${px(x)} ${px(y)}`).join('L');
  return `<path class="k03-band" d="M${ground}Z"/>${line('k03-edge', upper)}${line('k03-edge', lower)}`;
}

function drawMarkers(s, run) {
  const checks = run.checks.map((check) => `<circle class="k03-check" data-at="${check.minute}" cx="${px(s.x(check.minute))}" cy="${px(s.y(check.price))}" r="3.5"/>`);
  const marker = (kind, { minute, price }, number, shift = 0) => {
    const [x, y] = [Math.min(s.x(minute) + shift, s.right - MARKER), s.y(price)];
    return `<g class="${kind}" data-at="${minute}"><circle cx="${px(x)}" cy="${px(y)}" r="${MARKER}"/><text x="${px(x)}" y="${px(y + 4.5)}" text-anchor="middle">${number}</text></g>`;
  };
  const trades = run.trades.flatMap((trade, i) => {
    const isTurn = run.trades[i - 1]?.exit.minute === trade.entry.minute - 1;
    return [marker('k03-in', trade.entry, i + 1, isTurn ? 2 * MARKER + 2 : 0), marker('k03-out', trade.exit, i + 1)];
  });
  return [...checks, ...trades].join('');
}

/** The inside of the <svg>. `id` keeps the clip of each drawing its own. */
export function drawDay(day, ruleId, size, id) {
  const runs = RUNS.map((name) => runRule(day, name));
  const run = runs[RUNS.indexOf(ruleId)];
  const vwap = vwapLine(day.bars);
  const s = scaleOf(day, runs, vwap, size);
  const spots = [[0, day.bars[0].open], ...day.bars.map((bar, i) => [i + 1, bar.close])];
  const place = ([minute, price]) => [s.x(minute), s.y(price)];
  const held = run.trades.map(({ entry, exit }) => line('k03-held', [
    [entry.minute, entry.price], ...spots.filter(([m]) => m > entry.minute && m < exit.minute), [exit.minute, exit.price]].map(place)));
  const inRange = run.trades.filter((trade) => trade.stop !== null && trade.stop > s.low && trade.stop < s.high);
  const stops = inRange.map((t) => line('k03-stop', [[t.entry.minute, t.stop], [t.exit.minute, t.stop]].map(place)));
  const average = RULES[ruleId].usesVwap ? line('k03-vwap', vwap.map((price, i) => place([i + 1, price]))) : '';
  return `<defs><clipPath id="${id}"><rect data-clip x="0" y="0" width="${px(size.width)}" height="${px(size.height)}"/></clipPath></defs>`
    + drawAxes(s) + drawBand(s, day, run)
    + `<g clip-path="url(#${id})">${average}${line('k03-price', spots.map(place))}${stops.join('')}${held.join('')}</g>`
    + drawMarkers(s, run);
}

/* ---- words ---- */

export const RULE_TEXT = Object.freeze({
  k03: 'At most one trade a day. It leaves when a check finds the price back inside the band, and it has a fixed stop.',
  s1: 'It also leaves when a check finds the price back at the VWAP, its average price since the open. It may enter again, and it has no fixed stop.',
});

const REASONS = Object.freeze({
  band: 'Back inside the band', vwap: 'Back at the VWAP', stop: 'Hit the fixed stop', end: 'End of the day',
});

export function rowsHtml({ trades }) {
  return trades.map((trade, i) => `<tr><th scope="row">${i + 1}, ${trade.side > 0 ? 'long' : 'short'}</th>`
    + `<td>${clock(trade.entry.minute)}</td><td>${clock(trade.exit.minute)}</td><td>${REASONS[trade.reason]}</td><td class="num">${signed(trade.points)}</td></tr>`).join('');
}

export function summaryText({ rule, trades }) {
  const { name } = RULES[rule];
  if (trades.length === 0) return `${name} made no trade on this made-up day. No check found the price outside the band.`;
  const total = trades.reduce((sum, trade) => sum + trade.points, 0);
  const result = total === 0 ? 'came out even' : `${total > 0 ? 'gained' : 'lost'} ${points(Math.abs(total))} points`;
  const [{ stop, entry, side, reason }] = trades;
  const guard = stop === null || reason === 'stop' ? ''
    : ` Its fixed stop, ${points(Math.abs(entry.price - stop))} points ${side > 0 ? 'below' : 'above'} the entry, was not reached.`;
  return `Over this whole made-up day, ${name} made ${count(trades.length)} trade${trades.length > 1 ? 's' : ''} and ${result} before costs.${guard}`;
}

/** What the check at this minute saw and did, for the line under the slider. */
export function checkText({ rule, checks, trades }, minute) {
  const { name, reentry, lastMark } = RULES[rule];
  if (minute === 0) return 'The day opens. The first check is at 09:00.';
  if (minute >= MINUTES) return `The day is over, and ${name} is out.`;
  const check = checks.find((c) => c.minute === minute);
  if (!check) return `${name} made its last check at ${clock(lastMark)}.`;
  const where = { 1: 'above the band', 0: 'inside the band', [-1]: 'below the band' }[check.side];
  const left = trades.find((t) => t.exit.minute === minute && (t.reason === 'band' || t.reason === 'vwap'));
  const entered = trades.find((t) => t.entry.minute === minute || (left && t.entry.minute === minute + 1));
  const isIn = trades.some((t) => t.entry.minute < minute && t.exit.minute > minute);
  const isDone = !reentry && trades.some((t) => t.entry.minute < minute);
  const enters = entered && (entered.side > 0 ? 'buys' : 'sells short');
  const leaves = left && (left.reason === 'vwap' ? 'leaves at the VWAP' : 'leaves');
  const waits = isDone ? 'has had its one trade' : check.side === 0 ? 'waits' : 'waits for the price to pass the VWAP';
  const does = [leaves, enters].filter(Boolean).join(' and ') || (isIn ? 'stays in' : waits);
  return `The price is ${where}. ${name} ${does}.`;
}

/* ---- page ---- */

function initExplainer(tool) {
  const byId = (id) => document.getElementById(id);
  const plot = byId('k03-plot');
  const slider = byId('k03-time');
  const playButton = byId('k03-play');
  const lastStep = Number(slider.max);
  const minuteOf = (step) => (step >= lastStep ? MINUTES : step * MARK_STEP);

  let state = { rule: 'k03', day: makeDay(DEFAULT_SEED), minute: MINUTES };
  let run = runRule(state.day, state.rule);
  let shown = { width: 0, height: 0 };  // size of the drawing now in the page
  let playing = false;
  const timeOut = byId('k03-time-out');
  let lastFrame = 0;
  let elapsed = 0;

  function showTime() {
    const { minute } = state;
    const svg = plot.querySelector('svg');
    const { left, right } = areaOf(shown);
    const reach = minute >= MINUTES ? shown.width : left + (minute / MINUTES) * (right - left);
    svg.querySelector('[data-clip]').setAttribute('width', px(reach));
    for (const mark of svg.querySelectorAll('[data-at]')) mark.toggleAttribute('hidden', Number(mark.dataset.at) > minute);
    const step = minute >= MINUTES ? lastStep : Math.floor(minute / MARK_STEP);
    const seen = checkText(run, minuteOf(step));
    slider.value = String(step);
    slider.setAttribute('aria-valuetext', `${clock(minuteOf(step))}. ${seen}`);
    if (timeOut.textContent !== clock(minuteOf(step))) timeOut.textContent = clock(minuteOf(step));
    if (byId('k03-check').textContent !== seen) byId('k03-check').textContent = seen;
  }

  function draw() {
    const { clientWidth: width, clientHeight: height } = plot;
    if (width === 0) return;
    shown = { width, height };
    plot.innerHTML = `<svg class="k03-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-size="${width < SMALL ? 12.5 : 13.5}" `
      + `aria-hidden="true" focusable="false">${drawDay(state.day, state.rule, shown, 'k03-clip')}</svg>`;
    showTime();
  }

  function setPlaying(value) {
    playing = value;
    playButton.dataset.state = value ? 'playing' : 'paused';
    playButton.textContent = value ? 'Pause' : 'Play the day';
  }

  function update(change) {
    state = { ...state, ...change };
    run = runRule(state.day, state.rule);
    byId('k03-rule-text').textContent = RULE_TEXT[state.rule];
    byId('k03-summary').textContent = summaryText(run);
    byId('k03-rows').innerHTML = rowsHtml(run);  // numbers and fixed words only
    byId('k03-table').hidden = run.trades.length === 0;
    byId('k03-key-vwap').hidden = !RULES[state.rule].usesVwap;
    draw();
  }

  function frame() {
    if (!playing) return false;
    const now = performance.now();
    elapsed += Math.min(now - lastFrame, MAX_FRAME_MS);
    lastFrame = now;
    const minute = Math.min(MINUTES, (elapsed / PLAY_MS) * MINUTES);
    // With reduced motion the day moves on one check at a time.
    state = { ...state, minute: prefersReducedMotion() && minute < MINUTES ? Math.floor(minute / MARK_STEP) * MARK_STEP : minute };
    showTime();
    if (minute < MINUTES) return true;
    setPlaying(false);
    return false;
  }

  playButton.addEventListener('click', () => {
    if (playing) { setPlaying(false); return; }
    if (state.minute >= MINUTES) state = { ...state, minute: 0 };
    elapsed = (state.minute / MINUTES) * PLAY_MS;
    lastFrame = performance.now();
    setPlaying(true);
    animate(frame);
  });
  slider.addEventListener('input', () => {
    setPlaying(false);
    state = { ...state, minute: minuteOf(Number(slider.value)) };
    showTime();
  });
  byId('k03-new').addEventListener('click', () => {
    setPlaying(false);
    byId('k03-example').hidden = true;
    update({ day: makeDay(1 + Math.floor(Math.random() * 999999)), minute: MINUTES });
  });
  tool.addEventListener('change', ({ target }) => { if (target.name === 'k03-rule') update({ rule: target.value }); });

  new ResizeObserver(() => {
    if (shown.width !== plot.clientWidth || shown.height !== plot.clientHeight) draw();
  }).observe(plot);
  // After Back, a browser may restore the last choice: some before this module runs, Chromium after it.
  const chosenRule = () => {
    const chosen = tool.querySelector('input[name="k03-rule"]:checked')?.value;
    return chosen in RULES ? chosen : 'k03';
  };
  update({ rule: chosenRule() });
  window.addEventListener('pageshow', () => { if (chosenRule() !== state.rule) update({ rule: chosenRule() }); });
}

const tool = globalThis.document?.getElementById('k03-tool');
if (tool) initExplainer(tool);
