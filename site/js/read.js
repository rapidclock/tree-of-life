/** Reads a file of site/data. Everything that the site loads later comes through here. */
export async function read(path) {
  const answer = await fetch(new URL(`../data/${path}`, import.meta.url));
  if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
  return answer.arrayBuffer();
}
