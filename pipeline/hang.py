"""Hangs species and groups from the tree when only their group is known: for regroup.py, complete.py and catalogue.py.

A group can be on the tree as one point, or scattered (see split_groups.py). If most of a scattered family is inside one of its genera, or is one of its
species, then other members do not belong into that genus or species. A new point around it holds both.
"""
import collections

from common import LEVEL, SMALL, ott

BROAD_GROUP, SPLIT_GROUP = 1, 3          # why a place is uncertain, as in place.py
LOW = SMALL - {'section'}                # a section is a small group of plants, or a very large one of animals


def in_order(parent, moved=(), out=()):
    """Numbers the points again, so that parents come before their children. Only what has moved gets another place in the order.
    Returns the new number of each point, -1 if it is out or inside something that is out, and the old numbers in the new order."""
    n = len(parent)
    loose, gone, depth = [False] * n, [False] * n, {}
    for v in range(n):          # what has not moved comes after its parent already
        p = parent[v]
        loose[v] = v in moved or p > v or v > 0 and loose[p]

    def level(v):
        way = []
        while loose[v] and v not in depth:
            way.append(v)
            v = parent[v]
        d = depth.get(v, 0)
        for u in reversed(way):
            d += 1
            depth[u] = d
        return d
    new, order = [-1] * n, []
    for v in [v for v in range(n) if not loose[v]] + sorted((v for v in range(n) if loose[v]), key=lambda v: (level(v), v)):
        gone[v] = v in out or v > 0 and gone[parent[v]]
        if not gone[v]:
            new[v] = len(order)
            order.append(v)
    return new, order


def home(parent, points):
    """The smallest branch with at least 80% of some points: a few can be elsewhere by mistake."""
    if len(points) > 4000:
        points = points[::len(points) // 4000]
    count = collections.Counter()
    for v in points:
        while v > 0:
            v = parent[v]
            count[v] += 1
    best = [v for v, k in count.items() if k >= .8 * len(points)]       # these lie on one line, one inside the other
    around = {parent[v] for v in best}
    return next(v for v in best if v not in around)


class Hang:
    def __init__(self, living, ranked, split, tax):
        self.parent, self.label, self.ranked, self.split, self.tax = living['parent'], living['label'], ranked, split, tax
        self.here = {ott(l): v for v, l in enumerate(self.label) if ott(l)}
        self.unsure, self.wrapped = living['unsure'], living.setdefault('wrapped', {})       # wrapped: a genus or species -> the new point around it
        self.count = collections.Counter()
        # Open Tree calls a few very large groups a genus, such as Epimorpha, with half of the centipedes.
        self.wide = set()
        for o, v in self.here.items():
            if LEVEL.get(self.rank(o), 0) > LEVEL['genus']:
                v = self.parent[v]
                while v > 0 and v not in self.wide:
                    self.wide.add(v)
                    v = self.parent[v]

    def rank(self, o):
        return (self.ranked.get(o) or self.tax[o])[1]

    def is_low(self, o):
        """Is it a genus, a species or something in between?"""
        return self.rank(o) in LOW and self.here.get(o) not in self.wide

    def below(self, v, a):
        """Is v inside a, or a itself?"""
        while v > 0 and v != a:
            v = self.parent[v]
        return v == a

    def top(self, v, but=''):
        """The largest genus or species that v is in, or v itself, other than the genus with a certain name. 0 if there is none."""
        out = 0
        while v > 0:
            o = ott(self.label[v])
            if o and self.is_low(o) and self.ranked[o][0] != but:
                out = v
            v = self.parent[v]
        return out

    def outside(self, v, but=''):
        """v, or the point that this genus or species hangs from."""
        top = self.top(v, but)
        return self.parent[top] if top else v

    def wrap(self, v):
        """A new point between v and the one that it hangs from."""
        if v not in self.wrapped:
            self.parent.append(self.parent[v])
            self.label.append('')
            self.parent[v] = self.wrapped[v] = len(self.parent) - 1
        return self.wrapped[v]

    def add(self, o, row, point, why):
        self.ranked[o] = row
        self.parent.append(point)
        self.label.append(f'ott{o}')
        v = self.here[o] = len(self.parent) - 1
        self.unsure[v] = why
        self.count[row[1]] += 1
        return v

    def rename(self, v, o, row, place=None):
        """From now on point v is called by another name, which can have another id. place: (point, why it is uncertain), if it moves as well."""
        del self.here[ott(self.label[v])]
        self.label[v], self.ranked[o], self.here[o] = f'ott{o}', row, v
        if place:
            self.parent[v], self.unsure[v] = place

    def inside(self, o, a):
        """Does the taxonomy list o in group a?"""
        while o and o != a:
            o = (self.ranked.get(o) or self.tax[o])[4]
        return o == a

    def group(self, o):
        """(point, why a place inside it is uncertain) for a group that the tree has, as one point or scattered. None if it has neither."""
        if o in self.here:
            return self.here[o], BROAD_GROUP
        if o not in self.split:
            return None
        name, _, meet, best, inside, pure, _ = self.split[o]
        v, around = best if inside >= (.5 if pure >= .8 else .8) else meet, self.around(o)
        # A single member elsewhere can make a genus "meet" at the root of its order. Then the family around it says more.
        if around and around[0] != v and self.below(around[0], v):
            return around[0], SPLIT_GROUP
        top = self.top(v, name)
        if top:         # a genus or species is most of this group, or it only has a part of it by chance
            v = self.wrap(top) if self.inside(ott(self.label[top]), o) else self.parent[top]
        return v, SPLIT_GROUP

    def around(self, o):
        """The same for the smallest group around o that is larger than a genus, with its id."""
        o = self.tax[o][4]
        while o:
            found = None if self.is_low(o) else self.group(o)
            if found:
                return *found, o
            o = self.tax[o][4]
        return None

    def smaller(self, a, b):
        """Of two places for one group the one that says more. The first one, if neither is inside the other."""
        return b if not a or b and a[0] != b[0] and self.below(b[0], a[0]) else a

    def named(self, v):
        """The smallest named group at or around a point."""
        while v > 0 and not ott(self.label[v]):
            v = self.parent[v]
        return ott(self.label[v])
