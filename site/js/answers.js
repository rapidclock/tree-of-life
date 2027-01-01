// What the search box shows for a question, and in which order: the names of organisms, the viruses, corrected spellings, and what is said about diseases and everyday words.
// finder.js draws it.

import { capital, inside } from './words.js';

/** So many names of organisms stand before the viruses if the viruses come second: at the map of the viruses, and at the tree. */
const FEW = [3, 6];
/** So many diseases are offered of which only a part was typed: if the part is a word of their names ("fever"), and if it is only the beginning of one. */
const OFFERED = [8, 3];
/** Only the word itself, and questions about a virus. */
const VIRUS = /^virus(es)?$/i, VIRAL = /^viru?$|virus|viral|viroid|phages?\b/i;
const AWAY = 'Viruses are not on this tree.', ELSEWHERE = `${AWAY} They have a map of their own. To see it, open the menu “Tree of Life” and choose “Viruses”.`;
const LOST = 'The viruses did not load. Check your connection and type again.';

const key = e => (e.thing ? `virus ${e.name}` : `${e.number} ${e.name}`);
/** An everyday word without a sentence is simply one more name of its organisms. */
const plain = e => !e.parts.some(part => part.says);

/** A disease or an everyday word, part by part: [{ says, rows, names, note, source, page }]. `rows`: its organisms and viruses. If it was found by a second name, the first sentence says so.
 *  `viruses`: see virus/side.js. Without them, only their names are given, with a note. */
function told({ word, also, as, parts }, search, viruses) {
  return Promise.all(parts.map(async ({ says = '', on = [], viruses: vs = [], source, page }, i) => {
    const [organisms, infecting] = await Promise.all([Promise.all(on.map(name => search.named(name))), viruses ? Promise.all(vs.map(name => viruses.named(name))).catch(() => null) : []]);
    return { says: says && !i && also.includes(as) ? `“${capital(as)}” is another name for ${word}. ${says}` : says, rows: [...organisms, ...infecting ?? []].filter(Boolean), names: viruses ? [] : vs, note: !infecting ? LOST : vs.length && !viruses ? AWAY : '', source, page };
  }));
}

/** The name of a virus may be misspelled too ("norovrius"): { text, cost }, or null. It is only looked for if nothing fits what was typed, or if that says "virus", and a disease always comes
 *  first if it has all the words. If a corrected spelling leads to an organism, the virus must say "virus" too, and be at least as close to what was typed. */
function misspelled(question, { list, near, meant }, viral, viruses) {
  const part = meant[0]?.part, fixed = (part || !list[0]?.word) && (near || !list.length || viral) ? viruses.meant(question) : null;
  return fixed && near && !part && !(/virus|phage/.test(fixed.text) && fixed.cost <= meant[0].cost) ? null : fixed;
}

/** The list from top to bottom: { pieces, more }. A piece is a small heading { head }, a remark { note }, an answer that can be chosen { e, asked }, where `asked` is what it was found by,
 *  or a disease or everyday word with its answers { about }, see `told`. more: how many other names fit.
 *  `answer`: from NameSearch.find. `viruses`: only the search box of the map has them. */
export async function arrange(question, answer, search, viruses = null) {
  const { list, near, meant, asked, part, total, named } = answer, pieces = [];
  if (answer.short) return { pieces, more: 0 };
  question = question.trim().replace(/^the\s+(?=\S)/i, '');
  const typed = viruses?.find(question) ?? [];
  if (VIRUS.test(question)) return { pieces: [...viruses?.on ? [] : [{ note: ELSEWHERE }], ...typed.map(e => ({ e, asked: '' }))], more: 0 };

  const exact = list.slice(near), viral = VIRAL.test(question), fixed = viruses && !typed.length ? misspelled(question, answer, viral, viruses) : null, found = fixed ? viruses.find(fixed.text) : typed;
  // whether the question is about a virus, and whether the viruses stand first
  const sure = typed.length > 0 && (viral || !exact.length || typed.some(v => v.strong)), first = typed.length > 0 && (viral || !exact.length || (!named && (sure || viruses.on)));

  // what is said about the words that fit as a whole. Diseases and words of which only a part was typed are offered
  const said = new Map(await Promise.all(list.filter(e => e.word && (e.whole || plain(e))).map(async e => [e, await told(e, search, viruses)])));
  const rows = e => (said.has(e) ? said.get(e).flatMap(p => p.rows) : e.word ? [] : [e]), explained = new Map([...said.keys()].flatMap(rows).map(row => [row.name, row])), offered = e => e.word && !said.has(e);
  // the types of hepatitis do not have to be offered below hepatitis, where their viruses stand already, nor chestnut blight beside the fungus with the same name. A disease without
  // organisms is no help where only these can be chosen
  const useless = e => {
    const names = e.parts.flatMap(p => [...p.on ?? [], ...viruses ? p.viruses ?? [] : []]), same = name => name.toLowerCase() === e.as.toLowerCase();
    return names.length ? names.every(name => explained.has(name)) || exact.some(o => names.includes(o.name) && o.common.some(same)) : !viruses;
  };

  const shown = new Set();
  let offers = 0;
  const put = (e, by) => {
    if (offered(e)) {
      if (!useless(e) && offers++ < OFFERED[` ${e.as} `.toLowerCase().includes(` ${by.toLowerCase()} `) ? 0 : 1]) pieces.push({ e, asked: by });
      return;
    }
    const fresh = rows(e).filter(row => !shown.has(key(row)));
    if (e.word && !plain(e)) pieces.push({ about: said.get(e) });
    else for (const row of fresh) pieces.push({ e: row, asked: by });
    for (const row of fresh) shown.add(key(row));
  };
  /** Some answers, with a heading if there are any. */
  const under = (head, answers, by = asked) => {
    const at = pieces.length;
    for (const e of answers) put(e, by);
    if (head && pieces.length > at) pieces.splice(at, 0, { head });
  };
  const infected = () => under(fixed ? `Did you mean “${fixed.text}”?` : [...explained.values()].some(row => row.thing) ? 'Other viruses' : 'Viruses', found.filter(v => !explained.has(v.name)), question);
  const corrected = () => {
    let at = 0;
    for (const { text, many, part } of meant) {
      const answers = list.slice(at, at += many), [{ word, name }] = answers, words = `“${word || text === name ? text : inside(text)}”`;
      // if a virus is meant, only a disease is worth a hint, and names with a part of the words are not needed if viruses have them all
      if (part ? !found.length : word || !(sure || fixed)) under(part ? `Names with ${words}` : `${pieces.some(p => /^Did you mean/.test(p.head)) ? 'Or' : 'Did you mean'} ${words}?`, answers, text);
    }
  };

  if (fixed) infected();
  if (!first) corrected();
  // a disease comes before everything else, unless organisms have the same name and are better known, such as the thrushes
  const top = exact.filter((e, i) => said.has(e) && !plain(e) && exact.slice(0, i).flatMap(rows).every(row => rows(e).includes(row)));
  under('', top);
  const rest = exact.filter(e => !top.includes(e));
  if (first) {
    infected();
    under('Diseases', rest.filter(e => offered(e) && e.disease));
    corrected();
    under('On the tree', rest.filter(e => !offered(e)));
  } else {
    under(part && !top.length ? `Names with “${part}”` : near ? 'Names that fit exactly' : top.length ? 'Other names that fit' : '', found.length && !fixed ? rest.slice(0, FEW[viruses.on ? 0 : 1]) : rest);
    if (!fixed) infected();
  }
  if (!pieces.length && viral && !viruses) pieces.push({ note: ELSEWHERE });
  return { pieces, more: Math.max(0, total - exact.filter(e => !e.word && shown.has(key(e))).length) };
}
