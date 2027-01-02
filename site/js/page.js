// The page of an organism or a group: pictures, an introduction, facts, dates, names, and the groups around and inside it.
// What the site knows itself is there at once. The rest comes from other websites while someone reads, each part on its own.

import { below, have, NCBI, share, tellDna } from './dna.js';
import { authority, tell } from './facts.js';
import { isOver, shorten, shortenNames } from './live/caption.js';
import { finds } from './live/fossils.js';
import * as gbif from './live/gbif.js';
import { photos as inaturalist } from './live/inaturalist.js';
import { pointMap, recordMap } from './live/map.js';
import { silhouette } from './live/phylopic.js';
import { article, commons } from './live/wikipedia.js';
import { FLAG, sourceId } from './tree-data.js';
import { capital, escape, fossilStory, grouped, ITALIC, listed, name, number, remarks } from './words.js';

const MAIN = ['domain', 'kingdom', 'phylum', 'class', 'order', 'family', 'genus'];
const PLURAL = { domain: 'domains', kingdom: 'kingdoms', phylum: 'phyla', class: 'classes', order: 'orders', family: 'families', genus: 'genera', species: 'species' };
const MEANING = {
  domain: 'A domain is one of the three widest groups of life: bacteria, archaea, and everything whose cells have a nucleus.',
  kingdom: 'A kingdom is one of the widest groups of life, such as the animals.',
  phylum: 'A phylum is a very wide group. Its members share a basic body plan.',
  class: 'A class is a wide group inside a phylum. The mammals are one.',
  order: 'An order brings related families together.',
  family: 'A family brings related genera together. The cats are one.',
  genus: 'A genus is a small group of closely related species. It is the first part of their scientific names.',
};
const KINGDOMS = { Metazoa: 'Animalia', Fungi: 'Fungi', Chloroplastida: 'Plantae', Rhodophyta: 'Plantae', Bacteria: 'Bacteria', Archaea: 'Archaea' };
const RISK_MEANS = {
  EX: 'no doubt that the last one has died', EW: 'it lives only in captivity or cultivation', CR: 'an extremely high risk of dying out in the wild', EN: 'a very high risk of dying out in the wild', VU: 'a high risk of dying out in the wild',
  NT: 'close to being at risk', LC: 'widespread or common enough', DD: 'not enough is known about it',
};
// Where an id leads, by its first letter, see sourceId
const RECORDS = {
  o: ['Open Tree of Life', 'https://tree.opentreeoflife.org/taxonomy/browse?id='],
  p: ['Paleobiology Database', 'https://paleobiodb.org/classic/basicTaxonInfo?taxon_no='],
  c: ['Catalogue of Life', 'https://www.catalogueoflife.org/data/taxon/'],
};
const FEW = 8;                      // entries of a list before "Show all"
const SURE = / |aceae$|idae$|ales$|formes$/;          // names that cannot mean something else than this group
const REMAINS = 'It can show remains, a copy, a model, a drawing or an old photo.';          // of extinct organisms, if the source does not say what it shows
/** Two Brazilian plant collections describe their scans only in Portuguese: "ACANTHACEAE Ruellia geminiflora Kunth, INMA (MBML028556)". */
const PRESSED = { at: /, (INMA|MPEG) \([^)]*\)$/, says: 'A dried and pressed plant from a scientific collection.' };
const MOST = 400;                   // organisms of a group that are listed at all

const science = text => `<span class="science">${escape(text)}</span>`;
const link = (text, url) => `<a href="${escape(url)}" target="_blank" rel="noopener">${escape(text)}</a>`;
const shortRank = rank => (rank === 'unranked clade' || !rank ? 'group' : rank);
/** A row in a list of facts. `says` is HTML. */
const row = (label, says, sources) => `<div><dt>${escape(label)}</dt><dd>${says}${/[.!?](<[^>]*>)*$/.test(says) ? '' : '.'} <small class="from">${sources.map(s => link(...s)).join(', ')}</small></dd></div>`;
/** Some texts and pictures are about a part of an organism, such as a subspecies. The others that are not about the organism itself are about a larger group. */
const isPart = (other, name = '') => other.startsWith(`${name} `) || (other.split(' ').length > name.split(' ').length && !/ (sub)?(sect|gen|g|ser)\. /.test(other));
const genusOrGroup = (other, name) => (!other.includes(' ') && name?.startsWith(`${other} `) ? 'genus' : 'group');
const recordOf = about => {
  const id = sourceId(about), [name, place] = RECORDS[id[0]];
  return link(name, place + id.slice(1));
};

export class Page {
  constructor(app, facts, studies) {
    this.app = app;
    this.facts = facts;
    this.studies = studies;
    this.panel = document.querySelector('#panel');
    this.p = -1;
    this.shots = [];
    this.word = null;               // what is explained on this page, see studies.js
    this.reading = false;           // an explanation stays open while someone looks at other pages and comes back
    this.panel.addEventListener('click', e => this.click(e));
    // This does not bubble either, see below.
    this.panel.addEventListener('toggle', e => {
      if (e.target.matches('.explain')) this.reading = e.target.open;
    }, true);
    // Errors of pictures do not bubble, so they are caught on the way down.
    this.panel.addEventListener('error', e => {
      if (e.target.closest?.('figure')) this.drop();
      else if (e.target.matches?.('.half')) e.target.remove();        // GBIF sends nothing for a half of the world without records
    }, true);
  }

  /** Shows the page of a point. `keep`: something about it has changed, so stay where the reader is. */
  show(p, { keep = false } = {}) {
    const { panel, app: { names, tree } } = this, at = panel.scrollTop, organism = names.isOrganism(p);
    this.p = p;
    this.turn = {};
    Object.assign(this, { rows: [], others: [], word: null });
    this.shots = [];
    this.shown = 0;
    panel.innerHTML = organism ? this.organism(p) : this.group(p);
    panel.setAttribute('aria-label', names.title(p));
    panel.hidden = false;
    panel.scrollTop = keep ? at : 0;
    const picture = app => app.landmarks.pictures.get(tree.number[p]), own = picture(this.app);
    if (own) this.addShots([{ url: `img/${own.file}.jpg`, page: own.page, from: '', author: own.author, license: { name: own.license, url: own.terms }, says: own.shows || '', at: `${own.x * 100}% ${own.y * 100}%` }]);
    this.fill(p, this.turn, organism);
    this.app.viruses?.fillPage(p);
    this.app.changes?.fillPage(p).catch(console.error);
  }

  hide() {
    this.turn = {};
    this.p = -1;
    this.panel.hidden = true;
    this.panel.innerHTML = '';
  }

  part(which) {
    return this.panel.querySelector(`[data-part="${which}"]`);
  }

  put(which, html) {
    const part = this.part(which);
    if (part) part.innerHTML = html;
  }

  /* ---------- the parts that need no other website ---------- */

  head(p, status) {
    const { app } = this, about = app.names.about(p);
    return `<button type="button" class="grab" data-grab aria-label="Make this page taller or shorter"></button>
      <div data-part="shots" class="shots" hidden></div>
      <button type="button" class="close" data-close aria-label="Close">×</button>
      <div class="page">
        <h2>${app.cards.center(p)}</h2>
        ${about.science && about.science !== about.title && p ? `<p class="science">${this.scientific(p)}</p>` : ''}
        <p class="status${app.tree.isExtinct(p) ? ' gone' : ''}">${escape(status)} <span data-part="risk"></span></p>
        <p class="credit" data-part="credit"></p>
        <div class="actions" data-actions>${app.actions?.(p) ?? ''}</div>
        <section class="story" data-part="story" aria-busy="true"><p class="dim">Looking for an introduction…</p></section>`;
  }

  /** The scientific name. Its first part leads to the genus. */
  scientific(p) {
    const { names } = this.app, { science: whole, rank } = names.about(p), [first, ...rest] = whole.split(' '), genus = rest.length ? this.genusOf(p, first) : -1;
    const text = genus >= 0 ? `${this.app.cards.button(genus, escape(first))} ${escape(rest.join(' '))}` : escape(whole);
    return ITALIC.has(rank) || rest.length ? text : `<span class="upright">${text}</span>`;
  }

  /** The group around p that is this genus, or -1. */
  genusOf(p, genus) {
    const { tree } = this.app;
    for (let q = tree.parent[p]; q > 0; q = tree.parent[q]) {
      if (!tree.named[q]) continue;
      const about = this.app.names.about(q);
      if ([about, ...about.also, ...about.nearly].some(g => g.name === genus && g.rank === 'genus')) return q;
    }
    return -1;
  }

  organism(p) {
    const { tree, names, cards, landmarks } = this.app, about = names.about(p), up = tree.parent[p], extinct = tree.isExtinct(p), isTip = tree.isTip(p), rank = names.rank(p), rows = [];
    const row = (label, html) => html && rows.push(`<div><dt>${label}</dt><dd>${html}</dd></div>`), what = about.rank === 'species' ? 'species' : 'organism', parent = names.about(up);
    const fossils = extinct && isTip ? fossilStory(about, landmarks.ranges.get(tree.number[p])) : null;
    if (fossils) row('Lived', `<b>${escape(fossils.says)}</b> <span>${fossils.more}</span>`);
    const unsure = !extinct && tree.uncertain[p];       // its group is known, but not where it belongs in there
    if (unsure) row('Last split', `<b class="date-none">Not known here</b> <span>Its closest relatives are not known here, so neither is the time when its line parted from theirs.</span>${parent.kind ? ` ${cards.date(parent, 'The group that it hangs from began to split')}` : cards.nextDate(up)}`);
    else row('Last split', `${cards.date(parent)}${parent.kind ? ` <span>That is when its line parted from its closest relatives on this map. The ${what} itself is usually younger. How much younger is not known here.</span>` : cards.nextDate(up)}`);
    const notes = remarks(about, isTip, extinct, names.group(p));
    if (notes.length) row('Note', notes.map(n => `<p>${escape(n)}</p>`).join(''));

    const inner = tree.kids[p] ? tree.branches(p).slice(0, 6) : [], others = tree.kids[up] <= 4000 ? tree.branches(up).filter(q => q !== p).sort((a, b) => names.fame(b) - names.fame(a)) : [];
    return `${this.head(p, tree.isApart(p) ? `Fossils of a living ${rank || 'group'}.` : `${extinct ? 'Extinct' : 'Living'}${rank ? ` ${rank}` : ''}.`)}
        <h3>When</h3><dl>${rows.join('')}</dl>
        <section data-part="facts"></section>
        <section data-part="dna"></section>
        <section data-part="viruses"></section>
        <section data-part="changes"></section>
        <section data-part="line"></section>
        ${this.ladder(p)}
        ${inner.length ? `<h3>Inside this ${about.rank === 'species' ? 'species' : 'branch'}</h3><div class="kin">${inner.map(q => cards.relative(q)).join('')}</div>${tree.kids[p] > inner.length ? `<p class="dim">And ${number(tree.kids[p] - inner.length)} more.</p>` : ''}` : ''}
        ${others.length ? `<h3>${unsure ? 'Others in the same group' : tree.kids[up] > 2 ? 'Others from the same split' : 'Closest relatives on this map'}</h3><div class="kin">${others.slice(0, 5).map(q => cards.relative(q)).join('')}</div>` : ''}
        ${tree.kids[up] > 6 ? `<p class="dim">${number(tree.kids[up])} branches start from this one point. The order in which they split is not known here.</p>` : ''}
        ${this.foot(p)}</div>`;
  }

  group(p) {
    const { tree, names, cards } = this.app, about = names.about(p), rank = names.rank(p), extinct = tree.isExtinct(p), rows = [];
    const row = (label, html) => html && rows.push(`<div><dt>${label}</dt><dd>${html}</dd></div>`), host = names.host(p);
    if (p) row('First split', cards.date(about, '') + cards.livingDate(p));
    else row('Began', cards.date(about, 'The last common ancestor of all living things'));
    row('Members', `${capital(cards.members(p))} on this map. A member can be a species, a subspecies, a strain or a sample.`);
    const notes = [host && `${grouped(host)} is not one single branch in this tree. All or most of its members are here, and others can be here too.`, ...remarks(about, false, extinct, names.group(p))].filter(Boolean);
    if (notes.length) row('Note', notes.map(n => `<p>${escape(n)}</p>`).join(''));
    const said = MEANING[about.level] || (about.title && p ? 'This group has no rank such as family or order. Biologists give those only to some groups.' : '');
    return `${this.head(p, !p ? 'The whole tree.' : tree.isApart(p) ? `Extinct members of a living ${rank}.` : extinct ? `Extinct ${rank}.` : `${capital(rank)}.`)}
        <section data-part="changes"></section>
        <section data-part="inside" aria-busy="true"></section>
        <h3>When, and how many</h3><dl>${rows.join('')}</dl>
        ${said ? `<p class="dim meaning">${escape(said)}</p>` : ''}
        <section data-part="facts"></section>
        <section data-part="dna"></section>
        <section data-part="viruses"></section>
        <section data-part="line"></section>
        ${this.ladder(p)}
        ${this.foot(p)}</div>`;
  }

  /** All groups around p, from the widest to the smallest. Each one opens its own part of the tree. */
  ladder(p) {
    if (!p) return '';
    const { tree, names, cards } = this.app, steps = [];
    for (const q of tree.line(p)) {
      if (!q || !tree.named[q] && !names.about(q).title) continue;
      const about = names.about(q), more = [...about.also, ...(about.name ? about.nearly.filter(g => g.name !== about.name) : [])];
      const own = about.title ? [{ rank: about.level, name: about.science, html: q === p ? `<b>${name(about)}</b>` : cards.button(q), science: about.science !== about.title ? about.science : '' }] : [];
      // One point can be several groups at once: the platypus is the only living member of its genus and of its family.
      for (const g of [...more.map(g => ({ rank: g.rank, name: g.name, html: q === p ? `<b>${g.common ? escape(g.common) : this.latin(g)}</b>` : cards.button(q, g.common ? escape(g.common) : this.latin(g)), science: g.common ? g.name : '' })), ...own].sort((a, b) => this.level(a.rank) - this.level(b.rank))) steps.push(g);
    }
    if (steps.length < 2) return '';
    const main = steps.filter((s, i) => MAIN.includes(s.rank) || s.rank === 'species' || i === steps.length - 1), row = s => `<tr data-rank="${escape(s.rank)}" data-name="${escape(s.name)}"${main.includes(s) ? '' : ' class="minor"'}><th scope="row">${escape(capital(shortRank(s.rank)))}</th><td>${s.html}${s.science ? ` <small>${ITALIC.has(s.rank) ? science(s.science) : escape(s.science)}</small>` : ''}</td></tr>`;
    const twice = main.some((s, i) => main.findIndex(o => o.rank === s.rank) !== i);
    return `<h3>Its place in the tree</h3><p class="dim">Choose a group to see its part of the tree.${twice ? ' A rank can appear twice, because scientists do not all rank groups in the same way.' : ''}</p><table class="ladder short">${steps.map(row).join('')}</table>
      ${main.length < steps.length ? `<button type="button" class="more" data-ladder>Show all ${steps.length} groups</button>` : ''}`;
  }

  /** Main ranks that the map does not have here, from GBIF. Often the group is not one single branch, such as the beech family. */
  fillLadder(p, found) {
    const table = this.panel.querySelector('.ladder'), rows = table ? [...table.rows] : [], own = this.level(this.app.names.about(p).level);
    for (const { rank, name } of found.groups) {
      if (!['phylum', 'class', 'order', 'family', 'genus'].includes(rank) || this.level(rank) >= own || rows.some(r => r.dataset.rank === rank)) continue;
      const here = rows.find(r => r.dataset.name === name), source = `<small>Rank from ${link('GBIF', gbif.recordsPage(found.key))}</small>`;
      if (here) {
        here.className = '';
        here.dataset.rank = rank;
        here.cells[0].textContent = capital(rank);
        here.cells[1].insertAdjacentHTML('beforeend', ` ${source}`);
        continue;
      }
      const next = rows.find(r => !r.classList.contains('minor') && this.level(r.dataset.rank) > this.level(rank));
      next?.insertAdjacentHTML('beforebegin', `<tr data-rank="${rank}"><th scope="row">${capital(rank)}</th><td>${this.latin({ rank, name })} <small>It has no branch of its own on this map. Source: ${link('GBIF', gbif.recordsPage(found.key))}</small></td></tr>`);
    }
  }

  latin(g) {
    return ITALIC.has(g.rank) ? science(g.name) : escape(g.name);
  }

  level(rank) {
    const at = ['domain', 'kingdom', 'subkingdom', 'superphylum', 'phylum', 'subphylum', 'superclass', 'class', 'subclass', 'infraclass', 'superorder', 'order', 'suborder', 'infraorder', 'superfamily', 'family', 'subfamily', 'tribe', 'subtribe', 'genus', 'subgenus', 'species', 'subspecies'].indexOf(rank);
    return at < 0 ? 14.5 : at;
  }

  foot(p) {
    const { names } = this.app, about = names.about(p), rows = [];
    if (about.common.length > 1) rows.push(['Also called', escape(about.common.slice(1, 6).join(', '))]);
    if (about.older.length) rows.push(['Other scientific names', about.older.slice(0, 4).map(science).join(', ')]);
    const wiki = `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(about.science || names.title(p))}`;
    return `<section data-part="map"></section>
      ${about.science && p ? `<section data-part="names"><h3>Names</h3><dl><div><dt>Scientific name</dt><dd>${ITALIC.has(about.level) ? science(about.science) : escape(about.science)}</dd></div><div data-part="by" hidden></div>${rows.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl></section>` : ''}
      <p class="source">Look it up: <span data-part="links">${link('Wikipedia', wiki)}</span>${about.id ? `, ${recordOf(about)}` : ''}.</p>`;
  }

  /* ---------- the parts that load ---------- */

  async fill(p, turn, organism) {
    const { tree, names } = this.app, about = names.about(p), still = () => this.turn === turn, extinct = tree.isExtinct(p);
    this.dna(p, organism, still).catch(error => {
      console.error(error);
      if (still()) this.put('dna', '<h3>DNA</h3><p class="dim">The facts about DNA did not load. Check your connection and open this page again.</p>');
    });
    let facts = {}, head = null, studied = {};
    try {
      [head, facts, studied] = await Promise.all([this.facts.about(), this.of(p), this.studies.of(p, this.app)]);
    } catch (error) {
      console.error(error);
      if (still()) this.put('facts', '<p class="dim">The facts of this page did not load. Check your connection and open it again.</p>');
    }
    if (!still()) return;
    this.known = { facts, head };
    this.word = studied.word;
    if (head) this.showFacts(p, facts, head, studied);
    const quiet = (job, otherwise) => job.catch(error => {
      console.warn(error.message);
      if (still()) otherwise?.();
    });
    const host = p ? names.host(p) : null, page = facts.page ? (facts.page.value === '-' ? '' : facts.page.value) : about.page || (host && SURE.test(host.name) ? host.name : '');
    quiet(this.story(p, page, facts, still), () => this.put('story', '<p class="dim">Wikipedia cannot be reached now. The rest of this page still works.</p>'));
    if (!organism) quiet(this.browse(p, facts, head, still), () => this.put('inside', '<p class="dim">The groups inside did not load. Check your connection and open this page again.</p>'));
    const around = this.around(p), record = (about.name || about.nearly.length) && !(about.flags & FLAG.sample) ? this.record(p, around) : Promise.resolve(null);
    record.catch(() => {});
    record.then(found => still() && found && this.fillLadder(p, found)).catch(() => {});
    quiet(this.pictures(p, facts, record, still), () => this.noPicture());
    if (about.flags & FLAG.fossilId || extinct) quiet(this.fossilMap(p, facts, still));
    if (!(about.flags & FLAG.fossilId)) quiet(record.then(found => still() && found && this.recorded(p, found, facts, head, still)));
  }

  /** The facts about p. `facts`: where from, those about its DNA are in files of their own. */
  of(p, facts = this.facts) {
    const { tree } = this.app;
    return p && tree.named[p] ? facts.of(tree.home[p], tree.row[p]) : Promise.resolve({});
  }

  /** Living people. A map of where museums and observers recorded them would mean nothing. */
  isHuman(p) {
    return this.app.names.about(p).name.startsWith('Homo sapiens') && !this.app.tree.isExtinct(p);
  }

  /** Names of all groups around p above the genus. They tell an animal from a plant with the same name. */
  around(p) {
    const { tree, names } = this.app, out = new Set();
    for (const q of tree.line(p)) {
      if (!tree.named[q]) continue;
      const about = names.about(q);
      for (const g of [about, ...about.also, ...about.nearly]) {
        if (!g.name || ['genus', 'subgenus', 'species', 'subspecies'].includes(g.rank)) continue;
        out.add(g.name);
        if (KINGDOMS[g.name]) out.add(KINGDOMS[g.name]);
      }
    }
    return out;
  }

  async record(p, around) {
    const about = this.app.names.about(p), kingdom = Object.keys(KINGDOMS).find(k => around.has(k)), found = await gbif.find(about.name || about.nearly[0].name, KINGDOMS[kingdom] || '', new Set([...around].filter(n => !['Eukaryota', 'Life'].includes(n))));
    return found;
  }

  /* facts */

  /** `studied`: what was written by hand from studies, see studies.js. It comes first, and takes the place of a row with the same name. */
  showFacts(p, facts, head, { own, species, group }) {
    const about = this.app.names.about(p), from = letter => head.sources[letter], told = new Set(own?.facts.map(f => f.label));
    const where = letter => (letter === 'f' ? `https://www.fishbase.se/summary/${facts.link?.value ?? ''}` : letter === 's' ? `https://www.sealifebase.ca/summary/${facts.link?.value ?? ''}` : letter === 'p' ? `https://paleobiodb.org/classic/basicTaxonInfo?taxon_no=${about.id}` : from(letter).url);
    const list = part => part.facts.map(f => row(f.label, f.says, f.sources));
    this.rows = [...own ? list(own) : [], ...tell(facts, head).filter(f => !told.has(f.label)).map(f => row(f.label, escape(f.says), f.sources.map(s => [from(s).name, where(s)])))];
    this.others = [
      species && `<h3>Facts about <a class="link" href="${escape(species.address)}">${science(species.name)}</a>, one of its species</h3><dl>${list(species).join('')}</dl>`,
      group && `<h3>Facts about ${this.app.cards.button(group.p)}, its ${shortRank(this.app.names.about(group.p).level)}</h3><dl>${list(group).join('')}</dl>`,
    ].filter(Boolean);
    this.listFacts();
    if (facts.by) this.namedBy(facts.by.value, link(from(facts.by.source).name, where(facts.by.source)), facts.by.source === 'k');
  }

  listFacts() {
    this.put('facts', `${this.rows.length ? `<h3>Facts</h3><dl>${this.rows.join('')}</dl>` : ''}${this.others.join('')}`);
  }

  namedBy(by, source, isPlant) {
    const part = this.part('by');
    if (!part || !part.hidden) return;
    part.hidden = false;
    const isGroup = !/^((sub)?species|variety|forma?)$/.test(this.app.names.about(this.p).rank);
    part.innerHTML = `<dt>Named by</dt><dd>${escape(by)} <span class="dim">${escape(authority(by, isPlant, isGroup))}</span> <small class="from">${source}</small></dd>`;
  }

  /* DNA */

  /** An organism: what is known about its DNA. A group: how many of its species have a genome in NCBI's list. */
  async dna(p, organism, still) {
    const { dna, tree, names } = this.app, extinct = tree.isExtinct(p), list = `${link('NCBI', NCBI)}’s list, where researchers make genomes public`;
    let html = '';
    if (organism) {
      const [head, facts] = await Promise.all([dna.about(), this.of(p, dna)]), rows = tellDna(facts, head, { title: names.title(p), human: this.isHuman(p) });
      // a genome that was read does not have to be in the list, and the map shows only the list
      const other = facts.entry || facts.part ? '' : !extinct ? await this.nearGenome(p, list) : rows.some(r => r.label === 'Genome') ? `<p>${list}, has no genome of it. So it stays dark on the map.</p>` : '';
      html = `${rows.length ? `<dl>${rows.map(r => row(r.label, r.html, r.sources)).join('')}</dl>` : ''}${other}`;
    } else {
      const counts = (await dna.load()).of(tree, p), says = share(counts, { whole: !p, extinct, own: names.isSpread(p) });
      if (says) html = `<p>${capital(says)} ${have(counts)} a genome in ${list}.</p>`;
    }
    if (still() && html) this.put('dna', `<h3>DNA</h3><p class="dim">A genome is one full set of the DNA of a living thing, written in four chemical letters: A, C, G and T.</p>${html}<button type="button" class="light-up" data-genomes>Show all genomes on the map</button>`);
  }

  /** For an organism without a genome of its own: that of its species, or else the closest relative that has one. */
  async nearGenome(p, list) {
    const { dna, tree, names, cards, landmarks } = this.app, genomes = await dna.load(), { rank } = names.about(p), inside = below(genomes.of(tree, p));
    if (rank !== 'species') {
      let q = tree.parent[p];
      while (q > 0 && !names.isOrganism(q)) q = tree.parent[q];
      return q > 0 && genomes.of(tree, q).living ? `<p>${list}, has a genome of its species, ${cards.button(q)}.</p>` : '';
    }
    if (inside.length) return `<p>${list}, has genomes of parts of this species: ${listed(inside)}.</p>`;
    const { number: near, alone } = genomes.near(tree, p, landmarks.all.filter(m => !m.group).map(m => m.number));
    const who = tree.uncertain[p] ? 'A member of the same group with one' : alone ? 'Its closest relative with one' : 'One of its closest relatives with one';        // if only its group is known, nobody can say who is closest
    return `<p>This site found no genome of this species in ${list}. ${who}: ${cards.button(await tree.locate(near))}.</p>`;
  }

  /* the introduction */

  async story(p, page, facts, still) {
    const { tree, names, cards } = this.app, about = names.about(p), what = about.rank === 'species' ? 'species' : names.isOrganism(p) ? 'organism' : 'group';
    let text = page && await article(page), note = '';
    if (!still()) return;
    if (text && facts.pagefor) {
      const other = facts.pagefor.value, shown = !isPart(other, about.name) && /ceae$|idae$|inae$|ales$/.test(other) ? escape(other) : science(other);
      note = isPart(other, about.name) ? `This text is about ${shown}, which is part of this ${what}.` : `This text is about the ${genusOrGroup(other, about.name)} ${shown}, which this ${what} belongs to.`;
    } else if (text && !about.title && names.host(p)) note = `This text is about ${this.latin(names.host(p))}. All or most of its members are on this branch.`;
    else if (text && about.name.includes(' ') && text.title.replace(/ \(.*/, '') === about.name.split(' ')[0]) note = `This text is about the genus ${science(about.name.split(' ')[0])}, which this ${what} belongs to.`;
    if (!text && p && (about.title || names.isOrganism(p))) {
      // the closest group around it that has an article
      for (let q = tree.parent[p], tries = 0; q > 0 && tries < 4; q = tree.parent[q]) {
        if (!tree.named[q]) continue;
        const near = names.about(q), [own] = [near, ...near.nearly];
        if (['class', 'phylum', 'kingdom', 'domain'].includes(near.level)) break;
        const known = await this.of(q).catch(() => ({}));
        if (!still()) return;
        const title = known.page ? (known.page.value === '-' ? '' : known.page.value) : near.page;
        if (!title) continue;
        tries++;
        text = await article(title);
        if (!still()) return;
        if (text) {
          note = `English Wikipedia has no article about this ${what} that this site could find. This text is about its ${escape(shortRank(own.rank || near.level))}, ${cards.button(q)}, and not about the ${what} itself.`;
          break;
        }
      }
    }
    const part = this.part('story');
    part.removeAttribute('aria-busy');
    if (!text) {
      part.innerHTML = about.title && p ? `<p class="dim">English Wikipedia has no article about it that this site could find. So this page shows only what other sources have.</p>` : '';
      return;
    }
    const url = text.url;
    part.innerHTML = `${note ? `<p class="about">${note}</p>` : ''}<div class="text" lang="en">${this.word ? this.studies.mark(text.html, this.word) : text.html}</div>
      <p class="source">From the Wikipedia article ${link(`“${text.title}”`, url)}, by its authors, ${link('CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/')}.${facts.simple && !note ? ` ${link('In simple English', `https://simple.wikipedia.org/wiki/${encodeURIComponent(facts.simple.value.replaceAll(' ', '_'))}`)}.` : ''}</p>`;
    if (!note) this.put('links', link('Wikipedia', url));
  }

  /* pictures */

  /** Pictures from the most to the least certain. A picture that does not show this organism says so. */
  async pictures(p, facts, record, still) {
    const { tree, names } = this.app, about = names.about(p), extinct = tree.isExtinct(p), organism = names.isOrganism(p), own = [about.name, ...about.older].filter(Boolean), chosen = this.shots.length;
    const what = about.rank === 'species' ? 'species' : organism ? 'organism' : 'group', add = shots => still() && this.addShots(shots.filter(Boolean));
    const late = async job => {
      try {
        return await job();
      } catch (error) {
        console.warn(error.message);
        return [];
      }
    };
    if (facts.picture && !chosen) {
      const other = facts.picturefor?.value, name = about.name;
      const stands = !other ? '' : isPart(other, name) ? `This picture shows ${other}, which is part of this ${what}.` : `This picture is about the ${genusOrGroup(other, name)} ${other}, and can show another member of it.`;
      await late(async () => add([await commons(facts.picture.value)].map(s => s && { ...s, says: s.says || (PRESSED.at.test(s.title) ? PRESSED.says : !organism ? `File “${s.title}”` : extinct ? REMAINS : ''), stands })));
    }
    if (!still()) return;
    // Photos of finds would show people who did not ask for it
    const human = this.isHuman(p);
    if (facts.inat && organism && !human) await late(async () => add((await inaturalist(facts.inat.value, own)).map(s => (extinct ? { ...s, says: REMAINS } : s))));
    if (!still()) return;
    if (organism && !human && this.shots.length < 3) {
      const found = await late(() => record), key = found?.key;
      if (!still()) return;
      if (key && !extinct) await late(async () => add(await gbif.photos(key, 'HUMAN_OBSERVATION')));
      // Dried mushrooms and labels in envelopes tell a visitor nothing
      if (key && still() && !this.shots.length && !this.around(p).has('Fungi')) await late(async () => add(await gbif.photos(key, extinct ? 'FOSSIL_SPECIMEN' : 'PRESERVED_SPECIMEN')));
    }
    if (!still() || this.shots.length) return;
    if (p) await this.stand(p, still, add, late, what);
    if (still() && !this.shots.length) this.noPicture();
  }

  /** Nothing shows it itself. For an organism: a picture of its genus or family. For a group: one of a part of it. Else a silhouette. */
  async stand(p, still, add, late, what) {
    const { tree, names } = this.app, fossil = !!(names.about(p).flags & FLAG.fossilId);
    if (names.isOrganism(p)) {
      for (let q = tree.parent[p]; q > 0; q = tree.parent[q]) {
        if (!tree.named[q]) continue;
        const near = names.about(q);
        if (!['genus', 'subgenus', 'section', 'species group', 'tribe', 'subtribe', 'subfamily', 'family'].includes(near.level)) {
          if (MAIN.includes(near.level)) break;
          continue;
        }
        const known = await this.of(q).catch(() => ({}));
        if (!still()) return;
        if (known.picture) {
          await late(async () => add([await commons(known.picture.value)].map(s => s && { ...s, stands: `This is not a picture of this ${what}. It shows its ${shortRank(near.level)}, ${near.science}, and can be of a relative.` })));
          if (!still() || this.shots.length) return;
        }
        if (near.level === 'family') break;
      }
    } else {
      const inner = tree.kids[p] <= 400 ? tree.branches(p).map(c => names.within(c)).filter(q => q >= 0).sort((a, b) => names.fame(b) - names.fame(a)).slice(0, 3) : [];
      for (const q of inner) {
        const known = await this.of(q).catch(() => ({}));
        if (!still()) return;
        if (!known.picture || known.picturefor) continue;
        await late(async () => add([await commons(known.picture.value)].map(s => s && { ...s, stands: `No open picture of this group as a whole was found. This one shows a part of it: ${names.inside(q)}.` })));
        if (!still() || this.shots.length) return;
      }
    }
    const ids = tree.line(p).reverse().filter(q => tree.named[q]).map(q => names.about(q)).filter(a => a.id && sourceId(a)[0] === (fossil ? 'p' : 'o')).map(a => a.id);
    if (ids.length) {
      await late(async () => {
        const s = await silhouette(ids, fossil), about = names.about(p), same = s && [about.name, ...about.older, about.nearly[0]?.name].includes(s.shows);
        // PhyloPic can answer with a relative, a group around it or, for a group, one of its members
        add([s && { ...s, stands: same ? '' : `No open picture of this ${what} was found.${s.shows ? ` The silhouette is of ${s.shows}${names.isOrganism(p) ? '' : ', a member or a relative'}.` : ' The silhouette can be of a relative.'}` }]);
      });
    }
  }

  addShots(shots) {
    const had = this.shots.length;
    for (const s of shots) if (!this.shots.some(t => t.page === s.page)) this.shots.push(s);
    if (!had && this.shots.length) this.showShot(0);
    else if (this.shots.length !== had) this.count();
  }

  showShot(i) {
    const { shots } = this, part = this.part('shots');
    if (!part || !shots.length) return;
    this.shown = (i + shots.length) % shots.length;
    const s = shots[this.shown], title = this.app.names.title(this.p);
    part.hidden = false;
    part.innerHTML = `<figure class="${s.drawn ? 'drawn' : ''}"><img src="${escape(s.url)}" alt="${escape(s.stands || (s.says ? `${title}: ${shorten(s.says)}` : title))}"${s.at ? ` style="object-position:${s.at}"` : ''} referrerpolicy="origin"></figure><div class="turn"></div>`;
    this.credit();
    this.count();
  }

  /** What the picture shows, in the words of its source, and who made it. A long text is only there with its beginning, unless `whole`. */
  credit(whole = false) {
    const s = this.shots[this.shown], short = { says: shorten(s.says), author: shortenNames(s.author) }, { says, author } = whole ? s : short, isLong = short.says !== s.says;
    const button = isLong || short.author !== s.author ? ` <button type="button" data-whole aria-expanded="${whole}">Show ${whole ? 'less' : 'more'}</button>` : '';
    const shows = says && `<span class="says">${escape(says)}${/[.…!?]["”’')\]]*$/.test(says) ? '' : '.'}</span>${isLong && whole ? `<span class="apart">This text comes from ${s.from}. This site has not checked it.${button}</span>` : isLong ? button : ''} `;
    const made = `${s.drawn ? 'Silhouette' : 'Picture'}: ${author ? `${escape(author)}${isOver(author) ? '' : ','} ` : ''}${[s.license && (s.license.url ? link(s.license.name, s.license.url) : escape(s.license.name)), link(s.from || 'source', s.page)].filter(Boolean).join(', ')}.${s.author && s.license ? '' : ' Its page names the author and the license.'}${isLong ? '' : button}`;
    this.put('credit', `${s.stands ? `<b>${escape(s.stands)}</b> ` : ''}${shows}${isLong || says.includes('\n') ? `<span class="apart">${made}</span>` : made}`);
  }

  /** A finger moved to the side over the picture. */
  swipe(by) {
    if (this.shots.length > 1) this.showShot(this.shown + by);
  }

  count() {
    const turn = this.panel.querySelector('.turn');
    if (turn) turn.innerHTML = this.shots.length > 1 ? `<button type="button" data-shot="-1" aria-label="Previous picture">‹</button><span>${this.shown + 1} of ${this.shots.length}</span><button type="button" data-shot="1" aria-label="Next picture">›</button>` : '';
  }

  /** The picture that is shown did not load. */
  drop() {
    this.shots.splice(this.shown, 1);
    if (this.shots.length) this.showShot(Math.min(this.shown, this.shots.length - 1));
    else this.noPicture();
  }

  noPicture() {
    const part = this.part('shots');
    if (!part || this.shots.length) return;
    part.hidden = true;
    part.innerHTML = '';
    this.put('credit', this.p && this.app.names.about(this.p).title ? 'No open picture of it was found.' : '');
  }

  /* who named it, how endangered it is, and where it lives */

  async recorded(p, found, facts, head, still) {
    const about = this.app.names.about(p), species = found.name;
    if (found.by && !facts.by) this.namedBy(found.by, link('GBIF', gbif.recordsPage(found.key)), this.around(p).has('Chloroplastida'));
    if (found.risk && about.rank === 'species') {
      const url = `https://www.iucnredlist.org/search?query=${encodeURIComponent(species)}&searchType=species`;
      this.put('risk', `<a class="risk r-${found.risk.toLowerCase()}" href="${escape(url)}" target="_blank" rel="noopener">${gbif.RISK[found.risk]}</a>`);
      this.rows.unshift(`<div><dt>At risk?</dt><dd>${gbif.RISK[found.risk]}: ${RISK_MEANS[found.risk]}. <small class="from">${link('IUCN Red List', url)}, through GBIF</small></dd></div>`);
      this.listFacts();
    }
    if (this.app.tree.isExtinct(p) || this.isHuman(p)) return;
    const records = await gbif.places(found.key);
    if (!still()) return;
    if (!records) return this.put('map', '<h3>Where it was recorded</h3><p class="dim">GBIF, which collects records from museums and observers, has no record of it with a place.</p>');
    this.put('map', `<h3>Where it was recorded</h3>${recordMap(gbif.tiles(found.key), `World map with ${number(records)} records`)}
      <p class="dim">${number(records)} ${records === 1 ? 'record' : 'records'} from museums and observers. Brighter means more. Some can be animals in zoos, plants in gardens, or mistakes, and an empty area can also mean that nobody has looked there. Source: ${link('GBIF', gbif.recordsPage(found.key))}.</p>`);
  }

  /** Some extinct species, such as the woolly mammoth, have the number of another list. Then the facts say which number the fossil database has for it. */
  async fossilMap(p, facts, still) {
    const about = this.app.names.about(p), id = about.flags & FLAG.fossilId ? about.id : facts.pbdb?.value;
    if (!id || !this.app.names.isOrganism(p)) return;
    const { places, finds: n, countries, more } = await finds(id);
    if (!still() || !places.length) return;
    const nation = new Intl.DisplayNames(['en'], { type: 'region' }), named = countries.map(c => {
      try {
        return nation.of(c);
      } catch {
        return '';
      }
    }).filter(n => n && n.length > 2);
    this.put('map', `<h3>Where its fossils were found</h3>${pointMap(places, `World map with ${places.length} places`)}
      <p class="dim">${more ? 'More than ' : ''}${number(n)} ${n === 1 ? 'find' : 'finds'}${named.length ? ` in ${named.length > 6 ? `${named.length} countries` : listed(named)}` : ''}, on a map of today. The continents have moved since then. Source: ${link('Paleobiology Database', `https://paleobiodb.org/classic/basicTaxonInfo?taxon_no=${id}`)}.</p>`);
  }

  /* ---------- browsing ---------- */

  /** The groups directly inside p, by rank. For a genus: its species. */
  async browse(p, facts, head, still) {
    const { tree, names } = this.app;
    let q = p;
    while (q > 0 && !this.isMain(q)) q = tree.parent[q];
    const [low, high] = [tree.number[p], tree.number[p] + tree.size[p]], own = q === p ? facts : q ? await this.of(q) : {}, text = q ? own.in?.value : head.top;
    if (!still()) return;
    const found = (text ? text.split(';') : []).map(e => {
      const [n, rank, tips, gone, fame, name, common] = e.split('|');
      return { number: +n, rank: +rank, tips: +tips, gone: +gone, fame: +fame, name, common };
    }).filter(e => e.number > low && e.number < high);
    // Lists of more than 400 are cut. Then only the group itself knows how many there are.
    const cut = new Map((own.cut?.value || '').split(';').filter(Boolean).map(x => x.split(':').map(Number))), part = this.part('inside');
    if (found.length) {
      const sections = MAIN.map((rank, i) => [rank, found.filter(e => e.rank === i), cut.get(i)]).filter(([, list]) => list.length), rest = tree.tips[p] - found.reduce((n, e) => n + e.tips, 0);
      part.innerHTML = `<h3>Look inside</h3>${sections.map(([rank, list, all], i) => this.list(all && q !== p ? `${capital(PLURAL[rank])}, the best known` : `${number(all || list.length)} ${list.length === 1 ? rank : PLURAL[rank]}`, list.map(e => this.entry(e, rank)), all) + (i ? '' : this.explanation())).join('')}
        ${rest > 0 && !sections.some(([, , all]) => all) ? `<p class="dim">${number(rest)} more ${rest === 1 ? 'member is' : 'members are'} in none of these groups. Zoom in on the map to see them.</p>` : ''}`;
    } else {
      const { list, all } = await this.members(p);
      if (!still()) return;
      if (list.length) part.innerHTML = `<h3>Look inside</h3>${this.list(`${number(tree.tips[p])} ${tree.tips[p] === 1 ? 'member' : 'members'}`, list.map(m => this.app.cards.relative(m)), !all)}${all ? '' : `<p class="dim">These are only some of them. Zoom in on the map to see the others.</p>`}`;
    }
    part.removeAttribute('aria-busy');
    if (!names.about(p).title && !part.textContent) part.remove();
  }

  isMain(p) {
    const about = this.app.names.about(p);
    return [about, ...about.also, ...about.nearly].some(g => g.name && MAIN.includes(g.rank));
  }

  /** `more`: there are others that are not in the list. */
  list(title, items, more) {
    return `<h4>${title}</h4><div class="kin${items.length > FEW ? ' short' : ''}">${items.join('')}</div>
      ${items.length > FEW ? `<button type="button" class="more" data-more>Show ${more ? number(items.length) : `all ${number(items.length)}`}</button>` : ''}`;
  }

  entry({ number: n, tips, gone, name: latin, common }, rank) {
    const { tree } = this.app, own = tree.meta.tint[n], color = own || tree.colors[tree.tint[this.p]], science = ITALIC.has(rank) ? `<i class="science">${escape(latin)}</i>` : escape(latin), living = tips - gone;
    const count = !gone ? `${number(living)} living` : !living ? `${number(gone)} extinct` : `${number(living)} living, ${number(gone)} extinct`;
    return `<button type="button" data-go="${n}"><i style="--color:${escape(color)}"></i><span>${common ? escape(common) : science}<small>${common ? `${science}, ` : ''}${count}</small></span></button>`;
  }

  /** What the word in the introduction means. It does not stand at the word itself, because the text of Wikipedia can change or be missing. */
  explanation() {
    const { word } = this;
    return word ? `<details class="explain"${this.reading ? ' open' : ''}><summary><span>${escape(word.ask)}<small>${escape(word.answer)}</small></span></summary>
      ${word.text.map(({ says, sources }) => `<p>${says}. <small class="from">${sources.map(([study, url]) => link(study.split(',')[0], url)).join(', ')}</small></p>`).join('')}</details>` : '';
  }

  /** From the word to what it means. */
  explain() {
    const { panel } = this, box = panel.querySelector('.explain');
    box.open = true;
    box.querySelector('summary').focus({ preventScroll: true });
    panel.scrollTo({ top: box.offsetTop - 64, behavior: this.app.camera.calm ? 'auto' : 'smooth' });          // above it there is room for the button that closes the page
  }

  /** The organisms of a small group, the best known first. */
  async members(p) {
    const { tree, names } = this.app, list = [], todo = [p];
    let steps = 0;
    while (todo.length && list.length < MOST && steps++ < 6000) {
      const q = todo.shift();
      if (q !== p && names.isOrganism(q)) list.push(q);
      else todo.push(...await tree.open(q));
    }
    return { list: list.sort((a, b) => names.fame(b) - names.fame(a) || a - b), all: !todo.length };
  }

  /* ---------- clicks ---------- */

  click(e) {
    const turn = e.target.closest('[data-shot]'), more = e.target.closest('[data-more]'), ladder = e.target.closest('[data-ladder]'), whole = e.target.closest('[data-whole]');
    if (turn) {
      this.showShot(this.shown + +turn.dataset.shot);
      this.panel.querySelector(`[data-shot="${turn.dataset.shot}"]`)?.focus({ preventScroll: true });
    }
    if (more) {
      const list = more.previousElementSibling, at = list.children[FEW];
      list.classList.remove('short');
      more.remove();
      at?.focus({ preventScroll: true });
    }
    if (ladder) {
      ladder.previousElementSibling.classList.remove('short');
      ladder.remove();
    }
    if (e.target.closest('[data-explain]')) this.explain();
    if (whole) {
      const open = whole.getAttribute('aria-expanded') === 'true';
      this.credit(!open);
      this.panel.querySelector('[data-whole]').focus({ preventScroll: !open });          // "Show less" can stand far below the beginning of the text, so the page goes back there
    }
  }
}
