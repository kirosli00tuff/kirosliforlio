// details.js: a link to something inside a closed <details> opens it, and print shows everything.

function reveal(hash) {
  if (hash.length < 2) return;
  const target = document.getElementById(decodeURIComponent(hash.slice(1)));
  if (!target) return;
  let opened = false;
  for (let node = target.closest('details'); node; node = node.parentElement?.closest('details')) {
    if (!node.open) { node.open = true; opened = true; }
  }
  if (opened) requestAnimationFrame(() => target.scrollIntoView());
}

export function initDetails() {
  if (!document.querySelector('details')) return;
  reveal(window.location.hash);
  window.addEventListener('hashchange', () => reveal(window.location.hash));
  // A second click on the same link changes no hash, so listen for the click too.
  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href^="#"]');
    if (link) reveal(link.hash);
  });

  let openedForPrint = [];
  window.addEventListener('beforeprint', () => {
    openedForPrint = [...document.querySelectorAll('details:not([open])')];
    for (const details of openedForPrint) details.open = true;
  });
  window.addEventListener('afterprint', () => {
    for (const details of openedForPrint) details.open = false;
    openedForPrint = [];
  });
}
