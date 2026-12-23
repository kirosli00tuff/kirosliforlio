// robot-blocks.js: where each of the 61 blocks is during a run. One that the robot touches is a `ball` (see ballAt in robot-motion.js).
// With a `pose` it lies where the robot stood or will stand; without one it is in the robot now.
import { BALL, CHANNEL, QUEUE, ROLL, ballAt, nextTo, onPlate, plateEdges } from './robot-motion.js';
import { DROP, FOLLOWED, LOADED, SPEED, chain, ease, plateNear, ran, sendOut } from './robot-scenes.js';
import { AT_LOADER, LOADERS, TIP, ahead, clamp, toField, toRobot } from './robot-place.js';

const FLOOR = -1.01;
const PICK = 5.2, GRIP = 0.12, STEP = 1 / 240; // where the front rollers meet a block; seconds until it has their speed
const TOUCH = 2 * BALL;

/** Before the start. `up` counts in a loader. */
function startPlaces(loaded) {
  const quarters = [[1, 1], [1, -1], [-1, 1], [-1, -1]], sides = [1, -1];
  return [
    ...quarters.flatMap(([sx, sy]) => [[23.7, 23.6], [20.5, 23.6], [23.7, 20.4]].map(([x, y]) => ({ x: sx * x, y: sy * y, blue: sx > 0, from: 'stack' }))),
    ...sides.flatMap((sy) => [-4.8, -1.6, 1.6, 4.8].map((x) => ({ x, y: sy * 47.1, blue: x > 0 }))),
    ...sides.flatMap((sx) => [-4.7, -1.55, 1.6, 4.75].map((y) => ({ x: sx * 56.1, y, blue: sx < 0 }))),
    ...quarters.flatMap(([sx, sy]) => [45.6, 48.8].map((x) => ({ x: sx * x, y: sy * 68.4, blue: sx < 0 }))),
    ...LOADERS.flatMap(([x, y]) => Array.from({ length: 6 }, (_, up) => ({ x, y, up, blue: (x > 0) === (up < 3), from: 'loader' }))),
    ...Array.from({ length: loaded }, () => ({ x: 0, y: 0, blue: true })), // in the robot
  ].map(({ x, y, up = 0, ...rest }) => ({ ...rest, up, at: [x, y, BALL * (1 + 2 * up)] }));
}

/** Keeps the last answers: one picture asks for the same row again and again. */
function recent(work) {
  let known = [];
  return (t) => {
    const found = known.find((one) => one.t === t) ?? { t, value: work(t) };
    known = [found, ...known.filter((one) => one !== found).slice(0, 3)];
    return found.value;
  };
}

/** The robot drives into the stack, and the front rollers take one block after another to the middle. */
function fromStack({ blocks, at }, all, slot, driven) {
  const start = at - 0.6, reach = ballAt({ along: PICK }).place[1];
  const asideAt = ({ aside }, along) => aside * (1 - ease((along - PICK) / 5));
  const placeOf = (ball, along = ball.along) => ballAt({ along, aside: asideAt(ball, along) }).place;
  const met = blocks.map((i) => ({ i, lies: all[i].at, moved: [], track: [] })), row = [];
  let last = driven(start).way;
  for (let t = start; t < at + 2; t += STEP) {
    const pose = driven(t), speed = Math.max(0, pose.way - last) / STEP;
    last = pose.way;
    for (const ball of met.filter((one) => !row.includes(one))) {
      for (const other of row) { // one that waits pushes it along
        const [x, y] = toField(pose, placeOf(other)), dx = ball.lies[0] - x, dy = ball.lies[1] - y, size = Math.hypot(dx, dy);
        if (size < TOUCH) ball.lies = [x + (dx / size) * TOUCH, y + (dy / size) * TOUCH, BALL];
      }
      ball.moved.push(ball.lies);
      const [x, y] = toRobot(pose, ball.lies);
      if (y <= reach && Math.abs(x - CHANNEL) < 5) row.push(Object.assign(ball, { along: PICK, aside: x - CHANNEL, since: t, pose, grip: t }));
    }
    row.forEach((ball, k) => {
      const rate = speed + (SPEED - speed) * clamp((t - ball.grip) / GRIP, 0, 1), next = Math.min(QUEUE[slot + k], ball.along + rate * STEP);
      const place = placeOf(ball, next);
      if (row.slice(0, k).every((other) => Math.hypot(...placeOf(other).map((value, axis) => value - place[axis])) >= TOUCH)) ball.along = next;
      else ball.grip = t;
      ball.track.push(ball.along);
    });
  }
  return row.map((ball) => {
    const ride = (t) => {
      const at = clamp((t - ball.since) / STEP, 0, ball.track.length - 1), low = ball.track[Math.floor(at)], along = low + (ball.track[Math.ceil(at)] - low) * (at % 1);
      return { along, aside: asideAt(ball, along) };
    };
    return { i: ball.i, since: ball.since, where(t) {
      if (t >= ball.since) return { ball: ride(t) };
      const [x, y] = ball.moved[clamp(Math.floor((t - start) / STEP), 0, ball.moved.length - 1)];
      return { ball: ride(0), pose: { ...ball.pose, x: ball.pose.x + x - ball.lies[0], y: ball.pose.y + y - ball.lies[1] } };
    } };
  });
}

/** The robot takes some of six. When it leaves, two of the rest roll out and the last one stays in the opening. */
function fromLoader({ blocks, at, every, count, left }, all, slot, driven) {
  const [x, y] = all[blocks[0]].at, rest = ballAt({ along: LOADED, from: 'load' }).place;
  const dock = { x: x - AT_LOADER * Math.sign(x), y, heading: 90 * Math.sign(x) };
  const away = (t) => { const now = driven(t); return Math.max(0, Math.hypot(x - now.x, y - now.y) - AT_LOADER); };
  const down = (t) => { const gap = away(t), { scraper, give } = plateNear(gap); return rest[2] - Math.max(BALL + FLOOR, onPlate(plateEdges(scraper, give), rest[1] + gap)); };
  const row = recent((t) => blocks.reduce((before, _, k) => {
    const own = k < count && t > at + k * every ? Math.min(QUEUE[slot + k], LOADED + SPEED * ran(t, at + k * every, Infinity, GRIP)) : LOADED;
    return [...before, k ? Math.min(own, nextTo({ along: before[k - 1], from: 'load' }, -1)) : own];
  }, []));
  /** Number `n` of the rest: each lies `up` on the one before while that is still below. */
  const rolled = (t, n) => {
    const first = 6.5 * (1 - (1 - clamp((t - left - 0.24) / 1.2, 0, 1)) ** 2);
    const out = Array.from({ length: blocks.length - count }, (_, m) => (m === blocks.length - count - 1 ? 0 : Math.max(0, first - m * (TOUCH + 0.01))));
    const up = out.slice(1, n + 1).reduce((sum, own, m) => sum + Math.sqrt(Math.max(0, TOUCH ** 2 - (out[m] - own) ** 2)), 0);
    return { ball: { along: LOADED, from: 'load', away: -out[n], down: down(t) - up, aside: -0.1 * out[n] }, pose: dock, spin: ROLL * out[n] };
  };
  return blocks.map((i, k) => ({ i, isLeft: k >= count, since: at + k * every, where(t) {
    if (t > left) return k < count ? { ball: { along: row(t)[k], from: 'load' } } : rolled(t, k - count);
    const ball = { along: row(t)[k], from: 'load', down: down(t) };
    return away(t) > 9 ? { ball, pose: dock } : { ball: { ...ball, away: away(t) } };
  } }));
}

function rowOut({ at, to, count, speed }, t) {
  if (to === 'long') return chain({ along: sendOut(t - at, count, speed).along }, count);
  const s = t - at + DROP.start;
  const along = QUEUE[1] - DROP.room * ease((s - 0.7) / 0.2) + speed * ran(s, DROP.next, DROP.next + FOLLOWED / speed);
  return [{ along: QUEUE[0] + speed * ran(s, DROP.start, DROP.start + DROP.inches / speed), to: 'drop' }, ...chain({ along, to: 'upper' }, count - 1)];
}

/** `driven(t)`: the robot's middle. `leaves(t)`: when it next moves. */
export function createBlocks(route, driven, leaves) {
  const all = startPlaces(route.loaded), order = all.map((_, i) => i).slice(all.length - route.loaded); // in which they come and go
  const stories = new Map(order.map((i, k) => [i, { since: -1, where: () => ({ ball: { along: QUEUE[k] } }) }]));
  const gives = route.give.map((give) => {
    const whole = { ...give, pose: driven(give.at), left: leaves(give.at), speed: (SPEED * give.turns) / 600 };
    const { inches } = sendOut(99, give.count, whole.speed); // `takes`: how long the rollers run
    return { ...whole, takes: give.to === 'long' ? inches / whole.speed : DROP.next - DROP.start + FOLLOWED / whole.speed, row: recent((t) => rowOut(whole, t)), end: rowOut(whole, 99) };
  });
  for (const take of route.take) {
    const [x, y] = Object.values(ahead(driven(take.at), 12)), isLoader = take.from === 'loader';
    const near = all.map((block, i) => ({ i, up: block.up, far: Math.hypot(block.at[0] - x, block.at[1] - y), from: block.from })).filter(({ from }) => from === take.from).sort((a, b) => a.far - b.far || a.up - b.up);
    const slot = order.length - gives.filter(({ at }) => at <= take.at).reduce((sum, { count }) => sum + count, 0);
    const found = (isLoader ? fromLoader : fromStack)({ ...take, left: leaves(take.at), blocks: near.slice(0, isLoader ? 6 : take.count).map(({ i }) => i) }, all, slot, driven);
    found.forEach(({ i, ...story }) => stories.set(i, story));
    order.push(...found.filter(({ isLeft }) => !isLeft).map(({ i }) => i));
  }
  gives.reduce((from, give) => {
    order.slice(from, from + give.count).forEach((i, k) => Object.assign(stories.get(i), { give, k }));
    return from + give.count;
  }, 0);

  /** How far the arm has pushed number `k` along. */
  const pushed = ({ pose, end, count, to }, k, t) => {
    if (to !== 'long' || !(t >= route.push?.from)) return 0;
    const { x, y } = driven(t);
    return Math.max(0, ballAt(end[k]).place[1] - toRobot(pose, [x, y, 0])[1] - TIP + BALL + (count - 1 - k) * TOUCH);
  };
  const where = (i, t) => {
    const story = stories.get(i);
    if (!story) return { at: all[i].at };
    const { give, k } = story;
    if (!give || t <= give.at) return story.where(t);
    return t <= give.left ? { ball: give.row(t)[k] } : { ball: give.end[k], pose: ahead(give.pose, -pushed(give, k, t)) };
  };
  return {
    all, order, gives, where, stories,
    place: (i, t) => { const { at, ball, pose } = where(i, t); return at ?? toField(pose ?? driven(t), ballAt(ball).place); },
  };
}
