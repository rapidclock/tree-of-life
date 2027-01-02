// Step 11. Writes site/data/landmarks.json: the best-known organisms and groups, and the pictures. The website keeps this list in memory.
// It names the rim of the map before the tree files arrive, helps the search with plurals, typing mistakes and hand-picked names,
// and says which organisms have a picture. Run it again after write.py, or after a change in curated/well_known.csv or curated/pictures.csv.

import { readFile, writeFile } from 'node:fs/promises';
import { TreeData } from '../site/js/tree-data.js';
import { FOUND, NameSearch } from '../site/js/search.js';

const FAMOUS = 40, FAMOUS_EXTINCT = 12;          // Wikipedias with an article. Extinct organisms are written about less

const here = new URL('.', import.meta.url), read = path => readFile(new URL(`../site/data/${path}`, here));

/** Rows of a CSV file as objects. Lines that start with # are remarks. */
async function table(path) {
  const text = (await readFile(new URL(`curated/${path}`, here), 'utf8')).replace(/^#.*\n/gm, '');
  const rows = [...text.matchAll(/([^\n]*)\n/g)].map(([, line]) => [...line.matchAll(/(?:"((?:[^"]|"")*)"|([^,]*))(?:,|$)/g)].map(m => (m[1] ?? m[2]).replaceAll('""', '"')));
  const [names, ...rest] = rows;
  return rest.map(row => Object.fromEntries(names.map((name, i) => [name, row[i] ?? ''])));
}
const listOf = text => text.split(';').map(s => s.trim()).filter(Boolean);

async function load(read) {
  const tree = await new TreeData(read).start();
  for (let file = 1; file < tree.meta.files.tree; file++) await tree.want(file, 1);
  return tree;
}

// Extinct organisms that the sources list as living. meta.json tells the website about them.
const meta = { ...JSON.parse(await read('meta.json')), late: [], fixed: [] }, text = new TextEncoder();
const raw = await load(path => (path === 'meta.json' ? text.encode(JSON.stringify(meta)) : read(path)));
const byOtt = new Map();
for (let p = 1; p < raw.count; p++) {
  if (raw.named[p] && raw.isTip(p) && !(raw.flags[p] & 32)) byOtt.set(raw.texts[raw.home[p]].ids[raw.row[p]], p);
}
const span = text => text.split('-').map(Number);
for (const { id, name, oldest, youngest, finds, says, source } of await table('extinct_late.csv')) {
  const p = byOtt.get(+id);
  if (p === undefined || raw.name(p) !== name) throw new Error(`${name} (${id}) is not in the tree`);
  if (raw.flags[p] & 1) {
    console.log(`${name} is already extinct in the data`);
    continue;
  }
  const life = oldest ? [...span(oldest), ...span(youngest), +finds] : [];
  if (life.length && raw.scale.ring(life[1]) < raw.ring[raw.parent[p]]) throw new Error(`${name} is older than the split it comes from`);
  meta.late.push([raw.number[p], +id, says, source, ...life.length ? [life] : []]);
}

// Groups with a wrong rank or name. The same: meta.json tells the website.
const ranked = new Map(), typeOf = id => (id[0] === 'p' ? -1 : 1) * id.slice(1);
for (let p = 1; p < raw.count; p++) if (raw.named[p] && raw.kids[p]) ranked.set((raw.flags[p] & 32 ? -1 : 1) * raw.texts[raw.home[p]].ids[raw.row[p]], p);
for (const { id, name, rank } of await table('groups_corrected.csv')) {
  const p = ranked.get(typeOf(id)), to = rank === '-' ? -1 : meta.ranks.indexOf(rank);
  if (p === undefined || raw.name(p) !== name || rank !== '-' && to < 0) throw new Error(`${name} (${id}, ${rank}) does not fit the tree`);
  meta.fixed.push([raw.number[p], typeOf(id), to, name]);
}
await writeFile(new URL('../site/data/meta.json', here), JSON.stringify(meta));

const tree = await load(read);

// Every named organism and group is in the search files, also groups that are only nearly one branch.
const search = await new NameSearch(read).start(tree.meta), all = new Map();
for (let file = 0; file < tree.meta.files.search; file++) {
  for (const e of (await search.file(file)).flat()) all.set(`${e.number} ${e.name}`, e);
}

const at = new Map();                            // number: point
for (let p = 0; p < tree.count; p++) at.set(tree.number[p], p);
const byId = new Map(), byName = new Map();
for (const e of all.values()) {
  const p = at.get(e.number), about = tree.details(p);
  e.point = p;
  if (about.name === e.name) byId.set(`${about.flags & 32 ? 'pbdb' : 'ott'} ${about.id}`, e);
  const other = byName.get(e.name);
  if (!other || tree.tips[p] > tree.tips[other.point]) byName.set(e.name, e);
}
function find({ source, id, scientific }) {
  const e = id ? byId.get(`${source} ${id}`) : byName.get(scientific);
  if (!e || e.name !== scientific) throw new Error(`${scientific} (${source} ${id}) is not in the tree`);
  return e;
}

// The fossil databases know a genus only by its name. If a living genus has the same name, the Wikipedia articles are about that one.
const same = new Map();
for (const e of all.values()) if (e.fame) same.set(e.name, [...same.get(e.name) || [], e]);
const mistaken = [];
for (const list of same.values()) {
  if (!list.some(e => !(e.flags & FOUND.extinct))) continue;
  for (const e of list) {
    if (!(e.flags & FOUND.extinct) || !list.some(other => !(other.flags & FOUND.extinct) && other.fame === e.fame && (other.flags & FOUND.loose || tree.details(other.point).page === tree.details(e.point).page))) continue;
    e.fame = 0;
    mistaken.push(e.number);
  }
}

const chosen = new Set();
for (const e of all.values()) if (e.fame >= (e.flags & FOUND.extinct ? FAMOUS_EXTINCT : FAMOUS)) chosen.add(e);
const seen = new Set();
for (const row of await table('well_known.csv')) {
  const e = find(row);
  if (seen.has(e)) throw new Error(`${row.scientific} has two rows in well_known.csv`);
  seen.add(e);
  if (row.show) e.common = e.picked = listOf(row.show);
  e.find = listOf(row.find);
  if (row.languages) e.fame = +row.languages;
  chosen.add(e);
}
const pictures = (await table('pictures.csv')).map(row => {
  const e = find(row);
  chosen.add(e);
  return [row.picture, e.number, e.name, row.shows, row.author, row.license, row.license_page, row.page, +row.focus_x, +row.focus_y, +row.face];
});

// Fossil ranges that come from studies and not from the Paleobiology Database.
const ranges = [];
for (const { species, source } of await table('ranges.csv')) {
  const e = byName.get(species) || [...all.values()].find(e => e.older.includes(species) && e.flags & FOUND.extinct);
  if (!e || !tree.lives.has(e.point)) throw new Error(`${species} has no fossil range`);
  const papers = source.split(';').map(s => s.trim()).filter(s => s.startsWith('doi:'));
  if (papers.length) ranges.push([e.number, ...papers]);
}

const points = [...chosen].sort((a, b) => b.fame - a.fame || a.number - b.number).map(e => {
  const p = e.point, life = tree.lives.get(p), group = !!tree.kids[p];
  const flags = e.flags & (FOUND.loose | FOUND.extinct | FOUND.fossils) | (group ? 8 : 0) | (e.picked ? 16 : 0);
  return [e.number, tree.rim[p], tree.tips[p], e.fame, flags, tree.ranks.indexOf(e.rank), e.name, e.common.join(';'), [...e.older, ...e.find || []].join(';'), ...life ? [life.first[0], life.last[1]] : []];
});
const out = JSON.stringify({ version: tree.meta.version, points, pictures, ranges, mistaken: mistaken.sort((a, b) => a - b) });
await writeFile(new URL('../site/data/landmarks.json', here), out.replaceAll('],[', '],\n['));
console.log(`landmarks: ${points.length} organisms and groups, ${pictures.length} pictures, ${mistaken.length} with the fame of a namesake, ${Math.round(out.length / 1000)} kB`);
