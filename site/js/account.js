// Google sign-in, the guest list, and the private dates, all through Firebase. What each person may read and write is decided by firestore.rules
// on Google's side, not here. The website works with what this file returns, and nothing else in it knows about Firebase.

import { FIREBASE } from './firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/';
const PIECE = 900000;               // bytes in a document, which can hold 1,048,576 in all
let auth, db, A, F;

/** Loads Firebase. Without a project in firebase-config.js there is nothing to load. */
export async function connect() {
  if (!FIREBASE) throw Object.assign(new Error('no Firebase project'), { code: 'site/not-set-up' });
  let core;
  [core, A, F] = await Promise.all(['app', 'auth', 'firestore-lite'].map(part => import(`${SDK}firebase-${part}.js`)));
  const { emulators, ...settings } = FIREBASE, app = core.initializeApp(settings);
  auth = A.getAuth(app);
  db = F.getFirestore(app);
  if (!emulators) return;
  // only in the tests, which talk to a pretend Firebase on the same computer
  A.connectAuthEmulator(auth, emulators.auth, { disableWarnings: true });
  F.connectFirestoreEmulator(db, ...emulators.firestore);
  window.signInAs = (email, more = {}) => A.signInWithCredential(auth, A.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true, ...more })));
}

/** Calls back with who is signed in: once at the start, then whenever it changes, in any tab. { id, email, name } or null. */
export function watch(tell) {
  A.onAuthStateChanged(auth, user => tell(user && { id: user.uid, email: user.email || '', name: user.displayName || '' }));
}

function google(hint) {
  const provider = new A.GoogleAuthProvider();
  // always let people pick the account, instead of quietly taking the one they used last
  provider.setCustomParameters({ prompt: 'select_account', ...(hint && { login_hint: hint }) });
  return provider;
}

/** Opens Google's window. It has to be called straight from a click, or browsers block it. */
export const signIn = () => A.signInWithPopup(auth, google());
export const signOut = () => A.signOut(auth);

/** Deletes the favorites of this person, and then the name and the address that Firebase keeps. Google wants a fresh sign-in for that, so its window may open first.
 *  begin(): called right before anything is deleted. If it says false, everything stays. */
export async function deleteAccount(begin) {
  const user = auth.currentUser, since = Date.now() - (Date.parse(user.metadata.lastSignInTime) || 0);
  if (since > 3 * 60000) await A.reauthenticateWithPopup(user, google(user.email));
  if (!begin()) return;
  await F.deleteDoc(mine(user.uid));
  try {
    await A.deleteUser(user);
  } catch (cause) {
    throw Object.assign(new Error('the favorites are deleted, and the account is not', { cause }), { code: 'site/half-deleted' });
  }
}

/* ---------- the guest list ---------- */

const placeOf = email => F.doc(db, 'approved', email);

/** This person's place on the guest list: { owner } or null. */
export async function lookUp({ email }) {
  const place = await F.getDoc(placeOf(email.toLowerCase()));
  return place.exists() ? { owner: place.data().owner === true } : null;
}

/** Everyone on the guest list, as [{ email, owner }] in the order of the alphabet. This and what follows is for the owner only. */
export async function readGuests() {
  const { docs } = await F.getDocs(F.collection(db, 'approved'));
  return docs.map(place => ({ email: place.id, owner: place.data().owner === true }));
}

/** Adds someone, by their address in small letters. Returns false if they were on the list already. */
export const addGuest = email => F.runTransaction(db, async together => {
  const place = placeOf(email), isNew = !(await together.get(place)).exists();
  if (isNew) together.set(place, {});
  return isNew;
});

export const removeGuest = email => F.deleteDoc(placeOf(email));

/* ---------- TimeTree's dates ---------- */

const piece = i => F.doc(db, 'timetree', String(i));

/** The file that pipeline/timetree.py made: { bytes, savedAt }, or null if the owner has not added it yet. */
export async function readDates() {
  const first = await F.getDoc(piece(0));
  if (!first.exists()) return null;
  const { pieces, version, savedAt } = first.data(), rest = await Promise.all(Array.from({ length: pieces - 1 }, (_, i) => F.getDoc(piece(i + 1)))), all = [first, ...rest].map(x => x.data());
  if (all.some(x => x?.version !== version)) throw new Error('the pieces do not belong together');
  return { bytes: new Uint8Array(await new Blob(all.map(x => x.data.toUint8Array())).arrayBuffer()), savedAt: savedAt.toDate() };
}

/** Replaces the dates, all pieces in one step. Only the owner can. */
export async function saveDates(bytes) {
  const pieces = Math.ceil(bytes.length / PIECE), batch = F.writeBatch(db), version = crypto.randomUUID();
  if (pieces > 10) throw new Error('the file is too large');
  for (let i = 0; i < pieces; i++) batch.set(piece(i), { data: F.Bytes.fromUint8Array(bytes.slice(i * PIECE, (i + 1) * PIECE)), pieces, version, savedAt: F.serverTimestamp() });
  await batch.commit();
}

/* ---------- favorites ---------- */

const mine = id => F.doc(db, 'favorites', id);

/** The favorites of this person as text, see favorites.js. Null if there are none yet. */
export async function readFavorites(id) {
  const saved = await F.getDoc(mine(id));
  return saved.exists() ? saved.data().list : null;
}

/** Saves what `change` makes of the text in the database, and returns it. If another device saves at the same moment, `change` runs again on that. */
export const changeFavorites = (id, change) => F.runTransaction(db, async together => {
  const saved = await together.get(mine(id)), list = change(saved.exists() ? saved.data().list : null);
  together.set(mine(id), { list, savedAt: F.serverTimestamp() });
  return list;
});

/* ---------- when something goes wrong ---------- */

/** What to tell someone. Empty if they closed Google's window themselves. */
export function problem(error) {
  switch (error?.code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return '';
    case 'auth/popup-blocked':
      return 'Your browser blocked Google’s sign-in window. Allow pop-up windows for this site, then try again.';
    case 'auth/user-mismatch':
      return 'That was a different Google account. Choose the one that you are signed in with here.';
    case 'auth/user-disabled':
      return 'This account has been turned off.';
    case 'auth/unauthorized-domain':
      return `Google does not know this address of the site yet. The owner has to add “${location.hostname}” to the authorized domains in Firebase.`;
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return 'Signing in with Google is not switched on in Firebase yet. That is for the owner of this site to do.';
    case 'permission-denied':
      return 'The database turned the request away. Reload the page. If that does not help, tell the owner of this site.';
    case 'resource-exhausted':
      return 'The site has used up its free allowance for today. It starts fresh at midnight Pacific time.';
    case 'site/half-deleted':
      return 'Your favorites are deleted, but your sign-in details are still there. Check your connection, then try again.';
    case 'site/full':
      return 'There is no more room. Remove some favorites first.';
    case 'site/not-set-up':
      return 'Signing in is not set up yet.';
    default:
      return 'Google could not be reached. Check your connection, then try again.';
  }
}
