// The page about this site: how to read the map, and where everything on it comes from.

import { dayOf, NCBI } from './dna.js';
import { capital, escape, number } from './words.js';

const link = (text, url) => `<a href="${escape(url)}" target="_blank" rel="noopener">${escape(text)}</a>`;
const drawing = inner => `<svg viewBox="0 0 74 34" aria-hidden="true" fill="none" stroke="#a9d2ff" stroke-width="2" stroke-linecap="round">${inner}</svg>`;

const LEGEND = [
  ['<circle cx="37" cy="17" r="15" stroke="#ffe2b4" stroke-width="1.4"/><circle cx="37" cy="17" r="2.5" fill="#fff" stroke="none"/><path d="M37 17c4-6 8-5 12-7M37 17c-6 1-8 4-13 5" stroke-width="1.6"/>',
    'The center is the start of life. The rim is today. Lines that part from each other share an ancestor at the point where they part. Every member has the same width on the rim, so large groups take more room.'],
  ['<ellipse cx="37" cy="9" rx="26" ry="7" stroke="#ffe2b4" stroke-width="1.4"/><path d="M37 33v-7c0-7-11-7-17-20M37 26c0-8 13-7 17-15M37 26c-1-8-4-12-4-23" stroke-width="1.6"/>',
    'When you go back in time, you see the tree from the side. It rises from one stem to the glowing circle, which is the moment you chose. The stem fades out at its foot, because nobody knows exactly when life began. Branches on the near side are fainter, only so that they do not hide the others.'],
  ['<path d="M2 17h30M36 17l16-10h18M36 17l16 10h18"/><circle cx="35" cy="17" r="5" fill="#d5e7ff" stroke="none"/>', '<b>Solid point:</b> a published date. Open the group to see the date and its sources.'],
  ['<path d="M2 17h28M40 17l12-10h18M40 17l12 10h18" opacity=".6"/><circle cx="35" cy="17" r="4.5" stroke-width="1.8" opacity=".7"/>', '<b>Hollow, fainter point:</b> researchers calculated this date from the dates of other splits, because this map has no usable date from a study of the split itself. The map says “modelled” beside it.'],
  ['<path d="M2 17h33l16-10h19M35 17l16 10h19"/>', '<b>No point:</b> this map has no usable date. Where the lines part is only a drawing position, evenly spaced between its neighbors.'],
  ['<path d="M2 17h26" opacity=".35"/><path d="M28 17h26M54 12v10" stroke="#ffd078"/>', '<b>A line that ends before the rim (†):</b> an extinct organism. The bright part is the time from its oldest to its youngest known fossil. It may have lived before and after that. If there are no dated fossils, the line is faint and goes up to the rim.'],
  ['<path d="M2 17h66"/><rect x="29.5" y="9.5" width="15" height="15" rx="2.5" transform="rotate(45 37 17)" fill="#ffdfae" stroke="#050817" stroke-width="3"/>', '<b>Gold diamond:</b> something new appeared on this piece of the line, such as jaws or flowers. Open it to read what is known about it.'],
  ['<path d="M2 17h66" stroke-dasharray="6 5"/>', '<b>Dashed line:</b> the larger group is known, but not the exact place in there. Many of these are extinct. Others are living species that the map only has from a list of species. The page says why.'],
];

/** What About says about the marks for what changed on the branches, see changes.js: [how to read them, where the texts come from]. */
export const aboutChanges = ({ all, sources }) => [`<h3>What changed on the branches</h3>
    <ul>
      <li>A gold mark stands where something new appeared. ${number(all.size)} large changes were chosen and checked one by one. There were many more, so a branch without a mark can have changed too.</li>
      <li>Each mark stands on the piece of the line where published research places the change. When it happened on this piece is not known, so the place of the mark gives no date. “Or earlier” means that the change may have begun even before this piece.</li>
      <li>Many features are older than the group that is known for them. Feathers, for example, are older than birds. The text about a change says why it stands where it does, what is not settled, and if it was lost again.</li>
      <li>Each statement was compared with the passage in the study that is named below it. If only the summary of a study could be read, “summary only” stands behind its name.</li>
    </ul>`, `<details><summary>${number(Object.keys(sources).length)} sources about what changed on the branches</summary><ul>${Object.values(sources).sort(([a], [b]) => a.localeCompare(b)).map(([name, url]) => `<li>${link(name, url)}</li>`).join('')}</ul></details>`];

// What TimeTree says about its own dates: https://timetree.org/faqs
const TIMETREE = `<li>TimeTree brings the dates of thousands of studies together. Where they contradict each other, it adjusts them so that no split is older than the one before it. The card of a split says so.</li>
      <li>The card also says how many studies TimeTree has of the split. If there are at least five, it gives TimeTree’s confidence interval, a rough guide to how much the studies differ. Single studies can lie outside it, and so can a date that TimeTree adjusted.</li>
      <li>The map uses a date that was checked by hand first, then TimeTree, then other studies. Dates that TimeTree adjusted, or for which it has no study, come after those.</li>
      <li>A date of TimeTree belongs to a split here if both have the same members, or at least 95% of them. Members are compared by name.</li>`;

/** What a source is used for, its license, and how its owners ask to be cited. */
const credit = s => `<li>${link(s.name, s.url)}: ${escape(s.use)}${s.license ? ` (${escape(s.license)})` : ''}.${s.by ? ` ${escape(s.by)}.` : ''}</li>`;

/** How to read the facts about DNA. `dna`: dna.json. `alike`: alike.json. One of them can be null. */
const aboutDna = (dna, alike) => `<h3>Facts about DNA</h3>
    <ul>${dna ? `
      <li>A genome is one full set of the DNA of a living thing. Most of these facts come from ${link('NCBI', NCBI)}, a public collection in the United States to which researchers from all over the world give genomes. This site uses its list of ${dayOf(dna.date)}.</li>
      <li>${number(dna.seen)} of the ${number(dna.living)} living species here have a genome in that list. Some genomes are only in other collections. So if one is not there, that does not mean that nobody has read it.</li>
      <li>“Letters read” is the part of a genome that could be put together. The whole genome can be larger, because parts that repeat many times are hard to read.</li>
      <li>The size of a whole genome was measured in a laboratory. For some animals without a genome in the list, there is only an estimate, made from the first letters that were read, and the page says so. This site compared 75 such estimates with the finished genome of the same animal. 64 of them were within a quarter of its size, and none was twice or half of it.</li>
      <li>In most species, a computer program found the genes. So their number can still change a little. Only genes with the plan for a protein are counted.</li>
      <li>Chromosomes were counted under a microscope. For plants, this site shows a number only if at least three studies, and most of all studies, agree on it. For animals other than birds, the number must also fit the genome in the list.</li>
      <li>The year of the first genome is the year in which the list first had one. Many first versions were less complete than today’s. For some well-known species, such as humans, it is the year of the first paper.</li>
      <li>For about 170 extinct species and subspecies, the page says what researchers read of their DNA, and what it showed. Each sentence comes from a study, which is named behind it. Many of these genomes are not in NCBI’s list, so the map does not show them.</li>
      <li>DNA breaks down with time. The oldest that has been read is ${link('about two million years old', 'https://doi.org/10.1038/s41586-022-05453-y')}. So there is none of <i>T. rex</i> and the other dinosaurs that died out about 66 million years ago.</li>
      <li>Where the map lights up, all living parts of a species are bright if the species has a genome. Some species, such as <i>E. coli</i>, are not one single branch on this tree. Their strains are bright too, but do not count as species.</li>` : ''}${alike ? `
      <li>A trace also says how alike the genes of two species are. This site works these percentages out from the comparison of genes in ${link('Ensembl', alike.source.url)}, a public database of the European Bioinformatics Institute. “How is this measured?” in the trace explains them.</li>` : ''}
    </ul>`;

/** `facts`, `dna` and `alike`: facts.json, dna.json and alike.json, or null if they did not load. */
export function aboutPage({ tree, sources, landmarks }, facts, dna, alike) {
  const fromDna = [...Object.values(dna?.sources || {}), alike?.source].filter(s => s?.url), papers = Object.entries({ ...dna?.papers, ...alike?.papers }).sort(([, a], [, b]) => a[0].localeCompare(b[0]));
  const { meta, layer } = tree, counts = layer ? layer.head.dated : { timetree: 0, ...meta.dated }, dated = counts.key + counts.published + counts.timetree;
  return `<div class="top"><h2 id="about-title">About this map</h2><button type="button" class="close" data-shut aria-label="Close">×</button></div>
    <p>One map of life, built from open data: ${number(meta.tips - meta.extinct)} living and ${number(meta.extinct)} extinct members, joined by ${number(meta.splits)} splits. Most members are species. The others are subspecies, strains, and ${number(meta.samples)} samples that have no species name yet.</p>
    <h3>How to read it</h3>
    <ul class="legend">${LEGEND.map(([shape, text]) => `<li>${drawing(shape)}<span>${text}</span></li>`).join('')}</ul>
    <h3>How sure is it?</h3>
    <ul>
      <li>On this map, ${number(dated)} splits have a published date${layer ? `, ${number(counts.timetree)} of them from TimeTree` : ''}. ${number(counts.calculated)} have a calculated one, and ${number(meta.splits - dated - counts.calculated)} have none. ${number(counts.key)} important dates were checked by hand against the study.</li>${layer ? TIMETREE : ''}
      <li>Dates of splits are estimates, mostly from comparing DNA. Different studies often disagree by many millions of years.</li>
      <li>If several studies date a split, the card lists what each of them says, and the map uses the date in the middle. If that one does not fit the splits and fossils around it, the map uses the closest date in the range of the studies that fits.</li>
      <li>A date that does not fit at all stays on the card, but not on the map. If a split has dates and none of them fits, the map says “dates disagree”.</li>
      <li>Some published dates are left out, because they belong to another split, or because the study’s dates of that age are far from what most other studies find. Many splits of plants have no date for that reason.</li>
      <li>${number(meta.placed.studied)} living members have their place from published studies of how species are related. The others are where lists of species put them, in most cases in their genus. Their exact relationships are still to be studied, or the studies are not in the open data yet.</li>
      <li>${number(meta.placed.unsure)} of those have a dashed line. The Open Tree of Life, which the living part of this map comes from, does not have them in its tree, or it had them in a wrong group. Here they start at the genus or at a larger group that they belong to.</li>
      <li>Fossils show when an organism certainly existed. They cannot show when it first or last lived.</li>
      <li>A species counts as living unless one of the sources says that it is extinct. The sources can be behind for rare species.</li>
      <li>The ancestors at the splits are worked out by comparing their descendants. They are not fossils that somebody found.</li>
      <li>The guided tours have their own sources, at each stop.</li>
      <li>The tree changes as scientists learn more. This is version ${escape(meta.version)} of the data.</li>
    </ul>
    <section data-part="changes"></section>
    <h3>Pages of organisms and groups</h3>
    <ul>
      <li>Introductions come from Wikipedia while you read. If Wikipedia has nothing about a species, the page shows a text about its genus or family and says so.</li>
      <li>Pictures come from Wikimedia Commons, iNaturalist, GBIF and PhyloPic. If a picture shows a relative and not the organism itself, the page says so. Captions from Wikimedia Commons are shown as people wrote them there. This site has not checked them.</li>
      <li>Facts such as size and food come from the research databases below. Each fact names its source. If a fact is missing, the sources do not have it, they contradict each other, or it was not certain that they mean this organism.</li>
      <li>For about 100 well-known extinct organisms, such as <i>T. rex</i>, facts were also written by hand from published studies. The study is named behind each of them.</li>
      <li>Nobody could weigh an animal that is known only from fossils. Its weight is an estimate, and the page says so.</li>
      <li>Different organisms can have the same name, such as a fig tree and a sea snail. So a name counts only if the larger groups around it match too.</li>
    </ul>
    ${dna || alike ? aboutDna(dna, alike) : ''}
    <h3>Search</h3>
    <ul>
      <li>You can search for everyday names, scientific names, and about 200 diseases. The names that fit best and are best known come first. An organism counts as better known if Wikipedia has articles about it in more languages.</li>
      <li>If a word looks misspelled, the list says “Did you mean” and shows the names that are closest to it.</li>
      <li>A disease is not an organism, so it has no place on the tree. The list says what causes it, and leads to that organism, or to the virus on its own map. If no organism causes it, the list says so.</li>
      <li>Each sentence about a disease was compared with the source that is named below it. It only explains where the disease comes from, and is not medical advice.</li>
    </ul>
    <h3>Where it comes from</h3>
    <ul>${sources.data.map(s => `<li>${link(s.name, s.url)}: ${escape(s.use)}${s.license ? ` (${escape(s.license)})` : ''}.</li>`).join('')}${layer ? `<li>${link('TimeTree 6', 'https://timetree.org')}: dates of ${number(layer.head.splits)} splits, only for people on the guest list. To cite it: ${link('Kumar and others 2022, TimeTree 5: An Expanded Resource for Species Divergence Times', 'https://doi.org/10.1093/molbev/msac174')}.</li>` : ''}</ul>
    <details><summary>${sources.studies.length} studies behind the published dates</summary><ul>${[...sources.studies].sort((a, b) => a[4].localeCompare(b[4])).map(([text, url]) => `<li>${escape(text.replace(/\s*(https?:\/\/|doi:)\S+$/i, ''))}${url ? ` ${link('Open', url)}` : ''}</li>`).join('')}</ul></details>
    <section data-part="changes-sources"></section>
    ${facts ? `<details><summary>Sources of facts</summary><ul>${Object.values(facts.sources).map(credit).join('')}</ul></details>` : ''}
    ${fromDna.length ? `<details><summary>Sources of facts about DNA</summary><ul>${fromDna.map(credit).join('')}${papers.map(([doi, [by, title, journal]]) => `<li>${link(by, `https://doi.org/${doi}`)}: ${escape(title)}. ${escape(journal)}.</li>`).join('')}</ul></details>` : ''}
    <details><summary>Key dates checked by hand</summary><ul>${sources.key_dates.map(([what, , , , paper]) => `<li>${escape(capital(what))}: ${link(sources.papers[paper], `https://doi.org/${paper.slice(4)}`)}</li>`).join('')}</ul></details>
    <details><summary>Pictures</summary><ul>${[...landmarks.pictures.values()].map(p => `<li><span class="science">${escape(p.name)}</span>${p.shows ? ` (${escape(p.shows.toLowerCase())})` : ''}: ${escape(p.author)}, ${p.terms ? link(p.license, p.terms) : escape(p.license)}, ${link('source', p.page)}</li>`).join('')}</ul></details>
    <h3>Privacy</h3>
    <ul>
      <li>To sign in, you use your Google account. Google passes on your name, your email address and the web address of your profile picture. This site never sees your password.</li>
      <li>Firebase, a service of Google, stores these with your account number and the times of your first and last visit. The owner of this site can see them. They are used to let you in, and for nothing else.</li>
      <li>There is also a guest list with the email addresses of the people who may use this site. Only the owner can see it.</li>
      <li>Your browser keeps you signed in, until you sign out. It also remembers how you like the cards on the map, and what you are tracing until you close the tab.</li>
      <li>Your favorites are kept in Firebase with your account number. Other people who use this site cannot see them. The owner of this site can.</li>
      <li>When you open a page, your browser asks Wikipedia, Wikimedia Commons, iNaturalist, GBIF, PhyloPic or the Paleobiology Database for its text, pictures and map. Like every website that you visit, they can see your IP address, and they see which organism you asked for. They do not get your name or your email address.</li>
      <li>To delete your sign-in details and your favorites, press the round button at the top right, then Settings. This does not take your address off the guest list. The owner of the site can do that.</li>
      <li>The site has no ads and does not track you. GitHub, which hosts it, ${link('logs the IP addresses of visitors', 'https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages')} for security, and ${link('Firebase keeps some for a few weeks', 'https://firebase.google.com/support/privacy')}.</li>
    </ul>
    <p class="dim">Fonts: Host Grotesk and Newsreader, SIL Open Font License. Periods of Earth’s history: International Chronostratigraphic Chart. Outline of the land on small maps: ${link('Natural Earth', 'https://www.naturalearthdata.com')}, public domain.</p>`;
}
