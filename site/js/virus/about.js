// The part of the window "About" that explains the viruses: how to read their map, how it was laid out, and where everything on it comes from.

import { escape, number } from '../words.js';

const link = (text, url) => `<a href="${escape(url)}" target="_blank" rel="noopener">${escape(text)}</a>`, doi = (text, id) => link(text, `https://doi.org/${id}`);
const drawing = (inner, color = '#8fb4ff') => `<svg viewBox="0 0 74 34" aria-hidden="true" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round">${inner}</svg>`;
const stars = (places, color = '#d5e2ff') => places.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.25" fill="${color}" stroke="none"/>`).join('');

const LEGEND = (pages, pictures) => [
  [drawing(`<circle cx="37" cy="17" r="17" fill="#8fb4ff" fill-opacity=".14" stroke="none"/>${stars([[30, 9], [35, 6], [41, 9], [46, 13], [27, 15], [33, 14], [38, 17], [44, 20], [29, 22], [35, 24], [40, 27], [47, 24], [25, 19], [49, 18]])}`),
    '<b>An island</b> is a realm, the widest group of viruses. Its members are related through key genes, for example the one for copying themselves. No gene is shared by all viruses, and they arose several times, independently of each other. So nothing connects the islands.'],
  [drawing(`<path d="M8 17C18 17 20 17 27 17M27 17C36 17 38 8 50 7M27 17C38 17 42 26 58 27" stroke-width="2.4"/><circle cx="27" cy="17" r="3" fill="#fff" stroke="none"/><circle cx="57" cy="7" r="6.4" opacity=".7"/><circle cx="65" cy="27" r="6.4" opacity=".7"/>`),
    '<b>Lines</b> connect the groups that belong together. They meet at a bright point, one for each kingdom, phylum, class, or order. Point at it to light up this group, click it to go there. The lines show who is related to whom, not when a group split, and their length has no meaning.'],
  [drawing(`<circle cx="37" cy="17" r="16"/><circle cx="31" cy="13" r="7" opacity=".7"/><circle cx="44.5" cy="17" r="5.4" opacity=".7"/><circle cx="35" cy="26" r="4.6" opacity=".7"/>${stars([[28, 11], [33, 11], [31, 16], [43, 15.5], [46, 18.5], [34, 25], [36.5, 27]])}`),
    '<b>Large circles</b> are families, and <b>the smaller ones in them</b> are genera. Stars without a circle belong to a genus with only one species.'],
  [drawing(stars([[37, 17]], '#fff').replace('1.25', '2.6') + '<circle cx="37" cy="17" r="7" fill="#8fb4ff" fill-opacity=".25" stroke="none"/>'),
    '<b>A star</b> is one species. All of them are drawn alike. A star does not show how large a virus is, or how common.'],
  [drawing('<circle cx="37" cy="17" r="13" stroke-width="2"/><path d="M37 9.5l6.5 3.8v7.4L37 24.5l-6.5-3.8v-7.4zM30.5 13.3L37 17l6.5-3.7M37 17v7.5" opacity=".8"/>', '#ff9db0'),
    `<b>A picture</b> marks a virus with a page that was written for this site. There are ${pages} such pages so far, and ${pictures} of them have a picture.`],
  [drawing(`<path d="M20 30C24 20 30 24 37 17M54 30c-4-10-10-6-17-13" stroke="#ffdfae" stroke-width="2"/><path d="M37 3v11" stroke="#fff" stroke-width="2.6" stroke-dasharray=".1 5"/><circle cx="37" cy="4" r="3" fill="#ffb9c6" stroke="none"/>`),
    '<b>From a virus to the tree:</b> solid lines show how its hosts are related by descent. Dotted lines lead from the virus to what it infects. They are not descent.'],
];

/** `viruses`: see data.js. */
function aboutViruses(viruses) {
  const { recorded, sources, realms, texts, release } = viruses, pages = [...viruses.pages.values()], pictures = pages.filter(p => p.picture), loose = realms.find(r => !r.name), named = realms.length - 1;
  const told = Object.entries(texts).filter(([name, g]) => g.shares && !realms.some(r => r.name === name)).length, lost = recorded.hosts - recorded.placed;
  return `<p>All ${number(viruses.count)} species of viruses that have an official name. Nearly all of them belong to one of ${named} realms. The list comes from the International Committee on Taxonomy of Viruses, ICTV for short: ${escape(release)}. Most new viruses are found by reading the genetic material in samples, and a species can be accepted on the basis of its genetic sequence alone.</p>
    <h3>How to read it</h3>
    <ul class="legend">${LEGEND(pages.length, pictures.length).map(([shape, text]) => `<li>${shape}<span>${text}</span></li>`).join('')}</ul>
    <h3>How it is laid out</h3>
    <ul>
      <li>The groups are the official ones. The places were worked out by a program for this site.</li>
      <li>Every species gets the same room. So a large circle means that many species are known. It does not mean that these viruses are more common in nature.</li>
      <li>Relatives stand near each other: the species of a genus, the genera of a family, the families of an order, and so on. Where there was not enough room, the lines show who belongs together. Apart from that, the distance between two stars has no meaning.</li>
      <li>The place of an island in the sky has no meaning either. Each realm has its own color, and its branches have slightly different shades of it.</li>
      <li>${number(loose.n)} species belong to no realm yet. They are not one group, so most of their families stand by themselves.</li>
    </ul>
    <h3>How the groups inside a realm are related</h3>
    <ul>
      <li>They are built one inside the other: a realm holds kingdoms, then come phyla, classes, orders, families, genera, and species. If two of these steps have the same members, the map shows one of them, and its card names both.</li>
      <li>The groups come from comparing genes, above all those for copying and for building the shell. The card of a group says what its members have in common.</li>
      <li>The large branches are very old, and their genes have changed a lot. How they are related to each other is often debated, and the official list changes every year. ${doi('Wolf and others 2018', '10.1128/mbio.02329-18')}, ${doi('Holmes and Duchêne 2019', '10.1128/mbio.00289-19')}</li>
      <li>The page of a virus lists its relatives step by step, from the closest to the most distant.</li>
    </ul>
    <h3>Why they are not on the tree</h3>
    <p>Everything on the tree comes from one ancestor. Viruses do not have one ancestor, so there is no single branch where they belong. ${doi('Krupovic and Koonin 2017', '10.1073/pnas.1621061114')}, ${doi('Koonin and others 2024', '10.1093/ismejo/wrad042')}</p>
    <h3>Why there is no timeline</h3>
    <p>The ages of these groups are poorly understood. How fast viruses seem to change depends on how long a time one looks at, so the usual way of dating a split does not work well for them. ${doi('Duchêne and others 2014', '10.1098/rspb.2014.0732')}</p>
    <h3>Which virus is found in which organism</h3>
    <ul>
      <li>These records come from Virus-Host DB. Here, ${number(recorded.species)} of the ${number(viruses.count)} species have at least one.</li>
      <li>Three kinds of records were left out: those without any evidence, those of viruses that are only known from a sample, so that the host is not certain, and those that contradict the official list, for example if that says only “bacteria”. A few of the last kind may have been right.</li>
      <li>A strain counts as its species. A subspecies stands for itself if the tree has it, such as the dog.</li>
      <li>Each host was looked up on the tree by its number in the taxonomy of NCBI, which both databases use, and if that failed, by its scientific name. ${number(recorded.placed)} of ${number(recorded.hosts)} were found${lost ? '' : ', all of them'}. If the tree has only the genus of a host, or if a group such as <i>Escherichia coli</i> is not one single branch there, the page of the virus says so.</li>
      <li>Some infections were only seen in the laboratory, and the database can have mistakes.</li>
      <li>If no virus is recorded in an organism, that does not mean that it has none. Perhaps nobody has looked.</li>
    </ul>
    <h3>What was checked</h3>
    <ul>
      <li>On the ${pages.length} written pages, every statement names its source and was compared with it. The hosts on these pages were chosen and checked one by one.</li>
      <li>The cards of the ${named} realms and of ${told} large groups say what their members have in common. These statements were compared with their sources, too. All other groups show only what can be counted in the official list.</li>
      <li>All other pages show only what the two lists say. Nobody has checked them one by one.</li>
      <li>The small drawings of shapes were made for this site. If a drawing says “to scale”, it uses the size that is given on the same page, or the middle if the page gives a range.</li>
    </ul>
    <h3>Where it comes from</h3>
    <ul>
      <li>${link('ICTV, Master Species List and Virus Metadata Resource', 'https://ictv.global/msl')}: names, groups, genetic material (CC BY 4.0).</li>
      <li>${doi('Lieutaud and others 2026', '10.1093/gigascience/giag089')}: the numbers that ICTV gives to the groups. They stay the same when a group gets another name, so the site can still find the ones that you have saved.</li>
      <li>${link('Virus-Host DB', 'https://www.genome.jp/virushostdb/')}: hosts (CC BY-NC-SA 4.0). ${doi('Mihara and others 2016', '10.3390/v8030066')}</li>
      <li>${doi('Koonin and others 2024', '10.1093/ismejo/wrad042')} and ${doi('Krupovic and others 2026', '10.1128/jvi.01019-26')}: what the members of a realm have in common, and how new viruses are found.</li>
    </ul>
    <details><summary>${Object.keys(sources).length} sources of the written texts</summary><ul>${Object.values(sources).map(([name, url]) => `<li>${link(name, url)}</li>`).join('')}</ul></details>
    <details><summary>Pictures</summary><ul>${pictures.map(({ name, picture: p }) => `<li>${escape(name)}: ${escape(p.author)}, ${p.terms ? link(p.license, p.terms) : escape(p.license)}, ${link('source', p.page)}</li>`).join('')}</ul></details>`;
}

/** The window "About", with a part for the tree and one for the viruses. `tree`: what the site says about the tree, see ../about.js. */
export function aboutBoth(viruses, tree) {
  const end = tree.indexOf('</div>') + 6, part = (id, name) => `<button type="button" role="tab" id="about-tab-${id}" aria-controls="about-${id}" data-about="${id}">${name}</button>`;
  return `${tree.slice(0, end)}<div class="parts" role="tablist" aria-label="What to explain">${part('tree', 'Tree of Life')}${part('viruses', 'Viruses')}</div>
    <div role="tabpanel" id="about-tree" aria-labelledby="about-tab-tree">${tree.slice(end)}</div><div role="tabpanel" id="about-viruses" aria-labelledby="about-tab-viruses">${aboutViruses(viruses)}</div>`;
}
