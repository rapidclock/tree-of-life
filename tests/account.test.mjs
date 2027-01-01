// Signs in, looks around and leaves, in a real browser. Needs Playwright (see page.test.mjs), the pretend Firebase (see helpers/firebase.mjs), and the
// internet for Firebase's own files. TimeTree's dates here are invented.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import { ringOf } from '../site/js/scale.js';
import { TreeData } from '../site/js/tree-data.js';
import { approve, CONFIG, get, newEmail, unapprove, why } from './helpers/firebase.mjs';
import { standIn } from './helpers/services.mjs';
import { pack } from './helpers/timetree-file.mjs';
import { chromium, launch, serve } from './helpers/website.mjs';

const options = { skip: chromium ? why : 'Playwright is not installed' };
let browser, site, page, file, cats;
const problems = [];

before(async () => {
  if (options.skip) return;
  const tree = await new TreeData(path => readFile(new URL(`../site/data/${path}`, import.meta.url))).start(), { meta } = tree;
  cats = JSON.parse(await readFile(new URL('../site/data/landmarks.json', import.meta.url))).points.find(p => p[6] === 'Felidae')[0];
  const p = await tree.locate(cats), [first] = (await tree.open(p)).filter(c => tree.kids[c]);
  // the cat family has a hand-checked date, so TimeTree's comes second. The branch inside it gets TimeTree's.
  file = Buffer.from(pack([
    { number: cats, kind: 5, own: { age: 12.3456, id: 111, why: 1 } },
    { number: tree.number[first], kind: 4, place: tree.scale.place(9.8765), own: { age: 9.8765, id: 222, even: true, studies: 7, low: 8, high: 11 } },
  ], meta, { ranges: true, dated: { timetree: 1 } }));
  [site, browser] = await Promise.all([serve({ '/js/firebase-config.js': CONFIG }), launch()]);
});
after(async () => {
  await browser?.close();
  site?.close();
});
beforeEach(async () => {
  if (options.skip) return;
  await page?.context().close();
  page = await newPage();
  page.on('pageerror', error => problems.push(error.message));
});

async function newPage() {
  const page = await (await browser.newContext({ viewport: { width: 1022, height: 760 }, reducedMotion: 'reduce' })).newPage();
  await standIn(page);
  return page;
}
const door = name => page.waitForSelector(`#door [data-door="${name}"]:not([hidden])`, { timeout: 20000 });
const inside = () => page.waitForFunction(() => window.tree?.app.ready && !tree.app.locked && !tree.app.camera.flight && !tree.app.tree.active);
const signIn = (email, more) => page.evaluate(([email, more]) => signInAs(email, more), [email, more]);
async function visit(address = '') {
  await page.goto(site.home + address);
  await door('out');
}
async function guest(owner) {
  const email = newEmail();
  await approve(email, owner);
  return email;
}
const text = selector => page.textContent(selector);

test('nothing opens before signing in, whatever the address says', options, async () => {
  await visit('#Felidae');
  await page.waitForFunction(() => tree.app.ready);
  assert.ok(await page.isVisible('#sign-in'));
  for (const part of ['#search', '#facts', '#trail', '#timeline', '#begin', '#open-account', '.label.on']) assert.ok(!await page.isVisible(part), part);
  await page.mouse.click(700, 400);
  await page.keyboard.press('/');
  assert.equal(await page.evaluate(() => tree.app.cover && tree.app.locked), true);
  await page.click('#open-about');
  assert.match(await text('#about'), /Privacy/);
});

test('the button opens Google’s window', options, async () => {
  await visit();
  const [popup] = await Promise.all([page.waitForEvent('popup', { timeout: 30000 }), page.click('#sign-in')]);
  await popup.waitForURL(/emulator\/auth\/handler.*google\.com/);
  await popup.close();
  await page.waitForFunction(() => !document.querySelector('#sign-in').disabled, null, { timeout: 20000 });
  assert.equal(await text('#door-note'), '');
});

test('someone who is not on the guest list stays outside until the owner adds them', options, async () => {
  const email = newEmail();
  await visit('#Panthera_leo');
  await signIn(email);
  await door('denied');
  assert.equal(await text('#who'), email);
  assert.ok(await page.evaluate(() => tree.app.locked));
  await approve(email);
  await page.click('#look-again');
  await inside();
  await page.waitForFunction(() => document.querySelector('#panel h2')?.textContent === 'Lion');
});

test('someone who is not on the guest list can use another account, or delete their sign-in', options, async () => {
  await visit();
  await signIn(newEmail());
  await door('denied');
  await page.click('#other-account');
  await door('out');
  await signIn(newEmail());
  await door('denied');
  await page.click('#forget-me');
  await door('out');
  assert.match(await text('#door-note'), /are deleted/);
});

test('the owner adds TimeTree’s dates, and guests see them', options, async () => {
  const choose = (name, buffer) => page.setInputFiles('#account input[type=file]', { name, mimeType: 'application/octet-stream', buffer }), says = pattern => page.waitForFunction(p => new RegExp(p).test(document.querySelector('#account .says').textContent), pattern);
  await visit();
  await signIn(await guest(true), { name: 'Olive Owner' });
  await inside();
  assert.equal(await text('#open-account'), 'O');
  await page.click('#begin');
  await page.click('#open-account');
  await choose('holiday.bin', Buffer.from('not such a file'));
  await says('not a file with TimeTree');
  await choose('old.bin', Buffer.from(pack([{ number: 1, kind: 0 }], { version: 'older', points: 5 })));
  await says('another version of the tree');
  await choose('dates.bin', file);
  await says('Saved: the dates of 2 splits');

  await page.context().clearCookies();
  await page.close();
  page = await newPage();
  await visit('#Felidae');
  await signIn(await guest(), { name: 'Gus Guest' });
  await inside();
  await page.waitForFunction(() => document.querySelector('#here').textContent === 'Cat family');
  await page.click('#open-facts');
  const family = await text('#group .when');
  assert.match(family, /Checked by hand/);
  assert.match(family, /TimeTree: about 12\.3 million years ago/);
  assert.match(family, /checked by hand against its study/);
  assert.equal(await page.getAttribute('#group .second a', 'href'), 'https://www.timetree.org/timetable/v6/tt111');
  const inner = await page.evaluate(() => {
    const { tree: t, cards, names } = tree.app;
    for (let p = 1; p < t.count; p++) if (t.kind[p] === 4) return { html: cards.date(names.about(p), 'Began to split'), ring: t.ring[p] };
    return null;
  });
  assert.match(inner.html, /date-solid">Began to split about 9\.9 million years ago/);
  assert.match(inner.html, /Its 7 studies of this split give about 9\.5 million years ago \(confidence interval: 11 to 8 million years ago\)/);
  assert.match(inner.html, /adjusted this date/);
  const meta = await page.evaluate(() => tree.app.tree.scale.place(9.8765));
  assert.ok(Math.abs(inner.ring - ringOf(meta)) < 1e-4);
  await page.click('#open-about');
  assert.match(await text('#about'), /TimeTree 6: dates of 2 splits, only for people on the guest list/);
  await page.click('#open-account');
  assert.ok(!await page.isVisible('#account input[type=file]') && !/TimeTree/.test(await text('#account')));
});

test('signing out closes the door, also after a reload, and so does being taken off the list', options, async () => {
  const email = await guest();
  await visit('#Felidae');
  await signIn(email);
  await inside();
  await page.reload();
  await inside();
  await page.click('#open-account');
  await page.click('#account [data-act=leave]');
  await door('out');
  assert.ok(await page.evaluate(() => tree.app.locked));
  await signIn(email);
  await inside();
  await unapprove(email);
  await page.reload();
  await door('denied');
});

test('the owner adds and removes guests on the account card, and a page that a removed guest has open closes', options, async () => {
  const card = page, friend = newEmail(), second = await guest(true), owner = await guest(true), query = url => url.pathname.endsWith(':runQuery');
  const row = (who, button = '') => card.locator(`#account [data-guest="${who}"] ${button}`), told = words => card.waitForFunction(words => document.querySelector('#account .told').textContent.includes(words), words, { timeout: 20000 });
  const add = async typed => {
    await card.fill('#new-guest', typed);
    await card.press('#new-guest', 'Enter');
  };
  await card.setViewportSize({ width: 800, height: 500 });         // two maps at the same time are slow here
  await visit();
  await signIn(owner, { name: 'Olive Owner' });
  await inside();
  // as it is while the rules in Firebase are older than the website
  await card.route(query, route => route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '[{"error":{"code":403,"message":"no","status":"PERMISSION_DENIED"}}]' }));
  await card.click('#open-account');
  await told('Its rules are probably older than this page');
  await card.unroute(query);
  await card.click('#account [data-do=again]');

  // owners are on the list too, but nobody removes them here
  const other = card.locator('#account .guests li', { hasText: second });
  await other.waitFor();
  assert.equal(await other.locator('button').count(), 0);
  assert.equal(await card.locator('#account .guests li', { hasText: owner }).count(), 0);

  await add('friend@example');
  await told('one complete email address');
  await add(`A Friend <${friend.toUpperCase()}>`);
  await told(`${friend} can open the site now`);
  await row(friend).waitFor();
  assert.equal(await card.inputValue('#new-guest'), '');
  await add(friend);
  await told('on the guest list already');

  page = await newPage();
  page.on('pageerror', error => problems.push(error.message));
  await page.setViewportSize({ width: 800, height: 500 });
  await page.addInitScript(() => {
    const every = window.setInterval;
    window.setInterval = (act, ms, ...more) => (ms === 300000 ? (window.fiveMinutesLater = act, 0) : every(act, ms, ...more));
  });
  const open = () => page.evaluate(() => !tree.app.locked), comesBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await visit('#Felidae');
  await signIn(friend);
  await inside();
  await comesBack();
  assert.equal(await page.evaluate(() => { tree.app.account.open(); return document.querySelectorAll('#account .guests').length; }), 0, 'guests do not see the list');

  await row(friend, '[data-do=ask]').click();
  await row(friend, '[data-do=keep]').click();
  await row(friend, '[data-do=ask]').click();
  assert.equal(await card.evaluate(() => document.activeElement.dataset.do), 'keep', 'holding the Enter key down removes nobody');
  // someone is made an owner in Firebase while the card still shows them as a guest
  await approve(friend, true);
  await row(friend, '[data-do=remove]').click();
  await told('The list shows how it is now');
  await card.locator('#account .guests li', { hasText: friend }).locator('small', { hasText: 'Owner' }).waitFor();
  await approve(friend);
  await card.evaluate(() => { tree.app.account.close(); tree.app.account.open(); });
  await row(friend, '[data-do=ask]').click();
  assert.ok(await open(), 'nothing has happened yet');
  await row(friend, '[data-do=remove]').click();
  await told(`${friend} cannot open the site any more`);
  assert.equal(await row(friend).count(), 0);
  assert.ok(await open());
  await page.evaluate(() => window.fiveMinutesLater());
  await door('denied');

  await add(friend);
  await told(`${friend} can open the site now`);
  await page.click('#look-again');
  await inside();
  await card.context().close();
  await unapprove(friend);
  await comesBack();
  await door('denied');
});

test('a guest can delete their sign-in', options, async () => {
  await visit();
  await signIn(await guest());
  await inside();
  await page.click('#open-account');
  await page.click('#account [data-act=ask]');
  await page.click('#account [data-act=keep]');
  await page.click('#account [data-act=ask]');
  await page.click('#account [data-act=forget]');
  await door('out');
  assert.match(await text('#door-note'), /are deleted/);
});

test('favorites follow someone to another device, do not overwrite each other, and go with the account', options, async () => {
  const email = await guest(), other = await newPage(), first = page;
  const saved = (on, words) => on.waitForFunction(words => document.querySelector('#panel [data-keep]')?.textContent === words && !tree.app.favorites.saved.busy, words, { timeout: 20000 });
  const count = (on, n) => on.waitForFunction(n => document.querySelector('#open-favorites .count').textContent === n, n, { timeout: 20000 });
  other.on('pageerror', error => problems.push(error.message));
  await visit('#Panthera_leo');
  await signIn(email);
  await inside();
  await page.click('#panel [data-keep]');
  await page.fill('#new-list', 'Big cats');
  await page.press('#new-list', 'Enter');
  await saved(page, 'Saved in Big cats');

  page = other;
  await visit('#Tyrannosaurus_rex');
  await signIn(email);
  await inside();
  await count(other, '1');
  // both change something, and neither knows about the other
  await other.click('#panel [data-keep]');
  await saved(other, 'Saved in General');
  await first.click('#panel [data-into=""]');
  await saved(first, 'Saved in General');
  await count(first, '2');
  await other.reload();
  await inside();
  await other.click('#open-favorites');
  await other.waitForSelector('#favorites .row >> nth=1');
  assert.deepEqual(await other.$$eval('#favorites .row > span', all => all.map(e => e.firstChild.textContent)), ['Lion', 'T. rex']);

  // someone else sees nothing of it
  page = await newPage();
  await visit('#Panthera_leo');
  await signIn(await guest());
  await inside();
  await page.waitForFunction(() => tree.app.favorites.saved.loaded);
  assert.equal(await page.evaluate(() => tree.app.favorites.items.length), 0);
  await page.context().close();

  // after deleting the sign-in, nothing is left for the same address
  page = first;
  const id = await page.evaluate(() => tree.app.account.person.id);
  assert.equal(await get('console', `favorites/${id}`), 200);
  await page.click('#open-account');
  await page.click('#account [data-act=ask]');
  await page.click('#account [data-act=forget]');
  await door('out');
  assert.equal(await get('console', `favorites/${id}`), 404);
  await other.context().close();
});

test('no errors', options, () => assert.deepEqual(problems, []));
