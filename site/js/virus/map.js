// The map of the viruses: what it shows, its names, and what is under the pointer. Zooming, moving and clicking work as on the tree.

import { clamp } from '../camera.js';
import { capital, escape, number } from '../words.js';
import { MapCamera } from './camera.js';
import { RANKS } from './data.js';
import { VirusPainter, branchesOf } from './paint.js';

const SANS = '"Host Grotesk", system-ui, sans-serif', SMALL = `600 13px ${SANS}`, NOTE = `400 12.5px ${SANS}`, GROUP = `600 15px ${SANS}`, SCIENCE = 'italic 400 15px Newsreader, Georgia, serif';
const MOST_SPECIES = 110;
const DIM = .1;                     // how bright the rest is while some viruses are lit
// while one group is in question, how bright are
const LIT = 1.7;                    // the group itself
const WAY = .6;                     // the branches that lead to it
const BESIDE = .26;                 // the rest of the group that the visitor went to, while the pointer is on one of its branches
const FAR = .07;                    // and everything else, as on the tree
const WAITS = .08;                  // seconds until something counts that the pointer is on. Nothing flickers while the pointer only passes
const PARTS = 12;                   // in how many pieces a branch is looked at when the pointer may be on it
const crosses = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** Where the picture of a virus is in img/viruses/faces.jpg. */
export const facePlace = face => `${face % 10 / 9 * 100}% ${Math.floor(face / 10) / 2 * 100}%`;

export class VirusMap {
  constructor(app, viruses, box) {
    Object.assign(this, { app, viruses, box, camera: new MapCamera(app.camera), lit: null, open: -1, here: null, hovered: null, under: null, pointed: null, chosen: null, dim: 1, hush: 0, rings: null, was: {}, shown: new Map(), spare: [], covers: [], changed: true, labelledAt: 0, view: '' });
    const branches = this.curves = branchesOf(viruses);
    this.light = new Uint8Array(viruses.count);
    this.repaint();
    // each branch as a row of points, to find the one under the pointer
    this.branches = branches.map(({ child, curve: [x0, y0, x1, y1, x2, y2, x3, y3] }) => ({ child, points: Array.from({ length: PARTS + 1 }, (_, i) => {
      const t = i / PARTS, u = 1 - t, [a, b, c, d] = [u ** 3, 3 * u * u * t, 3 * u * t * t, t ** 3];
      return [a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3];
    }) }));
  }

  /** Hands everything over to the graphics, also if they come back after they were gone for a while. */
  repaint() {
    const { scene: { painter } } = this.app;
    this.painter = painter ? new VirusPainter(painter, this.viruses, this.curves) : null;
    this.painter?.mark(this.light);
    this.was = {};                    // what stands out has to be told again
  }

  /* ---------- where the map is ---------- */

  resize(width, height, free, covers) {
    const { camera, viruses } = this;
    viruses.arrange(width > height * 1.05);
    camera.resize(width, height, free);
    camera.least = this.viewOfAll().k;
    this.covers = covers;
    this.changed = true;
  }

  viewOfAll() {
    return this.camera.viewOfBox(0, 0, ...this.viruses.size);
  }

  get isHome() {
    return this.camera.k < this.camera.least * 1.08;
  }

  viewOf(thing) {
    const { camera, viruses } = this;
    if (!thing) return this.viewOfAll();
    if (thing.kind === 'species') {
      // close enough to read the names around it, and not closer than needed to see its genus
      const k = clamp(Math.min(camera.free[1] - camera.free[0], camera.free[3] - camera.free[2]) / (2.6 * Math.max(thing.genus.r, 2.2)), 30, 74);
      return { x: viruses.xOf(thing.i), y: viruses.yOf(thing.i), k };
    }
    return camera.viewOf(thing.x, thing.y, Math.max(thing.r, 1.6), thing.kind === 'realm' || thing.kind === 'group' ? .9 : .78);
  }

  /** thing: what the visitor wants to see there. It stands out from the start of the flight. */
  fly(to, done, thing = null) {
    this.aim = thing && { ...to, thing };
    this.chosen = thing && thing.kind !== 'species' ? thing : null;
    this.point(null);
    this.camera.flyTo(to, () => {
      this.changed = true;
      done?.();
    });
    this.changed = true;
  }

  /* ---------- what is lit ---------- */

  /** lit: { found: Map from species to how it is connected } or null. */
  setLit(lit) {
    this.lit = lit;
    this.mark();
  }

  setOpen(i) {
    this.open = i;
    this.mark();
  }

  mark() {
    this.light.fill(0);
    for (const i of this.lit?.found.keys() ?? []) this.light[i] = 1;
    if (this.open >= 0) this.light[this.open] = 2;
    this.painter?.mark(this.light);
    this.changed = true;
  }

  /* ---------- pointing at things ---------- */

  /** What is at this place of the screen: the smallest thing that is large enough to aim at. */
  at(px, py, finger = false) {
    const { camera, viruses, lit } = this, { k } = camera, [x, y] = camera.toMap(px, py), { dx, dy, genera, families, realms } = viruses, reach = finger ? 20 : 11;
    const inside = g => Math.hypot(g.x - x, g.y - y) < g.r + 3 / k;
    if (k > 8 || lit || this.open >= 0) {
      let best = -1, least = (lit ? reach : Math.min(reach, Math.max(7, k * .55))) / k;
      for (const g of genera) {
        if (Math.hypot(g.x - x, g.y - y) > g.r + least) continue;
        for (let i = g.first; i < g.first + g.n; i++) {
          if (k <= 8 && !this.light[i]) continue;
          const d = Math.hypot(g.realm.x + dx[i] - x, g.realm.y + dy[i] - y);
          if (d < least) [best, least] = [i, d];
        }
      }
      if (best >= 0) return viruses.species(best);
    }
    const realm = realms.find(inside);
    if (!realm) return null;
    const family = realm.families.find(f => f.r * k > 13 && inside(f)), genus = family?.genera.find(g => g.r * k > 15 && g.n < family.n && inside(g)), wide = Math.min(camera.width, camera.height) * .8;
    const branch = this.branchAt(realm, x, y, (finger ? 16 : 9) / k, family ? 0 : (finger ? 12 : 6) / k);
    if (branch) return branch;
    // the part of it that is not on the screen as a whole already
    const found = [genus, family?.name ? family : family?.genera[0], realm.name ? realm : null].filter(Boolean);
    return found.find(g => g.r * k * 2 < wide) || null;
  }

  /** The group whose branching point is at this place, or if there is none, the group or the family to which the branch at this place leads. */
  branchAt(realm, x, y, reach, width) {
    const px = x - realm.x, py = y - realm.y;
    let best = null, least = reach;
    for (const g of this.viruses.groups) if (g.realm === realm) {
      const d = Math.hypot(g.rootX - px, g.rootY - py);
      if (d < least) [best, least] = [g, d];
    }
    if (best || !width) return best;
    least = width;
    for (const { child, points } of this.branches) if (child.realm === realm) for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1], [bx, by] = points[i], dx = bx - ax, dy = by - ay, t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1), d = Math.hypot(ax + dx * t - px, ay + dy * t - py);
      if (d < least) [best, least] = [child, d];
    }
    return best;
  }

  tip(thing) {
    if (thing.kind === 'species') {
      const n = this.viruses.links[thing.i].length;
      return `<b>${escape(thing.title)}</b><small>${escape(thing.name)}${n ? ` · ${n === 1 ? 'one recorded host' : `${number(n)} recorded hosts`}` : ''}</small>`;
    }
    const lit = this.lit ? this.countLit(thing) : 0;
    const count = `${number(thing.n)} species${this.lit ? `, ${number(lit)} lit` : ''}`;
    const hint = this.viruses.toldOf(thing).short, says = thing.kind !== 'realm' ? `${capital(thing.rank || thing.kind)} · ${count}${hint ? `<br>${escape(hint)}` : ''}` : thing.name ? `${count}. A realm is the widest group of viruses.` : `${count}, not one group`;
    return `<b>${escape(thing.name || `No ${thing.kind} yet`)}</b><small>${says}</small>`;
  }

  countLit(group) {
    const [from, to] = this.viruses.range(group);
    let n = 0;
    for (const i of this.lit?.found.keys() ?? []) if (i >= from && i < to) n++;
    return n;
  }

  /** Is the view still where the visitor wanted to go? */
  get atAim() {
    const { aim, camera: { x, y, k } } = this;
    return !!aim && Math.abs(k / aim.k - 1) < .03 && Math.hypot(x - aim.x, y - aim.y) * k < 6;
  }

  /** The group that fills the screen, or null for all of them. */
  findHere() {
    const { camera, viruses } = this, { x, y, k, free } = camera, size = Math.min(free[1] - free[0], free[3] - free[2]);
    if (this.isHome) return null;
    // where the visitor wanted to go, as long as the view has not been moved away from it
    if (this.atAim) return this.aim.thing.kind === 'species' ? this.aim.thing.genus : this.aim.thing;
    const fills = g => Math.hypot(g.x - x, g.y - y) < g.r * 1.05 && g.r * k * 2 > size * .5, { aim } = this;
    if (aim && aim.thing.kind !== 'species' && Math.abs(k / aim.k - 1) < .35 && fills(aim.thing)) return aim.thing;          // and as long as it still fills the screen
    const realm = viruses.realms.find(fills);
    if (!realm) return null;
    const family = realm.families.find(fills), genus = family?.genera.find(fills);
    if (genus && (genus.n < family.n || !family.name)) return genus;
    if (family?.name) return family;
    // the patches of two groups reach into each other, so what counts is the family that is nearest to the middle
    let near = null, least = Infinity;
    for (const f of realm.families) {
      const d = Math.hypot(f.x - x, f.y - y) - f.r;
      if (d < least) [near, least] = [f, d];
    }
    const line = viruses.above(near).filter(fills);
    return line.find(g => g.r * k * 2 < size * 1.04) || line.at(-1) || realm;
  }

  /* ---------- what stands out ---------- */

  /** The pointer is on this group, on the map or in a list. It lights up after a moment. */
  point(thing) {
    if (thing !== this.under) [this.under, this.waits] = [thing, WAITS];
  }

  /** How bright everything is while one thing is in question: ranges of species, from wide to narrow, and the last one is the thing itself. Null if nothing is.
   *  Around a virus whose page is open, closer relatives are brighter. */
  findRings() {
    const { viruses, pointed, chosen, open, lit } = this, all = [0, viruses.count, FAR];
    if (lit || !(pointed || chosen || open >= 0)) return null;
    if (pointed) return [all, ...(chosen ? [[...viruses.range(chosen), BESIDE]] : []), [...viruses.range(pointed), LIT]];
    if (chosen) return [all, [...viruses.range(chosen), chosen.kind === 'realm' ? 1.2 : LIT]];          // a realm fills the window, and needs less
    const line = viruses.lineage(viruses.species(open)).slice(0, -1);
    return [all, ...line.map((g, i) => [...viruses.range(g), FAR + (1.25 - FAR) * ((i + 1) / line.length) ** 1.6])];
  }

  /** How bright something is that stands for these species. */
  level(from, to) {
    const { rings } = this;
    if (!rings) return 1;
    const [a, b] = rings.at(-1);
    let level = 1;
    for (const ring of rings) if (from >= ring[0] && to <= ring[1]) level = ring[2];
    return from <= a && to >= b && to - from > b - a ? Math.max(level, WAY) : level;
  }

  /** The names step back together with what they name. */
  soften() {
    const { viruses, pointed } = this;
    for (const { thing, parts: { button } } of this.shown.values()) {
      const level = this.level(...viruses.range(thing));
      button.classList.toggle('far', level < .2);
      button.classList.toggle('beside', level >= .2 && level < .5);
      button.classList.toggle('lit', level > 1.3);
      button.classList.toggle('asked', thing === pointed);
    }
  }

  /* ---------- names ---------- */

  choose() {
    const { camera, viruses, app, lit, open } = this, { k, width, height, free } = camera, { labels } = app, boxes = [...this.covers], want = new Map(), wide = (text, font) => labels.width(text, font);
    const isFree = box => box[0] > 2 && box[2] < width - 2 && box[1] > 60 && box[3] < height - 2 && !boxes.some(b => crosses(box, b));
    const sees = (x, y, r) => x > -r && x < width + r && y > 50 - r && y < height + r;
    const put = (key, label, box, soft = false) => {
      if (box) boxes.push(soft ? [box[0] + 2, box[1] + 2, box[2] - 2, box[3] - 2] : box);
      want.set(key, label);
    };

    const face = (i, chosen) => {
      const s = viruses.species(i), [x, y] = camera.toScreen(viruses.xOf(i), viruses.yOf(i)), picture = s.page?.picture ?? null, size = picture ? chosen ? 54 : k > 12 ? 46 : 36 : 0, r = size / 2 + 2;
      if (!sees(x, y, 30)) return false;
      const t = wide(s.title, SMALL) + (chosen ? 18 : 8), gap = size ? r + 3 : 12, spots = [['right', [x + gap - 3, y - 11, x + gap + t, y + 11]], ['left', [x - gap - t, y - 11, x - gap + 3, y + 11]], ['below', [x - t / 2, y + gap - 2, x + t / 2, y + gap + 19]], ['above', [x - t / 2, y - gap - 19, x + t / 2, y - gap + 2]]];
      const own = [x - r, y - r, x + r, y + r];
      if (size && !chosen && !isFree(own)) return false;
      const spot = spots.find(([, box]) => isFree(box));
      if (!spot && !chosen && !size) return false;
      if (size) boxes.push(own);
      put(`s${i}`, { x: viruses.xOf(i), y: viruses.yOf(i), thing: s, looks: `spot ${spot?.[0] ?? 'right'}${size ? ' face' : ''}${chosen ? ' selected' : ''}`, name: spot || chosen ? s.title : '', note: '', size, face: picture?.face ?? 0, color: s.realm.color }, spot?.[1]);
      return true;
    };
    if (open >= 0) face(open, true);

    // the pictures of viruses that have a page of their own. The names of the islands look for a place beside them
    const own = [...viruses.pages.keys()].filter(i => i !== open && (!lit || lit.found.has(i)) && viruses.species(i).realm.r * k >= 46), circles = own.map(i => {
      const [x, y] = camera.toScreen(viruses.xOf(i), viruses.yOf(i));
      return [x - 24, y - 24, x + 24, y + 24];
    });

    const here = this.findHere(), within = here && (here.realm || here);
    const goal = camera.flight || here === this.aim?.thing ? this.aim?.thing : null;
    this.chosen = goal && goal.kind !== 'species' ? goal : null;
    for (const r of viruses.realms) {
      if (r === within && !lit) continue;            // its name is above the map now
      const R = r.r * k, [x, y] = camera.toScreen(r.x, r.y), name = r.name || 'No realm yet', count = lit ? this.countLit(r) : 0;
      if (!sees(x, y, R + 40) || R * 2 > Math.max(free[1] - free[0], free[3] - free[2]) * 1.15) continue;
      const note = lit ? count ? `${number(count)} of ${number(r.n)} species` : 'none' : R > 62 ? `${number(r.n)} species` : viruses.toldOf(r).short ?? '', big = R > 62, size = big ? clamp(R * .15, 19, 40) : 15, font = `${big ? 500 : 600} ${size.toFixed(0)}px ${SANS}`;
      const half = Math.max(wide(name, font), wide(note, NOTE)) / 2 + 5, high = size * 1.16 + 17;
      const places = big ? [0, -.24, .24, -.42, .42, -.6, .6, -.76, .76].map(d => [x, y + d * R - high / 2]) : [[x, y + R + 5], [x, y - R - high - 4]];
      // names of islands may cover a few stars, but no other name. At the edge of the window they move inwards
      const spot = places.map(([cx, top]) => [clamp(cx, free[0] + half, Math.max(free[0] + half, free[1] - half)), top]).map(([cx, top]) => [cx, top, [cx - half, top, cx + half, top + high]]).filter(([, , box]) => isFree(box)).map(([cx, top, box]) => [cx, top, circles.filter(c => crosses(c, box)).length]).sort((a, b) => a[2] - b[2])[0];
      if (!spot) continue;
      put(`r${r.i}`, { x: r.x + (spot[0] - x) / k, y: r.y + (spot[1] - y) / k, thing: r, looks: `realm${big ? ' big' : ''}${lit && !count ? ' soft' : ''}`, name, note, size, color: r.color, still: true }, [spot[0] - half, spot[1], spot[0] + half, spot[1] + high]);
    }

    // the best known come first. In a small island they come when there is room for them
    for (const i of own) face(i, false);

    const groups = [], room = Math.min(free[1] - free[0], free[3] - free[2]);
    // the names of kingdoms, phyla, classes and orders stand beside the point where their branches meet
    if (!lit && k > camera.least * 1.12) for (const g of viruses.groups) {
      const R = g.r * k, [nx, ny] = viruses.rootOf(g), [x, y] = camera.toScreen(nx, ny);
      if (R > (within && g.realm !== within ? 110 : viruses.toldOf(g).short ? 30 : 74) && R < room * 4 && sees(x, y, 0)) groups.push({ g, R, x, y, count: 0, worth: (viruses.toldOf(g).short ? 6000 : 5000) + Math.min(R, room) * 4 - RANKS.indexOf(g.rank) });          // names that hardly anyone knows come later
    }
    for (const f of viruses.families) {
      const R = f.r * k, [x, y] = camera.toScreen(f.x, f.y);
      if (!sees(x, y, R)) continue;
      const count = lit ? this.countLit(f) : 0;
      if (f.name && (lit ? count && R > 5 : R > (within && f.realm !== within ? 44 : 27) && k > camera.least * 1.5) && R < room * .75) groups.push({ g: f, R, x, y, count, worth: (lit ? count * 40 + 3000 : 1000) + R });
      if (R > 30 && k > camera.least * (lit ? 2.5 : 1.5)) for (const g of f.genera) {
        const own = g.r * k, [gx, gy] = camera.toScreen(g.x, g.y);
        if (own < (lit ? 20 : 40) || (g.n < 2 && k < 60) || own > room * .75 || !sees(gx, gy, own)) continue;
        const some = lit ? this.countLit(g) : 0;
        if (!lit || some) groups.push({ g, R: own, x: gx, y: gy, count: some, worth: own + (lit ? some * 20 : 0) });
      }
    }
    groups.sort((a, b) => b.worth - a.worth);
    let many = 0;
    for (const { g, R, x, y, count } of groups) {
      if (many > 60) break;
      if (g.kind === 'group') {
        // if there is no room for the name with its well-known members, the name comes alone
        const { short } = viruses.toldOf(g);
        let spot = null, hint = '';
        for (const line of R > 84 && short ? [short, ''] : ['']) {
          const long = Math.max(wide(g.name, GROUP), line ? wide(line, NOTE) : 0) + 8, high = line ? 36 : 20, gap = 10;
          spot = [['right', [x + gap, y - 10, x + gap + long, y - 10 + high]], ['left', [x - gap - long, y - 10, x - gap, y - 10 + high]], ['below', [x - long / 2, y + 8, x + long / 2, y + 8 + high]], ['above', [x - long / 2, y - 8 - high, x + long / 2, y - 8]]].find(([, box]) => isFree(box));
          hint = line;
          if (spot) break;
        }
        if (!spot) continue;
        many++;
        const [nx, ny] = viruses.rootOf(g);
        put(`b${g.i}`, { x: nx, y: ny, thing: g, looks: `branch ${spot[0]}`, name: g.name, note: hint, color: g.color }, spot[1]);
        continue;
      }
      const italic = g.kind === 'genus', font = italic ? SCIENCE : GROUP, note = lit ? `${number(count)} ${count === 1 ? 'virus' : 'viruses'}` : '', half = Math.max(wide(g.name, font), note ? wide(note, NOTE) : 0) / 2 + 5, high = note ? 35 : 20;
      if (half > R * 1.5 + 20 && !lit) continue;
      const inner = k > 15 && R > 60, places = (g.n === 1 && k > 8 ? [-19, 42] : inner ? [-R + 15, R - 15] : [0, -R * .45, R * .45, -R - 11, R + 11]).map(d => [x - half, y + d - high / 2, x + half, y + d + high / 2]), box = places.find(isFree);
      if (!box) continue;
      many++;
      put(`${g.kind[0]}${g.i}`, { x: g.x, y: g.y + ((box[1] + box[3]) / 2 - y) / k, thing: g, looks: `group${italic ? ' genus' : ''}`, name: g.name, note, color: g.color }, box);
    }

    if (k > 24 || (lit && k > 12)) {
      let some = 0;
      const [cx, cy] = camera.middle(), near = [];
      for (const g of viruses.genera) {
        const [x, y] = camera.toScreen(g.x, g.y);
        if (!sees(x, y, g.r * k)) continue;
        for (let i = g.first; i < g.first + g.n; i++) {
          if (want.has(`s${i}`) || (lit && !lit.found.has(i))) continue;
          const [sx, sy] = camera.toScreen(viruses.xOf(i), viruses.yOf(i));
          if (sees(sx, sy, 0)) near.push([i, sx, sy, Math.hypot(sx - cx, sy - cy) - (this.shown.has(`s${i}`) ? 30 : 0)]);
        }
      }
      near.sort((a, b) => a[3] - b[3]);
      const most = clamp(k * 3.6, 130, 210), radius = clamp(.62 * k ** .78, 1, 15) / 2;
      for (const [i, x, y] of near) {
        if (some >= MOST_SPECIES) break;
        const s = viruses.species(i), name = labels.shorten(s.title, NOTE, most), half = wide(name, NOTE) / 2 + 5, top = y + radius + 3, box = [x - half, top, x + half, top + 17];
        if (!isFree(box)) continue;
        some++;
        put(`s${i}`, { x: viruses.xOf(i), y: viruses.yOf(i), thing: s, looks: 'spot tiny', name, note: '', size: 0, down: radius + 3, color: s.realm.color }, box);
      }
    }
    this.apply(want);
  }

  make() {
    const button = this.spare.length > 24 ? this.spare.shift() : document.createElement('button');
    if (!button.firstChild) {
      button.type = 'button';
      button.tabIndex = -1;
      button.innerHTML = '<i class="picture"></i><span class="text"><b></b><small></small></span>';
      this.box.append(button);
    }
    const [picture, text] = button.children, [name, note] = text.children;
    return { button, picture, name, note };
  }

  apply(want) {
    for (const [key, label] of this.shown) {
      if (want.has(key)) continue;
      label.parts.button.classList.remove('on');
      this.spare.push(label.parts.button);
      this.shown.delete(key);
    }
    for (const [key, next] of want) {
      const old = this.shown.get(key), parts = old?.parts || this.make(), { button, picture, name, note } = parts;
      if (old?.looks !== next.looks) button.className = `vlabel ${next.looks}${old ? ' on' : ''}`;
      if (old?.name !== next.name) name.textContent = next.name;
      if (old?.note !== next.note) note.textContent = next.note;
      if (next.looks.includes('face') && (old?.size !== next.size || old?.face !== next.face)) {
        picture.style.backgroundPosition = facePlace(next.face);
        button.style.setProperty('--size', `${next.size}px`);
      } else if (next.looks.startsWith('realm') && old?.size !== next.size) button.style.setProperty('--font', `${next.size.toFixed(1)}px`);
      button.style.setProperty('--color', next.color);
      if (!old) {
        void button.offsetWidth;
        button.classList.add('on');
      }
      button.label = { virus: next.thing };
      this.shown.set(key, { ...next, parts });
    }
    this.soften();
    this.move();
  }

  move() {
    const { camera } = this;
    for (const label of this.shown.values()) {
      const [x, y] = camera.toScreen(label.x, label.y);
      label.parts.button.style.transform = `translate3d(${x.toFixed(1)}px,${(y + (label.down || 0)).toFixed(1)}px,0)`;
    }
  }

  /* ---------- every frame ---------- */

  /** What steps back becomes dark, and what the visitor asked for bright. */
  rest(seconds) {
    const share = speed => (this.camera.calm ? 1 : 1 - Math.exp(-seconds * speed)), to = (now, goal, speed) => (Math.abs(now - goal) < .004 ? goal : now + (goal - now) * share(speed));
    this.dim = to(this.dim, this.lit ? DIM : 1, 4.5);
    if (this.under !== this.pointed && (this.waits -= seconds) <= 0) this.pointed = this.under;
    const { lit, open, pointed, chosen, was } = this;
    if (lit !== was.lit || open !== was.open || pointed !== was.pointed || chosen !== was.chosen) {
      this.was = { lit, open, pointed, chosen };
      this.rings = this.findRings();
      this.painter?.aim((from, to) => this.level(from, to));
      this.soften();
    }
    this.painter?.step(share(8));
    this.hush = to(this.hush, lit || this.rings ? 1 : 0, 6);
  }

  /** Returns whether the map has moved. */
  step(seconds, ms) {
    const { camera } = this;
    if (camera.flight) camera.fly(seconds);
    this.rest(seconds);
    const view = [camera.x, camera.y, camera.k, camera.width].join(' '), moving = view !== this.view;
    this.view = view;
    if ((moving && ms - this.labelledAt > 110) || (this.changed && ms - this.labelledAt > 60)) {
      this.labelledAt = ms;
      this.changed = moving;
      this.choose();
    } else if (moving) {
      this.changed = true;
      this.move();
    }
    return moving;
  }

  draw(alpha, time, dpr) {
    this.painter?.draw({ camera: this.camera, alpha, dim: this.dim, time, dpr });
  }
}
