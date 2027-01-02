// Guided tours on the page: the list to choose from, the text of a stop with its buttons, and the way back after a look around.
// What a tour is made of is described in tours.js.

import { periodAt, span } from './scale.js';
import { addressOf, headline, markup, partingOf, partsOf, placesOf, plain, secondsFor, Tours } from './tours.js';
import { KIND } from './tree-data.js';
import { escape } from './words.js';

const $ = selector => document.querySelector(selector);

export class Guide {
  /** does: { numberAt(address), write(address, replace), show(place), leave(), open(address), years(), begin(), toast(words), say(words), measure() }. */
  constructor(app, does, read) {
    Object.assign(this, { app, does, tours: new Tours(read), points: new Map(), tour: null, at: 0, place: null, playing: false, waited: 0, turn: 0, loads: 0 });
    this.box = $('#tour');
    this.card = $('#tours');
    this.back = $('#resume');
    this.listen();
  }

  get stop() {
    return this.tour?.stops[this.at];
  }

  get isLast() {
    return this.at === this.tour.stops.length - 1;
  }

  /** Does this tour go through time? The others go from group to group. */
  get throughTime() {
    return this.tour?.through === 'time';
  }

  /** The age that the map shows, in tours through time. */
  get moment() {
    return this.throughTime ? this.stop.show ?? this.stop.age ?? 0 : undefined;
  }

  /** The points whose lines are lit. */
  get lit() {
    return this.place?.light || [];
  }

  /** Where all these lines meet, if the stop is about how they are related. Otherwise -1. In tours through time, that is where it tells about a split. */
  get relation() {
    return this.place && this.lit.length > 1 && !this.stop.bright && (!this.throughTime || this.stop.split) ? this.place.meet : -1;
  }

  /** The split that the stop is about. */
  get parting() {
    return [this.place?.split, this.relation].filter(p => p >= 0).slice(0, 1);
  }

  /* ---------- the list of tours ---------- */

  get isOpen() {
    return !this.card.hidden;
  }

  async choose() {
    if (!await this.load()) return;
    this.card.innerHTML = `<div class="top"><h2 id="tours-title">Guided tours</h2><button type="button" class="close" data-tours-shut aria-label="Close">×</button></div>
      <ul>${this.tours.list.map(tour => `<li><button type="button" data-tour="${escape(tour.id)}"><b>${escape(tour.name)}</b><span>${escape(tour.about)}</span><small>${tour.stops.length} stops</small></button></li>`).join('')}</ul>
      <p class="dim">Each stop names the studies that it is based on.</p>`;
    this.card.hidden = false;
    $('#open-tours').setAttribute('aria-expanded', 'true');
    this.card.scrollTop = 0;
    this.card.focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen) return;
    this.card.hidden = true;
    $('#open-tours').setAttribute('aria-expanded', 'false');
    $('#open-tours').focus({ preventScroll: true });
  }

  async load() {
    try {
      await this.tours.load();
      return true;
    } catch {
      this.does.toast('The tours did not load. Check your connection and try again.');
      return false;
    }
  }

  /* ---------- going through a tour ---------- */

  /** Opens a tour at one of its stops. `play`: goes on by itself, if this tour does that. */
  async start(id, at = 0, { record = true, play = true } = {}) {
    const turn = ++this.turn;
    this.does.begin();
    if (!await this.load() || turn !== this.turn) return;
    const tour = this.tours.find(id);
    if (!tour) {
      this.does.toast('This tour is not in this version of the site.');
      return;
    }
    this.card.hidden = true;
    $('#open-tours').setAttribute('aria-expanded', 'false');
    if (!await this.go(at, { tour, record, playing: play && !!tour.plays && !this.app.camera.calm })) return;
    if (this.app.touring) this.box.querySelector('[data-tour-next]').focus({ preventScroll: true });
  }

  /** "#tour/life/5", or "#tour" for the list. */
  async follow(address) {
    const { id, at } = partsOf(address);
    if (!id) return this.choose();
    return this.start(id, at, { record: false, play: false });
  }

  /** Shows a stop, once its part of the tree is there. Until then everything stays as it was. True if nothing else was opened meanwhile. */
  async go(at, { tour = this.tour, record = false, playing = this.playing } = {}) {
    const turn = ++this.turn, index = Math.max(0, Math.min(tour.stops.length - 1, at)), stop = tour.stops[index];
    let place = null;
    this.does.begin();
    this.loads++;
    document.body.classList.add('busy');
    try {
      place = await this.locate(stop);
    } catch {
      if (turn === this.turn) this.does.toast('Part of the tree did not load. Check your connection and try again.');
    } finally {
      if (!--this.loads) document.body.classList.remove('busy');
    }
    if (turn !== this.turn) return false;
    Object.assign(this, { tour, at: index, place: place || { split: -1, view: 0, light: [], meet: -1 }, waited: 0 });
    this.playing = playing && !this.isLast;
    if (stop.genomes) this.app.genomeMap.all();
    this.back.hidden = true;
    this.box.hidden = false;
    this.draw();
    this.does.show({ view: this.place.view, age: this.moment });
    this.does.write(addressOf(tour, index), !record);
    document.title = `${tour.name} · Tree of Life`;
    this.does.say(`Stop ${index + 1} of ${tour.stops.length}. ${plain(stop.title)}. ${plain(stop.text)}`);
    for (const next of tour.stops.slice(index + 1, index + 3)) this.locate(next).catch(() => {});       // so that they are there in time
    return true;
  }

  /** Where a stop is on the map: { split, view, light, meet }, as points of the tree. */
  async locate(stop) {
    const { app, points } = this;
    await Promise.all([stop.genomes && app.dna.load(), ...placesOf(stop).filter(address => !points.has(address)).map(async address => {
      const number = await this.does.numberAt(address), p = number >= 0 ? await app.tree.locate(number) : -1;
      if (p < 0) return console.warn(`Not in this version of the tree: ${address}`);
      await app.tree.open(p);
      return points.set(address, p);
    })]);
    const find = what => {
      const found = [what ?? []].flat().map(address => points.get(address) ?? -1);
      if (!found.length || found.includes(-1)) return -1;
      return found.length === 2 ? partingOf(app.tree, ...found) : found[0];
    };
    const split = find(stop.split), view = find(stop.view), light = (stop.light || []).map(address => points.get(address)).filter(p => p >= 0);
    return { split, view: view >= 0 ? view : Math.max(0, split), light, meet: light.length ? light.reduce((a, b) => partingOf(app.tree, a, b)) : -1 };
  }

  /** The buttons and the keys. At the end of a tour that plays by itself, Play starts it again. */
  step(by) {
    this.pause();
    if (this.at + by >= 0 && this.at + by < this.tour.stops.length) this.go(this.at + by);
  }

  play() {
    if (this.playing) return this.pause();
    if (this.isLast) return this.go(0, { playing: true });
    this.app.input.stop();          // a map that still moves after a drag would pause the tour again
    this.playing = true;
    this.waited = Math.max(0, this.waited);
    return this.drawPlay();
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.drawPlay();
  }

  /** Time passes. `busy`: the map is still on its way. */
  tick(seconds, busy) {
    if (!this.playing || busy || document.body.classList.contains('busy')) return;
    const lasts = secondsFor(this.stop);
    this.waited += seconds;
    this.box.querySelector('.passed i').style.transform = `scaleX(${Math.min(1, this.waited / lasts).toFixed(4)})`;
    if (this.waited < lasts) return;
    this.waited = -99;              // only once, also if the next stop takes a moment to load
    this.go(this.at + 1);
  }

  /** The same stop again, after the window or the dates changed. */
  again() {
    if (!this.place) return;
    this.draw();
    this.does.show({ view: this.place.view, age: this.moment, still: true });
  }

  /** Something else was opened, so what is still loading must not come over it. */
  cancel() {
    this.turn++;
    this.waited = 0;
  }

  /** Something else is on the screen now. The way back stays open. */
  rest() {
    this.turn++;
    this.playing = false;
    this.box.hidden = true;
    this.back.innerHTML = `<button type="button" data-tour-back>Back to the tour <b>${escape(this.tour.name)}</b></button><button type="button" class="close" data-tour-end aria-label="End the tour">×</button>`;
    this.back.hidden = false;
  }

  /** The tour is over. */
  end() {
    this.turn++;
    Object.assign(this, { tour: null, place: null, playing: false });
    this.box.hidden = this.back.hidden = true;
    this.does.measure();
  }

  /* ---------- the text ---------- */

  draw() {
    const { box, tour, stop, at, app } = this, part = name => box.querySelector(`.${name}`), split = this.place.split >= 0 ? app.names.about(this.place.split) : null;
    const [number, unit] = headline(stop, stop.split ? split?.age : stop.age), age = stop.show ?? stop.age ?? split?.age, [period, , about] = this.throughTime && !stop.big && age ? periodAt(age) : [];
    const put = (name, html) => {
      part(name).innerHTML = html;
      part(name).hidden = !html;
    };
    put('which', `<b>${escape(tour.name)}</b> stop ${at + 1} of ${tour.stops.length}`);
    put('number', number ? `<b${number.length > 5 ? ' class="long"' : ''}>${number}</b>${unit ? `<span>${unit}</span>` : ''}` : '');
    put('period', period ? `<b>${period}</b> ${about}` : '');
    put('range', this.range(split));
    part('title').innerHTML = markup(stop.title);
    put('tell', markup(stop.text));
    put('term', stop.term ? `<b>Scientific terms:</b> ${markup(stop.term)}` : '');
    put('unsure', stop.unsure ? `<b>Not certain:</b> ${markup(stop.unsure)}` : '');
    put('more', stop.more ? `<a href="${escape(stop.more[1])}">${markup(stop.more[0])}</a>` : stop.genomes ? '<button type="button" class="in-line" data-tour-years>Watch the genomes appear, year by year</button>' : '');
    const from = stop.sources.map(key => this.tours.sources[key]);
    put('from', `<summary>${from.length === 1 ? 'Source' : `${from.length} sources`}</summary><ul>${from.map(([name, url]) => `<li><a href="${escape(url)}" target="_blank" rel="noopener">${escape(name)}</a></li>`).join('')}</ul>`);
    part('from').open = false;
    part('text').scrollTop = 0;
    this.drawPlay();
  }

  /** How exact the date of a split is, for the dates that were checked by hand. */
  range(about) {
    if (!about || about.kind !== KIND.key) return '';
    const [, older, younger, how] = this.app.sources.key_dates[about.key];
    return older ? `${how === 'range' ? 'The middle of an estimate:' : 'Estimates:'} ${span(older, younger)}` : '';
  }

  drawPlay() {
    const { box, playing, at } = this, button = box.querySelector('[data-tour-play]'), next = box.querySelector('[data-tour-next]'), last = this.isLast;
    button.textContent = playing ? 'Pause' : last ? 'Replay' : 'Play';
    next.setAttribute('aria-disabled', last);
    box.querySelector('[data-tour-previous]').setAttribute('aria-disabled', !at);
    box.querySelector('[data-tour-end]').textContent = last ? 'Explore the tree' : 'End tour';
    box.querySelector('.passed').hidden = !playing;
    if (playing && this.waited <= 0) box.querySelector('.passed i').style.transform = 'scaleX(0)';
    this.does.measure();
  }

  /* ---------- clicks and keys ---------- */

  listen() {
    const begin = $('#begin-story');
    begin.onclick = () => this.start('life');
    $('#open-tours').onclick = () => (this.isOpen ? this.close() : this.choose());
    this.card.addEventListener('click', e => {
      const tour = e.target.closest('[data-tour]');
      if (tour) this.start(tour.dataset.tour);
      else if (e.target.closest('[data-tours-shut]')) this.close();
    });
    this.back.addEventListener('click', e => {
      if (e.target.closest('[data-tour-back]')) this.start(this.tour.id, this.at, { play: false });
      else if (e.target.closest('[data-tour-end]')) this.end();
    });
    this.box.addEventListener('click', e => {
      const on = name => e.target.closest(`[data-tour-${name}]`), link = e.target.closest('a[href^="#"]');
      if (on('next')) this.step(1);
      else if (on('previous')) this.step(-1);
      else if (on('play')) this.play();
      else if (on('end')) this.does.leave();
      else if (on('years')) this.does.years();
      else if (link && !(e.metaKey || e.ctrlKey || e.shiftKey)) {
        e.preventDefault();
        this.does.open(link.getAttribute('href'));
      } else if (e.target.closest('summary')) this.pause();
    });
    this.box.addEventListener('toggle', () => this.does.measure(), true);
    // on a touch screen, a finger to the side turns the page
    let from = null;
    this.box.addEventListener('touchstart', e => {
      from = e.touches.length === 1 ? e.touches[0] : null;
    }, { passive: true });
    this.box.addEventListener('touchend', e => {
      const [{ clientX, clientY }] = e.changedTouches, dx = from ? clientX - from.clientX : 0;
      if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(clientY - from.clientY)) this.step(dx < 0 ? 1 : -1);
      from = null;
    }, { passive: true });
    document.addEventListener('pointerdown', e => {
      if (this.isOpen && !e.target.closest('#tours, #open-tours')) {
        this.card.hidden = true;
        $('#open-tours').setAttribute('aria-expanded', 'false');
      }
    });
    addEventListener('keydown', e => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!by || !this.app.touring || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, #stage, #timeline, dialog, [role=dialog]')) return;
      e.preventDefault();
      this.step(by);
    });
  }
}
