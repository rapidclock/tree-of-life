// Checks the favorites without a browser: what can be done with them, and two devices that change them at the same time.
// Run with: node --test tests/favorites.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addList, drop, dropList, Favorites, GENERAL, isVirus, LONGEST, pack, renameList, save, tidy, unpack } from '../site/js/favorites.js';

const thing = (at, name = at) => ({ at, name, science: name, italic: false, color: '#fff' });
const lion = { at: 'Panthera_leo.o563151', name: 'Lion', science: 'Panthera leo', italic: false, color: '#ffb35c' }, rex = { at: 'Tyrannosaurus_rex.p54833', name: 'T. rex', science: 'Tyrannosaurus rex', italic: false, color: '#5fe3c8' };
const after = (...steps) => steps.reduce((state, step) => step(state), unpack(null));
const where = ({ items }) => Object.fromEntries(items.map(f => [f.at, f.list]));

/** Stands for the database: one text, changed by one device at a time. `slow` holds changes back until they are let go. */
function database(text = null) {
  const base = { text, down: false, reads: 0, changes: 0, read: async () => {
    base.reads++;
    if (base.down) throw new Error('offline');
    return base.text;
  }, change: async change => {
    await null;
    if (base.down) throw new Error('offline');
    base.changes++;
    return (base.text = change(base.text));
  } };
  return base;
}
const device = async base => {
  const it = new Favorites(base);
  await it.load();
  return it;
};

test('saving, moving and removing', () => {
  assert.deepEqual(after(save(lion)).items, [{ ...lion, list: GENERAL }]);
  const both = after(save(lion), save(rex, 'Dinosaurs'));
  assert.deepEqual(both.lists, ['Dinosaurs']);
  assert.deepEqual(where(both), { [lion.at]: GENERAL, [rex.at]: 'Dinosaurs' });
  assert.deepEqual(where(save(lion, 'Cats')(both)), { [lion.at]: 'Cats', [rex.at]: 'Dinosaurs' });
  assert.equal(save(lion, 'dinosaurs')(both).items[0].list, 'Dinosaurs');           // no second list that differs in capital letters
  assert.deepEqual(where(drop(rex.at)(both)), { [lion.at]: GENERAL });
  assert.equal(after(save(lion), save(lion)).items.length, 1);
});

test('a virus or a group of viruses is still the same one after it got another name', async () => {
  // the official list gave this one another name in 2026
  const old = thing('virus/Junduvirus_communis.ICTV202113484', 'Junduvirus communis'), now = thing('virus/Arseivirus_communis.ICTV202113484', 'Arseivirus communis');
  const it = await device(database(pack(after(save(lion), save(old, 'Viruses')))));
  assert.equal(it.find(now.at).name, 'Junduvirus communis');
  await it.do(save(now, 'Of bacteria'));
  assert.deepEqual(where(it), { [lion.at]: GENERAL, [now.at]: 'Of bacteria' });
  await it.do(drop(old.at));
  assert.deepEqual(where(it), { [lion.at]: GENERAL });

  // groups of viruses have such numbers too. Where the map shows two as one, it asks for both numbers
  const herpes = thing('viruses/Herviviricetes.ICTV201907122', 'Herviviricetes');
  await it.do(save(herpes));
  assert.equal(it.find('viruses/A_new_name.ICTV201907122').name, 'Herviviricetes');
  assert.equal(it.find('viruses/Herpesvirales.ICTV20080002', 'ICTV201907121', 'ICTV201907122').name, 'Herviviricetes');
  assert.equal(it.find('viruses/Herpesvirales.ICTV20080002', 'ICTV201907121'), null);

  // two organisms with one name are two favorites, such as the fig trees and the fig snails
  const figs = after(save(thing('Ficus.o1')), save(thing('Ficus.o2')), save(thing('Ficus')));
  assert.equal(figs.items.length, 3);
  assert.deepEqual(drop('Ficus.o2')(figs).items.map(f => f.at), ['Ficus.o1', 'Ficus']);
  assert.deepEqual([old.at, herpes.at, 'viruses/No_realm', lion.at, 'Virus.o5', 'virus', 'viruses'].map(isVirus), [true, true, true, false, false, false, false]);
});

test('categories can be added, renamed, joined and deleted, and nothing in them gets lost', () => {
  const start = after(save(lion, 'Cats'), save(rex, 'Dinosaurs'), addList('Empty'), addList('cats'));
  assert.deepEqual(start.lists, ['Cats', 'Dinosaurs', 'Empty']);
  const renamed = renameList('Cats', 'Big cats')(start);
  assert.deepEqual([renamed.lists, where(renamed)[lion.at]], [['Big cats', 'Dinosaurs', 'Empty'], 'Big cats']);
  assert.deepEqual(renameList('Cats', 'CATS')(start).lists, ['CATS', 'Dinosaurs', 'Empty']);
  const joined = renameList('Cats', 'dinosaurs')(start);
  assert.deepEqual([joined.lists, where(joined)[lion.at]], [['Dinosaurs', 'Empty'], 'Dinosaurs']);
  const less = dropList('Dinosaurs')(start);
  assert.deepEqual([less.lists, where(less)[rex.at]], [['Cats', 'Empty'], GENERAL]);
  assert.deepEqual(renameList('Gone', 'New')(start), { lists: start.lists, items: start.items });
});

test('the text in the database gives back what was saved', () => {
  const state = after(save(lion, 'Cats “& more”'), save(rex), addList('Käfer'));
  assert.deepEqual(unpack(pack(state)), state);
  assert.deepEqual(unpack(''), { lists: [], items: [] });
  assert.throws(() => unpack('{"format":2}'), /newer version/);
  const many = Array.from({ length: 1000 }, (_, i) => save(thing(`Some_long_scientific_name_${i}.o${i}`, `A long everyday name, number ${i}`)));
  assert.ok(new TextEncoder().encode(pack(after(...many))).length < 200000);           // the limit in firestore.rules
  assert.throws(() => pack(after(...Array.from({ length: 1000 }, (_, i) => save(thing(`${i}`, 'ü'.repeat(120)))))), { code: 'site/full' });
  assert.equal(tidy('  Big \n cats  '), 'Big cats');
  assert.equal(tidy('x'.repeat(99)).length, LONGEST);
});

test('two devices do not undo each other', async () => {
  const base = database(pack(after(save(lion), save(thing('dog'))))), laptop = await device(base), phone = await device(base);
  await Promise.all([laptop.do(save(rex, 'Dinosaurs')), phone.do(save(lion, 'Cats')), phone.do(drop('dog'))]);
  assert.deepEqual(where(unpack(base.text)), { [lion.at]: 'Cats', [rex.at]: 'Dinosaurs' });
  await Promise.all([laptop.load(), phone.load()]);
  assert.deepEqual(where(laptop), where(phone));

  // one renames a list while the other puts something into it: the new name wins, and nothing is lost
  await laptop.do(renameList('Dinosaurs', 'Giants'));
  await phone.do(save(thing('Triceratops.p38862'), 'Dinosaurs'));
  assert.deepEqual(unpack(base.text).items.map(f => f.at).sort(), [lion.at, rex.at, 'Triceratops.p38862'].sort());
});

test('changes show at once, wait while there is no connection, and are saved later', async () => {
  const base = database(), it = await device(base);
  let told = 0;
  it.tell = () => told++;
  base.down = true;
  const saving = it.do(save(lion));
  assert.equal(it.items.length, 1);
  await saving;
  assert.ok(it.trouble && told && base.text === null);
  await it.do(save(rex));
  assert.deepEqual([it.items.length, it.waiting.length], [2, 2]);
  await it.load();                                    // reading does not work either: nothing gets lost
  assert.equal(it.items.length, 2);
  base.down = false;
  await it.load();
  assert.equal(it.items.length, 2);
  await it.send();
  assert.deepEqual([it.trouble, it.waiting.length, unpack(base.text).items.length], [null, 0, 2]);
});

test('what was done while a change is on its way is saved too', async () => {
  const base = database(), it = await device(base);
  const first = it.do(save(lion));
  it.do(save(rex));
  it.do(save(lion, 'Cats'));
  await first;
  assert.deepEqual(where(unpack(base.text)), { [lion.at]: 'Cats', [rex.at]: GENERAL });
  assert.deepEqual(where(it), where(unpack(base.text)));
});

test('favorites of a newer version of the site are left alone', async () => {
  const text = '{"format":2,"things":[]}', base = database(text), it = await device(base);
  assert.ok(it.trouble && !it.loaded);
  await it.do(save(lion));
  assert.equal(base.text, text);
});
