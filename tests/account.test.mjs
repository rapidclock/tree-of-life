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
async function openSettings(on = page) {
  await on.click('#open-account');
  await on.click('#account [data-act=settings]');
}
/** Goes through both steps of the box that asks before something is deleted. `between`: happens before the last click. */
async function confirm(words, on = page, between = () => {}) {
  await on.click('#delete-box [data-box=next]');
  await on.keyboard.type(words);
  await between();
  await on.click('#delete-box [data-box=delete]');
}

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

test('someone who is not on the guest list can use another account, or delete theirs', options, async () => {
  await visit();
  await signIn(newEmail());
  await door('denied');
  await page.click('#other-account');
  await door('out');
  await signIn(newEmail());
  await door('denied');
  await page.click('#forget-me');
  await page.click('#delete-box [data-box=keep]');
  await page.click('#forget-me');
  await confirm('I confirm Deletion');
  await door('out');
  assert.match(await text('#door-note'), /account on this site is deleted/);
  assert.equal(await page.$eval('#delete-box', e => e.open), false);
});

test('the owner adds TimeTree’s dates, and guests see them', options, async () => {
  const choose = (name, buffer) => page.setInputFiles('#settings input[type=file]', { name, mimeType: 'application/octet-stream', buffer }), says = pattern => page.waitForFunction(p => new RegExp(p).test(document.querySelector('#set-dates .says').textContent), pattern);
  await visit();
  await signIn(await guest(true), { name: 'Olive Owner' });
  await inside();
  assert.equal(await text('#open-account'), 'O');
  await page.click('#begin');
  await openSettings();
  await page.waitForFunction(() => /^Not added yet/.test(document.querySelector('#set-dates .stored').textContent));
  await choose('holiday.bin', Buffer.from('not such a file'));
  await says('not a file with TimeTree');
  await choose('old.bin', Buffer.from(pack([{ number: 1, kind: 0 }], { version: 'older', points: 5 })));
  await says('another version of the tree');
  await choose('dates.bin', file);
  await says('Saved: the dates of 2 splits');
  assert.equal(await text('#set-dates .stored'), '2 splits, added just now.');
  await page.click('#set-dates [data-act=reload]');
  await page.waitForFunction(() => /^2 splits, added on \w+ \d+, \d{4}\.$/.test(document.querySelector('#set-dates .stored')?.textContent), null, { timeout: 20000 });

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
  await openSettings();
  assert.deepEqual(await page.$$eval('#settings section', all => all.map(e => e.id)), ['set-account', 'set-delete']);
  assert.ok(!/TimeTree|uest list/.test(await text('#settings') + await text('#account')));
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
  await openSettings();
  await page.click('#set-account [data-act=leave]');
  await door('out');
  assert.equal(await page.evaluate(() => location.hash), '', 'whoever comes next does not land in the settings');
  await signIn(email);
  await inside();
  await unapprove(email);
  await page.reload();
  await door('denied');
});

test('the owner adds and removes guests in the settings, and a page that a removed guest has open closes', options, async () => {
  const card = page, friend = newEmail(), second = await guest(true), owner = await guest(true), query = url => url.pathname.endsWith(':runQuery');
  const row = (who, button = '') => card.locator(`#set-guests [data-guest="${who}"] ${button}`), told = words => card.waitForFunction(words => document.querySelector('#set-guests .says').textContent.includes(words), words, { timeout: 20000 });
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
  await openSettings(card);
  await told('Its rules are probably older than this page');
  await card.unroute(query);
  await card.click('#set-guests [data-do=again]');

  // owners are on the list too, but nobody removes them here
  const other = card.locator('#set-guests li', { hasText: second });
  await other.waitFor();
  assert.equal(await other.locator('button').count(), 0);
  assert.equal(await card.locator('#set-guests li', { hasText: owner }).count(), 0);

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

  // someone is made an owner in Firebase while the page still shows them as a guest
  await row(friend, '[data-do=remove]').click();
  await confirm('I confirm Removal', card, () => approve(friend, true));
  await told('The list shows how it is now');
  await card.locator('#set-guests li', { hasText: friend }).locator('small', { hasText: 'Owner' }).waitFor();
  await approve(friend);
  await card.keyboard.press('Escape');
  await openSettings(card);
  await row(friend, '[data-do=remove]').click();
  await confirm('I confirm Removal', card, async () => assert.ok(await open(), 'nothing has happened yet'));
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

test('a guest can delete their account', options, async () => {
  const email = await guest(), id = () => page.evaluate(() => tree.app.account.person.id);
  await visit();
  await signIn(email);
  await inside();
  const first = await id();
  await openSettings();
  await page.click('#set-delete [data-act=delete]');
  await page.click('#delete-box [data-box=keep]');
  await page.click('#set-delete [data-act=delete]');
  await confirm('I confirm Deletion');
  await door('out');
  assert.match(await text('#door-note'), /account on this site is deleted/);
  await signIn(email);
  await inside();
  assert.notEqual(await id(), first, 'they stay on the guest list, and start over with a new account');
});

test('only the account that the box names is deleted, also if another tab signs in with a different one', options, async () => {
  const wrong = newEmail(), right = await guest(), first = page, second = await first.context().newPage();
  await standIn(second);
  await visit();
  await signIn(wrong);
  await door('denied');
  const id = await page.evaluate(() => import('./js/account.js').then(a => new Promise(tell => a.watch(tell)))).then(person => person.id);
  await page.click('#forget-me');
  await page.click('#delete-box [data-box=next]');
  await page.keyboard.type('I confirm Deletion');
  page = second;
  await page.goto(site.home);
  await door('denied');
  await page.click('#other-account');
  await door('out');
  await signIn(right);
  await inside();
  page = first;
  await inside();
  assert.equal(await page.$eval('#delete-box', e => e.open), false);
  // and if the click comes before the page has noticed
  const answer = await page.evaluate(async id => {
    const a = await import('./js/account.js');
    return a.deletion(id)(() => { throw new Error('it begins'); }).catch(error => [error.code, a.problem(error)]);
  }, id);
  assert.equal(answer[0], 'site/someone-else');
  assert.match(answer[1], /another account by now, so nothing was deleted/);
});

test('an account is deleted in the end if an answer gets lost, or if Google wants a new sign-in first', options, async () => {
  const last = url => url.pathname.endsWith('accounts:delete'), says = words => page.waitForFunction(words => document.querySelector('#delete-box .says').textContent.includes(words), words, { timeout: 20000 });
  const start = async () => {
    await openSettings();
    await page.click('#set-delete [data-act=delete]');
    await confirm('I confirm Deletion');
  };
  await visit();
  await signIn(await guest());
  await inside();
  await page.route(last, async route => {
    await route.fetch();
    await route.abort('connectionreset');
  });
  await start();
  await says('Your sign-in details may still be there');
  await page.unroute(last);
  await page.click('#delete-box [data-box=delete]');           // it is gone already, and now the page notices
  await door('out');
  assert.match(await text('#door-note'), /account on this site is deleted/);

  const email = await guest();
  await signIn(email);
  await inside();
  await page.route(last, route => route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: { code: 400, message: 'CREDENTIAL_TOO_OLD_LOGIN_AGAIN' } }) }));
  await start();
  await says('Google wants you to sign in once more');
  await page.unroute(last);
  const [again] = await Promise.all([page.waitForEvent('popup', { timeout: 30000 }), page.click('#delete-box [data-box=delete]')]);
  await says('sign in once more first');
  await again.close();
  await says('It stopped halfway');
});

test('someone who signed in a while ago does it once more before their account is deleted', options, async () => {
  await visit();
  await signIn(await guest());
  await inside();
  await openSettings();
  // four minutes later by Google's clock. The clock of this computer does not count
  await page.route(url => url.pathname.endsWith('/token'), async route => {
    const answer = await route.fetch(), body = await answer.json(), [head, claims, sign] = body.id_token.split('.'), later = JSON.parse(Buffer.from(claims, 'base64url'));
    later.iat += 240;
    const token = [head, Buffer.from(JSON.stringify(later)).toString('base64url'), sign].join('.');
    await route.fulfill({ response: answer, json: { ...body, id_token: token, access_token: token } });
  });
  const [token] = await Promise.all([page.waitForResponse(url => url.url().includes('/token')), page.click('#set-delete [data-act=delete]')]);
  await token.finished();
  const [popup] = await Promise.all([page.waitForEvent('popup', { timeout: 30000 }), confirm('I confirm Deletion')]);
  await popup.close();
  await page.waitForFunction(() => document.querySelector('#delete-box .says').textContent === 'Nothing was deleted.', null, { timeout: 20000 });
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
  // a virus goes into the same list
  await first.evaluate(() => { location.hash = '#virus/Lyssavirus_rabies'; });
  await first.click('#panel .virus-page [data-keep]');
  await saved(first, 'Saved in General');
  await count(first, '3');
  // and a whole group of viruses
  await first.evaluate(() => { location.hash = '#viruses/Coronaviridae'; });
  await first.click('#open-why');
  await first.click('#vcard [data-keep]');
  await first.waitForFunction(() => !tree.app.favorites.saved.busy && !tree.app.favorites.saved.waiting.length);
  await count(first, '4');
  await other.reload();
  await inside();
  await other.click('#open-favorites');
  await other.waitForSelector('#favorites .row >> nth=3');
  assert.deepEqual(await other.$$eval('#favorites .row > span', all => all.map(e => e.firstChild.textContent)), ['Lion', 'T. rex', 'Rabies virus', 'Coronaviridae']);
  await other.click('#favorites a.row:has-text("Rabies virus")');
  await saved(other, 'Saved in General');
  assert.equal(await other.textContent('#panel h2'), 'Rabies virus');

  // someone else sees nothing of it
  page = await newPage();
  await visit('#Panthera_leo');
  await signIn(await guest());
  await inside();
  await page.waitForFunction(() => tree.app.favorites.saved.loaded);
  assert.equal(await page.evaluate(() => tree.app.favorites.items.length), 0);
  await page.context().close();

  // after deleting the account, nothing is left for the same address
  page = first;
  const id = await page.evaluate(() => tree.app.account.person.id);
  assert.equal(await get('console', `favorites/${id}`), 200);
  await openSettings();
  await page.click('#set-delete [data-act=delete]');
  assert.match(await text('#delete-box'), /Your favorites \(4\)/);
  await confirm('I confirm Deletion');
  await door('out');
  assert.equal(await get('console', `favorites/${id}`), 404);
  await other.context().close();
});

test('no errors', options, () => assert.deepEqual(problems, []));
