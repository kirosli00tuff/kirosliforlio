// frame.js: one shared requestAnimationFrame loop, and the media queries every module needs.

const tasks = new Set();
let running = false;

function tick() {
  for (const task of [...tasks]) {
    if (!task()) tasks.delete(task);
  }
  running = tasks.size > 0;
  if (running) requestAnimationFrame(tick);
}

/** Runs `task` once a frame until it returns false. Adding a task twice has no effect. */
export function animate(task) {
  tasks.add(task);
  if (running) return;
  running = true;
  requestAnimationFrame(tick);
}

const matches = (query) => window.matchMedia(query).matches;

export const prefersReducedMotion = () => matches('(prefers-reduced-motion: reduce)');
export const hasFinePointer = () => matches('(hover: hover) and (pointer: fine)');
export const prefersSolid = () =>
  matches('(prefers-reduced-transparency: reduce)') || matches('(forced-colors: active)');

const REST = 0.05;

/** Eases one number toward a target. step() returns true while it still moves. */
export function createEased(initial, rate = 0.16) {
  let value = initial;
  let target = initial;
  return {
    get value() { return value; },
    to(next) { target = next; },
    jump(next) { value = next; target = next; },
    step() {
      value += (target - value) * rate;
      if (Math.abs(target - value) > REST) return true;
      value = target;
      return false;
    },
  };
}
