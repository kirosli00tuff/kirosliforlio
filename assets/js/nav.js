// nav.js: Projects menu, phone sheet, gliding highlight.
import { prefersReducedMotion } from './frame.js';

const HOVER_CLOSE_MS = 180;
const PILL_MS = 340;
const EASE = 'cubic-bezier(0.22, 0.75, 0.25, 1)';

function initMenu(item) {
  const button = item.querySelector('[data-menu-button]');
  const menu = item.querySelector('.nav__menu');
  if (!button || !menu) return;
  const links = [...menu.querySelectorAll('a')];
  let timer = 0;

  const isOpen = () => menu.classList.contains('is-open');
  const set = (open) => {
    clearTimeout(timer);
    menu.classList.toggle('is-open', open);
    button.setAttribute('aria-expanded', String(open));
  };
  const closeAndReturn = () => { set(false); button.focus(); };

  // A mouse opens it by hovering, so a mouse click on the open menu must not close it again.
  let openedByHover = false;
  item.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'mouse') return;
    if (!isOpen()) openedByHover = true;
    set(true);
  });
  item.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'mouse') return;
    openedByHover = false;
    timer = setTimeout(() => set(false), HOVER_CLOSE_MS);
  });
  button.addEventListener('click', () => {
    if (openedByHover) { openedByHover = false; return; }
    set(!isOpen());
  });
  item.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !item.contains(event.relatedTarget)) set(false);
  });
  item.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isOpen()) { event.preventDefault(); closeAndReturn(); return; }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (!isOpen()) set(true);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const from = links.indexOf(document.activeElement);
    const next = from === -1 && step === -1 ? links.length - 1 : (from + step + links.length) % links.length;
    links[next].focus();
  });
  document.addEventListener('pointerdown', (event) => {
    if (isOpen() && !item.contains(event.target)) set(false);
  });
}

function initPill(list) {
  const links = [...list.querySelectorAll('.nav__link')];
  const resting = list.querySelector('.nav__link.is-current');
  const pill = document.createElement('span');
  pill.className = 'nav__pill';
  pill.setAttribute('aria-hidden', 'true');
  pill.hidden = true;
  list.prepend(pill);
  list.classList.add('has-pill');

  const moveTo = (link, glide = true) => {
    if (!link) { pill.hidden = true; return; }
    const from = pill.hidden ? null : pill.getBoundingClientRect();
    const listBox = list.getBoundingClientRect();
    const box = link.getBoundingClientRect();
    if (box.width === 0) return;
    const x = box.left - listBox.left;
    pill.hidden = false;
    pill.getAnimations().forEach((animation) => animation.cancel());
    pill.style.width = `${box.width}px`;
    pill.style.transform = `translateX(${x}px)`;
    if (!from || !glide || prefersReducedMotion()) return;
    pill.animate(
      [
        { transform: `translateX(${from.left - listBox.left}px) scaleX(${from.width / box.width})` },
        { transform: `translateX(${x}px) scaleX(1)` },
      ],
      { duration: PILL_MS, easing: EASE },
    );
  };

  for (const link of links) {
    link.addEventListener('pointerenter', () => moveTo(link));
    link.addEventListener('focus', () => moveTo(link));
  }
  list.addEventListener('pointerleave', () => moveTo(resting));
  list.addEventListener('focusout', (event) => {
    if (!list.contains(event.relatedTarget)) moveTo(resting);
  });
  const settle = () => moveTo(resting, false);
  settle();
  window.addEventListener('resize', settle, { passive: true });
  if (document.fonts) document.fonts.ready.then(settle);
}

function initSheet(header) {
  const toggle = header.querySelector('[data-sheet-button]');
  const sheet = header.querySelector('.sheet');
  if (!toggle || !sheet) return;
  const outside = [...document.querySelectorAll('main, footer, .skip')];
  const scrim = document.createElement('div');
  scrim.className = 'sheet-scrim';
  document.body.append(scrim);

  const isOpen = () => sheet.classList.contains('is-open');
  const set = (open) => {
    sheet.classList.toggle('is-open', open);
    scrim.classList.toggle('is-open', open);
    document.documentElement.classList.toggle('is-locked', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Close' : 'Menu';
    for (const element of outside) element.inert = open;
  };

  toggle.addEventListener('click', () => set(!isOpen()));
  scrim.addEventListener('click', () => set(false));
  sheet.addEventListener('click', (event) => { if (event.target.closest('a')) set(false); });
  header.addEventListener('keydown', (event) => {
    if (!isOpen()) return;
    if (event.key === 'Escape') { event.preventDefault(); set(false); toggle.focus(); return; }
    if (event.key !== 'Tab') return;
    // Closing before the browser moves focus lets Tab land on the page as usual.
    const links = [...sheet.querySelectorAll('a')];
    const leavesEnd = !event.shiftKey && document.activeElement === links[links.length - 1];
    const leavesStart = event.shiftKey && document.activeElement === toggle;
    if (leavesEnd || leavesStart) set(false);
  });
  window.matchMedia('(min-width: 44rem)').addEventListener('change', (event) => {
    if (event.matches && isOpen()) set(false);
  });
}

export function initNav() {
  const header = document.querySelector('.nav');
  if (!header) return;
  header.querySelectorAll('.nav__item').forEach(initMenu);
  const list = header.querySelector('.nav__list');
  if (list) initPill(list);
  initSheet(header);
}
