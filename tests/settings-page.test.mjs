// Uses the settings like a visitor, in a real browser. Needs Playwright, like page.test.mjs. Run with: node --test tests/settings-page.test.mjs
// Nothing goes to Firebase here: what it would answer is made up below. tests/account.test.mjs does the same with the pretend Firebase.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { standIn } from './helpers/services.mjs';
import { ALWAYS_IN, chromium, launch, serve } from './helpers/website.mjs';

const options = { skip: chromium ? false : 'Playwright is not installed' };
const OWNER = ALWAYS_IN
  .replace("name: 'Guest'", "name: 'Olive Owner'").replace('owner: false', 'owner: true')
  .replace('readGuests = async () => [], addGuest = async () => true, removeGuest = async () => {}', 'readGuests = async () => firebase.guests, addGuest = signIn2, removeGuest = async email => firebase.remove(email)')
  .replace('deletion = () => signIn', 'deletion = () => begin => firebase.deleteAccount(begin)').replace('readDates = async () => null', 'readDates = async () => firebase.readDates()')
  .replace("problem = () => 'test'", "problem = error => error.words ?? ''")
  .replace('signIn2', 'async () => true');
const ANN = 'ann@example.com', BEN = 'ben@example.com', CARLA = 'carla@example.org';
let browser, page, site, guestSite;
const problems = [];

before(async () => {
  if (options.skip) return;
  [site, guestSite, browser] = await Promise.all([serve({ '/js/account.js': OWNER }), serve({ '/js/account.js': ALWAYS_IN }), launch()]);
});
after(async () => {
  await browser?.close();
  site?.close();
  guestSite?.close();
});

const inside = () => page.waitForFunction(() => window.tree?.app.ready && !tree.app.locked && !tree.app.camera.flight && !tree.app.input.glide && !tree.app.tree.active && !document.body.classList.contains('busy'));
async function visit(address = '', at = site, { prepare = () => {}, enters = true } = {}) {
  await page?.context().close();
  page = await (await browser.newContext({ viewport: { width: 1022, height: 760 }, reducedMotion: 'reduce' })).newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => r.status() >= 400 && r.url().startsWith(at.home) && problems.push(`${r.status()} ${r.url()}`));
  await standIn(page);
  await page.addInitScript(([ann, ben, carla]) => {
    window.firebase = {
      guests: [{ email: ann, owner: false }, { email: ben, owner: false }, { email: carla, owner: true }],
      remove: async email => { firebase.guests = firebase.guests.filter(g => g.email !== email); },
      readDates: () => null,
      deleted: 0,
      deleteAccount: async begin => { if (begin()) firebase.deleted++; },
    };
    // the long waits of the box pass at once if a test asks for that
    const later = window.setTimeout;
    window.setTimeout = (act, ms, ...more) => later(act, firebase.hurry && (ms === 20000 || ms === 5000) ? 100 : ms, ...more);
  }, [ANN, BEN, CARLA]);
  await prepare();
  await page.goto(at.home + address);
  if (enters) await inside();
}
/** Keeps files of the site from arriving. Returns what lets them through. */
async function hold(which) {
  const waiting = [], held = route => new Promise(go => waiting.push(() => go(route.continue())));
  await page.route(which, held);
  return async () => {
    await page.unroute(which);
    for (const go of waiting) go();
    return waiting.length;
  };
}
const open = async () => {
  await page.click('#open-account');
  await page.click('#account [data-act=settings]');
  await page.waitForSelector('#settings:not([hidden])');
};
const box = name => page.locator(`#delete-box [data-box=${name}]:visible`), boxOpen = () => page.$eval('#delete-box', e => e.open), says = part => page.textContent(`${part} .says`);
const now = () => page.evaluate(() => ({ address: location.hash, title: document.title, settings: !document.querySelector('#settings').hidden }));
const map = () => page.evaluate(() => ({ rim: tree.app.camera.rim, angle: tree.app.camera.angle, ring: tree.app.camera.ring, open: tree.app.open, group: document.querySelector('#here').textContent }));
const closed = () => page.waitForSelector('#settings', { state: 'hidden' });

test('the settings fill the screen, and every way out leads back to the map as it was', options, async () => {
  await visit('#Felidae');
  await page.waitForFunction(() => document.title !== 'Tree of Life');
  await inside();
  const before = await now(), as = await map(), long = await page.evaluate(() => history.length);
  const ways = { button: () => page.click('#settings [data-act=close]'), Escape: () => page.keyboard.press('Escape'), Back: () => page.goBack() };
  for (const [name, leave] of Object.entries(ways)) {
    await open();
    assert.deepEqual(await now(), { address: '#settings', title: 'Settings · Tree of Life', settings: true });
    assert.deepEqual(await page.$eval('#settings', e => { const { x, y, width, height } = e.getBoundingClientRect(); return [x, y, width, height]; }), [0, 0, 1022, 760]);
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Settings');
    // nothing behind it can be reached
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      assert.ok(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement.closest('#settings')), `Tab ${i}`);
    }
    await page.keyboard.press('/');
    await page.mouse.wheel(0, 300);
    await leave();
    await closed();
    assert.deepEqual([await now(), await map()], [before, as], name);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'open-account', name);
    assert.ok(await page.isVisible('#search'));
  }
  assert.equal(await page.evaluate(() => history.length), long + 1, 'the Back button does not go through the settings again and again');
  // also if they moved the map, and come to the settings with the Forward button
  await page.click('#closer');
  await inside();
  const closer = await map();
  assert.notEqual(closer.rim, as.rim);
  await page.goForward();
  await page.waitForSelector('#settings:not([hidden])');
  await page.click('#settings [data-act=close]');
  await closed();
  await inside();
  assert.deepEqual([await now(), await map()], [before, closer]);
});

test('what is still loading does not open over the settings, and opens after them', options, async () => {
  // a favorite, in a part of the tree that is not there yet
  await visit();
  await page.evaluate(() => localStorage.setItem('favorites', JSON.stringify({ format: 1, lists: [], items: [['Panthera_leo.o563151', 'Lion', 'Panthera leo', 1, '#ffd078', 0]] })));
  await page.reload();
  await inside();
  await page.click('#begin');
  await inside();
  let go = await hold(/\/data\//);
  await page.click('#open-favorites');
  await page.click('#favorites a.row');
  await page.waitForFunction(() => document.body.classList.contains('busy'));
  await open();
  assert.ok(await go() > 0);
  await page.waitForLoadState('networkidle');
  assert.deepEqual(await now(), { address: '#settings', title: 'Settings · Tree of Life', settings: true });
  await page.goBack();
  await closed();
  await inside();
  assert.deepEqual(await now(), { address: '', title: 'Tree of Life', settings: false });

  // links to a tour, an organism and a trace. The map opens, and what the link asks for is not there yet
  for (const [address, shown, title] of [
    ['#tour/life/5', '#tour', /^The story of life/],
    ['#Panthera_leo', '#panel', /^Lion/],
    ['#trace/Panthera_leo.o563151/Panthera_tigris.o42314', '#trace', /Tree of Life$/],
  ]) {
    await visit(address, site, { enters: false, prepare: async () => {
      go = await hold(/\/data\/(tours\.json|search\/|tree\/[1-9])/);
    } });
    await page.waitForFunction(() => window.tree?.app.settings, null, { polling: 5 });
    await page.evaluate(() => tree.app.settings.open());
    assert.ok(await go() > 0);
    await page.waitForLoadState('networkidle');
    assert.deepEqual(await now(), { address: '#settings', title: 'Settings · Tree of Life', settings: true }, address);
    await page.click('#settings [data-act=close]');
    await closed();
    await page.waitForSelector(`${shown}:not([hidden])`);
    await inside();
    assert.equal((await now()).address.split('.')[0], address.split('.')[0]);
    assert.match((await now()).title, title);
    assert.equal(await page.evaluate(() => tree.app.cover), false, address);
  }
});

test('the settings can be opened by their address and loaded again', options, async () => {
  await visit('#settings');
  assert.equal((await now()).settings, true);
  await page.click('#settings [data-act=close]');
  await closed();
  await inside();
  assert.deepEqual(await now(), { address: '', title: 'Tree of Life', settings: false });
  assert.equal((await map()).group, 'All life');

  await visit('#Panthera_leo');
  await page.waitForFunction(() => document.querySelector('#panel h2')?.textContent === 'Lion');
  await open();
  await page.reload();
  await inside();
  assert.equal((await now()).settings, true);
  await page.click('#settings [data-act=close]');
  await page.waitForFunction(() => document.querySelector('#settings').hidden && document.querySelector('#panel h2')?.textContent === 'Lion');
  assert.match((await now()).address, /^#Panthera_leo/);
});

test('a tour waits under the settings', options, async () => {
  await visit('#tour/life/5');
  await page.waitForSelector('#tour:not([hidden])');
  await inside();
  await page.click('[data-tour-play]');
  await open();
  await page.mouse.click(900, 740);
  await page.keyboard.press('ArrowRight');
  await page.click('[data-act=delete]');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  const waited = () => page.evaluate(() => tree.app.guide.waited), before = await waited();
  await page.waitForTimeout(1200);
  assert.equal(await waited(), before, 'its time stands still');
  await page.dblclick('#settings [data-act=close]');
  await closed();
  assert.deepEqual(await page.evaluate(() => [location.hash, tree.app.guide.playing]), ['#tour/life/5', true]);
  await page.waitForFunction(before => tree.app.guide.waited > before, before);
});

test('only the owner has the guest list and TimeTree’s dates there', options, async () => {
  const parts = () => page.$$eval('#settings h2', all => all.map(e => e.firstChild.textContent.trim()));
  await visit('', guestSite);
  await page.click('#begin');
  await open();
  assert.deepEqual(await parts(), ['Account', 'Delete account']);
  assert.match(await page.textContent('#set-account'), /guest@example\.com/);
  await visit();
  await page.click('#begin');
  await open();
  await page.waitForSelector('#set-guests [data-guest]');
  assert.deepEqual(await parts(), ['Account', 'Guest list', 'TimeTree’s dates', 'Delete account']);
  assert.match(await page.textContent('#set-dates .stored'), /^Not added yet/);
  await visit('#settings', site, { prepare: () => page.addInitScript(() => { firebase.readDates = () => Promise.reject(Object.assign(new Error('test'), { code: 'unavailable' })); }) });
  await page.waitForFunction(() => document.querySelector('#set-dates .stored').textContent === 'They did not load. Reload the page to try again.');
});

test('nobody deletes their account by accident', options, async () => {
  await visit();
  await page.evaluate(() => localStorage.setItem('favorites', JSON.stringify({ format: 1, lists: ['Big cats'], items: [['Panthera_leo.o563151', 'Lion', 'Panthera leo', 1, '#ffd078', 0], ['Felidae.o563159', 'Cat family', 'Felidae', 0, '#ffd078', 1]] })));
  await page.goto(`${site.home}#settings`);
  await page.reload();
  await inside();
  const first = async () => {
    await page.click('[data-act=delete]');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Keep my account', 'the Enter key keeps it');
  };
  const second = async () => {
    await first();
    await box('next').dblclick();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'delete-words');
  };
  await first();
  assert.match(await page.textContent('#delete-box'), /Your favorites \(2\), and their categories/);
  await page.keyboard.press('Enter');
  assert.equal(await boxOpen(), false);
  await first();
  await page.keyboard.press('Escape');
  assert.equal(await boxOpen(), false);
  await second();
  assert.equal(await box('delete').isDisabled(), true);
  await page.keyboard.press('Enter');
  for (const wrong of ['I confirm', 'yes', 'I confirm Deletion!', 'I confirm Removal']) {
    await page.fill('#delete-words', wrong);
    assert.equal(await box('delete').isDisabled(), true, wrong);
  }
  await page.fill('#delete-words', '');
  await page.keyboard.type('  i CONFIRM   deletion ');
  assert.equal(await box('delete').isDisabled(), false);
  await page.keyboard.press('Enter');
  assert.ok(await boxOpen(), 'the Enter key deletes nothing');
  await page.keyboard.press('Escape');
  assert.deepEqual([await boxOpen(), (await now()).settings], [false, true], 'the Escape key closes only the box');
  await second();
  assert.equal(await page.inputValue('#delete-words'), '', 'and everything starts over');
  await box('keep').click();
  assert.deepEqual([await boxOpen(), (await now()).settings, await page.evaluate(() => firebase.deleted)], [false, true, 0]);
  await second();
  await page.goBack();
  await closed();
  assert.equal(await boxOpen(), false, 'the browser’s Back button closes both');
});

test('what the box says while an account is deleted, and if that fails', options, async () => {
  await visit('#settings');
  const second = async () => {
    await page.click('[data-act=delete]');
    await box('next').click();
    await page.keyboard.type('I confirm Deletion');
  };
  // Google wants a fresh sign-in first. Meanwhile they can still keep their account, and then nothing is deleted, also if they sign in after that
  await page.evaluate(() => {
    firebase.deleteAccount = async begin => {
      await new Promise(go => { firebase.signedIn = go; });
      firebase.asked = (firebase.asked || 0) + 1;
      if (begin()) await new Promise((done, fail) => Object.assign(firebase, { fail, done: () => { firebase.deleted++; done(); } }));
    };
  });
  await second();
  await box('delete').click();
  assert.match(await says('#delete-box'), /sign in once more/);
  assert.deepEqual([await box('delete').isDisabled(), await box('keep').isDisabled()], [true, false]);
  await box('keep').click();
  await page.evaluate(() => firebase.signedIn());
  await page.waitForFunction(() => firebase.asked === 1);
  assert.deepEqual(await page.evaluate(() => [firebase.deleted, firebase.done === undefined, sessionStorage.length]), [0, true, 0]);
  // the same if the box is open again by then, for another try
  await second();
  await box('delete').click();
  await page.evaluate(() => { firebase.first = firebase.signedIn; });
  await box('keep').click();
  await second();
  await page.evaluate(() => firebase.first());
  await page.waitForFunction(() => firebase.asked === 2);
  assert.deepEqual([await page.evaluate(() => firebase.done === undefined), await says('#delete-box'), await box('delete').isDisabled()], [true, '', false]);
  // nobody is told to sign in after they decided to keep it
  await page.evaluate(() => { firebase.hurry = true; });
  await box('delete').click();
  await page.waitForFunction(() => /^Still waiting for you to sign in/.test(document.querySelector('#delete-box .says').textContent));
  await box('keep').click();
  await second();
  await box('delete').click();
  await box('keep').click();
  await page.waitForTimeout(300);
  assert.equal(await says('#set-delete'), '');
  // some phones never tell that Google's window was closed. Back on the page, they can ask for it again, and only the new one counts
  await second();
  await box('delete').click();
  await page.evaluate(() => { firebase.first = firebase.signedIn; document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForFunction(() => !document.querySelector('#delete-box .danger').disabled);
  assert.equal(await page.isDisabled('#delete-words'), true, 'what they typed stays');
  await box('delete').click();
  await page.evaluate(() => { firebase.hurry = false; firebase.first(); });
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => firebase.done === undefined), true);
  await box('keep').click();

  // from here on there is no way back
  await second();
  await box('delete').click();
  await page.evaluate(() => firebase.signedIn());
  await page.waitForFunction(() => /Deleting/.test(document.querySelector('#delete-box .says').textContent));
  assert.deepEqual([await box('delete').isDisabled(), await box('keep').isDisabled()], [true, true]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  assert.ok(await boxOpen());
  await page.evaluate(() => firebase.fail(Object.assign(new Error('test'), { words: 'No connection.' })));
  await page.waitForFunction(() => document.querySelector('#delete-box .says').textContent === 'No connection.');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('tree-of-life.note') || ''), '');
  // they can try again. If they close Google's window then, it does not say that nothing was deleted
  await page.evaluate(() => {
    firebase.next = firebase.deleteAccount;
    firebase.deleteAccount = async () => { throw new Error('closed'); };
  });
  await box('delete').click();
  await page.waitForFunction(() => document.querySelector('#delete-box .says').textContent === 'It stopped halfway. Try again to finish it.');
  await page.evaluate(() => { firebase.deleteAccount = firebase.next; });
  await box('delete').click();
  await page.evaluate(() => firebase.signedIn());
  await page.waitForFunction(() => /Deleting/.test(document.querySelector('#delete-box .says').textContent));
  await page.evaluate(() => firebase.done());
  await page.waitForFunction(() => !document.querySelector('#delete-box').open);
  assert.deepEqual(await page.evaluate(() => [firebase.deleted, sessionStorage.getItem('tree-of-life.note')]), [1, 'Your account on this site is deleted, with everything that was saved in it.']);
});

test('if only half of it worked, the page says so, also after the settings are closed', options, async () => {
  await visit();
  await page.evaluate(() => localStorage.setItem('favorites', JSON.stringify({ format: 1, lists: [], items: [['Panthera_leo.o563151', 'Lion', 'Panthera leo', 1, '#ffd078', 0]] })));
  await page.reload();
  await inside();
  await page.click('#begin');
  assert.equal(await page.textContent('#open-favorites .count'), '1');
  await open();
  await page.evaluate(() => { firebase.deleteAccount = async begin => { begin(); await new Promise((done, fail) => { firebase.fail = fail; }); }; });
  await page.click('[data-act=delete]');
  await box('next').click();
  await page.keyboard.type('I confirm Deletion');
  await box('delete').click();
  await page.goBack();
  await closed();
  await page.evaluate(() => firebase.fail(Object.assign(new Error('test'), { code: 'site/half-deleted', words: 'Your favorites are deleted.' })));
  await page.waitForFunction(() => !document.querySelector('#toast').hidden && document.querySelector('#toast').textContent === 'Your favorites are deleted.');
  assert.equal(await page.textContent('#open-favorites .count'), '');
  await open();
  await page.click('[data-act=delete]');
  assert.match(await page.textContent('#delete-box'), /Your favorites, if you saved any/);
});

test('removing a guest takes two steps as well, and the keyboard goes on with the next one', options, async () => {
  await visit('#settings');
  const row = email => page.locator(`#set-guests [data-guest="${email}"]`);
  await row(ANN).waitFor();
  assert.equal(await page.textContent('#set-guests h2 small'), '3');
  assert.equal(await row(CARLA).locator('button').count(), 0, 'an owner is not removed here');
  await row(ANN).locator('button').click();
  assert.match(await page.textContent('#delete-box'), /ann@example\.com will not be able to open the site/);
  await box('next').click();
  await page.fill('#delete-words', 'I confirm Deletion');
  assert.equal(await box('delete').isDisabled(), true);
  await page.fill('#delete-words', 'I confirm removal');
  await box('delete').click();
  await row(ANN).waitFor({ state: 'detached' });
  await page.waitForFunction(() => !document.querySelector('#delete-box').open);
  assert.equal(await says('#set-guests'), 'ann@example.com cannot open the site any more.');
  assert.equal(await page.evaluate(() => document.activeElement.closest('li')?.dataset.guest), BEN);
  assert.deepEqual([await now(), await page.evaluate(() => tree.app.cover)], [{ address: '#settings', title: 'Settings · Tree of Life', settings: true }, true], 'and nothing happens on the map');

  // the guest is gone, but the answer gets lost. Whatever they do then, the page shows how it is
  await page.evaluate(() => { firebase.remove = async email => { firebase.guests = firebase.guests.filter(g => g.email !== email); throw Object.assign(new Error('test'), { words: 'No connection.' }); }; });
  await row(BEN).locator('button').click();
  await box('next').click();
  await page.keyboard.type('I confirm Removal');
  await box('delete').click();
  await page.waitForFunction(() => document.querySelector('#delete-box .says').textContent === 'No connection.');
  await box('keep').click();
  await row(BEN).waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.querySelector('#set-guests .says').textContent === 'ben@example.com cannot open the site any more.');

  // and if the list itself does not load
  await page.evaluate(() => Object.defineProperty(firebase, 'guests', { get() { throw new Error('test'); } }));
  await page.click('#settings [data-act=close]');
  await closed();
  await page.evaluate(() => tree.app.settings.open());
  await page.click('#set-guests [data-do=again]');
  await page.waitForFunction(() => document.activeElement.dataset.do === 'again');
});

test('no errors', options, () => assert.deepEqual(problems, []));
