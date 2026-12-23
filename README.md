# kirosliforlio

My portfolio. Static pages with hand-written HTML, CSS and JavaScript. There is no build step and no library.

## Photos

Photos by Kiros unless the caption says otherwise. That covers the Home video too.

- I took the video on Home and the photos marked "Photo by Kiros".
- A friend took the photos marked "Photo by a friend".
- The maps are drawn from open elevation data. The names on them come from OpenStreetMap, © OpenStreetMap contributors.

Where things are:

- `assets/data/photos.json` holds the facts of every photo card: title, date, spot, direction, fun fact and the names on the photo and the map.
- `assets/js/photo-card.js` and `assets/css/photo-card.css` draw the card. They load when someone presses "Learn more" for the first time.
- `assets/js/photos.js` picks the photo behind Contact, once per visit.
- `photos/index.html` is the album.

The published photo and map files carry no camera or position data. A card shows a position only where I chose to give one.

## Moving pictures

Two pages have a picture that runs with the scroll and then has controls. Everything in them is made up, and the pictures say so.

- `assets/js/stage.js` and `assets/css/stage.css` hold what both share: the pinning, the canvas and the still picture when something fails.
- PropExperiment: `luck.js` draws and `luck-engine.js` does the maths.
- AiTrader: `rain.js` draws and `rain-engine.js` does the maths. The spread and the crowding come from the public AiTrader repository.
- `assets/img/stage/` has the still pictures for browsers without script.
