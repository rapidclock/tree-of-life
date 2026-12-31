// Reads the tree and the search files in site/data. The format is described in pipeline/DATA.md.
// Works in the browser and in Node 18 or later. `read(path)` returns a promise of an ArrayBuffer or typed array.

const text = new TextDecoder();

async function unzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function parts(bytes, n) {
  const view = new DataView(bytes.buffer, bytes.byteOffset), out = [];
  let at = n * 4;
  for (let i = 0; i < n; i++) {
    const size = view.getUint32(i * 4, true);
    out.push(bytes.subarray(at, at + size));
    at += size;
  }
  return out;
}

// Whole numbers of any size, 7 bits to a byte.
function numbers(bytes) {
  let at = 0;
  return () => {
    let x = 0, unit = 1;
    for (;;) {
      const b = bytes[at++];
      x += (b & 127) * unit;
      if (b < 128) return x;
      unit *= 128;
    }
  };
}

export const KIND = { none: 0, key: 1, published: 2, calculated: 3 };
export const FLAG = { extinct: 1, form: 2, cross: 4, sample: 8, unlisted: 16, fossilId: 32, recent: 64, doubt: 128 };
export const UNCERTAIN = ['', 'Only a broad group is known', 'Older than its group, so it was moved back', 'Its group is not one branch'];
export const FOUND = { loose: 1, extinct: 2, sample: 4 };
const AGE = 10000;                  // ages are stored in units of 100 years

const list = s => (s ? s.split(';') : []);

/** Points of one tree file: [{root, kids, points}] with the points in reading order. Ages are in millions of years. */
export async function decodeTree(zipped, ranks) {
  const [headB, countB, state, flags, rankB, fameB, stubB, placeB, ageB, spanB, idB, names] = parts(await unzip(zipped), 12);
  const head = numbers(headB), count = numbers(countB), stub = numbers(stubB), age = numbers(ageB), span = numbers(spanB), id = numbers(idB);
  const place = new DataView(placeB.buffer, placeB.byteOffset, placeB.byteLength), lines = text.decode(names).split('\n');
  const blocks = [];
  let i = 0, named = 0, placed = 0;
  for (let b = head(); b > 0; b--) {
    const kids = head(), points = [];
    for (let n = head(); n > 0; n--, i++) {
      const s = state[i], f = flags[i], p = { kids: count(), flags: f, uncertain: s >> 3 & 3, line: !!(s & 32), kind: s >> 1 & 3 };
      if (s & 1) p.more = { tips: stub(), size: stub(), extinct: stub(), file: stub(), block: stub() };
      p.at = p.kids || p.more ? place.getUint16(2 * placed++, true) / 65535 : 1;
      if (p.kind) {
        p.age = age() / AGE;
        if (p.kind === KIND.key) p.key = age();
        if (p.kind === KIND.published) {
          const n = age();
          p.low = p.high = p.age;
          if (n > 1) { p.low = age() / AGE; p.high = age() / AGE; }
          p.studies = Array.from({ length: n }, age);
        }
      }
      if (s & 128) {
        const young = span(), young2 = young + span(), old2 = young + span(), old = old2 + span();
        p.life = { first: [old / AGE, old2 / AGE], last: [young2 / AGE, young / AGE], finds: span() };
      }
      if (s & 64) {
        const [name, common, also, older, page, nearly] = lines[named].split('\t');
        p.id = id();
        p.name = name;
        p.common = list(common);
        p.also = list(also).map(x => { const [n, r, c] = x.split('|'); return { name: n, rank: ranks[r], common: c || '' }; });
        p.older = list(older);
        p.nearly = list(nearly).map(x => { const [n, r, c, inside, pure] = x.split('|'); return { name: n, rank: ranks[r], common: c, inside: +inside, pure: +pure }; });
        p.page = page === '=' ? name : page === '~' ? p.common[0] : page || '';
        p.rank = ranks[rankB[named]];
        p.fame = fameB[named++];
      }
      points.push(p);
    }
    blocks.push({ kids, points });
  }
  return blocks;
}

/** Groups of names in one search file. */
export async function decodeSearch(zipped, ranks) {
  const [headB, idB, rankB, fameB, flagB, names] = parts(await unzip(zipped), 6);
  const head = numbers(headB), step = numbers(idB), lines = text.decode(names).split('\n'), out = [];
  let k = 0;
  for (let g = head(); g > 0; g--) {
    const group = [];
    let number = 0;
    for (let n = head(); n > 0; n--, k++) {
      const d = step();
      number += d % 2 ? -(d + 1) / 2 : d / 2;
      const [name, common, older] = lines[k].split('\t');
      group.push({ number, name, common: list(common), older: list(older), rank: ranks[rankB[k]], fame: fameB[k], flags: flagB[k] });
    }
    out.push(group);
  }
  return out;
}

export function words(s) {
  return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’]/g, '').match(/[a-z0-9]+/g) || [];
}

/** The tree, loaded piece by piece. */
export class TreeData {
  constructor(read) {
    this.read = read;
    this.files = new Map();
    this.found = new Map();
  }

  async start() {
    const json = async name => JSON.parse(text.decode(await this.read(name)));
    [this.meta, this.index] = await Promise.all([json('meta.json'), json('search.json')]);
    const m = this.meta;
    this.root = { number: 0, parent: null, name: m.root.name, common: [], also: [], older: [], page: 'Life', id: 0, rank: '', fame: 255, flags: 0,
      uncertain: 0, line: false, kind: KIND.key, key: 0, age: m.root.age / AGE, at: m.root.at, tips: m.tips, size: m.points, extinct: m.extinct, first: 0, branches: null,
      more: { file: 0, block: 0 } };
    return this;
  }

  file(f) {
    if (!this.files.has(f)) {
      const wait = this.read(`tree/${f}.bin`).then(b => decodeTree(b, this.meta.ranks));
      wait.catch(() => this.files.delete(f));
      this.files.set(f, wait);
    }
    return this.files.get(f);
  }

  /** Branches of a point. Loads the file that holds them when needed. */
  async open(point) {
    if (point.branches || !point.more) return point.branches || [];
    const { kids, points } = (await this.file(point.more.file))[point.more.block];
    if (point.branches) return point.branches;
    let next = kids;
    const own = points.slice(0, kids);
    for (const p of points) {
      p.branches = p.more ? null : points.slice(next, next += p.kids);
      if (!p.more) for (const c of p.branches) c.parent = p;
    }
    for (const p of own) p.parent = point;
    for (let i = points.length - 1; i >= 0; i--) {
      const p = points[i];
      if (p.more) Object.assign(p, { tips: p.more.tips, size: p.more.size, extinct: p.more.extinct });
      else if (!p.kids) Object.assign(p, { tips: 1, size: 1, extinct: p.flags & FLAG.extinct ? 1 : 0 });
      else {
        p.tips = p.extinct = 0;
        p.size = 1;
        for (const c of p.branches) { p.tips += c.tips; p.size += c.size; p.extinct += c.extinct; }
      }
    }
    // Every point has a number, counted along the branches, and a first place on the rim.
    const number = p => {
      let n = p.number + 1, rim = p.first;
      for (const c of p.branches) { c.number = n; c.first = rim; n += c.size; rim += c.tips; }
    };
    point.branches = own;
    number(point);
    for (const p of points) if (p.branches && p.branches.length) number(p);
    return own;
  }

  /** The point with this number. */
  async locate(number) {
    let p = this.root;
    while (p.number !== number) {
      const branches = await this.open(p);
      p = branches.findLast(c => c.number <= number);
      if (!p || number >= p.number + p.size) throw new RangeError(`no point ${number}`);
    }
    return p;
  }

  /** From the root to a point. */
  line(point) {
    const out = [];
    for (let p = point; p; p = p.parent) out.push(p);
    return out.reverse();
  }

  /** Where names with a word that starts with `start` are kept, or null when there are none. */
  where(start) {
    const { index } = this;
    for (let n = 1; n <= start.length; n++) {
      const k = start.slice(0, n);
      if (index[k]) return { groups: [index[k]], all: true };
      if (n === start.length && index[k + '^']) return { groups: [index[k + '$'], index[k + '^']].filter(Boolean), all: false };
      if (!index[k + '^']) return null;
    }
    return null;
  }

  async group([file, i]) {
    if (!this.found.has(file)) {
      const wait = this.read(`search/${file}.bin`).then(b => decodeSearch(b, this.meta.ranks));
      wait.catch(() => this.found.delete(file));
      this.found.set(file, wait);
    }
    return (await this.found.get(file))[i];
  }

  /** Names in which every word of the question starts a word. Best matches first. */
  async search(question, most = 40) {
    const asked = words(question), whole = asked.join(' ');
    const places = asked.filter(w => w.length > 1).map(w => this.where(w));
    if (!places.length || places.includes(null)) return { list: [], total: 0, all: true };
    const place = places.find(p => p.all) || places[0], seen = new Set(), hits = [];
    for (const e of (await Promise.all(place.groups.map(g => this.group(g)))).flat()) {
      const key = e.number + e.name;
      if (seen.has(key)) continue;
      seen.add(key);
      const science = words(e.name), everyday = e.common.map(words), former = e.older.map(words), every = [science, ...everyday, ...former].flat();
      if (!asked.every(w => every.some(x => x.startsWith(w)))) continue;
      const same = x => x.join(' ') === whole;
      let score = Math.min(e.fame, 200);
      if (same(science)) score += 450;
      else if (everyday.length && same(everyday[0])) score += 420;
      else if (everyday.some(same)) score += 300;
      else if (former.some(same)) score += 250;
      else if (everyday.some(x => x.join(' ').startsWith(whole)) || science.join(' ').startsWith(whole)) score += 70;
      // "T rex": the first letter of the genus and the species
      if (asked.length === 2 && asked[0].length === 1 && science.length === 2 && science[1] === asked[1]) score += 260;
      if (e.flags & FOUND.sample) score -= 60;
      if (e.flags & FOUND.loose) score -= 10;
      hits.push([score, e]);
    }
    hits.sort((a, b) => b[0] - a[0] || (a[1].name < b[1].name ? -1 : 1));
    return { list: hits.slice(0, most).map(h => h[1]), total: hits.length, all: place.all };
  }
}
