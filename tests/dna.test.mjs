// Checks the facts about DNA: the files, known values, which organisms light up on the map, and how everything is put into words.
// Run with: node --test tests/dna.test.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { text, unzip } from '../site/js/bytes.js';
import { Dna, have, letters, living, others, rate, share, tellDna } from '../site/js/dna.js';
import { Landmarks } from '../site/js/landmarks.js';
import { NameSearch } from '../site/js/search.js';
import { TreeData } from '../site/js/tree-data.js';

const read = path => readFile(new URL(`../site/data/${path}`, import.meta.url));
const tree = await new TreeData(read).start(), landmarks = await new Landmarks(read).start(tree.ranks), search = await new NameSearch(read, landmarks).start(tree.meta);
const dna = new Dna(read, tree.meta.version), head = await dna.about(), genomes = await dna.load();

/** Every fact there is: the letters of the sources that it can come from, and what it looks like. DATA.md explains them. */
const ENTRY = 'GCA_\\d{9}\\.\\d+', DOI = '10\\.\\d{4,}/\\S+', KEYS = {
  entry: ['G', `${ENTRY};[0-3](;[^;]*(;(breed|variety|line|strain) [^;]+)?)?`],
  part: ['G', ENTRY],
  letters: ['G', '[1-9]\\d{4,11}'],
  genes: ['G', '[1-9]\\d{1,5}(;GCF_\\d{9}\\.\\d+)?'],
  first: ['GJ', `(199[0-9]|20\\d\\d)(;${DOI})?`],
  size: ['VEJ', `[1-9]\\d{6,11}(;${DOI})?`],
  chromosomes: ['ABC', '(n?[1-9]\\d*\\+?|\\d+-\\d+)'],
  told: ['J', '[A-Z][\\w ]+\\??;10\\.\\d{4,}/[^\\s;]+;([A-Z][\\w, ]+)?;[A-Z].+\\.'],
};
for (const [key, [from, form]] of Object.entries(KEYS)) KEYS[key] = [from, new RegExp(`^${form}$`)];

/** The facts of a file, as [row, { key: { value, source } }]. */
const lines = async file => text.decode(await unzip(await read(`dna/${file}.bin`))).split('\n').filter(Boolean).map(line => {
  const [row, ...list] = line.split('\t');
  return [+row, Object.fromEntries(list.map(part => [part.split('=')[0], { source: part[part.indexOf('=') + 1], value: part.slice(part.indexOf('=') + 2) }])), list.length];
});
const plain = html => html.replace(/<span class="bars".*<span class="hidden-text">.*?<\/span>/, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

async function point(name) {
  const hit = (await search.find(name, 50)).list.find(e => e.name === name);
  assert.ok(hit, `${name} is not in the tree`);
  return tree.locate(hit.number);
}
const of = async name => {
  const p = await point(name);
  return dna.of(tree.home[p], tree.row[p]);
};
const words = (facts, how = { title: 'Lion' }) => Object.fromEntries(tellDna(facts, head, how).map(r => [r.label, plain(r.html)]));
const fact = (source, value) => ({ source, value });

test('every file is complete, and every fact about DNA has a source and words', async () => {
  const wrong = [], count = {}, cited = new Set(), used = new Set();
  let most = 0;
  await Promise.all(Array.from({ length: tree.meta.files.tree }, async (_, file) => {
    const rows = new Set();
    for (const [row, own, many] of await lines(file)) {
      const no = why => wrong.push([file, row, why]), is = key => own[key]?.value;
      if (rows.has(row) || !Number.isInteger(row) || !many || many !== Object.keys(own).length) no('a row that is there twice or empty');
      rows.add(row);
      for (const [key, { source, value }] of Object.entries(own)) {
        count[key + source] = (count[key + source] || 0) + 1;
        used.add(source);
        const [from, form] = KEYS[key.replace(/\d+$/, '')] || ['', /^$/];
        if (!from.includes(source) || !form.test(value)) no(`${key}=${source}${value}`);
        if ((source === 'J') !== /;10\./.test(value)) no(`${key} has a paper and another source, or none of the two`);
        if (source === 'J') cited.add(value.split(';')[1]);
      }
      for (const key of ['letters', 'size']) most = Math.max(most, parseInt(is(key)) || 0);
      // what belongs together
      if (is('entry') ? !is('first') || is('part') : is('letters') || is('genes') || is('first')) no('a genome without a year, or the other way around');
      if (is('genes') && !is('letters')) no('genes of a genome that is not shown');
      if (own.size?.source === 'E' && is('letters')) no('an estimate beside a genome');
      if (is('size') && +is('letters') > 1.12 * parseInt(is('size'))) no('more letters than there are');
      if (is('size') && is('letters') && is('entry').split(';')[1] === '3') no('read from end to end, but with another size');
      if (Object.keys(own).filter(key => key.startsWith('told')).some((key, i) => key !== `told${i + 1}`)) no('the rows from papers are not numbered from 1 on');
      // its words
      const told = tellDna(own, head, { title: 'A very long name' });
      if (!told.length || new Set(told.map(r => r.label)).size < told.length) no(`no row, or two with one name: ${told.map(r => r.label)}`);
      for (const { label, html, sources } of told) {
        const says = plain(html);
        if (!/^[A-Z0-9]/.test(says) || !says.endsWith('.') && !/letters( read)?$/.test(says) || /undefined|NaN|null|\.\.|,,| ,/.test(html)) no(`${label}: ${says}`);
        if (!sources.length || sources.some(([name, url]) => !name || !/^https:\/\/\S+$/.test(url))) no(`${label} has no source`);
      }
    }
  }));
  assert.deepEqual(wrong.slice(0, 20), []);
  assert.ok(count.told1J > 130 && count.told2J > 120, JSON.stringify(count));
  assert.equal(most, 160e9, 'the tour about DNA says that this is the largest genome known');
  assert.ok(count.entryG > 60000 && count.genesG > 30000 && count.sizeV > 7000 && count.sizeE > 1000 && count.sizeJ > 100 && count.chromosomesC > 15000 && count.chromosomesA > 900 && count.chromosomesB > 900, JSON.stringify(count));
  // every source and paper is used, and says how it wants to be cited
  assert.deepEqual([Object.keys(head.sources).sort(), Object.keys(head.papers).sort()], [[...used].sort(), [...cited].sort()]);
  for (const [letter, s] of Object.entries(head.sources)) assert.ok(s.name && s.use && (letter === 'J' || /^https:\/\//.test(s.url) && s.by && (letter === 'G' || s.short)), letter);
  for (const [doi, [by, title, journal]] of Object.entries(head.papers)) assert.ok(/ (19|20)\d\d$/.test(by) && title && /\d/.test(journal), doi);
});

test('the organisms that light up are on the tree, have a genome on their page, and are counted once', async () => {
  const t = await new TreeData(read).start();
  for (let file = 1; file < t.meta.files.tree; file++) await t.want(file, 1);
  const at = new Int32Array(t.meta.points), year = new Map(), unlisted = new Set(), told = new Set(), rank = p => (t.named[p] ? t.ranks[t.rank[p]] : ''), wrong = [];
  for (let p = 0; p < t.count; p++) at[t.number[p]] = p;
  await Promise.all(t.texts.map(async (_, file) => {
    for (const [row, own] of await lines(file)) {
      if (own.entry) year.set(`${file} ${row}`, +own.first.value.slice(0, 4));
      else if (own.told1?.value.startsWith('Genome;')) unlisted.add(`${file} ${row}`);
      if (own.told1) told.add(`${file} ${row}`);
    }
  }));
  const page = p => t.named[p] && year.get(`${t.home[p]} ${t.row[p]}`), first = new Map();
  for (let p = 0; p < t.count; p++) {           // a species lights up with the first genome of its parts, such as the wolf with the dog
    let q = p;
    while (q > 0 && !(rank(q) === 'species' && page(q))) q = t.parent[q];
    if (page(p) && q > 0) first.set(q, Math.min(page(p), first.get(q) ?? 9999));
  }

  // each list holds what it should, in order, with the year that the page shows
  const KINDS = { living: ['species'], gone: ['species'], strain: ['strain or sample', ''], subspecies: ['subspecies'], variety: ['variety'], form: ['forma'] }, lit = new Set();
  for (const [kind, { list, years }] of Object.entries(genomes.all)) {
    list.forEach((n, i) => {
      const p = at[n];
      if (i && list[i - 1] >= n || !KINDS[kind].includes(rank(p)) && kind !== 'strain' || kind === 'strain' && ['species', 'subspecies', 'variety', 'forma'].includes(rank(p))) wrong.push([kind, n, rank(p)]);
      if (kind === 'living' && t.isExtinct(p) || kind === 'gone' && !t.isExtinct(p)) wrong.push([kind, t.name(p), 'extinct or not']);
      if ((first.get(p) ?? page(p)) !== genomes.start + years[i]) wrong.push([t.name(p), page(p), first.get(p), genomes.start + years[i]]);
      lit.add(p);
    });
  }
  assert.deepEqual(wrong.slice(0, 20), []);

  // whoever has a genome on its page lights up, by itself or with its species
  const dark = [];
  for (let p = 0; p < t.count; p++) {
    if (!page(p) || lit.has(p)) continue;
    let q = t.parent[p];
    while (q > 0 && !(lit.has(q) && rank(q) === 'species')) q = t.parent[q];
    if (q <= 0) dark.push(t.name(p));
  }
  assert.deepEqual(dark.slice(0, 20), []);

  // the page of an extinct species with a genome that is not in NCBI's list says that it stays dark
  const bright = [];
  for (let p = 0; p < t.count; p++) if (t.named[p] && t.isExtinct(p) && unlisted.delete(`${t.home[p]} ${t.row[p]}`) && !genomes.dark(t.number[p], t.size[p], true)) bright.push(t.name(p));
  assert.deepEqual(bright, []);
  assert.ok(unlisted.size < 5, 'the others count as living');

  // and the About page says for how many extinct ones papers tell something
  let many = 0;
  for (let p = 0; p < t.count; p++) if (t.named[p] && t.isExtinct(p) && told.has(`${t.home[p]} ${t.row[p]}`)) many++;
  assert.match(await readFile(new URL('../site/js/about.js', import.meta.url), 'utf8'), new RegExp(`For about ${Math.round(many / 10) * 10} extinct species and subspecies, the page says`), `${many} now`);

  // a point is dark if nobody in its branch has a genome, and neither has the living species that it is a part of
  const unlike = [], since = new Map([...lit].map(p => [p, first.get(p) ?? page(p)])), [oldest, newest] = genomes.years;
  for (const year of [oldest, 2003, 2014, newest]) {
    const has = new Uint8Array(t.count), around = new Uint8Array(t.count), known = p => since.get(p) <= year;
    genomes.show(year);
    for (let p = t.count - 1; p > 0; p--) if (has[p] ||= +known(p)) has[t.parent[p]] = 1;
    for (let p = 1; p < t.count; p++) {
      const gone = t.isExtinct(p);
      around[p] = around[t.parent[p]] || rank(p) === 'species' && !gone && known(p) ? 1 : 0;
      if (genomes.dark(t.number[p], t.size[p], gone) !== !(has[p] || around[p] && !gone)) unlike.push([t.name(p), year]);
    }
  }
  // the same for the well-known names on the map, before their part of the tree has loaded
  for (let year = oldest; year <= newest; year++) {
    genomes.show(year);
    for (const { name, number, tips, flags, group } of landmarks.all) {
      if ((!group || landmarks.pictures.has(number)) && genomes.dark(number, tips, !!(flags & 2)) !== genomes.dark(number, t.size[at[number]], t.isExtinct(at[number]))) unlike.push([name, year, 'by its name']);
    }
  }
  assert.deepEqual(unlike.slice(0, 20), []);

  // how many living species a group has
  const before = new Uint32Array(t.meta.points + 1), groups = [];
  for (let n = 0; n < t.meta.points; n++) before[n + 1] = before[n] + (rank(at[n]) === 'species' && !t.isExtinct(at[n]));
  assert.deepEqual([head.living, head.seen], [before.at(-1), genomes.all.living.list.length]);
  for (const [n, species] of genomes.species) {
    const p = at[n], all = before[n + t.size[p]] - before[n];
    if (all !== species || genomes.of(t, p).living > all) groups.push([t.name(p), species, all]);
  }
  for (let p = 1; p < t.count; p++) {
    if (t.named[p] && !t.isTip(p) && !/species|strain|variety|forma/.test(rank(p)) && rank(p) && genomes.of(t, p).living && !genomes.species.has(t.number[p])) groups.push([t.name(p), 'is not counted']);
  }
  assert.deepEqual(groups.slice(0, 20), []);

  // an animal and a plant can have the same name. At most one of them has the genome
  const seen = new Map(), twice = [];
  for (const p of lit) if (rank(p) === 'species') (seen.get(t.name(p)) || seen.set(t.name(p), []).get(t.name(p))).push(p);
  for (const [name, points] of seen) if (points.length > 1) twice.push(name);
  assert.deepEqual(twice, []);
});

test('well-known species have the numbers of the textbooks', async () => {
  const wrong = [], near = (name, what, got, want, by = .1) => Math.abs(got / want - 1) > by && wrong.push([name, what, got, want]);
  // letters read, in millions
  for (const [name, want] of Object.entries({ 'Homo sapiens': 3100, 'Mus musculus': 2700, 'Gallus gallus': 1050, 'Danio rerio': 1400, 'Drosophila melanogaster': 140, 'Caenorhabditis elegans': 100, 'Saccharomyces cerevisiae': 12.1,
    'Mycoplasma genitalium': .58, 'Plasmodium falciparum': 23, 'Oryza sativa': 385, 'Ambystoma mexicanum': 29000, 'Neoceratodus forsteri': 35000 })) near(name, 'letters', (await of(name)).letters?.value / 1e6, want);
  // chromosomes
  for (const [name, want] of Object.entries({ 'Homo sapiens': 46, 'Pan troglodytes': 48, 'Canis lupus familiaris': 78, 'Felis catus': 38, 'Equus caballus': 64, 'Bos taurus': 60, 'Ovis aries': 54, 'Rattus norvegicus': 42, 'Gallus gallus': 78,
    'Drosophila melanogaster': 8, 'Arabidopsis thaliana': 10, 'Oryza sativa': 24, 'Zea mays': 20, 'Triticum aestivum': 42, 'Allium cepa': 16, 'Solanum lycopersicum': 24, 'Pisum sativum': 14, 'Paris japonica': 40 })) {
    const got = (await of(name)).chromosomes?.value;
    if (parseInt(got) !== want) wrong.push([name, 'chromosomes', got, want]);
  }
  // measured sizes, in millions: Kew's database for plants, papers for animals
  for (const [name, want] of Object.entries({ 'Paris japonica': 149000, 'Arabidopsis thaliana': 157, 'Triticum aestivum': 16900, 'Allium cepa': 16400, 'Drosophila melanogaster': 175, 'Tmesipteris oblanceolata': 160450 })) near(name, 'size', parseInt((await of(name)).size?.value) / 1e6, want);
  // the year of the first genome
  for (const [name, want] of Object.entries({ 'Homo sapiens': 2001, 'Saccharomyces cerevisiae': 1996, 'Caenorhabditis elegans': 1998, 'Drosophila melanogaster': 2000, 'Mycoplasma genitalium': 1995, 'Mus musculus': 2002, 'Thylacinus cynocephalus': 2019 })) {
    const got = (await of(name)).first?.value.slice(0, 4);
    if (+got !== want) wrong.push([name, 'first genome', got, want]);
  }
  near('Homo sapiens', 'genes', head.people.genes, 20000, .05);
  assert.deepEqual(wrong, []);
  assert.deepEqual(await of('Tyrannosaurus rex'), {}, 'no DNA is known of it');
  // two birds have been called "major", and two "striata". NCBI gives each pair one number, but each bird has its own page
  for (const [name, want] of Object.entries({ 'Dendrocopos major': true, 'Xiphocolaptes major': false, 'Muscicapa striata': true, 'Setophaga striata': true })) assert.equal(!!(await of(name)).entry, want, name);
  assert.notEqual((await of('Muscicapa striata')).entry.value, (await of('Setophaga striata')).entry.value);
  // a genome that holds both copies of each chromosome, or that does not fit the measured size, has no number of letters
  assert.ok((await of('Ipomoea batatas')).entry && !(await of('Ipomoea batatas')).letters);
});

test('the years only add genomes, and each group counts its own', async () => {
  const { years: [first, last], all } = genomes, lit = [];
  for (let year = first; year <= last; year++) {
    genomes.show(year);
    lit.push(genomes.then.living.length);
    assert.equal(genomes.lit.length, Object.values(genomes.then).reduce((n, list) => n + list.length, 0));
  }
  assert.ok(first === 1995 && lit[0] >= 1 && lit.every((n, i) => !i || n >= lit[i - 1]), String(lit));
  assert.deepEqual([lit.at(-1), genomes.lit.length], [all.living.list.length, genomes.every.list.length]);

  genomes.show(2005);
  const cats = await point('Felidae'), lion = await point('Panthera leo'), human = await point('Homo sapiens');
  assert.deepEqual([genomes.has(tree.number[human]), genomes.has(tree.number[lion])], [true, false], 'people in 2001, lions much later');
  assert.ok(genomes.of(tree, cats, true).living < genomes.of(tree, cats).living);
  genomes.show(last);
  assert.ok(genomes.has(tree.number[lion]) && !genomes.has(tree.number[cats]));
  const { living: n, species } = genomes.of(tree, cats);
  assert.ok(n >= 24 && species >= 40 && n < species, `${n} of ${species} cats`);
  assert.equal(genomes.seen(tree.number[lion], tree.number[lion] + tree.size[lion]), 1, 'its subspecies are not counted again');
  assert.deepEqual(genomes.of(tree, await point('Trilobita')), { living: 0, gone: 0, strain: 0, subspecies: 0, variety: 0, form: 0, species: undefined });
  assert.ok(genomes.of(tree, await point('Mycobacterium')).strain > 1000, 'the strains of M. tuberculosis, which is not one single branch');

  // the closest relative with a genome: no other species with one is closer
  const without = await point('Leopardus braccatus'), { branch, number, alone } = genomes.near(tree, without, []);
  assert.ok(!genomes.has(tree.number[without]) && genomes.has(number) && branch > 0 && typeof alone === 'boolean');
  const inside = tree.line(without).filter(p => tree.number[p] > tree.number[branch]);
  assert.ok(number > tree.number[branch] && number < tree.number[branch] + tree.size[branch] && inside.every(p => !genomes.seen(tree.number[p], tree.number[p] + tree.size[p])));
});

test('counts, letters and chromosomes are put into words', () => {
  const none = { living: 0, gone: 0, strain: 0, subspecies: 0, variety: 0, form: 0, species: 7 };
  assert.equal(living({ ...none, living: 24, species: 43 }), '24 of its 43 living species');
  assert.equal(living({ ...none, living: 44927, species: 2269510 }, true), '44,927 of 2,269,510 living species');
  assert.deepEqual([living({ ...none, living: 5, species: 5 }), living({ ...none, living: 1, species: 1 }), living({ ...none, living: 2, species: undefined }), living(none)], ['all 5 of its living species', 'its only living species', '2 living species', '']);
  assert.deepEqual([living({ ...none, living: 5, species: 5 }, true), living({ ...none, living: 1, species: 1 }, true)], ['all 5 living species', 'the only living species']);
  assert.deepEqual(others({ ...none, gone: 2, strain: 1862, subspecies: 5 }), ['2 extinct species', '1,862 strains', '5 subspecies of other species']);
  assert.deepEqual([others({ ...none, living: 3, subspecies: 1 }), others({ ...none, gone: 1 }), others({ ...none, living: 3, subspecies: 5 }), others({ ...none, gone: 1, variety: 2, form: 1 })],
    [['1 subspecies of another species'], ['1 extinct species'], ['5 subspecies of other species'], ['1 extinct species', '2 varieties', '1 form of other species']]);
  assert.deepEqual([others({ ...none, subspecies: 1 }), others({ ...none, variety: 2, form: 1 })], [['1 subspecies'], ['2 varieties', '1 form']], 'without a species there are no others');
  assert.deepEqual([share(none), share(none, { extinct: true }), share({ ...none, living: 3, strain: 1 })], ['none of its living species', '', '3 of its 7 living species and 1 strain of another species']);
  const coli = { ...none, living: 2, strain: 3102, species: undefined };          // the place of E. coli, which is not one single branch: these are its own strains
  assert.deepEqual([share(coli, { own: true }), share(coli), others(coli, true)], ['2 living species and 3,102 strains', '2 living species and 3,102 strains of other species', ['3,102 strains']]);
  assert.deepEqual([have({ ...none, living: 1 }), have({ ...none, living: 1, strain: 1 })], ['has', 'have']);
  assert.deepEqual([rate({ living: 44927, species: 2269510 }), rate({ living: 224, species: 2269510 }), rate({ living: 999, species: 1000 }), rate({ living: 3, species: 7 }), rate({ living: 0, species: 5000 })],
    ['about 2 of every 100', 'fewer than 1 of every 100', 'about 99 of every 100', '', '']);
  assert.deepEqual([3117000000, 2298000000, 94260000000, 580100, 23290000, 999999999, 149000000000].map(letters), ['3.1 billion', '2.3 billion', '94.3 billion', '580,000', '23.3 million', '1 billion', '149 billion']);

  const chromosomes = (source, value, how) => words({ chromosomes: fact(source, value) }, how).Chromosomes;
  assert.equal(chromosomes('A', '38'), '38, in 19 pairs. People have 46.');
  assert.equal(chromosomes('A', '46', { title: 'Human', human: true }), '46, in 23 pairs.');
  assert.equal(chromosomes('A', '23'), '23 in males, which have only one sex chromosome. Females have two. People have 46.');
  assert.equal(chromosomes('B', '72-76'), '72 to 76, counted under a microscope. People have 46.');
  assert.equal(chromosomes('C', '42+'), '42 in most studies. People have 46.');
  assert.equal(chromosomes('C', 'n11+'), '11 in the green plant, in most studies. It has one set of them. People have 46, in two sets.');
});

test('pages of extinct species tell what papers say about their DNA', async () => {
  const mammoth = tellDna(await of('Mammuthus primigenius'), head, { title: 'Woolly mammoth' }), dodo = words(await of('Raphus cucullatus'), { title: 'Dodo' });
  assert.match(plain(mammoth[0].html), /^Read Whole genomes were read from two mammoths in 2015\. /);
  assert.deepEqual([mammoth[0].label, mammoth[0].sources], ['Genome', [['Palkopoulou and others 2015', 'https://doi.org/10.1016/j.cub.2015.04.007']]]);
  assert.equal(words(await of('Mammuthus primigenius')).Relatives, 'Its closest living relative is the Asian elephant.');
  assert.match(dodo['DNA read'], /^From its mitochondria These parts of a cell have a little DNA of their own\. It was read from /);
  assert.match(dodo.Relatives, /Its closest living relative is the Nicobar pigeon\.$/);
  // one that is in NCBI's list as well has its genome from there
  const wolf = tellDna(await of('Thylacinus cynocephalus'), head, { title: 'Thylacine' }).map(r => r.label);
  assert.deepEqual([wolf[0], wolf.includes('Read from'), new Set(wolf).size], ['Genome', true, wolf.length]);

  const [paper, [by]] = Object.entries(head.papers)[0], [row] = tellDna({ told1: fact('J', `DNA read;${paper};From its chloroplasts;It is from *Homo*; not from <b>bones</b>.`) }, head, { title: 'Plant' });
  assert.deepEqual(row, { label: 'DNA read', sources: [[by, `https://doi.org/${paper}`]],
    html: '<b>From its chloroplasts</b><span>These green parts of a plant cell have a little DNA of their own. It is from <i class="science">Homo</i>; not from &lt;b&gt;bones&lt;/b&gt;.</span>' });
  assert.equal(words({ told1: fact('J', `Relatives;${paper};;It stands alone.`) }).Relatives, 'It stands alone.');
});

test('a page says what was read, what was measured, and what is only an estimate', () => {
  const genome = { entry: fact('G', 'GCA_000000001.1;2'), letters: fact('G', '2298000000'), first: fact('G', '2019') };
  assert.deepEqual(words(genome), { Genome: '2.3 billion letters read Put together into chromosomes. There can be gaps.', 'First genome': 'In NCBI’s list since 2019.' });
  assert.match(words({ ...genome, entry: fact('G', 'GCA_000000001.1;3;Panthera <i>leo;breed Big <b>') }).Genome, /Read from end to end, without gaps\. NCBI lists it as Panthera &lt;i&gt;leo \. It is from the breed Big &lt;b&gt;\.$/, 'and what others typed is no HTML');
  assert.match(words({ ...genome, entry: fact('G', 'GCA_000000001.1;0') }).Genome, /Still in pieces that are not put together into chromosomes\.$/);
  assert.equal(words({ entry: fact('G', 'GCA_000000001.1;2'), first: fact('G', '2019') }).Genome, 'It has been read Put together into chromosomes. There can be gaps.');
  assert.deepEqual(words({ part: fact('G', 'GCA_000000001.1') }), { Genome: 'NCBI’s list has only a small part of it.' });
  assert.equal(words({ size: fact('E', '2600000000') })['Genome size'], 'About 2.6 billion letters Estimated by the Darwin Tree of Life project, from the first letters that it read.');
  const paper = Object.keys(head.papers)[0], [by] = head.papers[paper], row = tellDna({ size: fact('J', `5700000000;${paper}`) }, head, { title: 'Megamouth shark' })[0];
  assert.deepEqual([plain(row.html), row.sources], ['About 5.7 billion letters Measured.', [[by, `https://doi.org/${paper}`]]]);
  assert.deepEqual([words({ ...genome, first: fact('J', `2001;${paper}`) })['First genome'], tellDna({ first: fact('J', `2001;${paper}`) }, head, { title: 'Human' })[0].sources], ['Published in 2001.', [[by, `https://doi.org/${paper}`]]]);
  assert.match(words({ ...genome, size: fact('V', '4000000000') })['Genome size'], /Measured\. That is more than was read\. Parts that repeat many times are hard to read, and many plants have several sets of chromosomes\.$/);
  assert.match(words({ ...genome, size: fact('V', '2350000000') })['Genome size'], /Measured\.$/);
  // beside a bar, both numbers have the same unit, or each one has its own
  const bars = value => tellDna({ ...genome, letters: fact('G', value) }, head, { title: 'Lion' })[0].html.match(/<span>([^<]*)<\/span>/g).map(plain);
  assert.deepEqual([bars('2298000000').slice(0, 4), bars('580100').slice(0, 4)], [['Lion', '2.3', 'Human', '3.1'], ['Lion', '580,000', 'Human', '3.1 billion']]);
  assert.equal(tellDna(genome, head, { title: 'Human', human: true })[0].html.includes('bars'), false, 'people are not compared with themselves');
});
