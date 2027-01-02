// What changed on the large branches, such as jaws or feathers: the marks on the map, and what the pages, the cards and the trace tell about them. Needs Playwright,
// like page.test.mjs. Run with: node --test tests/changes-page.test.mjs
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { standIn } from './helpers/services.mjs';
import { ALWAYS_IN, chromium, devices, launch, serve } from './helpers/website.mjs';

const options = { skip: chromium ? false : 'Playwright is not installed' };
const COMPUTER = { viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' }, { defaultBrowserType, ...PHONE } = devices['iPhone 13'];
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
async function still() {
  await page.waitForFunction(() => window.tree?.app.ready && !tree.app.locked && !tree.app.camera.flight && !tree.app.growth && !tree.app.tree.active && !document.body.classList.contains('busy'));
  await page.waitForTimeout(450);
  await page.waitForFunction(() => !tree.app.tree.active);
}
async function visit(address, screen = COMPUTER) {
  await page?.context().close();
  page = await (await browser.newContext({ ...screen, deviceScaleFactor: 1, reducedMotion: 'reduce' })).newPage();
  page.setDefaultTimeout(20000);
  await standIn(page);
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => r.status() >= 400 && r.url().startsWith(site.home) && problems.push(`${r.status()} ${r.url()}`));
  await page.goto(site.home + address);
  await still();
}
/** The marks that can be seen: their names, in the order of the alphabet. */
const marks = () => page.$$eval('.label.change.on b', all => all.map(e => e.textContent).sort());
const mark = name => page.locator('.label.change.on', { hasText: new RegExp(`^${name}`) });
/** The page that is open, and how far below its upper edge the story of a change begins. */
const story = id => page.evaluate(id => {
  const panel = document.querySelector('#panel'), text = panel.querySelector(`[data-about="${id}"]`);
  return { title: panel.hidden ? '' : tree.app.names.title(tree.app.page.p), below: text && Math.round(text.getBoundingClientRect().top - panel.getBoundingClientRect().top), at: panel.scrollTop, most: panel.scrollHeight - panel.clientHeight };
}, id);
const isInView = ({ below, at, most }) => (below >= 30 && below <= 110) || (below >= 30 && at >= most - 2);

test('a mark stands on the line of its change, and opens the page that tells about it', options, async () => {
  await visit('#Vertebrata.o801601');
  assert.ok((await marks()).includes('Jaws'), `${await marks()}`);
  const off = await page.evaluate(() => [...document.querySelectorAll('.label.change.on')].map(({ label, style }) => {
    const { camera, scene, tree: data } = tree.app, [x, y] = style.transform.match(/-?[\d.]+(?=px)/g).map(Number), change = tree.app.changes.all.get(label.change), from = data.ring[data.parent[label.p]], [a, b] = camera.toScreen(scene.angleAt(label.p, label.ring), label.ring);
    return data.number[label.p] === change.at && label.ring > from && label.ring < data.ring[label.p] ? Math.hypot(x - a, y - b) : label.change;
  }));
  assert.ok(off.every(d => d < 1.5), off.join(', '));

  await mark('Jaws').locator('.text').click();
  await still();
  const jaws = await story('jaws');
  assert.ok(jaws.title === 'Jawed vertebrates' || /^Branch with /.test(jaws.title), jaws.title);
  assert.ok(isInView(jaws), JSON.stringify(jaws));
  assert.match(await page.textContent('[data-about="jaws"]'), /Why here.+Oldest find.+Not settled/s);
});

test('changes on the same piece of a line share a mark, because nobody can say which one came first', options, async () => {
  await visit('#Mammalia.o244265');
  const shared = mark('Milk and warm blood');
  assert.match(await shared.textContent(), /or earlier/);
  assert.equal(await shared.evaluate(e => e.label.change), 'milk');
  assert.ok((await shared.getAttribute('class')).split(' ').includes('own'));
});

test('the small card of a group names what is new on its line, and leads to the story', options, async () => {
  await visit('#Mammalia.o244265');
  if (!await page.isVisible('#group .facts')) await page.click('#open-facts');
  assert.match(await page.textContent('#group .change-line'), /New on the line to this group or earlier: hair, milk and warm blood\./);
  await page.click('#group [data-change="milk"]');
  await still();
  const milk = await story('milk');
  assert.ok(milk.title === 'Mammals' && isInView(milk), JSON.stringify(milk));
});

test('the page of an organism lists what changed on its line, and each entry opens its story', options, async () => {
  await visit('#Homo_sapiens.o770315');
  const list = '[data-part="line"] .kin button';
  await page.waitForSelector('[data-part="line"] .kin');
  const all = await page.$$eval(list, all => all.map(e => e.dataset.change));
  assert.deepEqual(all.filter(id => ['jaws', 'fingers', 'amnion', 'hair', 'milk'].includes(id)), ['jaws', 'fingers', 'amnion', 'hair', 'milk']);
  const visible = () => page.$$eval(list, all => all.filter(e => e.checkVisibility()).map(e => e.dataset.change));
  assert.deepEqual(await visible(), all.slice(-8), 'the newest ones are visible');
  await page.click('[data-older]');
  assert.deepEqual(await visible(), all);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.change), all[0]);
  await page.click(`${list}[data-change="amnion"]`);
  await still();
  const amnion = await story('amnion');
  assert.ok(amnion.title === 'Reptiles, birds and mammals' && isInView(amnion), JSON.stringify(amnion));
  await page.goBack();
  await still();
  assert.equal(await page.evaluate(() => tree.app.names.title(tree.app.page.p)), 'Human');
});

test('a change inside a group is told on its page too, if people look for it there', options, async () => {
  await visit('#Primates.o913935');
  assert.ok((await mark('Hands that grasp').getAttribute('class')).split(' ').includes('own'));
  await page.click('#open-facts');
  assert.match(await page.textContent('#group .change-line'), /New inside this group: hands that grasp\./);
  await page.click('#group [data-change="hands"]');
  await still();
  const hands = await story('hands');
  assert.ok(hands.title !== 'Primates' && isInView(hands), JSON.stringify(hands));
});

test('something similar on another branch is told there, and the list of an organism leads to it', options, async () => {
  await visit('#Triceratops_horridus.p63766');
  await page.click('[data-part="line"] .kin button[data-change="feathers"]');
  await still();
  const feathers = await story('feathers');
  assert.ok(feathers.title === 'Ornithischians' && isInView(feathers), JSON.stringify(feathers));
});

test('the trace tells what changed before the lines parted and on each of them, and marks only these lines', options, async () => {
  await visit('#trace/Homo_sapiens.o770315/Gallus_gallus.o153563');
  const rows = await page.$$eval('#meeting .changed dt', all => all.map(e => [e.textContent, [...e.nextElementSibling.querySelectorAll('button')].map(b => b.dataset.change)]));
  assert.deepEqual(rows.map(([who]) => who), ['Before they parted', 'On the line to human', 'On the line to chicken']);
  for (const [i, ids] of [['jaws', 'fingers', 'amnion'], ['hair', 'milk'], ['feathers']].entries()) assert.ok(ids.every(id => rows[i][1].includes(id)), `${rows[i]}`);
  const seen = await page.$$eval('.label.change.on', all => all.map(e => [tree.app.scene.related.has(e.label.p), +getComputedStyle(e).opacity]));
  assert.ok(seen.length > 2 && seen.every(([lit, opacity]) => lit && opacity === 1), JSON.stringify(seen));
  await page.click('#meeting .changed [data-change="feathers"]');
  await still();
  const feathers = await story('feathers');
  assert.ok(feathers.title && isInView(feathers), JSON.stringify(feathers));
});

test('marks never lie over names, dates, lines in question or the edge, on a computer and on a phone', options, async () => {
  const faults = [];
  for (const [address, ...screens] of [['#Vertebrata.o801601', COMPUTER, PHONE], ['#Mammalia.o244265', PHONE], ['#Insecta.o1062253', COMPUTER], ['#Eukaryota.o304358', COMPUTER, PHONE], ['#Spermatophyta.o10218', PHONE], ['#trace/Homo_sapiens.o770315/Gallus_gallus.o153563/Helianthus_annuus.o515712', COMPUTER, PHONE]]) {
    for (const screen of screens) {
      await visit(address, screen);
      const found = await page.evaluate(() => {
        const box = e => e.getBoundingClientRect(), all = [...document.querySelectorAll('.label.on')].filter(e => e.querySelector('b')?.textContent), own = all.filter(e => e.matches('.change')), out = [];
        const dates = [...document.querySelectorAll('.tick.on')].map(e => {             // only the letters
          const range = document.createRange();
          range.selectNodeContents(e);
          return [e.textContent, range.getBoundingClientRect()];
        });
        const meet = (a, b, room = 3) => a.left < b.right - room && b.left < a.right - room && a.top < b.bottom - room && b.top < a.bottom - room;
        for (const e of own) {
          const a = box(e.querySelector('.text')), name = e.querySelector('b').textContent, { tree: data, open, scene } = tree.app, { p } = e.label, [x, y] = e.style.transform.match(/-?[\d.]+(?=px)/g).map(Number), sign = { left: x - 5, right: x + 5, top: y - 5, bottom: y + 5 };
          if (a.left < 0 || a.right > innerWidth || a.top < 0 || a.bottom > innerHeight) out.push(`${name} is cut off`);
          // names at the rim are turned, so their boxes are larger than they look
          for (const f of all) if (f !== e && !f.matches('.turned, .rim') && !f.style.rotate) {
            const b = box(f.querySelector('.text'));
            if (meet(a, b)) out.push(`${name} lies over ${f.textContent}`);
            if (meet(sign, b, 0)) out.push(`the sign of ${name} lies over ${f.textContent}`);
          }
          for (const [date, b] of dates) if (meet(a, b) || meet(sign, b, 0)) out.push(`${name} lies over ${date}`);
          if (!scene.related && open && !data.line(open).includes(p) && !data.holds(open, data.number[p])) out.push(`${name} has nothing to do with the open group`);
        }
        return [own.length, out];
      });
      if (!found[0] || found[1].length) faults.push([address, screen === PHONE ? 'phone' : 'computer', ...found]);
    }
  }
  assert.deepEqual(faults, []);
});

test('on a phone a tap on a mark opens its story', options, async () => {
  await visit('#Spermatophyta.o10218', PHONE);
  await mark('Seeds').locator('.text').tap();
  await still();
  const seeds = await story('seeds');
  assert.ok(seeds.title && isInView(seeds), JSON.stringify(seeds));
});

test('there are no marks at the start, among the genomes, in the past or in a tour', options, async () => {
  await visit('');
  assert.deepEqual(await marks(), []);
  await visit('#Vertebrata.o801601');
  const before = await marks();
  assert.ok(before.length > 3, `${before}`);
  await page.click('#light-up');
  await page.waitForSelector('#genomes:not([hidden])');
  await still();
  assert.deepEqual(await marks(), []);
  await page.click('#genomes .close');
  await still();
  assert.deepEqual(await marks(), before);
  await page.focus('#timeline');
  for (let i = 0; i < 4; i++) await page.keyboard.press('PageDown');
  await page.waitForFunction(() => document.body.classList.contains('past'));
  await page.waitForTimeout(500);
  assert.deepEqual(await marks(), []);
  await visit('#tour/fish/2');
  assert.deepEqual(await marks(), []);
});

test('About explains the marks and names every source', options, async () => {
  await visit('#Aves.o81461');
  await page.click('#open-about');
  await page.waitForSelector('#about h3');
  const { told, count, links } = await page.evaluate(() => {
    const { all, sources } = tree.app.changes, addresses = new Set([...document.querySelectorAll('#about details a')].map(a => a.href));
    return { told: document.querySelector('#about').textContent, count: all.size, links: Object.values(sources).filter(([, url]) => !addresses.has(url)) };
  });
  assert.match(told, /Gold diamond:/);
  assert.ok(told.includes(`${count} large changes were chosen and checked one by one`));
  assert.deepEqual(links, []);
});

test('nothing went wrong in the browser', options, () => assert.deepEqual(problems, []));
