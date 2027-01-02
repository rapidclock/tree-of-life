// The cards around the map: where you are, the facts of a group, and the small note at the pointer. Pages are in page.js.

import { facePlace } from './labels.js';
import { living, share } from './dna.js';
import { ago, placeOf } from './scale.js';
import { low, slim } from './screen.js';
import { KIND } from './tree-data.js';
import { capital, dateLabel, dateStory, escape, grouped, name, number, remarks } from './words.js';

const $ = selector => document.querySelector(selector);
const CROWD = 40;                   // more branches than this from one point means that their order is not known
const science = text => `<span class="science">${escape(text)}</span>`;
/** A name with this sign brings the map back to what it names. */
export const CENTER = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/></svg>';
/** What the buttons on a card are for, read from the page: the number of a point of the tree, or for a virus a text such as "species.12", see `thingOf` in virus/side.js. */
export const keyOf = text => (/^\d+$/.test(text) ? +text : text);
/** Writes the path or a title again. Whoever was on a name in it with the keyboard stays on the name that the map shows. */
export function renew(element, html) {
  const focused = element.contains(document.activeElement);
  element.innerHTML = html;
  if (focused) element.querySelector('[data-center]')?.focus({ preventScroll: true });
}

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

  /** What can be done with a point of the tree or with a virus. For `key` see `keyOf`. */
  actions(key) {
    return typeof key === 'string' || this.app.names.hasName(key) ? `<div class="acts" data-acts="${key}">${this.buttons(key)}</div>` : '';
  }

  /** Trace it, save it. A virus can only be saved: it is not on the tree, so there is no line to trace. */
  buttons(key) {
    const { tracer, favorites } = this.app;
    return `${typeof key === 'string' ? '' : tracer.button(key)}${favorites ? favorites.button(key) : ''}`;
  }

  /** After a change. What someone is typing in there stays, because a change can also come from the database. */
  refreshActions() {
    for (const box of document.querySelectorAll('[data-acts]')) {
      const on = box.contains(document.activeElement) && document.activeElement, had = on && (on.id ? `#${on.id}` : Object.keys(on.dataset).map(k => `[data-${k}]`)[0]), typed = box.querySelector('input')?.value;
      box.innerHTML = this.buttons(keyOf(box.dataset.acts));
      const input = box.querySelector('input');
      if (input && typed) input.value = typed;
      if (had) (box.querySelector(had) || box.querySelector('[data-keep]'))?.focus({ preventScroll: true });
    }
  }

  button(p, text) {
    const { tree, names } = this.app;
    return `<a class="link" href="${escape(names.address(p))}" data-go="${tree.number[p]}">${text ?? name(names.about(p))}</a>`;
  }

  /** The name of p as a button for a visitor who has moved away: it brings the map back to p. */
  center(p, more = '') {
    const { tree, names } = this.app, about = names.about(p);
    return `<button type="button" data-go="${tree.number[p]}" data-center title="Recenter the map"${more}>${about.title ? name(about) : escape(names.title(p))}${CENTER}</button>`;
  }

  /* ---------- where you are ---------- */

  trail(p) {
    const { tree, names, camera } = this.app, nav = $('#trail');
    nav.hidden = !p;
    if (!p) return;
    const line = tree.line(p).filter(q => q === p || names.about(q).title), last = line.length - 1;
    const known = line.filter((q, i) => i === 0 || i === last || names.fame(q) >= 60), shown = new Set([line[0], ...known.slice(camera.width < 1100 ? -3 : -4)]);
    renew(nav, `<ol>${line.map((q, i) => {
      const title = names.title(q), about = names.about(q), go = `type="button" data-go="${tree.number[q]}"`;
      if (i === last) return `<li class="step">${this.center(q, ' aria-current="true"')}</li>`;
      return shown.has(q) ? `<li class="step"><button ${go}>${name(about)}</button></li>` : `<li><button ${go} class="dot" title="${escape(title)}" aria-label="${escape(title)}"></button></li>`;
    }).join('')}</ol>`);
    nav.firstChild.scrollLeft = nav.firstChild.scrollWidth;
  }

  /* ---------- a group ---------- */

  group(p) {
    const { tree, names, sources } = this.app, about = names.about(p), title = names.title(p), rank = names.rank(p);
    $('#here').textContent = title;
    renew($('#group h2'), this.center(p));
    $('#group > .science').textContent = about.science !== about.title && p ? about.science : '';
    const lines = [];
    if (!p) {
      const { meta } = tree;
      lines.push(`${number(meta.tips)} members: ${number(meta.tips - meta.extinct)} living and ${number(meta.extinct)} extinct.`,
        'Most are species. The others are subspecies, strains, and samples that have no species name yet. Each one has the same width on the rim.');
    } else {
      lines.push(`${capital(rank)} with ${this.members(p)} on this map.`);
      if (tree.isExtinct(p)) lines.push(tree.end[p] < 1 ? `${tree.isApart(p) ? 'The youngest fossils here' : 'Its youngest fossils'} date from ${ago(tree.scale.age(placeOf(tree.end[p])))}.` : 'Some of them have no dated fossils here, so their lines are drawn up to the rim.');
      if (tree.kids[p] > CROWD) lines.push(`${number(tree.kids[p])} of its branches start at one point, because the order in which they split is not known here.`);
      const host = names.host(p);
      if (host) lines.push(`${grouped(host)} is not one single branch in this tree. All or most of its members are here, and others can be here too.`);
      lines.push(...remarks(about, false, tree.isExtinct(p), names.group(p)));
    }
    $('#group .facts').innerHTML = lines.map(x => `<p>${escape(x)}</p>`).join('') + this.genomes(p) + (this.app.viruses?.pages?.line(p) ?? '');
    $('#group .facts').insertAdjacentHTML('beforeend', this.app.changes?.card(p) ?? '');
    $('#group .can').innerHTML = this.actions(p);
    $('#group .when').innerHTML = this.date(about, p ? 'Began to split' : 'The last common ancestor of all living things', slim.matches || low.matches ? 1 : undefined) + this.livingDate(p);
    $('#read').dataset.read = p;
    const up = $('#group .up');
    up.hidden = !p;
    if (p) {
      let q = tree.parent[p];
      while (q > 0 && !names.about(q).title) q = tree.parent[q];
      up.dataset.go = tree.number[q];
      up.textContent = q ? `Step up to ${names.inside(q)}` : 'Back to the whole tree';
    }
  }

  /** How many of its species have a genome, and a button that lights them up on the map. The list loads when the card is open for the first time. */
  genomes(p) {
    const { dna, tree, names } = this.app;
    if (!dna.genomes) {
      if (!$('#facts').classList.contains('small')) dna.load().catch(() => {});
      return '';
    }
    const counts = dna.genomes.of(tree, p), extinct = tree.isExtinct(p), own = names.isSpread(p), says = (!own && living(counts, !p)) || share(counts, { extinct, own });
    return says && `<p>Genomes in NCBI’s list: ${says}. <button type="button" class="in-line" data-genomes>Show on the map</button></p>`;
  }

  /** Fossils often make a group older than the dates that studies give for its living members. If such a group has no date, this tells theirs. */
  livingDate(p) {
    const { tree } = this.app, q = tree.kind[p] ? p : tree.crown(p);
    if (q < 0 || q === p || !tree.kind[q]) return '';
    const about = this.app.names.about(q), { says } = dateStory(about, this.app.sources);
    return ` <span>Its living members began to split ${says[0].toLowerCase()}${says.slice(1)}${about.kind === KIND.calculated ? ', modelled by researchers' : ''}: ${this.button(q, 'open that split')}.</span>`;
  }

  /** The date of a split as HTML, with the look that its point has on the map. `most`: see dateStory. */
  date(about, what, most) {
    const { says, more, source, second } = dateStory(about, this.app.sources, most), looks = !about.kind ? 'none' : about.kind === KIND.calculated ? 'hollow' : 'solid';
    const text = about.kind && what ? `${what} ${says[0].toLowerCase()}${says.slice(1)}` : says;
    return `<b class="date-${looks}">${escape(text)}</b>${more ? ` <span>${escape(more)}</span>` : ''}${source ? ` <span class="source">${source}</span>` : ''}${second.map(s => `<div class="second"><b>${escape(s.says)}</b> <span>${escape(s.more)}</span> <span class="source">${s.source}</span></div>`).join('')}`;
  }

  /* ---------- used by the pages, see page.js ---------- */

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
    const note = !tree.isTip(p) ? this.count(p) : [about.science !== about.title ? science(about.science) : '', extinct ? tree.isApart(p) ? 'fossils' : 'extinct' : ''].filter(Boolean).join(', ');
    return `<button type="button" data-go="${tree.number[p]}"><i style="--color:${tree.colors[tree.tint[p]]}"></i><span>${about.title ? name(about) : escape(title)}${note ? `<small>${note}</small>` : ''}</span></button>`;
  }

  /* ---------- the pointer ---------- */

  tip(p) {
    const { tree, names } = this.app, about = names.about(p), title = names.title(p), note = [];
    if (tree.isTip(p)) {
      if (about.science !== about.title) note.push(science(about.science));
      if (tree.isExtinct(p)) note.push(tree.isApart(p) ? 'Fossils of a living group' : 'Extinct');
      note.push('Click to read about it');
    } else {
      note.push(this.members(p), about.kind ? `Split about ${ago(about.age)}${about.kind === KIND.calculated ? ', modelled' : ''}` : dateLabel(about) === 'no date' ? 'No date for this split' : 'The dates of this split disagree');
    }
    const genomes = this.app.genomeMap.note(p);
    if (genomes) note.push(genomes);
    return `<b>${about.title ? name(about) : escape(title)}</b><small>${note.join('. ')}</small>`;
  }
}

