// How clearly the map shows how things are related, in the trace and in the tours. Needs Playwright, like page.test.mjs.
// Run with: node --test tests/relation-page.test.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { standIn } from './helpers/services.mjs';
import { ALWAYS_IN, chromium, launch, serve } from './helpers/website.mjs';

const options = { skip: chromium ? false : 'Playwright is not installed' };
const COMPUTER = { viewport: { width: 1022, height: 760 } }, PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const { tours } = JSON.parse(await readFile(new URL('../site/data/tours.json', import.meta.url)));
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

/** Nothing moves, everything is loaded, and the names have been placed since then. */
async function still(page) {
  await page.waitForFunction(() => window.tree?.app.ready && !tree.app.locked && !tree.app.camera.flight && !tree.app.growth && !tree.app.tree.active && !document.body.classList.contains('busy'));
  await page.waitForTimeout(400);
  await page.waitForFunction(() => !tree.app.tree.active);
}
async function open(address, screen = COMPUTER) {
  const page = await (await browser.newContext({ ...screen, reducedMotion: 'reduce' })).newPage();
  await standIn(page);
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => r.status() >= 400 && r.url().startsWith(site.home) && problems.push(`${r.status()} ${r.url()}`));
  await page.goto(site.home + address);
  await still(page);
  return page;
}
async function visit(...where) {
  await page?.context().close();
  page = await open(...where);
}

/** How bright the map is at these places on the screen, from 0 to 255, without names and panels. In the order of the places. */
async function brightness(places) {
  const cover = await page.addStyleTag({ content: 'body > :not(#sky) { opacity: 0 !important; transition: none !important; }' });
  await page.waitForTimeout(200);
  const picture = (await page.screenshot({ scale: 'css' })).toString('base64');
  await cover.evaluate(style => style.remove());
  return page.evaluate(async ([picture, places]) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(picture), c => c.charCodeAt(0))])), context = new OffscreenCanvas(image.width, image.height).getContext('2d');
    context.drawImage(image, 0, 0);
    return places.map(([x, y]) => Math.max(...context.getImageData(Math.round(x) - 1, Math.round(y) - 1, 3, 3).data.filter((_, i) => i % 4 < 3)));
  }, [picture, places]);
}

/** Places on the lines from what is marked to where they meet, and in the middle of the lines of everything else. Only where nothing covers the map. */
const places = () => page.evaluate(() => {
  const { camera, marked, relation, scene, tree: data } = tree.app, { free } = camera, meet = Math.max(0, relation), way = new Set();
  for (const p of marked) for (let q = p; q > 0 && q !== meet; q = data.parent[q]) way.add(q);
  const place = (p, part) => {
    const from = data.ring[data.parent[p]], ring = from + (data.ring[p] - from) * part;
    return camera.toScreen(scene.angleAt(p, ring), ring);
  };
  const onMap = ([x, y]) => x > free[0] && x < free[1] - 6 && y > free[2] && y < free[3], inside = p => marked.some(m => data.rim[p] >= data.rim[m] && data.rim[p] < data.rim[m] + data.tips[m]);
  const lines = [...way].flatMap(p => [.1, .3, .5, .7, .9].map(part => place(p, part))), others = [...scene.drawn.slice(0, scene.count)].filter(p => !way.has(p) && !inside(p)).map(p => place(p, .5));
  return { lines: lines.filter(onMap), others: others.filter(onMap).filter(([x, y]) => !lines.some(([a, b]) => Math.hypot(a - x, b - y) < 14)) };
});
/** The value that this part of the list does not exceed. */
const upTo = (part, list) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * part)];

test('in a trace the lines in question are bright and the rest is dark, until it is closed', options, async () => {
  for (const address of ['#trace/Panthera_leo/Panthera_tigris', '#trace/Homo_sapiens/Gallus_gallus']) {
    await visit(address);
    const { lines, others } = await places(), [line, other] = [await brightness(lines), await brightness(others)];
    assert.ok(lines.length > 15 && others.length > 15, `${lines.length} and ${others.length} places`);
    assert.ok(Math.min(...line) > 200, `${address}: the lines have no gaps`);
    assert.ok(upTo(.5, other) < 60 && upTo(.8, other) < 110, `${address}: ${upTo(.5, other)}, ${upTo(.8, other)}`);
  }
  const names = () => page.$$eval('.label.on:not(.node, .selected, .change)', all => all.map(e => +getComputedStyle(e).opacity));
  assert.ok((await names()).length > 10 && (await names()).every(opacity => opacity <= .3), 'names of others are faint');

  await page.click('[data-trace-shut]');
  await page.waitForFunction(() => tree.app.scene.dim === 1);
  await page.waitForTimeout(600);
  assert.ok(upTo(.5, await brightness((await places()).others)) > 150, 'the rest is back');
  assert.ok((await names()).every(opacity => opacity === 1), 'and so are its names');
});

test('a stop of a tour darkens the rest most where it is about a relationship', options, async () => {
  const dims = [];
  for (const address of ['#tour/fish/1', '#tour/life/16', '#tour/life/21', '#tour/life/1', '#tour/dna/1']) {
    await visit(address);
    dims.push(await page.evaluate(() => tree.app.scene.dim));
  }
  assert.ok(dims[0] <= .1 && dims[1] > dims[0] && dims[2] > dims[1] && dims[3] === 1, dims.join(', '));
  // the last one lights up two organisms, but it is about all life, so the split between the two is not marked
  assert.equal(dims[4], dims[2]);
  assert.deepEqual(await page.evaluate(() => [tree.app.marked.length, tree.app.relation, tree.app.meetings.length]), [2, -1, 0]);
});

/** What is wrong with the names of splits: [name, problem]. */
const complaints = page => page.evaluate(() => {
  const { camera, relation, scene, tree: data } = tree.app, way = scene.way(), splits = [...scene.related].map(p => ({ p, at: camera.toScreen(camera.angleOf(p), data.ring[p]) })), found = [];
  const labels = [...document.querySelectorAll('.label.on.node')];
  for (const label of labels) {
    const { p, down } = label.label, box = label.querySelector('.text').getBoundingClientRect(), [x0, y0] = camera.toScreen(camera.angleOf(p), data.ring[p]), say = what => found.push(`${label.textContent} ${what}`);
    const away = ([x, y]) => Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
    if (box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight) say('is cut off');
    if (!scene.related.has(p)) say('is not on the lines');
    if (label.matches('.bare')) say('has no good place');
    else if (way.some(at => away(at) === 0)) say('covers a line');
    // right beside its own split a name may have others above and below it. Anywhere else no other split may be closer
    if (!label.matches('.meet')) for (const { at } of splits) if (Math.hypot(at[0] - x0, at[1] - y0) > 5 && (down || Math.abs(at[0] - x0) > box.width / 2 + 11) && away(at) < away([x0, y0])) say('is closer to another split');
  }
  if (!labels.some(label => label.label.p === relation)) found.push('The lines meet at a point without a name');
  return found;
});

test('names leave the lines open and stand at their own split, at every stop and in traces', options, async () => {
  const stops = tours.flatMap(tour => tour.stops.map((stop, i) => `#tour/${tour.id}/${i + 1}`).filter((_, i) => tour.stops[i].light?.length > 1 && !tour.stops[i].bright && (tour.through === 'tree' || tour.stops[i].split)));
  const traces = [['Homo_sapiens', 'Gallus_gallus'], ['Tyrannosaurus_rex', 'Gallus_gallus', 'Crocodylus_porosus'], ['Mammalia', 'Homo_sapiens'], ['Homo_sapiens', 'Tyrannosaurus_rex', 'Carcharodon_carcharias', 'Magnoliopsida', 'Bacteria']].map(names => `#trace/${names.join('/')}`);
  assert.ok(stops.length > 24);
  const wrong = [];
  await Promise.all([COMPUTER, PHONE].map(async screen => {
    const page = await open(stops[0], screen);
    for (const address of [...stops, ...traces]) {
      if (address !== stops[0]) await page.evaluate(address => {
        location.hash = address;
      }, address);
      await page.waitForFunction(address => {
        const { app } = tree, [, kind, id, stop] = address.match(/^#(\w+)\/([^/]+)\/?(\d*)/);
        return kind === 'tour' ? app.touring && app.guide.tour.id === id && app.guide.at === stop - 1 && app.relation >= 0 : app.tracing && app.trace && app.marked.length === address.split('/').length - 1;
      }, address);
      await still(page);
      if (screen === PHONE && address.startsWith('#trace')) {
        await page.evaluate(() => tree.app.sheets.trace.settle(false));       // half of the map is free then
        await still(page);
      }
      wrong.push(...(await complaints(page)).map(what => `${address}, ${screen.viewport.width} pixels: ${what}`));
    }
    await page.context().close();
  }));
  assert.deepEqual(wrong, []);
});

test('the line of an extinct organism is brighter where it has fossils', options, async () => {
  await visit('#tour/fish/5');
  const [before, during] = await page.evaluate(() => {
    const { camera, marked: [p], scene, tree: data } = tree.app, first = data.scale.ring(data.lives.get(p).first[0]), start = data.ring[data.parent[p]];
    return [start + (first - start) * .6, (first + data.end[p]) / 2].map(ring => camera.toScreen(scene.angleAt(p, ring), ring));
  });
  const [faint, bright] = await brightness([before, during]);
  assert.ok(faint > 60 && bright > faint * 1.3, `${faint}, then ${bright}`);
});

test('no errors and no missing files', options, () => assert.deepEqual(problems, []));
