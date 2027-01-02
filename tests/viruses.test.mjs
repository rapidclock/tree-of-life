// Checks the viruses: the list and its map, the hosts against the real tree, and the texts that were written by hand. Run with: node --test tests/viruses.test.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { text } from '../site/js/bytes.js';
import { Cards } from '../site/js/cards.js';
import { idOf, isVirus } from '../site/js/favorites.js';
import { Landmarks } from '../site/js/landmarks.js';
import { TreeData } from '../site/js/tree-data.js';
import { aboutBoth } from '../site/js/virus/about.js';
import { HOST, Viruses } from '../site/js/virus/data.js';
import { factsOf } from '../site/js/virus/facts.js';
import { VirusPages } from '../site/js/virus/page.js';
import { branchesOf, MOST_REALMS } from '../site/js/virus/paint.js';
import { Names } from '../site/js/words.js';

const read = path => readFile(new URL(`../site/data/${path}`, import.meta.url)), json = async path => JSON.parse(text.decode(await read(path)));
const tree = await new TreeData(read).start(), landmarks = await new Landmarks(read).start(tree.ranks), names = new Names(tree, landmarks);
const viruses = await new Viruses().start(read, tree.meta.version), hosts = await json('viruses/hosts.json'), texts = await json('viruses/texts.json');
const app = { tree, landmarks, names }, pages = new VirusPages(Object.assign(app, { cards: new Cards(app) }), viruses);
viruses.arrange(true);
const all = Array.from({ length: viruses.count }, (_, i) => viruses.species(i)), named = name => viruses.named(name) ?? assert.fail(`${name} is missing`);
const groups = [...viruses.realms, ...viruses.groups, ...viruses.families, ...viruses.subfamilies, ...viruses.genera];

/* ---------- the list and the map ---------- */

test('the hosts were worked out for this version of the tree, and for this list of viruses', () => {
  assert.equal(hosts.version, tree.meta.version, 'after every new build of the tree, run pipeline/virus_hosts.py');
  assert.equal(hosts.list, viruses.release, 'after every new list, run pipeline/virus_hosts.py');
  assert.equal(hosts.species, viruses.count);
});

test('the list is complete: every species has its names, its number at ICTV, and one place', () => {
  assert.ok(viruses.count > 17500);
  assert.equal(new Set(all.map(s => s.name)).size, viruses.count);
  assert.equal(new Set(all.map(s => s.id)).size, viruses.count);
  assert.deepEqual(all.filter(s => !/^ICTV\d+[A-Z]?$/.test(s.id) || !s.genus || !s.name.startsWith(s.genus.name || s.name[0])).map(s => `${s.name} ${s.id}`), []);
  assert.deepEqual(all.filter(s => !Number.isFinite(viruses.dx[s.i] + viruses.dy[s.i])).map(s => s.name), []);
  assert.equal(viruses.genera.reduce((n, g) => n + g.n, 0), viruses.count);
  assert.ok(viruses.realms.length <= MOST_REALMS);
  assert.equal(viruses.realms.filter(r => r.name).length, 10);
});

test('every group has exactly the species of its parts, and lies around them', () => {
  const wrong = [];
  for (const g of groups) {
    const [from, to] = viruses.range(g);
    if (to - from !== g.n) wrong.push(`${g.name || g.kind} has ${g.n} species, but its range has ${to - from}`);
    for (const part of [...g.groups ?? [], ...g.genera ?? []]) {
      const [a, b] = viruses.range(part);
      if (a < from || b > to) wrong.push(`${part.name} is outside of ${g.name}`);
    }
  }
  for (let i = 0; i < viruses.count; i++) {
    const g = viruses.genera[viruses.genusOf[i]];
    if (Math.hypot(viruses.dx[i] - g.dx, viruses.dy[i] - g.dy) > g.r + .02) wrong.push(`${viruses.species(i).name} is outside of its genus`);
  }
  for (const g of viruses.genera) if (Math.hypot(g.dx - g.family.dx, g.dy - g.family.dy) + g.r > g.family.r + .1) wrong.push(`${g.name} is outside of its family`);
  for (const f of viruses.families) if (Math.hypot(f.dx, f.dy) + f.r > f.realm.r + .1) wrong.push(`${f.name || f.genera[0].name} is outside of its island`);
  assert.deepEqual(wrong, []);
});

test('no star covers another one, and no island touches another one', () => {
  const seen = new Map(), close = [];
  for (let i = 0; i < viruses.count; i++) {
    const realm = viruses.genera[viruses.genusOf[i]].realm.i, x = viruses.dx[i], y = viruses.dy[i], [cx, cy] = [Math.round(x), Math.round(y)];
    for (let a = cx - 1; a <= cx + 1; a++) for (let b = cy - 1; b <= cy + 1; b++) for (const j of seen.get(`${realm} ${a} ${b}`) ?? []) if (Math.hypot(viruses.dx[j] - x, viruses.dy[j] - y) < .5) close.push(`${viruses.species(i).name}, ${viruses.species(j).name}`);
    const key = `${realm} ${cx} ${cy}`;
    seen.set(key, [...seen.get(key) ?? [], i]);
  }
  assert.deepEqual(close, []);
  for (const wide of [true, false]) {
    viruses.arrange(wide);
    const [w, h] = viruses.size;
    for (const a of viruses.realms) {
      assert.ok(Math.abs(a.x) + a.r < w / 2 + 1 && Math.abs(a.y) + a.r < h / 2 + 1, `${a.key} is outside of the map`);
      for (const b of viruses.realms) if (a.i < b.i) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r, `${a.key} and ${b.key} overlap`);
    }
  }
  viruses.arrange(true);
});

test('each branch leads from a group to one of its parts, and nothing leads from one realm to another', () => {
  const branches = branchesOf(viruses), reached = new Set(branches.map(b => b.child));
  assert.deepEqual(branches.filter(({ curve }) => !curve.every(Number.isFinite)), []);
  assert.deepEqual([...viruses.groups, ...viruses.families].filter(g => g.name && g.parent.name && !reached.has(g) && viruses.rootOf(g).some((v, i) => Math.abs(v - viruses.rootOf(g.parent)[i]) > .1)).map(g => g.name), []);
  const line = viruses.lineage(viruses.species(named('Lyssavirus rabies').i)).map(g => g.name);
  assert.deepEqual(line, ['Riboviria', 'Orthornavirae', 'Negarnaviricota', 'Haploviricotina', 'Monjiviricetes', 'Mononegavirales', 'Rhabdoviridae', 'Alpharhabdovirinae', 'Lyssavirus', 'Lyssavirus rabies']);
});

/* ---------- the hosts ---------- */

/** The numbers on the tree that belong to a group. */
async function inside(number) {
  const p = await tree.locate(number);
  return [number, number + tree.size[p]];
}

test('hosts stand in the right part of the tree', async () => {
  const wrong = [], spans = {}, { NameSearch } = await import('../site/js/search.js'), search = await new NameSearch(read, landmarks).start(tree.meta);
  for (const name of ['Bacteria', 'Archaea', 'Metazoa', 'Fungi', 'Chloroplastida', 'Vertebrata']) spans[name] = await inside((await search.find(name, 20)).list.find(e => e.name === name).number);
  const isIn = (host, ...groups) => groups.some(g => host.number >= spans[g][0] && host.number < spans[g][1]);
  // what the official list says about a virus that lives in only one kind of host, and where its recorded hosts are on the tree
  const kinds = { bacteria: ['Bacteria'], archaea: ['Archaea'], vertebrates: ['Vertebrata'], plants: ['Chloroplastida'], fungi: ['Fungi'], invertebrates: ['Metazoa'] };
  let checked = 0;
  for (const s of all) for (const { host, source } of viruses.links[s.i]) {
    if (host.number < 0 || !kinds[s.origin]) continue;
    checked++;
    if (!isIn(host, ...kinds[s.origin])) wrong.push(`${s.name} (${s.origin}): ${host.name}${source === 'vhdb' ? '' : ', on a written page'}`);
  }
  assert.ok(checked > 8000, `${checked} pairs`);
  assert.deepEqual(wrong, []);
});

test('known hosts are where they belong, also if the tree calls them something else', async () => {
  const on = async name => {
    const host = viruses.hosts.find(h => h.name === name) ?? assert.fail(`${name} has no virus`);
    if (host.number < 0) return { host, name: '', line: [] };
    const p = await tree.locate(host.number);
    return { host, name: names.about(p).name || names.about(p).nearly[0]?.name || '', line: tree.line(p).flatMap(q => (tree.named[q] ? [names.about(q).name, ...names.about(q).also.map(g => g.name), ...names.about(q).nearly.map(g => g.name)] : [])) };
  };
  for (const [name, group] of [['Homo sapiens', 'Hominidae'], ['Gallus gallus', 'Aves'], ['Apis mellifera', 'Apidae'], ['Aedes aegypti', 'Culicidae'], ['Solanum lycopersicum', 'Solanaceae'], ['Nicotiana tabacum', 'Solanaceae'], ['Oryza sativa', 'Poaceae'],
    ['Malus domestica', 'Rosaceae'], ['Culex pipiens', 'Culicidae'], ['Saccharomyces cerevisiae', 'Fungi'], ['Canis lupus familiaris', 'Canidae']]) {
    const { line, host } = await on(name);
    assert.ok(line.includes(group), `${name} is not in ${group}, but in ${line.slice(-4).join(', ')}`);
    assert.equal(host.how, 0, name);
  }
  // NCBI has joined the numbers of some groups with those of others. A number alone would lead to the wrong place
  for (const [name, called] of [['Malus', 'Malus'], ['Phalaenopsis', 'Phalaenopsis'], ['Klebsiella', 'Klebsiella'], ['Abutilon', 'Abutilon'], ['Ensifer meliloti', 'Ensifer meliloti'], ['Saccharolobus islandicus', 'Sulfolobus islandicus']]) {
    const { name: found, host } = await on(name);
    assert.ok(found === called || host.how & HOST.scattered, `${name} leads to ${found}`);
  }
  const { host } = await on('Escherichia coli');
  assert.ok(host.how & HOST.scattered, 'E. coli is not one single branch');
  assert.ok(viruses.of(host.number, 1, 'Escherichia coli').found.size > 500);
  assert.ok(viruses.of((await on('Homo sapiens')).host.number, 1).found.size > 300);
});

test('the numbers in the texts are the ones in the data', () => {
  const { species, hosts: many, placed } = viruses.recorded;
  assert.ok(species > 11000 && species < viruses.count);
  assert.ok(placed > many * .97, `${placed} of ${many} hosts are on the tree`);
  assert.equal(hosts.links.split('\n').length, viruses.count);
  for (const h of viruses.hosts) {
    assert.ok(h.name && h.id > 0 && h.how < 8, h.name);
    assert.ok(!(h.how & HOST.genus) || h.genus, `${h.name}: only its genus is on the tree, but it has no name`);
    assert.ok(!(h.how & HOST.group) || h.rank !== 'species', h.name);
  }
});

/* ---------- what was written by hand ---------- */

const statements = [
  ...texts.pages.flatMap(p => [...p.text.map(([says, from]) => ({ where: p.name, says, from })), ...p.facts.map(([label, says, from]) => ({ where: `${p.name}, ${label}`, says, from: from.length ? from : ['ictv'] }))]),
  ...Object.entries(texts.groups).flatMap(([name, g]) => (g.shares ?? []).map(([says, from]) => ({ where: name, says, from }))),
];

test('every statement names its sources, and every source is used', () => {
  const used = new Set(['ictv', 'vhdb', ...statements.flatMap(s => s.from), ...texts.pages.flatMap(p => p.hosts.map(h => h[3]))]);
  assert.deepEqual(statements.filter(s => !s.from.length || s.from.some(id => !texts.sources[id])).map(s => s.where), []);
  assert.deepEqual([...used].filter(id => !texts.sources[id]), []);
  assert.deepEqual(Object.keys(texts.sources).filter(id => !used.has(id) && !/koonin24|krupovic21/.test(id)), []);
  assert.deepEqual(Object.values(texts.sources).filter(([name, url]) => !name || !/^https:\/\/[\w.-]+\/\S+$/.test(url)), []);
  assert.equal(new Set(Object.values(texts.sources).map(([, url]) => url)).size, Object.keys(texts.sources).length, 'two names for one source');
});

test('the texts are about viruses and groups of this list, and their hosts are in the data', () => {
  assert.equal(viruses.pages.size, texts.pages.length);
  assert.ok(!viruses.pages.has(undefined), 'a page belongs to no species');
  assert.deepEqual(Object.keys(texts.groups).filter(name => name !== 'No realm' && !viruses.named(name)), []);
  const wrong = [];
  for (const p of texts.pages) for (const [name, id, how, source] of p.hosts) {
    const host = viruses.hosts.find(h => h.id === id);
    if (host?.name !== name || !['', 'carries', 'maybe'].includes(how) || !texts.sources[source]) wrong.push(`${p.name}: ${name}`);
  }
  assert.deepEqual(wrong, []);
});

test('the texts are whole sentences, and nothing in them is left over from writing', () => {
  const plain = [...statements.map(s => [s.where, s.says]), ...Object.entries(texts.groups).filter(([, g]) => g.says).map(([name, g]) => [name, g.says]), ...texts.pages.filter(p => p.hostNote).map(p => [p.name, p.hostNote]), ...texts.pages.filter(p => p.picture).map(p => [p.name, p.picture.shows])];
  assert.deepEqual(plain.filter(([, says]) => !/[.!?)]$/.test(says) || !/^["“A-Z0-9]/.test(says) || / {2}|—|–|\bTODO\b|mockup|undefined/.test(says)), []);
  for (const [name, { short }] of Object.entries(texts.groups)) if (short) assert.ok(short.length < 48 && !short.endsWith('.'), `${name}: ${short}`);
});

test('a drawing that is to scale has the size that its page gives, or the middle of a range', () => {
  for (const { name, shape: [kind, ...sizes], unsized, facts } of texts.pages.filter(page => page.shape)) {
    if (unsized || !sizes[0]) continue;
    const said = facts.find(([about]) => about === 'Shape and size')?.[1] ?? '', given = [...said.replaceAll(',', '').matchAll(/(\d+)(?: to (\d+))?/g)].map(([, from, to = from]) => (Number(from) + Number(to)) / 2);
    for (const size of sizes.slice(0, kind === 'tailed' ? 3 : 2)) assert.ok(given.includes(size), `${name}: ${size} nanometers, but the page says: ${said}`);
  }
});

test('every picture names its author and its license, and is there', () => {
  const faces = new Set(), file = name => existsSync(new URL(`../site/img/viruses/${name}.jpg`, import.meta.url));
  for (const { name, picture } of texts.pages.filter(p => p.picture)) {
    assert.ok(file(picture.file), `${name}: ${picture.file}.jpg is missing`);
    assert.ok(picture.author && picture.license && picture.shows, name);
    assert.ok(/^https:\/\/\S+$/.test(picture.page), name);
    assert.ok(picture.terms || /public domain/i.test(picture.license), `${name}: a license without its text`);
    assert.ok(!faces.has(picture.face) && picture.face < 30, `${name}: two viruses have the same small picture`);
    faces.add(picture.face);
  }
  assert.ok(file('faces'));
  assert.ok(faces.size > 15);
});

/* ---------- how it is put into words ---------- */

test('people find viruses by everyday names, short names and groups', () => {
  const first = question => viruses.find(question)[0], title = question => first(question)?.title ?? first(question)?.name;
  for (const [question, answer] of [['flu', 'Influenza A virus'], ['rabies', 'Rabies virus'], ['hiv', 'HIV-1'], ['covid', 'SARS-CoV-2'], ['TMV', 'Tobacco mosaic virus'], ['ebola', 'Ebola virus'], ['Riboviria', 'Riboviria'], ['coronaviridae', 'Coronaviridae'], ['Lyssavirus', 'Lyssavirus'], ['smallpox', 'Smallpox virus'], ['measles', 'Measles virus']]) assert.equal(title(question), answer, question);
  assert.deepEqual(viruses.find('lion'), viruses.find('lion').filter(f => !f.strong), 'an animal is not taken for a virus');
  assert.deepEqual(viruses.find('x'), []);
  assert.deepEqual(viruses.find('zzzzzz'), []);
});

test('every address leads back to its virus or group', () => {
  const wrong = [];
  for (const thing of [...groups.filter(g => g.name || g.kind === 'realm'), ...all]) {
    const name = viruses.address(thing).replace(/^#virus(es)?\//, ''), back = viruses.known.size && (thing.kind === 'species' ? (thing.i % 40 ? thing : viruses.named(name)) : viruses.named(name));
    // a group that is the only one in a larger group can have the same name as that
    if (back !== thing && back?.name !== thing.name) wrong.push(name);
  }
  assert.deepEqual(wrong, []);
  for (const broken of ['', '%E0%A4%A', 'Nothing_like_this']) assert.equal(viruses.named(broken), null);
});

test('a favorite leads back to its virus, also if the virus or its number changes', () => {
  const wrong = [];
  for (const s of all) {
    const { at, name, science, italic, color } = viruses.favorite(s);
    if (!isVirus(at) || idOf(at) !== s.id || viruses.named(at.slice(6)) !== s || science !== s.name || !name || italic !== (name === science) || !/^#\w{6}$/.test(color)) wrong.push(at);
  }
  assert.deepEqual(wrong, []);
  const rabies = named('Lyssavirus rabies');
  assert.deepEqual(viruses.favorite(rabies), { at: 'virus/Lyssavirus_rabies.ICTV19710311', name: 'Rabies virus', science: 'Lyssavirus rabies', italic: false, color: rabies.realm.color });
  assert.equal(viruses.withId('ICTV19710311'), rabies);
  assert.equal(viruses.named('A_former_name.ICTV19710311'), rabies, 'the number counts, and not the name');
  assert.equal(viruses.named('Measles.ICTV19710311'), rabies);
  assert.equal(viruses.named('Lyssavirus_rabies.ICTV1'), rabies, 'without the number, the name is enough');
  for (const gone of ['A_former_name.ICTV1', '.ICTV19710311', 'ICTV19710311', '%E0%A4%A.ICTV1']) assert.equal(viruses.named(gone), null, gone);
  assert.equal(viruses.withId(rabies.name), null);
});

/** Every name of a group on the map, in the order in which map.json has their numbers. */
const namesOn = ({ realms, groups, families, subfamilies, genera }) => [
  ...realms.flatMap(([name, , , , , also]) => [name.replace('?', ''), ...also.map(([, n]) => n)]), ...groups.flatMap(([names]) => names.map(([, n]) => n)),
  ...families.flatMap(([name, , , , , , , also]) => [name, ...also.map(([, n]) => n)]), ...subfamilies, ...genera.map(([name]) => name)].filter(Boolean);
/** What the website has after ICTV has published another list. `change` works on the map, and on the number of each name. */
async function afterwards(change) {
  const map = await json('viruses/map.json'), before = map.numbers.split(' '), numbers = new Map(namesOn(map).map((name, i) => [name, before[i]]));
  change(map, numbers);
  if (map.numbers) map.numbers = namesOn(map).map(name => numbers.get(name) ?? assert.fail(`${name} has no number`)).join(' ');
  const bytes = new TextEncoder().encode(JSON.stringify(map));
  return new VirusPages(app, await new Viruses().start(path => (path === 'viruses/map.json' ? bytes : read(path)), tree.meta.version));
}
/** A group as it is saved under one of its names. */
const kept = name => viruses.favorite(named(name), named(name).taxa.find(t => t.name === name).id);
/** What the list of favorites says about it: its name, the lines below, the warning, and which group or virus it opens. `after`: the pages with another official list. */
function told(f, after = pages) {
  const { at, name, notes = [], warning } = after.saved(f), thing = after.viruses.named(at.replace(/^\w+\//, ''));
  assert.equal(at, f.at, 'its address stays, so it can still be moved and removed');
  return [name, notes.join(', '), warning ?? '', thing && (thing.title ?? (thing.name || 'No realm yet'))];
}

test('every group can be saved, and its number at ICTV leads back to it', async () => {
  const wrong = [], ids = new Set(all.map(s => s.id));
  for (const g of groups) {
    if (`${g.taxa.map(t => t.name)}` !== `${viruses.namesOf(g).filter(Boolean)}`) wrong.push(`${g.name}: ${g.taxa.map(t => t.name)}`);
    for (const { rank, name, id } of g.taxa) {
      const { at, ...rest } = viruses.favorite(g, id);
      if (!/^ICTV\d+$/.test(id) || ids.has(id)) wrong.push(`${name} has the number ${id}`);
      if (at !== `viruses/${name}.${id}` || !isVirus(at) || idOf(at) !== id || viruses.withId(id) !== g || viruses.named(at.slice(8)) !== g || viruses.named(`A_former_name.${id}`) !== g) wrong.push(at);
      if (rest.name !== name || rest.science !== name || rest.italic !== (rank === 'genus') || !/^#\w{6}$/.test(rest.color)) wrong.push(rest);
      ids.add(id);
    }
    const own = viruses.favorite(g);
    if (g.name ? own.name !== g.name : g.kind !== 'realm' && own) wrong.push(own);
  }
  assert.deepEqual(wrong.slice(0, 20), []);
  const { numbers } = await json('viruses/map.json');
  assert.equal(numbers.split(' ').length, groups.flatMap(g => g.taxa).length, 'no number is left over');
  // one of each rank, and the last genus on the map. If one number were missing, all those after it would be wrong
  const known = { Riboviria: 'ICTV201857095', Orthornavirae: 'ICTV201907198', Pisuviricota: 'ICTV201907209', Haploviricotina: 'ICTV20186019', Pisoniviricetes: 'ICTV201907210', Nidovirales: 'ICTV19960002', Cornidovirineae: 'ICTV20186105', Coronaviridae: 'ICTV19750006', Orthocoronavirinae: 'ICTV20090624', Betacoronavirus: 'ICTV20091082', Dinodnavirus: 'ICTV20115372' };
  for (const [name, id] of Object.entries(known)) assert.equal(named(name).taxa.find(t => t.name === name).id, id, name);
  assert.deepEqual(viruses.favorite(named('Coronaviridae')), { at: 'viruses/Coronaviridae.ICTV19750006', name: 'Coronaviridae', science: 'Coronaviridae', italic: false, color: named('Riboviria').color });
});

test('a saved group keeps the name under which it was saved, also where the map shows several groups as one', () => {
  // these have the same members, so they are one group on the map
  const herpes = named('Herpesvirales');
  assert.deepEqual(herpes.taxa.map(t => `${t.rank} ${t.name}`), ['phylum Peploviricota', 'class Herviviricetes', 'order Herpesvirales']);
  assert.deepEqual(['Peploviricota', 'Herviviricetes', 'Herpesvirales'].map(name => told(kept(name))), [
    ['Peploviricota', 'Phylum of viruses', '', 'Herpesvirales'], ['Herviviricetes', 'Class of viruses', '', 'Herpesvirales'], ['Herpesvirales', 'Order of viruses', '', 'Herpesvirales']]);
  // viruses without a realm are no group of the list, so they have no number
  const loose = viruses.realms.find(r => !r.name), saved = viruses.favorite(loose);
  assert.deepEqual(saved, { at: 'viruses/No_realm', name: 'No realm yet', science: '', italic: false, color: loose.color });
  assert.deepEqual(told(saved), ['No realm yet', 'Viruses without a realm', '', 'No realm yet']);
});

test('after a new official list, whoever saved a group or a virus finds it again, or reads what happened to it', async () => {
  // what ICTV really changed in March 2026: new names, and a subfamily that was split
  const before = (name, id) => ({ at: `viruses/${name}.${id}`, name, science: name, italic: false, color: '#6ea8ff' });
  assert.deepEqual(told(before('Monodnaviria', 'ICTV201907161')), ['Floreoviria', 'Realm of viruses, Saved as Monodnaviria', '', 'Floreoviria']);
  assert.deepEqual(told(before('Hepacivirus', 'ICTV19910116')), ['Orthohepacivirus', 'Genus of viruses, Saved as Hepacivirus', '', 'Orthohepacivirus']);
  assert.deepEqual(told(before('Hamaparvovirinae', 'ICTV201907324')), ['Hamaparvovirinae', '', 'No longer in the official list', null]);
  const phage = { ...viruses.favorite(named('Arseivirus communis')), at: 'virus/Junduvirus_communis.ICTV202113484', science: 'Junduvirus communis' };
  assert.deepEqual([told(phage), pages.saved(phage).science], [[phage.name, '', '', phage.name], 'Arseivirus communis']);

  // and a list that we made up, with everything that can happen
  const after = await afterwards((map, numbers) => {
    const family = name => map.families.find(f => f[0] === name), rename = (at, name, number) => {
      numbers.set(name, number ?? numbers.get(at[0]));
      at[0] = name;
    };
    family('Coronaviridae')[7][0][0] = 4;                          // the suborder with the same members is an order now
    rename(family('Coronaviridae'), 'Novoviridae');                // the family has another name
    numbers.set('Filoviridae', '209900001');                       // split, and one part keeps the name
    rename(family('Flaviviridae'), 'Aliusviridae', '209900002');   // split, and no part keeps the name
    rename(map.realms.at(-1), 'Ultimaviria', '209900003');         // the last viruses without a realm get one
    map.species = map.species.replace('ICTV19710311', 'ICTV209900004');          // rabies, a species: split, and one part keeps the name
    // the class of the herpesviruses gets a second order, so the map shows the class and the order as two groups
    const i = map.groups.findIndex(([names]) => names.at(-1)[1] === 'Herpesvirales'), [names, , realm, x, y] = map.groups[i];
    map.groups.push([[names.pop()], i, realm, x, y]);
    for (const f of map.families) if (f[6] === i && f[0] !== 'Malacoherpesviridae') f[6] = map.groups.length - 1;
  });
  assert.deepEqual(['Coronaviridae', 'Cornidovirineae', 'Filoviridae', 'Flaviviridae', 'Peploviricota', 'Herviviricetes', 'Herpesvirales', 'Poxviridae', 'Lyssavirus'].map(name => told(kept(name), after)), [
    ['Novoviridae', 'Family of viruses, Saved as Coronaviridae', '', 'Novoviridae'],
    ['Cornidovirineae', 'Order of viruses', '', 'Novoviridae'],
    ['Filoviridae', 'Family of viruses', 'Split or joined with another since you saved it', 'Filoviridae'],
    ['Flaviviridae', '', 'No longer in the official list', null],
    ['Peploviricota', 'Phylum of viruses', '', 'Herviviricetes'],
    ['Herviviricetes', 'Class of viruses', '', 'Herviviricetes'],
    ['Herpesvirales', 'Order of viruses', '', 'Herpesvirales'],
    ['Poxviridae', 'Family of viruses', '', 'Poxviridae'],
    ['Lyssavirus', 'Genus of viruses', '', 'Lyssavirus']]);
  assert.deepEqual(told(viruses.favorite(viruses.realms.at(-1)), after), ['No realm yet', '', 'No longer in the official list', null]);
  assert.deepEqual(['Lyssavirus rabies', 'Orthoflavivirus zikaense'].map(name => told(viruses.favorite(named(name)), after)), [['Rabies virus', '', 'Split or joined with another since you saved it', 'Rabies virus'], ['Zika virus', '', '', 'Zika virus']]);
});

test('while the browser still has the list from before the numbers, groups cannot be saved yet, and saved ones are not called changed', async () => {
  const old = await afterwards(map => delete map.numbers), { viruses: then } = old;
  assert.ok(then.everyGroup.every(g => !g.taxa.length && (g.kind === 'realm' && !g.name || !then.favorite(g))));
  assert.deepEqual(told(kept('Coronaviridae'), old), ['Coronaviridae', '', '', 'Coronaviridae']);
  assert.deepEqual(told(viruses.favorite(named('Lyssavirus rabies')), old), ['Rabies virus', '', '', 'Rabies virus']);
});

test('every page and every card can be written, and nothing in them is missing', () => {
  const broken = /undefined|null|NaN|\[object|\{loose\}|<(a|b|dd|h2|h3|li|span)\b[^>]*>\s*<\/\1>/, wrong = [];
  for (const s of all) {
    const html = pages.page(s);
    if (broken.test(html)) wrong.push(`${s.name}: ${broken.exec(html)[0]}`);
  }
  for (const g of [null, ...groups.filter(g => g.name || g.kind === 'realm')]) {
    const { pill, title, html } = pages.card(g), { material, samples } = g ? factsOf(viruses, g) : { material: [], samples: 0 };
    if (!pill || !title || broken.test(html)) wrong.push(`card of ${g?.name}: ${broken.exec(html)?.[0]}`);
    if (g && (samples > g.n || material.some(([, n]) => n > g.n))) wrong.push(`${g.name} has more of something than species`);
  }
  assert.deepEqual(wrong.slice(0, 20), []);
  const about = aboutBoth(viruses, '<div class="top"><h2>About</h2></div><p>The tree</p>');
  assert.ok(!broken.test(about));
  assert.match(about, /<div role="tabpanel" id="about-tree"[^>]*><p>The tree<\/p><\/div>/);
});

test('a host is described by what the record and the tree really say', () => {
  const place = h => pages.placeOf(h).replace(/<[^>]+>/g, '');
  assert.equal(place({ number: -1, how: 0 }), 'Not on the tree');
  assert.equal(place({ number: 5, how: 0 }), '');
  assert.equal(place({ number: 5, how: HOST.genus, genus: 'Felis' }), 'Only its genus, Felis, is on the tree');
  assert.equal(place({ number: 5, how: HOST.genus | HOST.scattered, genus: 'Felis' }), 'Only its genus, Felis, is on the tree, and not as one single branch');
  assert.equal(place({ number: 5, how: HOST.group | HOST.scattered }), 'The record names only this group · Not one single branch on the tree');
  assert.equal(place({ number: 5, how: 0, onTree: 'Sulfolobus islandicus' }), 'On the tree: Sulfolobus islandicus');
});

test('hosts of another version of the tree keep their names, but lead nowhere', async () => {
  const other = await new Viruses().start(read, 'another');
  assert.ok(other.hosts.every(h => h.number === -1));
  assert.equal(other.links.filter(l => l.length).length, viruses.links.filter(l => l.length).length);
  const lines = async path => (path.endsWith('hosts.json') ? Buffer.from(JSON.stringify({ ...hosts, species: 3 })) : read(path));
  await assert.rejects(new Viruses().start(lines, tree.meta.version), /another list/);
});
