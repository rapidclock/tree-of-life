// The names on the map: groups, organisms around the rim, pictures, and the dates of the rings.
// Names are ranked by how well known they are, and each one is shown only if it does not cover another.

import { clamp, mix, NOWHERE, smooth } from './camera.js';
import { exact, short } from './scale.js';
import { FOUND } from './search.js';
import { KIND } from './tree-data.js';
import { dateLabel, ITALIC } from './words.js';

const SANS = '"Host Grotesk", system-ui, sans-serif', SMALL = `600 13px ${SANS}`, LARGE = `600 16px ${SANS}`, SCIENCE = 'italic 400 14.5px Newsreader, Georgia, serif';
const MOST = 74, MOST_GROUPS = [16, 22], MOST_WAITING = 18, TICKS = 14;
const ALONG = [.42, .56, .3, .7, .82];      // where on its way to the rim a group can have its name, best first
const STEEPEST = .91;               // names lean at most 52 degrees, so that they stay easy to read
const FACES = 10;                   // pictures in a row of faces.jpg
const FEW = 4;                      // along lines in question, names that only scientists know are shown if there are fewer names than this. Never on a phone
const CLEAR = 25;                   // pixels between a name and the splits that it does not belong to

/** Names that say something to most people. While the map grows there is little time to read. */
const isFriendly = (about, fame) => about.common.length > 0 || fame > 90;

const crosses = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export class Labels {
  constructor(app, box) {
    Object.assign(this, { app, box });
    this.shown = new Map();
    this.spare = [];
    this.covers = [];               // the parts of the screen under panels and buttons
    this.top = 0;                   // the lower edge of the trail
    this.head = 0;                  // the lower edge of the bar at the top. In a tour on a phone there is none
    this.slants = [];               // the slanted names, as rows of small squares
    this.late = new Set();          // numbers of organisms in tours whose names once found no room after the others. They go first now
    this.widths = new Map();
    this.ruler = document.createElement('canvas').getContext('2d');
    this.tickBoxes = [];
    this.ticks = Array.from({ length: TICKS }, () => {
      const tick = document.createElement('span');
      tick.className = 'tick';
      box.append(tick);
      return tick;
    });
  }

  width(text, font) {
    const key = font + text;
    let w = this.widths.get(key);
    if (w === undefined) {
      this.ruler.font = font;
      w = this.ruler.measureText(text).width;
      if (this.widths.size > 6000) this.widths.clear();
      this.widths.set(key, w);
    }
    return w;
  }

  shorten(text, font, room) {
    if (this.width(text, font) <= room) return text;
    while (text.length > 5 && this.width(`${text}…`, font) > room) text = text.slice(0, -1);
    return `${text.trimEnd()}…`;
  }

  /* ---------- what to show ---------- */

  choose() {
    const { app } = this, { camera } = app;
    this.boxes = [...this.covers, ...this.tickBoxes];
    this.head = this.covers[0]?.[3] ?? 0;
    this.slants = [];
    this.want = new Map();
    this.said = new Set();
    this.small = camera.isRound || app.grown;
    this.past = app.now < .985;
    const { related, lighted } = app.scene, leans = camera.sight.lean > 0;
    this.lit = related || (leans && lighted.size ? lighted : null);         // names leave these lines open. From straight above, only where the map shows how things are related
    this.way = this.lit && app.scene.way(this.lit);
    this.splits = related ? [...related].filter(p => app.tree.ring[p] <= app.ring).map(p => camera.toScreen(camera.angleOf(p), app.tree.ring[p])) : [];
    this.box.classList.toggle('relation', !!related);        // then all names are faint, except those along the lines in question
    this.narrow = camera.width < 760 || camera.height < 500;            // on a phone, one name is enough for a split and for the group that starts there
    if (app.cover && this.past) {   // names come when the tree has grown
      this.apply();
      return;
    }
    this.meetings();
    if (!this.past) this.marked();
    else if (app.touring) this.markedThen();
    app.changes?.place(this, true);
    this.groups();
    app.changes?.place(this, false);
    if (this.past) this.crossings();
    else this.rim();
    this.stepBack();
    this.apply();
  }

  /** Around what was opened, names are fainter, like the lines that they belong to. Those on the lit line of an organism are not. */
  stepBack() {
    const { tree, scene: { subject, lighted } } = this.app;
    if (subject) for (const label of this.want.values()) if (!tree.holds(subject, label.number) && !lighted.has(label.p)) label.looks += ' aside';
  }

  /** Where a name belongs on the screen. In a tree seen from the side, a line that is on its way to the rim (`line`) can be inside the circle of this moment. */
  spotOf({ angle, ring, then, line }) {
    const { camera, scene, ring: now } = this.app, at = then ? now : ring, [x, y] = camera.toScreen(angle, at);
    if (!line || !scene.grown) return [x, y];
    const [x0, y0] = scene.placeAt(line, at), [x1, y1] = camera.toScreen(scene.angleAt(line, at), at);
    return [x + x0 - x1, y + y0 - y1];
  }

  onScreen(x, y, margin = 0) {
    const { width, height } = this.app.camera;
    return x > -margin && x < width + margin && y > Math.max(4, this.head - 12) && y < height + margin;
  }

  /** `date`: the box may cover the date of a ring. */
  isFree(box, date = false) {
    return !this.boxes.some(b => crosses(box, b) && !(date && this.tickBoxes.includes(b)));
  }

  /** Where the name of a split can stand, best first: { side, down, box, open, clear }. Beside it, and if a line in question runs there, a little below or
   *  above. open: the name covers none of these lines. clear: it is much closer to its own split than to any other on them.
   *  `meet`: these lines meet here. Then it can also stand under the split, and dates of rings make room for it. */
  beside(x, y, t, meet = false) {
    const { way, splits } = this, spots = [], sides = (way ? [0, 23, -23] : [0]).flatMap(down => [['right', down], ['left', down]]);
    if (way && meet) sides.push(['under', 29]);
    for (const [side, down] of sides) {
      const from = side === 'right' ? x + 18 : side === 'left' ? x - 18 - t : x - t / 2, to = from + t, top = y + down - 20, low = top + 40;       // where the letters are
      const box = [side === 'right' ? x - 8 : from - 8, top, side === 'left' ? x + 8 : to + 8, low];
      if (!this.isFree(box, meet)) continue;
      const open = !way?.some(([a, b]) => a > from - (side === 'right' ? 9 : 14) && a < to + (side === 'left' ? 9 : 14) && b > top + 1 && b < low - 1);
      // on the same line, splits can be close together: right beside its own one, only the other end of the name counts
      const start = side === 'right' && !down ? from + t / 2 : from, end = side === 'left' && !down ? to - t / 2 : to;
      const clear = !splits.some(([a, b]) => Math.hypot(a - x, b - y) > 4 && Math.hypot(Math.max(start - a, 0, a - end), Math.max(top + 4 - b, 0, b - low + 4)) < CLEAR);
      spots.push({ side, down, box, open, clear });
    }
    return spots;
  }

  inView(tip) {
    const { view } = this.app.scene;
    return view.all || (tip > view.low && tip < view.high);
  }

  /** The point where all traced lines meet always has its date, and its name if it has one. So has the split that a tour tells about. The other points
   *  where traced lines meet have them if there is a good place. */
  meetings() {
    const { tree, camera, names, meetings, relation, tracing, ring: nowRing } = this.app;
    for (const p of meetings) {
      if (tree.ring[p] > nowRing) continue;
      const about = names.about(p), angle = camera.angleOf(p), ring = tree.ring[p], [x, y] = camera.toScreen(angle, ring), whole = about.title || (tracing ? 'They meet here' : 'The lines part here'), note = dateLabel(about), gone = about.title && tree.hasDiedOut(p);
      if (!this.onScreen(x, y)) continue;
      // on a small screen there may only be room for a part of the name
      const right = Math.min(camera.free[1] + 60, camera.width - 4), room = Math.max(x - 32, right - x - 28);
      const spots = [...new Set([whole, whole.replace(/ \(.*/, ''), this.shorten(whole, LARGE, room)])].flatMap(name =>
        this.beside(x, y, Math.max(this.width(name, LARGE) + (gone ? 13 : 0), this.width(note, SMALL)), true).filter(s => s.box[0] > 4 && s.box[2] < right).map(s => ({ ...s, name, worse: 8 * !s.open + 4 * (name !== whole) + 2 * !s.clear + !this.isFree(s.box) })));
      const [spot] = spots.sort((a, b) => a.worse - b.worse);
      if (!spot || (tracing && p !== relation && !(spot.open && spot.clear))) continue;
      const { side, box } = spot;
      this.boxes.push([side === 'right' ? x + 10 : box[0], box[1], side === 'left' ? x - 10 : box[2], box[3]], [x - 6, y - 6, x + 6, y + 6]);      // the name and the point, with room for others around the point
      this.said.add(whole);
      this.want.set(`g${tree.number[p]}`, { p, number: tree.number[p], angle, ring, down: spot.down, looks: `node big meet ${side}${spot.open ? '' : ' bare'}${about.kind === KIND.calculated ? ' modelled' : about.kind ? '' : ' undated'}${gone ? ' gone' : ''}`, name: spot.name, italic: about.title && about.italic, note, share: 0, room: box.map((edge, i) => edge - (i % 2 ? y : x)) });
    }
  }

  /** Names of groups, beside the point where they split. On the whole map they stand in the middle of the group. If the map shows how things are related,
   *  only the splits on the way have names. */
  groups() {
    const { app } = this, { tree, camera, scene, names, ring: nowRing, open } = app, { related } = scene, found = [];
    for (let i = 0; i < scene.count; i++) {
      const p = scene.drawn[i], w = scene.widths[i];
      if (w < 90 || tree.isTip(p) || (this.past && tree.ring[p] > nowRing) || this.want.has(`g${tree.number[p]}`)) continue;
      const about = names.about(p);
      if (!about.title || (app.grown && !isFriendly(about, names.fame(p))) || (w < this.width(about.title, LARGE) * .8 && w < 200)) continue;
      const arc = this.small && !this.past, angle = camera.angleOf(p);
      if (!arc && (related?.has(p) === false || !this.stands(p, angle, tree.ring[p]))) continue;
      const fame = names.fame(p), weight = Math.min(fame, 220) * 1.1 + Math.min(150, w * .25) + (p === open ? 200 : 0) + (this.shown.has(`g${tree.number[p]}`) ? 14 : 0) + (about.common.length ? 25 : this.small ? -150 : fame ? 0 : -60);
      found.push({ p, angle, arc, about, weight });
    }
    found.sort((a, b) => b.weight - a.weight);
    const free = box => this.isFree(box) && !this.slants.some(s => s.squares.some(([x0, y0, x1, y1]) => crosses([x0 - 5, y0 - 5, x1 + 5, y1 + 5], box)));
    const right = camera.width - Math.max(0, app.side - 10), few = Math.min(camera.width, camera.height) < 500 ? 0 : FEW;
    let n = 0;
    const placed = [];
    for (const { p, angle, arc, about, weight } of found) {
      if (n >= MOST_GROUPS[this.small ? 0 : 1] || (this.small && weight < 0)) break;
      if (related && !arc && n >= few && !isFriendly(about, names.fame(p))) continue;
      const minor = !arc && weight < 120, name = about.title, note = arc ? '' : dateLabel(about), gone = tree.hasDiedOut(p), t = Math.max(this.width(name, minor ? SMALL : LARGE) + (gone ? 13 : 0), this.width(note, SMALL));
      if (minor) app.changes?.place(this, false);
      if (this.said.has(name) || (arc && placed.some(q => this.nearlySame(p, q)))) continue;
      let ring = tree.ring[p], box, side, down = 0;
      if (arc) {
        const last = this.shown.get(`g${tree.number[p]}`)?.share, shares = last ? [last, ...ALONG] : ALONG;
        const share = shares.find(k => {
          ring = mix(tree.ring[p], tree.end[p], k);
          const [x, y] = camera.toScreen(angle, ring);
          box = [x - t / 2 - 4, y - 12, x + t / 2 + 4, y + 12];
          return this.onScreen(x, y) && free(box);
        });
        if (!share) continue;
        about.share = share;
      } else {
        const [x, y] = camera.toScreen(angle, ring);
        const sides = x + t + 26 > right ? ['left'] : p === open || related ? ['right', 'left'] : ['right'];
        const spot = this.beside(x, y, t).find(s => s.open && s.clear && sides.includes(s.side) && s.box[0] > 0 && free(s.box));
        if (!spot) continue;
        ({ box, side, down } = spot);
      }
      this.boxes.push(box);
      this.said.add(name);
      placed.push(p);
      n++;
      const looks = arc ? `arc${gone ? ' gone' : ''}` : `node ${side}${minor ? '' : ' big'}${about.kind === KIND.calculated ? ' modelled' : about.kind ? '' : ' undated'}${gone ? ' gone' : ''}`;
      this.want.set(`g${tree.number[p]}`, { p, number: tree.number[p], angle, ring, down, looks, name, italic: about.italic, note, share: arc ? about.share : 0 });
    }
  }

  /** Can a split have its name? In a tree seen from the side, not if it is on the near side, where branches are faint, or in front of a lit line that it is not on. */
  stands(p, angle, ring) {
    const { camera, open } = this.app, [x, y] = camera.toScreen(angle, ring);
    if (!this.onScreen(x, y)) return false;
    return !camera.sight.lean || p === open || !!this.lit?.has(p) || (camera.clear(angle, ring) > .4 && !this.way?.some(([a, b]) => Math.hypot(a - x, b - y) < CLEAR));
  }

  /** One group makes up most of the other. On the whole map, one name is enough for both. */
  nearlySame(p, q) {
    const { tips, number, size } = this.app.tree, [big, small] = tips[p] > tips[q] ? [p, q] : [q, p];
    return tips[small] > tips[big] * .7 && number[small] >= number[big] && number[small] < number[big] + size[big];
  }

  /** In the past: what is alive at that moment, and what the other lines lead to. */
  crossings() {
    const { app } = this, { tree, camera, scene, names, landmarks } = app, ring = app.ring, found = [], alive = life => this.isAlive(life);
    if (app.now > .06) for (const m of landmarks.all) {
      if (m.group || !alive(m.life) || !this.inView(m.rim)) continue;
      const picture = landmarks.pictures.get(m.number);
      found.push({ key: `a${m.number}`, p: -1, number: m.number, angle: (m.rim + .5) * camera.tipAngle, name: m.common[0] || m.name.replace(/ \([A-Z][a-z]+\)(?= [a-z])/, ''), italic: !m.common.length, picture, weight: 200 + m.fame + (picture ? 300 : 0) });
    }
    for (let i = 0; i < scene.count; i++) {
      const p = scene.drawn[i], w = scene.widths[i], up = tree.parent[p];
      if (w < 14 || tree.ring[up] > ring || tree.ring[p] <= ring) continue;
      const number = tree.number[p], own = tree.isTip(p) && alive(this.lifeOf(p)), marked = landmarks.points.get(number);
      if (own && marked && !marked.group) {
        const known = found.find(c => c.number === number);
        if (known) Object.assign(known, { p, line: p, angle: scene.angleAt(p, ring) });
        continue;
      }
      if (!own && w < 40) continue;
      const q = own ? p : names.within(p);
      if (q < 0) continue;
      const about = names.about(q);
      if (app.grown && !isFriendly(about, own ? 0 : names.fame(q))) continue;
      const name = own ? about.title : `To ${names.inside(q)}`;
      found.push({ key: `t${number}`, p: q, number: tree.number[q], line: p, angle: scene.angleAt(p, ring), name, italic: own && about.italic, soft: !own, weight: w * .3 + names.fame(q) + (own ? 150 : 0) });
    }
    for (const c of found) if (this.shown.has(c.key)) c.weight += 15;
    found.sort((a, b) => b.weight - a.weight);
    let n = 0;
    for (const c of found) {
      const { key, p, number, name, italic, picture, soft } = c, place = { p, number, line: c.line, angle: c.angle, ring, then: true, name, italic, picture };
      if (n >= MOST_WAITING * (this.small ? 1.6 : 1)) break;
      if (this.said.has(name) || this.want.has(`r${number}`)) continue;
      const [x, y] = this.spotOf(place);
      if (app.grown) {              // this moment is the rim now, so the names stand around it
        if (this.onScreen(x, y, 10) && this.placeOnRim({ ...place, soft }, x, y, 1)) n++;
        continue;
      }
      const t = this.width(name, italic ? SCIENCE : SMALL), size = picture ? 34 : 0, box = [x - t / 2 - 4, y - 26 - size / 2, x + t / 2 + 4, y - 6 + size / 2];
      if (!this.onScreen(x, y) || !this.isFree(box)) continue;
      this.boxes.push(box);
      this.said.add(name);
      n++;
      this.want.set(key, { ...place, looks: `over${soft ? ' soft' : ''}${picture ? ' face' : ''}`, note: '', size });
    }
  }

  lifeOf(p) {
    const life = this.app.tree.lives.get(p);
    return life && [life.first[0], life.last[1]];
  }

  isAlive(life) {
    const { tree, now } = this.app, age = tree.scale.age(now);
    return !!life && life[0] >= age && life[1] * .997 <= age;
  }

  /** The same as `marked` for an earlier moment: where the line is then, or the whole group if it has parted already. */
  markedThen() {
    const { tree, camera, scene, names, landmarks, marked, ring } = this.app, all = [];
    for (const p of marked) {
      const about = names.about(p), parted = tree.ring[p] <= ring;
      let q = p;
      while (q && tree.ring[tree.parent[q]] > ring) q = tree.parent[q];
      if (!q || (parted && tree.end[p] < ring * .999) || this.said.has(about.title)) continue;
      const here = parted || (q === p && (tree.isTip(p) ? this.isAlive(this.lifeOf(p)) : tree.isExtinct(p)));
      all.push({ p, number: tree.number[p], line: parted ? 0 : q, angle: parted ? camera.angleOf(p) : scene.angleAt(q, ring), ring, then: true, name: here ? about.title : `To ${names.inside(p)}`, italic: here && about.italic, picture: landmarks.pictures.get(tree.number[p]) });
    }
    this.placeMarked(all, 1);
  }

  /** What a tour tells about always gets its name. If such names are close together, they move apart a little, then the pictures make room, and then they stand inside the rim.
   *  Where the name of a species is too long, its genus is enough, or "H. naledi" if others here belong to that genus as well. If a name still finds no room, all are placed
   *  again, and this one goes first. If nothing helps, it is cut off. Returns those that have no place at all. */
  placeMarked(all, tipWidth) {
    if (!all.length) return all;
    const { camera, marked, names } = this.app, ways = c => [[c.picture, 'outside'], [null, 'outside'], [null, 'inside']], put = (c, name, [picture, named], by, entire) => {
      const label = { ...c, name, angle: c.angle + by * 16 / Math.max(camera.radius(c.ring), 1) / camera.squeeze, picture, selected: true, entire }, [x, y] = this.spotOf(label);
      return this.onScreen(x, y, 10) && this.placeOnRim(label, x, y, tipWidth, named);
    };
    const whole = c => {
      const [genus, ...rest] = c.italic ? c.name.split(' ') : [], shared = marked.some(p => p !== c.p && names.about(p).science.startsWith(`${genus} `)), forms = rest.length ? [c.name, shared ? `${genus[0]}. ${rest.join(' ')}` : genus] : [c.name];
      return ways(c).some(way => [[0, 1, -1], [2, -2, 3, -3]].some(steps => forms.some(name => steps.some(by => put(c, name, way, by, true)))));
    };
    const cut = c => ways(c).some(way => [0, 1, -1, 2, -2, 3, -3, 4, -4].some(by => put(c, c.name, way, by, false)));
    const keep = ({ boxes, slants, want, said }) => ({ boxes: [...boxes], slants: [...slants], want: new Map(want), said: new Set(said) }), before = keep(this);
    let best = null, order = [...all].sort((a, b) => this.late.has(b.number) - this.late.has(a.number));
    for (let n = 0; n < all.length && best?.left.length !== 0; n++) {
      if (n) Object.assign(this, keep(before));
      const left = order.filter(c => !whole(c));
      if (!best || left.length < best.left.length) best = { left, placed: keep(this) };
      order = [...left, ...order.filter(c => !left.includes(c))];
      for (const c of left) this.late.add(c.number);
    }
    Object.assign(this, best.placed);
    return best.left.filter(c => !cut(c));
  }

  /** Does the map show whose genome has been read, and nobody here has one? */
  isDark(p) {
    const { tree, scene: { genomes } } = this.app;
    return !!genomes && genomes.dark(tree.number[p], tree.size[p], tree.isExtinct(p));
  }

  /** The hosts of a virus are often close relatives. Their names stand side by side in the order of their lines, each as close to its own place as there is room. If they have to
   *  move, they are a little higher, and threads.js draws a short line from the place to the name. The best known come first in `all`: if there is no room for all, the last ones wait. */
  placeHosts(all) {
    const { camera } = this.app, keep = ({ boxes, slants, want, said }) => ({ boxes: [...boxes], slants: [...slants], want: new Map(want), said: new Set(said) }), before = keep(this), here = all.filter(c => this.onScreen(...this.spotOf(c), 10));
    let best = null;
    for (let n = here.length; n > 0 && !best?.all; n--) for (const pictures of [true, false]) {
      const list = here.slice(0, n).sort((a, b) => a.angle - b.angle), wide = c => Math.max(camera.radius(c.ring), 1) * camera.squeeze, own = list.map(c => c.angle * wide(c)), blocks = [], places = [];
      const sizes = list.map(c => {
        const [ux, uy] = camera.outward(c.angle, c.ring), lean = clamp(Math.atan2(uy, Math.abs(ux)), -STEEPEST, STEEPEST);
        return Math.max(pictures && c.picture ? 50 : 0, 22 / Math.max(.5, Math.abs(ux) * Math.cos(lean) + uy * Math.sin(lean)));
      });
      // neighbors that do not fit beside each other become one block, and a block stands where its names have the shortest way
      list.forEach((c, i) => {
        blocks.push({ items: [i], size: sizes[i], sum: own[i] - sizes[i] / 2 });
        while (blocks.length > 1) {
          const b = blocks.at(-1), a = blocks.at(-2);
          if (a.sum / a.items.length + a.size <= b.sum / b.items.length) break;
          a.sum += b.sum - b.items.length * a.size;
          a.items.push(...b.items);
          a.size += b.size;
          blocks.pop();
        }
      });
      for (const b of blocks) {
        let at = b.sum / b.items.length;
        for (const i of b.items) {
          places[i] = at + sizes[i] / 2;
          at += sizes[i];
        }
      }
      const far = Math.max(...places.map((at, i) => Math.abs(at - own[i]))), lift = far > 5 ? 17 : 0;
      if (pictures && far > 46) continue;
      Object.assign(this, keep(before));
      const put = list.filter((c, i) => {
        const label = { ...c, angle: places[i] / wide(c), picture: pictures ? c.picture : null, selected: true, entire: true, lift }, [x, y] = this.spotOf(label);
        return this.placeOnRim(label, x, y, camera.tipWidth, 'outside');
      }).length;
      if (!best || put > best.put) best = { put, all: put === n, placed: keep(this) };
      if (best.all) break;
    }
    if (best) Object.assign(this, best.placed);
    return [];
  }

  /** A well-known organism or group at the rim, or at the end of its line. Its part of the tree may not have loaded. A branch has more numbers than members, so those asked for are its own. */
  ofMark(m) {
    const { landmarks, tree, camera, scene: { genomes } } = this.app, picture = landmarks.pictures.get(m.number);
    return { p: -1, number: m.number, soft: !!genomes && genomes.dark(m.number, m.tips, !!(m.flags & FOUND.extinct)), angle: (m.rim + m.tips / 2) * camera.tipAngle, ring: m.life ? tree.scale.ring(m.life[1]) : 1, name: m.common[0] || m.name.replace(/ \([A-Z][a-z]+\)(?= [a-z])/, ''), italic: !m.common.length && ITALIC.has(m.rank),
      picture, gone: !!(m.flags & FOUND.extinct), died: (m.flags & (FOUND.extinct | FOUND.fossils)) === FOUND.extinct, weight: 60 + Math.min(m.fame, 250) + (picture ? 850 : 0) };
  }

  /** The same for any point of the tree. Null if it has no name. `called`: another name for it, { title, italic }. */
  ofPoint(p, old, weight = 0, called = null) {
    const { tree, names, camera } = this.app, about = names.about(p), { title, italic } = called || about, gone = tree.isExtinct(p), tip = tree.isTip(p);
    if (!title) return null;
    return { p, number: tree.number[p], soft: this.isDark(p), angle: camera.angleOf(p), ring: tip ? tree.ring[p] : gone ? tree.end[p] : 1, name: title, italic, picture: old?.picture, gone, died: tree.hasDiedOut(p), group: !tip && about.rank !== 'species',
      weight: Math.max(old?.weight ?? 0, weight + names.fame(p) + (about.common.length ? 12 : !tip && this.small ? -80 : 0)) };
  }

  /** The open organism, or everything that is traced: before all other names, so that nothing takes their place. */
  marked() {
    const { tree, camera, landmarks, names, marked, touring, hosting } = this.app;
    const all = (hosting ? hosting.named : marked).map(p => {
      const mark = landmarks.points.get(tree.number[p]), known = mark && this.ofMark(mark);
      return this.ofPoint(p, known, 0, hosting && !known ? names.picked(p) : null) || known;
    }).filter(c => c && !(this.narrow && this.said.has(c.name)));
    for (const c of hosting ? this.placeHosts(all) : touring ? this.placeMarked(all, camera.tipWidth) : all) {
      const [x, y] = camera.toScreen(c.angle, c.ring);
      if (this.onScreen(x, y, 10)) this.placeOnRim({ ...c, selected: true }, x, y, camera.tipWidth);
    }
  }

  /** Around the rim, and at the ends of extinct lines: pictures first, then the best-known names, then every name there is room for. */
  rim() {
    const { tree, camera, scene, landmarks } = this.app, found = new Map();
    for (const m of landmarks.all) if ((!m.group || landmarks.pictures.has(m.number)) && this.inView(m.rim) && !found.has(m.number)) found.set(m.number, this.ofMark(m));
    for (let i = 0; i < scene.count; i++) {
      const p = scene.drawn[i], w = scene.widths[i], tip = tree.isTip(p), number = tree.number[p];
      if ((tip ? w < 2 : w < 13 || w > 190) || !tree.named[p] || this.want.has(`g${number}`) || !this.inView(tree.rim[p] + tree.tips[p] / 2)) continue;
      const c = this.ofPoint(p, found.get(number), tip ? 0 : 40 + Math.min(60, w * .5));
      if (c) found.set(number, c);
    }
    for (const c of found.values()) if (this.shown.has(`r${c.number}`)) c.weight += 10;

    let n = 0, tries = 0;
    for (const c of [...found.values()].sort((a, b) => b.weight - a.weight)) {
      if (n >= MOST || tries > 900) break;
      if (this.want.has(`r${c.number}`) || (this.said.has(c.name) && !c.picture)) continue;
      tries++;
      const [x, y] = camera.toScreen(c.angle, c.ring);
      if (this.onScreen(x, y, 10) && this.placeOnRim(c, x, y, camera.tipWidth)) n++;
    }
  }

  /** named: only with its name, which must be on this side of the rim. */
  placeOnRim(c, x, y, tipWidth, named = '') {
    const { camera } = this.app, [ux, uy] = camera.outward(c.angle, c.ring), size = c.picture ? (tipWidth > 6 ? 46 : 34) : 0, off = size * .58 + (c.lift || 0);
    const cx = x + ux * off, cy = y + uy * off, key = `r${c.number}`, label = { ...c, looks: '', note: '', size, off }, dagger = c.died ? 11 : 0;
    let face = null;
    if (size) {
      const r = size / 2 + 1;
      face = [cx - r, cy - r, cx + r, cy + r];
      if (this.small && !c.selected && (face[0] < 0 || face[2] > camera.width)) return false;
      if (!(c.selected ? !this.boxes.some(b => !this.tickBoxes.includes(b) && crosses(face, b)) : this.isFree(face)) || this.slants.some(s => s.squares.some(q => crosses(q, face)))) return false;
    }
    // names lean out from the rim
    const lean = clamp(Math.atan2(uy, Math.abs(ux)), -STEEPEST, STEEPEST), side = ux >= -.02 ? 1 : -1, dx = Math.cos(lean) * side, dy = Math.sin(lean), gap = size ? size * .56 + 3 : 7, sx = cx + ux * gap, sy = cy + uy * gap;
    const font = c.italic ? SCIENCE : SMALL, room = c.entire ? 999 : Math.max(64, Math.min(168, dy < -.2 && this.top ? (sy - this.top) / -dy - 8 : 999));
    label.name = this.shorten(label.name, font, room - 6 - dagger);
    let t = this.width(label.name, font) + (c.selected ? 16 : 6) + dagger, spot = named === 'inside' ? null : this.slant(sx, sy, dx, dy, t, c.selected), inward = false, turn = lean * side;
    if (!spot && c.selected && named !== 'inside') {    // it must be there: steeper or less steep if that helps, or else shorter
      for (const more of [.2, -.2, .4, -.4, .6, .8, 1]) {
        const steep = Math.abs(lean) + more, slope = lean > 0 ? steep : -steep;
        if (spot || steep > 1.2 || steep < .4) continue;
        spot = this.slant(sx, sy, Math.cos(slope) * side, Math.sin(slope), t, true);
        if (spot) turn = slope * side;
      }
      if (!c.entire) for (t -= 14; t > 50 && !spot; t -= 14) {
        spot = this.slant(sx, sy, dx, dy, t, true);
        if (spot) label.name = this.shorten(label.name, font, t - 14 - dagger);
      }
    }
    if (!spot && (named ? named === 'inside' : !size && !this.small && tipWidth > 11 && !c.gone)) {     // no room outside: write along the line, inside the rim
      const steep = Math.atan2(uy, Math.abs(ux));
      if (Math.abs(steep) < 1.15) {
        spot = this.slant(x - ux * 9, y - uy * 9, -ux, -uy, t, c.selected);
        if (spot) [inward, turn] = [true, steep * side];
      }
    }
    if (!spot && (named || !size)) return false;
    if (face) this.boxes.push(face);            // only now, so that it is not in the way of its own name
    if (!spot) label.name = '';
    else this.said.add(c.name);
    label.looks = `rim${size ? ' face' : ''}${c.group ? ' group' : ''}${c.died ? ' gone' : ''}${c.selected ? ' selected' : c.soft ? ' soft' : ''}`;
    Object.assign(label, { turn, backward: inward ? side > 0 : side < 0, gap: inward ? -9 : gap });
    this.want.set(key, label);
    return true;
  }

  /** Room for a slanted name? It is checked as a row of small squares. `selected`: dates make room for it, and it is a little higher. */
  slant(x, y, dx, dy, length, selected = false) {
    const { width, height } = this.app.camera, high = selected ? 9 : 7, n = Math.max(1, Math.ceil(length / 16)), edge = high + 4, highest = Math.max(edge, this.head - 4), squares = [];
    for (let i = 0; i < n; i++) {
      const d = Math.min(length - 8, 8 + i * 16), px = x + dx * d, py = y + dy * d, box = [px - high, py - high, px + high, py + high];
      if ((this.small || selected ? px < edge || px > width - edge : (px < 4 || px > width - 4) && i < 3) || py < highest || py > height - 4 || !this.isFree(box, selected)) return null;
      squares.push(box);
    }
    for (const s of this.slants) {
      if (Math.abs(s.dx - dx) + Math.abs(s.dy - dy) < .12) {    // the same slant: they only need room between their lines
        const ox = s.x - x, oy = s.y - y, along = ox * dx + oy * dy;
        if (Math.abs(oy * dx - ox * dy) < high + s.high && along < length + 6 && along + s.length > -6) return null;
      } else if (s.squares.some(a => squares.some(b => crosses(a, b)))) return null;
    }
    const spot = { x, y, dx, dy, length, high, squares, selected };
    this.slants.push(spot);
    return spot;
  }

  /* ---------- the page ---------- */

  make() {
    const button = this.spare.length > 24 ? this.spare.shift() : document.createElement('button');
    if (!button.firstChild) {
      button.type = 'button';
      button.tabIndex = -1;
      button.innerHTML = '<i class="picture"></i><span class="text"><b></b><small></small></span>';
      this.box.append(button);
    }
    const [picture, text] = button.children, [name, note] = text.children;
    return { button, picture, text, name, note };
  }

  apply() {
    const { tree } = this.app;
    for (const [key, label] of this.shown) {
      if (this.want.has(key)) continue;
      label.parts.button.classList.remove('on');
      this.spare.push(label.parts.button);
      this.shown.delete(key);
    }
    for (const [key, next] of this.want) {
      const old = this.shown.get(key), parts = old?.parts || this.make(), { button, picture, text, name, note } = parts;
      if (old?.looks !== next.looks) button.className = `label ${next.looks}${old ? ' on' : ''}`;
      if (old?.name !== next.name) name.textContent = next.name;
      if (old?.italic !== next.italic) name.classList.toggle('science', !!next.italic);
      if (old?.note !== next.note) note.textContent = next.note;
      if (next.picture && old?.size !== next.size) {
        picture.style.backgroundPosition = facePlace(next.picture.face);
        picture.style.setProperty('--size', `${next.size}px`);
      }
      button.style.setProperty('--color', next.p >= 0 ? tree.colors[tree.tint[next.p]] : '#dfe6ff');
      if (!old) {
        text.style.transform = '';
        void button.offsetWidth;    // start the fade from nothing, also for a button that was used before
        button.classList.add('on');
      }
      button.label = next;
      this.shown.set(key, { ...next, parts, turned: old?.turned ?? '' });
    }
    this.move();
  }

  /** Puts the names where the map is now. Runs in every frame in which the map moves. */
  move() {
    const { camera, ring } = this.app;
    for (const label of this.shown.values()) {
      let [x, y] = this.spotOf(label), turned = '';
      y += label.down || 0;
      if (label.looks.startsWith('rim')) {
        const [ux, uy] = camera.outward(label.angle, label.then ? ring : label.ring);
        x += ux * label.off;
        y += uy * label.off;
        if (label.name) turned = `translate(${(ux * label.gap).toFixed(1)}px,${(uy * label.gap).toFixed(1)}px) rotate(${label.turn.toFixed(3)}rad)${label.backward ? ' translateX(-100%)' : ''}`;
      }
      label.parts.button.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
      if (label.turned !== turned) label.parts.text.style.transform = label.turned = turned;
    }
  }

  /* ---------- dates of the rings ---------- */

  /** Along the gap in the circle, or at the left edge when you are close. */
  moveTicks() {
    const { app } = this, { camera, scene } = app, { width, height } = camera, whole = scene.view.all;
    this.tickBoxes = [];
    // dates make room for what is marked and its name, and for the names of the points where marked lines meet
    const kept = app.marked.map(p => camera.toScreen(camera.angleOf(p), Math.min(app.tree.end[p], app.ring))), names = [...this.shown.values()].filter(label => label.room).map(({ angle, ring, room }) => {
      const at = camera.toScreen(angle, ring);
      return room.map((edge, i) => edge + at[i % 2]);
    });
    let n = 0, x0 = -99, y0 = -99;
    for (const [age, ring, great] of scene.dates) {
      if (n >= TICKS) break;
      if (ring > app.ring) continue;
      const seen = ([x, y]) => x > 38 && x < width - 40 && y > 74 && y < height - 14;
      let at = whole ? this.gapPoint(ring) : camera.sight.lean ? [] : this.edgePoint(ring);
      if (whole && this.crossesLit(at)) at = camera.radius(ring) < 70 ? this.gapPoint(ring, -1) : [];
      if (!seen(at) && camera.sight.lean) at = this.crossing(ring);
      const [x, y] = at;
      if (!seen(at) || Math.hypot(x - x0, y - y0) < 30 || (Math.abs(x - x0) < 76 && Math.abs(y - y0) < 16)) continue;
      if (this.covers.some(b => x > b[0] - 34 && x < b[2] + 30 && y > b[1] - 6 && y < b[3] + 6) || kept.some(k => Math.abs(k[0] - x) < 54 && Math.abs(k[1] - y) < 30)) continue;
      const box = [x - 36, y - 9, x + 36, y + 9];
      if (names.some(name => crosses(name, box)) || this.slants.some(s => s.selected && s.squares.some(square => crosses(square, box)))) continue;
      [x0, y0] = [x, y];
      this.tickBoxes.push(box);
      const tick = this.ticks[n++], text = great || whole ? short(age) : exact(age), looks = `tick on${great ? ' great' : ''}`;
      if (tick.textContent !== text) tick.textContent = text;
      if (tick.className !== looks) tick.className = looks;
      tick.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
    }
    for (; n < TICKS; n++) if (this.ticks[n].className !== 'tick') this.ticks[n].className = 'tick';
  }

  /** `side`: -1 for the other side of a small ring. */
  gapPoint(ring, side = 1) {
    const { camera } = this.app, [cx, cy] = camera.center(), heading = camera.gapAngle * camera.squeeze + camera.tilt, r = camera.radius(ring), across = Math.sin(heading) * side;
    const [x, y] = camera.project(cx + r * across, cy - r * Math.cos(heading), camera.above(ring));
    // seen from the side, the stem would run through the dates of small rings, so they stand beside these
    return [x + 42 * clamp(across * 4, -1, 1) * smooth(.1, .5, camera.sight.lean) * (1 - smooth(40, 90, r)), y];
  }

  /** Would a date there cover a lit line? */
  crossesLit([x, y]) {
    return !!this.way?.some(([a, b]) => Math.abs(a - x) < 38 && Math.abs(b - y) < 11);
  }

  /** Where a ring reaches the left edge of the screen when the view leans. A circle is then no circle on the screen, so this looks along it. */
  crossing(ring) {
    const { camera } = this.app, { height, squeeze, angle } = camera, reach = camera.reach / squeeze, undo = (camera.twist(camera.ring) - camera.twist(ring)) / squeeze;
    let x0, y0;
    for (let i = 0; i <= 48; i++) {
      const [x, y] = camera.toScreen(angle + undo + reach * (i / 24 - 1), ring);
      if (i && x0 !== NOWHERE && x !== NOWHERE && (x0 < 60) !== (x < 60)) {
        const at = mix(y0, y, (60 - x0) / (x - x0));
        if (at > 74 && at < height - 14) return [60, at];
      }
      [x0, y0] = [x, y];
    }
    return [];
  }

  /** Where a ring reaches the left edge of the screen, or its lower edge if it runs up and down there. */
  edgePoint(ring) {
    const { camera } = this.app, { width, height, depth } = camera, h = camera.heading(camera.angle, camera.ring), sin = Math.sin(h), cos = Math.cos(h), r = camera.radius(ring), up = depth * (ring - camera.ring);
    // `side` runs along the ring from the middle of the screen, `out` away from the center of the map
    const drop = side => up - side * side / (r + Math.sqrt(Math.max(0, r * r - side * side)));
    let side = 0;
    if (Math.abs(cos) > .25) for (let i = 0; i < 3; i++) side = (60 - width / 2 - sin * drop(side)) / cos;
    else for (let i = 0; i < 3; i++) side = (height / 2 - 90 + cos * drop(side)) / sin;
    const out = drop(side);
    return [width / 2 + sin * out + cos * side, height / 2 - cos * out + sin * side];
  }
}

/** Where one picture is in faces.jpg, for `background-position`. */
export function facePlace(face) {
  const rows = 7;
  return `${face % FACES / (FACES - 1) * 100}% ${Math.floor(face / FACES) / (rows - 1) * 100}%`;
}


