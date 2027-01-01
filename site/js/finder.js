// The search box and its list of answers.

import { FOUND } from './search.js';
import { capital, escape, number } from './words.js';

const MOST = 40;
const VIRUS = /^\s*(corona)?virus(es)?\s*$/i;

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
    const question = this.input.value.trim(), turn = ++this.turn;
    if (!question) return this.close();
    let answer;
    try {
      await this.search.ready;
      answer = await this.search.find(question, MOST);
    } catch {
      if (turn === this.turn) this.show('<p>Search could not load. Check your connection and type again.</p>');
      return;
    }
    if (turn !== this.turn) return; // the question has changed meanwhile
    const found = this.viruses?.find(question) ?? [], first = found.length > 0 && this.meansVirus(question, answer.list, found);
    if (found.length && !first) answer.list = answer.list.slice(0, this.viruses.on ? 3 : 6);
    this.list = first ? [...found, ...answer.list] : [...answer.list, ...found];
    this.asked = question;
    if (!this.list.length) {
      this.at = -1;
      this.show(`<p>${answer.short ? 'Type at least two letters.' : VIRUS.test(question) ? 'Viruses are not on this tree. They have a map of their own. To see it, open the menu “Tree of Life” and choose “Viruses”.' : 'No name fits that. Try fewer letters or another spelling.'}</p>`);
      return;
    }
    const rows = this.list.map((e, i) => this.row(e, i)), near = found.length ? 0 : answer.near;
    if (found.length) {
      const at = first ? 0 : answer.list.length;
      if (first && answer.list.length) rows.splice(found.length, 0, '<p class="part" role="presentation">On the tree</p>');
      rows.splice(at, 0, '<p class="part" role="presentation">Viruses</p>');
    }
    if (near) rows.splice(near, 0, ...(answer.total ? ['<p class="part" role="presentation">Names that fit exactly</p>'] : []));
    const more = answer.total - (answer.list.length - near);
    this.show((near ? '<p class="part" role="presentation">Did you mean</p>' : '') + rows.join('')
      + (more > 0 || !answer.all ? `<p class="dim">${answer.all ? `${number(more)} more. Type more letters to narrow it down.` : 'These are the best-known names that fit. Type more letters to see the rest.'}</p>` : ''));
    this.mark(0);
  }

  /** Do the viruses come first? Plain names of organisms are on the tree. */
  meansVirus(question, list, found) {
    const asked = question.toLowerCase(), known = list.slice(0, 4).some(e => [e.name, ...e.common].some(name => name.toLowerCase() === asked));
    return /^vir|virus|phage/i.test(question) || (!known && (this.viruses.on || found.some(v => v.strong)));
  }

  /** An answer of Viruses.find, see virus/data.js. */
  virusRow(e, i) {
    const second = e.title && e.title !== e.name ? `<small class="science">${escape(e.name)}</small>` : e.as ? `<small>${escape(e.as)}</small>` : '';
    return `<div role="option" id="${this.box.id}-${i}" data-answer="${i}" aria-selected="false"><span><b${e.kind === 'genus' ? ' class="science"' : ''}>${escape(e.title || e.name)}</b>${second}</span><i>${e.kind === 'species' ? 'Virus' : `${capital(e.rank || e.kind)} of viruses`}</i></div>`;
  }

  row(e, i) {
    if (e.thing) return this.virusRow(e, i);
    const known = this.landmarks.points.get(e.number), common = known?.picked && known.name === e.name ? known.common : e.common, asked = this.input.value.trim().toLowerCase();
    // if another everyday name is the reason why it is here, show that one too
    const other = common.slice(1).find(n => n.toLowerCase().startsWith(asked) && !common[0].toLowerCase().includes(asked)) || (common.length || e.name.toLowerCase().includes(asked) ? '' : e.older.find(n => !known && n.toLowerCase().startsWith(asked)));
    const notes = capital(`${e.flags & FOUND.extinct ? 'extinct ' : ''}${e.rank && e.rank !== 'unranked clade' ? e.rank : 'group'}`);
    return `<div role="option" id="${this.box.id}-${i}" data-answer="${i}" aria-selected="false"><span><b${common.length ? '' : ' class="science"'}>${escape(common[0] || e.name)}</b>${common.length ? `<small class="science">${escape(e.name)}</small>` : ''}`
      + `${other ? `<small>Also called ${escape(other)}</small>` : ''}</span><i>${notes}</i></div>`;
  }

  mark(i) {
    const rows = this.box.querySelectorAll('[role=option]');
    this.at = Math.min(rows.length - 1, Math.max(0, i));
    rows.forEach((row, k) => {
      row.setAttribute('aria-selected', k === this.at);
      if (k === this.at && i) row.scrollIntoView({ block: 'nearest' });
    });
    this.input.setAttribute('aria-activedescendant', `${this.box.id}-${this.at}`);
  }

  choose(i) {
    const e = this.list[i];
    if (!e) return;
    this.turn++;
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
