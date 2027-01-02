// Checks how alike the genes of two organisms are: the files, known numbers, how good the ranges are that close relatives give, and what the box in the trace says.
// Run with: node --test tests/alike.test.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Alike, ENOUGH } from '../site/js/alike.js';
import { emptyBox, findOut, fillBox, lines, RANGES, tell } from '../site/js/alike-box.js';
import { Landmarks } from '../site/js/landmarks.js';
import { NameSearch } from '../site/js/search.js';
import { ends, meetings, trace } from '../site/js/trace.js';
import { TreeData } from '../site/js/tree-data.js';
import { Names } from '../site/js/words.js';

const read = path => readFile(new URL(`../site/data/${path}`, import.meta.url));
const tree = await new TreeData(read).start(), landmarks = await new Landmarks(read).start(tree.ranks), search = await new NameSearch(read, landmarks).start(tree.meta), names = new Names(tree, landmarks);
const SETS = ['vertebrates', 'insects', 'other invertebrates', 'plants', 'fungi', 'single-celled life', 'animals', 'all life'], ALL = { ranges: [[0, tree.meta.points]], own: 1 };
const alike = new Alike(read, tree.meta.version), head = await alike.start(), app = { tree, names, alike };
await alike.load(ALL, ALL);

const find = async name => {
  const hit = (await search.find(name, 50)).list.find(e => e.name === name);
  assert.ok(hit, `${name} is not in the tree`);
  const p = await tree.locate(hit.number);
  await tree.open(p);
  return p;
};
const plain = html => html.replace(/<div class="scale.*?<\/div>/s, ' ').replace(/<\/(p|h4|summary)>/g, '\n').replace(/<[^>]+>/g, '').replaceAll('&gt;', '>').replaceAll('&#39;', '’').replace(/[ \n]*\n[ \n]*/g, '\n').trim();
/** What the box says where the first of these lines meet, in lines of text, without the explanation below it. */
async function says(...list) {
  const view = trace(tree, names, await Promise.all(list.map(find))), html = tell(app, await findOut(app, view));
  return { html, text: plain(html).split('\nHow is this measured?')[0].split('\n').slice(1), more: plain(html).split('\nHow is this measured?')[1] || '' };
}

test('the files are complete, and belong to organisms on the tree', async () => {
  const { list } = alike, wrong = [], count = SETS.map(() => 0);
  let same = 0;
  assert.ok(list.length > 1000 && list.every((it, x) => !x || list[x - 1].number < it.number), 'the organisms are in order, and each is there once');
  for (const { number, title, sets } of list) {
    const p = await tree.locate(number);
    if (!title || !sets || sets >= 2 ** SETS.length || tree.number[p] !== number || !tree.named[p]) wrong.push([number, title, sets]);
  }
  for (let x = 0; x < list.length; x++) {
    for (let y = x + 1; y < list.length; y++) {
      const it = alike.pair(x, y), both = list[x].sets & list[y].sets;
      if (!it) continue;
      count[31 - Math.clz32(both & -both)]++;
      if (it.percent < 20 || it.percent > 100 || it.genes < 100 || !!it.shares !== it.percent < head.low || it.shares?.some(s => s < 1 || s > 100)) wrong.push([list[x].title, list[y].title, it]);
      const turned = alike.pair(y, x);
      if (turned.percent !== it.percent || turned.genes !== it.genes || String(turned.shares) !== String(it.shares && [...it.shares].reverse())) wrong.push(['not the same the other way around', list[x].title, list[y].title]);
    }
  }
  // strains that have another place on the tree than their species
  for (const [species, strains] of alike.away) {
    const p = await tree.locate(species), { science } = names.picked((await tree.open(p), p));
    for (const n of strains) {
      const it = list.find(one => one.number === n);
      if (!it || (n >= species && n < species + tree.size[p]) || tree.ranks[tree.rank[p]] !== 'species') wrong.push(['not a strain from elsewhere', science, n]);
      else if (it.title === science) same++;
    }
  }
  assert.deepEqual(wrong.slice(0, 20), []);
  assert.ok(alike.away.size > 50 && same > .8 * alike.away.size, `${same} of ${alike.away.size} go by the name of the species`);
  assert.ok(count.every(n => n > 1000), String(count));

  // what belongs to all of them
  const at = n => list.findIndex(it => it.number === n), people = at(head.people);
  assert.equal(list[people].title, 'Human');
  for (const [word, percent, n] of head.scale) assert.equal(alike.pair(people, at(n)).percent, percent, word);
  assert.ok(head.scale.every(([, n], i) => !i || head.scale[i - 1][1] + 7 < n), 'the words on the scale need room');
  assert.ok(head.scale[0][1] < head.low && head.closer < head.further);
  assert.deepEqual([...new Set(head.whole.map(w => w[3]))].sort(), Object.keys(head.papers).sort());
  for (const [by, title, journal] of Object.values(head.papers)) assert.ok(/ (19|20)\d\d$/.test(by) && title && /\d/.test(journal), by);
  for (const key of ['url', 'method']) assert.match(head.source[key], /^https:\/\/\S+$/);
  assert.ok(head.source.by && head.source.short && head.source.name.includes(head.release) && /^10\.\d{4,}\/\S+$/.test(head.source.doi));
});

test('known numbers: what studies found, and closer relatives are more alike', async () => {
  const of = async (a, b) => {
    const [one, two] = await Promise.all([a, b].map(async name => alike.inside([tree.number[await find(name)], tree.number[await find(name)] + tree.size[await find(name)]])));
    const pairs = alike.pairs(one, two);
    assert.ok(pairs.length, `${a} and ${b}`);
    return pairs.reduce((sum, x) => sum + x.percent, 0) / pairs.length;
  };
  // the middle one of the genes that both have once. Studies counted in their own ways, and with older lists of genes, so a few points do not matter
  for (const [a, b, want, by, study] of [
    ['Homo sapiens', 'Mus musculus', 88.2, 1, 'Church and others 2009'], ['Homo sapiens', 'Gallus gallus', 75.3, 3, 'International Chicken Genome Sequencing Consortium 2004'],
    ['Caenorhabditis elegans', 'Caenorhabditis briggsae', 80, 1, 'Stein and others 2003'], ['Homo sapiens', 'Saccharomyces cerevisiae', 32, 3, 'Kachroo and others 2015'],
  ]) assert.ok(Math.abs(await of(a, b) - want) <= by, `${a} and ${b}: ${await of(a, b)}, but ${study} found ${want}`);
  const people = name => of('Homo sapiens', name), order = ['Pan troglodytes', 'Macaca mulatta', 'Mus musculus', 'Gallus gallus', 'Danio rerio', 'Ciona intestinalis', 'Saccharomyces cerevisiae'];
  const found = await Promise.all(order.map(people));
  assert.ok(found.every((n, i) => !i || n < found[i - 1]), String(found));
});

test('a range that relatives give holds the real number about as often as the text says', async () => {
  const t = await new TreeData(read).start(), { list } = alike, sets = list.map(it => it.sets), holds = ([from, to], x) => list[x].number >= from && list[x].number < to;
  for (let file = 1; file < t.meta.files.tree; file++) await t.want(file, 1);
  /** The branches around each organism, from its species to all life, and which of them is its family. */
  const ways = await Promise.all(list.map(async ({ number }) => {
    const line = t.line(await t.locate(number)).reverse(), at = rank => Math.max(0, line.findIndex(q => t.ranks[t.rank[q]] === rank)), species = at('species');
    return { way: line.slice(species).map(q => [t.number[q], t.number[q] + t.size[q]]), family: Math.max(0, at('family') - species) };
  }));
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647, side = (x, y) => ({ ranges: ways[x].way.filter(range => !holds(range, y)), own: 1 });

  const many = SETS.map(() => 0);
  for (let x = 0; x < list.length; x++) for (let y = 0; y < list.length; y++) if (alike.pair(x, y)) many[31 - Math.clz32(sets[x] & sets[y] & -(sets[x] & sets[y]))]++;
  for (const [what, hidden, low, near] of [['it alone', () => 0, 84, 97], ['its whole family', x => ways[x].family, 65, 92]]) {
    const found = SETS.map(() => ({ all: 0, inside: 0, near: 0 }));
    for (let x = 0; x < list.length; x++) {
      const out = alike.inside(ways[x].way[hidden(x)]);
      for (let y = 0; y < list.length; y++) {
        const real = !out.includes(y) && alike.pair(x, y), which = real && 31 - Math.clz32(sets[x] & sets[y] & -(sets[x] & sets[y]));
        if (!real || random() > 5000 / many[which]) continue;                               // about 5,000 of each set are enough
        const a = side(x, y), b = side(y, x);
        for (const o of out) list[o].sets = 0;
        const range = a.ranges.length && b.ranges.length && alike.compare(a, b);
        for (const o of out) list[o].sets = sets[o];
        if (!range) continue;
        assert.ok(!range.pairs.some(({ x: one, y: two }) => out.includes(one) || out.includes(two)));
        const off = Math.max(0, range.low - real.percent, real.percent - range.high);
        found[which].all++;
        if (!off) found[which].inside++;
        if (off <= RANGES.by) found[which].near++;
      }
    }
    const share = (n, of) => 100 * n / of, told = found.map((s, i) => `${SETS[i]}: ${s.all} ranges, ${share(s.inside, s.all).toFixed(1)}% inside, ${share(s.near, s.all).toFixed(1)}% near`).join('; ');
    if (process.env.TELL) console.log(`without ${what}: ${told}`);
    assert.ok(found.every(s => s.all > 1000 && share(s.inside, s.all) >= low && share(s.inside, s.all) < 95 && share(s.near, s.all) >= near), `without ${what}: ${told}`);
  }
  assert.deepEqual(RANGES, { inside: 9, far: 7, by: 3 });                                    // the text rounds these
});

test('the box says what was measured, for whom, and what is only a guess', async () => {
  const chicken = await says('Homo sapiens', 'Gallus gallus');
  assert.match(chicken.text[0], /^About 7[2-4]% for human and chicken$/);
  assert.match(chicken.text[1], /^Measured on 1[23],\d{3} genes that both have\.$/);
  assert.match(chicken.text[2], /^In half of the genes, at least this much of the protein is the same\. A few points more or less say little\. .+ Worked out from Ensembl \d+\.$/);
  assert.equal(chicken.text.length, 3);
  assert.match(chicken.html, /class="on"[^>]*><i><\/i>Chicken<small>/);                    // it is on the scale already, so its own name lights up
  assert.match(chicken.more, /The rat is a closer relative of people than the dog is, but its genes are less like those of people: 8\d%, and 9\d% for the dog\./);
  assert.match(chicken.more, /about 9 of 10 numbers were inside such a range, and nearly all were at most 3 points away/);

  // studies have also compared all of their DNA
  for (const [a, b, same, by] of [['Homo sapiens', 'Pan troglodytes', '98.8%', 'The Chimpanzee Sequencing and Analysis Consortium 2005'], ['Homo sapiens', 'Pan paniscus', '98.7%', 'Prüfer and others 2012'],
    ['Pan paniscus', 'Pan troglodytes', '99.6%', 'Prüfer and others 2012'], ['Felis catus', 'Panthera tigris', '95.6%', 'Cho and others 2013']]) {
    assert.ok((await says(a, b)).text.includes(`In all of their DNA, and not only in the genes, ${same} of the letters are the same, counted where the two can be lined up (${by}).`), `${a} and ${b}`);
  }
  assert.match((await says('Pan paniscus', 'Pan troglodytes')).text[0], /^More than 99% for bonobo and chimpanzee$/);

  // the genome of a subspecies is that of its species, and the box says whose it was
  const tiger = await says('Panthera tigris', 'Felis catus');
  assert.match(tiger.text[0], /^About 9[67]% for tiger and domestic cat$/);
  assert.match(tiger.text[1], /^Measured for Siberian tiger and domestic cat, on 1\d,\d{3} genes that both have\.$/);

  // relatives stand in
  const sparrow = await says('Homo sapiens', 'Passer domesticus');
  assert.match(sparrow.text[0], /^Probably 7\d%( to 7\d%)? for human and house sparrow$/);
  assert.match(sparrow.text[1], /^From \d+ relatives of house sparrow, such as .+\.$/);
  assert.match((await says('Homo sapiens', 'Octopus vulgaris')).text[1], /^From \d+ relatives of common octopus, such as [\w -]+ octopus\.$/, 'it names the closest one');
  const cheetah = await says('Panthera leo', 'Acinonyx jubatus');
  assert.match(cheetah.text[1], /^From only \d pairs? of these two and their relatives, such as .+ and .+\. So it is a rough guide\.$/);

  // wheat has several sets of chromosomes, and Ensembl compares these one by one
  const wheat = await says('Triticum aestivum', 'Avena sativa');
  assert.match(wheat.text[1], /^Measured on \d{2,3},\d{3} pairs of genes\. The 3 sets of chromosomes of common wheat and the 3 sets of oat were compared one by one, so a gene can be in several pairs\.$/);
  assert.match((await says('Triticum aestivum', 'Hordeum vulgare')).text[1], /^Measured for .*barley and common wheat, on \d\d,\d{3} pairs of genes\. The 3 sets of chromosomes of common wheat were compared one by one, so a gene can be in several pairs\.$/);

  // the strain that was compared has another place on the tree than its species. It is the species all the same, and not a relative
  const germs = await says('Toxoplasma gondii', 'Plasmodium falciparum');
  assert.match(germs.text[3], /^Measured on \d,\d{3} genes that both have\.$/);
  assert.match((await says('Toxoplasma gondii', 'Toxoplasma gondii ME49')).text[0], /^No number for Toxoplasma gondii(?: ME49)? and Toxoplasma gondii(?: ME49)?\. Ensembl \d+ has no comparison of these two lines that can be used\.$/);

  // groups, and a group that is not one branch on the tree: the best-known strain of E. coli is outside
  const groups = await says('Mammalia', 'Aves');
  assert.match(groups.text[0], /^6\d% to 7\d% for mammals and birds$/);
  assert.match(groups.text[1], /^Measured for \d,\d{3} pairs, such as .+ and .+\.$/);
  const coli = await says('Homo sapiens', 'Escherichia coli');
  assert.match(coli.text[0], /^About \d\d% for human and E\. coli$/);
  assert.match(coli.text[1], /^Human genes with a counterpart in E\. coli: \d+%$/);
  assert.match(coli.text[2], /^Genes of E\. coli with a counterpart in human: \d+%$/);
  assert.match(coli.text[4], /Even people and bacteria reach \d\d%, so between distant relatives this says little\. The share of genes with a counterpart says more\./);
  assert.match(coli.more, /So these shares are rough\./);

  // nobody knows
  assert.deepEqual((await says('Tyrannosaurus rex', 'Gallus gallus')).text, [`No number for T. rex. This species died out, and Ensembl ${head.release} has no genes of it.`]);
  assert.match((await says('Mammuthus primigenius', 'Loxodonta africana')).text[0], /^No number for woolly mammoth\. This species died out/);
  assert.match((await says('Neoceratodus forsteri', 'Homo sapiens')).text[0], /^No number for Australian lungfish\. Ensembl \d+ has not compared this species, or a relative that could stand in for it\.$/);
  assert.match((await says('Mammuthus primigenius', 'Tyrannosaurus rex')).text[0], /^No number for .+ and .+\. They died out, and Ensembl \d+ has no genes of them\.$/);

  // many pairs: what was measured comes first, and the last ones are behind a click
  const cats = await says('Panthera leo', 'Panthera tigris', 'Panthera pardus', 'Felis catus', 'Acinonyx jubatus'), rows = cats.text.filter(s => /^(About|Probably|More than) .+ for .+ and .+$/.test(s));
  assert.ok(rows.length === 6 && rows.slice(0, 3).every(s => s.startsWith('About')) && rows.slice(3).every(s => s.startsWith('Probably')), rows.join('; '));
  assert.ok(cats.text.includes('3 more pairs'));
});

test('no box for one line, and a strain or a fossil that is inside another pick needs none', async () => {
  const view = async (...list) => trace(tree, names, await Promise.all(list.map(find)));
  assert.equal(emptyBox(app, await view('Homo sapiens', 'Homo sapiens neanderthalensis')), '');
  assert.match(emptyBox(app, await view('Homo sapiens', 'Gallus gallus')), /^<section class="alike"><h4>How alike are their genes\?<\/h4><p class="dim">One moment…<\/p><\/section>$/);
});

/* ---------- many random traces ---------- */

test('in any trace, each number belongs to its two lines, and the words are complete', async () => {
  const { list } = alike, wrong = [], pool = [];
  let seed = 11;
  const random = n => Math.floor((seed = seed * 16807 % 2147483647) / 2147483647 * n), count = { measured: 0, half: 0, relatives: 0, none: 0, gone: 0 };
  for (let i = 0; i < 260; i++) {
    const p = await tree.locate(i % 2 ? list[random(list.length)].number : random(tree.meta.points - 1) + 1);
    await tree.open(p);
    pool.push(p, ...tree.line(p).filter((q, k) => k && !random(9)));
  }
  for (const species of alike.away.keys()) {
    const p = await tree.locate(species);
    await tree.open(p);
    pool.push(p);
  }
  const beetles = await Promise.all(['Tribolium castaneum', 'Tribolium madens'].map(find));          // Ensembl has both, but in different sets, so there is no number. Random traces can miss this case
  for (let i = 0; i < 800; i++) {
    const picks = i ? [...new Set(Array.from({ length: 2 + random(4) }, () => pool[random(pool.length)]))].filter(p => p > 0) : beetles, view = picks.length > 1 && trace(tree, names, picks);
    for (const j of view ? meetings(view) : []) {
      const all = lines(app, j), flat = all.flat(), no = why => wrong.push([picks.map(p => names.title(p)).join(', '), why]);
      if (flat.length !== ends(j).filter(e => e.p !== j.p).length) no('a pick without a line');
      if (all.length < 2) {
        if (emptyBox(app, j)) no('a box for one line');
        continue;
      }
      const { pairs, gone, missing } = await findOut(app, j), html = tell(app, { head, pairs, gone, missing }), text = plain(html);
      for (const { p, ranges, own } of flat) {
        if (ranges[0][0] !== tree.number[p] || ranges.some(([a, b], k) => k && (a > ranges[k - 1][0] || b < ranges[k - 1][1])) || own < 1 || own > ranges.length) no('the branches around a pick');
        if (ranges.at(-1)[0] <= tree.number[j.p] || ranges.at(-1)[1] > tree.number[j.p] + tree.size[j.p]) no('a branch that holds both lines');
      }
      count.gone += gone.length;
      const without = new Set([...gone, ...missing].map(a => a.p)), rest = all.map(some => some.filter(a => !without.has(a.p))), expected = rest.reduce((n, some, k) => n + some.length * rest.slice(k + 1).flat().length, 0);
      if (pairs.length !== expected) no('not every pair');
      for (const { a, b, known } of pairs) {
        if (!known) {
          count.none++;
          continue;
        }
        const { low, high, own, pairs: some } = known, where = (x, { ranges, named }, its) => (named && list[x].title.startsWith(named)) || (its ? ranges.slice(0, its) : ranges.slice(-1)).some(([from, to]) => (list[x].number >= from && list[x].number < to) || (its && alike.away.get(from)?.includes(list[x].number)));
        count[own[0] && own[1] ? 'measured' : own[0] || own[1] ? 'half' : 'relatives']++;
        if (!some.length || low !== Math.min(...some.map(x => x.percent)) || high !== Math.max(...some.map(x => x.percent))) no('not the range of its pairs');
        if (some.some(({ x, y }) => !where(x, a, own[0] && a.own) || !where(y, b, own[1] && b.own))) no('a number of somebody else');
        if ((tree.isExtinct(a.p) && !own[0]) || (tree.isExtinct(b.p) && !own[1])) no('relatives stand in for what died out');
        if (!own[0] && !own[1] && some.length < ENOUGH !== /So it is a rough guide\./.test(text) && pairs.length === 1) no('a rough guide or not');
      }
      if (/undefined|NaN|null|\[object|\.\.|,,| ,|  /.test(text) || (html.match(/<(p|details|b|i|a|div|span|small|summary|h4)[ >]/g) || []).length !== (html.match(/<\/(p|details|b|i|a|div|span|small|summary|h4)>/g) || []).length) no(text);
      for (const at of html.matchAll(/--(?:at|to):(-?[\d.]+)%/g)) if (+at[1] < 0 || +at[1] > 100) no('outside the scale');
    }
  }
  assert.deepEqual(wrong.slice(0, 10), []);
  assert.ok(count.none > 0 && count.gone > 10 && [count.measured, count.half, count.relatives].every(n => n > 200), JSON.stringify(count));
});

test('without numbers the box says so, and the next try loads them', async () => {
  let broken = true, asked = 0;
  const shy = new Alike(async path => {
    asked++;
    if (broken && /alike\/\d/.test(path)) throw new Error('offline');
    return read(path);
  }, tree.meta.version), view = trace(tree, names, await Promise.all(['Homo sapiens', 'Gallus gallus'].map(find))), box = {};
  await fillBox(box, { ...app, alike: shy }, view);
  assert.equal(plain(box.innerHTML), 'How alike are their genes?\nThe numbers did not load. Check your connection, and then select this point again.');
  broken = false;
  await fillBox(box, { ...app, alike: shy }, view);
  assert.match(plain(box.innerHTML), /\nAbout 7\d% for human and chicken\n/);
  const before = asked;
  await fillBox(box, { ...app, alike: shy }, view);
  assert.equal(asked, before, 'the numbers are loaded once');
  // numbers of another tree would belong to other organisms
  await fillBox(box, { ...app, alike: new Alike(read, 'another') }, view);
  assert.match(plain(box.innerHTML), /The numbers did not load/);
});
