// The page about this site: how to read the map, and where everything on it comes from.

import { capital, escape, number } from './words.js';

const link = (text, url) => `<a href="${escape(url)}" target="_blank" rel="noopener">${escape(text)}</a>`;
const drawing = inner => `<svg viewBox="0 0 74 34" aria-hidden="true" fill="none" stroke="#a9d2ff" stroke-width="2" stroke-linecap="round">${inner}</svg>`;

const LEGEND = [
  ['<circle cx="37" cy="17" r="15" stroke="#ffe2b4" stroke-width="1.4"/><circle cx="37" cy="17" r="2.5" fill="#fff" stroke="none"/><path d="M37 17c4-6 8-5 12-7M37 17c-6 1-8 4-13 5" stroke-width="1.6"/>',
    'The center is the start of life. The rim is today. Lines that part from each other share an ancestor at the point where they part. Every member has the same width on the rim, so large groups take more room.'],
  ['<path d="M2 17h30M36 17l16-10h18M36 17l16 10h18"/><circle cx="35" cy="17" r="5" fill="#d5e7ff" stroke="none"/>', '<b>Solid point:</b> published studies have dated this split. Click the group to see the date and its sources.'],
  ['<path d="M2 17h28M40 17l12-10h18M40 17l12 10h18" opacity=".6"/><circle cx="35" cy="17" r="4.5" stroke-width="1.8" opacity=".7"/>', '<b>Hollow, fainter point:</b> researchers calculated this date from the dates of other splits. No study has dated the split itself. The map says “modelled” beside it.'],
  ['<path d="M2 17h33l16-10h19M35 17l16 10h19"/>', '<b>No point:</b> the sources of this map have no date. Where the lines part is only a drawing position, evenly spaced between its neighbors.'],
  ['<path d="M2 17h26" opacity=".35"/><path d="M28 17h26M54 12v10" stroke="#ffd078"/>', '<b>A line that ends before the rim (†):</b> an extinct organism. The bright part is the time from its oldest to its youngest known fossil. It may have lived before and after that. If there are no dated fossils, the line is faint and goes up to the rim.'],
  ['<path d="M2 17h66" stroke-dasharray="6 5"/>', '<b>Dashed line:</b> scientists are not sure where this fossil belongs. Its page says why.'],
];

export function aboutPage({ tree, sources, landmarks }) {
  const { meta } = tree, dated = meta.dated.key + meta.dated.published;
  return `<div class="top"><h2 id="about-title">About this map</h2><button type="button" class="close" data-shut aria-label="Close">×</button></div>
    <p>One map of life, built from open data: ${number(meta.tips - meta.extinct)} living and ${number(meta.extinct)} extinct members, joined by ${number(meta.splits)} splits. Most members are species. The others are subspecies, strains, and ${number(meta.samples)} samples that have no species name yet.</p>
    <h3>How to read it</h3>
    <ul class="legend">${LEGEND.map(([shape, text]) => `<li>${drawing(shape)}<span>${text}</span></li>`).join('')}</ul>
    <h3>How sure is it?</h3>
    <ul>
      <li>${number(dated)} splits have a published date, ${number(meta.dated.calculated)} have a calculated one, and ${number(meta.splits - dated - meta.dated.calculated)} have none. ${number(meta.dated.key)} important dates were checked by hand against the study.</li>
      <li>Dates of splits are estimates, mostly from comparing DNA. Different studies often disagree by many millions of years.</li>
      <li>Fossils show when an organism certainly existed. They cannot show when it first or last lived.</li>
      <li>A species counts as living unless one of the sources says that it is extinct. The sources can be behind for rare species.</li>
      <li>The ancestors at the splits are worked out by comparing their descendants. They are not fossils that somebody found.</li>
      <li>The tree changes as scientists learn more. This is version ${escape(meta.version)} of the data.</li>
    </ul>
    <h3>Where it comes from</h3>
    <ul>${sources.data.map(s => `<li>${link(s.name, s.url)}: ${escape(s.use)}${s.license ? ` (${escape(s.license)})` : ''}.</li>`).join('')}</ul>
    <details><summary>${sources.studies.length} studies behind the published dates</summary><ul>${sources.studies.map(([text, url]) => `<li>${escape(text.replace(/\s*(https?:\/\/|doi:)\S+$/i, ''))}${url ? ` ${link('Open', url)}` : ''}</li>`).join('')}</ul></details>
    <details><summary>Key dates checked by hand</summary><ul>${sources.key_dates.map(([what, , , , paper]) => `<li>${escape(capital(what))}: ${link(sources.papers[paper], `https://doi.org/${paper.slice(4)}`)}</li>`).join('')}</ul></details>
    <details><summary>Pictures</summary><ul>${[...landmarks.pictures.values()].map(p => `<li><span class="science">${escape(p.name)}</span>${p.shows ? ` (${escape(p.shows.toLowerCase())})` : ''}: ${escape(p.author)}, ${p.terms ? link(p.license, p.terms) : escape(p.license)}, ${link('source', p.page)}</li>`).join('')}</ul></details>
    <p class="dim">Fonts: Host Grotesk and Newsreader, SIL Open Font License. Periods of Earth’s history: International Chronostratigraphic Chart.</p>`;
}
