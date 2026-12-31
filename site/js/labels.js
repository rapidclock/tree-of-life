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
    this.small = camera.isRound;
    this.past = app.now < .985;
    this.groups();
    if (this.past) this.crossings();
    else this.rim();
    this.apply();
  }

  onScreen(x, y, margin = 0) {
    const { width, height } = this.app.camera;
    return x > -margin && x < width + margin && y > 50 && y < height + margin;
  }

  isFree(box) {
    return !this.boxes.some(b => crosses(box, b));
  }

  inView(tip) {
    const { view } = this.app.scene;
    return view.all || (tip > view.low && tip < view.high);
  }

  /** Names of groups, beside the point where they split. On the whole map they stand in the middle of the group. */
  groups() {
    const { tree, camera, scene, names, now, ring: nowRing, open, landmarks } = this.app, found = [];
    for (let i = 0; i < scene.count; i++) {
      const p = scene.drawn[i], w = scene.widths[i];
      if (w < 90 || tree.isTip(p) || (this.past && tree.ring[p] > nowRing)) continue;
      const about = names.about(p);
      if (!about.title || (w < this.width(about.title, LARGE) * .8 && w < 200)) continue;
      const arc = this.small && !this.past, angle = camera.angleOf(p);
      if (!arc && !this.onScreen(...camera.toScreen(angle, tree.ring[p]))) continue;
      const fame = names.fame(p), weight = Math.min(fame, 220) * 1.1 + Math.min(150, w * .25) + (p === open ? 200 : 0) + (this.shown.has(`g${tree.number[p]}`) ? 14 : 0) + (about.common.length ? 25 : this.small ? -150 : fame ? 0 : -60);
      found.push({ p, angle, arc, about, weight });
    }
    found.sort((a, b) => b.weight - a.weight);
    const right = camera.width - (this.app.panelOn ? 430 : 150);
    let n = 0;
    const placed = [];
    for (const { p, angle, arc, about, weight } of found) {
      if (n >= MOST_GROUPS[this.small ? 0 : 1] || (this.small && weight < 0)) break;
      const minor = !arc && weight < 120, name = about.title, gone = tree.isExtinct(p), t = this.width(name, minor ? SMALL : LARGE) + (gone ? 13 : 0);
      if (this.said.has(name) || (arc && placed.some(q => this.nearlySame(p, q)))) continue;
      let ring = tree.ring[p], box, left = false;
      if (arc) {
        const last = this.shown.get(`g${tree.number[p]}`)?.share, shares = last ? [last, ...ALONG] : ALONG;
        const share = shares.find(k => {
          ring = mix(tree.ring[p], tree.end[p], k);
          const [x, y] = camera.toScreen(angle, ring);
          box = [x - t / 2 - 4, y - 12, x + t / 2 + 4, y + 12];
          return this.onScreen(x, y) && this.isFree(box);
        });
        if (!share) continue;
        about.share = share;
      } else {
        const [x, y] = camera.toScreen(angle, ring);
        const sides = x + t + 26 > right ? [true] : p === open ? [false, true] : [false];
        const side = sides.find(l => this.isFree(box = l ? [x - t - 26, y - 20, x + 8, y + 20] : [x - 8, y - 20, x + t + 26, y + 20]));
        if (side === undefined) continue;
        left = side;
      }
      this.boxes.push(box);
      this.said.add(name);
      placed.push(p);
      n++;
      const looks = arc ? `arc${gone ? ' gone' : ''}` : `node${minor ? '' : ' big'}${left ? ' left' : ''}${about.kind === KIND.calculated ? ' modelled' : about.kind ? '' : ' undated'}${gone ? ' gone' : ''}`;
      this.want.set(`g${tree.number[p]}`, { p, number: tree.number[p], angle, ring, looks, name, italic: about.italic, note: arc ? '' : dateLabel(about), share: arc ? about.share : 0 });
    }
  }

  /** One group makes up most of the other. On the whole map, one name is enough for both. */
  nearlySame(p, q) {
    const { tips, number, size } = this.app.tree, [big, small] = tips[p] > tips[q] ? [p, q] : [q, p];
    return tips[small] > tips[big] * .7 && number[small] >= number[big] && number[small] < number[big] + size[big];
  }

  /** In the past: what is alive at that moment, and what the other lines lead to. */
  crossings() {
    const { app } = this, { tree, camera, scene, names, landmarks } = app, ring = app.ring, age = tree.scale.age(app.now), found = [], alive = life => life && life[0] >= age && life[1] * .997 <= age;
    const lifeOf = p => {
      const life = tree.lives.get(p);
      return life && [life.first[0], life.last[1]];
    };
    if (app.now > .06) for (const m of landmarks.all) {
      if (m.group || !alive(m.life) || !this.inView(m.rim)) continue;
      const picture = landmarks.pictures.get(m.number);
      found.push({ key: `a${m.number}`, p: -1, number: m.number, angle: (m.rim + .5) * camera.tipAngle, name: m.common[0] || m.name.replace(/ \([A-Z][a-z]+\)(?= [a-z])/, ''), italic: !m.common.length, picture, weight: 200 + m.fame + (picture ? 300 : 0) });
    }
    for (let i = 0; i < scene.count; i++) {
      const p = scene.drawn[i], w = scene.widths[i], up = tree.parent[p];
      if (w < 14 || tree.ring[up] > ring || tree.ring[p] <= ring) continue;
      const number = tree.number[p], own = tree.isTip(p) && alive(lifeOf(p)), marked = landmarks.points.get(number);
      if (own && marked && !marked.group) {
        const known = found.find(c => c.number === number);
        if (known) Object.assign(known, { p, angle: scene.angleAt(p, ring) });
        continue;
      }
      if (!own && w < 40) continue;
      const q = own ? p : names.within(p);
      if (q < 0) continue;
      const about = names.about(q), name = own ? about.title : `To ${names.inside(q)}`;
      found.push({ key: `t${number}`, p: q, number: tree.number[q], angle: scene.angleAt(p, ring), name, italic: own && about.italic, soft: !own, weight: w * .3 + names.fame(q) + (own ? 150 : 0) });
    }
    for (const c of found) if (this.shown.has(c.key)) c.weight += 15;
    found.sort((a, b) => b.weight - a.weight);
    let n = 0;
    for (const { key, p, number, angle, name, italic, picture, soft } of found) {
      if (n >= MOST_WAITING * (this.small ? 1.6 : 1)) break;
      if (this.said.has(name)) continue;
      const [x, y] = camera.toScreen(angle, ring), t = this.width(name, italic ? SCIENCE : SMALL), size = picture ? 34 : 0, box = [x - t / 2 - 4, y - 26 - size / 2, x + t / 2 + 4, y - 6 + size / 2];
      if (!this.onScreen(x, y) || !this.isFree(box)) continue;
      this.boxes.push(box);
      this.said.add(name);
      n++;
      this.want.set(key, { p, number, angle, ring, looks: `over${soft ? ' soft' : ''}${picture ? ' face' : ''}`, name, italic, note: '', picture, size });
    }
  }

  /** Around the rim, and at the ends of extinct lines: pictures first, then the best-known names, then every name there is room for. */
  rim() {
    const { app } = this, { tree, camera, scene, names, landmarks, selected } = app, { tipAngle, tipWidth } = camera, found = new Map();
    for (const m of landmarks.all) {
      if (m.group && !landmarks.pictures.has(m.number) || !this.inView(m.rim)) continue;
      const picture = landmarks.pictures.get(m.number);
      if (found.has(m.number)) continue;
      found.set(m.number, { p: -1, number: m.number, angle: (m.rim + m.tips / 2) * tipAngle, ring: m.life ? tree.scale.ring(m.life[1]) : 1, name: m.common[0] || m.name.replace(/ \([A-Z][a-z]+\)(?= [a-z])/, ''), italic: !m.common.length && ITALIC.has(m.rank),
        picture, gone: !!(m.flags & 2), weight: 60 + Math.min(m.fame, 250) + (picture ? 850 : 0) });
    }
    const add = (p, tip, weight) => {
      const number = tree.number[p], about = names.about(p), old = found.get(number), gone = tree.isExtinct(p);
      if (!about.title) return;
      found.set(number, { p, number, angle: camera.angleOf(p), ring: tip ? tree.ring[p] : gone ? tree.end[p] : 1, name: about.title, italic: about.italic, picture: old?.picture, gone, group: !tip && about.rank !== 'species',
        weight: Math.max(old?.weight ?? 0, weight + names.fame(p) + (about.common.length ? 12 : !tip && this.small ? -80 : 0)) });
    };
    for (let i = 0; i < scene.count; i++) {
      const p = scene.drawn[i], w = scene.widths[i], tip = tree.isTip(p);
      if ((tip ? w < 2 : w < 13 || w > 190) || !tree.named[p] || this.want.has(`g${tree.number[p]}`) || !this.inView(tree.rim[p] + tree.tips[p] / 2)) continue;
      add(p, tip, tip ? 0 : 40 + Math.min(60, w * .5));
    }
    if (selected > 0) {
      if (!found.has(tree.number[selected])) add(selected, true, 0);
      const it = found.get(tree.number[selected]);
      if (it) Object.assign(it, { weight: 5000, selected: true });
    }
    for (const c of found.values()) if (this.shown.has(`r${c.number}`)) c.weight += 10;

    let n = 0, tries = 0;
    for (const c of [...found.values()].sort((a, b) => b.weight - a.weight)) {
      if (n >= MOST || tries > 900) break;
      if (this.said.has(c.name) && !c.picture && !c.selected) continue;
      tries++;
      const [x, y] = camera.toScreen(c.angle, c.ring);
      if (this.onScreen(x, y, 10) && this.placeOnRim(c, x, y, tipWidth)) n++;
    }
  }

  placeOnRim(c, x, y, tipWidth) {
    const { camera } = this.app, heading = camera.heading(c.angle, c.ring), ux = Math.sin(heading), uy = -Math.cos(heading), size = c.picture ? (tipWidth > 6 ? 46 : 34) : 0, off = size * .58;
    const cx = x + ux * off, cy = y + uy * off, key = `r${c.number}`, label = { ...c, looks: '', note: '', size, off }, dagger = c.gone ? 11 : 0;
    if (size) {
      const r = size / 2 + 1, box = [cx - r, cy - r, cx + r, cy + r];
      if (!this.isFree(box) || this.slants.some(s => s.squares.some(q => crosses(q, box)))) return false;
      this.boxes.push(box);
    }
    // names lean out from the rim
    const lean = clamp(Math.atan2(uy, Math.abs(ux)), -STEEPEST, STEEPEST), side = ux >= -.02 ? 1 : -1, dx = Math.cos(lean) * side, dy = Math.sin(lean), gap = size ? size * .56 : 7, sx = cx + ux * gap, sy = cy + uy * gap;
    const font = c.italic ? SCIENCE : SMALL, room = Math.max(64, Math.min(168, dy < -.2 && this.top ? (sy - this.top) / -dy - 8 : 999));
    label.name = this.shorten(label.name, font, room - 6 - dagger);
    let t = this.width(label.name, font) + 6 + dagger, spot = this.slant(sx, sy, dx, dy, t), inward = false, turn = lean * side;
    if (!spot && c.selected) for (t -= 14; t > 50 && !spot; t -= 14) {
      spot = this.slant(sx, sy, dx, dy, t);
      if (spot) label.name = this.shorten(label.name, font, t - 14 - dagger);
    }
    if (!spot && !size && !this.small && tipWidth > 11 && !c.gone) {     // no room outside: write along the line, inside the rim
      const steep = Math.atan2(uy, Math.abs(ux));
      if (Math.abs(steep) < 1.15) {
        spot = this.slant(x - ux * 9, y - uy * 9, -ux, -uy, t);
        if (spot) [inward, turn] = [true, steep * side];
      }
    }
    if (!spot && !size) return false;
    if (!spot) label.name = '';
    else this.said.add(c.name);
    label.looks = `rim${size ? ' face' : ''}${c.group ? ' group' : ''}${c.gone ? ' gone' : ''}${c.selected ? ' selected' : ''}`;
    Object.assign(label, { turn, backward: inward ? side > 0 : side < 0, gap: inward ? -9 : gap });
    this.want.set(key, label);
    return true;
  }

  /** Room for a slanted name? It is checked as a row of small squares. */
  slant(x, y, dx, dy, length) {
    const { width, height } = this.app.camera, n = Math.max(1, Math.ceil(length / 16)), squares = [];
    for (let i = 0; i < n; i++) {
      const d = Math.min(length - 8, 8 + i * 16), px = x + dx * d, py = y + dy * d, box = [px - 7, py - 7, px + 7, py + 7];
      if ((px < 4 || px > width - 4) && (i < 3 || this.small) || py < 58 || py > height - 4 || !this.isFree(box)) return null;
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
        showFace(picture, next.picture.face);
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
    const { camera } = this.app;
    for (const label of this.shown.values()) {
      let [x, y] = camera.toScreen(label.angle, label.ring), turned = '';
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
    let n = 0, x0 = -99, y0 = -99;
    for (const [age, ring, great] of scene.dates) {
      if (n >= TICKS) break;
      if (ring > app.ring) continue;
      const [x, y] = whole ? this.gapPoint(ring) : this.edgePoint(ring);
      if (!(Math.hypot(x - x0, y - y0) >= 30) || y < 74 || y > height - 14 || x < 20 || x > width - 40) continue;
      if (this.covers.some(b => x > b[0] - 34 && x < b[2] + 30 && y > b[1] - 6 && y < b[3] + 6)) continue;
      [x0, y0] = [x, y];
      this.tickBoxes.push([x - 36, y - 9, x + 36, y + 9]);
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

/** Shows one picture of faces.jpg. */
export function showFace(element, face) {
  const rows = 7;
  element.style.backgroundPosition = `${face % FACES / (FACES - 1) * 100}% ${Math.floor(face / FACES) / (rows - 1) * 100}%`;
}


