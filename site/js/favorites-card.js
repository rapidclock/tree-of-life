// Favorites on the page: the button on the cards with the choice of a list, and the card with everything that is saved.

import { keyOf } from './cards.js';
import { addList, drop, dropList, Favorites, GENERAL, isVirus, LONGEST, MOST, MOST_LISTS, renameList, save, tidy } from './favorites.js';
import { star } from './virus/page.js';
import { escape, number } from './words.js';

const $ = selector => document.querySelector(selector);
const titleOf = list => list || 'General';

export class FavoritesCard {
  /** store: see Favorites. does: { open(address), toast(words), problem(error) }. */
  constructor(app, store, does) {
    Object.assign(this, { app, does, choosing: null, last: GENERAL, editing: false, renaming: '', said: null });
    this.card = $('#favorites');
    this.saved = new Favorites(store, () => this.changed());
    this.pictures = new Map([...app.landmarks.pictures.values()].map(p => [p.name, p]));
    this.listen();
    this.saved.load();
  }

  get items() {
    return this.saved.items;
  }

  /** Those that have a place on the tree, so that they can be traced. */
  get onTree() {
    return this.items.filter(f => !isVirus(f.at));
  }

  get isOpen() {
    return !this.card.hidden;
  }

  /** The picture or the color of something that is saved. */
  looks({ science, color }) {
    return { picture: this.pictures.get(science), color };
  }

  /** What the list shows of something that is saved, with its `medal`. Viruses and their groups have the names that the official list gives them now, see `saved` in virus/page.js.
   *  Until the viruses have loaded, they have the names that they were saved with, and a star. */
  today(f) {
    const { cards, viruses: { pages } } = this.app;
    return isVirus(f.at) ? pages?.saved(f) ?? { ...f, medal: star(f.color) } : { ...f, medal: cards.medalOf(this.looks(f)) };
  }

  changed() {
    const { saved } = this, n = saved.items.length;
    $('#open-favorites .count').textContent = n ? number(n) : '';
    this.app.cards.refreshActions();
    if (this.isOpen) this.draw();
    if (saved.trouble && saved.trouble !== this.said) this.does.toast(`${saved.loaded ? 'Your last change to the favorites is not saved yet.' : 'Your favorites did not load.'} ${this.does.problem(saved.trouble)}`);
    this.said = saved.trouble;
  }

  /* ---------- on the card of an organism, a group or a virus ---------- */

  /** What is saved about it: { at, name, science, italic, color }. For `key` see `keyOf` in cards.js. Null if it cannot be saved. */
  about(key) {
    const { names, tree, viruses } = this.app;
    if (typeof key === 'string') return viruses.viruses.favorite(viruses.thingOf(key));
    const { title, science, italic } = names.picked(key);
    return { at: names.address(key).slice(1), name: title, science, italic, color: tree.colors[tree.tint[key]] };
  }

  /** What is saved of it already, or null. A group of viruses can have several names, each with its own number, and it counts under which of them it was saved. */
  kept(key) {
    const names = (typeof key === 'string' && this.app.viruses.thingOf(key).taxa) || [];
    return this.saved.find(this.about(key).at, ...names.map(n => n.id));
  }

  button(key) {
    if (!this.about(key)) return '';
    const it = this.kept(key), open = this.choosing === key;
    return `<button type="button" data-keep="${key}" aria-pressed="${!!it}"${it ? ` aria-expanded="${open}"` : ''}>${it ? `Saved in ${escape(titleOf(it.list))}` : 'Save to favorites'}</button>${it && open ? this.chooser(it) : ''}`;
  }

  chooser(it) {
    return `<div class="lists"><p>Category</p><div class="chips">${[GENERAL, ...this.saved.lists].map(l => `<button type="button" data-into="${escape(l)}" aria-pressed="${it.list === l}">${escape(titleOf(l))}</button>`).join('')}</div>
      <form data-form="into"><label class="hidden-text" for="new-list">Name of a new category</label><input id="new-list" maxlength="${LONGEST}" placeholder="New category" autocomplete="off"><button type="submit">Add</button></form>
      <button type="button" class="plain" data-unkeep="${escape(it.at)}">Remove from favorites</button></div>`;
  }

  /** The button was pressed: saves at once, and opens the choice of a list. */
  press(key) {
    const it = this.about(key);
    if (this.kept(key)) this.choosing = this.choosing === key ? null : key;
    else {
      if (this.items.length >= MOST) return this.does.toast(`There is room for ${number(MOST)} favorites. Remove some first.`);
      this.choosing = key;
      this.saved.do(save(it, this.saved.lists.includes(this.last) ? this.last : GENERAL));
    }
    this.app.cards.refreshActions();
    return undefined;
  }

  into(list) {
    const it = this.kept(this.choosing);
    if (!it) return;
    this.last = list;
    const input = $(`[data-acts="${this.choosing}"] input`);
    if (input) input.value = '';
    this.saved.do(save(it, list));
  }

  /* ---------- the card with everything ---------- */

  open() {
    this.editing = false;
    this.renaming = '';
    this.draw();
    this.card.hidden = false;
    this.card.scrollTop = 0;
    this.card.focus({ preventScroll: true });
    $('#open-favorites').setAttribute('aria-expanded', 'true');
  }

  close(back = true) {
    if (!this.isOpen) return;
    this.card.hidden = true;
    $('#open-favorites').setAttribute('aria-expanded', 'false');
    if (back) $('#open-favorites').focus({ preventScroll: true });
  }

  draw() {
    const { saved, card, editing } = this, { lists, items } = saved, typed = card.querySelector('#add-list')?.value || '', name = card.querySelector('#list-name')?.value, focus = document.activeElement?.id;
    const row = f => `<li>${editing ? `<span class="row">${f.medal}<span${f.italic ? ' class="science"' : ''}>${escape(f.name)}</span></span>
        <select data-move="${escape(f.at)}" aria-label="Category of ${escape(f.name)}">${[GENERAL, ...lists].map(l => `<option value="${escape(l)}"${l === f.list ? ' selected' : ''}>${escape(titleOf(l))}</option>`).join('')}</select>
        <button type="button" class="close" data-unkeep="${escape(f.at)}" aria-label="Remove ${escape(f.name)}">×</button>`
      : `<a class="row" href="#${escape(f.at)}" data-favorite>${f.medal}<span${f.italic ? ' class="science"' : ''}>${escape(f.name)}${f.science && f.science !== f.name ? `<small class="science">${escape(f.science)}</small>` : ''}${(f.notes ?? []).map(note => `<small>${escape(note)}</small>`).join('')}${f.warning ? `<small class="warning">${escape(f.warning)}</small>` : ''}</span></a>`}</li>`;
    const part = list => {
      const inside = saved.inList(list);
      if (!list && !inside.length && lists.length) return '';
      return `<section><h3>${escape(titleOf(list))} <small>${number(inside.length)}</small>${editing && list ? `<button type="button" class="plain" data-rename="${escape(list)}">Rename</button><button type="button" class="plain" data-drop-list="${escape(list)}">Delete</button>` : ''}</h3>
        ${inside.length ? `<ul>${inside.map(f => row(this.today(f))).join('')}</ul>` : '<p class="dim">Nothing here yet.</p>'}</section>`;
    };
    card.innerHTML = `<div class="top"><h2>Favorites</h2>${items.length || lists.length ? `<button type="button" data-edit aria-pressed="${editing}">${editing ? 'Done' : 'Edit'}</button>` : ''}<button type="button" class="close" data-favorites-shut aria-label="Close">×</button></div>
      ${saved.trouble ? `<p class="trouble">${saved.loaded ? 'Your last change is not saved yet.' : 'Your favorites did not load.'} ${escape(this.does.problem(saved.trouble))} <button type="button" data-again>Try again</button></p>` : ''}
      ${!saved.loaded && !saved.trouble ? '<p class="dim">Loading…</p>' : ''}
      ${saved.loaded && !items.length ? '<p>Nothing saved yet. Open any organism, group or virus and choose “Save to favorites”.</p>' : ''}
      ${items.length || lists.length ? [GENERAL, ...lists].map(part).join('') : ''}
      <form data-form="add"><label class="hidden-text" for="add-list">Name of a new category</label><input id="add-list" maxlength="${LONGEST}" placeholder="New category" autocomplete="off"><button type="submit">Add category</button></form>`;
    card.querySelector('#add-list').value = typed;
    if (focus === 'add-list') card.querySelector('#add-list').focus({ preventScroll: true });
    if (this.renaming && editing && lists.includes(this.renaming)) this.rename(this.renaming, name);
  }

  /** The name that someone typed, or '' after telling what is wrong with it. */
  newName(input) {
    const name = tidy(input.value), { lists } = this.saved;
    if (!name) return '';
    if (name.toLowerCase() === 'general') this.does.toast('“General” is there already.');
    else if (lists.length >= MOST_LISTS && !lists.includes(name)) this.does.toast(`There is room for ${MOST_LISTS} categories.`);
    else return name;
    return '';
  }

  /** Turns the title of a list into a box to type in. */
  rename(list, typed = list) {
    const title = [...this.card.querySelectorAll('[data-rename]')].find(b => b.dataset.rename === list).closest('h3');
    this.renaming = list;
    title.innerHTML = `<form data-form="rename" data-list="${escape(list)}"><label class="hidden-text" for="list-name">New name of the category</label><input id="list-name" maxlength="${LONGEST}" value="${escape(typed)}" autocomplete="off"><button type="submit">Save</button></form>`;
    title.querySelector('input').focus({ preventScroll: true });
    if (typed === list) title.querySelector('input').select();
  }

  listen() {
    const { saved, card } = this;
    $('#open-favorites').hidden = false;
    $('#open-favorites').onclick = () => (this.isOpen ? this.close() : this.open());
    document.addEventListener('click', e => {
      const on = name => e.target.closest(`[data-${name}]`);
      let it;
      if ((it = on('keep'))) this.press(keyOf(it.dataset.keep));
      else if ((it = on('into'))) this.into(it.dataset.into);
      else if ((it = on('unkeep'))) {
        this.choosing = null;
        saved.do(drop(it.dataset.unkeep));
      } else if ((it = on('favorite')) && !(e.metaKey || e.ctrlKey || e.shiftKey)) {
        e.preventDefault();
        this.close(false);
        this.does.open(it.getAttribute('href'));
      } else if (on('favorites-shut')) this.close();
      else if (on('edit')) {
        this.editing = !this.editing;
        this.renaming = '';
        this.draw();
        card.querySelector('[data-edit]').focus({ preventScroll: true });
      } else if ((it = on('rename'))) {
        this.renaming = '';
        this.draw();
        this.rename(it.dataset.rename);
      } else if ((it = on('drop-list'))) saved.do(dropList(it.dataset.dropList));
      else if (on('again')) saved.waiting.length ? saved.send() : saved.load();
    });
    document.addEventListener('submit', e => {
      const { form, list } = e.target.dataset;
      if (!form) return;
      e.preventDefault();
      const name = this.newName(e.target.querySelector('input'));
      if (form === 'rename') {
        this.renaming = '';
        if (name && name !== list) saved.do(renameList(list, name));
        else this.draw();
      } else if (name && form === 'into') this.into(saved.lists.find(l => l.toLowerCase() === name.toLowerCase()) ?? name);
      else if (name && form === 'add') {
        e.target.querySelector('input').value = '';
        saved.do(addList(name));
      }
    });
    card.addEventListener('change', e => {
      const { move } = e.target.dataset, it = move && saved.find(move);
      if (it) saved.do(save(it, e.target.value));
    });
    document.addEventListener('pointerdown', e => {
      if (!e.target.closest('#favorites, #open-favorites')) this.close(false);
    });
    // another device may have changed something meanwhile
    let seen = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || Date.now() - seen < 60000) return;
      seen = Date.now();
      saved.load();
    });
    addEventListener('online', () => saved.send());
  }
}
