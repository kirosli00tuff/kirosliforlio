// glass.js: the light that follows the pointer, and the outer band with its refraction lens.
import { animate, createEased, hasFinePointer, prefersReducedMotion, prefersSolid } from './frame.js';

/* ---------- Pointer light ---------- */

function initLight(glass) {
  const light = document.createElement('span');
  light.className = 'glass__light';
  light.setAttribute('aria-hidden', 'true');
  glass.append(light);

  const x = createEased(0);
  const y = createEased(0);
  let box = null;

  const paint = () => {
    const movesX = x.step();
    const movesY = y.step();
    light.style.setProperty('--lx', `${x.value.toFixed(1)}px`);
    light.style.setProperty('--ly', `${y.value.toFixed(1)}px`);
    return movesX || movesY;
  };
  const aim = (event) => {
    x.to(event.clientX - box.left);
    y.to(event.clientY - box.top);
    animate(paint);
  };

  glass.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'mouse') return;
    box = glass.getBoundingClientRect();
    x.jump(event.clientX - box.left);
    y.jump(event.clientY - box.top);
    light.classList.add('is-on');
    animate(paint);
  }, { passive: true });
  glass.addEventListener('pointermove', (event) => { if (box) aim(event); }, { passive: true });
  glass.addEventListener('pointerleave', () => { box = null; light.classList.remove('is-on'); }, { passive: true });
  window.addEventListener('scroll', () => { if (box) box = glass.getBoundingClientRect(); }, { passive: true });
}

/* ---------- Lens ----------
   A displacement map drawn to the size of the element. Red moves the sample left or right, green
   up or down, 128 means "stay". Near the rim each pixel samples the photo further inside, the way
   a rounded glass edge bends what is behind it; past the bezel nothing moves. */

const SVG_NS = 'http://www.w3.org/2000/svg';
const NEUTRAL = 128;
const BEND = 0.8; // how far the rim displaces the photo, in bezel widths
const LENS_MIN_WIDTH = 704; // px, the same 44rem breakpoint as the CSS

/* Safari accepts backdrop-filter: url() in @supports but draws nothing with it, and Firefox does
   not draw it either. No CSS test tells them apart, so ask for the engine that does draw it. */
function drawsLens() {
  const brands = navigator.userAgentData?.brands ?? [];
  return brands.some(({ brand }) => brand === 'Chromium') && CSS.supports('backdrop-filter', 'url(#lens)');
}

/** Distance to the rim (positive inside) and the inward direction, for a rounded rectangle. */
function rimAt(px, py, width, height, radius) {
  const cx = px - width / 2;
  const cy = py - height / 2;
  const qx = Math.abs(cx) - (width / 2 - radius);
  const qy = Math.abs(cy) - (height / 2 - radius);
  if (qx > 0 && qy > 0) {
    const length = Math.hypot(qx, qy) || 1;
    return { depth: radius - length, nx: -Math.sign(cx) * (qx / length), ny: -Math.sign(cy) * (qy / length) };
  }
  if (qx > qy) return { depth: radius - qx, nx: -Math.sign(cx), ny: 0 };
  return { depth: radius - qy, nx: 0, ny: -Math.sign(cy) };
}

function drawMap(width, height, radius, bezel) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const image = context.createImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const { depth, nx, ny } = rimAt(x + 0.5, y + 0.5, width, height, radius);
      const t = Math.min(1, Math.max(0, depth / bezel));
      const bend = (1 - t) ** 2.2;
      const i = (y * width + x) * 4;
      image.data[i] = NEUTRAL + nx * bend * 127;
      image.data[i + 1] = NEUTRAL + ny * bend * 127;
      image.data[i + 2] = NEUTRAL;
      image.data[i + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}

function svg(name, attributes) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

function buildFilter(id, width, height, radius, bezel, bend) {
  const filter = svg('filter', {
    id, x: 0, y: 0, width, height, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse',
    'color-interpolation-filters': 'sRGB',
  });
  filter.append(
    svg('feImage', { href: drawMap(width, height, radius, bezel), x: 0, y: 0, width, height, result: 'map', preserveAspectRatio: 'none' }),
    svg('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: bend * 2, xChannelSelector: 'R', yChannelSelector: 'G' }),
  );
  return filter;
}

function initLens(glass, edge, index, defs) {
  const id = `lens-${index}`;
  const bezel = Number(glass.dataset.lens) || 20;
  let size = '';
  const update = () => {
    const width = Math.round(glass.offsetWidth);
    const height = Math.round(glass.offsetHeight);
    const wide = window.innerWidth >= LENS_MIN_WIDTH;
    edge.classList.toggle('has-lens', wide && width > 0);
    if (!wide || width === 0 || size === `${width}x${height}`) return;
    size = `${width}x${height}`;
    const radius = Math.min(parseFloat(getComputedStyle(glass).borderTopLeftRadius) || 0, height / 2);
    defs.querySelector(`#${id}`)?.remove();
    defs.append(buildFilter(id, width, height, radius, Math.min(bezel, height / 2), bezel * BEND));
    edge.style.setProperty('--g-lens', `url(#${id})`);
  };
  new ResizeObserver(update).observe(glass);
}

/** The outer band, in every engine. The lens on top of it is Chromium only. */
function addEdge(glass) {
  const edge = document.createElement('span');
  edge.className = 'glass__edge';
  edge.setAttribute('aria-hidden', 'true');
  glass.append(edge);
  glass.classList.add('has-edge');
  return edge;
}

export function initGlass() {
  if (prefersSolid()) return;
  if (hasFinePointer() && !prefersReducedMotion()) document.querySelectorAll('[data-light]').forEach(initLight);
  // Phones get one filter per panel: the body runs to the rim, and scrolling stays cheap
  if (window.innerWidth < LENS_MIN_WIDTH) return;
  const targets = [...document.querySelectorAll('[data-lens]')];
  const edges = targets.map(addEdge);
  if (targets.length === 0 || !drawsLens()) return;
  const defs = svg('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' });
  document.body.append(defs);
  targets.forEach((glass, index) => initLens(glass, edges[index], index, defs));
}
