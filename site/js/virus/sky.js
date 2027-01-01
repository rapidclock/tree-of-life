// One sky for both: the islands of the viruses float beside the tree, and the view glides from one to the other. The visitor sees either the tree or the viruses, and both
// only for a moment on the way between them: the one fades while the other appears.
//
// The map of the viruses gives the measure. On it the tree is a disc: to the right of the islands in a wide window, below them in a tall one. While the whole tree is
// shown as it is today, and while the viruses are, the two cameras are tied together: the one where the visitor is leads, and the other one follows. What is too far to
// glide, for example the way from an animal to its viruses, is not shown as a way: there the one map only fades into the other.

import { clamp, smooth } from '../camera.js';
import { slim } from '../screen.js';
import { number } from '../words.js';

const $ = selector => document.querySelector(selector);
const RADIUS = 140;                 // of the tree, on the map of the viruses. With this, both have about the same size
const GAP = { wide: 66, tall: 104 };          // between the islands and the rim of the tree
const FADES = .7;                   // seconds

export class OneSky {
  constructor(side) {
    Object.assign(this, { side, app: side.app, tied: false, tree: 1, glow: 0, disc: { x: 0, y: 0 }, middle: 0, wide: true, drift: [0, 0], was: null });
  }

  get eye() {
    return this.side.map.camera;
  }

  /* ---------- places ---------- */

  /** Where the tree is, after the islands got their places. */
  place() {
    const { side: { viruses } } = this, [w, h] = viruses.size, { wide } = viruses;
    this.wide = wide;
    this.disc = wide ? { x: w / 2 + GAP.wide + RADIUS, y: 0 } : { x: 0, y: h / 2 + GAP.tall + RADIUS };
    this.middle = wide ? w / 2 + GAP.wide / 2 : h / 2 + GAP.tall / 2;
    this.eye.bounds = [-w / 2, w / 2, -h / 2, h / 2];
  }

  /** The place from which the whole tree looks as on its own page. */
  viewOfTree() {
    const { eye, disc, app: { camera: { pose } } } = this, k = pose.rim / RADIUS, [mx, my] = eye.middle();
    return { x: disc.x - (pose.x - mx) / k, y: disc.y - (pose.y - my) / k, k };
  }

  /** Is this place closer to the tree than to the islands? */
  beyond({ x, y }) {
    return (this.wide ? x : y) > this.middle;
  }

  /** Is the view on its way from one to the other? It does not stop in between. */
  get crossing() {
    const { flight } = this.eye;
    return this.side.on && !!flight && (this.beyond(flight.from) || this.beyond(flight.to));
  }

  /** Is the tree in the window, and large enough to see something? */
  get treeShows() {
    const { camera } = this.app, { width, height, rim } = camera, [cx, cy] = camera.center();
    return rim > 40 && cx + rim > 0 && cx - rim < width && cy + rim > 0 && cy - rim < height;
  }

  get islandsShow() {
    const { eye, side: { viruses } } = this, [w, h] = viruses.size, [x0, y0] = eye.toScreen(-w / 2, -h / 2), [x1, y1] = eye.toScreen(w / 2, h / 2);
    return x1 > 0 && y1 > 50 && x0 < eye.width && y0 < eye.height;
  }

  /* ---------- who leads, and who follows ---------- */

  followTree() {
    const { eye, disc, app: { camera } } = this, k = camera.rim / RADIUS, [cx, cy] = camera.center(), [mx, my] = eye.middle();
    Object.assign(eye, { k, x: disc.x - (cx - mx) / k, y: disc.y - (cy - my) / k, flight: null });
  }

  followViruses() {
    const { eye, disc, app: { camera } } = this, { pose } = camera, [cx, cy] = eye.toScreen(disc.x, disc.y);
    camera.flight = null;
    camera.showAll({ zoom: RADIUS * eye.k / pose.rim, x: cx - pose.x, y: cy - pose.y });
  }

  /** Does the map of the tree show all of it from above, as it is today, and nothing else? */
  get whole() {
    const { app } = this, { camera } = app;
    return !app.locked && !app.cover && !app.hosting && !app.touring && !app.tracing && this.today && !camera.flat && camera.squeeze > .995 && !camera.sight.lean;
  }

  get today() {
    const { app } = this;
    return app.goal >= 1 && app.now >= .9985 && !app.growth;
  }

  /** The one map only fades into the other: the tree and the islands do not stay at their places. */
  part() {
    this.tied = false;
  }

  /** In every frame, before the cameras move. */
  step(seconds) {
    const { side, app, eye, crossing } = this, among = side.on && !(crossing && this.beyond(eye.flight.to)), lasts = crossing ? eye.flight.lasts * .8 : FADES;
    const fade = (now, shown) => (app.camera.calm ? +shown : clamp(now + (shown ? seconds : -seconds) / lasts, 0, 1));
    if (side.on) this.tied ||= this.tree === 0 && this.today;           // it has faded, and can take its place in the sky
    else this.tied = this.whole && (this.tied || this.glow === 0);
    this.tree = fade(this.tree, !among);
    this.glow = fade(this.glow, among);
    document.body.classList.toggle('leaving', side.on && !among);       // the names fade with the islands
  }

  /** How bright the islands are. */
  get light() {
    return smooth(0, 1, this.glow);
  }

  /** Zooming out ends where all islands fill the window, as it does at the whole tree. */
  zoom(factor, x, y) {
    if (!this.crossing) this.eye.zoom(factor, x, y, factor < 1 ? this.side.map.viewOfAll() : null);
  }

  /* ---------- the way from one to the other ---------- */

  makeSigns() {
    const { side: { viruses }, app } = this;
    for (const [sign, name, note] of [['#to-viruses', 'Viruses', `${number(viruses.count)} species`], ['#to-tree', 'Tree of Life', `${number(app.tree.meta.tips)} members`]]) Object.assign($(sign), { innerHTML: `<i class="way"></i><b>${name}</b>`, ariaLabel: `${name}, ${note}` });
  }

  /** A small arrow in an upper corner leads to the other one: to the viruses at the left, to the tree at the right. It tells its name to whoever points at it. */
  signs() {
    const { side, app, wide } = this, { rim, pose } = app.camera, small = slim.matches;
    const put = (sign, on, way) => {
      if (sign.hidden !== on && sign.dataset.way === way) return;
      sign.hidden = !on;
      sign.dataset.way = way;
      side.recover();               // the names on the map must not stand where it is
    };
    put($('#to-viruses'), !side.on && this.tied && rim < pose.rim * 1.5 && !(small && app.panelOn), wide ? 'left' : 'up');
    put($('#to-tree'), side.on && !(app.panelOn && innerWidth < 1240) && !(small && !!side.lit), wide ? 'right' : 'down');
  }

  /* ---------- the stars behind everything ---------- */

  /** How far the sky has moved. Each camera counts in its own way, so only the steps are added up. */
  moved(tree) {
    const { side, eye, was } = this, leads = side.on, now = leads ? [eye.x / 900, -eye.y / 900] : tree;
    if (was?.leads === leads) this.drift = this.drift.map((d, i) => d + clamp(now[i] - was.now[i], -.04, .04));
    this.was = { leads, now };
    return this.drift;
  }
}
