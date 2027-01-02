// Checks the facts and explanations that were written by hand from published studies, against the real tree. Run with: node --test tests/studies.test.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Facts } from '../site/js/facts.js';
import { Landmarks } from '../site/js/landmarks.js';
import { NameSearch, words } from '../site/js/search.js';
import { Studies } from '../site/js/studies.js';
import { plain } from '../site/js/tours.js';
import { TreeData } from '../site/js/tree-data.js';
import { Names } from '../site/js/words.js';

const read = path => readFile(new URL(`../site/data/${path}`, import.meta.url));
const tree = await new TreeData(read).start(), landmarks = await new Landmarks(read).start(tree.ranks), names = new Names(tree, landmarks);
const search = await new NameSearch(read, landmarks).start(tree.meta), studies = new Studies(read), { of, words: explained, sources } = await studies.load();
const all = Object.entries(of).flatMap(([id, { name, facts = [] }]) => facts.map(([label, text, ...keys]) => ({ id, name, label, text, keys, where: `${name}, ${label}` })));
const NO_DOI = ['openstax2018', 'scamardella1999'];          // a textbook, and a journal that gave none at that time

/** The point with exactly this address, or -1. */
async function find(address) {
  const wanted = decodeURIComponent(address.slice(1)).replace(/\.\w+$/, '').replaceAll('_', ' '), { list } = await search.find(wanted, 60);
  for (const e of list.filter(e => words(e.name).join(' ') === words(wanted).join(' '))) {
    const p = await tree.locate(e.number);
    if (names.address(p) === address) return p;
  }
  return -1;
}
const addressOf = id => `#${encodeURIComponent((of[id] || explained[id]).name.replaceAll(' ', '_'))}.${id}`, pageOf = async id => studies.of(await find(addressOf(id)), { tree, names });
const told = part => part?.facts.map(f => f.label) ?? [];
/** What is wrong with a text: its studies, its style, its length, or a link to a page that is not there. */
async function faults(text, keys) {
  const out = [], says = plain(text);
  if (!keys.length || keys.some(key => !sources[key])) out.push(keys);
  if (!/^[\p{Lu}\d]/u.test(says) || /[*[\]#]|\s\s|^\s|[\s.]$|[—–;]|"|'/.test(says)) out.push(text);
  if (says.split(' ').length > 70) out.push('is long');
  for (const [, address] of text.matchAll(/\]\((#[^)]+)\)/g)) for (const one of address.replace(/^#(trace\/)?/, '').split('/')) if (await find(`#${one}`) < 0) out.push(one);
  return out;
}

test('every page is in the tree, and shows the facts of a species only if that belongs to it', async () => {
  const wrong = [];
  for (const [id, { name }] of Object.entries(explained)) if (await find(addressOf(id)) < 0) wrong.push(`${name} (${id}) is not in the tree`);
  for (const [id, { name, facts, see }] of Object.entries(of)) {
    const p = await find(addressOf(id));
    if (p < 0) wrong.push(`${name} (${id}) is not in the tree`);
    if (!facts && !see) wrong.push(`${name} has nothing to show`);
    if (!see || p < 0) continue;
    if (!of[see]?.facts || !tree.line(await find(addressOf(see))).includes(p)) wrong.push(`${name} shows the facts of ${see}`);
  }
  assert.deepEqual(wrong, []);
});

test('every fact has a label, a text and a published study, and every study is used', async () => {
  const paragraphs = Object.values(explained).flatMap(({ name, text }) => text.map(([says, ...keys]) => ({ where: `${name}, explanation`, text: says, keys }))), used = new Set([...all, ...paragraphs].flatMap(f => f.keys)), wrong = [];
  for (const { where, label } of all) if (!/^\p{Lu}[\p{L} ]{2,15}$/u.test(label)) wrong.push([where, 'label']);
  for (const { where, text, keys } of [...all, ...paragraphs]) for (const fault of await faults(text, keys)) wrong.push([where, fault]);
  for (const { name, facts = [] } of Object.values(of)) if (new Set(facts.map(f => f[0])).size !== facts.length) wrong.push([name, 'has a label twice']);
  assert.deepEqual(wrong, []);
  assert.deepEqual(Object.keys(sources).filter(key => !used.has(key)), []);
  for (const [key, [study, address]] of Object.entries(sources)) {
    assert.match(study, /^[\p{L}’ -]+ (and [\p{L}’ -]+ )?(19|20)\d\d, [\p{L} -]+$/u, key);
    assert.match(address, NO_DOI.includes(key) ? /^https:\/\/\S+$/ : /^https:\/\/doi\.org\/10\.\d{4,}\/\S+$/, key);
  }
});

test('metric and American numbers mean the same', () => {
  const PER = { 'metric tons': ['US tons', 1.10231], 'metric ton': ['US tons', 1.10231], kg: ['lb', 2.20462], g: ['oz', 1 / 28.3495], km: ['miles', .621371], 'km/h': ['mph', .621371], m: ['ft', 3.28084], cm: ['in', .393701], mm: ['in', .0393701], 'cm³': ['cubic inches', .0610237], newtons: ['pounds', .224809] };
  const number = '(\\d[\\d,]*(?:\\.\\d+)?)', range = `${number}(?: (?:to|and) ${number})?`, unit = Object.keys(PER).sort((a, b) => b.length - a.length).join('|'), wrong = [];
  const pair = new RegExp(`${range} (${unit}) \\(${range} ([A-Za-z]+(?: (?:tons?|inches))?)`, 'g'), value = x => +x.replaceAll(',', '');
  let count = 0;
  for (const { where, text } of all) {
    const left = text.replace(pair, (whole, low, high, metric, low2, high2, other) => {
      const [name, factor] = PER[metric];
      count++;
      if (name.replace(/s$/, '') !== other.replace(/s$/, '') || !high !== !high2 || Math.abs(value(low) * factor / value(low2) - 1) > .04 || (high && Math.abs(value(high) * factor / value(high2) - 1) > .04)) wrong.push([where, whole]);
      return '';
    });
    if (new RegExp(`\\d (${unit})(?![\\p{L}/])`, 'u').test(left)) wrong.push([where, left]);
  }
  assert.deepEqual(wrong, []);
  assert.ok(count > 150, `${count} pairs`);
});

test('a page shows its own facts, those of a well-known species, and those of the extinct group around it', async () => {
  const rex = await pageOf('p54833');
  assert.ok(told(rex.own).includes('Bite') && !rex.species && !rex.group);
  const weight = rex.own.facts.find(f => f.label === 'Weight');
  assert.deepEqual(weight.sources, [['Mallon and Hone 2024, Ecology and Evolution', 'https://doi.org/10.1002/ece3.11658']]);
  const genus = await pageOf('p38613');
  assert.ok(!genus.own && genus.species.name === 'Tyrannosaurus rex' && genus.species.address === '#Tyrannosaurus_rex.p54833');
  const prorsus = await pageOf('p63770');
  assert.deepEqual(told(prorsus.own), ['Weight']);
  assert.ok(prorsus.group.name === 'Triceratops' && told(prorsus.group).includes('Fights') && !told(prorsus.group).includes('Weight'), 'its own weight, and the rest from its genus');
  const trilobite = await studies.of(await find('#Trilobita.p19100').then(p => tree.branches(p)[0]), { tree, names });
  assert.equal(trilobite.group.name, 'Trilobita');
  const lion = await studies.of((await search.find('Panthera leo', 1)).list.length ? await tree.locate((await search.find('Panthera leo', 1)).list[0].number) : -1, { tree, names });
  assert.deepEqual(lion, { own: null, species: null, group: null, word: null });
});

test('links and italics in a text become HTML, and nothing else does', async () => {
  const own = new Studies(async () => Buffer.from(JSON.stringify({ of: { p54833: { name: 'Tyrannosaurus rex', facts: [['Test', 'A *name* and a [*link*](#Life.o0) <b>', 'x']] } }, sources: { x: ['X', 'https://doi.org/10.1/x'] } })));
  const { own: { facts: [fact] } } = await own.of(await find('#Tyrannosaurus_rex.p54833'), { tree, names });
  assert.equal(fact.says, 'A <i class="science">name</i> and a <a href="#Life.o0"><i class="science">link</i></a> &lt;b&gt;');
});

test('a word in an introduction leads to its explanation, and an introduction without it stays as it is', async () => {
  const { word } = await pageOf('o304358'), button = found => `<button type="button" class="ask" data-explain title="Where are the protists?">${found}</button>`;
  assert.deepEqual(word.text[0].sources[1], ['Pawlowski and others 2012, PLOS Biology', 'https://doi.org/10.1371/journal.pbio.1001419']);
  assert.equal(studies.mark('<p>Animals, fungi and protists. The <i>protists</i> are many.</p>', word), `<p>Animals, fungi and ${button('protists')}. The <i>protists</i> are many.</p>`);
  assert.equal(studies.mark('<p>The kingdom <b>Protista</b> is old.</p>', word), `<p>The kingdom <b>${button('Protista')}</b> is old.</p>`);
  assert.equal(studies.mark('<p>Animals, plants and fungi.</p>', word), '<p>Animals, plants and fungi.</p>');
  for (const { word, ask, answer } of Object.values(explained)) {
    assert.match(word, /^\p{Ll}+$/u);
    for (const text of [ask, answer]) assert.match(text, /^\p{Lu}[\p{L}, ]+\??$/u);
  }
});

test('what the explanation of the protists says about this map is true', async () => {
  const facts = new Facts(read, tree.meta.version), { text } = explained.o304358;
  const top = await find('#Eukaryota.o304358'), list = (await facts.of(tree.home[top], tree.row[top])).in.value.split(';').map(e => e.split('|'));
  const ranked = rank => list.filter(e => +e[1] === rank).map(([number, , tips, gone, , name]) => ({ number: +number, extinct: tips === gone, name })), [kingdoms, phyla, classes, , , genera] = [1, 2, 3, 4, 5, 6].map(ranked);
  const inside = (p, q) => tree.line(p).includes(q), meet = (p, q) => tree.line(p).findLast(x => inside(q, x));
  assert.deepEqual(kingdoms.map(k => k.name).sort(), ['Archaeplastida', 'Fungi', 'Metazoa']);
  // each of these was looked up. If a new one comes in, look it up too, and read the explanation again
  const PROTISTS = ['Amoebozoa', 'Apicomplexa', 'Bacillariophyta', 'Ciliophora', 'Colponemidia', 'Euglenida', 'Foraminifera', 'Haptophyta', 'Heterolobosea', 'Sarcomastigophora'];
  assert.deepEqual(phyla.map(k => k.name).filter(name => !PROTISTS.includes(name)), []);
  // the five lines
  const picks = text.join().match(/\(#trace\/([^)]+)\)/)[1].split('/'), [flagellates, animals, nucleariids, fungi, ciliates] = await Promise.all(picks.map(a => find(`#${a}`)));
  const both = meet(animals, fungi);
  for (const [p, q] of [[flagellates, animals], [nucleariids, fungi]]) assert.ok(meet(p, q) !== both && inside(meet(p, q), both));
  assert.ok(meet(ciliates, animals) === meet(ciliates, fungi) && meet(ciliates, animals) !== both && inside(both, meet(ciliates, animals)));
  // the disputed ones and the fossils
  const aphelids = await find('#Aphelida.o7060273'), acritarchs = await find('#Acritarcha.p141161'), places = await Promise.all(genera.filter(g => g.extinct).map(g => tree.locate(g.number)));
  assert.ok(await Promise.all(classes.map(c => tree.locate(c.number))).then(all => all.some(p => inside(p, aphelids))) && !inside(aphelids, fungi));
  assert.ok(places.length > genera.length / 2 && places.filter(p => inside(p, acritarchs)).length > places.length / 4, `${places.length} of ${genera.length} genera are extinct`);
  // the algae
  const plants = await find('#Archaeplastida'), brown = await find('#Phaeophyceae.o48614'), diatoms = await find('#Bacillariophyta.o5342311');
  for (const name of ['Rhodophyta', 'Chlorophyta', 'Embryophyta']) assert.ok(inside(await tree.locate((await search.find(name, 1)).list[0].number), plants), name);
  assert.ok(meet(brown, diatoms) !== meet(brown, plants) && inside(meet(brown, diatoms), meet(brown, plants)));
});
