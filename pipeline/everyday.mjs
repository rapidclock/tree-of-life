// Writes site/data/everyday.json: what the search box says about diseases and everyday words ("tetanus", "seagull"), from curated/diseases.csv and
// curated/everyday_words.csv. Run it after everything that changes names, and before spelling.mjs: node pipeline/everyday.mjs
//
// The file names organisms and viruses only by their scientific names, so that it does not depend on the numbers of the points. This script makes sure that
// each name leads to the right organism: the id in the table decides. If an organism has another name now, the file gets the new one. It stops if one is gone.
// With --check it writes nothing, and only says whether the file is up to date.

import { readFile, writeFile } from 'node:fs/promises';
import { Landmarks } from '../site/js/landmarks.js';
import { FOUND, NameSearch, single, words } from '../site/js/search.js';
import { TreeData } from '../site/js/tree-data.js';
import { Viruses } from '../site/js/virus/data.js';

const KNOWN = 100;                  // how well known a word is if the table does not say it, in Wikipedias with an article, as for organisms

const here = new URL('.', import.meta.url), read = path => readFile(new URL(`../site/data/${path}`, here));

/** Rows of a CSV file as objects. Lines that start with # are remarks. */
async function table(path) {
  const text = (await readFile(new URL(`curated/${path}`, here), 'utf8')).replace(/^#.*\n/gm, '');
  const rows = [...text.matchAll(/([^\n]*)\n/g)].map(([, line]) => [...line.matchAll(/(?:"((?:[^"]|"")*)"|([^,]*))(?:,|$)/g)].map(m => (m[1] ?? m[2]).replaceAll('""', '"')));
  const [names, ...rest] = rows;
  return rest.map(row => Object.fromEntries(names.map((name, i) => [name, row[i] ?? ''])));
}
const listOf = text => text.split(';').map(s => s.trim()).filter(Boolean);

const tree = await new TreeData(read).start();
for (let file = 1; file < tree.meta.files.tree; file++) await tree.want(file, 1);
const landmarks = await new Landmarks(read).start(tree.meta.ranks), search = await new NameSearch(read, landmarks).start(tree.meta), viruses = await new Viruses().start(read, tree.meta.version);
const byId = new Map();
for (let p = 1; p < tree.count; p++) if (tree.named[p]) byId.set(`${tree.flags[p] & 32 ? 'p' : 'o'}${tree.texts[tree.home[p]].ids[tree.row[p]]}`, p);

/** The scientific name by which the website finds the organism in a cell of the table, for example "Clostridium tetani o537502". */
const names = new Map();
async function organism(cell) {
  if (names.has(cell)) return names.get(cell);
  const [, name, id] = /^(.+?)(?: ([a-z]\d+))?$/.exec(cell), about = async e => tree.details(await tree.locate(e.number)), idOf = ({ flags, id }) => `${flags & 32 ? 'p' : 'o'}${id}`;
  let e = await search.named(name);
  if (id && (!e || idOf(await about(e)) !== id)) {
    if (!byId.has(id)) throw new Error(`${cell} is not in the tree${e ? `. The name ${name} leads to ${idOf(await about(e))} now` : ''}`);
    const now = tree.name(byId.get(id));
    e = await search.named(now);
    if (!e || idOf(await about(e)) !== id) throw new Error(`${cell} is called ${now} now, and this name leads to ${e ? idOf(await about(e)) : 'nothing'}`);
  }
  if (!e) throw new Error(`${cell} is not in the tree`);
  if (!id) {
    // a group that is only nearly one branch has no id. If there are several with its name, it is the largest
    const { list } = await search.find(name, 200), sizes = await Promise.all(list.filter(o => o.name === name).map(async o => [tree.tips[await tree.locate(o.number)], o.number]));
    if (sizes.some(([size, number]) => number !== e.number && size > tree.tips[byNumber(e.number)])) throw new Error(`${name} leads to a small group with this name`);
    if (!(e.flags & FOUND.loose)) console.log(`${name} is one branch now: write its id ${idOf(await about(e))} into the table`);
  }
  if (e.name !== name) console.log(`${name} is called ${e.name} now`);
  names.set(cell, e.name);
  return e.name;
}
const numbers = new Map();
for (let p = 0; p < tree.count; p++) numbers.set(tree.number[p], p);
const byNumber = number => numbers.get(number);

const all = new Map();
for (const [path, disease] of [['diseases.csv', true], ['everyday_words.csv', false]]) for (const row of await table(path)) {
  const { name, says, source, page } = row, also = listOf(row.also), find = listOf(row.find), wrong = what => {
    throw new Error(`${path}, ${name}: ${what}`);
  };
  if (!name || (says ? !/[.”]$/.test(says) : disease || source || !row.organisms)) wrong('there is no name, or no whole sentence');
  if (!source !== !page || (page && !/^https?:\/\/\S+$/.test(page))) wrong('the source and its address belong together');
  if (disease && !source) wrong('a disease needs a source');
  if (all.has(name) && (!!all.get(name).disease !== disease || also.length || find.length)) wrong('its other names belong into its first row');
  const on = [], vs = [];
  for (const cell of listOf(row.organisms)) on.push(await organism(cell));
  for (const virus of listOf(row.viruses)) {
    if (viruses.named(virus)?.name !== virus) wrong(`there is no virus ${virus} in the official list`);
    vs.push(virus);
  }
  if (!all.has(name)) all.set(name, { word: name, ...also.length && { also }, ...find.length && { find }, known: +row.known || KNOWN, ...disease && { disease }, parts: [] });
  all.get(name).parts.push({ ...says && { says }, ...on.length && { on }, ...vs.length && { viruses: vs }, ...source && { source, page } });
}

// a name belongs to one word only, or else the box would say two things about it
const taken = new Map(), one = name => words(name).map(single).join(' ');
for (const { word, also = [], find = [] } of all.values()) for (const name of [word, ...also, ...find]) {
  const other = taken.get(one(name));
  if (other) console.log(`“${name}” stands at ${other} and at ${word}`);
  taken.set(one(name), word);
}
const file = new URL('../site/data/everyday.json', here), text = `{"words":[\n${[...all.values()].map(w => JSON.stringify(w)).join(',\n')}\n]}\n`;
if (!process.argv.includes('--check')) await writeFile(file, text);
else if (await readFile(file, 'utf8') !== text) throw new Error('site/data/everyday.json is not up to date. Run: node pipeline/everyday.mjs && node pipeline/spelling.mjs');
console.log(`${[...all.values()].filter(w => w.disease).length} diseases and ${[...all.values()].filter(w => !w.disease).length} everyday words`);
