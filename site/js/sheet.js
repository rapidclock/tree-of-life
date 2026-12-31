// On a phone, the page of an organism and the trace are sheets. They come up halfway, so that the map stays in view, and a finger pulls them up
// to the top or down again. On wider screens they stand beside the map, and nothing here happens.

import { clamp } from './camera.js';
import { slim } from './screen.js';

export const HALF = .46;            // where a sheet ends when it is halfway up, as a part of the height. The same as --half in css/phone.css
const SLACK = 4;                    // pixels before it is clear where a finger is going
const FLING = .45;                  // pixels in a millisecond: faster than this, a sheet goes where it was thrown
const SWIPE = 40;                   // pixels to the side for the next picture

export class Sheet {
  /** does: { shut(), swipe(target, by) }. `shut` is called when the sheet is pulled all the way down. `swipe` says if it did something. */
  constructor(panel, does) {
    Object.assign(this, { panel, does, hold: null });
    panel.addEventListener('touchstart', e => this.start(e), { passive: true });
    panel.addEventListener('touchmove', e => this.move(e), { passive: false });
    panel.addEventListener('touchend', e => this.end(e));
    panel.addEventListener('touchcancel', () => this.settle(this.isTall));
    panel.addEventListener('click', e => e.target.closest('[data-grab]') && this.settle(!this.isTall));
  }

  get isTall() {
    return this.panel.classList.contains('tall');
  }

  /** Moves to the top of the screen, or back to halfway. */
  settle(tall) {
    const { panel } = this;
    this.hold = null;
    panel.classList.remove('held');
    panel.classList.toggle('tall', tall);
    panel.style.top = '';
  }

  start(e) {
    if (!slim.matches || e.touches.length > 1) {
      if (this.hold) this.settle(this.isTall);
      return;
    }
    const { clientX: x, clientY: y } = e.touches[0], { panel } = this;
    this.hold = { x, y, top: panel.getBoundingClientRect().top, scrolled: panel.scrollTop, target: e.target, grab: !!e.target.closest('[data-grab]'), what: '', last: y, at: e.timeStamp, speed: 0 };
  }

  move(e) {
    const { hold, panel } = this;
    if (!hold || hold.what === 'read') return;
    const { clientX, clientY } = e.touches[0], dx = clientX - hold.x, dy = clientY - hold.y;
    if (!hold.what) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SLACK) return;
      if (Math.abs(dx) > Math.abs(dy)) hold.what = hold.target.closest('.shots') ? 'swipe' : 'read';
      // reading comes first: the sheet moves only if there is nothing to scroll in that direction, or if it is not all the way up yet
      else hold.what = hold.grab || (dy < 0 ? !this.isTall : hold.scrolled <= 0) ? 'sheet' : 'read';
      if (hold.what === 'read') return;
      if (hold.what === 'sheet') panel.classList.add('held');
    }
    if (e.cancelable) e.preventDefault();
    if (hold.what !== 'sheet') return;
    const top = hold.top + dy, highest = this.highest(), ms = Math.max(1, e.timeStamp - hold.at);
    hold.speed += ((clientY - hold.last) / ms - hold.speed) * .5;
    Object.assign(hold, { last: clientY, at: e.timeStamp });
    panel.style.top = `${clamp(top, highest, innerHeight)}px`;
    if (!hold.grab) panel.scrollTop = Math.max(0, highest - top);             // the finger goes on after the sheet has arrived, so the text moves
  }

  end(e) {
    const { hold, panel, does } = this;
    if (!hold) return;
    const { clientX, clientY } = e.changedTouches[0], dx = clientX - hold.x;
    this.hold = null;
    if (hold.what === 'swipe' && Math.abs(dx) > SWIPE) does.swipe?.(hold.target, dx < 0 ? 1 : -1);
    if (hold.what !== 'sheet') return;
    e.preventDefault();                                                       // or the button under the finger is pressed too
    const top = hold.top + clientY - hold.y, speed = e.timeStamp - hold.at > 80 ? 0 : hold.speed, highest = this.highest(), half = innerHeight * HALF, low = innerHeight * .74;
    if (speed < -FLING || (Math.abs(speed) <= FLING && top < (highest + half) / 2)) return this.settle(true);
    if (top < (speed > FLING ? half * .92 : low)) return this.settle(false);
    const away = `${Math.round(innerHeight)}px`;
    panel.classList.remove('held');
    panel.style.top = away;
    setTimeout(() => {
      if (panel.style.top !== away) return;                                   // something else was opened meanwhile
      this.settle(false);
      does.shut();
    }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200);
    return undefined;
  }

  /** The upper edge of a sheet that is all the way up: just below the search. */
  highest() {
    return document.querySelector('header').getBoundingClientRect().bottom;
  }
}
