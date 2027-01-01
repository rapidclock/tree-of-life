// Finds places for the viruses after the groups in the official list have changed. It is not needed otherwise, and does not belong to the build of the tree.
// Reads virus_list.json, which virus_map.py makes, and the map as it is now. Writes virus_layout.json, from which virus_map.py makes the new map.
//
// What has not changed stays where it is, so that people find their way on the new map. In an island that has changed:
// 1. What is new starts at the free place that is closest to the branching point of its group.
// 2. If something has grown and touches a neighbor now, both move apart, and so do their neighbors, until nothing touches.
// 3. settle() moves and turns families and whole groups, many times, and keeps what makes the island smaller, its branches shorter, or fewer of them run over others.
//    The gaps between groups stay: the higher the rank, the wider the gap.
// At the end the islands make room for each other. The same list always leads to the same map. One unit of length is the room for one species.
import { readFile, writeFile } from 'node:fs/promises';

const RANKS = ['Kingdom', 'Phylum', 'Subphylum', 'Class', 'Order', 'Suborder'];          // as in virus_map.py
const GAP = { Kingdom: 3.4, Phylum: 3, Subphylum: 2.5, Class: 2.1, Order: 1.6, Suborder: 1.25 };
const TURN = 2 * Math.PI, GOLDEN = 2.39996323, MOVES = 400000;
const LOOSE = 1.9;                                  // free room around what has no realm
const work = process.env.TREE_WORK ?? new URL('../.cache/work', import.meta.url).pathname, { hypot, max, min, sqrt, abs } = Math;
let seed = 7;
const random = () => (seed = seed * 48271 % 2147483647) / 2147483647, either = size => (random() - .5) * size;

/* ---------- the groups in the list ---------- */

const keysOf = g => (g.key ? [g.key] : [`${g.rank} ${g.name}`, ...g.same.map(([rank, name]) => `${rank} ${name}`)]);
const above = g => (g ? [...keysOf(g), ...above(g.up)] : []), parts = g => [...g.groups.values(), ...g.families.values()];

/** The realms with everything in them: { name, rank, same: other groups with the same members, groups, families, n: species }. */
function realmsOf(rows) {
  const realms = new Map(), child = (all, key, make) => all.get(key) ?? all.set(key, make()).get(key), group = (name, rank) => () => ({ name, rank, same: [], groups: new Map(), families: new Map(), n: 0 });
  for (const r of rows) {
    let g = child(realms, r.Realm || '?', group(r.Realm || '?', 'Realm'));
    g.n++;
    for (const rank of RANKS.filter(rank => r[rank])) {
      g = child(g.groups, `${rank} ${r[rank]}`, group(r[rank], rank));
      g.n++;
    }
    // some subfamilies and many genera belong to no family. They are drawn like one
    const key = r.Family ? `Family ${r.Family}` : r.Subfamily ? `Subfamily ${r.Subfamily}` : `Genus ${r.Genus}`;
    const f = child(g.families, key, () => ({ key, name: r.Family || r.Subfamily, alone: !r.Family && !!r.Subfamily, same: [], genera: new Map(), n: 0 }));
    f.n++;
    child(f.genera, r.Genus, () => ({ name: r.Genus, sub: f.alone ? '' : r.Subfamily, species: [] })).species.push(r.Species);
  }
  realms.forEach(merge);
  return realms;
}

/** A group with only one group or one family inside has the same members as that one. The map shows them as one. */
function merge(g) {
  while (g.groups.size === 1 && !g.families.size) {
    const [only] = g.groups.values();
    g.same.push([only.rank, only.name]);
    Object.assign(g, { groups: only.groups, families: only.families });
  }
  for (const [key, inside] of [...g.groups]) {
    merge(inside);
    const [only] = inside.families.values();
    if (inside.groups.size || inside.families.size > 1 || !only.name) continue;
    only.same = [[inside.rank, inside.name], ...inside.same];
    g.groups.delete(key);
    g.families.set(only.key, only);
  }
}

/* ---------- the map as it is now ---------- */

/** Key of a realm, group, or family -> its place, from the middle of its island. Genera count from the middle of their family, and species from the middle of their genus. */
function placesOf({ realms, groups, families, subfamilies, genera, at }) {
  const was = new Map(), dots = Buffer.from(at, 'base64'), realm = i => [`Realm ${realms[i][0]}`], all = families.map(([name, r, x, y, size, n, up, , alone]) => ({ name, alone, x, y, r: size, up, realm: r, genera: new Map() }));
  const up = (i, r) => (i < 0 ? realm(r) : groups[i][0].map(([rank, name]) => `${RANKS[rank]} ${name}`)), line = (i, r) => (i < 0 ? realm(r) : [...up(i, r), ...line(groups[i][1], r)]);
  const put = (key, place, i, r) => was.set(key, Object.assign(place, { up: new Set(up(i, r)), line: new Set(line(i, r)) }));
  const room = (x, y, r) => min(...all.filter(f => f.realm === r).map(f => hypot(f.x - x, f.y - y) - f.r));          // around a branching point
  realms.forEach(([name, , r, x, y], i) => was.set(`Realm ${name}`, { x, y, r, room: room(x, y, i) }));
  for (const [names, i, r, x, y] of groups) for (const [rank, name] of names) put(`${RANKS[rank]} ${name}`, { x, y, room: room(x, y, r) }, i, r);
  let first = 0;
  for (const [name, i, x, y, r, n, sub] of genera) {
    const f = all[i];
    if (!f.genera.size) put(f.name ? `${f.alone ? 'Subfamily' : 'Family'} ${f.name}` : `Genus ${name}`, Object.assign(f, { first }), f.up, f.realm);
    const place = k => [dots.readInt16LE((first + k) * 4) / 128 - f.x - x, dots.readInt16LE((first + k) * 4 + 2) / 128 - f.y - y];
    f.genera.set(name, { x, y, r, sub: subfamilies[sub] ?? '', order: f.genera.size, at: Array.from({ length: n }, (_, k) => place(k)) });
    first += n;
  }
  return was;
}

/* ---------- species in a genus, genera in a family ---------- */

/** Up to seven species stand on a ring, more in a spiral. */
function layGenus(g, was) {
  const n = g.species.length, turn = random() * TURN, few = n < 8;
  if (was?.at.length === n) return Object.assign(g, { at: was.at, r: was.r });
  const far = i => (n === 1 ? 0 : few ? max(.95, .55 / Math.sin(Math.PI / n)) : .64 * sqrt(i + 2.2)), angle = i => turn + i * (few ? TURN / n : GOLDEN);
  return Object.assign(g, { at: g.species.map((_, i) => [far(i) * Math.cos(angle(i)), far(i) * Math.sin(angle(i))]), r: far(n - 1) + .55 });
}

/** The middle and the radius of the smallest circle around other circles. */
function around(circles) {
  let x = 0, y = 0;
  const reach = () => circles.reduce((most, c) => max(most, hypot(c.x - x, c.y - y) + c.r), 0);
  for (const c of circles) x += c.x / circles.length, y += c.y / circles.length;
  for (let step = reach() / 2, r = reach(); step > 1e-4; step *= .995) {
    const [x0, y0] = [x, y], a = random() * TURN;
    x += step * Math.cos(a);
    y += step * Math.sin(a);
    const now = reach();
    if (now < r) r = now;
    else [x, y] = [x0, y0];
  }
  return { x, y, r: reach() };
}

/** Puts circles close together, one after the other: each touches two others, close to the middle and to those of the same kind. */
function pack(circles) {
  const done = [];
  for (const c of circles) {
    const kin = done.filter(o => c.kind && o.kind === c.kind), x0 = kin.reduce((a, o) => a + o.x / kin.length, 0), y0 = kin.reduce((a, o) => a + o.y / kin.length, 0);
    let best = [done.length ? done[0].r + c.r : 0, 0], low = Infinity;
    for (const a of done) for (const b of done) {
      const d = hypot(b.x - a.x, b.y - a.y), p = a.r + c.r, q = b.r + c.r;
      if (a === b || d > p + q) continue;
      const along = (d * d + p * p - q * q) / (2 * d), up = sqrt(max(0, p * p - along * along)), x = a.x + ((b.x - a.x) * along - (b.y - a.y) * up) / d, y = a.y + ((b.y - a.y) * along + (b.x - a.x) * up) / d;
      const cost = hypot(x, y) + (kin.length ? .7 * hypot(x - x0, y - y0) : 0);
      if (cost < low && done.every(o => hypot(o.x - x, o.y - y) > o.r + c.r - 1e-6)) [best, low] = [[x, y], cost];
    }
    [c.x, c.y] = best;
    done.push(c);
  }
  return around(circles);
}

/** Returns whether the family has changed. */
function layFamily(f, was) {
  const genera = f.list = [...f.genera.values()], old = g => was?.genera.get(g.name), size = new Map();
  for (const g of genera) layGenus(g, old(g));
  if (genera.length === was?.genera.size && genera.every(g => old(g)?.r === g.r && old(g).sub === g.sub)) {
    for (const g of genera) Object.assign(g, { x: old(g).x, y: old(g).y });
    genera.sort((a, b) => old(a).order - old(b).order);
    f.r = was.r;
    return false;
  }
  for (const g of genera) size.set(g.sub, (size.get(g.sub) ?? 0) + g.r ** 2);
  genera.sort((a, b) => !a.sub - !b.sub || size.get(b.sub) - size.get(a.sub) || a.sub.localeCompare(b.sub) || b.r - a.r);
  const circles = genera.map(g => ({ r: g.r + (genera.length > 1 ? .3 : 0), kind: g.sub })), { x, y, r } = pack(circles);
  genera.forEach((g, i) => Object.assign(g, { x: circles[i].x - x, y: circles[i].y - y }));
  f.r = r;
  return true;
}

/* ---------- families and groups in an island ---------- */

/** One island: its groups and families, where they start, and whether that differs from the map as it is now. `near`: the free room between families of the same group. */
class Island {
  constructor(root, was, near) {
    this.groups = [];
    this.families = [];
    this.changed = false;
    const open = (g, up) => {
      g.up = up;
      this.groups.push(g);
      for (const inside of g.groups.values()) open(inside, g);
      for (const f of g.families.values()) this.families.push(Object.assign(f, { up: g, line: lineOf(g) }));
    }, lineOf = g => (g ? [g, ...lineOf(g.up)] : []);
    open(root, null);
    const { groups, families } = this, scale = max(.5, min(1, sqrt(root.n / 6500)));
    for (const f of families) this.changed = (f.piece ? f.changed : layFamily(f, was.get(f.key))) || this.changed;
    this.near = near ?? (families.length > 300 ? .5 : .75);
    for (const g of groups) {
      const inside = families.filter(f => f.line.includes(g));
      g.gap = max(.9, (GAP[g.rank] ?? 3.4) * scale);
      g.size = inside.reduce((a, f) => a + f.r ** 2, 0);
      g.clear = min(1.5, .35 + .08 * sqrt(g.size)) * scale;          // room around the branching point
    }
    this.start(was);
  }

  /** What stayed in its group keeps its place. So does what has a step more or less above it now. */
  start(was) {
    const { groups, families } = this, old = thing => {
      const place = keysOf(thing).map(key => was.get(key)).find(Boolean);
      return place && (!thing.up || above(thing.up).some(key => place.up.has(key)) || keysOf(thing.up).some(key => place.line.has(key))) ? place : null;
    };
    const fresh = [], put = [];
    for (const thing of [...groups, ...families]) {
      const place = old(thing);
      if (!place) {
        fresh.push(thing);
        continue;
      }
      put.push(Object.assign(thing, { x: place.x, y: place.y }));
      if (thing.groups) thing.clear = min(thing.clear, place.room);
    }
    if (!fresh.length && !this.changed) return;
    this.changed = true;
    for (const thing of fresh.sort((a, b) => !a.groups - !b.groups || b.r - a.r)) {
      const from = thing.up ?? { x: 0, y: 0 };
      for (let k = 0; ; k++) {
        const x = from.x + .5 * sqrt(k) * Math.cos(k * GOLDEN), y = from.y + .5 * sqrt(k) * Math.sin(k * GOLDEN);
        const touches = o => {
          const room = hypot(o.x - x, o.y - y) - (o.r ?? o.clear) - (thing.r ?? thing.clear);
          return room < 0 || (thing.r && o.r && room < 2 * GAP.Kingdom && room < this.gap(thing, o));
        };
        if (put.some(touches)) continue;
        put.push(Object.assign(thing, { x, y }));
        break;
      }
    }
  }

  /** The free room between two families: that of the groups that part them. */
  gap(a, b) {
    const wide = (g, line) => {
      let gap = this.near;
      for (; !line.includes(g); g = g.up) ({ gap } = g);
      return gap;
    };
    return wide(a.up, b.line) + wide(b.up, a.line) - this.near;
  }

  /** Makes the island denser. Every group may move and turn as one piece, every family and every branching point may move alone. */
  settle() {
    const { groups, families } = this, N = families.length, M = groups.length, id = new Map(groups.map((g, i) => [g, i])), column = (list, value) => Float64Array.from(list, value);
    const X = column(families, f => f.x), Y = column(families, f => f.y), R = column(families, f => f.r), AREA = R.map(r => r * r), IN = Int32Array.from(families, f => id.get(f.up)), LINE = families.map(f => !!f.name);          // genera without a family have no line
    const JX = column(groups, g => g.x), JY = column(groups, g => g.y), CLEAR = column(groups, g => g.clear), UP = Int32Array.from(groups, g => id.get(g.up) ?? -1), WEIGHT = column(groups, g => .4 + min(1.8, sqrt(g.n) / 32));
    const need = new Float64Array(N * N), all = AREA.reduce((a, b) => a + b, 0), inGroup = (i, g) => i === g || (i >= 0 && inGroup(UP[i], g));
    families.forEach((a, i) => families.slice(0, i).forEach((b, k) => { need[i * N + k] = need[k * N + i] = this.gap(a, b) + a.r + b.r; }));
    const inside = groups.map((_, g) => [families.map((_, i) => i).filter(i => inGroup(IN[i], g)), groups.map((_, i) => i).filter(i => inGroup(i, g))]);
    const moving = new Uint8Array(N), turning = new Uint8Array(M);
    let cx = 0, cy = 0;

    /* what counts: a small circle around everything, and short branches that do not run over others */
    const over = (g, x, y, i) => {          // how far the line from the branching point of g to x, y runs over family i
      const dx = x - JX[g], dy = y - JY[g], l = hypot(dx, dy), ux = X[i] - JX[g], uy = Y[i] - JY[g];
      if (l < 1e-3) return 0;
      const h = abs(ux * dy - uy * dx) / l;
      if (h >= R[i]) return 0;
      const s = sqrt(R[i] * R[i] - h * h), t = (ux * dx + uy * dy) / l;
      return max(0, min(l, t + s) - max(0, t - s));
    };
    const branch = g => {
      let sum = 0;
      for (let i = 0; i < N; i++) sum += over(UP[g], JX[g], JY[g], i);
      return hypot(JX[g] - JX[UP[g]], JY[g] - JY[UP[g]]) * .045 + sum * .1 * WEIGHT[g];
    };
    const twig = i => {
      let sum = 0;
      if (LINE[i]) for (let k = 0; k < N; k++) if (k !== i && IN[k] !== IN[i]) sum += over(IN[i], X[i], Y[i], k);
      return hypot(X[i] - JX[IN[i]], Y[i] - JY[IN[i]]) * (LINE[i] ? .045 : .01) + sum * .05;
    };
    const extent = () => {
      let far = 0, sum = 0;
      for (let i = 0; i < N; i++) {
        const d = (X[i] - cx) ** 2 + (Y[i] - cy) ** 2;
        far = max(far, sqrt(d) + R[i]);
        sum += AREA[i] * d;
      }
      return far + .5 * sqrt(sum / all);
    };
    /** The part of the cost that a move of these families and branching points can change. */
    const cost = list => {
      let sum = extent();
      for (let g = 1; g < M; g++) {
        if (turning[g] || turning[UP[g]]) sum += branch(g);
        else for (const i of list) sum += over(UP[g], JX[g], JY[g], i) * .1 * WEIGHT[g];
      }
      for (let i = 0; i < N; i++) {
        if (moving[i] || turning[IN[i]]) sum += twig(i);
        else if (LINE[i]) for (const k of list) if (IN[k] !== IN[i]) sum += over(IN[i], X[i], Y[i], k) * .05;
      }
      return sum;
    };
    const apart = (i, k) => (X[i] - X[k]) ** 2 + (Y[i] - Y[k]) ** 2 >= need[i * N + k] ** 2, open = (g, i) => (X[i] - JX[g]) ** 2 + (Y[i] - JY[g]) ** 2 >= max(0, R[i] + CLEAR[g]) ** 2;
    const allowed = (list, joints) => {
      for (const i of list) {
        for (let k = 0; k < N; k++) if (!moving[k] && !apart(i, k)) return false;
        for (let g = 0; g < M; g++) if (!turning[g] && !open(g, i)) return false;
      }
      for (const g of joints) for (let i = 0; i < N; i++) if (!moving[i] && !open(g, i)) return false;
      return true;
    };
    /** Pushes two things apart that are too close to each other. Returns whether they were. */
    const push = (XA, YA, a, XB, YB, b, room) => {
      const dx = XB[b] - XA[a], dy = YB[b] - YA[a];
      if (dx * dx + dy * dy >= room * room) return false;
      const d = hypot(dx, dy), by = (room - d) * .51 + .001, angle = d ? Math.atan2(dy, dx) : random() * TURN;
      XA[a] -= by * Math.cos(angle);
      YA[a] -= by * Math.sin(angle);
      XB[b] += by * Math.cos(angle);
      YB[b] += by * Math.sin(angle);
      return true;
    };
    for (let round = 1, touches = true; touches; round++) {
      touches = false;
      for (let i = 0; i < N; i++) {
        for (let k = 0; k < i; k++) if (push(X, Y, i, X, Y, k, need[i * N + k])) touches = true;
        for (let g = 0; g < M; g++) if (push(JX, JY, g, X, Y, i, max(0, R[i] + CLEAR[g]))) touches = true;
      }
      if (round % 100 === 0) for (const list of [X, Y, JX, JY]) list.forEach((v, i) => { list[i] = v * 1.01; });          // it does not come to rest
    }

    let energy = 0, best = Infinity, kept = null;          // the cost since the start
    const heavy = groups.map((g, i) => (i ? .6 + .05 * sqrt(g.size) : 0)), total = heavy.reduce((a, b) => a + b, 0), someGroup = () => {
      let t = random() * total;
      return max(1, heavy.findIndex(w => (t -= w) < 0));
    };
    for (let n = 0; n < MOVES; n++) {
      const t = n / MOVES, heat = .3 * (1 - t) ** 2 + .004, reach = 5 * (1 - t) ** 1.5 + .35, dice = random();
      if (dice < .03) {          // the middle of the circle
        const [x, y] = [cx, cy], before = extent();
        cx += either(reach * .25);
        cy += either(reach * .25);
        const change = extent() - before;
        if (change < 0) energy += change;
        else [cx, cy] = [x, y];
        continue;
      }
      const [list, joints] = dice < .15 ? [[], [Math.floor(random() * M)]] : dice < .5 && M > 1 ? inside[someGroup()] : [[Math.floor(random() * N)], []];
      const a = random() * TURN, far = reach * sqrt(random()), turn = list.length > 1 && random() < .5 ? either(min(1.2, reach * .2)) : 0, c = Math.cos(turn), s = Math.sin(turn);
      const mx = list.reduce((sum, i) => sum + X[i] / list.length, 0), my = list.reduce((sum, i) => sum + Y[i] / list.length, 0), home = list.length && random() < .35, d = hypot(cx - mx, cy - my) || 1;          // often straight to the middle
      const dx = home ? (cx - mx) / d * far : far * Math.cos(a), dy = home ? (cy - my) / d * far : far * Math.sin(a), turned = ([x, y]) => [mx + (x - mx) * c - (y - my) * s + dx, my + (x - mx) * s + (y - my) * c + dy];
      const put = places => {
        list.forEach((i, k) => { [X[i], Y[i]] = places[0][k]; });
        joints.forEach((g, k) => { [JX[g], JY[g]] = places[1][k]; });
      };
      const here = [list.map(i => [X[i], Y[i]]), joints.map(g => [JX[g], JY[g]])], there = here.map(places => places.map(turned));
      for (const i of list) moving[i] = 1;
      for (const g of joints) turning[g] = 1;
      put(there);
      if (allowed(list, joints)) {
        const then = cost(list);
        put(here);
        const change = then - cost(list);
        if (change < 0 || random() < Math.exp(-change / heat)) {
          put(there);
          energy += change;
          if (energy < best && t > .3) {
            best = energy;
            kept = [X, Y, JX, JY].map(list => list.slice());
          }
        }
      } else put(here);
      for (const i of list) moving[i] = 0;
      for (const g of joints) turning[g] = 0;
    }
    const [x, y, jx, jy] = kept ?? [X, Y, JX, JY];
    families.forEach((f, i) => Object.assign(f, { x: x[i], y: y[i] }));
    groups.forEach((g, i) => Object.assign(g, { x: jx[i], y: jy[i] }));
    return this.center();
  }

  /** Counts all places from the middle of the smallest circle around everything. */
  center(x0 = 0, y0 = 0) {
    const { x, y, r } = around(this.families);
    for (const thing of [...this.groups, ...this.families]) Object.assign(thing, { x: thing.x - x + x0, y: thing.y - y + y0 });
    return r;
  }
}

/* ---------- what has no realm, and the places of the islands ---------- */

/** Families and groups without a realm stand by themselves, around one middle. Returns the radius. */
function layLoose(none, was) {
  const nowhere = [`Realm ${none.name}`], places = new Map([[nowhere[0], { x: 0, y: 0, room: -Infinity }]]), pieces = new Map();
  for (const part of parts(none)) {
    const [key] = keysOf(part), old = was.get(key), piece = { key, part, piece: true, name: '', r: 0 };
    if (part.genera) Object.assign(piece, { changed: layFamily(part, old), r: part.r, x: old?.x, y: old?.y });
    else {
      piece.island = new Island(part, was);
      const { changed } = piece.island, { x, y, r } = around(piece.island.families);
      Object.assign(piece, { changed, x, y, r: changed ? piece.island.settle() : r });
    }
    if (old?.line.has(nowhere[0])) places.set(key, { x: piece.x, y: piece.y, up: new Set(nowhere), line: new Set(nowhere) });
    pieces.set(key, piece);
  }
  const all = new Island({ ...none, groups: new Map(), families: pieces }, places, 2 * LOOSE);
  if (all.changed) all.settle();
  for (const { part, island, x, y } of pieces.values()) {
    if (!island) Object.assign(part, { x, y });
    else if (all.changed) island.center(x, y);
  }
  Object.assign(none, { x: 0, y: 0 });
  none.changed = all.changed;
  return max(...[...pieces.values()].map(p => hypot(p.x, p.y) + p.r)) + LOOSE;
}

/** Moves the islands until none touches another or its name, close together and in the shape of the window. They start where they are now. */
function arrange(islands, was, aspect) {
  const CORNER = [112, 31], NAME = [41, 21];          // room for the way to the tree at the top right, and for a name: half its width, and its height
  const bodies = islands.map(({ name, r }) => ({ name, r, x: was[name]?.[0] ?? 0, y: was[name]?.[1] ?? was.size[1] / 2 + r + 20 }));
  const label = b => (b.r > 60 ? null : [b.x - NAME[0], b.y + b.r + 1, b.x + NAME[0], b.y + b.r + NAME[1]]), badly = t => (t > 0 ? t * t * 6 + t * 12 : 0);
  const on = (b, q) => b.r + 2 - hypot(max(q[0] - b.x, 0, b.x - q[2]), max(q[1] - b.y, 0, b.y - q[3])), shared = (p, q) => max(0, min(p[2], q[2]) - max(p[0], q[0])) * max(0, min(p[3], q[3]) - max(p[1], q[1]));
  const frame = () => bodies.reduce(([a, b, c, d], o) => {
    const q = label(o) ?? [o.x, o.y, o.x, o.y];
    return [min(a, o.x - o.r, q[0]), min(b, o.y - o.r), max(c, o.x + o.r, q[2]), max(d, o.y + o.r, q[3])];
  }, [1e9, 1e9, -1e9, -1e9]);
  const cost = () => {
    const [a, b, c, d] = frame(), corner = [c - CORNER[0], b - 20, c + 20, b + CORNER[1]], names = bodies.map(label);
    let sum = max((c - a) / aspect, d - b) * 12;
    bodies.forEach((o, i) => {
      sum += badly(on(o, corner)) + (names[i] ? shared(names[i], corner) * 3 : 0) + hypot(o.x - (a + c) / 2, o.y - (b + d) / 2) * .02;
      bodies.forEach((p, k) => {
        if (k > i) sum += 1.5 * badly(o.r + p.r + 7 - hypot(o.x - p.x, o.y - p.y)) + (names[i] && names[k] ? shared(names[i], names[k]) * 3 : 0);
        if (k !== i && names[k]) sum += badly(on(o, names[k]));
      });
    });
    return sum;
  };
  let now = cost();
  for (let n = 0, heat = 6; n < 60000; n++, heat *= .9998) {
    const o = bodies[Math.floor(random() * bodies.length)], [x, y] = [o.x, o.y], step = 1 + 3 * sqrt(heat);
    o.x += either(step);
    o.y += either(step);
    const next = cost();
    if (next < now || random() < Math.exp((now - next) / heat)) now = next;
    else Object.assign(o, { x, y });
  }
  const [a, b, c, d] = frame(), round = v => Math.round(v * 10) / 10;
  return { ...Object.fromEntries(bodies.map(o => [o.name, [round(o.x - (a + c) / 2), round(o.y - (b + d) / 2)]])), size: [Math.round(c - a), Math.round(d - b)] };
}

/* ---------- from the list to the new map ---------- */

const now = JSON.parse(await readFile(new URL('../site/data/viruses/map.json', import.meta.url))), was = placesOf(now), realms = realmsOf(JSON.parse(await readFile(`${work}/virus_list.json`)));
const sorted = [...realms.values()].sort((a, b) => (a.name === '?') - (b.name === '?') || a.name.localeCompare(b.name)), out = { realms: [], places: now.places, groups: [], families: [], subfamilies: [], genera: [], at: [], species: [] };
const round = v => Math.round(v * 100) / 100, also = same => same.map(([rank, name]) => [RANKS.indexOf(rank), name]), first = part => (part.genera ? was.get(part.key)?.first ?? Infinity : min(...parts(part).map(first)));

/** Writes everything that belongs to a group in one piece, in the order in which it stands in the map now. */
function write(g, realm, up) {
  for (const part of parts(g).map(part => [first(part), part]).sort(([a, p], [b, q]) => (a === b ? q.n - p.n : a - b)).map(([, part]) => part)) {
    if (!part.genera) {
      write(part, realm, out.groups.push([[[RANKS.indexOf(part.rank), part.name], ...also(part.same)], up, realm, round(part.x), round(part.y)]) - 1);
      continue;
    }
    const i = out.families.push([part.name, realm, round(part.x), round(part.y), round(part.r), part.n, up, also(part.same), Number(part.alone)]) - 1;
    for (const { name, x, y, r, sub, species, at } of part.list) {
      if (sub && out.subfamilies.at(-1) !== sub) out.subfamilies.push(sub);
      out.genera.push([name, i, round(x), round(y), round(r), species.length, sub ? out.subfamilies.length - 1 : -1]);
      out.species.push(...species);
      for (const [dx, dy] of at) out.at.push(Math.round((part.x + x + dx) * 128), Math.round((part.y + y + dy) * 128));
    }
  }
}

let grown = now.realms.length !== sorted.length;
for (const R of sorted) {
  const old = was.get(`Realm ${R.name}`), start = performance.now();
  let r, changed;
  if (R.name === '?') {
    r = layLoose(R, was);
    ({ changed } = R);
  } else {
    const island = new Island(R, was);
    ({ changed } = island);
    if (changed) r = island.settle();
  }
  if (!changed) ({ r } = old);
  else if (abs(r - (old?.r ?? 0)) > .5) grown = true;
  write(R, out.realms.push([R.name, R.n, round(r), round(R.x), round(R.y), also(R.same)]) - 1, -1);
  console.log(`${R.name}: ${R.n.toLocaleString('en')} species, radius ${round(r)}${old ? `, was ${old.r}` : ', new'}${changed ? `, ${Math.round((performance.now() - start) / 1000)} s` : ', not changed'}`);
}
if (grown) out.places = { wide: arrange(out.realms.map(([name, , r]) => ({ name, r })), now.places.wide, 1.5), tall: arrange(out.realms.map(([name, , r]) => ({ name, r })), now.places.tall, .68) };
await writeFile(`${work}/virus_layout.json`, JSON.stringify({ ...out, at: Buffer.from(Int16Array.from(out.at).buffer).toString('base64'), species: out.species.join('\n') }));
console.log(`virus_layout.json: ${out.species.length.toLocaleString('en')} species, ${grown ? 'the islands have moved' : 'the islands stay where they are'}`);
