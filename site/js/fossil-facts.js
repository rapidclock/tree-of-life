// What fossils tell about extinct organisms (made by pipeline/extinct.py and pipeline/studies.py), put into words.

import { lengths, weight, weights } from './units.js';
import { capital, listed, number } from './words.js';

/* ---------- where the remains were buried ---------- */

const BURIED = {
  reef: 'reefs', shallow: 'the floor of shallow seas', shelf: 'the sea floor away from the shore', deep: 'the floor of deep water', edge: 'the edge of the sea, such as a lagoon or bay', coast: 'coasts', sea: 'the sea floor', delta: 'river deltas',
  river: 'river beds or floodplains', freshwater: 'rivers or lakes', lake: 'lakes', swamp: 'swamps', cave: 'caves or cracks in the rock', wind: 'wind-blown sand or dust', ice: 'ground left behind by glaciers', tar: 'tar seeps', spring: 'springs',
  land: 'places on land', amber: 'amber, the hardened resin of ancient trees', copal: 'copal, hardened tree resin that is younger than amber',
};

/** "most:river,lake" as "Mostly river beds and floodplains. Also lakes". There are three places at most. */
export function buried(value) {
  const most = value.startsWith('most:'), [first, ...others] = value.slice(most ? 5 : 0).split(',').map(code => BURIED[code]);
  return `${most ? 'Mostly ' : ''}${most ? first : capital(first)}${others.length ? `. Also ${others.join(others[0].includes(',') ? ', and ' : ' and ')}` : ''}`;
}

/** "Hell Creek;Lance;+" as "Hell Creek, Lance and others". */
const layers = value => listed(value.split(';').map(name => (name === '+' ? 'others' : name)));

/* ---------- the fossil that the name belongs to ---------- */

const TYPE = {
  '': 'A fossil', shell: 'A shell', 'whole shell': 'A whole shell', 'partial shell': 'Part of a shell', valve: 'One half of a shell (valve)', carapace: 'A shell (carapace)', test: 'A shell (test)',
  exoskeleton: 'An outer skeleton (exoskeleton)', 'cephalon/head': 'A head', cranidium: 'The middle part of a head shield (cranidium)', cephalothorax: 'The front part of a body (cephalothorax)', thorax: 'The middle part of a body (thorax)', abdomen: 'The hind part of a body (abdomen)',
  pygidium: 'A tail shield (pygidium)', appendages: 'Legs or other limbs (appendages)', nymph: 'A young animal (nymph)', larva: 'A larva', pupa: 'A pupa', forewing: 'A front wing', hindwing: 'A hind wing', wing: 'A wing', tegmen: 'A front wing (tegmen)', elytra: 'Wing cases (elytra)',
  skeleton: 'A skeleton', 'partial skeleton': 'Part of a skeleton', 'complete skeleton': 'A complete skeleton', 'nearly complete skeleton': 'A nearly complete skeleton', 'skull and partial skeleton': 'A skull and part of the skeleton', postcrania: 'Bones other than the skull',
  skull: 'A skull', 'partial skull': 'Part of a skull', 'nearly complete skull': 'A nearly complete skull', mandible: 'A lower jaw', maxilla: 'An upper jaw', tooth: 'A tooth', teeth: 'Teeth', vertebrae: 'Bones of the spine (vertebrae)', 'limb element': 'A limb bone', 'limb elements': 'Limb bones',
  humerus: 'An upper arm bone (humerus)', ulna: 'A lower arm bone (ulna)', radius: 'A lower arm bone (radius)', carpometacarpus: 'A hand bone of a wing (carpometacarpus)', femur: 'A thigh bone (femur)', tibia: 'A shin bone (tibia)', tibiotarsus: 'A shin bone (tibiotarsus)',
  tarsometatarsus: 'A foot bone (tarsometatarsus)', coracoid: 'A shoulder bone (coracoid)', scapula: 'A shoulder blade (scapula)', osteoderm: 'A bony plate of the skin (osteoderm)', 'dermal scale': 'A scale', claw: 'A claw', otolith: 'An ear stone (otolith)', egg: 'An egg', footprint: 'A footprint',
  calyx: 'A cup (calyx)', 'stem ossicles': 'Pieces of a stem', leaf: 'A leaf', wood: 'Wood', 'seed/fruit': 'A seed or fruit', flower: 'A flower', stem: 'A stem', root: 'A root', cuticle: 'The skin of a leaf (cuticle)', 'multi organs': 'Several parts of a plant',
  pollen: 'A pollen grain', spore: 'A spore', megaspore: 'A large spore (megaspore)', microspore: 'A small spore (microspore)',
};
const THE = /^(U\.S\.|United |Netherlands|Philippines|Bahamas|Dominican Republic|Isle |Democratic |Republic |French Southern|Palestinian|Caribbean )|Islands$/;
const COUNTRY = { CD: 'Democratic Republic of the Congo', CG: 'Republic of the Congo', HK: 'Hong Kong, China', SJ: 'Svalbard', MM: 'Myanmar' };

function country(code) {
  const name = COUNTRY[code] || new Intl.DisplayNames(['en'], { type: 'region' }).of(code).replace(' & ', ' and ');
  return name === code ? '' : name;
}

/** "partial skull|Wyoming|US" as "Part of a skull from Wyoming, United States". */
export function type(value) {
  const [what, region, code] = value.split('|'), [, part, resin] = /^(.*?) ?(in amber|in copal)?$/.exec(what), baltic = code === 'BALTIC', land = code && !baltic ? country(code) : '';
  const place = baltic ? ' in Baltic amber, from the region around the Baltic Sea' : `${resin ? ` ${resin}` : ''}${land ? ` from ${region ? `${region}, ${land}` : `${THE.test(land) ? 'the ' : ''}${land}`}` : ''}`;
  return `${TYPE[part]}${place}. The scientific name belongs to this fossil`;
}

/* ---------- measured fossils ---------- */

const PART = {
  skull: 'skull', femur: 'thigh bone (femur)', humerus: 'upper arm bone (humerus)', tibia: 'shin bone (tibia)', tibiotarsus: 'shin bone (tibiotarsus)', tarsometatarsus: 'foot bone (tarsometatarsus)', ulna: 'lower arm bone (ulna)', radius: 'lower arm bone (radius)',
  scapula: 'shoulder blade (scapula)', carapace: 'shell (carapace)', skeleton: 'skeleton', otolith: 'ear stone (otolith)', body: 'body', forewing: 'front wing', hindwing: 'hind wing', wing: 'wing', elytron: 'wing case (elytron)', tegmen: 'front wing (tegmen)',
  hemelytron: 'front wing (hemelytron)', shell: 'shell', cephalon: 'head shield (cephalon)', pygidium: 'tail shield (pygidium)', test: 'shell (test)', calyx: 'cup (calyx)', zooid: 'one animal of the colony (zooid)', leaf: 'leaf', pollen: 'pollen grain', spore: 'spore',
  m1: 'first lower molar (m1)', m2: 'second lower molar (m2)', m3: 'third lower molar (m3)', p4: 'last lower premolar (p4)', M1: 'first upper molar (M1)', M2: 'second upper molar (M2)', M3: 'third upper molar (M3)', P4: 'last upper premolar (P4)',
};
const WAY = { l: 'long', w: 'wide', h: 'high', d: 'across' };

/** "skull.l:1355-1394x2;femur.l:1273-1314x5" as "Skull 1.36 to 1.39 m (4.4 to 4.6 ft) long, 2 measured. Thigh bone …". */
export function sizes(value) {
  return value.split(';').map(one => {
    const [, part, way, low, high = low, many, mean] = /^(\w+)\.(\w):([\d.]+)(?:-([\d.]+))?x(\d+)(~?)$/.exec(one);
    return `${capital(PART[part])} ${lengths(+low, +high)} ${WAY[way]}${mean && low === high ? ' on average' : ''}, ${number(+many)} measured${mean && low !== high ? ', some only as an average' : ''}`;
  }).join('. ');
}

/* ---------- food, movement and way of life ---------- */

const EATEN = {
  leaves: 'Mostly leaves of trees, bushes and herbs', mostlyleaves: 'Mostly leaves, twigs or fruit, and little grass', grass: 'Mostly grass', freshgrass: 'Mostly fresh grass', leavesgrass: 'Leaves and grass', fruit: 'Mostly fruit',
  fruitseeds: 'Mostly fruit, seeds and tree sap', seeds: 'Mostly seeds', roots: 'Mostly roots', bark: 'Mostly bark', plants: 'Plants', both: 'Plants and animals', mostlyplants: 'Plants and animals, mostly plants', mostlyanimals: 'Plants and animals, mostly animals',
  mostlyinsects: 'Plants and animals, mostly insects', animals: 'Other animals', mostlymeat: 'Mostly meat', onlymeat: 'Almost only meat', meatbone: 'Meat and bones', fish: 'Mostly fish', shells: 'Mostly animals with hard shells', soft: 'Mostly soft animals without a backbone',
  small: 'Animals without a backbone, such as insects', ants: 'Ants and termites',
};
const EVIDENCE = {
  stomach: 'a preserved stomach', bolus: 'food stuck in its teeth', dung: 'fossil dung', wear: 'the wear on its teeth', isotopes: 'chemical traces in its remains', shape: 'the shape of its skull and teeth',
};
const MOVED = {
  fly: 'Could fly', glide: 'Glided from tree to tree', swim: 'Swam, and lived in the water', water: 'Lived both on land and in water', trees: 'Lived in trees', climb: 'Climbed well, but also lived on the ground', hang: 'Lived in trees and hung below the branches', dig: 'Lived on the ground and dug in it',
  under: 'Dug, and lived mostly underground', ground: 'Lived on the ground', run: 'Lived on the ground and was built for running', heavy: 'Lived on the ground and had heavy legs like pillars, as elephants do', jump: 'Moved on the ground by jumping', knuckles: 'Walked on its knuckles',
  twolegs: 'Walked on two legs',
};
// Food as the Paleobiology Database names it. `grass` and `sieve` are ours, for mammals that graze and for backboned animals that filter the water.
const PLANTS = { frugivore: ['fruit'], granivore: ['seeds'], folivore: ['leaves'], browser: ['leaves', 'twigs'], grass: ['grass'], nectarivore: ['nectar'] };
const ANIMALS = { insectivore: 'insects', piscivore: 'fish', microcarnivore: 'tiny animals', durophage: 'animals with hard shells' };
const OTHER = {
  grazer: 'algae or plants that it grazed', detritivore: 'remains of dead plants and animals', 'deposit feeder': 'food in mud and sand', 'suspension feeder': 'small pieces of food floating in the water', sieve: 'small animals strained from the water', coprophage: 'dung',
  parasite: 'other living things, as a parasite', photoautotroph: 'its own food, made with sunlight', photosymbiotic: 'food made with sunlight by tiny partners inside it', chemosymbiotic: 'food made from chemicals by tiny partners inside it',
};

/** "insectivore,carnivore" as "Insects and other animals". */
export function meal(value) {
  const kinds = value.split(','), both = kinds.includes('omnivore'), plants = [...new Set(kinds.flatMap(k => PLANTS[k] || []))], animals = kinds.flatMap(k => ANIMALS[k] || []);
  if (both || kinds.includes('herbivore')) plants.push(plants.length ? 'other plants' : 'plants');
  if (both || kinds.includes('carnivore')) animals.push(animals.length || !plants.length ? 'other animals' : 'animals');
  const rest = kinds.filter(k => OTHER[k] && !(k === 'grazer' && (both || kinds.includes('herbivore')))).map(k => OTHER[k]);
  return capital([listed([...plants, ...animals]), ...rest].filter(Boolean).join('; '));
}

const WAY_OF_LIFE = {
  stay: floor => `Stayed in one place on ${floor}`, sit: floor => `Lived on ${floor}. It could move, but mostly stayed in one place`, move: floor => `Lived on ${floor} and moved about`, bury: floor => `Lived buried in ${floor}`, half: floor => `Lived partly buried in ${floor}`,
  drill: () => 'Lived in holes that it drilled into rock, shells or wood', near: floor => `Lived close to ${floor}, swimming or resting on it`, bottom: floor => `Lived on ${floor} or close to it`, swim: () => 'Swam freely in the water', drift: () => 'Drifted in the water',
};

/* ---------- weight ---------- */

const FROM = {
  legs: 'the size of its leg bones', height: 'its height at the shoulder', bones: 'the size of its bones or teeth', teeth: 'the size of its teeth', skull: 'the size of its skull or jaw', model: 'a model of its body',
};

/** Estimated weights: "6e+06/height", a range "2.9e+05-3.49e+05/legs2" of two animals, or the lowest and the highest of two sources. */
export function estimate(value, other) {
  const [range, how] = value.split('/'), [low, high = low] = range.split('-').map(Number), many = +/\d*$/.exec(how)[0], from = FROM[how.replace(/\d+$/, '')];
  if (other) return `Estimates differ: ${weights(low, +other.split('/')[0])}`;
  if (many) return `About ${low === high ? weight(low, 2) : weights(low, high)}${many > 1 ? ` for ${many} measured animals` : ''}, worked out from the thickness of ${many > 1 ? 'their' : 'its'} leg bones. In living animals, this method is off by about 25% on average`;
  return `About ${weight(low, 2)}, ${from ? `worked out from ${from}` : 'as estimated in a study'}`;
}

/* ---------- rows ---------- */

// Each adds rows that only extinct organisms have, by row(label, says, ...keys). `v`: key -> value.

export function body(v, row) {
  if (v.weighs) row('Weight', estimate(v.weighs, v.weighs2), ...(v.weighs2 ? ['weighs', 'weighs2'] : ['weighs']));
  if (v.size) row('Measured fossils', sizes(v.size), 'size');
}

const ofGroup = group => (group ? `. The source says this for its whole group, ${group}` : '');
const AT_SEA = /^(most:)?((reef|shallow|shelf|deep|edge|coast|sea)(,|$))+$/;

export function life(v, row) {
  if (v.eaten) {
    const [what, known] = v.eaten.split(':');
    row('Food', `${EATEN[what]}${known ? `. Known from ${listed(known.split(',').map(code => EVIDENCE[code]))}` : ''}`, 'eaten');
  } else if (v.ate) {
    const [what, group] = v.ate.split('/');
    row('Food', `${meal(what)}${ofGroup(group)}`, 'ate');
  }
  if (v.moved) row('Movement', MOVED[v.moved], 'moved');
  if (v.flew) row('Flight', { no: 'Could not fly', weakly: 'Could fly only weakly, for short distances' }[v.flew], 'flew');
  if (v.way) {
    const [how, group] = v.way.split('/'), sea = /^[bs]+(\/|$)/.test(v.lived || v.env) || AT_SEA.test(v.buried);
    row('Way of life', `${WAY_OF_LIFE[how](sea ? 'the sea floor' : 'the bottom of the water')}${ofGroup(group)}`, 'way');
  }
}

export function rock(v, row) {
  if (v.lived && !v.moved) {
    const [where, group] = v.lived.split('/'), said = Object.entries({ l: 'on land', f: 'in fresh water', b: 'in brackish water', s: 'in the sea' }).filter(([code]) => where.includes(code)).map(([, words]) => words);
    row('Home', `${capital(listed(said))}${ofGroup(group)}`, 'lived');
  }
  if (v.buried) row('Remains buried in', buried(v.buried), 'buried');
  if (v.layers) row('Rock formations', layers(v.layers), 'layers');
  if (v.type) row('Type specimen', type(v.type), 'type');
}
