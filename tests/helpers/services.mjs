// Answers in the place of Wikipedia, Wikimedia Commons, iNaturalist, GBIF, PhyloPic and the Paleobiology Database, so that no browser test
// depends on them. The answers have the form of the real ones, cut down to what the site reads.

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const WIKIPEDIA = {
  Lion: ['Lion', '<p>The <b>lion</b> is a large cat.</p>'],
  Felidae: ['Felidae', '<p><b>Felidae</b> is the family of cats.</p>'],
  Eukaryote: ['Eukaryote', '<p>The <b>eukaryotes</b> have cells with a nucleus. They are traditionally grouped into four kingdoms: animals, plants, fungi and protists.</p>'],
  'Tyrannosaurus': ['Tyrannosaurus', '<p><i><b>Tyrannosaurus</b></i> is a genus of dinosaurs.</p>'],
  Elrathia: ['Elrathia', '<p><i><b>Elrathia</b></i> is a genus of trilobites.</p>'],
  Red_wolf: ['Red wolf', '<p>The <b>red wolf</b> is a canine from North America.</p>'],
  // what a page must never let through
  Tiger: ['Tiger', '<p onclick="window.broken=1">The <b style="color:red">tiger</b><img src="x" onerror="window.broken=1"><script>window.broken=1</script><a href="javascript:window.broken=1">is a cat</a>.</p>'],
};
const SPECIES = {
  'Panthera leo': { key: '4CGXP', by: '(Linnaeus, 1758)', risk: 'VU', groups: ['Animalia', 'Chordata', 'Mammalia', 'Carnivora', 'Felidae'] },
  'Quercus robur': { key: '4Q9Y8', by: 'L.', risk: 'LC', groups: ['Plantae', 'Tracheophyta', 'Magnoliopsida', 'Fagales', 'Fagaceae'] },
};
const OWN = ['localhost', '127.0.0.1', 'www.gstatic.com', 'apis.google.com'];          // the site, the pretend Firebase and the files it needs to sign in
const RANKS = ['KINGDOM', 'PHYLUM', 'CLASS', 'ORDER', 'FAMILY'];

/** The answer to a question as { json } or { image }, or null if the service has nothing. `about`: see standIn. */
function answer(url, about) {
  const { host, pathname, searchParams: ask } = new URL(url), last = decodeURIComponent(pathname.split('/').at(-1));
  if (host === 'en.wikipedia.org') {
    const page = WIKIPEDIA[last] || (last === 'Tyrannosaurus_rex' && WIKIPEDIA.Tyrannosaurus);
    return page && { json: { type: 'standard', title: page[0], titles: { normalized: page[0] }, extract_html: page[1], content_urls: { desktop: { page: `https://en.wikipedia.org/wiki/${page[0]}` } } } };
  }
  if (host === 'commons.wikimedia.org' && pathname === '/w/api.php') {
    const file = ask.get('titles');
    return { json: { query: { pages: [{ title: file, imageinfo: [{ thumburl: `https://upload.wikimedia.org/${encodeURIComponent(file)}${file.endsWith('.pdf') ? '.jpg' : ''}`, descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(file)}`,
      extmetadata: { Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Someone">Someone</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' }, ImageDescription: { value: { de: 'Ein Bild', en: 'A test picture', _type: 'lang' } }, ...about } }] }] } } };
  }
  if (host === 'api.inaturalist.org') return { json: { results: [{ name: last === '339939' ? 'Tyrannosaurus rex' : 'Panthera leo', taxon_photos: [{ photo: { id: 7, license_code: 'cc-by', attribution_name: 'A photographer', large_url: 'https://inaturalist-open-data.s3.amazonaws.com/photos/7/large.jpg' } }] }] } };
  if (pathname === '/v2/species/match') {
    const s = SPECIES[ask.get('scientificName')];
    return { json: !s ? { diagnostics: { matchType: 'NONE' } } : { usage: { key: s.key, canonicalName: ask.get('scientificName'), rank: 'SPECIES', authorship: s.by }, diagnostics: { matchType: 'EXACT' }, classification: s.groups.map((name, i) => ({ rank: RANKS[i], name })),
      additionalStatus: [{ datasetAlias: 'IUCN', statusCode: s.risk }] } };
  }
  if (pathname === '/v1/occurrence/search') return { json: { count: ask.get('taxonKey') === '4CGXP' ? 17925 : 0, results: [] } };
  if (host === 'paleobiodb.org') return { json: { records: [{ lng: '-106.5', lat: '47.5', cc2: 'US' }, { lng: '-112', lat: '51', cc2: 'CA' }] } };
  if (host === 'api.phylopic.org') return { json: { _embedded: { primaryImage: { uuid: 'abc', attribution: 'An artist', _links: { license: { href: 'https://creativecommons.org/publicdomain/zero/1.0/' }, vectorFile: { href: 'https://images.phylopic.org/abc/vector.svg' }, specificNode: { title: 'A relative' } } } } } };
  if (/\.(jpe?g|png|svg|gif|webp|tiff?)$/i.test(pathname) || pathname.startsWith('/v1/image/')) return { image: PIXEL };
  return null;
}

/** Answers every question that `page` asks to another site. `down`: hosts that cannot be reached. `about`: what Wikimedia Commons says about its pictures, if it is not the usual.
 *  Returns the list of questions. */
export async function standIn(page, { down = () => false, about = {} } = {}) {
  const asked = [];
  await page.route(url => !OWN.includes(url.hostname) && /^https?:$/.test(url.protocol), route => {
    const url = route.request().url(), headers = { 'access-control-allow-origin': '*' };
    asked.push(url);
    if (down(new URL(url).host)) return route.abort();
    const found = answer(url, about);
    if (!found) return route.fulfill({ status: 404, headers, body: '' });
    return route.fulfill(found.image ? { status: 200, headers, contentType: 'image/png', body: found.image } : { status: 200, headers, contentType: 'application/json', body: JSON.stringify(found.json) });
  });
  return asked;
}
