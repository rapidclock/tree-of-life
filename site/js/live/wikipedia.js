// Introductions from Wikipedia, and pictures from Wikimedia Commons with their authors.

import { ask, lines, plain, query, safe } from './ask.js';

const KEEP = new Set(['P', 'B', 'STRONG', 'I', 'EM', 'SUB', 'SUP', 'SMALL']);
const DROP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT', 'IMG', 'SVG', 'MATH', 'TABLE']);

/** Rebuilds a text from its words, bold and italics. Nothing else of what the other site sends gets through. */
export function clean(html) {
  const from = new DOMParser().parseFromString(html, 'text/html').body, to = document.createElement('div');
  (function copy(a, b) {
    for (const node of a.childNodes) {
      if (node.nodeType === 3) b.append(node.nodeValue);
      if (node.nodeType !== 1 || DROP.has(node.nodeName.toUpperCase())) continue;
      copy(node, KEEP.has(node.nodeName) ? b.appendChild(document.createElement(node.nodeName)) : b);
    }
  })(from, to);
  for (const p of to.querySelectorAll('p')) if (!p.textContent.trim()) p.remove();
  return to.innerHTML;
}

/** Wikipedia takes the pronunciation out of its texts, which can leave "()", "(or)" or "(; hominids )" behind. */
export const tidy = html => html.replace(/\s*\((?:[\s;,]|\bor\b)*\)/g, '').replace(/\((?:[\s;,]|or\s*;)+/g, '(').replace(/\s+\)/g, ')');

/** The start of an article as { title, html, url }. null if there is none, or if the name has several meanings. */
export async function article(title, language = 'en') {
  const j = await ask(`https://${language}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replaceAll(' ', '_'))}`);
  if (!j || j.type !== 'standard' || !j.extract_html) return null;
  return { title: j.titles?.normalized || plain(j.title), html: tidy(clean(j.extract_html)), url: safe(j.content_urls?.desktop?.page) || `https://${language}.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}` };
}

// Commons gives a text as { en, de, … } if its languages are marked, and else as it is, in a language that nobody can tell.
const inEnglish = field => (typeof field?.value === 'object' ? field.value.en : '') || '';
const other = field => (typeof field?.value === 'object' ? Object.entries(field.value).find(([language, text]) => language !== '_type' && typeof text === 'string')?.[1] : field?.value) || '';

/** Who made a picture, in one line. " / " stands for a new one, so that two names never look like one. What only leads to another page there says nothing here, and is left out: "(talk)", "[1]", "You can contact this user here." */
const people = html => lines(html).replace(/([^.,;:])\n/g, '$1 / ').replaceAll('\n', ' ')
  .replace(/ ?\[\d+\]| ?[(«] ?talk(?: · contribs)? ?[)»]( (?=\p{Lu}))?/gu, (mark, name) => (name ? ' / ' : '')).replace(/([.!?]) [^.!?]* here\.$/, '$1');

const page = file => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replaceAll(' ', '_'))}`;

/** A file on Commons, with its author. If Commons does not tell the author now, the link to its page has to do. */
export async function commons(file) {
  const picture = { url: `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replaceAll(' ', '_'))}?width=800`, page: page(file), from: 'Wikimedia Commons', title: file.replace(/\.\w+$/, '').replaceAll('_', ' '), author: '', license: null, says: '' };
  try {
    const j = await ask(`https://commons.wikimedia.org/w/api.php?${query({ action: 'query', format: 'json', formatversion: 2, origin: '*', prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: 800, iiextmetadatamultilang: 1,
      iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl|ImageDescription', titles: `File:${file}` })}`);
    const info = j?.query?.pages?.[0]?.imageinfo?.[0], about = info?.extmetadata || {};
    if (!info) return j?.query ? null : picture;         // null: the file is gone
    picture.url = safe(info.thumburl) || picture.url;
    picture.page = safe(info.descriptionurl) || picture.page;
    picture.author = people(inEnglish(about.Artist) || other(about.Artist));
    const says = lines(inEnglish(about.ImageDescription));
    if (!/https?:|\b(File|Image|User):|^For more information about this, see /i.test(says)) picture.says = says;
    const name = plain(inEnglish(about.LicenseShortName) || other(about.LicenseShortName));
    if (name) picture.license = { name, url: safe(inEnglish(about.LicenseUrl) || other(about.LicenseUrl)) };
  } catch { /* the picture itself can still be there */ }
  return picture;
}
