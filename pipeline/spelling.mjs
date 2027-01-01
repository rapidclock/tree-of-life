// Writes site/data/spelling.bin: the words that the names on the site are made of, and how well known each one is. The search uses them to find
// out which word was meant when one is misspelled (site/js/spelling.js). Run it after everything that changes names, and after everyday.mjs:
// node pipeline/spelling.mjs
//
// Three parts (see DATA.md), each with the words in the order of the alphabet: how well known a word is (0 to 15), how many letters it shares with
// the word before it, and the rest of its letters, one word per line. With --check it writes nothing, and only says whether the file is up to date.

import { readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { unzip } from '../site/js/bytes.js';
import { Landmarks } from '../site/js/landmarks.js';
import { NameSearch } from '../site/js/search.js';
import { SHORT, single, words } from '../site/js/spelling.js';

const data = new URL('../site/data/', import.meta.url), read = path => readFile(new URL(path, data)), json = async path => JSON.parse(await read(path));
const LEAST = { everyday: 8, science: 12 };       // in how many Wikipedias an organism needs an article, so that the words of its names count

const meta = await json('meta.json'), landmarks = await new Landmarks(read).start(meta.ranks), search = await new NameSearch(read, landmarks).start(meta), known = new Map();
const add = (name, fame, everyday = false) => {
  for (const w of words(name)) {
    const s = everyday ? single(w) : w;
    if (s.length > 2 && !/\d/.test(s) && !(known.get(s) >= fame)) known.set(s, fame);
  }
};
const files = Math.max(...Object.values(search.index).map(([file]) => file));
for (let f = 0; f <= files; f++) for (const group of search.decode(await unzip(await read(`search/${f}.bin`)))) for (const e of group) {
  if (e.fame >= LEAST.science) add(e.name, e.fame);
  if (e.fame >= LEAST.everyday) e.common.forEach((name, i) => add(name, i ? e.fame * .7 : e.fame, true));
}
for (const m of landmarks.all) {
  add(m.name, m.fame);
  for (const name of [...m.common, ...m.older]) add(name, m.fame, true);
}
// "rabies" and "herpes" are no plurals, so these words also stand here as they are written
for (const { word, also = [], find = [], known: fame } of (await json('everyday.json')).words) for (const name of [word, ...also, ...find]) for (const everyday of [true, false]) add(name, fame, everyday);
for (const [short, long] of Object.entries(SHORT)) add(short, known.get(long));

const list = [...known.keys()].sort(), shared = list.map((w, i) => {
  let k = 0;
  while (i && k < w.length && w[k] === list[i - 1][k]) k++;
  return k;
});
const all = [list.map(w => Math.round(Math.log1p(known.get(w)) / Math.log(256) * 15)), shared, Buffer.from(list.map((w, i) => w.slice(shared[i])).join('\n'))].map(part => Buffer.from(part)), sizes = Buffer.alloc(12);
all.forEach((part, i) => sizes.writeUInt32LE(part.length, i * 4));
const file = new URL('spelling.bin', data), content = Buffer.concat([sizes, ...all]);
if (!process.argv.includes('--check')) await writeFile(file, gzipSync(content, { level: 9 }));
else if (!content.equals(await unzip(await readFile(file)))) throw new Error('site/data/spelling.bin is not up to date. Run: node pipeline/everyday.mjs && node pipeline/spelling.mjs');
console.log(`${list.length} words`);
