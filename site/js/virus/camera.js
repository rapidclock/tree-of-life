// Where you are on the map of the viruses. It is flat: no time, no center, only places. `k` is how many pixels one step of the map has.
// `least`: the smallest size, in which all islands fill the window.

import { clamp, mix } from '../camera.js';

const WAY = 1.35;                   // how much a flight rises on its way, and how long it takes (see van Wijk and Nuij, "Smooth and efficient zooming and panning")

export class MapCamera {
  /** tree: the camera of the tree. It knows if the visitor's computer asks for less motion. */
  constructor(tree) {
    Object.assign(this, { tree, width: 1, height: 1, free: [0, 1, 0, 1], x: 0, y: 0, k: 2, least: 1, most: 190, bounds: [0, 0, 0, 0], flight: null });
  }

  get calm() {
    return this.tree.calm;
  }

  /** free: the part of the window that nothing covers: left, right, top, bottom. The middle of it is where `x` and `y` are. */
  resize(width, height, free) {
    const [ax, ay] = this.middle();
    Object.assign(this, { width, height, free });
    const [bx, by] = this.middle();
    this.x += (bx - ax) / this.k;
    this.y += (by - ay) / this.k;
  }

  middle() {
    const [left, right, top, bottom] = this.free;
    return [(left + right) / 2, (top + bottom) / 2];
  }

  toScreen(x, y) {
    const [mx, my] = this.middle();
    return [(x - this.x) * this.k + mx, (y - this.y) * this.k + my];
  }

  toMap(px, py) {
    const [mx, my] = this.middle();
    return [(px - mx) / this.k + this.x, (py - my) / this.k + this.y];
  }

  pan(dx, dy) {
    const [x0, x1, y0, y1] = this.bounds;
    this.x = clamp(this.x - dx / this.k, x0, x1);
    this.y = clamp(this.y - dy / this.k, y0, y1);
  }

  /** What is under the pointer stays there. `rest`: the view in which zooming out ends. The last part of the way leads there. */
  zoom(factor, px, py, rest = null) {
    this.flight = null;
    const { k } = this, [x, y] = this.toMap(px, py);
    this.k = clamp(k * factor, rest ? rest.k : this.least, this.most);
    if (rest && k < rest.k * 1.9) {
      const share = k > rest.k ? (1 / this.k - 1 / k) / (1 / rest.k - 1 / k) : 1;
      this.x = mix(this.x, rest.x, share);
      this.y = mix(this.y, rest.y, share);
      return;
    }
    const [x2, y2] = this.toMap(px, py);
    this.x += x - x2;
    this.y += y - y2;
    this.pan(0, 0);
  }

  /** The view of everything inside a circle. */
  viewOf(x, y, r, room = .86) {
    const [left, right, top, bottom] = this.free;
    return { x, y, k: clamp(Math.min((right - left) / (2 * r), (bottom - top) / (2 * r)) * room, this.least, this.most) };
  }

  /** The same for a box. */
  viewOfBox(x, y, wide, high) {
    const [left, right, top, bottom] = this.free;
    return { x, y, k: Math.min((right - left) / wide, (bottom - top) / high) };
  }

  flyTo(to, done) {
    const from = { x: this.x, y: this.y, k: this.k }, [left, right] = this.free, size = right - left, w0 = size / from.k, w1 = size / to.k, u = Math.hypot(to.x - from.x, to.y - from.y);
    if (this.calm) {
      Object.assign(this, to);
      this.flight = null;
      done?.();
      return;
    }
    const r2 = WAY * WAY, way = { from, to, u, w0, done, time: 0 };
    if (u < 1e-3 * Math.min(w0, w1) || u < 1e-6) way.s = Math.abs(Math.log(w1 / w0)) / WAY;
    else {
      const b = i => (w1 * w1 - w0 * w0 + (i ? -1 : 1) * r2 * r2 * u * u) / (2 * (i ? w1 : w0) * r2 * u), r = i => Math.log(-b(i) + Math.sqrt(b(i) ** 2 + 1));
      way.r0 = r(0);
      way.s = (r(1) - way.r0) / WAY;
    }
    way.lasts = clamp(Math.abs(way.s) * .62, .35, 2.1);
    this.flight = way;
  }

  /** One step of a flight. */
  fly(seconds) {
    const { flight } = this;
    flight.time = Math.min(1, flight.time + seconds / flight.lasts);
    const q = flight.time, t = q < .5 ? 4 * q ** 3 : 1 - (2 - 2 * q) ** 3 / 2, { from, to, u, w0, r0, s } = flight;
    if (r0 === undefined) {
      this.k = Math.exp(mix(Math.log(from.k), Math.log(to.k), t));
      const near = Math.abs(to.k - from.k) < 1e-9 ? t : (1 / from.k - 1 / this.k) / (1 / from.k - 1 / to.k);
      this.x = mix(from.x, to.x, near);
      this.y = mix(from.y, to.y, near);
    } else {
      const at = s * t, w = w0 * Math.cosh(r0) / Math.cosh(WAY * at + r0), gone = w0 / (WAY * WAY) * (Math.cosh(r0) * Math.tanh(WAY * at + r0) - Math.sinh(r0)) / u;
      this.k = from.k * w0 / w;
      this.x = mix(from.x, to.x, gone);
      this.y = mix(from.y, to.y, gone);
    }
    if (q < 1) return;
    this.flight = null;
    Object.assign(this, { x: to.x, y: to.y, k: to.k });
    flight.done?.();
  }
}
