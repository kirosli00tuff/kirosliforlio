// robot-scenes.js: six short scenes and seven moves. Each gives a state for robot-motion.js; no page and no WebGL here.
// A scene is a plain function of time, so the slider can go to any moment and back.
import { ALONG, BALL, CHANNEL, QUEUE, REST, SCRAPER, ballAt, blockMatrix, driveOf, floatFor, matricesOf, nextTo, onPlate, placesOf, plateEdges } from './robot-motion.js';
import { HOME_DISTANCE } from './robot-view.js';

export const SPEED = 31;   // inches a second for a block between a roller at 600 turns a minute and the still side
const RED = 0, BLUE = 1;
const TURN = 360 / Math.PI; // degrees of a roller of 1 inch radius for each inch that a block moves
const UNIT = 0.254;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const ease = (t) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
/** From one value to the next, softly: [[time, value], ...]. */
export const curve = (keys) => (t) => {
  const next = keys.findIndex(([at]) => at > t);
  if (next === 0) return keys[0][1];
  if (next < 0) return keys[keys.length - 1][1];
  const [a, from] = keys[next - 1], [b, to] = keys[next];
  return from + (to - from) * ease((t - a) / (b - a));
};
/** Seconds of full speed so far, for something that runs from `start` to `stop` and takes a moment to get going. */
export function ran(t, start, stop, ramp = 0.1) {
  const x = clamp(t, start, stop + ramp) - start, full = stop - start;
  const rise = (u) => (u < ramp ? (u * u) / (2 * ramp) : u - ramp / 2);
  return rise(x) - rise(Math.max(0, x - full));
}

// The hood in a film of the real robot, 30 pictures a second. The cylinder lifts it in less than a tenth, a little too far
export const HOOD_UP = curve([[0, 0], [0.085, 1.095], [0.14, 0.98], [0.19, 1]]);
const HOOD_DOWN = curve([[0, 1], [0.034, 0.4], [0.05, 0]]); // the cylinder lets go, and the rubber bands bring it down

const load = (count) => QUEUE.slice(0, count);
/** Blocks that touch each other: the leader and those behind it, or in front of it with `way` 1. */
export function chain(leader, count, way = -1) {
  return Array.from({ length: count - 1 }).reduce((all) => [...all, { ...leader, along: nextTo(all[all.length - 1], way) }], [leader]);
}
const coloured = (blocks, colours) => blocks.map((block, i) => ({ ...block, colour: colours[i % colours.length] }));
/** The robot comes closer to what stands on the field: how far away it still is, and how far the wheels have rolled. */
function approach(t, from, seconds, way) {
  const away = from * (1 - ease(t / seconds));
  return { away, left: way * (from - away), right: way * (from - away) };
}
const rollers = (inches) => ({ intake: inches * TURN });
const scraperUp = (t) => ease(t / 0.3);

/** One block after another from the floor to the hood. */
function takeIn(t) {
  const drive = 13, reach = 5.2;
  const count = 3, gap = 7.5;
  const start = (i) => -4 - i * gap;
  const pulled = Array.from({ length: count }, (_, i) => {
    const met = (reach - start(i)) / drive; // the robot rolls up to it, then the front row takes it
    const along = t < met ? start(i) + drive * t : reach + drive * (t - met) + (SPEED - drive) * ran(t, met, 9, 0.12);
    return { along: Math.min(along, QUEUE[i]) };
  });
  const rolled = drive * ran(t, 0, 1.75, 0.2);
  return {
    ...rollers(SPEED * ran(t, 0.1, 3)), scraper: scraperUp(t), left: rolled, right: rolled,
    balls: coloured(pulled, [RED]), mark: t > 1.15 && t < 2.2 ? 'flower' : null,
  };
}

/** All nine into the long goal. The cylinder does nothing here: each block pushes the hood up against its rubber bands,
    and once the last one is past its widest point, they pull the hood down behind it. */
const OUT_START = 0.95, SNAPS = 0.177; // seconds: the hood snaps down that long after the rollers have done their part
// The last block throws the hood up. It drops onto the block within one picture of the film, and sinks behind it in five more
const THROWN = curve([[-0.18, 0], [-0.15, 16], [-0.08, 19], [0, 18.5], [0.034, 0]]);
const LAST_OUT = 43.1;     // the last block is half in the goal when the hood comes down
const PRESSED = curve([[0, 0], [0.034, 0], [0.165, 2.4], [0.21, 4.5]]);
/** `count` blocks go out: how far the first one has come, how far the rollers have pushed it, and what the hood does. */
export function sendOut(t, count, speed = SPEED) {
  const first = Array.from({ length: count - 1 }).reduce((along) => nextTo({ along }), LAST_OUT);
  const seconds = (first - QUEUE[0]) / speed, pressed = t - seconds - SNAPS;
  const pushed = PRESSED(pressed) + 2.2 * (1 - (1 - clamp((pressed - 0.2) / 0.14, 0, 1)) ** 2);
  const inches = speed * ran(t, 0, seconds);
  return { inches, along: QUEUE[0] + inches + pushed, ride: THROWN(pressed) };
}
function longGoal(t) {
  const away = approach(t, 7, 0.75, -1);
  const { inches, along, ride } = sendOut(t - OUT_START, 9);
  return {
    ...rollers(inches), top: inches * TURN, left: away.left, right: away.right, ride,
    balls: coloured(chain({ along }, 9), [RED]),
    field: { name: 'long', away: -away.away },
  };
}

/** Four of the nine into the upper center goal. Three are there already and get pushed along. The hood goes up, the row below
    it turns back and takes the first block down, and the others follow behind it. */
export const DROP = { start: 0.9, next: 0.98, inches: 18.8, room: 0.3 }; // the second block gives way a little while the first passes
const JOINED = ALONG.branch + 1.34; // counted along the way of the others, the first block starts here
export const FOLLOWED = nextTo({ along: JOINED + DROP.inches, to: 'upper' }, -1) - QUEUE[1] + DROP.room;
const GOAL_FIRST = ALONG.branch + 18;
function upperCenter(t) {
  const away = approach(t, 7, 0.75, -1);
  const dropped = SPEED * ran(t, DROP.start, DROP.start + DROP.inches / SPEED);
  const inches = SPEED * ran(t, DROP.next, DROP.next + FOLLOWED / SPEED);
  const inside = [{ along: QUEUE[0] + dropped, to: 'drop' }, ...chain({ along: QUEUE[1] - DROP.room * ease((t - 0.7) / 0.2) + inches, to: 'upper' }, 8)];
  const waiting = chain({ along: Math.max(GOAL_FIRST, JOINED + dropped + 3.35), to: 'upper', away: -away.away * Number(dropped < 1) }, 3, 1);
  return {
    ...rollers(inches), top: -TURN * SPEED * ran(t, DROP.start, 1.95), left: away.left, right: away.right, hood: HOOD_UP(t - 0.7),
    balls: [...coloured(inside, [BLUE]), ...coloured(waiting, [BLUE, RED])], field: { name: 'upper', away: -away.away },
  };
}

/** The floor of the goal is higher than the field, so on the level the front wheels would press an inch into the blocks. The cylinders lift the floating intake,
    and the robot drives in up to the edge of the goal. Then the scraper swings down onto the upper edges of the goal and presses on them: that lifts the front of
    the robot, and the intake with it. Both rows run backwards: the back row pushes seven of the eight blocks out, as many as the goal holds, and the front row
    guides them. Eight, not nine: a ninth would lie under the back row and hold the intake up already, so nobody could see the lift. */
const PUSHED = { blocks: 8, start: 1.6, inches: 26.6 };
const ON_GOAL = { start: 1.2, falls: 0.18, presses: 0.15, meets: 38.2 / SCRAPER.lift, rests: 32.9 / SCRAPER.lift, rise: 1.6, give: 23 };
/** It lands at full speed, and the press ends softly. */
function pressOnGoal(t) {
  const { start, falls, presses, meets, rests, rise, give } = ON_GOAL;
  const fall = clamp((t - start) / falls, 0, 1) ** 2, press = 1 - (1 - clamp((t - start - falls) / presses, 0, 1)) ** 2;
  return { scraper: scraperUp(t) - (1 - meets) * fall - (meets - rests) * press, give: give * fall, rise: rise * press };
}
function lowerCenter(t) {
  const away = approach(t, 10, 0.9, 1);
  const lifted = ease((t - 0.5) / 0.2);
  const inches = SPEED * ran(t, PUSHED.start, PUSHED.start + PUSHED.inches / SPEED);
  return {
    ...rollers(-inches), ...pressOnGoal(t), float: lifted, left: away.left, right: away.right,
    balls: coloured(chain({ along: QUEUE[PUSHED.blocks - 1] - inches, from: 'lower', free: lifted }, PUSHED.blocks, 1), [RED]),
    field: { name: 'lower', away: away.away },
  };
}

/** The scraper swings up and down again while the robot comes, and its plate slides into the tube under the lowest block: the block bends the plate down a little,
    the rubber bands bring it back to a ramp, and the bar comes to rest on the rim. Then all six roll down in one stream. */
export const LOADED = 4.977;      // where the lowest block of a full loader lies on the plate
const RESTING = ballAt({ along: LOADED, from: 'load' }).place;
const ON_FLOOR = BALL - 1.01;
const plateLift = (away) => 7 * clamp((0.64 - away) / 0.42, 0, 1) - 5; // degrees: pressed to the floor, then up on the rim
const share = (lift) => (lift > 0 ? lift / SCRAPER.lift : lift / SCRAPER.press);
export const plateNear = (away) => ({ scraper: share(plateLift(away)), give: 15 * ease((3.05 - away) / 0.25) * ease((away - 0.3) / 1.3) });
function plateAtLoader(t, away) {
  const near = plateNear(away);
  const scraper = curve([[0, 0], [0.27, 1], [0.29, 1], [0.7, near.scraper]])(t);
  return { scraper, give: near.give };
}
function loader(t) {
  const { away, left, right } = approach(t - 0.3, 7, 0.9, 1);
  const plate = plateAtLoader(t, away);
  const inside = load(3).map((along) => ({ along }));
  const inches = SPEED * ran(t, 1.2, 3);
  const down = RESTING[2] - Math.max(ON_FLOOR, onPlate(plateEdges(plate.scraper, plate.give), RESTING[1] + away));
  const stack = chain({ along: Math.min(LOADED + inches, QUEUE[3]), from: 'load' }, 6).map((block) => ({ ...block, away, down: away > 0 ? down : 0 }));
  return {
    ...rollers(SPEED * ran(t, 0.7, 2.5)), ...plate, left, right,
    balls: [...coloured(inside, [BLUE]), ...coloured(stack, [RED, RED, RED, BLUE, BLUE, BLUE])], field: { name: 'loader', away },
  };
}

/** A block of the wrong colour reaches the sensor: the top row stops and turns back for a moment. The block goes out by the
    way to the center goal, over the aligner and onto the floor, and the next one takes its place at the hood. */
const COMING = 9, INSIDE = 9, FALLING = 0.21, ROLLING = 0.09; // inches, inches, seconds, seconds
function thrownOut(t) {
  const fall = clamp(t - INSIDE / SPEED, 0, FALLING), roll = clamp(t - INSIDE / SPEED - FALLING, 0, ROLLING);
  return SPEED * clamp(t, 0, INSIDE / SPEED) + 36 * fall + 95 * fall * fall + 36 * roll - 100 * roll * roll;
}
function sort(t) {
  const start = 0.4, seen = start + COMING / SPEED + 0.1;
  const back = seen + 0.3, on = back + 0.6; // the row turns back, and runs on once the block is out
  const run = Math.min(SPEED * ran(t, start, 9), COMING);
  const rest = SPEED * ran(t, on, on + 0.12);
  const next = Math.min(QUEUE[1] - 0.3 - COMING + run + rest, QUEUE[0]);
  return {
    ...rollers(run + rest), scraper: scraperUp(t),
    top: TURN * (SPEED * ran(t, start, seen) - SPEED * ran(t, back, back + 0.42) + SPEED * ran(t, on, on + 0.3)),
    balls: [{ along: QUEUE[0] - COMING + run + thrownOut(t - back), to: 'out', colour: BLUE }, ...coloured(chain({ along: next }, 5), [RED])],
    lamp: ease((t - seen + 0.1) / 0.05) * (1 - ease((t - on) / 0.1)),
  };
}

// ---- What the page gets

/** A camera: degrees around and above, magnification, and the point it looks at in inches. */
const look = (az, el, zoom, [x, y, z]) => ({ az, el, zoom, dist: HOME_DISTANCE, target: [x * UNIT, y * UNIT, z * UNIT] });

const PLAYS = {
  intake: { at: takeIn, view: look(20, 7, 1.12, [-5, 1.5, 8.2]) },
  long: { at: longGoal, view: look(-14, 11, 0.9, [-5, -8.5, 8.6]) },
  upper: { at: upperCenter, view: look(-16, 11, 0.9, [-5, -8, 8.2]) },
  lower: { at: lowerCenter, view: look(22, 11, 0.82, [-5, 7, 7.4]) },
  loader: { at: loader, view: look(24, 9, 0.9, [-5, 4.4, 9]) },
  sort: { at: sort, view: look(-16, 11, 1.02, [-5, -6.4, 8.6]) },
};

export const SCENES = [
  { id: 'intake', name: 'Take in a block', length: 3.2, text: 'The front rollers pull blocks in, and the flower-shaped wheel behind them grips each one.' },
  { id: 'long', name: 'Long goal', length: 3.4, text: 'Each block pushes the hood up, and rubber bands snap it down behind the last one.' },
  { id: 'upper', name: 'Upper center goal', length: 3, text: 'Air cylinders lift the hood, and the row below it runs backwards to drop the blocks.' },
  { id: 'lower', name: 'Lower center goal', length: 3.2, text: 'The scraper presses on the goal and lifts the front of the robot a little. The intake clears the edge, and the blocks roll in evenly.' },
  { id: 'loader', name: 'Empty a loader', length: 3.4, text: 'The scraper goes down, the robot pushes in, and six blocks roll down its plate.' },
  { id: 'sort', name: 'Sort by colour', length: 3, text: 'When the sensor sees the wrong colour, the top row runs backwards and drops that block.' },
];

// Each block lifts the floating intake in an instant, and the next comes before it is down. So it rises and sinks softly
// around the moments when a block needs room, and stays up while a stream passes.
const FRAME = 1 / 60, SOFT = 0.17, FULL = 0.03; // seconds
const needOf = ({ balls, float = 0 }) => floatFor(balls.map((ball) => ballAt(ball).place), float);
/** For something that gives `balls` and `float` at any time: how far the floating intake is up. */
export function softLift(at) {
  const needs = new Map(); // worked out once for each moment
  const needAt = (frame) => {
    if (!needs.has(frame)) needs.set(frame, needOf(at(frame * FRAME)));
    return needs.get(frame);
  };
  return (seconds) => {
    const first = Math.ceil((seconds - SOFT) / FRAME), last = Math.floor((seconds + SOFT) / FRAME);
    const around = Array.from({ length: last - first + 1 }, (_, i) => first + i);
    return Math.max(...around.map((frame) => needAt(Math.max(0, frame)) * ease((SOFT - Math.abs(frame * FRAME - seconds)) / (SOFT - FULL))));
  };
}
const lifts = Object.fromEntries(Object.entries(PLAYS).map(([id, { at }]) => [id, softLift(at)]));

/** The whole robot at a moment of a scene. The near side of the frame fades first, so the blocks can be seen. */
export function sceneState(id, seconds) {
  return { ...REST, fade: ease(seconds / 0.35), push: lifts[id](seconds), ...PLAYS[id].at(seconds) };
}
export const sceneView = (id) => PLAYS[id].view;

// ---- What the renderer gets

// Where the pieces of the field stand when the robot is at them: x, y, z in inches, turned about z in degrees
const FIELD = {
  long: { parts: ['longSolid', 'longClear'], at: [CHANNEL, -33.032, -1.01], turn: 0 },
  upper: { parts: ['centerSolid', 'centerClear'], at: [CHANNEL, -18.081, -1.01], turn: 0 },
  lower: { parts: ['centerSolid', 'centerClear'], at: [CHANNEL, 14.999, -1.01], turn: 90 },
  loader: { parts: ['loaderSolid', 'loaderClear'], at: [CHANNEL, 8.805, -1.01], turn: 0 },
};
const SENSOR = [-7.6, -5.2, 15.1];
const LIGHT = 0.16;

/** Matrices and the rest of a picture for `draw` in robot-gl.js. */
export function poseOf(given) {
  const state = { ...REST, ...given }, drive = driveOf(state);
  const { at, blocks } = placesOf(state);
  const things = blocks.map((block, i) => ({ part: state.balls[i].colour === BLUE ? 'blue' : 'red', matrix: blockMatrix(block, i, drive) }));
  const piece = state.field && FIELD[state.field.name];
  if (piece) {
    const [x, y, z] = piece.at, c = Math.cos((piece.turn * Math.PI) / 180), s = Math.sin((piece.turn * Math.PI) / 180);
    const matrix = [c, -s, 0, x * UNIT, s, c, 0, (y + state.field.away) * UNIT, 0, 0, 1, z * UNIT];
    piece.parts.forEach((part) => things.push({ part, matrix }));
  }
  return { links: matricesOf(at, drive), things, fade: state.fade, mark: state.mark ?? (state.lamp > 0 ? 'sensor' : null), light: [...SENSOR.map((value) => value * UNIT), LIGHT * state.lamp] };
}

// ---- Moves

export const MOVES = [
  { id: 'scraper', name: 'Scraper', kind: 'switch' }, { id: 'arm', name: 'Arm', kind: 'switch' }, { id: 'hood', name: 'Hood', kind: 'choice', choices: ['Long goal', 'Center goal'] }, { id: 'float', name: 'Floating intake', kind: 'switch' },
  { id: 'intake', name: 'Intake', kind: 'run' }, { id: 'top', name: 'Top rollers', kind: 'run' }, { id: 'drive', name: 'Drive', kind: 'run' },
];
const SLOW = 0.2;          // of the real speed: at 600 turns a minute a wheel only flickers
export const SECONDS = { scraper: 0.4, arm: 0.35, hood: 0.2, float: 0.2 };
const softly = (t, isOn, seconds) => (isOn ? ease(t / seconds) : 1 - ease(t / seconds));

/** Switches and running parts, all usable together. `step` gives the state after so many seconds more. */
export function createMoves() {
  let on = {}, since = {}, hoodFrom = 0, turned = { intake: 0, top: 0, drive: 0 }, speed = { intake: 0, top: 0, drive: 0 };
  const isSettled = (id) => since[id] === undefined || since[id] >= SECONDS[id];
  const placeOf = (id) => {
    if (since[id] === undefined) return 0;
    if (id !== 'hood') return softly(since[id], on[id], SECONDS[id]);
    return on[id] ? hoodFrom + (1 - hoodFrom) * HOOD_UP(since[id]) : hoodFrom * HOOD_DOWN(since[id] * 0.6);
  };
  // Up and down are different curves for the hood, so it starts the other one from where it is. The rest go back the same way
  const startAt = (id) => (isSettled(id) || id === 'hood' ? 0 : SECONDS[id] - since[id]);
  return {
    set(id, isOn) {
      if (Boolean(on[id]) === isOn) return;
      if (id === 'hood') hoodFrom = placeOf(id);
      on = { ...on, [id]: isOn };
      if (id in SECONDS) since = { ...since, [id]: startAt(id) };
    },
    step(seconds) {
      since = Object.fromEntries(Object.entries(since).map(([id, time]) => [id, Math.min(SECONDS[id], time + seconds)]));
      speed = Object.fromEntries(Object.entries(speed).map(([id, now]) => [id, clamp(now + (on[id] ? 1 : -1) * seconds * 5, 0, 1)]));
      turned = Object.fromEntries(Object.entries(turned).map(([id, way]) => [id, way + speed[id] * seconds * SLOW * SPEED * 2]));
      return {
        ...REST,
        ...Object.fromEntries(Object.keys(SECONDS).map((id) => [id, placeOf(id)])),
        intake: (turned.intake * TURN) / 2, top: (turned.top * TURN) / 2, left: turned.drive, right: turned.drive,
      };
    },
    isMoving: () => !Object.keys(since).every(isSettled) || Object.keys(speed).some((id) => on[id] || speed[id] > 0),
  };
}
