// How organisms, groups and dates are put into words.

import { ago, fine, short, span } from './scale.js';
import { FOUND } from './search.js';
import { WHY } from './timetree.js';
import { FLAG, KIND, sourceId } from './tree-data.js';

export const number = n => n.toLocaleString('en-US');
export const capital = s => s && s[0].toUpperCase() + s.slice(1);
/** "lion, tiger and cat" */
export const listed = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
export const escape = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Places and people: English names that begin with one of these keep their capital letter in the middle of a sentence.
const PLACES = new Set(`Alaotra Alaska Amami Amazon Amsterdam Amur Andaman Antarctic Arctic Arizona Ascension Assam Atitlán Atlantic Atlas Auckland Azores Aztec Baikal Bali
  Barbados Barbary Bengal Bermuda Borneo Brazil California Cameroon Canada Canary Cape Carolina Catarina Celebes Ceylon Chatham China Chiriqui Choiseul Christmas Colorado Congo
  Costa Cypriot Dall Darwin Dmanisi Douglas East El Eungella Falkland Fiji Flores Florida French Gaboon Galapagos Ganges Gila Granada Greek Greenland Guadalupe Guadeloupe Guam
  Guinea Hainan Hawaii Hawaiʻi Heidelberg Hercules Hindu Hokkaido Humboldt Iceland Inca India Indo Irrawaddy Java Jerusalem John Johnson Kashmir Kauaʻi Kentucky Komodo Kona
  Kosrae La Lapland Lebanon Lord Luzon Macquarie Madagascar Madonna Magellanic Malabar Malagasy Malay Mangareva Manila Manx Maracay Marquesas Mascarene Maui Mauke Mauritius
  Mindanao Monterey Montpellier Moorea Namaqua Nankeen Natal New Nicobar Nile Nilgiri Norfolk Norway Nuku Old Oriente Orinoco Osage Pacific Palawan Panama Parana Peru Philippine
  Pinta Puerto Père Queensland Raggiana Raiatea Rangoon Rio Roborovski Rodrigues Ross Ryukyu Saint San Sandwich Santa Savoy Scots Senegal Seychelles Sichuan Socotra Somali Sri St
  St. Steller Sulawesi Sumatra Sunda Surinam São Tabasco Tahiti Taiwan Tapanuli Tehuantepec Terek Texas Timor Transvaal Ural Venus Victoria Virginia Viti Volga Von Wake Walia
  Weddell Welsh West Wollemi Yunnan`.split(/\s+/));
const PEOPLE = new Set(['Neanderthal', 'Megalania']);

/** An everyday name as it is written inside a sentence: "Cat family" becomes "cat family", "African elephant" stays. */
export function inside(name) {
  const [first, ...rest] = name.split(/[\s,-]/);
  const keep = rest.length ? PLACES.has(first) || /(an|ese|ish|[’']s?|\.)$/.test(first) : PEOPLE.has(first);
  return keep || /^[A-Z][^a-z]/.test(name) ? name : name[0].toLowerCase() + name.slice(1);
}

export const ITALIC = new Set(['genus', 'subgenus', 'species', 'subspecies', 'variety', 'forma', 'section', 'species group', 'species subgroup']);

/** The beginning of a sentence about something that is not one branch: "The group Pigeons (Columbidae)". Many names are in the plural, so a name alone does not go with "is". */
export const grouped = ({ rank, common: [first], name }) => `The ${rank === 'species' ? 'species' : 'group'} ${first && first !== name ? `${first} (${name})` : name}`;

/** Names of points. Hand-picked names (see landmarks.js) win over those in the tree files. */
export class Names {
  constructor(tree, landmarks) {
    this.tree = tree;
    this.landmarks = landmarks;
    this.known = new Map();
    this.scattered = new Map();     // number of a branch without a name: a group that is not one branch, but has all or most of its members there
    for (const mark of landmarks.all) if (mark.flags & FOUND.loose && !this.scattered.has(mark.number)) this.scattered.set(mark.number, mark);
  }

  /** The group that a branch without a name is known for, such as Escherichia coli. */
  host(p) {
    return this.about(p).title ? null : this.scattered.get(this.tree.number[p]) || null;
  }

  /** Is this the place of a species that is not one single branch, such as Escherichia coli? */
  isSpread(p) {
    return this.host(p)?.rank === 'species';
  }

  about(p) {
    let about = this.known.get(p);
    if (!about) {
      about = this.tree.details(p);
      const number = this.tree.number[p], picked = this.landmarks.common(number, about.name);
      if (picked) about.common = picked;
      // the same for other groups that are this branch, or nearly
      for (const g of [...about.also, ...about.nearly]) g.common = this.landmarks.common(number, g.name)?.[0] ?? g.common;
      if (this.landmarks.mistaken.has(number)) about.page = '';
      // a group that is nearly one branch lends its name to a branch without one
      const near = !about.name && about.nearly[0];
      about.title = p === 0 ? 'All life' : about.common[0] || about.name.replace(/ \([A-Z][a-z]+\)(?= [a-z])/, '') || (near ? near.common || near.name : '');
      about.science = about.name || (near ? near.name : '');
      about.italic = !about.common.length && !(near && near.common) && p > 0 && ITALIC.has(near ? near.rank : about.rank);
      about.level = near ? near.rank : about.rank;
      if (this.known.size > 20000) this.known.clear();
      this.known.set(p, about);
    }
    return about;
  }

  /** The best-known name inside a branch without a name. */
  within(p) {
    const { tree } = this;
    for (let i = 0; i < 60; i++) {
      if (tree.named[p]) return p;
      if (!tree.kids[p]) return -1;
      let most = tree.first[p];
      for (let c = most; c < tree.first[p] + tree.kids[p]; c++) if (tree.tips[c] > tree.tips[most]) most = c;
      p = most;
    }
    return -1;
  }

  /** What to call any point, also one without a name. */
  title(p) {
    const { title } = this.about(p);
    if (title) return title;
    const host = this.host(p);
    if (host) return `Branch with ${host.common[0] ? inside(host.common[0]) : host.name}`;
    const { tree } = this, branches = tree.kids[p] <= 400 ? tree.branches(p).sort((a, b) => tree.tips[b] - tree.tips[a]).slice(0, 6) : [], found = new Set();
    for (const c of branches) {
      const q = this.within(c);
      if (q >= 0) found.add(this.inside(q));
      if (found.size === 2) break;
    }
    return found.size ? `Branch with ${[...found].join(' and ')}` : 'Branch without a name';
  }

  /** The same, for the middle of a sentence. */
  inside(p) {
    const { title, science } = this.about(p);
    return !title || title === science ? this.title(p) : inside(title);
  }

  /** How well known it is: the number of Wikipedias with an article. */
  fame(p) {
    const number = this.tree.number[p];
    return this.landmarks.mistaken.has(number) ? 0 : this.landmarks.fame(number) || this.tree.fame[p];
  }

  /** Something to read about, such as a species, and not a group to look into. */
  isOrganism(p) {
    return this.tree.isTip(p) || this.about(p).rank === 'species';
  }

  /** What to call something that a visitor picked: { title, inside, science, italic, loose }. `loose`: a group that is not one branch, or null. Its name is better
   *  than that of the branch that has all or most of it. */
  picked(p) {
    const about = this.about(p), host = this.host(p), title = host && (host.common[0] || host.name);
    if (host) return { title, inside: host.common[0] ? inside(title) : title, science: host.name, italic: !host.common.length && ITALIC.has(host.rank), loose: host };
    return { title: this.title(p), inside: this.inside(p), science: about.science, italic: about.italic, loose: null };
  }

  /** Can it be kept in a list or in a link? Splits without a name cannot, because nothing leads back to them in the next version of the tree. */
  hasName(p) {
    return p > 0 && !this.address(p).startsWith('#split.');
  }

  /** The smallest group with a name that something is in, such as "the genus Ficus", or ''. */
  group(p) {
    const { tree } = this;
    let q = tree.parent[p];
    while (q > 0 && !this.about(q).science) q = tree.parent[q];
    return q > 0 ? `the ${this.rank(q)} ${this.about(q).science}` : '';
  }

  /** The address of a point. Numbers change with every version of the data, so it has the scientific name and the id of the source, see `sourceId`:
   *  "#Panthera_leo.o563151" is Open Tree, "#Tyrannosaurus_rex.p54833" the Paleobiology Database. */
  address(p) {
    const about = this.about(p), science = about.science || this.host(p)?.name;
    if (about.name) return `#${encodeURIComponent(about.name.replaceAll(' ', '_'))}.${sourceId(about)}`;
    if (science) return `#${encodeURIComponent(science.replaceAll(' ', '_'))}`;
    return `#split.${this.tree.meta.version}.${this.tree.number[p]}`;
  }

  /** "species", "family", or a plain word where the source has no rank. */
  rank(p) {
    const { level } = this.about(p);
    return level && level !== 'unranked clade' ? level : this.tree.isTip(p) ? '' : 'group';
  }
}

/** A name in HTML, in italics where science writes it so. */
export const name = about => (about.italic ? `<i class="science">${escape(about.title)}</i>` : escape(about.title));
/** The same for the middle of a sentence. `who` is from `names.picked`. */
export const said = who => (who.italic ? name(who) : escape(who.inside));

const link = (text, url) => (url ? `<a href="${escape(url)}" target="_blank" rel="noopener">${escape(text)}</a>` : escape(text));

/* ---------- dates of splits ---------- */

/** One line for the map: "184 million", "52 million, modelled", "no date", or "dates disagree" if there are dates that do not fit. */
export function dateLabel(about) {
  if (!about.kind) return about.timetree || about.others || about.studies ? 'dates disagree' : 'no date';
  return about.kind === KIND.calculated ? `${short(about.age)}, modelled` : short(about.age);
}

/** TimeTree gives a confidence interval from this many studies on: https://timetree.org/faqs. */
const ENOUGH = 5;

/** TimeTree's date of a split. For approved people only, see timetree.js. The interval belongs to the date that the studies give. If TimeTree adjusted the
 *  date afterwards, the middle of the interval still tells the one before, see pipeline/MEMBERS.md. */
function timetreeStory({ age, id, even, studies, low, high }) {
  const more = ['From TimeTree 6, which brings published studies together.'];
  const before = even && low > 0 ? ago((low + high) / 2) : '', count = studies === 1 ? 'one study' : `${number(studies ?? 0)} studies`, interval = studies >= ENOUGH && high > low && `confidence interval: ${span(high, low)}`;
  if (studies === 0) more.push('It has no study of this split itself.');
  else if (studies && before) more.push(`Its ${count} of this split ${studies === 1 ? 'gives' : 'give'} about ${before}${interval ? ` (${interval})` : ''}.`);
  else if (studies) more.push(`It has ${count} of this split${interval ? ` (${interval})` : ''}.`);
  if (even) more.push(`TimeTree adjusted this date${before === ago(age) ? ' slightly' : ''}, because studies of neighboring splits contradict each other.`);
  return { says: `About ${ago(age)}`, more: more.join(' '), source: `Source: ${link('this split on TimeTree', `https://www.timetree.org/timetable/v6/tt${id}`)}.` };
}

/** Why the map does not use TimeTree's date. */
function unused({ timetree, kind }) {
  if (timetree.why === WHY.key) return 'The map uses the date above, which was checked by hand against its study.';
  if (timetree.why === WHY.fossil) return 'The map does not use it, because a fossil on one of the branches is older.';
  if ((timetree.even || timetree.studies === 0) && kind === KIND.published) return 'So the map uses the studies above.';
  return 'The map does not use it, because it does not fit the dates of the splits around it.';
}

/** What is known about the date of a split: { says, more, source } for the date that the map uses, and the same for others in `second`. `says` and `more`
 *  are plain text, `source` is HTML. `sources` is sources.json. `most`: a longer list of studies opens only if somebody asks for it. */
export function dateStory(about, sources, most = 4) {
  const { timetree, others } = about, second = [];
  if (timetree && about.kind !== KIND.timetree) {
    const story = timetreeStory(timetree);
    second.push({ ...story, says: `TimeTree: ${inside(story.says)}`, more: `${story.more} ${unused(about)}` });
  }
  if (others) {
    const story = others.studies ? studiesStory(others.studies, sources, most) : openStory(others, sources, most);
    second.push({ ...story, says: `Other studies: ${inside(story.says)}`, more: `${story.more}${about.kind === KIND.timetree ? '' : ' The map does not use it, because it does not fit the splits or fossils around it.'}`.trim() });
  }
  if (!about.kind && about.studies) {
    const story = studiesStory(about.studies, sources, most), one = about.studies.length === 1;
    second.push({ ...story, says: `${one ? 'One published study' : 'Published studies'}: ${inside(story.says)}`,
      more: `${story.more.replace('From one published study.', '')} The map ${one ? 'does not use it, because it does not fit' : 'uses none of these dates, because none in that range fits'} the splits or fossils around it.`.trim() });
  }
  const first = about.kind === KIND.timetree ? timetreeStory(timetree) : !about.kind && second.length ? { says: 'Dates disagree', more: 'So this split has no date on the map, and its place there is only a drawing position.', source: '' } : openStory(about, sources, most);
  return { ...first, second };
}

/** The date of a split in the public data. */
function openStory(about, sources, most) {
  if (!about.kind) return { says: 'No date', more: 'This map has no usable date for this split. Its place on the map is only a drawing position.', source: '' };
  const says = `About ${ago(about.age)}`;
  if (about.kind === KIND.calculated) {
    const study = sources.data.find(d => /2026, preprint/.test(d.name));
    return { says, more: `Modelled by researchers: calculated from the published dates of other splits nearby.${about.timetree || about.others ? '' : ' No study used on this map dates this split itself.'}`, source: `Source: ${link('Duke and others 2026, a preprint that other scientists have not yet reviewed', study.url)}.` };
  }
  if (about.kind === KIND.key) {
    const [, older, younger, how, paper] = sources.key_dates[about.key], source = `Source: ${link(sources.papers[paper], `https://doi.org/${paper.slice(4)}`)}. Checked by hand.`;
    if (how === 'range') return { says: capital(`between ${span(older, younger).replace(' to ', ' and ')}`), more: 'The study gives these two limits. The map shows the middle.', source };
    return { says, more: older ? `The study’s range is ${span(older, younger)}.` : '', source };
  }
  return studiesStory(about.studies, sources, most, about.age);
}

/** What published studies say about a split. `studies`: see readDate in tree-data.js. `age`: the date that the map uses, if it uses theirs. */
function studiesStory(studies, sources, most, age) {
  const ages = studies.map(s => s.age), n = ages.length, middle = (ages[(n - 1) >> 1] + ages[n >> 1]) / 2, says = `About ${ago(age || middle)}`;
  const cite = ({ study }) => link(sources.studies[study][4], sources.studies[study][1]), own = ({ low, high }) => high && span(high, low);
  if (n === 1) return { says, more: `From one published study.${own(studies[0]) ? ` Its range is ${own(studies[0])}.` : ''}`, source: `Source: ${cite(studies[0])}.` };
  const range = span(ages[0], ages.at(-1)), moved = age && short(age) !== short(middle);
  const more = moved ? `${n} published studies range from ${range}. The middle, ${short(middle)}, does not fit the splits or fossils around it. So the map uses the closest date in that range that fits.`
    : `The middle of ${n} published studies, which ${range.startsWith('about') ? 'agree' : `range from ${range}`}.`;
  const list = `<ul class="studies">${studies.map(s => `<li>${cite(s)}: ${fine(s.age)}${s.age < 1 ? ' years' : ''}${own(s) ? ` (range ${own(s).replace(' years ago', '')})` : ''}</li>`).join('')}</ul>`;
  return { says, more, source: n > most ? `<details><summary>What each of the ${n} studies says</summary>${list}</details>` : list };
}

/* ---------- extinct organisms ---------- */

const citation = source => (source.startsWith('doi:') ? 'the study' : source.includes('wikipedia.org') ? 'Wikipedia' : 'Paleobiology Database');

/** When an extinct organism lived, as far as its fossils tell. `more` is HTML. `papers`: studies that the range comes from. */
export function fossilStory({ life, flags, late }, papers) {
  const told = late?.source ? ` Source: ${link(citation(late.source), late.source.replace(/^doi:/, 'https://doi.org/'))}.` : '';
  const listed = flags & FLAG.recent ? `The ${link('IUCN Red List', 'https://doi.org/10.48580/d4775')} lists it as extinct, which means that it died out after the year 1500.` : '';
  if (!life && late) return { says: late.says, more: told };
  if (!life && listed) return { says: 'Died out after the year 1500', more: `${listed} This map has no dated fossils of it, so its line is drawn up to the rim.` };
  if (!life) return { says: 'No dated fossils', more: 'The sources of this map say that it is extinct, but have no dated fossils of it. So its line is drawn up to the rim.' };
  const [old, old2] = life.first, [young2, young] = life.last, more = [], finds = life.finds ? `${number(life.finds)} dated ${life.finds === 1 ? 'find' : 'finds'}` : '';
  if (papers) more.push(`The range is from ${papers.length === 1 ? 'a published study' : 'published studies'} (${papers.map((doi, i) => link(papers.length === 1 ? 'open it' : `study ${i + 1}`, `https://doi.org/${doi.slice(4)}`)).join(', ')}).`, finds ? `The Paleobiology Database has ${finds}.` : '');
  else if (finds) more.push(`${finds} in the Paleobiology Database.`);
  // the age of a fossil is itself a range: that of the rock layer in which it was found
  const wide = (a, b) => a > b * 1.25, alone = old === young2 && old2 === young;
  if (!alone && wide(old, old2)) more.push(`The oldest one is ${span(old, old2).replace(' ago', ' old')}.`);
  if (!alone && young > .0117 && wide(young2, young)) more.push(`The youngest one is ${span(young2, young).replace(' ago', ' old')}.`);
  if (flags & FLAG.doubt) more.push('Some of these records are unsure.');
  more.push(listed || 'It may have lived before and after that, without leaving fossils that were found.');
  return { says: `Fossils from ${span(old, young)}`, more: more.filter(Boolean).join(' ') };
}

const PLACE_NOTES = [
  '',
  'Scientists only know the broad group that it belongs to. Its exact place in that group is uncertain, so its line is dashed.',
  'Its oldest fossil is older than the date that open studies give for the group it belongs to. So it sits further back on the line to that group, and its line is dashed.',
  'The group it belongs to has no single branch of its own in this tree, so its exact place is uncertain and its line is dashed.',
];

/** Why the line of something living is dashed: a list of species tells its group, but not more. `group`: see Names.group. */
const livingNote = (about, group) => `${sourceId(about)[0] === 'c' ? 'It comes from the Catalogue of Life. ' : ''}It belongs to ${group}, but its exact place in there is not known here. So its line is dashed.`;

/** Remarks that a reader should know, in plain sentences. `group`: what it hangs from, see Names.group. */
export function remarks(about, isTip, isExtinct, group) {
  const { flags, uncertain, line, nearly, name } = about, out = [];
  if (uncertain) out.push(uncertain === 1 && !isExtinct && group ? livingNote(about, group) : PLACE_NOTES[uncertain]);
  if (isExtinct && flags & FLAG.fossilId && flags & FLAG.apart) out.push(`This ${about.rank === 'genus' ? 'genus' : 'group'} has not died out. Only ${isTip ? 'fossils' : 'extinct members'} of it are here. Its living members are in other places on this tree.`);
  if (line && isExtinct) out.push('An early side branch: it grew from the line that leads to a living group, before that group itself began.');
  if (flags & FLAG.form) out.push('Named from one part only, such as a leaf or a tooth.');
  if (isTip && flags & FLAG.cross) out.push('A cross between species.');
  if (isTip && flags & FLAG.sample) out.push('A strain or a sample without a full name, not a described species.');
  if (isTip && flags & FLAG.unlisted && !(flags & FLAG.fossilId)) out.push('The Catalogue of Life does not list this name. It may be an old or doubtful one, or that of a fossil.');
  for (const g of nearly) {
    if (g.name === name) continue;
    out.push(`${grouped({ ...g, common: [g.common] })} is nearly the same as this branch: ${g.inside}% of its members are here, and ${g.pure}% of what is here belongs to it.`);
  }
  return out;
}
