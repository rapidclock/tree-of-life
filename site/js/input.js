// Mouse, trackpad, touch and keyboard. One rule for each gesture: dragging moves the map, scrolling and pinching zoom it,
// and scrolling over the timeline moves through time.

import { clamp, mix } from './camera.js';

const slack = e => ({ touch: 9, pen: 7 }[e.pointerType] || 5);         // a pointer that moves less than this many pixels is a click
const TWICE = 320;                  // milliseconds between the taps of a double tap
const SCROLLS = '#panel, #answers, #trail, #about, #account, #trace, #picker, #favorites, #tour, #tours, #settings, #delete-box';

export class Input {
  /** app: camera, timeline and so on. does: { open(number), pick(x, y, near), hover(p), changed(), learned(what) } */
  constructor(app, stage, does) {
    Object.assign(this, { app, stage, does, pointers: new Map(), drag: null, moved: 0, pinch: 0, speed: [0, 0], glide: null, at: null, moves: false });
    this.listenToPointer();
    this.listenToWheel();
    this.listenToKeys();
  }

  stop() {
    this.speed = [0, 0];
    this.glide = null;
  }

  /** Zooms smoothly by a factor, towards a point of the screen. */
  zoom(factor, x, y) {
    if (x === undefined) [x, y] = this.app.eye.middle();
    this.glide = { left: Math.log(factor), x, y };
  }

  /** Goes on with movements that are not finished. */
  step(seconds) {
    const { glide, speed } = this;
    if (glide) {
      const part = glide.left * (1 - Math.exp(-seconds * 9));
      glide.left -= part;
      this.app.zoom(Math.exp(part), glide.x, glide.y);
      if (Math.abs(glide.left) < .004) this.glide = null;
      this.does.changed();
    }
    if (!this.drag && Math.abs(speed[0]) + Math.abs(speed[1]) > 6) {
      this.app.pan(speed[0] * seconds, speed[1] * seconds);
      this.speed = speed.map(v => v * Math.exp(-seconds * 5));
      this.does.changed();
    }
  }

  listenToPointer() {
    const { app, stage, does, pointers } = this;
    let tap = null, touched = -9999;                    // the last tap: { time, x, y, opened }, and when a finger was last there
    const again = e => e.pointerType === 'touch' && tap && e.timeStamp - tap.time < TWICE && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 40;
    stage.addEventListener('pointerdown', e => {
      if (e.button || (again(e) && tap.opened)) return;         // the first tap has opened something, and the second one must not disturb that
      stage.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      app.halt();
      this.stop();
      if (pointers.size === 1) {
        this.drag = { x: e.clientX, y: e.clientY, from: [e.clientX, e.clientY], time: performance.now(), label: e.target.closest('.label, .vlabel')?.label, vx: 0, vy: 0 };
        this.moved = 0;
      } else {
        this.moved = 99;
        const [a, b] = [...pointers.values()];
        this.pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
      }
    });
    stage.addEventListener('pointermove', e => {
      this.at = [e.clientX, e.clientY];
      this.moves = true;
      const before = pointers.get(e.pointerId), { drag } = this;
      if (!before) return;
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()], apart = Math.hypot(a[0] - b[0], a[1] - b[1]);
        app.pan((e.clientX - before[0]) / 2, (e.clientY - before[1]) / 2);
        if (this.pinch) app.zoom(apart / this.pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        this.pinch = apart;
        does.learned('zoom');
        does.changed();
        return;
      }
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y, now = performance.now(), ms = Math.max(1, now - drag.time);
      this.moved = Math.max(this.moved, Math.hypot(e.clientX - drag.from[0], e.clientY - drag.from[1]));
      Object.assign(drag, { x: e.clientX, y: e.clientY, time: now });
      if (this.moved < slack(e)) return;
      stage.classList.add('dragging');
      app.pan(dx, dy);
      drag.vx = mix(drag.vx, dx / ms * 1000, .4);
      drag.vy = mix(drag.vy, dy / ms * 1000, .4);
      does.hover(-1);
      does.learned('move');
      does.changed();
    });
    const up = e => {
      if (!pointers.delete(e.pointerId)) return;
      if (e.pointerType === 'touch') touched = e.timeStamp;
      this.pinch = 0;
      stage.classList.remove('dragging');
      if (pointers.size) {
        const [[x, y]] = pointers.values();
        this.drag = { x, y, from: [x, y], time: performance.now(), vx: 0, vy: 0 };
        return;
      }
      const { drag } = this;
      this.drag = null;
      if (!drag || e.type === 'pointercancel') return;
      if (this.moved >= slack(e)) {
        if (performance.now() - drag.time < 60 && !app.camera.calm) this.speed = [drag.vx, drag.vy].map(v => clamp(v, -2600, 2600));
        return;
      }
      if (app.viruses?.on) {
        const { clientX: x, clientY: y } = e, hit = (!again(e) || tap.opened) && app.viruses.click(x, y, drag.label, e.pointerType === 'touch');
        if (!hit && again(e)) this.zoom(2.6, x, y);
        tap = hit || !again(e) ? { time: e.timeStamp, x, y, opened: !!hit } : null;
        return;
      }
      const { clientX: x, clientY: y } = e, finger = e.pointerType === 'touch', p = drag.label ? -1 : does.pick(x, y, finger ? 22 : 12), opens = drag.label ? drag.label.number : p > 0 ? app.tree.number[p] : -1;
      if (opens < 0 && again(e)) {
        this.zoom(2.6, x, y);
        tap = null;
        return;
      }
      tap = { time: e.timeStamp, x, y, opened: opens >= 0 };
      if (drag.label?.change) app.changes.open(drag.label.change);
      else if (opens >= 0) does.open(opens);
    };
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    stage.addEventListener('pointerleave', () => {
      this.at = null;
      does.hover(-1);
    });
    stage.addEventListener('dblclick', e => {
      if (e.timeStamp - touched > 900 && !e.target.closest('.label, .vlabel') && (app.viruses?.on ? !app.viruses.at(e.clientX, e.clientY) : does.pick(e.clientX, e.clientY, 12) < 0)) this.zoom(2.6, e.clientX, e.clientY);
    });
  }

  listenToWheel() {
    const { app, does } = this;
    addEventListener('wheel', e => {
      const over = e.target.closest ? e.target : document.body;
      if (over.closest(SCROLLS)) return;
      const facts = over.closest('#facts, #vcard');
      if (facts && facts.scrollHeight > facts.clientHeight + 1 && !facts.classList.contains('small')) return;
      e.preventDefault();
      if (!app.ready || app.cover) return;
      if (over.closest('#timeline')) return app.timeline.scroll(e);
      const pixels = clamp(e.deltaY * (e.deltaMode ? 16 : 1), -160, 160);
      this.stop();
      app.zoom(Math.exp(-pixels * (e.ctrlKey ? .012 : .0042)), e.clientX, e.clientY);
      does.learned('zoom');
      does.changed();
    }, { passive: false });

    // pinching on a trackpad in Safari
    let scale = 1;
    addEventListener('gesturestart', e => {
      e.preventDefault();
      scale = 1;
    });
    addEventListener('gesturechange', e => {
      e.preventDefault();
      if (!app.ready || app.cover || this.pointers.size > 1 || e.target.closest?.(SCROLLS)) return;
      app.zoom(e.scale / scale, e.clientX || app.camera.width / 2, e.clientY || app.camera.height / 2);
      scale = e.scale;
      does.changed();
    });
  }

  listenToKeys() {
    const { app, stage, does } = this, step = 70;
    stage.addEventListener('keydown', e => {
      const move = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      if (app.cover) return;
      if (move) {
        this.stop();
        app.halt();
        app.pan(...move);
        does.changed();
      } else if (e.key === '+' || e.key === '=') this.zoom(1.6);
      else if (e.key === '-') this.zoom(1 / 1.6);
      else return;
      e.preventDefault();
    });
  }
}
