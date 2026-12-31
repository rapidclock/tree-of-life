// Silhouettes from PhyloPic, for organisms without a picture.

import { ask, license, safe } from './ask.js';

/** The silhouette of the first of these groups that has one, with the name of what it shows. `ids`: the organism, then the groups around it. */
export async function silhouette(ids, fossil) {
  const place = fossil ? 'paleobiodb.org/txn' : 'opentreeoflife.org/taxonomy';
  const picture = (await ask(`https://api.phylopic.org/resolve/${place}?objectIDs=${ids.slice(0, 60).join(',')}&embed_primaryImage=true`))?._embedded?.primaryImage, links = picture?._links;
  const terms = license(links?.license?.href), url = safe(links?.vectorFile?.href || links?.rasterFiles?.[0]?.href);
  if (!url || !terms) return null;
  return { url, page: `https://www.phylopic.org/images/${picture.uuid}`, from: 'PhyloPic', author: picture.attribution || links.contributor?.title || '', license: terms, says: '', shows: links.specificNode?.title || '', drawn: true };
}
