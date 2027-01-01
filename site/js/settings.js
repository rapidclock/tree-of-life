// The settings, which fill the screen: who is signed in, for the owner also the guest list and TimeTree's dates, and deleting the account.
// They lie over the map, which stays as it is, and have an address of their own.

import * as account from './account.js';
import { deleteAccount, initialOf, SETTINGS } from './door.js';
import { GuestList } from './guest-list.js';
import { TimeTree } from './timetree.js';
import { VIRUS } from './virus/data.js';
import { escape, number } from './words.js';

export class Settings {
  /** dates: settles once it is known if there are dates of TimeTree, with true if the database did not answer.
   *  does: { begin(): true if something was still loading, home(), write(address, replace, state), toast(words) }, see main.js. */
  constructor(app, person, dates, does) {
    Object.assign(this, { app, person, does, part: document.querySelector('#settings'), guests: person.owner && new GuestList(person, does.toast), under: null, title: '', leaving: false, before: false, looked: false, lost: false, added: 0 });
    this.part.onclick = e => this.act(e.target.closest('[data-act]')?.dataset.act);
    dates.then(lost => {
      Object.assign(this, { lost, looked: true });
      this.tellDates();
    });
  }

  get isOpen() {
    return !this.part.hidden;
  }

  /** The rest of the page. Nobody can get to it while the settings lie over it, also not with the keyboard. */
  get rest() {
    return [...document.body.children].filter(e => !e.matches('#settings, #delete-box, #toast, #spoken'));
  }

  open() {
    if (this.isOpen) return;
    const { app, part, does } = this, there = location.hash === SETTINGS, over = there ? history.state?.over ?? null : location.hash;           // `there`: opened by a link, or by the browser's buttons
    // what the map shows now. After a reload it shows nothing yet, and what was still loading never came
    const loading = does.begin(), under = loading || (there && !this.before) ? null : over;
    Object.assign(this, { under, title: document.title, leaving: false });
    if (!there) does.write(SETTINGS, false, { over });
    const among = location.hash === SETTINGS ? VIRUS.test(over) && !over.endsWith('/hosts') : app.viruses.on;          // the second: in a frame that does not let the address change
    this.draw(among ? 'viruses' : 'tree');
    part.hidden = false;
    part.scrollTop = 0;
    for (const other of this.rest) other.inert = true;
    document.title = 'Settings · Tree of Life';
    part.querySelector('h1').focus({ preventScroll: true });
  }

  /** Goes back to what was there before. */
  close() {
    if (this.leaving) return;
    if (location.hash !== SETTINGS) this.hide();                  // in a frame that does not let the address change
    else if (typeof history.state?.over === 'string') {
      this.leaving = true;                                        // a second click must not go back once more
      history.back();                                             // and then followAddress in main.js calls hide()
    } else {
      this.hide();
      this.does.home();
    }
  }

  /** Puts the settings away. Returns the address of what was under them. Null if that is not known, or if they were not open. */
  hide() {
    if (!this.isOpen) return null;
    document.querySelector('#delete-box').close();
    this.part.hidden = true;
    this.before = true;
    for (const other of this.rest) other.inert = false;
    document.title = this.title;
    document.querySelector('#open-account').focus({ preventScroll: true });
    return this.under;
  }

  /** back: where closing them leads. */
  draw(back) {
    const { person, part } = this;
    part.innerHTML = `<div class="top"><button type="button" data-act="close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5L8 12l6.5 6.5"/></svg>Back to the ${back}</button></div>
      <h1 id="settings-title" tabindex="-1">Settings</h1>
      <section id="set-account" aria-labelledby="set-account-title"><div><h2 id="set-account-title">Account</h2></div>
        <div><div class="who"><i class="initial" aria-hidden="true">${escape(initialOf(person))}</i><p>${person.name ? `<b>${escape(person.name)}</b>` : ''}<span>${escape(person.email)}</span></p><button type="button" data-act="leave">Sign out</button></div>
          <p class="says" role="status"></p></div></section>
      ${person.owner ? `<section id="set-guests" aria-labelledby="set-guests-title"></section>
      <section id="set-dates" aria-labelledby="set-dates-title"><div><h2 id="set-dates-title">TimeTree’s dates</h2><p>Only people on the guest list can see them.</p></div>
        <div><p class="stored"></p><p><label class="button"><span></span><input type="file" class="hidden-text" accept=".bin"></label></p><p class="says" role="status"></p></div></section>` : ''}
      <section id="set-delete" aria-labelledby="set-delete-title"><div><h2 id="set-delete-title">Delete account</h2></div>
        <div><p>Erases your favorites and your sign-in details on this site. This cannot be undone.</p>
          <p><button type="button" data-act="delete">Delete account</button></p><p class="says" role="status"></p></div></section>`;
    if (!person.owner) return;
    this.guests.open(part.querySelector('#set-guests'));
    this.tellDates();
    const file = part.querySelector('[type=file]');
    file.onchange = () => file.files[0] && this.add(file.files[0]);
  }

  say(part, words) {
    if (!this.isOpen) return this.does.toast(words);
    this.part.querySelector(`#set-${part} .says`).textContent = words;
    return undefined;
  }

  async act(what) {
    if (what === 'close') this.close();
    if (what === 'reload') location.reload();
    if (what === 'delete') deleteAccount(this.person, { saved: this.app.favorites.saved, tell: words => this.say('delete', words) });
    if (what !== 'leave') return;
    try {
      await account.signOut();
    } catch (error) {
      console.error(error);
      this.say('account', account.problem(error));
    }
  }

  /* ---------- TimeTree's dates ---------- */

  tellDates() {
    const part = this.part.querySelector('#set-dates'), { added, looked, lost } = this, { layer } = this.app.tree;
    if (!part) return;
    part.querySelector('.stored').textContent = added ? `${number(added)} splits, added just now.` : layer ? `${number(layer.head.splits)} splits, added on ${layer.savedAt.toLocaleDateString('en-US', { dateStyle: 'long' })}.` : lost ? 'They did not load. Reload the page to try again.' : looked ? 'Not added yet, or not made for this version of the tree.' : 'One moment…';
    part.querySelector('label span').textContent = added || layer || lost ? 'Replace the file' : 'Add the file';
  }

  /** The owner adds the file from pipeline/timetree.py. */
  async add(file) {
    const say = words => this.say('dates', words);
    say('Checking the file…');
    let layer, bytes;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
      layer = await TimeTree.from(bytes, this.app.tree.meta);
    } catch (error) {
      return say(error.message);
    }
    say('Saving it in the database…');
    try {
      await account.saveDates(bytes);
    } catch (error) {
      console.error(error);
      return say(account.problem(error));
    }
    this.added = layer.head.splits;
    this.tellDates();
    say(`Saved: the dates of ${number(this.added)} splits. `);
    this.part.querySelector('#set-dates .says').insertAdjacentHTML('beforeend', '<button type="button" data-act="reload">Show them</button>');
    return undefined;
  }
}
