// Checks the texts of the guided tours against the real tree. Run with: node --test tests/tours.test.mjs
// With TIMETREE_FILE=... (see pipeline/MEMBERS.md) the same checks run on the tree that approved people see.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Dna } from '../site/js/dna.js';
import { Landmarks } from '../site/js/landmarks.js';
import { NameSearch, words } from '../site/js/search.js';
import { TimeTree } from '../site/js/timetree.js';
import { addressOf, headline, markup, partingOf, partsOf, placesOf, plain, secondsFor, Tours } from '../site/js/tours.js';
import { KIND, TreeData } from '../site/js/tree-data.js';
import { Names } from '../site/js/words.js';

const read = path => readFile(new URL(`../site/data/${path}`, import.meta.url));
const tree = await new TreeData(read).start(), landmarks = await new Landmarks(read).start(tree.ranks);
const search = await new NameSearch(read, landmarks).start(tree.meta), names = new Names(tree, landmarks), tours = new Tours(read);
await tours.load();
if (process.env.TIMETREE_FILE) tree.layOver(await TimeTree.from(await readFile(process.env.TIMETREE_FILE), tree.meta));

const stops = tours.list.flatMap(tour => tour.stops.map((stop, i) => ({ ...stop, tour, where: `${tour.id} ${i + 1}` })));
const texts = stop => [stop.title, stop.text, stop.term, stop.unsure, stop.more?.[0]].filter(Boolean);
const points = new Map();
/** The point with exactly this address. */
async function find(address) {
  if (points.has(address)) return points.get(address);
  const plainName = address.slice(1).replace(/\.[op]\d+$/, '').replaceAll('_', ' '), { list } = await search.find(plainName, 60);
  for (const e of list.filter(e => words(e.name).join(' ') === words(plainName).join(' '))) {
    const p = await tree.locate(e.number);
    if (names.address(p) !== address) continue;
    await tree.open(p);
    points.set(address, p);
    return p;
  }
  if (address === '#Life.o0') return 0;
  return -1;
}
const splitOf = async ({ split }) => (Array.isArray(split) ? partingOf(tree, await find(split[0]), await find(split[1])) : find(split));

test('every stop is complete, and every source is used', () => {
  assert.equal(new Set(tours.list.map(tour => tour.id)).size, tours.list.length);
  const used = new Set();
  for (const tour of tours.list) {
    assert.ok(tour.name && tour.about && ['time', 'tree'].includes(tour.through), tour.id);
    assert.ok(!tour.plays || tour.through === 'time');
  }
  for (const stop of stops) {
    assert.ok(stop.title && stop.text, stop.where);
    assert.equal([stop.age, stop.split, stop.big].filter(x => x !== undefined).length, 1, `${stop.where} has one thing in large letters`);
    assert.ok(!stop.big || stop.unit, stop.where);
    assert.ok(stop.tour.through === 'time' ? !stop.view : stop.show === undefined && (stop.view || stop.split), stop.where);
    assert.ok(stop.bright === undefined || (stop.bright === true && stop.light?.length), `${stop.where}: only a stop that lights something up can keep the rest brighter`);
    if (stop.genomes !== undefined) assert.ok(stop.genomes === true && stop.view === '#Life.o0' && !stop.light && !stop.more, `${stop.where} lights up the genomes of all life and nothing else, and its last link is the button that plays the years`);
    else assert.ok(stop.tour.through === 'time' || stop.light?.length, `${stop.where} lights something up`);
    assert.ok(stop.sources.length, `${stop.where} has a source`);
    for (const key of stop.sources) {
      assert.ok(tours.sources[key], `${stop.where}: ${key}`);
      used.add(key);
    }
    for (const text of texts(stop)) assert.doesNotMatch(plain(text), /[*[\]#]|\s\s|^\s|\s$/, stop.where);
    assert.ok(plain(stop.text).split(' ').length <= 60, `${stop.where} is short`);
  }
  assert.deepEqual(Object.keys(tours.sources).filter(key => !used.has(key)), []);
  for (const [name, url] of Object.values(tours.sources)) {
    assert.match(url, /^https:\/\/\S+$/);
    assert.match(name, /\S/);
  }
  assert.equal(new Set(Object.values(tours.sources).map(([, url]) => url)).size, Object.keys(tours.sources).length, 'no paper is listed twice');
});

test('no date from TimeTree is in the tours', async () => {
  assert.doesNotMatch(String(await read('tours.json')), /timetree/i);
  // splits show the date of the map. These were checked by hand, so they are the same with TimeTree's dates and without
  for (const stop of stops.filter(stop => stop.split)) assert.equal(names.about(await splitOf(stop)).kind, KIND.key, stop.where);
});

test('everything that a stop names is on the map', async () => {
  const links = new Set(stops.flatMap(stop => [...placesOf(stop), ...texts(stop).flatMap(text => [...text.matchAll(/\]\((#[^)]+)\)/g)].map(m => m[1])), ...(stop.more ? stop.more[1].split('/').slice(1).map(part => `#${part}`) : [])]));
  assert.ok(links.size > 80);
  const lost = [];
  for (const address of links) if (await find(address) < 0) lost.push(address);
  assert.deepEqual(lost, []);
  for (const stop of stops) if (stop.more) assert.match(stop.more[1], /^#trace\/[^/]+\/[^/]+/);
});

test('what a stop lights up is inside the part of the tree that it shows', async () => {
  for (const stop of stops.filter(stop => stop.tour.through === 'tree')) {
    const shown = await splitOf({ split: stop.view ?? stop.split }), end = tree.rim[shown] + tree.tips[shown];
    for (const address of stop.light || []) {
      const p = await find(address);
      assert.ok(tree.rim[p] >= tree.rim[shown] && tree.rim[p] + tree.tips[p] <= end, `${stop.where}: ${address} is outside ${names.title(shown)}`);
    }
  }
});

test('the tour about DNA tells the same numbers as the rest of the site', async () => {
  const { stops: told } = tours.find('dna'), dna = new Dna(read, tree.meta.version), { living, seen, people } = await dna.about(), genomes = await dna.load(), alike = JSON.parse(await read('alike.json'));
  const says = (n, words) => assert.ok(`${told[n - 1].big} ${told[n - 1].unit}. ${plain(told[n - 1].text)}`.includes(words), `stop ${n} should say: ${words}`);
  // how alike people and others are
  const to = name => alike.scale.find(([other]) => other === name), [, , whole, doi] = alike.whole.find(([a, b]) => a === alike.people && b === to('Chimp')[2]);
  says(2, `we are ${to('Chimp')[1]}% like chimpanzees, ${to('Mouse')[1]}% like mice and ${to('Chicken')[1]}% like chickens`);
  assert.ok(alike.closer < alike.further, 'more alike does not always mean more closely related');
  says(7, `${whole}% of the letters are the same`);
  assert.equal(tours.sources.chimp[1], `https://doi.org/${doi}`);
  // how large genomes are, in billions of letters
  const size = async address => {
    const p = await find(address), facts = await dna.of(tree.home[p], tree.row[p]);
    return parseInt(facts.size.value) / 1e9;
  };
  const onion = await size('#Allium_cepa.o781600');
  says(8, `${Math.round(onion)} billion letters in the genome of an onion`);
  assert.equal(Math.round(onion / people.letters * 1e9), 5);
  says(8, 'about five times as many letters as ours');
  says(8, `The largest genome known, with ${Math.round(await size('#Tmesipteris_oblanceolata.o78175'))} billion letters`);
  // how many species have a genome
  const share = async address => {
    const { living, species } = genomes.of(tree, await find(address));
    return 100 * living / species;
  };
  says(10, `${Math.round(100 * seen / living)} in 100 living species`);
  says(10, `${Math.round(100 * seen / living)} of every 100 living species: ${Math.round(await share('#Aves.o81461'))} of 100 birds, but not even 1 of 100 beetles`);
  assert.ok(await share('#Coleoptera.o865243') < 1);
});

test('tours through time go from the past to today, and what they light up was there', async () => {
  for (const tour of tours.list.filter(tour => tour.through === 'time')) {
    let before = Infinity;
    for (const [i, stop] of tour.stops.entries()) {
      const where = `${tour.id} ${i + 1}`, told = stop.split ? names.about(await splitOf(stop)).age : stop.age, age = stop.show ?? stop.age;
      if (told === undefined) continue;                               // no moment, only a number in large letters
      assert.ok(told < before, where);
      before = told;
      if (stop.show !== undefined) assert.ok(stop.show <= told && stop.show > told * .88, `${where} shows a moment close to its age`);
      if (stop.split) assert.ok(tree.scale.ring(age) > tree.ring[await splitOf(stop)], `${where} shows both branches`);
      for (const address of age ? stop.light || [] : []) {
        const p = await find(address), life = tree.lives.get(p);
        if (tree.isTip(p) && tree.isExtinct(p)) assert.ok(life.first[0] >= age && life.last[1] * .997 <= age, `${where}: ${address} has fossils of ${life.first[0]} to ${life.last[1]}, not ${age}`);
        else assert.ok(tree.end[p] >= tree.scale.ring(age) * .999, `${where}: ${address} was gone`);
      }
    }
  }
});

test('texts are turned into HTML', () => {
  assert.equal(markup('*T. rex* & [a *Velociraptor*](#Velociraptor.p38561)'), '<i class="science">T. rex</i> &amp; <a href="#Velociraptor.p38561">a <i class="science">Velociraptor</i></a>');
  assert.equal(markup('<b>[x](javascript:alert)</b>'), '&lt;b&gt;[x](javascript:alert)&lt;/b&gt;');
  assert.equal(plain('*T. rex* & [a *Velociraptor*](#Velociraptor.p38561)'), 'T. rex & a Velociraptor');
  assert.deepEqual(headline({ age: 0 }), ['Today', '']);
  assert.deepEqual(headline({ age: 4540 }), ['4.54', 'billion years ago']);
  assert.deepEqual(headline({ age: .3 }), ['300,000', 'years ago']);
  assert.deepEqual(headline({ big: '5', unit: 'great mass extinctions' }), ['5', 'great mass extinctions']);
  assert.ok(secondsFor(stops[0]) > 10 && secondsFor(stops[0]) < 40);
});

test('a tour and its stop have an address', () => {
  assert.equal(addressOf({ id: 'life' }, 4), '#tour/life/5');
  assert.deepEqual(partsOf('#tour/life/5'), { id: 'life', at: 4 });
  assert.deepEqual(partsOf('#tour/life'), { id: 'life', at: 0 });
  assert.deepEqual(partsOf('#tour/life/-3'), { id: 'life', at: 0 });
  assert.deepEqual(partsOf('#tour'), { id: '', at: 0 });
});
