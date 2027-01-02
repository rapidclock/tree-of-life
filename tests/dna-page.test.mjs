// Opens the facts about DNA, and the map that lights up where a genome has been read, in a real browser. The outside services are replaced, see
// helpers/services.mjs. Run with: node --test tests/dna-page.test.mjs. Without Playwright these checks are skipped.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { standIn } from './helpers/services.mjs';
import { ALWAYS_IN, chromium, launch, serve } from './helpers/website.mjs';

const options = { skip: chromium ? false : 'Playwright is not installed' }, ENTRY = /^https:\/\/www\.ncbi\.nlm\.nih\.gov\/datasets\/genome\/GC[AF]_\d{9}\.\d+\/$/;
let browser, page, site;
const problems = [];

before(async () => {
  if (!chromium) return;
  [site, browser] = await Promise.all([serve({ '/js/account.js': ALWAYS_IN }), launch()]);
});
after(async () => {
  await browser?.close();
  site?.close();
});

const still = () => page.waitForFunction(() => window.tree?.app.ready && !tree.app.locked && !tree.app.camera.flight && !tree.app.growth && !document.body.classList.contains('busy') && tree.app.settled);
async function visit(address = '', { reducedMotion = 'reduce', viewport = { width: 1022, height: 760 }, route } = {}) {
  await page?.context().close();
  page = await (await browser.newContext({ viewport, reducedMotion })).newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', r => r.status() >= 400 && r.url().startsWith(site.home) && problems.push(`${r.status()} ${r.url()}`));
  await standIn(page);
  if (route) await page.route(...route);
  await page.goto(site.home + address);
  await page.waitForFunction(() => window.tree?.app.ready && !tree.app.locked);
}
/** Starts at the whole tree, with its map lit up. */
async function lightUp(how) {
  await visit('', how);
  await page.click('#begin');
  await still();
  await page.click('#light-up');
  await page.waitForSelector('#genomes:not([hidden])');
  await still();
}
const go = address => page.evaluate(address => { location.hash = address; }, address);
const line = text => text.replace(/\s+/g, ' ').trim(), box = async part => line(await page.textContent(`#genomes ${part}`));
/** What the map shows: how many genomes it lights up, and the last year that counts. */
const lit = () => page.evaluate(() => { const { genomes } = tree.app.scene; return genomes && [genomes.lit.length, genomes.year]; });
const until = (what, ...values) => page.waitForFunction(what, ...values);

/** The DNA part of an open page: its words, and the rows of its facts as { label: [words, [addresses of the sources]] }. */
async function dna(title) {
  await until(title => document.querySelector('#panel h2')?.textContent === title && document.querySelector('#panel [data-part="dna"]').textContent.trim(), title);
  const rows = await page.$$eval('#panel [data-part="dna"] dt', all => all.map(dt => [dt.textContent, dt.nextElementSibling.innerText, [...dt.nextElementSibling.querySelectorAll('small a')].map(a => a.href)]));
  return { says: line(await page.innerText('#panel [data-part="dna"]')), ...Object.fromEntries(rows.map(([label, text, links]) => [label, [line(text), links]])) };
}

test('the page of a species says what has been read, measured and estimated, each with its source', options, async () => {
  await visit('#Panthera_leo');
  const lion = await dna('Lion');
  assert.match(lion.says, /^DNA A genome is one full set of the DNA of a living thing, written in four chemical letters: A, C, G and T\. Genome .* Show all genomes on the map$/);
  assert.match(lion.Genome[0], /^2\.\d billion letters read .*Put together into chromosomes\. There can be gaps\./);
  assert.ok(ENTRY.test(lion.Genome[1]), lion.Genome[1]);
  assert.deepEqual(await page.$$eval('#panel .bars > span', all => all.map(e => e.textContent)), ['Lion', lion.Genome[0].match(/^\S+/)[0], 'Human', '3.1']);
  assert.match(lion.Chromosomes[0], /^38, in 19 pairs\. People have 46\. Animal Chromosome Counts \(Román-Palacios and others 2021\), NCBI$/);
  assert.match(lion.Genes[0], /^\d\d,\d{3} genes with the plan for a protein\. People have 20,\d{3}\./);
  assert.match(lion['First genome'][0], /^In NCBI’s list since 20\d\d\./);

  await go('#Homo_sapiens');
  const human = await dna('Human');
  assert.match(human.Genome[0], /^3\.1 billion letters read Read from end to end, without gaps\./);
  assert.match(human['First genome'][0], /^Published in 2001\./);
  assert.ok(!/People have|Human 3/.test(human.says) && human['First genome'][1][0].startsWith('https://doi.org/10.'), human.says);

  await go('#Araneus_diadematus');
  const spider = await dna('European garden spider');
  assert.match(spider['Genome size'][0], /^About \d\.\d billion letters .*Estimated by the Darwin Tree of Life project, from the first letters that it read\. Genomes on a Tree \(Challis and others 2023\)$/);
  assert.ok(!spider.Genome && /This site found no genome of this species in NCBI’s list/.test(spider.says), 'an estimate is no genome');

  await go('#Megachasma_pelagios');
  const shark = await dna('Megamouth shark');
  assert.match(shark['Genome size'][0], /^About 5\.7 billion letters .*Measured\. Kadota and others 2023$/);
  assert.deepEqual(shark['Genome size'][1].map(url => url.startsWith('https://doi.org/10.')), [true]);

});

test('the page of an extinct species says what papers found in its DNA', options, async () => {
  await visit('#Raphus_cucullatus');
  const dodo = await dna('Dodo'), stays = /NCBI’s list, where researchers make genomes public, has no genome of it\. So it stays dark on the map\. Show all genomes on the map$/;
  assert.match(dodo['DNA read'][0], /^From its mitochondria These parts of a cell have a little DNA of their own\. .* Soares and others 2016$/);
  assert.deepEqual(dodo['DNA read'][1], ['https://doi.org/10.1186/s12862-016-0800-3']);
  assert.match(dodo.Relatives[0], /Nicobar pigeon\./);
  assert.ok(!stays.test(dodo.says), 'only a small part of its DNA was read');

  await go('#Mammuthus_primigenius');
  const mammoth = await dna('Woolly mammoth');
  assert.match(mammoth.Genome[0], /^Read Whole genomes were read from two mammoths in 2015\. .* Palkopoulou and others 2015$/);
  assert.match(mammoth.says, stays);
  await page.click('#panel [data-genomes]');
  await until(() => tree.app.scene.genomes);
  assert.equal(await page.evaluate(() => { const { selected, tree: data, scene } = tree.app; return scene.genomes.dark(data.number[selected], data.size[selected], true); }), true);

  // one that is in NCBI's list as well
  await go('#Thylacinus_cynocephalus');
  const thylacine = await dna('Thylacine');
  assert.match(thylacine.Genome[0], /letters read/);
  assert.ok(ENTRY.test(thylacine.Genome[1]) && thylacine['Read from'] && thylacine.RNA && !stays.test(thylacine.says), thylacine.says);
});

test('without a genome of its own, a page leads to the closest relative that has one', options, async () => {
  await visit('#Leopardus_braccatus');
  const cat = await dna('Pantanal cat'), link = '#panel [data-part="dna"] [data-go]', relative = await page.textContent(link);
  assert.match(cat.says, /This site found no genome of this species in NCBI’s list, where researchers make genomes public\. (Its closest relative|One of its closest relatives) with one: /);
  await page.click(link);
  const other = await dna(relative);
  assert.match(other.Genome[0], /letters read|^It has been read/);
  assert.ok(ENTRY.test(other.Genome[1]), other.Genome[1]);

  // if only the group of a species is known, nobody can say who is closest to it
  await go('#Leopardus_braccatus');
  await dna('Pantanal cat');
  await page.evaluate(() => {
    const { app } = tree;
    app.tree.uncertain[app.selected] = 1;
    app.page.show(app.selected);
  });
  assert.match((await dna('Pantanal cat')).says, new RegExp(`make genomes public\\. A member of the same group with one: ${relative}\\.`));

  await go('#Panthera_leo_persica');
  await until(() => /Asiatic lion/i.test(document.querySelector('#panel h2')?.textContent) && document.querySelector('#panel [data-part="dna"]').textContent.trim());
  assert.match(line(await page.innerText('#panel [data-part="dna"]')), /NCBI’s list, .* has a genome of its species, Lion\./);
  await page.click(link);
  await dna('Lion');

  // nothing is known, so nothing is said
  await go('#Tyrannosaurus_rex');
  await until(() => document.querySelector('#panel h2')?.textContent === 'T. rex' && document.querySelector('#panel [data-part="facts"]').textContent.trim() && !document.body.classList.contains('busy'));
  await page.waitForTimeout(300);
  assert.equal(await page.textContent('#panel [data-part="dna"]'), '');
});

test('a group counts the genomes of its species, and leads to the lit-up map', options, async () => {
  await visit('#Felidae');
  await still();
  await page.click('#open-facts');
  const told = 'Genomes in NCBI’s list: ';
  await until(told => document.querySelector('#group .facts').textContent.includes(told), told);
  const [, n, all] = (await page.textContent('#group .facts')).match(/list: (\d+) of its (\d+) living species\./);
  assert.ok(+n >= 24 && +all > 40, `${n} of ${all}`);
  await page.click('#read');
  const cats = await dna('Cat family');
  assert.ok(cats.says.includes(`${n} of its ${all} living species have a genome in NCBI’s list, where researchers make genomes public.`), cats.says);
  await page.click('#panel [data-genomes]');
  await until(() => tree.app.scene.genomes);
  assert.equal(await page.getAttribute('#light-up', 'aria-pressed'), 'true');
  await page.click('#panel .close');
  await still();
  assert.equal(await box('.count'), `Cat family: ${n} of ${all} living species.`);
  assert.ok(await page.isVisible('#genomes') && !await page.isVisible('#group'), 'the card is small, so that the box has room');
  await page.click('#open-facts');
  await until(() => document.querySelector('#group [data-genomes]'));
  assert.ok(await page.isVisible('#group') && !await page.isVisible('#genomes') && !await page.isVisible('#group [data-genomes]'), 'it is lit already');
});

test('a species that is not one single branch counts its strains, and a group with only fossils here counts nothing', options, async () => {
  await visit('#Escherichia_coli');
  await still();
  await page.click('#open-facts');
  await until(() => document.querySelector('#group .facts').textContent.includes('Genomes in NCBI’s list: '));
  const says = line(await page.textContent('#group .facts')).match(/Genomes in NCBI’s list: (.+?)\. Show on the map/)[1];
  assert.ok(+says.match(/([\d,]+) strains/)[1].replace(',', '') > 2000 && !says.includes('other species'), says);
  await page.click('#read');
  await until(() => document.querySelector('#panel [data-part="dna"]').textContent.trim());
  assert.ok(line(await page.innerText('#panel [data-part="dna"]')).includes(`${says} have a genome in NCBI’s list, where researchers make genomes public.`));
  await page.click('#panel [data-genomes]');
  await until(() => tree.app.scene.genomes && /strains/.test(document.querySelector('#genomes .more').textContent));
  assert.match(await box('.more'), /^[\d,]+ strains(,? .*)? are lit too\.$/);
  assert.doesNotMatch(await box('.more'), /other species/);

  // its living members stand elsewhere on the tree
  const group = await page.evaluate(() => {
    const { tree: data, names } = tree.app;
    for (let p = 1; p < data.count; p++) if (data.isApart(p) && data.kids[p] && names.about(p).title) return { address: names.address(p), title: names.title(p), number: data.number[p] };
    return null;
  });
  await page.click('#panel .close');
  await go(group.address);
  await until(number => tree.app.tree.number[tree.app.here] === number, group.number);
  await still();
  assert.match(await box('.count'), /: no living species here\.$/, group.title);
  assert.equal(await page.evaluate(() => tree.app.genomeMap.note(tree.app.here)), '');
});

test('the box tells what is lit up, and the years can be moved', options, async () => {
  await lightUp();
  const { list: [living, every], start } = await page.evaluate(() => { const { all, every, years } = tree.app.dna.genomes; return { list: [all.living.list.length, every.list.length], start: years[0] }; });
  assert.match(await box('.count'), new RegExp(`^${living.toLocaleString('en-US')} of 2,\\d{3},\\d{3} living species, about \\d of every 100\\.$`));
  assert.match(await box('.dim'), /^List of \d+ \w+ 20\d\d\. The brighter a group, the more of it is there\.$/);
  assert.deepEqual([start, (await lit())[0]], [1995, every]);
  // which names stand at the rim depends on the size of the branches. These plants were read after 2005, and the two animals in 1998 and 2000
  const plants = ['Tomato', 'Watermelon', 'Common sunflower', 'Lemon', 'Flax'], early = ['Fruit fly', 'Roundworm'], gone = ['T. rex', 'Tiktaalik', 'Elrathia kingi'];
  const names = () => page.$$eval('.label.on.rim', all => Object.fromEntries(all.map(e => [e.querySelector('b').textContent, e.classList.contains('soft')])));
  const soft = (shown, which) => [...new Set(which.filter(name => name in shown).map(name => shown[name]))];
  const today = await names();
  assert.deepEqual([plants, early, gone].map(which => soft(today, which)), [[false], [false], [true]], JSON.stringify(today));

  await page.focus('#years input');
  const last = +await page.textContent('#years output');
  await page.keyboard.press('ArrowLeft');
  assert.equal(+await page.textContent('#years output'), last - 1);
  await page.fill('#years input', '2005');
  await until(() => tree.app.scene.genomes.year === 2005 && tree.app.settled);
  const [then] = await lit();
  assert.ok(then > 100 && then < 1000);
  assert.match(await box('.count'), /^By the end of 2005: \d{3} of 2,\d{3},\d{3} living species\.$/);
  await until(plants => [...document.querySelectorAll('.label.on.rim.soft b')].some(b => plants.includes(b.textContent)), plants);
  const before = await names();
  assert.deepEqual([plants, early].map(which => soft(before, which)), [[true], [false]], JSON.stringify(before));
  await go('#Mammalia');
  await until(() => document.querySelector('#genomes .count').textContent.startsWith('Mammals, by the end of 2005: '));
  await still();

  // the pointer tells the same
  const at = await page.evaluate(() => {
    const { scene, camera, tree: data, ring, cards } = tree.app;
    for (let i = 0; i < scene.count; i++) {
      const p = scene.drawn[i];
      if (!data.kids[p] || scene.widths[i] < 30) continue;
      for (const k of [.5, .7, .3]) {
        const from = data.ring[data.parent[p]], [x, y] = scene.placeAt(p, from + (Math.min(1, data.ring[p]) - from) * k).map(Math.round);
        if (x > 100 && x < camera.width - 190 && y > 80 && y < camera.height - 130 && ['stage', 'shade', 'labels'].includes(document.elementFromPoint(x, y)?.id) && scene.pick(x, y, 12, ring) === p) return { x, y, tip: cards.tip(p) };
      }
    }
    return null;
  });
  await page.mouse.move(at.x, at.y);
  await until(() => tree.app.hovered > 0);
  assert.match(await page.textContent('#tip'), /No genome in NCBI’s list|Genomes? (in|of) /);

  // closing it brings all years back for the next time
  await page.keyboard.press('Escape');
  await until(() => !tree.app.scene.genomes);
  assert.ok(!await page.isVisible('#genomes') && await page.getAttribute('#light-up', 'aria-pressed') === 'false');
  assert.equal(await page.evaluate(() => tree.app.open > 0), true, 'the group stays open');
  await page.click('#light-up');
  await until(() => tree.app.scene.genomes);
  assert.deepEqual(await lit(), [every, last]);
  await page.focus('#genomes .close');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'light-up', 'the keyboard goes on from the button');
});

test('the years play, stop where somebody takes over, and end with the last one', options, async () => {
  await lightUp({ reducedMotion: 'no-preference' });
  const last = (await lit())[1], year = () => page.evaluate(() => tree.app.dna.genomes.year), playing = () => page.getAttribute('#years button', 'aria-label');
  assert.equal(await playing(), 'Play the years');
  await page.click('#years button');
  assert.equal(await playing(), 'Pause');
  await until(() => tree.app.dna.genomes.year > 1996 && tree.app.dna.genomes.year < 2020);
  await page.click('#years button');
  const stopped = await year();
  await page.waitForTimeout(900);
  assert.deepEqual([await year(), await playing()], [stopped, 'Play the years']);
  await page.click('#years button');
  await until(stopped => tree.app.dna.genomes.year > stopped, stopped);
  await page.fill('#years input', String(last - 2));
  assert.deepEqual([await year(), await playing()], [last - 2, 'Play the years'], 'moved by hand');
  await page.click('#years button');
  await until(last => tree.app.dna.genomes.year === last, last);
  await until(() => document.querySelector('#years button').getAttribute('aria-label') === 'Play the years');
  await page.waitForTimeout(600);
  assert.equal(await year(), last);
});

test('a trace and a tour light up lines of their own, and then the genomes come back', options, async () => {
  await lightUp();
  const genomes = await lit();
  for (const [address, open, shut] of [['#trace/Homo_sapiens/Panthera_leo', () => tree.app.tracing, '#trace .close'], ['#tour/fish/2', () => tree.app.touring, '#tour [data-tour-end]']]) {
    await go(address);
    await until(open);
    await still();
    assert.deepEqual([await lit(), await page.isVisible('#genomes')], [null, false], address);
    await page.click(shut);
    await until(() => tree.app.scene.genomes);
    await still();
    assert.deepEqual([await lit(), await page.isVisible('#genomes')], [genomes, true], address);
  }
});

test('around an open group, only the genomes say how bright a branch is, until their light goes out', options, async () => {
  await lightUp();
  await go('#Felidae');
  await until(() => tree.app.subject > 0);
  await still();
  const light = () => page.evaluate(() => [tree.app.names.title(tree.app.subject), tree.app.scene.dim, tree.app.scene.bright.size, document.querySelectorAll('.label.on.aside').length > 0]);
  assert.deepEqual(await light(), ['Cat family', 1, 0, false]);
  await page.keyboard.press('Escape');
  await until(() => tree.app.scene.dim < 1 && document.querySelector('.label.on.aside'));
  assert.ok(await page.isHidden('#genomes'));
  assert.deepEqual(await light(), ['Cat family', .35, 1, true], 'then the rest of the tree steps back for the group');
  await page.click('#light-up');
  await until(() => tree.app.scene.genomes && tree.app.scene.dim === 1);
  await still();
  assert.deepEqual(await light(), ['Cat family', 1, 0, false]);
});

test('the viruses and their hosts have the map for themselves, and then the genomes come back', options, async () => {
  await lightUp();
  const genomes = await lit();
  await go('#virus/Lyssavirus_rabies/hosts');
  await until(() => tree.app.hosting && !tree.app.scene.genomes);
  await still();
  assert.equal(await page.isVisible('#genomes'), false, 'the hosts of a virus light up alone');
  await go('#viruses');
  await until(() => tree.app.viruses.on && !tree.app.viruses.map.camera.flight);
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#genomes'), false);
  await page.click('#to-tree');
  await until(() => !tree.app.viruses.on && tree.app.scene.genomes);
  await still();
  assert.deepEqual([await lit(), await page.isVisible('#genomes')], [genomes, true], 'Escape did not close what nobody saw');
});

test('the page of an organism beside its viruses leads back to the tree, which lights up', options, async () => {
  await visit('#Panthera_leo', { viewport: { width: 1288, height: 760 } });
  await dna('Lion');
  await page.click('#panel [data-part="viruses"] [data-light]');
  await until(() => tree.app.viruses.on && !tree.app.viruses.map.camera.flight);
  assert.deepEqual([await page.textContent('#panel h2'), await page.textContent('#panel [data-genomes]')], ['Lion', 'Show all genomes on the map']);
  await page.click('#panel [data-genomes]');
  await until(() => !tree.app.viruses.on && tree.app.scene.genomes);
  await still();
  assert.deepEqual([await page.textContent('#panel h2'), await page.isVisible('#genomes'), await page.isVisible('#panel [data-genomes]'), await page.evaluate(() => location.hash.split('.')[0])], ['Lion', true, false, '#Panthera_leo']);
});

test('if something does not load, the page says so, and the next try works', options, async () => {
  let broken = true;
  await visit('#Panthera_leo', { route: [/\/data\/dna(\.bin|\/\d+\.bin)(\?|$)/, route => (broken ? route.abort() : route.continue())] });
  assert.match((await dna('Lion')).says, /^DNA The facts about DNA did not load\. Check your connection and open this page again\.$/);
  await page.click('#panel .close');
  await still();
  await page.click('#light-up');
  await until(() => /The list of genomes did not load\. Check your connection and try again\./.test(document.querySelector('#toast').textContent));
  assert.ok(!await page.isVisible('#genomes') && await page.getAttribute('#light-up', 'aria-pressed') === 'false' && await lit() === null);
  broken = false;
  await page.click('#light-up');
  await page.waitForSelector('#genomes:not([hidden])');
  await go('#Panthera_tigris');
  assert.match((await dna('Tiger')).says, /letters read/);
});

test('the About page cites every source of facts about DNA', options, async () => {
  await visit();
  await page.click('#begin');
  await still();
  await page.click('#open-about');
  await page.waitForSelector('#about:not([hidden])');
  await page.click('#about summary:has-text("Sources of facts about DNA")');
  const list = '#about details:has-text("Sources of facts about DNA") li', all = (await page.locator(list).allInnerTexts()).map(line), { sources, papers } = await page.evaluate(() => tree.app.dna.about());
  for (const s of Object.values(sources).filter(s => s.url)) assert.ok(all.some(text => text.includes(s.name) && text.includes(s.by.slice(0, 60))), s.name);
  for (const [, title] of Object.values(papers)) assert.ok(all.some(text => text.includes(line(title.replace(/<[^>]+>/g, '')))), title);
  assert.ok((await page.$$eval(`${list} a`, links => links.map(a => a.href))).every(url => /^https:\/\//.test(url)));
  assert.match(await page.innerText('#about'), /Facts about DNA/);
});

test('no errors and no missing files', options, () => assert.deepEqual(problems, []));
