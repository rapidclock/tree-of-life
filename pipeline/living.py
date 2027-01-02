"""Step 1. The living tree: Open Tree of Life 16.1, without the fossil species it carries by mistake, with each species once (once.py), and with what it has
in the wrong group corrected (regroup.py).

Species that died out recently (the dodo, the woolly mammoth) are kept for now if their DNA or the IUCN Red List backs
them up, and marked as extinct. graft.py checks their position against the Paleobiology Database.
"""
import collections
import csv
import os
import re

import numpy as np
import pandas as pd

import namesakes
import status
from common import LEVEL, SMALL, WORK, adopt, curated, load, log, numbers_elsewhere, ott, placed_by_studies, raw, read_taxonomy, save
from lists import beyond, in_wikipedia
from once import NEAR, each_once, is_species
from regroup import BROAD_GROUP, not_again, regroup, taken_out
from status import CROSS, plain


def read_tree():
    """Parents come before children. Returns parent and label lists."""
    text = open(raw('opentree', 'labelled_supertree', 'labelled_supertree.tre')).read().strip()
    tokens = re.findall(r'[(),;]|[^(),;]+', text)
    parent, label, stack, node = [-1], [''], [], 0
    for t in reversed(tokens[:-1]):
        if t == ')':
            stack.append(node)
            parent.append(node); label.append('')
            node = len(parent) - 1
        elif t == ',':
            parent.append(stack[-1]); label.append('')
            node = len(parent) - 1
        elif t == '(':
            node = stack.pop()
        else:
            label[node] = t
    return parent, label


class ExtinctGroups:
    """Groups that the Paleobiology Database marks as extinct and that hold none of its living species."""

    def __init__(self, fossils):
        self.g = g = fossils['groups']
        alive = set()
        for t in [t for t, x in g.items() if x[3] == 'extant'] + [p for _, p in fossils['living'].values()]:
            while t in g and t not in alive:
                alive.add(t)
                t = g[t][2]
        used = set()
        for t in fossils['all_species'].values():
            while t in g and t not in used:
                used.add(t)
                t = g[t][2]
        self.by_name = {}
        for t, x in g.items():
            if t in used and t not in alive and x[3] == 'extinct':
                self.by_name.setdefault(x[0], []).append(t)

    def match(self, name, small, larger_groups):
        """Is there such an extinct group, inside one of these larger groups (class or smaller)?"""
        for t in self.by_name.get(name, ()):
            if (self.g[t][1] in SMALL) != small:
                continue
            level, u = 0, self.g[t][2]
            while u in self.g:
                level = max(level, LEVEL.get(self.g[u][1], level))
                if level > LEVEL['class']:
                    break
                if self.g[u][0] in larger_groups:
                    return True
                u = self.g[u][2]
        return False


LAND_VERTEBRATES = {'Mammalia', 'Aves', 'Sauria', 'Lepidosauria', 'Squamata', 'Lissamphibia', 'Testudines'}        # the crocodiles are in the Sauria


ENDINGS = (('idae', 'family'), ('aceae', 'family'), ('iformes', 'order'))       # fixed by the rules for scientific names
# Entries that are not a kind of organism: soil and water samples, and crosses between two species bred or found by people.
NOT_AN_ORGANISM = re.compile(r'\buncultured\b|\bunidentified\b|\benvironmental sample|\bmetagenome\b|^[A-Z][a-z]+ [a-z-]+ [xX] [A-Z][a-z]+ |\bintergeneric hybrids$'
                             r'|^synthetic |\bvector p[A-Z]|^mitochondria$|^[Cc]hloroplast$')
# A section or another part of a genus.
PART_OF_A_GENUS = re.compile(r'^[A-Z][a-zë-]+ +(?:(?:subgen|(?:sub)?(?:sect|ser|trib))\.|stirps) ')
PARTS = {'f.': 'forma', 'f.sp.': 'forma', 'var.': 'varietas', 'subsp.': 'subspecies'}


def empty_group(name, rank):
    """Is a tip with this name a section of a genus without any species here? "Bauhinia sect. Amaria Pennington 768" is a plant: a species without a name."""
    return rank != 'species' and bool(PART_OF_A_GENUS.search(name))


def fossils_in_museums(tax):
    """Open Tree's numbers for names that belong to fossils in museums. In another version of Open Tree a number can stand for something else, so the name has to
    be the same. catalogue.py does not add these names again."""
    return {int(r['id']) for r in curated('fossil_types.csv') if tax.get(int(r['id']), ('',))[0] == r['name']}


def split_species(parent, label, tax):
    """Name -> id of the species that the tree holds only as strains or subspecies, because those do not form one branch."""
    here = {ott(l) for l in label}
    out = {}
    for v, l in enumerate(label):
        o = ott(l)
        while o and tax[o][1] not in ('species', 'genus', 'family'):
            o = tax[o][4]
        if o and tax[o][1] == 'species' and o not in here:
            out[plain(tax[o][0])] = o
    return out


def join(parent, label, a, b):
    """Puts a new point above a and b, two branches of the same point. It takes the lower number, so parents still come first."""
    if parent[a] != parent[b]:
        raise SystemExit(f'living_tree.csv: {label[a]} and {label[b]} are not side by side')
    at = min(a, b)
    moved = lambda v: v + (v >= at)
    parent[:] = [moved(p) for p in parent[:at]] + [parent[a]] + [moved(p) for p in parent[at:]]
    label.insert(at, '')
    parent[moved(a)] = parent[moved(b)] = at


def misnamed(parent, label, tax):
    """Points that carry the name of a group while most of what they hold belongs to other groups.

    The dung beetle genus Phanaeus, for one: 61 species of its own and 2,299 others. Such a group is not one branch."""
    n = len(parent)

    def stretches(up, items):
        """Numbers the items so that everything inside a group covers one unbroken stretch: group -> (first, end)."""
        size, first, used = {}, {}, {}
        for v in reversed(items):
            size[v] = size.get(v, 0) + 1
            size[up(v)] = size.get(up(v), 0) + size[v]
        for v in items:
            p = up(v)
            first[v] = first.get(p, 0) + used.get(p, 1)
            used[p] = used.get(p, 1) + size[v]
        return first, size

    kids = [0] * n
    for v in range(1, n):
        kids[parent[v]] += 1
    order, inner = [], {}
    for o, t in tax.items():
        inner.setdefault(t[4], []).append(o)
    stack = [0]
    while stack:
        o = stack.pop()
        if o:
            order.append(o)
        stack += inner.get(o, ())
    first, size = stretches(lambda v: parent[v], range(n))
    place, wide = stretches(lambda o: tax[o][4], order)
    tips = sorted((first[v], place[ott(label[v])]) for v in range(n) if not kids[v])
    at, own = np.array([a for a, _ in tips]), np.array([b for _, b in tips])
    out = []
    for v in range(1, n):
        o = ott(label[v])
        if kids[v] and o:
            some = own[np.searchsorted(at, first[v]):np.searchsorted(at, first[v] + size[v])]
            if ((some >= place[o]) & (some < place[o] + wide[o])).mean() < .5:
                out.append(v)
    return out


def main():
    parent, label = read_tree()
    tax = read_taxonomy()
    log('points in Open Tree', len(parent))
    parent, label, moved = regroup(parent, label, tax)
    judge = status.Judge(status.pbdb_species(pd.read_csv(raw('pbdb_taxa.csv'), low_memory=False)))
    species = {o for o in map(ott, label) if o and is_species(plain(tax[o][0]), tax[o][1])}
    beyond({plain(tax[o][0]) for o in map(ott, label) if o and (o in species or ' ' not in tax[o][0])}, judge)
    numbers = numbers_elsewhere(species)
    stands = namesakes.meant(species, tax, judge, numbers)
    stands |= namesakes.twice(species, tax, judge, stands, numbers)
    parent, label, also, same = each_once(parent, label, tax, judge, moved, stands, placed_by_studies(), in_wikipedia(), split_species(parent, label, tax))
    here = {ott(l) for l in label}
    for o, stays, old in taken_out():           # what regroup() has taken out. same: id that is gone -> the one that stands for it now
        stays = same.get(stays, stays)
        if o not in here and stays in here:
            same[o] = stays
            if old:
                also.setdefault(tax[stays][0], []).append(old)
    adopt(tax, same)
    for r in curated('living_tree.csv'):
        a, b = (next(v for v, l in enumerate(label) if ott(l) and tax[ott(l)][0] == r[k]) for k in ('first', 'second'))
        join(parent, label, a, b)
    n = len(parent)
    kids = [0] * n
    for v in range(1, n):
        kids[parent[v]] += 1

    # A tip may be a subspecies or strain: judge it by the species it belongs to.
    species_of = [0] * n
    for v in range(1, n):
        o, whole = ott(label[v]), species_of[parent[v]]
        part = o and whole and tax[o][0].startswith(tax[ott(label[whole])][0] + ' ')               # "Gallinula nesiotis nesiotis", whatever its rank there
        species_of[v] = v if o and tax[o][1] == 'species' and not part else whole
    tips = [v for v in range(n) if not kids[v]]

    def lineage(o):
        while o:
            yield o
            o = tax[o][4]

    def listed(name):
        """Is it, under this or a newer name, on a list of living species?"""
        return (any(judge.col.get(x) in ('living', 'unknown') for x in (name, *judge.current(name)))
                or 'living' in judge.red(name) or name in judge.seen or judge.hand.get(name) == 'living' or judge.record(name)[0] == 'extant')

    def raised(o):
        """The name of a subspecies as a species of its own, if the Red List has it so: Gallinula nesiotis died out, but Gallinula nesiotis comeri, which the
        list calls Gallinula comeri, did not. Only for animals: plants of one genus can have the same word in the names of a variety and of another species."""
        words = plain(tax[o][0]).split(' ')
        name = f'{words[0]} {words[-1]}'
        return name if tax[o][1] == 'subspecies' and name in judge.iucn and any(tax[a][0] == 'Metazoa' for a in lineage(o)) else None

    # First pass: each tip on its own. Also note which groups have at least one member with a sign of life: a DNA
    # record, a Red List status, or a place in the Catalogue of Life without an extinct mark.
    verdict, signs = {}, set()
    for v in tips:
        o = ott(label[v])
        name, rank, dna, flag, _ = tax[o]
        if name not in judge.hand:
            whole, _, dna2, flag2, _ = tax[ott(label[species_of[v]]) if species_of[v] else o]
            name, dna, flag = raised(o) or whole, dna or dna2, flag or flag2
        name = plain(name)
        word, why = judge(name, dna, flag)
        verdict[v] = (word, why, name, dna)
        if word == 'living' and (dna or listed(name)):
            for o in lineage(o):
                if o in signs:
                    break
                signs.add(o)
    with open(raw('wikidata', 'enwiki_ott.csv'), encoding='utf8') as f:
        articles = {same.get(int(r['ott']), int(r['ott'])) for r in csv.DictReader(f) if r['ott'].isdigit()}

    # Second pass. Taken out:
    # - a tip with no sign of life, in a group with no sign of life, that the fossil record knows as extinct;
    # - an older name of a genus that is here under its accepted name;
    # - a name that belongs to a fossil in a museum;
    # - a land vertebrate that no list of living species knows and that has no Wikipedia article. Those lists are complete, so it is a fossil or a name
    #   that was dropped long ago (Camelus maximus is a camel from the Pliocene).
    lost = LAND_VERTEBRATES - {tax[o][0] for o in filter(None, map(ott, label))}
    if lost:
        raise ValueError(f'The tree has no group called {", ".join(sorted(lost))}. Has it been renamed?')
    land = [False] * n
    for v in range(1, n):
        o = ott(label[v])
        land[v] = land[parent[v]] or (o and tax[o][0] in LAND_VERTEBRATES)
    groups = {}
    for o in filter(None, map(ott, label)):
        if ' ' not in tax[o][0]:
            groups.setdefault(tax[o][0], []).append(o)
    near = lambda o: {a for a in lineage(tax[o][4]) if tax[a][1] in NEAR}
    extinct_groups = ExtinctGroups(load('fossils'))
    alive, gone, left = [False] * n, {}, {}                     # left: tip that is taken out -> why
    unlisted = set()                # tips with a name that no list of species knows
    fossils = fossils_in_museums(tax)
    for v in tips:
        word, why, name, dna = verdict[v]
        if NOT_AN_ORGANISM.search(tax[ott(label[v])][0]):
            left[v] = 'sample or cross, not a species'
            continue
        if empty_group(*tax[ott(label[v])][:2]):
            left[v] = 'section without species'
            continue
        if word == 'living':
            up = list(lineage(ott(label[v])))
            names = {tax[o][0] for o in up}
            for o in up[1:]:
                if o in signs:
                    break
                if extinct_groups.match(tax[o][0], tax[o][1] in SMALL, names):
                    word, left[v] = 'extinct', 'member of an extinct group'
                    break
            o, now = up[0], judge.groups.get(name)
            if word == 'living' and not dna and o in fossils:
                word, left[v] = 'extinct', 'fossil in a museum'
            elif word == 'living' and not dna and now not in (None, name):
                stays = next((a for a in groups.get(now, ()) if near(a) & near(o)), None)
                if stays:
                    word, left[v] = 'older name', 'older name of a genus that is here'
                    same[o] = stays
                    also.setdefault(now, []).append(name)
            elif word == 'living' and not dna and name not in judge.hand and not now and not listed(name) and not judge.current(name):
                if land[v] and o not in articles:
                    word, left[v] = 'unknown', 'land vertebrate on no list'
                elif name not in judge.listed and (o in species or ' ' not in name and tax[o][1] != 'no rank - terminal'):
                    unlisted.add(v)
            alive[v] = word == 'living'
            continue
        last = judge.record(name)[1]
        if why in ('IUCN', 'checked by hand') or (dna and last is not None and last <= 0.13):
            alive[v] = True
            gone[v] = (name, why)
        else:
            left[v] = f'fossil: {why}'
    for v in range(n - 1, 0, -1):      # a group stays only if something in it stays
        if alive[v]:
            alive[parent[v]] = True
    log('tips', len(tips), 'taken out', dict(collections.Counter(why.partition(':')[0] for why in left.values())), 'recently extinct, kept and marked', len(gone))
    with open(os.path.join(WORK, 'living.tsv'), 'w', encoding='utf8') as f:         # what went, and why
        for o, stays in same.items():
            print(o, *tax[o][:2], f'here as {tax[stays][0]}', sep='\t', file=f)
        for v, why in left.items():
            if ott(label[v]) not in same:
                print(ott(label[v]), *tax[ott(label[v])][:2], why, sep='\t', file=f)

    new, keep = [-1] * n, []
    for v in range(n):
        if alive[v]:
            new[v] = len(keep)
            keep.append(v)

    # Open Tree knows some living species but leaves them out of its tree for technical reasons: the Asian giant hornet,
    # the edible oyster, the garden strawberry (a cross). If the Catalogue of Life confirms the species and the tree has
    # its genus, it is added to its genus. Crosses are added only if they have a Wikipedia article. What the Red List calls extinct died out lately.
    here = {ott(label[v]): new[v] for v in keep if ott(label[v])}
    names = {plain(tax[o][0]) for o in here if o} | set(split_species(parent, label, tax))
    called, added, late = collections.defaultdict(list), [], {}                 # called: another name -> ids of what has it
    for o in filter(None, here):
        for x in also.get(tax[o][0], ()):
            called[plain(x)].append(o)
    out = not_again()
    for o, (name, rank, dna, flag, up) in tax.items():
        if rank != 'species' or o in here or o in same or o in out:
            continue
        cross, name = CROSS.search(name) or plain(name) in judge.crosses, plain(name)
        if name in names or name.count(' ') != 1 or (o not in articles if cross else judge.col.get(name) not in ('living', 'unknown')):
            continue
        if any(near(a) & near(o) for a in called.get(name, ())):                # a fig may have had the same name as a sea snail
            continue
        word, why = judge(name, dna)
        if word != 'living' and why != 'IUCN':
            continue
        while up and tax[up][1] in ('subgenus', 'section', 'species group', 'no rank') and up not in here:
            up = tax[up][4]
        if up in here and tax[up][1] in ('genus', 'subgenus', 'section', 'species group'):
            if word != 'living':
                late[len(keep) + len(added)] = name, why
            added.append((o, here[up]))
            names.add(name)
    log('living species added to their genus', len(added) - len(late), 'and species that died out lately', len(late))
    parents = [new[parent[v]] if v else -1 for v in keep] + [p for _, p in added]
    labels = [label[v] for v in keep] + [f'ott{o}' for o, _ in added]
    also_crosses = namesakes.crosses()
    crosses = {v for v, o in enumerate(map(ott, labels)) if o and (CROSS.search(tax[o][0]) or tax[o][0] in judge.crosses or o in also_crosses)}
    log('crosses between species', len(crosses))
    wrong = misnamed(parents, labels, tax)
    log('names of groups that hold mostly other organisms, taken off', [tax[ott(labels[v])][0] for v in wrong])
    for v in wrong:
        labels[v] = ''
    # What got its place from the name of its genus or group alone. Its exact place inside that is not known.
    at = {ott(l): v for v, l in enumerate(labels) if ott(l)}
    unsure = {at[o]: why for o, why in moved.items() if o in at} | {v: BROAD_GROUP for v in range(len(keep), len(labels))}
    save('open_tree', dict(
        parent=parents,
        label=labels,
        added=range(len(keep), len(keep) + len(added)),
        crosses=crosses,
        gone={new[v]: x for v, x in gone.items()} | late,
        also=also,
        same=same,
        unlisted={new[v] for v in unlisted if alive[v]},
        stands={o: x for o, (x, _) in stands.items() if x is not None and x != plain(tax[o][0])},
        unsure=unsure))
    log('names that no list knows', len(unlisted), 'species with a second name', len(also))
    # Open Tree calls a few hundred species "no rank" (the coelacanth, for one), and some a subspecies or variety, although their names have two words.
    # The same goes for a few genera, recognised by the species inside them.
    genera = {tax[o][4] for o in here if o and tax[o][0].partition(' ')[0] == tax.get(tax[o][4], ('',))[0]}

    def ranked(o):
        t = tax[o]
        if t[1] != 'species' and is_species(plain(t[0]), t[1]) and (t[1] != 'no rank - terminal' or t[0].split(' ')[0] == tax[t[4]][0]):       # "Rose phytoplasma" is a sample
            return (t[0], 'species') + t[2:]
        if t[1] == 'no rank - terminal' and not t[2] and t[0].count(' ') > 2:
            return (t[0], PARTS.get(t[0].split(' ')[2], t[1])) + t[2:]
        if t[1] == 'no rank':
            rank = 'species' if plain(t[0]) in judge.col else 'genus' if o in genera else \
                next((r for end, r in ENDINGS if t[0].endswith(end) and ' ' not in t[0]), t[1])
            return (t[0], rank) + t[2:]
        return t

    save('taxonomy', {o: ranked(o) for o in [ott(label[v]) for v in keep] + [o for o, _ in added] if o})
    log('points kept', len(keep), 'living tips', len(tips) - len(left) - len(gone))


if __name__ == '__main__':
    main()
