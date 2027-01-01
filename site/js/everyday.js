// Diseases and everyday words in the search box. "Tetanus" is not the name of an organism, and "seagull" not one of its names in the lists, but people type these words. The words are in
// site/data/everyday.json, written by pipeline/everyday.mjs from two tables that were made by hand, see pipeline/README.md.

/** The words in the form in which search.js compares the names of organisms, but without a scientific name. Each has:
 *  word: the main name; also: its true second names; disease: whether it is in the table of diseases;
 *  parts: what to say about it, [{ says, on: organisms and groups, viruses, source, page }], all of them by their scientific names. */
export function entries({ words }) {
  return words.map(({ word, also = [], find = [], known, disease = false, parts }) => ({ number: word, name: '', common: [word, ...also, ...find], older: [], fame: known, flags: 0, word, also, disease, parts }));
}

/** An entry as the answer to a question. whole: the question is one of its names, and not only a part of one. as: the name by which it is shown, which is the one that fits if it is a
 *  true name. `same` compares two names, `starts` says whether a name has what was typed. */
export function answered(e, same, starts) {
  const as = e.common.find(same);
  return { ...e, whole: !!as, as: as ?? [e.word, ...e.also].find(starts) ?? e.word };
}
