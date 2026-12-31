// Where we are looking. The tree is a round map: the start of life in the center, today at the rim, one step on the rim for each organism.
//
// `angle` on the map counts from the first organism. `ring` is 0 in the center and 1 at the rim (see scale.js).
// The map has two sizes: `rim`, the distance from the center to today in pixels, and `depth`, how many of those pixels all of time takes.
// At first they are equal, a true round map. Closer in, `rim` grows a thousand times more than `depth`, so a group and its age both still fit on the screen.

export const TURN = Math.PI * 2;
const FILLED = .95;                 // the part of the circle with branches. Dates are written in the gap.
const FILLED_ANGLE = TURN * FILLED;

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a, b, k) => a + (b - a) * k;
export const smooth = (a, b, x) => {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};

export class Camera {
  constructor(tree) {
    this.tree = tree;
    this.width = this.height = 1;
    this.disc = 300;                // `rim` when the whole tree fits on the screen
    this.free = [0, 1, 0, 1];       // the part of the screen that no panel covers: left, right, top, bottom
    this.squeeze = 1;               // less than 1 when a very wide group is opened as a fan
    this.rim = this.depth = 300;
    this.angle = this.ring = 0;     // what is in the middle of the screen
    this.tilt = 0;                  // the whole map turned, in radians
    this.flight = null;
    this.calm = false;              // true: jump instead of flying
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

  /** Is the whole circle, or nearly, on the screen? */
  get isRound() {
    return this.rim < this.disc * 2.2;
  }

  // Lines near the center are wound up a little, which gives them their curve. It fades when you come closer.
  get swirl() {
    return .75 * this.disc / Math.max(this.rim, this.disc);
  }

  twist(ring, swirl = this.swirl) {
    return swirl * (1 - Math.max(ring, 1e-5) ** .5556);
  }

  /** Distance in pixels from the center of the map to a ring. */
  radius(ring) {
    return this.rim - this.depth * (1 - ring);
  }

  /** Direction on the screen, clockwise from straight up. */
  heading(angle, ring) {
    return this.squeeze * angle + this.twist(ring) + this.tilt;
  }

  /* Everything is measured from the middle of the screen. The center of the map can be millions of pixels away, too far to count from. */

  toScreen(angle, ring) {
    const swirl = this.swirl, from = this.radius(this.ring), d = this.squeeze * (angle - this.angle) + this.twist(ring, swirl) - this.twist(this.ring, swirl);
    const r = from + this.depth * (ring - this.ring), s = Math.sin(d / 2);
    const out = this.depth * (ring - this.ring) - 2 * r * s * s, side = r * Math.sin(d), h = this.heading(this.angle, this.ring), x = Math.sin(h), y = Math.cos(h);
    return [this.width / 2 + x * out + y * side, this.height / 2 - y * out + x * side];
  }

  toMap(px, py) {
    const swirl = this.swirl, from = this.radius(this.ring), h = this.heading(this.angle, this.ring), x = Math.sin(h), y = Math.cos(h);
    const dx = px - this.width / 2, dy = py - this.height / 2, out = x * dx - y * dy, side = y * dx + x * dy;
    const ring = 1 - (this.rim - Math.hypot(from + out, side)) / this.depth, d = Math.atan2(side, from + out);
    return [this.angle + (d - this.twist(ring, swirl) + this.twist(this.ring, swirl)) / this.squeeze, ring];
  }

  /** Moves the map so that this place is at this point of the screen. */
  hold(angle, ring, px, py) {
    const h = this.heading(angle, ring), r = this.radius(ring);
    const x = r * Math.sin(h) - (px - this.width / 2), y = -r * Math.cos(h) - (py - this.height / 2), from = Math.hypot(x, y);
    this.ring = 1 - (this.rim - from) / this.depth;
    if (from < 1e-6) return;
    const turn = TURN / this.squeeze, a = (Math.atan2(x, -y) - this.tilt - this.twist(this.ring)) / this.squeeze;
    this.angle = a + Math.round((angle - a) / turn) * turn;
  }

  /** Going around the circle once more leads to the same place. Always use the turn that has the branches. */
  unwind() {
    const turn = TURN / this.squeeze;
    this.angle -= Math.floor(this.angle / turn) * turn;
    if (this.angle > (turn + FILLED_ANGLE) / 2) this.angle -= turn;
  }

  pan(dx, dy) {
    [this.angle, this.ring] = this.toMap(this.width / 2 - dx, this.height / 2 - dy);
    this.stay();
  }

  /** Never lose the map: some of it stays on the screen. */
  stay() {
    const most = this.rim + Math.min(this.width, this.height) * .32;
    if (this.radius(this.ring) > most) this.ring = 1 - (this.rim - most) / this.depth;
    if (this.rim > this.disc * 2.5) {
      const turn = TURN / this.squeeze, over = this.height * .5 / this.rim / this.squeeze;
      this.angle = clamp(((this.angle % turn) + turn) % turn, -over, FILLED_ANGLE + over);
    }
  }

  /** How much of the circle the screen can show, as an angle to each side. */
  get reach() {
    const h = this.heading(this.angle, this.ring), [cx, cy] = this.center(), W = this.width, H = this.height;
    if (cx > -40 && cx < W + 40 && cy > -40 && cy < H + 40) return Math.PI;
    let most = 0;
    for (const [x, y] of [[0, 0], [W, 0], [0, H], [W, H], [W / 2, 0], [W / 2, H], [0, H / 2], [W, H / 2]]) {
      let d = Math.atan2(x - cx, cy - y) - h;
      d -= Math.round(d / TURN) * TURN;
      most = Math.max(most, Math.abs(d));
    }
    return most;
  }

  /** The center of the map on the screen. */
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
    const whole = !keep && this.rim <= this.disc * 1.02 && !this.flight;
    Object.assign(this, { width, height, free });
    const [left, right, top, bottom] = free;
    this.disc = Math.max(90, Math.min((right - left) / 2 - margin[0], (bottom - top) / 2 - margin[1]));
    if (whole) this.showAll();
  }

  /** The whole tree, in the middle of the free space. */
  showAll() {
    this.squeeze = 1;
    this.rim = this.depth = this.disc;
    this.tilt = this.angle = this.ring = 0;
    const [x, y] = this.middle(), dx = this.width / 2 - x, dy = this.height / 2 - y, r = Math.hypot(dx, dy) || 1e-3;
    this.ring = r / this.rim;
    this.angle = Math.atan2(dx, -dy) - this.twist(this.ring);
  }

  /**
   * The map as it was at an earlier moment, grown until then to its full size. `ring` is the moment. Without the other values, it fills the free space.
   * The long time in which there was only one line would push everything else to the edge, so the center starts shortly before the first split.
   */
  grow(ring, [x, y] = this.middle(), size = this.disc) {
    const now = Math.min(ring, 1), first = Math.min(this.tree.ring[0], .97 * now) * (1 - smooth(.15, .7, now));
    this.squeeze = 1;
    this.tilt = this.angle = this.ring = 0;
    this.depth = size / (now - first);
    this.rim = this.depth * (1 - first);
    const dx = this.width / 2 - x, dy = this.height / 2 - y;
    this.ring = first + (Math.hypot(dx, dy) || 1e-3) / this.depth;
    this.angle = Math.atan2(dx, -dy) - this.twist(this.ring);
  }

  /** How much longer time is than the rim is wide, while the map grows. 1 at all other times. */
  get stretch() {
    return Math.max(1, this.depth / this.rim);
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

  get closest() {
    return Math.max(120 / this.tipAngle / this.squeeze, this.disc);
  }

  /** factor > 1 comes closer. The place under the pointer stays where it is. */
  zoom(factor, px, py) {
    this.flight = null;
    const [angle, ring] = this.toMap(px, py), rim = clamp(this.rim * factor, this.disc * .72, this.closest);
    if (rim === this.rim) return;
    const step = Math.log(rim / this.rim), a = clamp(angle, 0, FILLED_ANGLE - 1e-9), before = this.depthFor(this.rim, a), after = this.depthFor(rim, a);
    const follow = Math.log(this.depth * after / before);
    this.depth = Math.min(rim * this.stretch, Math.exp(mix(follow, Math.log(after), 1 - Math.exp(-Math.abs(step) * 1.4))));
    this.rim = rim;
    if (step < 0) {
      if (this.squeeze < 1) this.squeeze = Math.min(1, this.squeeze * Math.exp(-step * .8));
      if (this.rim < this.disc * 1.6) this.tilt *= Math.exp(step * 3);
    }
    this.hold(angle, ring, px, py);
    if (step < 0 && this.rim < this.disc * 1.5) this.drift(smooth(this.disc * 1.5, this.disc * .95, this.rim) * .3);
    this.stay();
  }

  /** Moves the center of the map some of the way to the middle of the free space. */
  drift(share) {
    const [x, y] = this.middle(), [cx, cy] = this.center();
    this.pan((x - cx) * share, (y - cy) * share);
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

  /** The view of the whole tree. */
  viewOfAll() {
    const [x, y] = this.middle(), [angle] = this.toMap(x, y);
    return { squeeze: 1, rim: this.disc, depth: this.disc, tilt: 0, angle: clamp(angle, 0, FILLED_ANGLE), ring: .6, x, y, whole: true };
  }

  /** Smooth and efficient zooming (van Wijk and Nuij, 2003): on far trips the camera climbs first, so that you see where you are going. */
  flyTo(to, done = () => {}) {
    this.flight = null;
    if (this.calm) {
      this.arrive(to);
      done();
      return;
    }
    const { rim, squeeze, tilt, depth, disc } = this, [angle, ring] = this.toMap(to.x, to.y);
    let da = to.angle - angle;
    if (rim < disc * 1.6) da -= Math.round(da / TURN) * TURN;
    let turn = to.tilt - tilt;
    turn -= Math.round((turn + to.squeeze * to.angle - squeeze * (to.angle - da)) / TURN) * TURN;

    const view = this.width * .8, w0 = view / rim, w1 = view / to.rim, D = Math.abs(da), rho = 1.25;
    let length, at;                 // at(s) gives [share of the way, width of the view]
    if (D < 1e-9 || rim < disc * 1.15 || to.rim < disc * 1.15) {
      length = Math.abs(Math.log(w1 / w0)) / rho;
      const width = s => w0 * (w1 / w0) ** (length ? s / length : 1);
      const whole = rim < disc * 1.15 && to.rim < disc * 1.15;
      at = s => {
        const w = width(s), way = whole ? s / (length || 1) : rim > to.rim ? (w - w0) / (w1 - w0 || 1) : 1 - (w - w1) / (w0 - w1 || 1);
        return [clamp(way), w];
      };
    } else {
      const r2 = rho * rho, b = (w, sign) => (w1 * w1 - w0 * w0 + sign * r2 * r2 * D * D) / (2 * w * r2 * D), r = x => Math.log(Math.sqrt(x * x + 1) - x);
      const from = r(b(w0, 1)), till = r(b(w1, -1));
      length = (till - from) / rho;
      at = s => [clamp(w0 / (r2 * D) * (Math.cosh(from) * Math.tanh(rho * s + from) - Math.sinh(from))), w0 * Math.cosh(from) / Math.cosh(rho * s + from)];
    }
    this.flight = { to, done, time: 0, lasts: clamp(length * .3 + .75, .9, 4.2), length, at, angle, ring, da, turn, from: { squeeze, tilt, depth, stretch: this.stretch } };
  }

  arrive(to) {
    if (to.whole) return this.showAll();
    Object.assign(this, { squeeze: to.squeeze, rim: to.rim, depth: to.depth, tilt: to.tilt });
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
    const e = f.time < .5 ? 4 * f.time ** 3 : 1 - (2 - 2 * f.time) ** 3 / 2, [way, view] = f.at(e * f.length), k = smooth(0, 1, e);
    this.rim = Math.max(this.width * .8 / view, this.disc * .9);
    this.squeeze = mix(from.squeeze, to.squeeze, k);
    this.tilt = from.tilt + f.turn * smooth(0, 1, way * .5 + e * .5);
    this.depth = Math.min(this.rim * mix(from.stretch, 1, k), Math.exp(mix(Math.log(from.depth), Math.log(to.depth), k)));
    this.hold(f.angle + f.da * way, mix(f.ring, to.ring, smooth(0, .7, e)), to.x, to.y);
    this.unwind();
    if (to.whole) {
      this.drift(smooth(.35, 1, e));
      this.unwind();
    }
  }
}
