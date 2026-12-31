// Checks the facts of the organism pages: the files, known values, that nothing went to a namesake, and how they are put into words.
// Run with: node --test tests/facts.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { text, unzip } from '../site/js/bytes.js';
import { authority, Facts, length, places, tell, weight } from '../site/js/facts.js';
import { license, safe } from '../site/js/live/ask.js';
import { find, photos as finds } from '../site/js/live/gbif.js';
import { photos } from '../site/js/live/inaturalist.js';
import { md5 } from '../site/js/live/md5.js';
import { tidy } from '../site/js/live/wikipedia.js';
import { Landmarks } from '../site/js/landmarks.js';
import { NameSearch } from '../site/js/search.js';
import { TreeData } from '../site/js/tree-data.js';
import { brief, Names } from '../site/js/words.js';

const read = path => readFile(new URL(`../site/data/${path}`, import.meta.url));
const tree = await new TreeData(read).start(), landmarks = await new Landmarks(read).start(tree.ranks), names = new Names(tree, landmarks);
const search = await new NameSearch(read, landmarks).start(tree.meta), facts = new Facts(read, tree.meta.version), head = await facts.about();

/** Every fact there is, and the letters of the sources that it can come from. `in`, `cut`: the tree itself. */
const KEYS = {
  mass: 'cevan', body: 'c', maxmass: 'f', maxlong: 'rbfs', maxsvl: 'rb', maxshell: 'rs', maxstandard: 'fs', maxfork: 'f', maxwide: 'fs', maxmantle: 's', maxcarapace: 's', maxcarapacewide: 's', maxbodylong: 's', wings: 'l', years: 'n', pregnant: 'can',
  young: 'canrb', eggs: 'anrb', brood: 'an', birth: 'rb', food: 'er', feeds: 'fs', eats: 'l', ate: 'p', active: 'erb', home: 'v', moves: 'fs', venom: 'r', danger: 'fs', water: 'fs', zone: 'fs', depth: 'fs', env: 't', lived: 'p', link: 'fs', form: 'k',
  climate: 'k', by: 'kp', native: 'k', brought: 'k', use: 'g', poison: 'g', shape: 'm', cell: 'm', air: 'm', warmth: 'm', found: 'm', picture: 'w', picturefor: 'w', page: 'w', pagefor: 'w', inat: 'w', simple: 'w', in: 'o', cut: 'o',
};

/** The point with this scientific name inside a group. Two organisms in different kingdoms can have the same name. */
async function point(name, within) {
  const { list } = await search.find(name, 50);
  for (const e of list.filter(e => e.name === name)) {
    const p = await tree.locate(e.number);
    if (!within || tree.line(p).some(q => tree.named[q] && names.about(q).name === within)) return p;
  }
  throw new Error(`${name} is not in ${within}`);
}
const of = async (name, within) => {
  const p = await point(name, within);
  return facts.of(tree.home[p], tree.row[p]);
};
const said = async (name, within) => Object.fromEntries(tell(await of(name, within), head).map(r => [r.label, r.says]));

test('every file is complete, and every fact has a source', async () => {
  // GRIN, a database of the government of the United States, states no license (g)
  const wrong = [], count = {};
  for (const [letter, s] of Object.entries(head.sources)) if (letter.length !== 1 || !s.name || !/^https:\/\//.test(s.url) || !s.use || !s.license && letter !== 'g') wrong.push(['source', letter]);
  await Promise.all(Array.from({ length: tree.meta.files.tree }, async (_, file) => {
    const rows = new Set();
    for (const line of text.decode(await unzip(await read(`facts/${file}.bin`))).split('\n')) {
      if (!line) continue;
      const [row, ...parts] = line.split('\t');
      if (!/^\d+$/.test(row) || rows.has(row) || !parts.length) wrong.push([file, line.slice(0, 80)]);
      rows.add(row);
      for (const part of parts) {
        const at = part.indexOf('='), key = part.slice(0, at), source = part[at + 1];
        count[key] = (count[key] || 0) + 1;
        if (!KEYS[key]?.includes(source) || source !== 'o' && !head.sources[source] || part.length < at + 3) wrong.push([file, row, part.slice(0, 60)]);
      }
    }
  }));
  assert.deepEqual(wrong.slice(0, 20), []);
  assert.deepEqual(Object.keys(KEYS).filter(key => !count[key]), [], 'facts that nothing has');
  assert.ok(count.native > 290000 && count.mass > 14000 && count.picture > 250000, JSON.stringify(count));
});

test('well-known species have the values of their sources', async () => {
  const lion = await said('Panthera leo');
  assert.equal(lion.Weight, 'About 149 kg (328 lb), for a typical adult');
  assert.equal(lion.Food, 'Almost only mammals and birds');
  assert.equal(lion['Longest known life'], '28 years, in captivity');
  const oak = await said('Quercus robur');
  assert.equal(oak.Growth, 'A tree');
  assert.match(oak['Used for'], /wood/);
  assert.match((await said('Zea mays'))['Used for'], /^Food: .*starch/);
  assert.match((await said('Fragaria x ananassa'))['Used for'], /^Food: drinks and fruit/);
  assert.match((await said('Oncorhynchus nerka')).Travel, /swim up rivers to breed/);
  assert.match((await said('Aptenodytes forsteri')).Hatching, /days of warming/);
  assert.equal((await said('Thermus aquaticus')).Shape, 'Rods');
  assert.match((await said('Tyrannosaurus rex')).Food, /^Other animals\. The source says this for its whole group/);
  assert.equal((await of('Tyrannosaurus rex')).by.value, 'Osborn 1905');
  assert.match((await of('Quercus robur')).by.value, /^L\., 1753/);
});

test('namesakes in different kingdoms keep their own facts', async () => {
  const tree1 = await of('Ficus variegata', 'Chloroplastida'), snail = await of('Ficus variegata', 'Metazoa');
  assert.equal(tree1.form.value.split(' ')[0], 'tree');
  assert.ok(tree1.native && !snail.native && !snail.form && !snail.use);
  assert.notEqual(tree1.picture?.value, snail.picture?.value);
  assert.notEqual(tree1.inat?.value, snail.inat?.value);
});

test('animals have no facts of plants, plants none of animals', async () => {
  const wrong = [], groups = { Metazoa: /^(form|climate|native|brought|use|poison|shape|cell|air|warmth|found)$/, Chloroplastida: /^(mass|body|max.*|wings|pregnant|young|eggs|brood|birth|food|feeds|eats|venom|moves|home|shape|cell)$/, Bacteria: /^(mass|body|max.*|form|native|use|food|eggs)$/ };
  let looked = 0;
  for (const [name, not] of Object.entries(groups)) {
    const p = await point(name), from = tree.number[p], to = from + tree.size[p], step = Math.ceil(tree.size[p] / 1500);
    for (let n = from + 1; n < to; n += step) {
      const q = await tree.locate(n);
      if (!tree.named[q]) continue;
      looked++;
      const own = await facts.of(tree.home[q], tree.row[q]), bad = Object.keys(own).filter(k => not.test(k));
      if (bad.length) wrong.push([names.about(q).name, name, bad]);
    }
  }
  assert.ok(looked > 2500, `only ${looked}`);
  assert.deepEqual(wrong, []);
});

test('a branch that is nearly a group, such as the oaks, has the article and the picture of that group', async () => {
  for (const [name, article] of [['Quercus', 'Oak'], ['Hominidae', 'Hominidae'], ['Orchidaceae', 'Orchid'], ['Arachnida', 'Arachnid'], ['Rattus', 'Rattus']]) {
    const p = await point(name), own = await facts.of(tree.home[p], tree.row[p]);
    assert.equal(names.about(p).name, '', `${name} is not one branch`);
    assert.equal(own.page?.value, article, name);
    assert.ok(own.picture?.value, `${name} has a picture`);
  }
});

test('farm animals and famous large groups have their article, and a namesake does not get it', async () => {
  for (const [name, article] of [['Equus caballus', 'Horse'], ['Bos taurus', 'Cattle'], ['Ovis aries', 'Sheep'], ['Capra hircus', 'Goat'], ['Equus asinus', 'Donkey'], ['Serpentes', 'Snake'], ['Selachii', 'Shark'], ['Crocodylia', 'Crocodylia'], ['Tetrapoda', 'Tetrapod'], ['Chloroplastida', 'Viridiplantae']]) {
    const own = await of(name);
    assert.equal(own.page?.value, article, name);
    assert.ok(own.picture?.value, `${name} has a picture`);
  }
  assert.equal((await of('Forsythia', 'Rodentia')).page.value, '-', 'a fossil squirrel, not the shrub');
});

test('values that were taken out by hand are gone', async () => {
  const lines = (await readFile(new URL('../pipeline/curated/facts_left_out.csv', import.meta.url), 'utf8')).trim().split('\n').slice(2).map(l => l.split(','));
  assert.ok(lines.length > 15);
  let seen = 0;
  for (const [name, key] of lines) {
    const own = await of(name).catch(() => null);
    if (own) seen++;
    assert.ok(!own?.[key], `${name} ${key}`);
  }
  assert.ok(seen > lines.length - 3, `${seen} of ${lines.length} are in the tree`);
  assert.ok(!(await of('Ornithorhynchus anatinus')).pregnant, 'the platypus lays eggs');
  assert.ok(!(await of('Ursus arctos')).pregnant, 'the embryo of a bear rests');
  assert.ok(!(await of('Cuculus canorus')).eggs, 'a cuckoo lays single eggs');
});

test('groups list what is directly inside them', async () => {
  const MAIN = head.ranks;
  const list = own => own.in.value.split(';').map(e => e.split('|'));
  const mammals = await point('Mammalia'), inside = list(await facts.of(tree.home[mammals], tree.row[mammals])), named = name => inside.find(e => e[5] === name);
  assert.equal(MAIN[named('Primates')[1]], 'order');
  assert.equal(MAIN[named('Carnivora')[1]], 'order');
  assert.ok(!named('Felidae'), 'the cat family is inside the carnivores');
  const from = tree.number[mammals], to = from + tree.size[mammals];
  assert.ok(inside.every(([n]) => +n > from && +n < to));
  const cats = await of('Felidae');
  assert.deepEqual(list(cats).slice(0, 2).map(e => e[5]), ['Felis', 'Panthera'], 'the best-known genera come first');
  for (const [n, rank, tips, gone, , name] of list(cats)) {
    const p = await tree.locate(+n), about = names.about(p);
    assert.ok([about, ...about.also, ...about.nearly].some(g => g.name === name && g.rank === MAIN[rank]), name);
    assert.deepEqual([tree.tips[p], tree.gone[p]], [+tips, +gone]);
  }
  assert.deepEqual(head.top.split(';').slice(0, 3).map(e => e.split('|')[5]).sort(), ['Archaea', 'Bacteria', 'Eukaryota']);
  const [, kept] = /^6:(\d+)$/.exec(((await of('Coleoptera')).cut || (await of('Curculionidae')).cut).value.split(';').at(-1)) || [];
  assert.ok(+kept > 400, 'a list that was cut says how many there are');
});

test('groups with a wrong rank or name are corrected, also in the search', async () => {
  const rank = async name => names.rank(await point(name));
  assert.equal(await rank('Primates'), 'order');
  assert.equal(await rank('Echinodermata'), 'phylum');
  assert.equal((await search.find('Primates', 5)).list.find(e => e.name === 'Primates').rank, 'order');
  assert.equal(names.about(await point('Sauria', 'Metazoa')).rank, 'unranked clade');
  const beetles = (await search.find('Dictyoptera', 9)).list.filter(e => e.name === 'Dictyoptera').map(e => e.rank).sort();
  assert.deepEqual(beetles, ['genus', 'superorder']);
  const [number] = tree.meta.fixed.find(f => f[3] === 'Cardiolita'), p = await tree.locate(number);
  assert.equal(names.about(p).name, '');
  assert.ok(!(await search.find('Cardiolita', 9)).list.some(e => e.number === number));
});

test('numbers and names are put into plain words', () => {
  assert.equal(weight(149000), '149 kg (328 lb)');
  assert.equal(weight(149e6), '149 metric tons (164 US tons)');
  assert.equal(weight(26.5), '26.5 g (0.93 oz)');
  assert.equal(length(2170), '2.17 m (7.1 ft)');
  assert.equal(length(95), '9.5 cm (3.7 in)');
  const say = values => tell(Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value, source: 'e' }])), head).map(r => r.says)[0];
  assert.equal(say({ wings: '48-62' }), '4.8 to 6.2 cm (1.9 to 2.4 in)');
  assert.equal(say({ food: 'warm100' }), 'Almost only mammals and birds');
  assert.equal(say({ food: 'fish70,inv20,warm10' }), 'Mostly fish. Also animals without a backbone, such as insects, worms, shellfish or krill');
  assert.equal(say({ food: 'inv10,warm20,fruit10,seed10,plant10,fish10,cold10,dead10,nectar10' }), 'Many kinds of food');
  assert.equal(say({ years: '0.3c' }), '110 days (about 3.6 months), in captivity');
  assert.equal(say({ poison: 'birds;mammals' }), 'Can poison birds and mammals');
  assert.match(authority('(Linnaeus, 1758)'), /first placed in another genus/);
  assert.equal(authority('Osborn 1905'), 'Described and named in 1905.');
  assert.equal(places('GER FRA', head.areas), 'France and Germany');
  assert.equal(places('KRY GEO', head.areas), 'Crimea and Georgia (U.S.A.)');
  assert.equal(places('KHA AMU KAM KUR MAG PRM SAK', head.areas), 'Russian Far East (7 areas on Kew’s map)');
  for (const names of Object.values(head.areas)) for (const name of names) assert.doesNotMatch(name, /\bIs?\.$|Pen\.|shoto|retto|^[A-Z-]+$/);
});

test('long references are shortened, and unclear ones are not', () => {
  assert.equal(brief('Shen, X., Steenwyk, J., LaBella, A., & Rokas, A. (2020). Genome-scale phylogeny. Science Advances, 6(45).'), 'Shen and others 2020. Genome-scale phylogeny. Science Advances, 6(45).');
  for (const same of ['Moreau C.S., & Bell C. 2013. Testing the museum. Evolution, 67(8).', "Anna Smith, Bo Lee, 2015, 'A title, with commas, and more, words', Nature"]) assert.equal(brief(same), same);
});

test('pictures and links from other sites are only used if they are safe and open', () => {
  assert.deepEqual(license('cc-by-nc'), { name: 'CC BY-NC 4.0', url: 'https://creativecommons.org/licenses/by-nc/4.0/' });
  assert.equal(license('http://creativecommons.org/licenses/by/4.0/legalcode').name, 'CC BY 4.0');
  for (const no of ['', null, 'cc-by-nd', 'All rights reserved', 'unspecified']) assert.equal(license(no), null);
  assert.equal(safe('javascript:alert(1)'), '');
  assert.equal(safe('http://example.org/a.jpg'), 'https://example.org/a.jpg');
  for (const s of ['', 'a', 'https://example.org/ä.jpg?x=1', 'x'.repeat(200)]) assert.equal(md5(s), createHash('md5').update(s).digest('hex'));
});

test('no empty brackets stay where Wikipedia took out a pronunciation', () => {
  assert.equal(tidy('<p>The <b>eukaryotes</b> () are organisms.</p>'), '<p>The <b>eukaryotes</b> are organisms.</p>');
  assert.equal(tidy('The <b>Hominidae</b> (; <b>hominids</b> ), or great apes'), 'The <b>Hominidae</b> (<b>hominids</b>), or great apes');
  assert.equal(tidy('<i>Diplodocus</i> (or) is a genus, <i>Dimetrodon</i> (or  ; lit. two measures of teeth) too (or, rarely, not).'), '<i>Diplodocus</i> is a genus, <i>Dimetrodon</i> (lit. two measures of teeth) too (or, rarely, not).');
  assert.equal(tidy('<i>Escherichia coli</i> ( <i>ESH-ə-RIK-ee-ə KOH-lye</i>) is a bacterium (of the gut).'), '<i>Escherichia coli</i> (<i>ESH-ə-RIK-ee-ə KOH-lye</i>) is a bacterium (of the gut).');
});

test('a species is only taken from GBIF and iNaturalist if it is the right one', async () => {
  const real = globalThis.fetch, asked = [];
  let answer;
  globalThis.fetch = async url => {
    asked.push(String(url));
    return { ok: true, status: 200, json: async () => answer };
  };
  try {
    const plant = { usage: { key: 'P', canonicalName: 'Ficus variegata', rank: 'SPECIES', authorship: 'Blume' }, diagnostics: { matchType: 'EXACT' }, classification: [{ rank: 'KINGDOM', name: 'Plantae' }, { rank: 'FAMILY', name: 'Moraceae' }, { rank: 'GENUS', name: 'Ficus' }], additionalStatus: [{ datasetAlias: 'IUCN', statusCode: 'LC' }] };
    answer = plant;
    assert.equal(await find('Ficus variegata', 'Animalia', new Set(['Metazoa', 'Animalia', 'Gastropoda', 'Ficidae'])), null, 'a snail is not a fig tree');
    assert.match(asked[0], /kingdom=Animalia/);
    const found = await find('Ficus variegata', 'Plantae', new Set(['Plantae', 'Moraceae']));
    assert.deepEqual([found.key, found.by, found.risk], ['P', 'Blume', 'LC']);
    answer = { ...plant, diagnostics: { matchType: 'VARIANT' } };
    assert.equal(await find('Ficus variegate', 'Plantae', new Set(['Plantae'])), null, 'nearly the same name is not enough');
    const photo = { photo: { id: 1, license_code: 'cc-by', attribution_name: 'Somebody', large_url: 'https://example.org/1.jpg' } };
    answer = { results: [{ name: 'Panthera leo', taxon_photos: [photo, { photo: { ...photo.photo, id: 2, license_code: null } }, { ...photo, taxon: { name: 'Panthera pardus' } }] }] };
    assert.deepEqual((await photos('1', ['Panthera leo'])).map(s => s.page), ['https://www.inaturalist.org/photos/1']);
    assert.deepEqual(await photos('2', ['Panthera tigris']), []);
    const record = who => ({ key: 5, license: 'http://creativecommons.org/licenses/by/4.0/legalcode', media: [{ type: 'StillImage', identifier: 'https://example.org/2.jpg', ...who }] });
    answer = { results: [record({ creator: '901867157', rightsHolder: 'A finder' }), record({ creator: '901867157' })] };
    assert.deepEqual((await finds('P', 'HUMAN_OBSERVATION')).map(s => s.author), ['A finder', ''], 'the number of an account is not a name');
  } finally {
    globalThis.fetch = real;
  }
});
