// Puts the page together: loads the data, reacts to clicks, and draws every frame.

import { aboutPage } from './about.js';
import { changeFavorites, problem, readFavorites } from './account.js';
import { Alike } from './alike.js';
import { text } from './bytes.js';
import { Camera, clamp, mix, smooth, TURN } from './camera.js';
import { Cards } from './cards.js';
import { Changes } from './changes.js';
import { Dna } from './dna.js';
import { AccountCard, Door, SETTINGS } from './door.js';
import { Facts } from './facts.js';
import { FavoritesCard } from './favorites-card.js';
import { Finder } from './finder.js';
import { GenomeMap } from './genome-map.js';
import { makePainter } from './gl.js';
import { Input } from './input.js';
import { Labels } from './labels.js';
import { Landmarks } from './landmarks.js';
import { Page } from './page.js';
import { read } from './read.js';
import { ago, periodAt, placeOf, ringOf } from './scale.js';
import { FADE, Scene } from './scene.js';
import { low, slim, touch, watchKeyboard } from './screen.js';
import { FOUND, NameSearch, words } from './search.js';
import { Settings } from './settings.js';
import { HALF, Sheet } from './sheet.js';
import { Sky } from './sky.js';
import { Studies } from './studies.js';
import { Timeline } from './timeline.js';
import { Guide } from './tour-card.js';
import { TimeTree } from './timetree.js';
import { meetings } from './trace.js';
import { Tracer } from './trace-card.js';
import { sourceId, TreeData } from './tree-data.js';
import { VIRUS } from './virus/data.js';
import { VirusSide } from './virus/side.js';
import { grouped, Names } from './words.js';

const $ = selector => document.querySelector(selector), body = document.body;
const TODAY = 1.0002;               // a little more than 1, so that nothing at the rim is cut off
/** How bright the rest of the tree is while some lines are lit: to show how they are related, in other stops of a tour, and in stops about all of it. Then, around what was opened. */
const REST = { related: .07, lit: .25, bright: .5, open: .35 };
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** What every part of the page can see. Points are rows in the tree data, -1 is none. */
const app = {
  ready: false,
  cover: true,                      // the opening page
  locked: true,                     // until someone on the guest list has signed in
  now: TODAY, goal: TODAY, speed: 5, pace: 0,         // the moment shown, where it goes, how fast it may go, and how fast it goes
  open: 0, openRim: 1,              // the group that was opened, and the size of the map for it
  here: -1,                         // the group that the screen shows
  selected: -1, hovered: -1,
  subject: 0,                       // what was opened, a group or an organism. The rest of the tree steps back for it, until its page is closed. 0 is none
  panelOn: false,
  tracing: false, trace: null,      // is the trace open, and what it shows, see trace.js
  touring: false,                   // is a guided tour open, see tour-card.js
  growth: null,                     // how the whole tree gets to another moment by itself: the next stop of a tour, or back to today
  viruses: null,                    // everything about viruses, see virus/side.js
  /** Does the screen show the whole tree as it was at an earlier moment? */
  get grown() {
    return this.now < .9995 && this.camera.sight.whole > .5;
  },
  /** The points whose lines are lit. An open group has its own light, but from so far away that it looks like one line, it is lit like one. */
  get marked() {
    const { subject } = this;
    return this.hosting ? this.hosting.points : this.touring ? this.guide.lit : this.tracing ? this.tracer.picks : this.selected > 0 ? [this.selected] : subject && this.scene.isLine(subject) ? [subject] : [];
  },
  /** Where traced lines meet, or the split that the tour tells about. */
  get meetings() {
    return this.hosting ? this.hosting.meetings : this.touring ? this.guide.parting : this.tracing && this.trace ? meetings(this.trace).map(j => j.p) : [];
  },
  /** Where all the marked lines meet, if the map shows how what is marked is related. Otherwise -1. */
  get relation() {
    return this.hosting ? this.hosting.relation : this.touring ? this.guide.relation : this.tracing && this.trace ? this.trace.p : -1;
  },
  /** The buttons that go with a point: trace it, save it. Clicks on them are handled wherever they are shown. */
  actions: p => app.cards.actions(p),
  /** Width of what covers the right side of the map. */
  get side() {
    const w = innerWidth;
    if (slim.matches) return this.tracing || this.panelOn || this.touring ? 0 : 40;
    if (low.matches) return this.tracing ? Math.min(470, w * .56) + 20 : this.panelOn ? Math.min(408, w * .48) + 20 : this.touring && !this.guide.throughTime ? 8 : 164;
    return this.tracing ? 502 : this.panelOn ? 440 : this.hosting || (this.touring && !this.guide.throughTime) ? 24 : 176;
  },
  /** Zooms in on what is under the pointer. In the past, that is the closest branch, which can be anywhere between the top and the foot of the tree. */
  zoom(factor, x, y) {
    if (this.viruses.on) return this.viruses.sky.zoom(factor, x, y);
    const { camera, scene, ring, aim } = this, now = performance.now();
    if (now - aim.time > 400 || Math.hypot(x - aim.x, y - aim.y) > 24) {
      const past = camera.pose.lean && [60, 200, 900, 5000].map(near => () => scene.nearest(x, y, near, ring)).reduce((found, look) => (found?.p > 0 ? found : look()), null);
      Object.assign(aim, { x, y }, past || { p: -1, ring: 1 });
    }
    aim.time = now;
    return camera.zoom(factor, x, y, Math.min(camera.moment, aim.ring), aim.p > 0 && aim.ring <= ring ? () => scene.groundAt(aim.p, aim.ring) : null);
  },
  /** The organisms in which a virus was found, if the tree shows them. */
  get hosting() {
    return this.viruses.hosting;
  },
  /** The camera that the pointer moves: the one of the tree or of the viruses. */
  get eye() {
    return this.viruses.on ? this.viruses.map.camera : this.camera;
  },
  /** The visitor takes over from a flight. Only the way between the tree and the viruses goes on to its end. */
  halt() {
    if (!this.viruses.crossing) this.eye.flight = null;
  },
  pan(dx, dy) {
    if (!this.viruses.crossing) this.eye.pan(dx, dy);
  },
  aim: { p: -1, ring: 1, x: 0, y: 0, time: -1e4 },    // the branch and the height that a movement zooms in on: the same until it ends
  /** The moment shown, as a ring of the map. 2 when everything until today is there. */
  get ring() {
    return this.now >= .9995 ? 2 : ringOf(this.now);
  },
};

/** What the visitor chose or has learned before. */
const memory = {
  ...(() => {
    try {
      return JSON.parse(localStorage.getItem('tree-of-life')) || {};
    } catch {
      return {};
    }
  })(),
};
function remember(key, value) {
  if (memory[key] === value) return;
  memory[key] = value;
  try {
    localStorage.setItem('tree-of-life', JSON.stringify(memory));
  } catch { /* a private window */ }
}

let painter, sharp = 1, changed = true, relabel = true, choseAt = 0, choseFor = 0, choseRim = 0, labelledAt = 0, view = '', moved = false;

/* ---------- the page around the map ---------- */

function freeSpace() {
  const { clientWidth: w, clientHeight: h } = $('#stage'), box = app.genomeMap?.on && $('#genomes').getBoundingClientRect(), beside = least => (box?.width ? clamp(w - app.side - h + 76, least, box.right + 10) : least);
  if (slim.matches) {
    if (app.cover) return [[0, w, 50, Math.max(h * .5, $('#hero').getBoundingClientRect().top + 100)], [22, 10]];
    if (app.touring) return [[8, w - 8, app.guide.throughTime ? 6 : 48, $('#tour').getBoundingClientRect().top - 10], [24, 24]];
    if (app.hosting) return [[8, w - 8, app.panelOn ? 214 : 262, app.panelOn ? h * HALF - 4 : h - 70], [30, 26]];          // names stand between the virus and the tree
    if (app.panelOn || app.tracing) return [[8, w - 8, 64, h * HALF - 4], [24, 22]];
    return [box?.width ? [8, w - 40, 104, box.top - 8, box.top - 84] : [8, w - 40, 104, h - 128, h - (w < 386 ? 256 : 204)], [28, 30]];
  }
  if (low.matches) {
    if (app.cover) return [[w * .54, w * .985, 56, h - 6], [24, 20]];
    if (app.touring) return [[$('#tour').getBoundingClientRect().right + 12, w - app.side, app.guide.throughTime ? 6 : 48, h - 8], [22, 22]];
    return [[app.panelOn || app.tracing ? 8 : beside(60), w - app.side, app.hosting ? 190 : app.panelOn || app.tracing ? 92 : 58, h - 8], [32, 28]];
  }
  if (app.cover) return [[w * .35, w * .98, 60, h], [42, 34]];
  if (app.touring) {
    const left = $('#tour').getBoundingClientRect().right;
    return app.guide.throughTime ? [[left + 10, w - app.side - Math.min(64, w * .05), 66, h - 14], [14, 46]] : [[left + 20, w - app.side - 10, 66, h - 14], [30, 30]];
  }
  if (app.hosting) return [[app.side > 400 && w < 1240 ? 40 : 84, w - (app.panelOn ? 440 : 24), 186, h - 10], [66, 62]];
  return [[beside(84), w - app.side, 70, h - (app.tracing ? 34 : 6)], [62, 58]];        // above the buttons there is room for the point where traced lines meet, and for its name
}

function layOut(keep = false) {
  const { clientWidth: w, clientHeight: h } = $('#stage');
  app.camera.resize(w, h, ...freeSpace(), keep);
  app.timeline.height = $('#timeline').clientHeight || 1;
  measure();
  app.viruses.layOut(keep);
  changed = true;
}

/** Where names must not go, because a panel or a button is there. */
function measure() {
  const { width: w, height: h } = app.camera, covers = [[0, 0, w, app.touring && (slim.matches || low.matches) ? 0 : low.matches ? 52 : slim.matches ? 58 : 62]];
  if (app.side === 176 && !app.cover) covers.push([w - 128, 60, w, 116]);
  for (const part of ['#hero', '#facts', '#timeline', '#zoom', '#trail', '#panel', '#trace', '#tray', '#tour', '#resume', '#caption', '#badge', '#to-viruses']) {
    const element = $(part), box = element.getBoundingClientRect(), sheet = slim.matches && (part === '#panel' || part === '#trace');
    if (element.hidden || !box.width || getComputedStyle(element).visibility === 'hidden') continue;
    if (part !== '#hero' && app.cover) continue;
    covers.push([box.left - 6, (sheet ? h * HALF : box.top) - 4, box.right + 6, box.bottom + 4]);
  }
  app.labels.covers = covers;
  const trail = $('#trail').getBoundingClientRect();
  app.labels.top = trail.height ? trail.bottom + 8 : 0;
  relabel = true;
}

const say = message => {
  $('#spoken').textContent = message;
};
let toastTimer = 0;
function toast(message, lasts = 7000) {
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    $('#toast').hidden = true;
  }, lasts);
}

/** `keep`: the visitor wants it like this from now on. On a phone the card covers half of the map, so there it always starts small. */
function foldFacts(small, keep = false) {
  const inside = small && $('#group').contains(document.activeElement);
  $('#facts').classList.toggle('small', small);
  if (inside) $('#open-facts').focus({ preventScroll: true });
  $('#open-facts').setAttribute('aria-expanded', !small);
  if (!small) app.here = -1;        // an open card tells more, see `genomes` in cards.js
  if (keep && !slim.matches) remember('facts', !small);
  measure();
}

function learned(what) {
  remember(what, true);
  $('#hint').hidden = !!(memory.zoom && memory.move && memory.time);
}

/* ---------- opening things ---------- */

let asked = 0, loading = 0, following = 0;

/** Something new is asked for. What was asked for before, and is still loading, will not be shown. Returns the number of this turn. */
function next() {
  app.viruses.cancel();
  return ++asked;
}

/** Shows the point with this number. `page`: with its page, also if it is a group. */
async function open(number, { record = true, page = false } = {}) {
  if (!number) return home({ record });
  const turn = next();
  app.guide.cancel();
  loading++;
  body.classList.add('busy');
  let p;
  try {
    p = await app.tree.locate(number);
    await app.tree.open(p);
  } catch {
    if (turn === asked) toast('Part of the tree did not load. Check your connection and try again.');
    return;
  } finally {
    if (!--loading) body.classList.remove('busy');
  }
  if (turn !== asked) return;
  leaveCover();
  app.viruses.leave();
  const { names } = app;
  if (names.isOrganism(p)) showOrganism(p);
  else showGroup(p, page);
  if (record) write(app.names.address(p));
  document.title = `${names.title(p)} · Tree of Life`;
}

/** Shows a group on the map. If a page is open, it stays open and becomes the page of this group. From a guided tour the page always opens. */
function showGroup(p, page = false) {
  const { touring } = app;
  closeTour();
  closeTrace();
  app.selected = -1;
  app.open = app.subject = p;
  if (page || app.panelOn || touring) openPage(p);
  if (slim.matches) foldFacts(true);
  const to = app.camera.viewOf(p);
  app.openRim = to.rim;
  bringIntoTime(p);
  fly(to);
  say(`Showing ${app.names.title(p)}`);
}

function showOrganism(p) {
  closeTour();
  closeTrace();
  app.selected = app.subject = p;
  app.open = 0;
  openPage(p);
  bringIntoTime(p);
  fly(app.camera.viewOf(p));
  say(`Showing ${app.names.title(p)}`);
}

function openPage(p) {
  app.page.show(p);
  openPanel();
}

/** Brings the map back to what the path, the card or the page names, after the visitor has moved away. An open page stays as it is, with the reader's place in it, and so do a trace and a tour. */
function center(number) {
  const { tracing, touring, panelOn, camera } = app, p = pointOf(number);
  if (app.viruses.on || !(tracing || touring || panelOn)) return panelOn && !number ? readGroup(0) : open(number, { record: !p || p !== app.subject });
  next();
  if (!touring) app.guide.cancel();
  const to = p ? camera.viewOf(p) : camera.viewOfAll();
  Object.assign(app, { open: p === app.selected ? 0 : p, openRim: to.rim });
  if (panelOn) app.sheets.page.settle(false);
  if (p) bringIntoTime(p);
  fly(to);
  say(`Showing ${p ? app.names.title(p) : 'the whole tree'}`);
  return undefined;
}

/** What is in the panel now is a page of an organism or of a virus. */
function openPanel() {
  app.sheets.page.settle(false);
  if (app.genomeMap.on) foldFacts(true);
  if (app.panelOn) return;
  app.panelOn = true;
  body.classList.add('panel');
  layOut(true);
}

/** The page of a group that is on the map already. */
function readGroup(p) {
  app.viruses.leave();
  closeTour();
  closeTrace();
  app.selected = -1;
  app.open = app.subject = p;
  openPage(p);
  const to = p ? app.camera.viewOf(p) : app.camera.viewOfAll();
  app.openRim = to.rim;
  fly(to);
  $('#panel .close').focus({ preventScroll: true });
}

/** The map for a trace: the branch in which all its lines meet. */
function showTrace(trace) {
  app.viruses.leave();
  closeTour();
  leaveCover();
  closePanel();
  app.selected = -1;
  app.tracing = true;
  app.trace = trace;
  body.classList.add('tracing');
  $('#open-trace').setAttribute('aria-current', 'true');
  app.sheets.trace.settle(!!trace);            // on a phone the drawing needs the whole height
  layOut(true);
  if (!trace) {
    if (app.camera.isRound) fly(app.camera.viewOfAll());
    return;
  }
  if (app.goal < 1) app.timeline.set(1, 3);
  app.open = trace.p;
  const to = trace.p ? app.camera.viewOf(trace.p) : app.camera.viewOfAll();
  app.openRim = to.rim;
  app.here = -1;
  fly(to);
}

function closeTrace() {
  if (!app.tracing) return;
  app.tracing = false;
  app.trace = null;
  body.classList.remove('tracing');
  $('#open-trace').removeAttribute('aria-current');
  app.tracer.hide();
  layOut(true);
  app.here = -1;
}

/** Closes the trace, and leaves the map where it is. */
function leaveTrace() {
  const { isRound } = app.camera;
  closeTrace();
  if (isRound) home();
  else {
    write(app.names.address(app.open));
    document.title = `${app.names.title(app.open)} · Tree of Life`;
  }
}

/* ---------- guided tours ---------- */

/** The map for a stop of a tour: a group with the lines that it tells about, or, in tours through time, the whole map as it was at that age. */
function showStop({ view, age, still = false }) {
  app.viruses.leave();
  leaveCover();
  closePanel();
  closeTrace();
  Object.assign(app, { selected: -1, touring: true, here: -1, open: age === undefined ? view : 0 });
  body.classList.add('touring');
  body.classList.toggle('through-time', age !== undefined);
  app.genomeMap.mark();
  $('#open-tours').setAttribute('aria-current', 'true');
  layOut(true);
  if (age !== undefined) return goTo(age ? app.tree.scale.place(age) : 1, still);
  app.growth = null;
  if (app.goal < 1) app.timeline.set(1, 3);
  const to = view ? app.camera.viewOf(view) : app.camera.viewOfAll();
  app.openRim = to.rim;
  return fly(to);
}

/** Moves the whole tree to this place in time. If the map shows something else, the whole tree comes first. */
function goTo(place, still) {
  const { camera, timeline } = app, now = Math.min(1, app.now), way = Math.abs(Math.log(ringOf(place) / ringOf(now)));
  if (still && moved) return undefined;               // the visitor moved the map
  if (camera.flat || camera.sight.whole < .5) fly(camera.viewOfAll());
  app.growth = { now: [ringOf(now), ringOf(place)], turn: app.touring ? turnTo(app.marked, ringOf(place)) : 0, own: null, time: still || calm.matches ? 1 : 0, lasts: Math.min(5, 1.6 + way * 1.3) };
  Object.assign(app, { goal: place, speed: 3 });
  timeline.place = place;
  moved = false;
  changed = true;
  return undefined;
}

/** How far to turn the tree so that what a tour tells about stands on the far side at that moment, where nothing hides it. */
function turnTo(points, ring) {
  const { tree, camera, scene } = app, { lean } = camera.posed(ring);
  let x = 0, y = 0, n = 0;
  const see = q => {                // the lines of this group that exist at that moment
    if (tree.ring[q] <= ring && tree.kids[q] && tree.end[q] > ring) for (let c = tree.first[q]; c < tree.first[q] + tree.kids[q]; c++) see(c);
    else {
      const heading = camera.facing(tree.ring[q] <= ring ? camera.angleOf(q) : scene.angleAt(q, ring, 1), ring);
      x += Math.sin(heading);
      y += Math.cos(heading);
      n++;
    }
  };
  for (let p of points) {
    while (p && tree.ring[tree.parent[p]] > ring) p = tree.parent[p];
    see(p);
  }
  // not if they are all around the tree. The oldest trees have room for everything, and today's is seen from above
  return Math.hypot(x, y) > n * .3 ? -Math.atan2(x, y) * smooth(.25, .45, placeOf(ring)) * smooth(0, .6, lean) : 0;
}

/** One step on the way to another moment. */
function grow(seconds) {
  const { camera, growth } = app;
  if (!growth.own) Object.assign(growth, { own: camera.own, turn: camera.shortTurn(growth.turn, growth.now[1]) });
  growth.time = Math.min(1, growth.time + seconds / growth.lasts);
  const k = smooth(0, 1, growth.time), [from, to] = growth.now.map(Math.log);
  app.now = growth.now[1] >= 1 && k === 1 ? TODAY : placeOf(Math.exp(mix(from, to, k)));
  camera.travel(Math.min(1, app.ring));
  camera.approach(growth.own, k, growth.turn);
  if (k === 1) app.growth = null;
  app.pace = 0;
  changed = true;
}

/** Time moves to where the visitor wants it: gently at the start and at the end, and not too fast to follow in between. */
function pass(seconds) {
  const { goal, speed } = app, way = (goal >= 1 ? TODAY : goal) - app.now;
  if (calm.matches) app.now += way;
  else {
    app.pace = mix(app.pace, clamp(way * speed, -speed * .2, speed * .2), 1 - Math.exp(-seconds * speed * 4));
    app.now += app.pace * seconds;
  }
}

/** Closes the tour. `rest`: something else opens, so keep the way back. */
function closeTour(rest = true) {
  const { guide, timeline } = app, past = app.growth || (app.touring && guide.throughTime);
  if (app.touring) {
    app.touring = false;
    body.classList.remove('touring', 'through-time');
    app.genomeMap.mark();
    $('#open-tours').removeAttribute('aria-current');
    if (rest) guide.rest();
    else guide.end();
    layOut(true);
    app.here = -1;
  } else guide.cancel();
  app.growth = null;
  if (!rest || !past) return;
  Object.assign(app, { goal: 1, speed: 5 });         // what opens now is shown as it is today
  timeline.place = 1;
}

/** Ends the tour. The map stays at the group or the organism that it showed. */
function leaveTour() {
  const { open: p, names } = app;
  if (app.guide.throughTime || app.camera.isRound) return home();
  closeTour(false);
  if (names.isOrganism(p)) showOrganism(p);
  write(names.address(p));
  document.title = `${names.title(p)} · Tree of Life`;
  return undefined;
}

/** Go back to today if what was asked for had not split yet at the moment shown. */
function bringIntoTime(p) {
  if (app.goal < 1 && app.tree.ring[p] > ringOf(app.goal) + .002) app.timeline.set(1, 3);
}

function fly(to) {
  input.stop();
  setHover(-1);
  app.camera.flyTo(to, () => {
    changed = true;
    app.here = -1;
  });
  changed = true;
}

function home({ record = true } = {}) {
  asked++;
  const past = app.growth || (app.touring && app.goal < 1), glides = app.viruses.glides;
  leaveCover();
  if (!glides) app.viruses.leave();
  closeTour(false);
  closePanel();
  closeTrace();
  app.selected = -1;
  app.open = 0;
  layOut(true);
  if (past) goTo(1);
  else if (glides) app.viruses.glideHome();
  else fly(app.camera.viewOfAll());
  if (record && location.hash) write(location.pathname + location.search);
  document.title = 'Tree of Life';
  say('Showing the whole tree');
}

function closePanel() {
  app.subject = 0;
  if (!app.panelOn) return;
  app.panelOn = false;
  body.classList.remove('panel');
  app.page.hide();
  layOut(true);
}

function leaveCover() {
  if (!app.cover) return;
  app.cover = false;
  app.speed = 5;
  body.classList.remove('cover');
  layOut(true);
}

/* ---------- addresses ---------- */

/** Puts an address into the address bar. `replace`: the browser's Back button skips the one before. `state` is kept with it, see settings.js. */
function write(address, replace = false, state = null) {
  if (address === location.hash) return;
  try {
    history[replace ? 'replaceState' : 'pushState'](state, '', address);
  } catch { /* some frames do not allow it. The map works without it */ }
}

/** The number that belongs to an address, or -1. Addresses are made by `address` in words.js. */
async function numberAt(hash) {
  const { tree, search } = app, split = /^#split\.(\w+)\.(\d+)$/.exec(hash);
  if (split) return split[1] === tree.meta.version && +split[2] < tree.meta.points ? +split[2] : -1;
  const [, name, id] = /^#(.+?)(?:\.([op]\d+|c[2-9B-Z]+))?$/.exec(decodeURIComponent(hash)) || [];
  if (!name) return -1;
  await search.ready;
  const plain = name.replaceAll('_', ' '), whole = words(plain).join(' '), is = x => words(x).join(' ') === whole, { list } = await search.find(plain, 60), same = list.filter(e => is(e.name));
  for (const e of id ? same : []) if (sourceId(tree.details(await tree.locate(e.number))) === id) return e.number;
  if (!same.length) {           // since the link was made, the name may have changed, or a form or sample may have been joined with its species
    const changed = list.find(e => e.older.some(is)), species = /^([^ ]+ (?:× )?[^ ]+) /.exec(plain);
    return changed ? changed.number : species ? numberAt(`#${encodeURIComponent(species[1])}`) : -1;
  }
  if (same[0].flags & FOUND.loose) app.names.scattered.set(same[0].number, same[0]);
  return same[0].number;
}

/** Opens something that is saved under its address. */
async function openAddress(address) {
  if (VIRUS.test(address)) return app.viruses.openSaved(address);
  const traces = /^#trace\//.test(address), turn = next();
  let number = -1, shown = false;
  body.classList.add('busy');
  try {
    if (traces) shown = await app.tracer.follow(address);
    else number = await numberAt(address);
  } catch {
    return toast('Part of the tree did not load. Check your connection and try again.');
  } finally {
    body.classList.remove('busy');
  }
  if (traces) return shown && write(address);
  if (turn !== asked) return undefined;
  return number > 0 ? open(number) : toast('That is not in this version of the tree.');
}

async function followAddress() {
  if (app.locked) return undefined;
  const { hash } = location;
  if (hash === SETTINGS) return app.settings.open();
  if (app.settings.hide() === hash) return undefined;          // the map under the settings is as it was
  following++;
  try {
    return await follow(hash);
  } finally {
    following--;
  }
}

async function follow(hash) {
  if (hash.length < 2) return app.cover || home({ record: false });
  if (/^#trace(\/|$)/.test(hash)) return app.tracer.follow(hash);
  if (/^#tour(\/|$)/.test(hash)) return app.guide.follow(hash);
  if (VIRUS.test(hash)) return app.viruses.follow(hash);
  const turn = next();
  let number = -1;
  try {
    number = await numberAt(hash);
  } catch { /* told below */ }
  if (turn !== asked) return undefined;
  if (number < 0) {
    toast('This link leads to something that is not in this version of the tree.');
    if (app.cover) return undefined;
    return home({ record: false });
  }
  return open(number, { record: false });
}

/* ---------- pointing at things ---------- */

const pick = (x, y, near) => app.scene.pick(x, y, near, app.ring);

/** The point with this number, if it is loaded. */
function pointOf(number) {
  const { tree } = app;
  let p = 0;
  while (tree.number[p] !== number) {
    if (!tree.kids[p]) return -1;
    p = tree.within(p, tree.number, number);
  }
  return p;
}

function setHover(p) {
  if (p === app.hovered) return;
  app.hovered = app.scene.hovered = p;
  app.scene.light();
  const tip = $('#tip');
  tip.hidden = p <= 0 || app.cover;
  $('#stage').style.cursor = p > 0 ? 'pointer' : '';
  if (p > 0) tip.innerHTML = app.cards.tip(p) + app.changes.tip(p);
}

function followPointer() {
  const { at, moves, drag, pointers } = input, { camera } = app;
  if (app.viruses.on) {
    if (!moves || !at || drag || pointers.size || app.eye.flight) return;
    input.moves = false;
    app.viruses.hover(at);
    return;
  }
  if (moves && at && !drag && !camera.flight && !pointers.size && !app.cover) {
    input.moves = false;
    const under = document.elementFromPoint(...at), label = under?.closest('.label')?.label;
    if (label) setHover(label.p >= 0 ? label.p : pointOf(label.number));
    else setHover(under && $('#stage').contains(under) ? pick(...at, 12) : -1);
  }
  if (app.hovered > 0 && at) $('#tip').style.transform = `translate3d(${Math.min(at[0] + 16, camera.width - 280)}px,${Math.min(at[1] + 18, camera.height - 84)}px,0)`;
}

/* ---------- where the map is ---------- */

/** The first and the last of the organisms that the screen shows. */
function inView() {
  const { tree, camera } = app, [angle] = camera.toMap(...camera.middle()), half = camera.reach * .55 / camera.squeeze;
  return [angle - half, angle + half].map(a => clamp(a / camera.tipAngle, 0, tree.meta.tips - 1));
}

/** Has the visitor moved away from what was opened, so that it is not on the screen any more, or only a small part of what is? */
function hasLeft(p) {
  const { tree, camera, openRim } = app, [low, high] = inView();
  return camera.rim < openRim * .65 || high < tree.rim[p] || low > tree.rim[p] + tree.tips[p];
}

/** The smallest group that fills the screen. */
function findHere() {
  const { tree, camera, open } = app;
  if (app.grown) return 0;
  if (open > 0 && Math.abs(camera.rim / app.openRim - 1) < .35) return open;
  if (camera.rim <= camera.full * 1.5) return 0;
  const [low, high] = inView();
  let p = 0;
  while (tree.kids[p]) {
    const c = tree.within(p, tree.rim, low);
    if (tree.rim[c] + tree.tips[c] < high || tree.tips[c] === 1) break;
    p = c;
  }
  return p;
}

function updateHere() {
  const p = findHere();
  // without a page, what was opened stands out until the visitor leaves it
  if (app.subject && !app.panelOn && !app.camera.flight && hasLeft(app.subject)) app.subject = 0;
  if (p === app.here) return;
  app.here = p;
  app.cards.trail(p);
  app.cards.group(p);
  app.genomeMap.tell();
  measure();
}

let moment = '';
function updateMoment() {
  const { now, goal, tree, here, names } = app, past = now < .9985 && goal < 1 && !app.cover, age = past ? tree.scale.age(now) : 0, period = past ? periodAt(age) : null, early = past && here > 0 && tree.ring[here] > ringOf(now);
  const key = past ? `${ago(age)} ${period[0]} ${here} ${early}` : '';
  if (key === moment) return;
  const was = !!moment;
  moment = key;
  body.classList.toggle('past', past);
  $('#moment b').textContent = past ? `${ago(age)}, ${period[0]}`.replace(/^./, c => c.toUpperCase()) : '';
  $('#moment span').textContent = !past ? '' : early ? `${names.title(here)}: ${tree.kind[here] ? 'the branches of this group had not parted yet' : 'this map has no usable date for this split'}. Move the timeline up to see ${tree.kids[here] === 2 ? 'both' : 'all'} branches.` : period[2];
  relabel = true;
  if (was !== past) measure();
}

/* ---------- every frame ---------- */

let last = 0, time = 0, slow = 0, frames = 0, paintedAt = 0;

function frame(ms) {
  requestAnimationFrame(frame);
  const raw = (ms - last) / 1000, seconds = Math.min(raw, .05), { camera, scene, labels, tree } = app;
  last = ms;
  if (raw <= 0) return;
  if (!calm.matches) time += seconds;
  watchSpeed(raw);

  input.step(seconds);
  app.viruses.step(seconds, ms);
  if (!app.growth) pass(seconds);
  else if (!camera.flight) grow(seconds);
  camera.travel(Math.min(1, app.ring));
  if (camera.flight) {
    camera.fly(seconds);
    changed = true;
  } else camera.settle(seconds);
  app.viruses.after();
  const { veil } = app.viruses, away = veil < .003;           // the tree has faded, and the viruses are in its place
  if (app.cover && !camera.flight && !calm.matches && !touch.matches) camera.spin(seconds * .012);
  if (Math.abs(camera.rim / choseRim - 1) > .002) changed = true;
  if (app.touring) app.guide.tick(seconds, camera.flight || app.growth || document.querySelector('[role=dialog]:not([hidden])'));
  app.genomeMap.tick(seconds);

  // what is lit stands out from the rest, and most of all where it shows how things are related. Where the map shows whose genome has been read, only the genomes say how bright a branch is
  const subject = app.genomeMap.lit ? 0 : app.subject, related = app.relation >= 0, lit = related || app.touring ? app.marked : null;
  const rest = related ? REST.related : lit?.length ? (app.guide.stop.bright ? REST.bright : REST.lit) : subject ? REST.open : 1;
  if (scene.focus(lit?.filter(p => tree.kids[p]) ?? (subject ? [subject] : []), rest, related, calm.matches ? 1 : 1 - Math.exp(-seconds * 4))) changed = true;

  const key = [camera.rim, camera.depth, camera.angle, camera.ring, camera.tilt, camera.squeeze, app.now.toFixed(5)].join(' '), moving = key !== view;
  view = key;
  let chosen = false;
  if (!away && changed && ms - choseAt > (choseFor > 6 ? 110 : 55)) {
    changed = false;
    choseAt = ms;
    choseRim = camera.rim;
    const start = performance.now();
    const { marked, meetings, relation } = app;
    Object.assign(scene, { marked, meetings, genomes: app.genomeMap.lit, shared: Math.max(0, relation), subject, related: null });
    if (relation >= 0) scene.findRelated();
    Object.assign(scene, { past: app.grown, until: app.grown && app.ring < 1 ? app.ring * 1.06 + .004 : Infinity });
    scene.choose();
    choseFor = performance.now() - start;
    relabel = chosen = true;
  }
  if (!away && (moving || changed || chosen)) scene.circles(app.ring);
  if (app.viruses.on) relabel = true;
  else if ((moving && ms - labelledAt > 90) || (relabel && ms - labelledAt > 120)) {
    labelledAt = ms;
    relabel = false;
    updateHere();
    labels.choose();
    labels.moveTicks();
  } else if (moving) {
    labels.move();
    labels.moveTicks();
  }
  if (app.hosting) app.viruses.threads.draw();
  if (moving) app.settled = false;
  else if (!app.settled) app.settled = input.moves = true;            // something else may be under the pointer now
  followPointer();
  app.timeline.draw(Math.min(1, app.now), !app.grown && camera.depth > camera.height * .9 ? placeOf(clamp(camera.toMap(camera.width / 2, camera.height)[1], 0, .9999)) : 0);
  updateMoment();

  app.sky.move(app.now, seconds);
  // if only the stars twinkle, a phone draws less often and saves its battery
  if (!painter || (touch.matches && !moving && !changed && ms - paintedAt < 48)) return;
  paintedAt = ms;
  const heading = camera.heading(camera.angle, camera.ring), far = Math.min(1, camera.radius(camera.ring) / 900) * .5;
  const drift = [Math.sin(heading) * far, -Math.cos(heading) * far];
  painter.draw({ veil, night: app.viruses.night, after: dpr => app.viruses.draw(time, dpr), camera, shift: scene.from - camera.angle, now: app.ring, grown: scene.grown, fade: FADE, colors: app.sky.colors, drift: app.viruses.drift(drift), time, heat: app.sky.heat(app.now) });
}

/** Draws with fewer dots on computers that cannot keep up. If that does not help, it is the browser that draws less often, for example to save the
 *  battery of a phone. Then the map stays sharp. */
let pace = 0, before = null, watching = true;
function watchSpeed(seconds) {
  if (!watching || document.visibilityState !== 'visible' || seconds > .5 || frames++ < 60) return;
  slow += ((seconds > .027 ? 1 : 0) - slow) * .03;
  pace = pace ? mix(pace, seconds, .03) : seconds;
  if (before && frames > 200) {
    if (pace > before.pace * .85) {
      watching = false;
      sharpen(before.sharp);
    }
    before = null;
  } else if (!before && slow >= .75 && sharp >= .9) {
    before = { pace, sharp };
    sharpen(Math.max(.85, sharp * .8));
  }
}

function sharpen(to) {
  sharp = to;
  slow = frames = pace = 0;
  painter?.resize(app.camera.width, app.camera.height, sharp);
}

/** Phones take the graphics away from a page that was in the background for a while, and give them back later. */
function keepPainting(canvas) {
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();             // without this, they never come back
    painter = app.scene.painter = null;
    setTimeout(() => !painter && document.visibilityState === 'visible' && toast('Your browser has stopped drawing the map. Reload the page to bring it back.'), 5000);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    painter = app.scene.painter = makePainter(canvas);
    painter?.resize(app.camera.width, app.camera.height, sharp);
    app.viruses.repaint();
    changed = true;
  });
}

/* ---------- start ---------- */

let input, sliding = 0;             // the last one: a timer, see the timeline in css/phone.css

function listen() {
  const { timeline } = app;
  $('#begin').onclick = () => home();
  $('#whole').onclick = () => (app.viruses.on ? app.viruses.whole() : home());
  $('#closer').onclick = () => input.zoom(2.4);
  $('#farther').onclick = () => input.zoom(1 / 2.4);
  $('#open-facts').onclick = () => {
    foldFacts(false, true);
    $('#fold-facts').focus({ preventScroll: true });
  };
  $('#fold-facts').onclick = () => {
    foldFacts(true, true);
    $('#open-facts').focus({ preventScroll: true });
  };
  $('#read').onclick = () => readGroup(+$('#read').dataset.read);
  $('#today').onclick = () => timeline.set(1, 2.6);

  const about = $('#about'), closeAbout = () => {
    if (about.hidden) return;
    about.hidden = true;
    $('#open-about').focus({ preventScroll: true });
  };
  new MutationObserver(() => $('#open-about').setAttribute('aria-expanded', !about.hidden)).observe(about, { attributeFilter: ['hidden'] });
  $('#open-about').onclick = async () => {
    if (!about.hidden) return closeAbout();
    about.innerHTML = app.viruses.about(aboutPage(app, ...await Promise.all([app.page.facts, app.dna, app.alike].map(source => source.about().catch(() => null)))));
    app.viruses.aboutPart();
    app.changes.fillAbout(about).catch(console.error);
    about.hidden = false;
    about.scrollTop = 0;
    about.focus({ preventScroll: true });
  };
  document.addEventListener('click', e => {
    const go = e.target.closest('[data-go]');
    if (go && !(e.metaKey || e.ctrlKey || e.shiftKey)) {        // those open a link in a new tab or window
      if (go.href) e.preventDefault();
      if ('center' in go.dataset) center(+go.dataset.go);
      else open(+go.dataset.go);
    }
    if (e.target.closest('[data-shut]')) closeAbout();
    if (e.target.closest('[data-close]')) deselect();
    if (e.target.closest('[data-genomes]')) lightUp();
  });
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('#about, #open-about')) about.hidden = true;
  });
  document.addEventListener('toggle', measure, true);
  addEventListener('keydown', e => {
    if (app.settings?.isOpen) return e.key === 'Escape' && !$('#delete-box').open && app.settings.close();
    if (e.key === 'Escape') {
      if (!about.hidden) closeAbout();
      else if (app.account?.isOpen) app.account.close();
      else if (app.favorites?.isOpen) app.favorites.close();
      else if (app.finder.isOpen) app.finder.close();
      else if (!$('#picker').hidden) app.tracer.closePicker();
      else if (app.guide.isOpen) app.guide.close();
      else if (app.panelOn) deselect();
      else if (app.hosting) app.viruses.back();
      else if (app.viruses.lit) app.viruses.show();
      else if (app.tracing) leaveTrace();
      else if (app.touring) leaveTour();
      else if (app.genomeMap.on && !app.viruses.on) app.genomeMap.hide();
      else app.subject = 0;
    } else if (e.key === '/' && !e.target.closest('input')) {
      e.preventDefault();
      $('#question').focus();
    }
    return undefined;
  });
  addEventListener('popstate', followAddress);
  addEventListener('resize', () => {
    sharp = Math.min(devicePixelRatio || 1, 2);
    layOut();
    painter?.resize(app.camera.width, app.camera.height, sharp);
    if (app.viruses.on) return;
    if (app.hosting) app.viruses.reframe();
    else if (app.panelOn) fly(app.page.p ? app.camera.viewOf(app.page.p) : app.camera.viewOfAll());
    else if (app.trace) showTrace(app.trace);
    else if (app.touring) app.guide.again();
  });
  calm.addEventListener('change', () => {
    app.camera.calm = calm.matches;
  });
}

function deselect() {
  app.viruses.closed();
  closePanel();
  if (slim.matches || low.matches) app.viruses.reframe();
  app.selected = -1;
  app.here = -1;
  changed = true;
}

/** Lights up the tree where genomes have been read. The page of an organism can be open beside its viruses. From there, the tree comes back. */
async function lightUp() {
  const turn = asked, { genomeMap, viruses } = app;
  if (slim.matches && !viruses.on) deselect();          // the page would cover the box
  await genomeMap.show();
  if (!genomeMap.on || !viruses.on || turn !== asked) return;
  if (slim.matches) home();
  else open(app.tree.number[app.page.p]);
}

/** A group that is not one single branch goes by its name at the place where most of it is. */
function gather(e) {
  app.names.scattered.set(e.number, e);
  toast(`${grouped(e)} is not one single branch in this tree. This is the place where all or most of its members are.`);
}

function openAnswer(e) {
  if (e.thing) return app.viruses.show(e.thing);
  if (e.number && e.flags & FOUND.loose) gather(e);
  return open(e.number);
}

function giveUp(message, error) {
  console.error(error);
  $('#loading').hidden = true;
  $('#cannot').textContent = message;
  $('#cannot').hidden = false;
}

/** Waits this long for TimeTree's dates before the map opens. If they come later, the map changes then. */
const PATIENCE = 5000;
/** The viruses load on their own after this time, when the tree has settled. */
const AFTER = 1500;

/** Someone on the guest list is in: opens the map, with TimeTree's dates. */
async function welcome(door) {
  const person = await door.opened, { tree } = app, layOver = async file => {
    if (!file) return;
    const layer = await TimeTree.from(file.bytes, tree.meta);
    layer.savedAt = file.savedAt;
    tree.layOver(layer);
    app.names.known.clear();
    app.here = -1;
    changed = true;
    if (app.panelOn && app.page.p >= 0) app.page.show(app.page.p, { keep: true });
    app.tracer.refresh();
    if (app.touring) app.guide.again();
  };
  const dates = person.dates.then(layOver).catch(error => {
    console.error(error);
    toast(person.owner ? `TimeTree’s dates did not load. ${error.code ? '' : error.message}` : 'TimeTree’s dates did not load. The map shows the dates from open studies.');
    return !!error.code;
  });
  await Promise.race([dates, new Promise(wait => setTimeout(wait, PATIENCE))]);
  app.locked = false;
  body.classList.remove('locked');
  app.account = new AccountCard(app, person);
  app.favorites = new FavoritesCard(app, { read: () => readFavorites(person.id), change: to => changeFavorites(person.id, to) }, { toast, problem, open: openAddress });
  app.settings = new Settings(app, person, dates, { home, write, toast, begin: () => {
    const busy = following > 0 || body.classList.contains('busy');
    next();                         // what is still loading must not open under the settings
    app.guide.cancel();
    app.tracer.cancel();
    return busy;
  } });
  door.show('open');
  if (person.clicked && location.hash.length < 2) home();
  else await followAddress();
  await app.tracer.restore();
  setTimeout(() => app.viruses.load().catch(console.error), AFTER);
}

async function start() {
  const door = new Door();
  watchKeyboard();
  try {
    painter = makePainter($('#sky'));
  } catch (error) {
    console.error(error);
  }
  if (!painter) return giveUp('This browser could not start the map, because it needs WebGL 2. A current version of Safari, Chrome, Edge or Firefox will show it.');

  const tree = app.tree = new TreeData(read), landmarks = app.landmarks = new Landmarks(read), search = app.search = new NameSearch(read, landmarks);
  await Promise.all([
    // the names of the ranks are in meta.json, which the tree reads first
    tree.start(),
    read('sources.json').then(bytes => {
      app.sources = JSON.parse(text.decode(bytes));
    }),
  ]);
  const marks = landmarks.start(tree.ranks);
  search.ready = search.start(tree.meta);
  search.ready.catch(() => {});
  await marks;

  app.names = new Names(tree, landmarks);
  app.camera = new Camera(tree);
  app.camera.calm = calm.matches;
  app.scene = new Scene(tree, app.camera, painter);
  app.labels = new Labels(app, $('#labels'));
  app.cards = new Cards(app);
  app.dna = new Dna(read, tree.meta.version);
  app.dna.onload = () => {
    app.here = -1;
    relabel = true;
  };
  app.page = new Page(app, new Facts(read, tree.meta.version), new Studies(read));
  app.changes = new Changes(app, read, number => open(number, { page: true }));
  app.changes.load().then(() => {
    app.here = -1;
    relabel = true;
  }).catch(console.error);
  app.sky = new Sky(tree.scale);
  app.timeline = new Timeline($('#timeline'), tree.scale, (place, speed) => {
    [app.goal, app.speed] = [place, speed];
    learned('time');
    if (app.growth) {               // the visitor takes over
      app.growth = null;
      if (!app.camera.flight) fly(app.camera.viewOfAll(app.touring ? app.camera.own.turn : 0));
    }
    if (app.touring) app.guide.pause();
  }, on => {
    clearTimeout(sliding);
    if (on) body.classList.add('sliding');
    else sliding = setTimeout(() => body.classList.remove('sliding'), 900);
  });
  app.genomeMap = new GenomeMap(app, { toast, fold: () => foldFacts(true), moved: () => {
    const { flat, flight, rim, pose } = app.camera, whole = !flat && !flight && rim <= pose.rim * 1.02 && !app.grown;
    layOut(true);
    if (whole) fly(app.camera.viewOfAll());         // the whole tree makes room for the box
  }, changed: () => {
    changed = true;
  } });
  app.finder = new Finder(search, landmarks, openAnswer);
  app.alike = new Alike(read, tree.meta.version);
  app.tracer = new Tracer(app, { numberAt, write, toast, say, measure, show: showTrace, leave: leaveTrace });
  app.sheets = {
    page: new Sheet($('#panel'), { shut: deselect, swipe: (target, by) => app.page.swipe(by) }),
    trace: new Sheet($('#trace'), { shut: leaveTrace }),
  };
  app.guide = new Guide(app, { numberAt, write, toast, say, measure, begin: () => {
    next();                         // what was asked for before must not open over the tour
  }, show: showStop, leave: leaveTour, open: openAddress, years: () => {
    closeTour();
    write(location.pathname + location.search);
    document.title = 'Tree of Life';
    app.genomeMap.playAll();
  } }, read);
  input = app.input = new Input(app, $('#stage'), { open, pick, hover: setHover, learned, changed: () => {
    changed = true;
    if (slim.matches && !$('#facts').classList.contains('small')) foldFacts(true);
    app.growth = null;              // the visitor moves the map now
    moved = true;
    if (app.touring) app.guide.pause();
  } });
  app.viruses = app.finder.viruses = new VirusSide(app, { write, toast, say, layOut, measure, fly, home, open, gather, closePanel, openPanel, leaveCover, numberAt, hover: setHover, changed: () => {
    changed = true;
  }, clear: () => {                 // what was asked for before must not open over it, and traces and tours end
    asked++;
    app.subject = 0;
    closeTour();
    closeTrace();
    app.tracer.cancel();
  }, today: () => {
    if (app.goal < 1) app.timeline.set(1, 3);
  } }, read);
  tree.onload = () => {
    changed = true;
  };
  tree.onfail = () => toast('Part of the tree did not load. Move the map to try again.');

  sharp = Math.min(devicePixelRatio || 1, 2);
  painter.resize($('#stage').clientWidth, $('#stage').clientHeight, sharp);
  keepPainting($('#sky'));
  listen();
  foldFacts(slim.matches || !memory.facts);
  $('#hint').hidden = !!(memory.zoom && memory.move && memory.time);
  layOut();
  app.camera.showAll({ cover: 1 });
  if (!calm.matches) Object.assign(app, { now: .05, speed: 1.5 });           // on the opening page, the tree grows
  app.ready = true;
  body.classList.add('ready');
  welcome(door);
  requestAnimationFrame(frame);
  document.fonts?.ready.then(() => {
    app.labels.widths.clear();
    relabel = true;
  });
}

window.tree = { app, open, home, TURN };            // for the tests, and for the curious
start().catch(error => giveUp('The tree could not load. Check your connection and reload the page.', error));
