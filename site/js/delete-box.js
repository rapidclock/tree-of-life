// The box that asks twice before something is deleted: first it says what is lost, then a sentence has to be typed. Nobody gets through it by accident.

import { escape } from './words.js';

const LONG = 20000;                 // milliseconds until the box says that something is slow
const plain = words => words.trim().replace(/\s+/g, ' ').toLowerCase();

/** Calls `then` when someone is back on this page for five seconds: some phones never tell that Google's window was closed. Returns what ends the waiting. */
export function whenBack(then) {
  let timer;
  const look = () => {
    clearTimeout(timer);
    if (!document.hidden) timer = setTimeout(then, 5000);
  };
  document.addEventListener('visibilitychange', look);
  return () => {
    document.removeEventListener('visibilitychange', look);
    clearTimeout(timer);
  };
}

/** Opens the box. The promise tells if it was done: false if they kept it.
 *  title, first: the first step, `first` in HTML. last: what the sentence `words` has to be typed for, in HTML. keep, go, doing: the two buttons, and what it says meanwhile.
 *  act(begin): does it. It is called straight from the click, because Google's window may have to open for it. Right before it deletes anything it calls begin(),
 *  which is false if they have decided to keep it meanwhile. If it fails, the box says problem(error), and they can try again.
 *  tell(words): says that on the page instead, if the box is closed already. */
export function askTwice({ title, first, last, words, keep, go, doing, act, problem, tell }) {
  const box = document.querySelector('#delete-box'), mine = box.mine = {}, kept = `<button type="button" class="main" data-box="keep">${escape(keep)}</button>`;
  let state = 'free', done = false, tries = 0, started = false;
  box.innerHTML = `<div><h2 id="delete-first">${escape(title)}</h2>${first}<div class="ends">${kept}<button type="button" data-box="next">Continue</button></div></div>
    <div tabindex="-1" hidden><h2 id="delete-last">Last step</h2>
      <label for="delete-words">${last} <strong>${escape(words)}</strong></label>
      <input id="delete-words" type="text" autocomplete="off" autocapitalize="off" spellcheck="false">
      <p class="says" role="status"></p>
      <div class="ends">${kept}<button type="button" class="danger" data-box="delete" disabled>${escape(go)}</button></div></div>`;
  const [one, two] = box.children, input = two.querySelector('input'), now = two.querySelector('.danger');
  const typed = () => plain(input.value) === plain(words), isMine = () => box.open && box.mine === mine;
  const say = words => (isMine() ? (two.querySelector('.says').textContent = words) : tell(words));
  /** 'asking': Google's window is open, and they can still keep it. 'again': it may be closed, so they can also ask for it again. 'deleting': there is no way back. */
  const be = next => {
    state = next;
    input.disabled = state !== 'free';
    now.disabled = state === 'asking' || state === 'deleting' || !typed();
    two.querySelector('.main').disabled = state === 'deleting';
    if (now.disabled && state !== 'free') two.focus();            // the button that had the focus is off now, and keys would go to the page
  };

  async function run() {
    const turn = ++tries, stop = whenBack(() => be('again'));
    let begun = false;
    const begin = () => {
      begun = turn === tries && isMine();
      if (!begun) return false;
      started = true;
      stop();
      be('deleting');
      say(doing);
      return true;
    };
    const going = act(begin);                     // before anything else, or the browser blocks Google's window
    if (!begun) {
      be('asking');
      say('Google wants you to sign in once more first, in its own window.');
    }
    const late = setTimeout(() => {
      if (begun) say('Still waiting. Check your connection.');
      else if (turn === tries && isMine()) say('Still waiting for you to sign in, in Google’s window.');
    }, LONG);
    try {
      await going;
      if (!begun) return;
      done = true;
      if (isMine()) box.close();
    } catch (error) {
      console.error(error);
      if (turn !== tries) return;                 // they have tried again, which gives up the window from before
      be('free');
      say(problem(error) || (started ? 'It stopped halfway. Try again to finish it.' : 'Nothing was deleted.'));
      if (isMine()) now.focus();
    } finally {
      clearTimeout(late);
      stop();
    }
  }

  box.onclick = e => {
    const answer = e.target.closest('[data-box]')?.dataset.box;
    if (answer === 'keep') box.close();
    if (answer === 'next') {
      one.hidden = true;
      two.hidden = false;
      box.setAttribute('aria-labelledby', 'delete-last');
      input.focus();
    }
    if (answer === 'delete' && typed()) run();
  };
  // the second click of a double click on “Continue” must not take the keyboard away from the line to type in
  box.onmousedown = e => {
    if (e.detail > 1 && !e.target.closest('button, input')) e.preventDefault();
  };
  input.oninput = () => be(state);
  // the Escape key does not close it while it deletes. Some browsers send `cancel` only the first time, so the key itself is stopped too
  box.oncancel = box.onkeydown = e => {
    if (state === 'deleting' && (e.type === 'cancel' || e.key === 'Escape')) e.preventDefault();
  };
  box.setAttribute('aria-labelledby', 'delete-first');
  box.showModal();
  one.querySelector('.main').focus();
  return new Promise(answer => {
    box.onclose = () => answer(done);
  });
}
