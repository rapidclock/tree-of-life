// The timeline on the right: oldest at the bottom, today at the top. Dragging, clicking or scrolling on it moves the whole map through time.

import { clamp, mix } from './camera.js';
import { ago, EXTINCTIONS, PERIODS, periodAt, placeOf, ringOf, short } from './scale.js';

const DATES = 22;
const STEPS = [1000, 500, 100, 50, 10, 5, 1, .5, .1, .05];
const EARLIEST = .05;               // life starts here, so there is nothing to show before it

const years = age => (age <= 0 ? 'Today' : age >= 1 ? (+age.toFixed(1)).toLocaleString('en-US') : String(+age.toFixed(2)));

export class Timeline {
  /** change(place, speed): called when the time should move to `place`. held(on): a finger or the mouse is on the timeline, or has left it. */
  constructor(element, scale, change, held = () => {}) {
    Object.assign(this, { element, scale, change, held, place: 1, low: 0, height: 1, drawn: '' });
    element.innerHTML = `<div class="fill"></div>${PERIODS.map(([name, , about]) => `<span class="period" title="${about}">${name}</span><i class="border"></i>`).join('')}`
      + `${EXTINCTIONS.map(([age, name]) => `<i class="extinction" title="Mass extinction, ${short(age)} years ago: ${name}"></i>`).join('')}${'<span class="date"></span>'.repeat(DATES)}<div class="knob"><b class="today">Today</b></div>`;
    const all = selector => [...element.querySelectorAll(selector)];
    [this.fill] = all('.fill');
    [this.knob] = all('.knob');
    this.bubble = this.knob.firstChild;
    this.periods = all('.period');
    this.borders = all('.border');
    this.extinctions = all('.extinction');
    this.dates = all('.date');
    this.listen();
  }

  /* `low` is the place at the lower end. When the map is zoomed in, the timeline covers the part of time that is on the screen. */

  share(place) {
    return this.low > .02 ? (ringOf(place) - ringOf(this.low)) / (1 - ringOf(this.low)) : (place - this.low) / (1 - this.low);
  }

  placeAt(share) {
    return this.low > .02 ? placeOf(mix(ringOf(this.low), 1, share)) : mix(this.low, 1, share);
  }

  set(place, speed) {
    this.place = place > .9965 ? 1 : clamp(place, EARLIEST, 1);
    this.change(this.place, speed);
  }

  /** now: the moment that the map shows. low: the moment at the lower edge of the map. */
  draw(now, low) {
    const goal = low < .02 ? 0 : low;
    this.low += (goal - this.low) * .14;
    if (Math.abs(this.low - goal) < .0004) this.low = goal;
    const h = this.height, y = (1 - clamp(this.share(now))) * h, age = this.scale.age(now), past = now < .9985;
    this.knob.style.transform = `translateY(${y.toFixed(1)}px)`;
    this.fill.style.transform = `scaleY(${clamp(1 - y / h).toFixed(4)})`;
    const text = past ? short(age) : 'Today';
    if (this.bubble.textContent !== text) {
      this.bubble.textContent = text;
      this.bubble.className = past ? '' : 'today';             // only shown on phones
    }
    const period = periodAt(past ? age : 0)[0];
    if (period !== this.period) {
      this.period = period;
      for (const e of this.periods) e.classList.toggle('on', e.textContent === period);
      this.element.setAttribute('aria-valuetext', past ? `${ago(age)}, ${period}` : 'Today');
    }
    const key = `${this.low.toFixed(4)} ${h}`;
    if (key !== this.drawn) {
      this.drawn = key;
      this.scaleMarks();
    }
  }

  scaleMarks() {
    const h = this.height, oldest = this.scale.age(this.low), at = age => (1 - this.share(this.scale.place(Math.min(age, PERIODS[0][1])))) * h;
    const put = (e, y, on) => {
      e.style.transform = `translateY(${y.toFixed(1)}px)`;
      e.style.visibility = on ? '' : 'hidden';
    };
    PERIODS.forEach(([, start], i) => {
      const y = at(start), from = Math.min(h, y), to = Math.max(0, at(PERIODS[i + 1]?.[1] ?? 0));
      put(this.periods[i], (from + to) / 2, from - to > 13);
      put(this.borders[i], y, y >= -1 && y <= h + 1);
    });
    EXTINCTIONS.forEach(([age], i) => put(this.extinctions[i], at(age), at(age) >= -1 && at(age) <= h + 1));
    const used = [];
    let n = 0;
    const add = (age, room) => {
      const y = at(age);
      if (n >= DATES || y < -1 || y > h + 1 || used.some(u => Math.abs(u - y) < room)) return;
      used.push(y);
      this.dates[n].textContent = years(age);
      put(this.dates[n++], y, true);
    };
    add(0, 16);
    for (const [, start] of PERIODS) add(start, 17);
    for (const step of STEPS) if (oldest / step < 90) for (let age = step; age <= oldest; age += step) add(age, 30);
    for (; n < DATES; n++) this.dates[n].style.visibility = 'hidden';
  }

  listen() {
    const { element } = this;
    let drag = null;
    const at = y => {
      const box = element.getBoundingClientRect();
      return this.placeAt(clamp(1 - (y - box.top) / box.height));
    };
    element.addEventListener('pointerdown', e => {
      if (e.button) return;
      e.preventDefault();
      element.focus({ preventScroll: true });
      element.setPointerCapture(e.pointerId);
      drag = { from: e.clientY, moved: false };
      this.held(true);
    });
    element.addEventListener('pointermove', e => {
      if (!drag || (!drag.moved && Math.abs(e.clientY - drag.from) <= 3)) return;
      drag.moved = true;
      this.set(at(e.clientY), 18);
    });
    element.addEventListener('pointerup', e => {
      if (drag && !drag.moved) this.set(at(e.clientY), 3.2);
      drag = null;
      this.held(false);
    });
    element.addEventListener('pointercancel', () => {
      drag = null;
      this.held(false);
    });
    element.addEventListener('keydown', e => {
      const step = { ArrowUp: .01, ArrowDown: -.01, PageUp: .08, PageDown: -.08 }[e.key];
      if (step) this.set(this.placeAt(clamp(this.share(this.place) + step)), 12);
      else if (e.key === 'Home') this.set(this.low, 4);
      else if (e.key === 'End') this.set(1, 4);
      else return;
      e.preventDefault();
    });
  }

  /** Scrolling moves time the way the page would move: with natural scrolling, pushing up brings older times. */
  scroll(event) {
    const natural = event.webkitDirectionInvertedFromDevice ?? /Mac|iP(hone|ad)/.test(navigator.platform), t = performance.now();
    const pixels = clamp(event.deltaY * (event.deltaMode ? 16 : 1), -80, 80) * .6 * (natural ? 1 : -1);
    const from = this.last && t - this.last.t < 260 ? this.last.share : this.share(this.place), share = clamp(from + pixels / this.height);
    this.last = { share, t };
    this.set(this.placeAt(share), 14);
  }
}
