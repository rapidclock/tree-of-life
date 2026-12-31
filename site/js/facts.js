// The facts that are kept on the site (site/data/facts, made by pipeline/facts.py) and how they are put into words.

import { text, unzip } from './bytes.js';
import { listed, number } from './words.js';

/* ---------- reading ---------- */

export class Facts {
  constructor(read, version) {
    this.read = read;
    this.version = version;
    this.files = new Map();
  }

  /** What belongs to all of them: { sources, areas, uses }. */
  about() {
    this.head ||= this.read('facts.json').then(bytes => {
      const head = JSON.parse(text.decode(bytes));
      if (head.version !== this.version) throw new Error('The facts belong to another version of the tree.');
      return head;
    });
    return this.head;
  }

  /** The facts of the point in this row of this tree file, as { key: { value, source } }. */
  async of(file, row) {
    if (!this.files.has(file)) {
      if (this.files.size > 40) this.files.clear();
      this.files.set(file, this.read(`facts/${file}.bin`).then(unzip).then(bytes => new Map(text.decode(bytes).split('\n').filter(Boolean).map(line => {
        const at = line.indexOf('\t');
        return [+line.slice(0, at), line.slice(at + 1)];
      }))));
      this.files.get(file).catch(() => this.files.delete(file));
    }
    const line = (await this.files.get(file)).get(row), out = {};
    for (const part of line ? line.split('\t') : []) {
      const at = part.indexOf('=');
      out[part.slice(0, at)] = { source: part[at + 1], value: part.slice(at + 2) };
    }
    return out;
  }
}

/* ---------- numbers with units ---------- */

const round = (x, digits = 3) => number(+x.toPrecision(digits));

/** Grams as "149 kg (328 lb)". */
export function weight(g) {
  if (g >= 1e6) return `${round(g / 1e6)} metric tons (${round(g / 907185)} US tons)`;
  if (g >= 1000) return `${round(g / 1000)} kg (${round(g / 453.592, g < 10000 ? 2 : 3)} lb)`;
  if (g >= 1) return `${round(g)} g (${round(g / 28.3495, 2)} oz)`;
  return `${round(g * 1000)} mg`;
}

/** Millimeters as "2.17 m (7.1 ft)". */
export function length(mm) {
  if (mm >= 1000) return `${round(mm / 1000)} m (${round(mm / 304.8, mm < 3048 ? 2 : 3)} ft)`;
  if (mm >= 10) return `${round(mm / 10)} cm (${round(mm / 25.4, 2)} in)`;
  return `${round(mm)} mm`;
}

const meters = m => `${number(m)} m (${number(Math.round(m * 3.28084))} ft)`;
/** Two lengths in millimeters, "48-62", as "4.8 to 6.2 cm (1.9 to 2.4 in)". */
const wings = value => {
  const [a, b = a] = value.split('-').map(Number), both = (unit, digits) => [...new Set([a, b].map(mm => round(mm / unit, digits)))].join(' to ');
  return `${both(10, 3)} cm (${both(25.4, 2)} in)`;
};

/** Days as "109 days (about 3.6 months)". */
function days(n) {
  const whole = n >= 10 ? Math.round(n) : +n.toPrecision(2);
  return `${number(whole)} ${whole === 1 ? 'day' : 'days'}${n >= 700 ? ` (about ${round(n / 365.25, 2)} years)` : n >= 75 ? ` (about ${round(n / 30.44, 2)} months)` : ''}`;
}

/* ---------- words ---------- */

const FOOD = {
  inv: 'animals without a backbone, such as insects, worms, shellfish or krill', warm: 'mammals and birds', cold: 'reptiles and amphibians', fish: 'fish', vert: 'animals with a backbone', dead: 'dead animals and scraps',
  fruit: 'fruit', nectar: 'nectar, pollen or sap', seed: 'seeds, grains and nuts', plant: 'leaves, roots and other parts of plants',
};

/** Shares of the diet in percent, largest first: "Mostly fish. Also …". Small shares are only estimates, so they are not named one by one. */
function diet(value) {
  const parts = value.split(',').map(x => [x.replace(/\d+$/, ''), +/\d+$/.exec(x)[0]]).map(([what, share]) => [FOOD[what], share]);
  const [first, most] = parts[0], main = parts.filter(([, share]) => share >= 20).map(([what]) => what);
  if (most >= 90) return `Almost only ${first}`;
  if (most >= 60) return `Mostly ${first}${main.length > 1 ? `. Also ${main.slice(1).join('; ')}` : ''}`;
  if (main.length < 2) return 'Many kinds of food';
  return `A mix, mainly: ${main.join('; ')}`;
}

const EATS = { animals: 'Other animals', both: 'Animals and plants', plants: 'Plants' };
const FEEDS = {
  hunt: 'Hunts other animals, which can also be small ones such as insects and worms', graze: 'Grazes on water plants and algae', plankton: 'Picks plankton out of the water', filter: 'Filters food, such as plankton, out of the water',
  browse: 'Nibbles food off the sea floor and other surfaces', parasite: 'Lives on or in other animals, and feeds on them', clean: 'Picks parasites off other animals', dead: 'Eats dead animals',
};
const ACTIVE = { d: 'by day', n: 'at night', t: 'at dawn and dusk' };
const HOME = {
  forest: 'Forest', shrubland: 'Shrubland', woodland: 'Open woodland', grassland: 'Grassland', wetland: 'Wetlands', marine: 'The sea', rock: 'Rocky places', 'human modified': 'Places changed by people, such as farms and towns',
  coastal: 'Coasts', riverine: 'Rivers and their banks', desert: 'Desert',
};
const MOVES = {
  upriver: 'At least some of them live in the sea and swim up rivers to breed', downriver: 'At least some of them live in fresh water and swim to the sea to breed', bothwaters: 'At least some of them move between fresh water and the sea, but not to breed',
  river: 'At least some of them travel within fresh water', sea: 'At least some of them travel within the sea',
};
const WATER = { f: 'fresh water', b: 'brackish water', s: 'the sea' };
const ZONE = {
  floor: 'on or near the bottom', deepfloor: 'near the bottom of the deep sea', near: 'near the bottom and in the water above it', reef: 'around reefs', deep: 'in the open water of the deep sea', open: 'in open water',
  coast: 'in open water near coasts', ocean: 'in open water far from coasts', fixed: 'attached to one spot',
};
const BIRTH = { eggs: 'Lays eggs', live: 'Gives birth to live young', direct: 'Lays eggs that hatch as small copies of the adults, without tadpoles or larvae', larva: 'Lays eggs that hatch into larvae, such as tadpoles' };
const LONG = {
  long: x => `Up to ${x} long`, svl: x => `Up to ${x} long, without the tail`, shell: x => `Shell up to ${x} long`, standard: x => `Up to ${x} long, without the tail fin`, fork: x => `Up to ${x} long, to the fork of the tail fin`,
  wide: x => `Up to ${x} wide`, mantle: x => `Main part of the body (the mantle) up to ${x} long, without the arms`, carapace: x => `Shell (carapace) up to ${x} long`, carapacewide: x => `Shell (carapace) up to ${x} wide`, bodylong: x => `Body up to ${x} long`,
};
const SHAPE = { rod: 'Rods', ball: 'Balls', thread: 'Threads', shortrod: 'Short rods', spiral: 'Spirals', comma: 'Bent rods, like a comma', many: 'Many different shapes' };
const AIR = { needs: 'Needs oxygen, or grows best with it', without: 'Lives without oxygen', both: 'Lives with or without oxygen', little: 'Needs a little oxygen, less than there is in air' };
const FOUND = {
  soil: 'soil', gut: 'the gut of mammals or birds', sea: 'sea water', seafloor: 'the sea floor', plants: 'plants', roots: 'the roots of plants', fresh: 'fresh water', waste: 'waste water', hotspring: 'hot springs', salt: 'very salty water',
  warm: 'mammals or birds', cold: 'cold-blooded animals', fermented: 'fermented food', food: 'food', nose: 'the nose and throat of mammals', mouth: 'the mouth of mammals', mud: 'mud in fresh water',
};
const PLANT = {
  annual: 'plant that lives for one year', biennial: 'plant that lives for two years', perennial: 'plant that lives for several years', subshrub: 'small shrub, woody only at the base', shrub: 'shrub', tree: 'tree', climber: 'climbing plant',
  liana: 'woody climber', bamboo: 'bamboo', epiphyte: 'plant that grows on other plants', lithophyte: 'plant that grows on rocks', helophyte: 'plant of marshes and shallow water', holoparasite: 'parasite that takes all its food from other plants',
  holomycotroph: 'plant without leaf green, which takes its food from fungi',
};
// These go before the noun, and these after it.
const BEFORE = { climbing: 'climbing', scrambling: 'scrambling', succulent: 'juicy, water-storing', semisucculent: 'slightly juicy', hemiparasitic: 'partly parasitic', holoparasitic: 'parasitic', herbaceous: 'soft-stemmed' };
const AFTER = {
  epiphytic: 'growing on other plants', hemiepiphytic: 'growing on other plants for part of its life', lithophytic: 'growing on rocks', holomycotrophic: 'taking its food from fungi', monocarpic: 'flowering once and then dying', tuberous: 'with tubers', bulbous: 'with bulbs',
  rhizomatous: 'with underground stems', pseudobulbous: 'with thick, water-storing stems',
};
const STORE = { tuberous: 'tuber', bulbous: 'bulb', rhizomatous: 'stem', pseudobulbous: 'thick stem' };
const CLIMATE = {
  'wet tropical': 'Wet tropics', temperate: 'Temperate: places with a cool or cold season', subtropical: 'Subtropics', 'seasonally dry tropical': 'Tropics with a dry season', 'desert or dry shrubland': 'Deserts and dry shrubland', 'subalpine or subarctic': 'High mountains and the far north or south',
  'montane tropical': 'Mountains in the tropics',
};
const ATE = {
  carnivore: 'other animals', herbivore: 'plants', omnivore: 'animals and plants', insectivore: 'insects', piscivore: 'fish', grazer: 'plants or algae, by grazing', browser: 'leaves and twigs', frugivore: 'fruit', granivore: 'seeds', folivore: 'leaves', nectarivore: 'nectar',
  'suspension feeder': 'small pieces of food floating in the water', 'deposit feeder': 'food in mud and sand', detritivore: 'dead plants and animals', durophage: 'animals with hard shells', microcarnivore: 'tiny animals', parasite: 'other living things, as a parasite', coprophage: 'dung',
  photoautotroph: 'its own food, made with sunlight', photosymbiotic: 'food made with sunlight by tiny partners inside it', chemosymbiotic: 'food made from chemicals by tiny partners inside it',
};
const USE = {
  '': '', folklore: 'traditional medicine', 'source of pharmaceutical agent': 'source of a drug', veterinary: 'for animals', oil: 'oil', 'oil/fat': 'oil', 'beverage base': 'drinks', 'gum/mucilage': 'gum', 'shade/shelter': 'shade', 'gum/resin': 'gum and resin', 'tannin/dyestuff': 'tannin and dye', 'latex/rubber': 'rubber',
  revegetator: 'planting on bare ground', 'boundary/barrier/support': 'hedges and supports', 'lawn/turf': 'lawns', 'petroleum substitute/alcohol': 'fuel alcohol', 'biomass for energy generation': 'burning for energy', 'biomass for energy production': 'burning for energy',
  'religious/secular': 'ceremonies', stimulant: 'stimulant', masticatory: 'chewing', 'smoking material': 'smoking', pulse: 'beans or peas', fruits: 'fruit', lipids: 'oils and fats', 'soil improver': 'improving soil', cane: 'canes', nut: 'nuts', vegetable: 'vegetable', fodder: 'fodder', forage: 'grazing', hallucinogen: 'hallucinogen',
  ornamental: 'grown for its looks', 'host for edible fungus': 'growing edible fungi',
};
const KIND = { 'Human food': 'Food', 'Food additives': 'In food', 'Animal food': 'For farm animals', Medicines: 'Medicine', Materials: 'Material', Fuels: 'Fuel', 'Bee plants': 'Bees', Social: 'Customs', Environmental: 'Planting' };
const VICTIM = { mammals: 'mammals', birds: 'birds', fish: 'fish' };

const list = words => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const begin = s => s && s[0].toUpperCase() + s.slice(1);

/** "climbing tuberous geophyte or shrub" in plain words. */
export function growth(form) {
  const said = form.split(/, | or /).map(one => {
    const sorts = one.split(' '), what = sorts.pop(), under = what === 'geophyte' && sorts.find(w => STORE[w]);
    const noun = what === 'geophyte' ? `plant that dies back to an underground ${STORE[under] || 'bulb, tuber or stem'}` : PLANT[what];
    if (!noun || sorts.some(w => !BEFORE[w] && !AFTER[w])) return '';
    const whole = [...sorts.map(w => BEFORE[w]), noun].filter(Boolean).join(' '), after = sorts.filter(w => AFTER[w] && w !== under).map(w => AFTER[w]);
    return `${/^[aeiou]/.test(whole) ? 'an' : 'a'} ${[whole, ...after].join(', ')}`;
  });
  return said.every(Boolean) ? begin(said.join(', or ')) : '';
}

/** Botanical areas as a sentence. Many are put together as regions, very many as continents. */
export function places(codes, areas) {
  const known = codes.split(' ').map(c => areas[c]).filter(Boolean), [near, wide, all] = [0, 1, 2].map(n => [...new Set(known.map(a => a[n]))].sort((a, b) => a.localeCompare(b, 'en')));
  const names = near.length <= 6 ? near : wide.length <= 6 ? wide : all;
  return begin(list(names)) + (near.length > 6 ? ` (${near.length} areas on Kew’s map)` : '');
}

/** What the facts say, as rows of { label, says, sources, extra }. `says` is plain text. */
export function tell(facts, head, { family = x => x } = {}) {
  const rows = [], has = key => facts[key]?.value, row = (label, says, ...keys) => says && rows.push({ label, says, sources: [...new Set(keys.map(k => facts[k].source))] });
  const v = Object.fromEntries(Object.entries(facts).map(([k, f]) => [k, f.value]));

  // body
  if (has('mass')) row('Weight', `About ${weight(+v.mass)}, for a typical adult`, 'mass');
  if (has('maxmass')) row('Weight', `Heaviest one in this source: ${weight(+v.maxmass)}`, 'maxmass');
  if (has('body')) row('Size', `Head and body about ${length(+v.body)} long, without the tail`, 'body');
  for (const [key, say] of Object.entries(LONG)) if (has(`max${key}`)) row('Size', say(length(+v[`max${key}`])), `max${key}`);
  if (has('wings')) row('Wingspan', wings(v.wings), 'wings');
  if (has('years')) row('Longest known life', `${+parseFloat(v.years) < 1 ? days(parseFloat(v.years) * 365.25) : `${number(+parseFloat(v.years))} years`}${{ w: ', in the wild', c: ', in captivity' }[v.years.at(-1)] || ''}`, 'years');

  // microbes
  if (has('shape')) row('Shape', SHAPE[v.shape], 'shape');
  if (has('cell')) {
    const [wide, long] = v.cell.split('x').map(x => x.replace('-', ' to '));
    row('Size of a cell', `${wide} µm ${v.shape === 'ball' && (!long || long === wide) ? 'across' : 'wide'}${long && !(v.shape === 'ball' && long === wide) ? `, ${long} µm long` : ''}. 1 µm is a thousandth of a millimeter`, 'cell');
  }
  if (has('air')) row('Oxygen', AIR[v.air], 'air');
  if (has('warmth')) row('Temperature', `Grows best at about ${v.warmth} °C (${Math.round(v.warmth * 1.8 + 32)} °F)`, 'warmth');
  if (has('found')) row('Found in', begin(FOUND[v.found]), 'found');

  // way of life
  if (has('form')) row('Growth', growth(v.form), 'form');
  if (has('food')) row('Food', EATS[v.food] || diet(v.food), 'food');
  else if (has('feeds')) row('Food', FEEDS[v.feeds], 'feeds');
  if (has('eats')) row('Food of caterpillars', `${v.eats.startsWith('only') ? 'Known only from' : 'Mostly'} plants of the family ${family(v.eats.slice(5))}`, 'eats');
  if (has('ate')) {
    const [what, group] = v.ate.split('/');
    row('Food', `${begin(what.split(',').map(w => ATE[w]).join('; '))}${group ? `. The source says this for its whole group, ${group}` : ''}`, 'ate');
  }
  if (has('active')) row('Active', begin(v.active.length === 3 ? 'by day and at night' : list([...v.active].map(c => ACTIVE[c]))), 'active');
  if (has('venom')) row('Venom', 'Venomous', 'venom');
  if (has('danger')) row('Danger', { venom: 'Venomous', eat: 'Poisonous to eat', wound: 'Can injure people' }[v.danger], 'danger');

  // where
  if (has('home')) row('Home', HOME[v.home], 'home');
  if (has('water') || has('zone')) {
    const waters = [...(v.water || '')].map(c => WATER[c]), zone = ZONE[v.zone];
    row('Home', begin([waters.length ? `in ${list(waters)}` : '', zone].filter(Boolean).join(', ')), ...['water', 'zone'].filter(has));
  } else if (has('env') && !has('home')) {
    const said = [v.env.includes('l') && 'on land', v.env.includes('f') && 'in fresh water', v.env.includes('b') && 'in brackish water', v.env.includes('s') && 'in the sea'].filter(Boolean);
    row('Home', begin(list(said)), 'env');
  }
  if (has('lived')) {
    const [where, group] = v.lived.split('/'), said = [where.includes('l') && 'on land', where.includes('f') && 'in fresh water', where.includes('b') && 'in brackish water', where.includes('s') && 'in the sea'].filter(Boolean);
    row('Home', `${begin(list(said))}${group ? `. The source says this for its whole group, ${group}` : ''}`, 'lived');
  }
  if (has('depth')) row('Depth', v.depth.includes('-') ? `${v.depth.split('-').map(x => number(+x)).join(' to ')} m (${v.depth.split('-').map(x => number(Math.round(x * 3.28084))).join(' to ')} ft) below the surface` : `Down to ${meters(+v.depth)}`, 'depth');
  if (has('climate')) row('Climate', CLIMATE[v.climate], 'climate');
  if (has('native')) row('Native to', places(v.native, head.areas), 'native');
  if (has('brought')) row('Brought to', `People have spread it to ${number(+v.brought)} more ${v.brought === '1' ? 'area' : 'areas'}, where it grows wild now`, 'brought');
  if (has('moves')) row('Travel', MOVES[v.moves], 'moves');

  // young
  if (has('birth')) row('Birth', BIRTH[v.birth], 'birth');
  if (has('pregnant')) row('Pregnant for', `About ${days(+v.pregnant)}`, 'pregnant');
  if (has('young')) row('Young', atATime(v.young, 'young'), 'young');
  if (has('eggs')) row('Eggs', atATime(v.eggs, 'eggs'), 'eggs');
  if (has('brood')) row('Hatching', `After about ${days(+v.brood)} of warming the eggs`, 'brood');

  // people
  if (has('use')) row('Used for', uses(v.use, head.uses), 'use');
  if (has('poison')) row('Poison', `Can poison ${list(v.poison.split(';').map(w => VICTIM[w]).filter(Boolean)) || 'animals'}`, 'poison');
  return rows;
}

function atATime(value, what) {
  const one = what === 'eggs' ? 'egg' : 'young';
  if (value.startsWith('-')) return `Up to ${number(+value.slice(1))} ${what} at a time`;
  if (value.includes('-')) return `${value.split('-').map(x => number(+x)).join(' to ')} ${what} at a time`;
  const n = +value;
  if (n === 1) return `Usually 1 ${one} at a time`;
  return `About ${n >= 10 ? number(Math.round(n)) : n} ${what} at a time, on average`;
}

/** Uses of a plant, grouped by kind. */
function uses(value, kinds) {
  const found = new Map();
  for (const part of value.split(';')) {
    const at = part.indexOf(':'), kind = kinds[+part.slice(0, at)], what = part.slice(at + 1);
    if (!found.has(kind)) found.set(kind, []);
    found.get(kind).push(USE[what] ?? what);
  }
  return [...found].map(([kind, what]) => {
    const words = list(what.filter(Boolean));
    if (kind === 'Medicines' && words === 'traditional medicine') return 'Traditional medicine';
    if (kind === 'Bee plants') return 'Honey: bees feed on it';
    return `${KIND[kind]}${words ? `: ${words}` : ''}`;
  }).join('. ');
}

/** What the brackets, the name and the year behind a scientific name mean. */
export function authority(by, isPlant) {
  const brackets = by.startsWith('('), year = /\b(1[5-9]\d\d|20\d\d)\b/.exec(by)?.[0];
  const rest = brackets && by.slice(by.indexOf(')') + 1).replace(/[\s,]+|\b\d{4}\b/g, '');
  if (brackets && (isPlant || rest)) return 'The person in brackets described it first, under another genus. The one after the brackets moved it to the genus that it has now.';
  if (brackets) return 'The brackets mean that it was first placed in another genus and moved later.';
  return year ? `Described and named in ${year}.` : 'The person who described and named it.';
}
