// Facts about well-known organisms that were written by hand, each from a published study: site/data/studies.json. README.md has the rules for them.
//
// of        { id: { name, facts, see } }. The id is that of the address of a page: "p54833" in "#Tyrannosaurus_rex.p54833".
//   facts   [label, text, ...keys of sources]. In a text, *words* are written in the italics of science, and [words](#address) leads to another page.
//   see     the id of a well-known species. The page of its genus shows the facts of that species too.
// sources   { key: [study, address] }

import { text } from './bytes.js';
import { markup } from './tours.js';

/** The id of a point, such as "p54833", or '' if it has no name of its own. */
const idOf = (names, p) => (p > 0 && names.about(p).name ? names.address(p).split('.').at(-1) : '');

export class Studies {
  constructor(read) {
    Object.assign(this, { read, loading: null });
  }

  /** Loads them when they are first needed. */
  load() {
    this.loading ||= this.read('studies.json').then(bytes => JSON.parse(text.decode(bytes))).catch(error => {
      this.loading = null;          // the next page tries again
      throw error;
    });
    return this.loading;
  }

  /** What they say on the page of a point: { own, species, group }, each { name, address, facts: [{ label, says, sources }] } or null.
   *  `species` is a well-known one of this genus, `group` the closest extinct group around it that has facts, with its point `p`. `says` is HTML. */
  async of(p, { tree, names }) {
    const { of, sources } = await this.load(), entry = of[idOf(names, p)], told = new Set((entry?.facts || []).map(([label]) => label));
    const part = (id, skip = new Set()) => {
      const { name, facts } = of[id], left = facts.filter(([label]) => !skip.has(label));
      return left.length ? { name, address: `#${encodeURIComponent(name.replaceAll(' ', '_'))}.${id}`, facts: left.map(([label, words, ...keys]) => ({ label, says: markup(words), sources: keys.map(key => sources[key]) })) } : null;
    };
    let group = null;
    for (let q = tree.parent[p]; q > 0 && tree.isExtinct(q); q = tree.parent[q]) {
      const id = idOf(names, q);
      if (!of[id]?.facts) continue;
      group = part(id, told);
      if (group) group.p = q;
      break;
    }
    return { own: entry?.facts ? part(idOf(names, p)) : null, species: entry?.see ? part(entry.see, told) : null, group };
  }
}
