// What the cards and pages about viruses say. The look is the one of the organism pages.

import { CENTER } from '../cards.js';
import { idOf } from '../favorites.js';
import { capital, escape, ITALIC, number } from '../words.js';
import { HOST } from './data.js';
import { GENOME, factsOf, kindOf } from './facts.js';
import { facePlace } from './map.js';
import { shape } from './shape.js';

const HOW = { '': '', carries: 'It carries the virus to others', maybe: 'Thought to be a natural host' };
const science = text => `<span class="science">${escape(text)}</span>`;
const link = ([name, url]) => `<a href="${escape(url)}" target="_blank" rel="noopener">${escape(name)}</a>`;
const DATABASE = link(['Virus-Host DB', 'https://www.genome.jp/virushostdb/']);
const species = n => `${number(n)} species`, organisms = n => `${number(n)} ${n === 1 ? 'organism' : 'organisms'}`;
/** Stands for a virus without a picture, in the color of its realm, where others have one. */
export const star = color => `<i class="medal star" style="--color:${escape(color)}"></i>`;
/** A record can name a whole group, such as the mosquitoes. That is no organism. */
const single = hosts => hosts.filter(h => !(h.how & HOST.group)).length;

export class VirusPages {
  constructor(app, viruses) {
    Object.assign(this, { app, viruses, list: link([`ICTV, ${viruses.release.replace(/ \(.*/, '')}`, 'https://ictv.global/msl']) });
  }

  /** A name as a button for a visitor who has moved away: it brings the map back. */
  center(thing, title, more = '') {
    return `<button type="button" data-virus-center="${thing.kind}.${thing.i}" data-center title="Recenter the map"${more}>${escape(title)}${CENTER}</button>`;
  }

  /* ---------- small parts ---------- */

  medal(s) {
    const picture = s.page?.picture;
    return picture ? `<i class="medal virus" style="background-position:${facePlace(picture.face)}"></i>` : `<i class="dot" style="--color:${escape(s.realm.color)}"></i>`;
  }

  /** The picture of a virus or a star, always round and large. Groups have a star. */
  face(thing) {
    return thing.page?.picture ? this.medal(thing) : star(thing.realm?.color || thing.color);
  }

  /** What the list of favorites shows of a virus or a group that was saved, with its `medal`. `notes`: what kind of group it is, and its former name if it has another one now. `warning`: the
   *  official list has changed more than the name. At ICTV a species or a group keeps its number for good, unless it is split, joined with another, or taken out. */
  saved(f) {
    const { viruses } = this, id = idOf(f.at), known = viruses.withId(id), thing = known ?? viruses.named(f.at.replace(/^\w+\//, ''));
    if (!thing) return { ...f, medal: star(f.color), warning: 'No longer in the official list' };
    const now = known ? viruses.favorite(thing, id) : f, taxon = thing.taxa?.find(t => t.name === now.name), notes = [];
    if (taxon) notes.push(`${capital(taxon.rank)} of viruses`);
    else if (!thing.name) notes.push('Viruses without a realm');
    if (now.name !== f.name) notes.push(`Saved as ${f.name}`);
    return { ...f, ...now, at: f.at, medal: this.face(thing), notes, warning: !known && id !== f.at && (taxon || thing.id) ? 'Split or joined with another since you saved it' : '' };
  }

  /** A row that opens the page of a virus. */
  row(s, note = '') {
    return `<button type="button" data-virus="${s.i}">${this.medal(s)}<span>${escape(s.title)}<small>${note || escape(s.family.name || s.genus.name)}</small></span></button>`;
  }

  /** Where a statement comes from. */
  from(ids) {
    return `<small class="from">${[...new Set(ids)].map(id => link(this.viruses.sources[id])).join('; ')}</small>`;
  }

  button(thing, text = thing.name) {
    return `<a class="link" href="${escape(this.viruses.address(thing))}" data-virus-go="${thing.kind}.${thing.i}">${escape(text)}</a>`;
  }

  /** What the site knows about a host from the start. Where the tree has only a branch around it, that branch can be known for something else. */
  markOf(host) {
    const mark = this.app.landmarks.points.get(host.number);
    return mark && (mark.name === host.name || !(host.how & (HOST.genus | HOST.scattered))) ? mark : null;
  }

  /** An organism by its everyday name, if the site knows one. */
  nameOf(host) {
    const common = host.title || this.markOf(host)?.common[0];
    return common ? { title: common, name: host.name } : { title: host.name, name: '' };
  }

  /** The scientific name of a host. Those of families and larger groups are not in italics. */
  scienceOf({ name, rank }) {
    return ITALIC.has(rank) ? science(name) : escape(name);
  }

  /** What to say if a host is not simply on the tree. */
  placeOf({ number: of, how, genus, onTree }) {
    if (of < 0) return 'Not on the tree';
    if (how & HOST.genus) return `Only its genus, ${science(genus)}, is on the tree${how & HOST.scattered ? ', and not as one single branch' : ''}`;
    return [onTree && `On the tree: ${science(onTree)}`, how & HOST.group && 'The record names only this group', how & HOST.scattered && 'Not one single branch on the tree'].filter(Boolean).join(' · ');
  }

  hostRow({ host, how, source }, checked) {
    const { title, name } = this.nameOf(host), picture = this.markOf(host) && this.app.landmarks.pictures.get(host.number), notes = [name && this.scienceOf(host), HOW[how], this.placeOf(host)].filter(Boolean).join(' · ');
    const inside = `${picture ? this.app.cards.medalOf({ picture }) : `<i class="dot" style="--color:${escape(host.color || '#aab6e0')}"></i>`}<span>${name ? escape(title) : this.scienceOf(host)}${notes ? `<small>${notes}</small>` : ''}</span>`;
    return `<div class="host"${host.number >= 0 ? ` data-host="${host.number}" data-name="${escape(host.name)}"` : ''}>${host.number >= 0 ? `<button type="button" data-go="${host.number}">${inside}</button>` : `<div class="lost">${inside}</div>`}${checked && source !== 'vhdb' ? this.from([source]) : ''}</div>`;
  }

  /** Organisms that the site knows best come first. */
  sorted(links) {
    const fame = ({ host }) => this.markOf(host)?.fame ?? (host.number < 0 ? -2 : -1);
    return [...links].sort((a, b) => fame(b) - fame(a) || a.host.name.localeCompare(b.host.name));
  }

  /* ---------- the page of a virus ---------- */

  page(s) {
    const { viruses } = this, { page } = s, links = viruses.links[s.i], placed = links.filter(l => l.host.number >= 0), picture = page?.picture, from = ids => this.from(ids);
    const shown = page ? links : this.sorted(links), few = 8, main = placed.length ? `<button type="button" class="main" data-show-hosts="${s.i}">${placed.length === 1 ? 'Show its host on the tree' : 'Show its hosts on the tree'}</button>` : '';
    const where = s.family.name ? `the ${s.family.rank} ${this.button(s.family)}` : 'no family yet', status = `Virus in ${where}${s.realm.name ? `, realm ${this.button(s.realm)}` : ', which belongs to no realm yet'}.`;
    const infects = page ? links.some(l => l.how) ? 'What it infects, and who carries it' : 'What it infects' : 'Recorded in';
    return `<button type="button" class="grab" data-grab aria-label="Make this page taller or shorter"></button>
      ${picture ? `<div class="shots"><figure class="${picture.looks || ''}"><img src="img/viruses/${picture.file}.jpg" alt="${escape(picture.shows)}" style="object-position:${picture.at || '50% 50%'}"></figure></div>` : ''}
      <button type="button" class="close" data-close aria-label="Close">×</button>
      <div class="page virus-page${picture ? '' : ' plain'}" style="--color:${s.realm.color}">
        <h2>${this.center(s, s.title)}</h2>
        <p class="science">${escape(s.name)}</p>
        <p class="status">${status}</p>
        ${picture ? `<p class="credit">${picture.stands ? `<b>${escape(picture.stands)}</b> ` : ''}${escape(picture.shows)} Picture: ${escape(picture.author)}, ${picture.terms ? link([picture.license, picture.terms]) : escape(picture.license)}, ${link(['source', picture.page])}.</p>` : ''}
        <div class="actions" data-actions>${main}${this.app.cards.actions(`species.${s.i}`)}</div>
        ${page ? `<section class="story"><div class="text">${page.text.map(([says, ids]) => `<p>${escape(says)}</p>${from(ids)}`).join('')}</div></section>`
          : '<p class="unchecked">What you see here comes straight from the official list and from Virus-Host DB. Nobody has checked it one by one.</p>'}
        <section data-hosts><h3>${infects}</h3>
          ${shown.length ? `<div class="kin hosts${shown.length > few + 2 ? ' short' : ''}">${shown.map(l => this.hostRow(l, !!page)).join('')}</div>${shown.length > few + 2 ? `<button type="button" class="more" data-all>Show all ${number(shown.length)}</button>` : ''}` : '<p class="dim">No host is recorded in Virus-Host DB.</p>'}
          <p class="dim">${page ? `${page.hostNote ? `${escape(page.hostNote)} ` : ''}${links.some(l => l.source === 'vhdb') ? `Hosts without a source of their own are from ${DATABASE}.` : ''}` : shown.length ? `From ${DATABASE}. Some records come from the laboratory, and not from nature.` : 'That does not mean that it has none.'}</p></section>
        <h3>Facts</h3><dl>${page ? page.facts.map(([label, says, ids]) => `<div><dt>${escape(label)}</dt><dd>${escape(says)} ${from(ids.length ? ids : ['ictv'])}</dd></div>`).join('') : `${GENOME[kindOf(s.genome)] ? `<div><dt>Genetic material</dt><dd>${GENOME[kindOf(s.genome)]}. <small class="from">${this.list}</small></dd></div>` : ''}${s.short ? `<div><dt>Short name</dt><dd>${escape(s.short)} <small class="from">${this.list}</small></dd></div>` : ''}`}</dl>
        ${page?.shape ? `<section class="drawing">${shape(page.shape, !page.unsized)}<p class="dim">${page.unsized || !page.shape[1] ? 'Simple drawing of its shape, not to scale.' : 'Simple drawing of its shape, to scale.'}</p></section>` : ''}
        ${this.ladder(s)}
        ${this.relatives(s)}
        <section><h3>Names</h3><dl><div><dt>Species</dt><dd>${science(s.name)}</dd></div>${s.virus && s.virus !== s.title ? `<div><dt>Virus</dt><dd>${escape(s.virus)}</dd></div>` : ''}${s.records.length ? `<div><dt>Genome</dt><dd>${s.records.slice(0, few).map(r => link([r, `https://www.ncbi.nlm.nih.gov/nuccore/${encodeURIComponent(r)}`])).join(', ')}${s.records.length > few ? ` and ${number(s.records.length - few)} more` : ''} <small class="from">GenBank, by way of ${this.list}</small></dd></div>` : ''}</dl></section>
        <p class="source">Look it up: ${link(['ICTV', `https://ictv.global/taxonomy/taxondetails?ictv_id=${encodeURIComponent(s.id)}`])}${page?.wiki ? `, ${link(['Wikipedia', `https://en.wikipedia.org/wiki/${encodeURIComponent(page.wiki.replaceAll(' ', '_'))}`])}` : ''}.</p></div>`;
  }

  /** The groups around a virus, from the closest relatives to the most distant ones: what it shares with them, and the best known viruses that each step adds. */
  ladder(s) {
    const { viruses } = this, line = viruses.lineage(s).slice(0, -1).reverse(), known = [...viruses.pages.keys()], rows = [`<li style="--color:${s.realm.color}"><button type="button" class="rung" data-step="species.${s.i}" aria-current="true"><i></i><span>${escape(s.title)}</span></button></li>`];
    let [from, to] = [s.i, s.i + 1];
    for (const g of line) {
      const [a, b] = viruses.range(g), fresh = known.filter(i => i >= a && i < b && (i < from || i >= to)), more = b - a - (to - from), said = more && viruses.toldOf(g).shares?.[0];
      rows.push(`<li style="--color:${g.color}"><button type="button" class="rung" data-step="${g.kind}.${g.i}"><i></i><span><small>${capital(g.rank || g.kind)}</small>${g.kind === 'genus' ? `<i class="name">${escape(g.name)}</i>` : escape(g.name)}</span><em>${species(g.n)}</em></button>
        ${said ? `<p>${escape(this.fill(said[0], g))} ${this.from(said[1])}</p>` : ''}${fresh.length ? `<div class="adds">${fresh.slice(0, 6).map(i => `<button type="button" data-virus="${i}">${this.medal(viruses.species(i))}${escape(viruses.species(i).title)}</button>`).join('')}</div>` : more ? '' : '<p>No other species is known in it.</p>'}</li>`);
      [from, to] = [a, b];
    }
    return `<section class="ladder-of-groups"><h3>Its relatives</h3><p class="dim">From the closest to the most distant. Every step is a larger group that holds the ones before it. Click a step to see it on the map, and point at one to light it up.</p><ol class="rungs">${rows.join('')}</ol><p class="dim">${s.realm.name ? `Nothing beyond its realm is known to be related to it. As far as anyone knows, each realm began on its own. ${this.from(['koonin24', 'krupovic21'])}` : 'It belongs to no realm yet, so its more distant relatives are unknown.'}</p></section>`;
  }

  relatives(s) {
    const { viruses } = this, { genus } = s, others = [];
    for (let i = genus.first; i < genus.first + genus.n; i++) if (i !== s.i) others.push(i);
    if (!others.length) return '';
    others.sort((a, b) => viruses.pages.has(b) - viruses.pages.has(a) || viruses.links[b].length - viruses.links[a].length);
    return `<h3>Others in its genus</h3><div class="kin">${others.slice(0, 5).map(i => this.row(viruses.species(i), science(viruses.species(i).name))).join('')}</div>${others.length > 5 ? `<p class="dim">And ${number(others.length - 5)} more.</p>` : ''}`;
  }

  /* ---------- on the page of an organism or a group ---------- */

  /** All viruses recorded in it, or in anything inside it. */
  section(p) {
    const { viruses, app } = this, { tree, names } = app, { found, hosts } = viruses.of(tree.number[p], tree.size[p]), organism = names.isOrganism(p), head = `<h3>Viruses found in ${organism ? 'it' : 'them'}</h3>`;
    if (!found.size) return tree.isExtinct(p) ? '' : `${head}<p class="dim">No virus is recorded here in ${DATABASE}. That does not mean that there is none.</p>`;
    const all = [...found.keys()], known = [...viruses.pages.keys()].filter(i => found.has(i)), rest = all.filter(i => !viruses.pages.has(i)).sort((a, b) => viruses.links[a].length - viruses.links[b].length || a - b), first = [...known.slice(0, 6), ...rest.slice(0, Math.max(0, 4 - known.length))];
    const note = i => {
      const how = found.get(i), s = viruses.species(i);
      return how === 'carries' ? 'It carries this virus to others' : how === 'maybe' ? 'Thought to be a natural host' : escape([s.family.name, s.realm.name].filter(Boolean).join(', ') || 'No family and no realm yet');
    };
    const many = single(hosts), where = !organism ? many ? `${organisms(many)} of this group` : 'this group' : hosts.every(h => h.number === tree.number[p]) ? 'it' : 'it or in its subspecies';
    return `${head}
      <p class="says">${all.length === 1 ? 'One species of virus is' : `${species(all.length)} of viruses are`} recorded in ${where}.</p>
      <div class="acts"><button type="button" class="main" data-light="${tree.number[p]}" data-size="${tree.size[p]}" data-title="${escape(names.title(p))}">${all.length === 1 ? 'Show it' : 'Show them'} among the viruses</button></div>
      <div class="kin viruses">${first.map(i => this.row(viruses.species(i), note(i))).join('')}</div>
      ${all.length > first.length ? `<details class="every"><summary>All ${number(all.length)}</summary><div data-every="${tree.number[p]}.${tree.size[p]}"></div></details>` : ''}
      <p class="dim">From ${DATABASE}. Some of these infections were only seen in the laboratory. Viruses that nobody has looked for are missing.</p>`;
  }

  /** One line on the small card of a group. */
  line(p) {
    const { viruses, app } = this, { tree, names } = app;
    if (!p) return '';
    const { found } = viruses.of(tree.number[p], tree.size[p]);
    return found.size ? `<p><a class="link" href="#viruses/in/${escape(names.address(p).slice(1))}" data-light="${tree.number[p]}" data-size="${tree.size[p]}" data-title="${escape(names.title(p))}">${species(found.size)} of viruses</a> ${found.size === 1 ? 'is' : 'are'} recorded in it.</p>` : '';
  }

  /** The long list, by family. It is only made when someone opens it. */
  every(numberOfIt, size) {
    const { viruses } = this, { found } = viruses.of(numberOfIt, size), families = new Map(), most = 600;
    for (const i of [...found.keys()].slice(0, most)) {
      const s = viruses.species(i), key = s.family.name || 'No family yet';
      families.set(key, [...families.get(key) ?? [], s]);
    }
    return [...families].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([name, list]) => `<h4>${escape(name)} <span class="dim">${list.length}</span></h4><p class="names">${list.sort((a, b) => a.title.localeCompare(b.title)).map(s => `<a class="link" href="${escape(viruses.address(s))}" data-virus-go="species.${s.i}">${escape(s.title)}</a>`).join(', ')}</p>`).join('') + (found.size > most ? `<p class="dim">And ${number(found.size - most)} more. The map shows all of them.</p>` : '');
  }

  /* ---------- the card on the map ---------- */

  /** Organisms in which the viruses of a group are recorded, the best known first. */
  hostsOf(group) {
    const { viruses } = this, [from, to] = viruses.range(group), seen = new Map();
    for (let i = from; i < to; i++) for (const l of viruses.links[i]) if (!seen.has(l.host)) seen.set(l.host, l);
    return this.sorted([...seen.values()]);
  }

  card(group) {
    const { viruses } = this;
    if (!group) {
      return { pill: 'Why not on the tree?', title: 'Viruses have their own map', html: `<div class="facts">
        <p>Everything on the tree comes from one ancestor. Viruses do not. They arose several times, independently of each other, so there is no single place on the tree where they belong.</p>
        <p>Each island is a <b>realm</b>, the widest group of viruses. Its viruses are related through key genes, for example the one for copying themselves. No gene is shared by all viruses, so the islands stand apart. Inside an island, lines connect the groups that belong together. Each star is one species.</p>
        <p>There is no timeline here, because the ages of these groups are poorly understood. How fast viruses seem to change depends on how long a time one looks at.</p>
        <p class="remark">${viruses.pages.size} well-known viruses have a page that was written for this site, and the large groups have a text about what their members have in common. Everything else comes straight from the two lists below.</p></div>
        <p class="source">${number(viruses.count)} species: ${this.list}. Hosts: ${DATABASE}. Realms: <a href="https://doi.org/10.1093/ismejo/wrad042" target="_blank" rel="noopener">Koonin and others 2024</a>. Origins: <a href="https://doi.org/10.1073/pnas.1621061114" target="_blank" rel="noopener">Krupovic and Koonin 2017</a>. Ages: <a href="https://doi.org/10.1098/rspb.2014.0732" target="_blank" rel="noopener">Duchêne and others 2014</a>.</p>` };
    }
    const [from, to] = viruses.range(group), known = [...viruses.pages.keys()].filter(i => i >= from && i < to).slice(0, 4), hosts = this.hostsOf(group), placed = hosts.filter(l => l.host.number >= 0), some = [...new Set(placed.filter(l => l.host.name.includes(' ')).slice(0, 5).map(l => this.nameOf(l.host).title))].slice(0, 4), many = single(hosts.map(l => l.host));
    const title = group.name || 'No realm yet', { says, shares } = viruses.toldOf(group), { material, hosts: kinds, samples } = factsOf(viruses, group), list = pairs => pairs.slice(0, 4).map(([text, n], i) => `${i ? text : capital(text)}${pairs.length > 1 ? ` (${number(n)})` : ''}`).join(', ');
    return { pill: title, title, under: `${group.kind === 'realm' ? group.name ? 'Realm of viruses' : 'Not one group' : `${capital(group.rank || group.kind)}${group.realm.name ? ` in the realm ${group.realm.name}` : ''}`} · ${species(group.n)}`, html: `
      ${this.app.cards.actions(`${group.kind}.${group.i}`)}
      ${says ? `<div class="facts"><p>${escape(says)}</p></div>` : ''}
      ${shares ? `<h3>What they have in common</h3><div class="facts">${shares.map(([text, ids]) => `<p>${escape(this.fill(text, group))} ${this.from(ids)}</p>`).join('')}</div>` : ''}
      ${this.branches(group)}
      ${this.place(group)}
      ${known.length ? `<h3>Well known</h3><div class="kin">${known.map(i => this.row(viruses.species(i), science(viruses.species(i).name))).join('')}</div>` : ''}
      <h3>In numbers</h3><dl>${material.length ? `<div><dt>Genes</dt><dd>${list(material)}</dd></div>` : ''}
        ${kinds.length || samples ? `<div><dt>Hosts</dt><dd>${kinds.length ? list(kinds) : 'Not known'}${samples && kinds.length ? `. For ${number(samples)} species it is not certain, because they are only known from a sample` : samples ? '. They are only known from samples, of soil or water for example' : ''}</dd></div>` : ''}
        ${many ? `<div><dt>Recorded in</dt><dd>${organisms(many)}${some.length ? many > 1 ? `, for example ${some.map(escape).join(', ')}` : `: ${escape(some[0])}` : ''}</dd></div>` : ''}</dl>
      <p class="source">Species, genes, and kinds of hosts: ${this.list}. ${hosts.length ? `Single organisms: ${DATABASE}.` : ''}</p>
      ${placed.length && group.name ? `<button type="button" class="read" data-show-group="${group.kind}.${group.i}">${placed.length === 1 ? 'Show its host' : placed.length > 24 ? 'Show its best-known hosts' : 'Show its hosts'} on the tree</button>` : ''}` };
  }

  /** Numbers in a statement that are counted in the list. */
  fill(says, group) {
    return says.replace('{loose}', () => number(factsOf(this.viruses, group).loose));
  }

  /** The next smaller groups, the largest first. */
  branches(group) {
    if (!group.groups) return '';
    const { viruses } = this, parts = this.partsOf(group), most = parts.length > 7 ? 6 : 7;
    if (parts.length < 2) return '';
    return `<h3>${group.name ? 'Its branches' : 'The largest of them'}</h3><div class="kin parts">${parts.slice(0, most).map(g => `<button type="button" data-virus-go="${g.kind}.${g.i}"><i style="--color:${g.color}"></i><span>${escape(g.name)}<small>${capital(g.rank)}${viruses.toldOf(g).short ? ` · ${escape(viruses.toldOf(g).short)}` : ''}</small></span><em>${number(g.n)}</em></button>`).join('')}</div>${parts.length > most ? `<p class="dim">And ${number(parts.length - most)} smaller ones.</p>` : ''}`;
  }

  partsOf(group) {
    return [...group.groups, ...group.families.filter(f => f.name && f.parent === group)].sort((a, b) => b.n - a.n);
  }

  /** How a group is related to the ones beside it. */
  place(group) {
    if (group.kind === 'realm') return group.name ? `<h3>Closest relatives</h3><div class="facts"><p>None are known. As far as anyone knows, each realm began on its own. ${this.from(['koonin24', 'krupovic21'])}</p></div>` : '';
    let parent = group.subfamily || group.parent;
    while (!parent.name && parent.parent) parent = parent.parent;
    const whole = parent.name ? `the ${parent.rank || parent.kind} ${this.button(parent)}` : '', all = parent.groups ? this.partsOf(parent) : group.kind === 'subfamily' ? parent.subfamilies : parent.genera, others = all.filter(g => g !== group && g.name), loose = parent.n - all.reduce((n, g) => n + g.n, 0), kind = group.kind === 'genus' && all.includes(group) ? 'genera' : group.kind === 'subfamily' ? 'subfamilies' : 'branches';
    const and = list => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`), names = [...(group.names?.slice(0, -1) ?? group.also ?? [])].reverse(), says = [];
    if (names.length) says.push(`It is the only ${group.rank} in the ${and(names.map(n => `${n.rank} ${escape(n.name)}`))}, so ${names.length > 1 ? 'all these' : 'both'} names mean the same viruses.`);
    if (!whole) says.push(group.kind === 'genus' ? 'It belongs to no family and no realm yet.' : 'It belongs to no realm yet. How it is related to other viruses is unknown.');
    else if (!others.length) says.push(`It is the only ${group.rank || group.kind} known in ${whole}.`);
    else if (others.length < 4) says.push(`Together with ${and(others.map(g => this.button(g)))} it forms ${whole}${loose ? `. ${number(loose)} more species in there have no smaller group yet` : ''}.`);
    else says.push(`It is one of ${number(others.length + 1)} ${kind} of ${whole}. The largest others are ${and([...others].sort((a, b) => b.n - a.n).slice(0, 3).map(g => this.button(g)))}.`);
    return `<h3>Closest relatives</h3><div class="facts">${says.map(text => `<p>${text}</p>`).join('')}</div>`;
  }
}
