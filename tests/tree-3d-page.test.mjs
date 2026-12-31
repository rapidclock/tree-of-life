// Uses the tree seen from the side in a real browser. Needs Playwright, like page.test.mjs. Run with: node --test tests/tree-3d-page.test.mjs
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { standIn } from './helpers/services.mjs';
import { ALWAYS_IN, chromium, launch, serve } from './helpers/website.mjs';

const options = { skip: chromium ? false : 'Playwright is not installed' };
let browser, page, site;
const problems = [];

before(async () => {
  if (options.skip) return;
  [site, browser] = await Promise.all([serve({ '/js/account.js': ALWAYS_IN }), launch()]);
});
after(async () => {
  await browser?.close();
  site?.close();
});

const ready = () => page.waitForFunction(() => window.tree?.app.ready && !tree.app.locked);
const still = () => page.waitForFunction(() => window.tree?.app.ready && !tree.app.locked && !tree.app.camera.flight && !tree.app.growth && !tree.app.input.glide && !tree.app.tree.active && !document.body.classList.contains('busy') && tree.app.settled);
async function visit(address = '', { reducedMotion = 'reduce', viewport = { width: 1000, height: 640 } } = {}) {
  await page?.context().close();
  page = await (await browser.newContext({ viewport, reducedMotion })).newPage();
  await standIn(page);
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => r.status() >= 400 && r.url().startsWith(site.home) && problems.push(`${r.status()} ${r.url()}`));
  await page.goto(site.home + address);
  await ready();
}
/** Moves the timeline to an age in millions of years. */
async function goBack(age) {
  await page.evaluate(age => tree.app.timeline.set(tree.app.tree.scale.place(age), 9), age);
  await page.waitForFunction(age => Math.abs(tree.app.now - tree.app.tree.scale.place(age)) < .001, age);
  await still();
}
const look = () => page.evaluate(() => {
  const { camera, now, scene } = tree.app, { pose, sight: { lean, whole }, rim, depth, tilt, cover } = camera;
  return { lean, whole, now, cover, lines: scene.count, size: rim / pose.rim, rim, depth, tilt, center: camera.center(), home: Math.hypot(camera.center()[0] - pose.x, camera.center()[1] - pose.y) };
});
/** A line that no name and no button covers, and that is the one found there: [point, x, y, the ring of that place]. The pointer is always on a whole pixel. */
const lineOf = (least, most) => page.evaluate(([least, most]) => {
  const { scene, camera, tree: data, ring } = tree.app, now = Math.min(1, ring);
  for (let i = 0; i < scene.count; i++) {
    const p = scene.drawn[i], from = data.ring[data.parent[p]], to = Math.min(now, data.ring[p]);
    if (scene.widths[i] < least || scene.widths[i] > most || !(to > from) || !data.kids[p]) continue;
    for (const k of [.5, .6, .7, .4]) {
      const at = from + (to - from) * k, [x, y] = scene.placeAt(p, at), pointer = [Math.round(x), Math.round(y)];
      if (x > 100 && x < camera.width - 190 && y > 80 && y < camera.height - 130 && ['stage', 'shade', 'labels'].includes(document.elementFromPoint(...pointer)?.id) && scene.pick(...pointer, 12, ring) === p) return [p, x, y, at];
    }
  }
  return null;
}, [least, most]);

test('on the opening page, the tree grows from one stem and then turns slowly', options, async () => {
  await visit('', { reducedMotion: 'no-preference', viewport: { width: 800, height: 520 } });
  const first = await look();
  assert.ok(first.now < .6 && first.lean > .9 && first.cover === 1, JSON.stringify(first));
  if (first.now < .1) assert.ok(first.lines < 10, `${first.lines} lines`);
  await page.waitForFunction(() => tree.app.now > .999);
  const grown = await look();
  assert.ok(grown.lines > 1000 && Math.abs(grown.lean - .68) < .01 && grown.home < 1, JSON.stringify(grown));
  await page.waitForFunction(tilt => tree.app.camera.tilt > tilt + .002, grown.tilt);
  await page.waitForFunction(() => document.querySelectorAll('.label.on').length > 10);

  // then it is seen from above
  await page.click('#begin');
  await page.waitForFunction(() => !tree.app.camera.flight && !tree.app.camera.cover);
  const map = await look();
  assert.ok(map.lean === 0 && map.tilt === 0 && map.home < 1 && Math.abs(map.size - 1) < 1e-6, JSON.stringify(map));
});

test('who asks for less motion sees the grown tree at once, and it does not turn', options, async () => {
  await visit();
  const first = await look();
  assert.ok(first.now >= 1 && Math.abs(first.lean - .68) < .01, JSON.stringify(first));
  await page.waitForTimeout(400);
  assert.equal((await look()).tilt, first.tilt);
});

test('going back in time shows the tree from the side, and today it is the round map again', options, async () => {
  await visit();
  await page.click('#begin');
  await still();
  const today = await look(), colors = () => page.evaluate(() => JSON.stringify(tree.app.sky.colors)), blue = await colors();
  assert.equal(today.lean, 0);
  await page.focus('#timeline');
  for (let i = 0; i < 6; i++) await page.keyboard.press('PageDown');
  await page.waitForFunction(() => document.body.classList.contains('past') && tree.app.camera.sight.lean > .3);
  await goBack(252);
  const then = await look();
  assert.ok(then.lean > .9 && then.whole === 1 && then.home < 1 && then.lines > 500 && then.lines < today.lines, JSON.stringify(then));
  assert.notEqual(await colors(), blue);

  // every name stands at its place on the tree
  const far = await page.evaluate(() => [...document.querySelectorAll('.label.on.node')].map(({ label, style }) => {
    const { camera, tree: data } = tree.app, [x, y] = camera.toScreen(camera.angleOf(label.p), data.ring[label.p]), [, u, v] = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(style.transform);
    return Math.hypot(x - u, y - v);
  }));
  assert.ok(far.length > 3 && far.every(d => d < 1), far.join());

  await page.click('#today');
  await page.waitForFunction(() => tree.app.now > .9999 && !document.body.classList.contains('past'));
  await still();
  const again = await look();
  for (const key of ['lean', 'rim', 'depth', 'tilt', 'home']) assert.ok(Math.abs(again[key] - today[key]) < .01, `${key}: ${again[key]} instead of ${today[key]}`);
});

test('branches can be pointed at and opened from the side, and the way back leads to the same moment', options, async () => {
  await visit();
  await page.click('#begin');
  await still();
  await goBack(252);
  const [p, ...on] = await lineOf(150, 1e9), [x, y] = on.map(Math.round), name = await page.evaluate(p => tree.app.names.title(p), p);
  await page.mouse.move(x, y);
  await page.waitForFunction(p => tree.app.hovered === p, p);
  assert.ok((await page.textContent('#tip')).includes(name));
  await page.mouse.click(x, y);
  await page.waitForFunction(p => tree.app.open === p, p);
  await still();
  const group = await look();
  assert.ok(group.lean === 0 && group.whole === 0 && Math.abs(await page.evaluate(() => tree.app.tree.scale.age(tree.app.now)) - 252) < 1, JSON.stringify(group));
  await page.click('#whole');
  await still();
  const back = await look();
  assert.ok(back.lean > .9 && back.home < 1 && Math.abs(back.size - 1) < 1e-6, JSON.stringify(back));

  // names can be clicked as well
  const known = await page.evaluate(() => {
    const names = [...document.querySelectorAll('.label.on.node')], name = names.find(e => e.querySelector('b').textContent === 'Animals') || names[0], { left, top, width, height } = name.querySelector('.text').getBoundingClientRect();
    return { number: name.label.number, x: left + width / 2, y: top + height / 3 };
  });
  await page.mouse.click(known.x, known.y);
  await page.waitForFunction(number => tree.app.tree.number[tree.app.open] === number, known.number);
});

test('from the side, dragging moves the tree with the pointer and scrolling zooms in on what is under it', options, async () => {
  await visit();
  await page.click('#begin');
  await still();
  await goBack(300);
  const place = (p, at) => page.evaluate(([p, at]) => tree.app.scene.placeAt(p, at), [p, at]);
  const [p, x, y, at] = await lineOf(60, 1e9);
  await page.mouse.move(600, 300);
  await page.mouse.down();
  await page.mouse.move(660, 340, { steps: 5 });
  await page.waitForTimeout(150);   // so that the tree does not go on when the pointer lets go
  await page.mouse.up();
  await still();
  const [u, v] = await place(p, at);
  assert.ok(Math.hypot(u - x - 60, v - y - 40) < 1, `${[u, v]} instead of ${[x + 60, y + 40]}`);
  await page.click('#whole');
  await still();

  const [q, ...on] = await lineOf(60, 1e9), [x1, y1] = on.map(Math.round), before = await look();
  await page.mouse.move(x1, y1);
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -120);
  await still();
  // the line may point at the eye here, so that places far apart on it are in the same spot. The one that the zoom has found has to stay
  const closer = await look(), [found, x2, y2] = await page.evaluate(() => [tree.app.aim.p, ...tree.app.scene.placeAt(tree.app.aim.p, tree.app.aim.ring)]);
  assert.ok(closer.size > 1.4 && closer.now === before.now && closer.lean > .5, JSON.stringify(closer));
  // the line was not exactly under the pointer. That little distance grows with everything else
  assert.ok(found === q && Math.hypot(x2 - x1, y2 - y1) < 2 * closer.size / before.size, `${found} at ${[x2, y2]} instead of ${q} at ${[x1, y1]}`);
  for (let i = 0; i < 25; i++) await page.mouse.wheel(0, -120);
  await still();
  assert.ok((await look()).lean === 0);                 // close by, a group is seen from above

  // scrolling over the timeline moves through time, and nothing else
  await page.click('#whole');
  await still();
  const { size } = await look(), bar = await page.locator('#timeline').boundingBox();
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 120);
  await page.waitForFunction(now => tree.app.now < now - .01, before.now);
  await still();
  assert.ok(Math.abs((await look()).size - size) < 1e-6);
});

test('lines are drawn where the names and the pointer expect them', options, async () => {
  await visit();
  await page.click('#begin');
  await still();
  for (const age of [1200, 252, 66]) {
    await goBack(age);
    const { on, off } = await page.evaluate(async () => {
      const { scene, camera, tree: data, ring } = tree.app, canvas = document.querySelector('#sky'), copy = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }).getContext('2d', { willReadFrequently: true });
      await new Promise(done => requestAnimationFrame(() => {               // right after the page has drawn
        copy.drawImage(canvas, 0, 0);
        done();
      }));
      const sharp = canvas.width / camera.width, { data: dots } = copy.getImageData(0, 0, canvas.width, canvas.height);
      const light = (x, y) => {     // the brightest of some pixels
        let most = 0;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
          const i = (Math.round(y * sharp + dy) * canvas.width + Math.round(x * sharp + dx)) * 4;
          most = Math.max(most, dots[i] + dots[i + 1] + dots[i + 2]);
        }
        return most;
      };
      const on = [], now = Math.min(1, ring), widest = [...Array(scene.count).keys()].sort((a, b) => scene.widths[b] - scene.widths[a]).slice(0, 400);
      for (const i of widest) {
        const p = scene.drawn[i], from = data.ring[data.parent[p]], to = Math.min(now, data.ring[p]);
        for (const k of [.2, .4, .6, .8]) {
          const at = from + (to - from) * k, [x, y] = scene.placeAt(p, at);
          if (to > from && camera.clear(scene.angleAt(p, at), at) > .9 && x > 0 && x < camera.width && y > 0 && y < camera.height) on.push(light(x, y));
        }
      }
      return { on, off: Array.from({ length: 400 }, (_, i) => light(60 + (i % 20) * 40, 80 + Math.floor(i / 20) * 25)).sort((a, b) => a - b)[200] };
    });
    assert.ok(on.length > 20 && on.filter(b => b > off + 150).length > on.length * .97, `${age}: ${on.filter(b => b <= off + 150).length} of ${on.length} places are dark, next to ${off}`);
  }
});

test('nothing went wrong in the browser', options, () => assert.deepEqual(problems, []));
