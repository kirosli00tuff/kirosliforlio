// simulator.js: page logic of the evaluation simulator. The rules and the random trader are in sim-engine.js.
import { animate, prefersReducedMotion } from './frame.js';
import { OUTCOME, PLANS, TRADER, dayLimit, parseSeed, simulateRun, summarize } from './sim-engine.js';

const NAME_ROW = 14; // px from the top of the chart: the name of a passed first account
const ACCOUNTS = 200;
const RUN_MS = 8000;
const PACE = 1.35;              // above 1: the busy first days pass more slowly than the late ones
const MAX_FRAME_MS = 100;       // a hidden tab or a stall does not skip ahead
const MAX_DPR = 2;
const MAX_SPREAD_DAYS = 0.35;   // marks that share a spot stay within their own day
const { PASSED, FAILED, OPEN } = OUTCOME;

const byId = (id) => document.getElementById(id);
const usd = (value) => `${value < 0 ? '−' : ''}$${Math.abs(value).toLocaleString('en-CA')}`;
const percent = (share) => `${(100 * share).toFixed(1)}%`;

/* ---- chart ---- */

function readPalette() {
  const style = getComputedStyle(document.documentElement);
  const token = (name) => style.getPropertyValue(name).trim();
  return { ink: token('--ink'), ink2: token('--ink-2'), ink3: token('--ink-3'), blue: token('--blue'), field: token('--field') };
}

/** One point per day plus the last trade: enough for a background line, and light to draw. */
function dailyPath({ equity, days }) {
  const perDay = TRADER.tradesPerDay;
  const last = equity.length - 1;
  const closes = Array.from({ length: Math.floor(last / perDay) + 1 }, (_, day) => [day, equity[day * perDay]]);
  return last % perDay === 0 ? closes : [...closes, [last / perDay, equity[last]]];
}

function valueAt(path, day) {
  const index = Math.min(Math.floor(day), path.length - 2);
  const [x0, y0] = path[index];
  const [x1, y1] = path[index + 1];
  return y0 + (y1 - y0) * Math.min(1, (day - x0) / (x1 - x0));
}

/** Accounts that end at the same place would hide each other, so their marks sit side by side. */
function spreadMarks(paths) {
  const seen = new Map();
  return paths.map((path) => {
    const key = path.at(-1).join();
    const nth = seen.get(key) ?? 0;
    seen.set(key, nth + 1);
    return nth;
  });
}

function drawMark(ctx, outcome, x, y, size) {
  ctx.beginPath();
  if (outcome === PASSED) {
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();
  } else if (outcome === FAILED) {
    ctx.moveTo(x - size, y - size);
    ctx.lineTo(x + size, y + size);
    ctx.moveTo(x + size, y - size);
    ctx.lineTo(x - size, y + size);
    ctx.stroke();
  } else {
    ctx.strokeRect(x - size, y - size, size * 2, size * 2);
  }
}

function createChart(canvas) {
  const ctx = canvas.getContext?.('2d');
  const layer = document.createElement('canvas');
  const back = layer.getContext?.('2d');
  if (!ctx || !back) return null;
  const color = readPalette();
  const font = getComputedStyle(document.body).fontFamily;
  let rules = null;
  let run = null;               // { results, paths, nth, lastDay, low, high }
  let drawnTo = 0;
  let box = { width: 0, height: 0, scale: 1 };

  const plot = () => {
    const small = box.width < 520;
    return { left: small ? 78 : 88, right: box.width - (small ? 10 : 18), top: 14, bottom: box.height - 40, small };
  };
  const range = () => ({
    days: run ? run.lastDay : 30,
    low: run ? run.low - 250 : -rules.drawdown - 500,
    high: run ? run.high + 250 : rules.target + 1000,
  });
  const scales = () => {
    const area = plot();
    const { days, low, high } = range();
    return {
      ...area,
      days,
      low,
      high,
      x: (day) => area.left + (day / days) * (area.right - area.left),
      y: (value) => area.bottom - ((value - low) / (high - low)) * (area.bottom - area.top),
    };
  };

  function strokePath(context, s, path) {
    context.beginPath();
    path.forEach(([day, value], i) => (i === 0 ? context.moveTo(s.x(day), s.y(value)) : context.lineTo(s.x(day), s.y(value))));
    context.stroke();
  }

  function drawSettled(s, index) {
    const { outcome } = run.results[index];
    const path = run.paths[index];
    back.strokeStyle = outcome === PASSED ? color.blue : color.ink;
    back.fillStyle = color.blue;
    back.globalAlpha = outcome === PASSED ? 0.32 : 0.1;
    back.lineWidth = 1.25;
    strokePath(back, s, path);
    const [day, value] = path.at(-1);
    const nth = run.nth[index];
    const spread = Math.min(Math.ceil(nth / 2) * (s.small ? 2 : 3.5), MAX_SPREAD_DAYS * (s.x(1) - s.x(0)));
    const shift = nth % 2 ? spread : -spread;
    back.globalAlpha = outcome === PASSED ? 0.9 : 0.62;
    back.lineWidth = 1.4;
    drawMark(back, outcome, Math.min(s.right, s.x(day) + shift), s.y(value), s.small ? 2.4 : 3);
    back.globalAlpha = 1;
  }

  /** Adds the days between drawnTo and `day` to the background layer. */
  function extend(s, day) {
    back.strokeStyle = color.ink3;
    back.globalAlpha = 0.3;
    back.lineWidth = 1;
    back.beginPath();
    for (const path of run.paths) {
      const end = Math.min(day, path.at(-1)[0]);
      if (end <= drawnTo) continue;
      back.moveTo(s.x(drawnTo), s.y(valueAt(path, drawnTo)));
      for (let k = Math.floor(drawnTo) + 1; k < end; k += 1) back.lineTo(s.x(k), s.y(valueAt(path, k)));
      back.lineTo(s.x(end), s.y(valueAt(path, end)));
    }
    back.stroke();
    back.globalAlpha = 1;
    run.paths.forEach((path, index) => {
      const end = path.at(-1)[0];
      if (end > drawnTo && end <= day) drawSettled(s, index);
    });
    drawnTo = day;
  }

  function label(text, x, y, options = {}) {
    ctx.textAlign = options.align ?? 'left';
    ctx.textBaseline = options.baseline ?? 'alphabetic';
    ctx.font = `${options.weight ?? 400} ${options.size ?? 13}px ${font}`;
    if (options.halo) {
      ctx.lineWidth = 5;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = color.field;
      ctx.strokeText(text, x, y);
    }
    ctx.fillStyle = options.color ?? color.ink2;
    ctx.fillText(text, x, y);
  }

  function drawAxes(s) {
    const size = s.small ? 12 : 13;
    ctx.lineWidth = 1;
    ctx.strokeStyle = color.ink;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.moveTo(s.left, s.y(0));
    ctx.lineTo(s.right, s.y(0));
    ctx.moveTo(s.left, s.y(-rules.drawdown));
    ctx.lineTo(s.right, s.y(-rules.drawdown));
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color.blue;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(s.left, s.y(rules.target));
    ctx.lineTo(s.right, s.y(rules.target));
    ctx.stroke();
    const levels = [
      ['Target', `+${usd(rules.target)}`, rules.target, { color: color.blue, weight: 600 }],
      ['Start', usd(0), 0, {}],
      ['Day 1 floor', usd(-rules.drawdown), -rules.drawdown, {}],
    ];
    for (const [name, amount, value, look] of levels) {
      label(name, s.left - 10, s.y(value) - 3, { align: 'right', size, ...look });
      label(amount, s.left - 10, s.y(value) + size, { align: 'right', size, ...look });
    }
    const step = s.days > 34 ? 10 : 5;
    for (let day = 0; day <= s.days - step * 0.2; day += step) {
      label(String(day), s.x(day), s.bottom + 16, { align: 'center', size });
    }
    label('Trading day', s.right, s.bottom + 34, { align: 'right', size });
  }

  /** Account 1 in full detail, trade by trade, with its own floor under it. */
  function drawFirst(s, day) {
    const { equity, floors, outcome } = run.results[0];
    const perDay = TRADER.tradesPerDay;
    const reach = Math.min(day * perDay, equity.length - 1);
    const whole = Math.floor(reach);
    const steps = Array.from({ length: whole + 1 }, (_, i) => i);
    const tip = whole < reach ? equity[whole] + (equity[whole + 1] - equity[whole]) * (reach - whole) : equity[whole];

    ctx.lineJoin = 'round';
    ctx.strokeStyle = color.ink;
    ctx.lineWidth = 1.75;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    steps.forEach((i) => {
      if (i === 0) ctx.moveTo(s.x(0), s.y(floors[0]));
      else {
        ctx.lineTo(s.x(i / perDay), s.y(floors[i - 1]));
        ctx.lineTo(s.x(i / perDay), s.y(floors[i]));
      }
    });
    ctx.lineTo(s.x(reach / perDay), s.y(floors[whole]));
    ctx.stroke();
    ctx.setLineDash([]);

    const line = () => {
      ctx.beginPath();
      steps.forEach((i) => ctx.lineTo(s.x(i / perDay), s.y(equity[i])));
      ctx.lineTo(s.x(reach / perDay), s.y(tip));
      ctx.stroke();
    };
    ctx.strokeStyle = color.field;
    ctx.lineWidth = 5;
    line();
    const done = reach >= equity.length - 1;
    ctx.strokeStyle = done && outcome === PASSED ? color.blue : color.ink;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 2.25;
    line();
    const [x, y] = [s.x(reach / perDay), s.y(tip)];
    if (done) drawMark(ctx, outcome, x, y, 5);
    else drawMark(ctx, PASSED, x, y, 3.5);
    const flip = x > s.right - 90;
    const lift = { [FAILED]: 22, [OPEN]: -14 };
    const look = { align: flip ? 'right' : 'left', weight: 600, color: ctx.fillStyle, halo: true, size: s.small ? 12 : 13 };
    if (done && outcome === PASSED) { // a passed account ends among many marks, so its name stands above them all
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y - 8);
      ctx.lineTo(x, NAME_ROW - 10);
      ctx.stroke();
      label('Account 1', x + (flip ? -6 : 6), NAME_ROW, look);
      return;
    }
    label('Account 1', x + (flip ? -10 : 10), y + (done ? lift[outcome] : 4), look);
  }

  function paint(day) {
    if (!rules || box.width === 0) return;
    const s = scales();
    if (run && day > drawnTo) extend(s, day);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (run) ctx.drawImage(layer, 0, 0);
    ctx.setTransform(box.scale, 0, 0, box.scale, 0, 0);
    drawAxes(s);
    if (run) drawFirst(s, day);
  }

  function repaint(day) {
    back.setTransform(1, 0, 0, 1, 0, 0);
    back.clearRect(0, 0, layer.width, layer.height);
    back.setTransform(box.scale, 0, 0, box.scale, 0, 0);
    drawnTo = 0;
    paint(day);
  }

  function measure() {
    const { width, height } = canvas.getBoundingClientRect();
    const scale = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const same = width === box.width && height === box.height && scale === box.scale;
    if (same || width === 0) return false;
    box = { width, height, scale };
    for (const surface of [canvas, layer]) {
      surface.width = Math.round(width * scale);
      surface.height = Math.round(height * scale);
    }
    return true;
  }

  return {
    paint,
    repaint,
    measure,
    show(nextRules, results) {
      rules = nextRules;
      if (!results) { run = null; return; }
      const paths = results.map(dailyPath);
      const values = paths.flatMap((path) => path.map(([, value]) => value)).concat(results[0].equity);
      run = {
        results,
        paths,
        nth: spreadMarks(paths),
        lastDay: Math.max(...results.map((r) => r.days)),
        low: Math.min(-rules.drawdown, ...values),
        high: Math.max(rules.target, ...values),
      };
    },
  };
}

/* ---- words ---- */

function rulesInWords(rules) {
  const above = rules.lock === 0 ? 'the starting balance' : `${usd(rules.lock ?? 0)} above the start`;
  return [
    `Reach a profit of ${usd(rules.target)}.`,
    `${rules.breachAtEqual ? 'Stay above' : 'Do not fall below'} a floor ${usd(rules.drawdown)} under the ${rules.trailing === 'eod' ? 'best closing balance' : 'highest balance, also during the day'}.`,
    rules.lock === null ? 'The floor never stops rising.' : `The floor stops rising at ${above}.`,
    rules.dailyLoss === null ? '' : `A loss of ${usd(rules.dailyLoss)} ends the day, not the account.`,
    rules.consistencyBps === null ? '' : `The best day must be ${rules.consistencyStrict ? 'under' : 'at most'} ${rules.consistencyBps / 100}% of the profit.`,
    rules.minDays > 1 ? `Trade on at least ${rules.minDays} days.` : '',
    rules.timeLimitDays === null ? '' : `Finish in 30 calendar days, counted here as ${rules.timeLimitDays} trading days.`,
  ].filter(Boolean).join(' ');
}

const chanceInWords = (value) => (value === 50 ? '50%, no edge' : `${value}%`);

function resultInWords({ rules, seed, winChance }, summary) {
  const { passed, failed, open } = summary;
  const late = `${open.count === 0 ? 'none' : open.count} ran out of time after ${dayLimit(rules)} trading days`;
  const middle = passed.medianDays === null ? '' : ` Half of the passes took ${Math.floor(passed.medianDays)} trading days or fewer.`;
  return `${passed.count} of ${ACCOUNTS} accounts passed the ${rules.name} rules, or ${percent(passed.share)}. `
    + `${failed.count} failed and ${late}.${middle} Each trade had a ${Math.round(winChance * 100)}% chance to win. The seed was ${seed}.`;
}

/* ---- page ---- */

function initSimulator() {
  const form = byId('sim-form');
  const planField = byId('sim-plan');
  const chanceField = byId('sim-chance');
  const seedField = byId('sim-seed');
  const playback = byId('sim-playback');
  const newSeedButton = byId('sim-new');
  const pauseButton = byId('sim-pause');
  const stage = byId('sim-stage');
  const canvas = byId('sim-canvas');
  const cells = Object.fromEntries([PASSED, FAILED, OPEN, 'running'].map((key) => [key, byId(`sim-${key}`)]));
  const chart = createChart(canvas);

  let run = null;               // { settings, results, lastDay }
  let elapsed = 0;
  let day = 0;
  let playing = false;
  let lastFrame = 0;

  const rules = () => PLANS[planField.value];

  function showCounts(upTo) {
    const summary = run ? summarize(run.results, upTo) : null;
    const counts = [PASSED, FAILED, OPEN].map((key) => summary?.[key].count ?? 0);
    const running = run ? ACCOUNTS - counts.reduce((a, b) => a + b, 0) : 0;
    [PASSED, FAILED, OPEN, 'running'].forEach((key, i) => {
      const text = String(i < 3 ? counts[i] : running);
      if (cells[key].textContent !== text) cells[key].textContent = text;
    });
  }

  /** The slot over the chart holds Pause and Skip during a run, and the new-seed button otherwise. */
  function showPlayback(isRunning) {
    playback.hidden = !isRunning;
    newSeedButton.hidden = isRunning;
  }

  function setPlaying(value) {
    playing = value;
    pauseButton.dataset.state = value ? 'playing' : 'paused';
    pauseButton.textContent = value ? 'Pause' : 'Resume';
    if (!value) return;
    lastFrame = performance.now();
    animate(frame);
  }

  function clearResult() {
    byId('sim-summary').textContent = 'The result appears here at the end of a run.';
    byId('sim-table').hidden = true;
  }

  function finish() {
    const hadFocus = playback.contains(document.activeElement);
    showPlayback(false);
    setPlaying(false);
    day = run.lastDay;
    showCounts(Infinity);
    chart?.repaint(day);
    if (hadFocus) newSeedButton.focus({ preventScroll: true });

    const summary = summarize(run.results);
    for (const key of [PASSED, FAILED, OPEN]) {
      const { count, share, medianDays } = summary[key];
      const values = [count, percent(share), medianDays ?? '–'];
      byId(`sim-row-${key}`).querySelectorAll('td').forEach((cell, i) => { cell.textContent = values[i]; });
    }
    byId('sim-table').hidden = false;
    byId('sim-summary').textContent = resultInWords(run.settings, summary);
  }

  function frame() {
    if (!playing) return false;
    const now = performance.now();
    elapsed += Math.min(now - lastFrame, MAX_FRAME_MS);
    lastFrame = now;
    if (elapsed >= RUN_MS) { finish(); return false; }
    day = run.lastDay * (elapsed / RUN_MS) ** PACE;
    chart?.paint(day);
    showCounts(day);
    return true;
  }

  function reset() {
    run = null;
    day = 0;
    setPlaying(false);
    showPlayback(false);
    byId('sim-rules').textContent = rulesInWords(rules());
    byId('sim-chance-out').textContent = chanceInWords(Number(chanceField.value));
    chanceField.setAttribute('aria-valuetext', chanceInWords(Number(chanceField.value)));
    showCounts(0);
    clearResult();
    chart?.show(rules(), null);
    chart?.repaint(0);
  }

  function readSeed() {
    const seed = parseSeed(seedField.value);
    const isValid = seed !== null;
    seedField.setAttribute('aria-invalid', String(!isValid));
    byId('sim-seed-error').textContent = isValid ? '' : 'Use a whole number from 0 to 4,294,967,295.';
    if (!isValid) seedField.focus();
    return seed;
  }

  function start() {
    const seed = readSeed();
    if (seed === null) return;
    reset();
    const settings = { rules: rules(), seed, winChance: Number(chanceField.value) / 100 };
    const results = simulateRun(settings.rules, { seed, accounts: ACCOUNTS, winChance: settings.winChance });
    run = { settings, results, lastDay: Math.max(...results.map((r) => r.days)) };
    elapsed = 0;
    chart?.show(settings.rules, results);
    chart?.repaint(0);
    const still = prefersReducedMotion();
    stage.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
    if (still || !chart) { finish(); return; }
    const hadFocus = document.activeElement === newSeedButton;
    showPlayback(true);
    if (hadFocus) pauseButton.focus({ preventScroll: true });
    setPlaying(true);
  }

  form.addEventListener('submit', (event) => { event.preventDefault(); start(); });
  newSeedButton.addEventListener('click', () => {
    seedField.value = String(1 + Math.floor(Math.random() * 999999));
    start();
  });
  planField.addEventListener('change', reset);
  chanceField.addEventListener('input', reset);
  seedField.addEventListener('input', () => { byId('sim-seed-error').textContent = ''; seedField.removeAttribute('aria-invalid'); reset(); });
  pauseButton.addEventListener('click', () => setPlaying(!playing));
  byId('sim-skip').addEventListener('click', finish);

  if (chart && 'ResizeObserver' in window) {
    new ResizeObserver(() => { if (chart.measure()) chart.repaint(day); }).observe(canvas);
  }
  chart?.measure();
  reset();
  document.fonts?.ready.then(() => { if (!playing) chart?.repaint(day); });
}

initSimulator();
