// robot-motion.js: where every moving part of the robot is. One plain state goes in, places come out.
// No page and no WebGL here, so a scene, a switch or a driven route can all use it, and it can be tested on its own.
// Lengths are in inches as in the CAD: x to the robot's right, y to its front, z up. Angles are in degrees.
// A place is a matrix of three rows and four columns that moves a part away from where it rests.

export const REST = {
  arm: 0, hood: 0, float: 0,          // 0 down, 1 lifted by the cylinder; the hood swings a little past 1
  ride: 0,                            // degrees that quick blocks have thrown the hood up, against its rubber bands
  push: 0,                            // degrees that a stream of blocks keeps the floating intake up
  scraper: 0,                         // 1 lifted, -1 pressed onto the floor at a loader
  give: 0,                            // degrees that a block bends the scraper's plate down, against its rubber bands
  intake: 0, top: 0,                  // turned so far: intake > 0 pulls in, top > 0 sends to the long goal
  left: 0, right: 0,                  // the way the wheels have rolled, in inches
  fore: null, side: 0,                // and the two pods; without a number the forward one rolls like the wheels
  x: 0, y: 0, heading: 0,             // where the robot has driven to, and how far it has turned to the right
  rise: 0,                            // degrees that the front of the robot is lifted; the back wheels stay on the floor
  balls: [],                          // { along, from, to, away, down, aside, free, colour }, see ballAt
  field: null,                        // { name, away }: the goal or loader in the picture
  fade: 0, mark: null, lamp: 0,       // how far the near side has faded, the part to colour, the light of the sensor
};

/** Radius of a block between flat faces: 82 mm. */
export const BALL = 41 / 25.4;
export const CHANNEL = -5.15;         // the middle of the channel, along x
const UNIT = 0.254;                   // the 3D model counts in tenths of a metre
export const WHEEL = 1.375;
const POD = 1;
export const PODS = { fore: [-4.61, -2.32, -0.02], side: [-5.555, -5.12, -0.02] }; // the tracking wheels: one measures the way forward, one sideways
export const MIDDLE = [CHANNEL, -2.296, 0]; // between the wheels: the robot turns about this point
const BACK_AXLE = [0, -7.546, 0.368];
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const X = [1, 0, 0];

// Shafts. Name: turns with, driven by, turns for each turn of the driver, a point on the shaft, its direction
const SHAFTS = {
  rowA: ['float', 'intake', -1, [-5.021, 4.642, 1.967], [0.9994, -0.031, -0.0154]],
  rowB: ['float', 'intake', -1, [-4.219, 2.041, 3.5], [0.9994, -0.0302, -0.0168]],
  rollC: ['', 'intake', -1, [-5.674, 0.534, 6.186], [0.9999, 0.0083, -0.0133]],
  motorC: ['', 'intake', -1 / 3, [-9.803, -4.912, 4.57], X],
  shaft131: ['', 'intake', -1, [-9.27, 1.975, 9.304], X],
  roll1: ['', 'intake', 1, [-5.234, 1.202, 10.59], X],
  roll2: ['', 'intake', 1, [-4.526, -1.653, 13.537], X],
  rowW: ['', 'top', 1, [-5.196, -5.76, 12.482], [0.9998, 0.0159, 0.0082]],
  shaft31: ['', 'top', 0.5, [-8.176, -3.899, 10.343], X],
  shaft391: ['', 'top', -1, [-2.735, -4.709, 11.362], X],
  rowU: ['hood', 'top', -1, [-4.76, -7.151, 15.086], X],
};
// The drive on one side: y and z of each shaft, and its turns for one turn of the wheels. 48 teeth on 36.
const DRIVE = [[-0.546, 0.368, 1], [2.954, 0.368, 1], [-7.546, 0.368, 1], [1.204, 0.618, -4 / 3], [-2.296, 0.618, -4 / 3], [-3.796, 0.618, 4 / 3], [-5.296, 0.618, -4 / 3], [-3.796, 2.118, -4 / 3]];

const ARM = { hinge: [-0.728, -6.132, 16.921], axis: [0, -0.95605, -0.29321], lift: 67, fixed: [-0.333, -4.352, 11.235], pin: [0.2612, -5.4673, 17.115], bands: [[0.107, -4.352, 11.235], [0.572, -5.6062, 17.0823]] };
export const SCRAPER = { hinge: [-9.959, 3.955, 2.455], axis: X, lift: 77.5, press: 5, fixed: [-9.959, 1.548, 7.588], pin: [-9.959, 5.448, 2.314], shaft: [CHANNEL, 8.444, 0.374], folds: 0.883, fold: 25 };
// The clear plate is a ramp of 28 degrees, high edge in front. It folds back while the scraper starts to lift, so at a loader it stays a ramp. Then it goes up
// with the bars and stands almost upright. Its upper side, y and z of both edges:
const RAMP = [[6.223, -0.497], [9.772, 1.391]];
const CORDS = { L: [[-10.25, 6.6, 1.8], [-7.95, 6.229, -0.329]], R: [[-0.15, 6.6, 1.8], [-2.45, 6.229, -0.329]] };
// Rubber bands pull the hood down, and blocks push it up: its pins slide in the slots of the rods, which stand still.
// Only for the center goals the rods come out. They take up the rest of the slot (`idle`) and then lift the hood.
const HOOD_MOST = 24.8;
const HOOD = { hinge: [0, -1.672, 16.207], fixed: [-1.598, 9.462], pin: [-4.71, 15.627], idle: 0.5157, travel: 1.683, left: -7.848, right: -2.424 };
const HOOD_BANDS = { L: [[-7.05, -6.17, 14.8], [-7.05, -5.68, 15.385]], R: [[-3.22, -6.17, 14.8], [-3.22, -5.68, 15.385]] };
// The pin of the floating intake can slide in a slot, so blocks lift it a little before the rod has to follow.
// At rest the rod is `out` all the way. A black spacer on it lets it come in by `travel` only: that lifts the front row a little, and in the slots
// it can still ride up on a block, to `most` degrees. Slot and spacer alone leave 11; on the steep plate of a loader and on the floor of the lower goal the blocks
// need a quarter inch of rod more. On the real robot the soft wheels give there.
const FLOAT = { hinge: [0, -0.5, 5.06], slot: 0.36, out: 0.984, travel: 0.57, most: 14, left: [[-7.042, 5.403, 9.906], [-7.042, 3.857, 2.983]], right: [[-3.01, 5.404, 9.905], [-2.51, 3.634, 2.963]] };
// The ramp below it: six rubber bands around small rollers, from the left to the right end. Two straight ones, and between them two pairs that cross.
// They are tight, so a block bends them only a little, straight away from the ramp.
const BANDS = [[[-8.02, -1.1, 1.86], [-2.22, -0.75, 1.7]], [[-8.02, 0.45, 0.967], [-2.22, -0.2, 1.305]], [[-8.02, -0.5, 1.461], [-2.22, 0.75, 0.811]],
  [[-8.8, 3.05, -0.385], [-2.22, 1.7, 0.317]], [[-8.02, 1.35, 0.499], [-1.5, 3.05, -0.385]], [[-8.8, 3.45, -0.593], [-1.5, 3.45, -0.593]]];
const BAND_DOWN = [0, -0.4613, -0.8872];
const CHAIN_C = [0.534, 6.186];       // the chain from the second row to the first fixed roller
const IDLER = [-1.864, 16.669];       // the chain to the upper row of the hood

export const LINKS = ['still', 'float', 'chainBC', 'floatBodyL', 'floatBodyR', 'floatRodL', 'floatRodR', 'hood', 'chainHood',
  'hoodBodyL', 'hoodBodyR', 'hoodRodL', 'hoodRodR', 'hoodBandL', 'hoodBandR', 'scraper', 'plate', 'cordL', 'cordR', 'scraperBody', 'scraperRod', 'arm', 'armBody', 'armRod', 'armBands',
  'podF', 'podS', ...BANDS.flatMap((_, i) => [`band${i}L`, `band${i}R`]), ...Object.keys(SHAFTS), ...['right', 'left'].flatMap((side) => DRIVE.map((_, i) => `${side}${i}`))];

const rad = (degrees) => (degrees * Math.PI) / 180;
const deg = (radians) => (radians * 180) / Math.PI;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const inPlane = (x, [y, z]) => [x, y, z];
const minus = (a, b) => a.map((x, i) => x - b[i]);
const lengthOf = (a) => Math.hypot(...a);

/** First `b`, then `a`. */
export function times(a, b) {
  return IDENTITY.map((_, k) => {
    const row = k - (k % 4), column = k % 4;
    return a[row] * b[column] + a[row + 1] * b[4 + column] + a[row + 2] * b[8 + column] + (column === 3 ? a[row + 3] : 0);
  });
}
export const apply = (m, [x, y, z]) => [0, 4, 8].map((row) => m[row] * x + m[row + 1] * y + m[row + 2] * z + m[row + 3]);
const shift = ([x, y, z]) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z];

/** Turned about a line through `point`. */
export function turn(point, axis, degrees) {
  const [x, y, z] = axis.map((value) => value / lengthOf(axis));
  const c = Math.cos(rad(degrees)), s = Math.sin(rad(degrees)), k = 1 - c;
  const m = [c + x * x * k, x * y * k - z * s, x * z * k + y * s, 0, y * x * k + z * s, c + y * y * k, y * z * k - x * s, 0, z * x * k - y * s, z * y * k + x * s, c + z * z * k, 0];
  const moved = minus(point, apply(m, point));
  return m.map((value, i) => (i % 4 === 3 ? moved[(i - 3) / 4] : value));
}

/** Turns whatever hangs on `fixed` so that it points to `to` instead of `from`. */
function aim(fixed, from, to) {
  const a = minus(from, fixed), b = minus(to, fixed);
  const cross = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const size = lengthOf(cross);
  return size < 1e-9 ? IDENTITY : turn(fixed, cross.map((x) => x / size), deg(Math.atan2(size, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
}

/** A rubber band between a fixed end and one that moves: it turns and gets longer. */
function stretch(fixed, from, to) {
  const way = minus(to, fixed), size = lengthOf(way), more = size / lengthOf(minus(from, fixed)) - 1;
  const [x, y, z] = way.map((value) => value / size);
  const longer = [1 + more * x * x, more * x * y, more * x * z, 0, more * y * x, 1 + more * y * y, more * y * z, 0, more * z * x, more * z * y, 1 + more * z * z, 0];
  const still = minus(fixed, apply(longer, fixed));
  return times(longer.map((value, i) => (i % 4 === 3 ? still[(i - 3) / 4] : value)), aim(fixed, from, to));
}

/** A cylinder between a fixed pin and one that moves. The rod slides by the change in length, less the play of a slot. */
function cylinder(fixed, from, to, play = 0) {
  const body = aim(fixed, from, to);
  const way = minus(to, fixed), size = lengthOf(way);
  const out = size - lengthOf(minus(from, fixed)) - play;
  return { body, rod: times(shift(way.map((x) => (x / size) * out)), body), out };
}

/** How far a hinge has to turn until the pin is `change` further from the fixed end. Everything in the side view. */
function angleFor({ hinge, fixed, pin }, change) {
  const a = Math.hypot(fixed[0] - hinge[1], fixed[1] - hinge[2]), b = Math.hypot(pin[0] - hinge[1], pin[1] - hinge[2]);
  const start = Math.hypot(pin[0] - fixed[0], pin[1] - fixed[1]);
  const corner = (side) => deg(Math.acos(clamp((a * a + b * b - side * side) / (2 * a * b), -1, 1)));
  return Math.abs(corner(start + change) - corner(start));
}

// ---- The way of the blocks through the robot: y and z every 0.9 inches or so, from the CAD's rollers

// From the hood back down behind it: onto the floor, or into the center goal
const DOWN = [-5.1, 14.73, -4.36, 14.32, -3.88, 13.65, -3.68, 12.82, -3.72, 11.93, -3.97, 11.13, -4.5, 10.52, -5.3, 10.18, -6.17, 9.98, -7.04, 9.79, -7.91, 9.59];
const WAYS = {
  main: { length: 40.01, points: [14, 0.6, 13.09, 0.6, 12.18, 0.6, 11.27, 0.6, 10.36, 0.6, 9.45, 0.6, 8.54, 0.6, 7.64, 0.6, 6.73, 0.6, 5.83, 0.62, 4.93, 0.7, 4.05, 0.87, 3.18, 1.13, 2.33, 1.47, 1.5, 1.84, 0.73, 2.31, 0.16, 3.02, -0.39, 3.74, -0.93, 4.47, -1.44, 5.23, -1.65, 6.1, -1.5, 6.99, -1, 7.74, -0.23, 8.23, 0.66, 8.36, 1.56, 8.22, 2.46, 8.21, 3.31, 8.51, 3.95, 9.14, 4.25, 10, 4.3, 10.9, 4.08, 11.78, 3.61, 12.56, 3.01, 13.24, 2.4, 13.91, 1.77, 14.57, 1.12, 15.21, 0.46, 15.83, -0.29, 16.34, -1.15, 16.61, -2.06, 16.63, -2.93, 16.38, -3.69, 15.89, -4.4, 15.31, -5.1, 14.73] },
  long: { length: 8, points: [-5.1, 14.73, -5.98, 14.81, -6.85, 14.62, -7.71, 14.41, -8.57, 14.18, -9.44, 14.01, -10.33, 14.01, -11.22, 14.01, -12.11, 14.01, -13, 14.01] },
  upper: { length: 15.45, points: [-2.16, 16.61, -2.59, 15.81, -3.28, 15.05, -3.68, 14.21, -3.79, 13.3, -3.67, 12.4, -3.79, 11.51, -4.2, 10.78, -4.92, 10.29, -5.8, 10.07, -6.69, 9.87, -7.58, 9.68, -8.45, 9.43, -9.36, 9.36, -10.27, 9.35, -11.18, 9.35, -12.09, 9.35, -13, 9.35] },
  drop: { length: 13.5, points: [...DOWN, -8.79, 9.4, -9.69, 9.36, -10.59, 9.35, -11.49, 9.35, -12.39, 9.35] },
  out: { length: 24.3, points: [...DOWN, -8.77, 9.32, -9.59, 8.93, -10.33, 8.42, -10.98, 7.8, -11.54, 7.1, -12.02, 6.34, -12.45, 5.55, -12.92, 4.78, -13.45, 4.05, -13.86, 3.25, -14.12, 2.39, -14.3, 1.51, -14.62, 0.7, -15.45, 0.6, -16.35, 0.6, -17.25, 0.6, -18.15, 0.6] },
  // Seen from the robot with its front lifted by 1.6 degrees (ON_GOAL.rise in robot-scenes.js), so that the blocks roll level on the floor of the goal
  lower: { length: 9.36, points: [-0.39, 3.74, -0.08, 3.29, 0.26, 2.85, 0.66, 2.48, 1.14, 2.21, 1.63, 1.95, 2.12, 1.7, 2.6, 1.45, 3.1, 1.2, 3.61, 1, 4.15, 0.91, 4.7, 0.88, 5.25, 0.86, 5.8, 0.85, 6.3496, 0.8342, 6.8997, 0.8188, 7.4499, 0.8035, 8, 0.7881] },
  load: { length: 10.85, points: [8.805, 8.602, 8.805, 8.15, 8.805, 7.698, 8.805, 7.246, 8.805, 6.794, 8.805, 6.342, 8.805, 5.89, 8.805, 5.438, 8.805, 4.986, 8.805, 4.533, 8.805, 4.081, 8.805, 3.629, 8.804, 3.177, 8.625, 2.774, 8.24, 2.54, 7.842, 2.326, 7.444, 2.112, 7.046, 1.898, 6.647, 1.684, 6.249, 1.47, 5.851, 1.256, 5.454, 1.04, 5.105, 0.755, 4.701, 0.7, 4.26, 0.8] },
};
/** Places along the way, in inches from a point on the floor in front: where a load of nine rests, the first at the hood. */
export const QUEUE = [40.01, 36.71, 33.29, 30.05, 26.69, 23.03, 19.55, 16.02, 12.72];
export const ALONG = { front: 9.78, ramp: 15.46, turnover: 22.01, branch: 36.47, end: 40.01 };
export const ROLL = deg(1 / BALL);           // degrees that a block turns for each inch it rolls

/** A smooth curve through the points of a way. Before and after them it goes straight on. */
function follow({ points, length }, at) {
  const last = points.length / 2 - 1, u = (at / length) * last;
  const i = clamp(Math.floor(u), 0, last - 1), t = u - i;
  const point = (k, axis) => points[2 * clamp(k, 0, last) + axis];
  return [0, 1].map((axis) => {
    const b = point(i, axis), c = point(i + 1, axis);
    if (t < 0 || t > 1) return b + (c - b) * t;
    const a = i > 0 ? point(i - 1, axis) : 2 * b - c, d = i + 1 < last ? point(i + 2, axis) : 2 * c - b;
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  });
}

const between = (a, b, share) => a.map((value, i) => value + (b[i] - value) * share);

/** The place of a block and how far it has rolled. `along` is its way so far; it came `from` the 'floor', a loader ('load') or
    goes back to the 'lower' goal, and goes on `to` the 'long' or 'upper' goal, or from the hood back down: into the upper goal ('drop') or 'out'.
    `away`, `down` and `aside` move one that is not in the robot yet. `free` is 1 once the floating intake is lifted: the block then lies on the
    tight bands, and with 0 the rollers still press it into them. */
export function ballAt({ along, from = 'floor', to = 'long', away = 0, down = 0, aside = 0, free = 1 }) {
  const { front, ramp, turnover, branch, end } = ALONG;
  const leaves = to === 'upper' ? branch : end;
  const rolled = ROLL * (along < turnover ? along : 2 * turnover - Math.min(along, leaves) + Math.max(0, along - leaves));
  let at;
  if (along > leaves) at = follow(WAYS[to], along - leaves);
  else if (along < front && from === 'load') at = follow(WAYS.load, WAYS.load.length + along - front);
  else if (along < ramp && from === 'lower') at = between(follow(WAYS.main, along), follow(WAYS.lower, ramp - along), free);
  else at = follow(WAYS.main, along);
  return { place: [CHANNEL + aside, at[0] + away, at[1] - down], rolled };
}

/** Where the next block touches one that has come `along` so far: in front of it, or behind it with `way` -1. */
export function nextTo(ball, way = 1) {
  const from = ballAt(ball).place;
  let near = 0, far = 2.4 * BALL * 1.4;
  for (let i = 0; i < 12; i += 1) {
    const middle = (near + far) / 2;
    if (lengthOf(minus(ballAt({ ...ball, along: ball.along + way * middle }).place, from)) < 2 * BALL) near = middle; else far = middle;
  }
  return ball.along + way * far;
}

// ---- What the blocks push up

// The two rows of the floating intake and how close a block comes. In front it lies in the gap between two wheels, so it sinks in a little.
const GAP = 0.75;
// With the intake down the front wheels press that much. Lifted, it hangs in the slots of its brackets and only its own weight lies on them.
const PRESS = 0.12, LIGHT = 0;
const AXLES = [[4.642, 1.967, 1 + Math.sqrt(BALL ** 2 - GAP ** 2), LIGHT], [2.041, 3.5, 0.8125 + BALL, PRESS]];
/** The smallest angle at which nothing is in the way. */
function leastAngle(isFree, most) {
  if (isFree(0)) return 0;
  let low = 0, high = most;
  for (let i = 0; i < 9; i += 1) {
    const middle = (low + high) / 2;
    if (isFree(middle)) high = middle; else low = middle;
  }
  return high;
}

/** How far the blocks lift the floating intake: enough to let each of them pass, or as far as it goes; then the soft wheels give a little more.
    `lifted` is 1 while the cylinders hold it up. */
export function floatFor(places, lifted = 0) {
  const [, y0, z0] = FLOAT.hinge;
  const isFree = (degrees) => {
    const c = Math.cos(rad(degrees)), s = Math.sin(rad(degrees));
    return AXLES.every(([y, z, touching, light]) => {
      const a = y0 + (y - y0) * c - (z - z0) * s, b = z0 + (y - y0) * s + (z - z0) * c;
      const near = touching - PRESS + (PRESS - light) * lifted;
      return places.every(([, py, pz]) => Math.hypot(py - a, pz - b) >= near);
    });
  };
  return leastAngle(isFree, FLOAT.most);
}

const middleOf = ([left, right]) => left.map((value, i) => (value + right[i]) / 2);

/** How far the blocks bend each band of the ramp, in inches. */
function dipsUnder(places) {
  const [, ny, nz] = BAND_DOWN;
  return BANDS.map((band) => {
    const [, y, z] = middleOf(band);
    return Math.max(0, ...places.map(([, py, pz]) => {
      const a = y - py, b = z - pz, below = a * ny + b * nz, beside = a * a + b * b - below ** 2;
      return beside < BALL ** 2 ? Math.sqrt(BALL ** 2 - beside) - below : 0;
    }));
  });
}

/** Both halves of a band, from its ends to the middle, which a block pushes down by `dip`. */
function bandHalves(band, dip) {
  const middle = middleOf(band), pushed = middle.map((value, i) => value + BAND_DOWN[i] * dip);
  return band.map((end) => stretch(end, middle, pushed));
}

// The hood in the side view: the axle of its flex wheels, and its clear plate from the wheels to the edge
const HOOD_AXLE = [-7.151, 15.086, 2.06], HOOD_PLATE = [[-7.99, 14.6], [-10.12, 14.19]];
/** How far the hood stays up because it rests on a block on its way into the long goal. */
export function hoodFor(places) {
  const [, y0, z0] = HOOD.hinge;
  const under = places.filter(([, y, z]) => y < -5.2 && y > -14 && z > 12);
  const lifted = ([y, z], c, s) => [y0 + (y - y0) * c + (z - z0) * s, z0 - (y - y0) * s + (z - z0) * c];
  return leastAngle((degrees) => {
    const c = Math.cos(rad(degrees)), s = Math.sin(rad(degrees));
    const [ay, az] = lifted(HOOD_AXLE, c, s), [[by, bz], [ey, ez]] = HOOD_PLATE.map((end) => lifted(end, c, s));
    return under.every(([, y, z]) => {
      const t = clamp(((y - by) * (ey - by) + (z - bz) * (ez - bz)) / ((ey - by) ** 2 + (ez - bz) ** 2), 0, 1);
      return Math.hypot(y - ay, z - az) >= HOOD_AXLE[2] && Math.hypot(y - by - t * (ey - by), z - bz - t * (ez - bz)) >= BALL - 0.02;
    });
  }, HOOD_MOST);
}

// ---- The scraper and its plate

const scraperAt = (scraper) => turn(SCRAPER.hinge, SCRAPER.axis, (scraper > 0 ? SCRAPER.lift : SCRAPER.press) * scraper);
const plateOn = (scraper, give) => turn(SCRAPER.shaft, X, -Math.min(SCRAPER.fold, SCRAPER.folds * SCRAPER.lift * Math.max(0, scraper)) - give);
const plateAt = (scraper, give) => times(scraperAt(scraper), plateOn(scraper, give));

/** The two edges of the plate's upper side, y and z: the low one at the robot, then the high one. */
export const plateEdges = (scraper, give = 0) => RAMP.map((edge) => apply(plateAt(scraper, give), inPlane(CHANNEL, edge)).slice(1));

/** How high the middle of a block is that lies on the plate at `y`. Beside the plate there is no such height. */
export function onPlate(edges, y) {
  const [[y0, z0], [y1, z1]] = edges, size = Math.hypot(y1 - y0, z1 - z0), slope = (z1 - z0) / (y1 - y0);
  const touches = y + (BALL * (z1 - z0)) / size;
  if (touches >= y0 && touches <= y1) return z0 + (touches - y0) * slope + (BALL * (y1 - y0)) / size;
  const [ey, ez] = touches < y0 ? edges[0] : edges[1];
  return Math.abs(y - ey) < BALL ? ez + Math.sqrt(BALL ** 2 - (y - ey) ** 2) : -Infinity;
}

// ---- All together

/** The place of every link of LINKS, and of every block, for a state. */
export function placesOf(state) {
  const { arm, hood, ride, float, push, scraper, give, intake, top, left, right, fore, side, balls } = { ...REST, ...state };
  const blocks = balls.map(ballAt);
  const at = { still: IDENTITY };

  at.arm = turn(ARM.hinge, ARM.axis, ARM.lift * arm);
  const armPush = cylinder(ARM.fixed, ARM.pin, apply(at.arm, ARM.pin));
  at.armBody = armPush.body;
  at.armRod = armPush.rod;
  const [bandLow, bandHigh] = ARM.bands;
  at.armBands = stretch(bandLow, bandHigh, apply(at.arm, bandHigh));

  at.scraper = scraperAt(scraper);
  at.plate = plateAt(scraper, give);
  for (const [end, [bar, corner]] of Object.entries(CORDS)) at[`cord${end}`] = times(at.scraper, stretch(bar, corner, apply(plateOn(scraper, give), corner)));
  const scraperPush = cylinder(SCRAPER.fixed, SCRAPER.pin, apply(at.scraper, SCRAPER.pin));
  at.scraperBody = scraperPush.body;
  at.scraperRod = scraperPush.rod;

  const hoodOut = HOOD.travel * Math.min(1, hood);
  const hoodLift = Math.max(angleFor(HOOD, Math.max(0, HOOD.travel * hood - HOOD.idle)), Math.min(ride, HOOD_MOST), hoodFor(blocks.map(({ place }) => place)));
  at.hood = turn(HOOD.hinge, X, -hoodLift);
  for (const [end, x] of [['L', HOOD.left], ['R', HOOD.right]]) {
    const pin = inPlane(x, HOOD.pin), fixed = inPlane(x, HOOD.fixed), moved = apply(at.hood, pin);
    const push = cylinder(fixed, pin, moved, lengthOf(minus(moved, fixed)) - lengthOf(minus(pin, fixed)) - hoodOut);
    at[`hoodBody${end}`] = push.body;
    at[`hoodRod${end}`] = push.rod;
    const [low, high] = HOOD_BANDS[end];
    at[`hoodBand${end}`] = stretch(low, high, apply(at.hood, high));
  }
  const upper = SHAFTS.rowU[3];
  at.chainHood = aim(inPlane(upper[0], IDLER), upper, apply(at.hood, upper));

  const pulled = angleFor({ hinge: FLOAT.hinge, fixed: FLOAT.left[0].slice(1), pin: FLOAT.left[1].slice(1) }, -FLOAT.travel * float);
  const floatLift = Math.max(pulled, Math.min(push, FLOAT.most), floatFor(blocks.map(({ place }) => place), float));
  at.float = turn(FLOAT.hinge, X, floatLift);
  let floatOut = 0;
  for (const [end, [fixed, pin]] of [['L', FLOAT.left], ['R', FLOAT.right]]) {
    const moved = apply(at.float, pin);
    const change = lengthOf(minus(moved, fixed)) - lengthOf(minus(pin, fixed));
    const pull = cylinder(fixed, pin, moved, -Math.min(FLOAT.slot, Math.max(0, -change - FLOAT.travel * float)));
    at[`floatBody${end}`] = pull.body;
    at[`floatRod${end}`] = pull.rod;
    if (end === 'L') floatOut = FLOAT.out + pull.out;
  }
  const dips = dipsUnder(blocks.map(({ place }) => place));
  BANDS.forEach((band, i) => { [at[`band${i}L`], at[`band${i}R`]] = bandHalves(band, dips[i]); });
  const second = SHAFTS.rowB[3];
  at.chainBC = aim(inPlane(second[0], CHAIN_C), second, apply(at.float, second));

  const drivers = { intake, top };
  for (const [name, [parent, by, ratio, point, axis]] of Object.entries(SHAFTS)) {
    const own = turn(point, axis, drivers[by] * ratio);
    at[name] = parent ? times(at[parent], own) : own;
  }
  for (const [name, way] of [['right', right], ['left', left]]) {
    DRIVE.forEach(([y, z, ratio], i) => { at[`${name}${i}`] = turn([0, y, z], X, -deg(way / WHEEL) * ratio); });
  }
  at.podF = turn(PODS.fore, X, -deg((fore ?? (left + right) / 2) / POD));
  at.podS = turn(PODS.side, [0, 1, 0], deg(side / POD));

  return { at, blocks, floatLift, hoodLift, dips, rods: { arm: armPush.out, scraper: scraperPush.out, hood: hoodOut, float: floatOut } };
}

/** The way of the whole robot across the field, with everything it carries. */
export const driveOf = ({ x, y, heading, rise }) => times(times(shift([x, y, 0]), turn(MIDDLE, [0, 0, 1], -heading)), turn(BACK_AXLE, X, rise));

/** The places of all links as numbers for the graphics card: three rows of four for each, in the model's units. */
export function matricesOf(at, drive = IDENTITY) {
  const numbers = new Float32Array(LINKS.length * 12);
  LINKS.forEach((name, link) => times(drive, at[name]).forEach((value, i) => { numbers[link * 12 + i] = i % 4 === 3 ? value * UNIT : value; }));
  return numbers;
}

/** The same for one block. Each lies a little differently, by its number. */
export function blockMatrix({ place, rolled }, number, drive = IDENTITY) {
  const lie = times(turn([0, 0, 0], [0, 0, 1], number * 77), turn([0, 0, 0], [0, 1, 0], number * 49));
  return times(times(times(drive, shift(place)), turn([0, 0, 0], X, rolled)), lie).map((value, i) => (i % 4 === 3 ? value * UNIT : value));
}
