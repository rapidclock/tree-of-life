// The search box and its list of answers. What stands in the list, and in which order, is in answers.js.

import { arrange } from './answers.js';
import { FOUND } from './search.js';
import { capital, escape, number } from './words.js';

const MOST = 40;
const LENS = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>';

export class Finder {
  /** open(entry): called with the chosen answer. `form` holds the box to type in and the list. `stays`: the list does not go away on a click elsewhere.
   *  `viruses`: see virus/side.js. Only the search box of the map has them. */
  constructor(search, landmarks, open, form = document.querySelector('#search'), stays = false) {
    Object.assign(this, { search, landmarks, open, form, stays, list: [], at: -1, turn: 0 });
    this.input = form.querySelector('input');
    this.box = form.querySelector('[role=listbox]');
    this.listen();
  }

  get isOpen() {
    return !this.box.hidden;
  }

  close() {
    this.box.hidden = true;
    this.input.setAttribute('aria-expanded', 'false');
    this.input.removeAttribute('aria-activedescendant');
    this.at = -1;
  }

  show(html) {
    this.box.innerHTML = html;
    this.box.hidden = false;
    this.box.scrollTop = 0;
    this.input.setAttribute('aria-expanded', 'true');
  }

  async ask() {
    const question = this.input.value.trim(), turn = ++this.turn, { search } = this;
    if (!question) return this.close();
    let answer, list;
    try {
      await search.ready;
      answer = await search.find(question, MOST, true);
      // the words for the corrections may still be on their way. A name that is spelled right does not wait for them
      if (!answer.list.length && !answer.short && !search.spelling && await search.warm().then(() => true, () => false)) answer = await search.find(question, MOST, true);
      list = await arrange(question, answer, search, this.viruses);
    } catch {
      if (turn === this.turn) this.show('<p>Search could not load. Check your connection and type again.</p>');
      return;
    }
    if (turn !== this.turn) return; // the question has changed meanwhile
    this.list = [];
    this.asked = question;
    const html = list.pieces.map((piece, i) => this.piece(piece, i)).join(''), { more } = list;
    this.show((html || `<p>${answer.short ? 'Type at least two letters.' : 'No name fits that. Try fewer letters or another spelling.'}</p>`)
      + (more || !answer.all ? `<p class="dim">${answer.all ? `${number(more)} more. Type more letters to narrow it down.` : 'These are the best-known names that fit. Type more letters to see the rest.'}</p>` : ''));
    this.mark(0);
  }

  /** One piece of the list, see `arrange`. */
  piece({ head, note, about, e, asked }, i) {
    if (head) return `<p class="part" role="presentation">${escape(head)}</p>`;
    if (note) return `<p role="presentation">${escape(note)}</p>`;
    if (!about) return this.row(e, asked);
    const id = `${this.box.id}-about-${i}`, first = about.findIndex(part => part.says);
    return `<div class="about" role="group" aria-labelledby="${id}">${about.map(({ says, rows, names, note, source, page }, k) => (says ? `<p${k === first ? ` id="${id}"` : ''}>${escape(says)}</p>` : '')
      + rows.map(row => this.row(row, '')).join('') + (note ? `<p class="dim">${names.length ? `<span class="science">${escape(names.join(', '))}</span>. ` : ''}${escape(note)}</p>` : '')
      // parts that follow each other often have the same source
      + (source && page !== about[k + 1]?.page ? `<p class="source">Source: <a href="${escape(page)}" target="_blank" rel="noopener">${escape(source)}</a></p>` : '')).join('')}</div>`;
  }

  /** An answer that can be chosen: an organism or group, a virus, or a disease that is only offered. `asked`: what it was found by. */
  row(e, asked) {
    const i = this.list.push(e) - 1, option = (name, second, kind) => `<div role="option" id="${this.box.id}-${i}" data-answer="${i}" aria-selected="false"><span>${name}${second}</span><i>${kind}</i></div>`;
    if (e.word) return option(`<b>${escape(capital(e.as))}</b>`, '', LENS);
    if (e.thing) {
      const second = e.title && e.title !== e.name ? `<small class="science">${escape(e.name)}</small>` : e.as ? `<small>${escape(e.as)}</small>` : '';
      return option(`<b${e.kind === 'genus' ? ' class="science"' : ''}>${escape(e.title || e.name)}</b>`, second, e.kind === 'species' ? 'Virus' : `${capital(e.rank || e.kind)} of viruses`);
    }
    const known = this.landmarks.points.get(e.number), common = known?.picked && known.name === e.name ? known.common : e.common;
    asked = asked.toLowerCase();
    // if another name is the reason why it is here, show that one too. Among the former names of the best-known organisms, single words only help to find them
    const typed = n => ` ${n.toLowerCase()}`.includes(` ${asked}`), other = asked && !typed(common[0] ?? '') && (common.slice(1).find(typed) ?? (typed(e.name) ? '' : e.older.find(n => typed(n) && (!known || n.includes(' ')))));
    return option(`<b${common.length ? '' : ' class="science"'}>${escape(common[0] || e.name)}</b>`, `${common.length ? `<small class="science">${escape(e.name)}</small>` : ''}${other ? `<small>Also called ${escape(other)}</small>` : ''}`,
      capital(`${e.flags & FOUND.fossils ? 'fossils of a living ' : e.flags & FOUND.extinct ? 'extinct ' : ''}${e.rank && e.rank !== 'unranked clade' ? e.rank : 'group'}`));
  }

  mark(i) {
    const rows = this.box.querySelectorAll('[role=option]');
    this.at = Math.min(rows.length - 1, Math.max(0, i));
    rows.forEach((row, k) => {
      row.setAttribute('aria-selected', k === this.at);
      if (k === this.at && i) row.scrollIntoView({ block: 'nearest' });
    });
    if (rows.length) this.input.setAttribute('aria-activedescendant', `${this.box.id}-${this.at}`);
    else this.input.removeAttribute('aria-activedescendant');
  }

  choose(i) {
    const e = this.list[i];
    if (!e) return;
    this.turn++;
    if (e.word) {                      // a disease that was only offered: now the box says what it is
      this.input.value = e.as;
      return this.ask();
    }
    this.close();
    this.input.blur();
    this.input.value = '';
    this.open(e);
  }

  listen() {
    const { input, box } = this;
    let wait = 0;
    input.addEventListener('input', () => {
      clearTimeout(wait);
      wait = setTimeout(() => this.ask(), 60);
    });
    input.addEventListener('focus', () => {
      if (!this.search.spelling) this.search.warm().then(() => this.isOpen && this.ask(), () => {});
      if (input.value.trim()) this.ask();
    });
    input.addEventListener('keydown', async e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.mark(this.at + (e.key === 'ArrowDown' ? 1 : -1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        clearTimeout(wait);
        if (this.asked !== input.value.trim()) await this.ask();       // the list may be older than what was typed last
        this.choose(Math.max(0, this.at));
      } else if (e.key === 'Escape') {
        if (!this.isOpen && this.stays) return;            // closes the box around it
        if (this.isOpen) this.close();
        else input.blur();
        e.stopPropagation();
      }
    });
    box.addEventListener('pointerdown', e => e.preventDefault());        // keep the cursor in the box
    box.addEventListener('touchmove', () => input.blur(), { passive: true });       // the keyboard of a phone makes room for the list
    box.addEventListener('click', e => {
      const row = e.target.closest('[data-answer]');
      if (row) this.choose(+row.dataset.answer);
    });
    if (!this.stays) document.addEventListener('pointerdown', e => {
      if (!this.form.contains(e.target)) this.close();
    });
    this.form.addEventListener('submit', e => e.preventDefault());
  }
}
