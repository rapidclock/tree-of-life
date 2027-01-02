// The best-known organisms and groups, and those with a picture. All of them are in memory from the start (see pipeline/landmarks.mjs).

import { list, text } from './bytes.js';

const GROUP = 8, PICKED = 16;       // the other bits are those of FOUND in search.js

export class Landmarks {
  constructor(read) {
    this.read = read;
    this.all = [];                  // best known first
    this.points = new Map();        // number of a point: the landmark there. Two names can share a point
    this.picked = new Map();        // number and name: the everyday names picked by hand
    this.pictures = new Map();      // the same for pictures
    this.ranges = new Map();        // the studies behind the fossil range of an organism, if it is not from the Paleobiology Database
    this.mistaken = new Set();      // fossils that have the fame and the article of a living namesake in the tree files
  }

  async start(ranks) {
    const { points, pictures, ranges, mistaken } = JSON.parse(text.decode(await this.read('landmarks.json')));
    for (const [number, rim, tips, fame, flags, rank, name, common, find, first, last] of points) {
      const mark = { number, rim, tips, fame, name, flags: flags & ~(GROUP | PICKED), group: !!(flags & GROUP), picked: !!(flags & PICKED), common: list(common), older: list(find), rank: ranks[rank],
        life: first === undefined ? null : [first, last] };
      this.all.push(mark);
      if (!this.points.has(number)) this.points.set(number, mark);
      if (mark.picked) this.picked.set(`${number} ${name}`, mark.common);
    }
    for (const [file, number, name, shows, author, license, terms, page, x, y, face] of pictures) this.pictures.set(number, { file, name, shows, author, license, terms, page, x, y, face });
    for (const [number, ...papers] of ranges) this.ranges.set(number, papers);
    this.mistaken = new Set(mistaken);
    return this;
  }

  /** Everyday names picked by hand for what has this name at this point, or null if those in the tree files are fine. */
  common(number, name) {
    return this.picked.get(`${number} ${name}`) ?? null;
  }

  /** How well known a point is: the number of Wikipedias with an article. */
  fame(number) {
    return this.points.get(number)?.fame ?? 0;
  }
}
