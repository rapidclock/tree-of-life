// Opens the pages of organisms and groups in a real browser. The outside services are replaced, see helpers/services.mjs.
// Run with: node --test tests/organism-page.test.mjs. Without Playwright these checks are skipped.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { standIn } from './helpers/services.mjs';
import { ALWAYS_IN, chromium, devices, launch, serve } from './helpers/website.mjs';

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

async function open(address, how, screen = { viewport: { width: 1022, height: 760 } }) {
  const page = await browser.newPage({ ...screen, reducedMotion: 'reduce' });
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => r.url().startsWith(site.home) && r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
  const asked = await standIn(page, how);
  await page.goto(site.home + address);
  await page.waitForFunction(() => window.tree?.app.ready && !tree.app.locked && document.title !== 'Tree of Life');
  return { page, asked };
}
const heading = (page, name) => page.waitForFunction(name => document.querySelector('#panel h2')?.textContent === name, name);
/** From the card of a group to its page. On a phone the card starts small. */
async function read(page) {
  await page.waitForSelector('#read:visible, #open-facts:visible');
  if (!await page.isVisible('#read')) await page.click('#open-facts');
  await page.click('#read');
}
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

/** The introduction, once it has come. */
async function story(page) {
  await page.waitForFunction(() => !/^(Looking for.*)?$/.test(document.querySelector('#panel [data-part="story"]')?.textContent.trim() ?? ''));
  return part(page, 'story');
}

test('a picture of the genus says so, unless it shows this species', options, async () => {
  const { page } = await open('#Edmontonia_longiceps');
  await heading(page, 'Edmontonia longiceps');
  assert.match(await part(page, 'credit'), /^This picture is about the genus Edmontonia, and can show another member of it\. /);
  await page.close();
  // Wikidata has the picture at the genus, but its name says that it is this dinosaur
  const { page: other } = await open('#Limusaurus_inextricabilis');
  await heading(other, 'Limusaurus inextricabilis');
  assert.doesNotMatch(await part(other, 'credit'), /This picture is about/);
  await other.close();
  // another name of the same wolf is no part of it
  const { page: wolf } = await open('#Canis_rufus');
  await heading(wolf, 'Red wolf');
  assert.match(await story(wolf), /^The red wolf is a canine/);
  await wolf.close();
  // Wikidata has the picture of this trilobite under its older name, Elrathia kingii
  const { page: trilobite } = await open('#Elrathia_kingi');
  await heading(trilobite, 'Elrathia kingi');
  assert.match(await story(trilobite), /^This text is about the genus Elrathia, which this species belongs to\./);
  assert.doesNotMatch(await part(trilobite, 'credit'), /This picture is about/);
  await trilobite.close();
});

test('a scan of a pressed plant that is only described in Portuguese still says what it is', options, async () => {
  const { page } = await open('#Begonia_albidula', { about: { ImageDescription: { value: { pt: 'Exsicata de Begonia albidula', _type: 'lang' } } } });
  await heading(page, 'Begonia albidula');
  assert.match(await part(page, 'credit'), /^A dried and pressed plant from a scientific collection\. Picture: Someone/);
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

test('a word in the introduction leads to what it means, and its links lead on', options, async () => {
  const { page } = await open('#Eukaryota'), box = page.locator('#panel .explain');
  await read(page);
  await heading(page, 'Complex cells (eukaryotes)');
  assert.match(await part(page, 'inside'), /^Look inside 3 kingdoms Animals .* Where are the protists\? Not one branch, so not a kingdom here \d+ phyla/);
  await page.click('#panel .story >> text="protists"');
  assert.ok(await box.evaluate(e => e.open && e.contains(document.activeElement)), 'it is open, and the keyboard goes on from there');
  assert.match(await box.innerText(), /^Where are the protists\?\s+Not one branch, so not a kingdom here\s+Protist is a word for all eukaryotes .*\s+OpenStax Biology 2018, Pawlowski and others 2012\s/);
  assert.equal(await box.evaluate(e => {
    const { left, top, width } = e.getBoundingClientRect(), at = y => [left + 20, left + width - 20].map(x => document.elementFromPoint(x, y)?.closest('.explain') === e);
    return [...at(top + 20), ...at(top + 60)].every(Boolean);
  }), true, 'nothing lies over its first lines');
  await box.locator('text="Choanoflagellates"').click();
  await page.waitForFunction(() => location.hash === '#Choanoflagellida.o202765');
  await page.waitForFunction(() => document.querySelector('#panel h2')?.textContent !== 'Complex cells (eukaryotes)');
  assert.equal(await box.count(), 0);
  await page.goBack();
  await heading(page, 'Complex cells (eukaryotes)');
  await box.waitFor();
  assert.ok(await box.evaluate(e => e.open), 'who comes back reads on');
  await box.locator('text="See where these five lines meet"').click();
  await page.waitForFunction(() => document.querySelector('#meeting h3')?.textContent.startsWith('Where '));
  assert.match(await page.innerText('#meeting h3'), /(.+, ){3}.+ and .+ meet$/);
  await page.close();
});

test('without Wikipedia the explanation is still there, and on a phone a finger finds the word', options, async () => {
  const { page } = await open('#Eukaryota', { down: () => true }), box = page.locator('#panel .explain');
  await read(page);
  await heading(page, 'Complex cells (eukaryotes)');
  assert.match(await part(page, 'story'), /Wikipedia cannot be reached now/);
  await box.locator('summary').click();
  assert.match(await box.innerText(), /Protist is a word for/);
  await page.close();
  const { defaultBrowserType, ...phone } = devices['iPhone 13'], small = (await open('#Eukaryota', {}, phone)).page;
  await read(small);
  await small.waitForSelector('#panel .ask');
  await small.$eval('#panel .ask', e => e.scrollIntoView({ block: 'center' }));
  const { x, y, width, height } = await small.locator('#panel .ask').boundingBox();
  assert.ok(height < 30, 'the line does not become taller');
  for (const [dx, dy] of [[width / 2, height / 2], [width / 2, -8], [width / 2, height + 8], [-6, height / 2]]) assert.ok(await small.evaluate(([x, y]) => document.elementFromPoint(x, y)?.matches('.ask'), [x + dx, y + dy]), `${dx}, ${dy}`);
  await small.touchscreen.tap(x + width / 2, y - 8);
  assert.ok(await small.$eval('#panel .explain', e => e.open));
  assert.ok(await small.$eval('#panel', e => e.scrollWidth <= e.clientWidth));
  await small.close();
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
  // code in a caption, once as a part of it and once written as text
  const code = '<img src="x" onerror="window.broken=1">', text = code.replaceAll('<', '&lt;');
  const tetanus = await open('#Clostridium_tetani', { about: { ...caption(`A picture${code}. ${text} ${'of a test '.repeat(40)}`), Artist: { value: `Me${code} ${text}` } } });
  await part(tetanus.page, 'credit');
  for (let i = 0; i < 2; i++) {
    assert.match(await part(tetanus.page, 'credit'), /^A picture\. <img src="x" onerror="window\.broken=1"> of a test .*Picture: Me <img src="x" onerror="window\.broken=1">, CC BY-SA/);
    assert.equal(await tetanus.page.locator('#panel .credit img').count(), 0);
    await tetanus.page.click('#panel [data-whole]');
  }
  assert.equal(await tetanus.page.evaluate(() => window.broken), undefined);
  await tetanus.page.close();
});

// What Wikimedia Commons says about the picture of the bacterium that causes tetanus: more about the disease than about the picture
const TETANUS = ['This micrograph depicts a group of <i>Clostridium tetani</i> bacteria, responsible for causing tetanus in humans.', 'Tetanus is an acute, often fatal, disease caused by an exotoxin produced by <i>C. tetani</i>. It is characterized by generalized rigidity and convulsive spasms of skeletal muscles, usually involving the jaw (lockjaw) and neck, then becoming generalized.'];
const caption = html => ({ ImageDescription: { value: { de: 'Ein Bild', en: html, _type: 'lang' } } });

test('a long caption ends with a sentence, and "Show more" opens all of it. The author and the license are always there', options, async () => {
  const { page } = await open('#Clostridium_tetani', { about: caption(`<p>${TETANUS.join('\n</p><p>')}</p>`) });
  const [first, second] = TETANUS.map(text => text.replace(/<\/?i>/g, '')), made = 'Picture: Someone, CC BY-SA 4.0, Wikimedia Commons.';
  const links = () => page.$$eval('#panel .credit a', all => all.map(a => a.href)), button = name => page.getByRole('button', { name, expanded: name === 'Show less' });
  assert.equal(await part(page, 'credit'), `${first} Show more ${made}`);
  assert.equal(await page.getAttribute('#panel figure img', 'alt'), `Clostridium tetani: ${first}`);
  const before = await links();
  assert.deepEqual(before.map(url => new URL(url).host), ['creativecommons.org', 'commons.wikimedia.org']);
  await button('Show more').click();
  assert.equal(await part(page, 'credit'), `${first} ${second} This text comes from Wikimedia Commons. This site has not checked it. Show less ${made}`);
  assert.deepEqual(await links(), before);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Show less', 'the keyboard stays where it was');
  await page.keyboard.press('Enter');
  assert.equal(await part(page, 'credit'), `${first} Show more ${made}`);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Show more');
  await page.close();
});

test('a caption keeps its lines, and hidden text stays hidden', options, async () => {
  const hidden = '<span style="display: none;">Unknown author</span><style>.a { color: red }</style>';
  const { page } = await open('#Clostridium_tetani', { about: { ...caption(`In the field${hidden}<sup class="reference">[1]</sup>\n<ul><li>Taxon:\nClostridium</li><li>Place: Kenya<br>Height: 200 m</li></ul>`), Artist: { value: `<p>Eric</p><a>Kim</a><br>Unknown author${hidden}` } } });
  await part(page, 'credit');
  assert.deepEqual((await page.innerText('#panel .credit')).split(/\n+/), ['In the field', 'Taxon: Clostridium', 'Place: Kenya', 'Height: 200 m.', 'Picture: Eric / Kim / Unknown author, CC BY-SA 4.0, Wikimedia Commons.']);
  await page.close();
});

test('the names of the authors are all there, without what only leads to another page', options, async () => {
  const names = Array.from({ length: 30 }, (_, i) => `Someone A. Number${i + 1}`), study = ' (2019) A new beetle from the forests of Kenya. ZooKeys 842: 1–65. https://doi.org/10.3897/zookeys.842.29243', rest = ', CC BY-SA 4.0, Wikimedia Commons.';
  const credit = async (value, more) => {
    const { page } = await open('#Clostridium_tetani', { about: { Artist: { value }, ...more } }), read = async () => (await part(page, 'credit')).replace('A test picture. Picture: ', ''), all = [await read()];
    if (await page.locator('#panel [data-whole]').count()) {
      await page.click('#panel [data-whole]');
      all.push(await read());
    }
    await page.close();
    return all;
  };
  assert.deepEqual(await credit('Someone', caption('For more information about this, see the <a href="https://example.org">observation page</a> at Mushroom Observer.')), [`Picture: Someone${rest}`]);
  assert.deepEqual(await credit('This image was created by user <a href="https://example.org/1">Someone (me)</a> at <a href="https://example.org">Mushroom Observer</a>, a source for mycological images.<br>You can contact this user <a href="https://example.org/2">here</a>.'), ['This image was created by user Someone (me) at Mushroom Observer, a source for mycological images. CC BY-SA 4.0, Wikimedia Commons.']);
  assert.deepEqual(await credit('Cat.jpg: <a>Someone</a> (<a>talk</a>)<br>derivative work: <a>Kim</a> (<a>talk</a> · <a>contribs</a>) Kim Else <a>[1]</a>'), [`Cat.jpg: Someone / derivative work: Kim / Kim Else${rest}`]);
  assert.deepEqual(await credit('<a>[1]</a>'), ['CC BY-SA 4.0, Wikimedia Commons. Its page names the author and the license.']);
  const ten = names.slice(0, 10).join(', '), list = names.join(', ');
  assert.deepEqual(await credit(ten + study), [`${ten} (2019) …${rest} Show more`, `${ten}${study}${rest} Show less`]);
  assert.deepEqual(await credit(list), [`${names.slice(0, 8).join(', ')} …${rest} Show more`, `${list}${rest} Show less`]);
});

test('on a phone a finger opens a long caption, and closing it leads back to its beginning', options, async () => {
  const { defaultBrowserType, ...phone } = devices['iPhone 13'];
  const { page } = await open('#Clostridium_tetani', { about: { ...caption(`${TETANUS[0]} ${'It is a test. '.repeat(200)}`), Artist: { value: `A_name_without_any_space_${'that_is_longer_than_the_screen_'.repeat(4)}` } } }, phone);
  await part(page, 'credit');
  /** What a finger hits at a place inside a part of the page, from its top left corner. Without a place: in its middle. */
  const hit = (selector, at) => page.$eval(selector, (e, at) => {
    const { left, top, width, height } = e.getClientRects()[0], [x, y] = at || [width / 2, height / 2];
    return document.elementFromPoint(left + x, top + y)?.closest('a, button')?.textContent;
  }, at);
  const fits = () => page.$eval('#panel', e => e.scrollWidth <= e.clientWidth);
  await page.$eval('#panel [data-whole]', e => e.scrollIntoView({ block: 'center' }));
  assert.equal(await hit('#panel [data-whole]', [20, -8]), 'Show more', 'a finger is not that exact');
  for (const [selector, name] of [['#panel .credit a[href*="creativecommons"]', 'CC BY-SA 4.0'], ['#panel .credit a[href*="wikimedia"]', 'Wikimedia Commons']]) assert.equal(await hit(selector), name);
  assert.ok(await fits());
  await page.tap('#panel [data-whole]');
  assert.match(await part(page, 'credit'), /It is a test\. This text comes from Wikimedia Commons\. This site has not checked it\. Show less Picture: /);
  assert.ok(await fits());
  await page.tap('#panel [data-whole]');
  assert.equal(await hit('#panel [data-whole]'), 'Show more', 'it can be seen, and nothing lies over it');
  await page.close();
  // a link that is as wide as the page moves below the button that closes it
  const wide = await open('#Clostridium_tetani', { about: { LicenseShortName: { value: 'A license with a long name '.repeat(9) } } }, phone);
  await part(wide.page, 'credit');
  assert.deepEqual(await wide.page.evaluate(() => {
    const panel = document.querySelector('#panel'), top = e => e.getBoundingClientRect().top, covered = [];
    panel.scrollTop += top(panel.querySelector('.credit')) - top(panel) - 60;
    for (let i = 0; i < 20; i++, panel.scrollTop += 8) {
      const { left, top, width, height } = panel.querySelector('.close').getBoundingClientRect(), over = document.elementFromPoint(left + width / 2, top + height / 2);
      if (!over?.matches('.close')) covered.push(over?.textContent);
    }
    return covered;
  }), []);
  await wide.page.close();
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
