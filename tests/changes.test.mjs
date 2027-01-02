// Checks what the site tells about the changes on the large branches, such as jaws or feathers, against the real tree. Run with: node --test tests/changes.test.mjs
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Landmarks } from '../site/js/landmarks.js';
import { NameSearch, words } from '../site/js/search.js';
import { plain } from '../site/js/tours.js';
import { TreeData } from '../site/js/tree-data.js';
import { Names } from '../site/js/words.js';

globalThis.document = { addEventListener() {} };
const { Changes } = await import('../site/js/changes.js');
const read = path => readFile(new URL(`../site/data/${path}`, import.meta.url));
const tree = await new TreeData(read).start(), landmarks = await new Landmarks(read).start(tree.ranks), names = new Names(tree, landmarks), search = await new NameSearch(read, landmarks).start(tree.meta);
const changes = new Changes({ tree, names }, read), { changes: written, sources } = JSON.parse(await readFile(new URL('../pipeline/curated/changes.json', import.meta.url)));
await changes.load();

const LABELS = ['Why here', 'Oldest find', 'Not settled', 'Lost again'];
/** Every text with its sources: [where, text, keys]. */
const texts = written.flatMap(({ id, text, facts, too = [] }) => [[id, text], ...facts.map(([label, ...text]) => [`${id}, ${label}`, text]), ...too.map(({ on, text }) => [`${id}, ${on}`, text])].map(([where, [says, ...keys]]) => [where, says, keys]));

const points = new Map();
/** The point with exactly this address, such as "#Aves.o81461". Without its number, the best known point of that name. */
async function find(address) {
  if (points.has(address)) return points.get(address);
  const wanted = decodeURIComponent(address.slice(1)).replace(/\.\w+$/, '').replaceAll('_', ' '), { list } = await search.find(wanted, 60);
  for (const e of list.filter(e => words(e.name).join(' ') === words(wanted).join(' '))) {
    const p = await tree.locate(e.number);
    if (address.includes('.') && names.address(p) !== address) continue;
    await tree.open(p);
    points.set(address, p);
    return p;
  }
  return -1;
}
/** The line of an organism or a group, with everything loaded. */
const lineOf = async name => tree.line(await find(`#${name}`));
const idsOf = async name => changes.line(await find(`#${name}`)).map(({ change, name }) => (name === change.name ? change.id : name));

test('the website has the newest texts', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [fileURLToPath(new URL('../pipeline/changes.mjs', import.meta.url)), '--check']);
  assert.match(stdout, /up to date/);
});

test('every change is told completely and in the style of the site', () => {
  const wrong = [], used = new Set(texts.flatMap(([, , keys]) => keys));
  assert.equal(new Set(written.map(({ id }) => id)).size, written.length, 'no change is listed twice');
  for (const { id, name, short, facts, lost = [] } of written) {
    if (!/^[a-z]+$/.test(id) || !/^\p{Lu}[^.]+[^.\s]$/u.test(name) || [short, ...lost.map(([, words]) => words)].some(words => !/^\p{Lu}[^*[\]#;—–]+[^.\s]$/u.test(words))) wrong.push([id, 'name or short text']);
    if (facts[0][0] !== 'Why here' || facts.some(([label]) => !LABELS.includes(label)) || new Set(facts.map(([label]) => label)).size !== facts.length) wrong.push([id, 'labels']);
    if (lost.length && !facts.some(([label]) => label === 'Lost again')) wrong.push([id, 'tells nothing about where it was lost']);
  }
  for (const [where, text, keys] of texts) {
    const says = plain(text);
    if (!/^[\p{Lu}\d]/u.test(says) || !/[^.]\.$/.test(says) || /[*[\]#]|\s\s|[—–;]|"|'/.test(says)) wrong.push([where, 'style']);
    if (says.split(' ').length > 75) wrong.push([where, 'is long']);
    if (!keys.length || keys.some(key => !sources[key])) wrong.push([where, 'sources']);
  }
  assert.deepEqual(wrong, []);
  assert.deepEqual(Object.keys(sources).filter(key => !used.has(key)), [], 'every source is used');
});

test('every source is a published study or an entry of the Paleobiology Database, and none is TimeTree', async () => {
  for (const [key, [study, url]] of Object.entries(sources)) {
    if (key.startsWith('pbdb_')) assert.match(`${study} ${url}`, /^Paleobiology Database on \p{Lu}[\p{L} ]+ https:\/\/paleobiodb\.org\/classic\/basicTaxonInfo\?taxon_no=\d+$/u);
    else assert.match(`${study} ${url}`, /^[\p{L}’ -]+ (and [\p{L}’ -]+ )?(19|20)\d\d, [\p{L}&:, -]+ (\(summary only\) )?https:\/\/doi\.org\/10\.\d{4,}\/\S+$/u);
  }
  assert.equal(new Set(Object.values(sources).map(([, url]) => url)).size, Object.keys(sources).length, 'no study is listed twice');
  assert.doesNotMatch(String(await read('changes.json')), /timetree/i);
});

// What the texts say about the place of each change: these stand behind its mark, and these left the line before it.
const PLACES = {
  nucleus: [['Homo_sapiens', 'Helianthus_annuus', 'Agaricus_bisporus', 'Monocercomonoides'], ['Archaea', 'Cyanobacteria', 'Escherichia_coli']],
  mitochondria: [['Homo_sapiens', 'Helianthus_annuus', 'Agaricus_bisporus', 'Monocercomonoides'], ['Archaea', 'Cyanobacteria', 'Escherichia_coli']],
  oxygen: [['Gloeobacter'], ['Escherichia_coli', 'Archaea', 'Homo_sapiens']],
  chloroplasts: [['Glaucophyta', 'Rhodophyta', 'Bangiomorpha_pubescens', 'Helianthus_annuus'], ['Paulinella', 'Bacillariophyta', 'Phaeophyceae', 'Euglenophyceae', 'Homo_sapiens']],
  land: [['Bryophyta', 'Marchantiophyta', 'Anthocerotophyta', 'Helianthus_annuus'], ['Charophyceae', 'Coleochaetales', 'Rhodophyta']],
  vessels: [['Cooksonia.p391161', 'Rhynia', 'Lycopodiopsida', 'Helianthus_annuus'], ['Anthocerotophyta', 'Bryophyta', 'Marchantiophyta']],
  roots: [['Polypodiopsida', 'Psilotum', 'Helianthus_annuus'], ['Lycopodiopsida', 'Asteroxylon', 'Rhynia']],
  leaves: [['Elkinsia', 'Ginkgo_biloba', 'Helianthus_annuus'], ['Archaeopteris', 'Polypodiopsida', 'Lycopodiopsida']],
  seeds: [['Elkinsia', 'Ginkgo_biloba', 'Helianthus_annuus'], ['Progymnospermopsida', 'Polypodiopsida', 'Lycopodiopsida']],
  flowers: [['Helianthus_annuus', 'Zea_mays', 'Amborella_trichopoda'], ['Ginkgo_biloba', 'Elkinsia', 'Pinopsida']],
  threads: [['Mucoromycotina', 'Zoopagales', 'Saccharomyces_cerevisiae', 'Agaricus_bisporus'], ['Blastocladiales', 'Homo_sapiens']],
  mushrooms: [['Agaricus_bisporus', 'Gondwanagaricites_magnificus'], ['Dacrymycetes', 'Tremellomycetes', 'Saccharomyces_cerevisiae']],
  cells: [['Porifera', 'Charnia', 'Homo_sapiens'], ['Choanoflagellida', 'Fungi']],
  stinging: [['Hydra', 'Auroralumina_attenboroughii'], ['Ctenophora', 'Porifera', 'Homo_sapiens']],
  sides: [['Echinodermata', 'Drosophila_melanogaster', 'Homo_sapiens'], ['Cnidaria', 'Porifera', 'Ctenophora']],
  shells: [['Nautilus', 'Helix_pomatia', 'Polyplacophora', 'Solenogastres'], ['Kimberella', 'Lumbricus_terrestris']],
  joints: [['Trilobita', 'Araneae', 'Drosophila_melanogaster'], ['Anomalocaris', 'Onychophora', 'Tardigrada']],
  wings: [['Coleoptera', 'Odonata'], ['Zygentoma', 'Araneae']],
  pupa: [['Coleoptera', 'Drosophila_melanogaster'], ['Thysanoptera', 'Phthiraptera', 'Odonata']],
  silk: [['Araneae', 'Uraraneida'], ['Limulus_polyphemus', 'Scorpiones']],
  five: [['Asteroidea', 'Echinoidea'], ['Cincta', 'Edrioasteroidea', 'Helicocystis_moroccoensis', 'Homo_sapiens']],
  notochord: [['Tunicata', 'Cephalochordata', 'Homo_sapiens'], ['Echinodermata', 'Hemichordata']],
  backbone: [['Haikouichthys_ercaicunensis', 'Petromyzon_marinus', 'Hyperotreti', 'Homo_sapiens'], ['Tunicata', 'Cephalochordata']],
  jaws: [['Placodermi', 'Qianodus_duplicis', 'Carcharodon_carcharias', 'Homo_sapiens'], ['Petromyzon_marinus', 'Myxini']],
  lungs: [['Polypterus', 'Dipnoi', 'Latimeria', 'Homo_sapiens'], ['Carcharodon_carcharias', 'Bothriolepis']],
  bladder: [['Danio_rerio', 'Acipenseriformes', 'Lepisosteus'], ['Polypterus', 'Dipnoi', 'Homo_sapiens']],
  limbs: [['Latimeria', 'Neoceratodus_forsteri', 'Homo_sapiens'], ['Polypterus', 'Danio_rerio', 'Carcharodon_carcharias']],
  fingers: [['Acanthostega_gunnari', 'Ambystoma_mexicanum', 'Gymnophiona', 'Serpentes', 'Homo_sapiens'], ['Tiktaalik_roseae', 'Elpistostege_watsoni', 'Ichthyostega', 'Latimeria_chalumnae']],
  amnion: [['Chelonia_mydas', 'Gallus_gallus', 'Homo_sapiens', 'Mesosaurus_tenuidens'], ['Ambystoma_mexicanum', 'Acanthostega_gunnari']],
  turtles: [['Proganochelys', 'Proterochersis', 'Odontochelys_semitestacea', 'Chelonia_mydas'], ['Pappochelys_rosinae', 'Eunotosaurus_africanus', 'Gallus_gallus']],
  legless: [['Boa_constrictor', 'Ophiophagus_hannah'], ['Najash_rionegrina', 'Anguis_fragilis', 'Gymnophiona']],
  pterosaurs: [['Pteranodon', 'Rhamphorhynchus', 'Quetzalcoatlus'], ['Lagerpetidae', 'Gallus_gallus']],
  feathers: [['Gallus_gallus', 'Tyrannosaurus_rex', 'Archaeopteryx_lithographica'], ['Pterosauria', 'Triceratops_horridus', 'Dilophosaurus_wetherilli', 'Crocodylus_porosus']],
  flight: [['Archaeopteryx_lithographica', 'Gallus_gallus', 'Struthio_camelus'], ['Microraptor', 'Tyrannosaurus_rex', 'Pterosauria']],
  toothless: [['Gallus_gallus', 'Struthio_camelus'], ['Ichthyornis', 'Hesperornis', 'Archaeopteryx_lithographica']],
  hair: [['Ornithorhynchus_anatinus', 'Homo_sapiens', 'Castorocauda_lutrasimilis'], ['Kayentatherium_wellesi', 'Lystrosaurus', 'Gallus_gallus']],
  milk: [['Ornithorhynchus_anatinus', 'Homo_sapiens'], ['Kayentatherium_wellesi', 'Lystrosaurus', 'Castorocauda_lutrasimilis']],
  warm: [['Ornithorhynchus_anatinus', 'Homo_sapiens'], ['Morganucodon', 'Lystrosaurus', 'Gallus_gallus', 'Crocodylus_porosus']],
  birth: [['Metatheria', 'Homo_sapiens'], ['Monotremata', 'Multituberculata']],
  bats: [['Icaronycteris', 'Desmodus_rotundus'], ['Mus_musculus', 'Homo_sapiens']],
  whales: [['Basilosaurus', 'Dorudon', 'Balaenoptera_musculus', 'Delphinus_delphis'], ['Protocetidae', 'Ambulocetus_natans', 'Hippopotamus_amphibius']],
  hands: [['Lemur_catta', 'Archicebus_achilles', 'Homo_sapiens'], ['Plesiadapiformes', 'Mus_musculus']],
  upright: [['Ardipithecus', 'Australopithecus', 'Homo_sapiens'], ['Sahelanthropus_tchadensis', 'Pan_troglodytes']],
};
test('each change stands on the line where its text says', async () => {
  const wrong = [];
  for (const { id, at, also, lost, too } of changes.all.values()) {
    const behind = p => tree.line(p).some(q => tree.number[q] === at), [after, before] = PLACES[id];
    for (const name of [...after, ...before]) {
      const p = await find(`#${name}`);
      if (p < 0) wrong.push(`${name} is not in the tree`);
      else if (behind(p) !== after.includes(name)) wrong.push(`${id}: ${name}`);
    }
    for (const [number] of lost) if (!behind(await tree.locate(number))) wrong.push(`${id}: ${number} is not behind it`);
    const here = tree.line(await tree.locate(at));
    for (const number of also) {          // groups on the same line, before or after the mark
      const p = await tree.locate(number);
      if (!behind(p) && !here.includes(p)) wrong.push(`${id}: ${number} is not on its line`);
    }
    for (const [number] of too) if (behind(await tree.locate(number))) wrong.push(`${id}: ${number} is behind it`);
  }
  assert.deepEqual(wrong, []);
  assert.deepEqual(Object.keys(PLACES), [...changes.all.keys()]);
});

test('every link in the texts opens an organism or a group', async () => {
  const links = new Set(texts.flatMap(([, text]) => [...text.matchAll(/\]\((#[^)]+)\)/g)].map(m => m[1])));
  assert.ok(links.size > 15);
  for (const address of links) assert.ok(await find(address) > 0, address);
});

test('a line tells what changed on it, the oldest first', async () => {
  const inOrder = async (name, wanted) => assert.deepEqual((await idsOf(name)).filter(id => wanted.includes(id)), wanted, name);
  assert.deepEqual(await idsOf('Homo_sapiens'), ['nucleus', 'mitochondria', 'cells', 'sides', 'notochord', 'backbone', 'jaws', 'lungs', 'limbs', 'fingers', 'amnion', 'hair', 'milk', 'warm', 'birth', 'hands', 'upright']);
  await inOrder('Gallus_gallus', ['jaws', 'lungs', 'limbs', 'fingers', 'amnion', 'feathers', 'flight', 'warm', 'toothless']);
  assert.deepEqual(await idsOf('Helianthus_annuus'), ['nucleus', 'mitochondria', 'chloroplasts', 'land', 'vessels', 'roots', 'leaves', 'seeds', 'flowers']);
  await inOrder('Triceratops_horridus', ['jaws', 'fingers', 'amnion', 'Feathers?']);
  assert.ok(!(await idsOf('Homo_sapiens')).includes('feathers') && !(await idsOf('Petromyzon_marinus')).includes('jaws'));
  const says = async (name, id) => changes.line(await find(`#${name}`)).find(({ change }) => change.id === id).says;
  assert.equal(await says('Gymnophiona', 'fingers'), 'Caecilians lost their legs later');
  assert.equal(await says('Homo_sapiens', 'fingers'), 'Before, there were fins');
});

test('pages and cards tell about a change where people look for it', async () => {
  const parts = {}, card = async name => plain(changes.card(await find(`#${name}`)).replace(/<[^>]+>/g, ''));
  const page = async name => {
    const [part, html] = changes.page(await find(`#${name}`));
    parts[name] = part;
    return html;
  };
  const mammals = await page('Mammalia'), human = await page('Homo_sapiens'), pterosaurs = await page('Pterosauria'), bacteria = await page('Bacteria');
  assert.match(mammals, /^<h3>What changed on this branch<\/h3>/);
  assert.ok(['hair', 'milk'].every(id => mammals.includes(`data-about="${id}"`)) && !mammals.includes('data-about="jaws"'));
  assert.match(mammals, /Older than this group\./);
  assert.match(human, /^<h3>What changed on its line<\/h3>/);
  assert.ok(!human.includes('data-about'));
  assert.match(pterosaurs, /Feathers\?<\/h4>/);
  // a change inside the group, where people look for it
  const primates = await page('Primates'), insects = await page('Insecta');
  assert.match(primates, /data-about="hands".*?Newer than this group\. This change happened inside it, on the line <a [^>]+>shown here<\/a>\./);
  assert.match(insects, /data-about="wings".*?Newer than this group\./);
  assert.match(await card('Insecta'), /^New inside this group: wings of insects\. Nearly all insects belong to this branch\.$/);
  // a button in a list leads to the page where the text stands
  const triceratops = await page('Triceratops_horridus'), at = tree.number[await find('#Ornithischia')];
  assert.match(triceratops, new RegExp(`<button type="button" data-change="feathers" data-at="${at}">.*?Feathers\\?`));
  assert.match(await page('Ornithischia'), /data-about="feathers"><h4>.*?Feathers\?<\/h4>/);
  assert.equal(bacteria, '');
  await page('Felidae');
  assert.deepEqual(['Mammalia', 'Primates', 'Ornithischia', 'Homo_sapiens', 'Felidae'].map(name => parts[name]), ['changes', 'changes', 'changes', 'line', 'line'], 'texts about the group itself stand near the top, all else further down');
  assert.match(await card('Mammalia'), /^New on the line to this group or earlier: hair, milk and warm blood\.$/);
  assert.match(await card('Gnathostomata'), /^New on the line to this group: jaws\. Vertebrates had none before\.$/);
  assert.equal(await card('Bacteria'), '');
  // every text of these pages has its sources behind it
  for (const html of [mammals, pterosaurs]) for (const [, text] of html.matchAll(/<(?:p|dd)>(.*?)<\/(?:p|dd)>/gs)) assert.match(text, /<small class="from"><a href="https:/);
});
