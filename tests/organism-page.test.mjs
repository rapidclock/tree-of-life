// Opens the pages of organisms and groups in a real browser. The outside services are replaced, see helpers/services.mjs.
// Run with: node --test tests/organism-page.test.mjs. Without Playwright these checks are skipped.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { standIn } from './helpers/services.mjs';
import { ALWAYS_IN, chromium, launch, serve } from './helpers/website.mjs';

const options = { skip: chromium ? false : 'Playwright is not installed' };
let browser, site;
const problems = [];

before(async () => {
  if (!chromium) return;
  site = await serve({ '/js/account.js': ALWAYS_IN });
  browser = await launch();
});
after(async () => {
  await browser?.close();
  site?.close();
});

async function open(address, how) {
  const page = await browser.newPage({ viewport: { width: 1022, height: 760 }, reducedMotion: 'reduce' });
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => r.url().startsWith(site.home) && r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
  const asked = await standIn(page, how);
  await page.goto(site.home + address);
  await page.waitForFunction(() => window.tree?.app.ready && !tree.app.locked && document.title !== 'Tree of Life');
  return { page, asked };
}
const heading = (page, name) => page.waitForFunction(name => document.querySelector('#panel h2')?.textContent === name, name);
const part = async (page, name) => {
  await page.waitForFunction(name => document.querySelector(`#panel [data-part="${name}"]`)?.textContent.trim(), name);
  return (await page.innerText(`#panel [data-part="${name}"]`)).replace(/\s+/g, ' ');
};

test('the page of the lion has text, pictures, facts, risk, names and a map, each with its source', options, async () => {
  const { page, asked } = await open('#Panthera_leo');
  await heading(page, 'Lion');
  await page.waitForFunction(() => document.querySelector('#panel .risk') && document.querySelector('#panel .turn button'));
  assert.match(await part(page, 'story'), /The lion is a large cat\. From the Wikipedia article “Lion”, by its authors, CC BY-SA 4\.0/);
  assert.match(await part(page, 'credit'), /Giles Laurent, CC BY-SA 4\.0, source/, 'the picture that was picked by hand comes first');
  const facts = await part(page, 'facts');
  assert.match(facts, /At risk\? Vulnerable: .* IUCN Red List, through GBIF/);
  assert.match(facts, /Weight About 149 kg \(328 lb\), for a typical adult\. COMBINE/);
  assert.match(await part(page, 'by'), /\(Linnaeus, 1758\) The brackets mean that the genus, the first part of its name, has changed since then\. GBIF/);
  assert.match(await part(page, 'map'), /17,925 records/);
  await page.click('#panel [data-shot="1"]');
  assert.match(await part(page, 'credit'), /A photographer, CC BY 4\.0, iNaturalist/);
  // nothing about the visitor goes along
  assert.ok(asked.length > 5);
  assert.deepEqual(asked.filter(url => /guest|example\.com|localhost/i.test(url)), []);
  await page.close();
});

test('every rank can be clicked, from the species up to the family and down to a relative', options, async () => {
  const { page } = await open('#Panthera_leo');
  await heading(page, 'Lion');
  assert.deepEqual(await page.$$eval('.ladder tr:not(.minor) th', all => all.map(th => th.textContent)), ['Domain', 'Kingdom', 'Phylum', 'Class', 'Order', 'Family', 'Genus', 'Species']);
  await page.click('.ladder >> text="Cat family"');
  await heading(page, 'Cat family');
  await page.waitForFunction(() => tree.app.open > 0 && !tree.app.camera.flight);
  assert.equal(await page.evaluate(() => tree.app.names.about(tree.app.open).name), 'Felidae', 'the map shows the family too');
  assert.match(await part(page, 'inside'), /24 genera Small cats Felis, \d+ living, \d+ extinct Big cats Panthera,/);
  const groups = page.locator('#panel [data-part="inside"] .kin button:visible');
  assert.equal(await groups.count(), 8);
  await page.click('#panel [data-more]');
  assert.equal(await groups.count(), 24);
  await page.click('#panel .kin >> text="Big cats"');
  await heading(page, 'Big cats');
  assert.match(await part(page, 'inside'), /Lion .*Tiger/);
  await page.click('#panel .kin >> text="Tiger"');
  await heading(page, 'Tiger');
  await page.goBack();
  await heading(page, 'Big cats');
  await page.click('#panel .close');
  assert.ok(!await page.isVisible('#panel'));
  assert.ok(await page.isVisible('#read') || await page.isVisible('#open-facts'), 'the card of the group is back');
  await page.close();
});

test('text about the genus says so, and a missing rank comes from GBIF', options, async () => {
  const { page } = await open('#Tyrannosaurus_rex');
  await heading(page, 'T. rex');
  assert.match(await part(page, 'story'), /^This text is about the genus Tyrannosaurus, which this species belongs to\./);
  assert.match(await part(page, 'map'), /2 finds in United States and Canada, on a map of today/);
  await page.click('#panel [data-shot="1"]');
  assert.match(await part(page, 'credit'), /^It can show remains, a copy, a model, a drawing or an old photo\. Picture: A photographer, CC BY/, 'a photo of an extinct animal cannot show a living one');
  await page.close();
  // the tree has the woolly mammoth from another list, but the map of its fossils is there too
  const mammoth = await open('#Mammuthus_primigenius');
  assert.match(await part(mammoth.page, 'map'), /^Where its fossils were found 2 finds in United States and Canada/);
  assert.ok(mammoth.asked.some(url => /paleobiodb\.org\/data1\.2\/occs\/list\.json\?taxon_id=46027&/.test(url)));
  await mammoth.page.close();
  const oak = (await open('#Quercus_robur')).page;
  await oak.waitForSelector('.ladder tr[data-rank=family]');
  assert.match(await oak.innerText('.ladder tr[data-rank=family]'), /Family\s+Fagaceae\s+It has no branch of its own on this map\. Source: GBIF/);
  assert.deepEqual(await oak.$$eval('.ladder tr:not(.minor) th', all => all.map(th => th.textContent).slice(-4)), ['Order', 'Family', 'Genus', 'Species']);
  await oak.close();
});

test('facts from studies about well-known extinct organisms come first, also for their relatives', options, async () => {
  const { page } = await open('#Tyrannosaurus_rex');
  await heading(page, 'T. rex');
  assert.match(await part(page, 'facts'), /^Facts Weight About 8\.9 metric tons .* Mallon and Hone 2024, Ecology and Evolution Length/);
  assert.equal(await page.getAttribute('#panel [data-part=facts] dl a', 'href'), 'https://doi.org/10.1002/ece3.11658');
  const labels = await page.$$eval('#panel [data-part=facts] dt', all => all.map(dt => dt.textContent));
  assert.equal(new Set(labels).size, labels.length, 'one weight, not also that of the databases');
  assert.ok(labels.includes('Measured fossils'), 'the other facts are still there');
  // the genus shows what is known about its best-known species, and leads to it
  await page.click('.ladder >> text="Tyrannosaurus"');
  await heading(page, 'Tyrannosaurus');
  assert.match(await part(page, 'facts'), /Facts about Tyrannosaurus rex, one of its species Weight About 8\.9/);
  await page.click('#panel [data-part=facts] h3 a');
  await heading(page, 'T. rex');
  await page.close();
  // a species shows what is known about its genus
  const other = (await open('#Triceratops_prorsus')).page;
  await heading(other, 'Triceratops prorsus');
  assert.match(await part(other, 'facts'), /^Facts Weight .* Facts about Triceratops, its genus Fights/);
  await other.click('#panel [data-part=facts] h3 :text-is("Triceratops")');
  await heading(other, 'Triceratops');
  await other.close();
});

test('a species without a text or picture of its own gets those of a relative, and the page says so', options, async () => {
  const { page } = await open('#Panthera_zdanskyi');
  await page.waitForFunction(() => /^(?!Looking for)./.test(document.querySelector('#panel [data-part=story]')?.textContent) && document.querySelector('#panel [data-part=credit]')?.textContent);
  assert.match(await part(page, 'story'), /English Wikipedia has no article about this species that this site could find\. This text is about its (genus|family), .*, and not about the species itself\.|This text is about/);
  assert.match(await part(page, 'credit'), /This is not a picture of this species\.|The silhouette is of A relative|A test picture/);
  await page.close();
  const lion = (await open('#Panthera_leo')).page;
  await lion.click('#panel >> text=Branch with lion and leopard');
  await lion.waitForFunction(() => document.querySelector('#panel h2')?.textContent === 'Branch with lion and leopard' && document.querySelector('#panel [data-part=credit]')?.textContent);
  assert.match(await part(lion, 'credit'), /^No open picture of this group as a whole was found\. This one shows a part of it: lion\. A test picture\./);
  await lion.close();
});

test('the page of humans shows no photos of strangers and no map of finds', options, async () => {
  const { page, asked } = await open('#Homo_sapiens');
  await heading(page, 'Human');
  await part(page, 'facts');
  await page.waitForLoadState('networkidle');
  assert.ok(asked.some(url => url.includes('/species/match')));
  assert.deepEqual(asked.filter(url => /inaturalist|occurrence/.test(url)), []);
  await page.close();
});

test('nothing dangerous gets through from another site', options, async () => {
  const { page } = await open('#Panthera_tigris');
  await heading(page, 'Tiger');
  assert.match(await part(page, 'story'), /The tigeris a cat\./);
  assert.equal(await page.innerHTML('#panel .story .text'), '<p>The <b>tiger</b>is a cat.</p>');
  assert.equal(await page.evaluate(() => window.broken), undefined);
  await page.close();
});

test('without the other sites the page still works and says what is missing', options, async () => {
  const { page } = await open('#Panthera_leo', { down: () => true });
  await heading(page, 'Lion');
  assert.match(await part(page, 'story'), /Wikipedia cannot be reached now\. The rest of this page still works\./);
  assert.match(await part(page, 'facts'), /Weight About 149 kg/);
  assert.match(await part(page, 'credit'), /Giles Laurent/);
  await page.close();
});

test('during a guided tour a group opens as a page', options, async () => {
  const { page } = await open('#Panthera_leo');
  await heading(page, 'Lion');
  await page.click('#panel .close');
  await page.evaluate(() => {
    location.hash = '#tour/fish/1';
  });
  await page.waitForFunction(() => tree.app.touring);
  await page.evaluate(() => {
    location.hash = '#Felidae';
  });
  await heading(page, 'Cat family');
  assert.ok(await page.isVisible('#panel'));
  await page.close();
});

test('no errors and no missing files', options, () => assert.deepEqual(problems, []));
