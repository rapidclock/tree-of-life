"""Step 1c. Living groups that Open Tree knows but leaves out of its tree for technical reasons.

Turret snails and their relatives, for one: about 1,000 species that are missing because a larger group they were filed
under is marked "hidden". A species is added if the Catalogue of Life confirms it. Its genus, family and so on
come with it, and hang from the smallest group around them that the tree does have.
"""
import collections

import pandas as pd

import status
from common import LEVEL, curated, load, log, ott, raw, read_taxonomy, save
from hang import BROAD_GROUP, SPLIT_GROUP, Hang
from regroup import not_again
from status import plain


def main():
    living, split, ranked = load('open_tree'), load('open_tree_split'), load('taxonomy')
    tax = read_taxonomy(living['same'])
    hang, n = Hang(living, ranked, split, tax), len(living['label'])
    parent, label, here = hang.parent, hang.label, hang.here
    judge = status.Judge(status.pbdb_species(pd.read_csv(raw('pbdb_taxa.csv'), low_memory=False)))
    hidden = set()
    with open(raw('ott', 'taxonomy.tsv'), encoding='utf8') as f:
        next(f)
        for line in f:
            c = line.rstrip('\n').split('\t|\t')
            if {'hidden', 'was_container', 'not_otu', 'incertae_sedis'} & set(c[6].split('\t')[0].split(',')):
                hidden.add(int(c[0]))

    names = {plain(tax[o][0]) for o in here} | {plain(x) for old in living['also'].values() for x in old}
    names |= {r['name'] for r in curated('fossil_types.csv')}           # fossils in museums: living.py has taken them out, even if a list calls them living
    for o in here:                      # the tree has some species only as subspecies or strains
        while o and tax[o][1] not in ('species', 'genus', 'family'):
            o = tax[o][4]
        if o:
            names.add(plain(tax[o][0]))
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

    def attach(o):
        """(point, why a place inside it is uncertain) for group o. Adds the group, and the ones around it, if the tree does not have them."""
        if o in here or o in split:
            return hang.group(o)
        name, rank, _, _, up = tax[o]
        if rank == 'genus':         # the same genus under another number
            for g in genera.get(name, ()):
                if any(tax[a][1] in ('family', 'order') for a in set(larger(g)) & set(larger(o))):
                    return here[g], BROAD_GROUP
        if rank not in LEVEL or o in hidden and rank != 'genus':
            return attach(up)
        return add(o), BROAD_GROUP

    def add(o):
        v = hang.add(o, tax[o], *attach(tax[o][4]))          # only its group is known, not the exact place inside it
        if tax[o][1] == 'genus':
            genera[tax[o][0]].append(o)
        return v

    added, out = collections.Counter(), not_again() | living['same'].keys()
    for o, (name, rank, dna, flag, up) in tax.items():
        if rank != 'species' or o in here or o in out or plain(name) in names or name.count(' ') != 1 or judge.col.get(name) not in ('living', 'unknown'):
            continue
        word, why = judge(name, dna)
        if word != 'living' and why != 'IUCN':          # what the Red List calls extinct died out lately
            continue
        names.add(plain(name))
        v = add(o)
        if word != 'living':
            living['gone'][v] = name, why
        while v >= n and label[v]:
            v = parent[v]
        added[tax[ott(label[v])][0] if ott(label[v]) else 'a point without a name'] += 1
    why = collections.Counter(hang.unsure.values())
    log('living species added', hang.count['species'], 'genera', hang.count['genus'], 'families', hang.count['family'], 'new points around a genus or species', len(hang.wrapped),
        'so far only the group is known', why[BROAD_GROUP], 'group is not one branch', why[SPLIT_GROUP])
    log('added to', added.most_common(25))
    save('completed', living)
    save('taxonomy', ranked)


if __name__ == '__main__':
    main()
