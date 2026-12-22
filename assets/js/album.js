// album.js: /photos/ only. Arrows, keys, the strip, and the current photo. The row itself scrolls without this file.
import { prefersReducedMotion } from './frame.js';

const SETTLE_MS = 140; // no scroll event for this long: the row has come to rest

function initAlbum(album) {
  const frame = album.querySelector('.album__window');
  const slides = [...album.querySelectorAll('.slide')];
  const links = [...album.querySelectorAll('.strip a')];
  const steps = [...album.querySelectorAll('[data-step]')];
  const counter = album.querySelector('[data-now]');
  let current = -1;
  let goal = -1; // the photo a button or key is moving to
  let timer = 0;

  const indexOf = (id) => slides.findIndex((slide) => slide.id === id);
  const target = (slide) => slide.offsetLeft - (frame.clientWidth - slide.offsetWidth) / 2;

  function show(index) {
    if (index === current) return;
    current = index;
    slides.forEach((slide, i) => slide.classList.toggle('is-current', i === index));
    links.forEach((link, i) => (i === index ? link.setAttribute('aria-current', 'true') : link.removeAttribute('aria-current')));
    counter.textContent = index + 1;
    for (const button of steps) button.disabled = !slides[index + Number(button.dataset.step)];
    // The neighbours load before they are asked for
    for (const near of [slides[index - 1], slides[index], slides[index + 1]]) if (near) near.querySelector('img').loading = 'eager';
  }

  /** The photo under the middle of the row, or the nearest one. The ends count as first and last: they cannot reach the middle. */
  function nearest() {
    if (frame.scrollLeft < 2) return 0;
    if (frame.scrollLeft > frame.scrollWidth - frame.clientWidth - 2) return slides.length - 1;
    const middle = frame.scrollLeft + frame.clientWidth / 2;
    const distances = slides.map((slide) => Math.max(slide.offsetLeft - middle, middle - slide.offsetLeft - slide.offsetWidth, 0));
    return distances.indexOf(Math.min(...distances));
  }

  function rest() {
    show(goal === -1 ? nearest() : goal);
    goal = -1;
    history.replaceState(history.state, '', `#${slides[current].id}`);
  }

  function goTo(index, behavior = prefersReducedMotion() ? 'instant' : 'smooth') {
    if (!slides[index]) return;
    goal = index;
    show(index);
    frame.scrollTo({ left: target(slides[index]), behavior });
    clearTimeout(timer);
    timer = setTimeout(rest, SETTLE_MS * 2);
  }

  /** From the strip the small photo grows into the large one. */
  function growTo(index, link) {
    const small = link.querySelector('img');
    const large = slides[index].querySelector('img');
    if (!document.startViewTransition || prefersReducedMotion() || index === current) { goTo(index); return; }
    small.style.viewTransitionName = 'album-photo';
    const change = document.startViewTransition(async () => {
      small.style.viewTransitionName = '';
      large.style.viewTransitionName = 'album-photo';
      goTo(index, 'instant');
      await Promise.race([large.decode().catch(() => {}), new Promise((resolve) => { setTimeout(resolve, 700); })]);
    });
    change.finished.finally(() => { large.style.viewTransitionName = ''; });
  }

  frame.addEventListener('scroll', () => {
    if (goal === -1) show(nearest());
    clearTimeout(timer);
    timer = setTimeout(rest, SETTLE_MS);
  }, { passive: true });

  // A visitor who takes over while the row moves decides where it stops
  for (const type of ['pointerdown', 'wheel']) frame.addEventListener(type, () => { goal = -1; }, { passive: true });

  for (const button of steps) {
    button.addEventListener('click', () => goTo((goal === -1 ? current : goal) + Number(button.dataset.step)));
  }
  links.forEach((link, i) => link.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    growTo(i, link);
  }));
  slides.forEach((slide, i) => slide.querySelector('picture').addEventListener('click', () => {
    if (i === current) slide.querySelector('[data-card]').click();
    else goTo(i);
  }));

  document.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || document.querySelector('dialog[open], .is-open')) return;
    const to = { ArrowLeft: current - 1, ArrowRight: current + 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    goTo(to);
  });
  window.addEventListener('hashchange', () => { const index = indexOf(location.hash.slice(1)); if (index !== -1) goTo(index, 'instant'); });
  window.addEventListener('resize', () => goTo(current, 'instant'));

  album.classList.add('is-live');
  const asked = indexOf(location.hash.slice(1));
  if (asked > 0) goTo(asked, 'instant');
  else show(nearest());
}

const album = document.querySelector('[data-album]');
if (album) initAlbum(album);
