// TimeTree's dates laid over the public tree. The dates here are invented. To check the real file as well, which never goes into this repository:
// TIMETREE_FILE=/path/to/timetree-dates.bin node --test tests/timetree.test.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { ringOf } from '../site/js/scale.js';
import { TimeTree, WHY } from '../site/js/timetree.js';
import { KIND, TreeData } from '../site/js/tree-data.js';
import { dateStory } from '../site/js/words.js';
import { pack } from './helpers/timetree-file.mjs';

const site = path => readFile(new URL(`../site/data/${path}`, import.meta.url)), start = () => new TreeData(site).start();
const AS_BEFORE = 5;

/** The first loaded split for which `fits` is true. */
function find(tree, fits) {
  for (let p = 1; p < tree.count; p++) if (tree.kids[p] && fits(p)) return p;
  throw new Error('no such split');
}

test('a file for another version of the tree, or another kind of file, is refused', async () => {
  const { meta } = await start(), row = [{ number: 1, kind: 0 }];
  await assert.rejects(TimeTree.from(new Uint8Array([1, 2, 3]), meta), /not a file with TimeTree/);
  await assert.rejects(TimeTree.from(pack(row, { ...meta, version: 'older' }), meta), /another version/);
  await assert.rejects(TimeTree.from(pack(row, { ...meta, points: 7 }), meta), /another version/);
  await TimeTree.from(pack(row, meta), meta);
});

test('dates go to the right splits, also in files that are loaded later, and nothing else changes', async () => {
  const plain = await start(), tree = await start(), { meta } = plain, at = {};
  for (const kind of ['none', 'key', 'published', 'calculated']) at[kind] = find(plain, p => plain.kind[p] === KIND[kind] && (kind !== 'none' || !plain.details(p).studies));
  at.unfit = find(plain, p => !plain.kind[p] && plain.details(p).studies);
  // a published split in a file that is still to be loaded
  const far = find(plain, p => plain.kids[p]), stub = Array.from({ length: plain.count }, (_, p) => p).find(p => p && !plain.kids[p] && !plain.isTip(p));
  await plain.open(stub);
  at.later = find(plain, p => p > stub && plain.home[p] === plain.home[plain.first[stub]]);
  const number = Object.fromEntries(Object.entries(at).map(([key, p]) => [key, plain.number[p]]));
  assert.equal(new Set(Object.values(number)).size, 6);
  const layer = await TimeTree.from(pack([
    { number: number.none, kind: KIND.timetree, place: .5, own: { age: 12.3456, id: 7 } },
    { number: number.key, kind: AS_BEFORE, own: { age: 300, id: 123456, why: WHY.key, even: true } },
    { number: number.published, kind: KIND.timetree, place: .25, own: { age: 45, id: 9, studies: 12, low: 40.5, high: 51 } },
    { number: number.calculated, kind: KIND.none, place: .75 },
    { number: number.later, kind: KIND.calculated, place: .6, age: 77.7777, own: { age: 90, id: 10, why: WHY.fossil } },
    { number: number.unfit, kind: KIND.timetree, place: .55, own: { age: 20, id: 11 } },
  ], meta, { ranges: true }), meta);
  tree.layOver(layer);
  await tree.open(await tree.locate(plain.number[stub]));

  const point = async key => tree.locate(number[key]), about = async key => tree.details(await point(key));
  assert.deepEqual([(await about('none')).kind, (await about('none')).age, tree.ring[await point('none')]], [KIND.timetree, 12.3456, Math.fround(ringOf(Math.round(.5 * 65535) / 65535))]);
  const key = await about('key'), before = plain.details(at.key);
  assert.deepEqual([key.kind, key.age, key.key, key.timetree.age, key.timetree.why, key.timetree.even], [KIND.key, before.age, before.key, 300, WHY.key, true]);
  assert.equal(tree.ring[await point('key')], plain.ring[at.key]);
  const published = await about('published');
  assert.deepEqual(published.timetree, { age: 45, id: 9, even: false, why: WHY.used, studies: 12, low: 40.5, high: 51 });
  assert.deepEqual(published.others.studies, plain.details(at.published).studies);
  assert.equal(published.studies, undefined);
  const unfit = await about('unfit');
  assert.deepEqual([unfit.kind, unfit.age, unfit.others.age, unfit.others.studies], [KIND.timetree, 20, undefined, plain.details(at.unfit).studies]);
  assert.deepEqual([(await about('calculated')).kind, (await about('calculated')).age], [KIND.none, undefined]);
  const later = await about('later');
  assert.deepEqual([later.kind, later.age, later.timetree.age], [KIND.calculated, 77.7777, 90]);

  const touched = new Set(Object.values(number)), other = new Map();
  for (let p = 0; p < plain.count; p++) other.set(plain.number[p], p);
  let same = 0;
  for (let p = 0; p < tree.count; p++) {
    const q = other.get(tree.number[p]);
    if (q === undefined || touched.has(tree.number[p])) continue;
    if (tree.ring[p] !== plain.ring[q] || tree.kind[p] !== plain.kind[q] || tree.end[p] !== plain.end[q]) assert.fail(`point ${tree.number[p]} changed`);
    same++;
  }
  assert.ok(same > 5000 && far);
});

test('a card says where a date comes from, and why TimeTree’s is not used', async () => {
  const sources = JSON.parse(await readFile(new URL('../site/data/sources.json', import.meta.url)));
  const TT = { age: 45, id: 9, even: false, why: WHY.used };
  const words = about => {
    const { says, more = '', source = '', second = [] } = dateStory(about, sources);
    return [says, more, source, ...second.flatMap(s => [s.says, s.more, s.source])].filter(Boolean).join(' ');
  };
  assert.match(words({ kind: KIND.timetree, age: 45, timetree: TT }), /About 45 million years ago.*this split on TimeTree/);
  assert.doesNotMatch(words({ kind: KIND.timetree, age: 45, timetree: TT }), /adjusted/);
  assert.match(words({ kind: KIND.timetree, age: 45, timetree: { ...TT, even: true } }), /adjusted/);
  const story = more => words({ kind: KIND.timetree, age: 45, timetree: { ...TT, ...more } });
  assert.doesNotMatch(story({}), /stud(y|ies) of this split/);
  assert.match(story({ studies: 0 }), /It has no study of this split itself\./);
  assert.match(story({ studies: 1, low: 0, high: 0 }), /It has one study of this split\. Source/);
  // TimeTree gives a confidence interval from five studies on
  assert.match(story({ studies: 4, low: 40, high: 50 }), /It has 4 studies of this split\. Source/);
  assert.match(story({ studies: 5, low: 40, high: 50 }), /It has 5 studies of this split \(confidence interval: 50 to 40 million years ago\)\. Source/);
  assert.match(story({ studies: 5, low: 0, high: 90 }), /5 studies of this split \(confidence interval: the last 90 million years\)\./);
  // an adjusted date: the middle of the interval is what the studies give
  assert.match(story({ even: true, studies: 1, low: 28, high: 32 }), /Its one study of this split gives about 30 million years ago\. TimeTree adjusted this date, because/);
  assert.match(story({ even: true, studies: 12, low: 25, high: 35 }), /Its 12 studies of this split give about 30 million years ago \(confidence interval: 35 to 25 million years ago\)\. TimeTree adjusted this date, because/);
  assert.match(story({ even: true, studies: 12, low: 40.01, high: 50 }), /give about 45 million years ago .*TimeTree adjusted this date slightly, because/);
  assert.match(story({ even: true, studies: 2, low: 0, high: 80 }), /It has 2 studies of this split\. TimeTree adjusted this date, because/);
  assert.match(words({ kind: KIND.calculated, age: 50, timetree: { ...TT, why: WHY.fossil } }), /fossil/);
  assert.match(words({ kind: KIND.calculated, age: 50, timetree: { ...TT, why: WHY.order } }), /TimeTree: about 45 million years ago.*does not fit/);
  assert.doesNotMatch(words({ kind: KIND.calculated, age: 50, timetree: TT }), /No study/);
  assert.match(words({ kind: KIND.calculated, age: 50 }), /No study used on this map/);
  const others = { kind: KIND.published, age: 30, studies: [{ study: 0, age: 40 }, { study: 1, age: 20 }] };
  assert.match(words({ kind: KIND.timetree, age: 45, timetree: TT, others }), /Other studies: about 30 million years ago The middle of 2 published studies, which range from 40 to 20 million years ago/);
  // studies whose dates do not fit the public map stay on the card too, without a word about the map when TimeTree's date is there
  assert.doesNotMatch(words({ kind: KIND.timetree, age: 45, timetree: TT, others: { ...others, kind: KIND.none, age: undefined } }), /does not fit|uses none/);
  assert.match(words({ kind: KIND.calculated, age: 50, timetree: { ...TT, why: WHY.order }, others }), /Other studies: about 30 million years ago.*does not use it, because it does not fit/);
  for (const less of [{ even: true }, { studies: 0 }]) assert.match(words({ ...others, timetree: { ...TT, ...less, why: WHY.order } }), /So the map uses the studies above/);
  assert.match(words({ ...others, timetree: { ...TT, studies: 1, low: 0, high: 0, why: WHY.order } }), /does not fit the dates of the splits around it/);
  assert.match(words({ kind: KIND.none, timetree: { ...TT, why: WHY.order } }), /Dates disagree.*no date on the map.*TimeTree: about 45/);
  assert.match(words({ kind: KIND.none, studies: others.studies, timetree: { ...TT, why: WHY.order } }), /Dates disagree.*TimeTree: about 45.*Published studies: about 30 million years ago.*uses none of these dates/);
});

test('the real file fits the tree', { skip: process.env.TIMETREE_FILE ? false : 'TIMETREE_FILE is not set' }, async () => {
  const tree = await start(), layer = await TimeTree.from(await readFile(process.env.TIMETREE_FILE), tree.meta);
  tree.layOver(layer);
  for (;;) {
    const left = [...new Set(tree.owners.keys())].filter(f => tree.owners[f]?.some(p => !tree.isTip(p) && !tree.kids[p]));
    if (!left.length) break;
    await Promise.all(left.map(f => tree.want(f, 1)));
  }
  assert.equal(tree.count, tree.meta.points);
  const counts = {}, seen = { own: 0 }, wrong = [];
  const last = new Float64Array(tree.count).fill(Infinity), dated = new Int32Array(tree.count);
  for (const p of Array.from({ length: tree.count }, (_, p) => p).sort((a, b) => tree.number[a] - tree.number[b])) {
    const up = tree.parent[p];
    if (up >= 0) last[p] = last[up];
    if (up >= 0 && (tree.kids[p] || !tree.isTip(p)) && tree.ring[p] < tree.ring[up]) wrong.push(`${tree.number[p]} is drawn before the split it comes from`);
    if (tree.isTip(p)) continue;
    counts[tree.kind[p]] = (counts[tree.kind[p]] ?? 0) + 1;
    const date = tree.dates.get(p);
    if (date?.age >= 0 !== tree.kind[p] > 0) wrong.push(`${tree.number[p]} has a kind of date but no date`);
    if (date?.timetree) seen.own++;
    if (!(date?.age >= 0)) continue;
    if (date.age > last[p] + 1e-9) wrong.push(`${tree.number[p]} is older than the split it comes from`);
    last[p] = date.age;
    dated[p] = 1;
    const place = Math.abs(tree.ring[p] - ringOf(tree.scale.place(date.age)));
    if (place > 2e-3) wrong.push(`${tree.number[p]} is drawn at the wrong age`);
  }
  assert.deepEqual(wrong.slice(0, 5), [], `${wrong.length} problems`);
  const { dated: says, splits } = layer.head;
  assert.deepEqual([counts[1], counts[2], counts[3], counts[4], seen.own], [says.key, says.published, says.calculated, says.timetree, splits]);
  if (!layer.head.ranges) return;
  const own = layer.own.filter(Boolean), odd = own.filter(t => !Number.isInteger(t.studies) || t.studies && !(t.low >= 0 && t.low <= t.high));
  // the interval lies around the date that the studies give, unless it was cut off at today or at the age of the tree
  const off = own.filter(t => t.studies && !t.even && t.low > 0 && t.high < 4290 && Math.abs((t.low + t.high) / 2 - t.age) > .001);
  assert.deepEqual([odd.slice(0, 5), off.slice(0, 5)], [[], []]);
});
