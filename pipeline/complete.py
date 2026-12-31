"""Step 1c. Living groups that Open Tree knows but leaves out of its tree for technical reasons.

Turret snails and their relatives, for one: about 1,000 species that are missing because a larger group they were filed
under is marked "hidden". A species is added if the Catalogue of Life confirms it. Its genus, family and so on
come with it, and hang from the smallest group around them that the tree does have.
"""
import collections

import pandas as pd

import status
from common import LEVEL, load, log, ott, raw, read_taxonomy, save
from graft import steps

BROAD_GROUP, SPLIT_GROUP = 1, 3          # why a place is uncertain, as in place.py


def main():
    living, split, tax, ranked = load('living'), load('split_groups'), read_taxonomy(), load('taxonomy')
    n = living.setdefault('before', len(living['label']))         # so that this step can run twice
    parent, label = living['parent'][:n], living['label'][:n]
    judge = status.Judge(status.pbdb_species(pd.read_csv(raw('pbdb_taxa.csv'), low_memory=False)))
    hidden = set()
    with open(raw('ott', 'taxonomy.tsv'), encoding='utf8') as f:
        next(f)
        for line in f:
            c = line.rstrip('\n').split('\t|\t')
            if {'hidden', 'was_container', 'not_otu', 'incertae_sedis'} & set(c[6].split('\t')[0].split(',')):
                hidden.add(int(c[0]))

    here = {ott(l): v for v, l in enumerate(label) if ott(l)}
    names = {tax[o][0] for o in here} | {x for old in living['also'].values() for x in old}
    for o in here:                      # the tree has some species only as subspecies or strains
        while o and tax[o][1] not in ('species', 'genus', 'family'):
            o = tax[o][4]
        if o:
            names.add(tax[o][0])
    genera = collections.defaultdict(list)
    for o in here:
        if ranked[o][1] == 'genus':
            genera[tax[o][0]].append(o)

    def larger(o):
        out = []
        while o:
            out.append(o)
            o = tax[o][4]
        return out

    def level(o):
        return next((LEVEL[tax[a][1]] for a in larger(o) if tax[a][1] in LEVEL), 22)

    unsure, count, added = {}, collections.Counter(), collections.Counter()

    def attach(o):
        """The point for group o. Adds the group, and the ones around it, if the tree does not have them."""
        if o in here:
            return here[o], 0, o
        if o in split:              # not one branch: the branch with most of it, or else where all of it meets
            _, _, meet, best, inside, pure, _ = split[o]
            return (best, 0, o) if inside >= .5 and pure >= .8 else (meet, SPLIT_GROUP, o)
        name, rank, _, _, up = tax[o]
        if rank == 'genus':         # the same genus under another number
            for g in genera.get(name, ()):
                if any(tax[a][1] in ('family', 'order') for a in set(larger(g)) & set(larger(o))):
                    return here[g], 0, g
        if rank not in LEVEL or o in hidden and rank != 'genus':
            return attach(up)
        return add(o), 0, o

    def add(o):
        small = LEVEL.get(tax[o][1], 1)
        p, why, group = attach(tax[o][4])
        if not why and steps(small, level(group)) > (2 if small > 1 else 1):
            why = BROAD_GROUP
        parent.append(p)
        label.append(f'ott{o}')
        v = here[o] = len(parent) - 1
        ranked[o] = tax[o]
        if tax[o][1] == 'genus':
            genera[tax[o][0]].append(o)
        if why:
            unsure[v] = why
        count[tax[o][1]] += 1
        return v

    for o, (name, rank, dna, flag, up) in tax.items():
        if rank != 'species' or o in here or name in names or name.count(' ') != 1 or judge.col.get(name) not in ('living', 'unknown'):
            continue
        if judge(name, dna)[0] != 'living' or judge.pbdb.get(name, ('',))[0] == 'extinct' and not dna:
            continue
        names.add(name)
        v = add(o)
        while v >= n:
            v = parent[v]
        added[tax[ott(label[v])][0] if ott(label[v]) else 'a point without a name'] += 1
    log('living species added', count['species'], 'genera', count['genus'], 'families', count['family'],
        'only a broad group known', sum(1 for x in unsure.values() if x == BROAD_GROUP), 'group is not one branch', sum(1 for x in unsure.values() if x == SPLIT_GROUP))
    log('added to', added.most_common(25))
    living.update(parent=parent, label=label, unsure=unsure)
    save('living', living)
    save('taxonomy', ranked)


if __name__ == '__main__':
    main()
