// Where we are looking. The tree is a round map: the start of life in the center, today at the rim, one step on the rim for each organism.
//
// `angle` on the map counts from the first organism. `ring` is 0 in the center and 1 at the rim (see scale.js).
// The map has two sizes: `rim`, the distance from the center to today in pixels, and `depth`, how many of those pixels all of time takes.
// At first they are equal, a true round map. Closer in, `rim` grows a thousand times more than `depth`, so a group and its age both still fit on the screen.
//
// The tree also has a height (`heightOf` in scale.js): it rises from one stem and spreads out into the round map. From straight above, the height does not show.
// When the whole tree is shown at an earlier moment, the view leans to the side, and comes so close that the tree of that moment fills the screen.
// The map is then the "ground" at the height of the moment shown: `ground` and `project` go from the screen to the ground and back.

import { heightOf, placeOf, ringAt, ringOf } from './scale.js';

export const TURN = Math.PI * 2;
const FILLED = .95;                 // the part of the circle with branches. Dates are written in the gap.
const FILLED_ANGLE = TURN * FILLED;
const NEAR = 2.5, FAR = 25;         // up to NEAR times its full size, the whole tree has its height. FAR times closer, only the flat map is left
const ASIDE = .68;                  // how far the view leans on the opening page, in radians
const EYE = 1.37;                   // how far away the eye is, in heights of the screen
const SWIRL = .75;                  // how much the lines of the whole tree are wound up around its center, in radians
export const NOWHERE = -1e5;        // where `project` puts what is behind the eye: far away from the screen

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a, b, k) => a + (b - a) * k;
export const smooth = (a, b, x) => {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const mixLog = (a, b, k) => Math.exp(mix(Math.log(a), Math.log(b), k));
const nearest = turn => turn - Math.round(turn / TURN) * TURN;

export class Camera {
  constructor(tree) {
    this.tree = tree;
    this.width = this.height = 1;
    this.disc = 300;                // `rim` when the whole tree fits on the screen
    this.free = [0, 1, 0, 1];       // the part of the screen that no panel covers: left, right, top, bottom. A fifth value: where the stem must end, if that is higher
    this.margin = [0, 0];           // the room for names beside and above the tree
    this.squeeze = 1;               // less than 1 when a very wide group is opened as a fan
    this.rim = this.depth = 300;
    this.owed = 0;                  // what `depth` still has to change by after a zoom, as a logarithm
    this.angle = this.ring = 0;     // what is in the middle of the screen
    this.tilt = 0;                  // the whole map turned, in radians
    this.moment = 1;                // the ring of the moment shown. 1 is today
    this.cover = 0;                 // 1 on the opening page: there the view leans a little even today
    this.flat = 0;                  // 1 when a group is open: it is seen from straight above at any time
    this.pivot = [0, 0];            // the view leans around this point of the screen
    this.seen = {};
    this.flight = null;
    this.calm = false;              // true: jump instead of flying
    this.look();
  }

  get tipAngle() {
    return FILLED_ANGLE / this.tree.meta.tips;
  }

  /** Width of one organism on the rim, in pixels. */
  get tipWidth() {
    return this.tipAngle * this.squeeze * this.rim;
  }

  get gapAngle() {
    return Math.PI * (1 + FILLED);
  }

  /** The middle of a point's share of the rim. */
  angleOf(p) {
    return (this.tree.rim[p] + this.tree.tips[p] / 2) * this.tipAngle;
  }

  /** The size of the whole tree in this view. */
  get full() {
    return this.flat ? this.disc : this.pose.rim;
  }

  /** Is the whole circle, or nearly, on the screen? */
  get isRound() {
    return this.rim < this.full * 2.2;
  }

  // Lines near the center are wound up a little, which gives them their curve. It fades when you come closer, but a tree seen from the side keeps its shape.
  get swirl() {
    const { rim, pose, sight: { whole } } = this, far = Math.min(1, this.disc / rim);
    return SWIRL * (whole ? mixLog(far, Math.min(1, pose.rim / rim) ** (1 - this.solid), whole) : far);
  }

  twist(ring, swirl = this.swirl) {
    return swirl * (1 - Math.max(ring, 1e-5) ** .5556);
  }

  /** Distance in pixels from the center of the map to a ring. */
  radius(ring) {
    return this.rim - this.depth * (1 - ring);
  }

  /** Direction on the map, clockwise from straight up. */
  heading(angle, ring) {
    return this.squeeze * angle + this.twist(ring) + this.tilt;
  }

  /* ---------- the view from the side ---------- */

  /** The whole tree at a moment: how far the view leans, how large the tree is, and where on the screen its middle is, at the height of that moment. */
  posed(moment = this.moment, cover = 0) {
    const place = placeOf(moment), past = (.84 + .36 * (1 - place)) * (1 - smooth(.86, 1, place)), lean = mix(past, Math.max(past, ASIDE), cover);
    const { free: [left, right, top, low, foothold = low], margin } = this, bottom = mix(low, foothold, smooth(0, .4, lean)), sin = Math.sin(lean), cos = Math.cos(lean), bend = this.bendOf(lean);
    // names stand above and beside the tree. Below it there is only the stem. Room that is left over goes mostly there, because the title of the moment stands at the bottom
    const wide = Math.max(90, (right - left) / 2 - margin[0]), tall = Math.max(180, bottom - top - margin[1] * (2 - sin));
    const ring = Math.max(moment, this.tree.ring[0]), height = heightOf(ring), foot = ringOf(0);
    let rim = this.disc, up, down;
    for (let i = 0; i < 7; i++) {
      const r = ring * rim, near = r * sin * bend, h = height * rim;
      up = r * cos / (1 + near);
      down = Math.max(r * cos / Math.max(.3, 1 - near), (h * sin + foot * rim * cos) / (1 + (h * cos - foot * rim * sin) * bend));
      if (i < 6) rim *= Math.min(wide * Math.sqrt(Math.max(.1, 1 - near * near)) / r, tall / (up + down));
    }
    return { lean, rim, turn: -5 * (1 - place) * (1 - cover), x: (left + right) / 2, y: top + margin[1] + up + (tall - up - down) * mix(.5, .4, sin) };
  }

  look(moment = this.moment, cover = this.cover) {
    Object.assign(this, { moment, cover, pose: this.posed(moment, cover) });
  }

  /** How much smaller things get for each pixel that they are farther away. */
  bendOf(lean) {
    return smooth(0, .5, lean) / EYE / Math.max(this.height, this.width * .6);
  }

  /** 0 for the map of today, 1 for a tree of the past, which you can come closer to like to a solid thing: all of it grows alike. */
  get solid() {
    return Math.min(1, this.pose.lean / .5);
  }

  /** 1 while the whole tree is shown with its height, 0 for the flat map of a group. In between, the one turns into the other. */
  wholeAt(rim) {
    return (1 - this.flat) * (1 - smooth(Math.log(NEAR), Math.log(FAR), Math.log(rim / this.pose.rim)));
  }

  /** How the view leans now. */
  get sight() {
    const { rim, flat, pose, seen } = this;
    if (seen.rim !== rim || seen.flat !== flat || seen.pose !== pose) {
      const whole = this.wholeAt(rim), lean = pose.lean * whole;
      this.seen = { rim, flat, pose, whole, lean, sin: Math.sin(lean), cos: Math.cos(lean), bend: this.bendOf(lean), height: heightOf(this.moment) };
    }
    return this.seen;
  }

  /** From the ground to the screen, for something at this height above the ground. */
  project(x, y, height = 0) {
    const { lean, sin, cos, bend } = this.sight;
    if (!lean) return [x, y];
    const [px, py] = this.pivot, dx = x - px, dy = y - py, away = 1 - (dy * sin + height * cos) * bend;
    return away < .12 ? [NOWHERE, NOWHERE] : [px + dx / away, py + (dy * cos - height * sin) / away];
  }

  /** From the screen to the ground, or to something at this height above it. Above the horizon there is no ground, so it ends a little below. */
  ground(x, y, height = 0) {
    const { lean, sin, cos, bend } = this.sight;
    if (!lean) return [x, y];
    const [px, py] = this.pivot, Y = y - py, dy = (Y * (1 - height * cos * bend) + height * sin) / Math.max(.1, cos + Y * bend * sin);
    return [px + (x - px) * Math.max(.1, 1 - (dy * sin + height * cos) * bend), py + dy];
  }

  /** How much fainter the near side of the tree is, so that it does not hide the rest. Not on the opening page, and not for a tree of a few lines. */
  get dusk() {
    return smooth(.47, .77, this.sight.lean) * smooth(.06, .14, this.moment) * (1 - this.cover);
  }

  /** How bright a line is there, from 0 to 1. `clear` in gl.js does the same. */
  clear(angle, ring) {
    const { dusk } = this;
    return dusk ? mix(1, .16 + .84 * smooth(-.35, .55, Math.cos(this.heading(angle, ring))), dusk) : 1;
  }

  /** The height of a ring above the ground, in pixels. */
  above(ring) {
    return this.depth * (heightOf(ring) - this.sight.height);
  }

  /** Is this part of the tree far outside of the screen, or behind the eye? For a view that leans, and for a narrow part, between two angles and two rings.
   *  Its lines run between the places tried here. If all of these are beyond the same edge, so is everything between them. */
  beyond(from, to, start, end) {
    const { width, height, pivot: [px, py], sight: { sin, cos, bend } } = this, room = Math.max(width, height) * .25;       // the map can move a little before this is asked again
    let left = true, right = true, over = true, under = true, behind = true;
    for (let i = 0; i <= 3; i++) {
      const ring = mix(start, end, i / 3), high = this.above(ring);
      for (let k = 0; k <= 2; k++) {
        const [x, y] = this.onGround(mix(from, to, k / 2), ring), dx = x - px, dy = y - py, away = 1 - (dy * sin + high * cos) * bend, u = px * away + dx, v = py * away + dy * cos - high * sin;
        left &&= u < -room * away;
        right &&= u > (width + room) * away;
        over &&= v < -room * away;
        under &&= v > (height + room) * away;
        behind &&= away < .12;
      }
      if (!(left || right || over || under || behind)) return false;
    }
    return true;
  }

  /** The direction on the screen that leads away from the tree. */
  outward(angle, ring) {
    const heading = this.heading(angle, ring), x = Math.sin(heading), y = -Math.cos(heading) * this.sight.cos, length = Math.hypot(x, y) || 1;
    return [x / length, y / length];
  }

  /* Everything is measured from the middle of the screen. The center of the map can be millions of pixels away, too far to count from. */

  onGround(angle, ring) {
    const swirl = this.swirl, from = this.radius(this.ring), d = this.squeeze * (angle - this.angle) + this.twist(ring, swirl) - this.twist(this.ring, swirl);
    const r = from + this.depth * (ring - this.ring), s = Math.sin(d / 2);
    const out = this.depth * (ring - this.ring) - 2 * r * s * s, side = r * Math.sin(d), h = this.heading(this.angle, this.ring), x = Math.sin(h), y = Math.cos(h);
    return [this.width / 2 + x * out + y * side, this.height / 2 - y * out + x * side];
  }

  fromGround(px, py) {
    const swirl = this.swirl, from = this.radius(this.ring), h = this.heading(this.angle, this.ring), x = Math.sin(h), y = Math.cos(h);
    const dx = px - this.width / 2, dy = py - this.height / 2, out = x * dx - y * dy, side = y * dx + x * dy;
    const ring = 1 - (this.rim - Math.hypot(from + out, side)) / this.depth, d = Math.atan2(side, from + out);
    return [this.angle + (d - this.twist(ring, swirl) + this.twist(this.ring, swirl)) / this.squeeze, ring];
  }

  toScreen(angle, ring) {
    const [x, y] = this.onGround(angle, ring);
    return this.sight.lean ? this.project(x, y, this.above(ring)) : [x, y];
  }

  /** What is at a point of the screen. If the view leans, this is a place at the height of the moment shown. */
  toMap(px, py) {
    return this.fromGround(...this.ground(px, py));
  }

  /** Moves the map so that this place is at this point of the ground. */
  hold(angle, ring, px, py) {
    const h = this.heading(angle, ring), r = this.radius(ring);
    this.centerAt(px - r * Math.sin(h), py + r * Math.cos(h), angle);
  }

  /** Moves the map so that its center is at this point of the ground. `near`: which turn to count the angle in. */
  centerAt(cx, cy, near = 0) {
    const x = this.width / 2 - cx, y = this.height / 2 - cy, from = Math.hypot(x, y);
    this.ring = 1 - (this.rim - from) / this.depth;
    if (from < 1e-6) return;
    const turn = TURN / this.squeeze, a = (Math.atan2(x, -y) - this.tilt - this.twist(this.ring)) / this.squeeze;
    this.angle = a + Math.round((near - a) / turn) * turn;
  }

  /** Going around the circle once more leads to the same place. Always use the turn that has the branches. */
  unwind() {
    const turn = TURN / this.squeeze;
    this.angle -= Math.floor(this.angle / turn) * turn;
    if (this.angle > (turn + FILLED_ANGLE) / 2) this.angle -= turn;
  }

  /** Moves the map over the ground. */
  shift(dx, dy) {
    [this.angle, this.ring] = this.fromGround(this.width / 2 - dx, this.height / 2 - dy);
  }

  /** Moves the whole picture, so that everything stays under the pointer that drags it. */
  move(dx, dy) {
    if (this.sight.whole) this.pivot = [this.pivot[0] + dx, this.pivot[1] + dy];
    this.shift(dx, dy);
  }

  pan(dx, dy) {
    this.move(dx, dy);
    this.stay();
  }

  /** Never lose the map: some of it stays on the screen. */
  stay() {
    const { width, height, sight: { whole, lean, cos } } = this, x = width / 2, y = height / 2, space = Math.min(width, height) * .32;
    if (lean) {
      const size = ring => mix(this.rim, this.radius(ring), whole), most = size(this.moment), [cx, cy] = this.center(), [mx, my] = this.ground(x, y), far = Math.hypot(mx - cx, my - cy);
      if (far > most) {             // the middle of the screen is outside the circle of this moment. How far is it from there, and from the tree below it?
        const edge = this.project(mix(cx, mx, most / far), mix(cy, my, most / far)), top = this.project(cx, cy), foot = this.project(cx, cy, this.above(0));
        const long = [foot[0] - top[0], foot[1] - top[1]], k = clamp(((x - top[0]) * long[0] + (y - top[1]) * long[1]) / (long[0] ** 2 + long[1] ** 2 || 1));
        const [out, dx, dy] = [[edge, 0], [[top[0] + long[0] * k, top[1] + long[1] * k], size(ringAt(heightOf(this.moment) * (1 - k)))]].map(([[u, v], wide]) => {
          const dx = Math.sign(x - u) * Math.max(0, Math.abs(x - u) - wide), dy = Math.sign(y - v) * Math.max(0, Math.abs(y - v) - wide * cos), away = Math.hypot(dx, dy), more = Math.max(0, 1 - space / away);
          return [away * more, dx * more, dy * more];
        }).sort((a, b) => a[0] - b[0])[0];
        if (out) this.move(dx, dy);
      }
    } else if (this.radius(this.ring) > this.rim + space) this.ring = 1 + space / this.depth;
    if (this.rim > this.full * 2.5) {
      const turn = TURN / this.squeeze, over = this.height * .5 / this.rim / this.squeeze + lean;          // from the side, the gap in the circle is no empty place
      this.angle = clamp(((this.angle % turn) + turn) % turn, -over, FILLED_ANGLE + over);
    }
  }

  /** How much of the circle the screen can show, as an angle to each side. */
  get reach() {
    const h = this.heading(this.angle, this.ring), [cx, cy] = this.center(), W = this.width, H = this.height, { lean } = this.sight;
    if (cx > -40 && cx < W + 40 && cy > -40 && cy < H + 40) return Math.PI;
    if (lean && this.rim < this.pose.rim * 4) return Math.PI;
    let most = 0;
    for (const height of lean ? [0, this.above(0)] : [0]) for (const at of [[0, 0], [W, 0], [0, H], [W, H], [W / 2, 0], [W / 2, H], [0, H / 2], [W, H / 2]]) {
      const [x, y] = this.ground(...at, height);
      most = Math.max(most, Math.abs(nearest(Math.atan2(x - cx, cy - y) - h)));
    }
    return most;
  }

  /** The center of the map on the ground. */
  center() {
    const r = this.radius(this.ring), h = this.heading(this.angle, this.ring);
    return [this.width / 2 - r * Math.sin(h), this.height / 2 + r * Math.cos(h)];
  }

  middle() {
    const [left, right, top, bottom] = this.free;
    return [(left + right) / 2, (top + bottom) / 2];
  }

  /** keep: leave the view as it is, because a flight follows. */
  resize(width, height, free, margin, keep = false) {
    const whole = !keep && !this.flat && !this.flight && this.rim <= this.pose.rim * 1.02, { turn, cover } = this.own;
    Object.assign(this, { width, height, free, margin });
    const [left, right, top, bottom] = free;
    this.disc = Math.max(90, Math.min((right - left) / 2 - margin[0], (bottom - top) / 2 - margin[1]));
    this.look();
    if (whole) this.showAll({ turn, cover });
  }

  /* ---------- the whole tree ---------- */

  /** The whole tree in the free space. The values say what is different: how much closer it is, how far it is moved and turned, and so on. */
  showAll({ zoom = 1, deep = zoom, x = 0, y = 0, pivotX = 0, pivotY = 0, turn = 0, squeeze = 1, cover = 0 } = {}) {
    this.look(this.moment, cover);
    const { pose } = this;
    Object.assign(this, { flat: 0, squeeze, rim: pose.rim * zoom, depth: pose.rim * deep, tilt: pose.turn + turn, pivot: [pose.x + pivotX, pose.y + pivotY] });
    this.ring = this.angle = this.owed = 0;
    this.centerAt(pose.x + x, pose.y + y);
  }

  /** What is different now, for `showAll`. */
  get own() {
    const { pose, rim, depth, tilt, squeeze, cover, pivot } = this, [x, y] = this.center();
    return { zoom: rim / pose.rim, deep: depth / pose.rim, x: x - pose.x, y: y - pose.y, pivotX: pivot[0] - pose.x, pivotY: pivot[1] - pose.y, turn: nearest(tilt - pose.turn), squeeze, cover };
  }

  /** On the way from there to the whole tree as it should be. */
  approach(own, k, turn) {
    const less = 1 - k;
    this.showAll({ zoom: own.zoom ** less, deep: own.deep ** less, x: own.x * less, y: own.y * less, pivotX: own.pivotX * less, pivotY: own.pivotY * less,
      turn: mix(own.turn, turn, k), squeeze: mix(own.squeeze, 1, k), cover: own.cover * less });
  }

  /** The same turn, but counted so that the tree gets there the short way from how it stands now, while time moves to this moment. */
  shortTurn(turn, moment = this.moment) {
    const now = this.own.turn, by = this.posed(moment).turn - this.pose.turn;
    return now + nearest(by + turn - now) - by;
  }

  /** Which way a line of the whole tree points at a moment, clockwise from the far side. */
  facing(angle, moment) {
    return nearest(angle + this.twist(moment, SWIRL) + this.posed(moment).turn);
  }

  /** Time moves on. The whole tree grows with it, and the view follows. The map of a group stays where it is. */
  travel(moment, cover = this.cover) {
    if (moment === this.moment && cover === this.cover) return;
    if (this.moment >= 1 && !cover && this.rim > this.pose.rim * 1.5) this.flat = 1;      // the visitor looks at a part of the map
    const before = this.pose, step = Math.abs(placeOf(moment) - placeOf(this.moment)), { whole } = this.sight, [x, y] = this.center();
    this.look(moment, cover);
    if (this.flight || !whole) return;
    const { pose, pivot } = this, growth = (pose.rim / before.rim) ** whole, turned = nearest(this.tilt - before.turn);
    this.rim *= growth;
    this.depth *= growth;
    this.squeeze = mix(this.squeeze, 1, Math.min(1, step * 6));
    this.tilt = pose.turn + turned * (pose.lean < Math.min(.8, before.lean) ? pose.lean / before.lean : 1);         // today the map is never turned
    this.pivot = [pivot[0] + pose.x - before.x, pivot[1] + pose.y - before.y];
    this.centerAt(x + (pose.x - before.x) * whole, y + (pose.y - before.y) * whole, this.angle);
  }

  /** Turns the tree around its stem. */
  spin(by) {
    this.tilt += by;
    this.angle -= by / this.squeeze;
  }

  /** A flight was stopped half way: ends what must not stay half done. */
  settle(seconds) {
    if (this.flight) return;
    const k = 1 - Math.exp(-seconds * 6), rest = x => (Math.abs(x - Math.round(x)) < .004 ? Math.round(x) : mix(x, Math.round(x), k));
    if (this.flat % 1) this.flat = rest(this.flat);
    if (this.cover % 1) this.travel(this.moment, this.cover < .004 ? 0 : this.cover * (1 - k));
  }

  /* ---------- zoom ---------- */

  /** How much of the rings a group takes, from its split to its last line. */
  span(p) {
    return Math.max(.004, this.tree.end[p] - this.tree.ring[p]);
  }

  /** The room that time gets at a given size of the rim: the group that fills the view should show its whole age. */
  depthFor(rim, angle) {
    const { tree, tipAngle, squeeze } = this, [left, right] = this.free;
    const wide = (right - left) * .9, high = (this.height - 90) * .66, x = Math.log(rim), tip = clamp(Math.floor(angle / tipAngle), 0, tree.meta.tips - 1);
    let p = 0, px = 0, py = 0;
    for (let level = 0; ; level++) {
      const X = Math.log(wide / (tree.tips[p] * tipAngle * squeeze)), Y = Math.log(high / this.span(p));
      if (X >= x) return Math.min(rim, Math.exp(level ? mix(py, Math.max(py, Y), clamp((x - px) / Math.max(1e-6, X - px))) : Y));
      px = X;
      py = Math.max(py, Y);
      if (!tree.kids[p]) return Math.min(rim, Math.exp(py));
      p = tree.within(p, tree.rim, tip);
    }
  }

  /** The same for any view. As long as the tree has its height, both sizes grow together. */
  depthAt(rim, angle) {
    const depth = this.depthFor(rim, angle), high = this.wholeAt(rim) * this.solid;
    return high ? mixLog(depth, rim, high) : depth;
  }

  get closest() {
    return Math.max(120 / this.tipAngle / this.squeeze, this.disc);
  }

  /** factor > 1 comes closer. What is under the pointer stays where it is. If the view leans, `high` is the ring whose height it has.
      `mark` tells where the branch next to the pointer is on the ground. */
  zoom(factor, px, py, high = this.moment, mark = null) {
    if (factor < 1 && this.flight?.to.whole) return;                    // it is on its way there
    this.flight = null;
    const { full, disc } = this, past = this.pose.lean > 0, rim = clamp(this.rim * factor, full * .72, this.closest);
    if (past && this.flat && factor < 1) {
      if (rim < disc * 1.15) {                                          // from the map of a group to the tree as it was at that moment
        this.flyTo(this.viewOfAll());
        return;
      }
      if (this.rim > this.pose.rim * FAR) this.flat = 0;
    }
    if (rim === this.rim) return;
    const kept = mark && this.fromGround(...mark());
    let [x, y] = this.ground(px, py, this.above(high));
    if (this.sight.lean) {                                              // the ground goes on behind the tree. Out there is nothing to come closer to
      const [cx, cy] = this.center(), near = Math.min(1, (this.radius(high) * 1.2 + 20) / Math.hypot(x - cx, y - cy));
      [x, y] = [mix(cx, x, near), mix(cy, y, near)];
      [px, py] = this.project(x, y, this.above(high));
    }
    const [angle, ring] = this.fromGround(x, y), step = Math.log(rim / this.rim), a = clamp(angle, 0, FILLED_ANGLE - 1e-9), before = this.depthAt(this.rim, a), after = this.depthAt(rim, a);
    // the room for time changes in small steps, from group to group. It follows a little later, so that the steps do not show
    this.owed += Math.log(after / before);
    const part = this.owed * mix(1 - Math.exp(-Math.abs(step) * 9), 1, this.wholeAt(rim) * this.solid);
    this.owed -= part;
    this.depth = Math.min(rim, Math.exp(mix(Math.log(this.depth) + part, Math.log(after) - this.owed, 1 - Math.exp(-Math.abs(step) * 1.4))));
    this.rim = rim;
    if (step < 0) {
      const { x, y } = this.pose, less = Math.exp(step);
      this.pivot = [x + (this.pivot[0] - x) * less, y + (this.pivot[1] - y) * less];
      if (this.squeeze < 1) this.squeeze = Math.min(1, this.squeeze * Math.exp(-step * .8));
      if (this.rim < disc * 1.6 && !this.sight.lean) this.tilt *= Math.exp(step * 3);
      if (this.rim < disc * 1.15 && !past) this.flat = 0;
    }
    this.hold(angle, ring, ...this.ground(px, py, this.above(high)));
    if (kept) {                     // when the view gets up, branches change their shape. The one next to the pointer stays there, and always on the screen
      const [u, v] = this.onGround(...kept), [bx, by] = mark(), [gx, gy] = this.ground(px, py, this.above(high)), far = Math.hypot(u - gx, v - gy);
      const more = this.sight.lean ? Math.max(0, 1 - Math.min(this.width, this.height) * .3 / far) : 0;
      this.shift(u - bx + (gx - u) * more, v - by + (gy - v) * more);
    }
    if (step < 0 && this.rim < full * 1.5) this.drift(smooth(full * 1.5, full * .95, this.rim) * .3);
    this.stay();
  }

  /** Moves the center of the map some of the way to where it is when the whole tree is shown. */
  drift(share) {
    const { x, y } = this.pose, [cx, cy] = this.center(), [px, py] = this.pivot;
    this.pivot = [mix(px, x, share), mix(py, y, share)];
    this.shift((x - cx) * share, (y - cy) * share);
    this.stay();
  }

  /* ---------- flights ---------- */

  /** The view that shows a group as a fan, or an organism among its closest relatives. */
  viewOf(p) {
    const { tree, tipAngle, disc } = this, [left, right, top, bottom] = this.free, wide = right - left;
    let w = p;
    if (tree.isTip(p)) {            // enough relatives to see where it belongs
      w = tree.parent[p];
      while (tree.tips[w] < 6 && tree.tips[tree.parent[w]] <= 40) w = tree.parent[w];
    }
    const n = tree.tips[w], squeeze = Math.min(1, 1.75 / (n * tipAngle)), fan = n * tipAngle * squeeze, tip = tipAngle * squeeze;
    let rim = Math.min(fan > .3 ? wide * .8 / (2 * Math.sin(fan / 2)) : wide * .8 / fan, 80 / tip), angle = this.angleOf(w);
    if (w !== p && tip * rim < 19) {
      rim = 20 / tip;
      angle = this.angleOf(p);
    }
    const high = bottom - top, names = Math.min(clamp(this.height * .19, 132, 170) + (n < 60 || w !== p ? 46 : 14), high * .45);
    const depth = Math.min(rim, Math.max(high - names - 86, high * .3) / this.span(w));
    return { squeeze, rim: Math.max(rim, disc * 1.02), depth, angle, ring: tree.end[w], x: (left + right) / 2, y: top + names, tilt: -squeeze * angle };
  }

  /** The view of the whole tree. `turn`: how much more it is turned than usual. */
  viewOfAll(turn = 0) {
    const pose = this.posed(), { rim, x, y } = pose, [angle] = this.fromGround(x, y);
    return { squeeze: 1, rim, depth: rim, tilt: pose.turn + turn, angle: clamp(angle, 0, FILLED_ANGLE), ring: .6 * this.moment, x, y, whole: true, pose, turn };
  }

  /** Smooth and efficient zooming (van Wijk and Nuij, 2003): on far trips the camera climbs first, so that you see where you are going. */
  flyTo(to, done = () => {}) {
    this.flight = null;
    if (this.calm) {
      this.arrive(to);
      done();
      return;
    }
    const { rim, squeeze, tilt, depth, disc, full, flat, cover } = this;
    if (to.whole && !flat && rim < full * NEAR) {                       // it stays in sight all the time
      const { own } = this;
      this.flight = { to, done, time: 0, lasts: clamp(.9 + Math.abs(Math.log(own.zoom)) * .25 + cover * .5, .9, 2), own, turn: this.shortTurn(to.turn) };
      return;
    }
    const [angle, ring] = this.fromGround(to.x, to.y);
    let da = to.angle - angle;
    if (rim < full * 1.6) da -= Math.round(da / TURN) * TURN;
    let turn = to.tilt - tilt;
    turn -= Math.round((turn + to.squeeze * to.angle - squeeze * (to.angle - da)) / TURN) * TURN;

    const view = this.width * .8, w0 = view / rim, w1 = view / to.rim, D = Math.abs(da), rho = 1.25, near = rim < full * 1.15, far = to.whole || to.rim < disc * 1.15;
    let length, at;                 // at(s) gives [share of the way, width of the view]
    if (D < 1e-9 || near || far) {
      length = Math.abs(Math.log(w1 / w0)) / rho;
      const width = s => w0 * (w1 / w0) ** (length ? s / length : 1);
      at = s => {
        const w = width(s), way = near && far ? s / (length || 1) : rim > to.rim ? (w - w0) / (w1 - w0 || 1) : 1 - (w - w1) / (w0 - w1 || 1);
        return [clamp(way), w];
      };
    } else {
      const r2 = rho * rho, b = (w, sign) => (w1 * w1 - w0 * w0 + sign * r2 * r2 * D * D) / (2 * w * r2 * D), r = x => Math.log(Math.sqrt(x * x + 1) - x);
      const from = r(b(w0, 1)), till = r(b(w1, -1));
      length = (till - from) / rho;
      at = s => [clamp(w0 / (r2 * D) * (Math.cosh(from) * Math.tanh(rho * s + from) - Math.sinh(from))), w0 * Math.cosh(from) / Math.cosh(rho * s + from)];
    }
    this.flight = { to, done, time: 0, lasts: clamp(length * .3 + .75, .9, 4.2), length, at, angle, ring, da, turn, from: { squeeze, tilt, depth, flat, cover } };
  }

  arrive(to) {
    if (to.whole) return this.showAll({ turn: to.turn });
    this.look(this.moment, 0);
    Object.assign(this, { squeeze: to.squeeze, rim: to.rim, depth: to.depth, tilt: to.tilt, flat: 1, owed: 0 });
    this.hold(to.angle, to.ring, to.x, to.y);
    this.tilt = ((this.tilt + Math.PI) % TURN + TURN) % TURN - Math.PI;
  }

  /** Moves the flight on by some seconds. */
  fly(seconds) {
    const f = this.flight, { to, from } = f;
    f.time = Math.min(1, f.time + seconds / f.lasts);
    if (f.time >= 1) {
      this.flight = null;
      this.arrive(to);
      f.done();
      return;
    }
    const e = f.time < .5 ? 4 * f.time ** 3 : 1 - (2 - 2 * f.time) ** 3 / 2, k = smooth(0, 1, e);
    if (f.own) {
      this.approach(f.own, k, f.turn);
      return;
    }
    const [way, view] = f.at(e * f.length);
    if (from.cover) this.look(this.moment, from.cover * (1 - k));
    const { pose } = this, x = to.whole ? pose.x : to.x, y = to.whole ? pose.y : to.y;
    this.flat = mix(from.flat, to.whole ? 0 : 1, k);
    this.rim = Math.max(this.width * .8 / view, this.disc * .9);
    this.squeeze = mix(from.squeeze, to.squeeze, k);
    this.tilt = from.tilt + f.turn * smooth(0, 1, way * .5 + e * .5);
    if (to.whole) {                 // time can move on during a flight, and then the whole tree has another size
      this.pivot = [x, y];
      this.rim *= mix(1, pose.rim / to.rim, k);
      this.tilt += (pose.turn - to.pose.turn) * k;
    }
    this.depth = Math.min(this.rim, mixLog(from.depth, to.whole ? pose.rim : to.depth, k));
    this.hold(f.angle + f.da * way, mix(f.ring, to.ring, smooth(0, .7, e)), x, y);
    this.unwind();
    if (to.whole) {
      this.drift(smooth(.35, 1, e));
      this.unwind();
    }
  }
}
