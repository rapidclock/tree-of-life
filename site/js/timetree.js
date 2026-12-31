// TimeTree's dates for approved people. They come from the database behind the sign-in and are laid over the public tree in the browser.
// The file is made by pipeline/timetree.py and described in pipeline/MEMBERS.md.

import { numbers, parts, text, unzip } from './bytes.js';
import { KIND } from './tree-data.js';

const FORMAT = 1, AGE = 10000;
const SAME = 5;                     // the map uses the date in the public files

/** Why the map does not use TimeTree's date. */
export const WHY = { used: 0, key: 1, fossil: 2, order: 3 };

export class TimeTree {
  /** Unpacks the file. `meta` is that of the public tree: the file only fits the version it was made for. */
  static async from(bytes, meta) {
    let head, rest;
    try {
      [head, ...rest] = parts(await unzip(bytes), 8);
      head = JSON.parse(text.decode(head));
    } catch {
      throw new Error('This is not a file with TimeTree’s dates.');
    }
    if (head.format !== FORMAT || head.tree !== meta.version || head.points !== meta.points) throw new Error('This file was made for another version of the tree.');
    return new TimeTree(head, rest);
  }

  constructor(head, [stepB, state, placeB, ageB, ownB, idB, rangeB]) {
    this.head = head;
    const step = numbers(stepB), age = numbers(ageB), own = numbers(ownB), id = numbers(idB), range = numbers(rangeB), places = new DataView(placeB.buffer, placeB.byteOffset, placeB.byteLength), n = state.length;
    this.number = new Int32Array(n);
    this.state = state;
    this.place = new Float64Array(n).fill(-1);
    this.age = new Float64Array(n);             // calculated ages that are not in the public files
    this.own = new Array(n);
    for (let i = 0, number = 0, moved = 0; i < n; i++) {
      this.number[i] = number += step();
      if (state[i] & 128) this.place[i] = places.getUint16(2 * moved++, true) / 65535;
      if ((state[i] & 7) === KIND.calculated) this.age[i] = age() / AGE;
      if (!(state[i] & 8)) continue;
      const it = this.own[i] = { age: own() / AGE, id: id(), even: !!(state[i] & 16), why: state[i] >> 5 & 3 };
      if (!head.ranges) continue;
      it.studies = range();
      if (it.studies) [it.low, it.high] = [range() / AGE, range() / AGE];
    }
  }

  /** What this file says about the point with this number, or null: { kind, date, place }. `open` is its date in the public files, with its kind. */
  at(number, open) {
    let a = 0, b = this.number.length - 1;
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.number[m] < number) a = m + 1;
      else b = m;
    }
    if (this.number[a] !== number) return null;
    const own = this.own[a], uses = this.state[a] & 7, kind = uses === SAME ? open?.kind ?? 0 : uses, date = {};
    if (uses === SAME) Object.assign(date, open);
    else if (kind === KIND.timetree) date.age = own.age;
    else if (kind === KIND.calculated) date.age = this.age[a];
    if (own) date.timetree = own;
    // studies that the map does not use stay on the card
    if (uses !== SAME && (open?.kind === KIND.published || open?.kind === KIND.key)) date.others = open;
    delete date.kind;
    return { kind, date, place: this.place[a] };
  }
}
