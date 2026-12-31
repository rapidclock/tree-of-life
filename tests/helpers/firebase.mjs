// Works the pretend Firebase that the tests run against. Start it with:
//   npx firebase-tools@15.40.0 emulators:start --project demo-tree-of-life --only auth,firestore       (needs Java 21 or later)

const HOST = 'http://127.0.0.1:8080', ROOT = 'projects/demo-tree-of-life/databases/(default)/documents';
export const running = await Promise.all([HOST, 'http://127.0.0.1:9099'].map(url => fetch(url))).then(() => true, () => false);
export const why = running ? false : 'The pretend Firebase is not running, see tests/helpers/firebase.mjs';

/** Takes the place of site/js/firebase-config.js. */
export const CONFIG = `export const FIREBASE = { apiKey: 'demo', authDomain: 'demo-tree-of-life.firebaseapp.com', projectId: 'demo-tree-of-life',
  emulators: { auth: 'http://127.0.0.1:9099', firestore: ['127.0.0.1', 8080] } };`;

let made = 0;
export const newEmail = () => `guest-${process.pid}-${Date.now()}-${made++}@example.com`;

const coded = o => Buffer.from(JSON.stringify(o)).toString('base64url');
/** What someone's browser sends along. The pretend database reads a sign-in that nobody signed. The real one checks Google's signature.
 *  'owner' stands for the console, which the rules do not hold back. */
function headers(who) {
  if (!who) return { 'Content-Type': 'application/json' };
  if (who === 'console') return { 'Content-Type': 'application/json', Authorization: 'Bearer owner' };
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: 'https://securetoken.google.com/demo-tree-of-life', aud: 'demo-tree-of-life', auth_time: now, iat: now, exp: now + 3600, sub: who.id, user_id: who.id, email: who.email,
    email_verified: who.verified ?? true, firebase: { sign_in_provider: who.provider ?? 'google.com', identities: {} } };
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${coded({ alg: 'none', typ: 'JWT' })}.${coded(claims)}.` };
}

export const get = async (who, path) => (await fetch(`${HOST}/v1/${ROOT}/${path}`, { headers: headers(who) })).status;
export const remove = async (who, path) => (await fetch(`${HOST}/v1/${ROOT}/${path}`, { method: 'DELETE', headers: headers(who) })).status;
/** Saves a document. `stamp`: with the time of the database in `savedAt`, as the website does. */
export async function put(who, path, fields, stamp = true) {
  const write = { update: { name: `${ROOT}/${path}`, fields }, ...(stamp && { updateTransforms: [{ fieldPath: 'savedAt', setToServerValue: 'REQUEST_TIME' }] }) };
  return (await fetch(`${HOST}/v1/${ROOT}:commit`, { method: 'POST', headers: headers(who), body: JSON.stringify({ writes: [write] }) })).status;
}

/** What the owner does in the console. */
export const approve = (email, owner) => put('console', `approved/${email}`, owner === undefined ? {} : { owner: { booleanValue: owner } }, false);
export const unapprove = email => remove('console', `approved/${email}`);
export const text = s => ({ stringValue: s });
export const bytes = b => ({ bytesValue: Buffer.from(b).toString('base64') });
