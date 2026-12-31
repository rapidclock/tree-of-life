// The cards around the map: where you are, the facts of a group, the page of an organism, and the small note at the pointer.

import { facePlace } from './labels.js';
import { ago, placeOf } from './scale.js';
import { FLAG, KIND } from './tree-data.js';
import { capital, dateStory, escape, fossilStory, name, number, remarks } from './words.js';

const $ = selector => document.querySelector(selector);
const CROWD = 40;                   // more branches than this from one point means that their order is not known
const science = text => `<span class="science">${escape(text)}</span>`;
const link = (text, url) => `<a href="${escape(url)}" target="_blank" rel="noopener">${escape(text)}</a>`;

export class Cards {
  constructor(app) {
    this.app = app;
  }

  /** "11,208 living and 4,248 extinct members". */
  members(p) {
    return `${this.count(p)} ${this.app.tree.tips[p] === 1 ? 'member' : 'members'}`;
  }

  /** The same without the last word. */
  count(p) {
    const { tree } = this.app, gone = tree.gone[p], living = tree.tips[p] - gone;
    if (!gone) return `${number(living)} living`;
    if (!living) return `${number(gone)} extinct`;
    return `${number(living)} living and ${number(gone)} extinct`;
  }

  /** A small round picture, or a glow in the color of the group. */
  medal(p) {
    const { tree, landmarks } = this.app;
    return this.medalOf({ picture: landmarks.pictures.get(tree.number[p]), color: tree.colors[tree.tint[p]] });
  }

  medalOf({ picture, color }) {
    return picture ? `<i class="medal photo" style="background-position:${facePlace(picture.face)}"></i>` : `<i class="medal" style="--color:${escape(color)}"></i>`;
  }

  /** What can be done with a point: trace it, save it. */
  actions(p) {
    const { names, tracer, favorites } = this.app;
    return names.hasName(p) ? `<div class="acts" data-acts="${p}">${tracer.button(p)}${favorites ? favorites.button(p) : ''}</div>` : '';
  }

  /** After a change. What someone is typing in there stays, because a change can also come from the database. */
  refreshActions() {
    const { tracer, favorites } = this.app;
    for (const box of document.querySelectorAll('[data-acts]')) {
      const p = +box.dataset.acts, on = box.contains(document.activeElement) && document.activeElement, had = on && (on.id ? `#${on.id}` : Object.keys(on.dataset).map(k => `[data-${k}]`)[0]), typed = box.querySelector('input')?.value;
      box.innerHTML = tracer.button(p) + (favorites ? favorites.button(p) : '');
      const input = box.querySelector('input');
      if (input && typed) input.value = typed;
      if (had) (box.querySelector(had) || box.querySelector('[data-keep]'))?.focus({ preventScroll: true });
    }
  }

  button(p, text) {
    const { tree, names } = this.app;
    return `<a class="link" href="${escape(names.address(p))}" data-go="${tree.number[p]}">${text ?? name(names.about(p))}</a>`;
  }

  /* ---------- where you are ---------- */

  trail(p) {
    const { tree, names, camera } = this.app, nav = $('#trail');
    nav.hidden = !p;
    if (!p) return;
    const line = tree.line(p).filter(q => q === p || names.about(q).title), last = line.length - 1;
    const known = line.filter((q, i) => i === 0 || i === last || names.fame(q) >= 60), shown = new Set([line[0], ...known.slice(camera.width < 1100 ? -3 : -4)]);
    nav.innerHTML = `<ol>${line.map((q, i) => {
      const title = names.title(q), about = names.about(q), go = `type="button" data-go="${tree.number[q]}"`;
      if (i === last) return `<li class="step"><b aria-current="true">${about.title ? name(about) : escape(title)}</b></li>`;
      return shown.has(q) ? `<li class="step"><button ${go}>${name(about)}</button></li>` : `<li><button ${go} class="dot" title="${escape(title)}" aria-label="${escape(title)}"></button></li>`;
    }).join('')}</ol>`;
    nav.firstChild.scrollLeft = nav.firstChild.scrollWidth;
  }

  /* ---------- a group ---------- */

  group(p) {
    const { tree, names, sources } = this.app, about = names.about(p), title = names.title(p), rank = names.rank(p);
    $('#here').textContent = title;
    $('#group h2').innerHTML = about.title ? name(about) : escape(title);
    $('#group > .science').textContent = about.science !== about.title && p ? about.science : '';
    const lines = [];
    if (!p) {
      const { meta } = tree;
      lines.push(`${number(meta.tips)} members: ${number(meta.tips - meta.extinct)} living and ${number(meta.extinct)} extinct.`,
        'Most are species. The others are subspecies, strains, and samples that have no species name yet. Each one has the same width on the rim.');
    } else {
      lines.push(`${capital(rank)} with ${this.members(p)} on this map.`);
      if (tree.isExtinct(p)) lines.push(tree.end[p] < 1 ? `Its youngest fossils date from ${ago(tree.scale.age(placeOf(tree.end[p])))}.` : 'Some of them have no dated fossils here, so their lines are drawn up to the rim.');
      if (tree.kids[p] > CROWD) lines.push(`${number(tree.kids[p])} of its branches start at one point, because the order in which they split is not known here.`);
      const host = names.host(p);
      if (host) lines.push(`${host.common[0] ? `${host.common[0]} (${host.name})` : host.name} is not one single branch in this tree. All or most of its members are here, and others can be here too.`);
      lines.push(...remarks(about, false, tree.isExtinct(p)));
    }
    $('#group .facts').innerHTML = lines.map(x => `<p>${escape(x)}</p>`).join('');
    $('#group .can').innerHTML = this.actions(p);
    $('#group .when').innerHTML = this.date(about, p ? 'Began to split' : 'The last common ancestor of all living things') + this.livingDate(p);
    const up = $('#group .up');
    up.hidden = !p;
    if (p) {
      let q = tree.parent[p];
      while (q > 0 && !names.about(q).title) q = tree.parent[q];
      up.dataset.go = tree.number[q];
      up.textContent = q ? `Step up to ${names.inside(q)}` : 'Back to the whole tree';
    }
  }

  /** Fossils often make a group older than the dates that studies give for its living members. If such a group has no date, this tells theirs. */
  livingDate(p) {
    const { tree } = this.app, q = tree.kind[p] ? p : tree.crown(p);
    if (q < 0 || q === p || !tree.kind[q]) return '';
    const about = this.app.names.about(q), { says } = dateStory(about, this.app.sources);
    return ` <span>Its living members began to split ${says[0].toLowerCase()}${says.slice(1)}${about.kind === KIND.calculated ? ', modelled by researchers' : ''}: ${this.button(q, 'open that split')}.</span>`;
  }

  /** The date of a split as HTML, with the look that its point has on the map. */
  date(about, what) {
    const { says, more, source, second } = dateStory(about, this.app.sources), looks = !about.kind ? 'none' : about.kind === KIND.calculated ? 'hollow' : 'solid';
    const text = about.kind && what ? `${what} ${says[0].toLowerCase()}${says.slice(1)}` : says;
    return `<b class="date-${looks}">${escape(text)}</b>${more ? ` <span>${escape(more)}</span>` : ''}${source ? ` <span class="source">${source}</span>` : ''}${second.map(s => `<div class="second"><b>${escape(s.says)}</b> <span>${escape(s.more)}</span> <span class="source">${s.source}</span></div>`).join('')}`;
  }

  /* ---------- an organism ---------- */

  organism(p) {
    const { tree, names, landmarks } = this.app, about = names.about(p), title = names.title(p), up = tree.parent[p], extinct = tree.isExtinct(p), isTip = tree.isTip(p);
    const picture = landmarks.pictures.get(tree.number[p]), panel = $('#panel'), rank = names.rank(p);
    const rows = [], row = (label, html) => html && rows.push(`<div><dt>${label}</dt><dd>${html}</dd></div>`);

    const fossils = extinct && isTip ? fossilStory(about, landmarks.ranges.get(tree.number[p])) : null;
    if (fossils) row('Lived', `<b>${escape(fossils.says)}</b> <span>${fossils.more}</span>`);
    const parent = names.about(up);
    row('Last split', `${this.date(parent)}${parent.kind ? ` <span>That is when its line parted from its closest relatives on this map, not the age of the ${about.rank === 'species' ? 'species' : 'organism'} itself.</span>` : this.nextDate(up)}`);
    const notes = remarks(about, isTip, extinct);
    if (notes.length) row('Note', notes.map(n => `<p>${escape(n)}</p>`).join(''));
    if (about.common.length > 1) row('Also called', escape(about.common.slice(1, 6).join(', ')));
    if (about.older.length) row('Former names', about.older.slice(0, 4).map(science).join(', '));

    const inner = tree.kids[p] ? tree.branches(p).slice(0, 6) : [], others = tree.kids[up] <= 4000 ? tree.branches(up).filter(q => q !== p).sort((a, b) => names.fame(b) - names.fame(a)) : [];
    const line = tree.line(p).filter(q => q && q !== p && names.about(q).title).slice(-14);
    const wiki = about.page ? `https://en.wikipedia.org/wiki/${encodeURIComponent(about.page.replaceAll(' ', '_'))}` : `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(about.science)}`;
    const record = about.flags & FLAG.fossilId ? ['Paleobiology Database', `https://paleobiodb.org/classic/basicTaxonInfo?taxon_no=${about.id}`] : ['Open Tree of Life', `https://tree.opentreeoflife.org/taxonomy/browse?id=${about.id}`];

    panel.innerHTML = `${picture ? `<figure><img src="img/${picture.file}.jpg" alt="${escape(picture.shows ? `${title}: ${picture.shows}` : title)}" style="object-position:${picture.x * 100}% ${picture.y * 100}%"></figure>` : ''}
      <button type="button" class="close" data-close aria-label="Close">×</button>
      <div class="page${picture ? '' : ' plain'}">
        <h2>${about.title ? name(about) : escape(title)}</h2>
        ${about.science && about.science !== about.title ? `<p class="science">${escape(about.science)}</p>` : ''}
        <p class="status${extinct ? ' gone' : ''}">${extinct ? 'Extinct' : 'Living'}${rank ? ` ${rank}` : ''}.</p>
        ${picture ? `<p class="credit">${picture.shows ? `${escape(picture.shows)}. ` : ''}Picture: ${escape(picture.author)}, ${picture.terms ? link(picture.license, picture.terms) : escape(picture.license)}, ${link('source', picture.page)}.</p>` : ''}
        ${this.actions(p)}
        <dl>${rows.join('')}</dl>
        ${inner.length ? `<h3>Inside this ${about.rank === 'species' ? 'species' : 'branch'}</h3><div class="kin">${inner.map(q => this.relative(q)).join('')}</div>${tree.kids[p] > inner.length ? `<p class="dim">And ${number(tree.kids[p] - inner.length)} more.</p>` : ''}` : ''}
        ${others.length ? `<h3>${tree.kids[up] > 2 ? 'Others from the same split' : 'Closest relatives on this map'}</h3><div class="kin">${others.slice(0, 5).map(q => this.relative(q)).join('')}</div>` : ''}
        ${tree.kids[up] > 6 ? `<p class="dim">${number(tree.kids[up])} branches start from this one point. The order in which they split is not known here.</p>` : ''}
        <details><summary>Its place in the tree</summary><table>${line.map(q => `<tr><th scope="row">${escape(capital(names.rank(q)))}</th><td>${this.button(q)}</td></tr>`).join('')}</table></details>
        <p class="source">Look it up: ${link('Wikipedia', wiki)}${about.id ? `, ${link(...record)}` : ''}.</p>
      </div>`;
    panel.hidden = false;
    panel.scrollTop = 0;
  }

  /** If a split has no date, the closest one further back that has. */
  nextDate(p) {
    const { tree, names } = this.app;
    let q = tree.parent[p];
    while (q > 0 && !tree.kind[q]) q = tree.parent[q];
    if (q <= 0) return '';
    const about = names.about(q);
    return ` <span>The closest split further back that has one: ${this.button(q, about.title ? name(about) : escape(names.title(q)))}, about ${ago(about.age)}${about.kind === KIND.calculated ? ', modelled by researchers' : ''}.</span>`;
  }

  relative(p) {
    const { tree, names } = this.app, about = names.about(p), title = names.title(p), extinct = tree.isExtinct(p);
    const note = !tree.isTip(p) ? this.count(p) : [about.science !== about.title ? science(about.science) : '', extinct ? 'extinct' : ''].filter(Boolean).join(', ');
    return `<button type="button" data-go="${tree.number[p]}"><i style="--color:${tree.colors[tree.tint[p]]}"></i><span>${about.title ? name(about) : escape(title)}${note ? `<small>${note}</small>` : ''}</span></button>`;
  }

  /* ---------- the pointer ---------- */

  tip(p) {
    const { tree, names } = this.app, about = names.about(p), title = names.title(p), note = [];
    if (tree.isTip(p)) {
      if (about.science !== about.title) note.push(science(about.science));
      if (tree.isExtinct(p)) note.push('Extinct');
      note.push('Click to read about it');
    } else {
      note.push(this.members(p), about.kind ? `Split about ${ago(about.age)}${about.kind === KIND.calculated ? ', modelled' : ''}` : 'No date for this split');
    }
    return `<b>${about.title ? name(about) : escape(title)}</b><small>${note.join('. ')}</small>`;
  }
}

