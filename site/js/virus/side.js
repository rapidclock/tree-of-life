// The viruses' side of the site: their names, cards and pages, and what connects them with the tree in both directions. How the view gets from one to the other is in sky.js.

import { renew } from '../cards.js';
import { low, slim } from '../screen.js';
import { FOUND } from '../search.js';
import { escape, number } from '../words.js';
import { aboutBoth } from './about.js';
import { HOST, Viruses } from './data.js';
import { VirusMap } from './map.js';
import { VirusPages } from './page.js';
import { Places } from './places.js';
import { OneSky } from './sky.js';
import { Threads } from './threads.js';

const $ = selector => document.querySelector(selector), body = document.body;
const MOST = 24;                    // hosts that the tree shows at once
const NAMED = 12;                   // and how many of them always have their names
/** Organisms under the map: the viruses of each can be lit with one click. The third name: see `of` in data.js. */
const CHIPS = [['Homo sapiens', 'Human'], ['Solanum lycopersicum', 'Tomato'], ['Apis mellifera', 'Honeybee'], ['Escherichia coli', 'E. coli', 'Escherichia coli'], ['Gallus gallus', 'Chicken'], ['Bos taurus', 'Cattle']];

export class VirusSide {
  /** does: { write, toast, say, layOut, measure, fly, home, open, gather, hover, changed, closePanel, openPanel, clear, today, leaveCover, numberAt } of main.js
   *  read: gives the bytes of a file in site/data
   *  on: the visitor is among the viruses, and not at the tree. */
  constructor(app, does, read) {
    Object.assign(this, { app, does, read, on: false, loading: null, thing: null, lit: null, hosting: null, here: undefined, asked: 0 });
    this.places = new Places(this);
  }

  /** Reads the lists and makes the map. The site does this on its own after the tree has appeared, or earlier if somebody asks for it. If it fails, the next one who asks tries again. */
  load() {
    this.loading ??= new Viruses().start(this.read, this.app.tree.meta.version).then(viruses => this.begin(viruses)).catch(error => {
      this.loading = null;
      throw error;
    });
    return this.loading;
  }

  begin(viruses) {
    const { app } = this;
    this.viruses = viruses;
    this.pages = new VirusPages(app, viruses);
    this.map = new VirusMap(app, viruses, $('#vlabels'));
    this.threads = new Threads(app, $('#threads'), $('#badge'));
    this.sky = new OneSky(this);
    this.sky.makeSigns();
    this.places.tell(viruses.count);
    this.listen();
    this.layOut();
    if (app.here >= 0) app.cards.group(app.here);         // its card tells how many viruses are known in it
    if (app.favorites?.isOpen) app.favorites.draw();      // those that are saved have their pictures now
  }

  /** For a visitor who waits for it. Returns whether it is there, and nothing else was asked for meanwhile. */
  async come() {
    const turn = ++this.asked;
    if (this.map) return true;
    body.classList.add('busy');
    try {
      await this.load();
    } catch (error) {
      console.error(error);
      if (turn === this.asked) this.does.toast('The viruses did not load. Check your connection and try again.');
      return false;
    } finally {
      body.classList.remove('busy');
    }
    return turn === this.asked;
  }

  /** Something else was asked for. What is still loading will not be shown. */
  cancel() {
    this.asked++;
  }

  /** The graphics were gone for a while, as on a phone with many open pages. */
  repaint() {
    this.map?.repaint();
  }

  /** Answers for the search box, see Viruses.find. */
  find(question) {
    const { app: { finder }, viruses, on } = this;
    if (viruses) return viruses.find(question, on ? 7 : 4);
    this.load().then(() => finder.isOpen && finder.ask(), () => {});
    return [];
  }

  /** What was probably meant by a misspelled question, see Viruses.meant. */
  meant(question) {
    return this.viruses?.meant(question) ?? null;
  }

  /** The virus or group with this official name, in the same form as the answers of `find`, or null. */
  async named(name) {
    await this.load();
    const thing = this.viruses.named(name);
    return thing && { ...thing, thing };
  }

  /* ---------- the page around the map ---------- */

  /** keep: leave the view as it is, because a flight follows. */
  layOut(keep = false) {
    if (!this.map) return;
    const { clientWidth: w, clientHeight: h } = $('#stage'), { panelOn } = this.app, card = $('#vcard'), wide = w > 1240 && !panelOn && !card.classList.contains('small') ? card.offsetWidth + 20 : 0;
    const right = slim.matches ? 8 : panelOn ? (low.matches ? Math.min(408, w * .48) + 20 : 436) : 20, top = slim.matches ? 64 : low.matches ? 58 : 76, foot = slim.matches ? (panelOn ? h * .54 : 124) : low.matches ? 12 : panelOn && w < 1240 ? 26 : 84;
    const { map, sky } = this, free = this.on && !keep && !map.camera.flight, rests = free && map.isHome, aimed = free && !rests && map.atAim ? map.aim.thing : null;
    body.style.setProperty('--caption', `${Math.round($('#caption').getBoundingClientRect().bottom)}px`);          // the way back to a tour stands under it
    map.resize(w, h, [(slim.matches ? 8 : 20) + wide, w - right, top + (this.lit ? slim.matches ? $('#caption').offsetHeight + 2 : 40 : 0), h - foot], this.covers());
    sky.place();
    if (rests) Object.assign(map.camera, map.viewOfAll());
    else if (aimed) map.fly(map.viewOf(aimed), null, aimed);          // it moves to the middle of the part that is free now
  }

  /** Something that hides names came, went or moved. */
  recover() {
    this.does.measure();
    this.map.covers = this.covers();
    this.map.changed = true;
  }

  /** Where names must not go. */
  covers() {
    const w = innerWidth, covers = [[0, 0, w, slim.matches ? 58 : 62]];
    for (const part of ['#vcard', '#vchips', '#zoom', '#trail', '#panel', '#caption', '#badge', '#resume', '#to-viruses', '#to-tree']) {
      const element = $(part), box = element.getBoundingClientRect();
      if (!element.hidden && box.width && getComputedStyle(element).visibility !== 'hidden') covers.push([box.left - 6, box.top - 4, box.right + 6, box.bottom + 4]);
    }
    return covers;
  }

  /** The organisms under the map. Each needs its place on the tree, so they come after the visitor did. */
  async chips() {
    const { app, viruses } = this, box = $('#vchips');
    if (box.innerHTML || this.making) return;
    this.making = true;
    const found = await Promise.all(CHIPS.map(async ([name, title, only = '']) => {
      const number = (app.landmarks.all.find(m => m.name === name) ?? viruses.hosts.find(h => h.name === name))?.number ?? -1;
      if (number < 0) return '';
      const size = app.tree.size[await app.tree.locate(number)];
      return `<button type="button" data-light="${number}" data-size="${size}" data-title="${escape(title)}" data-only="${escape(only)}">${escape(title)} <small>${viruses.of(number, size, only).found.size}</small></button>`;
    })).catch(() => []);              // without a connection. The next visit tries again
    this.making = false;
    if (!found.length) return;
    box.innerHTML = `<span>Light up the viruses found in</span>${found.join('')}`;
    this.layOut();
  }

  /** The window "About" explains the tree and the viruses. As long as they are not there, it explains only the tree. */
  about(tree) {
    return this.viruses ? aboutBoth(this.viruses, tree) : tree;
  }

  aboutPart(part = this.on ? 'viruses' : 'tree') {
    for (const tab of document.querySelectorAll('#about [data-about]')) {
      tab.setAttribute('aria-selected', tab.dataset.about === part);
      $(`#about-${tab.dataset.about}`).hidden = tab.dataset.about !== part;
    }
  }

  /* ---------- from the tree to the viruses ---------- */

  /** The visitor is among the viruses from now on: their names and cards come, and those of the tree go. Returns whether the view can glide there. */
  enter() {
    const { app, does, sky } = this, glides = this.on || sky.tied;
    if (this.on) return glides;
    this.endHosting();
    does.leaveCover();
    if (!glides) sky.part();
    this.turn(true);
    app.hovered = app.scene.hovered = -1;
    does.today();
    does.layOut(true);
    return glides;
  }

  turn(on) {
    this.on = on;
    this.here = undefined;
    this.app.here = -1;
    body.classList.toggle('viruses', on);
    $('#whole').textContent = on ? 'All viruses' : 'Whole tree';
    $('#stage').ariaLabel = $('#stage').ariaLabel.replace(/^Map of [^.]+/, on ? 'Map of the viruses' : 'Map of the tree of life');
    $('#tip').hidden = true;
    this.map.hovered = this.map.chosen = null;
    this.map.point(null);
    if (on) this.chips();
  }

  /** The view has arrived at the tree. Its address and title are there since the flight began, see `home` in main.js. */
  toTree() {
    const { does, app } = this;
    app.camera.showAll();
    this.turn(false);
    this.light(null);
    app.open = 0;
    does.layOut(true);
  }

  /** Back to the tree. Called by everything that shows something on it. */
  leave() {
    const { app, does, sky } = this, was = this.on || this.hosting;
    this.asked++;
    if (!this.map) return;
    if (this.on) {
      this.turn(false);
      if (!(sky.tied && sky.tree && sky.treeShows)) {          // the tree appears, and the view starts from all of it
        sky.part();
        sky.tree = app.camera.calm ? 1 : 0;
        if (!app.camera.calm) app.camera.showAll();
      }
    }
    this.light(null);
    this.endHosting();
    if (this.thing) {
      this.thing = null;
      this.map.setOpen(-1);
    }
    if (was) {
      app.here = -1;
      does.layOut(true);
    }
  }

  /** Is the view among the viruses, and the tree at its place beside them? */
  get glides() {
    return this.on && this.sky.tied;
  }

  /** Is the view on its way from one to the other? */
  get crossing() {
    return this.on && this.sky.crossing;
  }

  /** The button "All viruses". What is lit stays lit. */
  whole() {
    if (this.lit) this.map.fly(this.map.viewOfAll());
    else this.show();
  }

  /** Over to the whole tree. */
  glideHome() {
    const { map, sky } = this;
    this.asked++;
    this.light(null);
    this.thing = null;
    map.setOpen(-1);
    map.fly(sky.viewOfTree(), () => this.toTree());
  }

  /** All viruses, or a group of them, or the page of one. */
  async show(thing = null, { record = true } = {}) {
    if (!await this.come()) return undefined;
    const { does, map, viruses } = this;
    does.clear();
    if (thing?.kind === 'species') return this.openVirus(thing.i, { record });
    does.closePanel();
    if (!this.enter()) this.arrive();
    this.thing = null;
    map.setOpen(-1);
    this.light(null);
    this.layOut(true);
    map.fly(map.viewOf(thing), null, thing);
    if (record) does.write(viruses.address(thing));
    document.title = `${thing ? thing.name || 'No realm yet' : 'Viruses'} · Tree of Life`;
    does.say(thing ? `Showing ${thing.name || 'viruses without a realm'}` : 'Showing all viruses');
    return undefined;
  }

  /** The islands come closer while they appear. */
  arrive() {
    const { map } = this, all = map.viewOfAll();
    if (!map.camera.calm) Object.assign(map.camera, all, { k: all.k * .72, flight: null });
  }

  /** The page of a virus, with the map of the viruses behind it. */
  async openVirus(i, { record = true } = {}) {
    if (!await this.come()) return;
    const { app, does, map, viruses } = this, s = viruses.species(i);
    does.clear();
    if (!this.enter()) this.arrive();
    if (this.lit && !this.lit.found.has(i)) this.light(null);
    this.thing = s;
    app.selected = -1;
    this.write(s);
    map.setOpen(i);
    does.layOut(true);
    map.fly(map.viewOf(s), null, s);
    if (record) does.write(viruses.address(s));
    document.title = `${s.title} · Tree of Life`;
    does.say(`Showing ${s.title}`);
    this.nameHosts(s);
  }

  write(s) {
    const panel = $('#panel');
    this.app.page.turn = {};
    this.app.page.p = -1;
    panel.innerHTML = this.pages.page(s);
    panel.setAttribute('aria-label', s.title);
    panel.hidden = false;
    panel.scrollTop = 0;
    this.does.openPanel();
    this.button();
  }

  /** Everyday names of hosts that the start of the site does not know yet, and the color of their branch. */
  async nameHosts(s) {
    const { app, viruses } = this, unknown = viruses.links[s.i].map(l => l.host).filter(h => h.number >= 0 && !h.color).slice(0, 14);
    if (!unknown.length) return;
    await Promise.all(unknown.map(async h => {
      try {
        this.learn(h, await app.tree.locate(h.number));
      } catch { /* it keeps its scientific name */ }
    }));
    if (this.thing !== s) return;
    for (const row of document.querySelectorAll('#panel [data-hosts] [data-host]')) {
      const link = viruses.links[s.i].find(l => l.host.number === +row.dataset.host && l.host.name === row.dataset.name);
      if (unknown.includes(link?.host) && link.host.color) row.outerHTML = this.pages.hostRow(link, !!s.page);
    }
  }

  /** What the tree knows about a host. If it shows only a larger group around it, that one has other names. */
  learn(host, p) {
    const { tree, names } = this.app, about = names.about(p), around = host.how & (HOST.genus | HOST.scattered);
    host.color = tree.colors[tree.tint[p]];
    if (!around && about.common[0]) host.title = about.common[0];
    if (!host.how && about.name && about.name.toLowerCase() !== host.name.toLowerCase()) host.onTree = about.name;          // Virus-Host DB and the tree use different names for some
    if (host.how & HOST.scattered && !names.scattered.has(host.number)) names.scattered.set(host.number, this.looseOf(host));
  }

  /** A host that is not one single branch of the tree, in the form in which the search finds such groups. */
  looseOf({ number, name, genus, rank }) {
    return { number, name: genus || name, common: [], rank: genus ? 'genus' : rank, flags: FOUND.loose };
  }

  /* ---------- the viruses of an organism ---------- */

  light(lit) {
    if (!lit && !this.lit) return;
    this.lit = lit;
    this.map?.setLit(lit);
    this.caption();
  }

  /** Lights up every virus that was recorded in an organism, or in anything inside a group. */
  async showViruses({ number: of, size, title, only = '' }, { record = true } = {}) {
    if (!await this.come()) return;
    const { app, does, map, viruses } = this, turn = this.asked, at = await app.tree.locate(of).catch(() => -1);          // it has no address if this part of the tree did not load
    if (turn !== this.asked) return;
    const { found, hosts } = viruses.of(of, size, only), p = app.page.p;
    if (!app.panelOn || this.thing || app.tree.number[p] !== of) does.closePanel();
    does.clear();
    if (!this.enter()) this.arrive();
    this.thing = null;
    map.setOpen(-1);
    this.light({ found, hosts, number: of, size, title });
    does.layOut(true);
    this.button();
    map.fly(this.viewOfLit());
    document.title = `Viruses found in ${title} · Tree of Life`;
    does.say(`${number(found.size)} species of viruses are lit`);
    if (record && at >= 0) does.write(`#viruses/in/${only ? encodeURIComponent(only.replaceAll(' ', '_')) : app.names.address(at).slice(1)}`);
  }

  /** Close enough to see all of them, and if they are everywhere, the whole map. */
  viewOfLit() {
    const { map, viruses, lit } = this;
    let [x0, y0, x1, y1] = [1e9, 1e9, -1e9, -1e9];
    for (const i of lit.found.keys()) {
      const x = viruses.xOf(i), y = viruses.yOf(i);
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    }
    const view = map.camera.viewOfBox((x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, 8) * 1.25, Math.max(y1 - y0, 8) * 1.25);
    return view.k < map.camera.least * 1.5 ? map.viewOfAll() : { ...view, k: Math.min(view.k, 34) };
  }

  /* ---------- from a virus to the tree ---------- */

  /** Lights up the organisms of a virus, or of a group of viruses, on the tree. */
  async showHosts(thing, { record = true } = {}) {
    if (!await this.come()) return;
    const { app, does, viruses, pages } = this, { tree } = app, turn = this.asked, recorded = thing.kind === 'species' ? thing.page ? viruses.links[thing.i] : pages.sorted(viruses.links[thing.i]) : pages.hostsOf(thing), links = recorded.filter(l => l.host.number >= 0);
    const all = new Set(recorded.map(l => l.host)).size, lost = all - new Set(links.map(l => l.host)).size, hosts = [], seen = new Set();
    for (const l of links) {
      if (hosts.length >= MOST) break;
      if (!seen.has(l.host.number)) hosts.push(l);
      seen.add(l.host.number);
    }
    if (!hosts.length) return;
    body.classList.add('busy');
    try {
      await Promise.all(hosts.map(async l => {
        l.p = await tree.locate(l.host.number);
        await tree.open(l.p);
        this.learn(l.host, l.p);
      }));
    } catch {
      if (turn === this.asked) does.toast('Part of the tree did not load. Check your connection and try again.');
      return;
    } finally {
      body.classList.remove('busy');
    }
    if (turn !== this.asked) return;
    const points = [...new Set(hosts.map(l => l.p))], relation = points.length > 1 ? this.common(points) : Math.max(0, tree.parent[points[0]]), stay = this.hosting?.thing === thing;
    does.clear();
    if (thing.kind !== 'species') does.closePanel();
    const { sky } = this, away = this.on && !(sky.tied && sky.treeShows);
    if (this.on) {
      this.turn(false);
      this.light(null);
      sky.part();
    }
    does.leaveCover();
    // where a name alone would not say it: a mosquito carries the virus, and a bat is only thought to have it
    this.hosting = { thing, points, relation, all, lost, how: new Map(hosts.map(l => [l.p, l.how])), named: points.slice(0, NAMED), color: thing.realm?.color || thing.color, meetings: points.length > 1 ? [relation] : [] };
    Object.assign(app, { selected: -1, open: relation, here: -1 });
    if (thing.kind === 'species' && this.thing !== thing) {
      this.thing = thing;
      this.write(thing);
      this.nameHosts(thing);
    }
    body.classList.add('hosting');
    this.badge();
    this.caption();
    this.button();
    this.threads.start(this.hosting);
    does.layOut(true);
    if (!stay) does.today();
    const to = this.viewOfHosts();
    app.openRim = to.rim;
    if (away && !app.camera.calm) {                 // the tree appears, and the view goes from all of it to the place in question
      sky.tree = 0;
      app.camera.showAll();
    }
    does.fly(to);
    if (record) does.write(`${viruses.address(thing)}/hosts`);
    document.title = `Hosts of ${thing.title || thing.name} · Tree of Life`;
    does.say(`${hosts.length} organisms are lit on the tree`);
  }

  viewOfHosts() {
    const { camera } = this.app, { points, relation } = this.hosting;
    return points.length === 1 ? camera.viewOf(points[0]) : relation ? camera.viewOf(relation) : camera.viewOfAll();
  }

  /** The window has another size now, or on a phone the page was closed, so that the tree has more room. */
  reframe() {
    if (this.hosting) this.does.fly(this.viewOfHosts());
  }

  /** The last point that all lines have in common. */
  common(points) {
    const { tree } = this.app, lines = points.map(p => {
      const line = [p];
      for (let q = p; q; q = tree.parent[q]) line.push(tree.parent[q]);
      return line.reverse();
    });
    let i = 0;
    while (lines.every(line => i < line.length && line[i] === lines[0][i])) i++;
    return lines[0][i - 1];
  }

  endHosting() {
    if (!this.hosting) return;
    this.hosting = null;
    body.classList.remove('hosting');
    this.threads.start(null);
    this.caption();
  }

  badge() {
    const { thing } = this.hosting;
    $('#badge').innerHTML = `${this.pages.face(thing)}<b>${escape(thing.title || thing.name)}</b>`;
  }

  /** What the map shows now, and the way back. */
  caption() {
    const { lit, hosting, viruses } = this, box = $('#caption');
    box.hidden = !lit && !hosting;
    body.classList.toggle('captioned', !!lit);
    if (lit) {
      const realms = new Set([...lit.found.keys()].map(i => viruses.genera[viruses.genusOf[i]].realm).filter(r => r.name)).size;
      box.innerHTML = `<div><b>Viruses found in: ${escape(lit.title)}</b><span>${number(lit.found.size)} species${realms > 1 ? `, in ${realms} of the ${viruses.realms.length - 1} realms` : ''}</span></div><div class="acts"><button type="button" data-go="${lit.number}">Show on the tree</button><button type="button" class="close" data-unlight aria-label="Show all viruses again">×</button></div>`;
    } else if (hosting) {
      const { thing, points, all, lost } = hosting, n = points.length, name = thing.title || thing.name, some = n >= MOST && n < all - lost ? `${n} of ${number(all)} organisms, the best known. ` : lost ? `${lost} of ${number(all)} organisms ${lost === 1 ? 'is' : 'are'} not on the tree. ` : '';
      box.innerHTML = `<div><b>${thing.page ? 'What' : 'Where'} ${escape(name)} ${thing.page ? 'infects' : thing.kind === 'species' ? 'was found' : 'were found'}</b><span>${some}<em><i class="solid"></i> related by descent <i class="dots"></i> infected</em></span></div><div class="acts"><button type="button" data-to-viruses>Back to the viruses</button></div>`;
    }
  }

  /** The button on the page that leads to the other map. */
  button() {
    const main = $('#panel [data-show-hosts]');
    if (main) main.textContent = this.hosting ? 'Back to the map of the viruses' : this.viruses.links[+main.dataset.showHosts].filter(l => l.host.number >= 0).length === 1 ? 'Show its host on the tree' : 'Show its hosts on the tree';
    const light = $('#panel [data-light]');
    if (light) light.textContent = this.on && this.lit?.number === +light.dataset.light ? 'Back to the tree' : 'Show them among the viruses';
  }

  /* ---------- the page of an organism ---------- */

  /** Adds the viruses to the page of an organism or a group. */
  async fillPage(p) {
    const error = await this.load().then(() => null, e => e), part = this.app.page.p === p && $('#panel [data-part="viruses"]');
    if (error) console.warn(error.message);
    if (!part) return;
    part.innerHTML = error ? '<p class="dim">The viruses found in it did not load. Check your connection and open this page again.</p>' : this.pages.section(p);
    this.button();
  }

  /* ---------- clicks ---------- */

  /** What is at this point of the screen. */
  at(x, y, label, finger = false) {
    return this.sky.crossing ? null : label?.virus || this.map.at(x, y, finger);
  }

  /** A click on the map of the viruses. */
  click(x, y, label, finger) {
    const thing = this.at(x, y, label, finger);
    if (!thing) return false;
    if (thing.kind === 'species') this.openVirus(thing.i);
    else this.goTo(thing);
    return true;
  }

  /** To a group. What is lit stays lit, and an open page closes. */
  goTo(thing) {
    const { does, map, viruses } = this;
    if (this.thing) {
      this.thing = null;
      map.setOpen(-1);
      does.closePanel();
    }
    map.fly(map.viewOf(thing), null, thing);
    if (!this.lit) does.write(viruses.address(thing));
    document.title = `${thing?.name || 'Viruses'} · Tree of Life`;
  }

  /** Brings the view back to what the path, the card or the page names, after the visitor has moved away. With the hosts of a virus on the tree, it goes back to them. An open page stays. */
  center(thing) {
    const { app } = this;
    this.cancel();
    if (app.panelOn) app.sheets.page.settle(false);
    if (this.hosting) this.reframe();
    else if (app.panelOn) this.toStep(thing);
    else this.goTo(thing);
  }

  /** From the page of a virus to a group of its relatives. The page stays open. */
  async toStep(thing) {
    const { map } = this, s = this.thing;
    if (!this.on) await this.openVirus(s.i);
    map.fly(map.viewOf(thing), null, thing);
    for (const rung of document.querySelectorAll('#panel [data-step]')) rung.ariaCurrent = rung.dataset.step === `${thing.kind}.${thing.i}` ? 'true' : null;
  }

  /** From the hosts on the tree back to where they were asked for. */
  back() {
    const { thing } = this.hosting;
    if (thing.kind === 'species') this.openVirus(thing.i);
    else this.show(thing);
  }

  /** The × of the page. */
  closed() {
    if (this.hosting) {
      this.thing = null;
      this.caption();
      return;
    }
    if (!this.thing) return;
    this.thing = null;
    this.map.setOpen(-1);
  }

  thingOf(key) {
    const [kind, i] = key.split('.');
    const { realms, groups, families, subfamilies, genera } = this.viruses;
    return { realm: realms, group: groups, family: families, subfamily: subfamilies, genus: genera }[kind]?.[+i] ?? this.viruses.species(+i);
  }

  listen() {
    const { does } = this;
    $('#to-viruses').onclick = () => this.show();
    $('#to-tree').onclick = () => does.home();
    $('#stage').addEventListener('pointerleave', () => this.hover(null));
    document.addEventListener('click', e => {
      const on = name => e.target.closest?.(`[data-${name}]`), about = on('about'), virus = on('virus'), go = on('virus-go'), hosts = on('show-hosts'), group = on('show-group'), light = on('light'), all = on('all'), step = on('step'), center = on('virus-center');
      if (about) {
        this.aboutPart(about.dataset.about);
        $('#about').scrollTop = 0;
      } else if (step) this.toStep(this.thingOf(step.dataset.step));
      else if (center) this.center(this.thingOf(center.dataset.virusCenter));
      else if (virus) this.openVirus(+virus.dataset.virus);
      else if (go && !(e.metaKey || e.ctrlKey || e.shiftKey)) {
        e.preventDefault();
        const thing = this.thingOf(go.dataset.virusGo);
        if (thing.kind === 'species') this.openVirus(thing.i);
        else if (this.on) this.goTo(thing);
        else this.show(thing);
      } else if (hosts) {
        const s = this.viruses.species(+hosts.dataset.showHosts);
        if (this.hosting) this.openVirus(s.i);
        else this.showHosts(s);
      } else if (group) this.showHosts(this.thingOf(group.dataset.showGroup));
      else if (light && !(light.href && (e.metaKey || e.ctrlKey || e.shiftKey))) {
        e.preventDefault();
        const { light: of, size, title, only } = light.dataset;
        if (this.on && this.lit?.number === +of && e.target.closest('#panel')) does.open(+of);
        else this.showViruses({ number: +of, size: +size, title, only });
      } else if (on('unlight')) this.show();
      else if (on('to-viruses')) this.back();
      else if (all) {
        $('#panel .hosts').classList.remove('short');
        all.remove();
      } else if (on('virus-home')) this.show();
      const row = on('go') && on('host'), host = row && this.viruses.hosts.find(h => h.number === +row.dataset.host && h.name === row.dataset.name);
      if (host && host.how & HOST.scattered) does.gather(this.looseOf(host));
      if (e.target.closest('#badge') && this.hosting?.thing.kind === 'species') {
        if (!this.app.panelOn) {
          this.thing = this.hosting.thing;
          this.write(this.thing);
        }
        $('#panel').scrollTop = 0;
      }
    });
    document.addEventListener('toggle', e => {
      const box = e.target.querySelector?.('[data-every]');
      if (!box || !e.target.open || box.innerHTML) return;
      box.innerHTML = this.pages.every(...box.dataset.every.split('.').map(Number));
    }, true);
    const over = e => {
      const host = this.hosting && e.target.closest?.('[data-host]'), at = host ? this.hosting.points.find(p => this.app.tree.number[p] === +host.dataset.host) ?? -1 : -1;
      this.threads.light(at);
      if (this.hosting) {
        does.hover(at);
        $('#tip').hidden = true;      // its name is in the list already
      }
    };
    $('#panel').addEventListener('pointerover', over);
    $('#panel').addEventListener('pointerleave', () => {
      this.threads.light(-1);
      if (this.hosting) does.hover(-1);
    });
    // a group in the card, or a step on the page of a virus, lights up on the map while the pointer is on it. Only once the pointer moves, because the card opens below it
    for (const [box, name] of [['#vcard', 'virus-go'], ['#panel', 'step']]) {
      $(box).addEventListener('pointermove', e => {
        const on = this.on && e.pointerType !== 'touch' && e.target.closest(`[data-${name}]`), thing = on && this.thingOf(on.getAttribute(`data-${name}`));
        this.map.point(thing && thing.kind !== 'species' ? thing : null);
      });
      $(box).addEventListener('pointerleave', () => this.map.point(null));
    }
    const fold = small => {
      $('#vcard').classList.toggle('small', small);
      $('#open-why').setAttribute('aria-expanded', !small);
      this.map.point(null);
      this.layOut();
      $(small ? '#open-why' : '#fold-why').focus({ preventScroll: true });
    };
    $('#open-why').onclick = () => fold(false);
    $('#fold-why').onclick = () => fold(true);
  }

  /* ---------- addresses ---------- */

  /** `#viruses`, `#viruses/Riboviria`, `#virus/Lyssavirus_rabies`, also with its number at ICTV behind it (see `favorite` in data.js), either of these with `/hosts`, and `#viruses/in/`
   *  with the address of an organism or a group of the tree. */
  async follow(hash) {
    if (!await this.come()) return undefined;
    const { app, does, viruses } = this, [, , rest = '', hosts] = /^#(virus|viruses)\/(.+?)(\/hosts)?$/.exec(hash) ?? [], [, of] = /^in\/(.+)$/.exec(rest) ?? [], turn = this.asked, record = { record: false };
    if (!rest) return this.show(null, record);
    if (of) {
      let what = null;
      try {
        const number = await does.numberAt(`#${of}`), loose = app.names.scattered.get(number);
        if (number >= 0) {
          const p = await app.tree.locate(number), only = loose && decodeURIComponent(of).replaceAll('_', ' ') === loose.name ? loose.name : '';
          what = { number, size: app.tree.size[p], title: only ? loose.common[0] || only : app.names.title(p), only };
        }
      } catch { /* told below */ }
      if (turn !== this.asked) return undefined;
      if (what) return this.showViruses(what, record);
      does.toast('This link leads to something that is not in this version of the tree.');
      return this.show(null, record);
    }
    const thing = viruses.named(rest);
    if (!thing) {
      does.toast('This link leads to a virus or a group that is not in this version of the official list.');
      return this.show(null, record);
    }
    return hosts ? this.showHosts(thing, record) : this.show(thing, record);
  }

  /** Opens a favorite. Unlike a link, it leaves the visitor where they are if there is no such virus or group any more. */
  async openSaved(address) {
    if (!await this.come()) return;
    const thing = this.viruses.named(address.replace(/^#\w+\//, ''));
    if (thing) await this.show(thing);
    else this.does.toast('That is no longer in the official list of viruses. It was taken out, split, or joined with another.');
  }

  /* ---------- every frame ---------- */

  /** Before the camera of the tree moves. */
  step(seconds, ms) {
    const { map, sky, app, does } = this;
    if (!map) return;
    sky.step(seconds);
    if (!this.on) {
      map.rest(seconds);
      return;
    }
    if (map.camera.flight) this.rested = app.input.at;
    const moving = map.step(seconds, ms);
    if (sky.tied) {
      sky.followViruses();
      if (moving && sky.tree && sky.treeShows) does.changed();
    }
    if (moving) {
      this.moved = true;
      if (map.hovered) this.hover(null);
    } else if (this.moved) {
      this.moved = false;
      app.input.moves = true;       // something else may be under the pointer now
    }
    if (!moving || ms - (this.seenAt || 0) > 220) {
      this.seenAt = ms;
      this.updateHere();
    }
  }

  /** After the camera of the tree has moved. */
  after() {
    const { map, sky } = this;
    if (!map) return;
    if (!this.on && sky.tied) sky.followTree();
    sky.signs();
  }

  /** How much of the tree is visible. */
  get veil() {
    return this.sky?.tree ?? 1;
  }

  /** How bright the night sky is. Behind something that stands out it is darker. */
  get night() {
    return this.sky ? 1 - .5 * this.map.hush * this.sky.light : 1;
  }

  /** How far the stars behind everything have moved. `tree`: because of the map of the tree. */
  drift(tree) {
    return this.sky?.moved(tree) ?? tree;
  }

  draw(time, dpr) {
    const { sky } = this;
    if (sky?.glow && sky.islandsShow) this.map.draw(sky.light, time, dpr);
  }

  updateHere() {
    const here = this.map.findHere();
    if (here === this.here) return;
    this.here = here;
    this.map.point(null);             // the card gets other rows
    const { pill, title, under = '', html } = this.pages.card(here), card = $('#vcard'), trail = $('#trail');
    $('#open-why b').textContent = pill;
    renew(card.querySelector('h2'), here ? this.pages.center(here, title) : escape(title));
    card.querySelector('.under').textContent = under;
    card.querySelector('.rest').innerHTML = html;
    trail.hidden = !here || !!this.lit;
    if (here) {
      const steps = this.viruses.line(here), last = steps.length - 1, title = g => escape(g.name || 'No realm yet'), goes = g => `type="button" data-virus-go="${g.kind}.${g.i}"`;
      for (let many = innerWidth < 1100 ? 3 : 4; many; many--) {        // as many names as there is room for, and a dot for each of the others
        renew(trail, `<ol><li class="step"><button type="button" data-virus-home>All viruses</button></li>${steps.map((g, i) => (i === last ? `<li class="step">${this.pages.center(g, g.name || 'No realm yet', ' aria-current="true"')}</li>` : !i || i > last - many ? `<li class="step"><button ${goes(g)}>${title(g)}</button></li>` : `<li><button ${goes(g)} class="dot" title="${title(g)}" aria-label="${title(g)}"></button></li>`)).join('')}</ol>`);
        if (trail.firstChild.scrollWidth <= trail.firstChild.clientWidth) break;
      }
      trail.firstChild.scrollLeft = trail.firstChild.scrollWidth;
    }
    this.map.covers = this.covers();
    this.map.changed = true;
  }

  /** What the pointer is on. What comes under it by chance at the end of a flight does not count, before the pointer moves. */
  hover(at) {
    const { map } = this, tip = $('#tip'), under = at && at !== this.rested && document.elementFromPoint(...at), thing = under && $('#stage').contains(under) ? this.at(...at, under.closest('.vlabel')?.label) : null;
    map.point(thing?.kind === 'group' ? thing : null);
    if (thing !== map.hovered) {
      map.hovered = thing;
      tip.hidden = !thing;
      $('#stage').style.cursor = thing ? 'pointer' : '';
      if (thing) tip.innerHTML = map.tip(thing);
    }
    if (thing) tip.style.transform = `translate3d(${Math.min(at[0] + 16, innerWidth - 290)}px,${Math.min(at[1] + 18, innerHeight - 84)}px,0)`;
  }
}
