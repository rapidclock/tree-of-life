// Chooses which branches to draw. There are millions, but only those wider than about a pixel are drawn one by one.
// The others show as a soft fill, which turns into branches when you come closer.

import { clamp, mix, NOWHERE, smooth, TURN } from './camera.js';
import { LINE, POINT } from './gl.js';
import { EXTINCTIONS, heightOf, PERIODS, placeOf, ringOf } from './scale.js';
import { KIND } from './tree-data.js';

const MOST_LINES = 24000, MOST_DOTS = 9000;
const THIN = 1.25;                  // pixels on the rim. Thinner branches are part of the fill.
const NARROW = 8;                   // pixels. A marked group that is narrower looks like one line
const WIDE = 60;                    // pixels. In a view that leans, groups wider than this are left out if they are outside of the screen
const SHORT = 5;                    // pixels. Steps of a lit line that are shorter are drawn together
const SMALL = 20;                   // organisms. Marked groups that are larger stay darker where the map shows how things are related
const BEHIND = .35;                 // how bright marked lines are behind the point where they all meet
const UNSEEN = .5;                  // how bright the marked line of an extinct organism is where it has no fossils
/** Where the map shows whose genome has been read: how bright the lines are that lead to a genome, the other lines, fills without one (and with few or many), and fossils. */
const READ = { some: 1.25, none: .13, empty: .05, least: .1, more: 1.3, fossils: .22 };
export const FADE = [THIN, THIN * 2.4];
const ROUND_DATES = [4000, 3000, 2000, 1000, 500, 300, 200, 100, 50, 30, 20, 10, 5, 3, 2, 1, .5, .3, .2, .1, .05];

/** A list of instances for the graphics card: `numbers` floats and then colors of 4 bytes. */
class Batch {
  constructor(numbers, colors, most) {
    Object.assign(this, { numbers, most, count: 0, stride: (numbers + colors) * 4, dim: 1 });
    this.bytes = new ArrayBuffer(most * this.stride);
    this.floats = new Float32Array(this.bytes);
    this.paint = new Uint8Array(this.bytes);
  }

  add(values, ...colors) {
    if (this.count >= this.most) return;
    const start = this.count++ * this.stride;
    this.floats.set(values, start / 4);
    let at = start + this.numbers * 4;
    for (const [rgb, strength] of colors) {
      this.paint[at++] = rgb[0];
      this.paint[at++] = rgb[1];
      this.paint[at++] = rgb[2];
      this.paint[at++] = clamp(strength) * this.dim * 255;
    }
  }
}

export class Scene {
  constructor(tree, camera, painter) {
    Object.assign(this, { tree, camera, painter });
    this.lines = new Batch(8, 2, MOST_LINES);
    this.fans = new Batch(8, 2, MOST_LINES);
    this.rings = new Batch(8, 2, 400);
    this.lit = new Batch(8, 2, 2600);
    this.dots = new Batch(4, 1, MOST_DOTS);
    this.stack = new Int32Array(60000);
    // the branches drawn one by one: the point, its width on the rim in pixels, and the angle at which it leaves its split
    this.drawn = new Int32Array(MOST_LINES);
    this.widths = new Float32Array(MOST_LINES);
    this.leaves = new Float64Array(MOST_LINES);
    this.count = 0;
    this.from = 0;                  // angles are sent relative to this one, because the graphics card counts with few digits
    this.dates = [];                // the rings: [age, ring, is it a mass extinction]
    this.colors = tree.colors.map(c => [1, 3, 5].map(i => Math.round((parseInt(c.slice(i, i + 2), 16) / 255) ** 1.35 * 255)));
    this.marked = [];               // the lines of these points are lit: the open organism, or everything in a trace
    this.meetings = [];             // where the lines of a trace meet, the oldest one first. In a tour, the split that it tells about
    this.dim = 1;                   // how bright the rest of the tree is, so that what is marked or open stands out
    this.related = null;            // if the map shows how the marked points are related: these points and those on the lines between them
    this.lighted = new Set();       // the points on all marked lines, back to the start
    this.bright = new Map();        // the groups that stand out with all of their branches, and how bright each one is now, see `focus`
    this.subject = 0;               // what was opened, if the rest of the tree steps back for it. Its name and the names inside it stand out too
    this.shared = 0;                // behind this point, the marked lines are one line for all
    this.genomes = null;            // if the map shows whose genome has been read: which organisms have one, see dna.js
    this.past = false;              // the whole tree is shown as it was at an earlier moment. Nothing after `until` (a ring) is drawn then
    this.until = Infinity;
    this.hovered = -1;
  }

  color(p) {
    return this.colors[this.tree.tint[p]];
  }

  /** Notes which points are on the lines from what is marked to where they all meet. */
  findRelated() {
    const { tree, marked, shared } = this;
    this.related = new Set([shared]);
    for (const p of marked) for (let q = p; q > 0 && !this.related.has(q); q = tree.parent[q]) this.related.add(q);
  }

  /** From now on these groups stand out with all of their branches, and the rest of the tree is as bright as `rest`. The light goes this part of the way each time, also where it
   *  moves from one group to another. `related`: the map shows how things are related. All branches of a large group would hide that again. Returns whether anything has changed. */
  focus(groups, rest, related, part) {
    const { tree, bright } = this, goal = p => {
      const g = groups.find(q => tree.holds(q, tree.number[p]));
      return g === undefined ? rest : related && tree.tips[g] > SMALL ? .3 : 1;
    };
    let done = true;
    const go = (from, to) => {
      if (from !== to) done = false;
      return part === 1 || Math.abs(from - to) < .005 ? to : mix(from, to, part);
    };
    for (const p of groups) if (!bright.has(p)) bright.set(p, this.lightOf(p));
    for (const [p, light] of bright) bright.set(p, go(light, goal(p)));
    this.dim = go(this.dim, rest);
    if (done) for (const p of bright.keys()) if (!groups.includes(p)) bright.delete(p);
    return !done;
  }

  /** Is a group so narrow that it looks like one line? */
  isLine(p) {
    return this.tree.tips[p] * this.camera.tipWidth < NARROW;
  }

  /** How bright the branches of p are now. */
  lightOf(p) {
    const { tree, bright } = this, number = tree.number[p];
    let most = this.dim;
    for (const [q, light] of bright) if (light > most && tree.holds(q, number)) most = light;
    return most;
  }

  /* ---------- the tree ---------- */

  choose() {
    const { tree, camera, lines, fans, dots, stack } = this, { tipAngle, squeeze, depth, rim } = camera, scale = tipAngle * squeeze * rim;
    const { first, kids, tips, gone, ring, end, turn, kind, file, uncertain, number, size } = tree, { until, dim, grown, related, bright, marked, genomes } = this;
    lines.count = fans.count = dots.count = this.count = 0;
    this.from = camera.angle;
    const { from } = this, reach = camera.reach, all = reach > 2.6, swing = camera.swirl;
    const pad = reach * 1.5 / squeeze + (swing > .01 ? swing * .6 : 0) / squeeze, low = all ? -9 : from - pad, high = all ? 99 : from + pad;
    this.view = { all, low: low / tipAngle, high: high / tipAngle };

    // how much light a branch gets for the genomes in it. All living parts of a species count if the species has one
    const species = new Set(), seen = (c, last = c) => genomes.seen(number[c], number[last] + size[last]), light = has => (!genomes ? 1 : has ? READ.some : READ.none);
    const glow = (has, living) => (!genomes ? 1 : has ? Math.min(1, READ.least + READ.more * Math.sqrt(has / Math.max(1, living))) : READ.empty);

    const { lean } = camera.sight;
    lines.dim = dim;
    if (lean && !this.marked.length) this.stem(lines);
    let waiting = 0;
    stack[waiting++] = 0;
    while (waiting) {
      const p = stack[--waiting], angle = camera.angleOf(p), g = ring[p], color = this.color(p), start = first[p], stop = start + kids[p];
      const bendRoom = depth * (turn[p] - g), around = Math.max(camera.radius(g), 1) * squeeze, swingOf = 1.35 / around, whole = species.has(p);
      const level = bright.size ? this.lightOf(p) : dim;
      let from1 = 9e9, to1 = -9e9;  // the crossbar at the split, as far as there are branches to reach

      // a run of neighbors that are too thin to draw
      let run = -1, runEnd = 0, runCount = 0, runGone = false, runLast = 0, runFrom = 0, runTo = 0, runLiving = 0;
      const flush = () => {
        const n = runEnd - run;
        if (run >= 0 && n * scale > .45) {
          const last = runGone ? runLast : 1, left = run * tipAngle - from;
          fans.dim = level;
          this.fan(angle - from, g, left, n * tipAngle, n / runCount * tipAngle * squeeze, last, run, n, color, (runGone ? .75 : .9) * (whole && !runGone ? 1 : glow(genomes && seen(runFrom, runTo), runLiving)));
        }
        run = -1;
        runCount = runLiving = 0;
      };

      let c = start;
      if (stop - start > 40 && !all) c = Math.max(start, tree.within(p, tree.rim, low / tipAngle));
      for (; c < stop; c++) {
        const n = tips[c], s = tree.rim[c], width = n * scale;
        if (!all) {
          if (s * tipAngle > high) break;
          if ((s + n) * tipAngle < low) continue;
        }
        const dead = gone[c] === n;
        if (width < FADE[1] * 1.35) {
          // extinct and living neighbors end at different places, so they get fills of their own once these are wide enough to see
          if (run >= 0 && dead !== runGone && (runEnd - run) * scale > 1.5) flush();
          if (run < 0) {
            run = s;
            runFrom = c;
            runGone = dead;
            runLast = 0;
          }
          runGone &&= dead;
          runEnd = s + n;
          runTo = c;
          runCount++;
          runLiving += n - gone[c];
          runLast = Math.max(runLast, end[c]);
        } else flush();
        if (width < THIN / 1.35) continue;
        lines.dim = fans.dim = marked.length ? level : Math.max(level, bright.get(c) ?? 0);          // the line that leads to an open group is a part of it. Marked ones have a lit line

        const to = (s + n / 2) * tipAngle, d = to - angle, bend = Math.max(bendRoom, clamp(width * .9, 1.5, 7)), most = swingOf * bend;
        const leave = Math.abs(d) > most ? mix(to - Math.sign(d) * most, angle, grown) : angle, tip = !kids[c] && file[c] === 65535;
        const own = this.color(c), big = Math.min(20, Math.log2(n + 1)), entire = genomes && !dead && (whole || genomes.has(number[c])), has = !genomes ? 0 : entire ? n : seen(c);
        const strength = (.5 + .025 * big) * (dead ? .72 : 1) * light(has), thick = n === 1 ? 2.6 : 3 + big * .42;
        if (leave !== angle) {
          const at = angle + (leave - angle) * smooth(FADE[0], FADE[1], width);
          from1 = Math.min(from1, at);
          to1 = Math.max(to1, at);
        }
        const life = tip && dead && width > 3 ? tree.lives.get(c) : null, unsure = uncertain[c] && width > 5;
        // a line that is shorter than a pixel would only be a spot
        if (Math.abs(d) * around + (ring[c] - g) * depth > 1 || (grown && (heightOf(ring[c]) - heightOf(g)) * depth > 1)) lines.add(
          [leave - from, to - from, g, mix(Math.min(ring[c], g + bend / depth), mix(g, ring[c], .8), grown), ring[c], n * tipAngle * squeeze, smooth(.35, 1, Math.abs(d) / most) * (1 - grown), unsure ? -thick : thick],
          [color, life ? .3 * Math.min(1, light(has)) : strength], [own, life ? .3 * Math.min(1, light(has)) : strength]);
        if (this.count < MOST_LINES) {
          this.drawn[this.count] = c;
          this.widths[this.count] = width;
          this.leaves[this.count++] = leave;
        }
        if (life) this.fossils(c, life, to - from, width, own, genomes && !has ? READ.fossils : 1);
        if (ring[c] > until || (lean && !tip && width > WIDE && n * tipAngle < .35 && camera.beyond(s * tipAngle, (s + n) * tipAngle, ring[c], Math.min(end[c], until)))) continue;
        if (kids[c]) {
          if (waiting < stack.length) stack[waiting++] = c;
          if (entire) species.add(c);
          const onWay = !!related?.has(c);
          dots.dim = onWay ? (all ? .5 : .9) : lines.dim;
          if (width > 15 && kind[c]) this.dot(to - from, ring[c], 8 + Math.min(6, big * .45), kind[c] === KIND.calculated, own, smooth(15, 22, width) * Math.min(1, light(has)), onWay);
        } else if (!tip) {
          this.fan(to - from, ring[c], s * tipAngle - from, n * tipAngle, 0, end[c], s, n, own, (dead ? .75 : .9) * glow(has, n - gone[c]));
          if (width > 5 && this.heading(to, width)) tree.want(file[c], width * (Math.abs(to - camera.angle) * rim * squeeze < camera.width * .6 ? 4 : 1)).catch(() => {});
        } else if (width > 9 && !dead) {
          dots.dim = lines.dim;
          this.dot(to - from, 1, has ? 9 : 6, false, own, smooth(9, 16, width) * Math.min(1, light(has)), !!has);
        }
      }
      flush();
      lines.dim = level;
      if (to1 > from1) {
        const a = Math.max(Math.min(from1, angle), low), b = Math.min(Math.max(to1, angle), high), big = Math.min(20, Math.log2(tips[p] + 1)), strength = (.5 + .02 * big) * (gone[p] === tips[p] ? .72 : 1) * light(genomes && (whole || seen(p)));
        if (b > a) lines.add([a - from, b - from, g, g, g, 0, LINE.arc, 3 + big * .42], [color, strength], [color, strength]);
      }
    }
    dots.dim = 1;
    for (const p of this.meetings) if (kind[p]) this.dot(camera.angleOf(p) - from, ring[p], 17, kind[p] === KIND.calculated, this.color(p), 1, true);
    tree.settle();
    this.light();
    this.painter?.fill('line', lines.bytes, lines.count, lines.stride);
    this.painter?.fill('fan', fans.bytes, fans.count, fans.stride);
    this.painter?.fill('dot', dots.bytes, dots.count, dots.stride);
  }

  /** On a flight, only load what is near the place where it lands. */
  heading(angle, width) {
    const { camera } = this, f = camera.flight;
    if (!f || f.time > .7) return true;
    return Math.abs(angle - f.to.angle) < (width / camera.squeeze / camera.rim + camera.width / f.to.rim / camera.squeeze) * .5;
  }

  /** Below the last shared ancestor of all life. Nobody knows when life began, so the stem fades out downwards. */
  stem(batch, strength = 1) {
    const { camera, tree } = this, angle = camera.angleOf(0) - this.from, start = ringOf(0), end = tree.ring[0], color = this.color(0);
    batch.add([angle, angle, start, (start + end) / 2, end, 0, 0, 7], [color, 0], [color, strength]);
  }

  /** The fill of a group, in slices, because each one has straight edges. */
  fan(angle, ring, left, wide, share, last, tip, tips, color, strength) {
    const slices = Math.ceil(wide * this.camera.squeeze / .09);
    for (let i = 0; i < slices; i++) this.fans.add([angle, ring, left + wide * i / slices, left + wide * (i + 1) / slices, share, last, tip + tips * i / slices, tips / slices], [color, strength], [color, 0]);
  }

  /** `lit`: it is on a lit line, which is as bright on the near side of the tree as on the far side. */
  dot(angle, ring, size, hollow, color, strength, lit = false) {
    this.dots.add([angle, ring, size, (hollow ? POINT.hollow : POINT.solid) + (lit ? POINT.lit : 0)], [color, strength]);
  }

  /** The bright part of an extinct line: from its oldest fossil to its youngest. It ends in a small bar. */
  fossils(p, life, angle, width, color, light) {
    const { tree, camera } = this, first = tree.scale.ring(life.first[0]), last = tree.end[p], strength = .95 * smooth(3, 7, width) * light;
    this.lines.add([angle, angle, first, first, last, 0, 0, 3.4], [color, strength], [color, strength]);
    if (width > 6) {
      const half = clamp(width * .22, 2, 5) / camera.squeeze / Math.max(camera.radius(last), 1);
      this.lines.add([angle - half, angle + half, last, last, last, 0, LINE.arc, 3], [color, strength], [color, strength]);
    }
  }

  /* ---------- the line back to the start ---------- */

  light() {
    const { tree, camera, marked, hovered, shared } = this, { parent, ring } = tree, done = new Set(), lighted = new Set(), joins = new Set([shared]);
    this.lit.count = 0;
    this.lighted = lighted;
    /** The line from p back to what is lit already, or to the start. `first` and `rest`: how bright p's own part is, and everything before it. */
    const trace = (p, first, rest, thick) => {
      let q = p, share = 1, strength = first, outer = -1;       // outer: where a run of steps ends that are too short to draw one by one
      const drawRun = inner => {
        if (outer >= 0) this.lightRun(outer, inner, strength, thick);
        outer = -1;
      };
      for (; q > 0 && !done.has(q); q = parent[q]) {
        if (q === shared) share = BEHIND;
        const own = (q === p ? first : rest) * share;
        if (own !== strength || joins.has(q)) drawRun(q);
        strength = own;
        if (this.distance(q, parent[q]) >= SHORT) {
          drawRun(q);
          this.lightUp(q, own, thick);
        } else {
          if (outer < 0) outer = q;
          if (this.distance(outer, parent[q]) >= SHORT) drawRun(parent[q]);
        }
        done.add(q);
      }
      drawRun(q);
    };
    const show = (p, first, rest, thick) => {
      const gone = tree.isTip(p) && tree.isExtinct(p), life = gone && tree.lives.get(p), narrow = tree.kids[p] && this.isLine(p);
      trace(p, gone ? first * UNSEEN : first, rest, thick);
      if (!life && !narrow) return;
      // an extinct organism is brighter from its oldest to its youngest fossil. A group so narrow that it looks like one line, such as a species with its subspecies, goes on as one
      const at = camera.angleOf(p) - this.from, start = life ? tree.scale.ring(life.first[0]) : ring[p], look = [this.color(p), first];
      this.lit.add([at, at, start, start, tree.end[p], 0, 0, thick], look, look);
    };
    // the lines of several points have to come together at exactly the same place
    for (const p of marked) {
      let q = p;
      for (; q > 0 && !lighted.has(q); q = parent[q]) lighted.add(q);
      joins.add(q);
    }
    if (camera.sight.lean && marked.length) this.stem(this.lit, this.related ? BEHIND : 1);
    for (const p of marked) show(p, 1, 1, 8);
    if (hovered > 0 && !marked.includes(hovered)) {
      if (done.has(hovered)) this.lightUp(hovered, .95, 7);
      else show(hovered, .95, .5, 7);
    }
    this.painter?.fill('lit', this.lit.bytes, this.lit.count, this.lit.stride);
  }

  /** Seen from above, lines leave a split along an arc. Seen from the side, they grow away from each other like the branches of a tree. From 0 to 1. */
  get grown() {
    return smooth(.1, .7, this.camera.sight.lean);
  }

  /** From one point to one that comes after it, in pixels on the screen. */
  distance(p, before) {
    const { tree, camera } = this, a = camera.angleOf(p), b = camera.angleOf(before), g = tree.ring[before];
    if (!camera.sight.lean) return Math.hypot((a - b) * camera.squeeze * camera.radius(g), (tree.ring[p] - g) * camera.depth);
    const [x, y] = camera.toScreen(a, tree.ring[p]), [u, v] = camera.toScreen(b, g);
    return Math.hypot(x - u, y - v);
  }

  /** One line for several short steps. Each on its own would be shorter than wide, and look like a barb. */
  lightRun(p, before, strength, thick) {
    const { tree, camera, from } = this;
    if ((tree.ring[p] - tree.ring[before]) * camera.depth < .5 && this.distance(p, before) < 2) return;        // a small step to the side: no gap to close
    this.lit.add([camera.angleOf(before) - from, camera.angleOf(p) - from, tree.ring[before], tree.ring[p], tree.ring[p], 0, 0, thick], [this.color(before), strength], [this.color(p), strength]);
  }

  /** How the line to p leaves its split: the shape that `choose` gives it, whatever its size. */
  bendOf(p, grown = this.grown) {
    const { tree, camera } = this, up = tree.parent[p], g = tree.ring[up], from = camera.angleOf(up), to = camera.angleOf(p);
    const bend = Math.max(camera.depth * (tree.turn[up] - g), clamp(tree.tips[p] * camera.tipWidth * .9, 1.5, 7));
    const most = 1.35 * bend / Math.max(camera.radius(g), 1) / camera.squeeze, d = to - from;
    return { g, from, to, leave: Math.abs(d) > most ? mix(to - Math.sign(d) * most, from, grown) : from,
      turned: mix(Math.min(tree.ring[p], g + bend / camera.depth), mix(g, tree.ring[p], .8), grown), round: smooth(.35, 1, Math.abs(d) / most) * (1 - grown) };
  }

  lightUp(p, strength, thick) {
    const { g, from, to, leave, turned, round } = this.bendOf(p), a = this.color(this.tree.parent[p]), b = this.color(p), zero = this.from;
    this.lit.add([leave - zero, to - zero, g, turned, this.tree.ring[p], 0, round, thick], [a, strength], [b, strength]);
    if (leave !== from) this.lit.add([Math.min(leave, from) - zero, Math.max(leave, from) - zero, g, g, g, 0, LINE.arc, thick], [a, strength], [a, strength]);
  }

  /** The line to p at a ring between its split and its end: the angles that it goes from and to, and how much of that way it has made. `path` in gl.js does the same.
      Some splits come right after another one, so that no time passes on the line between them. */
  wayAt(p, ring, grown) {
    const { g, to, leave, turned, round } = this.bendOf(p, grown), r = turned > g ? clamp((ring - g) / (turned - g)) : 1, q = mix(r, Math.acos(1 - r) / 1.5708, round);
    return [leave, to, mix(mix(q * q * (3 - 2 * q), q, .25), Math.sin(q * 1.5708), round)];
  }

  angleAt(p, ring, grown) {
    return mix(...this.wayAt(p, ring, grown));
  }

  /** Where that is on the ground, at the height of the ring. `place` in gl.js does the same. `part`: how much of its way the line has made, if the ring does not tell. */
  groundAt(p, ring, part) {
    const { camera, grown } = this, [from, to, share] = this.wayAt(p, ring), way = part ?? share, [x, y] = camera.onGround(mix(from, to, way), ring);
    if (!grown) return [x, y];
    const [x0, y0] = camera.onGround(from, ring), [x1, y1] = camera.onGround(to, ring), direct = grown * mix(.5, 1, smooth(1.6, 2.8, Math.abs(to - from) * camera.squeeze));
    return [mix(x, mix(x0, x1, way), direct), mix(y, mix(y0, y1, way), direct)];
  }

  /** The same on the screen. */
  placeAt(p, ring, part) {
    return this.camera.project(...this.groundAt(p, ring, part), this.camera.above(ring));
  }

  /** Places on the screen along the lines to these points, about 12 pixels apart. Without `points`: from what is marked to where these lines meet. */
  way(points = this.related) {
    const { tree, camera, shared, grown, until } = this, places = [], add = ([x, y]) => {
      if (x > 0 && x < camera.width && y > 0 && y < camera.height) places.push([x, y]);
    };
    for (const p of points || []) {
      const { g, from, leave } = this.bendOf(p), end = Math.min(tree.ring[p], until);
      if (p === shared || g > until) continue;
      const long = grown ? this.distance(p, tree.parent[p]) : (end - g) * camera.depth, across = Math.min(80, Math.abs(leave - from) * camera.squeeze * camera.radius(g) / 12), along = Math.min(80, long / 12);
      for (let i = 0; i < across; i++) add(camera.toScreen(mix(from, leave, i / across), g));
      for (let i = 0; i < along; i++) {             // from the side, equal steps of the ring would be far apart at the stem
        const k = i / along, ring = grown ? ringOf(mix(placeOf(g), placeOf(end), k)) : mix(g, end, k);
        add(this.placeAt(p, ring, end > g ? undefined : k));
      }
    }
    if (grown) for (const p of this.marked) {       // and through the middle of what is marked
      const start = tree.ring[p], end = Math.min(tree.end[p], until), along = Math.min(80, (end - start) * camera.depth / 6);
      for (let i = 0; i < along; i++) add(camera.toScreen(camera.angleOf(p), mix(start, end, i / along)));
    }
    return places;
  }

  /* ---------- rings of equal age ---------- */

  /** Dates for the rings. If few of the usual ones are on the screen, those at smaller steps, such as 145, 150 and 155 million. */
  roundDates() {
    const { camera, tree } = this, { width, height } = camera, ages = [60, height].map(y => tree.scale.age(placeOf(clamp(camera.toMap(width / 2, y)[1], 0, 1))));
    const young = Math.min(...ages), old = Math.max(...ages);
    if (ROUND_DATES.filter(age => age > young && age < old).length > 3 || !(old > young)) return ROUND_DATES;
    const rough = (old - young) / 5, ten = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 5, 10].find(k => k * ten >= rough) * ten, out = [];
    for (let k = Math.ceil(young / step); k * step <= old; k++) if (k) out.push(+(k * step).toPrecision(8));
    return out;
  }

  circles(now) {
    const { camera, rings } = this, { squeeze, swirl } = camera, reach = camera.reach, all = reach > 2.6, whole = this.past || (camera.depth > camera.rim * .98 && camera.rim < camera.full * 3);
    rings.count = 0;
    this.dates = [];
    const great = new Set(EXTINCTIONS.map(e => e[0])), ages = new Set([...(whole ? PERIODS.slice(1).map(p => p[1]) : this.roundDates()), ...great]);
    const parts = all ? 14 : 1, wide = all ? Math.PI : reach * 1.25;
    rings.dim = this.related ? .5 : 1;
    const circle = (ring, color, strength, thick) => {
      const undo = (camera.twist(camera.ring, swirl) - camera.twist(ring, swirl)) / squeeze;       // a circle has no curve of its own
      for (let i = 0; i < parts; i++) rings.add([(-wide + 2 * wide * i / parts) / squeeze + undo, (-wide + 2 * wide * (i + 1) / parts) / squeeze + undo, ring, ring, ring, 0, LINE.arc, thick], [color, strength], [color, strength]);
    };
    let before = Infinity;
    for (const age of [...ages].sort((a, b) => a - b)) {
      const ring = this.tree.scale.ring(age), at = ring * camera.depth, isGreat = great.has(age);
      if (this.past && ring > now) continue;
      if (before - at < (whole ? (isGreat ? 4 : 9) : isGreat ? 26 : 58) || camera.radius(ring) < 4) continue;
      before = at;
      circle(ring, isGreat ? [255, 110, 70] : [140, 175, 255], isGreat ? .3 : .2, isGreat ? 2.6 : 2.2);
      this.dates.push([age, ring, isGreat]);
    }
    if (!this.past || now >= .999) circle(1, [255, 226, 180], now >= .999 ? .34 : .14, 2.2);
    if (now < .999) circle(now, [255, 223, 174], .5, 5);
    this.painter?.fill('ring', rings.bytes, rings.count, rings.stride);
  }

  /* ---------- the pointer ---------- */

  /** The drawn branch closest to a point of the screen, or -1. `now` is the ring of the time shown. */
  pick(x, y, near, now) {
    return this.nearest(x, y, near, now).p;
  }

  /** The same, with the ring of the closest place on that branch. */
  nearest(x, y, near, now) {
    const { tree, camera } = this, room = near + camera.sight.lean * 60;          // seen from the side, a line can rise above both of its ends
    let best = -1, ring = now, least = near * near;
    for (let i = 0; i < this.count; i++) {
      const p = this.drawn[i], g0 = tree.ring[tree.parent[p]], g1 = Math.min(tree.ring[p], now);
      if (this.widths[i] < THIN * 1.6 || g0 > now) continue;
      const to = camera.angleOf(p), [ex, ey] = camera.toScreen(to, g1), [sx, sy] = camera.toScreen(this.leaves[i], g0);
      if (Math.min(ex, sx) - room > x || Math.max(ex, sx) + room < x || Math.min(ey, sy) - room > y || Math.max(ey, sy) + room < y) continue;
      const faint = 1 - camera.clear(to, g1), found = (dx, dy, easier = 0) => {
        const d = (dx * dx + dy * dy) * (1 + faint * 4) + faint * 80 - easier;                      // a faint line in front of a bright one is harder to hit
        if (d < least) [best, least] = [p, d];
      };
      if (tree.ring[p] <= now) found(ex - x, ey - y, 60);                       // the point itself is easier to hit than the line
      let px = sx, py = sy;
      for (let k = 1; k <= 9; k++) {
        const [qx, qy] = this.placeAt(p, mix(g0, g1, k / 9), g1 > g0 ? undefined : k / 9), dx = qx - px, dy = qy - py;
        const t = clamp(((x - px) * dx + (y - py) * dy) / (dx * dx + dy * dy || 1));
        if (px !== NOWHERE && qx !== NOWHERE) found(px + dx * t - x, py + dy * t - y);
        px = qx;
        py = qy;
      }
    }
    if (best > 0) {                 // where exactly is that line closest? Between the places above it is not straight
      const g0 = tree.ring[tree.parent[best]], g1 = ring = Math.min(tree.ring[best], now), away = g => {
        const [u, v] = this.placeAt(best, g);
        return Math.hypot(u - x, v - y);
      };
      for (let k = 0; k < 16; k++) if (away(mix(g0, g1, k / 16)) < away(ring)) ring = mix(g0, g1, k / 16);
      for (let step = (g1 - g0) / 32; step > (g1 - g0) / 5000; step /= 2) for (const g of [ring - step, ring + step]) if (g > g0 && g < g1 && away(g) < away(ring)) ring = g;
    }
    return { p: best, ring };
  }
}

export const isWhole = reach => reach > 2.6;
export { TURN };
