// Where the lines of up to five organisms or groups meet, and how to draw that. Needs the tree, but no page.
//
// A trace is a small tree of its own. A meeting is { p, line, kids, age }: the point p of the big tree where lines part, the points that lead to it
// from the meeting before, and what comes after it. An end is { p, line, age } without kids: something that was picked.

import { clamp, mix } from './camera.js';
import { placeOf } from './scale.js';

export const MOST = 5;
const RELATIVES = 3;                // shown beside a line that is traced alone

/** Where the picked points meet. All of them have to be loaded. One alone leads back to its last split, with some of its relatives from there
 *  (marked with `other`) and the number of `more`. */
export function trace(tree, names, picks) {
  const lines = [...new Set(picks)].filter(p => p > 0).slice(0, MOST).map(p => tree.line(p));
  if (!lines.length) return null;
  if (lines.length > 1) return meeting(tree, names, lines, 0);
  const [line] = lines, up = line.at(-2), { shown, more } = relatives(tree, names, line.at(-1)), kids = [line, ...shown.map(q => [...line.slice(0, -1), q])].map(l => end(tree, names, l, l.length - 1));
  for (const k of kids.slice(1)) k.other = true;
  return known(tree, { p: up, line: line.slice(0, -1), age: ageOf(tree, up), alone: true, more, kids });
}

/** `from`: how many points of these lines belong to earlier meetings. */
function meeting(tree, names, lines, from) {
  let n = from + 1;
  while (lines.every(line => n < line.length && line[n] === lines[0][n])) n++;
  const ways = new Map();
  // a picked group can hold another pick. Then its own line ends right here, and stands for the rest of the group
  for (const line of lines) {
    const next = line[n] ?? -1;
    if (!ways.has(next)) ways.set(next, []);
    ways.get(next).push(line);
  }
  const p = lines[0][n - 1], order = next => (next < 0 ? -1 : tree.rim[next]);
  const kids = [...ways].sort((a, b) => order(a[0]) - order(b[0])).map(([, inside]) => (inside.length > 1 ? meeting(tree, names, inside, n) : end(tree, names, inside[0], n)));
  return known(tree, { p, line: lines[0].slice(from, n), age: ageOf(tree, p), kids });
}

/** For a meeting without a date, notes the closest ones around it: `before` and `after`, or -1. `after` is on the way to one of the picks. `limits`: it
 *  must be younger than the first and older than the second, which can also be the age of a fossil. */
function known(tree, node) {
  if (tree.kind[node.p]) return node;
  let before = tree.parent[node.p], after = -1, least = 0;
  while (before >= 0 && !tree.kind[before]) before = tree.parent[before];
  for (const e of ends(node)) {
    if (!isUnsure(tree, e)) least = Math.max(least, e.first || e.age);
    const q = [...between(node, e), e.p].find(q => q !== node.p && tree.kind[q]);
    if (q !== undefined && (after < 0 || ageOf(tree, q) > ageOf(tree, after))) after = q;
  }
  if (after >= 0) least = Math.max(least, ageOf(tree, after));
  return Object.assign(node, { before, after, limits: [before < 0 ? Infinity : ageOf(tree, before), least] });
}

/** `age` is when its line ends: 0 is today. `split`: when a group began to split. `first`: the oldest fossil of an organism that died out. */
function end(tree, names, line, from) {
  const p = line.at(-1), life = tree.isExtinct(p) && tree.isTip(p) ? tree.lives.get(p) : null, age = tree.end[p] < 1 ? life?.last[1] ?? tree.scale.age(placeOf(tree.end[p])) : 0;
  return { p, line: line.slice(from), age, first: life ? life.first[0] : 0, split: names.isOrganism(p) ? 0 : Math.max(age, ageOf(tree, p)) };
}

/** The date of a split. Without one, the moment at which the map draws it: good for drawing, but never to be shown as an age. */
export function ageOf(tree, p) {
  return tree.kind[p] ? tree.dates.get(p).age : tree.scale.age(placeOf(tree.ring[p]));
}

/** All meetings, those that lead to the others first. */
export const meetings = top => [top, ...top.kids.filter(k => k.kids).flatMap(meetings)];
/** All ends, from left to right. */
export const ends = top => (top.kids ? top.kids.flatMap(ends) : [top]);
/** Is this meeting or end the other one, or does it come after it? */
export const leadsTo = (from, to) => from === to || !!from.kids?.some(k => leadsTo(k, to));

/** The points between a meeting and something after it, oldest first, without the two themselves. */
export function between(from, to) {
  const next = from.kids?.find(k => leadsTo(k, to));
  return !next ? [] : next === to ? to.line.slice(0, -1) : [...next.line, ...between(next, to)];
}

/** The first step of the way from a meeting to something after it, or -1 if they are the same point. */
export function firstStep(from, to) {
  const next = from.kids.find(k => leadsTo(k, to));
  return next?.line[0] ?? -1;
}

/** The best-known others from the last split of p, and how many more there are. */
function relatives(tree, names, p) {
  const up = tree.parent[p], others = tree.branches(up).filter(q => q !== p);
  if (others.length <= 4000) others.sort((a, b) => names.fame(b) - names.fame(a) || tree.tips[b] - tree.tips[a]);
  const most = others.length === RELATIVES + 1 ? RELATIVES + 1 : RELATIVES;
  return { shown: others.slice(0, most), more: Math.max(0, others.length - most) };
}

/** Is its place uncertain, or that of a branch on the way to it? */
export const isUnsure = (tree, { line }) => line.some(p => tree.uncertain[p]);

/** The closest relatives of p that are alive, if none come from its last split: { split, p } or null. Loads what it needs. */
export async function closestAlive(tree, p) {
  const alive = q => tree.tips[q] > tree.gone[q], others = (up, from) => tree.branches(up).filter(q => q !== from && alive(q));
  let from = p, split = tree.parent[p];
  if (split < 0 || others(split, from).length) return null;
  while (split >= 0 && !others(split, from).length) [from, split] = [split, tree.parent[split]];
  if (split < 0) return null;
  let q = others(split, from).reduce((a, b) => (tree.tips[b] - tree.gone[b] > tree.tips[a] - tree.gone[a] ? b : a));
  // step over early side branches that died out, up to where the living ones part
  for (;;) {
    const inside = (await tree.open(q)).filter(alive);
    if (inside.length !== 1) return { split, p: q };
    [q] = inside;
  }
}

/* ---------- drawing ---------- */

const STEP = 42, FIRST = 48, SHORT = 26;            // the least room between two meetings, above the first one, and for the line of something that died out
const ROUND = [3000, 2000, 1000, 500, 250, 100, 50, 20, 10, 5, 2, 1, .5, .2, .1, .05, .02, .01];

/** Gives every meeting and end its place: x and y, and for ends also the y of `first` and `split`. The oldest meeting is at `low`. At `high` is today,
 *  or a moment after the last one died out. Time is stretched, and more so where lines would touch: the order is right, distances are not to scale.
 *  Returns the round dates that fit in between: [[age, y], ...]. None is where a meeting without a date could be before or after it. */
export function arrange(top, { left, right, high, low }) {
  const all = [], last = ends(top), oldest = Math.max(top.age, 1e-6), newest = Math.min(...last.map(e => e.age)) * .9, room = oldest - newest || 1;
  const bend = mix(.95, .36, clamp(Math.log10(Math.max(room, 5) / 5) / 2.9)), plain = age => high + (low - high) * clamp((age - newest) / room) ** bend;
  last.forEach((e, i) => {
    e.x = last.length === 1 ? (left + right) / 2 : left + (right - left) * i / (last.length - 1);
  });
  const settle = k => {
    all.push(k);
    if (!k.kids) return k.age ? 14 : 0;
    k.least = Math.max(FIRST, ...k.kids.map(c => settle(c) + (c.kids ? STEP : SHORT)));
    k.x = k.kids.reduce((sum, c) => sum + c.x, 0) / k.kids.length;
    return k.least;
  };
  settle(top);
  const put = (k, up) => {
    k.y = !up ? low : !k.kids && !k.age ? high : Math.min(Math.max(plain(k.age), high + (k.kids ? k.least : 14)), up.y - (k.kids ? STEP : SHORT));
    if (k.kids) return k.kids.forEach(c => put(c, k));
    const on = age => mix(k.y, up.y, clamp((plain(age) - plain(k.age)) / (plain(up.age) - plain(k.age) || 1)));
    k.firstY = k.first ? on(k.first) : k.y;
    k.splitY = k.split ? on(k.split) : k.y;
    return undefined;
  };
  put(top);

  const dates = [], spots = [{ age: newest, y: high }, ...all];
  let below = low - 22;
  for (const age of ROUND) {
    if (age > oldest * .96 || age <= newest || all.some(k => k.limits && age <= k.limits[0] && age >= k.limits[1])) continue;
    const younger = spots.filter(s => s.age <= age).reduce((a, b) => (b.y > a.y ? b : a)), older = spots.filter(s => s.age > age).reduce((a, b) => (b.y < a.y ? b : a));
    if (younger.y >= older.y) continue;                                  // no line across fits here
    const y = mix(younger.y, older.y, (plain(age) - plain(younger.age)) / (plain(older.age) - plain(younger.age) || 1));
    if (y > below || y < high + 20) continue;
    dates.push([age, y]);
    below = y - 34;
  }
  return dates;
}
