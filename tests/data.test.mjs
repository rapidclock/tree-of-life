// Checks the finished files in site/data. Run with: node --test tests/
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { FLAG, KIND, TreeData } from '../site/js/tree-data.js';

const here = new URL('.', import.meta.url), data = process.env.TREE_OUT ? new URL(`file://${process.env.TREE_OUT}/`) : new URL('../site/data/', here);
const load = () => new TreeData(path => readFile(new URL(path, data))).start();
const tree = await load();

/** Rows of a table. Lines that start with # are notes. */
async function table(path) {
  const rows = [], text = await readFile(new URL(path, here), 'utf8');
  for (const line of text.split('\n')) {
    if (line && !line.startsWith('#')) rows.push([...line.matchAll(/("([^"]*)"|[^,]*)(,|$)/g)].slice(0, -1).map(m => m[2] ?? m[1]));
  }
  const head = rows.shift();
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

async function find(name) {
  const { list } = await tree.search(name, 200);
  const hit = list.find(e => e.name === name) || list.find(e => e.older.includes(name));
  assert.ok(hit, `${name} is not in the tree`);
  return tree.locate(hit.number);
}

/** The last point that two organisms share, counted in steps from the root. */
function shared(a, b) {
  const x = tree.line(a), y = tree.line(b);
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  return i;
}

test('well-known relatives are where they belong', async () => {
  const wrong = [];
  for (const { a, b, further, note } of await table('known-relatives.csv')) {
    const [x, y, z] = await Promise.all([a, b, further].map(find));
    if (!(shared(x, y) > shared(x, z) && shared(x, y) > shared(y, z))) wrong.push(`${a} + ${b} before ${further}: ${note}`);
  }
  assert.deepEqual(wrong, []);
});

test('hand-checked fossil ranges are in the data', async () => {
  const wrong = [];
  for (const r of await table('../pipeline/curated/ranges.csv')) {
    const { life } = await find(r.species), want = [r.first_max, r.first_min, r.last_max, r.last_min].map(Number);
    const got = [...life.first, ...life.last];
    if (want.some((x, i) => Math.abs(x - got[i]) > .0051)) wrong.push([r.species, want, got]);
  }
  assert.deepEqual(wrong, []);
});

test('every point can be read, dates get younger along every branch, and no fossil is older than the split it came from', async () => {
  const t = await load(), count = { points: 1, tips: 0, extinct: 0, published: 0, calculated: 0, key: 1 }, stack = [[t.root, t.root.age]];
  let mixed = 0, late = 0, unknown = 0;
  while (stack.length) {
    const [point, above] = stack.pop(), branches = await t.open(point);
    if (!branches.length) {
      count.tips++;
      if (point.flags & FLAG.extinct) count.extinct++;
    }
    for (const b of branches) {
      count.points++;
      if (b.kind) {
        count[['', 'key', 'published', 'calculated'][b.kind]]++;
        if (b.age > above) mixed++;
        if (b.kind === KIND.published && !b.studies.length) unknown++;
      }
      if (b.life && b.life.first[1] > above + 1e-4) late++;
      stack.push([b, b.kind ? b.age : above]);
    }
  }
  const { points, tips, extinct, dated } = t.meta;
  assert.deepEqual({ mixed, late, unknown }, { mixed: 0, late: 0, unknown: 0 });
  assert.deepEqual(count, { points, tips, extinct, ...dated });
});

test('names from everyday life lead to the right organism', async () => {
  const wanted = { 'T. rex': 'Tyrannosaurus rex', lion: 'Panthera leo', human: 'Homo sapiens', 'woolly mammoth': 'Mammuthus primigenius', dodo: 'Raphus cucullatus',
    'E. coli': 'Escherichia coli', 'blue whale': 'Balaenoptera musculus', 'emperor penguin': 'Aptenodytes forsteri', 'honey bee': 'Apis mellifera', 'giant panda': 'Ailuropoda melanoleuca',
    'red fox': 'Vulpes vulpes', 'polar bear': 'Ursus maritimus', megalodon: 'Otodus megalodon', 'dire wolf': 'Aenocyon dirus', 'komodo dragon': 'Varanus komodoensis' };
  const wrong = [];
  for (const [ask, name] of Object.entries(wanted)) {
    const { list } = await tree.search(ask, 3), first = list[0];
    if (!first || (first.name !== name && !first.older.includes(name))) wrong.push([ask, list.map(e => e.name)]);
  }
  assert.deepEqual(wrong, []);
});

test('groups that are almost one branch are named on the branch with nearly all of their members', async () => {
  const wrong = [];
  for (const [group, member, outsider] of [['Asteraceae', 'Helianthus annuus', 'Quercus robur']]) {
    const [inside, outside] = (await Promise.all([member, outsider].map(find))).map(p => tree.line(p));
    const has = p => p.nearly?.some(g => g.name === group && g.inside >= 80 && g.pure >= 80);
    if (!inside.some(has) || outside.some(has)) wrong.push(group);
  }
  const { list } = await tree.search('Dinosauria', 50);
  if (list.filter(e => e.name === 'Dinosauria').length !== 1) wrong.push('Dinosauria');
  if ((await find('Aves')).nearly.length) wrong.push('Aves');
  assert.deepEqual(wrong, []);
});

test('nothing from TimeTree is in the public files', async () => {
  const sources = JSON.parse(await readFile(new URL('sources.json', data), 'utf8'));
  assert.ok(sources.studies.length > 200);
  for (const [text, , , id] of sources.studies) assert.ok(id !== 'ot_409' && !/timetree of life|tree of life reveals clock-like/i.test(text), text);
});
