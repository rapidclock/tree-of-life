// Search over every name. The names are in small files by the first letters of each word, so a question reads one or two of them.
// The format is described in pipeline/DATA.md. The best-known names are in memory too (see landmarks.js): they also match in the
// plural ("wolves"), from the middle of a word ("raptor") and with a typing mistake ("tyranosaurus").

import { list, numbers, parts, text, unzip } from './bytes.js';

export const FOUND = { loose: 1, extinct: 2, sample: 4 };

const KEPT = 40;                    // files in memory

// Words that the search files leave out, see pipeline/write.py. They still have to fit, but nothing can be looked up by them.
const SKIPPED = new Set('subsp var sp cf aff f ssp of the and x strain str bv serovar family relatives'.split(' '));

const IRREGULAR = { mice: 'mouse', lice: 'louse', geese: 'goose', wolves: 'wolf', calves: 'calf', oxen: 'ox', men: 'man', people: 'person', children: 'child', octopi: 'octopus', cacti: 'cactus', fungi: 'fungus',
  hippopotami: 'hippopotamus', hippo: 'hippopotamus', rhino: 'rhinoceros', chimp: 'chimpanzee', croc: 'crocodile', leaves: 'leaf', larvae: 'larva', algae: 'alga', bacteria: 'bacterium', mosquitoes: 'mosquito', octopuses: 'octopus',
  walruses: 'walrus', cactuses: 'cactus', platypuses: 'platypus', hippopotamuses: 'hippopotamus', rhinoceroses: 'rhinoceros', crocuses: 'crocus', viruses: 'virus' };
const UNCHANGED = new Set(['species', 'series', 'lens', 'molasses']);

/** The words of a name or a question, in small letters and without accents. */
export function words(s) {
  return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’]/g, '').match(/[a-z0-9]+/g) || [];
}

/** One of a kind: "butterflies" becomes "butterfly". Only for comparing words, not for showing them. */
export function single(w) {
  if (IRREGULAR[w]) return IRREGULAR[w];
  if (w.length < 4 || UNCHANGED.has(w) || !w.endsWith('s') || /(ss|us|is)$/.test(w)) return w;
  if (w.endsWith('ies')) return w.length > 4 ? w.slice(0, -3) + 'y' : w;
  if (/(ch|sh|ss|x|zz)es$/.test(w)) return w.slice(0, -2);
  return w.slice(0, -1);
}

const singles = ws => ws.map(single).join(' ');

/** The things that a name lists: "Whales, dolphins and porpoises" is three of them. */
const items = name => name.split(/,|\band\b|\bor\b/i).map(words).filter(ws => ws.length);

export class NameSearch {
  constructor(read, landmarks = null) {
    this.read = read;
    this.landmarks = landmarks;
    this.files = new Map();
  }

  /** `meta` is meta.json. */
  async start({ ranks, late = [], fixed = [] }) {
    this.ranks = ranks;
    this.fixed = new Map(fixed.map(([number, , rank, name]) => [`${number} ${name}`, rank]));
    this.late = new Set(late.map(([number]) => number));
    this.index = JSON.parse(text.decode(await this.read('search.json')));
    return this;
  }

  /** Groups of names in one file. Only the files used last stay in memory. */
  async file(f) {
    let wait = this.files.get(f);
    if (!wait) {
      wait = this.read(`search/${f}.bin`).then(unzip).then(bytes => this.decode(bytes));
      wait.catch(() => this.files.delete(f));
    }
    this.files.delete(f);
    this.files.set(f, wait);
    if (this.files.size > KEPT) this.files.delete(this.files.keys().next().value);
    return wait;
  }

  decode(bytes) {
    const [headB, idB, rankB, fameB, flagB, names] = parts(bytes, 6);
    const head = numbers(headB), step = numbers(idB), lines = text.decode(names).split('\n'), out = [];
    let k = 0;
    for (let g = head(); g > 0; g--) {
      const group = [];
      let number = 0;
      for (let n = head(); n > 0; n--, k++) {
        const d = step();
        number += d % 2 ? -(d + 1) / 2 : d / 2;
        const [name, common, older] = lines[k].split('\t');
        const flags = flagB[k] | (this.late.has(number) ? FOUND.extinct : 0);
        const rank = this.fixed.get(`${number} ${name}`) ?? rankB[k];
        if (rank >= 0) group.push({ number, name, common: list(common), older: list(older), rank: this.ranks[rank], fame: this.landmarks?.mistaken.has(number) ? 0 : fameB[k], flags });
      }
      out.push(group);
    }
    return out;
  }

  /** Where names with a word that starts with `start` are kept, or null when there are none. `all` is false if only the best known are there. */
  where(start) {
    const { index } = this;
    for (let n = 1; n <= start.length; n++) {
      const k = start.slice(0, n);
      if (index[k]) return { groups: [index[k]], all: true, depth: n };
      if (n === start.length && index[k + '^']) return { groups: [index[k + '$'], index[k + '^']].filter(Boolean), all: false, depth: n };
      if (!index[k + '^']) return null;
    }
    return null;
  }

  /** The best answers first: { list, total, all, near }. `all` is false when a longer question would find more. The first `near` names in the list
      only look like the question. They are there when nothing well known fits it. */
  async find(question, most = 40) {
    const asked = words(question), one = asked.map(single), other = one.some((w, i) => w !== asked[i]);
    if (!asked.length || asked.join('').length < 2) return { list: [], total: 0, all: true, short: true };
    const answers = await Promise.all([this.match(asked), other ? this.match(one) : null, asked.length === 1 && asked[0].length > 3 ? this.match([asked[0][0], asked[0].slice(1)], true) : null]);
    const found = new Map(), key = e => `${e.number} ${e.name}`;
    const add = (e, score) => {
      const old = found.get(key(e));
      if (score !== null && !(old?.[0] >= score)) found.set(key(e), [score, e]);
    };
    for (const m of this.landmarks?.all || []) add(m, this.score(m, asked, true));
    const known = new Map((this.landmarks?.all || []).filter(m => m.picked || m.older.length).map(m => [key(m), m]));
    for (const answer of answers) for (const [score, e] of answer?.hits || []) if (!known.has(key(e))) add(e, score);
    if (answers[2]) for (const [, e] of answers[2].hits) {
      const it = known.get(key(e)) || e;
      add(it, it.fame >= 40 ? 460 + it.fame : it.fame);
    }
    const hits = [...found.values()].sort((a, b) => b[0] - a[0] || b[1].fame - a[1].fame || (a[1].name < b[1].name ? -1 : 1)).map(h => h[1]);
    const sure = hits.length > 5 || hits.some(e => e.fame >= 10 || words(e.name).join(' ') === asked.join(' ')), near = sure ? [] : this.guess(asked).filter(e => !hits.includes(e));
    return { list: [...near, ...hits].slice(0, most), total: hits.length, all: !answers[0].hits.length || answers[0].all, near: near.length };
  }

  /** Names in the search files in which every word of the question starts a word. `initial`: the first word is the first letter of a genus. */
  async match(asked, initial = false) {
    const places = [];
    for (const [i, w] of asked.entries()) {
      if (w.length < 2 || SKIPPED.has(w) || /^\d+$/.test(w)) continue;
      const place = this.where(w), whole = this.index[w + '$'];
      if (!place) return { hits: [], all: true };
      // a finished word can be looked up as a whole word, unless everything about it is in one place anyway
      places.push(!place.all && i < asked.length - 1 && whole ? { groups: [whole], all: true, depth: w.length } : place);
    }
    places.sort((a, b) => b.all - a.all || b.depth - a.depth);
    for (const { groups, all } of places) {
      const found = await Promise.all(groups.map(async ([file, i]) => (await this.file(file))[i])), hits = [];
      for (const e of found.flat()) {
        const score = initial ? this.scoreInitial(e, asked) : this.score(e, asked);
        if (score !== null) hits.push([score, e]);
      }
      if (hits.length) return { hits, all };
    }
    return { hits: [], all: true };
  }

  /** "trex" and "ecoli": the first letter of the genus written without a space. */
  scoreInitial(e, [letter, rest]) {
    const name = words(e.name);
    return name.length === 2 && name[0][0] === letter && name[1] === rest ? 0 : null;
  }

  /** How well a name fits the question, or null if it does not. `inner`: a word may also be asked for by its middle or in the plural. */
  score(e, asked, inner = false) {
    const science = words(e.name), everyday = e.common.map(words), former = e.older.map(words), every = [science, ...everyday, ...former].flat();
    const fame = Math.min(e.fame, 200), known = Math.min(1, e.fame / 60), one = singles(asked), last = asked.length - 1;
    let within = false;
    for (const [i, w] of asked.entries()) {
      const s = single(w);
      if (every.some(x => x.startsWith(w) || single(x) === s)) continue;
      if (!inner || w.length < 4 || i < last || !every.some(x => x.includes(w))) return null;
      within = true;
    }
    let best = within ? 4 : 10;
    const fits = (name, whole, part) => {
      const ws = words(name), s = singles(ws);
      if (s === one) return Math.max(best, whole * (.5 + .5 * known));
      let b = best;
      for (const item of items(name)) {
        const t = singles(item);
        if (t === one) b = Math.max(b, whole * .8 * (.5 + .5 * known));                       // "Sharks and rays"
        else if (t === `${one} family` || t === `${one} order`) b = Math.max(b, part * 2.4);
        else if (t.endsWith(` ${one}`)) b = Math.max(b, part * 1.7);                           // "Golden eagle"
      }
      if (s.startsWith(`${one} `)) b = Math.max(b, part * 1.2);
      else if (` ${s} `.includes(` ${one} `)) b = Math.max(b, part);
      else if (ws.join(' ').startsWith(asked.join(' '))) b = Math.max(b, part * .9);
      return b;
    };
    e.common.forEach((name, i) => {
      best = fits(name, i ? 185 : 200, 32);
    });
    e.older.forEach(name => {
      best = fits(name, 185, 16);
    });
    const plain = science.join(' '), whole = asked.join(' ');
    if (plain === whole) best = Math.max(best, asked.length > 1 ? 600 : 200 * (.6 + .4 * known));
    else if (plain.startsWith(`${whole} `)) best = Math.max(best, asked.length > 1 ? 60 : 34);
    else if (plain.startsWith(whole)) best = Math.max(best, 26);
    if (asked.length === 2 && asked[0].length === 1 && science.length === 2 && science[0][0] === asked[0]) {                 // "T rex", "E coli"
      if (science[1] === asked[1]) best = Math.max(best, 460);
      else if (science[1].startsWith(asked[1])) best = Math.max(best, 60);
    }
    return best + fame - (e.flags & FOUND.sample ? 60 : 0) - (e.flags & FOUND.loose ? 3 : 0);
  }

  /** The best-known names that differ from the question by a letter or two. */
  guess(asked) {
    const whole = asked.join(' ');
    if (whole.length < 4 || !this.landmarks) return [];
    const most = whole.length < 7 ? 1 : whole.length < 12 ? 2 : 3, hits = [];
    for (const m of this.landmarks.all) {
      let least = 9;
      for (const name of [m.name, ...m.common, ...m.older]) {
        const ws = words(name), singular = singles(ws);
        for (const x of [ws.join(' '), singular, ...(asked.length === 1 ? ws : [])]) {
          least = Math.min(least, distance(whole, x, most));
          if (x.length > whole.length + 1) least = Math.min(least, .5 + distance(whole, x.slice(0, whole.length + 1), most), .5 + distance(whole, x.slice(0, whole.length), most));
        }
      }
      if (least <= most + .5) hits.push([least * 60 - Math.min(m.fame, 200), m]);
    }
    return hits.sort((a, b) => a[0] - b[0]).slice(0, 6).map(h => h[1]);
  }
}

/** How many letters to change, add, drop or swap to turn a into b. Stops counting above `most`. */
function distance(a, b, most) {
  if (Math.abs(a.length - b.length) > most) return 9;
  let two = [], one = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(one[j] + 1, row[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, two[j - 2] + 1);
      row[j] = d;
      low = Math.min(low, d);
    }
    if (low > most) return 9;
    [two, one] = [one, row];
  }
  return one[b.length];
}
