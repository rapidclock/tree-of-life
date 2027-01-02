"""Step 7. Build the finished tree: extinct species in place, single-child chains joined, points numbered.

Two rules decide where a fossil goes on the line it belongs to:
1. A fossil that is older than the last shared ancestor of a living group cannot be inside that group. It goes on the
   line that leads to the group.
2. If it is even older than the split that line comes from, the fossil or its placement must be off. It moves back to the
   first line that is old enough, and is marked as uncertain.
"""
import collections
import itertools
import math
import sys

import match
from common import LEVEL, SAME, curated, load, log, ott, save
from graft import is_uncertain

# Why a placement is uncertain
KNOWN, BROAD_GROUP, MOVED_BACK, SPLIT_GROUP = 0, 1, 2, 3


def group_names(groups, spot, step, living_names, split):
    """The groups of the Paleobiology Database that can name a point: (living point, step on its line) -> groups, the best name first. A name that
    belongs to a living group is not used again. If the members of that group are not on one branch, the name fits only the branch with most of them."""
    main_branch = {name: main for name, _, _, main, _, _, members in split.values() if members > 1}
    out = collections.defaultdict(list)
    for t, v in spot.items():
        name = groups.g[t][0]
        if SAME.get(name, name) not in living_names and main_branch.get(name, v) == v:
            out[v, step[t]].append(t)
    for some in out.values():
        some.sort(key=lambda t: (groups.g[t][1] not in LEVEL, t))
    return out


def only_a_part(groups, found, spot, parent):
    """Groups whose name would stand at a small part of them. The database lists few living members of some groups, so their point holds only those:
    Passeres, the songbirds, would stand at the cotingas, and Lacertilia, the lizards, at a single tegu. At least two thirds of the living species
    that the database puts in a group have to be inside its point. One part of more than ten may be a wrong match, such as the Pteridophyta among the
    ferns, because in the living tree this name stands for all plants with vessels."""
    tree = match.Tree(parent)
    tip = [1] * len(parent)                                         # in the order of the tree
    for p in parent[1:]:
        tip[tree.first[p]] = 0
    before = [0, *itertools.accumulate(tip)]
    size = lambda v: before[tree.first[v] + tree.size[v]] - before[tree.first[v]]
    parts = collections.defaultdict(list)
    for t, (v, _, _) in found.items():
        for a in {t, *groups.above(t)} & spot.keys():
            parts[a].append(v)
    out = set()
    for t, some in parts.items():
        v, every, inside, end = spot[t], 0, 0, -1
        for u in sorted(some, key=lambda u: (tree.first[u], -tree.size[u])):
            if tree.first[u] >= end:                                # not inside another part
                end = tree.first[u] + tree.size[u]
                every += size(u)
                inside += size(u) if tree.inside(u, v) else size(v) if tree.inside(v, u) else 0
        odd = sum(not tree.inside(u, v) for u in some)
        if inside * 3 < every * 2 and not (odd == 1 and len(some) > 10):
            out.add(t)
    return out


class Points:
    """The growing tree. source: ('ott', id), ('pbdb', id) or None for a point without a name."""

    def __init__(self):
        self.parent, self.source, self.date, self.uncertain, self.line, self.living = [], [], [], [], [], []

    def add(self, parent, source=None, date=None, uncertain=0, line=False, living=-1):
        self.parent.append(parent)
        self.source.append(source)
        self.date.append(date)              # (age, kind) of the split
        self.uncertain.append(uncertain)
        self.line.append(line)              # a point on the line that leads to a living group
        self.living.append(living)          # its number in the living tree
        return len(self.parent) - 1


def main():
    living, fossils, g, s = load('living'), load('fossils'), load('graft'), load('settled')
    label, parent, tax = living['label'], living['parent'], load('taxonomy')
    n = len(parent)
    groups = match.Groups(fossils['groups'])
    age, kind, above, oldest = s['age'], s['kind'], s['above'], s['oldest']

    # Dated split that a point lies below.
    dated_above = [0] * n
    for v in range(1, n):
        p = parent[v]
        dated_above[v] = p if p in age or p == 0 else dated_above[p]

    leaves = {}

    def members(what, t):
        """All species and genera in a hanging part, with the age of their oldest fossil."""
        if what != 'group':
            return [(fossils[what][t][4], what, t)]
        if t not in leaves:
            leaves[t] = [x for w, c, _ in g['kids'].get(t, ()) for x in members(w, c)]
        return leaves[t]

    # Settle every hanging part on a line: (living point, step on its line) -> things. Step 0 is the point itself, 0.5 is
    # the line just above it, then come the wider extinct groups, one step each.
    on = collections.defaultdict(list)
    count, detached = collections.Counter(), set()

    def too_old(first, u):
        return first > age.get(dated_above[u], math.inf)

    def settle(what, t, p, v, step, first):
        # A group with a few living members can be scattered in the living tree. That says little if nearly all of it is extinct.
        scattered = what == 'group' and t in g['note'] and g['weight'][t] * 20 > s['count'][t]
        unsure = SPLIT_GROUP if scattered else BROAD_GROUP if p and is_uncertain(groups, t, p) else KNOWN
        if step == 0 and age.get(v, math.inf) < first:
            step = .5
        if too_old(first, v) and (step > 0 or v not in age):
            while v and too_old(first, v):
                v = dated_above[v]
            step, unsure = .5, MOVED_BACK
        count[unsure] += 1
        on[v, step].append((what, t, p, unsure))

    for (v, step), things in g['top'].items():
        for what, t, p in things:
            first = oldest[t] if what == 'group' else fossils[what][t][4]
            if what == 'group' and too_old(first, v):
                # If only a few members are too old, those are the doubtful ones. The rest of the group stays.
                every = members(what, t)
                old = [x for x in every if too_old(x[0], v)]
                if len(old) <= max(.2 * len(every), 2 if len(every) >= 6 else 0):
                    for a, w, c in old:
                        detached.add((w, c))
                        settle(w, c, 0, v, step, a)
                    first = max(x[0] for x in every if not too_old(x[0], v))
            settle(what, t, p, v, step, first)
    log('hanging parts', sum(count.values()), 'known place', count[KNOWN], 'only a broad group known', count[BROAD_GROUP],
        'older than its group, moved back', count[MOVED_BACK], 'of them single members', len(detached), 'group is not one branch', count[SPLIT_GROUP])

    by_hand = {int(r['id']): r for r in curated('group_names.csv')}
    for t, r in by_hand.items():
        if t not in groups.g or groups.g[t][0] != r['name']:
            sys.exit(f"group_names.csv: group {t} is not {r['name']}")
    use = {what: {t for t, r in by_hand.items() if r['use'] == what} for what in ('yes', 'no')}
    partial = only_a_part(groups, load('match')['found'], g['spot'], parent)
    spot = {t: v for t, v in g['spot'].items() if t not in use['no'] and (t in use['yes'] or t not in partial)}
    chain_name = group_names(groups, spot, g['step'], {tax[ott(l)][0] for l in label if ott(l)}, load('split_groups'))
    lines = collections.defaultdict(list)
    for v, st in on:
        if st > 0:
            lines[v].append(st)
    tree = Points()
    at = [0] * n
    names_here = collections.defaultdict(set)          # names already used on the way

    def hang(p, things):
        stack = [(p, x) for x in things]
        while stack:
            p, (what, t, up, unsure) = stack.pop()
            if what == 'group':
                q = tree.add(p, ('pbdb', t), uncertain=unsure)
                stack += [(q, (w, c, pp, BROAD_GROUP if is_uncertain(groups, c, pp) else KNOWN)) for w, c, pp in g['kids'].get(t, ())
                          if (w, c) not in detached and (w != 'group' or any((x[1], x[2]) not in detached for x in members(w, c)))]
            else:
                tree.add(p, ('pbdb', t), uncertain=unsure)

    for v in range(n):
        p = at[parent[v]] if v else -1
        for st in sorted(lines.get(v, ()), reverse=True):
            here = chain_name.get((v, st))
            if p < 0:                   # nothing can sit above the root
                on[v, 0] += on.pop((v, st))
                continue
            p = tree.add(p, ('pbdb', here[0]) if here else None, line=True)
            hang(p, on[v, st])
        o = ott(label[v])
        named = ('ott', o) if o else next((('pbdb', t) for t in chain_name.get((v, 0), ()) if t in use['yes']), None)
        at[v] = tree.add(p, named, (age[v], kind[v]) if v in age else None,
                         uncertain=living['unsure'].get(v, KNOWN), living=v)
        if (v, 0) in on:
            hang(at[v], on[v, 0])
    log('points before joining chains', len(tree.parent))
    for t in use['yes'] - {x[1] for x in tree.source if x and x[0] == 'pbdb' and x[1] in groups.g}:
        log('group_names.csv: this name is not on the tree', t, by_hand[t]['name'])

    # Join chains: a point with a single branch becomes one point with that branch. Its name is kept as a second name.
    m = len(tree.parent)
    kids = [0] * m
    for v in range(1, m):
        kids[tree.parent[v]] += 1
    target = list(range(m))
    only = [0] * m
    for v in range(1, m):
        only[tree.parent[v]] = v
    for v in range(m - 1, -1, -1):
        if kids[v] == 1 and v:
            target[v] = target[only[v]]
    also = collections.defaultdict(list)
    for v in range(m):
        if target[v] != v and tree.source[v]:
            also[target[v]].append(tree.source[v])
            tree.uncertain[target[v]] = tree.uncertain[target[v]] or tree.uncertain[v]
    new, keep = [-1] * m, []
    for v in range(m):
        if target[v] == v:
            new[v] = len(keep)
            keep.append(v)
    up = []
    for v in keep:
        u = tree.parent[v]
        while u > 0 and target[u] != u:
            u = tree.parent[u]
        up.append(new[u] if u >= 0 else -1)
    out = dict(parent=up, source=[tree.source[v] for v in keep], date=[tree.date[v] for v in keep], uncertain=bytes(tree.uncertain[v] for v in keep),
               line=bytes(tree.line[v] for v in keep), living=[tree.living[v] for v in keep], also={new[v]: x for v, x in also.items()})
    k2 = [0] * len(keep)
    for p in up[1:]:
        k2[p] += 1
    where = {}                      # living point -> finished point
    for v in range(m):
        if tree.living[v] >= 0:
            where[tree.living[v]] = new[target[v]]
    out['where'] = where
    save('placed', out)
    log('points', len(keep), 'tips', sum(1 for x in k2 if not x), 'splits', sum(1 for x in k2 if x), 'dated', sum(1 for x in out['date'] if x))


if __name__ == '__main__':
    main()
