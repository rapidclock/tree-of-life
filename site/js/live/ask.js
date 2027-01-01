// Questions to other websites while someone reads a page. Every answer is kept until the site is closed.

const kept = new Map();
const PATIENCE = 15000;

/** The answer as JSON, or null if there is none for this question. Throws if the other site cannot be reached. */
export function ask(url) {
  if (!kept.has(url)) {
    if (kept.size > 400) kept.clear();
    kept.set(url, send(url).catch(error => {
      kept.delete(url);
      throw error;
    }));
  }
  return kept.get(url);
}

async function send(url) {
  const answer = await fetch(url, { signal: AbortSignal.timeout(PATIENCE), credentials: 'omit', referrerPolicy: 'origin' });
  if (answer.status === 404 || answer.status === 204) return null;
  if (!answer.ok) throw new Error(`${new URL(url).host} answered ${answer.status}`);
  return answer.json();
}

export const query = values => new URLSearchParams(Object.entries(values).flatMap(([k, v]) => (Array.isArray(v) ? v.map(x => [k, x]) : [[k, v]]))).toString();

/** Text from another site without its tags. */
export function plain(html) {
  return new DOMParser().parseFromString(String(html ?? ''), 'text/html').body.textContent.replace(/\s+/g, ' ').trim();
}

/** The same for a text of several lines: each paragraph, entry and line of the other site is one here too. What it hides stays out, and so do its footnote marks, which lead nowhere here. */
export function lines(html) {
  const { body } = new DOMParser().parseFromString(String(html ?? '').replace(/\s+/g, ' '), 'text/html');
  for (const e of body.querySelectorAll('style, script, [style*="display:none"], [style*="display: none"], .noprint, .reference, .mw-cite-backlink')) e.remove();
  for (const e of body.querySelectorAll('br, p, div, li, dt, dd, th, td, h1, h2, h3, h4, h5, h6')) e.replaceWith('\n', ...e.childNodes, '\n');
  return body.textContent.split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

/** Only real web addresses. */
export const safe = url => (/^https:\/\//i.test(url || '') ? url : /^http:\/\//i.test(url || '') ? url.replace(/^http:/i, 'https:') : '');

/** An open license as { name, url }, or null if the picture may not be shown here. Pictures are cropped to fit, so "no derivatives" is left out. */
export function license(said) {
  const s = String(said || '').toLowerCase();
  if (!s || /-nd|nc-nd|all rights/.test(s)) return null;
  if (/publicdomain\/mark|pdm|public domain/.test(s)) return { name: 'public domain', url: 'https://creativecommons.org/publicdomain/mark/1.0/' };
  if (/cc0|publicdomain\/zero/.test(s)) return { name: 'CC0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' };
  const kind = /\b(by(?:-nc)?(?:-sa)?)\b/.exec(s)?.[1];
  if (!kind) return null;
  const version = /\b([1-4]\.0|2\.5)\b/.exec(s)?.[1] || '4.0';
  return { name: `CC ${kind.toUpperCase()} ${version}`, url: `https://creativecommons.org/licenses/${kind}/${version}/` };
}
