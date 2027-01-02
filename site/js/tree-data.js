// The tree of life, loaded piece by piece from site/data. The format is described in pipeline/DATA.md.
// Works in the browser and in Node 20 or later. `read(path)` returns a promise of an ArrayBuffer or typed array.
//
// There are almost 3 million points, so what the map needs is kept in plain columns: `tree.tips[p]` is the number of organisms
// inside point p. A point p is a row in these columns, in the order of loading. Everything else comes from `tree.details(p)`.

import { list, numbers, parts, text, unzip } from './bytes.js';
import { ringOf, Scale } from './scale.js';

export const KIND = { none: 0, key: 1, published: 2, calculated: 3, timetree: 4 };       // the last one only for approved people
// unlisted and apart share a bit: one is for living organisms, the other for what comes from the fossil database, see isApart().
export const FLAG = { extinct: 1, form: 2, cross: 4, sample: 8, unlisted: 16, apart: 16, fossilId: 32, recent: 64, doubt: 128 };
const AGE = 10000;                  // ages are stored in units of 100 years
/** Ids from here on belong to the Catalogue of Life. There they are written as a number in base 29 with the characters below, such as "CTSGW". */
const CATALOGUE = 1e9, DIGITS = '23456789BCDFGHJKLMNPQRSTVWXYZ';
const LOADED = 65535;               // in `file`: nothing left to load

const COLUMNS = {
  parent: Int32Array,               // the point this one branches from, -1 for the root
  first: Int32Array,                // its first branch. The others are in the rows after it
  kids: Int32Array,                 // number of branches, 0 for an organism and for a group that is still to be loaded
  tips: Int32Array,                 // organisms inside, 1 for an organism
  size: Int32Array,                 // points inside, itself included
  gone: Int32Array,                 // extinct organisms inside
  number: Int32Array,               // place when the whole tree is read branch by branch
  rim: Int32Array,                  // number of its first organism, counted around the rim
  ring: Float32Array,               // where it splits, or where the line of an organism ends: 0 is the center, 1 is today
  turn: Float32Array,               // where the first of its branches does anything: splits, or leaves its first fossil
  end: Float32Array,                // where the last line inside ends, 1 is today
  file: Uint16Array,                // the file that holds its branches
  home: Uint16Array,                // the file it came from
  row: Uint16Array,                 // its line of text in that file
  named: Uint8Array,                // 1 if it has a line of text
  kind: Uint8Array,                 // kind of date, see KIND
  flags: Uint8Array,                // see FLAG
  uncertain: Uint8Array,            // how sure its place is, see DATA.md
  stem: Uint8Array,                 // 1 for an extinct group on the line that leads to a living group
  rank: Uint8Array,
  fame: Uint8Array,
  tint: Uint8Array,                 // place of its color in `tree.colors`
};

export class TreeData {
  constructor(read) {
    this.read = read;
    this.count = 0;
    this.loaded = 0;                // organisms loaded so far
    this.dates = new Map();         // point: { age, key } or { age, studies } or { age }. Without an age, if its studies do not fit the rest of the tree
    this.lives = new Map();         // point: when its fossils date from
    this.texts = [];                // for each file: its lines of text and the ids that go with them
    this.owners = [];               // for each file: the points whose branches it holds
    this.wanted = new Map();
    this.waiting = [];
    this.active = 0;
    this.layer = null;              // TimeTree's dates, see timetree.js
    this.onload = this.onfail = () => {};
  }

  async start() {
    const m = this.meta = JSON.parse(text.decode(await this.read('meta.json')));
    this.scale = new Scale(m.scale);
    this.ranks = m.ranks;
    // The browser only takes memory for the rows that are in use.
    for (const [name, Type] of Object.entries(COLUMNS)) this[name] = new Type(m.points);
    // Organisms that the tree files list as living by mistake, see extinct_late.csv in the pipeline.
    this.late = new Map(m.late.map(([number, id, says, source, life]) => [id, { number, says, source, life }]));
    this.lateNumbers = Int32Array.from(m.late, ([number]) => number).sort();
    m.extinct += m.late.length;
    // Groups with a wrong rank or name in the tree files, see groups_corrected.csv. Ids of the Paleobiology Database are below zero here.
    this.fixed = new Map((m.fixed || []).map(([number, id, rank]) => [id, rank]));
    this.colors = [...new Set(Object.values(m.tint)), '#ffe6bd'];
    this.count = 1;
    this.parent[0] = -1;
    this.tips[0] = m.tips;
    this.size[0] = m.size ?? m.points;
    this.gone[0] = m.extinct;
    this.ring[0] = ringOf(m.root.at);
    this.end[0] = 1;
    this.kind[0] = KIND.key;
    this.fame[0] = 255;
    this.tint[0] = this.colors.length - 1;
    this.dates.set(0, { age: m.root.age / AGE, key: 0 });
    this.owners[0] = [0];
    this.file[0] = 0;
    await this.want(0, Infinity);
    return this;
  }

  /* ---------- loading ---------- */

  /** Asks for a file. The ones with the highest priority go first. */
  want(file, priority) {
    let job = this.wanted.get(file);
    if (job) {
      job.priority = Math.max(job.priority, priority);
      return job.done;
    }
    job = { file, priority };
    job.done = new Promise((yes, no) => Object.assign(job, { yes, no }));
    job.done.catch(() => {});
    this.wanted.set(file, job);
    this.waiting.push(job);
    this.next();
    return job.done;
  }

  /** Forgets wishes that nobody has repeated lately, because the map has moved on. */
  settle() {
    this.waiting = this.waiting.filter(job => {
      job.priority *= .5;
      if (job.priority >= 1) return true;
      this.wanted.delete(job.file);
      return false;
    });
  }

  next() {
    while (this.active < 6 && this.waiting.length) {
      const job = this.waiting.reduce((a, b) => (b.priority > a.priority ? b : a));
      this.waiting.splice(this.waiting.indexOf(job), 1);
      this.active++;
      this.fetch(job.file).then(bytes => {
        this.add(job.file, bytes);
        job.yes();
        this.onload(job.file);
      }).catch(error => {
        job.no(error);
        this.onfail(error);
      }).finally(() => {
        this.wanted.delete(job.file);
        this.active--;
        this.next();
      });
    }
  }

  async fetch(file, tries = 3) {
    for (let i = 1; ; i++) {
      try {
        return await unzip(await this.read(`tree/${file}.bin`));
      } catch (error) {
        if (i === tries) throw error;
        await new Promise(wait => setTimeout(wait, 400 * i * i));
      }
    }
  }

  /** Adds the points of a file to the columns. */
  add(file, bytes) {
    const [headB, countB, state, flags, rankB, fameB, stubB, placeB, ageB, spanB, idB, textB] = parts(bytes, 12);
    const head = numbers(headB), count = numbers(countB), stub = numbers(stubB), age = numbers(ageB), span = numbers(spanB), id = numbers(idB);
    const places = new DataView(placeB.buffer, placeB.byteOffset, placeB.byteLength), owners = this.owners[file], ids = new Uint32Array(rankB.length);
    let i = 0, named = 0, placed = 0;
    const ringAt = age => ringOf(this.scale.place(age));

    for (let b = 0, blocks = head(); b < blocks; b++) {
      const owner = owners[b], kids = head(), n = head(), from = this.count, to = this.count = from + n;
      for (let p = from; p < to; p++, i++) {
        const s = state[i], branches = count();
        this.kids[p] = branches;
        this.flags[p] = flags[i];
        this.kind[p] = s >> 1 & 3;
        this.uncertain[p] = s >> 3 & 3;
        this.stem[p] = s >> 5 & 1;
        this.home[p] = file;
        this.file[p] = LOADED;
        this.end[p] = this.ring[p] = this.turn[p] = 1;
        if (s & 1) {
          this.tips[p] = stub();
          this.size[p] = stub();
          this.gone[p] = stub();
          const f = this.file[p] = stub();
          (this.owners[f] ||= [])[stub()] = p;
        } else if (!branches) {
          this.tips[p] = this.size[p] = 1;
          this.gone[p] = flags[i] & FLAG.extinct;
          this.loaded++;
        }
        if (branches || s & 1) this.ring[p] = ringOf(places.getUint16(2 * placed++, true) / 65535);
        if (this.kind[p]) {
          const date = this.readDate(this.kind[p], age);
          this.dates.set(p, date);
          if (!date.age) this.kind[p] = KIND.none;
        }
        if (s & 128) {
          const young = span(), young2 = young + span(), old2 = young + span(), old = old2 + span();
          this.lives.set(p, { first: [old / AGE, old2 / AGE], last: [young2 / AGE, young / AGE], finds: span() });
          this.end[p] = ringAt(young / AGE);
          if (!branches && !(s & 1)) this.ring[p] = this.end[p];
        }
        if (s & 64) {
          this.named[p] = 1;
          this.row[p] = named;
          this.rank[p] = rankB[named];
          this.fame[p] = fameB[named];
          ids[named] = id();
          if (!branches && !(s & 1) && !(flags[i] & FLAG.fossilId) && this.late.has(ids[named])) this.correct(p, this.late.get(ids[named]));
          const rank = branches ? this.fixed.get(flags[i] & FLAG.fossilId ? -ids[named] : ids[named]) : undefined;
          if (rank < 0) this.named[p] = 0;
          else if (rank !== undefined) this.rank[p] = rank;
          named++;
        }
      }
      this.join(owner, kids, from, to);
    }
    this.texts[file] = { bytes: textB, starts: lineStarts(textB, named), ids };
  }

  /** Marks an organism as extinct. `lay` counts it. */
  correct(p, { life }) {
    this.flags[p] |= FLAG.extinct;
    if (!life) return;
    const [old, old2, young2, young, finds] = life;
    this.lives.set(p, { first: [old, old2], last: [young2, young], finds });
    this.ring[p] = this.end[p] = this.scale.ring(young);
  }

  /** How many of the corrected organisms have a number from `from` to just before `to`. */
  lateIn(from, to) {
    const { lateNumbers } = this;
    let i = 0;
    while (i < lateNumbers.length && lateNumbers[i] < from) i++;
    const start = i;
    while (i < lateNumbers.length && lateNumbers[i] < to) i++;
    return i - start;
  }

  /** `studies`: what each study says, the oldest date first: { study, age }, and { low, high } if we know how sure the study is. */
  readDate(kind, age) {
    const date = {}, drawn = age() / AGE;
    if (drawn) date.age = drawn;
    if (kind === KIND.key) date.key = age();
    if (kind === KIND.published) {
      date.studies = Array.from({ length: age() }, () => {
        const code = age(), what = code & 3, says = { study: code >> 2, age: what === 1 || what === 2 ? age() / AGE : drawn };
        if (what > 1) [says.low, says.high] = [age() / AGE, age() / AGE];
        return says;
      });
    }
    return date;
  }

  /** Hangs a block of new points on its owner, and counts and numbers them. */
  join(owner, kids, from, to) {
    const { first, tips, size, gone, end } = this;
    let next = from;
    const adopt = (p, n) => {
      first[p] = next;
      for (const last = next + n; next < last; next++) this.parent[next] = p;
    };
    adopt(owner, kids);
    for (let p = from; p < to; p++) if (this.kids[p]) adopt(p, this.kids[p]);
    for (let p = to - 1; p >= from; p--) {
      if (!this.kids[p]) continue;
      let t = 0, s = 1, x = 0, last = 0;
      for (let c = first[p], z = c + this.kids[p]; c < z; c++) {
        t += tips[c];
        s += size[c];
        x += gone[c];
        last = Math.max(last, end[c]);
      }
      tips[p] = t;
      size[p] = s;
      gone[p] = x;
      end[p] = last;
    }
    this.kids[owner] = kids;
    this.file[owner] = LOADED;
    this.lay(owner);
    for (let p = from; p < to; p++) if (this.kids[p]) this.lay(p);
    if (this.layer) for (let p = from; p < to; p++) this.redate(p);
    this.meetNext(owner);
    for (let p = from; p < to; p++) this.meetNext(p);
  }

  /** Notes where the first branch of p does anything. */
  meetNext(p) {
    let near = 1;
    for (let c = this.first[p], z = c + this.kids[p]; c < z; c++) near = Math.min(near, this.starts(c));
    this.turn[p] = near;
  }

  /** Lays TimeTree's dates over what is loaded, and over everything that is loaded later. */
  layOver(layer) {
    this.layer = layer;
    for (let p = 0; p < this.count; p++) this.redate(p);
    for (let p = 0; p < this.count; p++) if (this.kids[p]) this.meetNext(p);
  }

  redate(p) {
    if (this.isTip(p)) return;
    const open = this.dates.get(p), news = this.layer.at(this.number[p], open && { kind: this.kind[p], ...open });
    if (!news) return;
    this.kind[p] = news.kind;
    this.dates.set(p, news.date);
    if (news.place >= 0) this.ring[p] = ringOf(news.place);
  }

  /** Where the line to p first shows something: its split, or its oldest fossil. */
  starts(p) {
    const life = this.kids[p] || this.file[p] !== LOADED ? null : this.lives.get(p);
    return life ? this.scale.ring(life.first[0]) : this.ring[p];
  }

  /** Numbers, places on the rim and colors of the branches of p. */
  lay(p) {
    let number = this.number[p] + 1, rim = this.rim[p];
    for (let c = this.first[p], z = c + this.kids[p]; c < z; c++) {
      this.number[c] = number;
      this.rim[c] = rim;
      this.gone[c] += this.lateIn(number, number += this.size[c]);
      rim += this.tips[c];
      const own = this.meta.tint[this.number[c]];
      this.tint[c] = own ? this.colors.indexOf(own) : this.tint[p];
    }
  }

  /* ---------- finding points ---------- */

  isTip(p) {
    return !this.kids[p] && this.file[p] === LOADED;
  }

  /** True for an extinct organism, and for a group in which everything is extinct. */
  isExtinct(p) {
    return this.gone[p] === this.tips[p];
  }

  /** True if only fossils of a group are here, while its living members are elsewhere on the tree: Rutaceae, the family of the oranges, is not one branch. */
  isApart(p) {
    return !!(this.flags[p] & FLAG.apart) && !!(this.flags[p] & FLAG.fossilId);
  }

  /** True for an organism that is extinct, and for a group that has died out as a whole. */
  hasDiedOut(p) {
    return this.isExtinct(p) && !this.isApart(p);
  }

  /** Where the living members of p first split from each other: p itself, or a point inside it if everything else in p is extinct. -1 if there is no such
   *  split, or if it is still to be loaded. */
  crown(p) {
    for (;;) {
      const living = this.branches(p).filter(c => !this.isExtinct(c));
      if (living.length !== 1) return living.length ? p : -1;
      [p] = living;
    }
  }

  /** Loads the branches of p if needed, and returns them. */
  async open(p) {
    if (this.file[p] !== LOADED) await this.want(this.file[p], Infinity);
    return this.branches(p);
  }

  branches(p) {
    return Array.from({ length: this.kids[p] }, (_, i) => this.first[p] + i);
  }

  /** The branch of p in which `column` (number or rim) holds value x. */
  within(p, column, x) {
    let a = this.first[p], b = a + this.kids[p] - 1;
    while (a < b) {
      const m = (a + b + 1) >> 1;
      if (column[m] <= x) a = m;
      else b = m - 1;
    }
    return a;
  }

  /** Is the point with this number p itself, or something inside it? */
  holds(p, number) {
    return number >= this.number[p] && number < this.number[p] + this.size[p];
  }

  /** The point with this number. Loads what lies on the way. */
  async locate(number) {
    if (!(number >= 0 && number < this.meta.points)) throw new RangeError(`no point ${number}`);
    let p = 0;
    while (this.number[p] !== number) {
      if (this.file[p] !== LOADED) await this.want(this.file[p], Infinity);
      p = this.within(p, this.number, number);
    }
    return p;
  }

  /** The points from the root to p. */
  line(p) {
    const out = [];
    for (; p >= 0; p = this.parent[p]) out.push(p);
    return out.reverse();
  }

  /* ---------- what is known about a point ---------- */

  /** The scientific name, or '' for a split without one. */
  name(p) {
    return this.details(p).name;
  }

  /** Everything about a point. The fields are described in DATA.md. Ages are in millions of years. */
  details(p) {
    const rank = this.ranks[this.rank[p]];
    const about = { name: '', common: [], also: [], older: [], page: '', nearly: [], id: 0, rank, flags: this.flags[p], uncertain: this.uncertain[p],
      line: !!this.stem[p], late: null, kind: this.kind[p], life: this.lives.get(p) || null, ...this.dates.get(p) };
    if (p === 0) return Object.assign(about, { name: this.meta.root.name, page: 'Life' });
    if (!this.named[p]) return about;
    const { bytes, starts, ids } = this.texts[this.home[p]], row = this.row[p];
    const [name, common, also, older, page, nearly] = text.decode(bytes.subarray(starts[row], starts[row + 1] - 1)).split('\t');
    about.name = name;
    about.id = ids[row];
    if (this.isTip(p) && !(about.flags & FLAG.fossilId)) about.late = this.late.get(about.id) || null;
    about.common = list(common);
    about.also = list(also).map(x => {
      const [name, r, common = ''] = x.split('|');
      return { name, rank: this.ranks[r], common };
    });
    about.older = list(older);
    about.page = page === '=' ? name : page === '~' ? about.common[0] : page || '';
    about.nearly = list(nearly).map(x => {
      const [name, r, common, inside, pure] = x.split('|');
      return { name, rank: this.ranks[r], common, inside: +inside, pure: +pure };
    });
    return about;
  }
}

/** An id as its source writes it, with the letter of the source in front: o is Open Tree, p the Paleobiology Database, c the Catalogue of Life. */
export function sourceId({ id, flags }) {
  if (flags & FLAG.fossilId) return `p${id}`;
  if (id < CATALOGUE) return `o${id}`;
  let key = '';
  for (let n = id - CATALOGUE; n; n = Math.floor(n / 29)) key = DIGITS[n % 29] + key;
  return `c${key}`;
}

/** Where each of n lines starts, and where the last one would be followed by another. */
function lineStarts(bytes, n) {
  const starts = new Uint32Array(n + 1);
  let k = 1;
  for (let i = 0; i < bytes.length; i++) if (bytes[i] === 10) starts[k++] = i + 1;
  if (n) starts[n] = bytes.length + 1;
  return starts;
}
