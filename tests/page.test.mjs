// Opens the website in a real browser and uses it like a visitor. Needs Playwright: npm install --no-save playwright && npx playwright install chromium
// Run with: node --test tests/page.test.mjs. Without Playwright these checks are skipped.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { standIn } from './helpers/services.mjs';
import { ALWAYS_IN, chromium, launch, serve } from './helpers/website.mjs';

const options = { skip: chromium ? false : 'Playwright is not installed' };
let browser, page, home, site;
const problems = [];

before(async () => {
  if (!chromium) return;
  site = await serve({ '/js/account.js': ALWAYS_IN });          // the door has its own tests, in account.test.mjs
  home = site.home;
  browser = await launch();
  page = await browser.newPage({ viewport: { width: 1022, height: 760 }, reducedMotion: 'reduce' });
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => r.status() >= 400 && r.url().startsWith(site.home) && problems.push(`${r.status()} ${r.url()}`));
  await standIn(page);
});
after(async () => {
  await browser?.close();
  site?.close();
});

const still = () => page.waitForFunction(() => window.tree?.app.ready && !tree.app.locked && !tree.app.camera.flight && !tree.app.input.glide && !tree.app.tree.active);
async function visit(address = '') {
  await page.goto('about:blank');
  await page.goto(home + address);
  await still();
  if (address) await page.waitForFunction(() => document.title !== 'Tree of Life' || !document.querySelector('#toast').hidden);
  await still();
}
async function search(words) {
  await page.fill('#question', words);
  await page.waitForSelector('#answers [role=option]');
  await page.waitForFunction(words => tree.app.finder.asked === words, words);
  await page.press('#question', 'Enter');
  await page.waitForFunction(() => document.querySelector('#answers').hidden && !document.body.classList.contains('busy'));
  await still();
}
const text = selector => page.textContent(selector);

test('the opening page leads to the whole tree', options, async () => {
  await visit();
  assert.ok(await page.isVisible('#hero h1'));
  await page.click('#begin');
  await still();
  assert.ok(!await page.isVisible('#hero h1'));
  await page.waitForFunction(() => document.querySelectorAll('.label.on').length > 10);
  assert.match(await text('#here'), /All life/);
});

test('searching for T-Rex opens its page, and its line ends 66 million years ago', options, async () => {
  await visit('#Felidae');
  await search('T-Rex');
  assert.equal(await text('#panel h2'), 'T. rex');
  assert.match(await text('#panel'), /Extinct species/);
  assert.match(await text('#panel'), /72\.2 to 66 million years ago/);
  assert.match(page.url(), /#Tyrannosaurus_rex\.p\d+$/);
  const end = await page.evaluate(() => {
    const { tree: t, selected } = tree.app;
    return t.scale.age(1) === 0 && t.end[selected] < 1 && t.lives.get(selected).last[1];
  });
  assert.equal(end, 66);
});

test('the back button and addresses work', options, async () => {
  await visit('#Tyrannosaurus_rex');
  await search('lion');
  assert.equal(await text('#panel h2'), 'Lion');
  await page.goBack();
  await page.waitForFunction(() => document.querySelector('#panel h2')?.textContent === 'T. rex');
  await visit('#Felidae');
  await page.waitForFunction(() => document.querySelector('#here').textContent === 'Cat family');
  await visit('#Not_a_real_name.o1');
  assert.match(await text('#toast'), /not in this version of the tree/);
});

test('published, calculated and missing dates look different and name their source', options, async () => {
  await visit('#Felidae');
  await page.waitForFunction(() => document.querySelector('#here').textContent === 'Cat family');
  if (await page.isVisible('#open-facts')) await page.click('#open-facts');
  assert.ok(await page.isVisible('#group .when .date-solid'));
  assert.match(await text('#group .when'), /Source: .+Checked by hand/);
  const looks = await page.evaluate(async () => {
    const { tree: t } = tree.app, out = {};
    for (const [kind, name] of [[3, 'hollow'], [0, 'none']]) {
      for (let p = 1; p < t.count; p++) if (t.kids[p] && t.kind[p] === kind && t.named[p]) {
        await tree.open(t.number[p]);
        await new Promise(wait => setTimeout(wait, 1200));
        const box = document.querySelector('#group .when');
        out[name] = [box.firstElementChild.className, box.textContent];
        break;
      }
    }
    return out;
  });
  assert.equal(looks.hollow[0], 'date-hollow');
  assert.match(looks.hollow[1], /Modelled by researchers/);
  assert.equal(looks.none[0], 'date-none');
  assert.match(looks.none[1], /^No date/);
  // fossils of uncertain place make primates older than their living members, whose first split has a date
  await visit('#Primates');
  await page.waitForFunction(() => /living members/.test(document.querySelector('#group .when').textContent), null, { timeout: 20000 });
  assert.match(await text('#group .when'), /^No date.+Its living members began to split between 79\.2 and 63\.9 million years ago: open that split\.$/);
  await page.click('#group .when .link');
  await page.waitForFunction(() => /^Began to split between 79\.2 and 63\.9 million years ago/.test(document.querySelector('#group .when').textContent), null, { timeout: 20000 });
});

test('scrolling zooms, dragging moves, the timeline goes back in time', options, async () => {
  await visit('#Felidae');
  await page.click('#whole');
  await still();
  const rim = () => page.evaluate(() => tree.app.camera.rim), before = await rim();
  await page.mouse.move(400, 400);
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -160);
  await still();
  assert.ok(await rim() > before * 5);
  const at = () => page.evaluate(() => [tree.app.camera.angle, tree.app.camera.ring]), from = await at();
  await page.mouse.down();
  await page.mouse.move(520, 470, { steps: 4 });
  await page.mouse.up();
  assert.notDeepEqual(await at(), from);
  await page.click('#whole');
  await still();
  await page.focus('#timeline');
  for (let i = 0; i < 4; i++) await page.keyboard.press('PageDown');
  await page.waitForFunction(() => document.body.classList.contains('past'));
  assert.match(await text('#moment b'), /million years ago/);
  await page.click('#today');
  await page.waitForFunction(() => !document.body.classList.contains('past'));
});

test('everything can be done with the keyboard', options, async () => {
  await visit('#Felidae');
  await page.keyboard.press('/');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'question');
  await page.keyboard.type('panthera');
  await page.waitForFunction(() => tree.app.finder.asked === 'panthera');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#here').textContent.length && location.hash.length > 2);
  await still();
  await page.focus('#stage');
  const before = await page.evaluate(() => tree.app.camera.rim);
  await page.keyboard.press('+');
  await page.waitForFunction(before => tree.app.camera.rim > before * 1.2, before);
  await page.click('#open-about');
  await page.waitForSelector('#about h2');
  await page.keyboard.press('Escape');
  assert.ok(!await page.isVisible('#about h2'));
});

test('the search box explains diseases, corrects spellings, and offers diseases that are not typed in full', options, async () => {
  await visit('#Felidae');
  const ask = async question => {
    await page.fill('#question', question);
    await page.waitForFunction(question => tree.app.finder.asked === question, question);
    return page.innerText('#answers');
  };
  assert.match(await ask('tettanus'), /^Did you mean “tetanus”\?\s+Tetanus is a disease caused by this bacterium\.\s+Clostridium tetani\s+Species\s+Source: World Health Organization/);
  const source = page.locator('#answers .source a').first();
  assert.deepEqual([await source.getAttribute('target'), await source.getAttribute('rel')], ['_blank', 'noopener']);
  assert.match(await source.getAttribute('href'), /^https:\/\/www\.who\.int\//);
  await page.press('#question', 'Enter');
  await page.waitForFunction(() => document.querySelector('#panel h2')?.textContent === 'Clostridium tetani');
  await still();

  // only the beginning: choosing it fills the box, and now the box says what it is
  assert.doesNotMatch(await ask('scarle'), /is a disease/);
  await page.locator('#answers [role=option]', { hasText: /^Scarlet fever$/ }).click();
  await page.waitForFunction(() => tree.app.finder.asked === 'scarlet fever');
  assert.match(await page.innerText('#answers'), /^Scarlet fever is .+Streptococcus pyogenes/s);

  // the keys go through the organisms of a disease, and nothing happens where there is nothing to open
  await ask('malaria');
  await page.press('#question', 'ArrowDown');
  assert.match(await page.innerText('#answers [aria-selected=true]'), /Plasmodium vivax/);
  assert.match(await ask('diabetes'), /^Diabetes is not an infection/);
  await page.press('#question', 'Enter');
  assert.ok(await page.isVisible('#answers'));
  await page.press('#question', 'Escape');
  await page.fill('#question', '');
});

test('no errors and no missing files', options, () => assert.deepEqual(problems, []));
