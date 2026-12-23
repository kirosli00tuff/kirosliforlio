// rain-engine.js: made-up outcomes for the news test. No page code in here, so the maths can be tested alone.
// The noise, the clustering and the rule are the registered ones behind the 16,592 headlines, all public:
// AiTrader at commit daf5553, reports/c2/gate_log.jsonl (line 6, 16 December 2026) and EXPERIMENT.md.
import { createNormal, createRandom } from './luck-engine.js';

export const SPREAD = 4.927538859460068;        // %: how far one outcome swings around the average
export const SAME_DAY = 0.03374749132890706;    // how much two outcomes of one day move together
export const A_DAY = 134.72257250945776;        // headlines a day, weighted by how full the days are
export const BAR = 2.5;                         // the test sees an effect when average / uncertainty reaches this
export const FACTOR = 11.156;                   // (2.50 for the bar + 0.84 for 80 % power) squared, as registered
export const MAX_HEADLINES = 66368;
export const REPEATS = 200;

/** How many times more headlines the clustering costs. */
export const CROWDING = 1 + (A_DAY - 1) * SAME_DAY;

/** Headlines required to see an effect of this size (in %) in 80 of 100 tests, rounded up to a whole headline. */
export const required = (effect) => Math.ceil(FACTOR * (SPREAD / effect) ** 2 * CROWDING);

/** The uncertainty of the average after `count` headlines, one standard error. Fewer than a day's worth crowd less. */
export function uncertainty(count) {
  const crowding = 1 + (Math.min(count, A_DAY) - 1) * SAME_DAY;
  return SPREAD * Math.sqrt(crowding / count);
}

/** One made-up test: the outcome of every headline without any effect, and the running average.
    An effect only shifts all of them, so it is added when they are read. */
export function createOutcomes(seed, count = MAX_HEADLINES) {
  const normal = createNormal(createRandom(seed));
  const shared = Math.sqrt(SAME_DAY);
  const own = Math.sqrt(1 - SAME_DAY);
  const noise = new Float32Array(count);
  const averages = new Float32Array(count);
  let sum = 0;
  let day = -1;
  let dayShift = 0;
  for (let index = 0; index < count; index += 1) {
    const today = Math.floor(index / A_DAY);
    if (today !== day) { day = today; dayShift = shared * normal(); }
    noise[index] = SPREAD * (dayShift + own * normal());
    sum += noise[index];
    averages[index] = sum / (index + 1);
  }
  return { seed, count, noise, average: (headlines, effect) => averages[headlines - 1] + effect };
}

/** 200 made-up tests. Each keeps its luck, so moving a control changes only the size of the effect or the count. */
export function createRepeats(seed, repeats = REPEATS) {
  const normal = createNormal(createRandom(seed ^ 0x5bd1e995));
  const luck = Float32Array.from({ length: repeats }, normal);
  return (headlines, effect) => {
    const lift = effect / uncertainty(headlines);
    return Array.from(luck, (value) => lift + value >= BAR);
  };
}
