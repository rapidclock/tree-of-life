"""Step 4. Find each Paleobiology Database group in the living tree.

A name alone is not enough: Loricata is a group of crocodile relatives and also a group of armadillos, and hundreds of
fossil genera share their name with a living plant or fly. A match counts only if both databases also agree on a larger
group that contains it, and the smaller the group, the closer that shared larger group has to be.
"""
import collections
import sys

from common import LEVEL, SAME, SMALL, curated, load, log, ott, raw, read_taxonomy, save

# Sharing only one of these says next to nothing.
BROAD = {'cellular organisms', 'life', 'Eukaryota', 'Metazoa', 'Eumetazoa', 'Bilateria', 'Archaeplastida', 'Chloroplastida', 'Protostomia', 'Deuterostomia',
         'Opisthokonta', 'Triploblastica', 'Nephrozoa', 'Spiralia', 'Lophotrochozoa', 'Ecdysozoa', 'Streptophyta', 'SAR', 'ParaHoxozoa', 'Holozoa'}

class Tree:
    """The living tree with quick "is x inside y" and "where do these meet" answers."""

    def __init__(self, parent):
        n = len(parent)
        self.parent, self.size, self.first, self.depth = parent, [1] * n, [0] * n, [0] * n
        for v in range(n - 1, 0, -1):
            self.size[parent[v]] += self.size[v]
        used = [1] * n
        for v in range(1, n):
            p = parent[v]
            self.first[v] = self.first[p] + used[p]
            used[p] += self.size[v]
            self.depth[v] = self.depth[p] + 1

    def inside(self, v, a):
        return self.first[a] <= self.first[v] < self.first[a] + self.size[a]

    def meet(self, a, b):
        while not self.inside(b, a):
            a = self.parent[a]
        return a


def species(label, tax):
    """Scientific name of a living species or subspecies -> its point."""
    out = {}
    for v, l in enumerate(label):
        if ott(l) and tax[ott(l)][1] in ('species', 'subspecies'):
            out.setdefault(tax[ott(l)][0], v)
    return out


class Groups:
    """Paleobiology Database groups, with corrections from curated/fossil_groups.csv already applied."""

    def __init__(self, groups):
        self.g = {t: list(x) for t, x in groups.items()}
        by_name = collections.defaultdict(list)
        for t, x in self.g.items():
            by_name[x[0]].append(t)
        self.by_name = by_name
        self.fixed, self.joined, self.stem = {}, {}, {}
        for r in curated('fossil_groups.csv'):
            name, _, no = r['group'].partition(' #')
            t = [t for t in by_name[name] if self.name(self.g[t][2]) == r['was_in'] and no in ('', str(t))]
            if len(t) != 1:
                sys.exit(f"fossil_groups.csv: {len(t)} groups called {r['group']} in {r['was_in']}")
            t, to = t[0], r['belongs_in']
            self.fixed[t] = r
            if to.startswith('stem of '):       # on the line that leads to a living group
                self.stem[t] = to[8:]
            elif to.startswith('= '):           # two names for one group
                self.joined[t] = self.one(to[2:], t)
            else:
                self.g[t][2] = self.one(to, t)
        for t, x in self.g.items():
            x[2] = self.real(x[2])
        for t in self.fixed:
            if len(self.above(t)) >= 150:
                sys.exit(f"fossil_groups.csv: {self.fixed[t]['group']} is now inside itself")
        self.kids = collections.defaultdict(list)
        for t, x in self.g.items():
            if t not in self.joined:
                self.kids[x[2]].append(t)

    def one(self, name, but=0):
        name, _, no = name.partition(' #')
        if no:
            if self.name(int(no)) != name:
                sys.exit(f'curated: group {no} is not called {name}')
            return int(no)
        t = [t for t in self.by_name[name] if t != but]
        if len(t) > 1:       # prefer the one that holds more
            t.sort(key=lambda t: -sum(1 for x in self.g.values() if x[2] == t))
        if not t:
            sys.exit(f'fossil_groups.csv: no group called {name}')
        return t[0]

    def real(self, t):
        """The group to use for t, when the database holds it under two names."""
        while t in self.joined:
            t = self.joined[t]
        return t

    def name(self, t):
        return self.g[t][0] if t in self.g else ''

    def above(self, t):
        out = []
        t = self.g[t][2] if t in self.g else 0
        while t in self.g and len(out) < 150:
            out.append(t)
            t = self.g[t][2]
        return out

    def level(self, t):
        for a in [t] + self.above(t):
            if self.g[a][1] in LEVEL:
                return LEVEL[self.g[a][1]]
        return 22


KINGDOMS = {'Metazoa', 'Archaeplastida', 'Fungi'}
PROTISTS = {'Chromista', 'Rhizaria', 'Foraminifera', 'Radiolaria', 'Protozoa', 'Chromalveolata', 'Bacteria', 'Bacillariophyta'}


def filled(parent, label, tax):
    """For each point of the living tree: is there a genus or a species in it? Open Tree has names of groups with nothing inside, such as
    Ginkgoopsida beside the ginkgo, or the extinct family Sphagesauridae far from the crocodiles. They do not tell where fossils belong."""
    holds = [False] * len(label)
    for v in range(len(label) - 1, -1, -1):
        o = ott(label[v])
        if not o or tax[o][1] in SMALL:
            holds[v] = True
        if holds[v] and parent[v] >= 0:
            holds[parent[v]] = True
    return holds


def main():
    living, fossils = load('living'), load('fossils')
    label = living['label']
    tree, groups = Tree(living['parent']), Groups(fossils['groups'])
    tax = read_taxonomy(living['same'])
    tax.update(load('taxonomy'))         # with the ranks that living.py filled in
    split = load('split_groups')
    here, named, hollow = {}, collections.defaultdict(list), set()
    holds = filled(living['parent'], label, tax)
    for v, l in enumerate(label):
        o = ott(l)
        if o and holds[v]:
            here[o] = v
            named[tax[o][0]].append((v, 0, o))
        elif o:
            hollow.add(tax[o][0])
    
    def place(o):
        """The point of a group, and how: 0 the point itself, 1 the branch with most of its members, 2 where all members meet."""
        if o in here:
            return here[o], 0
        _, _, meet, main_branch, inside, pure, _ = split[o]
        return (main_branch, 1) if inside >= .5 and pure >= .8 else (meet, 2)

    for o, x in split.items():
        named[x[0]].append(place(o) + (o,))
    older = collections.defaultdict(set)
    with open(raw('ott', 'synonyms.tsv'), encoding='utf8') as f:
        for line in f:
            c = line.split('\t|\t')
            if c[1].isdigit() and (int(c[1]) in here or int(c[1]) in split):
                older[c[0]].add(int(c[1]))
    log('names ready')

    lineage_cache = {}

    def taxonomy_names(o):
        out = []
        while o:
            if o in lineage_cache:
                return lineage_cache[o] | set(out)
            out.append(tax[o][0])
            o = tax[o][4]
        return set(out)

    def living_names(v, o):
        out = taxonomy_names(o)
        while v >= 0:
            if label[v].startswith('ott'):
                out.add(tax[ott(label[v])][0])
            v = tree.parent[v]
        return out

    order, stack = [], [groups.one('Life')]
    while stack:
        t = stack.pop()
        order.append(t)
        stack += groups.kids[t]
    found, count, other = {}, collections.Counter(), []
    # Phyla that both databases have. Two things with one name in different phyla are not the same thing.
    phyla = {x[0] for x in tax.values() if x[1] == 'phylum'} & {SAME.get(x[0], x[0]) for x in groups.g.values() if x[1] == 'phylum'}
    for t in order:
        name, rank, _, extant, _ = groups.g[t]
        name = SAME.get(name, name)
        options = list(named.get(name, ()))
        known = {x[2] for x in options}
        options += [place(o) + (o,) for o in older.get(name, ()) if o not in known and name not in hollow]
        if name in BROAD:
            options = [x for x in options if tax[x[2]][1] not in SMALL]
            if options:
                found[t] = max(options, key=lambda x: tree.size[x[0]])
            continue
        small = rank in ('genus', 'subgenus')
        options = [x for x in options if (tax[x[2]][1] in SMALL) == small]
        if not options:
            count['no such name in the living tree'] += 1
            continue
        above = groups.above(t)
        mapped = next((found[a][0] for a in above if a in found), 0)
        me = groups.level(t)
        good = []
        wide = {SAME.get(groups.g[a][0], groups.g[a][0]) for a in [t] + above}
        for v, how, o in options:
            theirs = living_names(v, o)
            if KINGDOMS & wide != KINGDOMS & theirs and (KINGDOMS & wide or PROTISTS & wide):
                count['same name, other kingdom'] += 1        # Protaspidae: jawless fish here, single-celled life there
                continue
            if phyla & wide and phyla & theirs and not phyla & wide & theirs and me < 15:
                count['same name, other phylum'] += 1         # Aulocystidae: corals here, sponges there
                other.append((name, rank, sorted(phyla & wide), sorted(phyla & theirs)))
                continue
            for i, a in enumerate(above):
                n = SAME.get(groups.g[a][0], groups.g[a][0])
                if n in theirs and n not in BROAD:
                    lv = min(groups.level(a), 18)       # Amoebozoa has no rank and nothing ranked around it: count it as a phylum
                    exact = tax[o][0] == name
                    limit = (15 if exact and extant != 'extinct' else 8) if small else 15 if me <= 8 else 18
                    if lv <= limit:
                        good.append((i, not tree.inside(v, mapped), how, v, o))
                    break
            else:
                if me >= 17 and tax[o][1] in ('phylum', 'kingdom', 'domain', 'superphylum', 'subphylum', 'no rank', 'subkingdom', 'class'):
                    good.append((99, not tree.inside(v, mapped), how, v, o))
        # A family or larger group for which the fossil database names no larger group. Such names are used only once.
        if not good and not above and not small and me >= 7 and len(options) == 1 and tax[options[0][2]][0] == name:
            good.append((99, False, options[0][1], options[0][0], options[0][2]))
        if any(tax[x[4]][0] == name for x in good):      # Canis itself, not another genus that was once called Canis
            good = [x for x in good if tax[x[4]][0] == name]
        if good:
            i, outside, how, v, o = min(good)
            found[t] = (v, how, o)
            count['matched, but elsewhere than its larger group' if outside else 'matched'] += 1
        else:
            count['same name, different organism'] += 1
    log('groups', dict(count))
    save('match', dict(found=found, order=order, other=other))


if __name__ == '__main__':
    main()
