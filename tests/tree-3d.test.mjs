// Checks the tree seen from the side: it rises from one stem when time goes back. Needs no browser. Run with: node --test tests/tree-3d.test.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Camera, TURN } from '../site/js/camera.js';
import { Landmarks } from '../site/js/landmarks.js';
import { heightOf, placeOf, ringAt, ringOf } from '../site/js/scale.js';
import { Scene } from '../site/js/scene.js';
import { TreeData } from '../site/js/tree-data.js';

const read = path => readFile(new URL(`../site/data/${path}`, import.meta.url)), tree = await new TreeData(read).start(), landmarks = await new Landmarks(read).start(tree.ranks);
const [mammals, human, beetles, bacteria, orchids] = await Promise.all(['Mammalia', 'Homo sapiens', 'Coleoptera', 'Bacteria', 'Orchidaceae'].map(async name => {
  const p = await tree.locate(landmarks.all.find(m => m.name === name).number);
  await tree.open(p);
  return p;
}));

/** Width, height, free space (left, right, top, bottom, where the stem must end) and room for names, as in freeSpace() in main.js. */
const SCREENS = {
  computer: [1225, 800, [84, 1049, 70, 794], [62, 58]],
  large: [2560, 1300, [84, 2384, 70, 1294], [62, 58]],
  small: [1022, 760, [84, 846, 70, 754], [62, 58]],
  phone: [390, 844, [8, 350, 104, 716, 640], [28, 30]],
  'little phone': [375, 667, [8, 335, 104, 539, 411], [28, 30]],
  'phone on its side': [844, 390, [60, 680, 58, 382], [32, 28]],
  tour: [1225, 800, [456, 988, 66, 786], [14, 46]],
};
const SOME = ['computer', 'phone', 'phone on its side', 'tour'], MOMENTS = [.12, .35, .6, .86, .97, 1], FRAME = 1 / 60;

function view(screen, place = 1) {
  const camera = new Camera(tree);
  camera.resize(...SCREENS[screen]);
  camera.showAll();
  camera.travel(ringOf(place));
  return camera;
}
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), middle = ({ pose }) => [pose.x, pose.y];
const isHome = camera => !camera.flight && !camera.flat && apart(camera.center(), middle(camera)) < .5 && Math.abs(camera.rim / camera.pose.rim - 1) < 1e-6;

/** Time moves to a place, as in pass() in main.js. Returns a function for one frame. */
function passing(camera, goal, speed = 3.2) {
  let now = placeOf(camera.moment), pace = 0;
  return () => {
    pace += (Math.max(-speed * .2, Math.min(speed * .2, (goal - now) * speed)) - pace) * (1 - Math.exp(-FRAME * speed * 4));
    now += pace * FRAME;
    camera.travel(Math.min(1, ringOf(now)));
    if (camera.flight) camera.fly(FRAME);
    else camera.settle(FRAME);
  };
}

/** Runs some frames, and returns the first sudden jump of something that is on the screen. */
function jumps(camera, frames, step, limit = 12) {
  const points = [mammals, human, beetles, bacteria, 0], steps = points.map(() => []);
  let before = null;
  for (let i = 0; i < frames; i++) {
    step(i);
    const now = points.map(p => camera.toScreen(camera.angleOf(p), Math.min(tree.ring[p], camera.moment)));
    if (now.flat().some(x => !Number.isFinite(x))) return `not a number in frame ${i}`;
    if (before) now.forEach((at, k) => steps[k].push({ far: apart(at, before[k]), seen: [at, before[k]].every(([x, y]) => x > -100 && x < camera.width + 100 && y > -100 && y < camera.height + 100) }));
    before = now;
  }
  for (const list of steps) for (let i = 2; i < list.length - 2; i++) {
    const around = Math.max(...[-2, -1, 1, 2].map(k => list[i + k].far));
    if (list[i].seen && list[i].far > limit && list[i].far > around * 3) return `${list[i].far.toFixed(1)} pixels in frame ${i}, around it ${around.toFixed(1)}`;
  }
  return '';
}

test('heights can be read in both directions', () => {
  let before = -1;
  for (let ring = ringOf(0); ring <= 1; ring += .01) {
    const height = heightOf(ring);
    assert.ok(height > before, String(ring));
    assert.ok(Math.abs(ringAt(height) - ring) < 1e-6, String(ring));
    before = height;
  }
});

test('today the map is seen from above. The older the moment, the more the view leans', () => {
  const camera = view('computer');
  assert.equal(camera.sight.lean, 0);
  let before = 0;
  for (let place = .99; place > .05; place -= .01) {
    camera.travel(ringOf(place));
    assert.ok(camera.sight.lean >= before, String(place));
    before = camera.sight.lean;
  }
  assert.ok(before > 1.1 && before < Math.PI / 2, String(before));
  camera.travel(1);
  assert.ok(camera.sight.lean === 0 && camera.tilt === 0 && isHome(camera));
  camera.showAll({ cover: 1 });     // on the opening page, today's tree is seen a little from the side
  assert.ok(camera.sight.lean > .6 && camera.sight.lean < .8);
});

test('the whole tree fits on every screen at every moment, and moves smoothly from one to the next', () => {
  for (const screen of Object.keys(SCREENS)) {
    const camera = view(screen), [left, right, top, bottom, foothold = bottom] = camera.free;
    let before = null;
    for (let place = 1; place >= .05; place -= .00025) {
      const ring = ringOf(place), where = `${screen} ${place.toFixed(3)}`;
      camera.travel(ring);
      assert.ok(isHome(camera), where);
      const rim = Array.from({ length: 40 }, (_, i) => camera.toScreen(i / 40 * TURN, ring)), foot = camera.toScreen(0, ringOf(0)), x = rim.map(p => p[0]), y = rim.map(p => p[1]);
      const now = [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y), ...foot];
      assert.ok(now[0] > left - 3 && now[1] < right + 3 && now[2] > top - 3 && Math.max(now[3], now[5]) < bottom + 3, `${where}: ${now.map(Math.round)}`);
      if (camera.sight.lean > .5) assert.ok(now[5] < foothold + 3, `${where}: the stem ends at ${now[5]}`);
      if (before) assert.ok(now.every((v, i) => Math.abs(v - before[i]) < 1.5), `${where} jumps`);
      before = now;
    }
  }
});

test('a place on the screen and a place on the tree belong together, also from the side', () => {
  for (const screen of SOME) for (const place of MOMENTS) for (const zoom of [1, 1.4, 3, 8, 30, 900]) {
    const camera = view(screen, place), { width, height } = camera;
    while (camera.rim < camera.pose.rim * zoom) camera.zoom(1.2, width * .55, height * .4);
    for (const [x, y] of [[.3, .4], [.5, .5], [.7, .8]].map(([a, b]) => [a * width, b * height])) {
      const [angle, ring] = camera.toMap(x, y), where = `${screen} ${place} x${zoom} ${x} ${y}`;
      if (ring > 0 && ring < 1.2) assert.ok(apart(camera.project(...camera.onGround(angle, ring)), [x, y]) < .7, where);
      if (Math.abs(ring - camera.moment) < 1e-3) assert.ok(apart(camera.toScreen(angle, ring), [x, y]) < 2, where);
    }
  }
});

test('lines start at their split and end at their point, and stay together', () => {
  for (const place of [.3, .6, .86, 1]) {
    const camera = view('computer', place), scene = new Scene(tree, camera, null), now = Math.min(1, camera.moment);
    scene.past = place < 1;
    scene.choose();
    let checked = 0, exact = 0;
    for (let i = 0; i < scene.count; i++) {
      const p = scene.drawn[i], up = tree.parent[p];
      if (tree.ring[p] > now) continue;
      const end = scene.placeAt(p, tree.ring[p]), start = scene.placeAt(p, tree.ring[up]), split = camera.toScreen(camera.angleOf(up), tree.ring[up]);
      assert.ok(apart(end, camera.toScreen(camera.angleOf(p), tree.ring[p])) < .5, `end of ${p} at ${place}`);
      if (scene.grown === 1 && tree.ring[p] > tree.ring[up]) assert.ok(apart(start, split) < .5, `start of ${p} at ${place}`);
      let [x, y] = start;           // no gaps and no corners on the way
      for (let k = 1; k <= 40; k++) {
        const [u, v] = scene.placeAt(p, tree.ring[up] + (tree.ring[p] - tree.ring[up]) * k / 40);
        assert.ok(Math.hypot(u - x, v - y) < 20 + Math.hypot(end[0] - start[0], end[1] - start[1]) * .35, `gap in ${p} at ${place}`);
        [x, y] = [u, v];
      }
      // whoever points at the end of a line finds this line, or another one that is there too
      if (scene.widths[i] < 3) continue;
      const found = scene.pick(...end, 12, place < 1 ? now : 2), from = tree.ring[tree.parent[found]], till = Math.min(now, tree.ring[found]);
      assert.ok(found > 0 && Array.from({ length: 200 }, (_, k) => apart(scene.placeAt(found, from + (till - from) * k / 199, till > from ? undefined : k / 199), end)).some(d => d < 14), `${found} instead of ${p} at ${place}`);
      exact += found === p;
      checked++;
      // the place that is found on a line is the one under the pointer. Zooming in on it needs that
      const at = scene.placeAt(p, tree.ring[up] + (tree.ring[p] - tree.ring[up]) * .3), { p: there, ring } = scene.nearest(...at, 12, place < 1 ? now : 2);
      if (there === p) assert.ok(apart(scene.placeAt(p, ring), at) < 1, `${p} at ${place}: ${scene.placeAt(p, ring)} instead of ${at}`);
    }
    assert.ok(checked > 40 && exact > checked * .6, `${exact} of ${checked} lines at ${place}`);
  }
});

test('seen from the side, only lines that are off the screen are left out', () => {
  let away = 0;
  for (const screen of SOME) for (const place of [.35, .6, .86, .95]) for (const [x, y] of [[.45, .3], [.3, .5], [.5, .8]]) {
    const camera = view(screen, place), scene = new Scene(tree, camera, null), { width, height } = camera;
    scene.past = true;
    for (const zoom of [1.9, 1.8, 1.6]) {
      camera.zoom(zoom, width * x, height * y);
      scene.choose();
      const drawn = new Set(scene.drawn.subarray(0, scene.count));
      camera.beyond = () => false;  // now nothing is left out
      scene.choose();
      delete camera.beyond;
      for (const p of scene.drawn.subarray(0, scene.count)) if (!drawn.has(p)) {
        const from = tree.ring[tree.parent[p]], till = Math.min(camera.moment, tree.ring[p]);
        for (let k = 0; k <= 12 && from < camera.moment; k++) {
          const [u, v] = scene.placeAt(p, from + (till - from) * k / 12, till > from ? undefined : k / 12);
          assert.ok(u < 0 || u > width || v < 0 || v > height, `${p} is missing: ${screen} ${place} x${zoom} at ${[u, v]}`);
        }
        away++;
      }
    }
  }
  assert.ok(away > 1000, `${away} lines left out`);
});

test('zooming keeps what is under the pointer where it is, at any height of the tree, and leads back to the whole tree', () => {
  for (const screen of SOME) for (const place of MOMENTS) {
    const camera = view(screen, place), high = .7 * camera.moment, [x, y] = camera.toScreen(3.1, high), held = camera.fromGround(...camera.ground(x, y, camera.above(high))), where = `${screen} ${place}`;
    let most = 0;
    assert.equal(jumps(camera, 420, () => {
      camera.zoom(1.02, x, y, high);
      most = Math.max(most, apart(camera.project(...camera.onGround(...held), camera.above(high)), [x, y]));
    }), '', where);
    assert.ok(most < 1, `${where}: moved by ${most}`);
    assert.ok(camera.rim > camera.pose.rim * 1000 && camera.sight.lean === 0, where);              // a group is seen from above
    assert.equal(jumps(camera, 620, () => (camera.flight ? camera.fly(FRAME) : camera.zoom(1 / 1.02, x, y))), '', `${where} back`);
    assert.ok(Math.abs(Math.log(camera.rim / camera.pose.rim)) < .45 && apart(camera.center(), middle(camera)) < 40, `${where}: not back`);
  }
});

test('dragging moves the whole picture with the pointer, and never away from the screen', () => {
  for (const screen of SOME) for (const place of MOMENTS) {
    for (const zoom of [1, 2, 5, 12, 60]) {
      const camera = view(screen, place), [x, y] = camera.toScreen(2.5, .75 * camera.moment), points = [mammals, human, beetles, bacteria, 0];
      while (camera.rim < camera.pose.rim * zoom) camera.zoom(1.03, x, y);
      const places = () => points.map(p => camera.toScreen(camera.angleOf(p), Math.min(tree.ring[p], camera.moment))), before = places();
      camera.move(30, -20);
      places().forEach((at, i) => {
        const [u, v] = before[i];
        if (u > -100 && u < camera.width + 100 && v > -100 && v < camera.height + 100) assert.ok(apart(at, [u + 30, v - 20]) < .6, `${screen} ${place} x${zoom} point ${i}`);
      });
    }
    for (const [dx, dy] of [[40, 0], [-40, 0], [0, 40], [0, -40], [30, 30]]) {
      const camera = view(screen, place), all = [camera.toScreen.bind(camera)];
      for (let i = 0; i < 200; i++) camera.pan(dx, dy);
      const seen = [.02, .3, .6, 1].some(share => all.some(at => Array.from({ length: 60 }, (_, i) => at(i / 10, share * camera.moment)).some(([x, y]) => x > 0 && x < camera.width && y > 0 && y < camera.height)));
      assert.ok(seen, `${screen} ${place} ${dx} ${dy}: the tree is gone`);
    }
  }
});

test('from the past tree to a group and back', () => {
  for (const screen of SOME) for (const place of MOMENTS) for (const p of [mammals, beetles, orchids]) {
    const camera = view(screen, place), where = `${screen} ${place} ${p}`;
    camera.flyTo(camera.viewOf(p));
    assert.equal(jumps(camera, 330, () => camera.flight && camera.fly(FRAME), 40), '', where);
    assert.ok(!camera.flight && camera.flat === 1 && camera.sight.lean === 0, where);
    camera.flyTo(camera.viewOfAll());
    assert.equal(jumps(camera, 330, () => camera.flight && camera.fly(FRAME), 40), '', `${where} back`);
    assert.ok(isHome(camera), `${where} back`);
  }
});

test('time can move while the map moves', () => {
  for (const screen of SOME) for (const [from, to] of [[1, .05], [.05, 1], [1, .5], [.86, .3], [.3, .9]]) {
    const where = `${screen} from ${from} to ${to}`;
    let camera = view(screen, from);
    assert.equal(jumps(camera, 330, passing(camera, to)), '', where);
    assert.ok(isHome(camera), where);
    camera = view(screen, from);
    camera.flyTo(camera.viewOf(mammals));
    assert.equal(jumps(camera, 330, passing(camera, to), 40), '', `${where}, to a group`);
    assert.equal(camera.flat, 1, where);
    camera.flyTo(camera.viewOfAll());
    assert.equal(jumps(camera, 330, passing(camera, from), 40), '', `${where}, from a group`);
    assert.ok(isHome(camera), `${where}, from a group`);
    // someone takes over in the middle of a flight
    for (const stop of [6, 20, 45]) {
      camera = view(screen, from);
      camera.flyTo(camera.viewOf(beetles));
      const on = passing(camera, from);
      assert.equal(jumps(camera, 200, i => {
        if (i === stop) {
          camera.flight = null;
          camera.pan(6, 4);
        }
        on();
      }, 40), '', `${where}, stopped at ${stop}`);
      assert.equal(camera.flat % 1, 0, where);
    }
  }
});

test('a trip into the past and back leaves a part of the map as it was', () => {
  for (const screen of SOME) for (const zoom of [2.2, 6, 40]) {
    const camera = view(screen), values = () => [camera.rim, camera.depth, ...camera.center()];
    while (camera.rim < camera.pose.rim * zoom) camera.zoom(1.03, camera.width * .5, camera.height * .4);
    const before = values();
    assert.equal(jumps(camera, 300, passing(camera, .4)), '', `${screen} x${zoom}`);
    assert.equal(jumps(camera, 400, passing(camera, 1)), '', `${screen} x${zoom} back`);
    camera.travel(1);
    values().forEach((v, i) => assert.ok(Math.abs(v - before[i]) < 1 + Math.abs(before[i]) * .002, `${screen} x${zoom}: ${values()} instead of ${before}`));
  }
});
