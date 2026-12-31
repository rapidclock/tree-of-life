// Writes the finished tree of site/data as plain columns, in the order of the numbers of the points, for timetree.py.
// Run with: node export.mjs <folder to write to>

import { createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FLAG, TreeData } from '../site/js/tree-data.js';
import { placeOf } from '../site/js/scale.js';

const out = process.argv[2], data = new URL('../site/data/', import.meta.url);
await mkdir(out, { recursive: true });
const tree = await new TreeData(path => readFile(new URL(path, data))).start(), { points, files, version } = tree.meta;
for (let file = 1; file < files.tree; file++) await tree.want(file, 1);

const at = new Int32Array(points);              // number: row
for (let p = 0; p < points; p++) at[tree.number[p]] = p;
const column = (Type, value) => Type.from({ length: points }, (_, number) => value(at[number]));
const columns = {
  parent: column(Int32Array, p => (p ? tree.number[tree.parent[p]] : -1)),
  kids: column(Int32Array, p => tree.kids[p]),
  kind: column(Uint8Array, p => tree.kind[p]),
  age: column(Float64Array, p => tree.dates.get(p)?.age ?? NaN),
  studies: column(Uint16Array, p => tree.dates.get(p)?.studies?.length ?? 0),
  place: column(Float64Array, p => placeOf(tree.ring[p])),
  // an extinct organism or group: the age that its oldest fossil has at most and at least, and the end of its line
  oldest: column(Float64Array, p => tree.lives.get(p)?.first[0] ?? NaN),
  first: column(Float64Array, p => tree.lives.get(p)?.first[1] ?? NaN),
  flags: column(Uint8Array, p => tree.flags[p]),
  extinct: column(Uint8Array, p => +tree.isExtinct(p)),
  uncertain: column(Uint8Array, p => tree.uncertain[p]),
  id: column(Uint32Array, p => (tree.flags[p] & FLAG.fossilId ? 0 : tree.details(p).id)),
};
for (const [name, values] of Object.entries(columns)) await writeFile(join(out, `${name}.${values.constructor.name}`), values);

const names = createWriteStream(join(out, 'names.tsv'));
for (let number = 0; number < points; number++) {
  const p = at[number];
  if (!tree.named[p]) continue;
  const { name, rank, older, also, nearly } = tree.details(p);
  if (!names.write(`${[number, name, rank, older.join(';'), also.map(a => a.name).join(';'), nearly[0]?.name ?? ''].join('\t')}\n`)) await new Promise(go => names.once('drain', go));
}
await new Promise(done => names.end(done));
await writeFile(join(out, 'about.json'), JSON.stringify({ version, points, scale: tree.meta.scale }));
console.log(`${points} points of version ${version}`);
