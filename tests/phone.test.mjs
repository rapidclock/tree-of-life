// Uses the website with fingers, on an emulated phone. Needs Playwright, like page.test.mjs. Run with: node --test tests/phone.test.mjs
// An emulated phone has the screen size and the touch events of a real one, but it is still Chromium on a computer. Safari can differ.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { standIn } from './helpers/services.mjs';
import { ALWAYS_IN, chromium, devices, launch, serve } from './helpers/website.mjs';

const options = { skip: chromium ? false : 'Playwright is not installed' };
const UPRIGHT = { width: 390, height: 664 }, SIDEWAYS = { width: 750, height: 342 };
let browser, page, site, finger;
const problems = [];

before(async () => {
  if (options.skip) return;
  [site, browser] = await Promise.all([serve({ '/js/account.js': ALWAYS_IN }), launch()]);
});
after(async () => {
  await browser?.close();
  site?.close();
});

const wait = ms => page.waitForTimeout(ms), text = selector => page.textContent(selector), box = selector => page.locator(selector).boundingBox(), has = name => page.evaluate(name => document.body.classList.contains(name), name);
const still = () => page.waitForFunction(() => window.tree?.app.ready && !tree.app.locked && !tree.app.camera.flight && !tree.app.growth && !tree.app.input.glide && !tree.app.tree.active && !document.body.classList.contains('busy'));
const camera = () => page.evaluate(() => ({ rim: tree.app.camera.rim, angle: tree.app.camera.angle, ring: tree.app.camera.ring }));
/** Where the picture of the open organism is on the map. */
const marked = () => page.waitForSelector('.label.on.selected.face', { state: 'attached' }).then(e => e.evaluate(e => { const { x, y } = e.getBoundingClientRect(); return [x, y]; }));
const sheet = (id = '#panel') => page.$eval(id, e => ({ open: !e.hidden, top: Math.round(e.getBoundingClientRect().top), read: Math.round(e.scrollTop) }));

async function visit(address, { viewport = UPRIGHT, userAgent, at = site, inside = true } = {}) {
  await page?.context().close();
  const { defaultBrowserType, ...phone } = devices['iPhone 13'];
  const context = await browser.newContext({ ...phone, ...(userAgent && { userAgent }), viewport, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  page = await context.newPage();
  page.setDefaultTimeout(12000);
  await standIn(page);
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => r.status() >= 400 && r.url().startsWith(site.home) && problems.push(`${r.status()} ${r.url()}`));
  const cdp = await context.newCDPSession(page);
  finger = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  await page.goto(at.home + address);
  if (!inside) return;
  await still();
  if (address) await page.waitForFunction(() => document.title !== 'Tree of Life');
  await still();
}

/** Puts a finger down, moves it, and lifts it again. `hold`: it stops before it is lifted, so nothing is thrown. */
async function drag(from, to, { hold = 0, lift = true } = {}) {
  await finger('touchStart', from);
  for (let i = 1; i <= 8; i++) {
    await finger('touchMove', from.map((v, k) => v + (to[k] - v) * i / 8));
    await wait(16);
  }
  await wait(hold);
  if (lift) await finger('touchEnd');
  await wait(80);
}

/** Two quick taps. They are sent together, because this computer draws the map so slowly that waiting for each one takes longer than a double tap. */
const tapTwice = at => Promise.all([finger('touchStart', at), finger('touchEnd'), finger('touchStart', at), finger('touchEnd')]);

/** Parts of the page that stick out at the side, and buttons that are too small for a finger or lie over each other. */
const clumsy = () => page.evaluate(() => {
  const out = [], seen = [...document.querySelectorAll('header button, header form, #facts button, #zoom button, #panel .close, #trace .close, #tour .controls button, #hero button')].filter(e => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.getBoundingClientRect().width);
  if (document.documentElement.scrollWidth > innerWidth) out.push(`the page is ${document.documentElement.scrollWidth} wide`);
  const boxes = seen.map(e => [e.id || e.textContent || e.className, e.getBoundingClientRect(), e]);
  for (const [name, b, e] of boxes) {
    if (b.height < 40 || b.width < 36) out.push(`${name} is small: ${Math.round(b.width)} x ${Math.round(b.height)}`);
    if (b.left < 0 || b.right > innerWidth + .5 || b.top < 0 || (b.bottom > innerHeight + .5 && !e.closest('#facts, #panel, #trace'))) out.push(`${name} is outside`);
  }
  for (const [i, [name, a, e]] of boxes.entries()) {
    for (const [other, b, f] of boxes.slice(i + 1)) if (e.closest('header') && f.closest('header') && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(`${name} lies over ${other}`);
  }
  return out;
});

/** What lies over something else: buttons that a finger cannot reach everywhere, and words, boxes and rows of buttons in the same place. */
const piled = () => page.evaluate(() => {
  const seen = e => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.getBoundingClientRect().width > 0, out = [];
  for (const e of [...document.querySelectorAll('#zoom button, #pill button, #genomes button, #genomes input, #resume button, .sign')].filter(seen)) {
    const { left, top, width, height } = e.getBoundingClientRect();
    const over = [[.12, .5], [.5, .5], [.88, .5], [.5, .15], [.5, .85]].map(([x, y]) => document.elementFromPoint(left + width * x, top + height * y)).find(at => !e.contains(at));
    if (over !== undefined) out.push(`${e.id || e.ariaLabel || e.textContent} is under ${over?.closest('[id]').id}`);
  }
  const boxes = ['#search', '#trail', '#to-viruses', '#resume', '#timeline .knob b', '#moment', '#genomes', '#pill', '#zoom'].map(name => [name, document.querySelector(name)]).filter(([, e]) => seen(e)).map(([name, e]) => [name, e.getBoundingClientRect()]);
  for (const [i, [name, a]] of boxes.entries()) for (const [other, b] of boxes.slice(i + 1)) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) out.push(`${name} lies over ${other}`);
  return out;
});

test('every screen fits, on small and large phones, upright and on their side', options, async () => {
  for (const [width, height] of [[320, 480], [430, 820], [667, 320], [932, 370]]) {
    await visit('', { viewport: { width, height } });
    const name = `${width} x ${height}`;
    assert.deepEqual(await clumsy(), [], `opening page, ${name}`);
    const [head, title] = [await box('#search'), await box('#hero h1')];
    assert.ok(title.y > head.y + head.height, `the title is below the search, ${name}`);
    await page.tap('#begin');
    await still();
    assert.deepEqual(await clumsy(), [], `tree, ${name}`);
    for (const address of ['#Felidae.o563159', '#Panthera_leo.o563151', '#trace/Homo_sapiens.o770315/Panthera_leo.o563151', '#tour/fish/2']) {
      await page.evaluate(address => { location.hash = address; }, address);
      await page.waitForFunction(() => document.title !== 'Tree of Life');
      await wait(60);
      await still();
      assert.deepEqual(await clumsy(), [], `${address}, ${name}`);
      await page.evaluate(() => { document.title = 'Tree of Life'; });
    }
  }
});

test('fingers move and zoom the map', options, async () => {
  await visit('');
  await page.tap('#begin');
  await still();
  const start = await camera();
  await finger('touchStart', [160, 300]);
  await finger('touchStart', [160, 300], [240, 300]);
  for (let i = 1; i <= 8; i++) {
    await finger('touchMove', [160 - 10 * i, 300], [240 + 10 * i, 300]);
    await wait(16);
  }
  await finger('touchEnd');
  await still();
  const zoomed = await camera();
  assert.ok(zoomed.rim > start.rim * 2.5 && zoomed.rim < start.rim * 3.5, `three times as far apart: ${zoomed.rim / start.rim}`);
  assert.equal(await page.evaluate(() => location.hash), '', 'nothing was opened');
  await drag([200, 320], [250, 420], { hold: 120 });
  await still();
  assert.notDeepEqual(await camera(), zoomed);

  // two taps on an empty place zoom in. The browser itself must not zoom
  const empty = await page.evaluate(() => {
    tree.app.input.does.pick = () => -1;
    for (let y = 130; y < 500; y += 7) for (let x = 20; x < 330; x += 7) if (document.elementFromPoint(x, y)?.id === 'stage' || document.elementFromPoint(x, y)?.tagName === 'CANVAS') return [x, y];
    return null;
  });
  const before = await camera();
  await tapTwice(empty);
  await still();
  const twice = await camera();
  assert.ok(twice.rim > before.rim * 2 && twice.rim < before.rim * 3, `${twice.rim / before.rim}`);
  assert.equal(await page.evaluate(() => visualViewport.scale), 1);
});

test('a second tap does not disturb what the first one opened', options, async () => {
  await visit('#Felidae.o563159');
  const lion = page.locator('.label', { hasText: /^Lion$/ }).first(), b = await lion.boundingBox(), at = [b.x + b.width / 2, b.y + b.height / 2];
  await tapTwice(at);
  await page.waitForSelector('#panel h2:has-text("Lion")');
  await wait(400);
  assert.match(page.url(), /#Panthera_leo\.o563151$/);
});

test('the page of an organism is pulled up, read, pulled down and put away', options, async () => {
  await visit('#Panthera_leo.o563151');
  assert.deepEqual(await sheet(), { open: true, top: 305, read: 0 });
  const lion = await marked();
  assert.ok(lion[0] > 0 && lion[0] < 390 && lion[1] > 60 && lion[1] < 305, `the lion can be seen above it: ${lion}`);
  await drag([200, 560], [200, 340]);
  await wait(400);
  assert.deepEqual(await sheet(), { open: true, top: 60, read: 0 });
  await drag([200, 520], [200, 320]);
  await wait(700);
  assert.ok((await sheet()).read > 100 && (await sheet()).top === 60, 'now the text moves');
  await page.$eval('#panel', e => { e.scrollTop = 0; });
  await drag([200, 200], [200, 420], { hold: 120 });
  await wait(400);
  assert.equal((await sheet()).top, 305);
  await page.tap('#panel .grab');
  await wait(400);
  assert.equal((await sheet()).top, 60);
  await page.tap('#panel .grab');
  await wait(400);

  assert.match(await text('#panel .turn'), /1 of 2/);
  await drag([300, 380], [140, 384]);
  assert.match(await text('#panel .turn'), /2 of 2/);
  assert.equal((await sheet()).top, 305);

  await drag([195, 316], [195, 640], { hold: 120 });
  await wait(300);
  assert.equal((await sheet()).open, false);
  assert.equal(await page.evaluate(() => tree.app.selected), -1);
  // the next one starts halfway again
  await page.evaluate(() => { location.hash = '#Panthera_tigris.o42314'; });
  await page.waitForSelector('#panel h2:has-text("Tiger")');
  await still();
  assert.equal((await sheet()).top, 305);
});

test('the card of a group starts small and makes room when the map moves', options, async () => {
  await visit('#Felidae.o563159');
  assert.equal(await page.isVisible('#group'), false);
  await page.tap('#open-facts');
  assert.match(await text('#group'), /Cat family/);
  assert.equal(await page.isVisible('#group'), true);
  await drag([340, 200], [300, 240], { hold: 100 });
  assert.equal(await page.isVisible('#group'), false);
  await page.tap('#open-facts');
  await page.tap('#read');
  await page.waitForSelector('#panel h2:has-text("Cat family")');
  await still();
  assert.equal((await sheet()).top, 305);
});

test('names and dates come out while a finger is on the timeline', options, async () => {
  await visit('');
  await page.tap('#begin');
  await still();
  const { x, y, width } = await box('#timeline'), line = x + width - 17, seen = () => page.$eval('#timeline .period', e => getComputedStyle(e).opacity);
  assert.equal(await seen(), '0');
  assert.equal(await text('#timeline .knob b'), 'Today');
  await drag([line, y + 2], [line, y + 180], { lift: false });
  await wait(350);
  assert.equal(await seen(), '1');
  await finger('touchEnd');
  assert.match(await text('#moment b'), /million years ago/);
  assert.match(await text('#timeline .knob b'), /million/);
  await wait(1300);
  assert.equal(await seen(), '0');
  assert.ok(await has('past'));
  await page.tap('#today');
  await page.waitForFunction(() => !document.body.classList.contains('past'));
});

test('search, trace, favorites and the menu', options, async () => {
  await visit('');
  await page.tap('#begin');
  await page.tap('#question');
  await page.fill('#question', 'tetanus');
  await page.waitForFunction(() => tree.app.finder.asked === 'tetanus');
  assert.match(await page.innerText('#answers'), /^Tetanus is a disease caused by this bacterium\.\s+Clostridium tetani/);
  assert.equal(await page.evaluate(() => document.querySelector('#answers').scrollWidth <= document.querySelector('#answers').clientWidth), true, 'nothing sticks out at the side');
  await page.fill('#question', 'tiger');
  await page.waitForSelector('#answers [role=option]');
  const list = await box('#answers');
  assert.ok(list.x >= 0 && list.x + list.width <= 390 && list.y >= 55, JSON.stringify(list));
  await page.locator('#answers [role=option]', { hasText: 'Panthera tigris' }).first().tap();
  await page.waitForSelector('#panel h2:has-text("Tiger")');
  assert.equal(await page.evaluate(() => document.activeElement.id === 'question'), false, 'the keyboard goes away');
  await still();

  await page.tap('#panel [data-trace]');
  assert.equal(await text('#open-trace .count'), '1');
  assert.match(await text('#toast'), /^Now in your trace: Tiger\. Add another one/);
  await page.tap('#panel .close');
  const card = await box('#facts');
  assert.equal(Math.round(card.y + card.height), 594, 'the card of the group stands just above the menu');
  await page.evaluate(() => { location.hash = '#Panthera_leo.o563151'; });
  await page.waitForSelector('#panel h2:has-text("Lion")');
  await still();
  await page.tap('#panel [data-keep]');
  await page.waitForFunction(() => document.querySelector('#open-favorites .count').textContent === '1');
  await page.tap('#open-trace');
  await page.tap('#trace [data-pick-one]');
  assert.equal((await box('#picker')).height, 664);
  await page.tap('#pick-question');
  await page.fill('#pick-question', 'dodo');
  await page.locator('#pick-answers [role=option]', { hasText: 'Raphus cucullatus' }).first().tap();
  await page.waitForFunction(() => /dodo meet/i.test(document.querySelector('#meeting').textContent));
  assert.equal(await text('#open-trace .count'), '2');
  await page.tap('#trace [data-trace-shut]');
  assert.equal((await sheet('#trace')).open, false);

  for (const [button, card] of [['#open-favorites', '#favorites'], ['#open-tours', '#tours'], ['#open-about', '#about'], ['#open-account', '#account']]) {
    await page.tap(button);
    await page.waitForSelector(`${card} h2`);
    await wait(60);
    const b = await box(card);
    assert.ok(b.x === 0 && b.width === 390 && b.y >= 0 && Math.abs(b.y + b.height - 606) < 1.5, `${card} stands on the menu: ${JSON.stringify(b)}`);
    await page.locator(`${card} .close`).first().tap();
    assert.equal(await page.isVisible(card), false);
  }
});

test('the settings fit, and so does the box that asks before something is deleted, also above the keyboard', options, async () => {
  const guests = [...Array.from({ length: 9 }, (_, i) => `guest-${i}@example.com`), 'someone.with-a.rather.long.name@department.example.org'].map(email => ({ email, owner: false }));
  const owners = await serve({ '/js/account.js': ALWAYS_IN.replace('owner: false', 'owner: true').replace('readGuests = async () => []', `readGuests = async () => ${JSON.stringify(guests)}`) });
  /** What sticks out of `part`, is too small for a finger, or lies under something else. `seen`: how much of the page a keyboard leaves. */
  const wrong = (part, seen = 1e6) => page.evaluate(([part, seen]) => {
    const { left, right } = document.querySelector(part).getBoundingClientRect(), out = [];
    if (left < 0 || right > innerWidth) out.push(`${part} is too wide`);
    for (const e of document.querySelectorAll(`${part} :is(button, label, input, h1, h2, p, li, span, strong)`)) {
      const b = e.getBoundingClientRect(), what = e.textContent.trim() || e.id;
      if (b.width < 2) continue;
      if (b.left < left - .5 || b.right > right + .5) out.push(`${what} sticks out`);
      if (!e.matches('button, .button, input') || e.closest('[hidden]')) continue;
      if (b.height < 43.5 || b.width < 43.5) out.push(`${what} is small: ${b.width} x ${b.height}`);
      e.scrollIntoView({ block: 'nearest' });
      const c = e.getBoundingClientRect(), x = c.left + c.width / 2, y = c.top + c.height / 2;
      if (y > seen || !e.contains(document.elementFromPoint(x, y)) && !e.matches(':disabled')) out.push(`${what} cannot be reached`);
    }
    return out;
  }, [part, seen]);
  try {
    for (const [viewport, keyboard] of [[{ width: 320, height: 480 }, 216], [UPRIGHT, 290], [{ width: 667, height: 320 }, 160]]) {
      const size = `${viewport.width} x ${viewport.height}`, seen = viewport.height - keyboard;
      await visit('', { at: owners, viewport });
      await page.tap('#open-account');
      await page.tap('#account [data-act=settings]');
      await page.waitForSelector('#set-guests [data-guest]');
      assert.deepEqual(await wrong('#settings'), [], size);
      for (const opener of ['#set-guests li:last-child button', '#set-delete button']) {
        await page.tap(opener);
        assert.deepEqual(await wrong('#delete-box'), [], `${opener}, ${size}`);
        await page.tap('#delete-box [data-box=next]');
        // an emulated phone has no keyboard, so this says what screen.js would say
        await page.evaluate(seen => document.documentElement.style.setProperty('--seen', `${seen}px`), seen);
        assert.deepEqual(await wrong('#delete-box', seen), [], `${opener}, last step, ${size}`);
        await page.tap('#delete-box > :last-child [data-box=keep]');
        await page.evaluate(() => document.documentElement.style.removeProperty('--seen'));
      }
    }
  } finally {
    owners.close();
  }
});

test('the map lights up where a genome has been read, and a finger moves the years', options, async () => {
  /** What the box covers, and whether the finger can reach the slider everywhere. */
  const wrong = () => page.evaluate(() => {
    const own = document.querySelector('#genomes').getBoundingClientRect(), slider = document.querySelector('#years input').getBoundingClientRect(), out = [];
    if (own.left < 0 || own.right > innerWidth || own.top < 0 || own.bottom > innerHeight) out.push('the box is outside');
    if (slider.height < 40) out.push(`the slider is ${slider.height} high`);
    for (const selector of ['header', '#menu', '#timeline .knob', '#zoom']) {
      const b = [...document.querySelectorAll(selector)].filter(e => e.checkVisibility()).map(e => e.getBoundingClientRect()).find(b => b.width && own.left < b.right - 1 && b.left < own.right - 1 && own.top < b.bottom - 1 && b.top < own.bottom - 1);
      if (b) out.push(`the box lies over ${selector}`);
    }
    for (const part of [.03, .5, .97]) if (document.elementFromPoint(slider.left + slider.width * part, slider.top + slider.height / 2)?.id !== document.querySelector('#years input').id) out.push(`the slider is covered at ${part}`);
    return out;
  });
  for (const viewport of [{ width: 320, height: 480 }, { width: 667, height: 320 }, UPRIGHT]) {
    await visit('', { viewport });
    await page.tap('#begin');
    await still();
    await page.tap('#light-up');
    await page.waitForSelector('#genomes:not([hidden])');
    await still();
    assert.deepEqual([...await clumsy(), ...await wrong()], [], `${viewport.width} x ${viewport.height}`);
  }

  const { x, y, width, height } = await box('#years input'), before = await camera(), year = () => page.evaluate(() => tree.app.scene.genomes.year), last = await year();
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  assert.ok(Math.abs(await year() - (1995 + last) / 2) <= 1, `half of the way: ${await year()}`);
  assert.deepEqual(await camera(), before, 'the map stays where it is');
  await page.tap('#genomes .close');
  assert.deepEqual([await page.isVisible('#genomes'), await has('lit-up')], [false, false]);

  // from the card of a group, which makes room
  await page.evaluate(() => { location.hash = '#Felidae.o563159'; });
  await page.waitForFunction(() => /Cat family/.test(document.querySelector('#here').textContent));
  await still();
  await page.tap('#open-facts');
  await page.tap('#group [data-genomes]');
  assert.deepEqual([await page.isVisible('#group'), await page.isVisible('#genomes')], [false, true]);
  await page.waitForFunction(() => /^Cat family: \d+ of \d+ living species\.$/.test(document.querySelector('#genomes .count').textContent));

  // in the past, the button "Back to today" needs the place, and the box has only room for its numbers
  const line = await box('#timeline');
  await drag([line.x + line.width - 17, line.y + 2], [line.x + line.width - 17, line.y + 180]);
  await still();
  assert.ok(await has('past'));
  assert.deepEqual([...await clumsy(), ...await wrong()], []);
  assert.deepEqual(await Promise.all(['#today', '#light-up', '#genomes .count', '#genomes ul'].map(part => page.isVisible(part))), [true, false, true, false]);

  // the page of an organism can be open beside its viruses. Its button leads back to the tree
  await visit('#Panthera_leo');
  await page.waitForSelector('#panel [data-part="viruses"] [data-light]', { state: 'attached' });
  await page.tap('#panel [data-part="viruses"] [data-light]');
  await page.waitForFunction(() => tree.app.viruses.on && !tree.app.viruses.map.camera.flight);
  await page.tap('#panel [data-genomes]');
  await page.waitForFunction(() => !tree.app.viruses.on && tree.app.scene.genomes && tree.app.camera.isRound);
  await still();
  assert.deepEqual([await page.isVisible('#genomes'), (await sheet()).open, await page.evaluate(() => location.hash)], [true, false, '']);
  assert.deepEqual([...await clumsy(), ...await wrong(), ...await piled()], []);
});

test('the way back to a tour, the box of the lit-up map and the buttons have a place each', options, async () => {
  for (const viewport of [{ width: 320, height: 480 }, UPRIGHT, SIDEWAYS]) {
    const name = `${viewport.width} x ${viewport.height}`;
    await visit('#tour/chicken/4', { viewport });
    await page.tap('#tour .tell a');
    await page.waitForSelector('#panel h2:has-text("T. rex")');
    await still();
    await page.tap('#panel .close');
    await still();
    assert.ok(await page.isVisible('#resume'));
    assert.deepEqual(await piled(), [], `the map, ${name}`);
    await page.tap('#light-up');
    await page.waitForSelector('#genomes:not([hidden])');
    await still();
    assert.deepEqual(await piled(), [], `the box, ${name}`);
    await page.evaluate(() => tree.app.timeline.set(.9, 5));
    await page.waitForFunction(() => document.body.classList.contains('past') && Math.abs(tree.app.now - tree.app.goal) < .001);
    await still();
    assert.deepEqual(await piled(), [], `the box in the past, ${name}`);

    // at the whole tree, an arrow leads to the viruses
    await page.evaluate(() => {
      tree.app.timeline.set(1, 5);
      location.hash = '';
    });
    await page.waitForFunction(() => tree.app.viruses.map && !document.body.classList.contains('past') && Math.abs(tree.app.now - tree.app.goal) < .001 && tree.app.camera.isRound);
    await still();
    assert.deepEqual(await piled(), [], `the whole tree with the box, ${name}`);
    await page.tap('#genomes .close');
    await page.waitForSelector('#to-viruses', { state: 'visible' });
    await still();
    assert.deepEqual(await piled(), [], `the whole tree, ${name}`);
  }
});

test('a tour is taken by swiping', options, async () => {
  await visit('#tour/life/5');
  assert.equal(await page.isVisible('header'), false);
  const at = n => page.waitForFunction(n => location.hash === `#tour/life/${n}`, n);
  await drag([320, 500], [120, 505]);
  await at(6);
  await still();
  await drag([120, 500], [320, 505]);
  await at(5);
  await still();
  const map = await page.evaluate(() => ({ depth: tree.app.camera.depth, top: document.querySelector('#tour').getBoundingClientRect().top }));
  assert.ok(map.depth > 60 && map.top > 230, JSON.stringify(map));
  await page.tap('[data-tour-end]');
  await still();
  assert.equal(await page.isVisible('header'), true);
});

test('turning the phone keeps what is open', options, async () => {
  await visit('#Panthera_leo.o563151');
  await drag([200, 560], [200, 340]);
  await page.setViewportSize(SIDEWAYS);
  await wait(400);
  await still();
  const panel = await box('#panel');
  assert.ok(panel.x > 350 && panel.y >= 50 && panel.y + panel.height <= 342, JSON.stringify(panel));
  const lion = await marked();
  assert.ok(lion[0] > 0 && lion[0] < panel.x && lion[1] > 50 && lion[1] < 342, `the lion is beside its page: ${lion}`);
  assert.deepEqual(await clumsy(), []);
  await page.tap('#panel [data-trace]');
  const zoom = await box('#zoom');
  assert.equal(Math.round(zoom.y + zoom.height), 332, 'the buttons stay at the lower edge, also with something in the trace');
  await page.$eval('#panel', e => { e.scrollTop = 0; });
  await drag([600, 300], [600, 200]);
  await wait(500);
  assert.equal((await box('#panel')).y, panel.y, 'here it is not a sheet');
  await page.setViewportSize(UPRIGHT);
  await wait(400);
  assert.equal((await sheet()).open, true);
  assert.deepEqual(await clumsy(), []);
});

test('the map comes back after the phone took its graphics away', options, async () => {
  await visit('');
  await page.tap('#begin');
  await still();
  const drawn = () => page.evaluate(() => new Promise(done => {
    tree.app.camera.pan(1, 0);
    tree.app.input.does.changed();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const canvas = document.querySelector('#sky'), small = Object.assign(document.createElement('canvas'), { width: 60, height: 100 }), c = small.getContext('2d');
      c.drawImage(canvas, 0, 0, 60, 100);
      done(c.getImageData(0, 0, 60, 100).data.reduce((n, v, i) => n + (i % 4 < 3 && v > 90), 0));
    }));
  }));
  const before = (await page.screenshot()).length;
  await page.evaluate(() => {
    window.gone = document.querySelector('#sky').getContext('webgl2').getExtension('WEBGL_lose_context');
    window.gone.loseContext();
  });
  await wait(200);
  assert.equal(await page.evaluate(() => tree.app.scene.painter), null);
  const without = (await page.screenshot()).length;
  assert.ok(without < before * .8, `the map is gone: ${without} and ${before} bytes`);
  await page.evaluate(() => window.gone.restoreContext());
  await wait(600);
  await drawn();
  await wait(300);
  const again = (await page.screenshot()).length;
  assert.ok(again > before * .93, `the map is back: ${again} and ${before} bytes`);
});

test('signing in: advice for places where Google refuses, and a second try if its window never answers', options, async () => {
  const outside = await serve({ '/js/account.js': ALWAYS_IN.replace(/tell\(\{.*?\}\)/, 'tell(null)').replace('signIn = async () => {}', 'signIn = () => new Promise(() => {})').replace("problem = () => 'test'", "problem = () => ''") });
  try {
    await visit('', { at: outside, inside: false });
    await page.waitForSelector('#sign-in');
    assert.equal(await page.isVisible('#advice'), false, 'nothing in Safari itself');
    await page.tap('#sign-in');
    assert.equal(await page.isDisabled('#sign-in'), true);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForFunction(() => !document.querySelector('#sign-in').disabled, null, { timeout: 7000 });
    await visit('', { at: outside, inside: false, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 380.0.0.28.109' });
    await page.waitForSelector('#sign-in');
    assert.match(await text('#advice'), /inside another app/);
    assert.deepEqual(await clumsy(), []);
  } finally {
    outside.close();
  }
});

test('no errors and no missing files', options, () => assert.deepEqual(problems, []));
