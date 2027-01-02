// What changed on the large branches of the tree: jaws, feathers, flowers. Each change stands on the line where published research places it. The map marks it there,
// and the pages and cards of everything that comes after it tell about it. The texts are written by hand in pipeline/curated/changes.json. pipeline/DATA.md explains
// each field, and pipeline/changes.mjs finds the numbers of the points.

import { aboutChanges } from './about.js';
import { text } from './bytes.js';
import { markup } from './tours.js';
import { ends } from './trace.js';
import { capital, escape, listed } from './words.js';

const WIDE = 60;                    // pixels on the rim. The lines of narrower groups have no mark, unless they are lit
const SHARES = [.5, .6, .4, .7, .3, .8, .2, .9, .1];          // where on its line a mark can stand, best first
const FEW = 8;                      // entries of a longer list that are visible at first: the newest
const ABOVE = 64;                   // pixels above a text that the page is scrolled to
const NAME = '600 13.5px "Host Grotesk", system-ui, sans-serif', NOTE = '400 12.5px "Host Grotesk", system-ui, sans-serif';
const SIGN = '<i class="change-sign"></i>';

const link = ([words, url]) => `<a href="${escape(url)}" target="_blank" rel="noopener">${escape(words)}</a>`;
const lower = words => words[0].toLowerCase() + words.slice(1);
const unlinked = words => markup(words.replace(/\[([^\]]+)\]\(#[^)\s]+\)/g, '$1'));          // inside a button
const first = words => words.split(/(?<=\.) /)[0];              // the first sentence
const MORE = 'Only large changes that were checked one by one are listed.';

export class Changes {
  /** `show`: opens the page of the point with this number. */
  constructor(app, read, show) {
    Object.assign(this, { app, read, show, sources: {}, loading: null, wanted: '', placed: null, dots: [] });
    this.all = new Map();           // id: the change
    this.at = new Map();            // number of a point: the changes on the line that leads to it
    this.also = new Map();          // number of a group: changes shortly before or after it that its page tells about too, because people look for them there
    this.like = new Map();          // number of a group: [{ change, name, text }], something similar beside the line of the change
    document.addEventListener('click', e => {
      const to = e.target.closest('[data-change]'), older = e.target.closest('[data-older]');
      if (older) return this.unfold(older);
      if (!to || e.metaKey || e.ctrlKey || e.shiftKey) return;              // those open a link in a new tab or window
      e.preventDefault();
      this.open(to.dataset.change, +to.dataset.at);
    });
  }

  load() {
    this.loading ||= this.read('changes.json').then(bytes => {
      const { version, sources, list } = JSON.parse(text.decode(bytes)), add = (map, number, entry) => map.set(number, [...map.get(number) ?? [], entry]);
      if (version !== this.app.tree.meta.version) throw new Error('changes.json belongs to another version of the tree');
      this.sources = sources;
      for (const change of list) {
        this.all.set(change.id, change);
        add(this.at, change.at, change);
        for (const number of change.also) add(this.also, number, change);
        for (const [number, name, ...text] of change.too) add(this.like, number, { change, name, text });
      }
    }).catch(error => {
      this.loading = null;          // the next page tries again
      throw error;
    });
    return this.loading;
  }

  /** The changes on the line that leads to p. */
  on(p) {
    return this.at.get(this.app.tree.number[p]) ?? [];
  }

  /** Everything that changed on the way to p, the oldest first: [{ change, name, says, at }]. `says` is HTML. `at`: the point whose page tells about it. */
  line(p) {
    const { tree } = this.app, line = tree.line(p), numbers = new Set(line.map(q => tree.number[q])), out = [];
    for (const number of numbers) {
      for (const { change, name, text: [words] } of this.like.get(number) ?? []) out.push({ change, name, says: unlinked(first(words)), at: number });
      for (const change of this.at.get(number) ?? []) {
        const lost = change.lost.find(([group]) => numbers.has(group));
        out.push({ change, name: change.name, says: escape(lost ? `${lost[1]} later` : change.short), at: number });
      }
    }
    return out;
  }

  /* ---------- the pages and the cards ---------- */

  /** The changes that the page of the group p tells about too: [those on its line, those inside the group]. */
  near(p) {
    const { tree } = this.app, list = this.also.get(tree.number[p]) ?? [], numbers = new Set(list.length ? tree.line(p).map(q => tree.number[q]) : []);
    return [list.filter(({ at }) => numbers.has(at)), list.filter(({ at }) => !numbers.has(at))];
  }

  /** Opens the page that tells about a change, or about something similar at the point with the number `at`, and goes to the text about it. */
  open(id, at = 0) {
    this.wanted = id;
    this.show(at || this.all.get(id).at);
  }

  async fillPage(p) {
    const { page } = this.app, { turn } = page;
    await this.load();
    if (page.turn !== turn) return;
    page.put(...this.page(p));
    if (this.wanted) this.bring(page.panel);
    this.wanted = '';
  }

  /** For the window About: how to read the marks, and all sources. */
  async fillAbout(about) {
    await this.load();
    for (const [i, part] of ['changes', 'changes-sources'].entries()) about.querySelector(`[data-part="${part}"]`).innerHTML = aboutChanges(this)[i];
  }

  /** Shows the whole list. The entries that were hidden come before the others, where the button was. */
  unfold(button) {
    const list = button.nextElementSibling;
    button.remove();
    list.classList.remove('late');
    list.firstElementChild.focus();
  }

  /** Scrolls to the text about the change that was asked for, and keeps it there while the parts above it are still loading, until the reader moves the page. */
  bring(panel) {
    const text = panel.querySelector(`[data-about="${this.wanted}"]`), sizes = new ResizeObserver(() => {
      if (text.isConnected) panel.scrollTop = text.offsetTop - ABOVE;
      else sizes.disconnect();
    });
    if (!text) return;
    for (const part of panel.children) sizes.observe(part);
    for (const move of ['wheel', 'pointerdown', 'touchstart', 'keydown']) panel.addEventListener(move, () => sizes.disconnect(), { once: true, passive: true });
  }

  /** For the page of a group or an organism: [its part of the page, HTML]. What is new on its own line stands near the top, in "changes". If there is nothing, the list of what changed on
   *  the way to it stands further down, in "line". */
  page(p) {
    const { names } = this.app, here = this.on(p), [before, inside] = this.near(p), like = this.like.get(this.app.tree.number[p]) ?? [], told = new Set([...here, ...before, ...like.map(({ change }) => change)]), organism = names.isOrganism(p);
    const own = [...before.map(change => this.story(change, `Older than this group. This change belongs to an earlier part of the line, ${this.link(change, 'shown here')}.`)), ...here.map(change => this.story(change)),
      ...inside.map(change => this.story(change, `Newer than this group. This change happened inside it, on the line ${this.link(change, 'shown here')}.`)), ...like.map(l => this.similar(l))].join('');
    const list = this.line(p).filter(({ change }) => !told.has(change)).map(({ change, name, says, at }) => `<button type="button" data-change="${change.id}" data-at="${at}">${SIGN}<span>${escape(name)}<small>${says}</small></span></button>`);
    const older = list.length - FEW, line = list.length ? `${older > 1 ? `<button type="button" class="more" data-older>Show ${older} older ones</button>` : ''}<div class="kin${older > 1 ? ' late' : ''}">${list.join('')}</div>` : '';
    if (own) return ['changes', `<h3>What changed on ${organism ? 'its line' : 'this branch'}</h3>${own}${line && `<h4>Earlier on its line</h4>${line}`}`];
    return ['line', line && `<h3>What changed on its line</h3><p class="dim">New features on the way to ${organism ? 'this organism' : 'this group'}, the oldest first. ${MORE}</p>${line}`];
  }

  link(change, words) {
    return `<a class="link" href="#split.${this.app.tree.meta.version}.${change.at}" data-change="${change.id}">${words}</a>`;
  }

  from(keys) {
    return `<small class="from">${keys.map(key => link(this.sources[key])).join('; ')}</small>`;
  }

  /** All that is known about a change. */
  story({ id, name, text: [words, ...keys], facts }, note = '') {
    return `<div class="change" data-about="${id}"><h4>${SIGN}${escape(name)}</h4>${note && `<p class="dim">${note}</p>`}<p>${markup(words)} ${this.from(keys)}</p>
      <dl>${facts.map(([label, says, ...sources]) => `<div><dt>${escape(label)}</dt><dd>${markup(says)} ${this.from(sources)}</dd></div>`).join('')}</dl></div>`;
  }

  /** Something similar on a branch that is not behind the change. */
  similar({ change, name, text: [words, ...keys] }) {
    return `<div class="change" data-about="${change.id}"><h4>${SIGN}${escape(name)}</h4><p>${markup(words)} ${this.link(change, `More about ${lower(change.name)}`)} ${this.from(keys)}</p></div>`;
  }

  /** For the small card of a group: what is new on the line that leads to it, and what people look for here although it is newer. */
  card(p) {
    const [before, inside] = this.near(p), list = [...before, ...this.on(p)], parts = [['on the line to this group', list.filter(change => !change.earlier)], ['on the line to this group or earlier', list.filter(change => change.earlier)], ['inside this group', inside]];
    return parts.filter(([, some]) => some.length).map(([where, some], i, { length }) => `<p class="change-line">${SIGN}<span><b>New ${where}: ${listed(some.map(change => this.link(change, escape(lower(change.name)))))}.</b>${length + some.length < 3 ? ` ${escape(some[0].short)}.` : ''}</span></p>`).join('');
  }

  /** For the card of a trace: what changed before the lines parted at the meeting `from`, and on each of them afterwards. `said`: how a sentence calls a pick, as HTML. */
  trace(from, said) {
    const { tree, names } = this.app, rows = [], picks = k => ends(k).filter(e => !e.other), add = (who, points) => {
      const numbers = new Set(points.map(p => tree.number[p])), found = points.flatMap(p => this.on(p)), more = [...this.all.values()].flatMap(({ lost }) => lost.filter(([group]) => numbers.has(group)).map(([, words]) => `${escape(words)}.`));
      for (const number of numbers) for (const { text: [words] } of this.like.get(number) ?? []) more.push(markup(first(words)));
      if (found.length || more.length) rows.push(`${who && `<dt>${who}</dt>`}<dd>${found.map(({ id, name }) => `<button type="button" data-change="${id}">${SIGN}${escape(name)}</button>`).join('')}${more.length ? `<p class="dim">${more.join(' ')}</p>` : ''}</dd>`);
    };
    const follow = k => {
      add(`On the line to ${listed(picks(k).map(e => said(names.picked(e.p))))}`, k.line);
      k.kids?.forEach(follow);
    };
    if (from.alone) add('', tree.line(picks(from)[0].p));
    else {
      add('Before they parted', tree.line(from.p));
      from.kids.forEach(follow);
    }
    return rows.length ? `<div class="changed"><h4>${from.alone ? 'What changed on this line' : 'What changed on these lines'}</h4><dl>${rows.join('')}</dl><p class="dim">${MORE}</p></div>` : '';
  }

  /** For the note at the pointer. */
  tip(p) {
    const here = this.on(p);
    return here.length ? `<small class="change-line">${SIGN}<span>${capital(listed(here.map(({ name, short }) => `${escape(lower(name))}: ${escape(lower(short))}`)))}</span></small>` : '';
  }

  /* ---------- the map ---------- */

  /** Marks the lines on which something changed, where there is room. `first`: those on lit lines, and those that the page of the open group tells about. They go before the names of
   *  groups. All others come before the names that only few people know: those inside the open group, and those on the way to it. In the past, in a tour, at the hosts of a virus and while
   *  the map lights up genomes there are none. `labels`: see labels.js. */
  place(labels, first) {
    const { at, app } = this, { tree, scene, open } = app, { related, lighted, subject } = scene;
    if (!at.size || app.cover || labels.past || app.touring || app.hosting || scene.genomes || (!first && (related || this.placed === labels.want))) return;
    const own = open > 0 && !related ? [...this.on(open), ...this.also.get(tree.number[open]) ?? []] : [], mark = p => this.mark(labels, p, own), each = is => {
      for (let i = 0; i < scene.count; i++) if (at.has(tree.number[scene.drawn[i]]) && is(scene.drawn[i], scene.widths[i])) mark(scene.drawn[i]);
    };
    this.dots = [...labels.want.values()].filter(({ looks }) => looks.startsWith('node')).map(name => labels.spotOf(name));
    if (first) {
      if (own.length) each(p => own.some(change => change.at === tree.number[p]));
      (related ?? lighted).forEach(mark);
    } else {
      const way = new Set(subject ? tree.line(open) : []);
      this.placed = labels.want;    // once in each round
      each((p, width) => width >= WIDE && (!subject || way.has(p) || tree.holds(subject, tree.number[p])));
    }
  }

  /** The marks on the line that leads to p. Changes of which nobody can say which one came first share a mark. `own`: changes that stay bright, also where they stand outside of the open group. */
  mark(labels, p, own) {
    const here = this.on(p), parts = [here.filter(change => change.earlier), here.filter(change => !change.earlier)].filter(part => part.length);
    for (const [i, part] of [...parts.entries()].reverse()) if (!labels.want.has(`c${part[0].id}`)) this.put(labels, part, p, i / parts.length, 1 / parts.length, part.some(change => own.includes(change)));
  }

  /** Would a mark at this place cover letters or another mark? The name of a split leaves room around its point (see `dots`). */
  covers(labels, x, y, own) {
    return labels.boxes.some(box => {
      const [left, top, right, bottom] = box;
      return x > left - 5 && x < right + 5 && y > top - 4 && y < bottom + 4 && !(own && labels.tickBoxes.includes(box)) && !this.dots.some(([a, b]) => a > left && a < right && b > top && b < bottom && Math.abs(a - x) < 12);
    });
  }

  /** Puts a mark for these changes where there is room. `from`, `part`: the part of the line for it. `own`: what the page of the open group tells about. Such a mark can also stand where
   *  the date of a ring is now. `room`: new dates keep away from it. */
  put(labels, changes, p, from, part, own) {
    const { tree, camera, scene } = this.app, [{ id, at, earlier }] = changes, key = `c${id}`, name = capital(listed(changes.map(change => lower(change.name)))), note = earlier ? 'or earlier' : '';
    const last = labels.shown.get(key)?.share, t = Math.max(labels.width(name, NAME), note ? labels.width(note, NOTE) : 0), h = note ? 30 : 17, first = tree.ring[tree.parent[p]];
    for (const share of last ? [last, ...SHARES] : SHARES) {
      const ring = first + (tree.ring[p] - first) * (from + share * part), angle = scene.angleAt(p, ring), place = { p, number: at, line: p, angle, ring }, [x, y] = labels.spotOf(place);
      if (!labels.onScreen(x, y, -12) || this.covers(labels, x, y, own)) continue;
      for (const [side, left, top] of [['right', x + 9, y - h / 2], ['left', x - 9 - t, y - h / 2], ['right low', x + 7, y + 1], ['left high', x - 7 - t, y - 1 - h], ['right high', x + 7, y - 1 - h], ['left low', x - 7 - t, y + 1], ['right far', x + 18, y - h / 2], ['left far', x - 18 - t, y - h / 2]]) {
        const box = [left - 2, top, left + t + 2, top + h];
        if (box[0] < 4 || box[2] > camera.width - 4 || !labels.isFree([box[0] - 4, box[1] - 3, box[2] + 4, box[3] + 3], own) || labels.way?.some(([a, b]) => a > box[0] && a < box[2] && b > box[1] && b < box[3])) continue;
        labels.boxes.push(box, [x - 6, y - 6, x + 6, y + 6]);
        labels.want.set(key, { ...place, looks: `change ${side}${own ? ' own' : ''}`, name, italic: false, note, share, change: id, room: [Math.min(box[0] - x, -8), Math.min(top - y, -8), Math.max(box[2] - x, 8), Math.max(box[3] - y, 8)] });
        return;
      }
    }
  }
}
