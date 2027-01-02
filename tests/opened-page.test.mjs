// What was opened stands out from the rest of the tree until its page is closed, and its name brings the map back to it. Needs Playwright, like page.test.mjs.
// Run with: node --test tests/opened-page.test.mjs
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { standIn } from './helpers/services.mjs';
import { ALWAYS_IN, chromium, launch, serve } from './helpers/website.mjs';

const options = { skip: chromium ? false : 'Playwright is not installed' };
const COMPUTER = { viewport: { width: 1280, height: 800 } }, PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const PATH = '#trail [data-center]', TITLE = '#panel h2 [data-center]', CARD = '#group h2 [data-center]';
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

/** Nothing moves, everything is loaded, and the light has settled. */
async function still() {
  await page.waitForFunction(() => {
    const { app } = window.tree ?? {}, { map, crossing } = app?.viruses ?? {};
    return app?.ready && !app.locked && !app.camera.flight && !app.growth && !app.input.glide && !app.tree.active && !map?.camera.flight && !crossing && !document.body.classList.contains('busy');
  });
  await page.waitForTimeout(450);
  await page.waitForFunction(() => !tree.app.tree.active);
}
async function visit(address, { screen = COMPUTER, motion = false } = {}) {
  await page?.context().close();
  page = await (await browser.newContext({ ...screen, reducedMotion: motion ? 'no-preference' : 'reduce' })).newPage();
  page.setDefaultTimeout(20000);
  await standIn(page);
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => r.status() >= 400 && r.url().startsWith(site.home) && problems.push(`${r.status()} ${r.url()}`));
  await page.goto(site.home + address);
  await still();
  if (address) await page.waitForFunction(() => document.title !== 'Tree of Life');
  await still();
}
async function read() {
  if (!await page.isVisible('#read')) await page.click('#open-facts');
  await page.click('#read');
  await still();
}
const shown = () => page.evaluate(() => {
  const { app } = tree, { tree: data, names, camera } = app, title = p => (p > 0 ? names.title(p) : p === 0 ? 'All' : '');
  return { subject: title(app.subject || -1), here: title(app.here), page: app.panelOn ? title(app.page.p) : '', dim: +app.scene.dim.toFixed(3), at: [camera.angle, camera.ring, Math.log2(camera.rim)].map(v => +v.toFixed(2)), lit: app.marked.map(p => title(p)), focus: document.activeElement.closest('#trail, #panel h2, #group h2')?.textContent ?? '', number: data.number[app.here] };
});
/** The visitor moves the map, and comes closer to it or goes away from it. */
async function wander(zoom = 1.15, x = 260, y = 170) {
  await page.evaluate(([zoom, x, y]) => {
    const { camera } = tree.app;
    camera.zoom(zoom, camera.width / 3, camera.height / 2);
    camera.pan(x, y);
  }, [zoom, x, y]);
  await still();
}
/** How much a name on the map can be seen, from 0 to 1. Undefined if it is not there. */
const seen = name => page.evaluate(name => {
  const label = [...document.querySelectorAll('.label.on')].find(e => e.querySelector('b')?.textContent === name);
  return label && +(+getComputedStyle(label).opacity).toFixed(2);
}, name);

/** How bright the lines are at the rim: of the organisms in this group, and of all others. The same places each time. */
async function light(group) {
  const places = await page.evaluate(group => {
    const { camera, scene, tree: data } = tree.app, out = [], from = data.rim[group], to = from + data.tips[group], { free } = camera;
    // On a slow computer the page draws with fewer dots after a while, and its lines look darker then. Here every picture has all dots.
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    scene.painter.resize(camera.width, camera.height, 1);
    for (let tip = 0; tip < data.meta.tips; tip += Math.ceil(data.tips[group] / 90)) {
      for (const ring of [.97, .94, .91]) {
        const [x, y] = camera.toScreen((tip + .5) * camera.tipAngle, ring);
        if (x > free[0] + 10 && x < free[1] - 10 && y > free[2] + 10 && y < free[3] - 10) out.push([x, y, tip >= from && tip < to]);
      }
    }
    return out;
  }, group), cover = await page.addStyleTag({ content: 'body > :not(#sky) { opacity: 0 !important; transition: none !important; }' });
  await page.waitForTimeout(200);
  const picture = (await page.screenshot({ scale: 'css' })).toString('base64');
  await cover.evaluate(style => style.remove());
  return page.evaluate(async ([picture, places]) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(picture), c => c.charCodeAt(0))])), context = new OffscreenCanvas(image.width, image.height).getContext('2d');
    context.drawImage(image, 0, 0);
    const mean = inside => {
      const all = places.filter(at => at[2] === inside).map(([x, y]) => Math.max(...context.getImageData(Math.round(x) - 1, Math.round(y) - 1, 3, 3).data.filter((_, i) => i % 4 < 3)));
      return all.reduce((a, b) => a + b, 0) / all.length;
    };
    return { inside: mean(true), outside: mean(false), places: places.length };
  }, [picture, places]);
}

test('a click on a group keeps it bright and darkens the rest, but the neighbors can still be seen', options, async () => {
  await visit('#Opisthokonta');
  await page.locator('.label.on', { hasText: /^Fungi/ }).locator('.text').click();
  await still();
  const fungi = await page.evaluate(() => tree.app.open), opened = await shown(), lit = await light(fungi);
  assert.deepEqual([opened.subject, opened.here, opened.dim], ['Fungi', 'Fungi', .35]);
  assert.equal(await seen('Brewer\'s yeast'), 1);
  const aside = await page.$$eval('.label.on.aside', list => list.map(e => [e.label.number, +(+getComputedStyle(e).opacity).toFixed(2)])), [from, to] = await page.evaluate(p => [tree.app.tree.number[p], tree.app.tree.number[p] + tree.app.tree.size[p]], fungi);
  assert.ok(aside.length && aside.every(([number, opacity]) => opacity === .55 && (number < from || number >= to)), `names around it step back too: ${aside}`);
  await page.keyboard.press('Escape');
  await still();
  const all = await light(fungi);
  assert.ok(all.places > 60, `${all.places} places`);
  assert.ok(Math.abs(lit.inside / all.inside - 1) < .03, `the group is as bright as ever: ${lit.inside} ${all.inside}`);
  assert.ok(lit.outside < all.outside * .65 && lit.outside > all.outside * .2, `the rest is darker and still there: ${lit.outside} ${all.outside}`);
  assert.deepEqual([(await shown()).dim, await page.locator('.label.on.aside').count()], [1, 0]);
});

test('it lasts until the page is closed, wherever the map goes', options, async () => {
  await visit('#Fungi');
  await read();
  for (const zoom of [1.5, .2, .1]) {
    await wander(zoom, 40, 40);
    assert.deepEqual([(await shown()).subject, (await shown()).dim], ['Fungi', .35]);
  }
  await page.click('#panel .close');
  await still();
  assert.deepEqual([(await shown()).subject, (await shown()).dim], ['', 1]);
  // with only the small card, it ends when the visitor leaves the group
  await visit('#Fungi');
  await wander(3, 0, 0);
  assert.equal((await shown()).dim, .35, 'inside');
  await wander(.05, 0, 0);
  assert.deepEqual([(await shown()).subject, (await shown()).dim], ['', 1], 'far out');
  await visit('#Fungi');
  await wander(1, 300, 0);
  assert.equal((await shown()).dim, .35, 'a part of it is still on the screen');
  for (let i = 0; i < 5; i++) await wander(1, 500, 0);
  assert.deepEqual([(await shown()).subject, (await shown()).dim, (await shown()).here], ['', 1, 'Fungi'], 'it is not on the screen any more, but the path still leads back to it');
  await page.click(PATH);
  await still();
  assert.equal((await shown()).dim, .35);
  // a group of a few organisms is never larger than the screen, and its relatives are beside it
  await visit('#Loxodonta');
  for (const zoom of [1.4, 1.4, 1.4]) {
    await wander(zoom, 0, 0);
    assert.equal((await shown()).dim, .35, 'closer to a small group');
  }
});

test('an organism stands out with its line, and a group that looks like a line from far away does too', options, async () => {
  await visit('#Panthera_leo');
  const lion = await shown();
  assert.deepEqual([lion.subject, lion.page, lion.dim, lion.lit], ['Lion', 'Lion', .35, ['Lion']]);
  assert.deepEqual([await seen('Lion'), await seen('Jaguar')], [1, .55]);
  await visit('#Felidae');
  await read();
  assert.deepEqual((await shown()).lit, [], 'all of its branches are bright, so none is marked');
  await page.click('#whole');
  await still();
  assert.deepEqual([(await shown()).subject, (await shown()).dim], ['', 1], 'the button for the whole tree closes the page');
  await visit('#Felidae');
  await read();
  await wander(1e-4, 0, 0);
  assert.deepEqual([(await shown()).subject, (await shown()).lit, (await shown()).dim], ['Cat family', ['Cat family'], .35]);
});

test('traces, tours and the viruses keep their own light', options, async () => {
  const lights = async address => {
    await page.evaluate(address => { location.hash = address; }, address);
    await page.waitForTimeout(200);
    await still();
    return page.evaluate(() => [tree.app.subject, +tree.app.scene.dim.toFixed(2), [...tree.app.scene.bright.values()]]);
  };
  await visit('#Fungi');
  assert.deepEqual(await lights('#trace/Homo_sapiens.o770315/Panthera_leo.o563151'), [0, .07, [1, 1]], 'both have subspecies');
  assert.deepEqual(await lights('#trace/Mammalia/Panthera_leo.o563151'), [0, .07, [.3, .3]], 'all branches of a large group are fainter in a trace');
  await page.keyboard.press('Escape');
  await still();
  assert.deepEqual([(await shown()).subject, (await shown()).dim], ['', 1], 'nothing stays dark after a trace');
  await lights('#Fungi');
  assert.equal((await shown()).dim, .35);
  assert.deepEqual((await lights('#tour/fish/2')).slice(0, 2), [0, .07]);
  await lights('#Fungi');
  await lights('#viruses');
  assert.equal(await page.evaluate(() => tree.app.subject), 0);
});

test('the light moves gently, and at once for whoever wants less motion', options, async () => {
  await visit('', { motion: true });
  await page.click('#begin');
  await still();
  const way = () => page.evaluate(async () => {
    const { scene } = tree.app, seen = [], frame = () => new Promise(requestAnimationFrame);
    for (let i = 0; i < 400 && (i < 5 || Math.abs(scene.dim - (tree.app.subject ? .35 : 1)) > .001); i++) {
      await frame();
      seen.push(scene.dim);
    }
    return seen;
  });
  await page.evaluate(() => { location.hash = '#Fungi'; });
  await page.waitForFunction(() => tree.app.subject);
  const down = await way();
  assert.ok(down.every((v, i) => !i || v <= down[i - 1]) && down.filter(v => v > .36 && v < .99).length > 3 && down.at(-1) === .35, `${down}`);
  await still();
  await page.keyboard.press('Escape');
  const up = await way();
  assert.ok(up.every((v, i) => !i || v >= up[i - 1]) && up.filter(v => v > .36 && v < .99).length > 3 && up.at(-1) === 1, `${up}`);
});

test('the last name in the path, the card and the title of the page bring the map back', options, async () => {
  await visit('#Fungi');
  const home = (await shown()).at;
  assert.equal(await page.textContent(PATH), 'Fungi');
  for (const button of [PATH, CARD]) {
    if (button === CARD && !await page.isVisible(CARD)) await page.click('#open-facts');
    await wander();
    assert.notDeepEqual((await shown()).at, home);
    await page.click(button);
    await still();
    assert.deepEqual((await shown()).at, home, button);
  }
  await read();
  const beside = (await shown()).at;
  await page.evaluate(() => {
    document.querySelector('#panel').scrollTop = 120;
    document.querySelector('#panel .page').dataset.same = 'yes';
  });
  for (const [button, zoom] of [[PATH, 1.15], [TITLE, 1.15], [TITLE, .05], [TITLE, 30]]) {
    await wander(zoom);
    assert.notDeepEqual((await shown()).at, beside);
    await page.evaluate(button => document.querySelector(button).click(), button);
    await still();
    assert.deepEqual((await shown()).at, beside, `${button} ${zoom}`);
    assert.deepEqual(await page.evaluate(() => [document.querySelector('#panel').scrollTop, document.querySelector('#panel .page')?.dataset.same]), [120, 'yes'], 'the reader keeps the place in the page');
  }
  assert.equal((await shown()).dim, .35);
});

test('the sign moves only the map: a page of something else, a trace and a tour stay open', options, async () => {
  await visit('#Panthera_leo');
  const start = await shown();
  await wander(.02, 0, 0);
  const far = await shown();
  assert.ok(far.page === 'Lion' && far.here !== start.here, far.here);
  await page.click(PATH);
  await still();
  const back = await shown();
  assert.deepEqual([back.page, back.here, back.subject, back.lit], ['Lion', far.here, 'Lion', ['Lion']]);
  await page.click(TITLE);
  await still();
  assert.deepEqual((await shown()).at, start.at);
  for (const [address, state] of [['#trace/Homo_sapiens.o770315/Panthera_leo.o563151', 'tracing'], ['#tour/fish/2', 'touring']]) {
    await visit(address);
    const { at } = await shown();
    await wander(1.1, 60, 40);
    await page.click(PATH);
    await still();
    assert.deepEqual((await shown()).at, at, address);
    assert.ok(await page.evaluate(state => tree.app[state], state), `${state} goes on`);
  }
});

test('with the keyboard too, and the focus stays on the name', options, async () => {
  await visit('#Fungi', { motion: true });
  const home = (await shown()).at;
  await page.focus('#trail button');
  for (let i = 0; i < 9 && (await shown()).focus !== '' && !await page.evaluate(() => 'center' in document.activeElement.dataset); i++) await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(() => document.activeElement.ariaCurrent === 'true' && document.activeElement.matches('#trail :focus-visible')), 'the last name can be reached with the Tab key, and one sees it');
  for (const key of ['Enter', 'Space']) {
    await wander();
    await page.keyboard.press(key);
    await page.waitForFunction(() => tree.app.camera.flight);
    await still();
    assert.deepEqual((await shown()).at, home, key);
    assert.ok(await page.evaluate(() => document.activeElement.matches('#trail [data-center]')), `the focus is still there after ${key}`);
  }
});

test('with a finger: in the path, and with an open page on its title, which also pulls a tall page down', options, async () => {
  await visit('#Fungi', { screen: PHONE });
  const home = (await shown()).at, size = selector => page.locator(selector).boundingBox();
  await wander(1.1, 60, 40);
  const { width, height } = await size(PATH);
  assert.ok(width >= 40 && height >= 40, `${width} x ${height}`);
  await page.tap(PATH);
  await still();
  assert.deepEqual((await shown()).at, home);
  await page.evaluate(() => document.querySelector('#read').click());
  await still();
  const above = (await shown()).at, title = await size(TITLE);
  assert.ok(!await page.isVisible('#trail') && title.width >= 40 && title.height >= 40, `${title.width} x ${title.height}`);
  await page.click('#panel [data-grab]');
  await still();
  await wander(1.1, 60, 40);
  const tall = (await size('#panel')).y;
  await page.tap(TITLE);
  await still();
  await page.waitForTimeout(300);
  assert.deepEqual((await shown()).at, above);
  assert.ok((await size('#panel')).y > tall + 200, 'the map is not hidden behind the page');
});

test('it is the same on the map of the viruses', options, async () => {
  const at = () => page.evaluate(() => { const { x, y, k } = tree.app.viruses.map.camera; return [x, y, k].map(v => +v.toFixed(1)); });
  const away = async () => {
    await page.evaluate(() => {
      const { camera } = tree.app.viruses.map;
      Object.assign(camera, { x: camera.x + 30 / camera.k, y: camera.y + 40 / camera.k });
      tree.app.viruses.map.changed = true;
    });
    await still();
  };
  await visit('#viruses/Mononegavirales');
  const home = await at();
  await away();
  assert.notDeepEqual(await at(), home);
  await page.click(PATH);
  await still();
  assert.deepEqual(await at(), home);
  await visit('#virus/Lyssavirus_rabies');
  const beside = await at();
  await away();
  await page.click(TITLE);
  await still();
  assert.deepEqual(await at(), beside);
  assert.ok(await page.evaluate(() => tree.app.panelOn && tree.app.viruses.on));
  // its hosts on the tree, with its page open
  await visit('#virus/Lyssavirus_rabies/hosts');
  await page.click('#badge button, #badge');
  await still();
  const hosts = (await shown()).at;
  await wander(1.2, 50, 30);
  await page.click(TITLE);
  await still();
  assert.deepEqual((await shown()).at, hosts);
  assert.ok(await page.evaluate(() => tree.app.hosting && !tree.app.viruses.on));
});

test('what is still loading does not open after the map was brought back', options, async () => {
  await visit('#Panthera_leo');
  await wander(.02, 0, 0);
  const held = [], far = await shown();
  await page.route('**/data/tree/**', route => held.push(route));
  await page.evaluate(() => { location.hash = '#Solanum_lycopersicum'; });
  for (let i = 0; i < 100 && !held.length; i++) await page.waitForTimeout(100);
  await page.click(PATH);
  await page.unroute('**/data/tree/**');
  assert.ok(held.length, 'it had to load');
  await Promise.all(held.map(route => route.continue()));
  await still();
  const back = await shown();
  assert.deepEqual([back.page, back.here], ['Lion', far.here]);
});

test('no sign lies under another button, and on a narrow window the keyboard stays where the card was', options, async () => {
  const hidden = () => page.evaluate(() => [['#group h2 svg', '#fold-facts'], ['#panel h2 svg', '#panel .close']].some(pair => {
    const [a, b] = pair.map(selector => document.querySelector(selector)?.getBoundingClientRect());
    return a?.width && b?.width && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }));
  for (const [screen, address] of [[COMPUTER, '#Cyanobacteria'], [PHONE, '#Peptostreptococcaceae'], [{ viewport: { width: 320, height: 568 } }, '#Dipnotetrapodomorpha']]) {
    await visit(address, { screen });
    if (await page.isVisible('#open-facts')) await page.click('#open-facts');
    assert.ok(!await hidden(), `card, ${address}`);
    if (screen.viewport.width === 320) {
      await page.focus(CARD);
      await page.keyboard.press('Enter');
      await still();
      assert.equal(await page.evaluate(() => document.activeElement.id), 'open-facts');
      await page.click('#open-facts');
    }
    await page.click('#read');
    await still();
    await page.evaluate(() => { document.querySelector('#panel [data-part=shots]').hidden = true; });
    assert.ok(!await hidden(), `page, ${address}`);
  }
});

test('no errors and no missing files', options, () => assert.deepEqual(problems, []));
