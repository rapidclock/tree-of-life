// Where fossils were found, from the Paleobiology Database.

import { ask } from './ask.js';

const MOST = 1000;
/** The country of a find. Ascension, Saint Helena and Tristan da Cunha share the code SH there, but are far apart. */
const land = ({ cc2, lat }) => (cc2 !== 'SH' ? cc2 : +lat > -12 ? 'AC' : +lat < -30 ? 'TA' : cc2);

/** { places: [[longitude, latitude], …], finds, countries, more } */
export async function finds(id) {
  const j = await ask(`https://paleobiodb.org/data1.2/occs/list.json?taxon_id=${+id}&show=coords,loc&limit=${MOST}`), records = j?.records || [], spots = new Map();
  for (const r of records) {
    const [x, y] = [+r.lng, +r.lat];
    if (r.lng != null && Number.isFinite(x) && Number.isFinite(y)) spots.set(`${x.toFixed(1)} ${y.toFixed(1)}`, [x, y]);
  }
  return { places: [...spots.values()], finds: records.length, countries: [...new Set(records.map(land).filter(Boolean))], more: records.length === MOST };
}
