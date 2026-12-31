"""Decide whether a species is alive or extinct by weighing several databases.

Why this is needed: Open Tree is meant to hold living species, but it carries about 19,000 fossil species that arrived
through GBIF without an "extinct" mark, and it marks some living species (people included) as extinct. No single
database is right about all of them, so each one votes. Hand-checked answers in curated/alive_or_extinct.csv come first.
"""
import csv
import io
import os
import re
import zipfile

import pandas as pd

from common import WORK, curated, load, raw, save

LIVING_STATUS = {'Q211005', 'Q719675', 'Q278113', 'Q96377276', 'Q219127', 'Q3245245', 'Q239509'}  # IUCN: LC NT VU EN CR DD EW
EXTINCT_STATUS = 'Q237350'
GOOD_NAME = ['recombined as', 'corrected to', 'reassigned as']   # same species under a newer name, not a merged one


def plain(name):
    """Genus species, without the subgenus that some lists put between them in brackets."""
    return re.sub(r' \([^)]*\)', '', name)


ENDING = re.compile(r'(?:(?<=.{3})(?:orum|arum|us|um|is|os|on|ae|ii|a|e|i))$')


def spelling(name):
    """Genus and the stem of the second word: Latin endings vary between lists (Mochlus somalicum, Mochlus somalicus)."""
    genus, _, second = name.partition(' ')
    return genus + ' ' + ENDING.sub('', second)


def catalogue_of_life():
    """Two tables from the Catalogue of Life:
    accepted species name -> 'extinct', 'living' or 'unknown', and older name -> set of accepted names."""
    done = os.path.join(WORK, 'catalogue_of_life.pkl')
    if os.path.exists(done) and os.path.getmtime(done) > os.path.getmtime(raw('col.zip')):
        return load('catalogue_of_life')
    accepted, by_id, older = {}, {}, []
    with zipfile.ZipFile(raw('col.zip')) as z, io.TextIOWrapper(z.open('NameUsage.tsv'), encoding='utf8', newline='\n') as f:
        head = [h.split(':')[-1] for h in f.readline().rstrip('\n').split('\t')]
        key, up, name, rank, state, extinct = (head.index(k) for k in ('ID', 'parentID', 'scientificName', 'rank', 'status', 'extinct'))
        word = {'true': 'extinct', 'false': 'living', '': 'unknown'}
        for line in f:
            c = line.rstrip('\n').split('\t')
            if c[rank] != 'species':
                continue
            n = plain(c[name])
            if c[state] in ('accepted', 'provisionally accepted'):
                w = word[c[extinct]]
                old = accepted.get(n)
                accepted[n] = w if old in (None, w) else 'unknown'   # two species with one name that disagree
                by_id[c[key]] = n
            elif c[state] == 'synonym':
                older.append((n, c[up]))
    synonyms = {}
    for n, k in older:
        if k in by_id and by_id[k] != n and n not in accepted:
            synonyms.setdefault(n, set()).add(by_id[k])
    stems = {}
    for n in accepted:
        stems.setdefault(spelling(n), []).append(n)
    synonyms['stems'] = {k: x[0] for k, x in stems.items() if len(x) == 1}
    save('catalogue_of_life', (accepted, synonyms))
    return accepted, synonyms


def wikidata_status():
    """species name -> set of 'living' / 'extinct' from the IUCN Red List status held in Wikidata."""
    out = {}
    with open(raw('wikidata', 'iucn.csv'), encoding='utf8') as f:
        for r in csv.DictReader(f):
            q = (r['st'] or '').rsplit('/', 1)[-1]
            w = 'living' if q in LIVING_STATUS else 'extinct' if q == EXTINCT_STATUS else None
            if w:
                out.setdefault(r['name'], set()).add(w)
    return out


class Judge:
    def __init__(self, pbdb):
        """pbdb: species name -> (flag, youngest possible age, is it a land vertebrate), and older name -> the same"""
        self.pbdb, self.pbdb_older = pbdb
        (self.col, self.older), self.iucn = catalogue_of_life(), wikidata_status()
        self.stems = self.older.pop('stems')
        with open(raw('wikidata', 'fossil.csv'), encoding='utf8') as f:
            self.fossil = {r['name'] for r in csv.DictReader(f)}
        self.hand = {r['name']: r['status'] for r in curated('alive_or_extinct.csv')}

    def current(self, name):
        """Accepted names that the Catalogue of Life gives for an older name or another spelling."""
        if name in self.col:
            return ()
        now = self.older.get(name)
        if now:
            return now
        same = self.stems.get(spelling(name))
        return (same,) if same else ()

    def __call__(self, name, has_dna=False, ott_extinct=False):
        """Returns ('extinct' or 'living', reason)."""
        if name in self.hand:
            return self.hand[name], 'checked by hand'
        flag, last, tetrapod = self.pbdb.get(name, (None, None, False))
        col, iucn = self.col.get(name), self.iucn.get(name, set())
        if iucn == {'extinct'} and flag != 'extant':
            return 'extinct', 'IUCN'
        if 'living' in iucn:
            return 'living', 'IUCN'
        old = last is not None and last > 5.333      # last fossil from before the Pliocene
        if col == 'extinct':
            if has_dna and not tetrapod and not old:
                return 'living', 'has DNA records'
            return 'extinct', 'Catalogue of Life'
        if flag == 'extinct':
            if has_dna and not (tetrapod and col != 'living'):
                return 'living', 'has DNA records'          # PBDB marks many living crabs, corals and plankton as extinct
            if col == 'living' and not old:
                return 'living', 'Catalogue of Life'
            return 'extinct', 'Paleobiology Database'
        if flag == 'blank' and not has_dna and col != 'living':
            if old:
                return 'extinct', 'last fossil is over 5 million years old'
            if tetrapod and col is None:
                return 'extinct', 'fossil land vertebrate unknown to every list of living species'
        if flag is None and col is None and not has_dna:       # an old name for a species that is known to be extinct
            now = self.current(name)
            if now and all(self.col[x] == 'extinct' for x in now):
                return 'extinct', 'Catalogue of Life'
            if not now and self.pbdb_older.get(name, ('',))[0] == 'extinct':
                return 'extinct', 'Paleobiology Database'
            if not now and name in self.fossil:
                return 'extinct', 'Wikidata'
        if ott_extinct and not has_dna and col is None and flag is None:
            return 'extinct', 'Open Tree taxonomy'
        return 'living', ''


def pbdb_species(taxa):
    """Two tables: species name -> (flag, youngest possible age, land vertebrate), and the same for names now merged into it."""
    s = taxa[taxa.accepted_rank == 'species']
    s = s.assign(taxon_name=s.taxon_name.map(plain), accepted_name=s.accepted_name.map(plain))
    s = s[s.taxon_name.str.count(' ') == 1]
    tetrapods = {'Mammalia', 'Aves', 'Reptilia', 'Amphibia', 'Saurischia', 'Ornithischia'}
    good, merged = {}, {}
    order = s.difference.isna().map({True: 0, False: 1})
    s = s.assign(order=order).sort_values('order', kind='stable')
    for name, now, why, flag, last, cls in zip(s.taxon_name, s.accepted_name, s.difference, s.is_extant, s.lastapp_min_ma, s['class']):
        v = (flag if isinstance(flag, str) else 'blank', last if last == last else None, cls in tetrapods)
        if not isinstance(why, str) or why in GOOD_NAME:
            good.setdefault(name, v)
            good.setdefault(now, v)
        else:
            merged.setdefault(name, v)
    return good, {n: v for n, v in merged.items() if n not in good}
