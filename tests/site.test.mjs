// Checks the parts of the website that need no browser: search, names, time scale and camera. Run with: node --test tests/
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Camera, TURN } from '../site/js/camera.js';
import { addressIn } from '../site/js/guest-list.js';
import { Landmarks } from '../site/js/landmarks.js';
import { ago, exact, placeOf, ringOf, short, span } from '../site/js/scale.js';
import { NameSearch } from '../site/js/search.js';
import { FLAG, KIND, TreeData } from '../site/js/tree-data.js';
import { dateLabel, dateStory, fossilStory, grouped, inside, Names, remarks } from '../site/js/words.js';

const read = path => readFile(new URL(`../site/data/${path}`, import.meta.url));
const tree = await new TreeData(read).start(), landmarks = await new Landmarks(read).start(tree.ranks);
const search = await new NameSearch(read, landmarks).start(tree.meta), names = new Names(tree, landmarks), sources = JSON.parse(await read('sources.json'));
await search.warm();                    // for misspelled words

/** What people type, and the scientific name that must be among the first answers. */
const EVERYDAY = {
  first: {
    'T-Rex': 'Tyrannosaurus rex', 't rex': 'Tyrannosaurus rex', trex: 'Tyrannosaurus rex', 'Tyrannosaurus rex': 'Tyrannosaurus rex', lion: 'Panthera leo', 'panthera leo': 'Panthera leo', tiger: 'Panthera tigris',
    wolf: 'Canis lupus', wolves: 'Canis lupus', human: 'Homo sapiens', neanderthal: 'Homo sapiens neanderthalensis', 'woolly mammoth': 'Mammuthus primigenius', dodo: 'Raphus cucullatus', 'E. coli': 'Escherichia coli',
    ecoli: 'Escherichia coli', 'blue whale': 'Balaenoptera musculus', 'emperor penguin': 'Aptenodytes forsteri', 'honey bee': 'Apis', 'western honey bee': 'Apis mellifera', 'giant panda': 'Ailuropoda melanoleuca', 'red fox': 'Vulpes vulpes',
    'polar bear': 'Ursus maritimus', megalodon: 'Otodus megalodon', 'dire wolf': 'Aenocyon dirus', 'komodo dragon': 'Varanus komodoensis', shark: 'Selachii', sharks: 'Selachii', spider: 'Araneae', dinosaur: 'Dinosauria',
    dinosaurs: 'Dinosauria', birds: 'Aves', mammals: 'Mammalia', bacteria: 'Bacteria', frog: 'Anura', snake: 'Serpentes', triceratops: 'Triceratops', stegosaurus: 'Stegosaurus', archaeopteryx: 'Archaeopteryx', trilobite: 'Trilobita',
    sunflower: 'Helianthus annuus', potato: 'Solanum tuberosum', ginkgo: 'Ginkgo biloba',
  },
  among: { tyrano: 'Tyrannosaurus', tyranosaurus: 'Tyrannosaurus', veloci: 'Velociraptor', raptor: 'Velociraptor', pterodactyl: 'Pterodactylus', mamoth: 'Mammuthus', elefant: 'Loxodonta africana', panthera: 'Panthera', cat: 'Felis catus', whale: 'Cetacea' },
};

test('names from everyday life lead to the right organism', async () => {
  const wrong = [];
  for (const [ask, name] of Object.entries(EVERYDAY.first)) {
    const { list } = await search.find(ask, 5);
    if (list[0]?.name !== name) wrong.push([ask, name, list.map(e => e.name)]);
  }
  for (const [ask, name] of Object.entries(EVERYDAY.among)) {
    const { list } = await search.find(ask, 12);
    if (!list.some(e => e.name === name)) wrong.push([ask, name, list.map(e => e.name)]);
  }
  assert.deepEqual(wrong, []);
  assert.ok(search.files.size <= 40, `${search.files.size} files are still in memory`);
  assert.equal((await search.find('t', 5)).short, true);
  assert.equal((await search.find('qqqqzzzz', 5)).list.length, 0);
});

test('every landmark is the organism or group that it says', async () => {
  const wrong = [], step = 23;
  for (let i = 0; i < landmarks.all.length; i += step) {
    const mark = landmarks.all[i], p = await tree.locate(mark.number), about = tree.details(p), all = [about.name, ...about.also.map(a => a.name), ...about.nearly.map(n => n.name)];
    if ((!(mark.flags & 1) && !all.includes(mark.name)) || tree.rim[p] !== mark.rim || tree.tips[p] !== mark.tips || !!(mark.flags & 2) !== tree.isExtinct(p)) wrong.push(mark.name);
  }
  assert.deepEqual(wrong, []);
  assert.equal(landmarks.pictures.size, 68);
});

test('an everyday name that was picked by hand is used everywhere, also if the group is only nearly one branch', async () => {
  const wrong = [];
  for (const mark of landmarks.all.filter(m => m.picked && !(m.flags & 1)).filter((m, i) => i % 9 === 0 || ['Asparagales', 'Elapidae', 'Ploceidae'].includes(m.name))) {
    const p = await tree.locate(mark.number), about = names.about(p), { common } = [about, ...about.also, ...about.nearly].find(g => g.name === mark.name) ?? {};
    if ([common].flat()[0] !== mark.common[0]) wrong.push([mark.name, common, mark.common[0]]);
  }
  assert.deepEqual(wrong, []);
  const weavers = await tree.locate(landmarks.all.find(m => m.name === 'Ploceidae').number);
  assert.equal(tree.details(weavers).name, '');
  assert.equal(names.title(weavers), 'Weavers, widowbirds and relatives');
  assert.equal(grouped({ rank: 'family', common: ['Pigeons'], name: 'Columbidae' }), 'The group Pigeons (Columbidae)');
  assert.equal(grouped({ rank: 'genus', common: ['Hibiscus'], name: 'Hibiscus' }), 'The group Hibiscus');
});

test('ages are written correctly', () => {
  assert.deepEqual([66, 1740, 4.25, .3, .0117, 251.9].map(short), ['66 million', '1.74 billion', '4.3 million', '300,000', '11,700', '252 million']);
  assert.deepEqual([145.5, 1250, .05].map(exact), ['145.5 million', '1.25 billion', '50,000']);
  assert.equal(ago(66), '66 million years ago');
  assert.equal(ago(0), 'today');
  assert.equal(span(72.2, 66), '72.2 to 66 million years ago');
  assert.equal(span(1707, 1125), '1.707 to 1.125 billion years ago');
  assert.equal(span(2.58, .004), '2.6 million to 4,000 years ago');
  assert.equal(span(.0117, 0), 'the last 11,700 years');
});

test('the time scale can be read in both directions', () => {
  for (const age of [0, .05, 1, 23.04, 66, 251.9, 538.8, 1700, 4200]) assert.ok(Math.abs(tree.scale.age(tree.scale.place(age)) - age) < 1e-6 * (1 + age), String(age));
  for (const place of [0, .1, .5, .93, 1]) assert.ok(Math.abs(placeOf(ringOf(place)) - place) < 1e-9, String(place));
});

test('a place on the screen and a place on the map belong together at every zoom', async () => {
  const camera = new Camera(tree), wrong = [];
  camera.resize(1225, 913, [84, 1049, 70, 907], [62, 58]);
  for (const name of ['', 'Mammalia', 'Panthera leo', 'Tyrannosaurus rex', 'Orchidaceae', 'Bacteria']) {
    const p = name ? await tree.locate((await search.find(name, 1)).list[0].number) : 0;
    await tree.open(p);
    camera.flyTo(p ? camera.viewOf(p) : camera.viewOfAll());
    for (let i = 0; i < 600 && camera.flight; i++) camera.fly(1 / 60);
    assert.equal(camera.flight, null);
    for (const [x, y] of [[300, 300], [612, 456], [900, 640]]) {
      const [angle, ring] = camera.toMap(x, y), [u, v] = camera.toScreen(angle, ring);
      if (Math.hypot(u - x, v - y) > .5) wrong.push([name, x, y, u, v]);
    }
    if (p) {
      const [x, y] = camera.toScreen(camera.angleOf(p), tree.end[p]);
      if (!(x > 84 && x < 1049 && y > 70 && y < 907)) wrong.push([name, 'is not on the screen', x, y]);
    }
  }
  assert.deepEqual(wrong, []);
  assert.ok(TURN > 6.28);
});

test('dates and fossils are put into plain sentences', async () => {
  const at = async name => {
    const { list } = await search.find(name, 40);
    return names.about(await tree.locate(list.find(e => e.name === name).number));
  };
  const cats = dateStory(await at('Felidae'), sources), rex = fossilStory(await at('Tyrannosaurus rex')), moa = fossilStory(await at('Dinornis robustus'));
  assert.match(cats.says, /^About \d/);
  assert.match(cats.source, /https:\/\/doi\.org\/10\./);
  assert.equal(rex.says, 'Fossils from 72.2 to 66 million years ago');
  assert.equal(moa.says, 'Died out after people reached New Zealand.');
  const lately = fossilStory({ life: null, late: null, flags: FLAG.extinct | FLAG.recent }), unknown = fossilStory({ life: null, late: null, flags: FLAG.extinct });
  assert.equal(lately.says, 'Died out after the year 1500');
  assert.match(lately.more, /IUCN Red List/);
  assert.equal(unknown.says, 'No dated fossils');
  const notes = (flags, isTip = false, rank = 'family') => remarks({ flags, uncertain: 0, line: false, nearly: [], name: 'X', rank }, isTip, !!(flags & FLAG.extinct), null);
  assert.deepEqual(notes(FLAG.extinct | FLAG.fossilId | FLAG.apart), ['This group has not died out. Only extinct members of it are here. Its living members are in other places on this tree.']);
  assert.deepEqual(notes(FLAG.extinct | FLAG.fossilId | FLAG.apart, true, 'genus'), ['This genus has not died out. Only fossils of it are here. Its living members are in other places on this tree.']);
  assert.match(notes(FLAG.unlisted, true, 'species')[0], /^The Catalogue of Life does not list this name/);
  assert.deepEqual(notes(FLAG.extinct | FLAG.fossilId), []);
  assert.equal(inside('Cat family'), 'cat family');
  assert.equal(inside('African elephant'), 'African elephant');
});

test('every key date and every study has a source', () => {
  for (const [what, , , , paper] of sources.key_dates) assert.ok(paper.startsWith('doi:') && sources.papers[paper], what);
  for (const [text, url, year, , short] of sources.studies) assert.ok(text.length > 10 && /^(https?:\/\/|$)/.test(url) && short.replace(/[a-f]$/, '').endsWith(` ${year}`) && short.length < 60, `${short}: ${text}`);
  assert.equal(new Set(sources.studies.map(s => s[4])).size, sources.studies.length, 'each short name stands for one study');
});

test('a card tells what each study says, also if the map uses none of their dates', async () => {
  const papers = { studies: 'ABCDE'.split('').map((letter, i) => [`${letter}. A long reference`, i ? `https://doi.org/10.1/${letter}` : '', 2000 + i, `ot_${i}`, `${letter} and others ${2000 + i}`]), data: [] };
  const say = (ages, age, more = {}) => {
    const { says, more: why, source, second } = dateStory({ kind: age ? KIND.published : KIND.none, age, studies: ages.map((x, study) => ({ study, age: x, ...more[study] })) }, papers);
    return [says, why, source.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|'), ...second.flatMap(s => [s.says, s.more, s.source.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')])];
  };
  assert.deepEqual(say([52.3], 52.3), ['About 52 million years ago', 'From one published study.', 'Source: A and others 2000.']);
  assert.deepEqual(say([52.3], 52.3, [{ low: 41, high: 60.5 }]), ['About 52 million years ago', 'From one published study. Its range is 60.5 to 41 million years ago.', 'Source: A and others 2000.']);
  assert.deepEqual(say([60, 52.3, .43], 52.3), ['About 52 million years ago', 'The middle of 3 published studies, which range from 60 million to 430,000 years ago.', '|A and others 2000: 60 million|B and others 2001|: 52.3 million|C and others 2002|: 430,000 years|']);
  assert.deepEqual(say([52.33, 52.31], 52.32).slice(0, 2), ['About 52 million years ago', 'The middle of 2 published studies, which agree.']);
  assert.deepEqual(say([60, 50], 51).slice(0, 2), ['About 51 million years ago', '2 published studies range from 60 to 50 million years ago. The middle, 55 million, does not fit the splits or fossils around it. So the map uses the closest date in that range that fits.']);
  assert.deepEqual(say([60, 50]), ['Dates disagree', 'So this split has no date on the map, and its place there is only a drawing position.', '', 'Published studies: about 55 million years ago',
    'The middle of 2 published studies, which range from 60 to 50 million years ago. The map uses none of these dates, because none in that range fits the splits or fossils around it.', '|A and others 2000: 60 million|B and others 2001|: 50 million|']);
  assert.deepEqual(say([60]).slice(3), ['One published study: about 60 million years ago', 'The map does not use it, because it does not fit the splits or fossils around it.', 'Source: A and others 2000.']);
  assert.match(say([60, 50, 40, 30, 20], 40)[2], /^\|What each of the 5 studies says\|A and others 2000: 60 million\|/);
  assert.match(dateStory({ kind: KIND.published, age: 55, studies: [{ study: 0, age: 60 }, { study: 1, age: 50 }] }, papers, 1).source, /^<details><summary>What each of the 2 studies says/);      // a phone has little room
  assert.equal(dateLabel({ kind: KIND.none, studies: [{}] }), 'dates disagree');

  const at = async name => {
    const { list } = await search.find(name, 40);
    return names.about(await tree.locate(list.find(e => e.name === name).number));
  };
  const pines = await at('Pinus'), { says, more, source, second } = dateStory(pines, sources);
  assert.equal(pines.studies.length, 4);
  for (const line of ['Leslie and others 2012</a>: 75.2 million', 'Carruthers and others 2026</a>: 76.1 million', 'Jin and others 2021</a>: 98.8 million (range 116 to 83 million)', 'Saladin and others 2017</a>: 125 million (range 144 to 106 million)']) assert.ok(source.includes(line), line);
  assert.match(says, /^About \d+ million years ago$/);
  assert.match(more, /4 published studies.* from 125 to 75\.2 million years ago/);
  assert.deepEqual(second, []);
});

test('a browser never mixes files of two versions of the tree', async () => {
  const asked = [], fetch = globalThis.fetch;
  globalThis.fetch = async (url, { cache }) => {
    asked.push([url.pathname.split('/data/')[1] + url.search, cache]);
    return new Response('{"version":"6109e0dad45d"}');
  };
  try {
    const { read } = await import('../site/js/read.js');
    for (const path of ['sources.json', 'meta.json', 'tree/1.bin']) await read(path);
  } finally {
    globalThis.fetch = fetch;
  }
  assert.deepEqual(asked, [['sources.json', 'default'], ['meta.json', 'no-cache'], ['tree/1.bin?v=6109e0dad45d', 'default']]);
});

test('an address for the guest list is taken as people type and paste it', () => {
  const ann = 'ann@example.com';
  for (const typed of [ann, ' Ann@Example.com\n', 'Ann Example <ann@example.com>', '\u202aann@example.com\u202c', '<Ann@example.com>\u200b ']) assert.equal(addressIn(typed), ann, typed);
  assert.equal(addressIn('a.b-c_d+e@mail.example.co.uk'), 'a.b-c_d+e@mail.example.co.uk');
  for (const typed of ['', 'ann', 'ann@example', '@example.com', 'ann @example.com', 'ann@example.com, ben@example.com', 'Ann <ann@example.com>, Ben <ben@example.com>', '<ann@example.com> <ben@example.com>', 'Ann Example ann@example.com', 'mailto:ann@example.com', 'ann@example..com']) assert.equal(addressIn(typed), '', typed);
});
