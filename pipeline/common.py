"""Paths and small helpers shared by every step of the build."""
import csv
import os
import pickle
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
RAW = os.environ.get('TREE_RAW', os.path.join(REPO, '.cache', 'raw'))      # downloads, never committed
WORK = os.environ.get('TREE_WORK', os.path.join(REPO, '.cache', 'work'))   # results passed between steps
OUT = os.environ.get('TREE_OUT', os.path.join(REPO, 'site', 'data'))     # what the website loads
CURATED = os.path.join(HERE, 'curated')                                    # hand-checked corrections

T0 = time.time()


def log(*words):
    print(f'[{time.time() - T0:5.0f}s]', *words, flush=True)


def save(name, value):
    os.makedirs(WORK, exist_ok=True)
    with open(os.path.join(WORK, name + '.pkl'), 'wb') as f:
        pickle.dump(value, f, protocol=5)


def load(name):
    with open(os.path.join(WORK, name + '.pkl'), 'rb') as f:
        return pickle.load(f)


def raw(*parts):
    path = os.path.join(RAW, *parts)
    if not os.path.exists(path):
        sys.exit(f'Missing download: {path}. Run fetch.py first.')
    return path


def curated(name):
    """Rows of a hand-checked table. Lines that start with # are notes."""
    with open(os.path.join(CURATED, name), encoding='utf8', newline='') as f:
        return list(csv.DictReader(line for line in f if not line.startswith('#')))


def ott(label):
    """Open Tree's id in a label like "ott770315"; 0 for a point without a name."""
    return int(label[3:]) if label.startswith('ott') else 0


# A species or genus that only the Catalogue of Life has goes by its id there, such as "CTSGW". That is a number in base 29, written with the characters
# below. A billion is added, so that it cannot be mistaken for an id of Open Tree (below 10 million). The website turns it back, see sourceId in tree-data.js.
CATALOGUE, DIGITS = 1_000_000_000, '23456789BCDFGHJKLMNPQRSTVWXYZ'


def catalogue_number(key):
    n = 0
    for c in key:
        n = n * 29 + DIGITS.index(c)
    return CATALOGUE + n


# Open Tree has the author in about 40 names that two kinds of organisms share, such as "Iris orientalis Mill., 1768". The author is not a part of the name.
# Some authors only tell apart what they found: "Contracaecum rudolphii A Bullini et al., 1986". Those names stay.
AUTHOR = re.compile(r"^([A-Z][a-zë-]+ (?!bacterium|archaeon|organism)[a-zäöüßëïé'-]{3,}) \(?[A-Z][a-z.'](?!.* no[nt] )[^\d]*,? (?:1[78]|19|20)\d\d\)?$")


def without_brackets(name):
    """NCBI writes "[Candida] fennica" if a species does not belong to the genus of its name, and Open Tree has taken that over. The brackets are only a mark."""
    return re.sub(r'^\[([^\]]+)\]', r'\1', name)


def adopt(tax, same):
    """What is listed under a species that is gone belongs to the one that stands for it now. same: id -> id of the one that stays, see once.py. Some of those
    are new from the Catalogue of Life, so Open Tree's list does not have them."""
    same = {o: stays for o, stays in same.items() if stays in tax}
    for o, stays in same.items():
        a = tax[stays][4]
        while a and a != o:
            a = tax[a][4]
        if a:                       # it was listed inside the one that is gone
            tax[stays] = tax[stays][:4] + (tax[o][4],)
    for o, x in tax.items():
        if x[4] in same:
            tax[o] = x[:4] + (same[x[4]],)


def read_taxonomy(same={}):
    """Open Tree id -> (name, rank, has a DNA database entry, marked extinct, parent id), with the corrections of curated/wrong_group.csv. same: see adopt()."""
    tax = {}
    with open(raw('ott', 'taxonomy.tsv'), encoding='utf8') as f:
        next(f)
        for line in f:
            c = line.rstrip('\n').split('\t|\t')
            name = AUTHOR.sub(r'\1', c[2]) if c[3] == 'species' and c[2][-1:] in '0123456789)' else c[2]
            tax[int(c[0])] = (without_brackets(name), c[3], 'ncbi:' in c[4], 'extinct' in c[6].split('\t')[0].split(','), int(c[1]) if c[1] else 0)
    for r in curated('wrong_group.csv'):
        ids = [int(x) for x in r['ids'].split()]
        if r['what'] == 'name':
            tax[ids[0]] = (r['name'],) + tax[ids[0]][1:]
        elif r['what'] in ('group', 'species'):
            up = int(r['around'] or 0)
            if r['what'] == 'species':
                g = int(r['genus']) if r['genus'] else catalogue_number(r['catalogue'])
                tax.setdefault(g, (r['name'], 'genus', False, False, up))
                if up:
                    tax[g] = tax[g][:4] + (up,)
                up = g
            for o in ids:
                tax[o] = tax[o][:4] + (up,)
    adopt(tax, same)
    return tax


def numbers_elsewhere(ids):
    """Open Tree id -> the numbers that it has in other lists, such as "worms:137209", for some ids."""
    with open(raw('ott', 'taxonomy.tsv'), encoding='utf8') as f:
        next(f)
        rows = (line.split('\t|\t', 5) for line in f)
        return {int(c[0]): c[4].split(',') for c in rows if int(c[0]) in ids}


def placed_by_studies(same={}):
    """Open Tree's ids of what studies of DNA or anatomy have placed. The rest of its tree hangs where lists of groups have it.
    same: id that is gone -> the one that stands for it now, in the same place."""
    with open(raw('opentree', 'grafted_solution', 'grafted_solution.tre'), encoding='utf8') as f:
        placed = set(map(int, re.findall(r'[(,]ott(\d+)', f.read())))
    return placed | {same[o] for o in placed if o in same}


# Different names for the same broad group in the Paleobiology Database and Open Tree.
SAME = {'Animalia': 'Metazoa', 'Plantae': 'Archaeplastida', 'Eucarya': 'Eukaryota', 'Eukarya': 'Eukaryota', 'Viridiplantae': 'Chloroplastida',
        'Prokaryota': 'cellular organisms', 'Procaryotae': 'cellular organisms', 'Biota': 'cellular organisms', 'Life': 'cellular organisms',
        'Polycystina': 'Polycystinea', 'Myxomycetes': 'Myxogastria', 'Dictyosteliomycetes': 'Dictyostelia',
        # The fossil database counts the extinct relatives of living amphibians as amphibians. Open Tree and the Catalogue of Life use the name only for the living ones.
        'Amphibia': 'Amphibia and extinct relatives'}
# From small to large. Used to judge how close a larger group is.
LEVEL = {'subgenus': 2, 'genus': 3, 'subtribe': 4, 'tribe': 5, 'subfamily': 6, 'family': 7, 'superfamily': 8, 'infraorder': 9, 'suborder': 10,
         'order': 11, 'superorder': 12, 'infraclass': 13, 'subclass': 14, 'class': 15, 'superclass': 16, 'subphylum': 17, 'phylum': 18,
         'superphylum': 19, 'subkingdom': 20, 'kingdom': 21}
SMALL = {'genus', 'subgenus', 'species', 'section', 'no rank - terminal', 'subspecies', 'variety', 'varietas', 'forma', 'infraspecificname',
         'species group'}

# Ranks as the website stores them: the number is the position in this list.
RANKS = ['', 'species', 'subspecies', 'variety', 'genus', 'family', 'order', 'class', 'phylum', 'kingdom', 'domain',
         'subfamily', 'tribe', 'superfamily', 'suborder', 'superorder', 'subclass', 'infraorder', 'subphylum',
         'superclass', 'subgenus', 'section', 'forma', 'subtribe', 'infraclass', 'parvorder', 'cohort', 'subkingdom',
         'infrakingdom', 'species group', 'species subgroup', 'subcohort', 'superphylum', 'unranked clade', 'strain or sample', 'subsection', 'supertribe', 'infraphylum']
RANK_NO = {r: i for i, r in enumerate(RANKS)}

# Time to drawing position: (millions of years ago, position). Recent times get more room. The website uses the same table.
SCALE = [(4567, 0), (4200, .05), (2500, .16), (1000, .26), (635, .33), (538.8, .4), (443, .475), (359, .555), (252, .655), (201, .71),
         (145, .775), (66, .86), (23, .915), (5, .955), (.5, .985), (0, 1)]
