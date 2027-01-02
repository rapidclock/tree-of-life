// Uses the map and the pages of the viruses in a real browser. Needs Playwright, like page.test.mjs. Run with: node --test tests/virus-page.test.mjs
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { standIn } from './helpers/services.mjs';
import { ALWAYS_IN, chromium, devices, launch, serve } from './helpers/website.mjs';

const options = { skip: chromium ? false : 'Playwright is not installed' }, MAC = { width: 1288, height: 760 };
let browser, page, site, down = false;
const problems = [];

before(async () => {
  if (options.skip) return;
  [site, browser] = await Promise.all([serve({ '/js/account.js': ALWAYS_IN }), launch()]);
});
after(async () => {
  await browser?.close();
  site?.close();
});

/** Waits until nothing moves, nothing loads, and only one of the two maps is there. */
const still = () => page.waitForFunction(() => {
  const { app } = window.tree ?? {}, v = app?.viruses;
  if (!app?.ready || app.locked || app.camera.flight || app.growth || app.tree.active || document.body.classList.contains('busy')) return false;
  return !v.map || (!v.map.camera.flight && !v.crossing && v.sky.tree === +!v.on && v.sky.glow === +v.on);
});
/** `motion`: with flights, as for most visitors. `inside`: someone on the guest list is signed in. */
async function visit(address, { motion = false, phone = false, viewport = MAC, at = site, inside = true, prepare = () => {} } = {}) {
  await page?.context().close();
  const { defaultBrowserType, ...device } = devices['iPhone 13'];
  page = await (await browser.newContext({ ...(phone && { ...device, deviceScaleFactor: 1 }), viewport, reducedMotion: motion ? 'no-preference' : 'reduce' })).newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => r.status() >= 400 && r.url().startsWith(site.home) && problems.push(`${r.status()} ${r.url()}`));
  await standIn(page);
  await page.route('**/data/viruses/*.json?*', route => (down ? route.abort() : route.continue()));
  await prepare();
  await page.goto(at.home + address);
  if (!inside) return;
  await still();
  if (address) await page.waitForFunction(() => document.title !== 'Tree of Life');
  await still();
}
const text = async selector => (await page.innerText(selector)).replace(/\s+/g, ' ').trim(), here = () => page.evaluate(() => decodeURIComponent(location.hash));
const now = () => page.evaluate(() => {
  const { app } = window.tree, v = app.viruses;
  return { on: v.on, lit: v.lit?.found.size ?? 0, hosts: v.hosting?.points.length ?? 0, panel: app.panelOn && document.querySelector('#panel h2').textContent, whole: app.camera.isRound && Math.abs(app.camera.rim / app.camera.pose.rim - 1) < .01, all: v.map?.isHome };
});
const heading = name => page.waitForFunction(name => document.querySelector('#panel h2')?.textContent === name, name);
const loaded = () => page.waitForFunction(() => window.tree.app.viruses.map);
/** Where a species or a group is on the screen. */
const place = name => page.evaluate(name => {
  const { viruses, map } = window.tree.app.viruses, thing = viruses.named(name);
  return map.camera.toScreen(...(thing.kind === 'species' ? [viruses.xOf(thing.i), viruses.yOf(thing.i)] : [thing.x, thing.y]));
}, name);
/** Keeps files of the site from arriving. Returns what lets them through. */
async function hold(which) {
  const waiting = [], held = route => new Promise(go => waiting.push(() => go(route.continue())));
  await page.route(which, held);
  return async () => {
    await page.unroute(which, held);
    for (const go of waiting) go();
    return waiting.length;
  };
}
/** What the browser shows above the page, and if the settings are open. */
const bar = () => page.evaluate(() => [decodeURIComponent(location.hash), document.title, !document.querySelector('#settings').hidden]), SETTINGS = ['#settings', 'Settings · Tree of Life', true];
async function closeSettings(back) {
  assert.equal(await text('#settings .top'), `Back to the ${back}`);
  await page.click('#settings [data-act=close]');
  await page.waitForSelector('#settings', { state: 'hidden' });
  await still();
}
/** Names on the map that can be read. */
const shown = () => page.$$eval('.vlabel.on', all => all.map(e => e.querySelector('b').textContent).filter(Boolean));

test('the arrow and the menu lead to the viruses and back, and the two maps are never side by side', options, async () => {
  await visit('', { motion: true });
  assert.ok(!await page.isVisible('#to-viruses'), 'not on the opening page');
  await page.click('#begin');
  await loaded();
  await still();
  assert.deepEqual([(await now()).on, (await now()).whole], [false, true]);
  await page.click('#to-viruses');
  await still();
  assert.equal(await here(), '#viruses');
  assert.equal(await page.title(), 'Viruses · Tree of Life');
  assert.deepEqual([(await now()).on, (await now()).all], [true, true]);
  for (const name of ['Riboviria', 'Duplodnaviria', 'Varidnaviria', 'Floreoviria', 'No realm yet']) assert.ok((await shown()).includes(name), `${name} has no name on the map`);
  assert.ok(!await page.isVisible('#timeline'), 'the viruses have no timeline');

  // zooming out ends at all viruses
  await page.mouse.move(700, 300);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 600);
  await page.waitForFunction(() => !tree.app.input.glide);
  await still();
  assert.deepEqual([(await now()).on, (await now()).all], [true, true]);

  await page.click('#brand');
  assert.equal(await page.getAttribute('#places [data-place="viruses"]', 'aria-checked'), 'true');
  await page.click('#places [data-place="tree"]');
  await still();
  assert.equal(await here(), '');
  assert.deepEqual([(await now()).on, (await now()).whole], [false, true]);
  await page.goBack();
  await still();
  assert.ok((await now()).on, 'Back leads to the viruses again');
  await page.keyboard.press('Tab');
  await page.focus('#brand');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await still();
  assert.ok(!(await now()).on, 'the menu works with the keyboard');
});

test('a written page tells what a virus is, with sources, and its hosts light up on the tree', options, async () => {
  await visit('#virus/Lyssavirus_rabies');
  await heading('Rabies virus');
  assert.match(await text('#panel .status'), /^Virus in the family Rhabdoviridae, realm Riboviria\.$/);
  assert.match(await text('#panel .credit'), /NIAID, CC BY 2\.0, source/);
  assert.match(await text('#panel .story'), /A virus of the nervous system\. .* World Health Organization, Rabies/);
  assert.equal(await page.locator('#panel .unchecked').count(), 0);
  await page.click('#panel [data-show-hosts]');
  await still();
  assert.equal(await here(), '#virus/Lyssavirus_rabies/hosts');
  const { on, hosts, panel } = await now(), known = await page.evaluate(() => tree.app.viruses.hosting.points.map(p => tree.app.names.about(p).name));
  assert.deepEqual([on, panel], [false, 'Rabies virus']);
  assert.ok(hosts > 8 && known.includes('Homo sapiens') && known.includes('Canis lupus familiaris'), known.join(', '));
  assert.equal(await page.locator('#threads .thread').count(), hosts, 'one dotted line for each');
  await page.waitForFunction(() => document.querySelectorAll('.label.on.selected').length > 7);
  assert.match(await text('#caption'), /^What Rabies virus infects related by descent infected/);
  await page.goBack();
  await still();
  assert.deepEqual([(await now()).on, (await now()).hosts, await here()], [true, 0, '#virus/Lyssavirus_rabies']);

  // a step of its relatives shows that group, and the page stays
  await page.click('#panel .rung:has-text("Mononegavirales")');
  await still();
  assert.equal(await text('#trail [aria-current]'), 'Mononegavirales');
  assert.equal((await now()).panel, 'Rabies virus');
  await page.click('#panel .adds button:has-text("Ebola virus")');
  await heading('Ebola virus');
  await page.click('#panel .close');
  assert.ok(!await page.isVisible('#panel'));
});

test('a page without a written text says so, and leads to the organisms on the tree', options, async () => {
  await visit('#virus/Mardivirus_gallidalpha2');
  assert.match(await text('#panel .unchecked'), /Nobody has checked it one by one/);
  assert.match(await text('#panel [data-hosts]'), /Recorded in .*Chicken .*From Virus-Host DB/);
  await page.click('#panel [data-hosts] button:has-text("Chicken")');
  await heading('Chicken');
  await still();
  assert.ok(!(await now()).on, 'it is on the tree');
  const part = '#panel [data-part="viruses"]';
  await page.waitForSelector(`${part} button.main`);
  const [, count] = /(\d+) species of viruses are recorded in it/.exec(await text(part)) ?? assert.fail(await text(part));
  await page.click(`${part} button.main`);
  await still();
  assert.deepEqual([(await now()).on, (await now()).lit], [true, +count]);
  assert.match(await here(), /^#viruses\/in\/Gallus_gallus\.o\d+$/);
  assert.match(await text('#caption'), new RegExp(`^Viruses found in: Chicken ${count} species, in \\d of the 10 realms`));
  await page.click('#caption [data-unlight]');
  await still();
  assert.deepEqual([(await now()).lit, (await now()).panel, (await now()).all], [0, false, true]);
});

test('a group is opened on the map, tells what its members share, and lights up', options, async () => {
  await visit('#viruses');
  await page.mouse.click(...await place('Duplodnaviria'));
  await still();
  assert.match(await here(), /^#viruses\//);
  await visit('#viruses/Negarnaviricota');
  assert.match(await text('#trail'), /^All viruses.*Negarnaviricota$/);
  await page.click('#open-why');
  assert.match(await text('#vgroup'), /^Negarnaviricota Phylum in the realm Riboviria · [\d,]+ species/);
  assert.match(await text('#vgroup'), /What they have in common/);
  assert.match(await text('#vgroup'), /Its branches/);
  const bright = () => page.evaluate(() => tree.app.viruses.map.pointed?.name ?? '');
  const row = page.locator('#vgroup .parts button').first(), name = (await row.locator('span').evaluate(e => e.firstChild.textContent)).trim();
  await row.hover();
  await page.waitForFunction(name => tree.app.viruses.map.pointed?.name === name, name);
  await page.mouse.move(900, 20);
  await page.waitForFunction(() => !tree.app.viruses.map.pointed);
  assert.equal(await bright(), '');
  await row.click();
  await still();
  assert.equal(await text('#vgroup h2'), name);
  assert.equal(await here(), `#viruses/${name}`);
  await page.click('#trail button:has-text("All viruses")');
  await still();
  assert.deepEqual([(await now()).all, await here()], [true, '#viruses']);
});

test('the search finds viruses beside organisms', options, async () => {
  await visit('#Panthera_leo');
  await loaded();
  const ask = async question => {
    await page.fill('#question', question);
    await page.waitForFunction(question => tree.app.finder.asked === question, question);
    return text('#answers');
  };
  assert.match(await ask('rabies'), /^Rabies is a disease caused by this virus\. Rabies virus Lyssavirus rabies Virus/);
  assert.match(await ask('corona virus'), /Viruses SARS-CoV-2 Betacoronavirus pandemicum Virus/);
  assert.match(await ask('norovrius'), /^Did you mean “norovirus”\? Norovirus Genus of viruses/);
  assert.match(await ask('lion'), /^(?!Viruses)/, 'an animal comes first');
  assert.match(await ask('virus'), /Viruses/);
  await ask('tobacco mosaic');
  await page.press('#question', 'Enter');
  await heading('Tobacco mosaic virus');
  await still();
  assert.ok((await now()).on);
  await ask('tiger');
  await page.press('#question', 'Enter');
  await heading('Tiger');
  await still();
  assert.ok(!(await now()).on, 'an organism leads back to the tree');
});

test('links to groups that are not one branch, and links that are wrong', options, async () => {
  await visit('#viruses/in/Escherichia_coli');
  assert.ok((await now()).lit > 500);
  assert.match(await text('#caption'), /^Viruses found in: E\. coli/);
  for (const [address, message] of [['#virus/Nothing_like_this', /not in this version of the official list/], ['#virus/%E0%A4%A', /not in this version of the official list/], ['#viruses/in/Nothing_like_this', /not in this version of the tree/]]) {
    await visit(address);
    assert.match(await text('#toast'), message);
    assert.deepEqual([(await now()).on, (await now()).all], [true, true], address);
  }
});

test('without the files of the viruses the tree still works, and a later try succeeds', options, async () => {
  down = true;
  try {
    await visit('#Panthera_leo');
    await page.waitForFunction(() => /did not load/.test(document.querySelector('#panel [data-part="viruses"]').textContent));
    await page.click('#brand');
    assert.match(await text('#places'), /On a map of their own/);
    await page.click('#places [data-place="viruses"]');
    await page.waitForFunction(() => /The viruses did not load/.test(document.querySelector('#toast').textContent));
    assert.equal((await now()).on, false);
    await page.click('#open-about');
    await page.waitForSelector('#about h2');
    assert.equal(await page.locator('#about [role=tab]').count(), 0, 'About explains the tree alone');
    await page.keyboard.press('Escape');
  } finally {
    down = false;
  }
  await page.click('#brand');
  await page.click('#places [data-place="viruses"]');
  await loaded();
  await still();
  assert.ok((await now()).on);
  await page.click('#open-about');
  await page.waitForSelector('#about-viruses:visible');
  assert.match(await text('#about-viruses'), /17,554 species of viruses that have an official name/);
  await page.click('#about-tab-tree');
  assert.ok(await page.isVisible('#about-tree') && !await page.isVisible('#about-viruses'));
});

test('the door is before the viruses too', options, async () => {
  const guarded = await serve({ '/js/account.js': ALWAYS_IN.replace(/export const watch = .*/, 'export const watch = tell => { window.letIn = () => tell({ id: "test", email: "guest@example.com", name: "Guest" }); tell(null); };') });
  try {
    await visit('#virus/Lyssavirus_rabies', { at: guarded, inside: false });
    await page.waitForSelector('#sign-in');
    await page.waitForTimeout(300);
    assert.deepEqual(await page.evaluate(() => [tree.app.locked, tree.app.viruses.on, !!tree.app.viruses.map, document.querySelector('#panel').hidden]), [true, false, false, true]);
    await page.click('#open-about');
    await page.waitForSelector('#about h2');
    await page.keyboard.press('Escape');
    assert.deepEqual(await page.evaluate(() => performance.getEntriesByType('resource').map(e => e.name).filter(name => name.includes('data/viruses/'))), [], 'nothing about viruses is loaded before the door opens');
    await page.evaluate(() => window.letIn());
    await heading('Rabies virus');
    await still();
    assert.deepEqual([(await now()).on, await here()], [true, '#virus/Lyssavirus_rabies']);
  } finally {
    guarded.close();
  }
});

test('tours, traces and favorites lead from the viruses to the tree', options, async () => {
  await visit('#tour/life/5');
  await page.evaluate(() => { location.hash = '#viruses/in/Homo_sapiens'; });
  await page.waitForSelector('#caption:visible');
  await still();
  const gap = await page.evaluate(() => document.querySelector('#resume').getBoundingClientRect().top - document.querySelector('#caption').getBoundingClientRect().bottom);
  assert.ok(gap >= 0 && gap < 20, `the way back to the tour stands under the title, not ${gap} pixels away`);
  await page.click('#resume [data-tour-back]');
  await page.waitForSelector('#tour:visible');
  await still();
  assert.deepEqual([(await now()).on, (await now()).lit, await here()], [false, 0, '#tour/life/5']);

  await visit('#Panthera_leo');
  await page.click('#panel [data-trace]');
  await page.click('#panel [data-keep]');
  await loaded();
  await page.click('#brand');
  await page.click('#places [data-place="viruses"]');
  await still();
  assert.equal(await now().then(n => n.on), true);
  await page.click('#open-trace');
  await page.waitForSelector('#trace:visible');
  await still();
  assert.deepEqual([(await now()).on, (await here()).startsWith('#trace/')], [false, true]);
  await page.goBack();
  await still();
  assert.ok((await now()).on);
  await page.click('#open-tours');
  await page.click('#tours [data-tour]');
  await page.waitForSelector('#tour:visible');
  await still();
  assert.equal((await now()).on, false);
  assert.ok(!await page.isVisible('#vcard') && !await page.isVisible('#to-tree'));
});

/** Opens the site for someone who has favorites. `items`: as they are in the database, see `pack` in favorites.js. */
const visitWith = (address, lists, items, more) => visit(address, { ...more, prepare: async () => {
  await page.addInitScript(text => localStorage.getItem('favorites') ?? localStorage.setItem('favorites', text), JSON.stringify({ format: 1, lists, items }));
  await more?.prepare?.();
} });
const database = () => page.evaluate(() => JSON.parse(localStorage.getItem('favorites')));
/** The list on the screen: [category, name, name, ...] for each category. */
const favorites = () => page.$$eval('#favorites section', all => all.map(s => [s.querySelector('h3').firstChild.textContent.trim(), ...[...s.querySelectorAll('.row > span')].map(e => e.firstChild.textContent)]));
/** Every row of it: [its medal, its name, what stands below the name]. */
const rows = () => page.$$eval('#favorites .row', all => all.map(e => [e.querySelector('.medal').className, e.querySelector('span').firstChild.textContent, [...e.querySelectorAll('small')].map(s => s.textContent).join(' | ')]));
const LION = ['Panthera_leo.o563151', 'Lion', 'Panthera leo', 0, '#ffb35c', 0], REX = ['Tyrannosaurus_rex.p54833', 'T. rex', 'Tyrannosaurus rex', 0, '#5fe3c8', -1];

test('viruses are saved beside organisms, and open from the list on their own map', options, async () => {
  await visitWith('#virus/Lyssavirus_rabies', ['Big cats'], [LION, REX]);
  const keep = '#panel [data-keep]', color = await page.evaluate(() => tree.app.viruses.thing.realm.color);
  assert.equal(await text('#panel .actions'), 'Show its hosts on the tree Save to favorites', 'it cannot be traced');
  await page.click(keep);
  assert.deepEqual([await text(keep), await text('#open-favorites .count')], ['Saved in General', '3']);
  await page.fill('#new-list', 'Diseases');
  await page.press('#new-list', 'Enter');
  assert.equal(await text(keep), 'Saved in Diseases');
  assert.deepEqual(await database(), { format: 1, lists: ['Big cats', 'Diseases'], items: [LION, REX, ['virus/Lyssavirus_rabies.ICTV19710311', 'Rabies virus', 'Lyssavirus rabies', 0, color, 1]] }, 'what was there before stays as it was');

  // the button stays with the page while the tree shows the hosts, and the next virus goes into the same category
  await page.click('#panel [data-show-hosts]');
  await still();
  assert.deepEqual([(await now()).on, await text(keep)], [false, 'Saved in Diseases']);
  await page.evaluate(() => { location.hash = '#virus/Mardivirus_gallidalpha2'; });
  await heading('Gallid alphaherpesvirus 2');
  await still();
  await page.click(keep);
  assert.equal(await text(keep), 'Saved in Diseases');

  // from the tree
  await page.evaluate(() => { location.hash = '#Panthera_leo'; });
  await heading('Lion');
  await still();
  await page.click('#open-favorites');
  assert.deepEqual(await favorites(), [['General', 'T. rex'], ['Big cats', 'Lion'], ['Diseases', 'Rabies virus', 'Gallid alphaherpesvirus 2']]);
  assert.deepEqual(await page.$$eval('#favorites .medal', all => all.map(e => e.className)), ['medal photo', 'medal photo', 'medal virus', 'medal star']);
  await page.click('#favorites a.row:has-text("Rabies virus")');
  await heading('Rabies virus');
  await still();
  assert.deepEqual([(await now()).on, await here(), await page.isVisible('#favorites')], [true, '#virus/Lyssavirus_rabies', false]);
  await page.goBack();
  await heading('Lion');
  await still();
  assert.equal((await now()).on, false);

  // a trace can start from what is on the tree
  await page.click('#open-trace');
  await page.click('#trace [data-pick-one]');
  assert.deepEqual(await page.$$eval('#shelf .grid:first-of-type button', all => all.map(e => e.textContent)), ['Lion', 'T. rex']);

  // out of the list, and out of the page
  await page.click('#open-favorites');
  await page.click('#favorites [data-edit]');
  await page.click('#favorites [aria-label="Remove Rabies virus"]');
  assert.deepEqual(await favorites(), [['General', 'T. rex'], ['Big cats', 'Lion'], ['Diseases', 'Gallid alphaherpesvirus 2']]);
  await page.click('#favorites [data-edit]');
  await page.click('#favorites a.row:has-text("Gallid")');
  await heading('Gallid alphaherpesvirus 2');
  await still();
  await page.click(keep);
  await page.click('#panel [data-unkeep]');
  assert.equal(await text(keep), 'Save to favorites');
  assert.deepEqual(await database(), { format: 1, lists: ['Big cats', 'Diseases'], items: [LION, REX] });
});

test('groups of viruses are saved on their card, also one with several names, and the viruses without a realm', options, async () => {
  const keep = '#vcard [data-keep]', open = async name => {
    await page.evaluate(name => { location.hash = `#viruses/${name}`; }, name);
    await page.waitForFunction(name => document.title.startsWith(name), name === 'No_realm' ? 'No realm yet' : name);
    await still();
    if (!await page.isVisible('#vgroup')) await page.click('#open-why');
  };
  // this one was saved as a class. The map shows it as one group with its only order and its phylum
  const herpes = ['viruses/Herviviricetes.ICTV201907122', 'Herviviricetes', 'Herviviricetes', 0, '#8fb4ff', 0];
  await visitWith('#viruses/Coronaviridae', ['Diseases'], [LION, herpes]);
  await page.click('#open-why');
  assert.match(await text('#vgroup'), /^Coronaviridae Family in the realm Riboviria · 54 species Save to favorites /);
  await page.click(keep);
  assert.equal(await text(keep), 'Saved in General');
  await page.click('#vcard [data-into="Diseases"]');
  assert.deepEqual([await text(keep), await text('#open-favorites .count')], ['Saved in Diseases', '3']);
  await open('Alphacoronavirus');
  await page.click(keep);
  await open('No_realm');
  await page.click(keep);
  const colors = await page.evaluate(() => ['Riboviria', 'No_realm'].map(name => tree.app.viruses.viruses.named(name).color)), [first, ...others] = (await database()).items.slice(2);
  assert.deepEqual(first, ['viruses/Coronaviridae.ICTV19750006', 'Coronaviridae', 'Coronaviridae', 0, colors[0], 0]);
  assert.deepEqual(others, [['viruses/Alphacoronavirus.ICTV20091081', 'Alphacoronavirus', 'Alphacoronavirus', 1, colors[0], 0], ['viruses/No_realm', 'No realm yet', '', 0, colors[1], 0]]);

  // the card of the order knows that it is saved as a class, and can take it out again
  await open('Herpesvirales');
  assert.equal(await text(keep), 'Saved in Diseases');
  await page.click('#open-favorites');
  assert.deepEqual(await rows(), [['medal photo', 'Lion', 'Panthera leo'], ['medal star', 'Herviviricetes', 'Class of viruses'], ['medal star', 'Coronaviridae', 'Family of viruses'], ['medal star', 'Alphacoronavirus', 'Genus of viruses'], ['medal star', 'No realm yet', 'Viruses without a realm']]);
  await page.click('#favorites [data-favorites-shut]');
  await page.click(keep);
  await page.click('#vcard [data-unkeep]');
  assert.equal(await text(keep), 'Save to favorites');
  assert.equal((await database()).items.length, 4);

  // from the tree
  await page.evaluate(() => { location.hash = '#Panthera_leo'; });
  await heading('Lion');
  await still();
  await page.click('#open-trace');
  await page.click('#trace [data-pick-one]');
  assert.deepEqual(await page.$$eval('#shelf .grid:first-of-type button', all => all.map(e => e.textContent)), ['Lion'], 'viruses cannot be traced');
  for (const [name, hash] of [['Coronaviridae', '#viruses/Coronaviridae'], ['No realm yet', '#viruses/No_realm']]) {
    await page.click('#open-favorites');
    await page.click(`#favorites a.row:has-text("${name}")`);
    await page.waitForFunction(name => document.title.startsWith(name), name);
    await still();
    assert.deepEqual([(await now()).on, await here(), await page.isVisible('#favorites')], [true, hash, false]);
  }

  // for some minutes after an update, the browser can still have the map from before the groups had numbers
  const before = async () => page.route('**/data/viruses/map.json*', async route => {
    const { numbers, ...map } = await (await route.fetch()).json();
    await route.fulfill({ json: map });
  });
  await visitWith('#viruses/Coronaviridae', [], [first.with(5, -1)], { prepare: before });
  await page.click('#open-why');
  assert.match(await text('#vgroup'), /^Coronaviridae Family in the realm Riboviria · 54 species Closest relatives /);
  await page.click('#open-favorites');
  assert.deepEqual(await rows(), [['medal star', 'Coronaviridae', '']]);
  await page.click('#favorites a.row');
  await page.waitForSelector('#favorites', { state: 'hidden' });
  assert.equal(await here(), '#viruses/Coronaviridae');
});

test('saved viruses and groups are found by their number when they have another name, and the site says so if they are gone', options, async () => {
  let go;
  const star = '#8fb4ff', renamed = ['virus/Former_name.ICTV19710311', 'A former name', 'Former name', 0, star, -1], gone = ['virus/Gone_virus.ICTV1', 'A virus that is gone', 'Gone virus', 0, star, -1];
  // what ICTV really changed in March 2026: a new name for a realm and a genus, and a subfamily that was split. The last one only stands for a family that was split and kept its name
  const groups = [['viruses/Monodnaviria.ICTV201907161', 'Monodnaviria', 'Monodnaviria', 0, star, -1], ['viruses/Hepacivirus.ICTV19910116', 'Hepacivirus', 'Hepacivirus', 1, star, -1],
    ['viruses/Hamaparvovirinae.ICTV201907324', 'Hamaparvovirinae', 'Hamaparvovirinae', 0, star, -1], ['viruses/Filoviridae.ICTV2', 'Filoviridae', 'Filoviridae', 0, star, -1]];
  await visitWith('#Panthera_leo', [], [renamed, gone, ...groups], { prepare: async () => { go = await hold(/\/data\/viruses\//); } });
  await page.click('#open-favorites');
  assert.deepEqual(await rows(), [['medal star', 'A former name', 'Former name'], ['medal star', 'A virus that is gone', 'Gone virus'], ...groups.map(([, name]) => ['medal star', name, ''])]);
  await go();
  await loaded();
  assert.deepEqual(await rows(), [
    ['medal virus', 'Rabies virus', 'Lyssavirus rabies | Saved as A former name'], ['medal star', 'A virus that is gone', 'Gone virus | No longer in the official list'],
    ['medal star', 'Floreoviria', 'Realm of viruses | Saved as Monodnaviria'], ['medal star', 'Orthohepacivirus', 'Genus of viruses | Saved as Hepacivirus'],
    ['medal star', 'Hamaparvovirinae', 'No longer in the official list'], ['medal star', 'Filoviridae', 'Family of viruses | Split or joined with another since you saved it']]);

  for (const name of ['gone', 'Hamaparvovirinae']) {
    await page.click(`#favorites a.row:has-text("${name}")`);
    await page.waitForFunction(() => /no longer in the official list of viruses/.test(document.querySelector('#toast').textContent));
    await still();
    assert.deepEqual([(await now()).on, (await now()).panel], [false, 'Lion'], 'the visitor stays where they are');
    await page.evaluate(() => { document.querySelector('#toast').textContent = ''; });
    await page.click('#open-favorites');
  }

  await page.click('#favorites a.row:has-text("Rabies virus")');
  await heading('Rabies virus');
  await still();
  assert.equal(await text('#panel [data-keep]'), 'Saved in General');
  await page.click('#panel [data-keep]');
  await page.click('#panel [data-unkeep]');
  assert.deepEqual((await database()).items, [gone, ...groups]);

  // the list can also remove what has another name now, and what is gone
  await page.click('#open-favorites');
  await page.click('#favorites a.row:has-text("Floreoviria")');
  await page.waitForFunction(() => document.title.startsWith('Floreoviria'));
  await still();
  await page.click('#open-favorites');
  await page.click('#favorites [data-edit]');
  for (const name of ['Floreoviria', 'Hamaparvovirinae', 'A virus that is gone']) await page.click(`#favorites [aria-label="Remove ${name}"]`);
  assert.deepEqual((await database()).items, [groups[1], groups[3]]);

  // the same address in a new window
  await visit('#virus/Former_name.ICTV19710311');
  await heading('Rabies virus');
  await visit('#virus/Former_name.ICTV19710311/hosts');
  assert.ok((await now()).hosts > 8);
  await visit('#viruses/Monodnaviria.ICTV201907161');
  assert.match(await page.title(), /^Floreoviria/);

  down = true;
  try {
    await visitWith('#Panthera_leo', [], [renamed]);
    await page.click('#open-favorites');
    await page.click('#favorites a.row');
    await page.waitForFunction(() => /The viruses did not load/.test(document.querySelector('#toast').textContent));
    assert.deepEqual([(await now()).on, (await now()).panel], [false, 'Lion']);
  } finally {
    down = false;
  }
});

test('the settings lie over the viruses as well, and lead back to where the visitor was', options, async () => {
  const map = async () => [await now(), await bar(), ...await page.evaluate(() => { const { x, y, k } = tree.app.viruses.map.camera; return [x, y, k]; })];
  await visit('#viruses');
  for (const [address, title, back] of [['#virus/Lyssavirus_rabies/hosts', 'Hosts of Rabies virus', 'tree'], ['#virus/Lyssavirus_rabies', 'Rabies virus', 'viruses'], ['#viruses/in/Gallus_gallus', 'Viruses found in Chicken', 'viruses'], ['#viruses/Negarnaviricota', 'Negarnaviricota', 'viruses']]) {
    await page.evaluate(address => { location.hash = address; }, address);
    await page.waitForFunction(title => document.title === title, `${title} · Tree of Life`);
    await still();
    const before = await map();
    await page.click('#open-account');
    await page.click('#account [data-act=settings]');
    assert.deepEqual(await bar(), SETTINGS);
    for (const part of ['#stage', '#places', '#vcard', '#vchips', '#caption', '#badge', '#to-viruses', '#to-tree']) assert.ok(await page.$eval(part, e => e.inert), `${part} can still be reached`);
    await closeSettings(back);
    assert.deepEqual(await map(), before, address);
  }

  // in a frame that does not let the address change
  await page.evaluate(() => { history.pushState = () => { throw new Error('test'); }; });
  const before = [await bar(), await map()];
  await page.evaluate(() => tree.app.settings.open());
  assert.deepEqual(await bar(), [before[0][0], SETTINGS[1], true]);
  await closeSettings('viruses');
  assert.deepEqual([await bar(), await map()], before);

  // on the way from the viruses to the tree. The flight goes on under them
  await visit('#viruses', { motion: true });
  await page.evaluate(() => {
    document.querySelector('#to-tree').click();
    tree.app.settings.open();
  });
  assert.ok((await now()).on);
  await still();
  assert.deepEqual([await bar(), (await now()).on], [SETTINGS, false]);
  await closeSettings('tree');
  assert.deepEqual([await bar(), (await now()).on, (await now()).whole], [['', 'Tree of Life', false], false, true]);
});

test('viruses that are still loading do not open over something that was asked for later', options, async () => {
  let go;
  const ask = async () => {
    await visit('', { prepare: async () => { go = await hold('**/data/viruses/*.json?*'); } });
    await page.click('#begin');
    await still();
    await page.click('#brand');
    await page.click('#places [data-place="viruses"]');
    await page.waitForFunction(() => document.body.classList.contains('busy'));
  };
  await ask();
  await page.evaluate(() => tree.app.settings.open());
  assert.ok(await go() > 0);
  await loaded();
  await still();
  assert.deepEqual([await bar(), (await now()).on], [SETTINGS, false]);
  await closeSettings('tree');
  assert.deepEqual([await bar(), (await now()).on], [['', 'Tree of Life', false], false]);

  // an organism that takes even longer
  await ask();
  const comes = await hold('**/data/tree/*');
  await page.evaluate(async () => {
    const { list } = await tree.app.search.find('Panthera leo', 5);
    tree.open(list[0].number);
  });
  await go();
  await loaded();
  assert.ok(await comes() > 0);
  await heading('Lion');
  await still();
  assert.deepEqual([(await now()).on, (await here()).split('.')[0]], [false, '#Panthera_leo']);
});

test('the graphics come back after they were lost', options, async () => {
  await visit('#viruses/Riboviria');
  const light = () => page.evaluate(() => {
    const { app } = window.tree, { gl } = app.scene.painter, { width, height } = gl.canvas, dots = new Uint8Array(width * height * 4);
    app.viruses.draw(0, 1);
    app.scene.painter.draw({ veil: 0, night: 1, after: dpr => app.viruses.draw(1, dpr), camera: app.camera, shift: 0, now: 2, grown: false, fade: [1, 1], colors: app.sky.colors, drift: [0, 0], time: 1, heat: 0 });
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, dots);
    let bright = 0;
    for (let i = 0; i < dots.length; i += 4) bright += dots[i + 2] > 120;
    return bright;
  });
  const before = await light();
  assert.ok(before > 2000, `only ${before} bright dots`);
  await page.evaluate(() => {
    window.lost = window.tree.app.scene.painter.gl.getExtension('WEBGL_lose_context');
    window.lost.loseContext();
  });
  await page.waitForFunction(() => !tree.app.scene.painter);
  await page.evaluate(() => window.lost.restoreContext());
  await page.waitForFunction(() => tree.app.scene.painter);
  await page.waitForTimeout(600);
  const after = await light();
  assert.ok(Math.abs(after / before - 1) < .1, `${before} bright dots before, ${after} after`);
});

test('on a phone everything can be reached with a finger', options, async () => {
  for (const viewport of [{ width: 390, height: 664 }, { width: 320, height: 568 }, { width: 750, height: 342 }]) {
    const size = `${viewport.width} x ${viewport.height}`;
    await visit('#viruses', { phone: true, viewport });
    /** Buttons that are too small, stick out, or lie under something else. */
    const clumsy = (buttons = '.sign, #open-why, #zoom button, #caption button, #badge, #panel .close') => page.evaluate(buttons => {
      const out = document.documentElement.scrollWidth > innerWidth ? ['the page is too wide'] : [];
      for (const e of document.querySelectorAll(buttons)) {
        const b = e.getBoundingClientRect();
        if (!b.width || getComputedStyle(e).visibility === 'hidden') continue;
        const name = e.id || e.textContent || e.className, over = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        if (b.height < 34 || b.width < 40) out.push(`${name} is small: ${b.width} x ${b.height}`);
        if (b.x < 0 || b.right > innerWidth + .5 || b.y < 0 || b.bottom > innerHeight + .5) out.push(`${name} is outside`);
        if (!e.contains(over)) out.push(`${name} is under ${over?.id || over?.className}`);
      }
      return out;
    }, buttons);
    assert.deepEqual(await clumsy(), [], `all viruses, ${size}`);
    await page.tap('#brand');
    assert.deepEqual(await clumsy('#places button'), [], `the menu, ${size}`);
    await page.tap('#places [data-place="viruses"]');
    await still();
    await page.touchscreen.tap(...await place('Duplodnaviria'));
    await still();
    assert.notEqual(await here(), '#viruses', `a tap opens a group or a virus, ${size}`);
    if ((await now()).panel) {
      await page.tap('#panel .close');
      await still();
    }
    await page.tap('#open-why');
    assert.ok(await page.isVisible('#vgroup h2'), `the card opens, ${size}`);
    await page.tap('#vcard [data-keep]');
    assert.equal(await text('#vcard [data-keep]'), 'Saved in General');
    assert.deepEqual(await page.$eval('#vcard', card => [...card.querySelectorAll('.acts, .acts *')].filter(e => e.getBoundingClientRect().right > card.getBoundingClientRect().right - 12).map(e => e.outerHTML)), [], `the categories fit into the card, ${size}`);
    await page.tap('#to-tree');
    await still();
    assert.ok(!(await now()).on && await page.isVisible('#closer'), `the tree has its buttons, ${size}`);
    await visit('#viruses/in/Homo_sapiens', { phone: true, viewport });
    assert.deepEqual(await clumsy(), [], `lit, ${size}`);
    await visit('#virus/Lyssavirus_rabies/hosts', { phone: true, viewport });
    assert.deepEqual(await clumsy(), [], `hosts, ${size}`);
    await page.tap('#panel .close');
    await still();
    assert.deepEqual(await clumsy(), [], `hosts alone, ${size}`);
    await page.tap('#caption [data-to-viruses]');
    await heading('Rabies virus');
    await still();
    assert.ok((await now()).on);
    const buttons = '#panel .actions > button, #panel [data-keep]';
    await page.locator('#panel [data-keep]').scrollIntoViewIfNeeded();
    assert.deepEqual(await clumsy(buttons), [], `the page, ${size}`);
    await page.tap('#panel [data-keep]');
    assert.equal(await text('#panel [data-keep]'), 'Saved in General');
    assert.deepEqual(await clumsy(buttons), [], `saved, ${size}`);
  }
});

test('no errors and no missing files', options, () => assert.deepEqual(problems, []));
