"""Step 13. Writes the facts about DNA, and which species have a genome in NCBI's list. Run points.mjs first.

Most of it comes from NCBI, which lists every genome that researchers have made public (genomes.py). Other collections add numbers of chromosomes
and sizes of genomes. This step changes no other file of the website, so that it can run again on its own whenever a newer list is wanted: delete
.cache/raw/genomes, then run `python fetch.py genomes` and this script. The format of the files is in DATA.md.
"""
import csv
import gzip
import json
import os
import re
import statistics
import time
from bisect import bisect_left
from collections import Counter, defaultdict

import pandas as pd

import alike
from common import OUT, RAW, curated, log, raw
from fetch import AGENT, get
from genomes import LEVELS, MORE, Finder, belongs, choose, without_brackets, pieces, shelves
from points import Points, plain
from write import pack, varint

csv.field_size_limit(1 << 24)

# letter: (name, what it is used for, license, address, citation beside a fact, citation in the credits). The owners of the collections of plants and birds ask for it.
SOURCES = {
    'G': ('NCBI', 'which organisms have a genome, its letters and its genes', 'free to use', 'https://www.ncbi.nlm.nih.gov/datasets/genome/', '', 'National Center for Biotechnology Information, GenBank and RefSeq'),
    'V': ('Plant DNA C-values Database', 'measured genome sizes of plants', '', 'https://cvalues.science.kew.org', 'Leitch and others 2019',
          'Leitch IJ, Johnston E, Pellicer J, Hidalgo O, Bennett MD. 2019. Plant DNA C-values Database, release 7.1, April 2019. Royal Botanic Gardens, Kew. Described by Pellicer J, Leitch IJ. 2020. New Phytologist 226:301-305'),
    'E': ('Genomes on a Tree', 'genome sizes of animals, estimated by the Darwin Tree of Life project', 'MIT', 'https://doi.org/10.12688/wellcomeopenres.18658.1', 'Challis and others 2023',
          'Challis R, Kumar S, Sotero-Caio C, Brown M, Blaxter M. 2023. Genomes on a Tree (GoaT). Wellcome Open Research 8:24'),
    'J': ('Papers', 'measured genome sizes of animals and of the fern with the largest genome known, the years of well-known first genomes, and the DNA of extinct species', '', '', '', ''),
    'A': ('Animal Chromosome Counts', 'numbers of chromosomes of animals', 'CC BY 1.0', 'https://doi.org/10.1111/jeb.13884', 'Román-Palacios and others 2021',
          'Román-Palacios C, Medina CA, Zhan SH, Barker MS. 2021. Journal of Evolutionary Biology 34:1333-1339'),
    'B': ('Bird Chromosome Database', 'numbers of chromosomes of birds', '', 'https://doi.org/10.1159/000507768', 'Degrandi and others 2020',
          'Version 7. Degrandi TM, Barcellos SA, Costa AL, Garnero ADV, Hass I, Gunski RJ. 2020. Cytogenetic and Genome Research 160:199-205'),
    'C': ('Chromosome Counts Database', 'numbers of chromosomes of plants', '', 'https://doi.org/10.1111/nph.13191', 'Rice and others 2015',
          'Version 1.66. Rice A, Glick L, Abadi S, Einhorn M, Kopelman NM, Salman-Minkov A, Mayzel J, Chay O, Mayrose I. 2015. New Phytologist 206:19-26'),
}
PICOGRAM = 978_000_000          # letters in a trillionth of a gram of DNA (Doležel and others 2003, doi 10.1002/cyto.a.10013)
UNITS = {'pg': PICOGRAM, 'Mb': 1_000_000, 'Gb': 1_000_000_000}
FEWER = .6                      # a genome that is complete to its chromosomes has at least this much of its measured size, or one of the two is wrong
START = 1990                    # the years of the first genomes are stored as years after this one
BELOW = ('strain or sample', 'subspecies', 'variety', 'forma')         # kinds of organisms below species, as dna.bin counts them. Strains that are groups have no kind in the tree


def digits(x, n):
    return int(float(f'{x:.{n}g}'))


class Rows:
    """Finds the species that the rows of a table are about. Every table has its own names, so this remembers them."""

    def __init__(self, t, finder, inside):
        self.t, self.finder, self.inside, self.seen, self.missed = t, finder, inside, {}, 0

    def species(self, *names):
        for name in names:
            if name not in self.seen:
                i, _ = self.t.find(name, self.inside)
                self.seen[name] = None if i is None else self.finder.species(i)
            if self.seen[name] is not None:
                return self.seen[name]
        self.missed += 1
        return None


# ---- chromosomes ---------------------------------------------------------------------------------------------------------

def pairs(names):
    """The chromosomes in a genome by their names: ordinary ones, X or Z, Y or W."""
    names, base = set(names), set()
    for x in names:                 # the two arms of one chromosome in flies, 2L and 2R
        arm = re.fullmatch(r'(\d+|X|Y)([LR])', x)
        base.add(arm[1] if arm and arm[1] + 'LR'[arm[2] == 'L'] in names else x)
    first = {x for x in base if re.fullmatch(r'[XZ](\d+|[a-z]|_\w+)?', x)}
    second = {x for x in base if re.fullmatch(r'[YW](\d+|[a-z]|_\w+)?', x)}
    extra = set() if any(re.fullmatch(r'A\d+', x) for x in base) else {x for x in base if re.fullmatch(r'B\d*', x)}
    return len(base - first - second - extra), len(first), len(second)


def fits(count, ordinary, first, second):
    """Whether a count under the microscope and the chromosomes in a genome can both be right."""
    if not ordinary + first + second:
        return False
    can = {2 * ordinary + 2 * (first or second)}
    if first and second:
        can.add(2 * ordinary + first + second)
    if first and not second and (first > 1 or count % 2):
        can.add(2 * ordinary + first)           # males with no Y
    return count in can


def named(entry):
    """The names of the chromosomes in one genome, from NCBI. Asks slowly, as NCBI wishes."""
    path = os.path.join(RAW, 'genomes', 'chromosomes', entry + '.json')
    if not os.path.exists(path):
        get(f'https://api.ncbi.nlm.nih.gov/datasets/v2/genome/accession/{entry}/sequence_reports?role_filters=assembled-molecule&page_size=500', path, {**AGENT, 'Accept': 'application/json'})
        time.sleep(.4)
    with open(path, encoding='utf8') as f:
        rows = json.load(f).get('reports', [])
    return {r['chr_name'] for r in rows if r.get('role') == 'assembled-molecule' and r.get('assigned_molecule_location_type') in ('Chromosome', 'Linkage Group')}


def animals(t, finder, chosen, of, shelf):
    """Numbers on which two sources agree: counts under the microscope, and the names of the chromosomes in NCBI's genome."""
    rows, counted, vertebrates = Rows(t, finder, [t.within('Metazoa', 'kingdom')]), defaultdict(set), range(*t.within('Vertebrata', 'subphylum'))
    with open(raw('genomes', 'animals.csv'), encoding='utf8', newline='') as f:
        for row in csv.DictReader(f):
            i = rows.species(*(row[x].replace('_', ' ').strip() for x in ('Species_corrected', 'Species_original')))
            if i is not None:
                counted[i].add(row['ploidy_2N'].strip())
    out, asked = {}, 0
    for i, numbers in counted.items():
        if i not in chosen or len(numbers) != 1 or not next(iter(numbers)).isdigit():       # several numbers: the sources do not agree among themselves
            continue
        count, own = int(next(iter(numbers))), chosen[i].entry
        if count % 2 and i in vertebrates:              # not males without a Y, as in insects: two chromosomes are joined in some of them, as in the okapi
            continue
        others = sorted((e for _, n in of.get(i, []) for e in shelf[n].best if e.species == own.species and e.id != own.id and not e.copies), key=lambda e: (e.reference, LEVELS.get(e.level, 0), e.date), reverse=True)
        entries = [e for e in (own, *others) if LEVELS.get(e.level, 0) >= 2][:3]
        asked += bool(entries)
        if any(fits(count, *pairs(named(e.id))) for e in entries):
            out[i] = str(count)
    for i, g in chosen.items():                         # a part of a species with a genome of its own, such as the dog
        up = finder.species(i) if t.rank[i] in ('subspecies', 'variety') and LEVELS.get(g.entry.level, 0) >= 2 else None
        if up is not None and len(counted.get(up, ())) == 1 and next(iter(counted[up])).isdigit() and fits(int(next(iter(counted[up]))), *pairs(named(g.entry.id))):
            out[i] = next(iter(counted[up]))
    log(f'animals: {len(out)} of {asked} numbers of chromosomes fit the genome')
    return out


def plants(t, finder):
    """One paper can be wrong, or about an unusual plant. So a number counts if at least three papers have it, and at least three of five papers agree."""
    rows, counted, moss = Rows(t, finder, [t.within('Embryophyta', '')]), defaultdict(lambda: defaultdict(set)), set()
    for group in ('Angiosperms', 'Gymnosperms', 'Pteridophytes', 'Bryophytes'):
        with open(raw('genomes', f'plants_{group}.csv'), encoding='utf8', newline='') as f:
            for row in csv.DictReader(f):
                m = re.match(r'(?:[×x] ?)?([A-Z][a-z-]+) (?:[×x] ?)?([a-z][a-z-]+)', row['resolved_name'] or row['matched_name'])
                n = {x.strip() for x in row['parsed_n'].split(',') if x.strip()}
                if not m or len(n) != 1 or not next(iter(n)).isdigit():
                    continue
                i = rows.species(f'{m[1]} {m[2]}')
                if i is None:
                    continue
                year, word = re.search(r'\b(1[89]\d\d|20\d\d)[a-z]?\b', row['reference']), re.search(r'[^\W\d_]{2,}', row['reference'])
                counted[i][int(next(iter(n)))].add((word[0].lower(), year[1]) if year and word else row['source'])       # the same paper is often there several times
                if group == 'Bryophytes':
                    moss.add(i)
    out = {}
    for i, numbers in counted.items():
        (most, n), *others = sorted(((len(papers), n) for n, papers in numbers.items()), reverse=True)
        total = most + sum(k for k, _ in others)
        if n and most >= 3 and most >= .6 * total:
            odd = sum(k for k, _ in others if k > 1)
            out[i] = (f'n{n}' if i in moss else str(2 * n)) + ('+' if odd >= .1 * total else '')        # a moss has one set of chromosomes, other plants have two
    log(f'plants: {len(out)} of {len(counted)} species have a number of chromosomes that enough papers agree on')
    return out


def birds(t, finder):
    """Counts under the microscope. Those from genomes are left out, because tiny chromosomes are often missing there."""
    rows, counted, name = Rows(t, finder, [t.within('Aves', 'class')]), defaultdict(set), ''
    for row in pd.read_excel(raw('genomes', 'birds.xlsx'), header=None, engine='calamine').iloc[4:].itertuples(index=False):
        cell = [' '.join(str(x).split()) if x == x and x is not None else '' for x in row[:8]]
        name = cell[4] or name                                  # a row without a name belongs to the species above it
        if cell[6] and not cell[7].startswith('NCBI'):
            i = rows.species(name, *re.split(r'[,;]\s*', cell[5]))
            if i is not None:
                counted[i].add(re.sub(r'\.0$', '', cell[6]).replace('–', '-').replace(' ', ''))
    out = {i: next(iter(n)) for i, n in counted.items() if len(n) == 1 and re.fullmatch(r'\d+(-\d+)?', next(iter(n)))}
    log(f'birds: {len(out)} of {len(counted)} species have one number of chromosomes')
    return out


# ---- sizes of genomes ----------------------------------------------------------------------------------------------------

def measured(name, source, rows):
    """Our point -> the values of one source in a table of Genomes on a Tree."""
    out = defaultdict(list)
    with open(raw('genomes', name), encoding='utf8', newline='') as f:
        for row in csv.DictReader(f, delimiter='\t'):
            if row['name'].startswith(source):
                i = rows.species(row['scientific_name'])
                if i is not None:
                    out[i].append(float(row['value']))
    return out


def middle(values):
    """The size that several measurements agree on, and whether there are several."""
    v, m = sorted(values), statistics.median(values)
    if len(v) < 2:
        return m, False
    low, high, most = (v[0], v[-1], 1.3) if len(v) < 4 else (v[len(v) // 4], v[-1 - len(v) // 4], 1.4)
    return (m if high <= most * low else None), True


def kew(t, finder):
    """Measured sizes of plants -> (letters, whether several measurements agree). A single one is left out if Kew's own newer measurement does not fit."""
    rows = Rows(t, finder, [t.within('Chloroplastida', 'kingdom')])
    old, new, out = measured('sizes.tsv', 'kew plant dna c-values', rows), measured('sizes.tsv', 'dtol plant', rows), {}
    for i, values in old.items():
        size, several = middle(values)
        if size and not (i in new and not 1 / 1.35 < statistics.median(new[i]) / size < 1.35):
            out[i] = size * PICOGRAM, several
    log(f'Kew: {len(out)} of {len(old)} plants have a size that fits')
    return out


def estimates(t, finder, chosen):
    """Sizes of animals, estimated from the first letters that were read. A few are far off, so they must be within half and twice the size of their relatives.
    With this rule 85 of 100 were within a quarter of the finished genome, 96 of 100 within a half, and none was off by two times (75 species, 2027)."""
    a, b = t.within('Metazoa', 'kingdom')
    rows = Rows(t, finder, [(a, b)])
    order = sorted(i for i, g in chosen.items() if a <= i < b and g.letters and t.rank[i] == 'species')
    size = [chosen[i].letters for i in order]

    def relatives(i):
        q = t.up[i]
        while q >= 0 and t.last[q] - t.number[q] < 20_000:
            x, y = bisect_left(order, q), bisect_left(order, bisect_left(t.number, t.last[q] + 1))
            if y - x >= 3:
                return statistics.median(size[x:y])
            q = t.up[q]
        return 0

    values, out = measured('estimates.tsv', 'darwin tree of life', rows), {}
    for i, v in values.items():
        m, near = statistics.median(v), relatives(i)
        if (i not in chosen or not chosen[i].letters) and near / 2 <= m <= near * 2:
            out[i] = m
    log(f'estimates: {len(out)} of {len(values)} animals have no genome yet and a size like their relatives')
    return out


# ---- putting it together -------------------------------------------------------------------------------------------------

# The strain of a microbe has a number in its name. Anything else can be an author, a place or a remark.
STRAIN = re.compile(r'(?!\(?(?:nom|ex)\b)(?=.*[A-Za-z])(?=.*\d)[^;]{2,40}$')
# What follows the name of a species in the name of a part of it. Anything else there is a strain.
PART = re.compile(r'(subsp|ssp|var|f|bv|pv|sv|serovar|biovar|pathovar|serotype|genomosp)\b|[a-z]{4,}$')
letters = lambda text: re.sub(r'[^a-z0-9]', '', text.lower())


def which(t, i, e, microbe, breeds):
    """Which animal, plant or strain was read: NCBI's name if it is another one than ours, and the breed, the variety or the strain. microbe: a fungus or a single-celled organism. breeds: the rows of breeds.csv."""
    name, organism, names = t.name[i], re.sub(r' \(in: .*\)$', '', e.organism), [x for x in (t.name[i], *t.older[i], *(x for x, _ in t.also[i])) if x]
    full = without_brackets(organism)
    told, kind = dict(x.split('=', 1) for x in re.split(r', /|; (?=\w+=)', e.kind) if '=' in x), ''         # "strain=Benz2616, /breed=Rambouillet"
    if microbe:
        kind, rest = told.get('strain', ''), next((full[len(x) + 1:] for x in names if full.startswith(x + ' ')), '')
        if rest and not PART.match(rest):                                                       # "Plasmodium falciparum 3D7"
            full, kind = name, rest
        kind = re.sub(r'^(?:(?:type )?strain(?:: ?| )|str\. |= )+', '', re.sub(r'^\(([^()]*)\)$', r'\1', kind.strip()))
        kind = f'strain {kind}' if STRAIN.match(kind) and letters(kind) not in letters(name) else ''
    elif name in breeds and breeds[name]['ncbi'] in told.values():
        kind = f'{breeds[name]["kind"]} {breeds[name]["name"]}'
    return '' if plain(full) in {plain(x) for x in names} else organism, kind


def gene_count(g):
    """The number of genes for proteins. RefSeq has counted them in its copy of the genome. If this is not a copy of the entry that the page shows, or only of an earlier version, it is named too."""
    return str(g.genes) if g.annotated == g.entry.pair else f'{g.genes};{g.annotated}'


def organism(t, name):
    """The place of an organism. Of some extinct ones the tree has only the genus, such as Mullerornis."""
    if ' ' in name:
        return t.find(name, [(0, t.count)])[0]
    found = [i for i in range(t.count) if t.tip[i] and t.rank[i] == 'genus' and t.name[i] == name]
    return found[0] if len(found) == 1 else None


def by_hand(t, name):
    """The rows of a table made by hand, with the organisms that they are about."""
    missing = set()
    for row in curated(name):
        i = organism(t, row['organism'])
        if i is None:
            missing.add(row['organism'])
        else:
            yield i, row
    log(f'{name}: not on the tree:', sorted(missing))


def extinct(t, facts):
    """What papers say about the DNA of extinct species. Most of them have no genome in NCBI's list, even if all of it has been read."""
    rows, look = defaultdict(list), []
    for i, row in by_hand(t, 'extinct_dna.csv'):
        rows[i].append(row)
    for i, own in rows.items():
        if len({row['organism'] for row in own}) > 1:
            look.append((t.name[i], 'is the page of two organisms in the table'))
        if t.gone[i] < t.tips[i]:
            look.append((t.name[i], 'is not extinct on this tree'))
        if {'entry', 'part'} & set(facts[i]) and any(row['label'] == 'Genome' for row in own):
            look.append((t.name[i], 'has a genome in the list now, so the row "Genome" needs another name'))
        if any('this tree' in row['text'].lower() for row in own):
            look.append((t.name[i], 'has a sentence about its place on this tree'))
        for n, row in enumerate(own, 1):
            facts[i][f'told{n}'] = 'J', ';'.join((row['label'], row['doi'], row['lead'], row['text']))
    log(f'extinct_dna.csv: {len(rows)} organisms. To look at:', look)


def write(t, facts, chosen, papers, newest):
    """dna/N.bin: the facts, like facts/N.bin. dna.bin: which organisms have a genome, and since when, for the lit-up tree. dna.json: what belongs to all of them."""
    folder = os.path.join(OUT, 'dna')
    os.makedirs(folder, exist_ok=True)
    for old in os.listdir(folder):
        os.remove(os.path.join(folder, old))
    with open(os.path.join(OUT, 'meta.json'), encoding='utf8') as f:
        meta = json.load(f)
    files, size = defaultdict(list), 0
    for i, own in facts.items():
        files[t.file[i]].append((t.row[i], own))
    for n in range(meta['files']['tree']):
        data = gzip.compress('\n'.join('\t'.join([str(row), *(f'{key}={source}{value}' for key, (source, value) in own.items())]) for row, own in sorted(files[n], key=lambda x: x[0])).encode(), 9, mtime=0)
        size += len(data)
        with open(os.path.join(folder, f'{n}.bin'), 'wb') as f:
            f.write(data)

    species = [i for i in range(t.count) if t.rank[i] == 'species']
    living = [i for i in species if t.gone[i] < t.tips[i]]
    seen, gone = [i for i in living if i in chosen], [i for i in species if i in chosen and t.gone[i] == t.tips[i]]

    def whole(i):
        """The species with a genome that this is a part of."""
        while i > 0:
            i = t.up[i]
            if i in chosen and t.rank[i] == 'species':
                return i
        return None

    # A species lights up with its first genome, also if that was the one of a part. The dog was read long before the first wolf.
    parts, since = {i: whole(i) for i in chosen if t.rank[i] != 'species'}, {i: int(str(facts[i]['first'][1])[:4]) for i in chosen}
    for i, up in parts.items():
        if up is not None:
            since[up] = min(since[up], since[i])
    # Species such as E. coli are not one single branch, so they have no point of their own. Their strains light up, but do not count as species.
    others = sorted(i for i, up in parts.items() if up is None)
    kinds = bytes(BELOW.index(t.rank[i]) if t.rank[i] in BELOW else 0 for i in others)
    groups = []
    for i in range(t.count):                            # groups with a name that hold a genome, and how many living species they have
        if (t.name[i] or t.nearly[i]) and not t.tip[i] and t.rank[i] not in ('species', *BELOW):
            end = bisect_left(t.number, t.last[i] + 1)
            if bisect_left(seen, end) > bisect_left(seen, i):
                groups.append((i, bisect_left(living, end) - bisect_left(living, i)))

    def steps(points):
        out, before = bytearray(), 0
        for i in points:
            varint(out, t.number[i] - before)
            before = t.number[i]
        return out

    def plain(values):
        out = bytearray()
        for n in values:
            varint(out, n)
        return out

    years = lambda points: bytes(since[i] - START for i in points)
    data = pack([*(part(points) for points in (seen, gone, others) for part in (steps, years)), kinds, steps(i for i, _ in groups), plain(n for _, n in groups), plain(t.last[i] - t.number[i] for i in seen)])
    with open(os.path.join(OUT, 'dna.bin'), 'wb') as f:
        f.write(data)

    used, cited = {source for own in facts.values() for source, _ in own.values()}, {str(value).split(';')[1] for own in facts.values() for source, value in own.values() if source == 'J'}
    people = facts[next(i for i in species if t.name[i] == 'Homo sapiens')]
    about = {'version': meta['version'], 'date': newest, 'start': START, 'living': len(living), 'seen': len(seen), 'people': {key: int(people[key][1]) for key in ('letters', 'genes', 'chromosomes')},
             'sources': {k: dict(zip(('name', 'use', 'license', 'url', 'short', 'by'), v)) for k, v in SOURCES.items() if k in used}, 'papers': {doi: row for doi, row in papers.items() if doi in cited}}
    with open(os.path.join(OUT, 'dna.json'), 'w', encoding='utf8') as f:
        json.dump(about, f, ensure_ascii=False, separators=(',', ':'))
    log(f'{len(seen)} of {len(living)} living species have a genome, and {len(gone)} extinct ones. So do {len(others)} strains and subspecies of other species. {len(groups)} groups.')
    log(f'{len(facts)} organisms with facts, {size / 1e6:.2f} MB, and {len(data) / 1e6:.2f} MB for the lit-up tree')


def main():
    shelf, genes, newest = shelves()
    log(len(shelf), 'organisms in the list, newest entry of', newest)
    t = Points()
    finder = Finder(t, shelf, alike.organisms())
    of, how = belongs(t, finder, shelf)
    log('found on the tree', Counter(how.values()))
    build(t, finder, shelf, genes, newest, of)
    alike.build(t, finder)


def build(t, finder, shelf, genes, newest, of):
    sizes = kew(t, finder)
    chosen = choose(t, of, shelf, genes, {i: size for i, (size, several) in sizes.items() if several})
    left = pieces(t, chosen)
    log(len(left), 'entries hold only pieces', Counter(x.split(',')[0].split(':')[0] for x in left.values()))

    facts, large, breeds, shown = defaultdict(dict), [t.within('Embryophyta', ''), t.within('Metazoa', 'kingdom')], {r['organism']: r for r in curated('breeds.csv')}, set()
    for i in left:                                      # so that nobody reads that NCBI has nothing of it
        facts[i]['part'] = 'G', chosen.pop(i).entry.id
    for i, g in chosen.items():
        organism, kind = which(t, i, g.entry, not any(a <= i < b for a, b in large), breeds)
        if kind:
            shown.add(t.name[i])
        facts[i]['entry'] = 'G', ';'.join([g.entry.id, str(LEVELS.get(g.entry.level, 0)), organism, kind]).rstrip(';')
        if g.letters:
            facts[i]['letters'] = 'G', digits(g.letters, 4)
        if g.genes:
            facts[i]['genes'] = 'G', gene_count(g)
        facts[i]['first'] = 'G', g.first
    log('breeds.csv: the list does not say this any more of:', sorted(set(breeds) - shown))

    papers = {r['doi']: [r['by'], r['title'], r['journal']] for r in curated('dna_papers.csv')}
    for i, row in by_hand(t, 'first_genomes.csv'):
        facts[i]['first'] = 'J', f'{row["year"]};{row["doi"]}'
    extinct(t, facts)
    sizes = [(i, size, several, ('V', digits(size, 3))) for i, (size, several) in sizes.items()]
    for i, row in by_hand(t, 'genome_sizes.csv'):
        size = float(row['value']) * UNITS[row['unit']]
        sizes.append((i, size, False, ('J', f'{digits(size, 3)};{row["doi"]}')))
    for i, size, several, value in sizes:
        read, level = (chosen[i].letters, LEVELS.get(chosen[i].entry.level, 0)) if i in chosen else (0, 0)
        if read > MORE * size and not several:          # one of the two is wrong, and nobody can say which
            del facts[i]['letters']
            facts[i].pop('genes', None)
        elif not read or read <= 1.1 * size and not (level == 2 and read < FEWER * size) and level < 3:       # no genome has more letters than there are. One that was read from end to end needs no measured size
            facts[i]['size'] = value
    for i, size in estimates(t, finder, chosen).items():
        facts[i].setdefault('size', ('E', digits(size, 2)))
    for source, numbers in (('A', animals(t, finder, chosen, of, shelf)), ('B', birds(t, finder)), ('C', plants(t, finder))):
        for i, n in numbers.items():
            facts[i].setdefault('chromosomes', (source, n))
    log('facts', Counter(f'{key} {source}' for own in facts.values() for key, (source, _) in own.items()))
    write(t, facts, chosen, papers, newest)
    return facts, chosen


if __name__ == '__main__':
    main()
