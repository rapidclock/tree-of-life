// Checks what the search box understands: names from everyday life, misspelled words, diseases and viruses, and in which order the answers stand. Run with: node --test tests/search.test.mjs
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { arrange } from '../site/js/answers.js';
import { Landmarks } from '../site/js/landmarks.js';
import { NameSearch, single, words } from '../site/js/search.js';
import { Viruses } from '../site/js/virus/data.js';

const read = path => readFile(new URL(`../site/data/${path}`, import.meta.url)), json = async path => JSON.parse(await read(path));
const meta = await json('meta.json'), landmarks = await new Landmarks(read).start(meta.ranks), search = await new NameSearch(read, landmarks).start(meta), lists = await new Viruses().start(read, meta.version), { words: table } = await json('everyday.json');
await search.warm();
/** As virus/side.js does it. */
const viruses = { on: false, find: question => lists.find(question, 4), meant: question => lists.meant(question), named: async name => {
  const thing = lists.named(name);
  return thing && { ...thing, thing };
} };

/** What the box shows, in short: headings as [text], sentences as “text”, names as they are, and offered diseases with a ?. */
async function box(question, side = viruses) {
  const { pieces } = await arrange(question, await search.find(question, 40, true), search, side), name = e => (e.word ? `${e.as}?` : e.name);
  return pieces.flatMap(({ head, note, about, e }) => (head ? [`[${head}]`] : note ? [`(${note})`] : about ? about.flatMap(({ says, rows, names: far, note }) => [...says ? [`“${says}”`] : [], ...rows.map(name), ...note ? [`(${[...far, note].join(', ')})`] : []]) : [name(e)]));
}
const names = pieces => pieces.filter(p => !/^[[“(]|\?$/.test(p));

test('names, diseases and misspelled words lead to what was meant', async () => {
  const wrong = [];
  for (const [question, name] of Object.entries({
    // names
    dog: 'Canis lupus familiaris', 'T rex': 'Tyrannosaurus rex', lion: 'Panthera leo', 'the lion': 'Panthera leo', seagull: 'Laridae', rooster: 'Gallus gallus', zucchini: 'Cucurbita pepo', 'kiwi bird': 'Apteryx', 'pine tree': 'Pinus', 'palm trees': 'Arecaceae', 'tomato plant': 'Solanum lycopersicum', 'snake plant': 'Dracaena trifasciata', thrush: 'Turdidae', 'black panther': 'Panthera pardus', aurochs: 'Bos primigenius',
    // misspelled names
    tyranosaurus: 'Tyrannosaurus', 'T rexx': 'Tyrannosaurus rex', elefant: 'Elephantidae', girafe: 'Giraffa', hipopotamus: 'Hippopotamus amphibius', chimpanze: 'Pan troglodytes', octapus: 'Octopoda', gorila: 'Gorilla', cameleon: 'Chamaeleonidae', segull: 'Laridae',
    'polar baer': 'Ursus maritimus', 'great wite shark': 'Carcharodon carcharias', stegasaurus: 'Stegosaurus', tarmigan: 'Lagopus muta', homosapiens: 'Homo sapiens', 'jelly fish': 'Scyphozoa', 'cat fish': 'Siluriformes', rino: 'Rhinocerotidae', cofee: 'Coffea',
    'goldn eagles': 'Aquila chrysaetos', 'russels vipers': 'Daboia russelii', 'portugese man-of-war': 'Physalia physalis', 'empire penguin': 'Aptenodytes forsteri', 'giant barracuda': 'Sphyraena barracuda', 'painting turtle': 'Chrysemys picta', 'Quercus suberosa': 'Quercus suber', 'European bittern': 'Botaurus stellaris',
    felids: 'Felidae', tyrannosaurids: 'Tyrannosauridae', mycobacteria: 'Mycobacterium', egale: 'Aquila chrysaetos',
    // one of a kind or several, also if the plural is unusual
    titmouse: 'Paridae', dormouse: 'Gliridae', magpie: 'Pica', magpies: 'Pica', mantises: 'Mantodea', dingoes: 'Canis lupus dingo', 'sweet potatoes': 'Ipomoea batatas', flamingoes: 'Phoenicopterus',
    kiwis: 'Apteryx', frangipanis: 'Plumeria', gnus: 'Connochaetes', emus: 'Dromaius novaehollandiae',
    // a part of an organism, or what comes from it
    'maple leaf': 'Acer', 'oak tree leaves': 'Quercus', 'ginger root': 'Zingiber officinale', 'rose bush': 'Rosa', 'apple blossom': 'Malus domestica', 'dinosaur bones': 'Dinosauria', 'shark teeth': 'Selachii', 'castor oil': 'Ricinus communis', 'tea tree oil': 'Melaleuca alternifolia',
    'wheat flour': 'Triticum aestivum', 'monkey nut': 'Arachis hypogaea', 'bear berry': 'Arctostaphylos uva-ursi', 'crane berry': 'Vaccinium', 'pine martin': 'Martes martes', 'grey tree frog': 'Dryophytes versicolor',
    // names that were picked by hand
    'praying mantis': 'Mantis religiosa', gnu: 'Connochaetes', cobra: 'Naja', ibis: 'Threskiornithidae', 'death cap': 'Amanita phalloides', 'pitcher plant': 'Nepenthes', fern: 'Polypodiopsida', marsupial: 'Metatheria', 'hermit crab': 'Paguroidea',
    // the thing itself before a group that is named after it, and a word that only a list has is not corrected ("nut")
    butterfly: 'Papilionoidea', grass: 'Poaceae', mahogany: 'Swietenia', fox: 'Vulpes vulpes', potto: 'Perodicticus potto', newt: 'Salamandridae', brick: 'Agrochola circellaris',
    // everyday words
    dolphin: 'Delphinidae', mangroves: 'Rhizophora', popcorn: 'Zea mays', peppercorns: 'Piper nigrum', 'lily pads': 'Nymphaeaceae', seabird: 'Laridae', flatfish: 'Pleuronectiformes', 'lightning bug': 'Lampyridae', 'sea lilies': 'Crinoidea',
    // diseases, also misspelled, and in a question
    tetanus: 'Clostridium tetani', tettanus: 'Clostridium tetani', tetnus: 'Clostridium tetani', lockjaw: 'Clostridium tetani', 'what causes tetanus': 'Clostridium tetani', 'tetanus bacteria': 'Clostridium tetani', malaria: 'Plasmodium falciparum', malria: 'Plasmodium falciparum',
    colera: 'Vibrio cholerae', 'lime disease': 'Borrelia burgdorferi', typoid: 'Salmonella enterica subsp. enterica serovar Typhi', gonorhea: 'Neisseria gonorrhoeae', rabbies: 'Lyssavirus rabies', measels: 'Morbillivirus hominis', 'chicken pox': 'Varicellovirus humanalpha3', 'the flu': 'Alphainfluenzavirus influenzae', H5N1: 'Alphainfluenzavirus influenzae',
    // viruses
    'corona virus': 'Betacoronavirus pandemicum', 'flu virus': 'Alphainfluenzavirus influenzae', 'hiv virus': 'Lentivirus humimdef1', norovrius: 'Norovirus', 'tobaco mosaic': 'Tobamovirus tabaci', 'papiloma virus': 'Alphapapillomavirus 9', 'epstein barr virus': 'Lymphocryptovirus humangamma4', coxsackie: 'Enterovirus betacoxsackie',
  })) {
    const found = names(await box(question));
    if (found[0] !== name) wrong.push([question, name, found.slice(0, 4)]);
  }
  assert.deepEqual(wrong, []);
});

test('a corrected spelling is never shown as if it had been typed', async () => {
  assert.equal((await box('tettanus'))[0], '[Did you mean “tetanus”?]');
  assert.equal((await box('rabbies'))[0], '[Did you mean “rabies”?]');
  assert.equal((await box('elefant'))[0], '[Did you mean “elephant”?]');
  assert.equal((await box('norovrius'))[0], '[Did you mean “norovirus”?]');
  assert.equal((await box('lime disease'))[0], '[Did you mean “Lyme disease”?]');
  assert.equal((await box('invertebrates'))[0], '“Invertebrates are all animals without a backbone. They are not one group. These are three large groups of them.”', 'and not “Did you mean vertebrates?”');
  // as the names are written
  assert.equal((await box('russels viper'))[0], '[Did you mean “Russell\'s viper”?]');
  assert.equal((await box('empire penguin'))[0], '[Did you mean “emperor penguin”?]');
  assert.equal((await box('Quercus suberosa'))[0], '[Did you mean “Quercus suber”?]');
  for (const question of ['dog', 'lion', 'tetanus', 'measles', 'hiv', 'corona virus', 'retrovirus', 'phage', 'coxsackie', 'H5N1', 'HTLV', 'quokka', 'pine tree', 'Clostridium tetani']) assert.ok(!(await box(question)).some(p => p.startsWith('[Did')), question);
});

test('names that are spelled right are not corrected', async () => {
  const wrong = [];
  let asked = 0;
  for (let i = 0; i < landmarks.all.length; i += 61) for (const name of [landmarks.all[i].name, landmarks.all[i].common[0]]) {
    if (!name) continue;
    asked++;
    if ((await search.find(name, 3)).near) wrong.push(name);
  }
  assert.ok(asked > 150);
  assert.deepEqual(wrong, []);
});

test('every disease and everyday word is found by all its names, and what it names exists', async () => {
  const wrong = [], taken = new Map();
  for (const { word, also = [], find = [], disease, parts } of table) {
    for (const { says, on = [], viruses: vs = [], source, page } of parts) {
      for (const name of on) if ((await search.named(name))?.name !== name) wrong.push(`${word}: ${name} is not on the tree`);
      for (const name of vs) if (lists.named(name)?.name !== name) wrong.push(`${word}: ${name} is not in the list of viruses`);
      if (says ? !/^[“A-Z].*[.”]$/.test(says) : disease || !on.length) wrong.push(`${word}: ${says}`);
      if (disease && !source) wrong.push(`${word} has no source`);
      if (source && !/^https?:\/\/[^\s"<>]+$/.test(page)) wrong.push(`${word}: ${page}`);
    }
    for (const name of [word, ...also, ...find]) {
      const same = words(name).map(single).join(' '), { list, near } = await search.find(name, 40, true);
      if (taken.has(same)) wrong.push(`${name} stands at ${taken.get(same)} and at ${word}`);
      taken.set(same, word);
      if (near || !list.slice(0, 4).some(e => e.word === word && e.whole)) wrong.push(`${name} does not lead to ${word}`);
    }
  }
  assert.deepEqual(wrong, []);
  assert.ok(table.filter(w => w.disease).length > 200);
});

test('a disease is explained, and never shown as the name of an organism', async () => {
  assert.deepEqual((await box('tetanus')).slice(0, 3), ['“Tetanus is a disease caused by this bacterium.”', 'Clostridium tetani', '[Other names that fit]']);
  assert.match((await box('lockjaw'))[0], /^““Lockjaw” is another name for tetanus\. Tetanus is a disease/);
  const malaria = await box('malaria');
  assert.deepEqual(malaria.slice(1, 8), ['Plasmodium falciparum', 'Plasmodium vivax', 'Plasmodium malariae', 'Plasmodium ovale', 'Plasmodium knowlesi', '“It spreads through the bites of some mosquitoes of this genus.”', 'Anopheles']);
  assert.match((await box('diabetes'))[0], /^“Diabetes is not an infection/);
  // the birds are better known than the disease with the same name
  const thrush = await box('thrush');
  assert.deepEqual([thrush[0], thrush[1]], ['Turdidae', 'Turdus']);
  assert.match(thrush[2], /^“Thrush, the disease/);
  // one of the names of an organism without a word about it
  assert.deepEqual(await box('seagull'), ['Laridae']);
});

test('of a disease that is not yet typed in full, only the name is offered', async () => {
  const tetan = await box('tetan'), fever = await box('fever'), polar = await box('pol'), flu = await box('flu');
  assert.ok(tetan.includes('tetanus?') && !tetan.some(p => p.startsWith('“')));
  // the fungus is called chestnut blight itself
  const blight = await box('blight');
  assert.ok(blight.includes('potato blight?') && blight.includes('Cryphonectria parasitica') && !blight.includes('chestnut blight?'));
  assert.ok(fever.includes('scarlet fever?') && fever.filter(p => p.endsWith('?')).length <= 8);
  assert.equal(polar[0], 'Ursus maritimus');
  assert.ok(!flu.includes('bird flu?'), 'its virus stands there already');
});

test('a word that only says what kind of thing is meant is left out, and the box says so', async () => {
  assert.deepEqual((await box('pine tree')).slice(0, 2), ['[Names with “pine”]', 'Pinus']);
  assert.equal((await box('kiwi bird'))[0], '[Names with “kiwi”]');
  for (const question of ['tree frog', 'snake plant', 'tiger fish', 'tree of heaven', 'water bug', 'white flower']) assert.ok(!(await box(question)).some(p => p.startsWith('[Names with')), question);
});

test('a part of an organism is left out too, if the rest is much better known', async () => {
  assert.deepEqual((await box('maple leaf')).slice(0, 2), ['[Names with “maple”]', 'Acer']);
  assert.deepEqual((await box('oak tree leaves')).slice(0, 2), ['[Names with “oak”]', 'Quercus']);
  for (const question of ['bear berry', 'cat fish', 'dog fish', 'goose bery']) assert.match((await box(question))[0], /^\[Did you mean “[a-z]+”\?\]$/, `${question} is one word`);
  for (const question of ['orange peel mushroom', 'butterfly bush', 'brazil nut', 'curry leaf']) assert.ok(!(await box(question)).some(p => p.startsWith('[Names with')), question);
});

test('if no name has all the words, the box shows names with a part of them, and says so', async () => {
  assert.deepEqual((await box('Nile hippopotamus')).slice(0, 2), ['[Names with “hippopotamus”]', 'Hippopotamus amphibius']);
  assert.deepEqual((await box('Iranian crocodyle')).slice(0, 2), ['[Names with “crocodile”]', 'Crocodylidae']);
  assert.deepEqual((await box('measles rash')).slice(0, 3), ['[Names with “measles”]', '“Measles is a disease caused by this virus.”', 'Morbillivirus hominis']);
  // a species that has another genus on this tree
  const lamprey = await box('Petromyzon zanandreai');
  assert.ok(lamprey.includes('[Names with “Petromyzon”]') && lamprey.includes('[Names with “zanandreai”]'), lamprey.join());
  assert.equal((await box('Lethenteron zanandreai'))[0], 'Lampetra zanandreai', 'an older name of it is enough');
  // most of the letters are those of a cobra, but a bear is no cobra
  assert.ok(!(await box('black and white bear')).includes('Naja melanoleuca'));
  // scientific names keep their capital, also if only a part of them fits
  assert.ok((await box('petromyzon fluviatilis')).includes('[Names with “Petromyzon”]'));
  // viruses that fit are enough
  assert.ok(!(await box('tobacco mosaic')).some(p => p.startsWith('[Names with')));
});

test('viruses come first if the question is about one, and never in the list of the trace', async () => {
  const measles = await box('measles'), corona = await box('corona virus'), dog = await box('dog'), parvo = await box('parvovirus');
  assert.deepEqual(measles.slice(0, 2), ['“Measles is a disease caused by this virus.”', 'Morbillivirus hominis']);
  assert.equal(measles.filter(p => p === 'Morbillivirus hominis').length, 1);
  assert.ok(corona.indexOf('[Viruses]') >= 0 && !corona.includes('[On the tree]'));
  assert.ok(dog.indexOf('[Viruses]') > 3);
  assert.deepEqual([parvo[0], parvo.some(p => p.startsWith('[Or') || p.startsWith('[Did'))], ['[Viruses]', false]);
  assert.match((await box('virus'))[0], /^\(Viruses are not on this tree\. They have a map of their own\./);
  const alone = await box('measles', null);
  assert.deepEqual(alone.slice(0, 2), ['“Measles is a disease caused by this virus.”', '(Morbillivirus hominis, Viruses are not on this tree.)']);
  assert.ok(!alone.includes('Morbillivirus hominis'));
  // only organisms can be chosen there
  assert.ok((await box('hepatitis')).length > 5 && (await box('hepatitis', null)).length === 2);
  assert.ok((await box('diabet')).includes('diabetes?') && !(await box('diabet', null)).length);
  assert.match((await box('norovirus', null))[0], /^\(Viruses are not on this tree\. They have a map of their own\./);
  // and at the map of the viruses nobody has to be told where it is
  assert.deepEqual((await box('virus', { ...viruses, on: true }))[0], 'Alphainfluenzavirus influenzae');
});

test('the two files of the search fit the tree and its names', async () => {
  // both stop with a message that says what to run
  await Promise.all(['everyday', 'spelling'].map(step => promisify(execFile)(process.execPath, [fileURLToPath(new URL(`../pipeline/${step}.mjs`, import.meta.url)), '--check'])));
});

test('nothing is found for nonsense, and one letter is not enough', async () => {
  assert.deepEqual(await box('qqqqzzzz'), []);
  assert.deepEqual(await box('t'), []);
  assert.equal((await search.find('t')).short, true);
});

test('the best-known names come first', async () => {
  const wrong = [];
  for (const [question, ...first] of [['whale', 'Cetacea'], ['cat', 'Felis catus'], ['eagle', 'Aquila chrysaetos'], ['rose', 'Rosa'], ['mouse', 'Mus musculus', 'Mus'], ['horse', 'Equus caballus'], ['apple', 'Malus domestica', 'Malus'], ['oak', 'Quercus'], ['penguin', 'Spheniscidae', 'Sphenisciformes']]) {
    const found = names(await box(question));
    if (!first.includes(found[0])) wrong.push([question, found.slice(0, 4)]);
  }
  assert.deepEqual(wrong, []);
  // wide groups are named after a few of their members, and these come first: "Kangaroos, koala, possums and relatives"
  for (const [question, first, wide] of [['possum', 'Phalangeridae', 'Diprotodontia'], ['hawk', 'Buteo', 'Accipitriformes'], ['cobra', 'Naja', 'Elapidae']]) {
    const found = names(await box(question));
    assert.ok(found[0] === first && found.indexOf(wide) > 0, `${question}: ${found.slice(0, 4)}`);
  }
  // "Hawks and eagles" lists two things, "Blue-and-yellow macaw" does not
  assert.notEqual(names(await box('blue'))[0], 'Ara ararauna');
});
