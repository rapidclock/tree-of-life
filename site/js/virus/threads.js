// Dotted lines on the tree, from a virus to the organisms that it was found in. They come from outside, because the virus did not come down the lines
// of the tree: a solid line is descent, a dotted line is infection.

import { clamp, mix, TURN } from '../camera.js';

const f = n => n.toFixed(1);

export class Threads {
  constructor(app, svg, badge) {
    Object.assign(this, { app, svg, badge, paths: [], key: '' });
  }

  start(hosting) {
    this.hosting = hosting;
    this.svg.innerHTML = hosting ? hosting.points.map(() => '<path class="leader"/>').join('') + hosting.points.map(p => `<path class="thread ${hosting.how.get(p) || 'infects'}"/>`).join('') : '';
    this.paths = [...this.svg.querySelectorAll('.thread')];
    this.leaders = [...this.svg.querySelectorAll('.leader')];
    this.svg.style.setProperty('--color', hosting?.color ?? '#fff');
    this.key = '';
  }

  /** Where a thread ends: at the outer end of the name, or at the picture, or just outside of the rim. Names that had to move aside have a short line to their place (foot). */
  endOf(p) {
    const { tree, camera, labels } = this.app, own = camera.angleOf(p), ring = tree.isTip(p) ? tree.ring[p] : 1, found = labels.shown.get(`r${tree.number[p]}`), label = found?.looks.startsWith('rim') ? found : null, angle = label ? label.angle : own, [x, y] = camera.toScreen(angle, ring), [ux, uy] = camera.outward(angle, ring);
    if (!label) return { x: x + ux * 8, y: y + uy * 8, ux, uy };
    const bx = x + ux * label.off, by = y + uy * label.off;
    if (!label.name || label.gap < 0) return { x: bx + ux * (label.size / 2 + 6), y: by + uy * (label.size / 2 + 6), ux, uy };
    const way = label.backward ? -1 : 1, t = (label.parts.name.offsetWidth || 60) + 5, [cx, cy] = [Math.cos(label.turn) * way, Math.sin(label.turn) * way];
    const foot = label.lift ? [camera.toScreen(own, ring), [bx + ux * (label.size ? -label.size / 2 : label.gap), by + uy * (label.size ? -label.size / 2 : label.gap)]] : null;
    return { x: bx + ux * label.gap + cx * t, y: by + uy * label.gap + cy * t, ux: cx, uy: cy, foot };
  }

  /** Runs in every frame in which the map moves, and after the names have changed. */
  draw() {
    const { hosting, app, badge } = this;
    if (!hosting) return;
    const { camera } = app, box = badge.getBoundingClientRect(), half = box.height / 2, sx = box.left + half, sy = box.top + half, round = camera.isRound, [cx, cy] = camera.center();
    hosting.points.forEach((p, i) => {
      const { x, y, ux, uy, foot } = this.endOf(p), path = this.paths[i], leader = this.leaders[i], off = x < -60 || x > camera.width + 60 || y > camera.height + 60;
      path.style.display = off ? 'none' : '';
      leader.style.display = off || !foot ? 'none' : '';
      if (foot) leader.setAttribute('d', `M${f(foot[0][0])} ${f(foot[0][1])}L${f(foot[1][0])} ${f(foot[1][1])}`);
      if (off) return;
      // they leave the picture at its lower half, so that they do not run through the name beside it
      const dx = x - sx, dy = y - sy, far = Math.hypot(dx, dy), aim = clamp(Math.atan2(Math.abs(dy), dx), .68, Math.PI - .68), [ax, ay] = [Math.cos(aim), Math.sin(aim)], start = [sx + ax * (half + 4), sy + ay * (half + 4)];
      if (round && uy > -.25) {     // on the far side of the circle: around it, outside of all names
        const from = Math.atan2(sx - cx, cy - sy), to = Math.atan2(x - cx, cy - y), r0 = Math.hypot(sx - cx, sy - cy), r1 = Math.hypot(x - cx, y - cy), turn = ((to - from + TURN * 1.5) % TURN) - Math.PI, out = Math.max(r0, r1, Math.min(camera.rim + 150, (camera.free[1] - camera.free[0]) / 2 + 40)), points = [];
        for (let n = 1; n <= 28; n++) {
          const t = n / 28, r = t < .5 ? mix(r0, out, Math.sin(t * Math.PI)) : mix(out, r1, ((t - .5) * 2) ** 3), a = from + turn * (t * t * (3 - 2 * t));
          points.push([cx + Math.sin(a) * r, cy - Math.cos(a) * r]);
        }
        path.setAttribute('d', `M${f(start[0])} ${f(start[1])}${points.map(([a, b]) => `L${f(a)} ${f(b)}`).join('')}`);
        return;
      }
      const pull = clamp(far * .42, 20, 170), lift = clamp(far * .3, 14, 120);
      path.setAttribute('d', `M${f(start[0])} ${f(start[1])}C${f(start[0] + ax * lift)} ${f(start[1] + ay * Math.min(lift, 46))} ${f(x + ux * pull)} ${f(y + uy * pull)} ${f(x + ux * 4)} ${f(y + uy * 4)}`);
    });
  }

  /** The pointer is on this host in the list. */
  light(p) {
    this.paths.forEach((path, i) => path.classList.toggle('on', this.hosting.points[i] === p));
  }
}
