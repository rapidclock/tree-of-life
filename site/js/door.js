// The door of the website: signing in on the opening page, and the small account card once someone is inside.
// This door only hides things. What nobody else may read, TimeTree's dates, is guarded by firestore.rules on Google's side.

import * as account from './account.js';
import { GuestList } from './guest-list.js';
import { TimeTree } from './timetree.js';
import { escape, number } from './words.js';

const $ = selector => document.querySelector(selector);
const NOTE = 'tree-of-life.note';
const AGAIN = 5 * 60000;            // how often an open page asks whether its reader is still on the guest list

/** What to know before signing in, for the two places on a phone where Google's window has trouble. Empty for a normal browser. */
export function advice({ userAgent, standalone, maxTouchPoints }) {
  if (standalone && maxTouchPoints > 1) return 'You opened this from the Home Screen, where signing in may not work. If nothing happens, open the page in Safari instead.';
  const inside = /FBAN|FBAV|FB_IAB|Instagram|\bLine\/|MicroMessenger|; wv\)/.test(userAgent) || (/iPhone|iPad|iPod/.test(userAgent) && !/Safari\//.test(userAgent));
  return inside ? 'This page seems to be open inside another app, and Google does not allow signing in there. Open it in your browser instead, such as Safari or Chrome.' : '';
}

export class Door {
  constructor() {
    this.visit = 0;                 // counts sign-ins, so that an answer about an earlier one is ignored
    this.person = this.inside = null;
    this.clicked = false;           // signed in just now, not on an earlier visit
    this.opened = new Promise(open => {
      this.open = open;
    });
    $('#sign-in').onclick = () => {
      this.clicked = true;
      this.press($('#sign-in'), account.signIn);
    };
    $('#advice').textContent = advice(navigator);
    $('#look-again').onclick = () => this.enter(this.person);
    $('#other-account').onclick = () => account.signOut();
    $('#try-again').onclick = () => (this.connected ? this.enter(this.person) : this.start());
    $('#forget-me').onclick = () => this.press($('#forget-me'), forget);
    this.start();
  }

  async start() {
    this.show('checking');
    try {
      await account.connect();
    } catch (error) {
      return this.trouble(error);
    }
    this.connected = true;
    account.watch(person => {
      this.person = person;
      // a clean page for whoever comes next
      if (this.inside) return person?.id === this.inside.id || location.reload();
      if (person) return this.enter(person);
      this.visit++;
      this.show('out');
      this.say(takeNote());
      return undefined;
    });
    return undefined;
  }

  async enter(person) {
    const mine = ++this.visit;
    this.show('checking');
    // asked for at the same time, because the database checks the guest list by itself
    const dates = account.readDates();
    dates.catch(() => {});
    let place;
    try {
      place = await account.lookUp(person);
    } catch (error) {
      if (mine === this.visit) this.trouble(error);
      return;
    }
    if (mine !== this.visit) return;
    if (!place) {
      $('#who').textContent = person.email;
      this.show('denied');
      return;
    }
    this.inside = person;
    this.open({ ...person, ...place, dates, clicked: this.clicked });
    this.askAgain(person);
  }

  /** When someone is taken off the guest list, the database turns them away at once. A page that they have open has to notice it too. */
  askAgain(person) {
    const ask = async () => {
      if (document.hidden) return;
      const gone = await account.lookUp(person).then(place => !place, () => false);       // no answer: ask again later
      if (gone) location.reload();
    };
    setInterval(ask, AGAIN);
    document.addEventListener('visibilitychange', ask);
  }

  /* ---------- what the opening page says ---------- */

  show(state) {
    const had = $('#door').contains(document.activeElement);
    this.say('');
    clearTimeout(this.slow);
    if (state === 'checking') this.slow = setTimeout(() => this.say('This takes longer than usual. If nothing happens, check your connection and reload the page.'), 8000);
    for (const part of document.querySelectorAll('#door [data-door]')) part.hidden = part.dataset.door !== state;
    if (had) $(`#door [data-door="${state}"] button`)?.focus({ preventScroll: true });
  }

  say(words) {
    $('#door-note').textContent = words;
  }

  trouble(error) {
    console.error(error);
    this.show('trouble');
    $('#trouble').textContent = account.problem(error);
    $('#try-again').hidden = error.code === 'site/not-set-up';
  }

  /** Does what a button asks for. Nothing may come before it, because Google's window has to open straight from the click. */
  async press(button, act) {
    const going = act(), mine = this.pressed = {};
    this.say('');
    button.disabled = true;
    // Some phones never tell that Google's window was closed. Back on this page for a while, people can try again.
    let timer;
    const back = () => {
      clearTimeout(timer);
      if (!document.hidden) timer = setTimeout(() => { button.disabled = false; }, 5000);
    };
    document.addEventListener('visibilitychange', back);
    try {
      await going;
    } catch (error) {
      console.error(error);
      if (this.pressed === mine) this.say(account.problem(error));
    }
    document.removeEventListener('visibilitychange', back);
    clearTimeout(timer);
    if (this.pressed === mine) button.disabled = false;
  }
}

/** Deletes the account. The page starts over when Firebase notices, so the note for that comes first. */
async function forget() {
  const going = account.deleteAccount();
  leaveNote('Your sign-in details and your favorites are deleted.');
  try {
    await going;
  } catch (error) {
    leaveNote('');
    throw error;
  }
}

/** For the opening page, also after it has loaded again. */
function leaveNote(words) {
  try {
    sessionStorage.setItem(NOTE, words);
  } catch { /* a private window */ }
}

function takeNote() {
  try {
    const words = sessionStorage.getItem(NOTE) || '';
    sessionStorage.removeItem(NOTE);
    return words;
  } catch {
    return '';
  }
}

/* ---------- the account card ---------- */

export class AccountCard {
  constructor(app, person) {
    Object.assign(this, { app, person, card: $('#account'), button: $('#open-account'), guests: person.owner && new GuestList(person) });
    this.button.textContent = [...(person.name || person.email)][0].toUpperCase();
    this.button.hidden = false;
    this.button.onclick = () => (this.card.hidden ? this.open() : this.close());
    document.addEventListener('pointerdown', e => {
      if (!e.target.closest('#account, #open-account')) this.card.hidden = true;
    });
  }

  get isOpen() {
    return !this.card.hidden;
  }

  close() {
    if (!this.isOpen) return;
    this.card.hidden = true;
    this.button.focus({ preventScroll: true });
  }

  open() {
    const { person, card } = this, { layer } = this.app.tree;
    card.innerHTML = `<div class="top"><h2>${escape(person.name || 'Your account')}</h2><button type="button" class="close" data-act="close" aria-label="Close">×</button></div>
      <p>${escape(person.email)}</p>
      <p><button type="button" data-act="leave">Sign out</button></p>
      ${person.owner ? `<section class="guests"></section>
        <h3>TimeTree’s dates</h3>
        <p class="stored">${layer ? `${number(layer.head.splits)} splits, added on ${layer.savedAt.toLocaleDateString('en-US', { dateStyle: 'long' })}.` : 'Not added yet, or not made for this version of the tree.'} Only people on the guest list can see them.</p>
        <p><label class="button">${layer ? 'Replace the file' : 'Add the file'}<input type="file" class="hidden-text" accept=".bin"></label></p>` : ''}
      <h3>Delete your sign-in</h3>
      <p>Firebase keeps your name, your email address and the times of your first and last visit. You can delete that, and your favorites with it. To come back, sign in again.</p>
      <p><button type="button" data-act="ask">Delete</button><span hidden><button type="button" data-act="forget">Yes, delete it</button> <button type="button" data-act="keep">Keep it</button></span></p>
      <p class="says" role="status"></p>`;
    card.hidden = false;
    card.focus({ preventScroll: true });
    card.onclick = e => this.act(e.target.closest('[data-act]')?.dataset.act);
    if (!person.owner) return;
    this.guests.open(card.querySelector('.guests'));
    const file = card.querySelector('[type=file]');
    file.onchange = () => file.files[0] && this.add(file.files[0]);
  }

  say(words) {
    this.card.querySelector('.says').textContent = words;
  }

  async act(what) {
    const ask = this.card.querySelector('[data-act=ask]');
    if (what === 'close') this.close();
    if (what === 'ask' || what === 'keep') {
      ask.hidden = what === 'ask';
      ask.nextSibling.hidden = !ask.hidden;
      (ask.hidden ? ask.nextSibling.firstChild : ask).focus();
    }
    if (what === 'reload') location.reload();
    try {
      if (what === 'leave') await account.signOut();
      if (what === 'forget') await forget();
    } catch (error) {
      console.error(error);
      this.say(account.problem(error));
    }
  }

  /** The owner adds the file from pipeline/timetree.py. */
  async add(file) {
    this.say('Checking the file…');
    let layer, bytes;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
      layer = await TimeTree.from(bytes, this.app.tree.meta);
    } catch (error) {
      return this.say(error.message);
    }
    this.say('Saving it in the database…');
    try {
      await account.saveDates(bytes);
    } catch (error) {
      console.error(error);
      return this.say(account.problem(error));
    }
    this.card.querySelector('.stored').textContent = `${number(layer.head.splits)} splits, added just now. Only people on the guest list can see them.`;
    this.say(`Saved: the dates of ${number(layer.head.splits)} splits. `);
    this.card.querySelector('.says').insertAdjacentHTML('beforeend', '<button type="button" data-act="reload">Show them</button>');
    return undefined;
  }
}
