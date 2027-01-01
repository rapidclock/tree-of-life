// The guest list on the owner's account card: who can open the site, a box to add someone, and a button to remove someone.
// This only asks the database. What the owner may do, and that nobody else may, is decided by firestore.rules on Google's side.

import * as account from './account.js';
import { escape, number } from './words.js';

/** The address in what someone typed or pasted, as the guest list keeps it. Empty if there is none, or more than one. Mail programs copy "Ann Example <ann@example.com>",
 *  sometimes with characters that nobody can see. */
export function addressIn(typed) {
  const seen = typed.replace(/\p{Cf}/gu, ''), address = (/^[^<>]*<([^<>]*)>\s*$/.exec(seen)?.[1] ?? seen).trim().toLowerCase();
  return /^[\w.!#$%&'*+=?^`{|}~-]+@[a-z\d-]+(\.[a-z\d-]+)+$/.test(address) ? address : '';
}

const trouble = error => (error.code === 'permission-denied' ? 'Firebase did not allow this. Its rules are probably older than this page: paste the newest ones there, under Firestore > Rules.' : account.problem(error));

export class GuestList {
  /** `person`: the owner who is signed in. They are on the list too, but it does not show them. */
  constructor(person) {
    Object.assign(this, { me: person.email.toLowerCase(), list: null, failed: false, asking: '', busy: false, turn: 0 });
  }

  /** Fills its part of the card, and reads the list again, because it can also change on another device or in Firebase. */
  open(part) {
    Object.assign(this, { part, asking: '' });
    part.innerHTML = `<h3>Guest list <small></small></h3>
      <p>Besides you, these people can open the site.</p>
      <form novalidate><label class="hidden-text" for="new-guest">Email address of their Google account</label><input id="new-guest" type="email" maxlength="254" placeholder="Email of their Google account" autocomplete="off"><button type="submit">Add</button></form>
      <p class="told" role="status"></p>
      <ul></ul>
      <p class="dim">If someone cannot get in, the opening page shows them which address they signed in with. Add exactly that one.</p>`;
    part.onsubmit = e => {
      e.preventDefault();
      this.add(part.querySelector('input'));
    };
    part.onclick = e => {
      const button = e.target.closest('[data-do]');
      if (button) this.press(button.dataset.do, button.closest('li'));
    };
    this.draw();
    this.read();
  }

  say(words) {
    this.part.querySelector('.told').textContent = words;
  }

  draw() {
    const { part, list, failed, asking, me } = this, guests = list?.filter(g => g.email !== me);
    const row = ({ email, owner }) => {
      const at = escape(email), shown = at.replace('@', '<wbr>@');          // a long one breaks there first
      if (owner) return `<li><span>${shown}</span><small>Owner</small></li>`;
      if (email === asking) return `<li data-guest="${at}" class="asking"><span>Remove ${shown}?</span><button type="button" data-do="remove">Yes, remove</button><button type="button" data-do="keep">Keep</button></li>`;
      return `<li data-guest="${at}"><span>${shown}</span><button type="button" class="plain" data-do="ask" aria-label="Remove ${at}">Remove</button></li>`;
    };
    part.querySelector('h3 small').textContent = guests?.length ? number(guests.length) : '';
    part.querySelector('ul').innerHTML = guests ? guests.map(row).join('') || '<li class="dim">Nobody yet.</li>' : failed ? '<li><span>The list did not load.</span><button type="button" class="plain" data-do="again">Try again</button></li>' : '<li class="dim">One moment…</li>';
  }

  async read() {
    const turn = ++this.turn;
    let list = null, why = '';
    try {
      list = await account.readGuests();
    } catch (error) {
      console.error(error);
      why = trouble(error);
    }
    if (turn !== this.turn) return;             // the list was changed meanwhile, and is being read again
    Object.assign(this, { list, failed: !list });
    this.draw();
    if (why) this.say(why);
  }

  /** Changes the list in the database, and shows it as it is then. `done` makes a sentence of the answer. */
  async change(act, done) {
    if (this.busy) return;
    this.busy = true;
    this.part.setAttribute('aria-busy', 'true');
    let words;
    try {
      words = done(await act());
      this.asking = '';
      await this.read();
    } catch (error) {
      console.error(error);
      words = trouble(error);
      if (error.code === 'permission-denied') {
        // If the list can be read, the rules are not old. Then it is no longer as shown here: someone was made an owner in Firebase, for example.
        this.asking = '';
        await this.read();
        if (!this.failed) words = 'Firebase did not allow this. The list shows how it is now.';
      }
    }
    this.busy = false;
    this.part.removeAttribute('aria-busy');
    this.say(words);
  }

  async add(input) {
    const typed = input.value, email = addressIn(typed);
    if (!email) return this.say('Type one complete email address, such as ann@example.com.');
    await this.change(() => account.addGuest(email), isNew => {
      if (input.value === typed) input.value = '';
      return isNew ? `${email} can open the site now. The site sends no email, so tell them yourself.` : `${email} is on the guest list already.`;
    });
    this.rowOf(email)?.scrollIntoView({ block: 'nearest' });
    return undefined;
  }

  async press(what, row) {
    if (this.busy) return undefined;
    this.say('');
    const email = row.dataset.guest, at = [...row.parentElement.children].indexOf(row);
    if (what === 'again') {
      this.failed = false;
      this.draw();
      await this.read();
    } else if (what === 'remove') await this.change(() => account.removeGuest(email), () => `${email} cannot open the site any more. If they have it open now, it closes within 5 minutes.`);
    else {
      this.asking = what === 'ask' ? email : '';
      this.draw();
      this.rowOf(email).scrollIntoView({ block: 'nearest' });
    }
    // The button that was pressed is gone. The keyboard goes on with the one that is there now, unless someone is typing already.
    // After "Remove" that is "Keep", so that holding the Enter key down does not answer the question.
    const rows = this.part.querySelectorAll('li'), next = rows[Math.min(at, rows.length - 1)];
    if (!this.part.querySelector('input:focus')) (next.querySelector('[data-do=keep]') ?? next.querySelector('button') ?? this.part.parentElement).focus();
    return undefined;
  }

  rowOf(email) {
    return [...this.part.querySelectorAll('li')].find(li => li.dataset.guest === email);
  }
}
