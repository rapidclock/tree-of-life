// How alike the genes of two organisms are (site/data/alike, made by pipeline/alike.py from Ensembl's comparison of genes). The trace shows it where two lines meet, see alike-box.js.
//
// The number for two organisms is that of the middle one of their genes: half of the genes are more alike, and half are less. Ensembl has compared about a thousand organisms, so most pairs have no
// number of their own. Then close relatives stand in for them, and the answer is a range. tests/alike.test.mjs checks how good these ranges are.

import { numbers, parts, unzip } from './bytes.js';
import { Facts } from './facts.js';

export const ENOUGH = 6;                   // so many relatives stand in for an organism, and so many pairs make a range. With fewer, the real number is outside the range more often. With more, the range gets wider

export class Alike extends Facts {
  constructor(read, version) {
    super(read, version, 'alike');
    this.list = null;               // the organisms in the order of their numbers, once they have loaded: { number, title, italic, fame, sets, parts }
    this.away = new Map();          // number of a species -> those of its strains in the list that have another place on the tree, as many microbes do
    this.sets = [];                 // the numbers of each set that has loaded
  }

  /** Loads the list of organisms, and returns what belongs to all of them. */
  async start() {
    const head = await this.about();
    this.low = head.low;
    this.list ||= head.genomes.map(([number, title, italic, fame, sets, parts]) => ({ number, title, italic: !!italic, fame, sets, parts }));
    this.away = new Map(head.away.map(([species, ...strains]) => [species, strains]));
    return head;
  }

  /** Loads the numbers that two picks can need. They are as in `compare`. */
  async load(a, b) {
    await this.start();
    const [one, two] = [a, b].map(pick => [...this.itself(pick).flat(), ...this.around(pick)].reduce((all, x) => all | this.list[x].sets, 0)), both = one & two;
    await Promise.all(Array.from({ length: 32 - Math.clz32(both) }, (_, n) => (both >> n & 1 ? this.open(n) : null)));
  }

  /** Loads one set, such as the vertebrates. */
  open(n) {
    this.sets[n] ||= { done: this.read(`${this.folder}/${n}.bin`).then(unzip).then(bytes => {
      const [percent, genes, shares] = parts(bytes, 3), next = numbers(genes), place = new Int16Array(this.list.length).fill(-1), share = new Uint8Array(2 * percent.length);
      let members = 0, at = 0;
      this.list.forEach((it, x) => {
        if (it.sets >> n & 1) place[x] = members++;
      });
      percent.forEach((known, i) => {
        if (known && known < this.low) share.set(shares.subarray(at, at += 2), 2 * i);
      });
      Object.assign(this.sets[n], { members, place, percent, share, genes: Uint32Array.from(percent, known => (known ? next() : 0)) });
    }).catch(error => {
      this.sets[n] = null;          // the next one who needs it tries again
      throw error;
    }) };
    return this.sets[n].done;
  }

  /** The organisms with a number from `from` to just before `to`, as places in the list. */
  inside([from, to]) {
    const out = [];
    for (let x = first(this.list, from); x < this.list.length && this.list[x].number < to; x++) out.push(x);
    return out;
  }

  /** Two organisms: { x, y, percent, genes, shares }, or null without a number. `genes`: how many were compared. `shares`: how many of the genes of each have a counterpart in the other, in
   *  percent. They are there only if `percent` is so low that it says little. */
  pair(x, y) {
    if (x === y) return null;
    const both = this.list[x].sets & this.list[y].sets, set = both && this.sets[31 - Math.clz32(both & -both)];         // the first set that holds both
    if (!set) return null;
    const turned = x > y, a = set.place[turned ? y : x], b = set.place[turned ? x : y], i = a * (2 * set.members - a - 1) / 2 + b - a - 1, percent = set.percent[i], shares = [set.share[2 * i], set.share[2 * i + 1]];
    return percent ? { x, y, percent, genes: set.genes[i], shares: percent >= this.low ? null : turned ? shares.reverse() : shares } : null;
  }

  pairs(a, b) {
    return a.flatMap(x => b.map(y => this.pair(x, y)).filter(Boolean));
  }

  /** The organisms that count as a pick itself: in its branch, or else in that of its species. There can be several lists. The first one fits best. */
  itself({ ranges, own, named }) {
    const some = named ? this.list.flatMap(({ title }, x) => (title === named || title.startsWith(`${named} `) ? [x] : [])) : [], strains = ([species]) => (this.away.get(species) || []).map(n => first(this.list, n));
    return [some, ...ranges.slice(0, own).flatMap(range => [strains(range), this.inside(range)])].filter(list => list.length);
  }

  /** All organisms on its side of the meeting. */
  around({ ranges }) {
    return this.inside(ranges.at(-1));
  }

  /** How alike two picks are: { low, high, pairs, own }, or null if nobody knows. A pick is { ranges, own, named }. `ranges`: the numbers, [from, to], of the pick and of every branch around it, up to
   *  the one that begins where the two lines meet. The first ones, as many as `own` says, are the pick itself and its species. `named`: the scientific name of a group that is not one branch, such as
   *  E. coli, because some of it is elsewhere. In the answer, `own` says for both whether the pairs have the pick itself. If not, they have its closest relatives. Everything must have loaded. */
  compare(a, b) {
    const [mine, yours] = [a, b].map(pick => this.itself(pick)[0]);
    if (mine && yours && mine.every(x => yours.includes(x))) return null;                // a species and its own strain, in two places on the tree
    for (const one of this.itself(a)) {
      for (const two of this.itself(b)) {
        const pairs = this.pairs(one, two);
        if (pairs.length) return answer(pairs, [true, true]);
      }
    }
    const known = (some, others) => some.filter(x => others.some(y => this.pair(x, y)));
    const near = (pick, others) => {
      const some = known(this.around(pick), others);
      return pick.ranges.map(([from, to]) => some.filter(x => this.list[x].number >= from && this.list[x].number < to)).find(list => list.length >= ENOUGH) || some;
    };
    const [one, two] = [[a, b], [b, a]].map(([pick, other]) => this.itself(pick).map(some => known(some, this.around(other))).find(some => some.length));
    const half = one && !two ? this.pairs(one, near(b, one)) : two && !one ? this.pairs(near(a, two), two) : [];
    if (half.length >= ENOUGH) return answer(half, [!!one, !!two]);
    const some = near(a, this.around(b)), pairs = this.pairs(some, near(b, some));
    if (half.length && half.length >= pairs.length) return answer(half, [!!one, !!two]);
    return pairs.length ? answer(pairs, [false, false]) : null;
  }
}

function answer(pairs, own) {
  const percent = pairs.map(x => x.percent);
  return { low: Math.min(...percent), high: Math.max(...percent), pairs, own };
}

/** The place of the first one whose number is not below n. */
function first(list, n) {
  let a = 0, b = list.length;
  while (a < b) {
    const middle = (a + b) >> 1;
    if (list[middle].number < n) a = middle + 1;
    else b = middle;
  }
  return a;
}
