// work.js: "See it work", the panel beside the finished robot. A scene plays, or the visitor moves the parts.
// The movement itself (robot-scenes.js) and the 3D view load with the first press.
import { animate, prefersReducedMotion } from './frame.js';
import { build } from './assembly.js';
import { robot } from './explore.js';

const STILLS = '/assets/img/robot/work/';
const NO_3D = 'This browser cannot show the 3D view';
const FAILED = 'This did not load. Press it again, or reload the page.';
const HOLD = 350;           // ms: a longer press on a run button turns the part only while it lasts
const LONGEST_FRAME = 0.1;  // s: a stall or a hidden tab does not skip ahead
const STEPS = 6;            // parts of a scene with reduced motion
const JUMP = 10;            // s, enough for every switch to reach its end at once
const NUDGE = 0.2;          // s of turning for one press with reduced motion
const NEARLY = 0.01;        // s
const UP = 0.7;             // from here on a part counts as up: a scraper that rests on the lower goal (0.42) is down

function initWork(panel, stage) {
  const find = (selector) => panel.querySelector(selector);
  const chips = [...panel.querySelectorAll('[data-scene]')];
  const parts = [...panel.querySelectorAll('[data-move]')];
  const center = find('[data-move="hood"]'); // the hood is a choice of two: this one, or the long goal at rest
  const long = find('[data-rest="hood"]');
  const switches = parts.filter((part) => part === center || part.hasAttribute('aria-checked'));
  const [row, line, play, slider, swap, back, close, watch, runBox] =
    ['.work__chips', '.work__line', '[data-play]', 'input', '[data-swap]', '[data-back]', '[data-close]', '[data-watch]', '[data-auto]'].map(find);
  const prompt = line.textContent;
  const note = stage.querySelector('.work__note');
  let kit = null;         // robot-scenes.js
  let auto = null;        // auto.js, the autonomous run
  let making = null;      // asked for once
  let misses = 0;         // a browser keeps an import that failed, so the next try has another address
  let scene = null;       // the scene on the screen, or
  let moves = null;       // the parts that the visitor moves
  let own = [];           // the parts that were on before the scenes
  let time = 0;           // s in the scene
  let isPlaying = false;
  let lastFrame = 0;
  let ticket = 0;         // goes up with every press that loads: only the last one starts
  let waiting = null;     // the button that waits for the 3D view
  const held = new Map(); // for each run button that is down: { wasOn, since }
  let stills = null;

  // ---------- What the panel shows ----------

  const stateOf = (part) => (part.hasAttribute('aria-checked') ? 'aria-checked' : 'aria-pressed');
  const isOn = (part) => part.getAttribute(stateOf(part)) === 'true';
  const mark = (part, on) => {
    part.setAttribute(stateOf(part), on);
    if (part === center) long.setAttribute('aria-pressed', !on);
  };
  /** In a scene the switches show what the robot does. */
  const follow = (state) => switches.forEach((part) => {
    const on = state[part.dataset.move] > UP;
    if (on !== isOn(part)) mark(part, on);
  });
  const isAtEnd = () => Boolean(scene) && time > scene.length - NEARLY;

  /** Only what a press brings is read out; going back to the start is silent. */
  const say = (text, isSpoken = true) => {
    line.setAttribute('aria-live', isSpoken ? 'polite' : 'off');
    line.textContent = text;
  };
  const wait = (button) => {
    waiting?.classList.remove('is-waiting');
    button?.classList.add('is-waiting');
    waiting = button;
  };
  /** The note in the picture, and in a scene soft sides: a goal is longer than the picture. */
  const setAtPlay = (isAtPlay, isScene = false) => {
    stage.classList.toggle('is-at-play', isScene);
    note.hidden = !isAtPlay;
  };
  const setHas3d = (has) => panel.classList.toggle('no-3d', !has);

  const showPlayer = () => {
    const [first, again] = prefersReducedMotion() ? ['Next step', 'Start over'] : ['Play', 'Play again'];
    const name = isPlaying ? 'Pause' : isAtEnd() ? again : first;
    if (play.textContent !== name) play.textContent = name;
    play.dataset.state = isPlaying ? 'playing' : 'paused';
    slider.value = time;
    // A slider with the focus would be read out again and again while it runs
    if (isPlaying && document.activeElement === slider) return;
    slider.setAttribute('aria-valuetext', `${time.toFixed(1)} of ${(scene?.length ?? 0).toFixed(1)} seconds`);
  };

  /** Nothing plays, nothing is pressed. */
  const rest = () => {
    [scene, moves, time, isPlaying] = [null, null, 0, false];
    held.clear();
    wait(null);
    auto?.close();
    stills?.remove();
    stills = null;
    [...chips, ...parts].forEach((button) => mark(button, false));
    [play.disabled, slider.disabled, close.hidden] = [true, true, true];
    setAtPlay(false);
    showPlayer();
  };
  const goHome = () => {
    rest();
    say(panel.classList.contains('no-3d') ? 'Pick a scene.' : prompt, false);
  };
  const leave = () => {
    ticket += 1;
    const wasScene = Boolean(scene) || Boolean(auto?.isOpen);
    const wasMoved = wasScene || moves;
    if (wasMoved || waiting || stills) goHome();
    if (!wasMoved || !robot.isShown) return;
    robot.show(null);
    if (wasScene) robot.aim(null);
  };

  // ---------- Playing ----------

  const seek = (seconds) => {
    time = Math.min(Math.max(seconds, 0), scene.length);
    if (isAtEnd()) [time, isPlaying] = [scene.length, false];
    const state = kit.sceneState(scene.id, time);
    robot.show(state);
    follow(state);
    showPlayer();
  };

  const frame = () => {
    const now = performance.now();
    const passed = Math.min((now - lastFrame) / 1000, LONGEST_FRAME);
    lastFrame = now;
    if (isPlaying) seek(time + passed);
    if (scene || !moves) return isPlaying;
    robot.show(moves.step(passed));
    return moves.isMoving();
  };
  const run = () => {
    lastFrame = performance.now();
    animate(frame);
  };

  const begin = (next) => {
    scene = next;
    slider.max = next.length;
    // Rounded down, or the last step would lie behind the end
    slider.step = prefersReducedMotion() ? Math.floor((next.length / STEPS) * 1e4) / 1e4 : 0.05;
    [play.disabled, slider.disabled] = [false, false];
    setAtPlay(true, true);
    robot.aim(kit.sceneView(next.id));
    isPlaying = !prefersReducedMotion();
    seek(0);
    if (isPlaying) run();
  };

  // ---------- Loading ----------

  /** Loads what is missing, then calls `then(has3d, isLate)`. Nothing happens when something else was pressed
      meanwhile, or when explore.js took the 3D view back because the visitor went away. */
  const load = async (button, then) => {
    ticket += 1;
    const mine = ticket;
    const isLate = () => mine !== ticket;
    const { scene: id } = button.dataset;
    const needs = button === watch ? 'field' : Boolean(id);
    wait(button);
    try {
      kit ??= await import('./robot-scenes.js');
      if (button === watch) auto = await makeAuto();
      if (isLate()) return;
      const next = kit.SCENES.find((one) => one.id === id);
      if (next) say(next.text);
      const has3d = robot.canShow !== false && await robot.start(needs).then(() => true, (error) => {
        if (robot.canShow && waiting && !isLate()) throw error; // the 3D view is there, only a file is missing
        console.warn('work.js: no 3D view', error);
        return false;
      });
      if (isLate() || (!waiting && robot.canShow !== false)) return;
      setHas3d(has3d);
      await then(has3d, next, isLate);
      if (!isLate()) wait(null);
    } catch (error) {
      if (isLate()) return;
      console.warn('work.js:', error);
      rest();
      if (robot.isShown) robot.show(null);
      showScenes();
      say(FAILED);
    }
  };

  const showStills = async ({ id, name, text }, isLate) => {
    const picture = Object.assign(new Image(1200, 1200), { className: 'work__stills', src: `${STILLS}${id}.avif`, alt: `${name}, in four stills. ${text}` });
    await picture.decode();
    if (isLate()) return;
    stills = picture;
    stage.append(picture);
    setAtPlay(true);
    if (line.textContent !== text) say(text); // a 3D view that fails has put another line there
    line.append(document.createElement('br'), `${NO_3D}, so here are four stills.`);
    close.hidden = false;
  };

  const pick = (chip) => {
    if (!chips.some(isOn)) own = parts.filter((part) => isOn(part) && !held.has(part));
    rest();
    mark(chip, true);
    row.scrollTo({ left: chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
    load(chip, (has3d, next, isLate) => {
      if (has3d) return begin(next);
      mark(chip, true); // a 3D view that fails puts the panel at rest first
      return showStills(next, isLate);
    });
  };

  const makeAuto = () => {
    making ??= import(`./auto.js${misses ? `?${misses}` : ''}`)
      .then(({ createAuto }) => createAuto(runBox, stage, { failed: FAILED, no3d: `${NO_3D}, so here are four stills and the steps.` }))
      .catch((error) => {
        [making, misses] = [null, misses + 1];
        throw error;
      });
    return making;
  };

  /** The autonomous run takes the place of the whole panel. A scene that plays ends first. */
  const openRun = () => {
    leave();
    load(watch, async (has3d) => {
      await auto.open(has3d);
      const { activeElement } = document;
      if (auto.isOpen && (activeElement === watch || activeElement === document.body)) focusOn(has3d ? '[data-auto-play]' : '[data-auto-close]');
    });
  };
  const focusOn = (selector) => find(selector).focus({ preventScroll: true });

  // ---------- Moving the parts ----------

  /** `isNudge`: reduced motion, a run button turns its part a little and stops. */
  const apply = (part, isNudge) => {
    const { move: id } = part.dataset;
    moves.set(id, isNudge || isOn(part));
    if (!prefersReducedMotion()) {
      run();
      return;
    }
    robot.show(moves.step(isNudge ? NUDGE : JUMP));
    if (isNudge) moves.set(id, false);
  };

  /** Puts one part in its other state. A scene ends with that, and the visitor's own setting comes back. */
  const move = (part, on, isNudge = false) => {
    if (scene) robot.aim(null); // from the view of a scene back to the whole robot
    if (chips.some(isOn)) {
      goHome();
      own.forEach((other) => mark(other, true));
    }
    mark(part, on);
    if (moves) {
      apply(part, isNudge);
      return;
    }
    load(part, (has3d) => {
      if (!has3d) {
        goHome();
        showScenes();
        say(`${NO_3D}.`);
        return;
      }
      moves = kit.createMoves();
      setAtPlay(true);
      parts.filter((other) => other === part || isOn(other)).forEach((other) => apply(other, isNudge && other === part));
    });
  };

  const press = (part) => {
    if (held.has(part) || prefersReducedMotion()) return;
    const hold = { wasOn: isOn(part), since: performance.now() };
    if (!hold.wasOn) move(part, true); // this can end a scene, which lets go of everything
    held.set(part, hold);
  };
  const letGo = (part, isCancelled) => {
    if (!held.has(part)) return;
    const { wasOn, since } = held.get(part);
    held.delete(part);
    const on = performance.now() - since < HOLD && wasOn === isCancelled;
    if (on !== isOn(part)) move(part, on);
  };

  const initRun = (part) => {
    const on = (types, handler) => types.forEach((type) => part.addEventListener(type, handler));
    on(['pointerdown'], ({ button, pointerId }) => {
      if (button !== 0) return;
      part.setPointerCapture(pointerId);
      press(part);
    });
    on(['pointerup'], () => letGo(part, false));
    on(['pointercancel', 'blur'], () => letGo(part, true));
    on(['contextmenu'], (event) => event.preventDefault());
    on(['keydown', 'keyup'], (event) => {
      if (![' ', 'Enter'].includes(event.key) || prefersReducedMotion()) return;
      event.preventDefault();
      if (event.type === 'keyup') letGo(part, false);
      else if (!event.repeat) press(part);
    });
    // A pointer or a key was handled above; this is a screen reader, or reduced motion
    on(['click'], ({ detail }) => {
      if (prefersReducedMotion()) move(part, false, true);
      else if (detail === 0) move(part, !isOn(part));
    });
  };

  function showMoves(isOpen) {
    panel.classList.toggle('is-moving-parts', isOpen);
    swap.setAttribute('aria-expanded', isOpen);
  }

  /** The moves have to go: the scenes come back, and the focus does not get lost. */
  function showScenes() {
    const { activeElement } = document;
    showMoves(false);
    const isGone = !activeElement?.offsetParent || getComputedStyle(activeElement).visibility === 'hidden';
    if (isGone && panel.contains(activeElement)) chips[0].focus({ preventScroll: true });
  }

  // ---------- Controls ----------

  chips.forEach((chip) => chip.addEventListener('click', () => pick(chip)));
  parts.forEach((part) => {
    if (part === center) return;
    if (part.hasAttribute('aria-pressed')) initRun(part);
    else part.addEventListener('click', () => move(part, !isOn(part)));
  });
  center.addEventListener('click', () => move(center, true));
  long.addEventListener('click', () => move(center, false));
  play.addEventListener('click', () => {
    const isStill = prefersReducedMotion();
    isPlaying = !isPlaying && !isStill;
    seek(isAtEnd() ? 0 : time + (isStill ? scene.length / STEPS : 0));
    if (isPlaying) run();
  });
  slider.addEventListener('input', () => {
    isPlaying = false;
    seek(Number(slider.value));
  });
  close.addEventListener('click', () => {
    const chip = chips.find(isOn);
    leave();
    chip?.focus({ preventScroll: true });
  });
  watch.addEventListener('click', openRun);
  find('[data-auto-close]').addEventListener('click', () => { leave(); focusOn('[data-watch]'); });
  // Each of the two takes the place of the other, and the focus with it
  swap.addEventListener('click', () => { showMoves(true); back.focus({ preventScroll: true }); });
  back.addEventListener('click', () => { showMoves(false); swap.focus({ preventScroll: true }); });

  // ---------- Coming and going ----------

  panel.addEventListener('focusin', () => build.toWork?.()); // the Tab key gets here before the scroll does
  build.onWork = (isAtWork) => { if (!isAtWork) leave(); };
  robot.onReady = () => {
    if (robot.canShow === null) return;
    setHas3d(robot.canShow);
    if (!robot.canShow) showScenes();
    if (!robot.canShow && !waiting && !stills) goHome(); // while a scene waits, `load` goes on with the stills
  };
  robot.onRelease = () => { if (!stills) goHome(); };
  new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) return;
    if (auto?.isOpen) auto.pause(); // its panel can be longer than the screen, so the reader may still be there
    else leave();
  }).observe(stage);
  window.addEventListener('pagehide', leave);
  goHome();
  robot.onReady();
}

const panel = document.querySelector('[data-work]');
const stage = document.querySelector('.assembly__stage');
if (panel && stage) {
  try {
    initWork(panel, stage);
  } catch (error) {
    panel.remove();
    console.warn('work.js: without the panel', error);
  }
}
