// The names on the map: groups, organisms around the rim, pictures, and the dates of the rings.
// Names are ranked by how well known they are, and each one is shown only if it does not cover another.

import { clamp, mix } from './camera.js';
import { exact, short } from './scale.js';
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
    this.slants = [];
    this.want = new Map();
    this.said = new Set();
    this.small = camera.isRound || app.grown;
    this.past = app.now < .985;
    const { related } = app.scene;
    this.way = related && app.scene.way();
    this.splits = related ? [...related].map(p => camera.toScreen(camera.angleOf(p), app.tree.ring[p])) : [];
    this.box.classList.toggle('relation', !!related);        // then all names are faint, except those along the lines in question
    this.narrow = camera.width < 760;       // on a phone, one name is enough for a split and for the group that starts there
    this.meetings();
    if (!this.past) this.marked();
    else if (app.touring) this.markedThen();
    this.groups();
    if (this.past) this.crossings();
    else this.rim();
    this.apply();
  }

  onScreen(x, y, margin = 0) {
    const { width, height } = this.app.camera;
    return x > -margin && x < width + margin && y > 50 && y < height + margin;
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
      const about = names.about(p), angle = camera.angleOf(p), ring = tree.ring[p], [x, y] = camera.toScreen(angle, ring), whole = about.title || (tracing ? 'They meet here' : 'The lines part here'), note = dateLabel(about), gone = about.title && tree.isExtinct(p);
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
      if (!arc && (related?.has(p) === false || !this.onScreen(...camera.toScreen(angle, tree.ring[p])))) continue;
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
      const minor = !arc && weight < 120, name = about.title, note = arc ? '' : dateLabel(about), gone = tree.isExtinct(p), t = Math.max(this.width(name, minor ? SMALL : LARGE) + (gone ? 13 : 0), this.width(note, SMALL));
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
        if (known) Object.assign(known, { p, angle: scene.angleAt(p, ring) });
        continue;
      }
      if (!own && w < 40) continue;
      const q = own ? p : names.within(p);
      if (q < 0) continue;
      const about = names.about(q);
      if (app.grown && !isFriendly(about, own ? 0 : names.fame(q))) continue;
      const name = own ? about.title : `To ${names.inside(q)}`;
      found.push({ key: `t${number}`, p: q, number: tree.number[q], angle: scene.angleAt(p, ring), name, italic: own && about.italic, soft: !own, weight: w * .3 + names.fame(q) + (own ? 150 : 0) });
    }
    for (const c of found) if (this.shown.has(c.key)) c.weight += 15;
    found.sort((a, b) => b.weight - a.weight);
    let n = 0;
    for (const { key, p, number, angle, name, italic, picture, soft } of found) {
      if (n >= MOST_WAITING * (this.small ? 1.6 : 1)) break;
      if (this.said.has(name) || this.want.has(`r${number}`)) continue;
      if (app.grown) {              // this moment is the rim now, so the names stand around it
        const [x, y] = camera.toScreen(angle, ring);
        if (this.onScreen(x, y, 10) && this.placeOnRim({ p, number, angle, ring, then: true, name, italic, picture, soft }, x, y, 1)) n++;
        continue;
      }
      const [x, y] = camera.toScreen(angle, ring), t = this.width(name, italic ? SCIENCE : SMALL), size = picture ? 34 : 0, box = [x - t / 2 - 4, y - 26 - size / 2, x + t / 2 + 4, y - 6 + size / 2];
      if (!this.onScreen(x, y) || !this.isFree(box)) continue;
      this.boxes.push(box);
      this.said.add(name);
      n++;
      this.want.set(key, { p, number, angle, ring, looks: `over${soft ? ' soft' : ''}${picture ? ' face' : ''}`, name, italic, note: '', picture, size });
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
    const { tree, camera, scene, names, landmarks, marked, ring } = this.app;
    for (const p of marked) {
      const about = names.about(p), parted = tree.ring[p] <= ring;
      let q = p;
      while (q && tree.ring[tree.parent[q]] > ring) q = tree.parent[q];
      if (!q || (parted && tree.end[p] < ring * .999) || (this.narrow && this.said.has(about.title))) continue;
      const here = parted || (q === p && (tree.isTip(p) ? this.isAlive(this.lifeOf(p)) : tree.isExtinct(p)));
      this.placeMarked({ p, number: tree.number[p], angle: parted ? camera.angleOf(p) : scene.angleAt(q, ring), ring, then: true, name: here ? about.title : `To ${names.inside(p)}`, italic: here && about.italic, picture: landmarks.pictures.get(tree.number[p]) }, 1);
    }
  }

  /** What a tour tells about always gets its name. If such names are close together, they move apart a little, then the pictures make room, and then they stand inside the rim. */
  placeMarked(c, tipWidth) {
    const { camera } = this.app, step = 16 / Math.max(camera.radius(c.ring), 1) / camera.squeeze;
    const tries = [[c.picture, 'outside'], [null, 'outside'], [null, 'inside']];
    return tries.some(([picture, named]) => [0, 1, -1, 2, -2, 3, -3, 4, -4].some(by => {
      const angle = c.angle + by * step, [x, y] = camera.toScreen(angle, c.ring);
      return this.onScreen(x, y, 10) && this.placeOnRim({ ...c, angle, picture, selected: true }, x, y, tipWidth, named);
    }));
  }

  /** A well-known organism or group at the rim, or at the end of its line. */
  ofMark(m) {
    const { landmarks, tree, camera } = this.app, picture = landmarks.pictures.get(m.number);
    return { p: -1, number: m.number, angle: (m.rim + m.tips / 2) * camera.tipAngle, ring: m.life ? tree.scale.ring(m.life[1]) : 1, name: m.common[0] || m.name.replace(/ \([A-Z][a-z]+\)(?= [a-z])/, ''), italic: !m.common.length && ITALIC.has(m.rank),
      picture, gone: !!(m.flags & 2), weight: 60 + Math.min(m.fame, 250) + (picture ? 850 : 0) };
  }

  /** The same for any point of the tree. Null if it has no name. */
  ofPoint(p, old, weight = 0) {
    const { tree, names, camera } = this.app, about = names.about(p), gone = tree.isExtinct(p), tip = tree.isTip(p);
    if (!about.title) return null;
    return { p, number: tree.number[p], angle: camera.angleOf(p), ring: tip ? tree.ring[p] : gone ? tree.end[p] : 1, name: about.title, italic: about.italic, picture: old?.picture, gone, group: !tip && about.rank !== 'species',
      weight: Math.max(old?.weight ?? 0, weight + names.fame(p) + (about.common.length ? 12 : !tip && this.small ? -80 : 0)) };
  }

  /** The open organism, or everything that is traced: before all other names, so that nothing takes their place. */
  marked() {
    const { tree, camera, landmarks, marked, touring } = this.app;
    for (const p of marked) {
      const mark = landmarks.points.get(tree.number[p]), known = mark && this.ofMark(mark), c = this.ofPoint(p, known) || known;
      if (!c || (this.narrow && this.said.has(c.name))) continue;
      if (touring && this.placeMarked(c, camera.tipWidth)) continue;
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
    const { camera } = this.app, heading = camera.heading(c.angle, c.ring), ux = Math.sin(heading), uy = -Math.cos(heading), size = c.picture ? (tipWidth > 6 ? 46 : 34) : 0, off = size * .58;
    const cx = x + ux * off, cy = y + uy * off, key = `r${c.number}`, label = { ...c, looks: '', note: '', size, off }, dagger = c.gone ? 11 : 0;
    let face = null;
    if (size) {
      const r = size / 2 + 1;
      face = [cx - r, cy - r, cx + r, cy + r];
      if (!(c.selected ? !this.boxes.some(b => !this.tickBoxes.includes(b) && crosses(face, b)) : this.isFree(face)) || this.slants.some(s => s.squares.some(q => crosses(q, face)))) return false;
    }
    // names lean out from the rim
    const lean = clamp(Math.atan2(uy, Math.abs(ux)), -STEEPEST, STEEPEST), side = ux >= -.02 ? 1 : -1, dx = Math.cos(lean) * side, dy = Math.sin(lean), gap = size ? size * .56 + 3 : 7, sx = cx + ux * gap, sy = cy + uy * gap;
    const font = c.italic ? SCIENCE : SMALL, room = Math.max(64, Math.min(168, dy < -.2 && this.top ? (sy - this.top) / -dy - 8 : 999));
    label.name = this.shorten(label.name, font, room - 6 - dagger);
    let t = this.width(label.name, font) + 6 + dagger, spot = named === 'inside' ? null : this.slant(sx, sy, dx, dy, t), inward = false, turn = lean * side;
    if (!spot && c.selected && named !== 'inside') for (t -= 14; t > 50 && !spot; t -= 14) {
      spot = this.slant(sx, sy, dx, dy, t);
      if (spot) label.name = this.shorten(label.name, font, t - 14 - dagger);
    }
    if (!spot && (named ? named === 'inside' : !size && !this.small && tipWidth > 11 && !c.gone)) {     // no room outside: write along the line, inside the rim
      const steep = Math.atan2(uy, Math.abs(ux));
      if (Math.abs(steep) < 1.15) {
        spot = this.slant(x - ux * 9, y - uy * 9, -ux, -uy, t);
        if (spot) [inward, turn] = [true, steep * side];
      }
    }
    if (!spot && (named || !size)) return false;
    if (face) this.boxes.push(face);            // only now, so that it is not in the way of its own name
    if (!spot) label.name = '';
    else this.said.add(c.name);
    label.looks = `rim${size ? ' face' : ''}${c.group ? ' group' : ''}${c.gone ? ' gone' : ''}${c.selected ? ' selected' : c.soft ? ' soft' : ''}`;
    Object.assign(label, { turn, backward: inward ? side > 0 : side < 0, gap: inward ? -9 : gap });
    this.want.set(key, label);
    return true;
  }

  /** Room for a slanted name? It is checked as a row of small squares. */
  slant(x, y, dx, dy, length) {
    const { width, height } = this.app.camera, n = Math.max(1, Math.ceil(length / 16)), highest = Math.max(10, this.covers[0][3] - 4), squares = [];
    for (let i = 0; i < n; i++) {
      const d = Math.min(length - 8, 8 + i * 16), px = x + dx * d, py = y + dy * d, box = [px - 7, py - 7, px + 7, py + 7];
      if ((px < 4 || px > width - 4) && (i < 3 || this.small) || py < highest || py > height - 4 || !this.isFree(box)) return null;
      squares.push(box);
    }
    for (const s of this.slants) {
      if (Math.abs(s.dx - dx) + Math.abs(s.dy - dy) < .12) {    // the same slant: they only need room between their lines
        const ox = s.x - x, oy = s.y - y, along = ox * dx + oy * dy;
        if (Math.abs(oy * dx - ox * dy) < 14 && along < length + 6 && along + s.length > -6) return null;
      } else if (s.squares.some(a => squares.some(b => crosses(a, b)))) return null;
    }
    const spot = { x, y, dx, dy, length, squares };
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
      let [x, y] = camera.toScreen(label.angle, label.then ? ring : label.ring), turned = '';
      y += label.down || 0;
      if (label.looks.startsWith('rim')) {
        const heading = camera.heading(label.angle, label.ring), ux = Math.sin(heading), uy = -Math.cos(heading);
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
    // dates make room for what is marked, and for the names of the points where marked lines meet
    const kept = app.marked.map(p => camera.toScreen(camera.angleOf(p), app.tree.end[p])), names = [...this.shown.values()].filter(label => label.room).map(({ angle, ring, room }) => {
      const at = camera.toScreen(angle, ring);
      return room.map((edge, i) => edge + at[i % 2]);
    });
    let n = 0, x0 = -99, y0 = -99;
    for (const [age, ring, great] of scene.dates) {
      if (n >= TICKS) break;
      if (ring > app.ring) continue;
      const [x, y] = whole ? this.gapPoint(ring) : this.edgePoint(ring);
      if (!(Math.hypot(x - x0, y - y0) >= 30) || y < 74 || y > height - 14 || x < 20 || x > width - 40) continue;
      if (this.covers.some(b => x > b[0] - 34 && x < b[2] + 30 && y > b[1] - 6 && y < b[3] + 6) || kept.some(k => Math.abs(k[0] - x) < 54 && Math.abs(k[1] - y) < 30)) continue;
      const box = [x - 36, y - 9, x + 36, y + 9];
      if (names.some(name => crosses(name, box))) continue;
      [x0, y0] = [x, y];
      this.tickBoxes.push(box);
      const tick = this.ticks[n++], text = great || whole ? short(age) : exact(age), looks = `tick on${great ? ' great' : ''}`;
      if (tick.textContent !== text) tick.textContent = text;
      if (tick.className !== looks) tick.className = looks;
      tick.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
    }
    for (; n < TICKS; n++) if (this.ticks[n].className !== 'tick') this.ticks[n].className = 'tick';
  }

  gapPoint(ring) {
    const { camera } = this.app, [cx, cy] = camera.center(), heading = camera.gapAngle * camera.squeeze + camera.tilt, r = camera.radius(ring);
    return [cx + r * Math.sin(heading), cy - r * Math.cos(heading)];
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


