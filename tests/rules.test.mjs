// Tries to get around firestore.rules, through the same door that the website uses. Needs the pretend Firebase, see helpers/firebase.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { approve, bytes, get, newEmail, put, remove, text, unapprove, why } from './helpers/firebase.mjs';

const options = { skip: why };
let n = 0;
const someone = (more = {}) => ({ id: `id-${process.pid}-${Date.now()}-${n++}`, email: newEmail(), ...more });
async function guest(owner, more) {
  const who = someone(more);
  await approve(who.email.toLowerCase(), owner);
  return who;
}
const dates = (more = {}) => ({ data: bytes('invented'), pieces: { integerValue: '1' }, version: text('v'), ...more });

test('people on the guest list can read TimeTree’s dates, and nobody else', options, async () => {
  const owner = await guest(true), member = await guest(), stranger = someone();
  assert.equal(await put(owner, 'timetree/0', dates()), 200);
  assert.equal(await get(member, 'timetree/0'), 200);
  assert.equal(await get(owner, 'timetree/0'), 200);
  for (const who of [null, stranger, { ...member, verified: false }, { ...member, provider: 'password' }, { ...member, provider: 'anonymous' }]) assert.equal(await get(who, 'timetree/0'), 403);
  assert.equal(await get(member, 'timetree'), 403);
  await unapprove(member.email);
  assert.equal(await get(member, 'timetree/0'), 403);
});

test('only the owner can change them, and only in the right form', options, async () => {
  const owner = await guest(true), member = await guest(), almost = await guest(false), stranger = someone();
  for (const who of [null, stranger, member, almost]) {
    assert.equal(await put(who, 'timetree/0', dates()), 403);
    assert.equal(await remove(who, 'timetree/0'), 403);
  }
  for (const [path, fields, stamp] of [['timetree/x', dates()], ['timetree/10', dates()], ['timetree/0/more/1', dates()], ['timetree/0', dates({ data: text('x') })], ['timetree/0', dates({ more: text('x') })], ['timetree/0', dates(), false]]) {
    assert.equal(await put(owner, path, fields, stamp), 403, path);
  }
  assert.equal(await put(owner, 'timetree/9', dates()), 200);
  assert.equal(await remove(owner, 'timetree/9'), 200);
});

test('people can look themselves up on the guest list, and only the owner can do more', options, async () => {
  const owner = await guest(true), member = await guest(), almost = await guest(false), other = await guest(), stranger = someone(), worded = someone(), yes = { owner: { booleanValue: true } };
  // the console makes a new field a text at first, and "true" as a text is not true
  assert.equal(await put('console', `approved/${worded.email}`, { owner: text('true') }, false), 200);
  for (const who of [null, stranger, member, almost, worded, { ...owner, verified: false }, { ...owner, provider: 'password' }]) {
    const own = `approved/${(who ?? stranger).email}`;
    assert.equal(await get(who, 'approved'), 403);
    assert.equal(await get(who, `approved/${other.email}`), 403);
    for (const path of [own, `approved/${other.email}`, `approved/${newEmail()}`]) for (const fields of [{}, yes]) assert.equal(await put(who, path, fields, false), 403);
    for (const path of [own, `approved/${other.email}`]) assert.equal(await remove(who, path), 403);
  }
  assert.equal(await get(member, `approved/${member.email}`), 200);
  assert.equal(await get(stranger, `approved/${stranger.email}`), 404);
  assert.equal(await get(owner, 'approved'), 200);
  assert.equal(await get(owner, `approved/${other.email}`), 200);
});

test('the owner adds guests and takes them off, and both count at once', options, async () => {
  const owner = await guest(true), friend = someone(), place = `approved/${friend.email}`, mine = `favorites/${friend.id}`;
  assert.equal(await put(owner, 'timetree/0', dates()), 200);
  assert.equal(await get(friend, 'timetree/0'), 403);
  assert.equal(await put(owner, place, {}, false), 200);
  assert.equal(await get(friend, 'timetree/0'), 200);
  assert.equal(await put(friend, mine, { list: text('[]') }), 200);
  // the same sign-in, a moment later
  assert.equal(await remove(owner, place), 200);
  assert.equal(await get(friend, place), 404);
  for (const status of [await get(friend, 'timetree/0'), await get(friend, mine), await put(friend, mine, { list: text('[]') })]) assert.equal(status, 403);
  assert.equal(await remove(owner, place), 200, 'another device was faster');
  // nothing of theirs was deleted, so it is there again if they come back
  assert.equal(await put(owner, place, {}, false), 200);
  assert.equal(await get(friend, mine), 200);
});

test('nobody becomes an owner from the website, and no owner is taken off there', options, async () => {
  const owner = await guest(true), second = await guest(true), member = await guest(), place = who => `approved/${who.email}`;
  for (const fields of [{ owner: { booleanValue: true } }, { owner: { booleanValue: false } }, { note: text('x') }]) {
    for (const who of [someone(), member, second, owner]) assert.equal(await put(owner, place(who), fields, false), 403);
  }
  assert.equal(await put(owner, place(someone()), {}), 403, 'not with the time in it either');
  for (const who of [member, second, owner]) assert.equal(await put(owner, place(who), {}, false), 403, 'an empty one would take the "owner" away');
  for (const who of [second, owner]) assert.equal(await remove(owner, place(who)), 403);
  for (const who of [second, owner]) assert.equal(await get(who, 'approved'), 200);
});

test('an address that could never match is not added', options, async () => {
  const owner = await guest(true), [name, host] = newEmail().split('@');
  for (const id of [`${name.toUpperCase()}@${host}`, name, `${name}@example`, `${name} x@${host}`, `@${host}`, `${name}@x@${host}`]) assert.equal(await put(owner, `approved/${id}`, {}, false), 403, id);
  assert.equal(await put(owner, `approved/${name}+x.y_z@mail.${host}`, {}, false), 200);
});

test('capital letters in an address make no difference', options, async () => {
  const member = await guest();
  assert.equal(await get({ ...member, email: member.email.toUpperCase() }, 'timetree/7'), 404);
});

test('favorites belong to one person', options, async () => {
  const me = await guest(), other = await guest(), stranger = someone(), mine = `favorites/${me.id}`, list = s => ({ list: text(s) });
  assert.equal(await put(me, mine, list('[]')), 200);
  assert.equal(await get(me, mine), 200);
  for (const who of [null, other, stranger]) for (const status of [await get(who, mine), await put(who, mine, list('[]')), await remove(who, mine)]) assert.equal(status, 403);
  assert.equal(await put(stranger, `favorites/${stranger.id}`, list('[]')), 403);
  assert.equal(await put(me, mine, list('x'.repeat(200000))), 200);
  for (const [fields, stamp] of [[list('x'.repeat(200001))], [{ list: bytes('x') }], [{ ...list('[]'), more: text('x') }], [list('[]'), false]]) assert.equal(await put(me, mine, fields, stamp), 403);
  await unapprove(me.email);
  assert.equal(await get(me, mine), 403);
  assert.equal(await remove(me, mine), 200);
});

test('everything else is closed', options, async () => {
  const owner = await guest(true);
  assert.equal(await get(owner, 'anything/else'), 403);
  assert.equal(await put(owner, 'anything/else', {}, false), 403);
});
