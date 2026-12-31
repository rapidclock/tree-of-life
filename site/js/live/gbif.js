// GBIF, the Global Biodiversity Information Facility: who named a species, how endangered it is, where it was recorded, and photos of finds.

import { ask, license, query, safe } from './ask.js';
import { md5 } from './md5.js';

const LIST = '7ddf754f-d193-4cc9-b351-99906754a03b';          // the Catalogue of Life, as GBIF uses it. Keys belong to this list
const API = 'https://api.gbif.org';
/** Only these say something about the risk. NE, "not evaluated", is not an answer. */
export const RISK = {
  EX: 'Extinct', EW: 'Extinct in the wild', CR: 'Critically endangered', EN: 'Endangered', VU: 'Vulnerable', NT: 'Near threatened', LC: 'Least concern', DD: 'Too little is known to tell',
};

const match = (name, kingdom) => ask(`${API}/v2/species/match?${query({ scientificName: name, ...(kingdom && { kingdom }), checklistKey: LIST, strict: true })}`);

/** Finds a species by name: { key, name, by, risk, groups }, or null. The groups around it in GBIF must include one of `around`, so that an animal is
 *  never taken for a plant with the same name. */
export async function find(name, kingdom, around) {
  const j = await match(name, kingdom);
  if (!j?.usage || j.diagnostics?.matchType !== 'EXACT' || !(j.classification || []).some(g => g.rank !== 'GENUS' && g.rank !== 'SPECIES' && around.has(g.name))) return null;
  const now = j.acceptedUsage || j.usage;
  if (now.rank !== 'SPECIES' && now.rank !== j.usage.rank) return null;
  // the status of an old name is empty, so ask again for the present one
  const status = j.acceptedUsage ? await match(now.canonicalName, kingdom) : j, red = status?.additionalStatus?.find(s => s.datasetAlias === 'IUCN');
  const groups = (j.classification || []).map(g => ({ rank: String(g.rank).toLowerCase(), name: g.name }));
  return { groups, key: now.key, name: now.canonicalName, by: j.usage.authorship || '', renamed: !!j.acceptedUsage, risk: status?.usage?.key === now.key && RISK[red?.statusCode] ? red.statusCode : '' };
}

const search = values => ask(`${API}/v1/occurrence/search?${query({ checklistKey: LIST, occurrenceStatus: 'PRESENT', ...values })}`);

/** How many records with a place there are. */
export const places = async key => (await search({ taxonKey: key, hasCoordinate: true, hasGeospatialIssue: false, limit: 0 }))?.count ?? 0;

/** The two halves of a world map with those records. */
export const tiles = key => [0, 1].map(x => `${API}/v2/map/occurrence/density/0/${x}/0@1x.png?${query({ srs: 'EPSG:4326', taxonKey: key, checklistKey: LIST, bin: 'hex', hexPerTile: 60, style: 'purpleYellow.poly' })}`);
export const recordsPage = key => `https://www.gbif.org/occurrence/search?${query({ taxonKey: key, checklistKey: LIST, has_coordinate: true })}`;

const KINDS = { HUMAN_OBSERVATION: 'Photo of a find', PRESERVED_SPECIMEN: 'Specimen in a collection', FOSSIL_SPECIMEN: 'Fossil, or a copy of one, in a collection' };

/** Photos of one kind of record, with open licenses. */
export async function photos(key, kind, most = 4) {
  const j = await search({ taxonKey: key, mediaType: 'StillImage', basisOfRecord: kind, limit: 20 }), out = [];
  for (const record of j?.results || []) {
    if (out.length === most) break;
    const photo = (record.media || []).find(m => m.type === 'StillImage' && safe(m.identifier) && license(m.license || record.license));
    if (!photo) continue;
    // some give only the number of an account
    const who = [photo.creator, photo.rightsHolder, record.rightsHolder, record.recordedBy].find(name => name && !/^\d+$/.test(name)) || '', where = record.institutionCode || record.datasetName || '';
    out.push({ url: `${API}/v1/image/cache/fit-in/800x/occurrence/${record.key}/media/${md5(photo.identifier)}`, page: `https://www.gbif.org/occurrence/${record.key}`, from: 'GBIF',
      author: [who, kind === 'HUMAN_OBSERVATION' ? '' : where].filter(Boolean).join(', ').slice(0, 120), license: license(photo.license || record.license), says: `${KINDS[kind]}${record.country ? `, ${record.country}` : ''}${record.year ? `, ${record.year}` : ''}`, kind });
  }
  return out;
}
