// photo-card.js: "About this photo". One dialog for all photos; the facts come from photos.json.
const esc = (text) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);
const place = (x, y) => `style="left:${x}%;top:${y}%"`;
const picture = (file, alt, at) =>
  `<picture><source type="image/avif" srcset="${file}.avif"><img src="${file}.webp" alt="${esc(alt)}"${at ? ` style="object-position:${at}"` : ''}></picture>`;
const names = (marks) => marks.map((mark) => mark.find((part) => part.length > 1)).join(', ');

const tag = ([name, distance, x, y, side = 0]) =>
  `<span class="pcard__tag" data-side="${side}" ${place(x, y)}>${esc(name)}${distance ? `<small>${distance}</small>` : ''}</span>`;
const mark = ([kind, name, x, y, side = 1]) =>
  `<span class="pcard__mark is-${kind}" data-side="${side}" ${place(x, y)}>${esc(name)}</span>`;

const clip = (file, alt, video) =>
  `<video controls muted loop playsinline preload="metadata" poster="${file}.webp" aria-label="${esc(alt)} No sound."><source src="${video}" type="video/mp4"></video>`;
const photo = ({ file, alt, at, tags, video }) => `<div class="pcard__photo">
  ${video ? clip(file, alt, video) : picture(file, tags.length ? `${alt} Named in the photo: ${names(tags)}.` : alt, at)}
  <div aria-hidden="true">${tags.map(tag).join('')}</div></div>`;

const map = ({ file, km, scale, me, marks }) => `<div class="pcard__map">
  ${picture(file, `Map with ${names(marks)}.${me ? ' The blue part is what the camera could see.' : ''}`)}
  <div aria-hidden="true">${marks.map(mark).join('')}${me ? `<i class="pcard__me" ${place(...me)}></i>` : ''}<b class="pcard__north">N</b>
  <span class="pcard__scale" style="width:${(scale / km) * 100}%">${scale} km</span></div>
  <small class="pcard__source">Terrain: open elevation data. Names: © OpenStreetMap</small></div>`;

const isAlbum = window.location.pathname.startsWith('/photos/');
const spot = (osm) => {
  const [lat, lon] = osm.split('/');
  return `<a href="https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=13/${osm}" target="_blank" rel="noopener">Open the spot on a map<span class="vh"> (new tab)</span></a>`;
};

const body = (id, facts, maps) => `<div class="pcard__scroll">
  <div class="pcard__bar"><span class="pcard__label">${facts.label}</span><button class="pcard__close" type="button" aria-label="Close" autofocus><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m3 3 10 10M13 3 3 13"/></svg></button></div>
  <div class="pcard__media">${photo(facts)}${map(maps[facts.map])}</div>
  <div class="pcard__text"><div><h2 id="pcard-title">${esc(facts.title)}</h2>
    <p>${esc(facts.line)} <span class="pcard__credit">${facts.credit}</span></p><p class="pcard__fact"><b>Fun fact</b> ${esc(facts.fact)}</p>
    <p class="pcard__links">${facts.osm ? spot(facts.osm) : ''}${isAlbum ? '' : `<a href="/photos/#${id}">See all photos</a>`}</p></div>
  <dl>${facts.rows.map(([term, value]) => `<dt>${term}</dt><dd>${esc(value)}</dd>`).join('')}</dl></div></div>`;

const loadStyle = () => new Promise((resolve, reject) => {
  const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/assets/css/photo-card.css', onload: resolve, onerror: reject });
  document.head.append(link);
});
const loadFacts = async () => {
  const answer = await fetch('/assets/data/photos.json');
  if (!answer.ok) throw new Error(`photos.json: ${answer.status}`);
  return answer.json();
};

let ready = null;

/** Opens the card of one photo. Closing it returns the focus to `opener`. */
export async function openCard(id, opener) {
  ready ??= Promise.all([loadFacts(), loadStyle()]).catch((error) => { ready = null; throw error; });
  const [{ photos, maps }] = await ready;
  const dialog = document.createElement('dialog');
  dialog.className = 'pcard glass glass--overlay';
  dialog.setAttribute('aria-labelledby', 'pcard-title');
  dialog.innerHTML = body(id, photos[id], maps);
  dialog.addEventListener('click', ({ target }) => {
    if (target === dialog || target.closest('.pcard__close')) dialog.close();
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    opener.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  dialog.showModal();
  const film = dialog.querySelector('video');
  if (film && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    film.muted = true;
    film.play().catch(() => {}); // the controls are there if the browser says no
  }
}
