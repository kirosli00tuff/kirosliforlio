// robot-route.js: an autonomous run as a function of time, from the numbers in assets/data/auto-*.json.
// Worked out for blue. For red the field is turned by half a turn, so only the colours change.
import { ALONG, CHANNEL, MIDDLE, PODS, REST, WHEEL } from './robot-motion.js';
import { HOOD_UP, SECONDS, ease, plateNear, ran, sendOut, softLift } from './robot-scenes.js';
import { AT_LOADER, CENTER_END, LONG_END, ahead, clamp } from './robot-place.js';
import { createBlocks } from './robot-blocks.js';

const RAD = Math.PI / 180;
const POINTS = 3; // a block in a goal; the bonus for the first 15 seconds is not counted
/** Between the wheels, and from the middle to the pods. */
export const DRIVE = { track: 10.39, podF: PODS.fore[0] - CHANNEL, podS: PODS.side[1] - MIDDLE[1] };

const short = (degrees) => ((degrees % 360) + 540) % 360 - 180;

/** Starts and ends along the headings: this robot cannot slide sideways. */
function pathOf(from, to, way) {
  const size = way * Math.hypot(to.x - from.x, to.y - from.y);
  const [a, b] = [from, to].map((end) => { const { x, y } = ahead(end, size); return [x - end.x, y - end.y]; });
  const both = (p, q, r, s) => [p * from.x + q * a[0] + r * to.x + s * b[0], p * from.y + q * a[1] + r * to.y + s * b[1]];
  const place = (u) => both(1 - 3 * u * u + 2 * u ** 3, u * (1 - u) ** 2, 3 * u * u - 2 * u ** 3, u ** 3 - u * u);
  const slope = (u) => both(6 * u * (u - 1), (1 - u) * (1 - 3 * u), 6 * u * (1 - u), 3 * u * u - 2 * u);
  const count = 240, lengths = [0];
  for (let i = 0; i < count; i += 1) { // Simpson's rule
    const [low, middle, high] = [i, i + 0.5, i + 1].map((k) => Math.hypot(...slope(k / count)));
    lengths.push(lengths[i] + (low + 4 * middle + high) / 6 / count);
  }
  const total = lengths[count];
  return {
    total: way * total,
    at(share) {
      const wanted = share * total, i = clamp(lengths.findIndex((length) => length > wanted), 1, count) - 1 || (share < 1 ? 0 : count - 1);
      const u = (i + clamp((wanted - lengths[i]) / (lengths[i + 1] - lengths[i]), 0, 1)) / count;
      const [x, y] = place(u), [dx, dy] = slope(u);
      return { x, y, heading: from.heading + short(Math.atan2(way * dx, way * dy) / RAD - from.heading) };
    },
  };
}

/** On the spot: the short way, or to the side in the file. */
function turnOf(from, { heading, turn }) {
  const gap = short(heading - from.heading), side = { left: -1, right: 1 }[turn] ?? Math.sign(gap);
  const angle = gap * side < 0 ? gap + 360 * side : gap;
  return { total: 0, at: (share) => ({ ...from, heading: from.heading + angle * share }) };
}

/** The points of the file lie `lead` inches in front of the middle. Without a heading the way is one even bend. */
function driveTo(from, { x, y, heading, back }, lead) {
  const way = back ? -1 : 1, placeFor = (angle) => ahead({ x, y, heading: angle }, -lead);
  let end = from.heading + short((heading ?? from.heading) - from.heading);
  for (let i = 0; heading === undefined && i < 12; i += 1) {
    const to = placeFor(end);
    end = from.heading + 2 * short(Math.atan2(way * (to.x - from.x), way * (to.y - from.y)) / RAD - from.heading);
  }
  return pathOf(from, placeFor(end), way);
}

function createDrive({ start, drive, ahead: lead }) {
  const first = ahead(start, -lead);
  let from = first, before = 0;
  const steps = drive.map((step) => {
    const { at, total } = step.x === undefined ? turnOf(from, step) : driveTo(from, step, lead), made = { ...step, at, total, before };
    from = at(1);
    before += total;
    return made;
  });
  const driven = (t) => {
    const step = steps.findLast((one) => one.from <= t);
    if (!step) return { ...first, way: 0 };
    const share = ease((t - step.from) / (step.to - step.from));
    return { ...step.at(share), way: step.before + step.total * share };
  };
  return {
    driven,
    leaves: (t) => steps.find((step) => step.from >= t)?.from ?? Infinity,
    wheels(t) {
      const { way, heading } = driven(t), turned = (heading - first.heading) * RAD, half = DRIVE.track / 2;
      return { left: way + turned * half, right: way - turned * half, fore: way - turned * DRIVE.podF, side: turned * DRIVE.podS };
    },
  };
}

/** Air cylinders and rollers. */
function createParts(route, gives) {
  const air = (name, t) => {
    const last = route.air.findLast((event) => event[name] !== undefined && event.at <= t);
    return { isUp: last?.[name] ?? false, since: last?.at > 0 ? t - last.at : Infinity };
  };
  const runs = [
    ...route.rollers.map(({ from, to, intake }) => ({ from, to, intake, top: 0 })),
    ...gives.map(({ at, to, turns, takes }) => ({ from: at, to: at + takes, intake: turns, top: to === 'long' ? turns : -turns })),
  ];
  return {
    isUp: (name, t) => air(name, t).isUp,
    lifted(name, t) {
      const { isUp, since } = air(name, t);
      if (name === 'hood') return isUp ? HOOD_UP(since) : 0;
      return isUp ? ease(since / SECONDS[name]) : 1 - ease(since / SECONDS[name]);
    },
    /** In degrees. */
    turned: (t) => Object.fromEntries(['intake', 'top'].map((row) => [row, runs.reduce((sum, run) => sum + 6 * run[row] * ran(t, run.from, run.to), 0)])),
  };
}

export function createRun(route) {
  const { driven, leaves, wheels } = createDrive(route), lead = route.ahead;
  const blocks = createBlocks(route, driven, leaves), { all, order, gives, where, place, stories } = blocks;
  const { isUp, lifted, turned } = createParts(route, gives);
  const loaders = [...stories].filter(([i]) => all[i].from === 'loader').map(([i]) => all[i].at);

  const inside = (t, those = order) => those.flatMap((i) => { const { ball, pose } = where(i, t); return ball && !pose ? [{ ...ball, i }] : []; });
  const push = softLift((t) => ({ balls: inside(t).filter(({ away = 0 }) => away < 4) }));
  const scraperAt = (t) => {
    const { x, y } = driven(t), gap = Math.min(...loaders.map((at) => Math.hypot(at[0] - x, at[1] - y) - AT_LOADER));
    const down = plateNear(Math.max(0, gap)), up = lifted('scraper', t);
    return { scraper: down.scraper + (1 - down.scraper) * up, give: down.give * (1 - up) };
  };
  /** A block counts when it is through the end of a goal. */
  const counts = (t) => {
    const isIn = ({ to }, [x, y]) => (to === 'long' ? Math.abs(x) < LONG_END : Math.hypot(x, y) < CENTER_END);
    const scored = order.filter((i) => stories.get(i).give?.at <= t && isIn(stories.get(i).give, place(i, t))).length;
    const taken = order.filter((i) => { const { since, give } = stories.get(i); return t >= since && (give?.at <= t || where(i, t).ball.along > ALONG.front); }).length;
    return { inside: taken - scored, points: scored * POINTS };
  };

  function numbersAt(t, spot) {
    const d = 1 / 480, minute = 60 / (2 * d), per = (work, name, size) => Math.round(((work(t + d)[name] - work(t - d)[name]) * minute) / size) + 0;
    const { x, y, heading } = ahead(spot, lead), { fore, side } = wheels(t), around = 2 * Math.PI * WHEEL;
    return {
      time: t, ...counts(t), left: per(wheels, 'left', around), right: per(wheels, 'right', around), intake: per(turned, 'intake', 360), top: per(turned, 'top', 360),
      ...Object.fromEntries(['scraper', 'arm', 'hood', 'float'].map((name) => [name, isUp(name, t)])),
      x, y, heading: ((heading % 360) + 360) % 360, podF: fore, podS: side,
    };
  }

  const run = {
    route, length: route.seconds, steps: route.steps, middle: driven,
    at(seconds, team = 'blue') {
      const t = clamp(seconds, 0, route.seconds), { x, y, heading } = driven(t), isRed = team === 'red';
      const colour = (i) => Number(all[i].blue !== isRed), spot = isRed ? { x: -x, y: -y, heading: heading + 180 } : { x, y, heading };
      const long = gives.find(({ to, at, left }) => to === 'long' && at <= t && t <= left);
      const state = {
        ...REST, ...wheels(t), ...turned(t), ...scraperAt(t), arm: lifted('arm', t), hood: lifted('hood', t), float: lifted('float', t),
        ride: long ? sendOut(t - long.at, long.count, long.speed).ride : 0, push: push(t), balls: inside(t, [...stories.keys()]).map((ball) => ({ ...ball, colour: colour(ball.i) })),
        others: all.flatMap((_, i) => { const now = where(i, t); return now.ball && !now.pose ? [] : [{ ...now, i, colour: colour(i) }]; }),
        place: spot, blue: { x, y }, time: t, team, run,
      };
      return { state, numbers: numbersAt(t, spot) };
    },
    /** For the tests, in blue. */
    blocks: (t) => all.map(({ blue }, i) => ({ colour: blue ? 'blue' : 'red', at: place(i, t) })),
  };
  return run;
}

export async function loadRun(id) {
  const answer = await fetch(`/assets/data/auto-${id}.json`);
  if (!answer.ok) throw new Error(`The route could not be loaded: ${answer.status}`);
  return createRun(await answer.json());
}
