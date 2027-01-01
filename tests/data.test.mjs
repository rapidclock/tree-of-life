// Checks the finished files in site/data. Run with: node --test tests/
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { FOUND, NameSearch } from '../site/js/search.js';
import { FLAG, KIND, TreeData } from '../site/js/tree-data.js';

const here = new URL('.', import.meta.url), data = process.env.TREE_OUT ? new URL(`file://${process.env.TREE_OUT}/`) : new URL('../site/data/', here);
const read = path => readFile(new URL(path, data)), load = () => new TreeData(read).start();
const tree = await load(), search = await new NameSearch(read).start(tree.meta);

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
  const { list } = await search.find(name, 200);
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
    const life = tree.lives.get(await find(r.species)), want = [r.first_old, r.first_young, r.last_old, r.last_young].map(Number);
    const got = [...life.first, ...life.last];
    if (!want.every((x, i) => Math.abs(x - got[i]) < .00011)) wrong.push([r.species, want, got]);
  }
  assert.deepEqual(wrong, []);
});

test('every point can be read, dates get younger along every branch, and no line ends before it starts', async () => {
  const t = await load(), { meta } = t;
  for (let file = 1; file < meta.files.tree; file++) await t.want(file, 1);
  const count = { points: t.count, tips: 0, extinct: 0, key: 0, published: 0, calculated: 0, unfit: 0 }, above = new Float64Array(t.count);
  const { studies } = JSON.parse(await readFile(new URL('sources.json', data), 'utf8')), seen = new Set();
  let mixed = 0, late = 0, unknown = 0, outside = 0, backward = 0, sums = 0, apart = 0;
  above[0] = meta.root.age / 10000;
  count.key++;
  for (let p = 1; p < t.count; p++) {           // a branch comes after the point it starts from
    const up = t.parent[p], date = t.dates.get(p), life = t.lives.get(p), kind = t.kind[p];
    if (t.isTip(p)) {
      count.tips++;
      if (t.flags[p] & FLAG.extinct) count.extinct++;
      if (life && life.first[1] > above[up] + 1e-4) late++;
    } else {
      let living = 0, members = 0;
      for (let c = t.first[p]; c < t.first[p] + t.kids[p]; c++) [living, members] = [living + t.tips[c] - t.gone[c], members + t.tips[c]];
      if (members !== t.tips[p] || living !== t.tips[p] - t.gone[p]) sums++;
    }
    if (t.ring[p] < t.ring[up] - 1e-6) backward++;
    if (t.isApart(p) && !t.isExtinct(p)) apart++;
    if (kind) {
      count[['', 'key', 'published', 'calculated'][kind]]++;
      if (date.age > above[up]) mixed++;
    }
    if (!kind && date) count.unfit++;
    if (date?.studies || kind === KIND.published) {          // what its studies say, the oldest date first. The map draws one of these dates or one between them
      for (const { study } of date.studies) seen.add(study);
      if (!date.studies.length || date.studies.some((s, i) => !(studies[s.study] && s.age > 0 && (!i || s.age <= date.studies[i - 1].age) && (!s.high || s.low <= s.age && s.age <= s.high)))) unknown++;
      if (kind && !(date.age <= date.studies[0].age + 1e-4 && date.age >= date.studies.at(-1).age - 1e-4)) outside++;
    }
    above[p] = kind ? date.age : above[up];
  }
  const { points, tips, extinct, dated } = meta;
  assert.deepEqual({ mixed, late, unknown, outside, backward, sums, apart }, { mixed: 0, late: 0, unknown: 0, outside: 0, backward: 0, sums: 0, apart: 0 });
  assert.equal(seen.size, studies.length);
  assert.deepEqual(count, { points, tips, extinct, ...dated });
  assert.equal(t.gone[0], extinct);
});

test('organisms that died out late are shown as extinct', async () => {
  const wrong = [];
  for (const { id, name, oldest } of await table('../pipeline/curated/extinct_late.csv')) {
    const { list } = await search.find(name, 60), hit = list.find(e => e.name === name);
    const p = hit && await tree.locate(hit.number), about = hit && tree.details(p);
    if (!hit || about.id !== +id || !(hit.flags & 2) || !tree.isExtinct(p) || !about.late || !!oldest !== tree.end[p] < 1) wrong.push(name);
  }
  assert.deepEqual(wrong, []);
});

test('a group with only fossils here is not called extinct if its living members are elsewhere on the tree', async () => {
  const entry = async (name, kind) => (await search.find(name, 200)).list.find(e => e.name === name && e.flags & kind);
  // the family of the oranges, a genus of deep-sea cods, the lapwings, and the dicots. The last two are in living_groups.csv
  for (const name of ['Rutaceae', 'Gadella', 'Vanellinae', 'Dicotyledoneae']) {
    const hit = await entry(name, FOUND.fossils);
    assert.ok(hit, name);
    const p = await tree.locate(hit.number);
    assert.ok(tree.isExtinct(p) && tree.isApart(p) && !tree.hasDiedOut(p), name);
  }
  // a genus of snake eels: its only fossil here stands for it, and that species has died out
  const eel = await entry('Ophichthus', FOUND.fossils);
  assert.ok(eel && tree.hasDiedOut(await tree.locate(eel.number)));
  // Ludwigia is also a living plant, and so are Calophyllum among these corals and Bosea among the seed ferns
  for (const name of ['Hadrosauridae', 'Ammonoidea', 'Ludwigia', 'Rugosa', 'Pteridospermales', 'Raphus cucullatus', 'Aenocyon dirus', 'Parkinsonia']) {
    const hit = await entry(name, FOUND.extinct);
    assert.ok(hit && !(hit.flags & FOUND.fossils) && tree.hasDiedOut(await tree.locate(hit.number)), name);
  }
});

test('groups that are almost one branch are named on the branch with nearly all of their members', async () => {
  const wrong = [];
  for (const [group, member, outsider] of [['Asteraceae', 'Helianthus annuus', 'Quercus robur']]) {
    const [inside, outside] = (await Promise.all([member, outsider].map(find))).map(p => tree.line(p));
    const has = p => tree.details(p).nearly.some(g => g.name === group && g.inside >= 80 && g.pure >= 80);
    if (!inside.some(has) || outside.some(has)) wrong.push(group);
  }
  const { list } = await search.find('Dinosauria', 50);
  if (list.filter(e => e.name === 'Dinosauria').length !== 1) wrong.push('Dinosauria');
  if (tree.details(await find('Aves')).nearly.length) wrong.push('Aves');
  assert.deepEqual(wrong, []);
});

test('nothing from TimeTree is in the public files', async () => {
  const sources = JSON.parse(await readFile(new URL('sources.json', data), 'utf8'));
  assert.ok(sources.studies.length > 200);
  for (const [text, , , id] of sources.studies) assert.ok(id !== 'ot_409' && !/timetree of life|tree of life reveals clock-like/i.test(text), text);
});
