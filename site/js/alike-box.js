// The box "How alike are their genes?" in the trace: which picks part at a meeting, what there is to say about them, and a scale to compare it with. The numbers come from alike.js.

import { ENOUGH } from './alike.js';
import { between, ends, firstStep } from './trace.js';
import { capital, escape, inside, listed, number, said } from './words.js';

/** How good the ranges are, for the text: of 10 real numbers so many are inside, and so many if the whole family is missing. Nearly all are at most `by` points away. tests/alike.test.mjs leaves out
 *  each organism in turn and compares. This is true in every set of Ensembl. */
export const RANGES = { inside: 9, far: 7, by: 3 };
const SHOWN = 3;                    // pairs of picks. If there are at least two more, those are behind a click
const FROM = 20;                    // percent, where the scale begins. Nothing is below it

const title = '<h4>How alike are their genes?</h4>', dim = html => `<p class="dim">${html}</p>`;
const link = (html, url) => `<a href="${escape(url)}" target="_blank" rel="noopener">${html}</a>`;

/** The box before its numbers have loaded, or nothing if only one line leads on from a meeting. */
export const emptyBox = (app, meeting) => (lines(app, meeting).length > 1 ? `<section class="alike">${title}${dim('One moment…')}</section>` : '');

/** Loads the numbers and puts them into the box. */
export async function fillBox(box, app, meeting) {
  try {
    box.innerHTML = tell(app, await findOut(app, meeting));
  } catch {
    box.innerHTML = title + dim('The numbers did not load. Check your connection, and then select this point again.');
  }
}

/** The picks whose lines part at a meeting, in one list for each line, as `compare` in alike.js needs them. A pick that holds the meeting itself has no line of its own. */
export function lines({ tree, names }, meeting) {
  return meeting.kids.map(kid => ends(kid).filter(e => !e.other && firstStep(meeting, e) >= 0).map(e => {
    const way = between(meeting, e), { loose, science } = names.picked(e.p);
    if (way.at(-1) !== e.p) way.push(e.p);
    way.reverse();
    const species = way.findLastIndex(q => tree.ranks[tree.rank[q]] === 'species');           // a strain has the genes of its species
    return { p: e.p, ranges: way.map(q => [tree.number[q], tree.number[q] + tree.size[q]]), own: Math.max(species, 0) + 1, named: loose ? science : '' };
  })).filter(picks => picks.length);
}

/** All that is known about them: { head, pairs: [{ a, b, known }], gone, missing }. `known` is the answer of alike.js. There is no number for what died out (`gone`), or where Ensembl has compared
 *  nothing on that line (`missing`). */
export async function findOut(app, meeting) {
  const { tree, alike } = app, all = lines(app, meeting), head = await alike.start(), picks = all.flat();
  const gone = picks.filter(a => tree.isExtinct(a.p) && !alike.itself(a).length), missing = picks.filter(a => !gone.includes(a) && !alike.itself(a).length && !alike.around(a).length), open = a => !gone.includes(a) && !missing.includes(a);
  const pairs = all.flatMap((some, i) => some.filter(open).flatMap(a => all.slice(i + 1).flat().filter(open).map(b => ({ a, b }))));
  await Promise.all(pairs.map(({ a, b }) => alike.load(a, b)));
  return { head, pairs: pairs.map(({ a, b }) => ({ a, b, known: alike.compare(a, b) })), gone, missing };
}

/* ---------- words ---------- */

const percent = n => (n > 99 ? 'more than 99%' : `${n}%`), range = (low, high) => (low === high ? percent(low) : `${percent(low)} to ${percent(high)}`);

/** "About 73%", "Probably 70% to 73%" */
export function amount({ low, high, own }) {
  const says = `${low === high && low <= 99 ? 'about ' : ''}${range(low, high)}`;
  return own[0] && own[1] ? capital(says) : `Probably ${says}`;
}

/** The box, as HTML. */
export function tell(app, { head, pairs, gone, missing }) {
  const { alike, names } = app, ensembl = `Ensembl ${head.release}`, sure = ({ known: { own } }) => own[0] && own[1], found = pairs.filter(x => x.known).sort((x, y) => sure(y) - sure(x));          // what was measured goes first
  const rows = found.map(x => pair(app, head, x)), shown = rows.length > SHOWN + 1 ? SHOWN : rows.length;
  const pick = ({ p }) => said(names.picked(p)), none = (some, one, many) => some.length && dim(`No number for ${listed(some.map(pick))}. ${some.length > 1 ? many : one(names.rank(some[0].p) || 'organism')}`);
  const without = [none(gone, what => `This ${what} died out, and ${ensembl} has no genes of it.`, `They died out, and ${ensembl} has no genes of them.`),
    none(missing, what => `${ensembl} has not compared this ${what}, or a relative that could stand in for it.`, `${ensembl} has not compared them, or relatives that could stand in for them.`),
    ...pairs.filter(x => !x.known).map(({ a, b }) => dim(`No number for ${pick(a)} and ${pick(b)}. ${ensembl} has no comparison of these two lines that can be used.`))].filter(Boolean).join('');
  if (!rows.length) return title + without;

  const distant = found.filter(x => x.known.high < head.low), [[bacteria, least]] = head.scale, { source } = head;
  return `${title}${rows.slice(0, shown).join('')}${shown < rows.length ? `<details><summary>${rows.length - shown} more pairs</summary>${rows.slice(shown).join('')}</details>` : ''}${without}
    ${scale(alike, head, found)}
    ${dim(`In half of the genes, at least this much of the protein is the same. ${distant.length ? `Even people and ${inside(bacteria)} reach ${least}%, so between distant relatives this says little.${distant.some(x => x.known.own.some(Boolean)) ? ' The share of genes with a counterpart says more.' : ''}` : 'A few points more or less say little.'} The small dots show how alike others are to people. Worked out from ${link(ensembl, source.url)}.`)}
    <details><summary>How is this measured?</summary>
      <p>These genes are plans for proteins, which are long chains of building blocks. Ensembl, a database of genomes, finds the genes that two organisms have from their last common ancestor, lines up the proteins, and counts the building blocks that are the same. This site takes the genes that both have exactly once. The percentage is out of all building blocks in the shorter protein, and it is that of the middle gene: half of the genes are more alike, and half are less.</p>
      <p>A higher number does not always mean a closer relative. The rat is a closer relative of people than the dog is, but its genes are less like those of people: ${head.closer}%, and ${head.further}% for the dog.</p>
      <p>Ensembl has compared about ${number(Math.round(alike.list.length / 100) * 100)} of the organisms here. Some of them have no good number, because their list of genes has gaps, or because most of their genes are there more than once. For them and for all others, this box shows the range of their closest relatives. In a test with organisms that have a number of their own, about ${RANGES.inside} of 10 numbers were inside such a range, and nearly all were at most ${RANGES.by} points away. If there were only distant relatives, ${RANGES.far} to ${RANGES.inside} of 10 were inside.</p>
      ${distant.length ? '<p>How many genes have a counterpart also depends on how well the genes of both are known. So these shares are rough.</p>' : ''}
      <p>The bacteria on the scale are <i>E. coli</i>. More about the method: ${link('Ensembl’s page about its gene trees', source.method)}. To cite Ensembl: ${link(escape(source.short), `https://doi.org/${source.doi}`)}.</p>
    </details>`;
}

/** What is known about two picks. */
function pair({ alike, names }, head, { a, b, known }) {
  const { pairs, own, high } = known, pick = ({ p }) => said(names.picked(p)), fame = x => alike.list[x].fame, most = (some, of) => some.reduce((one, other) => (of(other) > of(one) ? other : one));
  const called = x => {             // an organism that Ensembl has compared
    const it = alike.list[x], mark = names.landmarks.points.get(it.number), everyday = (mark?.picked && mark.common[0]) || (!it.italic && it.title);
    return everyday ? escape(inside(everyday)) : `<i class="science">${escape(it.title)}</i>`;
  };
  const isIt = (x, { p }) => alike.list[x].number === names.tree.number[p] || [names.picked(p).title, names.picked(p).science].includes(alike.list[x].title), best = most(pairs, ({ x, y }) => fame(x) + fame(y));
  let basis;
  if (own[0] && own[1]) {
    const split = [best.x, best.y].filter(x => alike.list[x].parts).map((x, i) => `the ${alike.list[x].parts} sets ${i ? '' : 'of chromosomes '}of ${called(x)}`);          // wheat and a few other plants
    basis = `Measured ${pairs.length > 1 ? `for ${number(pairs.length)} pairs, such as ${called(best.x)} and ${called(best.y)}` : `${isIt(best.x, a) && isIt(best.y, b) ? '' : `for ${called(best.x)} and ${called(best.y)}, `}on ${number(best.genes)} ${split.length ? 'pairs of genes' : 'genes that both have'}`}.`;
    if (split.length && pairs.length === 1) basis += ` ${capital(split.join(' and '))} were compared one by one, so a gene can be in several pairs.`;
  }
  else {                            // relatives stand in
    const sides = [[a, 'x'], [b, 'y']].map(([who, key]) => {
      const itself = alike.itself(who).flat(), all = [...new Set(pairs.map(it => it[key]))], others = all.filter(x => !itself.includes(x)), some = others.length ? others : all;
      const closest = who.ranges.map(range => alike.inside(range).filter(x => some.includes(x))).find(list => list.length) || some;           // the smallest branch around the pick that holds one of them
      return { who, others, mixed: others.length < all.length, such: called(most(closest, fame)) };
    }), [one, both] = sides.filter(side => side.others.length), few = pairs.length < ENOUGH;
    if (both || one.mixed) basis = `From ${few ? 'only ' : ''}${number(pairs.length)} ${pairs.length > 1 ? 'pairs' : 'pair'} of ${sides.some(side => side.mixed) ? 'these two and their' : 'their'} relatives, such as ${sides[0].such} and ${sides[1].such}.`;
    else basis = `From ${few ? 'only ' : ''}${number(one.others.length)} ${one.others.length > 1 ? 'relatives' : 'relative'} of ${pick(one.who)}, such as ${one.such}.`;
    if (few) basis += ' So it is a rough guide.';
  }

  // says more about distant relatives than how alike their genes are
  const counterparts = high >= head.low ? [] : [[a, b, 0], [b, a, 1]].filter(([, , i]) => own[i]).map(([from, to, i]) => {
    const shares = pairs.map(it => it.shares[i]), whose = names.isOrganism(from.p) ? `${capital(pick(from))} genes` : `Genes of ${pick(from)}`;
    return `<p>${whose} with a counterpart in ${own[1 - i] ? '' : 'relatives of '}${pick(to)}: <b>${range(Math.min(...shares), Math.max(...shares))}</b></p>`;
  });
  const both = [a, b].map(({ p }) => names.tree.number[p]), [, , same, paper] = head.whole.find(([x, y]) => both.includes(x) && both.includes(y)) || [];
  const whole = same && `<p>In all of their DNA, and not only in the genes, <b>${same}%</b> of the letters are the same, counted where the two can be lined up (${link(escape(head.papers[paper][0]), `https://doi.org/${paper}`)}).</p>`;
  return `<p class="pair"><b>${amount(known)}</b> for ${pick(a)} and ${pick(b)}</p>${counterparts.join('')}${dim(basis)}${whole || ''}`;
}

/* ---------- the scale ---------- */

/** A line from 20% to 100%. Others, compared with people, are small dots on it, and what is traced is bright. */
function scale(alike, head, found) {
  const at = n => `${((n - FROM) / (100 - FROM) * 100).toFixed(1)}%`, bright = new Set(), marks = [], calls = [];
  for (const { known: { low, high, pairs: [{ x, y }, ...more] } } of [...found].sort((a, b) => a.known.low - b.known.low)) {
    const both = [x, y].map(i => alike.list[i].number), other = !more.length && both.includes(head.people) && head.scale.find(s => both.includes(s[2])), last = calls.at(-1);
    marks.push(`<i class="mark${low < high ? ' wide' : ''}" style="--at:${at(low)};--to:${at(high)}"></i>`);
    if (other) bright.add(other);                                        // it has a name below the line already
    else if (last && low - last.high < 9) last.high = Math.max(high, last.high);              // two numbers would touch
    else calls.push({ low, high });
  }
  return `<div class="scale${calls.length ? ' called' : ''}" role="img" aria-label="How alike others are to people: ${head.scale.map(([who, n]) => `${inside(who)} ${n}%`).join(', ')}.">
    ${head.scale.map(s => `<span${bright.has(s) ? ' class="on"' : ''} style="--at:${at(s[1])}"><i></i>${s[0]}<small>${s[1]}%</small></span>`).join('')}${marks.join('')}
    ${calls.map(({ low, high }) => `<b style="--at:${at((low + high) / 2)}">${low < high ? `${low} to ` : ''}${high > 99 ? '&gt;99' : high}%</b>`).join('')}</div>`;
}
