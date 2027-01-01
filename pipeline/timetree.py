"""TimeTree's dates for the tree in site/data, packed for the private part of the website.

    node export.mjs ../.cache/work/public
    python timetree.py <TimeTree file, Newick> <folder outside this repository> [--calculated <table>] [--left-out <table>]

TimeTree's data must not be shared with the public, so this repository holds the script but never what goes in or what comes out. The result is one
file, which the owner of the website uploads to the database behind the sign-in. MEMBERS.md describes it.

--calculated: ages by Duke and others 2026 that lean on TimeTree's tree of 2015, as duke.py saves them. They are as private as TimeTree itself.
--left-out: doubtful dates of published studies that the public data leaves out, as dates.py saves them. TimeTree repeats some of them.

TimeTree's file can have a note in brackets behind each split, with the number of studies and an interval. Without notes the script works too. A date
with no study behind it counts for as little as an evened-out one.

How a date finds its split: the species of both trees are linked by name. A split of TimeTree belongs to a split of this tree if both have the same
members, counted over the species that are in both trees. A few names stand for two organisms (Huttonia is a spider and an alga), and now and then
the trees disagree about a single species, so up to 5% of the members may differ, as long as the split itself is still between the others. Some
species hang from their genus only because nobody knows their place in there. They are members of the genus, but do not count inside its branches.

Which date the map uses: dates checked by hand, then TimeTree, then the studies in the public data, then TimeTree's evened-out dates (see below), then
calculated ones. Each is used only where it fits, so that no split is older than the split it came from or younger than a fossil on its branches.
"""
import argparse
import bisect
import collections
import csv
import gzip
import hashlib
import json
import os
import re
import sys

import numpy as np

from common import REPO, WORK, log, raw
from layout import EXTINCT, positions, stored
from settle import best_set

NONE, KEY, PUBLISHED, CALCULATED, TIMETREE, SAME = range(6)     # the date that the map uses. SAME: the one in the public files
USED, KEY_WINS, FOSSIL, ORDER = range(4)                        # why the map does not use TimeTree's date
ALIKE = .95
BELOW_SPECIES = {'subspecies', 'variety', 'varietas', 'forma', 'infraspecificname', 'no rank - terminal'}
FORMAT = 1


# ---------- the two trees ----------

class Public:
    """The finished tree, from export.mjs. A point is its number, so everything inside a point directly follows it."""

    def __init__(self, folder):
        with open(os.path.join(folder, 'about.json')) as f:
            self.about = json.load(f)
        types = {'Int32Array': 'i4', 'Uint32Array': 'u4', 'Uint16Array': 'u2', 'Uint8Array': 'u1', 'Float64Array': 'f8'}
        for file in os.listdir(folder):
            name, _, kind = file.partition('.')
            if kind in types:
                setattr(self, name, np.fromfile(os.path.join(folder, file), types[kind]))
        self.n = len(self.parent)
        self.size = sizes(self.parent)
        self.names = []                             # (number, name, former names, other names of the same point)
        with open(os.path.join(folder, 'names.tsv'), encoding='utf8') as f:
            for line in f:
                number, name, _, older, also, _ = line.rstrip('\n').split('\t')
                self.names.append((int(number), name, older.split(';') if older else [], also.split(';') if also else []))


def sizes(parent):
    up, size = parent.tolist(), [1] * len(parent)
    for v in range(len(up) - 1, 0, -1):
        size[up[v]] += size[v]
    return np.array(size)


def in_order(parent, size):
    """New numbers for a tree in which parents come before children, so that everything inside a point directly follows it."""
    up, wide = parent.tolist(), size.tolist()
    place, used = [0] * len(up), [1] * len(up)
    for v in range(1, len(up)):
        p = up[v]
        place[v] = place[p] + used[p]
        used[p] += wide[v]
    return np.array(place)


NOTE = re.compile(r'\[&&NHX:([^\]]*)\]')


def read_notes(text):
    """Id of a split -> (youngest, oldest, number of studies), from the notes in TimeTree's file. The interval is 0 to 0 if there is none."""
    notes = (dict(x.split('=', 1) for x in note.split(':')) for note in NOTE.findall(text))
    return {x['node_id']: (float(x['precomputed_ci_low']), float(x['precomputed_ci_high']), int(x['study_count'])) for x in notes if 'node_id' in x}


class TimeTree:
    """Points in the order of the tree, like the public one. label: species name or id of the split. age: in millions of years. studies: see read_notes."""

    def __init__(self, path):
        with open(path, encoding='utf8') as f:
            text = f.read().strip()
        self.studies = read_notes(text)
        text = NOTE.sub('', text)
        parent, label, length, stack, node = [-1], [''], [0.], [], 0
        for t in reversed(re.findall(r"[(),;]|(?:'(?:[^']|'')*'|[^(),;:'])*(?::[0-9.eE+-]+)?", text)):
            if t in ('', ';'):
                continue
            if t in '),':
                if t == ')':
                    stack.append(node)
                parent.append(stack[-1])
                label.append('')
                length.append(0.)
                node = len(parent) - 1
            elif t == '(':
                node = stack.pop()
            else:
                name, _, tail = t.rpartition(':') if re.search(r':[0-9.eE+-]+$', t) else (t, '', '0')
                label[node] = name[1:-1].replace("''", "'") if name.startswith("'") else name.replace('_', ' ')
                length[node] = float(tail)
        m, up = len(parent), np.array(parent)
        size, depth = sizes(up), [0.] * m
        for v in range(1, m):
            depth[v] = depth[parent[v]] + length[v]
        place = in_order(up, size)
        order = np.argsort(place)
        self.parent = place[up[order]]
        self.parent[0] = -1
        self.size = size[order]
        self.label = [label[v] for v in order]
        self.age = (max(depth) - np.array(depth))[order]
        self.tip = self.size == 1
        # TimeTree evens out dates that contradict each other. Such splits end up with exactly the date of the split before them.
        even = np.zeros(m, bool)
        flat = np.nonzero((np.array(length)[order] == 0) & ~self.tip)[0]
        flat = flat[flat > 0]
        even[flat] = even[self.parent[flat]] = True
        self.even = even
        log('TimeTree: species', self.tip.sum(), 'splits', (~self.tip).sum(), 'root', round(float(self.age[0]), 2), 'evened out', even.sum())


# ---------- which species is which ----------

def link(tree, times):
    """TimeTree species -> public point. Exact names first, then former names, Open Tree's synonyms, and the species of a subspecies."""
    exact, older, also, point = (collections.defaultdict(set) for _ in range(4))
    for v, name, old, more in tree.names:
        if name:
            exact[name].add(v)
        for x in old:
            older[x].add(v)
        for x in more:
            also[x].add(v)
    for v in np.nonzero(tree.id)[0]:
        point[int(tree.id[v])].add(int(v))
    names = {t: re.sub(r'_', ' ', times.label[t]) for t in np.nonzero(times.tip)[0].tolist()}
    missing, synonyms = {x for x in names.values() if x not in exact}, collections.defaultdict(set)
    with open(raw('ott', 'synonyms.tsv'), encoding='utf8') as f:
        next(f)
        for line in f:
            name, no = line.split('\t|\t', 2)[:2]
            if name in missing:
                synonyms[name] |= point.get(int(no), set())

    def species(name):
        """The species of a subspecies: "Canis lupus familiaris" and "Canis lupus subsp. familiaris" are Canis lupus."""
        m = re.fullmatch(r'([A-Z][a-z-]+ [a-z-]{3,}) (?:subsp\. |ssp\. )?[a-z-]{3,}', name)
        return exact.get(m[1], ()) if m else ()

    out, taken, count = {}, set(), collections.Counter()
    left = dict(names)
    for how, where in (('same name', lambda x: exact.get(x, ())), ('former name', lambda x: older.get(x, ())), ('synonym', lambda x: synonyms.get(x, ())),
                       ('other name', lambda x: also.get(x, ())), ('species of a subspecies', species)):
        for t, name in list(left.items()):
            v = where(name)
            if not v:
                continue
            del left[t]
            if len(v) > 1:
                count['name with several meanings'] += 1
            elif next(iter(v)) in taken:
                count['second name of the same organism'] += 1
            else:
                out[t] = next(iter(v))
                taken.add(out[t])
                count[how] += 1
    log('TimeTree species in this tree', len(out), dict(count), 'not found', len(left))
    return out


# ---------- which split is which ----------

class Loose:
    """Where TimeTree has the species that hang from a group around the current point, because their exact place in that group is not known here. TimeTree can
    have them in any branch of the group. So they say nothing about whether a branch is the same in both trees."""

    def __init__(self, tree, places):
        """places(v): where TimeTree has the species inside v."""
        self.size, self.now, self.open = tree.size, [], []
        unsure = [(v, places(v)) for v in np.nonzero(tree.uncertain)[0].tolist()]
        self.steps = sorted([(v, False, some) for v, some in unsure if some] + [(int(tree.parent[v]), True, some) for v, some in unsure if some], reverse=True)

    def go_to(self, v):
        """Makes v the current point. It has to come after the last one."""
        while self.steps and self.steps[-1][:2] < (v, True):        # they count for the group itself, but not in its branches
            at, add, some = self.steps.pop()
            self.leave(at)
            self.switch(add, some)
            self.open.append((at + int(self.size[at]), not add, some))
        self.leave(v)

    def leave(self, v):
        while self.open and self.open[-1][0] <= v:
            self.switch(*self.open.pop()[1:])

    def switch(self, add, some):
        for x in some:
            i = bisect.bisect_left(self.now, x)
            self.now[i:i + (not add)] = [x] * add

    def count(self, a, b):
        return bisect.bisect_left(self.now, b) - bisect.bisect_left(self.now, a)


def match(tree, times, links, name='TimeTree'):
    """Public split -> TimeTree split with the same members. dated_trees.py uses this for the dated trees of other studies."""
    pairs = sorted((v, t) for t, v in links.items())
    here, there = np.array([v for v, _ in pairs]), np.array([t for _, t in pairs])      # linked species in the order of the public tree
    spots = np.sort(there)                                                              # and in the order of TimeTree
    first = np.searchsorted(here, np.arange(tree.n + 1))
    before = np.searchsorted(spots, np.arange(len(times.size) + 1)).tolist()
    inside = first[np.arange(tree.n) + tree.size] - first[:-1]
    sides = np.bincount(tree.parent[1:][inside[1:] > 0], minlength=tree.n)
    up, wide = times.parent.tolist(), times.size.tolist()
    home = {int(t): int(v) for v, t in pairs}
    count, found = collections.Counter(), {}

    def meet_there(a, b):
        while b >= a + wide[a]:
            a = up[a]
        return a

    parent, size = tree.parent, tree.size

    def meet_here(a, b):
        while b >= a + size[a]:
            a = parent[a]
        return a

    loose = Loose(tree, lambda v: there[first[v]:first[v + size[v]]].tolist())

    def members_there(t):
        return before[t + wide[t]] - before[t] - loose.count(t, t + wide[t])

    for v in np.nonzero((tree.kids > 0) & (sides >= 2))[0].tolist():
        loose.go_to(v)
        members = np.sort(there[first[v]:first[v + size[v]]])
        k = len(members)
        t = meet_there(int(members[0]), int(members[-1]))
        if members_there(t) == k:
            found[v] = (t, 1.)
            continue
        # The branch of TimeTree that is most like this one. It holds nearly all members, so it holds a dense run of them.
        run = max(2, int(np.ceil(k * ALIKE)))
        i = int(np.argmin(members[run - 1:] - members[:k - run + 1]))
        t, best = meet_there(int(members[i]), int(members[i + run - 1])), (0., 0)
        while True:
            a, b = np.searchsorted(members, (t, t + wide[t]))
            both, all_there = int(b - a), members_there(t)
            best = max(best, (both / (k + all_there - both), t))
            if both == k or all_there * ALIKE > k:
                break
            t = up[t]
        alike, t = best
        if alike < ALIKE:
            count['other members'] += 1
            continue
        # Without the few that differ, the split must still be the same one in both trees.
        a, b = np.searchsorted(members, (t, t + wide[t]))
        both = members[a:b]
        numbers = [home[int(x)] for x in both]
        if meet_there(int(both[0]), int(both[-1])) != t or meet_here(min(numbers), max(numbers)) != v:
            count['alike, but split elsewhere'] += 1
            continue
        found[v] = (t, alike)
    owner = {}
    for v, (t, alike) in found.items():             # one split of TimeTree cannot be two splits here
        if t not in owner or alike > found[owner[t]][1]:
            owner[t] = v
    out = {v: t for t, v in owner.items() if times.age[t] >= .00005}
    log(f'{name}: splits with its species on two sides', int(((tree.kids > 0) & (sides >= 2)).sum()), 'same split in both', len(out),
        'of them with exactly the same members', sum(1 for v in out if found[v][1] == 1), dict(count))
    return out


def table(tree, path):
    """Rows of a table as (public split, age). The table names a split by its Open Tree id, or by two organisms that meet there."""
    at, species = {int(o): int(v) for v, o in enumerate(tree.id) if o}, {}
    with open(raw('ott', 'taxonomy.tsv'), encoding='utf8') as f:        # Open Tree also names splits by subspecies. Here they are part of their species.
        for line in f:
            no, up, _, rank = line.split('\t|\t', 4)[:4]
            if rank in BELOW_SPECIES and up:
                species[int(no)] = int(up)

    def point(no):
        while no not in at and no in species:
            no = species[no]
        return at.get(no)

    with gzip.open(path, 'rt') as f:
        for row in csv.DictReader(f):
            ids = [point(int(x)) for x in re.findall(r'\d+', row['open_tree_point'])]
            if None in ids:
                continue
            a, b = min(ids), max(ids)
            while b >= a + tree.size[a]:
                a = int(tree.parent[a])
            if tree.kids[a] and float(row['age_ma']) > 0:
                yield a, float(row['age_ma'])


def calculated(tree, path):
    """Public split without a date -> calculated age."""
    out = {v: age for v, age in table(tree, path) if not tree.kind[v]}
    log('calculated ages that are not in the public data', len(out))
    return out


def repeated(times, same, left_out):
    """Public splits where TimeTree has one study, and its date is one that we leave out. left_out: (public split, age)."""
    out = set()
    for v, age in left_out:
        t = same.get(v)
        if t is not None and times.studies.get(times.label[t], (0, 0, 0))[2] == 1 and abs(times.age[t] - age) <= .01 * age:
            out.add(v)
    log('dates of TimeTree that repeat a date we leave out', len(out))
    return out


# ---------- which date to use ----------

def choose(tree, times, same, extra):
    """Public split -> (kind, age) for the map, and public split -> why TimeTree's date is not used."""
    splits = np.nonzero(tree.kids > 0)[0]
    row = np.full(tree.n, -1)
    row[splits] = np.arange(len(splits))
    parent = row[tree.parent[splits]].tolist()
    parent[0] = -1
    # A fossil is a hard limit: the tree was built so that every fossil fits the public dates.
    limits = collections.defaultdict(list)
    for v in np.nonzero((tree.kids == 0) & (tree.first > 0))[0].tolist():
        limits[int(row[tree.parent[v]])].append((float(tree.first[v]), 1e4))
    limits = {v: [max(x)] for v, x in limits.items()}

    at = {int(row[v]): v for v in splits}
    age, kind = {}, {}
    for v in splits.tolist():
        if tree.kind[v] == KEY:
            age[int(row[v])], kind[int(row[v])] = float(tree.age[v]), KEY
    even = {v for v, t in same.items() if times.even[t] or times.studies.get(times.label[t], (0, 0, 1))[2] == 0}
    weight = lambda v: max(1, times.studies.get(times.label[same[v]], (0, 0, 1))[2])
    open_ages = lambda k: {v: (float(tree.age[v]), max(1, int(tree.studies[v]))) for v in splits[tree.kind[splits] == k].tolist()}
    steps = [
        (TIMETREE, {v: (float(times.age[t]), weight(v)) for v, t in same.items() if v not in even}),
        (PUBLISHED, open_ages(PUBLISHED)),
        (TIMETREE, {v: (float(times.age[same[v]]), weight(v)) for v in even}),
        (CALCULATED, {**open_ages(CALCULATED), **{v: (a, 1) for v, a in extra.items()}}),
    ]
    for step, dates in steps:
        value, support = dict(age), {v: 1e6 for v in age}
        for v, (a, w) in dates.items():
            r = int(row[v])
            if r not in age:
                value[r], support[r] = a, w
        chosen = best_set(parent, value, support, limits)
        lost = [at[r] for r in age if r not in chosen]
        if lost:
            sys.exit(f'dates that were settled no longer fit: {lost[:5]}')
        log(('', 'key', 'published', 'calculated', 'TimeTree')[step], 'tried', len(value) - len(age), 'fit', len(chosen) - len(age))
        for r in chosen:
            if r not in age:
                age[r], kind[r] = value[r], step
    out = {at[r]: (kind[r], a) for r, a in age.items()}

    oldest = np.zeros(tree.n)
    np.maximum.at(oldest, tree.parent[1:], np.nan_to_num(np.where(tree.kids[1:] == 0, tree.first[1:], 0)))
    for v in range(tree.n - 1, 0, -1):
        if tree.kids[v] and oldest[v] > oldest[tree.parent[v]]:
            oldest[tree.parent[v]] = oldest[v]
    why = {}
    for v, t in same.items():
        used = out.get(v, (NONE,))[0]
        why[v] = USED if used == TIMETREE else KEY_WINS if used == KEY else FOSSIL if oldest[v] > times.age[t] else ORDER
    log('dates on the map', collections.Counter(('', 'key', 'published', 'calculated', 'TimeTree')[k] for k, _ in out.values()), 'TimeTree not used', collections.Counter(why.values()))
    return out, why


def check(tree, used):
    """Nothing on the map may contradict anything else."""
    above = np.full(tree.n, np.inf)
    for v in range(tree.n):
        limit = above[tree.parent[v]] if v else np.inf
        a = used[v][1] if v in used else limit
        if a > limit + 1e-9:
            sys.exit(f'split {v} is older than the one it came from')
        if not tree.kids[v] and tree.first[v] > limit + 1e-4:
            sys.exit(f'fossil {v} is older than its split')
        above[v] = a


# ---------- the file ----------

def draw(tree, ages):
    """Drawing positions for these ages of splits, by the same rule as in the public data."""
    kids = [()] * tree.n
    for v in range(1, tree.n):
        p = int(tree.parent[v])
        if not kids[p]:
            kids[p] = []
        kids[p].append(v)
    end = [0.] * tree.n                              # not needed here: the lines of organisms do not change
    span = [(a, 0, 0, end[v]) if a > 0 else None for v, a in enumerate(np.nan_to_num(tree.oldest).tolist())]
    return np.array(positions(tree.parent.tolist(), kids, ages, tree.extinct.astype(bool).tolist(), span))


def varints(values):
    out = bytearray()
    for x in values:
        x = int(x)
        if x < 0:
            sys.exit('a number below zero cannot be stored')
        while x > 127:
            out.append(x & 127 | 128)
            x >>= 7
        out.append(x)
    return bytes(out)


def pack(tree, times, same, used, why, place):
    units = lambda age: round(age * 10000)
    place = np.array([stored(x) for x in place])
    moved = place != np.round(tree.place * 65535)
    rows = [v for v in np.nonzero(tree.kids > 0)[0].tolist() if v in same or moved[v] or used.get(v, (NONE,))[0] != tree.kind[v]]
    states, places, ages, own, ids, ranges, before, step = bytearray(), [], [], [], [], [], 0, []
    for v in rows:
        kind, age = used.get(v, (NONE, 0))
        if kind == tree.kind[v]:
            kind = SAME
        t = same.get(v)
        states.append(kind | (t is not None) << 3 | (t is not None and bool(times.even[t])) << 4 | why.get(v, 0) << 5 | int(moved[v]) << 7)
        step.append(v - before)
        before = v
        if moved[v]:
            places.append(int(place[v]))
        if kind == CALCULATED:
            ages.append(units(age))
        if t is not None:
            own.append(units(times.age[t]))
            ids.append(times.label[t].removeprefix('TT'))
            if times.studies:
                low, high, number = times.studies.get(times.label[t], (0, 0, 0))
                ranges += [number, units(low), units(high)] if number else [0]
    count = collections.Counter(k for k, _ in used.values())
    head = dict(format=FORMAT, tree=tree.about['version'], points=tree.n, source='TimeTree 6', splits=len(same), ranges=bool(times.studies),
                dated=dict(key=count[KEY], published=count[PUBLISHED], calculated=count[CALCULATED], timetree=count[TIMETREE]))
    parts = [json.dumps(head).encode(), varints(step), bytes(states), np.array(places, '<u2').tobytes(), varints(ages), varints(own), varints(ids), varints(ranges)]
    body = np.array([len(p) for p in parts], '<u4').tobytes() + b''.join(parts)
    log('rows', len(rows), 'moved', len(places), 'bytes of each part', [len(p) for p in parts])
    return gzip.compress(body, 9, mtime=0), head


def main():
    ask = argparse.ArgumentParser()
    ask.add_argument('timetree')
    ask.add_argument('folder')
    ask.add_argument('--calculated')
    ask.add_argument('--left-out')
    want = ask.parse_args()
    folder = os.path.realpath(want.folder)
    if os.path.commonpath([folder, os.path.realpath(REPO)]) == os.path.realpath(REPO):
        sys.exit('The result is private. Choose a folder outside this repository.')

    tree, times = Public(os.path.join(WORK, 'public')), TimeTree(want.timetree)
    log('public tree', tree.n, 'version', tree.about['version'])
    same = match(tree, times, link(tree, times))
    if want.left_out:
        gone = repeated(times, same, table(tree, want.left_out))
        same = {v: t for v, t in same.items() if v not in gone}
    extra = calculated(tree, want.calculated) if want.calculated else {}

    today = draw(tree, [float(a) if k else None for a, k in zip(tree.age, tree.kind)])
    splits = tree.kids > 0
    off = np.abs(today - tree.place)[splits]
    log('the public tree drawn again: largest difference', off.max(), 'different', int((off > 2 / 65535).sum()))

    used, why = choose(tree, times, same, extra)
    check(tree, used)
    ages = [None] * tree.n
    for v, (_, a) in used.items():
        ages[v] = a
    data, head = pack(tree, times, same, used, why, draw(tree, ages))
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, 'timetree-dates.bin')
    with open(path, 'wb') as f:
        f.write(data)
    log(path, len(data), 'bytes', hashlib.sha256(data).hexdigest()[:12], head)


if __name__ == '__main__':
    main()
