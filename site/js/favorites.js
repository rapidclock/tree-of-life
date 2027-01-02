// Favorites: organisms, groups and viruses that someone wants to keep, in lists of one level. Needs no page.
//
// They are one text for each person, in the database behind the sign-in. Two devices can change it at the same time, so a change is never sent as
// "this is the whole list now", but done again on whatever the database holds at that moment.

export const MOST = 1000, MOST_LISTS = 50, LONGEST = 40;
const LARGEST = 200000;             // bytes, the limit in firestore.rules
/** Where things go without a choice. It is always there and has no name in the data. */
export const GENERAL = '';

const FORMAT = 1;
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

/** Is this the address of a virus, or of a group of them? They have no place on the tree, so they cannot be traced there. */
export const isVirus = at => /^virus(es)?\//.test(at);
/** What tells if two addresses lead to the same thing. A virus or a group of them keeps its number at ICTV when it gets another name, so for these it is that number. */
export const idOf = at => (isVirus(at) && /\.(ICTV\w+)$/.exec(at)?.[1]) || at;

/** The text of the database as { lists: [name], items: [{ at, name, science, italic, color, list }] }. `at` is an address without its "#": "Panthera_leo.o563151", or
 *  "virus/Lyssavirus_rabies.ICTV19710311", or "viruses/Coronaviridae.ICTV19750006" for a group of viruses. */
export function unpack(text) {
  if (!text) return { lists: [], items: [] };
  const { format, lists, items } = JSON.parse(text);
  if (format !== FORMAT || !Array.isArray(lists) || !Array.isArray(items)) throw new Error('These favorites were saved by a newer version of the site.');
  return { lists, items: items.map(([at, name, science, italic, color, list]) => ({ at, name, science, italic: !!italic, color, list: list < 0 ? GENERAL : lists[list] ?? GENERAL })) };
}

export function pack({ lists, items }) {
  const text = JSON.stringify({ format: FORMAT, lists, items: items.map(f => [f.at, f.name, f.science, f.italic ? 1 : 0, f.color, lists.indexOf(f.list)]) });
  if (new TextEncoder().encode(text).length > LARGEST) throw Object.assign(new Error('too many favorites'), { code: 'site/full' });
  return text;
}

/** The name of a list as it is kept. */
export const tidy = name => name.replace(/\s+/g, ' ').trim().slice(0, LONGEST).trim();

/* What someone can do. Each returns a function from the old state to the new one, which also works if another device was faster. */

const withList = (lists, name) => lists.find(l => same(l, name)) ?? name;

/** Saves something, or moves it to another list. A list that is not there yet is made. */
export const save = (item, list = GENERAL) => ({ lists, items }) => {
  const into = list && withList(lists, list), old = items.findIndex(f => idOf(f.at) === idOf(item.at)), it = { ...item, list: into }, next = into && !lists.includes(into) ? [...lists, into] : lists;
  return { lists: next, items: old < 0 ? [...items, it] : items.map((f, i) => (i === old ? it : f)) };
};
export const drop = at => ({ lists, items }) => ({ lists, items: items.filter(f => idOf(f.at) !== idOf(at)) });
export const addList = name => ({ lists, items }) => ({ lists: lists.some(l => same(l, name)) ? lists : [...lists, name], items });
/** Gives a list another name. If there is a list with that name, they become one. */
export const renameList = (from, to) => ({ lists, items }) => {
  if (!lists.includes(from)) return { lists, items };
  const others = lists.filter(l => l !== from), into = withList(others, to);
  return { lists: others.includes(into) ? others : lists.map(l => (l === from ? into : l)), items: items.map(f => (f.list === from ? { ...f, list: into } : f)) };
};
/** Deletes a list. What was in it is kept. */
export const dropList = name => ({ lists, items }) => ({ lists: lists.filter(l => l !== name), items: items.map(f => (f.list === name ? { ...f, list: GENERAL } : f)) });

/** The favorites of one person. */
export class Favorites {
  /** store: { read(): text or null, change(old text => new text): the new text }. `tell` is called after every change, also one that comes from the store. */
  constructor(store, tell = () => {}) {
    Object.assign(this, { store, tell, lists: [], items: [], waiting: [], busy: null, trouble: null, loaded: false });
  }

  /** What is saved under one of these addresses or numbers at ICTV, or null. */
  find(...addresses) {
    const ids = addresses.map(idOf);
    return this.items.find(f => ids.includes(idOf(f.at))) || null;
  }

  inList(list) {
    return this.items.filter(f => f.list === list);
  }

  set({ lists, items }) {
    Object.assign(this, { lists, items });
    this.tell();
  }

  /** Reads what is saved. What was changed here and is not saved yet stays. */
  async load() {
    try {
      const state = unpack(await this.store.read());
      if (this.busy) return;                                               // a save brings something newer
      this.loaded = true;
      if (!this.waiting.length) this.trouble = null;
      this.set(this.waiting.reduce((s, step) => step(s), state));
    } catch (error) {
      if (this.loaded) return;                                             // keep what is there, and try again another time
      this.trouble = error;
      this.tell();
    }
  }

  /** Does something from above: at once on the page, and then in the database. */
  do(step) {
    this.waiting.push(step);
    this.set(step(this));
    return this.send();
  }

  /** Saves what is waiting. */
  send() {
    if (!this.waiting.length) return this.busy;
    this.busy ||= this.work().finally(() => {
      this.busy = null;
    });
    return this.busy;
  }

  async work() {
    while (this.waiting.length) {
      const steps = [...this.waiting];
      let text;
      try {
        text = await this.store.change(old => pack(steps.reduce((s, step) => step(s), unpack(old))));
      } catch (error) {
        this.trouble = error;
        this.tell();
        return;
      }
      this.waiting.splice(0, steps.length);
      this.trouble = null;
      this.loaded = true;
      this.set(this.waiting.reduce((s, step) => step(s), unpack(text)));
    }
  }
}
