// The viruses: every species of the official list and every group in it, from the genus to the realm, and where each one is on the map (map.json), which organisms it was
// recorded in (hosts.json), and everything that was written by hand (texts.json). See README.md, "Viruses".

import { text } from '../bytes.js';
import { words } from '../search.js';
import { REALM, shade } from './color.js';

const plain = s => words(s).join(' ');
/** The addresses of the viruses, see `address`. Those that end with `/hosts` show the hosts on the tree. */
export const VIRUS = /^#virus(es)?(\/|$)/;
/** The ranks between the realm and the family, from wide to narrow. */
export const RANKS = ['kingdom', 'phylum', 'subphylum', 'class', 'order', 'suborder'];
const SPREAD = [30, 20, 13, 9, 6, 4];        // how much the colors of neighboring branches differ, on each level
/** How the tree shows a host. 0: itself, and the others can come together. */
export const HOST = { genus: 1, group: 2, scattered: 4 };          // only its genus is there, the record names only a group, the group is not one single branch

/** The smallest circle around some discs, near enough. */
function circle(discs) {
  let x = 0, y = 0, r = 0;
  for (const d of discs) [x, y] = [x + d.dx / discs.length, y + d.dy / discs.length];
  for (let i = 1; i < 160; i++) {
    let far = null, most = -1;
    for (const d of discs) {
      const reach = Math.hypot(d.dx - x, d.dy - y) + d.r;
      if (reach > most) [far, most] = [d, reach];
    }
    r = most;
    const away = most - far.r;
    if (away > 1e-6) [x, y] = [x + (far.dx - x) / away * most / (i + 1) * .5, y + (far.dy - y) / away * most / (i + 1) * .5];
  }
  for (const d of discs) r = Math.max(r, Math.hypot(d.dx - x, d.dy - y) + d.r);
  return { dx: x, dy: y, r };
}

export class Viruses {
  /** read: gives the bytes of a file in site/data. version: the one of the tree, because the places of the hosts belong to it. */
  async start(read, version) {
    const [map, hosts, texts] = await Promise.all(['map', 'hosts', 'texts'].map(async name => JSON.parse(text.decode(await read(`viruses/${name}.json`))))), { release, places, genomes, origins } = map;
    Object.assign(this, { release, places, genomes, origins, sources: texts.sources, texts: texts.groups });

    // rootX, rootY: where the branches of the realm start
    const named = list => list.map(([rank, name]) => ({ rank: RANKS[rank], name }));
    this.realms = map.realms.map(([name, n, r, x, y, also], i) => ({ kind: 'realm', i, name: name === '?' ? '' : name, key: name, also: named(also), n, r, x: 0, y: 0, rootX: x, rootY: y, color: REALM[name] ?? REALM.other, families: [], groups: [], parent: null }));
    // the groups between the realm and its families. `names`: two ranks with the same members are one group here, so it can have several names
    this.groups = map.groups.map(([names, parent, realm, x, y], i) => {
      const own = named(names), { rank, name } = own.at(-1);
      return { kind: 'group', i, name, rank, names: own, realm: this.realms[realm], at: parent, rootX: x, rootY: y, n: 0, families: [], groups: [], parent: null };
    });
    for (const g of this.groups) {
      g.parent = g.at < 0 ? g.realm : this.groups[g.at];
      g.parent.groups.push(g);
    }
    for (const g of this.groups) {                     // parents come first, so their colors are known
      const level = this.above(g).length - 1, many = g.parent.groups.length;
      g.turn = (g.parent.turn || 0) + (many > 1 ? ((g.parent.groups.indexOf(g) * .618 + .25) % 1 - .5) * 2 * SPREAD[level] : 0);
      g.color = shade(g.realm.color, g.turn);
    }
    // `alone`: a subfamily that has no family yet. It is drawn like a family
    this.families = map.families.map(([name, realm, x, y, r, n, at, also, alone], i) => {
      const family = { kind: 'family', i, name, rank: alone ? 'subfamily' : 'family', realm: this.realms[realm], parent: at < 0 ? this.realms[realm] : this.groups[at], also: named(also), dx: x, dy: y, r, n, genera: [], subfamilies: [] };
      family.color = family.parent.color;
      for (let g = family.parent; g; g = g.parent) {
        g.families.push(family);
        if (g.kind === 'group') g.n += n;
      }
      return family;
    });
    let first = 0;
    this.subfamilies = map.subfamilies.map((name, i) => ({ kind: 'subfamily', i, name, n: 0, genera: [] }));
    this.genera = map.genera.map(([name, at, x, y, r, n, sub], i) => {
      const family = this.families[at], genus = { kind: 'genus', i, name, family, subfamily: this.subfamilies[sub] || null, parent: family, realm: family.realm, color: family.color, dx: family.dx + x, dy: family.dy + y, r, n, first };
      family.genera.push(genus);
      if (genus.subfamily) {
        const s = genus.subfamily;
        Object.assign(s, { family, parent: family, realm: family.realm, color: family.color, n: s.n + n });
        if (!s.genera.length) family.subfamilies.push(s);
        s.genera.push(genus);
      }
      first += n;
      return genus;
    });
    for (const g of this.groups) Object.assign(g, circle(g.families));
    for (const s of this.subfamilies) Object.assign(s, circle(s.genera));
    this.count = first;
    const bytes = Uint8Array.from(atob(map.at), c => c.charCodeAt(0)), at = new DataView(bytes.buffer);
    this.dx = new Float32Array(first);
    this.dy = new Float32Array(first);
    for (let i = 0; i < first; i++) {
      this.dx[i] = at.getInt16(i * 4, true) / 128;
      this.dy[i] = at.getInt16(i * 4 + 2, true) / 128;
    }
    this.genusOf = new Uint16Array(first);
    for (const g of this.genera) this.genusOf.fill(g.i, g.first, g.first + g.n);

    this.lines = map.species.split('\n');
    this.known = new Map();
    const row = new Map(this.lines.map((line, i) => [line.slice(0, line.indexOf('\t')), i]));
    this.pages = new Map(texts.pages.map(page => [row.get(page.species), page]));          // the best known first
    this.connect(hosts, version);
    return this;
  }

  /** Notes for each organism which viruses were recorded in it. For the viruses with a written page, only the hosts on that page count, in both directions.
   *  The numbers of the tree change with every version of it. If the two files do not fit together, the hosts still have their names, but no place. */
  connect({ version, list, species, hosts, links }, tree) {
    const lines = links.split('\n');
    if (list !== this.release || species !== this.count || lines.length !== this.count) throw Error('The hosts belong to another list of viruses');
    this.hosts = hosts.map(([name, id, number, how, more]) => ({ name, id, number: version === tree ? number : -1, how, genus: how & HOST.genus ? more : '', rank: how & HOST.group ? more : 'species', viruses: [] }));
    const byId = new Map(this.hosts.map(h => [h.id, h]));
    this.links = lines.map((line, i) => this.pages.get(i)?.hosts.map(([, id, how, source]) => ({ host: byId.get(id), how, source })) ?? (line ? line.split(' ').map(h => ({ host: this.hosts[+h], how: '', source: 'vhdb' })) : []));
    this.links.forEach((list, i) => {
      for (const { host, how } of list) host.viruses.push({ i, how });
    });
    this.placed = this.hosts.filter(h => h.number >= 0 && h.viruses.length).sort((a, b) => a.number - b.number);
    this.recorded = { species: lines.filter(Boolean).length, hosts: this.hosts.length, placed: this.hosts.filter(h => h.number >= 0).length };
  }

  /** One species. */
  species(i) {
    let s = this.known.get(i);
    if (!s) {
      const [name, virus, short, genome, origin, records, id] = this.lines[i].split('\t'), genus = this.genera[this.genusOf[i]];
      s = { kind: 'species', i, name, virus, short, genome: this.genomes[+genome], origin: this.origins[+origin], records: records ? records.split(' ') : [], id, genus, family: genus.family, realm: genus.realm, page: this.pages.get(i) || null, parent: genus, color: genus.color };
      const said = s.page?.name || virus || name;
      s.title = /^[a-z]+([ -]|$)/.test(said) ? said[0].toUpperCase() + said.slice(1) : said;         // not "ssRNA phage"
      this.known.set(i, s);
    }
    return s;
  }

  /** Puts the islands next to each other, for a wide or a tall window. */
  arrange(wide) {
    const places = this.places[wide ? 'wide' : 'tall'];
    if (this.size === places.size) return false;
    Object.assign(this, { size: places.size, wide });
    for (const realm of this.realms) [realm.x, realm.y] = places[realm.key];
    for (const group of [...this.groups, ...this.families, ...this.subfamilies, ...this.genera]) {
      group.x = group.realm.x + group.dx;
      group.y = group.realm.y + group.dy;
    }
    return true;
  }

  /** The groups around a group, from the realm down. */
  above(group) {
    const line = [];
    for (let g = group.parent; g; g = g.parent) line.unshift(g);
    return line;
  }

  /** Where the branches of a realm or of a group start. */
  rootOf(group) {
    const { x, y } = group.realm || group;
    return [x + group.rootX, y + group.rootY];
  }

  xOf(i) {
    return this.genera[this.genusOf[i]].realm.x + this.dx[i];
  }

  yOf(i) {
    return this.genera[this.genusOf[i]].realm.y + this.dy[i];
  }

  /** The range of species inside a group or a species. They follow each other in the files. */
  range(group) {
    if (!group) return [0, this.count];
    if (group.kind === 'species') return [group.i, group.i + 1];
    if (group.kind === 'genus') return [group.first, group.first + group.n];
    const genera = group.genera || [group.families[0].genera[0], group.families.at(-1).genera.at(-1)], a = genera[0], b = genera.at(-1);
    return [a.first, b.first + b.n];
  }

  /** What is around a group, from the realm down to itself. A genus without a family has none here. */
  line(group) {
    return [...this.above(group), group].filter(g => g.kind !== 'family' || g.name);
  }

  /** The same with the steps that the map does not show, for the page of a virus. */
  lineage(species) {
    const line = this.line(species), at = line.indexOf(species.genus);
    if (species.genus.subfamily) line.splice(at, 0, species.genus.subfamily);
    return line;
  }

  /** All viruses recorded in an organism, or in anything inside a group: Map from the species to how it is connected. `hosts`: in what they were recorded.
   *  `only`: E. coli is not one single branch of the tree, so there its name decides. */
  of(number, size, only = '') {
    const list = only ? this.hosts.filter(h => h.name === only) : this.placed;
    let low = 0, high = only ? 0 : list.length;
    while (low < high) {
      const mid = low + high >> 1;
      if (list[mid].number < number) low = mid + 1;
      else high = mid;
    }
    const found = new Map(), hosts = [];
    for (; low < list.length && (only || list[low].number < number + Math.max(1, size)); low++) {
      hosts.push(list[low]);
      for (const { i, how } of list[low].viruses) if (!found.has(i) || !how) found.set(i, how);
    }
    return { found, hosts };
  }

  /** The best answers to a question, from the official names, the everyday names of the viruses, and the names of the groups. */
  find(question, most = 6) {
    const asked = plain(question);
    if (asked.length < 2) return [];
    const inside = ` ${asked}`, found = [], add = (thing, worth, strong = false, as = '') => found.push({ thing, worth, strong, as }), fits = name => {
      const own = plain(name);
      return own === asked ? 100 : own.startsWith(asked) ? 60 : ` ${own}`.includes(inside) ? 40 : 0;
    };
    for (const [i, page] of this.pages) {
      const best = Math.max(fits(page.name), fits(page.species), ...(page.also || []).map(fits), fits(this.species(i).virus), fits(this.species(i).short) === 100 ? 90 : 0);
      if (best) add(this.species(i), best + 60, best >= 90 || `${plain(page.name)} `.startsWith(`${asked} `));
    }
    for (const group of [...this.realms, ...this.groups, ...this.families, ...this.subfamilies, ...this.genera]) {
      const names = group.name ? this.namesOf(group) : [], fit = Math.max(0, ...names.map(fits));
      if (fit) add(group, fit + { realm: 30, group: 16, family: 12, subfamily: 4, genus: 0 }[group.kind] + (fit === 100 ? 40 : 0), fit === 100, fits(group.name) < fit ? `Also ${names.find(name => fits(name) === fit)}` : '');
    }
    if (asked.length > 2) {
      this.index ??= this.lines.map(line => {
        const [name, virus, short] = line.split('\t');
        return ` ${plain(name)} \t ${plain(virus)} \t ${plain(short)} `;
      });
      for (let i = 0, n = 0; i < this.count && n < 400; i++) {
        const at = this.index[i].indexOf(inside);
        if (at < 0 || this.pages.has(i)) continue;
        n++;
        const whole = this.index[i].includes(` ${asked} \t`) || this.index[i].endsWith(`\t ${asked} `);
        add(this.species(i), (whole ? 70 : 30) + Math.min(15, this.links[i].length) - this.index[i].length * .05, whole);
      }
    }
    return found.sort((a, b) => b.worth - a.worth).slice(0, most).map(f => ({ ...f.thing, thing: f.thing, strong: f.strong, as: f.as }));
  }

  /** What was written about a group: { short: its best-known members, says: what it is, shares: [what its members have in common, sources] }. Most have nothing. */
  toldOf(group) {
    return this.texts[group.name || (group.kind === 'realm' ? 'No realm' : '')] ?? {};
  }

  /** Every name of a group: two ranks with the same members share one place on the map. */
  namesOf(group) {
    return group.names ? group.names.map(n => n.name) : group.also?.length ? [group.name, ...group.also.map(n => n.name)] : [group.name];
  }

  /** The address of a group, and back. */
  address(thing) {
    return thing ? thing.kind === 'species' ? `#virus/${encodeURIComponent(thing.name.replaceAll(' ', '_'))}` : `#viruses/${encodeURIComponent(thing.name || (thing.kind === 'realm' ? 'No_realm' : ''))}` : '#viruses';
  }

  /** `name`: as in an address. Null if there is nothing with this name. */
  named(name) {
    let wanted = '';
    try {
      wanted = plain(decodeURIComponent(name).replaceAll('_', ' '));
    } catch { /* a broken address */ }
    if (!wanted) return null;
    if (wanted === 'no realm') return this.realms.find(r => !r.name);
    const group = [...this.realms, ...this.groups, ...this.families, ...this.subfamilies, ...this.genera].find(g => g.name && this.namesOf(g).some(n => plain(n) === wanted));
    if (group) return group;
    const i = this.lines.findIndex(line => plain(line.slice(0, line.indexOf('\t'))) === wanted);
    return i < 0 ? null : this.species(i);
  }
}
