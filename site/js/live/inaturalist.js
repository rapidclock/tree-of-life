// Photos from iNaturalist. Its people choose the photos that show a species best.

import { ask, license, safe } from './ask.js';

/** Up to `most` photos with an open license. `id` comes from Wikidata, and `names` guard against a wrong one. */
export async function photos(id, names, most = 6) {
  const taxon = (await ask(`https://api.inaturalist.org/v1/taxa/${encodeURIComponent(id)}`))?.results?.[0];
  if (!taxon || !names.includes(taxon.name)) return [];
  return (taxon.taxon_photos || []).filter(({ taxon: shown }) => !shown || names.some(n => shown.name === n || shown.name.startsWith(`${n} `))).map(({ photo }) => {
    const terms = license(photo.license_code), url = safe(photo.large_url || photo.medium_url);
    return terms && url && { url, page: `https://www.inaturalist.org/photos/${+photo.id}`, from: 'iNaturalist', author: photo.attribution_name || '', license: terms, says: '' };
  }).filter(Boolean).slice(0, most);
}
