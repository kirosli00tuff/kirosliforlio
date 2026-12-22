// motion.js: parallax on photo layers. Decoration only.
import { animate, hasFinePointer, prefersReducedMotion } from './frame.js';

const PARALLAX_RANGE = 0.055; // share of the layer height; the CSS leaves 0.06 spare on each side

function initParallax(layers) {
  const visible = new Set();
  const paint = () => {
    const view = window.innerHeight;
    const boxes = [...visible].map((layer) => [layer, layer.getBoundingClientRect()]);
    for (const [layer, box] of boxes) {
      const progress = (view / 2 - (box.top + box.height / 2)) / ((view + box.height) / 2);
      const clamped = Math.max(-1, Math.min(1, progress));
      layer.style.setProperty('--shift', `${(clamped * PARALLAX_RANGE * box.height).toFixed(1)}px`);
    }
    return false;
  };
  const watch = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) visible.add(target);
      else visible.delete(target);
    }
    animate(paint);
  }, { rootMargin: '10% 0px' });
  layers.forEach((layer) => watch.observe(layer));
  window.addEventListener('scroll', () => { if (visible.size > 0) animate(paint); }, { passive: true });
}

export function initMotion() {
  if (prefersReducedMotion()) return;
  if (!hasFinePointer()) return; // phones keep the still photo: less paint under the glass
  const layers = document.querySelectorAll('[data-parallax]');
  if (layers.length > 0 && 'IntersectionObserver' in window) initParallax(layers);
}
