// Packs a file like the one from pipeline/timetree.py, with invented dates. Real ones never go into this repository.
import { gzipSync } from 'node:zlib';

function varints(values) {
  const out = [];
  for (let x of values) {
    for (; x > 127; x = Math.floor(x / 128)) out.push(x % 128 | 128);
    out.push(x);
  }
  return Buffer.from(out);
}

/** rows: [{ number, kind, place?, age?, own?: { age, id, even?, why?, studies?, low?, high? } }], kind 5 for "as in the public files". Ages in millions of years. */
export function pack(rows, meta, { ranges = false, dated = {}, ...more } = {}) {
  const units = age => Math.round(age * 10000), own = rows.filter(r => r.own).map(r => r.own);
  rows.sort((a, b) => a.number - b.number);
  const places = new Uint16Array(rows.filter(r => r.place != null).map(r => Math.round(r.place * 65535)));
  const head = { format: 1, tree: meta.version, points: meta.points, source: 'TimeTree 6', splits: own.length, ranges, dated: { key: 41, published: 0, calculated: 0, timetree: 0, ...dated }, ...more };
  const parts = [
    Buffer.from(JSON.stringify(head)),
    varints(rows.map((r, i) => r.number - (i ? rows[i - 1].number : 0))),
    Buffer.from(rows.map(r => r.kind | (r.own ? 8 : 0) | (r.own?.even ? 16 : 0) | (r.own?.why ?? 0) << 5 | (r.place != null ? 128 : 0))),
    Buffer.from(places.buffer),
    varints(rows.filter(r => r.kind === 3).map(r => units(r.age))),
    varints(rows.filter(r => r.own).map(r => units(r.own.age))),
    varints(rows.filter(r => r.own).map(r => r.own.id)),
    varints(ranges ? rows.filter(r => r.own).flatMap(({ own: o }) => (o.studies ? [o.studies, units(o.low), units(o.high)] : [0])) : []),
  ];
  const sizes = Buffer.alloc(parts.length * 4);
  parts.forEach((p, i) => sizes.writeUInt32LE(p.length, i * 4));
  return new Uint8Array(gzipSync(Buffer.concat([sizes, ...parts])));
}
