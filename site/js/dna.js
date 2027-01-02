// What the site knows about DNA (site/data/dna, made by pipeline/dna.py): facts for the pages, and which organisms have a genome in NCBI's list.

import { numbers, parts, unzip } from './bytes.js';
import { Facts } from './facts.js';
import { markup } from './tours.js';
import { escape, listed, number } from './words.js';

export const NCBI = 'https://www.ncbi.nlm.nih.gov/datasets/genome/';
/** "30 December 2026" */
export const dayOf = date => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export class Dna extends Facts {
  constructor(read, version) {
    super(read, version, 'dna');
    this.genomes = null;            // which organisms have one, once that has loaded
    this.onload = () => {};
  }

  /** Loads which organisms have a genome, when that is first needed. */
  load() {
    this.loading ||= Promise.all([this.about(), this.read('dna.bin').then(unzip)]).then(([head, bytes]) => {
      this.genomes = new Genomes(head, bytes);
      this.onload();
      return this.genomes;
    }).catch(error => {
      this.loading = null;          // the next one who needs it tries again
      throw error;
    });
    return this.loading;
  }
}

/* ---------- which organisms have a genome ---------- */

/** Growing numbers, which are stored as the steps between them. */
function steps(bytes) {
  const next = numbers(bytes), out = new Uint32Array(bytes.reduce((n, b) => n + (b < 128), 0));
  for (let i = 0, at = 0; i < out.length; i++) out[i] = at += next();
  return out;
}

/** How many numbers of a growing list are smaller than n. */
function before(list, n) {
  let a = 0, b = list.length;
  while (a < b) {
    const middle = (a + b) >> 1;
    if (list[middle] < n) a = middle + 1;
    else b = middle;
  }
  return a;
}

const count = (list, a, b) => before(list, b) - before(list, a);

/** Organisms below species, in the order in which the file counts them, and the word for several. */
const BELOW = { strain: 'strains', subspecies: 'subspecies', variety: 'varieties', form: 'forms' };

/** The organisms with a genome, by the numbers of their points: living species, extinct ones, and organisms below species if their species has no genome here
 *  or no point, such as the strains of E. coli, which is not one single branch. A branch has the numbers from its own up to the one behind its last member. */
export class Genomes {
  constructor(head, bytes) {
    const [living, since, gone, goneSince, others, othersSince, kinds, groups, counts, inside] = parts(bytes, 10), next = numbers(counts), within = numbers(inside);
    const list = (bytes, years) => ({ list: steps(bytes), years }), rest = list(others, othersSince), only = (all, kind) => all.filter((_, i) => kinds[i] === kind);
    this.start = head.start;        // years are counted from this one
    this.all = { living: list(living, since), gone: list(gone, goneSince), ...Object.fromEntries(Object.keys(BELOW).map((name, kind) => [name, { list: only(rest.list, kind), years: only(rest.years, kind) }])) };
    this.species = new Map([...steps(groups)].map(n => [n, next()])).set(0, head.living);          // how many living species a group has, if it has a name and a genome
    this.wide = Array.from(this.all.living.list, (n, i) => [n, n + within(), since[i]]).filter(([first, last]) => last > first);     // living species with parts such as subspecies
    this.years = [head.start + since.reduce((a, b) => Math.min(a, b)), +head.date.slice(0, 4)];
    this.date = dayOf(head.date);   // of NCBI's list
    const every = Object.values(this.all).flatMap(({ list, years }) => Array.from(list, (n, i) => [n, years[i]])).sort((a, b) => a[0] - b[0]);
    this.every = { list: Uint32Array.from(every, e => e[0]), years: Uint8Array.from(every, e => e[1]) };
    this.show(this.years[1]);
  }

  /** From now on, the map shows the genomes that were there by the end of this year. */
  show(year) {
    const until = ({ list, years }) => list.filter((n, i) => this.start + years[i] <= year);
    this.year = year;
    this.lit = until(this.every);
    this.then = Object.fromEntries(Object.entries(this.all).map(([kind, all]) => [kind, until(all)]));
    // the living species with parts that the map shows now, from their own number to that of the last part. One that is inside another one is not needed
    let end = -1;
    const wide = this.wide.filter(([first, last, since]) => this.start + since <= year && first > end && (end = last));
    [this.from, this.to] = [0, 1].map(k => wide.map(w => w[k]));
  }

  /** How many of them the map shows among the numbers from a up to b. */
  seen(a, b) {
    return count(this.lit, a, b);
  }

  /** Does the map show this one? */
  has(number) {
    return this.lit[before(this.lit, number)] === number;
  }

  /** Has nobody in this branch a genome that the map shows, and neither has the living species that it is a part of? A branch has the numbers from n up to n + size. */
  dark(n, size, extinct) {
    return !this.seen(n, n + size) && (extinct || !(this.to[before(this.from, n) - 1] >= n));
  }

  /** How many organisms of each kind (`living` and `gone` species, strains and so on) have a genome in this branch, and how many living species it has
   *  (undefined if that is not known). `then`: in the year that the map shows. */
  of({ number, size }, p, then = false) {
    const a = number[p], b = a + size[p];
    return { ...Object.fromEntries(Object.keys(this.all).map(kind => [kind, count(then ? this.then[kind] : this.all[kind].list, a, b)])), species: this.species.get(a) };
  }

  /** The smallest branch around p that has a living species with a genome, and the numbers of some of these: of the `known` ones, if any is there. No other species
   *  with a genome is closer to p than they are. */
  near({ number, size, parent }, p, known) {
    const { list } = this.all.living;
    let q = parent[p];
    while (q > 0 && !count(list, number[q], number[q] + size[q])) q = parent[q];
    const from = before(list, number[q]), to = before(list, number[q] + size[q]), best = known.find(n => n >= number[q] && n < number[q] + size[q] && list[before(list, n)] === n);
    return { branch: q, number: best ?? list[from], alone: to - from === 1 };
  }
}

/* ---------- words ---------- */

/** "12 strains", "1 subspecies": the organisms below species that are counted here. */
export const below = counts => Object.keys(BELOW).filter(kind => counts[kind]).map(kind => `${number(counts[kind])} ${counts[kind] === 1 ? kind : BELOW[kind]}`);

/** "24 of its 43 living species", or '' if none has a genome. In a branch without a name it is not known how many there are. `plain`: without "its", for all life or after a name. */
export function living({ living: n, species }, plain = false) {
  const its = plain ? '' : 'its ';
  if (!n || !species) return n ? `${number(n)} living species` : '';
  if (n === species) return n === 1 ? `${its || 'the '}only living species` : `all ${number(n)} ${its && 'of its '}living species`;
  return `${number(n)} of ${its}${number(species)} living species`;
}

/** The others with a genome, which do not count as living species: ["2 extinct species", "1,862 strains", "5 subspecies of other species"].
 *  `own`: the branch stands for their species, such as E. coli, which is not one single branch. */
export function others(counts, own = false) {
  const list = below(counts), all = counts.gone ? [`${number(counts.gone)} extinct species`, ...list] : list;
  if (own || !list.length || !(counts.living + counts.gone)) return all;
  return [...all.slice(0, -1), `${all.at(-1)} of ${list.length === 1 && list[0].startsWith('1 ') ? 'another' : 'other'} species`];
}

/** All of them in words. If there is no genome: '' for an extinct branch, or else "none of its living species". */
export const share = (counts, { whole = false, extinct = false, own = false } = {}) => listed([living(counts, whole), ...others(counts, own)].filter(Boolean)) || (extinct ? '' : `none of ${whole ? '' : 'its '}living species`);

/** The verb that goes with `share`. */
export const have = ({ species, ...counts }) => (Object.values(counts).reduce((a, b) => a + b) > 1 ? 'have' : 'has');

/** "about 2 of every 100", for large groups. */
export function rate({ living, species }) {
  if (!(species >= 1000) || !living || living === species) return '';
  const n = Math.round(100 * living / species);
  return n ? `about ${Math.min(99, n)} of every 100` : 'fewer than 1 of every 100';
}

/** "2.3 billion", "160 billion", "580,000". */
export function letters(n) {
  const near = +n.toPrecision(3), [per, unit] = near >= 1e9 ? [1e9, ' billion'] : near >= 1e6 ? [1e6, ' million'] : [1, ''];
  return `${number(+(near / per).toFixed(1))}${unit}`;
}

/** How far the letters have been put together. NCBI's words for it: contig, scaffold, chromosome, complete genome. */
const PIECES = 'Still in pieces that are not put together into chromosomes.';
const LEVELS = [PIECES, PIECES, 'Put together into chromosomes. There can be gaps.', 'Read from end to end, without gaps.'];
const KINDS = { breed: 'the breed', variety: 'the variety', line: 'the inbred line', strain: 'the strain' };
const LONG = 15;                    // letters. A longer name does not fit beside a bar
/** Parts of a cell that DNA was read from, and what not everybody knows about them. */
const CELL = { mitochondria: 'These parts of a cell have a little DNA of their own. ', chloroplasts: 'These green parts of a plant cell have a little DNA of their own. ' };

/** "Lion ▬▬▬ 2.3" above "Human ▬▬▬▬ 3.1", with the words million and billion where they differ. */
function bars(title, own, people) {
  const most = Math.max(own, people), [a, b] = [own, people].map(letters), same = a.split(' ')[1] === b.split(' ')[1];
  const bar = (name, n, says, looks) => `<span>${escape(name)}</span><i class="${looks}"><b style="width:${(100 * n / most).toFixed(1)}%"></b></i><span>${same ? says.split(' ')[0] : says}</span>`;
  return `<span class="bars" aria-hidden="true">${bar(title.length > LONG ? 'This one' : title, own, a, 'own')}${bar('Human', people, b, 'human')}</span><span class="hidden-text">The human genome has ${letters(people)}.</span>`;
}

function chromosomes(value, source, people, human) {
  const most = value.endsWith('+') ? ' in most studies' : '', n = value.replace('+', ''), compare = human ? '' : ` People have ${people}.`;
  if (n.startsWith('n')) return `${n.slice(1)} in the green plant${most && `,${most}`}. It has one set of them. People have ${people}, in two sets.`;
  if (source === 'C') return `${n}${most}.${compare}`;
  if (n % 2 === 1) return `${n} in males, which have only one sex chromosome. Females have two.${compare}`;
  return `${n.replace('-', ' to ')}${n.includes('-') ? '' : `, in ${n / 2} pairs`}${source === 'B' ? ', counted under a microscope' : ''}.${compare}`;
}

/** The facts about the DNA of an organism as rows: { label, html, sources }. `head` is dna.json. `title`: what to call the organism beside a bar. */
export function tellDna(facts, head, { title, human = false }) {
  const rows = [], { people, papers, sources } = head, row = (label, html, ...sources) => rows.push({ label, html, sources });
  const value = key => facts[key]?.value, from = letter => [`${sources[letter].name} (${sources[letter].short})`, sources[letter].url], paper = doi => [papers[doi][0], `https://doi.org/${doi}`], ncbi = id => ['NCBI', `${NCBI}${id}/`];
  const [id, level, other, kind] = (value('entry') || '').split(';'), read = +value('letters') || 0, [size, study] = (value('size') || '').split(';');

  if (id) {
    const [sort, ...called] = (kind || '').split(' '), says = [LEVELS[level], other && `NCBI lists it as <i class="science">${escape(other)}</i>.`, kind && `It is from ${KINDS[sort]} ${escape(called.join(' '))}.`.replace('..', '.')];
    row('Genome', `<b>${read ? `${letters(read)} letters read` : 'It has been read'}</b>${read && !human ? bars(title, read, people.letters) : ''}<span>${says.filter(Boolean).join(' ')}</span>`, ncbi(id));
  } else if (value('part')) row('Genome', 'NCBI’s list has only a small part of it.', ncbi(value('part')));
  if (size) {
    const { source } = facts.size, how = source === 'E' ? 'Estimated by the Darwin Tree of Life project, from the first letters that it read.' : 'Measured.';
    const more = read && size > read * 1.05 ? ` That is more than was read. Parts that repeat many times are hard to read${source === 'V' ? ', and many plants have several sets of chromosomes' : ''}.` : '';
    row('Genome size', `<b>About ${letters(+size)} letters</b>${read || human ? '' : bars(title, +size, people.letters)}<span>${how}${more}</span>`, study ? paper(study) : from(source));
  }
  if (value('genes')) {
    const [n, where = id] = value('genes').split(';');
    row('Genes', `${number(+n)} genes with the plan for a protein.${human ? '' : ` People have ${number(people.genes)}.`}`, ncbi(where));
  }
  if (value('chromosomes')) {
    const { value: n, source } = facts.chromosomes;
    row('Chromosomes', chromosomes(n, source, people.chromosomes, human), from(source), ...(source === 'A' && id ? [ncbi(id)] : []));
  }
  if (value('first')) {
    const [year, doi] = value('first').split(';');
    row('First genome', doi ? `Published in ${year}.` : `In NCBI’s list since ${year}.`, doi ? paper(doi) : ncbi(id));
  }
  for (let n = 1; value(`told${n}`); n++) {            // extinct species: what was read, and what it showed
    const [label, doi, lead, ...text] = value(`told${n}`).split(';');
    row(label, `${lead && `<b>${escape(lead)}</b>`}<span>${CELL[lead.split(' ').at(-1)] || ''}${markup(text.join(';'))}</span>`, paper(doi));
  }
  return rows;
}
