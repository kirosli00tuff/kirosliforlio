// robot-view.js: the camera of the 3D robot. Plain numbers, no page and no WebGL, so it can be tested on its own.
// A view is { az, el, zoom, dist, target }: degrees around and above, magnification, and the point it turns about.
// The numbers of the resting view are those of the pre-rendered frames.
const LENS = 94 / 18;                  // focal length over half the sensor
export const HOME_TARGET = [-1.12, -0.12, 2.46];
export const HOME_DISTANCE = 19.6;
export const MAX_ZOOM = 7;
const HOME_EL = 12;
const AZ_FROM = -4, AZ_TO = 36;
const LOWEST = 2, HIGHEST = 89.9;             // not under the floor, not over the top
const REACH = [2.1, 3, 3.1];                  // how far from the middle the target may go

const rad = (degrees) => (degrees * Math.PI) / 180;
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (from, to, x) => { const t = clamp((x - from) / (to - from), 0, 1); return t * t * (3 - 2 * t); };

/** The focal length of a view. Seen from higher up or from below the robot is longer in the picture, so it is
    drawn a little smaller there and never cut off; at the height of the frames nothing changes. */
function lensOf({ el, zoom }) {
  const height = Math.abs(el);
  return LENS * zoom * (1 - 0.13 * smooth(12, 40, height) * (1 - 0.8 * smooth(62, 90, height)));
}

/** The authored camera at a point of the build, 0 to 1. */
export function homeView(share) {
  return { az: mix(AZ_FROM, AZ_TO, (share + smooth(0, 1, share)) / 2), el: HOME_EL, zoom: 1, dist: HOME_DISTANCE, target: [...HOME_TARGET] };
}

/** Unit vectors of a view: to the right, up, and from the target back to the eye. */
export function axesOf({ az, el }) {
  const [ca, sa, ce, se] = [Math.cos(rad(az)), Math.sin(rad(az)), Math.cos(rad(el)), Math.sin(rad(el))];
  return { right: [-sa, ca, 0], up: [-se * ca, -se * sa, ce], back: [ce * ca, ce * sa, se] };
}

/** The camera matrix (column by column), the eye, and what it takes to get back from a pixel to a place.
    `shift` moves the picture, in clip units. */
export function cameraOf(view, shift = [0, 0]) {
  const { right, up, back } = axesOf(view);
  const eye = view.target.map((x, i) => x + back[i] * view.dist);
  const near = Math.max(0.5, view.dist - 9), far = view.dist + 14, zoom = lensOf(view);
  const dot = (a) => a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2];
  const a = (far + near) / (near - far), b = (2 * far * near) / (near - far);
  const column = (i) => [zoom * right[i] - shift[0] * back[i], zoom * up[i] - shift[1] * back[i], a * back[i], -back[i]];
  const last = [shift[0] * dot(back) - zoom * dot(right), shift[1] * dot(back) - zoom * dot(up), b - a * dot(back), dot(back)];
  // A pixel at (x, y) in clip units looks along x * rays[0] + y * rays[1] + rays[2]; depth z is b / (z + a) along it.
  const toRight = right.map((x) => x / zoom), toUp = up.map((x) => x / zoom);
  const ahead = back.map((x, i) => -x - shift[0] * toRight[i] - shift[1] * toUp[i]);
  return { matrix: new Float32Array([...column(0), ...column(1), ...column(2), ...last]), eye, rays: [...toRight, ...toUp, ...ahead], depth: [a, b] };
}

/** Turned by degrees. A view from below, which only the cube gives, may stay below but not go lower. */
export function turned(view, az, el) {
  return { ...view, az: view.az + az, el: clamp(view.el + el, Math.min(LOWEST, view.el), HIGHEST) };
}

const inReach = (target) => target.map((x, i) => clamp(x, HOME_TARGET[i] - REACH[i], HOME_TARGET[i] + REACH[i]));

/** Moved sideways by a share of half the picture: (1, 0) brings the right edge to the middle. */
export function moved(view, x, y) {
  const { right, up } = axesOf(view);
  const size = view.dist / lensOf(view);
  return { ...view, target: inReach(view.target.map((at, i) => at + (right[i] * x + up[i] * y) * size)) };
}

/** Magnified around the point (x, y) of the picture, which stays where it is. Fully zoomed out is centred again. */
export function zoomed(view, factor, x = 0, y = 0) {
  const zoom = clamp(view.zoom * factor, Math.min(1, view.zoom), MAX_ZOOM); // a scene can start further away
  const keep = 1 - view.zoom / zoom;
  const next = { ...moved(view, x * keep, y * keep), zoom };
  if (zoom >= view.zoom) return next;
  const left = view.zoom > 1 ? (zoom - 1) / (view.zoom - 1) : 0;
  return { ...next, dist: mix(HOME_DISTANCE, next.dist, left), target: next.target.map((at, i) => mix(HOME_TARGET[i], at, left)) };
}

/** The same picture, but turning about the first box that the middle of the picture hits: what you look at stays put. */
export function pivoted(view, boxes) {
  const { back } = axesOf(view);
  const eye = view.target.map((x, i) => x + back[i] * view.dist);
  let best = Infinity;
  for (let box = 0; box < boxes.length; box += 6) {
    let from = 0, to = Infinity;
    for (let i = 0; i < 3; i += 1) {
      const a = (eye[i] - boxes[box + i]) / back[i], b = (eye[i] - boxes[box + i + 3]) / back[i];
      from = Math.max(from, Math.min(a, b));
      to = Math.min(to, Math.max(a, b));
    }
    if (from <= to) best = Math.min(best, from);
  }
  if (!Number.isFinite(best)) return view;
  return { ...view, dist: best, target: eye.map((x, i) => x - back[i] * best) };
}

/** Between two views: the short way round, or all the way when the hand gave more than half a turn. */
export function between(a, b, t, isShort = true) {
  const way = isShort ? ((((b.az - a.az) % 360) + 540) % 360) - 180 : b.az - a.az;
  return {
    az: a.az + way * t,
    el: mix(a.el, b.el, t),
    zoom: a.zoom * (b.zoom / a.zoom) ** t,
    dist: mix(a.dist, b.dist, t),
    target: a.target.map((x, i) => mix(x, b.target[i], t)),
  };
}

/** The whole robot from a direction, such as [0, 1, 0] for the front. */
export function viewFrom([x, y, z]) {
  const flat = Math.hypot(x, y);
  return {
    az: flat < 1e-6 ? 90 : (Math.atan2(y, x) * 180) / Math.PI,
    el: clamp((Math.atan2(z, flat) * 180) / Math.PI, -HIGHEST, HIGHEST),
    zoom: 1, dist: HOME_DISTANCE, target: [...HOME_TARGET],
  };
}
