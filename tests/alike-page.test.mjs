// Opens the box "How alike are their genes?" in a real browser. What it says is checked in alike.test.mjs. Needs Playwright, like page.test.mjs.
// Run with: node --test tests/alike-page.test.mjs
import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { standIn } from './helpers/services.mjs';
import { ALWAYS_IN, chromium, devices, launch, serve } from './helpers/website.mjs';

const options = { skip: chromium ? false : 'Playwright is not installed' }, BOX = '#meeting .alike', FILES = /\/data\/alike\/\d+\.bin(\?|$)/;
let browser, page, site;
const problems = [], asked = [];

before(async () => {
  if (options.skip) return;
  [site, browser] = await Promise.all([serve({ '/js/account.js': ALWAYS_IN }), launch()]);
});
after(async () => {
  await browser?.close();
  site?.close();
});
afterEach(() => page?.context().close());

const still = () => page.waitForFunction(() => window.tree?.app.ready && !tree.app.locked && !tree.app.camera.flight && !tree.app.tree.active && !document.body.classList.contains('busy'));
/** `block`: files that do not load. */
async function visit(address, { phone = false, block } = {}) {
  const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
  page = await (await browser.newContext({ ...(phone ? { ...iphone, deviceScaleFactor: 1, viewport: { width: 390, height: 664 } } : { viewport: { width: 1022, height: 760 } }), reducedMotion: 'reduce' })).newPage();
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => r.status() >= 400 && r.url().startsWith(site.home) && problems.push(`${r.status()} ${r.url()}`));
  asked.length = 0;
  page.on('request', r => /\/data\/alike[/.]/.test(r.url()) && asked.push(new URL(r.url()).pathname.split('/data/')[1]));
  await standIn(page);
  if (block) await page.route(block, route => route.abort());
  await page.goto(site.home + address);
  await still();
}
const line = text => text.replace(/\s+/g, ' ').trim(), text = selector => page.innerText(selector).then(line), title = words => page.waitForFunction(words => document.querySelector('#meeting h3')?.textContent === words, words);
const filled = () => page.waitForFunction(() => document.querySelector('#meeting .alike') && !/One moment/.test(document.querySelector('#meeting .alike').textContent));

/** What is wrong with the look of the box: words that touch each other on the scale, or that stick out. */
const look = () => page.evaluate(() => {
  const box = document.querySelector('#meeting .alike'), { left, right } = box.getBoundingClientRect(), wrong = [], rect = e => e.getBoundingClientRect();
  const words = e => { const range = document.createRange(); range.selectNodeContents(e); return range.getBoundingClientRect(); };
  for (const all of [[...box.querySelectorAll('.scale span')], [...box.querySelectorAll('.scale > b')]]) {
    all.map(words).forEach((r, i, them) => {
      if (r.left < left + 4 || r.right > right - 4) wrong.push(`${all[i].textContent} sticks out`);
      if (i && r.left < them[i - 1].right + 2) wrong.push(`${all[i].textContent} touches ${all[i - 1].textContent}`);
    });
  }
  for (const e of box.querySelectorAll('.mark, .scale span i')) if (rect(e).left < left || rect(e).right > right) wrong.push('a dot sticks out');
  for (const p of box.querySelectorAll('p')) if (p.scrollWidth > p.clientWidth + 1) wrong.push(`too wide: ${p.textContent.slice(0, 40)}`);
  // each name on the scale is below its own dot
  for (const s of box.querySelectorAll('.scale span')) { const dot = rect(s.querySelector('i')), own = words(s); if (dot.left < own.left - 4 || dot.right > own.right + 4) wrong.push(`${s.textContent} is not below its dot`); }
  return wrong;
});

test('the box follows the chosen meeting, and explains itself', options, async () => {
  await visit('#trace/Homo_sapiens/Mus_musculus/Gallus_gallus');
  await title('Where human, house mouse and chicken meet');
  await filled();
  assert.match(await text(BOX), /^How alike are their genes\? About 7\d% for human and chicken Measured on 1\d,\d{3} genes that both have\. About 7\d% for house mouse and chicken Measured on/);
  assert.deepEqual(await look(), []);
  // it is between the date and the group
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('#meeting > *')].map(e => e.className).indexOf('alike') > [...document.querySelectorAll('#meeting > *')].findIndex(e => e.matches('.when'))));
  const loaded = asked.length;

  await page.click('#diagram .meeting:not(.on)');
  await title('Where human and house mouse meet');
  await filled();
  assert.match(await text(BOX), /^How alike are their genes\? About 8\d% for human and house mouse Measured on/);
  assert.deepEqual([asked.length, asked.filter(x => x === 'alike.json').length], [loaded, 1], 'each file is loaded once');

  const more = page.locator(`${BOX} summary:has-text("How is this measured?")`);
  assert.ok(!await page.isVisible(`${BOX} details p`));
  await more.click();
  assert.match(await text(`${BOX} details`), /These genes are plans for proteins.+A higher number does not always mean a closer relative.+To cite Ensembl: Yates and others 2026\./);
  assert.deepEqual(await look(), []);
  assert.ok((await page.$$eval(`${BOX} a`, links => links.map(a => [a.href, a.target, a.rel]))).every(([url, target, rel]) => /^https:\/\//.test(url) && target === '_blank' && rel === 'noopener'));
});

test('one pick, or a pick inside another one, has no box', options, async () => {
  await visit('#trace/Homo_sapiens');
  await title('The last split on the line to human');
  assert.equal(await page.locator(BOX).count(), 0);
  assert.deepEqual(asked, [], 'and nothing is loaded for it');
});

test('if the numbers do not load, the box says so, and choosing the point again loads them', options, async () => {
  await visit('#trace/Homo_sapiens/Mus_musculus/Gallus_gallus', { block: FILES });
  await filled();
  assert.equal(await text(BOX), 'How alike are their genes? The numbers did not load. Check your connection, and then select this point again.');
  await page.unroute(FILES);
  await page.click('#diagram .meeting.on');
  await filled();
  assert.match(await text(BOX), /About 7\d% for human and chicken/);
});

test('on a phone everything in the box fits', options, async () => {
  for (const picks of ['Homo_sapiens/Gallus_gallus', 'Panthera_leo/Panthera_tigris/Felis_catus/Acinonyx_jubatus', 'Homo_sapiens/Amanita_muscaria/Helianthus_annuus', 'Mammalia/Aves', 'Homo_sapiens/Pan_troglodytes', 'Tyrannosaurus_rex/Gallus_gallus']) {
    await visit(`#trace/${picks}`, { phone: true });
    await filled();
    await page.$$eval(`${BOX} details`, all => all.forEach(d => (d.open = true)));
    assert.deepEqual(await look(), [], picks);
    await page.context().close();
  }
});

test('the About page credits Ensembl and the papers', options, async () => {
  await visit('');
  await page.click('#begin');
  await still();
  await page.click('#open-about');
  await page.waitForSelector('#about:not([hidden])');
  assert.match(await text('#about'), /A trace also says how alike the genes of two species are\. This site works these percentages out from the comparison of genes in Ensembl/);
  await page.click('#about summary:has-text("Sources of facts about DNA")');
  const all = (await page.locator('#about details:has-text("Sources of facts about DNA") li').allInnerTexts()).map(line), { source, papers } = await page.evaluate(() => tree.app.alike.about());
  assert.ok(all.some(s => s.startsWith(source.name) && s.includes(source.by)), source.name);
  for (const [by, paper, journal] of Object.values(papers)) assert.ok(all.some(s => s.includes(by) && s.includes(paper) && s.includes(journal)), by);
});

test('no errors and no missing files', options, () => assert.deepEqual(problems, []));
