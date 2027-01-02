let version = '';

/** Reads a file of site/data. Everything that the site loads later comes through here.
 *
 *  Browsers keep each file for ten minutes. After an update of the tree they could mix old files with new ones, and the numbers of the points differ. So meta.json is
 *  always asked for again, and its version is a part of every other address. */
export async function read(path) {
  const first = path === 'meta.json', address = new URL(`../data/${path}`, import.meta.url);
  if (version) address.searchParams.set('v', version);
  const answer = await fetch(address, { cache: first ? 'no-cache' : 'default', signal: AbortSignal.timeout(60000) });
  if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
  const bytes = await answer.arrayBuffer();
  if (first) version = JSON.parse(new TextDecoder().decode(bytes)).version;
  return bytes;
}
