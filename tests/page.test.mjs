// Opens the website in a real browser and uses it like a visitor. Needs Playwright: npm install --no-save playwright && npx playwright install chromium
// Run with: node --test tests/page.test.mjs. Without Playwright these checks are skipped.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, normalize } from 'node:path';
import { after, before, test } from 'node:test';

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch { /* not installed */ }
const options = { skip: chromium ? false : 'Playwright is not installed' };

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const server = createServer(async (request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)).replace(/\/$/, '/index.html');
  try {
    const body = await readFile(new URL(`../site${path}`, import.meta.url));
    response.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});

let browser, page, home;
const problems = [];

before(async () => {
  if (!chromium) return;
  await new Promise(ready => server.listen(0, '127.0.0.1', ready));
  home = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  page = await browser.newPage({ viewport: { width: 1022, height: 760 }, reducedMotion: 'reduce' });
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
});
after(async () => {
  await browser?.close();
  server.close();
});

const still = () => page.waitForFunction(() => window.tree?.app.ready && !tree.app.camera.flight && !tree.app.input.glide && !tree.app.tree.active);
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
  assert.ok(await page.isVisible('#about h2'));
  await page.keyboard.press('Escape');
  assert.ok(!await page.isVisible('#about h2'));
});

test('no errors and no missing files', options, () => assert.deepEqual(problems, []));
