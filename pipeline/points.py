"""The finished tree as the facts need it: every named point, its names, and the groups around it."""
import os
from bisect import bisect_right
from functools import cached_property

from common import WORK

# Ranks at or below the genus. Two genera in different kingdoms can have the same name, so these prove nothing.
LOW = {'species', 'subspecies', 'variety', 'forma', 'genus', 'subgenus', 'section', 'subsection', 'species group', 'species subgroup', 'strain or sample'}
PLAIN = {'species', 'subspecies', 'variety', 'forma', 'strain or sample', '', 'unranked clade'}


# Hybrids are written with ×, with x or without a sign, depending on the list.
plain = lambda name: name.replace('× ', '').replace('×', '').replace(' x ', ' ')


class Points:
    """Lists in the order of the numbers, so that a group's members follow it directly."""

    def __init__(self):
        with open(os.path.join(WORK, 'points.tsv'), encoding='utf8') as f:
            rows = sorted((line.rstrip('\n').split('\t') for line in f), key=lambda c: int(c[0]))
        self.number = [int(c[0]) for c in rows]
        place = {n: i for i, n in enumerate(self.number)}
        self.up = [place.get(int(c[1]), -1) for c in rows]
        self.file = [int(c[2]) for c in rows]
        self.row = [int(c[3]) for c in rows]
        self.rank = [c[4] for c in rows]
        self.tips = [int(c[5]) for c in rows]
        self.gone = [int(c[6]) for c in rows]
        self.tip = [c[7] == '1' for c in rows]
        self.fame = [int(c[8]) for c in rows]
        self.id = [c[9] for c in rows]
        self.name = [c[10] for c in rows]
        self.page = [c[11] for c in rows]
        self.older = [c[12].split(';') if c[12] else [] for c in rows]
        self.also = [[x.rsplit('|', 1) for x in c[13].split(';')] if c[13] else [] for c in rows]
        self.nearly = [[x.rsplit('|', 1) for x in c[14].split(';')] if c[14] else [] for c in rows]
        self.last = [int(c[0]) + int(c[15]) - 1 for c in rows]
        self.common = [c[16] for c in rows]
        self.count = len(rows)
        self.groups = {}
        for i in range(self.count):
            if not self.tip[i] or self.also[i]:
                for name, rank in self.titles(i):
                    self.groups.setdefault(name, []).append((i, rank))
        self.species = None

    def titles(self, i):
        """Every group that this point stands for, with its rank."""
        own = [(self.name[i], self.rank[i])] if self.name[i] else []
        return own + self.also[i] + self.nearly[i]

    def names(self, i):
        """A branch without a name of its own can be nearly a group, such as the oaks. Then it goes by the name of that group."""
        return [self.name[i], *self.older[i], *(n for n, _ in self.also[i])] if self.name[i] else [n for n, _ in self.nearly[i][:1]]

    def around(self, i):
        """The named groups around a point, from small to large, above the genus."""
        q = i
        while q >= 0:
            for name, rank in self.titles(q):
                if rank not in LOW:
                    yield name, rank
            q = self.up[q]

    @cached_property
    def wide(self):
        """Groups without a rank that hold a whole phylum, such as the Bilateria."""
        seen, out = set(), set()
        for i in range(self.count):
            if any(rank == 'phylum' for _, rank in self.titles(i)):
                q = self.up[i]
                while q >= 0 and q not in seen:
                    seen.add(q)
                    out.update(name for name, rank in self.titles(q) if rank in ('', 'unranked clade'))
                    q = self.up[q]
        return out

    def within(self, name, rank):
        """The part of the tree that belongs to a named group, as two positions in these lists."""
        found = [i for i, r in self.groups[name] if r == rank]
        if len(found) != 1:
            raise ValueError(f'{len(found)} groups are called {name} ({rank})')
        return found[0], bisect_right(self.number, self.last[found[0]])

    def index(self):
        """Name of a species or subspecies -> (points with this name, points that once had it)."""
        if self.species is None:
            self.species = {}
            for i in range(self.count):
                if self.rank[i] in PLAIN and ' ' in self.name[i]:
                    self.species.setdefault(plain(self.name[i]), (set(), set()))[0].add(i)
                for name, rank in self.also[i]:
                    if rank == 'species':
                        self.species.setdefault(plain(name), (set(), set()))[0].add(i)
                for name in self.older[i]:
                    if ' ' in name:
                        self.species.setdefault(plain(name), (set(), set()))[1].add(i)
        return self.species

    def find(self, name, inside):
        """The one point with this name inside the given parts of the tree, else the one that once had it, else None."""
        if not isinstance(name, str):                   # an empty field
            return None, 'none'
        now, before = self.index().get(plain(name), ((), ()))
        for points, how in ((now, 'now'), (before, 'before')):
            hits = [i for i in points if any(a <= i < b for a, b in inside)]
            if len(hits) == 1:
                return hits[0], how
            if hits:
                return None, 'several'
        return None, 'none'
