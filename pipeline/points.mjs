// Lists every named point of the finished tree in one table, points.tsv, for facts.py and virus_hosts.py. It only reads site/data.
// Columns: number, number of the nearest named group around it, tree file, row in that file, rank, members, extinct members,
// 1 for an organism, how well known, id (o: Open Tree, p: Paleobiology Database), name, English Wikipedia article, former names, other groups on the same point,
// groups that are nearly this branch, size, everyday name.
// A second table, scattered.tsv, has the groups that are not one branch, such as E. coli: number of the branch with most of their members, rank, name.
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { Landmarks } from '../site/js/landmarks.js';
import { FOUND, NameSearch } from '../site/js/search.js';
import { FLAG, TreeData } from '../site/js/tree-data.js';
import { Names } from '../site/js/words.js';

const data = new URL('../site/data/', import.meta.url), work = process.env.TREE_WORK ?? new URL('../.cache/work', import.meta.url).pathname;
const read = path => readFile(new URL(path, data));
const tree = await new TreeData(read).start(), marks = await new Landmarks(read).start(tree.ranks), names = new Names(tree, marks);
for (let f = 1; f < tree.meta.files.tree; f++) await tree.want(f, 1);
await mkdir(work, { recursive: true });
const out = createWriteStream(`${work}/points.tsv`), clean = text => String(text ?? '').replace(/[\t\n]/g, ' ');
for (let p = 0; p < tree.count; p++) {
  if (p && !tree.named[p]) continue;
  let up = tree.parent[p];
  while (up > 0 && !tree.named[up]) up = tree.parent[up];
  const d = names.about(p);
  const row = [tree.number[p], p ? tree.number[up] : -1, tree.home[p], tree.row[p], d.rank, tree.tips[p], tree.gone[p], Number(tree.isTip(p)),
    names.fame(p), d.id ? (d.flags & FLAG.fossilId ? 'p' : 'o') + d.id : '', d.name, d.page, d.older.join(';'), d.also.map(g => `${g.name}|${g.rank}`).join(';'), d.nearly.map(g => `${g.name}|${g.rank}`).join(';'), tree.size[p], d.title === d.science ? '' : d.title];
  if (!out.write(row.map(clean).join('\t') + '\n')) await new Promise(go => out.once('drain', go));
}
await new Promise(done => out.end(done));
const search = await new NameSearch(read).start(tree.meta), scattered = new Set();
for (let f = 0; f < tree.meta.files.search; f++) {
  for (const e of (await search.file(f)).flat()) if (e.flags & FOUND.loose) scattered.add([e.number, e.rank, e.name].map(clean).join('\t'));
}
await writeFile(`${work}/scattered.tsv`, [...scattered].join('\n') + '\n');
console.log(`points.tsv: ${tree.meta.version}`);
