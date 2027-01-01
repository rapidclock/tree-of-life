// What can be counted in the official list about a group of viruses: what their genes are made of, and what they live in.

const MATERIAL = { dsDNA: 'DNA with two strands', ssDNA: 'DNA with one strand', dsRNA: 'RNA with two strands', 'ssRNA(+)': 'RNA that a cell can read directly', 'ssRNA(-)': 'RNA that must be copied before a cell can read it', 'ssRNA(+/-)': 'RNA with genes in both directions', ssRNA: 'RNA with one strand, no direction given', 'ssRNA-RT': 'RNA that is copied into DNA in the cell', 'dsDNA-RT': 'DNA that is copied by way of RNA' };
const HOSTS = { protists: 'protists (mostly single-celled)' };
/** The long form for the page of one virus. */
export const GENOME = { dsDNA: 'DNA with two strands', ssDNA: 'DNA with one strand', dsRNA: 'RNA with two strands', 'ssRNA(+)': 'RNA with one strand, which a cell can read directly', 'ssRNA(-)': 'RNA with one strand. It must be copied before a cell can read it', 'ssRNA(+/-)': 'RNA with one strand, with genes in both directions', ssRNA: 'RNA with one strand', 'dsDNA-RT': 'DNA with two strands. It is copied by way of RNA', 'ssRNA-RT': 'RNA with one strand. In the cell it is copied into DNA', 'dsDNA; ssDNA': 'DNA' };
/** The list tells several kinds of single-stranded DNA apart. For the visitor they are one. */
export const kindOf = genome => (genome.startsWith('ssDNA') ? 'ssDNA' : genome);

/** { material: [[text, species]], hosts: [[text, species]], samples: species that are only known from a sample, of which the host is not certain, loose: species without a family } */
export function factsOf(viruses, group) {
  const known = viruses.facts ??= new Map();
  if (known.has(group)) return known.get(group);
  const [from, to] = viruses.range(group), material = new Map(), hosts = new Map(), add = (map, key) => map.set(key, (map.get(key) || 0) + 1);
  let samples = 0, loose = 0;
  for (let i = from; i < to; i++) {
    const s = viruses.lines[i].split('\t'), genome = kindOf(viruses.genomes[+s[3]] ?? ''), origin = viruses.origins[+s[4]] ?? '', { family } = viruses.genera[viruses.genusOf[i]];
    for (const kind of genome.split('; ')) if (MATERIAL[kind]) add(material, MATERIAL[kind]);
    if (!origin || origin.endsWith('(S)')) samples++;
    else for (const kind of origin.split(', ')) add(hosts, HOSTS[kind] || kind);
    if (!family.name || family.rank === 'subfamily') loose++;
  }
  const sorted = map => [...map].sort((a, b) => b[1] - a[1]), facts = { material: sorted(material), hosts: sorted(hosts), samples, loose };
  known.set(group, facts);
  return facts;
}
