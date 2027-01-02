// Tracing on the page: the list of picks, the panel that shows where their lines meet, the small bar that keeps the list in view,
// and the box to choose from. What meets where is worked out in trace.js.

import { Finder } from './finder.js';
import { ago, short } from './scale.js';
import { low, slim } from './screen.js';
import { FOUND } from './search.js';
import { arrange, between, closestAlive, ends, firstStep, isUnsure, meetings, MOST, trace } from './trace.js';
import { KIND } from './tree-data.js';
import { capital, dateLabel, escape, fossilStory, listed, name, number } from './words.js';

const $ = selector => document.querySelector(selector);
const KEPT = 'tree-of-life.trace';
const italic = who => (who.italic ? `<i class="science">${escape(who.title)}</i>` : escape(who.title)), said = who => (who.italic ? italic(who) : escape(who.inside));       // as a title, and inside a sentence

const EXAMPLES = [
  ['Human, T. rex and chicken', ['Homo sapiens', 'Tyrannosaurus rex', 'Gallus gallus']],
  ['Lion, tiger and house cat', ['Panthera leo', 'Panthera tigris', 'Felis catus']],
  ['Woolly mammoth and African elephant', ['Mammuthus primigenius', 'Loxodonta africana']],
  ['Human, fly agaric and sunflower', ['Homo sapiens', 'Amanita muscaria', 'Helianthus annuus']],
];
const SHELVES = [['Mammalia', 'Mammals'], ['Reptilia', 'Dinosaurs, birds and reptiles'], ['Vertebrata', 'Fish, amphibians and early land animals'], ['Metazoa', 'Other animals'], ['Archaeplastida', 'Plants and algae'],
  ['Fungi', 'Fungi'], ['', 'Microbes']];

export class Tracer {
  /** does: { numberAt(address), write(address), show(trace), leave(), open(number), toast(words), say(words), measure() }. */
  constructor(app, does) {
    Object.assign(this, { app, does, picks: [], view: null, chosen: null, turn: 0, slot: -1 });
    this.panel = $('#trace');
    this.tray = $('#tray');
    this.picker = $('#picker');
    this.finder = new Finder(app.search, app.landmarks, e => this.choose(e), $('#picker form'), true);
    this.listen();
  }

  get isOpen() {
    return this.app.tracing;
  }

  has(p) {
    return this.picks.includes(p);
  }

  /** The button on a card. */
  button(p) {
    return `<button type="button" data-trace="${p}">${this.has(p) ? 'Remove from trace' : 'Add to trace'}</button>`;
  }

  /* ---------- the list ---------- */

  add(p) {
    if (this.has(p)) return;
    if (this.picks.length === MOST) return this.does.toast(`A trace holds ${MOST}. Swap or remove one first.`);
    this.picks.push(p);
    this.changed();
    // a phone has no room for the bar with the list, only for the number at "Trace"
    if ((slim.matches || low.matches) && !this.isOpen) this.does.toast(`${capital(this.app.names.picked(p).title)} is in your trace. ${this.picks.length < 2 ? 'Add another one to compare, or open Trace.' : 'Open Trace to see where the lines meet.'}`, 4000);
  }

  remove(p) {
    this.picks = this.picks.filter(q => q !== p);
    this.changed();
  }

  /** The list is different now. */
  changed({ record = true } = {}) {
    const { names, cards } = this.app;
    try {
      sessionStorage.setItem(KEPT, JSON.stringify(this.picks.map(p => names.address(p))));
    } catch { /* a private window */ }
    this.drawTray();
    cards.refreshActions();
    if (this.isOpen) this.show({ record });
  }

  /** The list from before the page was loaded again. */
  async restore() {
    let kept;
    try {
      kept = JSON.parse(sessionStorage.getItem(KEPT)) || [];
    } catch {
      return;
    }
    if (!kept.length || this.picks.length) return;
    const found = await Promise.all(kept.slice(0, MOST).map(address => this.pointAt(address).catch(() => -1)));
    if (this.picks.length) return;
    this.picks = [...new Set(found)].filter(p => p > 0);
    this.changed();
  }

  async pointAt(address) {
    const number = await this.does.numberAt(address);
    return number > 0 ? this.app.tree.locate(number) : -1;
  }

  drawTray() {
    const { picks, tray, app } = this, { names, cards } = app, n = picks.length;
    document.body.classList.toggle('has-tray', !!n && !this.isOpen);
    tray.hidden = !n || this.isOpen;
    $('#open-trace .count').textContent = n || '';
    if (n) {
      tray.innerHTML = `<span class="medals">${picks.map(p => cards.medal(p)).join('')}</span>
        <span class="who"><b>${picks.map(p => italic(names.picked(p))).join(', ')}</b><small>${n < MOST ? `${n} of up to ${MOST} to trace` : 'The most a trace can hold'}</small></span>
        <button type="button" class="main" data-trace-open>Trace</button><button type="button" class="close" data-trace-empty aria-label="Empty the trace">×</button>`;
    }
    this.does.measure();
  }

  /* ---------- opening and closing ---------- */

  /** "#trace/Panthera_leo.o563151/Panthera_tigris.o42314" */
  get address() {
    return `#trace${this.picks.map(p => `/${this.app.names.address(p).slice(1)}`).join('')}`;
  }

  /** Opens the trace that an address describes. */
  async follow(hash) {
    const parts = hash.split('/').slice(1, MOST + 1).filter(Boolean), turn = ++this.turn, found = await Promise.all(parts.map(part => this.pointAt(`#${part}`)));
    if (turn !== this.turn) return false;
    const picks = [...new Set(found)].filter(p => p > 0), lost = found.filter(p => p < 1).length;
    if (lost) this.does.toast(`${lost === 1 ? 'One name' : `${lost} names`} in this link ${lost === 1 ? 'is' : 'are'} not in this version of the tree.`);
    this.picks = picks;
    this.app.tracing = true;
    this.changed({ record: false });
    return true;
  }

  /** Something covers the map, so what is still loading must not come over it. */
  cancel() {
    this.turn++;
    document.body.classList.remove('busy');
  }

  /** Shows the panel for the picks, or with examples if there are none. */
  async show({ record = true } = {}) {
    const { app, does, picks } = this, { tree, names } = app, turn = ++this.turn;
    let view = null;
    document.body.classList.add('busy');
    try {
      for (const p of picks) await tree.open(p);                        // groups get their names from what is inside
      if (picks.length) view = trace(tree, names, picks);
      if (view?.alone) {
        for (const e of view.kids) if (!names.about(e.p).title) await tree.open(e.p);
        view.living = await closestAlive(tree, picks[0]);
      }
    } catch {
      if (turn === this.turn) does.toast('Part of the tree did not load. Check your connection and try again.');
      return;
    } finally {
      if (turn === this.turn) document.body.classList.remove('busy');
    }
    if (turn !== this.turn) return;
    this.view = this.chosen = view;
    this.closePicker();
    this.panel.hidden = false;
    this.panel.scrollTop = 0;
    does.show(view);
    this.drawTray();
    this.draw(true);
    if (record) does.write(this.address);
    document.title = `${picks.length ? `Trace: ${listed(picks.map(p => names.picked(p).title))}` : 'Trace'} · Tree of Life`;
    does.say(!view ? 'Trace' : view.alone ? `Tracing ${names.picked(picks[0]).inside}` : `Tracing ${listed(picks.map(p => names.picked(p).inside))}. They meet at ${names.inside(view.p)}, ${tree.kind[view.p] ? ago(view.age) : dateLabel(names.about(view.p))}.`);
  }

  /** Puts everything about the trace away. The picks stay in the bar. */
  hide() {
    this.turn++;
    this.closePicker();
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    this.enlarge(false);
    this.drawTray();
  }

  enlarge(big) {
    this.panel.classList.toggle('big', big);
    $('#trace-size').textContent = big ? 'Shrink' : 'Full screen';
    if (!this.panel.hidden) this.draw(false);
  }

  /** The dates have changed. */
  refresh() {
    if (this.isOpen) this.show({ record: false });
  }

  /* ---------- the panel ---------- */

  draw(fresh) {
    const { view, panel } = this;
    panel.classList.toggle('blank', !view);
    $('#trace h2').textContent = !view ? 'Trace' : view.alone ? 'One line back' : 'How they connect';
    if (!view) {
      $('#meeting').innerHTML = `<p>Pick up to five organisms or groups, living or extinct. The trace shows where their lines meet, and when they parted.</p>
        <p><button type="button" class="main" data-pick-one>Choose the first one</button></p>
        <h3>Or start with one of these</h3><div class="kin">${EXAMPLES.map(([title], i) => `<button type="button" data-example="${i}">${escape(title)}</button>`).join('')}</div>
        <p class="dim">You can also open anything on the map and choose “Add to trace”.</p>`;
      return;
    }
    const n = this.picks.length;
    this.drawing(fresh);
    $('#trace .add').innerHTML = n < MOST ? `<button type="button" data-pick-one>${view.alone ? 'Add one to compare' : 'Add another'}</button><span class="dim">Up to five</span>` : '<span class="dim">Five is the most a trace can hold.</span>';
    this.tell();
  }

  drawing(fresh) {
    const { app, view: top } = this, { tree, names, cards } = app, box = $('#diagram'), svg = $('#diagram svg'), w = box.clientWidth || 420, h = box.clientHeight || 340, last = ends(top), n = last.length;
    const high = 118, low = h - 46, [left, right] = n < 2 ? [0, 0] : w < 400 ? [74, 26] : [82, 40], room = w - left - right, dates = arrange(top, { left, right: w - right, high, low }), color = p => tree.colors[tree.tint[p]], apart = n > 1 ? room / (n - 1) : w;
    box.style.setProperty('--head', `${Math.min(this.panel.classList.contains('big') ? 150 : 124, apart - 3)}px`);
    box.classList.toggle('tight', apart < 70);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const back = [], lines = [], points = [], clips = [];
    if (!Math.min(...last.map(e => e.age))) back.push(`<path d="M0 ${high}H${w}"/><text x="2" y="${high - 6}">Today</text>`);
    for (const [age, y] of dates) back.push(`<path d="M0 ${y}H${w}"/><text x="2" y="${y - 5}">${short(age)}</text>`);

    const curve = (a, b) => {       // from the younger one down to the meeting
      const turn = Math.min(b.y, a.y + Math.max(30, (b.y - a.y) * .55)), mid = (p, q, k) => p + (q - p) * k;
      return `M${a.x} ${a.y}V${mid(a.y, turn, .5)}C${a.x} ${b.y},${b.x} ${mid(a.y, b.y, .6)},${b.x} ${b.y}`;
    };
    const line = (k, up) => {
      const path = curve(k, up), looks = `${isUnsure(tree, k) ? ' unsure' : ''}${k.other ? ' other' : ''}`, tint = color(k.p), length = isUnsure(tree, k) ? '' : ' pathLength="1"';
      if (!k.kids && k.first && k.firstY - k.y > 2) {            // faint before the oldest fossil, as on the map
        clips.push(`<clipPath id="life-${clips.length}"><rect x="-20" y="${k.y - 3}" width="${w + 40}" height="${k.firstY - k.y + 3}"/></clipPath>`);
        lines.push(`<path class="faint${looks}" d="${path}" stroke="${tint}"/><g clip-path="url(#life-${clips.length - 1})"><path class="${looks}"${length} d="${path}" stroke="${tint}"/></g>`);
      } else lines.push(`<path class="${looks}"${length} d="${path}" stroke="${tint}"/>`);
      if (k.kids) return k.kids.forEach(c => line(c, k));
      if (k.age) lines.push(`<path class="gone" d="M${k.x} ${high - 6}V${k.y - 5}"/><path class="bar" d="M${k.x - 6} ${k.y}h12" stroke="${tint}"/>${apart > 96 ? `<text x="${k.x + (k === last.at(-1) ? -11 : 11)}" y="${k.y + 4}"${k === last.at(-1) ? ' text-anchor="end"' : ''}>${short(k.age)}</text>` : ''}`);
      if (k.split) {                // a group: it opens like a fan where it began to split
        const from = k.splitY, wide = 13;
        lines.push(`<path class="fan${k.other ? ' other' : ''}" d="M${k.x} ${from}L${k.x - wide} ${k.y}H${k.x + wide}Z" style="fill:${tint}"/>`);
      }
      return undefined;
    };
    top.kids.forEach(k => line(k, top));

    const all = meetings(top), taken = all.map(j => [j.x - 12, j.y - 12, j.x + 12, j.y + 12]);
    for (const j of all) {
      const about = names.about(j.p), kind0 = about.kind, long = (kind0 ? short(about.age) : dateLabel(about)).length * 7.8, high = kind0 === KIND.calculated ? 21 : 6;
      // beside the point, on the side with more room. If something is there already: on the other side, or below
      const beside = right => ({ x: j.x + (right ? 18 : -18), y: j.y + 5, anchor: right ? 'start' : 'end', box: [right ? j.x + 16 : j.x - 18 - long, j.y - 9, right ? j.x + 18 + long : j.x - 16, j.y + high] });
      const below = { x: j.x, y: j.y + 29, anchor: 'middle', box: [j.x - long / 2, j.y + 14, j.x + long / 2, j.y + 24 + high] }, places = j === top ? [below] : [beside(j.x < w * .55), beside(j.x >= w * .55), below];
      const fits = ({ box: [a, b, c, d] }) => a > -4 && c < w + 4 && !taken.some(t => a < t[2] && c > t[0] && b < t[3] && d > t[1]), { x, y, anchor, box: mine } = places.find(fits) || places[0];
      taken.push(mine);
      const kind = !about.kind ? 'none' : about.kind === KIND.calculated ? 'hollow' : 'solid', dot = kind === 'none' ? '' : `<circle class="${kind}" r="${kind === 'solid' ? 5.5 : 5}" cx="${j.x}" cy="${j.y}" style="--color:${color(j.p)}"/>`;
      points.push(`<g class="meeting" data-meeting="${points.length}" tabindex="0" role="button" aria-label="${escape(`${names.title(j.p)}: ${dateLabel(about)}`)}"><circle r="22" cx="${j.x}" cy="${j.y}" fill="transparent"/><circle class="ring" r="11" cx="${j.x}" cy="${j.y}"/>${dot}
        <text x="${x}" y="${y}" text-anchor="${anchor}">${about.kind ? short(about.age) : dateLabel(about)}${kind === 'hollow' ? `<tspan x="${x}" dy="15">modelled</tspan>` : ''}</text></g>`);
    }
    svg.innerHTML = `<defs>${clips.join('')}</defs><g class="dates">${back.join('')}</g><g class="lines${fresh ? ' fresh' : ''}">${lines.join('')}</g><g class="${fresh ? 'fresh' : ''}">${points.join('')}</g>`;

    $('#heads').innerHTML = last.map(e => {
      const who = names.picked(e.p), gone = tree.hasDiedOut(e.p) ? ' †' : '', title = `<span class="name">${italic(who)}${gone}</span>`, at = `style="left:${e.x}px"`;
      if (e.other) return `<div class="head other" ${at}><button type="button" data-go="${tree.number[e.p]}">${cards.medal(e.p)}${title}</button></div>`;
      return `<div class="head" ${at}><button type="button" data-swap="${e.p}" aria-label="Swap ${escape(who.title)}">${cards.medal(e.p)}${title}<u>Swap</u></button>${this.picks.length > 1 ? `<button type="button" class="drop" data-drop="${e.p}" aria-label="Remove ${escape(who.title)}">×</button>` : ''}</div>`;
    }).join('');
    const notes = [last.some(e => e.age && !e.other) && 'The dotted line only leads to the name: it died out.', last.some(e => isUnsure(tree, e)) && 'A dashed line means that its exact place is uncertain.'].filter(Boolean);
    $('#trace .key').textContent = notes.join(' ');
    this.mark();
  }

  mark() {
    const all = meetings(this.view);
    for (const g of document.querySelectorAll('#diagram .meeting')) {
      const on = all[g.dataset.meeting] === this.chosen;
      g.classList.toggle('on', on);
      g.setAttribute('aria-pressed', on);
    }
  }

  select(i) {
    this.chosen = meetings(this.view)[i];
    this.mark();
    this.tell();
    this.does.say(`${this.app.names.title(this.chosen.p)}, ${dateLabel(this.app.names.about(this.chosen.p))}`);
  }

  /** The text about the chosen meeting. */
  tell() {
    const { app, view, chosen: j } = this, { tree, names, cards } = app, about = names.about(j.p), who = ends(j).filter(e => !e.other), called = who.map(e => names.picked(e.p)), lines = [], say = (...html) => lines.push(`<p>${html.filter(Boolean).join(' ')}</p>`);
    const link = p => cards.button(p, names.about(p).title ? name(names.about(p)) : escape(names.title(p))), title = names.about(j.p).title, kids = tree.kids[j.p];

    // which group this is
    if (!j.p) say('All life on this map goes back to this point.');
    else if (title) say(`${view.alone ? 'This is the point where' : `${who.length > 2 ? 'All of them are' : 'Both are'} in ${link(j.p)}${about.science && about.science !== title ? ` (<span class="science">${escape(about.science)}</span>)` : ''}. This is the point where`} ${view.alone ? link(j.p) : 'that group'} began to split.`);
    else {
      let up = tree.parent[j.p];
      while (up > 0 && !names.about(up).title) up = tree.parent[up];
      say(`This split has no name of its own. The smallest named group around it: ${link(up)}.`);
    }
    if (view.alone) {
      const others = j.kids.slice(1).map(e => names.picked(e.p));
      say(`It is the last split on the line to ${said(called[0])}, not the age of ${names.isOrganism(who[0].p) ? 'the organism' : 'the group'} itself. From here, other lines lead to ${listed(others.map(said))}${j.more ? ` and ${number(j.more)} more` : ''}.`);
      if (j.living) {
        const at = names.about(j.living.split);
        say(`None of those are alive. Its closest living relatives on this map: ${link(j.living.p)}, from a split further back${at.kind ? `, ${dateWords(at)}` : ' that has no date'}.`);
      }
    }
    for (const e of j.kids) {
      if (e.kids || e.line.length || e.other) continue;                  // a pick that holds the others
      const it = names.picked(e.p), rest = who.filter(x => x !== e).map(x => said(names.picked(x.p)));
      say(`This map lists ${listed(rest)} inside ${said(it)}. So this is where ${rest.length > 1 ? 'their lines part' : 'its line parts'} from the rest of that group.`);
    }
    for (const it of called) if (it.loose) say(`${escape(capital(it.inside))} (<span class="science">${escape(it.science)}</span>) is not one single branch in this tree. Its line leads to the place where all or most of its members are.`);

    // how sure it is
    if (!about.kind && j.p) say(...this.around(j, link));
    for (const e of who) {
      const step = firstStep(j, e);
      if (step >= 0 && tree.uncertain[step]) say(`The exact place of ${step === e.p ? said(names.picked(e.p)) : link(step)} in the tree is uncertain. So this meeting point is uncertain too.`);
    }
    if (kids > 2 && !view.alone) say(`${number(kids)} branches start from this one point, because the order in which they split is not known here. So some lines may really meet later than the map shows.`);
    else if (kids > 2) say(`${number(kids)} branches start from this one point, because the order in which they split is not known here.`);
    say('<span class="dim">The ancestor at this point is worked out by comparing its descendants. It is not a fossil that somebody found.</span>');

    for (const [i, e] of who.entries()) {
      if (!tree.isExtinct(e.p)) continue;
      const says = tree.isTip(e.p) && fossilStory(names.about(e.p)).says.replace(/\.$/, '');
      if (says) say(`<b>${italic(called[i])}</b> ${says.startsWith('Died out') ? escape(`d${says.slice(1)}`) : `died out. ${escape(says)}`}.`);
      else say(`<b>${italic(called[i])}</b> died out. ${tree.end[e.p] < 1 ? `The youngest fossils date from ${ago(e.age)}.` : 'Some members have no dated fossils here.'}`);
    }

    $('#meeting').innerHTML = `<h3>${view.alone ? `The last split on the line to ${said(called[0])}` : `Where ${listed(called.map(said))} meet`}</h3>
      <div class="when big">${cards.date(about)}</div>${lines.join('')}
      ${view.alone ? this.wayBack() : who.map(e => this.way(j, e)).join('')}
      <p><button type="button" data-go="${tree.number[j.p]}">${j.p ? 'Open this branch on the map' : 'Show the whole tree'}</button></p>
      ${meetings(view).length > 1 ? '<p class="dim">Select another point in the drawing to read about that meeting.</p>' : ''}`;
  }

  /** The closest dates around a meeting without one. */
  around({ before, after }, link) {
    const { names } = this.app, at = p => `${link(p)}, ${dateWords(names.about(p))}`;
    if (before < 0) return [];
    return [`The closest split further back that has a date: ${at(before)}.`, after >= 0 && `The closest one after it, on these lines: ${at(after)}.`];
  }

  /** What lies between a meeting and one of the picks. */
  way(from, e) {
    const { app } = this, { names } = app, all = between(from, e), known = all.filter(q => names.about(q).title), who = names.picked(e.p);
    if (!e.line.length && from.kids.includes(e)) return '';
    if (!all.length) return `<p class="dim">From here to ${said(who)}: no other split on this map.</p>`;
    return `<details><summary>From here to ${said(who)}</summary><p class="dim">${number(all.length)} more ${all.length === 1 ? 'split' : 'splits'} on this map${known.length < all.length ? `, ${known.length || 'none'} of them ${known.length === 1 ? 'the start of a group with a name' : 'with a name'}` : ''}.</p>${this.steps(known)}</details>`;
  }

  /** All named groups on the way back to the start of life. */
  wayBack() {
    const { app, view } = this, known = view.line.filter(q => app.names.about(q).title).reverse();
    return `<details><summary>All the way back to the start of life</summary><p class="dim">Each group with a name on this line, and when it began to split.</p>${this.steps(known)}</details>`;
  }

  steps(points) {
    const { names, cards } = this.app;
    if (!points.length) return '';
    return `<table class="steps">${points.map(q => {
      const about = names.about(q), looks = !about.kind ? 'none' : about.kind === KIND.calculated ? 'hollow' : 'solid';
      return `<tr><th scope="row"><span class="date-${looks}">${dateLabel(about)}</span></th><td>${q ? cards.button(q) : escape(about.title)}</td></tr>`;
    }).join('')}</table>`;
  }

  /* ---------- choosing ---------- */

  /** Opens the box to choose from. `slot`: the pick to swap, or -1 to add one. */
  openPicker(slot = -1) {
    const { app, picker } = this, { names } = app, who = slot > 0 ? names.picked(slot) : null;
    this.slot = slot;
    $('#picker h2').textContent = who ? `Swap ${who.inside} for…` : this.picks.length ? 'Add to the trace' : 'Choose the first one';
    $('#picker .acts').innerHTML = who ? `<button type="button" data-go="${app.tree.number[slot]}">Read about ${escape(who.inside)}</button>${this.picks.length > 1 ? `<button type="button" data-drop="${slot}">Remove from trace</button>` : ''}` : '';
    $('#shelf').innerHTML = this.shelf();
    picker.hidden = false;
    picker.scrollTop = 0;
    this.does.measure();
    if (matchMedia('(pointer: fine)').matches) this.finder.input.focus({ preventScroll: true });
    else $('#picker .close').focus({ preventScroll: true });
  }

  closePicker() {
    if (this.picker.hidden) return;
    const had = this.picker.contains(document.activeElement);
    this.picker.hidden = true;
    this.finder.close();
    this.finder.input.value = '';
    if (had) (this.slot > 0 ? $(`#heads [data-swap="${this.slot}"]`) : $('#trace [data-pick-one]'))?.focus({ preventScroll: true });
  }

  /** What can be chosen without typing: favorites that are on the tree, then everything that has a picture. */
  shelf() {
    const { landmarks, names, favorites, cards } = this.app, chosen = new Set(this.picks.map(p => this.app.tree.number[p])), groups = SHELVES.map(([science, title]) => ({ title, range: landmarks.all.find(m => m.name === science), list: [] }));
    for (const [n, picture] of [...landmarks.pictures].sort((a, b) => landmarks.fame(b[0]) - landmarks.fame(a[0]))) {
      const mark = landmarks.points.get(n);
      groups.find(({ range }) => !range || (mark.rim >= range.rim && mark.rim < range.rim + range.tips)).list.push(`<button type="button" data-pick="${n}"${chosen.has(n) ? ' disabled' : ''}>${cards.medalOf({ picture })}<span>${mark.common[0] ? escape(mark.common[0]) : `<i class="science">${escape(mark.name)}</i>`}${chosen.has(n) ? '<small>In the trace</small>' : ''}</span></button>`);
    }
    const own = favorites?.onTree.map(f => `<button type="button" data-pick-at="${escape(f.at)}"${this.picks.some(p => names.address(p) === `#${f.at}`) ? ' disabled' : ''}>${cards.medalOf(favorites.looks(f))}<span${f.italic ? ' class="science"' : ''}>${escape(f.name)}</span></button>`) || [];
    return [['Your favorites', own], ...groups.map(g => [g.title, g.list])].map(([title, list]) => (list.length ? `<h3>${title}</h3><div class="grid">${list.join('')}</div>` : '')).join('');
  }

  /** An answer of the search was chosen. */
  async choose(e) {
    const { names, tree } = this.app;
    if (e.flags & FOUND.loose) names.scattered.set(e.number, e);
    await this.put(() => tree.locate(e.number));
  }

  /** Puts what `find` returns into the trace: in the place of the one to swap, or at the end. */
  async put(find) {
    const { slot, does } = this;
    let p;
    try {
      p = await find();
      if (p > 0) await this.app.tree.open(p);
    } catch {
      return does.toast('Part of the tree did not load. Check your connection and try again.');
    }
    if (p < 0) return does.toast('That is not in this version of the tree.');
    if (!this.app.names.hasName(p)) return does.toast(p ? 'That is a split without a name, so it cannot be traced.' : 'Everything is part of all life. Choose something more specific.');
    if (this.has(p)) return p === slot ? this.closePicker() : does.toast('That is in the trace already.');
    this.closePicker();
    if (slot > 0 && this.has(slot)) this.picks[this.picks.indexOf(slot)] = p;
    else if (this.picks.length < MOST) this.picks.push(p);
    this.app.tracing = true;
    this.changed();
    return undefined;
  }

  async example(i) {
    const { search, tree } = this.app;
    document.body.classList.add('busy');
    try {
      await search.ready;
      const found = await Promise.all(EXAMPLES[i][1].map(async science => {
        const { list } = await search.find(science, 5);
        return tree.locate(list.find(e => e.name === science).number);
      }));
      this.picks = found;
      this.changed();
    } catch {
      document.body.classList.remove('busy');
      this.does.toast('Part of the tree did not load. Check your connection and try again.');
    }
  }

  /* ---------- clicks ---------- */

  listen() {
    const { app } = this, open = () => {
      app.tracing = true;
      this.show();
    };
    document.addEventListener('click', e => {
      const on = name => e.target.closest(`[data-${name}]`)?.dataset;
      let it;
      if ((it = on('trace'))) this.has(+it.trace) ? this.remove(+it.trace) : this.add(+it.trace);
      else if (on('trace-open')) open();
      else if (on('trace-empty')) {
        this.picks = [];
        this.changed();
      } else if (on('trace-shut')) this.does.leave();
      else if ((it = on('swap'))) this.openPicker(+it.swap);
      else if (on('pick-one')) this.openPicker();
      else if ((it = on('drop'))) {
        this.closePicker();
        this.remove(+it.drop);
      } else if (on('picker-shut')) this.closePicker();
      else if ((it = on('example'))) this.example(+it.example);
      else if ((it = on('pick'))) this.put(() => app.tree.locate(+it.pick));
      else if ((it = on('pick-at'))) this.put(() => this.pointAt(`#${it.pickAt}`));
      else if ((it = on('meeting'))) this.select(+it.meeting);
    });
    $('#open-trace').onclick = open;
    $('#trace-size').onclick = () => this.enlarge(!this.panel.classList.contains('big'));
    $('#diagram').addEventListener('keydown', e => {
      const point = e.target.closest('.meeting');
      if (!point || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      this.select(+point.dataset.meeting);
    });
    new ResizeObserver(() => {
      if (this.view && !this.panel.hidden) this.drawing(false);
    }).observe($('#diagram'));
  }
}

/** "about 96 million years ago", with a word about its kind. */
const dateWords = about => `about ${ago(about.age)}${about.kind === KIND.calculated ? ' (modelled by researchers)' : ''}`;
