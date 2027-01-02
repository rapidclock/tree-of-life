// Checks the facts of the organism pages: the files, known values, that nothing went to a namesake, and how they are put into words.
// Run with: node --test tests/facts.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { text, unzip } from '../site/js/bytes.js';
import { authority, Facts, places, tell } from '../site/js/facts.js';
import { buried, estimate, meal, sizes, type } from '../site/js/fossil-facts.js';
import { license, safe } from '../site/js/live/ask.js';
import { isOver, shorten, shortenNames } from '../site/js/live/caption.js';
import { find, photos as finds } from '../site/js/live/gbif.js';
import { photos } from '../site/js/live/inaturalist.js';
import { md5 } from '../site/js/live/md5.js';
import { tidy } from '../site/js/live/wikipedia.js';
import { Landmarks } from '../site/js/landmarks.js';
import { NameSearch } from '../site/js/search.js';
import { sourceId, TreeData } from '../site/js/tree-data.js';
import { length, weight } from '../site/js/units.js';
import { Names } from '../site/js/words.js';

const read = path => readFile(new URL(`../site/data/${path}`, import.meta.url));
const tree = await new TreeData(read).start(), landmarks = await new Landmarks(read).start(tree.ranks), names = new Names(tree, landmarks);
const search = await new NameSearch(read, landmarks).start(tree.meta), facts = new Facts(read, tree.meta.version), head = await facts.about();

/** Every fact there is, and the letters of the sources that it can come from. `in`, `cut`: the tree itself. */
const KEYS = {
  mass: 'cevan', body: 'c', maxmass: 'f', maxlong: 'rbfs', maxsvl: 'rb', maxshell: 'rs', maxstandard: 'fs', maxfork: 'f', maxwide: 'fs', maxmantle: 's', maxcarapace: 's', maxcarapacewide: 's', maxbodylong: 's', wings: 'l', years: 'n', pregnant: 'can',
  young: 'canrb', eggs: 'anrb', brood: 'an', birth: 'rb', food: 'er', feeds: 'fs', eats: 'l', ate: 'p', active: 'erb', home: 'v', moves: 'fs', venom: 'r', danger: 'fs', water: 'fs', zone: 'fs', depth: 'fs', env: 't', lived: 'p', link: 'fs', form: 'k',
  buried: 'p', layers: 'p', type: 'p', size: 'p', way: 'p', eaten: 'NH', moved: 'N', flew: 'X', weighs: 'HDXNPcevan', weighs2: 'HDXNPcevan',
  climate: 'k', by: 'kp', native: 'k', brought: 'k', use: 'g', poison: 'g', shape: 'm', cell: 'm', air: 'm', warmth: 'm', found: 'm', picture: 'w', picturefor: 'w', page: 'w', pagefor: 'w', inat: 'w', pbdb: 'p', simple: 'w', in: 'o', cut: 'o',
};

/** Facts that only extinct organisms have. The page words them in site/js/fossil-facts.js. */
const FOSSIL = ['ate', 'lived', 'buried', 'layers', 'type', 'size', 'way', 'eaten', 'moved', 'flew', 'weighs', 'weighs2'];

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
  const wrong = [], count = {}, fossil = new Set();
  for (const [letter, s] of Object.entries(head.sources)) if (letter.length !== 1 || !s.name || !/^https:\/\//.test(s.url) || !s.use || !s.license && letter !== 'g') wrong.push(['source', letter]);
  await Promise.all(Array.from({ length: tree.meta.files.tree }, async (_, file) => {
    const rows = new Set();
    for (const line of text.decode(await unzip(await read(`facts/${file}.bin`))).split('\n')) {
      if (!line) continue;
      const [row, ...parts] = line.split('\t');
      if (!/^\d+$/.test(row) || rows.has(row) || !parts.length) wrong.push([file, line.slice(0, 80)]);
      rows.add(row);
      const own = {};
      for (const part of parts) {
        const at = part.indexOf('='), key = part.slice(0, at), source = part[at + 1];
        count[key] = (count[key] || 0) + 1;
        own[key] = { value: part.slice(at + 2), source };
        if (FOSSIL.includes(key)) fossil.add(part);
        if (!KEYS[key]?.includes(source) || source !== 'o' && !head.sources[source] || part.length < at + 3) wrong.push([file, row, part.slice(0, 60)]);
      }
      const labels = FOSSIL.some(key => own[key]) ? tell(own, head).map(r => r.label) : [];
      if (new Set(labels).size < labels.length) wrong.push([file, row, 'two rows with one name', labels]);
    }
  }));
  assert.deepEqual(wrong.slice(0, 20), []);
  assert.deepEqual(Object.keys(KEYS).filter(key => !count[key]), [], 'facts that nothing has');
  assert.ok(count.native > 290000 && count.mass > 14000 && count.picture > 250000, JSON.stringify(count));
  assert.ok(count.buried > 160000 && count.layers > 120000 && count.type > 100000 && count.size > 40000 && count.way > 50000 && count.weighs > 2000, JSON.stringify(count));

  // every value about fossils has words
  const mute = [];
  for (const part of fossil) {
    const at = part.indexOf('='), key = part.slice(0, at), fact = { value: part.slice(at + 2), source: part[at + 1] };
    const rows = tell(key === 'weighs2' ? { weighs: { value: '1/legs', source: 'H' }, weighs2: fact } : { [key]: fact }, head);
    if (rows.length !== 1 || !/^[\p{Lu}\d]/u.test(rows[0].says) || /undefined|NaN|null|\s\s|\.$/.test(rows[0].says)) mute.push([part, rows[0]?.says]);
  }
  assert.ok(fossil.size > 50000, `${fossil.size} different values`);
  assert.deepEqual(mute.slice(0, 20), []);

  // what a source says of a group is not used where it does not fit the members
  const lines = (await readFile(new URL('../pipeline/curated/group_facts_left_out.csv', import.meta.url), 'utf8')).trim().split('\n').slice(1).map(l => l.split(','));
  const whole = new Set(lines.filter(([, , members, but, instead]) => !members && !but && !instead).flatMap(([fact, groups]) => groups.split(';').map(g => `${fact}/${g}`)));
  assert.ok(whole.size > 250);
  assert.deepEqual([...fossil].filter(part => whole.has(`${part.slice(0, part.indexOf('='))}/${part.split('/').at(-1)}`)), []);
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

test('extinct species tell what their fossils show', async () => {
  const rex = await said('Tyrannosaurus rex');
  assert.match(rex.Weight, /^About 7\.7 metric tons \(8\.5 US tons\), worked out from the thickness of its leg bones/);
  assert.match(rex.Weight, /off by about 25% on average$/);
  assert.match(rex['Measured fossils'], /^Skull 1\.36 to 1\.39 m \(4\.4 to 4\.6 ft\) long, 2 measured\. Thigh bone \(femur\) 1\.27 to 1\.31 m/);
  assert.equal(rex['Remains buried in'], 'River beds or floodplains');
  assert.match(rex['Rock formations'], /^Hell Creek, Lance/);
  assert.match(rex['Type specimen'], /^Part of a skeleton from Montana, United States\. /);
  const mammoth = await said('Mammuthus primigenius');
  assert.equal(mammoth.Food, 'Mostly grass. Known from the wear on its teeth');
  assert.match(mammoth.Weight, /worked out from its height at the shoulder$/);
  assert.equal((await said('Neohipparion affine')).Food, 'Mostly grass');
  assert.equal((await said('Pliohippus mirabilis')).Food, 'Plants', 'one database says grass, another one leaves');
  assert.equal((await said('Necrolemur antiquus')).Food, undefined, 'one says fruit, another one insects');
  assert.equal((await said('Raphus cucullatus')).Flight, 'Could not fly');
  // the tree has these from another list: they are found in the fossil database by name, and the number leads to the map of the finds
  const pigeon = await said('Ectopistes migratorius'), direWolf = await of('Aenocyon dirus');
  assert.ok(mammoth['Remains buried in'] && /^\d+$/.test((await of('Mammuthus primigenius')).pbdb.value));
  assert.match(pigeon.Food, /^Fruit and seeds\. The source says this for its whole group, Columbidae$/);
  assert.match(pigeon['Remains buried in'], /^Mostly caves or cracks in the rock/);
  assert.deepEqual([direWolf.type.value, direWolf.by.value], ['maxilla|Indiana|US', '(Leidy 1858)']);
  assert.ok(!direWolf.ate, 'what is said of all dogs');
  assert.match((await said('Panthera leo spelaea'))['Remains buried in'], /^Caves or cracks in the rock\. Also river beds/, 'not in the sea floor, as the database says of a find near Smolensk');
  assert.ok(!(await of('Nyctanassa carcinocatactes')).ate, 'a heron that ate crabs, not fish');
  assert.ok(!(await of('Dusicyon australis')).by, 'the Catalogue of Life has the author');
  assert.match((await said('Mundia elpenor'))['Type specimen'], / from Ascension Island\. /);
  assert.ok(!(await of('Tyrannosaurus rex')).pbdb && !(await of('Panthera leo')).pbdb);
  // brackets around an author only where the species has another genus than at first
  const by = async name => (await of(name)).by.value;
  assert.deepEqual([await by('Brachiosaurus altithorax'), await by('Triceratops horridus'), await by('Dinosauria')], ['Riggs 1903', '(Marsh 1889)', 'Owen 1842']);
  assert.equal((await said('Hydrodamalis gigas')).Weight, 'Estimates differ: 4 to 6.7 metric tons (4.4 to 7.4 US tons)');
  assert.ok(!(await of('Hydrodamalis gigas')).mass, 'one weight or the range, not both');
  assert.ok(!(await of('Smilodon populator')).moved, 'left out by hand: it did not climb');
  assert.match((await said('Electrotettix attenboroughi'))['Type specimen'], /in amber from the Dominican Republic/);
  const mantidfly = await said('Carentosymphrasites zhengi'), turtle = await said('Adocus kohaku');
  assert.ok(/ in amber from/.test(mantidfly['Type specimen']) && /^Amber/.test(mantidfly['Remains buried in']));
  assert.ok(!/amber/i.test(turtle['Type specimen'] + turtle['Remains buried in']), 'found near an amber museum, not in amber');
  // what is said of a whole group and is wrong for a member
  assert.ok(!(await of('Hatzegopteryx thambema')).ate && !(await of('Hatzegopteryx thambema')).lived, 'not all pterosaurs lived from fish and at sea');
  assert.ok(!(await of('Sarcosuchus imperator')).lived, 'a crocodile of rivers');
  assert.ok(!(await of('Aphanapteryx bonasia')).ate, 'a rail is no meat eater, although it is a theropod');
  assert.ok(!(await of('Spinosaurus aegyptiacus')).lived);
  assert.match((await said('Triceratops horridus')).Food, /^Plants\. The source says this for its whole group, Ceratopsia$/);
  assert.ok(!(await of('Ctenorhabdotus campanelliformis')).ate, 'a phylum is too large, although a genus has the same name');
});

test('namesakes in different kingdoms keep their own facts', async () => {
  const tree1 = await of('Ficus variegata', 'Chloroplastida'), snail = await of('Ficus variegata', 'Metazoa');
  assert.equal(tree1.form.value.split(' ')[0], 'tree');
  assert.ok(tree1.native && !snail.native && !snail.form && !snail.use);
  assert.notEqual(tree1.picture?.value, snail.picture?.value);
  assert.notEqual(tree1.inat?.value, snail.inat?.value);
});

test('animals have no facts of plants, plants none of animals', async () => {
  const wrong = [], alive = [], groups = { Metazoa: /^(form|climate|native|brought|use|poison|shape|cell|air|warmth|found)$/, Chloroplastida: /^(mass|body|max.*|wings|pregnant|young|eggs|brood|birth|food|feeds|eats|venom|moves|home|shape|cell|weighs2?|eaten|moved|flew|way)$/, Bacteria: /^(mass|body|max.*|form|native|use|food|eggs)$/ };
  let looked = 0;
  for (const [name, not] of Object.entries(groups)) {
    const p = await point(name), from = tree.number[p], to = from + tree.size[p], step = Math.ceil(tree.size[p] / 1500);
    for (let n = from + 1; n < to; n += step) {
      const q = await tree.locate(n);
      if (!tree.named[q]) continue;
      looked++;
      const own = await facts.of(tree.home[q], tree.row[q]), bad = Object.keys(own).filter(k => not.test(k));
      if (bad.length) wrong.push([names.about(q).name, name, bad]);
      if (!tree.gone[q] && FOSSIL.some(key => own[key] && key !== 'ate' && key !== 'lived')) alive.push(names.about(q).name);
    }
  }
  assert.ok(looked > 2500, `only ${looked}`);
  assert.deepEqual(wrong, []);
  assert.deepEqual(alive, [], 'living, with facts that were worked out from fossils');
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
  const squirrel = await point('Forsythia', 'Rodentia');
  assert.ok(['-', undefined].includes((await facts.of(tree.home[squirrel], tree.row[squirrel])).page?.value) && !names.about(squirrel).page, 'a fossil squirrel, not the shrub');
  assert.equal((await of('Pisum sativum')).by, undefined, 'the map shows the name that Linnaeus gave the pea. Kew uses another one, which Lamarck gave');
});

test('values that were taken out by hand are gone', async () => {
  const lines = (await readFile(new URL('../pipeline/curated/facts_left_out.csv', import.meta.url), 'utf8')).trim().split('\n').slice(2).map(l => l.split(','));
  assert.ok(lines.length > 15);
  let seen = 0;
  for (const line of lines) {
    const [name, key] = line, id = line.at(-1), { list } = await search.find(name, 50);
    let own = null;
    if (id) {                                                           // another organism has the same name
      for (const e of list.filter(e => e.name === name)) {
        const p = await tree.locate(e.number);
        if (sourceId(tree.details(p)) === id) own = await facts.of(tree.home[p], tree.row[p]);
      }
    } else own = await of((list.find(e => e.name === name) ?? list.find(e => e.older?.includes(name)))?.name ?? name).catch(() => null);          // the table can have the former name of a species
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
  // Two genera had this name: beetles that are called Cordalia today, and fossil clams that are called Cardiolinka. No branch of the tree has it.
  const found = (await search.find('Cardiolita', 9)).list.filter(e => [e.name, ...e.older].includes('Cardiolita'));
  const leads = await Promise.all(found.map(async e => names.about(await tree.locate(e.number)).name));
  assert.deepEqual(leads.sort(), ['Cardiolinka', 'Cordalia']);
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
  assert.equal(authority('(Linnaeus, 1758)'), 'The brackets mean that the genus, the first part of its name, has changed since then.');
  assert.equal(authority('(Walch 1771)', false, true), '', 'a group never was in another genus');
  assert.equal(authority('(Unger 1845)', true), 'The brackets mean that its name has changed since then.');
  for (const by of ['(Matt.) Liebl., 1784', '(Hook. & Arn.) Manos, Cannon & S.H.Oh, 2008']) assert.match(authority(by, true), /^In brackets: who described it first, under another name\. After them:/);
  assert.equal(authority('Osborn 1905'), 'Described and named in 1905.');
  assert.equal(authority('Miq.', true), 'The person who described and named it.');
  assert.equal(authority('Hook. & Arn.', true), 'The people who described and named it.');
  assert.equal(places('GER FRA', head.areas), 'France and Germany');
  assert.equal(places('KRY GEO', head.areas), 'Crimea and Georgia (U.S.A.)');
  assert.equal(places('KHA AMU KAM KUR MAG PRM SAK', head.areas), 'Russian Far East (7 areas on Kew’s map)');
  for (const names of Object.values(head.areas)) for (const name of names) assert.doesNotMatch(name, /\bIs?\.$|Pen\.|shoto|retto|^[A-Z-]+$/);
});

test('what fossils tell is put into plain words', () => {
  assert.equal(buried('most:river,lake,edge'), 'Mostly river beds or floodplains. Also lakes and the edge of the sea, such as a lagoon or bay');
  assert.equal(buried('amber'), 'Amber, the hardened resin of ancient trees');
  assert.equal(buried('coast,amber,land'), 'Coasts. Also amber, the hardened resin of ancient trees, and places on land');
  assert.equal(type('partial skull|Wyoming|US'), 'Part of a skull from Wyoming, United States. The scientific name belongs to this fossil');
  assert.equal(type('|  |CZ'.replace('  ', '')), 'A fossil from Czechia. The scientific name belongs to this fossil');
  assert.equal(type('skeleton||NL'), 'A skeleton from the Netherlands. The scientific name belongs to this fossil');
  assert.equal(type('exoskeleton in amber||BALTIC'), 'An outer skeleton (exoskeleton) in Baltic amber, from the region around the Baltic Sea. The scientific name belongs to this fossil');
  assert.equal(sizes('skull.l:1355-1394x2;m1.l:25.4x7~'), 'Skull 1.36 to 1.39 m (4.4 to 4.6 ft) long, 2 measured. First lower molar (m1) 2.54 cm (1 in) long on average, 7 measured');
  assert.equal(estimate('6e+06/height'), 'About 6 metric tons (6.6 US tons), worked out from its height at the shoulder');
  assert.match(estimate('1.3e+05-4.8e+05/legs3'), /^About 130 to 480 kg \(290 to 1,100 lb\) for 3 measured animals, worked out from the thickness of their leg bones/);
  assert.equal(estimate('1e+05/teeth', '2e+05/study'), 'Estimates differ: 100 to 200 kg (220 to 440 lb)');
  const meals = { carnivore: 'Other animals', 'insectivore,carnivore': 'Insects and other animals', 'carnivore,omnivore': 'Plants and animals', 'grazer,herbivore': 'Plants', 'grass,browser': 'Grass, leaves and twigs', 'frugivore,omnivore': 'Fruit, other plants and animals', 'detritivore,grazer': 'Remains of dead plants and animals; algae or plants that it grazed', 'carnivore,sieve': 'Other animals; small animals strained from the water' };
  for (const [value, words] of Object.entries(meals)) assert.equal(meal(value), words);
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

test('a long caption ends where a sentence ends', () => {
  const more = ` Then one more sentence follows${' and goes on'.repeat(18)}.`;
  // no full stop inside of these ends a sentence
  for (const first of [
    'This micrograph depicts a group of Clostridium tetani bacteria, responsible for causing tetanus in humans.',
    'A pair of Huia (approx. 1/3 of their size) by J. G. Keulemans, from the book of Dr. W. L. Buller.',
    'Fig. 2. Skull of Stenopterygius sp. MH 432, from the U.S. National Museum, no. 12. Plate 3b. Drawn in 1909.',
    '1. Male and 2. Female of Muntingia calabura var. Trinitensis.',
    'A cat (it was found in 1909. Now it is in London) and its kittens.',
    'Its label says “A cat. Not a dog.” and nothing else.',
    'The title is "Cats. An introduction", and it has 3.5 cm of text by A.B. Smith et al. Nothing else is known!',
    'Is it a cat? Nobody knows...',
  ]) assert.equal(shorten(first + more), first);
  assert.equal(shorten(`First line.\nSecond line, in "two parts."\n${more.trim()}`), 'First line.\nSecond line, in "two parts."');
  const long = `One sentence that is too long for the usual room${' and goes on'.repeat(15)}.`;
  assert.equal(shorten(long + more), long, 'a first sentence that is a little longer stays whole');
  const whole = `A cat. ${'It sleeps. '.repeat(21)}`.padEnd(240, '.');
  assert.equal(shorten(whole), whole);
  assert.ok(shorten(`${whole}.`).length <= 170);
  const almost = `One sentence${' and goes on'.repeat(18)}.`;
  assert.equal(shorten(`${almost} The colors are a guess.`), `${almost} The colors are a guess.`, 'a few words are not worth a button');
});

test('a long caption that has to end inside a sentence says so, and never cuts a word', () => {
  const on = ' and goes on'.repeat(30);
  assert.equal(shorten(`This shrub is called blackthorn (its berries are called sloes)\nNames in other languages, such as Swedish${on}`), 'This shrub is called blackthorn (its berries are called sloes)…');
  assert.equal(shorten(`Curcuma longa, turmeric • Assamese: Halodhi, Haladhi • Bengali: Halud, Holud • Gujarati: Haldar${on}`), 'Curcuma longa, turmeric • Assamese: Halodhi, Haladhi • Bengali: Halud, Holud…');
  assert.equal(shorten(`A skull of an extinct bird that lived in Belgium, drawn from a picture in a study${on}`), 'A skull of an extinct bird that lived in Belgium…');
  const word = shorten(`A skull${on}`);
  assert.ok(word.length > 150 && word.length <= 171 && `A skull${on}`.startsWith(`${word.slice(0, -1)} `) && word.endsWith('…'), word);
  assert.equal(shorten('🦠'.repeat(200)), `${'🦠'.repeat(85)}…`);
  assert.ok(shorten(`x${'🦠'.repeat(200)}`).isWellFormed());
});

test('whoever made a picture is named in full, and only what follows the names has to wait', () => {
  const title = ' A new beetle from the forests of Kenya (Coleoptera, Carabidae), with notes on how it lives and a key to all of the known species of its genus. ZooKeys 842: 1–65. https://doi.org/10.3897/zookeys.842.29243', names = ['John Hawks', 'Steven E. Churchill', 'Darryl J. de Ruiter', 'Eric M. Roberts', 'Hannah Hilbert-Wolf', 'Heather M. Garvin', 'Scott A. Williams', 'Lucas K. Delezene', 'Elen M. Feuerriegel', 'Myra F. Laird', 'Jeremy M. DeSilva', 'Juliet K. Brophy', 'Lee R. Berger', 'Marina Elliott', 'Peter Schmid'];
  const many = Array.from({ length: 14 }, (_, i) => `Someone${i} AB`).join(', ');
  for (const study of ['Moore MR, Jameson ML, Garner BH, Audibert C, Smith ABT, Seidel M (2017)', 'Macpherson, E. & Robainas-Barcia, A. 2015.', `${many}, Last C (2021a)`]) assert.equal(shortenNames(study + title), `${study} …`);
  const wish = 'This photo was taken by Someone A. Else. Please name me as the author.';
  assert.equal(shortenNames(`${wish} I would like to hear from you${' and from you'.repeat(20)}.`), `${wish} …`);
  // names are not sentences: "Steven E." is not the end of one
  const list = names.join(', ');
  assert.ok(list.length > 240 && shortenNames(list) === list, 'a list of names stays whole');
  assert.equal(shortenNames(`${list}, ${list}`), `${names.slice(0, 9).join(', ')} …`);
  assert.equal(shortenNames(`Photo by ${names.join(' / ')} / ${list}`), `Photo by ${names.slice(0, 8).join(' / ')} …`);
});

test('a comma follows a name, but not a sentence', () => {
  for (const text of ['Photo by Scott Bauer.', 'No author was named. Someone assumed (based on copyright claims).', 'Macpherson, E. 2015. …']) assert.ok(isOver(text), text);
  for (const text of ['', 'Someone', 'Marsh, O. C.', 'John Smith Jr.', 'Yu et al.', 'Someone from Harrisburg, U.S.A.', 'Seidel M (2017) …', 'John Hawks, Peter Schmid …']) assert.ok(!isOver(text), text);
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
