// Writes site/data/changes.json: what was new on the large branches of the tree, such as jaws or feathers, from curated/changes.json.
// Run it after write.py, or after a change in curated/changes.json: node pipeline/changes.mjs
//
// The texts say where something belongs by addresses, such as "#Aves.o81461", because the numbers of the points change with every version of the tree. This script
// finds the points, and stops if one is gone. Links in the texts stay addresses: the website opens them like any other.
// With --check it writes nothing, and only says whether the file is up to date.

import { readFile, writeFile } from 'node:fs/promises';
import { partingOf } from '../site/js/tours.js';
import { sourceId, TreeData } from '../site/js/tree-data.js';

const here = new URL('.', import.meta.url), read = path => readFile(new URL(`../site/data/${path}`, here)), target = new URL('../site/data/changes.json', here);
const { changes, sources } = JSON.parse(await readFile(new URL('curated/changes.json', here), 'utf8'));

const tree = await new TreeData(read).start();
for (let file = 1; file < tree.meta.files.tree; file++) await tree.want(file, 1);
const addresses = JSON.stringify(changes).match(/#[^"/)]+\.[opc]\w+/g), wanted = new Map(addresses.map(address => [address.slice(address.lastIndexOf('.') + 1), -1]));
for (let p = 1; p < tree.count; p++) {
  if (!tree.named[p]) continue;
  const id = sourceId({ flags: tree.flags[p], id: tree.texts[tree.home[p]].ids[tree.row[p]] });
  if (wanted.has(id)) wanted.set(id, p);
}
/** The point with this address. */
function find(address) {
  const at = address.lastIndexOf('.'), name = decodeURIComponent(address.slice(1, at)).replaceAll('_', ' '), p = wanted.get(address.slice(at + 1)) ?? -1;
  if (p < 0) throw new Error(`${address} is not in the tree`);
  if (tree.name(p) !== name) throw new Error(`${address} is called ${tree.name(p)} now`);
  return p;
}
const number = address => tree.number[find(address)];
addresses.forEach(find);            // those of the links in the texts too

const list = changes.map(({ on, also = [], lost = [], too = [], ...told }) => {
  const at = Array.isArray(on) ? partingOf(tree, ...on.map(find)) : find(on);
  return { ...told, at: tree.number[at], also: also.map(number), lost: lost.map(([address, words]) => [number(address), words]), too: too.map(like => [number(like.on), like.name ?? told.name, ...like.text]) };
});
const text = JSON.stringify({ version: tree.meta.version, sources, list });
if (process.argv.includes('--check')) {
  if (text !== await readFile(target, 'utf8').catch(() => '')) throw new Error('site/data/changes.json is not up to date. Run: node pipeline/changes.mjs');
  console.log('site/data/changes.json is up to date');
} else {
  await writeFile(target, text);
  console.log(`${list.length} changes, ${Object.keys(sources).length} sources, ${(text.length / 1024).toFixed(0)} KB`);
}
