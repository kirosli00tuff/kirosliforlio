// robot-field.js: turns a state of robot-route.js into what robot-gl.js draws, and holds the camera.
// All is drawn from the robot's own place: its shadows stay as they are, and the field moves past it.
import { BALL, apply, ballAt, blockMatrix, matricesOf, placesOf, times } from './robot-motion.js';
import { LOADERS, LONG_GOALS, inRobot, onField } from './robot-place.js';

const UNIT = 0.254, RAD = Math.PI / 180;
const NAMES = ['red', 'blue'];

const standing = ([x, y], degrees) => { const c = Math.cos(degrees * RAD), s = Math.sin(degrees * RAD); return [c, -s, 0, x, s, c, 0, y, 0, 0, 1, 0]; };
const inUnits = (matrix) => matrix.map((value, i) => (i % 4 === 3 ? value * UNIT : value));

// Parts of field.bin, and where they stand
const PIECES = [
  ...LONG_GOALS.map((at) => ({ parts: ['longSolid', 'longClear'], matrix: standing(at, 90) })),
  { parts: ['centerSolid', 'centerClear'], matrix: standing([0, 0], 45) },
  ...LOADERS.map((at) => ({ parts: ['loaderSolid', 'loaderClear'], matrix: standing(at, at[0] > 0 ? -90 : 90) })),
  { parts: ['wallSolid', 'wallClear', 'parkRed', 'parkBlue'], matrix: standing([0, 0], 0) },
];
// Soft shadows under them: x, y, half sizes, turned by, how dark
const STAINS = [
  ...LONG_GOALS.flatMap(([x, y]) => [[x, y, 30, 6, 0, 0.2], [x - 21, y, 5, 6, 0, 0.3], [x + 21, y, 5, 6, 0, 0.3]]),
  [0, 0, 15, 6, 45, 0.4], [0, 0, 15, 7, -45, 0.26], ...LOADERS.map(([x, y]) => [x, y, 5.5, 5.5, 0, 0.42]),
];
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
const stain = ([x, y, a, b, turn, dark]) => CORNERS.flatMap(([u, v]) => {
  const c = Math.cos(turn * RAD), s = Math.sin(turn * RAD);
  return [x + a * u * c - b * v * s, y + a * u * s + b * v * c, u, v, -dark];
});
const STAIN_DATA = STAINS.flatMap(stain);

const PATH_STEPS = 60, HALF_LINE = 0.42; // a second; inches
const paths = new WeakMap();
/** The driven way as a thin band: two triangles from one moment to the next. */
function pathOf(run, team) {
  const known = paths.get(run) ?? {};
  if (!known[team]) {
    const sign = team === 'red' ? -1 : 1;
    const points = Array.from({ length: run.length * PATH_STEPS + 1 }, (_, i) => { const { x, y } = run.middle(i / PATH_STEPS); return [sign * x, sign * y]; });
    let across = [0, 0];
    const sides = points.map(([x, y], i) => {
      const [ax, ay] = points[Math.max(0, i - 1)], [bx, by] = points[Math.min(points.length - 1, i + 1)], size = Math.hypot(bx - ax, by - ay);
      if (size > 1e-3) across = [-(by - ay) / size, (bx - ax) / size];
      return [1, -1].map((side) => [x + side * HALF_LINE * across[0], y + side * HALF_LINE * across[1], side, 0, 1]);
    });
    known[team] = new Float32Array(points.slice(1).flatMap((_, i) => [sides[i][0], sides[i][1], sides[i + 1][0], sides[i + 1][0], sides[i][1], sides[i + 1][1]].flat()));
    paths.set(run, known);
  }
  return known[team];
}

const resting = new Map(); // most blocks are never touched
/** A block on the field, and the shadow under it. */
function blockOn({ i, at, ball, pose, spin = 0 }, team) {
  const key = team + i;
  if (!pose && resting.has(key)) return resting.get(key);
  const turned = standing([0, 0], team === 'red' ? 180 : 0), field = pose ? times(turned, onField(pose)) : turned;
  const own = pose && ballAt(ball), block = pose ? { place: own.place, rolled: own.rolled + spin } : { place: at, rolled: 0 };
  const [x, y, z] = apply(field, block.place);
  const found = { matrix: blockMatrix(block, i, field).map((value, n) => (n % 4 === 3 ? value / UNIT : value)), stain: z < 2 * BALL ? stain([x, y, 2.5, 2.5, 0, 0.5 * Math.min(1, BALL / z)]) : [] };
  if (!pose) resting.set(key, found);
  return found;
}

/** `width` of the picture in pixels. `isAside`: the read-out lies over it. */
export function poseOf(state, width, isAside = false) {
  const { place, balls, others } = state, { at, blocks } = placesOf(state), here = inRobot(place);
  const things = PIECES.flatMap(({ parts, matrix }) => { const moved = inUnits(times(here, matrix)); return parts.map((part) => ({ part, matrix: moved })); });
  blocks.forEach((block, n) => things.push({ part: NAMES[balls[n].colour], matrix: blockMatrix(block, balls[n].i) }));
  const lying = others.map((block) => ({ part: NAMES[block.colour], ...blockOn(block, state.team) }));
  lying.forEach(({ part, matrix }) => things.push({ part, matrix: inUnits(times(here, matrix)) }));
  return {
    links: matricesOf(at), things, fade: 0, mark: null, light: [0, 0, 0, 0], view: viewOf(state, width, isAside), place,
    field: {
      matrix: new Float32Array(inUnits(here)), stains: new Float32Array([...STAIN_DATA, ...lying.flatMap((block) => block.stain)]),
      path: pathOf(state.run, state.team), share: state.time / state.run.length,
    },
  };
}

// ---- The camera, in the field's own directions

const AREA = { middle: [0, 0, 0.8], reach: [18, 18, 3], dist: 46, room: [30, 60], least: 0.42 };
const LOOK = { az: -24, el: 36, middle: [37, 33] };
const ASIDE = { '-1': 0.23, 1: 0.36 }; // with the read-out all stands further to the left, more so where the robot ends on the right
const SMALL = 270;                     // a picture on a small phone: the camera goes nearer and stays with the robot

/** From behind the team's own side. It follows only part of the way, so the field moves less. */
function viewOf({ blue, team, run }, width, isAside) {
  const [zoom, mix] = isAside ? [0.88, 0.42] : width < SMALL ? [1.45, 0.8] : [1, 0.42];
  const sign = team === 'red' ? -1 : 1, low = run.route.start.y < 0 ? -1 : 1;
  const [x, y] = [LOOK.middle[0] + (blue.x - LOOK.middle[0]) * mix, low * LOOK.middle[1] + (blue.y - low * LOOK.middle[1]) * mix];
  const az = -low * LOOK.az + (sign < 0 ? 180 : 0);
  return { az, el: LOOK.el, zoom, dist: AREA.dist, target: [sign * x * UNIT, sign * y * UNIT, 0.8], area: { ...AREA, aside: isAside ? ASIDE[low] : 0 } };
}

/** The same view, seen from the robot's own place. */
export function fromRobot(view, place) {
  const [x, y, z] = view.target.map((value) => value / UNIT);
  return { ...view, az: view.az + place.heading, target: apply(inRobot(place), [x, y, z]).map((value) => value * UNIT) };
}
