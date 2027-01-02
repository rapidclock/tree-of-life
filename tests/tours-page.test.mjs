// Takes the guided tours in a real browser. Needs Playwright, like page.test.mjs. Run with: node --test tests/tours-page.test.mjs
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

const still = () => page.waitForFunction(() => window.tree?.app.ready && !tree.app.locked && !tree.app.camera.flight && !tree.app.growth && !tree.app.tree.active && !document.body.classList.contains('busy'));
async function visit(address, { reducedMotion = 'reduce', viewport = { width: 1022, height: 760 } } = {}) {
  await page?.context().close();
  page = await (await browser.newContext({ viewport, reducedMotion })).newPage();
  await standIn(page);
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => r.status() >= 400 && r.url().startsWith(site.home) && problems.push(`${r.status()} ${r.url()}`));
  await page.goto(site.home + address);
  await still();
}
const text = selector => page.textContent(selector), hidden = selector => page.$eval(selector, e => e.hidden), at = n => page.waitForFunction(n => document.querySelector('#tour .which').textContent.endsWith(`stop ${n}`), n).then(still);
const lit = () => page.$$eval('.label.on.selected b', all => all.map(e => e.textContent).filter(Boolean)), named = name => page.waitForFunction(name => [...document.querySelectorAll('.label.on.selected b')].some(e => e.textContent.startsWith(name)), name);
const age = () => page.evaluate(() => tree.app.tree.scale.age(Math.min(1, tree.app.now)));

test('a tour is chosen from the list and goes from group to group', options, async () => {
  await visit('');
  await page.click('#begin');
  await page.click('#open-tours');
  assert.equal(await page.locator('#tours [data-tour]').count(), 6);
  await page.keyboard.press('Escape');
  assert.ok(await hidden('#tours'));
  assert.equal(await page.evaluate(() => document.activeElement.id), 'open-tours');
  await page.click('#open-tours');
  await page.click('[data-tour=fish]');
  await at('1 of 13');
  assert.equal(await text('#tour .number b'), '510');
  assert.match(await text('#tour .range'), /^The middle of an estimate: 525 to 495 million years ago$/);
  assert.match(page.url(), /#tour\/fish\/1$/);
  assert.equal(await page.title(), 'How fish became us · Tree of Life');
  assert.equal(await page.getAttribute('[data-tour-previous]', 'aria-disabled'), 'true');
  await named('Human');
  assert.deepEqual((await lit()).sort(), ['Human', 'Sea lamprey']);

  assert.equal(await page.evaluate(() => 'tourNext' in document.activeElement.dataset), true);
  await page.keyboard.press('Enter');
  await at('2 of 13');
  await page.keyboard.press('ArrowRight');
  await at('3 of 13');
  await page.click('[data-tour-previous]');
  await at('2 of 13');
  assert.match(page.url(), /#tour\/fish\/2$/);
  assert.equal(await page.evaluate(() => tree.app.names.title(tree.app.open)), 'Jawed vertebrates');
  await page.click('#tour summary');
  assert.match(await page.getAttribute('#tour details a', 'href'), /^https:\/\/doi\.org\//);

  await page.keyboard.press('Escape');
  await still();
  assert.ok(await hidden('#tour') && await hidden('#resume'));
  assert.match(page.url(), /#Gnathostomata\.o278114$/);
});

test('something opened from a tour leads back to it', options, async () => {
  await visit('#tour/chicken/4');
  await at('4 of 9');
  await page.click('#tour .tell a');
  await page.waitForSelector('#panel h2:has-text("T. rex")');
  await still();
  assert.ok(await hidden('#tour'));
  assert.equal(await text('#resume [data-tour-back]'), 'Back to the tour Why a chicken is a dinosaur');
  await page.goBack();
  await at('4 of 9');
  assert.ok(await hidden('#panel') && await hidden('#resume'));

  await page.click('#tour .tell a');
  await page.waitForSelector('#panel h2:has-text("T. rex")');
  await page.click('[data-tour-back]');
  await at('4 of 9');
  await page.goto(`${site.home}#tour/chicken/99`);
  await at('9 of 9');
  assert.match(page.url(), /#tour\/chicken\/9$/);
  await page.click('#tour .more a');
  await page.waitForFunction(() => document.querySelectorAll('#heads .head:not(.other)').length === 3);
  assert.ok(await hidden('#tour'));
  await page.click('[data-trace-shut]');
  await page.click('#resume [data-tour-end]');
  assert.ok(await hidden('#resume'));

  // a group opens as a page, too
  await page.goto(`${site.home}#tour/life/9`);
  await at('9 of 21');
  await page.click('#tour .tell a:has-text("trilobites")');
  await page.waitForSelector('#panel h2:has-text("Trilobites")');
  await still();
  assert.ok(await page.evaluate(() => !tree.app.grown && tree.app.now > .999 && !tree.app.touring && !document.querySelector('#resume').hidden));

  await page.goto(`${site.home}#tour/unknown/1`);
  await page.waitForSelector('#toast:has-text("not in this version")');
});

test('the map grows with the story of life', options, async () => {
  await visit('#tour/life/2');
  await at('2 of 21');
  assert.equal(await text('#tour .number b'), '4.2');
  assert.match(await text('#tour .period'), /^Hadean/);
  assert.match(await text('#tour .range'), /^Estimates: 4\.33 to 4\.09 billion years ago$/);
  assert.ok(Math.abs(await age() - 4120) < 5);
  await named('To Bacteria');
  // the moment is the rim of the tree, inside the space beside the text. Earlier moments are seen from the side
  const rim = () => page.evaluate(() => {
    const { camera } = tree.app, text = document.querySelector('#tour').getBoundingClientRect(), all = Array.from({ length: 72 }, (_, i) => camera.toScreen(i / 72 * tree.TURN, camera.moment)), x = all.map(p => p[0]), y = all.map(p => p[1]);
    return { lean: camera.sight.lean, wide: Math.max(...x) - Math.min(...x), left: Math.min(...x) - text.right, right: innerWidth - Math.max(...x), top: Math.min(...y), bottom: innerHeight - Math.max(...y, camera.toScreen(0, 0)[1]) };
  });
  for (const stop of [2, 9, 17, 21]) {
    await page.goto(`${site.home}#tour/life/${stop}`);
    await at(`${stop} of 21`);
    const { lean, wide, left, right, top, bottom } = await rim();
    assert.ok(wide > 240 && left > 0 && right > 0 && top > 60 && bottom > 0 && (stop === 21 ? lean === 0 : lean > .8), `${stop}: ${JSON.stringify({ lean, wide, left, right, top, bottom })}`);
  }
  assert.ok(await age() < .001);
  assert.equal(await text('#tour .number b'), 'Today');
  assert.equal(await text('[data-tour-end]'), 'Explore the tree');
  await page.goto(`${site.home}#tour/extinctions/6`);
  await at('6 of 7');
  assert.ok(Math.abs(await age() - 66) < .2);
  await named('T. rex');

  // the timeline still works, and the map grows with it
  await page.goto(`${site.home}#tour/life/9`);
  await at('9 of 21');
  const count = await page.evaluate(() => tree.app.scene.count);
  await page.focus('#timeline');
  await page.keyboard.press('End');
  await page.waitForFunction(count => tree.app.now > .999 && tree.app.scene.count > count * 1.5, count);
  await page.goto(`${site.home}#tour/extinctions/6`);
  await at('6 of 7');
  // ending the tour leads back to today
  await page.focus('#timeline');
  await page.keyboard.press('PageDown');
  await page.waitForFunction(() => tree.app.now < tree.app.tree.scale.place(80));
  assert.ok(await page.evaluate(() => tree.app.grown));
  await page.click('[data-tour-end]');
  await still();
  await page.waitForFunction(() => tree.app.now > .999 && !tree.app.grown && tree.app.camera.isRound);
  assert.equal(new URL(page.url()).hash, '');
});

test('the story plays by itself until the visitor takes over', options, async () => {
  await visit('', { reducedMotion: 'no-preference', viewport: { width: 1000, height: 640 } });
  await page.click('#begin-story');
  await page.waitForFunction(() => tree.app.guide.playing && tree.app.growth);
  assert.equal(await text('[data-tour-play]'), 'Pause');
  const skip = () => page.evaluate(() => {          // do not wait for the flight and for reading
    if (tree.app.camera.flight) tree.app.camera.flight.time = .99;
    if (tree.app.growth) tree.app.growth.time = .99;
    tree.app.guide.waited = 60;
  });
  await skip();
  await page.waitForFunction(() => tree.app.guide.at === 1 && tree.app.growth);
  assert.ok(await page.evaluate(() => tree.app.guide.playing));
  assert.match(page.url(), /#tour\/life\/2$/);
  await page.mouse.move(700, 300);
  await page.mouse.down();
  await page.mouse.move(640, 340, { steps: 4 });
  await page.mouse.up();
  assert.equal(await text('[data-tour-play]'), 'Play');
  assert.ok(await page.evaluate(() => !tree.app.growth));
  await page.click('[data-tour-play]');
  await page.waitForFunction(() => tree.app.guide.playing);
  await page.evaluate(() => {
    tree.app.guide.waited = 60;
  });
  await page.waitForFunction(() => tree.app.guide.at === 2);
  await page.click('#tour summary');
  assert.equal(await text('[data-tour-play]'), 'Play');
});

test('what is opened or used while the map still moves wins', options, async () => {
  await visit('', { reducedMotion: 'no-preference', viewport: { width: 1000, height: 640 } });
  const whole = () => page.waitForFunction(() => {
    const { app } = tree;
    if (app.camera.flight) app.camera.flight.time = .99;
    if (app.growth) app.growth.time = .99;
    return !app.touring && !app.grown && !app.growth && !app.camera.flight && app.now > .999 && app.camera.isRound;
  });
  // the tour is ended before its first moment is reached
  await page.click('#begin-story');
  await page.waitForFunction(() => tree.app.touring && tree.app.growth);
  await page.keyboard.press('Escape');
  await whole();
  assert.equal(await page.evaluate(() => tree.app.goal), 1);

  // the timeline is used while the map returns to today
  await visit('#tour/life/9', { reducedMotion: 'no-preference', viewport: { width: 1000, height: 640 } });
  await at('9 of 21');
  await page.click('[data-tour-end]');
  await page.waitForFunction(() => !tree.app.touring && tree.app.growth);
  await page.evaluate(() => tree.app.timeline.set(tree.app.tree.scale.place(200), 9));
  await still();
  await page.waitForFunction(() => Math.abs(tree.app.tree.scale.age(tree.app.now) - 200) < 2);
  assert.ok(await page.evaluate(() => tree.app.camera.isRound && tree.app.camera.sight.lean > .5));

  // something is opened from the search while a tour starts
  await visit('', { reducedMotion: 'no-preference', viewport: { width: 1000, height: 640 } });
  await page.click('#begin-story');
  await page.waitForFunction(() => tree.app.touring && tree.app.growth);
  await page.fill('#question', 'Panthera leo');
  await page.waitForSelector('#answers [role=option]:has-text("Panthera leo")');
  await page.press('#question', 'Enter');
  await page.waitForSelector('#panel h2:has-text("Lion")');
  await still();
  const lion = await page.evaluate(() => {
    const { camera, selected, now } = tree.app, [x, y] = camera.toScreen(camera.angleOf(selected), 1);
    return { x, y, now };
  });
  assert.ok(lion.now > .999 && lion.x > 0 && lion.x < 560 && lion.y > 60 && lion.y < 640, JSON.stringify(lion));

  // a stop about one organism ends on its page, and nothing is drawn again while nothing moves
  await visit('#tour/fish/5');
  await at('5 of 13');
  await page.click('[data-tour-end]');
  await page.waitForSelector('#panel h2:has-text("Tiktaalik")');
  assert.match(page.url(), /#Tiktaalik_roseae\.p77136$/);
  await visit('#tour/life/21');
  await at('21 of 21');
  await page.waitForFunction(() => tree.app.now > 1.0001);
  assert.equal(await page.evaluate(async () => {
    const { scene } = tree.app, choose = scene.choose;
    let times = 0;
    await new Promise(wait => setTimeout(wait, 600));
    scene.choose = function count() {
      times++;
      return choose.call(this);
    };
    await new Promise(wait => setTimeout(wait, 700));
    return times;
  }), 0);
});

test('the last stop about DNA lights up where a genome has been read, and leads to the years', options, async () => {
  const genomes = () => page.evaluate(() => tree.app.scene.genomes?.year), dark = () => page.evaluate(() => document.body.classList.contains('lit-up')), shown = () => page.isVisible('#genomes');
  await visit('#tour/dna/9');
  await at('9 of 10');
  assert.deepEqual([await genomes(), await dark(), await shown()], [undefined, false, false]);
  await page.click('[data-tour-next]');
  await at('10 of 10');
  const [first, last] = await page.evaluate(() => tree.app.dna.genomes.years);
  assert.deepEqual([await genomes(), await dark(), await shown()], [last, true, false], 'everything that is in the list today, without the box of the map');
  assert.deepEqual(await lit(), []);
  await page.click('[data-tour-previous]');
  await at('9 of 10');
  await named('Woolly mammoth');
  assert.deepEqual([await genomes(), await dark()], [undefined, false]);

  await page.keyboard.press('ArrowRight');
  await at('10 of 10');
  await page.click('#tour .more button:has-text("Watch the genomes appear, year by year")');
  await page.waitForSelector('#genomes', { state: 'visible' });
  await page.waitForFunction(first => tree.app.scene.genomes?.year > first, first);
  assert.ok(await genomes() < 2010 && await page.evaluate(() => tree.app.genomeMap.playing), 'the years play from the first one on');
  assert.deepEqual([await hidden('#tour'), new URL(page.url()).hash, await page.title()], [true, '', 'Tree of Life']);
  assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('#years button')), true);
  assert.equal(await text('#resume [data-tour-back]'), 'Back to the tour What DNA tells us');

  // back in the tour, the map shows today again. After the tour, the box of the visitor is still there
  await page.click('[data-tour-back]');
  await at('10 of 10');
  assert.deepEqual([await genomes(), await dark(), await shown(), await page.evaluate(() => tree.app.genomeMap.playing)], [last, true, false, false]);
  await page.click('[data-tour-end]');
  await still();
  assert.deepEqual([await genomes(), await shown(), +await text('#years output')], [last, true, last]);
  await page.click('#genomes .close');
  await page.waitForFunction(() => !tree.app.scene.genomes && !document.body.classList.contains('lit-up'));

  // without that box, the end of the tour takes the light away
  await page.goto(`${site.home}#tour/dna/10`);
  await at('10 of 10');
  await page.click('[data-tour-end]');
  await page.waitForFunction(() => !tree.app.touring && !tree.app.scene.genomes && !document.body.classList.contains('lit-up'));
  assert.ok(!await shown());
});

test('a small screen shows the map above the text', options, async () => {
  await visit('#tour/fish/8', { viewport: { width: 375, height: 667 } });
  await at('8 of 13');
  const { depth, top } = await page.evaluate(() => ({ depth: tree.app.camera.depth, top: document.querySelector('#tour').getBoundingClientRect().top }));
  assert.ok(depth > 40 && top > 250, `${depth} ${top}`);
});

test('nothing went wrong in the browser', options, () => assert.deepEqual(problems, []));
