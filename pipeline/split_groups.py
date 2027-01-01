"""Step 1b. Named groups that are not a single branch in Open Tree (E. coli and the daisy family, for two).

A group can be "split" because a handful of its members sit elsewhere in the tree. For each one this finds the branch
that fits it best, and how well: which share of its members are inside, and which share of the branch are its members.
The website can then lead a search for the group to the right place and say that the match is not exact.

catalogue.py does the same again for the finished list of living species.
"""
import numpy as np

from common import load, log, ott, raw, read_taxonomy, save

SKIP = {'not_otu', 'environmental', 'environmental_inherited', 'was_container', 'hidden', 'hidden_inherited', 'viral', 'hybrid', 'merged', 'inconsistent'}


def find(parent, label, tax):
    """Id of each such group -> (name, rank, point where all of its members meet, the best branch, share of the members in there, share of the branch
    that are members, number of members)."""
    n, skip = len(parent), set()
    with open(raw('ott', 'taxonomy.tsv'), encoding='utf8') as f:
        next(f)
        for line in f:
            c = line.rstrip('\n').split('\t|\t')
            if SKIP & set(c[6].split('\t')[0].split(',')):
                skip.add(int(c[0]))

    # Tree order: tips numbered so that every branch covers one unbroken stretch [first, first + size).
    kids = [0] * n
    size = [0] * n
    for v in range(n - 1, 0, -1):
        if not kids[v]:
            size[v] = 1
        kids[parent[v]] += 1
        size[parent[v]] += size[v]
    first, used = [0] * n, [0] * n
    for v in range(1, n):
        p = parent[v]
        first[v] = first[p] + used[p]
        used[p] += size[v]
    child = [[] for _ in range(n)]
    for v in range(1, n):
        child[parent[v]].append(v)

    here = {ott(l) for l in label}
    tips = [v for v in range(n) if not kids[v]]
    # Members of each absent group: walk up the taxonomy from every tip.
    members = {}
    for v in tips:
        o = tax[ott(label[v])][4] if ott(label[v]) else 0
        while o:
            if o not in here and o not in skip:
                members.setdefault(o, []).append(first[v])
            o = tax[o][4]
    log('absent groups with living members', len(members))
    out = {}
    for o, m in members.items():
        m = np.sort(np.array(m))
        total = len(m)
        inside = lambda v: int(np.searchsorted(m, first[v] + size[v]) - np.searchsorted(m, first[v]))
        v, best = 0, (0, 0, 0, 0)
        mrca = None
        while True:
            k = inside(v)
            if k == total:
                mrca = v
            fit = k / (total + size[v] - k)
            if fit > best[0] or (fit == best[0] and size[v] == size[best[1]]):
                best = (fit, v, k / total, k / size[v])
            if not child[v]:
                break
            w = max(child[v], key=inside)
            if inside(w) * 2 < total or inside(w) == 0:
                break
            v = w
        out[o] = (*tax[o][:2], mrca, best[1], best[2], best[3], total)
    good = sum(1 for x in out.values() if x[6] > 1 and x[4] >= .9 and x[5] >= .9)
    log('groups with two or more members', sum(1 for x in out.values() if x[6] > 1), 'of them at least 90% right in one branch', good)
    for q in ('Asteraceae', 'Escherichia coli', 'Reptilia', 'Primates', 'Homo sapiens', 'Osteichthyes', 'Crustacea', 'Fagaceae', 'Actinopterygii', 'Poaceae'):
        for o, x in out.items():
            if x[0] == q:
                log(q, x)
    return out


def main():
    living = load('open_tree')
    save('open_tree_split', find(living['parent'], living['label'], read_taxonomy(living['same'])))


if __name__ == '__main__':
    main()
