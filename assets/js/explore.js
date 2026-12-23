// explore.js: turn, zoom and move the robot by hand. The controls are here; the 3D model and the code that draws it
// load on first use. Until then, and wherever 3D cannot run, the frames of assembly.js stay as they are.
// work.js lets the parts move: it hands over one state for each frame through `robot`.
import { animate, hasFinePointer, prefersReducedMotion } from './frame.js';
import { build } from './assembly.js';
import { axesOf, between, clamp, homeView, moved, pivoted, turned, viewFrom, zoomed } from './robot-view.js';

const MODEL = '/assets/model/robot.bin';
const FIELD = '/assets/model/field.bin'; // the blocks, the goals and the loader, for the scenes
const GROUND = [0xef, 0xf4, 0xf8].map((part) => part / 255); // the background of .assembly
const RATIO = 2;            // canvas pixels for each CSS pixel, on every screen: smooth edges while turning
const MAX_PIXELS = 1500;
const LEAST_MEMORY = 3;     // GB
const TURN = 230;           // degrees for a drag across the whole stage
const CUBE_TURN = 1.1;      // degrees for each pixel of a drag on the cube
const KEY_TURN = 15;
const STEP_ZOOM = 1.5;
const ZOOMED = 1.02;
const SWING = 520;          // ms from one side to another
const FADE = 220;           // ms: the first picture lies still on its frame until it has faded in (200 in explore.css)
const PACE = { drag: 45, step: 90, catchUp: 160, glide: 200 }; // ms: how quickly the view follows
const SLOW = 36;            // ms a frame; slower than this and the moving picture gets coarser
const COARSEST = 0.55;
const TOO_SLOW = 300;       // ms a frame, three times in a row while it gets ready: no graphics chip, so the frames stay
const AIM = { far: 14, near: 8 }; // ms for a full picture that needs no coarser one; near costs about twice as much
const FIRST_PARTS = 0.03;   // share of the build from which there is something to turn
const TOUCH_START = 7, MOUSE_START = 3; // px before a press becomes a drag

// The six sides: where each points, and which way its writing runs (right and down) in the model
const SIDES = [
  ['Front', 'the front', [0, 1, 0], [-1, 0, 0], [0, 0, -1]],
  ['Back', 'the back', [0, -1, 0], [1, 0, 0], [0, 0, -1]],
  ['Left', 'the left', [-1, 0, 0], [0, -1, 0], [0, 0, -1]],
  ['Right', 'the right', [1, 0, 0], [0, 1, 0], [0, 0, -1]],
  ['Top', 'the top', [0, 0, 1], [-1, 0, 0], [0, 1, 0]],
  ['Bottom', 'the bottom', [0, 0, -1], [-1, 0, 0], [0, -1, 0]],
];
const AWAY = 0.07; // a side that is turned this little toward the eye is hidden by perspective
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const ICONS = { in: 'M8 3.5v9M3.5 8h9', out: 'M3.5 8h9', reset: 'M3.6 6.2A4.8 4.8 0 1 1 3.2 8.6M3.4 3.2v3.1h3.1' };

/** For work.js. `canShow` is null until it is known whether this browser can draw the robot; then `onReady` is called,
    and again if 3D fails later. `onRelease` is called when the 3D view lets its memory go. */
const refuse = () => Promise.reject(new Error('the 3D view is not there'));
export const robot = {
  canShow: null, isShown: false, onReady: null, onRelease: null,
  start: refuse, show: () => {}, aim: () => {},
};
const settle = (canShow) => { robot.canShow = canShow; robot.onReady?.(); };

/** `aria` holds names without the prefix: { label: 'Zoom in' }. */
function element(tag, className, props = {}, aria = {}) {
  const made = Object.assign(document.createElement(tag), { className, ...props });
  Object.entries(aria).forEach(([name, value]) => made.setAttribute(`aria-${name}`, value));
  return made;
}

function canExplore() {
  if (navigator.connection?.saveData || navigator.deviceMemory < LEAST_MEMORY) return false;
  if (!('DecompressionStream' in window) || !('ResizeObserver' in window)) return false;
  const probe = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  probe?.getExtension('WEBGL_lose_context')?.loseContext();
  return Boolean(probe);
}

/** A model file, unpacked by a worker. */
async function unpack(path) {
  const worker = new Worker('/assets/js/robot-model.js', { type: 'module' });
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data.model));
      worker.onerror = () => reject(new Error('the worker did not start'));
      worker.postMessage(new URL(path, window.location.href).href);
    });
  } finally {
    worker.terminate();
  }
}

/** The cube at the top right. `onPick` gets the direction of the side, edge or corner that was pressed. */
function createCube(onPick) {
  const box = element('div', 'cube');
  const zoneOf = (event) => {
    const { offsetX, offsetY, currentTarget } = event;
    return [offsetX / currentTarget.offsetWidth, offsetY / currentTarget.offsetHeight].map((at) => (at < 0.27 ? -1 : Number(at > 0.73)));
  };
  const faces = SIDES.map(([name, from, out, right, down]) => {
    const face = element('button', 'cube__face', { type: 'button', textContent: name }, { label: `View from ${from}` });
    face.dataset.name = name;
    face.addEventListener('click', (event) => {
      const [x, y] = event.detail === 0 || !hasFinePointer() ? [0, 0] : zoneOf(event); // a key or a finger: the side itself
      onPick(out.map((at, i) => at + right[i] * x + down[i] * y));
    });
    face.addEventListener('pointermove', (event) => {
      const [x, y] = zoneOf(event);
      face.style.setProperty('--x', x);
      face.style.setProperty('--y', y);
      face.classList.toggle('is-wide', x === 0);
      face.classList.toggle('is-high', y === 0);
    });
    box.append(face);
    return { face, axes: [right, down, out] };
  });
  box.addEventListener('focusin', ({ target }) => { box.dataset.focus = target.dataset.name ?? ''; });
  return {
    box,
    /** Every side gets its whole place in space by itself, so nothing depends on nested 3D in the browser. */
    turnTo(view) {
      const { right, up, back } = axesOf(view);
      const seen = (axis) => [dot(axis, right), -dot(axis, up), dot(axis, back)];
      for (const { face, axes } of faces) {
        const columns = axes.map(seen);
        face.style.transform = `matrix3d(${columns.map((column) => column.map((x) => x.toFixed(4)).join()).join(',0,')},0,0,0,0,1) translateZ(calc(var(--cube) / 2))`;
        face.classList.toggle('is-away', columns[2][2] < AWAY);
      }
    },
  };
}

function initExplore(stage) {
  const off = new AbortController();
  const { signal } = off;
  const on = (target, type, handler, options = {}) => target.addEventListener(type, handler, { signal, ...options });
  let view = homeView(build.share);
  let goal = view;
  let pace = PACE.step;
  let swing = null;        // { from, to, start }; without `to` it goes home
  let isOwn = false;       // the visitor has a view of their own; otherwise the camera follows the build
  let isOn = false;        // the 3D view was asked for
  let shown = false;       // and is on the screen
  let canvas = null, renderer = null, loading = null, solid = [];
  let ticket = 0;          // goes up when a load is let go
  let stillUntil = 0;      // the time at which the first picture has faded in
  let pose = null;         // where the moving parts are; null at rest
  let lastPose = null;     // the one in the picture before
  let scenes = null;       // robot-scenes.js, once a scene or a move is wanted
  let ground = null;       // robot-field.js, once a run on the field is wanted
  let waiting = [];        // who waits for the 3D view: [resolve, reject]
  let isBehind = false;    // the picture still has to catch up with what was done while it loaded
  const quality = { far: 1, near: 1 }; // zoomed in, the robot fills the picture and takes longer to draw
  let lastTime = 0, slowness = 0, lastReady = 0, slowTimes = 0;

  // ---------- Loading and letting go ----------

  /** The view without a hand on it. */
  const homeNow = () => pose?.view ?? homeView(build.share);

  const load = () => {
    const mine = ticket;
    loading ??= (async () => {
      const [{ createRenderer }, model] = await Promise.all([import('./robot-gl.js'), unpack(MODEL)]);
      if (mine !== ticket) return;
      const picture = element('canvas', 'explore__canvas', {}, { hidden: true });
      const made = await createRenderer(picture, model, { ground: GROUND, isSmall: !hasFinePointer() });
      if (mine !== ticket) { made.release(); return; }
      [canvas, renderer] = [picture, made];
      solid = Array.from({ length: model.boxes.length / 6 }, (_, part) => ({
        box: model.boxes.slice(part * 6, part * 6 + 6), from: model.flies[part] + model.fly / 2,
      }));
      canvas.addEventListener('webglcontextlost', onLost);
      stage.prepend(canvas);
      fit();
      animate(isOn ? step : prepare);
    })().catch((error) => { if (mine === ticket) turnOff(error); });
    return loading;
  };

  /** Back to the frames, with the memory given back. The controls stay, and the next touch loads it again. */
  const release = () => {
    ticket += 1;
    canvas?.removeEventListener('webglcontextlost', onLost);
    canvas?.remove();
    renderer?.release();
    [canvas, renderer, loading, swing, pose, lastPose, fielded] = [null, null, null, null, null, null, null];
    robot.isShown = false;
    waiting.forEach(([, reject]) => reject(new Error('the 3D view was let go')));
    waiting = [];
    robot.onRelease?.();
    [isOn, isOwn, shown, isBehind, lastReady] = [false, false, false, false, 0];
    hint.classList.add('is-used');
    build.isCovered = false;
    build.redraw?.();
    view = homeView(build.share);
    goal = view;
    cube.turnTo(view);
    stage.classList.remove('is-loading', 'is-explored', 'is-zoomed');
  };

  /** 3D does not work here after all: today's frames, without the controls. */
  function turnOff(error) {
    console.warn('explore.js: showing the frames only', error);
    release();
    off.abort();
    away.disconnect();
    sizes.disconnect();
    build.onChange = null;
    [cube.box, tools, hint, help].forEach((part) => part.remove());
    stage.classList.remove('can-explore', 'is-grabbed', 'is-bare');
    ['tabindex', 'role', 'aria-label', 'aria-describedby'].forEach((name) => stage.removeAttribute(name));
    settle(false);
  }

  function onLost(event) {
    event.preventDefault();
    turnOff(new Error('the graphics context was lost'));
  }

  // ---------- Drawing ----------

  const measure = (time, range) => {
    slowness = slowness * 0.8 + time * 0.2;
    if (slowness < SLOW || quality[range] === COARSEST) return;
    quality[range] = Math.max(COARSEST, quality[range] - 0.15);
    slowness = SLOW / 2;
  };

  const fit = () => renderer.resize(Math.min(MAX_PIXELS, Math.round(stage.clientWidth * RATIO)));

  /** A bit of the work before the first picture. Returns true when there is none left. */
  const getReady = () => {
    if (renderer.isReady(build.share)) return true;
    const now = performance.now();
    slowTimes = lastReady && now - lastReady > TOO_SLOW ? slowTimes + 1 : 0;
    lastReady = now;
    if (slowTimes < 3) renderer.prepare(build.share);
    else turnOff(new Error('this device is too slow for it'));
    return false;
  };
  const prepare = () => Boolean(renderer) && !isOn && !getReady(); // once it is on, `step` goes on with it

  const step = () => {
    if (!renderer || !isOn) return false;
    if (!shown) {
      if (!getReady()) return true;
      Object.keys(AIM).forEach((range) => { quality[range] = clamp(Math.sqrt(AIM[range] / renderer.cost), COARSEST, 1); });
    }
    const now = performance.now();
    const time = now - lastTime;
    lastTime = now;
    const home = homeNow();
    if (!shown) stillUntil = prefersReducedMotion() ? now : now + FADE;
    const isFading = !shown || now < stillUntil;
    if (isFading) view = home; // the first picture is the frame that it covers
    else if (swing) {
      swing.start ??= now;
      const t = prefersReducedMotion() ? 1 : clamp((now - swing.start) / SWING, 0, 1);
      view = between(swing.from, swing.to ?? home, t * t * (3 - 2 * t));
      if (t === 1) {
        goal = swing.to ?? home;
        view = goal;
        isOwn = Boolean(swing.to);
        swing = null;
      }
    } else if (isOwn) {
      const left = Math.abs(goal.az - view.az) + Math.abs(goal.el - view.el) + 40 * Math.abs(goal.zoom / view.zoom - 1)
        + 40 * Math.hypot(...goal.target.map((x, i) => x - view.target[i]));
      view = left < 0.02 || prefersReducedMotion() ? goal : between(view, goal, 1 - Math.exp(-Math.min(time, 50) / pace), false);
    } else {
      view = home;
      goal = home;
    }
    const isMoving = isFading || Boolean(swing) || (isOwn && view !== goal);
    const range = view.zoom > 1.5 ? 'near' : 'far';
    if ((isMoving || pose !== lastPose) && time < 200) measure(time, range);
    lastPose = pose;
    fit();
    const isBetter = renderer.draw(pose?.view ? ground.fromRobot(view, pose.place) : view, build.share, quality[range], pose);
    turnCube(isFading);
    stage.classList.toggle('is-zoomed', view.zoom > ZOOMED);
    if (!shown) {
      shown = true;
      robot.isShown = true;
      waiting.forEach(([resolve]) => resolve());
      waiting = [];
      stage.classList.remove('is-loading');
      stage.classList.add('is-explored');
      hint.classList.add('is-used');
      if (pace < PACE.catchUp) pace = PACE.catchUp;
      // The frame below stops only when the 3D view has faded in over it
      window.setTimeout(() => { build.isCovered = isOn; }, 300);
    }
    return isMoving || isBetter;
  };
  const run = () => {
    if (isOn && !shown) turnCube(true);
    if (renderer) animate(step);
  };

  /** The cube answers at once, also while the model loads: it shows where the robot is going to be. */
  function turnCube(isFading) {
    const next = swing ? swing.to ?? homeNow() : goal;
    if (!isFading && Math.abs(next.az - view.az) + Math.abs(next.el - view.el) < 1) isBehind = false;
    cube.turnTo(isBehind ? next : view);
  }

  /** A hand on a robot that still runs on holds it where it is. */
  const stopGlide = () => { if (shown && pace === PACE.glide) goal = view; };

  /** Every control starts here: the 3D view is wanted now. */
  const begin = (nextPace) => {
    if (!isOn) {
      [isOn, isBehind] = [true, true];
      const isWaiting = !renderer?.isReady(build.share);
      stage.classList.toggle('is-loading', isWaiting);
      hint.classList.toggle('is-used', !isWaiting);
      if (isWaiting) hint.textContent = 'Loading 3D…';
      goal = homeNow();
      load();
    }
    if (swing) [goal, swing] = [shown ? view : swing.to ?? homeNow(), null];
    stopGlide();
    if (!isOwn) { isOwn = true; goal = shown ? view : goal; }
    pace = nextPace;
    run();
  };
  const swingTo = (to) => {
    if (!to && !isOwn) return;
    begin(PACE.step);
    swing = { from: shown ? view : homeNow(), to };
    run();
  };
  const zoomBy = (factor, at = [0, 0], nextPace = PACE.step) => {
    begin(nextPace);
    goal = zoomed(goal, factor, ...at);
  };

  // ---------- For work.js ----------

  const isWide = window.matchMedia('(min-width: 60rem)'); // the read-out of a run lies over the picture, see auto.css
  let fielded = null;      // the second model, asked for once
  const addField = async () => {
    const mine = ticket;
    const added = await unpack(FIELD);
    if (mine === ticket) renderer.addField(added);
  };
  Object.assign(robot, {
    /** The 3D view with the finished robot. A scene also needs the goals and the loader. */
    async start(isScene) { // 'field' for a run on the whole field
      const mine = ticket;
      [scenes] = await Promise.all([import('./robot-scenes.js'), robot.isShown ? null : new Promise((resolve, reject) => {
        const wasOwn = isOwn;
        waiting = [...waiting, [resolve, reject]];
        begin(PACE.step);
        isOwn = wasOwn; // nobody has turned the robot yet, so the camera goes on following the build
      })]);
      if (!isScene) return;
      fielded ??= addField().catch((error) => {
        if (mine === ticket) fielded = null; // the next press asks for it again
        throw error;
      });
      await fielded;
      if (isScene !== 'field') return;
      [ground] = await Promise.all([import('./robot-field.js'), renderer.openField()]);
    },
    show(state) {
      const before = pose?.view;
      if (state?.run) pose = ground.poseOf(state, stage.clientWidth, isWide.matches);
      else pose = state && scenes ? scenes.poseOf(state) : null;
      if (before?.az !== pose?.view?.az) { // to the field, back, or to another run: no way leads there
        view = homeNow();
        [goal, swing, isOwn] = [view, null, false];
      } else if (before && isOwn) {        // the angle is the visitor's, and the camera goes on with the robot
        const along = (one) => ({ ...one, target: one.target.map((x, i) => x + pose.view.target[i] - before.target[i]) });
        [view, goal] = [along(view), view === goal ? null : along(goal)];
        goal ??= view;
      }
      run();
    },
    aim(to) { if (isOn) swingTo(to); },
  });

  // ---------- Controls ----------

  const cube = createCube((direction) => swingTo(viewFrom(direction)));
  const tools = element('div', 'explore__tools');
  const actions = [['in', 'Zoom in', () => zoomBy(STEP_ZOOM)], ['out', 'Zoom out', () => zoomBy(1 / STEP_ZOOM)], ['reset', 'Reset view', () => swingTo(null)]];
  for (const [icon, label, action] of actions) {
    const button = element('button', 'explore__tool', { type: 'button', title: label }, { label });
    button.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[icon]}"/></svg>`;
    on(button, 'click', action);
    tools.append(button);
  }
  const hint = element('p', 'explore__hint', { textContent: 'Drag to turn, + to zoom' }, { hidden: true });
  const help = element('p', 'explore__help', { id: 'explore-help', textContent: 'Arrow keys turn the robot, plus and minus zoom, 0 resets the view.' });

  /** A point of the page as a point of the picture: -1 to 1, with up as plus. */
  const pointOf = ({ clientX, clientY }) => {
    const { left, top, width, height } = stage.getBoundingClientRect();
    return [((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2];
  };
  const turnBy = (dx, dy, isCube) => {
    const degrees = isCube ? CUBE_TURN : TURN / stage.clientWidth / Math.sqrt(goal.zoom);
    goal = turned(goal, -dx * degrees, dy * degrees);
  };

  const pointers = new Map();
  let drag = null; // { kind: 'turn' | 'move' | 'pinch', isCube, trail }
  let wasDragged = false;

  const startDrag = (event, kind, isCube) => {
    begin(PACE.drag);
    if (kind === 'turn' && goal.zoom > 1.2 && !pose?.view) { // turn about what is in the middle of the picture
      const boxes = solid.filter(({ from }) => build.share > from).flatMap(({ box }) => [...box]);
      view = pivoted(view, boxes);
      goal = pivoted(goal, boxes);
    }
    drag = { kind, isCube, trail: [] };
    wasDragged = true;
    stage.classList.add('is-grabbed');
    for (const id of pointers.keys()) stage.setPointerCapture(id);
  };

  on(stage, 'pointerdown', (event) => {
    if (event.button === 1 || tools.contains(event.target)) return;
    wasDragged = false;
    if (isOwn && !swing) stopGlide();
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, fromX: event.clientX, fromY: event.clientY });
    if (pointers.size === 2) startDrag(event, 'pinch', false);
  });

  on(stage, 'pointermove', (event) => {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    if (event.pointerType !== 'touch' && event.buttons === 0) { endDrag(event); return; } // let go outside the window
    if (!drag) {
      const [far, high] = [Math.abs(event.clientX - pointer.fromX), Math.abs(event.clientY - pointer.fromY)];
      const isTouch = event.pointerType === 'touch';
      // A finger that goes up or down scrolls the page: the browser takes it and cancels the pointer
      if (isTouch ? far < TOUCH_START || far < high : Math.hypot(far, high) < MOUSE_START) return;
      const isMove = (event.shiftKey || event.buttons === 2) && goal.zoom > ZOOMED; // the whole robot stays in its place
      startDrag(event, isMove ? 'move' : 'turn', cube.box.contains(event.target));
    }
    const [dx, dy] = [event.clientX - pointer.x, event.clientY - pointer.y];
    if (drag.kind === 'pinch') {
      const spread = () => { const [a, b] = [...pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
      const before = spread();
      Object.assign(pointer, { x: event.clientX, y: event.clientY });
      const [a, b] = [...pointers.values()];
      goal = zoomed(goal, spread() / before, ...pointOf({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }));
      turnBy(dx / 2, dy / 2, false);
    } else {
      Object.assign(pointer, { x: event.clientX, y: event.clientY });
      if (drag.kind === 'move') goal = moved(goal, (-2 * dx) / stage.clientWidth, (2 * dy) / stage.clientWidth);
      else turnBy(dx, dy, drag.isCube);
      drag.trail = [...drag.trail.filter(({ at }) => event.timeStamp - at < 80), { at: event.timeStamp, dx, dy }];
    }
    run();
  });

  const endDrag = (event) => {
    if (!pointers.delete(event.pointerId) || !drag) return;
    if (drag.kind === 'pinch' && pointers.size === 1) { // one finger left: it goes on turning
      drag = { kind: 'turn', isCube: false, trail: [] };
      return;
    }
    const { kind, isCube, trail } = drag;
    drag = null;
    stage.classList.remove('is-grabbed');
    const time = event.timeStamp - (trail[0]?.at ?? event.timeStamp);
    if (kind !== 'turn' || time < 10 || prefersReducedMotion() || event.timeStamp - trail.at(-1).at > 50) return;
    const sum = (key) => (trail.reduce((all, part) => all + part[key], 0) / time) * PACE.glide;
    pace = PACE.glide; // it keeps the speed of the hand and runs out
    turnBy(sum('dx'), sum('dy'), isCube);
    run();
  };
  on(stage, 'pointerup', endDrag);
  on(stage, 'pointercancel', endDrag);
  on(stage, 'click', (event) => { // the end of a drag is not a press of the cube
    if (wasDragged && event.detail > 0 && !tools.contains(event.target)) event.stopPropagation();
  }, { capture: true });
  on(stage, 'touchmove', (event) => { if (event.cancelable && (drag || event.touches.length > 1)) event.preventDefault(); }, { passive: false });
  // Only the keyboard puts the focus here: after a drag with the mouse, the arrow keys go on scrolling the page
  on(stage, 'mousedown', (event) => { if (event.button === 0 && !event.target.closest('button')) event.preventDefault(); });
  on(stage, 'dragstart', (event) => event.preventDefault());
  on(stage, 'contextmenu', (event) => event.preventDefault()); // the right button moves the view

  on(stage, 'dblclick', (event) => { if (!event.target.closest('button')) zoomBy(2, pointOf(event)); });
  on(stage, 'wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return; // a plain wheel scrolls the page
    event.preventDefault();
    zoomBy(Math.exp(clamp(event.deltaY * (event.deltaMode ? 16 : 1), -30, 30) * -0.012), pointOf(event), PACE.drag);
  }, { passive: false });
  // Safari reports a trackpad pinch as a gesture
  let lastScale = 1;
  on(stage, 'gesturestart', (event) => { event.preventDefault(); lastScale = 1; });
  on(stage, 'gesturechange', (event) => {
    event.preventDefault();
    if (pointers.size > 0) return;
    zoomBy(event.scale / lastScale, pointOf(event), PACE.drag);
    lastScale = event.scale;
  });

  const keys = {
    ArrowLeft: () => turnKey(KEY_TURN, 0), ArrowRight: () => turnKey(-KEY_TURN, 0),
    ArrowUp: () => turnKey(0, KEY_TURN), ArrowDown: () => turnKey(0, -KEY_TURN),
    '+': () => zoomBy(STEP_ZOOM), '=': () => zoomBy(STEP_ZOOM), '-': () => zoomBy(1 / STEP_ZOOM), _: () => zoomBy(1 / STEP_ZOOM),
    0: () => swingTo(null), Home: () => swingTo(null),
  };
  function turnKey(az, el) { begin(PACE.step); goal = turned(goal, az, el); }
  on(stage, 'keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    keys[event.key]();
  });
  on(stage, 'pointerenter', (event) => { if (event.pointerType === 'mouse') load(); }); // ready before the first drag

  on(window, 'pagehide', () => { if (loading) release(); });

  // ---------- Start ----------

  Object.entries({ tabindex: 0, role: 'group', 'aria-label': '3D view of the robot', 'aria-describedby': help.id })
    .forEach(([name, value]) => stage.setAttribute(name, value));
  stage.append(cube.box, tools, hint, help);
  stage.classList.add('can-explore');
  build.onChange = () => {
    stage.classList.toggle('is-bare', build.share < FIRST_PARTS && !isOn);
    if (isOn) run();
    else cube.turnTo(homeView(build.share));
  };
  build.onChange();
  settle(true);
  const sizes = new ResizeObserver(() => { if (shown) run(); });
  sizes.observe(stage);
  const away = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting && loading) release();
  }, { rootMargin: '100% 0px' });
  away.observe(stage);
}

const stage = document.querySelector('.assembly__stage');
if (stage) {
  // Asking for WebGL takes a moment, so it waits until the stage is near, or until a scene is pressed before that
  const ask = () => {
    near.disconnect();
    robot.start = refuse;
    if (canExplore()) initExplore(stage);
    else settle(false);
  };
  const near = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) ask(); }, { rootMargin: '50% 0px' });
  robot.start = (isScene) => { ask(); return robot.start(isScene); };
  near.observe(stage);
}
