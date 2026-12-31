// Checks where traced lines meet, with the real tree. Run with: node --test tests/trace.test.mjs
// With TIMETREE_FILE=... (see pipeline/MEMBERS.md) the same checks run on the tree that approved people see.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Landmarks } from '../site/js/landmarks.js';
import { NameSearch } from '../site/js/search.js';
import { TimeTree } from '../site/js/timetree.js';
import { arrange, between, closestAlive, ends, isUnsure, meetings, MOST, trace } from '../site/js/trace.js';
import { KIND, TreeData } from '../site/js/tree-data.js';
import { Names } from '../site/js/words.js';

const read = path => readFile(new URL(`../site/data/${path}`, import.meta.url));
const tree = await new TreeData(read).start(), landmarks = await new Landmarks(read).start(tree.ranks);
const search = await new NameSearch(read, landmarks).start(tree.meta), names = new Names(tree, landmarks);
if (process.env.TIMETREE_FILE) tree.layOver(await TimeTree.from(await readFile(process.env.TIMETREE_FILE), tree.meta));

const points = new Map();
async function find(name) {
  const { list } = await search.find(name, 12), e = list.find(e => e.name === name);
  assert.ok(e, name);
  const p = await tree.locate(e.number);
  await tree.open(p);
  points.set(p, name);
  return p;
}
const follow = async (...list) => trace(tree, names, await Promise.all(list.map(find)));
/** The trace as text, such as "Felidae(Felis catus, Panthera(...))", in alphabetical order. */
const shape = k => (k.kids ? `${names.about(k.p).science || '?'}(${k.kids.map(shape).sort().join(', ')})` : points.get(k.p));

test('lines meet where biologists say', async () => {
  const expected = [
    [['Homo sapiens', 'Tyrannosaurus rex', 'Gallus gallus'], /^Amniota\(.+\(Gallus gallus, Tyrannosaurus rex\), Homo sapiens\)$/],
    [['Panthera leo', 'Felis catus', 'Panthera tigris'], /^Felidae\(Felis catus, Panthera\(Panthera leo, Panthera tigris\)\)$/],
    [['Loxodonta africana', 'Mammuthus primigenius', 'Elephas maximus'], /^Elephantidae\(.+\(Elephas maximus, Mammuthus primigenius\), Loxodonta africana\)$/],            // mammoths are closer to Asian elephants
    [['Helianthus annuus', 'Homo sapiens', 'Amanita muscaria'], /^Eukaryota\(Helianthus annuus, .+\(Amanita muscaria, Homo sapiens\)\)$/],                              // and mushrooms to us than to plants
    [['Balaenoptera musculus', 'Hippopotamus amphibius', 'Equus caballus'], /\(Equus caballus, .+\(Balaenoptera musculus, Hippopotamus amphibius\)\)$/],
    [['Triceratops', 'Tyrannosaurus rex', 'Crocodylus niloticus'], /\(Crocodylus niloticus, Dinosauria\(Triceratops, Tyrannosaurus rex\)\)$/],
    [['Homo sapiens', 'Latimeria chalumnae', 'Carcharodon carcharias', 'Salmo salar'], /^Gnathostomata\(.*Carcharodon carcharias, .*\(Salmo salar, .*\(Homo sapiens, Latimeria chalumnae\)\)\)$/],
  ];
  for (const [list, pattern] of expected) assert.match(shape(await follow(...list)), pattern);
});

test('a meeting shows the date of the tree, and what kind of date it is', async () => {
  const cats = await follow('Panthera leo', 'Panthera tigris');
  assert.equal(cats.age, tree.dates.get(cats.p).age);
  assert.equal(tree.kind[cats.p], process.env.TIMETREE_FILE ? KIND.timetree : KIND.published);
  assert.ok(!('limits' in cats));
  assert.deepEqual(ends(cats).map(e => e.age), [0, 0]);

  // no date: the closest dates around it are told instead, and they are real ones
  const dinosaurs = await follow('Tyrannosaurus rex', 'Gallus gallus');
  assert.equal(tree.kind[dinosaurs.p], KIND.none);
  assert.ok(tree.kind[dinosaurs.before] && tree.line(dinosaurs.p).includes(dinosaurs.before));
  assert.ok(tree.kind[dinosaurs.after] && [...between(dinosaurs, ends(dinosaurs)[0]), ...between(dinosaurs, ends(dinosaurs)[1])].includes(dinosaurs.after));
  assert.deepEqual(dinosaurs.limits, [dinosaurs.before, dinosaurs.after].map(p => tree.dates.get(p).age));
  const rex = ends(dinosaurs).find(e => points.get(e.p) === 'Tyrannosaurus rex');
  assert.deepEqual([rex.age, rex.first], [66, 72.2]);
  assert.ok(!isUnsure(tree, rex));
});

test('one organism alone leads back to its last split', async () => {
  const human = await follow('Homo sapiens'), [self, ...others] = human.kids;
  assert.ok(human.alone && points.get(self.p) === 'Homo sapiens' && human.p === tree.parent[self.p]);
  assert.ok(others.length && others.every(o => o.other && tree.parent[o.p] === human.p));
  assert.equal(others.length + human.more, tree.kids[human.p] - 1);
  assert.equal(names.about((await closestAlive(tree, self.p)).p).science, 'Pan');
  const rex = await find('Tyrannosaurus rex'), alive = await closestAlive(tree, rex);
  assert.equal(names.about(alive.p).science, 'Aves');
  assert.ok(tree.line(rex).includes(alive.split) && tree.line(alive.p).includes(alive.split));
  assert.equal(await closestAlive(tree, await find('Panthera leo')), null);         // some of its closest relatives are alive
});

test('a pick can be inside another one', async () => {
  for (const [outer, ...inner] of [['Homo sapiens', 'Homo sapiens neanderthalensis'], ['Canis lupus', 'Canis lupus familiaris'], ['Felidae', 'Panthera leo', 'Felis catus'], ['Mammalia', 'Homo sapiens']]) {
    const view = await follow(outer, ...inner), group = await find(outer), own = ends(view).find(e => e.p === group);
    assert.equal(ends(view).length, inner.length + 1);
    assert.equal(view.p, group);
    assert.ok(view.kids.includes(own) && !own.line.length);
  }
});

test('an uncertain place shows along the whole line', async () => {
  let checked = 0;
  for (let p = 1; p < tree.count && checked < 5; p++) {
    if (!tree.uncertain[p] || !tree.isTip(p)) continue;
    const view = trace(tree, names, [p, await find('Homo sapiens')]);
    if (view.kids.some(k => k.p === p)) assert.ok(isUnsure(tree, view.kids.find(k => k.p === p)));
    checked++;
  }
  assert.equal(checked, 5);
});

/* ---------- many random picks ---------- */

let seed = 7;
const random = n => Math.floor((seed = (seed * 16807) % 2147483647) / 2147483647 * n);
const line = p => {
  const all = [p];
  while (tree.parent[all[0]] >= 0) all.unshift(tree.parent[all[0]]);
  return all;
};
/** The last point that two lines share, found the slow way. */
const last = (a, b) => {
  const seen = new Set(line(a));
  return line(b).findLast(p => seen.has(p));
};
const leads = (k, p) => ends(k).some(e => e.p === p);

test('every two lines meet at the last point they share, and drawings keep the order of time', async () => {
  const pool = [];
  for (let i = 0; i < 40; i++) {
    const p = await tree.locate(random(tree.meta.points - 1) + 1);
    pool.push(p, ...line(p).filter((q, k) => k && k % 9 === 0));                      // groups too
  }
  let several = 0;
  for (let i = 0; i < 400; i++) {
    const n = 2 + random(MOST - 1), picks = [...new Set(Array.from({ length: n }, () => pool[random(pool.length)]))];
    if (picks.length < 2) continue;
    const view = trace(tree, names, picks), all = meetings(view);
    assert.deepEqual(ends(view).map(e => e.p).sort((a, b) => a - b), [...picks].sort((a, b) => a - b));
    for (const a of picks) for (const b of picks) if (a < b) assert.equal(all.findLast(j => leads(j, a) && leads(j, b)).p, last(a, b));
    if (all.length > 2) several++;

    const [left, right, high, low] = [82, 390, 118, 300 + random(200)], ticks = arrange(view, { left, right, high, low });
    const check = (k, up) => {
      assert.ok(k.x >= left - 1 && k.x <= right + 1 && k.y >= high - 1 && k.y <= low + 1);
      if (up) assert.ok(up.y - k.y >= (k.kids ? 42 : 26) - 1e-6 || k.y <= high + 1, `${up.y - k.y}`);
      k.kids?.forEach(c => check(c, k));
    };
    check(view);
    for (const [age, y] of ticks) for (const k of [...all, ...ends(view)]) {
      if (tree.kind[k.p] && k.kids) assert.ok(k.age <= age ? k.y <= y : k.y >= y, 'a date is on the wrong side of a line across');
      if (k.limits) assert.ok(age > k.limits[0] || age < k.limits[1], 'a line across says more about an undated point than is known');
    }
    assert.ok(ticks.every(([age, y], t) => !t || (age < ticks[t - 1][0] && y < ticks[t - 1][1])));
  }
  assert.ok(several > 50);
});

test('a trace holds five, each once, and never all life', async () => {
  const six = await Promise.all(['Homo sapiens', 'Panthera leo', 'Gallus gallus', 'Felis catus', 'Canis lupus', 'Apis mellifera'].map(find));
  assert.equal(ends(trace(tree, names, six)).length, MOST);
  assert.ok(trace(tree, names, [six[0], six[0]]).alone);
  assert.equal(trace(tree, names, [0]), null);
  assert.equal(trace(tree, names, []), null);
});
