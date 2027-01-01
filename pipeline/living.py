"""Step 1. The living tree: Open Tree of Life 16.1, without the fossil species it carries by mistake, and with its mistakes in regroup.py corrected.

Species that died out recently (the dodo, the woolly mammoth) are kept for now if their DNA or the IUCN Red List backs
them up, and marked as extinct. graft.py checks their position against the Paleobiology Database.
"""
import csv
import re

import numpy as np
import pandas as pd

import status
from common import LEVEL, SMALL, curated, load, log, ott, raw, read_taxonomy, save
from doubles import stem
from regroup import BROAD_GROUP, regroup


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


LAND_VERTEBRATES = {'Mammalia', 'Aves', 'Sauria', 'Lepidosauria', 'Squamata', 'Amphibia', 'Testudines', 'Crocodylia'}


# Entries that are not a kind of organism: soil and water samples, and crosses between two species bred or found by people.
BINOMIAL = re.compile('[A-Z][a-z]+ (?!(?:group|clade|alliance|series|complex|lineages|hybrids)$)[a-z-]{3,}')
ENDINGS = (('idae', 'family'), ('aceae', 'family'), ('iformes', 'order'))       # fixed by the rules for scientific names
NOT_AN_ORGANISM = re.compile(r'\buncultured\b|\bunidentified\b|\benvironmental sample|\bmetagenome\b|^[A-Z][a-z]+ [a-z-]+ [xX] [A-Z][a-z]+ ')


def split_species(parent, label, tax):
    """Names of species that the tree holds only as strains or subspecies, because those do not form one branch."""
    here = {ott(l) for l in label}
    out = set()
    for v, l in enumerate(label):
        o = ott(l)
        while o and tax[o][1] not in ('species', 'genus', 'family'):
            o = tax[o][4]
        if o and tax[o][1] == 'species' and o not in here:
            out.add(tax[o][0])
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
    for r in curated('living_tree.csv'):
        a, b = (next(v for v, l in enumerate(label) if ott(l) and tax[ott(l)][0] == r[k]) for k in ('first', 'second'))
        join(parent, label, a, b)
    n = len(parent)
    kids = [0] * n
    for v in range(1, n):
        kids[parent[v]] += 1
    judge = status.Judge(status.pbdb_species(pd.read_csv(raw('pbdb_taxa.csv'), low_memory=False)))

    # A tip may be a subspecies or strain: judge it by the species it belongs to.
    species_of = [0] * n
    for v in range(1, n):
        o = ott(label[v])
        species_of[v] = v if o and tax[o][1] == 'species' else species_of[parent[v]]
    tips = [v for v in range(n) if not kids[v]]

    def lineage(o):
        while o:
            yield o
            o = tax[o][4]

    def listed(name):
        """Is it, under this or a newer name, on a list of living species?"""
        return (any(judge.col.get(x) in ('living', 'unknown') for x in (name, *judge.current(name)))
                or 'living' in judge.iucn.get(name, ()) or judge.pbdb.get(name, ('',))[0] == 'extant')

    # First pass: each tip on its own. Also note which groups have at least one member with a sign of life: a DNA
    # record, a Red List status, or a place in the Catalogue of Life without an extinct mark.
    verdict, signs = {}, set()
    for v in tips:
        o = ott(label[v])
        name, rank, dna, flag, _ = tax[o]
        if name not in judge.hand and species_of[v]:
            name, _, dna2, flag2, _ = tax[ott(label[species_of[v]])]
            dna = dna or dna2
            flag = flag or flag2
        word, why = judge(name, dna, flag)
        verdict[v] = (word, why, name, dna)
        if word == 'living' and (dna or listed(name)):
            for o in lineage(o):
                if o in signs:
                    break
                signs.add(o)
    with open(raw('wikidata', 'enwiki_ott.csv'), encoding='utf8') as f:
        articles = {int(r['ott']) for r in csv.DictReader(f) if r['ott'].isdigit()}

    # Second pass. Taken out:
    # - a tip with no sign of life, in a group with no sign of life, that the fossil record knows as extinct;
    # - an old name for a species that the tree also has under its current name, or under another old one;
    # - a land vertebrate that no list of living species knows and that has no Wikipedia article. Those lists are complete, so it is a fossil or a name
    #   that was dropped long ago (Camelus maximus is a camel from the Pliocene).
    def listed_itself(name):
        return name in judge.col or 'living' in judge.iucn.get(name, ()) or judge.pbdb.get(name, ('',))[0] == 'extant'

    def related(a, b):
        """In one family, order or class? Unrelated organisms sometimes share a species name."""
        ranks = ('genus', 'family', 'order', 'class')
        return bool({o for o in lineage(ott(label[a])) if tax[o][1] in ranks} & {o for o in lineage(ott(label[b])) if tax[o][1] in ranks})

    by_name = {}
    for v in range(n):
        o = ott(label[v])
        if o and tax[o][1] == 'species':
            by_name.setdefault(tax[o][0], v)
    # A species can be on the tree under several old names, but not under the current one. Then one of them stays: if possible one with a DNA record, or
    # the one that differs from the current name only in its genus.
    best = {}                       # current name -> (..., the old name that stays, its point)
    for v in tips:
        word, _, name, dna = verdict[v]
        now = judge.current(name) if word == 'living' and not listed_itself(name) else ()
        if len(now) == 1:
            now = next(iter(now))
            this = not dna, stem(name.split(' ')[-1]) != stem(now.split(' ')[-1]), name, v
            best[now] = min(best.get(now, this), this)
    land = [False] * n
    for v in range(1, n):
        o = ott(label[v])
        land[v] = land[parent[v]] or (o and tax[o][0] in LAND_VERTEBRATES)
    extinct_groups = ExtinctGroups(load('fossils'))
    alive, gone, count = [False] * n, {}, {'sample or cross, not a species': 0, 'fossil species': 0, 'member of an extinct group': 0, 'old name of a species already here': 0, 'land vertebrate on no list': 0}
    also, unlisted = {}, set()      # name on the tree -> other names; tips that only Open Tree knows
    for v in tips:
        word, why, name, dna = verdict[v]
        if NOT_AN_ORGANISM.search(tax[ott(label[v])][0]):
            count['sample or cross, not a species'] += 1
            continue
        if word == 'living':
            up = list(lineage(ott(label[v])))
            names = {tax[o][0] for o in up}
            for o in up[1:]:
                if o in signs:
                    break
                if extinct_groups.match(tax[o][0], tax[o][1] in SMALL, names):
                    word = 'extinct'
                    count['member of an extinct group'] += 1
                    break
            now = judge.current(name)
            if word == 'living' and not dna and name not in judge.hand and not listed_itself(name):
                stays, same = None, None        # the name and the point that stand for this species
                if len(now) == 1:
                    stays = next(iter(now))
                    same = by_name.get(stays)
                    if same is None:
                        stays, same = best[stays][2:]
                if stays and stays != name and related(same, v):
                    word = 'old name'
                    count['old name of a species already here'] += 1
                    also.setdefault(stays, []).append(name)
                elif land[v] and not now and ott(label[v]) not in articles:
                    word = 'unknown'
                    count['land vertebrate on no list'] += 1
                elif len(now) == 1:
                    also.setdefault(name, []).append(next(iter(now)))
                elif not now:
                    unlisted.add(v)
            alive[v] = word == 'living'
            continue
        last = judge.pbdb.get(name, (None, None))[1]
        if why in ('IUCN', 'checked by hand') or (dna and last is not None and last <= 0.13):
            alive[v] = True
            gone[v] = (name, why)
        else:
            count['fossil species'] += 1
    for v in range(n - 1, 0, -1):      # a group stays only if something in it stays
        if alive[v]:
            alive[parent[v]] = True
    log('tips', len(tips), 'taken out', count, 'recently extinct, kept and marked', len(gone))

    new, keep = [-1] * n, []
    for v in range(n):
        if alive[v]:
            new[v] = len(keep)
            keep.append(v)

    # Open Tree knows some living species but leaves them out of its tree for technical reasons: the Asian giant hornet,
    # the edible oyster, the garden strawberry (a cross). If the Catalogue of Life confirms the species and the tree has
    # its genus, it is added to its genus. Crosses are added only if they have a Wikipedia article.
    here = {ott(label[v]): new[v] for v in keep if ott(label[v])}
    names = {tax[o][0] for o in here if o} | {n for x in also.values() for n in x} | {split_name for split_name in split_species(parent, label, tax)}
    added, crosses = [], set()
    for o, (name, rank, dna, flag, up) in tax.items():
        if rank != 'species' or o in here or name in names:
            continue
        cross = ' x ' in name
        if name.count(' ') != (2 if cross else 1) or (o not in articles if cross else judge.col.get(name) not in ('living', 'unknown')):
            continue
        if judge(name, dna)[0] != 'living' or judge.pbdb.get(name, ('',))[0] == 'extinct' and not dna:
            continue
        while up and tax[up][1] in ('subgenus', 'section', 'species group', 'no rank') and up not in here:
            up = tax[up][4]
        if up in here and tax[up][1] in ('genus', 'subgenus', 'section', 'species group'):
            if cross:
                crosses.add(len(keep) + len(added))
            added.append((o, here[up]))
            names.add(name)
    log('living species added to their genus', len(added), 'of them crosses', len(crosses))
    parents = [new[parent[v]] if v else -1 for v in keep] + [p for _, p in added]
    labels = [label[v] for v in keep] + [f'ott{o}' for o, _ in added]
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
        gone={new[v]: x for v, x in gone.items()},
        also=also,
        unlisted={new[v] for v in unlisted if alive[v]},
        unsure=unsure))
    log('names that only Open Tree knows', len(unlisted), 'species with a second name', len(also))
    # Open Tree calls a few hundred species "no rank" (the coelacanth, for one).
    # The same goes for a few genera, recognised by the species inside them.
    genera = {tax[o][4] for o in here if o and tax[o][0].partition(' ')[0] == tax.get(tax[o][4], ('',))[0]}

    def ranked(o):
        t = tax[o]
        if t[1] == 'no rank':
            rank = 'species' if t[0] in judge.col or BINOMIAL.fullmatch(t[0]) else 'genus' if o in genera else \
                next((r for end, r in ENDINGS if t[0].endswith(end) and ' ' not in t[0]), t[1])
            return (t[0], rank) + t[2:]
        return t

    save('taxonomy', {o: ranked(o) for o in [ott(label[v]) for v in keep] + [o for o, _ in added] if o})
    log('points kept', len(keep), 'living tips', len(tips) - sum(count.values()) - len(gone))


if __name__ == '__main__':
    main()
