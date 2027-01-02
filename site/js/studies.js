// Facts about well-known organisms and explanations of words that were written by hand, each from a published study: site/data/studies.json.
// README.md has the rules for them.
//
// of        { id: { name, facts, see } }. The id is that of the address of a page: "p54833" in "#Tyrannosaurus_rex.p54833".
//   facts   [label, text, ...keys of sources]. In a text, *words* are written in the italics of science, and [words](#address) leads to another page.
//   see     the id of a well-known species. The page of its genus shows the facts of that species too.
// words     { id: { name, word, ask, answer, text } }. What a word in the introduction of this page means, such as "protists" on the page of the eukaryotes.
//   word    the word without its ending. In the introduction it gets a "?" that leads to the explanation.
//   ask, answer   the question that it answers, and the answer in a few words. Both stand below the first list of groups, also if there is no introduction.
//   text    [paragraph, ...keys of sources]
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
   *  `species` is a well-known one of this genus, `group` the closest extinct group around it that has facts, with its point `p`. `says` is HTML.
   *  And `word`: { word, ask, answer, text: [{ says, sources }] } or null. */
  async of(p, { tree, names }) {
    const { of, words = {}, sources } = await this.load(), entry = of[idOf(names, p)], word = words[idOf(names, p)], told = new Set((entry?.facts || []).map(([label]) => label));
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
    return { own: entry?.facts ? part(idOf(names, p)) : null, species: entry?.see ? part(entry.see, told) : null, group,
      word: word ? { ...word, text: word.text.map(([words, ...keys]) => ({ says: markup(words), sources: keys.map(key => sources[key]) })) } : null };
  }

  /** An introduction in which the first place with the word is a button. `html` comes from clean() in live/wikipedia.js, so its tags have no attributes that the word could be in. */
  mark(html, { word, ask }) {
    return html.replace(new RegExp(`\\b${word}\\w*`, 'i'), found => `<button type="button" class="ask" data-explain title="${ask}">${found}</button>`);
  }
}
