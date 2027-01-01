// Captions of pictures come from other websites, and some are as long as an article. At first, a page shows only the beginning of a long one.

const WHOLE = 240;                  // characters. Up to here, a text is shown as it is
const ROOM = 170;                   // characters that a longer one gets at first
const LONGEST = 300;                // characters that its first sentence may have if it does not fit into that

// A full stop after one of these does not end a sentence. Neither does one after a single letter ("C. tetani"), a small number ("1. Male", "Fig. 2b.") or letters with full stops ("U.S.").
const SHORT = new Set(`abb acad aff al alt approx apr assoc auct aug ave bd biol bldg blvd bot brgy bros bull ca capt cf co col coll corp cv dec dept det diam dr ecol ed eds elev entomol esp est evol excl
  feb fig figs fl fr ft gen geol gov hist hort hwy illus incl inst jan jr jul jun leg linn lond lt ltd mag mar max min mr mrs ms mt mts mus nat natl no nom nos nov nr oct palaeontol paleontol pg pl pp
  proc prof pt pto rd ref rep resp rev sci sect sen sep sept ser sgt soc sp spec spp sr ssp st sta ste sto subg subsp suppl surv syn syst tab taf trans univ var viz vol vols vs zool`.split(/\s+/));

// Where a text may end if it has to end inside a sentence: after a line, an entry of a list, a part of the sentence or a word
const BREAKS = ['\\n', '; | [/•] ', ', ', '\\s'].map(sign => new RegExp(`(?:${sign})(?![^]*(?:${sign}))`));

/** The places in a text where a sentence is surely over. Where that is not clear, it is not: then the text only ends one sentence earlier. */
function ends(text) {
  const found = [];
  for (const { index, 0: stop } of text.matchAll(/[.!?]+["”’']*(?=\n|$| ["“‘'([\p{Lu}\p{Lt}\p{Lo}\p{N}])/gu)) {
    const before = text.slice(0, index), word = /[\p{L}\p{M}\p{N}.]*$/u.exec(before)[0].toLowerCase(), count = sign => `${before}${stop}`.split(sign).length - 1;
    if (/^\.(?!\.)/.test(stop) && (/^(\p{L}|\d\d?\p{L}?)$|\p{L}\.\p{L}+$/u.test(word) || SHORT.has(word))) continue;
    if (count('(') <= count(')') && count('[') <= count(']') && count('“') <= count('”') && count('"') % 2 === 0) found.push(index + stop.length);
  }
  return found;
}

/** The beginning of a long text: as many whole sentences as there is room for. If not even the first one fits, and always for `names`, it ends somewhere inside, and "…" says so. */
export function shorten(text, names = false) {
  if (text.length <= WHOLE) return text;
  const all = names ? [] : ends(text), end = all.findLast(e => e <= ROOM) ?? (all[0] <= LONGEST ? all[0] : 0);
  if (end) return text.slice(0, end);
  const start = text.slice(0, ROOM), cut = BREAKS.map(sign => start.search(sign)).find(at => at > 40) ?? ROOM;
  return `${start.slice(0, cut).replace(/[\s,;:([/•·–—-]+$|[\uD800-\uDBFF]$/, '')}…`;
}
