// robot-place.js: places on the field, in inches from its middle: x to the blue side, y up. Heading 0 looks along y, 90 along x.
import { MIDDLE, apply } from './robot-motion.js';

const RAD = Math.PI / 180, FLOOR = -1.01; // the floor in the robot's drawing
export const LONG_GOALS = [[0, 47], [0, -47]], LOADERS = [[67.5, 47], [67.5, -47], [-67.5, 47], [-67.5, -47]];
export const LONG_END = 24.4, CENTER_END = 11.3;  // from the middle of a goal
export const AT_LOADER = 11.1;           // from a loader to the robot's middle
export const TIP = -4.074;                // the side of the arm that pushes blocks

export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const ahead = ({ x, y, heading }, way) => ({ x: x + way * Math.sin(heading * RAD), y: y + way * Math.cos(heading * RAD), heading });

/** For a robot that stands at a place: from its drawing to the field, and back. */
export function onField({ x, y, heading }) {
  const c = Math.cos(heading * RAD), s = Math.sin(heading * RAD), [mx, my] = MIDDLE;
  return [c, s, 0, x - c * mx - s * my, -s, c, 0, y + s * mx - c * my, 0, 0, 1, -FLOOR];
}
export function inRobot({ x, y, heading }) {
  const c = Math.cos(heading * RAD), s = Math.sin(heading * RAD), [mx, my] = MIDDLE;
  return [c, -s, 0, mx - c * x + s * y, s, c, 0, my - s * x - c * y, 0, 0, 1, FLOOR];
}
export const toField = (pose, point) => apply(onField(pose), point);
export const toRobot = (pose, point) => apply(inRobot(pose), point);
