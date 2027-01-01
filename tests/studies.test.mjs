// Checks the facts that were written by hand from published studies, against the real tree. Run with: node --test tests/studies.test.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Landmarks } from '../site/js/landmarks.js';
import { NameSearch, words } from '../site/js/search.js';
import { Studies } from '../site/js/studies.js';
import { plain } from '../site/js/tours.js';
import { TreeData } from '../site/js/tree-data.js';
import { Names } from '../site/js/words.js';

const read = path => readFile(new URL(`../site/data/${path}`, import.meta.url));
const tree = await new TreeData(read).start(), landmarks = await new Landmarks(read).start(tree.ranks), names = new Names(tree, landmarks);
const search = await new NameSearch(read, landmarks).start(tree.meta), studies = new Studies(read), { of, sources } = await studies.load();
const all = Object.entries(of).flatMap(([id, { name, facts = [] }]) => facts.map(([label, text, ...keys]) => ({ id, name, label, text, keys, where: `${name}, ${label}` })));

/** The point with exactly this address, or -1. */
async function find(address) {
  const wanted = decodeURIComponent(address.slice(1)).replace(/\.\w+$/, '').replaceAll('_', ' '), { list } = await search.find(wanted, 60);
  for (const e of list.filter(e => words(e.name).join(' ') === words(wanted).join(' '))) {
    const p = await tree.locate(e.number);
    if (names.address(p) === address) return p;
  }
  return -1;
}
const addressOf = id => `#${encodeURIComponent(of[id].name.replaceAll(' ', '_'))}.${id}`, pageOf = async id => studies.of(await find(addressOf(id)), { tree, names });
const told = part => part?.facts.map(f => f.label) ?? [];

test('every page is in the tree, and shows the facts of a species only if that belongs to it', async () => {
  const wrong = [];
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
  const used = new Set(all.flatMap(f => f.keys)), wrong = [];
  for (const { where, label, text, keys } of all) {
    if (!/^\p{Lu}[\p{L} ]{2,15}$/u.test(label)) wrong.push([where, 'label']);
    if (!keys.length || keys.some(key => !sources[key])) wrong.push([where, keys]);
    if (!/^[\p{Lu}\d]/u.test(plain(text)) || /[*[\]#]|\s\s|^\s|[\s.]$|[—–;]|"|'/.test(plain(text))) wrong.push([where, text]);
    if (plain(text).split(' ').length > 70) wrong.push([where, 'is long']);
    for (const [, address] of text.matchAll(/\]\((#[^)]+)\)/g)) if (await find(address) < 0) wrong.push([where, address]);
  }
  for (const { name, facts = [] } of Object.values(of)) if (new Set(facts.map(f => f[0])).size !== facts.length) wrong.push([name, 'has a label twice']);
  assert.deepEqual(wrong, []);
  assert.deepEqual(Object.keys(sources).filter(key => !used.has(key)), []);
  for (const [key, [study, address]] of Object.entries(sources)) {
    assert.match(study, /^[\p{L}’ -]+ (and [\p{L}’ -]+ )?(19|20)\d\d, [\p{L} ]+$/u, key);
    assert.match(address, /^https:\/\/doi\.org\/10\.\d{4,}\/\S+$/, key);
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
  assert.deepEqual(lion, { own: null, species: null, group: null });
});

test('links and italics in a text become HTML, and nothing else does', async () => {
  const own = new Studies(async () => Buffer.from(JSON.stringify({ of: { p54833: { name: 'Tyrannosaurus rex', facts: [['Test', 'A *name* and a [*link*](#Life.o0) <b>', 'x']] } }, sources: { x: ['X', 'https://doi.org/10.1/x'] } })));
  const { own: { facts: [fact] } } = await own.of(await find('#Tyrannosaurus_rex.p54833'), { tree, names });
  assert.equal(fact.says, 'A <i class="science">name</i> and a <a href="#Life.o0"><i class="science">link</i></a> &lt;b&gt;');
});
