// The door of the website: signing in on the opening page, leaving and deleting the account, and the small account card once someone is inside.
// This door only hides things. What nobody else may read, TimeTree's dates, is guarded by firestore.rules on Google's side.

import * as account from './account.js';
import { askTwice, whenBack } from './delete-box.js';
import { escape, number } from './words.js';

const $ = selector => document.querySelector(selector);
const NOTE = 'tree-of-life.note';
const AGAIN = 5 * 60000;            // how often an open page asks whether its reader is still on the guest list
export const SETTINGS = '#settings';         // the address of the settings, see settings.js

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
    $('#forget-me').onclick = () => deleteAccount(this.person, { tell: words => this.say(words) });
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
      if (person?.id !== this.person?.id) $('#delete-box').close();        // it is about someone who is not signed in any more
      if (person) takeNote();       // the account is still there, so a note about deleting it is not true
      this.person = person;
      if (this.inside) return person?.id === this.inside.id || startOver();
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
      if (gone) startOver();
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
    const stop = whenBack(() => {
      button.disabled = false;
    });
    try {
      await going;
    } catch (error) {
      console.error(error);
      if (this.pressed === mine) this.say(account.problem(error));
    }
    stop();
    if (this.pressed === mine) button.disabled = false;
  }
}

/** Loads the page again, as a clean one for whoever comes next. They should not land in the settings because someone else was there. */
function startOver() {
  if (location.hash === SETTINGS) history.replaceState(null, '', location.pathname + location.search);
  location.reload();
}

/* ---------- deleting the account ---------- */

/** Asks twice, and then deletes what this site has about someone. `saved`: their favorites. Without it, they are not on the guest list, and nobody knows
 *  if they have any. `tell(words)`: see askTwice. */
export function deleteAccount({ id, email, owner }, { saved, tell }) {
  const go = account.deletion(id);
  const { items = [], lists = [] } = saved || {};
  const stays = !saved ? '' : owner ? ' So do the guest list, where you stay the owner, and TimeTree’s dates.' : ' You stay on the guest list, so you can sign in again and start over.';
  return askTwice({
    title: 'Delete your account?',
    first: `<p>You will lose, for good:</p>
      <ul><li>Your favorites${items.length ? ` (${number(items.length)})` : ', if you saved any'}${lists.length ? ', and their categories' : ''}</li><li>Your sign-in details on this site, such as your name and email address</li></ul>
      <p class="dim">Your Google account stays as it is.${stays}</p>`,
    last: `To delete the account <b>${escape(email)}</b>, type`,
    words: 'I confirm Deletion',
    keep: 'Keep my account',
    go: 'Delete forever',
    doing: 'Deleting your account…',
    act: begin => forget(go, begin),
    problem: error => {
      if (/^site\/half-deleted/.test(error.code)) saved?.set({ lists: [], items: [] });
      return account.problem(error);
    },
    tell,
  });
}

/** Deletes the account with `go`, see account.js. The page starts over when Firebase notices, so the note for that comes first. */
async function forget(go, begin) {
  try {
    await go(() => {
      const sure = begin();
      if (sure) leaveNote('Your account on this site is deleted, with everything that was saved in it.');
      return sure;
    });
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

/** The letter that stands for someone. */
export const initialOf = ({ name, email }) => [...(name || email)][0].toUpperCase();

/** What the round button at the top right opens: who is signed in, and the ways to the settings and out. */
export class AccountCard {
  constructor(app, person) {
    Object.assign(this, { app, person, card: $('#account'), button: $('#open-account') });
    this.button.textContent = initialOf(person);
    this.button.hidden = false;
    this.button.onclick = () => (this.card.hidden ? this.open() : this.close());
    this.card.onclick = e => this.act(e.target.closest('[data-act]')?.dataset.act);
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
    const { person, card } = this;
    card.innerHTML = `<div class="top"><h2>${escape(person.name || 'Your account')}</h2><button type="button" class="close" data-act="close" aria-label="Close">×</button></div>
      <p>${escape(person.email)}</p>
      <ul><li><button type="button" data-act="settings">Settings<small>${person.owner ? 'Guest list, TimeTree’s dates, your account' : 'Your account on this site'}</small></button></li>
        <li><button type="button" data-act="leave">Sign out</button></li></ul>
      <p class="says" role="status"></p>`;
    card.hidden = false;
    card.focus({ preventScroll: true });
  }

  async act(what) {
    if (what === 'close') this.close();
    if (what === 'settings') {
      this.card.hidden = true;
      this.app.settings.open();
    }
    if (what !== 'leave') return;
    try {
      await account.signOut();
    } catch (error) {
      console.error(error);
      this.card.querySelector('.says').textContent = account.problem(error);
    }
  }
}
