// Guided tours: what is in them, and how their texts are read. What happens on the page is in tour-card.js, the texts are in site/data/tours.json.
//
// A tour goes through "time" (the whole map grows, moment by moment) or through the "tree" (from group to group, as they are today). Its stops have:
//   age       the moment, in millions of years. 0 is today.
//   split     instead of an age: the address of a group, or of two members whose lines part there. The date is then the one that the map has for this split.
//   big, unit instead of an age: what stands there in large letters.
//   show      the moment that the map shows, if it differs. In tours through time only, and close to the age: just after a split, its branches can be seen.
//   view      the group that the map shows. In tours through the tree only. Without it, the map shows the split.
//   light     addresses of what the stop is about. Their lines are lit and their names are on the map.
//   bright    true if the stop is about more than what is lit. The rest of the tree is not darkened as much then, and nothing is said about where the lit lines meet.
//   genomes   true if the map lights up where a genome has been read, like the button “DNA”, instead of what is in `light`.
//   title, text, term (scientific names), unsure (what scientists do not agree on), more (a last link: [words, address]), sources (keys of `sources`).
// In all texts, *words* are written in the italics of science, and [words](#address) is a link into the map.
//
// Every statement has a published source at its stop. No date from TimeTree may stand here: those are for approved people only.

import { text } from './bytes.js';
import { short } from './scale.js';
import { escape } from './words.js';

export class Tours {
  constructor(read) {
    Object.assign(this, { read, list: [], sources: {}, loading: null });
  }

  /** Loads the texts when they are first needed. */
  load() {
    this.loading ||= this.read('tours.json').then(bytes => {
      const { tours, sources } = JSON.parse(text.decode(bytes));
      Object.assign(this, { list: tours, sources });
    }).catch(error => {
      this.loading = null;          // the next click tries again
      throw error;
    });
    return this.loading;
  }

  find(id) {
    return this.list.find(tour => tour.id === id);
  }
}

/** "#tour/life/5": the fifth stop. */
export const addressOf = (tour, at) => `#tour/${tour.id}/${at + 1}`;

/** { id, at } of such an address. `id` is empty for the list of tours. */
export function partsOf(address) {
  const [, id = '', stop = '1'] = address.split('/');
  return { id, at: Math.max(0, (parseInt(stop, 10) || 1) - 1) };
}

/** A text of the tours in HTML. */
export const markup = words => escape(words).replace(/\[([^\]]+)\]\((#[^)\s]+)\)/g, '<a href="$2">$1</a>').replace(/\*([^*]+)\*/g, '<i class="science">$1</i>');

/** The same without links and italics. */
export const plain = words => words.replace(/\[([^\]]+)\]\(#[^)\s]+\)/g, '$1').replaceAll('*', '');

/** All addresses that a stop needs on the map. */
export const placesOf = ({ split = [], view = [], light = [] }) => [...new Set([split, view, light].flat())];

/** The large number of a stop and the words below it: ["443", "million years ago"]. */
export function headline(stop, age = stop.age) {
  if (stop.big) return [stop.big, stop.unit];
  if (age === undefined) return ['', ''];
  if (!age) return ['Today', ''];
  const [number, unit] = short(age).split(' ');
  return [number, `${unit ? `${unit} ` : ''}years ago`];
}

/** How long a stop stays when the tour plays by itself: time to look at the map, and to read. */
export const secondsFor = stop => 5 + plain([stop.title, stop.text, stop.term, stop.unsure].filter(Boolean).join(' ')).split(/\s+/).length / 3;

/** Where the lines of two points part. */
export function partingOf(tree, a, b) {
  const line = new Set(tree.line(a));
  let p = b;
  while (!line.has(p)) p = tree.parent[p];
  return p;
}
