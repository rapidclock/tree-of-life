// The map that lights up where a genome has been read: what it shows, and its box with the years.

import { below, living, others, rate, share } from './dna.js';
import { capital, escape, listed } from './words.js';

const $ = selector => document.querySelector(selector), body = document.body;
const A_YEAR = .36;                 // seconds, while the years play

export class GenomeMap {
  /** `does`: toast, fold (makes the card of the group small), moved (after the box came or went), changed (the map has to be drawn again). */
  constructor(app, does) {
    Object.assign(this, { app, does, on: false, playing: false, time: 0 });
    $('#light-up').onclick = () => (this.on ? this.hide() : this.show());
    $('#genomes .close').onclick = () => this.hide();
    $('#years button').onclick = () => this.play(!this.playing);
    $('#years input').oninput = e => {
      this.play(false);
      this.to(+e.target.value);
    };
  }

  /** What the map lights up. A trace, a tour and the hosts of a virus light up lines of their own, so there it waits. Only a stop of a tour that is about this map shows it. */
  get lit() {
    const { dna, tracing, touring, hosting, guide } = this.app;
    return !tracing && !hosting && (touring ? guide.stop.genomes : this.on) ? dna.genomes : null;
  }

  /** The names of the dark parts are dark as well. Also called when a tour comes to such a stop, and when it goes on. */
  mark() {
    body.classList.toggle('lit-up', this.on || !!this.lit);
  }

  /** For a stop of a tour: everything that is in the list today. */
  all() {
    const { genomes } = this.app.dna;
    if (!genomes) return;           // it did not load
    this.play(false);
    if (this.on) this.to(genomes.years[1]);
    else genomes.show(genomes.years[1]);
  }

  /** From the first genome to today. */
  async playAll() {
    await this.show();
    if (!this.on) return;
    this.to(this.app.dna.genomes.years[0]);
    this.play(true);
    $('#years button').focus({ preventScroll: true });
  }

  async show() {
    if (this.on) return;
    this.on = true;
    body.classList.add('busy');
    try {
      await this.app.dna.load();
    } catch {
      this.on = false;
      this.does.toast('The list of genomes did not load. Check your connection and try again.');
    } finally {
      body.classList.remove('busy');
    }
    if (!this.on) return;           // closed again while it loaded
    const { years: [first, last], date } = this.app.dna.genomes;
    Object.assign($('#years input'), { min: first, max: last });
    $('#genomes .date').textContent = `List of ${date}.`;
    this.does.fold();
    this.turn(true);
    this.to(last);
  }

  hide() {
    if (!this.on) return;
    const focused = $('#genomes').contains(document.activeElement);
    this.on = false;
    this.play(false);
    this.turn(false);
    if (focused) $('#light-up').focus({ preventScroll: true });
  }

  turn(on) {
    $('#genomes').hidden = !on;
    $('#light-up').setAttribute('aria-pressed', on);
    this.mark();
    this.does.moved();
  }

  /** The genomes that were there by the end of this year. */
  to(year) {
    const slider = $('#years input');
    this.app.dna.genomes.show(year);
    slider.value = year;
    slider.style.setProperty('--part', `${100 * (year - slider.min) / (slider.max - slider.min)}%`);
    $('#years output').textContent = year;
    this.tell();
    this.does.changed();
  }

  play(on) {
    const { genomes } = this.app.dna, button = $('#years button');
    if (on && genomes.year >= genomes.years[1]) this.to(genomes.years[0]);
    Object.assign(this, { playing: on, time: 0 });
    button.classList.toggle('on', on);
    button.setAttribute('aria-label', on ? 'Pause' : 'Play the years');
  }

  /** Runs in every frame. The years wait while nobody sees them. */
  tick(seconds) {
    if (!this.playing || !this.lit || this.app.viruses.on) return;
    this.time += seconds;
    if (this.time < A_YEAR) return;
    const { genomes } = this.app.dna;
    this.time = 0;
    this.to(genomes.year + 1);
    if (genomes.year >= genomes.years[1]) this.play(false);
  }

  /** What there is in the group that the map shows. Which one that is can be unknown until the next frame, which then calls this again. */
  tell() {
    const { app } = this, { tree, names, here: p, dna: { genomes } } = app;
    if (!this.on || !genomes || p < 0) return;
    const counts = genomes.of(tree, p, true), by = genomes.year < genomes.years[1] ? `by the end of ${genomes.year}` : '', who = [p && names.title(p), by].filter(Boolean).join(', '), often = who ? '' : rate(counts), more = p ? others(counts, names.isSpread(p)) : [];
    $('#genomes .count').innerHTML = `${who && `${escape(capital(who))}: `}${this.says(p, counts)}${often && `, ${often}`}.`;
    $('#genomes .more').textContent = more.length ? `${listed(more)} ${more.length === 1 && more[0].startsWith('1 ') ? 'is' : 'are'} lit too.` : '';
  }

  says(p, counts) {
    const { tree, names, labels } = this.app, alive = !tree.isExtinct(p);
    if (tree.isApart(p)) return names.isOrganism(p) ? 'only fossils of it are here' : 'no living species here';         // its living members are elsewhere on the tree
    if (labels.isDark(p)) return alive && !names.isOrganism(p) ? 'none of the living species' : 'no genome in the list';
    if (!names.isOrganism(p)) return living(counts, true) || (alive ? 'none of the living species' : 'no living species');
    return counts.living + counts.gone || !below(counts).length || tree.isTip(p) ? 'its genome is in the list' : 'only genomes of its parts are in the list';
  }

  /** For the pointer: is there a genome of this organism, or of how many in this group? */
  note(p) {
    const { tree, names, labels, dna: { genomes } } = this.app;
    if (!this.lit || tree.isApart(p)) return '';
    if (labels.isDark(p)) return 'No genome in NCBI’s list';
    return names.isOrganism(p) ? 'Genome in NCBI’s list' : `Genomes of ${share(genomes.of(tree, p, true), { own: names.isSpread(p) })}`;
  }
}
