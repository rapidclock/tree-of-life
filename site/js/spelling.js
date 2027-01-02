// Words: how they are compared, and which ones were meant if they are misspelled. For that, a word is compared with all the words that the names on the
// site are made of (spelling.bin, written by pipeline/spelling.mjs), once by its letters ("egale" and "eagle") and once by how it sounds ("kameleon" and
// "chameleon"). A small difference and a well-known word make it likely.

import { parts, text } from './bytes.js';

/** Short forms of names. */
export const SHORT = { hippo: 'hippopotamus', rhino: 'rhinoceros', chimp: 'chimpanzee', croc: 'crocodile' };
/** Names that end with "i" or "u". In the plural they look like "iris" and "cactus", which are only one. */
const PLAIN = `acouchi agouti aracari argali barramundi boubou caribou chili coati coatimundi coqui degu emu frangipani gnu gourami gundi indri jabiru jaguarundi kagu kauri kiwi kowari kudu marabou muriqui nandu nilgai
  okapi oribi pacu pitohui pudu rakali saki sengi surili tanuki tegu tinamou titi topi tui uacari uakari wapiti zebu zucchini`.split(/\s+/);
/** Plurals that the rules below would get wrong: "mice", and words such as "magpies", which is not "magpy". Words that the rules get right ("tortoises", "hoopoes") are not here. */
const IRREGULAR = new Map(Object.entries({ ...SHORT, ...Object.fromEntries(PLAIN.map(w => [`${w}s`, w])), mice: 'mouse', dormice: 'dormouse', titmice: 'titmouse', lice: 'louse', woodlice: 'woodlouse', barklice: 'barklouse', booklice: 'booklouse', geese: 'goose', wolves: 'wolf', beewolves: 'beewolf', calves: 'calf',
  oxen: 'ox', men: 'man', women: 'woman', people: 'person', children: 'child', teeth: 'tooth', leaves: 'leaf', octopi: 'octopus', cacti: 'cactus', fungi: 'fungus', hippopotami: 'hippopotamus', nautili: 'nautilus', larvae: 'larva', algae: 'alga', amoebae: 'amoeba',
  vertebrae: 'vertebra', hyphae: 'hypha', bacteria: 'bacterium', archaea: 'archaeon', octopuses: 'octopus', walruses: 'walrus', cactuses: 'cactus',
  platypuses: 'platypus', hippopotamuses: 'hippopotamus', rhinoceroses: 'rhinoceros', crocuses: 'crocus', viruses: 'virus', lotuses: 'lotus', hibiscuses: 'hibiscus', eucalyptuses: 'eucalyptus', nautiluses: 'nautilus', cuscuses: 'cuscus', antechinuses: 'antechinus',
  arguses: 'argus', mantises: 'mantis', irises: 'iris', ibises: 'ibis', lorises: 'loris', mosquitoes: 'mosquito', buffaloes: 'buffalo', dingoes: 'dingo', flamingoes: 'flamingo', potatoes: 'potato', tomatoes: 'tomato', mangoes: 'mango', volcanoes: 'volcano',
  magpies: 'magpie', treepies: 'treepie', cowries: 'cowrie', crappies: 'crappie', prairies: 'prairie', dassies: 'dassie', dovekies: 'dovekie', budgies: 'budgie', brownies: 'brownie', pixies: 'pixie', capercaillies: 'capercaillie' }));
const UNCHANGED = new Set(['species', 'series', 'lens', 'molasses']);

/** The words of a name or a question, in small letters and without accents. */
export function words(s) {
  if (/[^\x00-\x7f]/.test(s)) s = s.normalize('NFKD').replace(/[\u0300-\u036f’]/g, '');
  return s.toLowerCase().replaceAll("'", '').match(/[a-z0-9]+/g) || [];
}

/** One of a kind: "butterflies" becomes "butterfly", and "Felidae" the same as "felids". Only for comparing words, not for showing them. */
export function single(w) {
  const known = IRREGULAR.get(w);
  if (known) return known;
  if (w.length > 6 && w.endsWith('idae')) return w.slice(0, -2);
  if (w.endsWith('bacteria')) return `${w.slice(0, -1)}um`;
  if (w.length < 4 || !w.endsWith('s') || UNCHANGED.has(w) || /(ss|us|is)$/.test(w)) return w;
  if (w.endsWith('ies')) return w.length > 4 ? w.slice(0, -3) + 'y' : w;
  if (/(ch|sh|ss|x|zz)es$/.test(w)) return w.slice(0, -2);
  return w.slice(0, -1);
}

const LONGEST = 30;                 // letters of a word that are compared. The comparison below has room for 31

/** What a mistake costs: a wrong vowel, a letter that sounds similar, any other wrong letter; a letter too many or too few, if it is a vowel, a vowel beside another one, a
 *  double letter, or hardly heard; two letters in the wrong order; the first letter of a word; a word that sounds the same but is written differently; a word that is still being
 *  typed, and each letter that is missing at its end; words written together or apart, if both are well known or if the whole word is; what part of the letters' cost counts for a word that sounds the same;
 *  the ending of "horned"; short words. Tuned with real misspellings, see pipeline/README.md. */
export const COST = { vowel: .5, alike: .7, other: 1, missing: .9, missingVowel: .65, besideVowel: .4, double: .25, silent: .45, swapped: .6, first: .5, letters: .15, unfinished: .45, rest: .06, apart: .2, joined: .05, sounds: .02, ending: .15, short: .1 };
/** How much one unit of cost weighs against how well known a word is (0 to 1). */
export const WEIGH = { cost: .4, fame: .6 };

/** Two ways to write the same word. */
const VARIANTS = new Map(['gray grey', 'saint st', 'mount mt', 'mold mould', 'sulphur sulfur', 'color colour', 'colored coloured', 'armor armour', 'armored armoured', 'plow plough', 'of o'].map(s => s.split(' ')).flatMap(([a, b]) => [[a, b], [b, a]]));

const CODE = Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz'].map((c, i) => [c, i + 1])), { a: A, c: C, e: E, f: F, g: G, h: H, i: I, k: K, o: O, p: P, q: Q, r: R, s: S, t: T, u: U, w: W, x: X, y: Y, z: Z } = CODE;
const VOWEL = new Uint8Array(32), ALIKE = new Set();
for (const c of [A, E, I, O, U, Y]) VOWEL[c] = 1;
for (const [a, b] of ['mn', 'bp', 'dt', 'fv', 'gk', 'gj', 'vw', 'lr', 'ks', 'bv', 'ck', 'cs', 'sz', 'kq', 'cq']) ALIKE.add(CODE[a] * 32 + CODE[b]).add(CODE[b] * 32 + CODE[a]);
const PAIRS = new Map(Object.entries({ ph: 'f', ch: 'k', ck: 'k', gh: 'g', rh: 'r', th: 't', wh: 'w', ae: 'e', oe: 'e', ai: 'a', ay: 'a', ea: 'i', ee: 'i', ei: 'i', ie: 'i', ey: 'i', oa: 'o', ow: 'o', au: 'o', aw: 'o', oo: 'u', ou: 'u', ew: 'u' })
  .map(([pair, sound]) => [CODE[pair[0]] * 32 + CODE[pair[1]], CODE[sound]]));
/** At the start of a word, the first of these two letters is not heard: "pneumonia", "psittacosis", "pterosaur", "gnat", "knot", "wren", "mnemonic". */
const MUTE = new Set(['pn', 'ps', 'pt', 'gn', 'kn', 'wr', 'mn'].map(pair => CODE[pair[0]] * 32 + CODE[pair[1]]));

/** Writes a word into `to` from `at` on, one number per letter, and gives back where it ends. `from`: the letters as bytes. */
function spelled(from, a, b, to, at) {
  for (let i = a; i < b && i - a < LONGEST; i++) if (from[i] > 96 && from[i] < 123) to[at++] = from[i] - 96;
  return at;
}

/** The same with what is heard of it. */
function sounds(from, a, b, to, at) {
  const start = at, put = c => {
    if (at === start || to[at - 1] !== c) to[at++] = c;             // double letters count once
  };
  for (let i = a; i < b && at - start < LONGEST; i++) {
    const c = from[i] - 96, n = i + 1 < b ? from[i + 1] - 96 : 0, pair = n && PAIRS.get(c * 32 + n);
    if (c < 1 || c > 26 || (i === a && MUTE.has(c * 32 + n))) continue;
    if (pair) put(pair), i++;
    else if (c === C) put(n === E || n === I || n === Y ? S : K);
    else if (c === Q) put(K);
    else if (c === X) put(K), put(S);
    else if (c === Z) put(S);
    else if (c === Y) put(I);
    else if (c === E && !n && at - start > 2) continue;             // "whale" ends like "whail"
    else put(c);
  }
  return at;
}

/** All words as numbers, one after the other, written with `write`. */
class Book {
  constructor(from, sizes, write) {
    const n = sizes.length, letters = new Uint8Array(from.length + n), starts = this.starts = new Uint32Array(n + 1), has = this.has = new Int32Array(n);
    let at = 0, k = 0;
    for (let i = 0; i < n; i++) {
      const end = write(from, at, at + sizes[i], letters, k);
      for (let j = k; j < end; j++) has[i] |= 1 << letters[j];
      starts[i] = k;
      k = end;
      at += sizes[i] + 1;
    }
    starts[n] = k;
    this.letters = letters.slice(0, k);
    this.write = write;
  }

  /** Calls found(word, cost) for the words that differ from `word` by a few letters. `open`: also those that only start like it. */
  compare(word, open, far, found) {
    const typed = new Uint8Array(LONGEST * 2), from = bytes.encode(word), m = this.write(from, 0, from.length, typed, 0), equal = new Int32Array(32), last = 1 << m - 1, { letters, starts, has } = this;
    const most = far(m, from.length);
    if (most < 0 || m > LONGEST) return;
    let mine = 0;
    for (let i = 0; i < m; i++) {
      equal[typed[i]] |= 1 << i;
      mine |= 1 << typed[i];
    }
    for (let w = 0; w < has.length; w++) {
      const a = starts[w], n = starts[w + 1] - a;
      if (n < m - most || (!open && n > m + most) || count(mine & ~has[w]) > most || (!open && count(has[w] & ~mine) > most)) continue;
      // the number of letters that differ, for the whole word and for its best beginning (Myers 1999: a whole column of the table in one number)
      let plus = -1, minus = 0, d = m, least = m;
      for (let j = 0; j < n; j++) {
        const same = equal[letters[a + j]], v = same | minus, h = (((same & plus) + plus) ^ plus) | same;
        let up = minus | ~(h | plus), down = plus & h;
        if (up & last) d++;
        if (down & last) d--;
        up = up << 1 | 1;
        down <<= 1;
        plus = down | ~(v | up);
        minus = up & v;
        if (d < least) least = d;
      }
      // two letters in the wrong order count twice here
      if ((open ? least : d) <= (mine === has[w] && most ? Math.max(2, most) : most)) found(w, this.cost(typed, m, w, open));
    }
  }

  /** What the mistakes cost that lead from word number `w` to `word`. */
  distance(word, w, open) {
    const typed = new Uint8Array(LONGEST * 2), from = bytes.encode(word);
    return this.cost(typed, this.write(from, 0, from.length, typed, 0), w, open);
  }

  /** The same for a word that is written as numbers already. */
  cost(typed, m, w, open) {
    const { letters } = this, a = this.starts[w], n = this.starts[w + 1] - a;
    const gap = (list, from, i, size) => {
      const c = list[from + i], before = i && list[from + i - 1], after = i < size - 1 && list[from + i + 1];
      return c === before ? COST.double : c === H || (c === E && !after) ? COST.silent : !VOWEL[c] ? COST.missing : VOWEL[before] || VOWEL[after] ? COST.besideVowel : COST.missingVowel;
    };
    const gaps = Float32Array.from({ length: n }, (_, j) => gap(letters, a, j, n));
    let before = null, row = new Float32Array(n + 1);
    for (let j = 1; j <= n; j++) row[j] = row[j - 1] + gaps[j - 1] + (j === 1 ? COST.first : 0);
    for (let i = 1; i <= m; i++) {
      const c = typed[i - 1], own = gap(typed, 0, i - 1, m), next = new Float32Array(n + 1);
      next[0] = row[0] + own + (i === 1 ? COST.first : 0);
      for (let j = 1; j <= n; j++) {
        const x = letters[a + j - 1];
        let d = c === x ? row[j - 1] : row[j - 1] + (i === 1 && j === 1 ? COST.first : 0) + (VOWEL[c] && VOWEL[x] ? COST.vowel : ALIKE.has(c * 32 + x) ? COST.alike : COST.other);
        d = Math.min(d, row[j] + own, next[j - 1] + gaps[j - 1]);
        if (i > 1 && j > 1 && c === letters[a + j - 2] && typed[i - 2] === x) d = Math.min(d, before[j - 2] + COST.swapped);
        next[j] = d;
      }
      [before, row] = [row, next];
    }
    let least = row[n];
    if (open) for (let j = Math.max(1, m - 3); j < n; j++) least = Math.min(least, row[j] + COST.unfinished + (n - j) * COST.rest);
    return least * (1 + Math.max(0, 6 - m) * COST.short);
  }
}

const bytes = new TextEncoder();

/** What the mistakes cost that lead from `other` to `word`. `open`: `word` may be only the start of it. */
export const between = (word, other, open = false) => new Book(bytes.encode(other), [other.length], spelled).distance(word, 0, open);

export class Spelling {
  /** `packed`: the unzipped spelling.bin. */
  static from(packed) {
    const [fame, shared, ends] = parts(packed, 3);
    // the words stand in the order of the alphabet. Of each one only the end is written that differs from the one before it
    let word = '';
    return new Spelling(text.decode(ends).split('\n').map((end, i) => word = word.slice(0, shared[i]) + end), Float32Array.from(fame, x => x / 15));
  }

  /** `known`: Map from some words to how well known they are. They can also be names of several words: then only the letters are compared, without the spaces. */
  static of(known, heard = true) {
    const words = [...known.keys()].sort();
    return new Spelling(words, Float32Array.from(words, w => known.get(w)), heard);
  }

  /** `words`: in the order of the alphabet. `fame`: how well known each of them is, 0 to 1. `heard`: compare the sound too. */
  constructor(words, fame, heard = true) {
    Object.assign(this, { words, fame });
    const from = bytes.encode(this.words.join(' ')), sizes = this.words.map(w => w.length);
    this.letters = new Book(from, sizes, spelled);
    this.sounds = heard ? new Book(from, sizes, sounds) : null;
  }

  /** The place of the first word that is not before `word` in the alphabet. */
  place(word) {
    let low = 0, high = this.words.length;
    while (low < high) {
      const mid = low + high >> 1;
      if (this.words[mid] < word) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  /** How well known a word is, 0 to 1, or -1 if no name has it. */
  known(word) {
    const i = this.place(word);
    return this.words[i] === word ? this.fame[i] : word === single(word) ? -1 : this.known(single(word));
  }

  /** How well known the best-known word is that starts like this, or -1. */
  begun(start) {
    let most = -1;
    for (let i = this.place(start); this.words[i]?.startsWith(start); i++) most = Math.max(most, this.fame[i]);
    return most;
  }

  /** The words that `word` could be a misspelling of, the most likely first: [{ word, cost, worth }]. `open`: it may be only the start of one. */
  near(word, open = false, most = 8) {
    const costs = new Map(), add = more => (w, cost) => {
      if (!(costs.get(w) <= cost + more) && !(open && this.words[w].startsWith(word))) costs.set(w, cost + more);          // the normal search finds what starts like it
    };
    if (word.length < 3) return [];
    this.letters.compare(word, open, m => (m < 6 ? 1 : m < 8 ? 2 : 3), add(0));
    this.sounds?.compare(word, open, (m, letters) => (m < 2 || m * 2 < letters ? -1 : m < 4 ? 0 : m < 7 ? 1 : 2), (w, cost) => add(COST.letters)(w, cost + COST.sounds * this.letters.distance(word, w, open)));
    const far = word.length < 4 ? 1 : word.length < 6 ? 1.5 : word.length < 10 ? 2.2 : 3;
    return [...costs].filter(([w, cost]) => cost <= far && this.words[w] !== word).map(([w, cost]) => ({ word: this.words[w], cost, worth: this.fame[w] * WEIGH.fame - cost * WEIGH.cost })).sort((a, b) => b.worth - a.worth).slice(0, most);
  }

  /** What could have been meant by each word of the question: [{ options, cost }], where `options` has a list for each word: [{ word, one, cost, worth, open }], the cheapest first.
   *  There are several ways to read a question if words can be written together or apart: "jelly fish", "homosapiens". */
  readings(asked) {
    const last = asked.length - 1, option = (word, cost, open = false) => ({ word, one: single(word), cost, worth: this.known(word) * WEIGH.fame - cost * WEIGH.cost, open });
    const all = asked.map((word, i) => {
      const open = i === last, options = this.near(word, open), other = (word, cost) => {
        if (this.known(word) >= 0 && !options.some(o => o.word === word && o.cost <= cost)) options.push({ word, cost });
      };
      if (single(word) !== word) for (const o of this.near(single(word))) other(o.word, o.cost);
      if (VARIANTS.has(word)) options.push({ word: VARIANTS.get(word), cost: .05 });
      if (word.endsWith('ied')) other(`${word.slice(0, -3)}y`, COST.ending);
      else if (word.endsWith('ed')) other(word.slice(0, -2), COST.ending);
      else other(`${word}ed`, COST.ending);
      return [option(word, 0, open), ...options.map(o => option(o.word, o.cost)).sort((a, b) => a.cost - b.cost)];
    });
    const ways = [{ options: all, cost: 0 }], apart = (i, many, options, cost = COST.apart) => ways.push({ options: [...all.slice(0, i), ...options, ...all.slice(i + many)], cost });
    for (let i = 0; i < last; i++) {
      const word = asked[i] + asked[i + 1], options = this.near(word, i + 1 === last, 3).filter(o => o.cost <= 1).map(o => option(o.word, o.cost));
      if (this.known(word) >= 0) apart(i, 2, [[option(word, 0)]], COST.joined);
      if (options.length) apart(i, 2, [options]);
    }
    asked.forEach((word, i) => {
      for (let cut = 3; cut <= word.length - 3; cut++) {
        const two = [word.slice(0, cut), word.slice(cut)];
        if (two.every(w => this.known(w) >= 0)) apart(i, 1, two.map(w => [option(w, 0)]));
      }
    });
    return ways;
  }
}

/** The number of ones in the 32 bits of x. */
function count(x) {
  x -= x >>> 1 & 0x55555555;
  x = (x & 0x33333333) + (x >>> 2 & 0x33333333);
  return Math.imul(x + (x >>> 4) & 0x0f0f0f0f, 0x01010101) >>> 24;
}
