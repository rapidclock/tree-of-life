// How organisms, groups and dates are put into words.

import { ago, short, span } from './scale.js';
import { FLAG, KIND } from './tree-data.js';

export const number = n => n.toLocaleString('en-US');
export const capital = s => s && s[0].toUpperCase() + s.slice(1);
export const escape = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Names that keep their capital letter in the middle of a sentence.
const PLACES = new Set(`Amazon Amur Andaman Antarctic Arctic Arizona Atlantic Azores Bengal Borneo California Cameroon Canada Canary Cape Carolina Ceylon Chatham China Christmas
  Congo Costa Darwin East El Fiji Florida Flores Galapagos Guinea Hainan Hawaii Java Kashmir La Luzon Madagascar Malabar Mauritius Mindanao Natal New Nicobar Nile Old Pacific Palawan Panama
  Peru Philippine Puerto Queensland Rio Saint San Santa São Senegal Seychelles Sichuan Socotra Sri St. Sulawesi Sumatra Sunda Tahiti Taiwan Texas Timor Virginia West Yunnan`.split(/\s+/));
const PEOPLE = new Set(['Neanderthal', 'Megalania']);

/** An everyday name as it is written inside a sentence: "Cat family" becomes "cat family", "African elephant" stays. */
export function inside(name) {
  const [first, ...rest] = name.split(/[\s,-]/);
  const keep = rest.length ? PLACES.has(first) || /(an|ese|ish|[’']s?|\.)$/.test(first) : PEOPLE.has(first);
  return keep || /^[A-Z][^a-z]/.test(name) ? name : name[0].toLowerCase() + name.slice(1);
}

const ITALIC = new Set(['genus', 'subgenus', 'species', 'subspecies', 'variety', 'forma', 'section', 'species group', 'species subgroup']);

/** Names of points. Hand-picked names (see landmarks.js) win over those in the tree files. */
export class Names {
  constructor(tree, landmarks) {
    this.tree = tree;
    this.landmarks = landmarks;
    this.known = new Map();
  }

  about(p) {
    let about = this.known.get(p);
    if (!about) {
      about = this.tree.details(p);
      const picked = this.landmarks.common(this.tree.number[p], about.name);
      if (picked) about.common = picked;
      // a group that is nearly one branch lends its name to a branch without one
      const near = !about.name && about.nearly[0];
      about.title = p === 0 ? 'All life' : about.common[0] || about.name || (near ? near.common || near.name : '');
      about.science = about.name || (near ? near.name : '');
      about.italic = about.title === about.science && ITALIC.has(near ? near.rank : about.rank);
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

  /** "species", "family", or a plain word where the source has no rank. */
  rank(p) {
    const { level } = this.about(p);
    return level && level !== 'unranked clade' ? level : this.tree.isTip(p) ? '' : 'group';
  }
}

/** A name in HTML, in italics where science writes it so. */
export const name = about => (about.italic ? `<i class="sci">${escape(about.title)}</i>` : escape(about.title));

const link = (text, url) => (url ? `<a href="${escape(url)}" target="_blank" rel="noopener">${escape(text)}</a>` : escape(text));

/* ---------- dates of splits ---------- */

/** One line for the map: "184 million", "52 million, modelled" or "no date". */
export function dateLabel(about) {
  if (!about.kind) return 'no date';
  return about.kind === KIND.calculated ? `${short(about.age)}, modelled` : short(about.age);
}

/** What is known about the date of a split: { says, more, source } in HTML. `sources` is sources.json. */
export function dateStory(about, sources) {
  if (!about.kind) return { says: 'No date known', more: 'Nobody has published a date for this split. Its place on the map is only a drawing position.', source: '' };
  const says = `About ${ago(about.age)}`;
  if (about.kind === KIND.calculated) {
    const study = sources.data.find(d => /2026, preprint/.test(d.name));
    return { says, more: 'Modelled by researchers: calculated from the published dates of other splits nearby. No study has dated this split itself.', source: `Source: ${link('Duke and others 2026, a preprint that other scientists have not yet reviewed', study.url)}.` };
  }
  if (about.kind === KIND.key) {
    const [, older, younger, how, paper] = sources.key_dates[about.key], source = `Source: ${link(sources.papers[paper], `https://doi.org/${paper.slice(4)}`)}. Checked by hand.`;
    if (how === 'range') return { says: capital(`between ${span(older, younger).replace(' to ', ' and ')}`), more: 'The study gives these two limits. The map shows the middle.', source };
    return { says, more: older ? `The study’s range is ${span(older, younger)}.` : '', source };
  }
  const studies = about.studies.map(i => sources.studies[i]);
  if (studies.length === 1) return { says, more: 'From one published study.', source: `Source: ${cite(studies[0])}` };
  return { says, more: `The middle of ${studies.length} published studies${about.low < about.high ? `, which range from ${span(about.high, about.low)}` : ''}.`,
    source: `<details><summary>The ${studies.length} studies</summary><ul>${studies.map(s => `<li>${cite(s)}</li>`).join('')}</ul></details>` };
}

function cite([text, url]) {
  const plain = text.replace(/\s*(https?:\/\/|doi:)\S+$/i, '');
  return url ? `${escape(plain)} ${link('Open the study', url)}` : escape(text);
}

/* ---------- extinct organisms ---------- */

/** When an extinct organism or group lived, as far as its fossils tell. */
export function fossilStory({ life, flags }) {
  if (!life) return flags & FLAG.recent ? { says: 'Died out in recent times', more: 'The Paleobiology Database has no dated fossils of it.' } : null;
  const [oldest] = life.first, youngest = life.last[1];
  const more = [life.finds ? `${number(life.finds)} dated ${life.finds === 1 ? 'find' : 'finds'} in the Paleobiology Database.` : 'The range is from a published study.'];
  if (flags & FLAG.doubt) more.push('Some of these records are unsure.');
  return { says: `Fossils from ${span(oldest, youngest)}`, more: more.join(' ') };
}

const PLACE_NOTES = [
  '',
  'Scientists only know the broad group that it belongs to. Its exact place in that group is uncertain, so its line is dashed.',
  'Its oldest fossil is older than the date of the group it belongs to. So it sits further back on the line to that group, and its line is dashed.',
  'The group it belongs to is not one single branch in this tree, so its exact place is uncertain and its line is dashed.',
];

/** Remarks that a reader should know, in plain sentences. */
export function remarks(about, isTip) {
  const { flags, uncertain, line, nearly, name } = about, out = [];
  if (uncertain) out.push(PLACE_NOTES[uncertain]);
  if (line) out.push('An early side branch: it grew from the line that leads to a living group, before that group itself began.');
  if (flags & FLAG.form) out.push('Named from one part only, such as a leaf, a tooth or a footprint.');
  if (isTip && flags & FLAG.cross) out.push('A cross between species.');
  if (isTip && flags & FLAG.sample) out.push('A strain or a sample without a full name, not a described species.');
  if (isTip && flags & FLAG.unlisted) out.push('Only the Open Tree of Life lists this name.');
  for (const g of nearly) {
    if (g.name === name) continue;
    out.push(`${g.common ? `${g.common} (${g.name})` : g.name} is nearly the same as this branch: ${g.inside}% of its members are here, and ${g.pure}% of what is here belongs to it.`);
  }
  return out;
}
