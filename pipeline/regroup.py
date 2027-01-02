"""Corrects the tree of Open Tree with curated/wrong_group.csv: for living.py. common.read_taxonomy() does the same for its list of groups.

The notes in that table say what is wrong there and how it was found.
"""
import collections

from common import catalogue_number, curated, log, ott
from hang import BROAD_GROUP, SPLIT_GROUP, Hang, home, in_order


class Tree:
    """Points with their parents, while some are taken out and others move."""

    def __init__(self, parent, label):
        self.parent, self.label = list(parent), list(label)
        self.here = {ott(l): v for v, l in enumerate(label) if ott(l)}
        self.out, self.moved = set(), set()
        self.kids = collections.Counter(parent[1:])

    def inside(self, v, a):
        while v > 0 and v != a:
            v = self.parent[v]
        return v == a

    def leave(self, v):
        """v goes away from its parent. A point that held nothing else goes as well."""
        p = self.parent[v]
        self.kids[p] -= 1
        if not self.kids[p] and p > 0:
            self.out.add(p)
            self.here.pop(ott(self.label[p]), None)
            self.leave(p)

    def take_out(self, v):
        self.out.add(v)
        self.here.pop(ott(self.label[v]), None)
        self.leave(v)

    def move(self, v, to):
        if to == self.parent[v]:
            return
        self.kids[to] += 1          # first, so that the new place cannot go while v leaves the old one
        self.leave(v)
        self.parent[v] = to
        self.moved.add(v)

    def add(self, o, to):
        self.parent.append(to)
        self.label.append(f'ott{o}')
        self.kids[to] += 1
        v = self.here[o] = len(self.parent) - 1
        self.moved.add(v)
        return v

    def in_order(self):
        """(parent, label) with parents before children."""
        new, order = in_order(self.parent, self.moved, self.out)
        return [new[self.parent[v]] if v else -1 for v in order], [self.label[v] for v in order]


def regroup(parent, label, tax):
    """Returns the corrected tree (parent, label) and {id of a species or genus that got a place by its group alone: why its exact place is uncertain}."""
    rows, tree = collections.defaultdict(list), Tree(parent, label)
    for r in curated('wrong_group.csv'):
        rows[r['what']].append((r, [int(x) for x in r['ids'].split()]))
    count, unsure, hang = collections.Counter(), {}, Hang(dict(parent=tree.parent, label=tree.label, unsure={}), tax, {}, tax)
    inside = collections.defaultdict(list)
    for v, p in enumerate(parent):
        inside[p].append(v)

    for what in ('twice', 'old', 'extinct'):
        for r, ids in rows[what]:
            for o in ids:
                if o in tree.here:
                    held = [v for v in inside[tree.here[o]] if v not in tree.out and tree.parent[v] == tree.here[o]]
                    for v in held if what == 'twice' else ():           # a genus that is there twice. It goes by itself when the last species has left
                        tree.move(v, tree.here[int(r['genus'])])
                        unsure.update({ott(label[v]): BROAD_GROUP} if ott(label[v]) else {})
                    if o in tree.here:
                        tree.take_out(tree.here[o])
                    count[what] += 1

    leaving = {o for r, ids in rows['species'] for o in ids}
    members = collections.defaultdict(list)          # genus or group -> its species on the tree that stay where they are
    wanted = {int(r['genus']) for r, _ in rows['species'] if r['genus']} | {int(r['around']) for r, _ in rows['species'] + rows['group'] if r['around']}
    for o, v in tree.here.items():
        if o not in leaving and tax[o][1] == 'species':
            a = tax[o][4]
            while a:
                if a in wanted:
                    members[a].append(v)
                a = tax[a][4]

    def point(o):
        """(point of a group, why a place inside it is uncertain). If the group is not one branch, the smallest branch with most of it.
        If nothing of it is on the tree, the group around it."""
        why = BROAD_GROUP
        while o not in tree.here:
            some = [v for v in members.get(o, ()) if v not in tree.out]
            if some:
                return hang.outside(home(tree.parent, some), tax[o][0]), SPLIT_GROUP
            o = tax[o][4]
        return tree.here[o], why

    for r, ids in rows['group']:
        for o in ids:
            if o in tree.here:
                to, why = point(int(r['around']))
                if not tree.inside(tree.here[o], to):
                    tree.move(tree.here[o], to)
                    unsure[o] = why
                    count['group'] += 1
    for r, ids in rows['species']:
        ids = [o for o in ids if o in tree.here]
        g = int(r['genus']) if r['genus'] else catalogue_number(r['catalogue'])
        if not ids:
            continue
        if g in tree.here:
            to, why = tree.here[g], BROAD_GROUP
        elif any(v not in tree.out for v in members.get(g, ())):
            to, why = point(g)
        else:
            around, unsure[g] = point(tax[g][4])
            to, why = tree.add(g, around), BROAD_GROUP
            count['new genus'] += 1
        for o in ids:
            if not tree.inside(tree.here[o], to):
                tree.move(tree.here[o], to)
                unsure[o] = why
                count['species'] += 1
    log('mistakes of Open Tree corrected', dict(count))
    return *tree.in_order(), unsure


def not_again():
    """Ids of what the table takes out of the tree. No later step may put them back, even if a list calls them living species."""
    return {int(o) for r in curated('wrong_group.csv') if r['what'] in ('twice', 'old', 'extinct') for o in r['ids'].split()}


def taken_out():
    """What the table takes out of the tree: (id, id of what stays, the name if it is an old one)."""
    for r in curated('wrong_group.csv'):
        if r['what'] in ('twice', 'old') and r['genus']:
            for o in r['ids'].split():
                yield int(o), int(r['genus']), r['name'] if r['what'] == 'old' else ''
