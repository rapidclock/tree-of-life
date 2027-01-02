"""Part of step 14. How alike the genes of two species are, worked out from Ensembl's comparison of genes. Used by dna.py.

Ensembl compares the genes of many organisms, in sets such as vertebrates or plants. The tables in ensembl/ say for every two genomes of a set how many genes both have exactly once, and how
alike the middle one of these is (see count_genes.py). This step finds the genomes on the tree, takes out what would give wrong numbers, and writes alike.json and alike/N.bin, which the website
uses where two lines meet. The format is in DATA.md.
"""
import csv
import gzip
import json
import os

from common import HERE, OUT, curated, log
from genomes import alike as one_organism, places
from write import pack, varint

TABLES = os.path.join(HERE, 'ensembl')
RELEASE, MONTH = 116, 'June 2026'
ABOUT = 'https://jun2026.archive.ensembl.org/info/genome/compara'           # the archived website of this release, and not the newest one
SOURCE = {'name': f'Ensembl {RELEASE} and Ensembl Genomes 63', 'use': 'which genes of two species come from the same gene, and how alike these are', 'license': 'free to use', 'url': f'{ABOUT}/index.html', 'method': f'{ABOUT}/homology_method.html',
          'by': 'Yates AD and others. 2026. Ensembl 2026. Nucleic Acids Research 54:D1053-D1060', 'short': 'Yates and others 2026', 'doi': '10.1093/nar/gkaf1239'}
# The most special set first. The numbers of two genomes come from the first set that holds both, and from no other one, because the same two can differ by up to 2 points between sets.
SETS = ('vertebrates', 'insects', 'protostomes', 'plants', 'fungi', 'protists', 'animals', 'life')
# Ensembl adds a few genomes from elsewhere to a set, to know which genes are the oldest. They do not count in there, because the set of all life was made for organisms that are so far apart.
OUTSIDERS = {'vertebrates': {'drosophila_melanogaster', 'caenorhabditis_elegans', 'saccharomyces_cerevisiae'},
             'plants': {'drosophila_melanogaster', 'caenorhabditis_elegans', 'saccharomyces_cerevisiae', 'ciona_savignyi', 'homo_sapiens'}}
LEAST = 100         # genes. The middle one of fewer says little
# So many of the genes that two genomes share must be there once in both. After a whole genome was doubled, as in salmon and carp, there are fewer, and the middle one of those that are left is up to
# 12 points too low. Plants have doubled their genomes so often that this shows only below a fifth. In the set of all life there are always few, because its species are so far apart.
COVER, COVER_IN = .4, {'plants': .2, 'life': 0}
LOW = 45            # percent. Below this, the middle one says little, and the website also tells how many genes have a counterpart
PEOPLE = 'homo_sapiens'
# What people are compared with, to give a feeling for the numbers: the word on the website, and Ensembl's name.
SCALE = (('Bacteria', 'escherichia_coli_str_k_12_substr_mg1655_gca_000005845'), ('Fruit fly', 'drosophila_melanogaster'), ('Zebrafish', 'danio_rerio'), ('Chicken', 'gallus_gallus'), ('Mouse', 'mus_musculus'),
         ('Chimp', 'pan_troglodytes'))
# The website says that a higher number does not always mean a closer relative: rats are closer relatives of people than dogs are.
CLOSER, FURTHER = 'rattus_norvegicus', 'canis_lupus_familiaris'


def table(name):
    with open(os.path.join(TABLES, name), encoding='utf8', newline='') as f:
        return {int(row['id']): row for row in csv.DictReader(f)}


def organisms():
    """NCBI's number -> its name, for the organisms in Ensembl. Some of them are not in NCBI's list of genomes, so the finder has to be told."""
    return {int(row['number']): row['organism'] for row in table('genomes.csv').values()}


def read(name):
    """The pairs of a set: (a, b) -> (genes that both have once, the middle one of these in percent, genes of a and of b that have a counterpart in the other)."""
    with gzip.open(os.path.join(TABLES, 'pairs', name + '.csv.gz'), 'rt', encoding='utf8', newline='') as f:
        rows = csv.reader(f)
        next(rows)
        return {(int(a), int(b)): (int(once), float(middle), int(a_with), int(b_with)) for a, b, once, middle, a_with, b_with in rows}


def says(name, once, a_with, b_with):
    """Whether the middle one of these genes says something about the two genomes."""
    return once >= LEAST and once >= COVER_IN.get(name, COVER) * min(a_with, b_with)


def one_each(t, rows, at, pairs):
    """Our point -> its genome in a set. If a point has several: the one with the name of the species, else the one with the most counterparts in others."""
    shared, out = dict.fromkeys(at, 0), {}
    for (a, b), (_, _, a_with, b_with) in pairs.items():
        if a in at and b in at:
            shared[a] += a_with
            shared[b] += b_with
    for g in sorted(at, key=lambda g: (rows[g]['name'] == t.name[at[g]].lower().replace(' ', '_'), shared[g], rows[g]['name'])):
        out[at[g]] = g          # the best one comes last
    return out


def compare(name, points, mine, masks, pairs, rows):
    """The pairs of points whose numbers come from this set: (x, y) -> (percent, genes, share of the genes of x and of y that have a counterpart in the other). x and y are places in `points`."""
    bit, out = SETS.index(name), {}
    for x, i in enumerate(points):
        for y in range(x + 1, len(points)):
            j = points[y]
            both, a, b = masks[i] & masks[j], mine[i], mine[j]
            if (both & -both).bit_length() - 1 != bit:              # an earlier set holds both
                continue
            once, middle, a_with, b_with = pairs[a, b] if (a, b) in pairs else pairs.get((b, a), (0, 0, 0, 0))
            if (a, b) not in pairs:
                a_with, b_with = b_with, a_with
            if says(name, once, a_with, b_with):
                out[x, y] = int(middle + .5), once, a_with / int(rows[a][name]), b_with / int(rows[b][name])
    return out


def elsewhere(t, at, page, chosen):
    """The page of a species -> its strains that were compared, but have another place on the tree. Most of these are microbes. page: our point for the species of each genome."""
    out = {}
    for g in chosen:
        if page[g] is not None and not t.number[page[g]] <= t.number[at[g]] <= t.last[page[g]]:
            out.setdefault(page[g], []).append(at[g])
    return out


def build(t, finder):
    rows, left = table('genomes.csv'), {row['genome'] for row in curated('ensembl_left_out.csv')}
    log('ensembl_left_out.csv: not in the tables:', sorted(left - {row['name'] for row in rows.values()}))
    at, page = {}, {}
    for g, row in rows.items():
        n = int(row['number'])
        whole = finder.whole(finder.now.get(n, n))
        whole = whole if whole > 1 else n
        own, species, _, _ = places(t, finder, n, whole)
        at[g], page[g] = species if own is None else own, finder.find(whole)[0]
    log('Ensembl: no place on the tree:', sorted(rows[g]['name'] for g, i in at.items() if i is None))
    log('Ensembl: extinct on the tree:', sorted(rows[g]['name'] for g, i in at.items() if i is not None and t.gone[i] == t.tips[i]))

    sets, masks = {}, {}
    for bit, name in enumerate(SETS):
        here = {g: at[g] for g, row in rows.items() if row[name] and at[g] is not None and row['name'] not in left and row['name'] not in OUTSIDERS.get(name, ())}
        pairs = read(name)
        sets[name] = one_each(t, rows, here, pairs), pairs
        for i in sets[name][0]:
            masks[i] = masks.get(i, 0) | 1 << bit
    found = {}
    for name, (mine, pairs) in sets.items():
        points = sorted(mine, key=lambda i: t.number[i])
        found[name] = points, compare(name, points, mine, masks, pairs, rows)
        log(f'{name}: {len(points)} organisms, {len(found[name][1])} pairs')
    write(t, finder, rows, {name: mine for name, (mine, _) in sets.items()}, masks, found, page, elsewhere(t, at, page, sorted({g for mine, _ in sets.values() for g in mine.values()})))


def write(t, finder, rows, genome, masks, found, page, away):
    """alike.json: the organisms, and what belongs to all of them. alike/N.bin: the numbers of one set."""
    folder = os.path.join(OUT, 'alike')
    os.makedirs(folder, exist_ok=True)
    for old in os.listdir(folder):
        os.remove(os.path.join(folder, old))
    size = 0
    for bit, name in enumerate(SETS):
        points, numbers = found[name]
        percent, genes, shares = bytearray(), bytearray(), bytearray()
        for x in range(len(points)):
            for y in range(x + 1, len(points)):
                middle, once, a_share, b_share = numbers.get((x, y), (0, 0, 0, 0))
                percent.append(middle)
                if middle:
                    varint(genes, once)
                    if middle < LOW:
                        shares += bytes((int(100 * a_share + .5), int(100 * b_share + .5)))
        data = pack([percent, genes, shares])
        size += len(data)
        with open(os.path.join(folder, f'{bit}.bin'), 'wb') as f:
            f.write(data)

    def called(i):
        """A strain or a subspecies goes by the name of its species, because most of them have no everyday name. The tree has some strains in another species than NCBI,
        such as Aspergillus oryzae RIB40 in Aspergillus flavus. Then NCBI's name is right, because that is the species that was compared."""
        g = next(mine[i] for mine in genome.values() if i in mine)
        n, up = int(rows[g]['number']), finder.species(i)
        whole, k = finder.whole(finder.now.get(n, n)), i if up is None or t.common[i] else up
        fame = max(t.fame[x] for x in (i, page[g]) if x is not None)
        everyday = '' if t.common[k].startswith(t.name[k] + ' ') else t.common[k]           # "Cryptococcus neoformans serotype a" is no everyday name
        if up is None:
            name = finder.name.get(whole) or rows[g]['organism']
        elif all(finder.calls(x, t.name[up]) == 2 for x in (n, whole)) and not one_organism(finder.name.get(whole, ''), t.name[up]):
            log('Ensembl: another species than on the tree:', rows[g]['organism'], 'in', t.name[up])
            return [finder.name.get(whole) or rows[g]['organism'], 1, fame if up not in (i, page[g]) else 0]
        else:
            name = t.name[k]
        return [everyday or name, int(not everyday), max(fame, t.fame[k])]

    def parts(i):
        """The number of sets of chromosomes, if Ensembl compares them one by one. Then the website does not speak of genes, but of pairs of genes."""
        return [int(rows[mine[i]]['parts']) for mine in genome.values() if i in mine and rows[mine[i]]['parts']][:1]

    at = {rows[g]['name']: i for mine in reversed(genome.values()) for i, g in mine.items()}        # Ensembl's name -> our point

    def between(one, other):
        """What the website shows for two genomes."""
        a, b = at[one], at[other]
        both = masks[a] & masks[b]
        points, numbers = found[SETS[(both & -both).bit_length() - 1]]
        x, y = sorted((points.index(a), points.index(b)))
        return numbers[x, y][0]

    closer, further = between(PEOPLE, CLOSER), between(PEOPLE, FURTHER)
    if closer >= further:
        raise ValueError(f'The website says that the dog is more alike to people than the rat, but now they have {further}% and {closer}%')
    everywhere, whole = [(0, t.count)], []
    for row in curated('whole_dna.csv'):
        a, b = (t.find(row[x], everywhere)[0] for x in 'ab')
        if a is None or b is None:
            log('whole_dna.csv: not on the tree:', row['a'], 'or', row['b'])
        else:
            whole.append([t.number[a], t.number[b], float(row['same']), row['doi']])
    with open(os.path.join(OUT, 'meta.json'), encoding='utf8') as f:
        version = json.load(f)['version']
    points = sorted(masks, key=lambda i: t.number[i])
    about = {'version': version, 'release': RELEASE, 'month': MONTH, 'source': SOURCE, 'low': LOW, 'genomes': [[t.number[i], *called(i), masks[i], *parts(i)] for i in points], 'away': sorted([t.number[up], *sorted(t.number[i] for i in some)] for up, some in away.items()),
             'people': t.number[at[PEOPLE]], 'scale': [[word, between(PEOPLE, name), t.number[at[name]]] for word, name in SCALE], 'closer': closer, 'further': further, 'whole': whole, 'papers': {row['doi']: [row['by'], row['title'], row['journal']] for row in curated('whole_dna.csv')}}
    with open(os.path.join(OUT, 'alike.json'), 'w', encoding='utf8') as f:
        json.dump(about, f, ensure_ascii=False, separators=(',', ':'))
    log(f'{len(points)} organisms of {len({finder.species(i) or i for i in points})} species, {sum(len(numbers) for _, numbers in found.values())} pairs with a number, {size / 1e6:.2f} MB')
