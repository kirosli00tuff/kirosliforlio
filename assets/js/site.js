// site.js: entry point. Each feature is optional and leaves the page readable if it fails.
import { initNav } from './nav.js';
import { initGlass } from './glass.js';
import { initMotion } from './motion.js';
import { initDetails } from './details.js';
import { initPhotos } from './photos.js';

const features = [initNav, initPhotos, initGlass, initMotion, initDetails];

for (const init of features) {
  try {
    init();
  } catch (error) {
    // The page works without this feature; report it and carry on with the rest.
    console.error(`site.js: ${init.name} did not start`, error);
  }
}
