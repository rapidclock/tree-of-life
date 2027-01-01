// The guest list in the owner's settings: who can open the site, a box to add someone, and a button to remove someone.
// This only asks the database. What the owner may do, and that nobody else may, is decided by firestore.rules on Google's side.

import * as account from './account.js';
import { askTwice } from './delete-box.js';
import { escape, number } from './words.js';

/** The address in what someone typed or pasted, as the guest list keeps it. Empty if there is none, or more than one. Mail programs copy
 *  "Ann Example <ann@example.com>", sometimes with characters that nobody can see. */
export function addressIn(typed) {
  const seen = typed.replace(/\p{Cf}/gu, ''), address = (/^[^<>]*<([^<>]*)>\s*$/.exec(seen)?.[1] ?? seen).trim().toLowerCase();
  return /^[\w.!#$%&'*+=?^`{|}~-]+@[a-z\d-]+(\.[a-z\d-]+)+$/.test(address) ? address : '';
}

const OLD_RULES = 'Firebase did not allow this. Its rules are probably older than this page: paste the newest ones there, under Firestore > Rules.';
const refused = error => error.code === 'permission-denied';
const shown = email => escape(email).replace('@', '<wbr>@');          // a long one breaks there first
/** Everyone has a color of their own, always the same. */
const hueOf = email => [...email].reduce((hue, letter) => (hue * 31 + letter.codePointAt()) % 360, 7);

export class GuestList {
  /** `person`: the owner who is signed in. They are on the list too, but it does not show them. `toast(words)`: says something while the settings are closed. */
  constructor(person, toast) {
    Object.assign(this, { toast, me: person.email.toLowerCase(), list: null, failed: false, busy: false, turn: 0 });
  }

  /** Fills its part of the settings, and reads the list again, because it can also change on another device or in Firebase. */
  open(part) {
    this.part = part;
    part.innerHTML = `<div><h2 id="set-guests-title">Guest list <small></small></h2>
        <p>Besides you, only these people can open the site.</p>
        <p>If someone cannot get in, the opening page shows them which address they signed in with. Add exactly that one.</p></div>
      <div><form novalidate><label class="hidden-text" for="new-guest">Email address of their Google account</label><input id="new-guest" type="email" maxlength="254" placeholder="Email of their Google account" autocomplete="off"><button type="submit">Add</button></form>
        <p class="says" role="status"></p>
        <ul></ul></div>`;
    part.onsubmit = e => {
      e.preventDefault();
      this.add(part.querySelector('input'));
    };
    part.onclick = e => {
      const button = e.target.closest('[data-do]');
      if (button?.dataset.do === 'again') this.again();
      else if (button) this.remove(button.closest('li'));
    };
    this.draw();
    this.read();
  }

  say(words) {
    if (words && this.part.closest('[hidden]')) return this.toast(words);
    this.part.querySelector('.says').textContent = words;
    return undefined;
  }

  draw() {
    const { part, list, failed, me } = this, guests = list?.filter(g => g.email !== me);
    const row = ({ email, owner }) => `<li data-guest="${escape(email)}" style="--hue: ${hueOf(email)}"><i class="initial" aria-hidden="true">${escape([...email][0].toUpperCase())}</i><span>${shown(email)}</span>${owner ? '<small>Owner</small>' : `<button type="button" data-do="remove" aria-label="Remove ${escape(email)}">Remove</button>`}</li>`;
    part.querySelector('h2 small').textContent = guests?.length ? number(guests.length) : '';
    part.querySelector('ul').innerHTML = guests ? guests.map(row).join('') || '<li class="dim">Nobody yet.</li>' : failed ? '<li><span>The list did not load.</span><button type="button" data-do="again">Try again</button></li>' : '<li class="dim">One moment…</li>';
  }

  async read() {
    const turn = ++this.turn;
    let list = null, why = '';
    try {
      list = await account.readGuests();
    } catch (error) {
      console.error(error);
      why = refused(error) ? OLD_RULES : account.problem(error);
    }
    if (turn !== this.turn) return;             // the list was changed meanwhile, and is being read again
    Object.assign(this, { list, failed: !list });
    this.draw();
    if (why) this.say(why);
  }

  async again() {
    this.failed = false;
    this.say('');
    this.draw();
    await this.read();
    (this.part.querySelector('li button') ?? this.part.querySelector('input')).focus();
  }

  /** Changes the list in the database, and shows it as it is then. `done` makes a sentence of the answer. Fails if the database did not answer. */
  async change(act, done) {
    let words;
    try {
      words = done(await act());
    } catch (error) {
      if (!refused(error)) throw error;
      console.error(error);
    }
    await this.read();
    // If the list can be read, the rules are not old. Then it was no longer as shown here: someone was made an owner in Firebase, for example.
    this.say(words ?? (this.failed ? OLD_RULES : 'Firebase did not allow this. The list shows how it is now.'));
  }

  async add(input) {
    if (this.busy) return undefined;
    const typed = input.value, email = addressIn(typed);
    if (!email) return this.say('Type one complete email address, such as ann@example.com.');
    this.busy = true;
    this.part.setAttribute('aria-busy', 'true');
    try {
      await this.change(() => account.addGuest(email), isNew => {
        if (input.value === typed) input.value = '';
        return isNew ? `${email} can open the site now. The site sends no email, so tell them yourself.` : `${email} is on the guest list already.`;
      });
    } catch (error) {
      console.error(error);
      this.say(account.problem(error));
    }
    this.busy = false;
    this.part.removeAttribute('aria-busy');
    this.rows.find(li => li.dataset.guest === email)?.classList.add('fresh');
    return undefined;
  }

  async remove(row) {
    const email = row.dataset.guest, at = this.rows.indexOf(row), who = `<b>${shown(email)}</b>`;
    let failed = false;
    this.say('');
    const gone = await askTwice({
      title: 'Remove this guest?',
      first: `<p>${who} will not be able to open the site any more. If they have it open, it closes within 5 minutes.</p><p>Their favorites stay saved, in case you add them again.</p>`,
      last: `To remove ${who}, type`,
      words: 'I confirm Removal',
      keep: 'Keep this guest',
      go: 'Remove',
      doing: 'Removing…',
      act: begin => begin() && this.change(() => account.removeGuest(email), () => `${email} cannot open the site any more.`),
      problem: error => {
        failed = true;
        return account.problem(error);
      },
      tell: words => this.say(words),
    });
    if (failed && !gone) {          // only the answer can have got lost
      await this.read();
      if (this.list && !this.list.some(g => g.email === email)) this.say(`${email} cannot open the site any more.`);
    }
    // the list was drawn again meanwhile. The keyboard goes on with the same guest, or with the next one
    const from = gone ? Math.min(at, this.rows.length - 1) : Math.max(0, this.rows.findIndex(li => li.dataset.guest === email));
    (this.rows.slice(from).concat(this.rows).map(li => li.querySelector('button')).find(Boolean) ?? this.part.querySelector('input')).focus();
  }

  get rows() {
    return [...this.part.querySelectorAll('li')];
  }
}
