/* Evaluation simulator: the rules and the random trader. Pure functions, no DOM.
   All money is in whole dollars, measured from the starting balance (0 = start).
   Rules: config/firms/<firm>/<plan>.toml, [eval] block, prop-firm-backtester at 2ebcbe7. */

export const OUTCOME = Object.freeze({ PASSED: 'passed', FAILED: 'failed', OPEN: 'open' });

export const TRADER = Object.freeze({ tradesPerDay: 10, tradeSize: 200, maxDays: 60 });

const BPS = 10000;

const plan = (values) => Object.freeze({
  start: 50000,
  target: 3000,
  lock: null,            // the floor never rises above start + lock; null = it never stops trailing
  dailyLoss: null,       // soft: the day stops at exactly this loss, the account survives
  consistencyBps: null,  // best day as a share of total profit
  consistencyStrict: false,
  timeLimitDays: null,   // trading days (30 calendar days = 21 trading days, docs/PROP_MC.md)
  ...values,
});

export const PLANS = Object.freeze({
  topstep: plan({
    name: 'Topstep 50K Combine',
    file: 'config/firms/topstep/combine_xfa_standard_50k.toml',
    drawdown: 2000, trailing: 'eod', breachAtEqual: true, lock: 0,
    consistencyBps: 5500, consistencyStrict: true, minDays: 2,
  }),
  bulenox: plan({
    name: 'Bulenox 50K Qualification, Option 1',
    file: 'config/firms/bulenox/qualification_option1_50k.toml',
    drawdown: 2500, trailing: 'intraday', breachAtEqual: false,
    minDays: 1, timeLimitDays: 21,
  }),
  lucid: plan({
    name: 'LucidFlex 50K',
    file: 'config/firms/lucid/lucidflex_50k.toml',
    drawdown: 2000, trailing: 'eod', breachAtEqual: true, lock: 100,
    dailyLoss: 1200, consistencyBps: 4000, minDays: 1,
  }),
  mffu: plan({
    name: 'MyFundedFutures Builder 50K',
    file: 'config/firms/mffu/builder_50k.toml',
    drawdown: 2000, trailing: 'eod', breachAtEqual: false, lock: 100,
    dailyLoss: 1000, minDays: 1,
  }),
});

/* ---- random numbers ---- */

function splitmix32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x9e3779b9) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return (z ^ (z >>> 15)) >>> 0;
  };
}

/** One stream per account, so account 7 of seed 12 has the same luck under every plan. */
export function accountRandom(seed, account) {
  const byRun = splitmix32(seed);
  byRun();
  const mix = splitmix32((byRun() ^ Math.imul(account + 1, 0x85ebca6b)) >>> 0);
  let [a, b, c, d] = [mix(), mix(), mix(), 1];
  const next = () => {                       // sfc32
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = ((c << 21) | (c >>> 11)) + t | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i += 1) next();
  return next;
}

/* ---- rules ---- */

export function floorFor(rules, peak) {
  const trailed = peak - rules.drawdown;
  return rules.lock === null ? trailed : Math.min(trailed, rules.lock);
}

export function isBreach(rules, equity, floor) {
  return rules.breachAtEqual ? equity <= floor : equity < floor;
}

export function isConsistent(rules, bestDay, profit) {
  if (rules.consistencyBps === null) return true;
  const best = bestDay * BPS;
  const allowed = rules.consistencyBps * profit;
  return rules.consistencyStrict ? best < allowed : best <= allowed;
}

/** Profit the account needs at the close, given its best day (the consistency rule can raise it). */
export function profitNeeded(rules, bestDay) {
  if (rules.consistencyBps === null) return rules.target;
  return Math.max(rules.target, (bestDay * BPS) / rules.consistencyBps);
}

export function canPass(rules, { profit, bestDay, days }) {
  return profit >= rules.target && days >= rules.minDays && isConsistent(rules, bestDay, profit);
}

/** The most trading days an account gets: the plan's own limit, or the simulation's cap. */
export function dayLimit(rules, maxDays = TRADER.maxDays) {
  return rules.timeLimitDays === null ? maxDays : Math.min(maxDays, rules.timeLimitDays);
}

/**
 * Runs one account. `nextDay(k)` returns the results of day k's trades in dollars, in order.
 * Equity is looked at after each trade. Returns the outcome, the day it ended on, and the path:
 * equity[i] and floors[i] after trade i (equity[0] = 0), with a stopped day drawn flat to its close.
 */
export function runAccount(rules, nextDay, maxDays = TRADER.maxDays) {
  const equity = [0];
  const floors = [floorFor(rules, 0)];
  const limit = dayLimit(rules, maxDays);
  let peak = 0;
  let floor = floors[0];
  let balance = 0;
  let bestDay = 0;

  for (let day = 1; day <= limit; day += 1) {
    const trades = nextDay(day - 1);
    let net = 0;
    let stopped = false;
    for (const result of trades) {
      if (!stopped) {
        net += result;
        if (rules.trailing === 'intraday') {
          peak = Math.max(peak, balance + net);
          floor = floorFor(rules, peak);
        }
        if (isBreach(rules, balance + net, floor)) {
          equity.push(balance + net);
          floors.push(floor);
          return { outcome: OUTCOME.FAILED, days: day, profit: balance + net, bestDay, equity, floors };
        }
        if (rules.dailyLoss !== null && net <= -rules.dailyLoss) {
          net = -rules.dailyLoss;
          stopped = true;
        }
      }
      equity.push(balance + net);
      floors.push(floor);
    }
    balance += net;
    bestDay = Math.max(bestDay, net);
    if (rules.trailing === 'eod') {
      peak = Math.max(peak, balance);
      floor = floorFor(rules, peak);
      floors[floors.length - 1] = floor;
    }
    if (canPass(rules, { profit: balance, bestDay, days: day })) {
      return { outcome: OUTCOME.PASSED, days: day, profit: balance, bestDay, equity, floors };
    }
  }
  return { outcome: OUTCOME.OPEN, days: limit, profit: balance, bestDay, equity, floors };
}

/* ---- the trader and the run ---- */

export function randomDay(random, winChance, trader = TRADER) {
  return Array.from({ length: trader.tradesPerDay }, () => (
    random() < winChance ? trader.tradeSize : -trader.tradeSize
  ));
}

export function simulateAccount(rules, { seed, account, winChance }, trader = TRADER) {
  const random = accountRandom(seed, account);
  return runAccount(rules, () => randomDay(random, winChance, trader), trader.maxDays);
}

export function simulateRun(rules, { seed, accounts, winChance }, trader = TRADER) {
  return Array.from({ length: accounts }, (_, account) => (
    simulateAccount(rules, { seed, account, winChance }, trader)
  ));
}

export function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((x, y) => x - y);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Counts and median length per outcome, over the accounts that ended by `byDay`. */
export function summarize(results, byDay = Infinity) {
  const rows = Object.values(OUTCOME).map((outcome) => {
    const days = results.filter((r) => r.outcome === outcome && r.days <= byDay).map((r) => r.days);
    return [outcome, { count: days.length, share: days.length / results.length, medianDays: median(days) }];
  });
  return Object.fromEntries(rows);
}

/** A seed typed by a visitor: a whole number from 0 to 4294967295, or null. */
export function parseSeed(text) {
  const clean = String(text).trim();
  if (!/^\d{1,10}$/.test(clean)) return null;
  const value = Number(clean);
  return value <= 0xffffffff ? value : null;
}
