// Small world maps: where a living species was recorded, or where fossils were found.

import { escape } from '../words.js';

const LAND = 'img/land.svg';

/** Records of living things, drawn by GBIF over our own outline of the land. */
export const recordMap = (tiles, what) => `<div class="world"><img src="${LAND}" alt="${escape(what)}">${tiles.map((url, i) => `<img class="half${i ? ' east' : ''}" src="${escape(url)}" alt="" loading="lazy">`).join('')}</div>`;

/** Points at [longitude, latitude]. */
export const pointMap = (places, what) => `<div class="world"><img src="${LAND}" alt="${escape(what)}"><svg viewBox="-180 -90 360 180" aria-hidden="true">${places.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${(-y).toFixed(1)}" r="2.6"/>`).join('')}</svg></div>`;
