// photos.js: the Contact photo of this visit, and the "Learn more" buttons. The card itself loads on first use.

/* One of these three sits behind Contact. The files start with /assets/img/photos/<id>-. */
const CONTACT = [
  { id: 'sugarloaf-2810', focus: '50% 62%', caption: 'North from Sugarloaf.' },
  { id: 'wedge-2474', focus: '50% 52%', caption: 'Rainbow Mountain from camp.' },
  { id: 'garibaldi-3248', focus: '50% 40%', caption: 'Mount Garibaldi in the morning.' },
];
const WIDTHS = [640, 1280, 2400];
const KEY = 'contact-photo';

/** Storage can be blocked. Then every page picks its own photo. */
function stored(area, value) {
  try {
    if (value) window[area].setItem(KEY, value);
    return window[area].getItem(KEY);
  } catch {
    return null;
  }
}

/** The same photo for the whole visit, and another one than last time. */
function pickPhoto() {
  const current = CONTACT.find(({ id }) => id === stored('sessionStorage'));
  if (current) return current;
  const others = CONTACT.filter(({ id }) => id !== stored('localStorage'));
  const next = others[Math.floor(Math.random() * others.length)];
  stored('sessionStorage', next.id);
  stored('localStorage', next.id);
  return next;
}

/** The page holds its photo in a noscript element, so only the picked one is ever downloaded. */
function initContact() {
  const photo = document.querySelector('.contact .photo[data-rotates]');
  if (!photo) return;
  const { id, focus, caption } = pickPhoto();
  const files = (type) => WIDTHS.map((width) => `/assets/img/photos/${id}-${width}.${type} ${width}w`).join(', ');
  photo.innerHTML = `<picture><source type="image/avif" sizes="100vw" srcset="${files('avif')}"><img src="/assets/img/photos/${id}-1280.webp" srcset="${files('webp')}" sizes="100vw" width="2400" height="1800" alt="" loading="lazy" style="--focus: ${focus}"></picture>`;
  const shot = document.querySelector('.contact .shot');
  shot.querySelector('.shot__text').firstChild.data = `${caption} `;
  shot.querySelector('[data-card]').dataset.card = id;
}

let card = null;
const loadCard = () => {
  card ??= import('./photo-card.js').catch((error) => { card = null; throw error; });
  return card;
};

function initCards() {
  document.addEventListener('click', async ({ target }) => {
    const button = target.closest?.('[data-card]');
    if (!button || button.getAttribute('aria-busy')) return;
    button.setAttribute('aria-busy', 'true');
    try {
      const { openCard } = await loadCard();
      await openCard(button.dataset.card, button);
    } catch (error) {
      console.error('photos.js: the card did not open', error);
      window.location.href = `/photos/#${button.dataset.card}`;
    } finally {
      button.removeAttribute('aria-busy');
    }
  });
  // A pointer on its way to the button starts the download
  document.addEventListener('pointerover', ({ target }) => { if (target.closest?.('[data-card]')) loadCard().catch(() => {}); }, { passive: true });
}

export function initPhotos() {
  initContact();
  initCards();
}
