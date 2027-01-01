// Uses the trace and the favorites in a real browser. Needs Playwright, like page.test.mjs. Run with: node --test tests/trace-page.test.mjs
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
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
beforeEach(async () => {
  if (options.skip) return;
  await page?.context().close();
  page = await (await browser.newContext({ viewport: { width: 1022, height: 760 }, reducedMotion: 'reduce' })).newPage();
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => r.status() >= 400 && r.url().startsWith(site.home) && problems.push(`${r.status()} ${r.url()}`));
  await standIn(page);
});

const still = () => page.waitForFunction(() => window.tree?.app.ready && !tree.app.locked && !tree.app.camera.flight && !tree.app.tree.active && !document.body.classList.contains('busy'));
async function visit(address) {
  await page.goto('about:blank');
  await page.goto(site.home + address);
  await still();
  await page.waitForFunction(() => document.title !== 'Tree of Life');
  await still();
}
const text = selector => page.textContent(selector), heads = () => page.$$eval('#heads .head:not(.other) .name', all => all.map(e => e.textContent)), title = words => page.waitForFunction(words => document.querySelector('#meeting h3')?.textContent === words, words);
async function pick(words) {
  await page.fill('#pick-question', words);
  await page.waitForFunction(words => tree.app.tracer.finder.asked === words, words);
  await page.press('#pick-question', 'Enter');
  await page.waitForFunction(() => document.querySelector('#picker').hidden);
  await still();
}

test('organisms are added from their pages, traced, swapped and removed', options, async () => {
  await visit('#Panthera_leo');
  await page.click('#panel [data-trace]');
  assert.equal(await text('#panel [data-trace]'), 'Remove from trace');
  assert.match(await text('#tray'), /Lion/);
  await page.click('[data-trace-open]');
  await title('The last split on the line to lion');
  assert.deepEqual(await heads(), ['Lion']);

  await page.click('#trace [data-pick-one]');
  await pick('tiger');
  await title('Where tiger and lion meet');
  assert.match(await text('#meeting .when'), /^About 6\.1 million years ago/);
  assert.match(await text('#meeting .when'), /The middle of 3 published studies, which range from 10\.3 to 3 million years ago/);
  assert.match(page.url(), /#trace\/Panthera_leo\.o\d+\/Panthera_tigris\.o\d+$/);

  await page.click('#heads .head:has-text("Tiger") [data-swap]');
  assert.equal(await text('#picker h2'), 'Swap tiger for…');
  await pick('T-Rex');
  await title('Where lion and T. rex meet');
  await page.goBack();
  await title('Where tiger and lion meet');
  await page.click('#heads .head:has-text("Tiger") [data-drop]');
  await title('The last split on the line to lion');
  await page.click('[data-trace-shut]');
  assert.ok(!await page.isVisible('#trace') && await page.isVisible('#tray'));
  await page.click('[data-trace-empty]');
  assert.ok(!await page.isVisible('#tray'));
});

test('published, calculated and missing dates look different in the drawing', options, async () => {
  await visit('#trace/Homo_sapiens/Tyrannosaurus_rex/Gallus_gallus');
  await title('Where human, chicken and T. rex meet');
  const looks = () => page.$$eval('#diagram .meeting', all => all.map(g => [g.querySelector('.solid, .hollow')?.getAttribute('class') ?? 'none', g.querySelector('text').textContent]));
  assert.deepEqual(await looks(), [['solid', '317 million'], ['none', 'no date']]);
  assert.match(await text('#heads'), /T\. rex †/);
  assert.equal(await page.$$eval('#diagram .gone', all => all.length), 1);
  await page.click('#diagram .meeting:not(.on)');
  await title('Where chicken and T. rex meet');
  assert.match(await text('#meeting'), /^Where chicken and T\. rex meet\s+No date.+only a drawing position/);
  assert.match(await text('#meeting'), /The closest split further back that has a date: .+, about 254 million years ago\./);
  assert.match(await text('#meeting'), /Fossils from 72\.2 to 66 million years ago/);

  // a calculated date: found in the tree itself
  const pair = await page.evaluate(async () => {
    const { tree: t, names } = tree.app;
    for (let p = 1; p < t.count; p++) {
      const two = t.kind[p] === 3 ? t.branches(p).filter(q => t.isTip(q) && names.about(q).title) : [];
      if (two.length > 1) return `#trace${two.slice(0, 2).map(q => `/${names.address(q).slice(1)}`).join('')}`;
    }
    return null;
  });
  await visit(pair);
  await page.waitForSelector('#diagram .meeting');
  const [[kind, words]] = await looks();
  assert.equal(kind, 'hollow');
  assert.match(words, /modelled$/);
  assert.match(await text('#meeting .when'), /Modelled by researchers/);
});

test('a list survives a reload, five is the most, and the keyboard is enough', options, async () => {
  await visit('#trace/Homo_sapiens/Panthera_leo/Gallus_gallus/Apis_mellifera/Homo_sapiens');
  assert.equal((await heads()).length, 4);
  await page.focus('#trace [data-pick-one]');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'pick-question');
  await page.keyboard.type('sunflower');
  await page.waitForFunction(() => tree.app.tracer.finder.asked === 'sunflower');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('#heads .head').length === 5);
  assert.ok(!await page.isVisible('#trace [data-pick-one]'));
  await still();
  await page.focus('#diagram .meeting:not(.on)');
  await page.keyboard.press('Enter');
  assert.notEqual(await page.getAttribute('#diagram .meeting', 'aria-pressed'), 'true');
  await page.keyboard.press('Escape');
  assert.ok(!await page.isVisible('#trace'));
  await visit('#Tyrannosaurus_rex');
  await page.waitForFunction(() => /5|most/.test(document.querySelector('#tray').textContent));
  await page.click('#panel [data-trace]');
  assert.match(await text('#toast'), /holds 5/);
});

test('favorites are saved in categories, moved, opened and removed', options, async () => {
  await visit('#Panthera_leo');
  await page.click('#panel [data-keep]');
  assert.equal(await text('#panel [data-keep]'), 'Saved in General');
  assert.equal(await text('#open-favorites .count'), '1');
  await page.fill('#new-list', 'Big cats');
  await page.press('#new-list', 'Enter');
  assert.equal(await text('#panel [data-keep]'), 'Saved in Big cats');

  await visit('#Tyrannosaurus_rex');                                     // the page is loaded again
  await page.waitForFunction(() => document.querySelector('#open-favorites .count').textContent === '1');
  await page.click('#panel [data-keep]');
  await page.click('#open-favorites');
  const sections = () => page.$$eval('#favorites section', all => all.map(s => [s.querySelector('h3').firstChild.textContent.trim(), ...[...s.querySelectorAll('.row > span')].map(e => e.firstChild.textContent)]));
  assert.deepEqual(await sections(), [['General', 'T. rex'], ['Big cats', 'Lion']]);
  await page.click('#favorites [data-edit]');
  await page.selectOption('#favorites section:first-of-type select', 'Big cats');
  assert.deepEqual(await sections(), [['Big cats', 'Lion', 'T. rex']]);
  await page.click('#favorites [data-rename]');
  await page.fill('#list-name', 'Large');
  await page.press('#list-name', 'Enter');
  await page.click('#favorites [aria-label="Remove T. rex"]');
  assert.deepEqual(await sections(), [['Large', 'Lion']]);
  await page.click('#favorites [data-edit]');
  await page.click('#favorites a.row');
  await page.waitForFunction(() => document.querySelector('#panel h2')?.textContent === 'Lion');
  await still();

  // a trace can start from them
  await page.click('#open-trace');
  await page.click('#trace [data-pick-one]');
  await page.click('#shelf [data-pick-at]');
  await title('The last split on the line to lion');
});

test('it works on a phone', options, async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await visit('#trace/Panthera_leo/Panthera_tigris/Felis_catus/Mammuthus_primigenius/Raphus_cucullatus');
  assert.equal(await page.isVisible('#trace-size'), false, 'it takes the whole width already');
  const wide = await page.evaluate(() => {
    const box = document.querySelector('#trace').getBoundingClientRect(), out = [...document.querySelectorAll('#heads .head, #diagram text')].filter(e => {
      const { left, right } = e.getBoundingClientRect();
      return left < box.left || right > box.right;
    });
    return { sideways: document.documentElement.scrollWidth, out: out.map(e => e.textContent) };
  });
  assert.deepEqual(wide, { sideways: 390, out: [] });
});

test('no errors and no missing files', options, () => assert.deepEqual(problems, []));
