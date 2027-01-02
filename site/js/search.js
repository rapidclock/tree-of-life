// Search over every name. The names are in small files by the first letters of each word, so a question reads one or two of them.
// The format is described in pipeline/DATA.md. The best-known names are in memory too (see landmarks.js): they also match in the
// plural ("wolves") and from the middle of a word ("raptor"). Misspelled words are corrected by spelling.js. Diseases and everyday words, which are not
// names of organisms, are in everyday.js.
//
// The order of the answers: how well a name fits (FIT, 0 to 1) and how well known the organism is (0 to 0.6) are added up.

import { list, numbers, parts, text, unzip } from './bytes.js';
import { answered, entries } from './everyday.js';
import { Spelling, WEIGH, between, single, words } from './spelling.js';

export { single, words };

// fossils: of a group that lives on elsewhere on the tree. The bits between are used in landmarks.js
export const FOUND = { loose: 1, extinct: 2, sample: 4, fossils: 32 };

const KEPT = 40;                    // files in memory

// Words that the search files leave out, see pipeline/write.py. They still have to fit, but nothing can be looked up by them.
const SKIPPED = new Set('subsp var sp cf aff f ssp of the and x strain str bv serovar family relatives'.split(' '));

/** How well a name fits: the whole name is the question, "Cat family", one of the things that it lists ("Sharks and rays"), its last word ("Golden eagle"), its
 *  first ("Tiger shark"), one in between, its beginning ("tyranno"), the beginning of a later word, words of several names, the end of a long word ("raptor"), and the middle of a word.
 *  A wide group is named after a few of its members, such as "Kangaroos, koala, possums and relatives". The first of them (leading) and the others (among) count less than in other lists, so
 *  that "possum" leads to the possums. */
const FIT = { whole: 1, family: .85, listed: .81, several: .77, leading: .76, among: .7, last: .74, first: .42, inside: .36, begins: .36, later: .26, mixed: .2, end: .2, middle: .1 };
/** How much the kind of name counts, scientific, the usual everyday name, other everyday names, former names: if the question is the whole name of a well-known organism, of a
 *  little-known one ("Panda" is also a catfish), or a part of the name. */
const KIND = { science: [1, .75, .8], usual: [1, .9, 1], other: [.96, .55, .92], former: [.9, .55, .6] };
/** Corrected spellings: how many answers are shown for each of them, how many files are read and for how many words, how much the fit of the name counts, how well known an organism must be
 *  so that its name is right as it was typed (its usual name, another one), how much worse a second correction may be, what it counts that all typed words exist, and what a correction of
 *  the whole name may cost for each letter: in all, in all if it has more or fewer words, and in each of its words. */
const NEAR = { most: [5, 2, 1], files: 3, ways: 6, fit: .3, sure: 5, well: 40, lead: .2, doubt: .04, each: .2, other: .12, word: .7 };
/** If no name has all words of a question: how many answers are shown for each part that names have, how many words are tried, and how much worse a second single word may fit than the best. */
const APART = { most: [6, 3, 3], words: 5, lead: .3 };

const renown = fame => Math.log1p(Math.min(fame, 255)) / Math.log(256) * .6;
const singles = ws => ws.map(single).join(' ');

/** "Kangaroos, koala, possums and relatives" is the name of a wide group: it lists only some of its members. */
const WIDE = /^(?:(?:(?:its |their )?extinct )?relative|other|ally)$/;
/** The things that a name lists: "Whales, dolphins and porpoises" is three of them. "Blue-and-yellow macaw" and "Green and black poison dart frog" are no lists. In "White, yellow and sulphur
 *  butterflies", the last word belongs to each, so it is not about everything white. */
const AND = /,|(?<!-)\b(?:and|or)\b(?!-)/i;
const items = name => {
  const ws = AND.test(name) ? words(name) : [], last = ws.at(-1) ?? '', many = single(last) !== last;
  if (!many && !(ws.length && name.includes(','))) return [];
  const things = name.split(AND).map(words).filter(item => item.length), shared = many && things.at(-1).length > 1 && !WIDE.test(singles(things.at(-1)));
  return things.map(item => singles(shared && item.length === 1 && single(item[0]) === item[0] ? [...item, last] : item));
};

/** How well one of the things that a name lists fits. `place`: where it stands in the name of a wide group, and -1 in other names. `several`: more than two things are in there. */
const listed = (item, one, place, several) => {
  if (item === one) return place < 0 ? (several ? FIT.several : FIT.listed) : place ? FIT.among : FIT.leading;
  if (item.endsWith(` ${one}`)) return place < 0 ? FIT.last : FIT.among;
  return item.startsWith(`${one} `) ? FIT.first : 0;
};

/** Whether a name is the question, also with "the" before it ("The brick" is a moth), and with "plant" or "tree" behind it: "Castor oil plant". Not after a single word, because a snake plant is no snake. */
const called = (name, one) => name.one === one || name.one === `the ${one}` || (one.includes(' ') && (name.one === `${one} plant` || name.one === `${one} tree`));

/** The names of an answer, prepared for comparing: all words in a row, the same in the singular, and name by name. */
class Forms {
  constructor(e) {
    const all = [e.name, ...e.common, ...e.older].map(words);
    this.e = e;
    this.all = all;
    this.text = ` ${all.map(ws => ws.join(' ')).join(' ')} `;
    this.ones = ` ${all.map(singles).join(' ')} `;
  }

  /** The names of today, without the former ones. */
  get today() {
    return this.now ??= ` ${this.all.slice(0, 1 + this.e.common.length).map(ws => ws.join(' ')).join(' ')} `;
  }

  /** Only needed for a name that fits. */
  get names() {
    const { e, all } = this, common = e.common.length;
    return this.list ??= all.map((ws, i) => {
      const kind = !i ? 'science' : i === 1 && common ? 'usual' : i <= common ? 'other' : 'former';
      const things = i && i <= common && !e.word ? items(e.common[i - 1]) : [];
      return { ws, plain: ws.join(' '), one: singles(ws), items: things, wide: WIDE.test(things.at(-1)), kind };
    });
  }
}

const FORMS = new WeakMap();
const forms = e => {
  let f = FORMS.get(e);
  if (!f) FORMS.set(e, f = new Forms(e));
  return f;
};

/** Words of a question that are in no name ("what causes malaria"), and words that say what kind of thing something is ("kiwi bird"). They are left out if no name has them all.
 *  After a word about illness, only diseases are an answer: "noro virus" is not about the skink of Noronha. */
const LITTLE = new Set('a an the is are was were has have what which who how why that of in on to by from with my your some any and or do does did it cause causes caused causing called'.split(' '));
const ILL = new Set('disease illness sickness infection infestation symptom virus'.split(' '));
const KINDS = new Set([...ILL, ...'germ bacterium parasite pathogen organism animal creature bird fish insect bug mammal reptile amphibian dinosaur plant tree flower fruit vegetable mushroom fungus species kind type'.split(' ')]);
/** Words for a part of an organism, or for what comes from it, at the end of a question: "maple leaf", "dinosaur bones". They are left out like the kinds. */
const PARTS = new Set('leaf seed pod clove bark bush shrub stem sprout shoot frond bulb blossom petal needle cone cob husk hip grain kernel peel pit skin oil egg bone skull skeleton fossil tooth tusk horn antler feather shell fur wool milk silk venom web hive song root berry wood nut bean'.split(' '));
/** Diseases and everyday words of which only a part was typed: how much of it must be there, and how well known they count at most, because organisms come first. */
const PART = { disease: .1, word: .6, known: 40 };
/** When the last word of "pine tree" is left out: how well known the rest must be at least, how much better it has to fit, the same for a part ("apple blossom"), and how much per letter may be
 *  wrong in two words that belong together ("crane berry"). */
const SPARE = { fame: 40, lead: .45, part: .4, each: .08 };

/** A corrected spelling as it is written in the names that fit: "Russell's viper" if it is a whole name, and else "galapagos", and not "galapago", the singular form in which words are compared.
 *  fixed: it stays like this inside a sentence, because it is the name of a disease, a scientific name, or the beginning of some ("Petromyzon"). */
const written = ({ ws, ss, one }, es) => {
  const all = es.flatMap(e => forms(e).all.flat()), typed = ws.map((w, i) => (all.includes(w) ? w : all.find(x => single(x) === ss[i]) ?? w)).join(' '), [{ word, name, common }] = es, plain = n => words(n).join(' ');
  if (word) return { text: common.find(n => singles(words(n)) === one) ?? typed, fixed: true };
  if (plain(name) === typed) return { text: name, fixed: true };
  const science = !es.some(e => e.common.some(n => ` ${plain(n)} `.includes(` ${typed} `))) && es.find(e => plain(e.name).startsWith(`${typed} `));
  return science ? { text: science.name.slice(0, typed.length), fixed: true } : { text: common.find(n => plain(n) === typed) ?? typed, fixed: false };
};

const key = e => `${e.number} ${e.name}`;
/** The best first. */
const order = found => [...found.values()].sort((a, b) => b.worth - a.worth || b.e.fame - a.e.fame || (a.e.name < b.e.name ? -1 : 1));

/** A question, prepared for comparing. `whole`: its words are finished, so they cannot be the start of longer ones. */
const prepare = (ws, whole = false) => ({ ws, ss: ws.map(single), plain: ws.join(' '), one: singles(ws), whole });

/** All names of the best-known organisms in one long text, because looking for a word in there is much faster than going through the organisms one by one. */
class Crowd {
  constructor(all) {
    this.all = all;
    for (const part of ['text', 'ones']) {
      const pieces = all.map(e => forms(e)[part]), ends = new Uint32Array(pieces.length);
      let at = 0;
      pieces.forEach((piece, i) => ends[i] = at += piece.length + 1);
      this[part] = { whole: pieces.join('\n'), ends };
    }
  }

  /** Those that can fit the question: the word with the most letters is in one of their names. `inner`: also in the middle of a word. */
  with({ ws, ss }, inner = false) {
    const i = ws.reduce((best, w, k) => (w.length > ws[best].length ? k : best), 0), found = new Set();
    const look = ({ whole, ends }, word) => {
      let k = 0;
      for (let at = whole.indexOf(word); at >= 0; at = whole.indexOf(word, ends[k])) {
        let low = k, high = ends.length - 1;
        while (low < high) {
          const mid = low + high >> 1;
          if (ends[mid] <= at) low = mid + 1;
          else high = mid;
        }
        found.add(k = low);
      }
    };
    look(this.text, inner && i === ws.length - 1 && ws[i].length > 3 ? ws[i] : ` ${ws[i]}`);
    look(this.ones, ` ${ss[i]} `);
    return [...found].map(k => this.all[k]);
  }
}

export class NameSearch {
  constructor(read, landmarks = null) {
    this.read = read;
    this.landmarks = landmarks;
    this.files = new Map();
    this.picked = new Map();        // names picked by hand
  }

  /** `meta` is meta.json. */
  async start({ ranks, late = [], fixed = [] }) {
    this.ranks = ranks;
    this.fixed = new Map(fixed.map(([number, , rank, name]) => [`${number} ${name}`, rank]));
    this.late = new Set(late.map(([number]) => number));
    this.index = JSON.parse(text.decode(await this.read('search.json')));
    return this;
  }

  /** The best-known names. They may arrive a little later than the search is ready. */
  get crowd() {
    const all = this.landmarks?.all ?? [];
    if (this.people?.all.length !== all.length) {
      this.people = new Crowd(all);
      this.picked = new Map(all.filter(m => m.picked || m.older.length).map(m => [key(m), m]));
    }
    return this.people;
  }

  /** The names of the best-known organisms. titles: those that have several words, for comparing a question with them as a whole. firm: single words that are a name themselves ("wheat"), or one
   *  of the things in a name ("whale"). */
  get known() {
    const { crowd } = this;
    if (this.names?.crowd !== crowd) {
      const titles = new Map(), firm = new Set();
      for (const e of crowd.all) {
        for (const ws of forms(e).all) if (ws.length > 1 && !WIDE.test(single(ws.at(-1)))) titles.set(ws.join(' '), Math.max(titles.get(ws.join(' ')) ?? 0, renown(e.fame) / .6));
        if (e.fame >= NEAR.well) for (const { one, items, kind } of forms(e).names) if (kind === 'usual' || kind === 'other') for (const name of [one, ...items]) if (!name.includes(' ')) firm.add(name);
      }
      this.names = { crowd, titles: Spelling.of(titles, false), firm };
    }
    return this.names;
  }

  /** What is only needed once somebody searches: the words for the spelling correction, and the diseases and everyday words. Until then the search works without them. */
  warm() {
    return this.warming ??= Promise.all([this.read('spelling.bin').then(unzip), this.read('everyday.json')]).then(([spelling, everyday]) => {
      this.spelling = Spelling.from(spelling);
      this.everyday = new Crowd(entries(JSON.parse(text.decode(everyday))));
    }).catch(error => {
      this.warming = null;
      throw error;
    });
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

  /** The best answers first: { list, total, all, near, meant, asked, part, named }.
   *  near: so many answers at the beginning do not fit the question as it was typed. meant: what they fit instead, [{ text, fixed, many, cost, part }]: a corrected spelling, see `written`, how
   *  many of the answers it has, and how far it is from what was typed. If `part` is set there, it is a part of the question, because no name has all of its words.
   *  asked: what the other answers fit, which is the question without words such as "what is a". part: the same, if a word for a kind of thing was left out too ("pine tree").
   *  total: how many names fit, without those at the beginning. all: false if a longer question would find more. named: one of the best is called so, as a whole or by its last word.
   *  `everyday`: diseases and everyday words count too. They come as the entries of everyday.js. */
  async find(question, most = 40, everyday = false) {
    const all = words(question), typed = all.length > 1 && all[0] === 'the' ? all.slice(1) : all;             // "the flu"
    if (typed.join(' ').length < 2) return { list: [], total: 0, all: true, near: 0, meant: [], asked: question, part: '', named: false, short: true };
    const bare = typed.filter(w => !LITTLE.has(w)), core = bare.filter(w => !KINDS.has(single(w))), less = core.length > 0 && core.length < bare.length, ill = bare.some(w => ILL.has(single(w)));
    const look = async (ws, diseases = false) => {
      const asked = prepare(ws), answers = diseases ? { found: new Map(), all: true } : await this.answers(asked);
      if (everyday) this.sayings(asked).forEach((h, k) => (!diseases || h.e.disease) && answers.found.set(k, h));
      return answers.found.size ? { ...answers, asked } : null;
    };
    let fits = await look(typed), part = '';
    if (!fits && bare.length && bare.length < typed.length) fits = await look(bare);               // "what is a lion"
    if (!fits && less && ill) part = (fits = await look(core, true))?.asked.plain ?? '';           // "flu virus"
    // "maple leaf", "oak tree leaves", and "pine tree"
    const cut = (ws, out) => ws.slice(0, 1 + ws.findLastIndex(w => !out.has(single(w)))), shorter = (ws, than) => ws.length > 0 && ws.length < than.length;
    const whole = ill ? bare : cut(bare, PARTS), thing = cut(whole, KINDS), parts = shorter(whole, bare), last = single(bare.at(-1) ?? '');
    for (const ws of [parts && whole, parts && shorter(thing, whole) && thing, !ill && core.length === bare.length - 1 && KINDS.has(last) && core]) {
      const rest = ws.length && !part && await look(ws);
      if (rest && this.better(rest, fits, parts || last === 'tree', parts) && (last === 'tree' || !await this.together(bare, rest, look))) [fits, part] = [rest, rest.asked.plain];
    }
    let near = await this.nearly(fits?.asked ?? prepare(typed), fits ? order(fits.found) : [], everyday);
    if (!fits && !near.length && bare.length && bare.length < typed.length) near = await this.nearly(prepare(bare), [], everyday);
    if (!fits && !near.length && parts) part = (fits = await look(whole))?.asked.plain ?? '';       // "tea tree oil"
    if (!fits && !near.length && less) {
      if (!ill) part = (fits = await look(core))?.asked.plain ?? '';                               // "carnivorous plant"
      if (!fits) near = (await this.nearly(prepare(core), [], everyday)).map(g => ({ ...g, hits: g.hits.filter(h => !ill || h.e.disease) })).filter(g => g.hits.length && (ill || g.cost < core.join('').length * NEAR.each));
    }
    if (!fits && !near.length && !ill && bare.length > 1) near = await this.apart(bare.slice(0, APART.words), look, everyday);         // "Nile hippopotamus"

    const hits = fits ? order(fits.found) : [], first = new Map(), meant = [];
    const answer = (e, { one, plain }) => (e.word ? answered(e, name => singles(words(name)) === one, name => ` ${words(name).join(' ')}`.includes(` ${plain}`)) : e);
    near.forEach(({ fix, cost, hits: others, part = false }, i) => {
      const room = hits.length || near.length > 1 ? (part ? APART : NEAR).most[i] : most, before = first.size;
      for (const { e } of others) if (first.size - before < room && !first.has(e)) first.set(e, answer(e, fix));
      if (first.size > before) meant.push({ ...written(fix, others.map(h => h.e)), many: first.size - before, cost, part });
    });
    const rest = hits.filter(h => !first.has(h.e) && (h.fit > FIT.middle || !near.length)).map(h => answer(h.e, fits.asked));
    return {
      list: [...first.values(), ...rest].slice(0, most), total: rest.filter(e => !e.word).length, all: fits?.all ?? true, near: first.size, meant,
      asked: fits && fits.asked.ws.length < all.length ? fits.asked.plain : question, part, named: hits.slice(0, 4).some(h => !h.e.word && h.fit > FIT.last * .9),
    };
  }

  /** Whether the last two words, written together, are the name of something else that is well known: "cat fish" is not about cats, and "crane berry" not about cranes. */
  async together(ws, rest, look) {
    const both = ws.slice(-2).join(''), near = this.spelling?.known(both) >= 0 ? null : this.spelling?.near(both, false, 1)[0], fits = this.spelling && await look([near?.cost < both.length * SPARE.each ? near.word : both]);
    return !!fits && [...fits.found].some(([k, h]) => h.e.fame >= SPARE.fame && h.fit > Math.max(FIT.last * KIND.science[2], rest.found.get(k)?.fit ?? 0));
  }

  /** "Pine tree" is about pines, but "snake plant" is a name of its own: whether the question without its last word is the name of something much better known. In "cherry tree", it may also be
   *  one of several things in a name ("Almond, cherry, plum"). In "white flower" not, because that leads to butterflies. If nothing else fits a question about a part, the rest need not be that
   *  well known ("tea tree oil"). */
  better(rest, fits, listed, part) {
    const exact = (h, { one }) => forms(h.e).names.some(n => called(n, one)), found = [...rest.found.values()];
    const own = Math.max(0, ...[...fits?.found.values() ?? []].filter(h => exact(h, fits.asked)).map(h => h.worth));
    return found.some(h => h.fit > (listed ? FIT.last : FIT.listed) && h.e.fame >= SPARE.fame && h.worth > own + (part ? SPARE.part : SPARE.lead)) || (part && !fits && found.some(h => h.e.fame >= NEAR.sure && exact(h, rest.asked)));
  }

  /** If no name has all words of the question: what fits a part of them, with as many of the words as possible: [{ fix, hits, cost, part }], like the corrected spellings. Words that belong
   *  together have to stand in one name. */
  async apart(ws, look, everyday) {
    for (let size = ws.length - 1; size; size--) {
      const groups = [];
      for (let some = 1; some < 1 << ws.length; some++) {
        const part = ws.filter((_, i) => some >> i & 1);
        if (part.length !== size) continue;
        const fits = await look(part), near = !fits && size === 1 && (await this.nearly(prepare(part), [], everyday))[0], hits = fits ? order(fits.found) : near?.hits ?? [];
        if (hits.some(h => size === 1 || h.fit > FIT.mixed)) groups.push({ fix: fits?.asked ?? near.fix, hits, cost: Infinity, part: true });
      }
      groups.sort((a, b) => b.hits[0].worth - a.hits[0].worth);
      if (groups.length) return groups.filter(g => size > 1 || g.hits[0].worth > groups[0].hits[0].worth - APART.lead).slice(0, APART.most.length);
    }
    return [];
  }

  /** Everything that fits the words: Map from the number and name to { e, fit, worth }. */
  async answers(asked) {
    const found = new Map(), { ws } = asked, other = asked.ss.some((w, i) => w !== ws[i]);
    for (const m of this.crowd.with(asked, true)) this.add(found, m, this.fit(m, asked, true));
    const answers = await Promise.all([this.match(asked), other ? this.match(prepare(asked.ss, true)) : null, ws.length === 1 && ws[0].length > 3 ? this.match(prepare([ws[0][0], ws[0].slice(1)]), true) : null]);
    for (const answer of answers) for (const [fit, e] of answer?.hits || []) this.add(found, e, fit);
    if (answers[2]) for (const [, e] of answers[2].hits) this.add(found, e, e.fame >= 40 ? 1.2 : .1);
    return { found, all: !answers[0].hits.length || answers[0].all };
  }

  /** The diseases and everyday words that fit, see PART. A part counts only if it is one of a name that the box shows, and for an everyday word only if it is the beginning. */
  sayings(asked) {
    const found = new Map(), { one, plain } = asked;
    for (const e of this.everyday?.with(asked) ?? []) {
      const fit = this.fit(e, asked), own = Math.max(...forms(e).names.map((n, i) => {
        if (n.one === one) return 1;
        return i < e.also.length + 2 && (e.disease ? ` ${n.plain}`.includes(` ${plain}`) : n.plain.startsWith(plain)) ? plain.length / n.plain.length : 0;
      }));
      if (fit !== null && own >= (e.disease ? PART.disease : PART.word)) found.set(key(e), { e, fit, worth: fit + renown(own === 1 ? e.fame : Math.min(e.fame, PART.known)) });
    }
    return found;
  }

  /** The organism or group with exactly this scientific name, or null. If there are several, the living ones come first, and then the best known. A former name counts as well, but
      only if nothing else is called so today. */
  async named(name) {
    const best = list => list.sort((a, b) => (a.flags & FOUND.extinct) - (b.flags & FOUND.extinct) || b.fame - a.fame)[0], known = best(this.crowd.all.filter(m => m.name === name));
    if (known) return known;
    let former = null;
    for (const place of this.places(prepare(words(name), true))) {
      const names = await this.group(place), now = best(names.filter(e => e.name === name));
      if (now) return now;
      former ??= best(names.filter(e => e.older.includes(name)));
    }
    return former ?? null;
  }

  /** Adds an answer to a list, unless it is there already with a better name. */
  add(found, e, fit) {
    if (fit === null) return;
    const worth = fit + renown(e.fame) - (e.flags & FOUND.sample ? .3 : 0) - (e.flags & FOUND.loose ? .01 : 0), k = key(e);
    if (!(found.get(k)?.worth >= worth)) found.set(k, { e, fit, worth });
  }

  /** What fits corrected spellings of the question, if one of them is more likely than what was typed: [{ fix, hits }]. */
  async nearly(asked, hits, everyday = false) {
    if (!this.spelling || asked.plain.length < 4 || asked.ws.some(w => /\d/.test(w)) || hits.some(h => forms(h.e).names.some((n, i) => (called(n, asked.one) && h.e.fame >= (i < 2 ? NEAR.sure : NEAR.well)) || (h.e.fame >= NEAR.well && n.items.includes(asked.one))))) return [];
    // "wheat flour" is not "white four": a word that is the name of something well known is only corrected if the other words stay and this is the name of something ("grey tree frog", "gray treefrog"),
    // or leads to something well known ("crane berry"). Written together or apart, it may always be
    const { titles, firm } = this.known, sure = asked.ws.length > 1 ? asked.ss.filter(s => firm.has(s)) : [], typed = asked.ws.join('');
    const fair = ({ fix, hits }) => {
      const now = fix.ws.join(''), good = h => h.e.word || forms(h.e).names.some(n => called(n, fix.one)) || (h.e.fame >= NEAR.well && h.fit > FIT.last * KIND.science[2]);
      return sure.every(s => fix.ss.includes(s)) || now === typed || (asked.ws.some(w => w.length > 2 && now.includes(w)) && hits.some(good));
    };
    const likely = list => list.reduce((best, h) => Math.max(best, h.worth - h.fit * (1 - NEAR.fit)), -1), groups = new Map();
    // what was typed may be right although it is not well known: then only something much better is offered instead. That it is the middle of a long word says nothing: "egale" is in "senegalensis"
    const own = likely(hits.filter(h => h.fit > FIT.middle)) + (hits.length && asked.ws.every(w => this.spelling.known(w) >= 0) ? NEAR.doubt : 0);
    // the names with one of the possible words for each word of the question, sorted by the words that they have
    const take = (list, options, more) => {
      for (const e of list) {
        const { text, ones } = forms(e), chosen = [];
        for (const words of options) {
          const o = words.find(o => (o.open && text.includes(` ${o.word}`)) || ones.includes(` ${o.one} `));
          if (!o) break;
          chosen.push(o);
        }
        const cost = chosen.reduce((sum, o) => sum + o.cost, more);
        if (chosen.length < options.length || !cost) continue;
        const ws = chosen.map(o => o.word), plain = ws.join(' '), fix = groups.get(plain)?.fix ?? prepare(ws, !chosen.at(-1).open), fit = this.fit(e, fix);
        if (fit === null || fit <= FIT.mixed || (e.word && !forms(e).names.some(n => n.one === fix.one))) continue;
        if (!groups.has(plain)) groups.set(plain, { fix, cost, found: new Map() });
        this.add(groups.get(plain).found, e, fit);
      }
    };
    const readings = this.spelling.readings(asked.ws).map(({ options, cost }) => ({ options, cost, looked: options.reduce((best, list) => (list[0].word.length > best[0].word.length ? list : best)) }));
    for (const { options, cost, looked } of readings) for (const o of looked) for (const crowd of [this.crowd, ...(everyday && this.everyday ? [this.everyday] : [])]) take(crowd.with(prepare([o.word], !o.open)), options, cost);
    // the best-known names are in memory. The others come from the files, but only a few of these are read
    let read = 0;
    for (const { options, cost, looked } of readings) for (const o of [...looked].sort((a, b) => b.worth - a.worth).slice(0, NEAR.ways)) {
      const [place] = this.places(prepare([o.word], !o.open));
      if (!place) continue;
      if (!place.groups.every(([file]) => this.files.has(file)) && ++read > NEAR.files) break;
      take(await this.group(place), options, cost);
    }
    // a little-known name: its words are not among the known ones, but they are in the files that the beginning of the typed ones leads to
    if (!groups.size && !hits.length) for (const place of this.places(asked).slice(0, 2)) {
      const names = await this.group(place), words = new Map();
      for (const e of names) for (const n of forms(e).names) for (const w of n.ws) if (w.length > 2 && !/\d/.test(w)) words.set(w, Math.max(words.get(w) ?? 0, e.fame / 255));
      for (const { options, cost } of Spelling.of(words).readings(asked.ws)) take(names, options, cost);
      if (groups.size) break;
    }
    // the best-known names that are like the question as a whole: "empire penguin". Each word must be similar too: a "black and white bear" is no "black and white cobra"
    for (const { word, cost } of titles.near(asked.plain, !asked.whole)) {
      const fix = prepare(words(word), true), same = fix.ws.length === asked.ws.length, found = new Map();
      if (groups.has(word) || cost > asked.ws.join('').length * (same ? NEAR.each : NEAR.other)) continue;
      if (same && asked.ws.some((w, i) => between(w, fix.ws[i], !asked.whole && i === fix.ws.length - 1) > NEAR.word * Math.max(w.length, fix.ws[i].length))) continue;
      for (const e of this.crowd.with(fix)) this.add(found, e, this.fit(e, fix));
      groups.set(word, { fix, cost, found });
    }
    const good = [...groups.values()].map(g => ({ ...g, hits: order(g.found) })).filter(fair).map(g => ({ ...g, worth: likely(g.hits) - g.cost * WEIGH.cost })).sort((a, b) => b.worth - a.worth);
    return good.filter((g, i) => g.worth > own && g.worth > good[0].worth - NEAR.lead && good.findIndex(o => o.hits[0].e === g.hits[0].e) === i).slice(0, NEAR.most.length);
  }

  /** Where the words of the question are looked up, the best place first. Empty if one of them is nowhere. */
  places({ ws, whole: finished }) {
    const places = [];
    for (const [i, w] of ws.entries()) {
      if (w.length < 2 || SKIPPED.has(w) || /^\d+$/.test(w)) continue;
      const place = this.where(w), whole = this.index[w + '$'];
      if (!place) return [];
      // a finished word can be looked up as a whole word, unless everything about it is in one place anyway
      places.push(!place.all && (finished || i < ws.length - 1) && whole ? { groups: [whole], all: true, depth: w.length } : place);
    }
    return places.sort((a, b) => b.all - a.all || b.depth - a.depth);
  }

  /** The names in some groups of the files. Names picked by hand for the best-known organisms replace those in the files. */
  async group({ groups }) {
    const lists = await Promise.all(groups.map(async ([file, i]) => (await this.file(file))[i]));
    return lists.flat().map(e => this.picked.get(key(e)) ?? e);
  }

  /** Names in the search files in which every word of the question starts a word. `initial`: the first word is the first letter of a genus. */
  async match(asked, initial = false) {
    const { ws } = asked;
    for (const place of this.places(asked)) {
      const hits = [];
      for (const e of await this.group(place)) {
        const fit = initial ? this.initial(e, ws) : this.fit(e, asked);
        if (fit !== null) hits.push([fit, e]);
      }
      if (hits.length) return { hits, all: place.all };
    }
    return { hits: [], all: true };
  }

  /** "trex" and "ecoli": the first letter of the genus written without a space. */
  initial(e, [letter, rest]) {
    const { ws } = forms(e).names[0];
    return ws.length === 2 && ws[0][0] === letter && ws[1] === rest ? 0 : null;
  }

  /** How well the names of an organism fit the question, or null if they do not. `inner`: the last word may also be the middle of a word in one of its names of today. */
  fit(e, { ws, ss, plain, one, whole: finished }, inner = false) {
    const all = forms(e), last = ws.length - 1;
    let best = FIT.mixed;
    for (let i = 0; i <= last; i++) {
      if ((!finished && all.text.includes(` ${ws[i]}`)) || all.ones.includes(` ${ss[i]} `)) continue;
      if (!inner || ws[i].length < 4 || i < last || !all.today.includes(ws[i])) return null;
      best = ws[i].length > 5 && all.today.includes(`${ws[i]} `) ? FIT.end : FIT.middle;
    }
    for (const n of all.names) {
      const [whole, little, part] = KIND[n.kind];
      let fit = 0;
      if (called(n, one)) fit = FIT.whole * (little + (whole - little) * Math.min(1, e.fame / 60));
      else {
        for (const [i, item] of n.items.entries()) fit = Math.max(fit, listed(item, one, n.wide ? i : -1, n.items.length > 2));
        if (n.one === `${one} family` || n.one === `${one} order`) fit = FIT.family;
        else if (n.one.endsWith(` ${one}`)) fit = Math.max(fit, FIT.last);
        else if (n.one.startsWith(`${one} `)) fit = Math.max(fit, FIT.first);
        else if (` ${n.one}`.includes(` ${one} `)) fit = Math.max(fit, FIT.inside);
        else if (n.plain.startsWith(plain)) fit = Math.max(fit, FIT.begins + .2 * plain.length / n.plain.length);
        else if (` ${n.plain}`.includes(` ${plain}`)) fit = Math.max(fit, FIT.later);
        fit *= part;
      }
      best = Math.max(best, fit);
    }
    const science = all.names[0];
    if (last && science.plain === plain) best = 1.6;                                                     // "Panthera leo"
    else if (ws.length === 2 && ws[0].length === 1 && science.ws.length === 2 && science.ws[0][0] === ws[0]) {       // "T rex", "E coli"
      if (science.ws[1] === ws[1]) best = Math.max(best, e.fame >= 40 ? 1.2 : .5);
      else if (science.ws[1].startsWith(ws[1])) best = Math.max(best, .4);
    }
    return best;
  }
}
