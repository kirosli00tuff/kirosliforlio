// luck-engine.js: made-up accounts with no edge. No page code in here, so the maths can be tested alone.
// A try is a random walk over 14 years. Every walk swings by the same amount, 1 unit a year, and has no drift.
// Its yearly Sharpe ratio is the average gain a year over the true swing a year (1): where it ends, divided by 14.

export const YEARS = 14;
export const STEPS_A_YEAR = 4;
export const STEPS = YEARS * STEPS_A_YEAR;
export const MAX_TRIES = 1076;

const STEP_SIZE = Math.sqrt(1 / STEPS_A_YEAR);
const NEW_DATA = 0x9e3779b9; // keeps the draws for the new years apart from the tries

/** A small seeded generator (mulberry32): the same seed gives the same numbers on every machine. */
export function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Normal numbers with mean 0 and spread 1 (Box and Muller). */
export function createNormal(random) {
  let spare = null;
  return () => {
    if (spare !== null) { const value = spare; spare = null; return value; }
    const radius = Math.sqrt(-2 * Math.log(1 - random()));
    const angle = 2 * Math.PI * random();
    spare = radius * Math.sin(angle);
    return radius * Math.cos(angle);
  };
}

function fillWalk(target, offset, normal) {
  let level = 0;
  target[offset] = 0;
  for (let step = 1; step <= STEPS; step += 1) {
    level += STEP_SIZE * normal();
    target[offset + step] = level;
  }
}

/** One full run: every curve, its Sharpe ratio, and which try is the best after each count. */
export function createRun(seed, tries = MAX_TRIES) {
  const width = STEPS + 1;
  const levels = new Float32Array(tries * width);
  const sharpes = new Float32Array(tries);
  const bestAt = new Uint16Array(tries);
  const normal = createNormal(createRandom(seed));
  for (let index = 0; index < tries; index += 1) {
    fillWalk(levels, index * width, normal);
    sharpes[index] = levels[index * width + STEPS] / YEARS;
    const before = index === 0 ? 0 : bestAt[index - 1];
    bestAt[index] = sharpes[index] > sharpes[before] ? index : before;
  }
  return {
    seed,
    tries,
    sharpes,
    curve: (index) => levels.subarray(index * width, (index + 1) * width),
    /** The best try among the first `count`. */
    best: (count) => bestAt[Math.min(tries, Math.max(1, count)) - 1],
  };
}

/** The same rule on 14 new years. It never had an edge, so this is a fresh draw that knows nothing of the first. */
export function drawNewYears(seed, index) {
  const walk = new Float32Array(STEPS + 1);
  fillWalk(walk, 0, createNormal(createRandom((seed ^ NEW_DATA) + Math.imul(index + 1, 0x85ebca6b))));
  return { walk, sharpe: walk[STEPS] / YEARS };
}

/** Chance that a normal number stays below x (Abramowitz and Stegun 7.1.26, error below 0.0000002). */
export function normalBelow(x) {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const tail = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? 1 - tail / 2 : tail / 2;
}

/** The best yearly Sharpe ratio to expect from luck alone after `count` tries. */
export function expectedBest(count) {
  if (count <= 1) return 0;
  const FROM = -8;
  const WIDTH = 0.02;
  const SLICES = 800;
  let sum = 0;
  for (let slice = 0; slice < SLICES; slice += 1) {
    const x = FROM + (slice + 0.5) * WIDTH;
    const density = Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI);
    sum += x * count * normalBelow(x) ** (count - 1) * density * WIDTH;
  }
  return sum / Math.sqrt(YEARS);
}
