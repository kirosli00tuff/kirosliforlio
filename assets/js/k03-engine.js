/* The noise-band rule in its two versions, K03 and S1, on made-up prices. Pure functions, no DOM.
   Rules: backtester/strategies/k03_nq_noise.py and s1_nq_noise_vwap.py, PropExperiment.
   Minutes count from the 08:30 open, Chicago time. Bar i covers minute i to minute i + 1, so a check at minute m
   reads the close of bar m - 1, and its order fills at the open of bar m. */
import { accountRandom } from './sim-engine.js';

export const MINUTES = 390;      // 08:30 to 15:00
export const MARK_STEP = 30;
export const BAND_DAYS = 14;
export const VOL_DAYS = 20;
export const DEFAULT_SEED = 9646;

const OPEN_CLOCK = 8 * 60 + 30;
const TICK = 0.25;
const MIN_STOP_TICKS = 4;
const TINY = 1e-7;               // a price on a line is not beyond it, whatever the rounding of the line

export const RULES = Object.freeze({
  k03: Object.freeze({ name: 'K03', lastMark: 330, forceExit: 388, usesVwap: false, reentry: false, stopMultiple: 3 }),
  s1: Object.freeze({ name: 'S1', lastMark: 360, forceExit: 390, usesVwap: true, reentry: true, stopMultiple: null }),
});

export function clock(minute) {
  const total = OPEN_CLOCK + minute;
  return [Math.floor(total / 60), total % 60].map((part) => String(part).padStart(2, '0')).join(':');
}

/* ---- the rule ---- */

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Mean of |price at this minute / open - 1| over the last 14 days, or null with fewer days. */
export function averageMove(history, minute) {
  if (history.length < BAND_DAYS) return null;
  return mean(history.slice(-BAND_DAYS).map((day) => Math.abs(day.closeAt(minute) / day.open - 1)));
}

export function bandAt({ open, prevClose, move }) {
  return { upper: Math.max(open, prevClose) * (1 + move), lower: Math.min(open, prevClose) * (1 - move) };
}

/** Volume-weighted average of (high + low + close) / 3 from the open to `minute`. */
export function vwapAt(bars, minute) {
  const sums = bars.slice(0, minute).reduce(
    ({ money, volume }, bar) => ({ money: money + ((bar.high + bar.low + bar.close) / 3) * bar.volume, volume: volume + bar.volume }),
    { money: 0, volume: 0 },
  );
  return sums.money / sums.volume;
}

/** Points between the entry and the fixed stop: a multiple of the mean open-to-exit move of the last 20 days. */
export function stopDistance(history, rule) {
  if (rule.stopMultiple === null) return null;
  const move = mean(history.slice(-VOL_DAYS).map((day) => Math.abs(day.closeAt(rule.forceExit) - day.open)));
  return Math.max(MIN_STOP_TICKS, Math.ceil((rule.stopMultiple * move) / TICK - TINY)) * TICK;
}

const isAbove = (a, b) => a - b > TINY;
const sideOf = ({ price, upper, lower }) => (isAbove(price, upper) ? 1 : isAbove(lower, price) ? -1 : 0);
const isBeyondVwap = (side, { price, vwap }) => isAbove(side * price, side * vwap);

function checksOf(day, rule) {
  const { bars, history, prevClose } = day;
  return Array.from({ length: rule.lastMark / MARK_STEP }, (_, i) => {
    const minute = MARK_STEP * (i + 1);
    const check = {
      minute,
      price: bars[minute - 1].close,
      vwap: vwapAt(bars, minute),
      ...bandAt({ open: bars[0].open, prevClose, move: averageMove(history, minute) }),
    };
    return { ...check, side: sideOf(check) };
  });
}

const priceAt = (bars, minute) => (minute < bars.length ? bars[minute].open : bars.at(-1).close);

/** The first bar that touches the stop between two minutes, as an exit, or null. */
function stopHit(bars, { side, stop, entry }, until) {
  if (stop === null) return null;
  for (let i = entry.minute; i < until; i += 1) {
    const worst = side > 0 ? bars[i].low : bars[i].high;
    if (side * (worst - stop) <= 0) {
      const price = side * (bars[i].open - stop) < 0 ? bars[i].open : stop; // a gap through the stop fills at the open
      return { exit: { minute: i + 1, price }, reason: 'stop' };
    }
  }
  return null;
}

/** Why a check closes the position, or null when it stays open. */
function exitReason(rule, side, check) {
  if (check.side !== side) return 'band';
  return rule.usesVwap && !isBeyondVwap(side, check) ? 'vwap' : null;
}

function exitOf(bars, rule, checks, position) {
  const later = checks.find((check) => check.minute > position.entry.minute && exitReason(rule, position.side, check));
  const planned = later
    ? { exit: { minute: later.minute, price: priceAt(bars, later.minute) }, reason: exitReason(rule, position.side, later) }
    : { exit: { minute: rule.forceExit, price: priceAt(bars, rule.forceExit) }, reason: 'end' };
  return stopHit(bars, position, planned.exit.minute) ?? planned;
}

/** One day under one rule: what each check saw, and the trades that followed. */
export function runRule(day, ruleId) {
  const rule = RULES[ruleId];
  const { bars } = day;
  const distance = stopDistance(day.history, rule);
  const checks = checksOf(day, rule);
  const enter = (side, minute) => {
    const price = priceAt(bars, minute);
    const position = { side, entry: { minute, price }, stop: distance === null ? null : price - side * distance };
    const { exit, reason } = exitOf(bars, rule, checks, position);
    return { ...position, exit, reason, points: side * (exit.price - price) };
  };
  const trades = checks.reduce((done, check) => {
    const last = done.at(-1);
    if (check.side === 0 || (last && (!rule.reentry || last.exit.minute > check.minute))) return done;
    if (last && !isBeyondVwap(check.side, check)) return done;
    const isTurn = last?.exit.minute === check.minute;
    if (isTurn && check.side === last.side) return done;  // a check that closes a trade cannot reopen the same side
    return [...done, enter(check.side, check.minute + (isTurn ? 1 : 0))]; // turning round takes one more minute
  }, []);
  return { rule: ruleId, checks, trades };
}

/* ---- made-up prices ---- */

const START = 10000;
const PARTS = 4;                 // steps inside one minute, for its high and low
const MINUTE_MOVE = 0.00042;     // typical size of one minute's change, as a share of the price
const DAY_DRIFT = 0.0045;        // typical one-way pull over a day, so that some days trend
const GAP = 0.0025;              // typical change overnight

const toTick = (price) => Math.round(price / TICK) * TICK;
const normal = (random) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
/** Busy at the open and the close, quiet at midday: 0.7 to 1.6. */
const busyness = (minute) => 0.7 + 0.9 * Math.abs((2 * minute) / MINUTES - 1) ** 1.5;

function makeBars(random, start) {
  const pulls = [0, 1, 2].map(() => (DAY_DRIFT * normal(random)) / MINUTES);
  const turns = [90 + 90 * random(), 220 + 90 * random()];
  let price = start;
  let open = toTick(start);
  return Array.from({ length: MINUTES }, (_, minute) => {
    const busy = busyness(minute);
    const pull = pulls[0] + pulls[turns.filter((turn) => minute > turn).length];
    const path = Array.from({ length: PARTS }, () => {
      price *= 1 + pull / PARTS + (MINUTE_MOVE * busy * normal(random)) / Math.sqrt(PARTS);
      return toTick(price);
    });
    const bar = { open, high: Math.max(open, ...path), low: Math.min(open, ...path), close: path.at(-1), volume: Math.ceil(400 * busy ** 2 * (0.5 + random())) };
    open = bar.close;
    return bar;
  });
}

/** Twenty earlier days, which set the band and the stop, and then the day itself. The same seed gives the same day. */
export function makeDay(seed) {
  const random = accountRandom(seed, 0);
  const all = Array.from({ length: VOL_DAYS + 1 }).reduce((past) => {
    const start = past.length ? past.at(-1).at(-1).close * (1 + GAP * normal(random)) : START;
    return [...past, makeBars(random, start)];
  }, []);
  const history = all.slice(0, -1).map((bars) => ({ open: bars[0].open, closeAt: (minute) => bars[minute - 1].close }));
  return { seed, history, prevClose: all.at(-2).at(-1).close, bars: all.at(-1) };
}
