"""Step 3a. Dates from studies that the collection of published dates (see dates.py) does not have. Open Tree has the dated trees of these studies.

curated/dated_trees.csv lists the trees, and fetch.py downloads them. A split of such a tree belongs to a split of our tree if both hold the same
species. match() in timetree.py finds those. Where the two trees disagree about who belongs together, the date is not used.

The result has the same form as the collection: label of a split -> [(study@tree, age)].
"""
import collections
import json
import re
from types import SimpleNamespace

import numpy as np

from common import curated, load, log, ott, placed_by_studies, raw, save
from timetree import BELOW_SPECIES, in_order, match, sizes

# The plant tree of Carruthers and others 2026 comes in 20 parts. A tip with a group for a name, such as "Poales", stands for what another part shows in full.
WHOLE = 'tree31'
PARTS = {
    'tree4': 'Polypodiophyta', 'tree10': 'Gymnospermiae', 'tree11': 'Poales', 'tree12': 'Commelinids', 'tree13': 'Liliales Asparagales',
    'tree15': 'Petrosaviaceae Dioscoreales Pandanales', 'tree16': 'Monocots', 'tree17': 'Chloranthales Magnoliids', 'tree18': 'Rosales Cucurbitales',
    'tree19': 'Fabales Fagales', 'tree20': 'Brassicales Malvales Sapindales Oxalidales Huerteales', 'tree21': 'Malpighiales Huales Apodanthales Celastrales',
    'tree23': 'Superrosids', 'tree24': 'Santalales Caryophyllales', 'tree25': 'Gentianales Boraginales', 'tree26': 'Solanales',
    'tree27': 'Lamiales Vahliales Icacinales Garryales Stemonuraceae Cardiopteridaceae Aquifoliaceae Phyllonomaceae Helwingiaceae', 'tree29': 'Asterales',
    'tree30': 'Superasterids'}


def listed(x):
    return x if isinstance(x, list) else [x] if x else []


def about(x):
    """What Open Tree says about a study, a tree or a tip: property -> value."""
    return {m.get('@property', m.get('@rel')): m.get('$', m.get('@href')) for m in listed(x.get('meta'))}


class Dated:
    """A dated tree. Everything inside a point directly follows it. tips: point -> (name in the study, Open Tree id or 0). age: nan where it is not clear."""

    def __init__(self, parent, tips, age):
        self.parent, self.tips, self.age = np.array(parent), tips, np.array(age)
        self.size = sizes(self.parent)


def read(study, tree, early=False):
    """One tree of a study, as Open Tree's service sends it. early: some tips rightly end before today, because the species is extinct or stands for a group."""
    names = {}
    for group in listed(study['otus']):
        for tip in listed(group.get('otu')):
            note = about(tip)
            names[tip['@id']] = (note.get('ot:originalLabel') or '', int(note.get('ot:ottId') or 0))
    found = [t for group in listed(study['trees']) for t in listed(group.get('tree')) if t['@id'] == tree]
    if not found:
        raise SystemExit(f'There is no {tree} in this study')
    kids, length = collections.defaultdict(list), {}
    for line in found[0]['edge']:
        kids[line['@source']].append(line['@target'])
        length[line['@target']] = float(line.get('@length') or 0)
    species = {p['@id']: p.get('@otu') for p in found[0]['node']}
    parent, tips, depth = [], {}, []
    stack = [(next(p for p in species if p not in length), -1, 0.)]
    while stack:
        p, up, d = stack.pop()
        v = len(parent)
        parent.append(up)
        depth.append(d)
        if p not in kids and species[p]:
            tips[v] = names[species[p]]
        stack += [(c, v, d + length[c]) for c in reversed(kids.get(p, ()))]
    return Dated(parent, tips, ages(parent, depth, early))


def ages(parent, depth, early=False):
    """Age of each point. Living species end today, so all tips should end at the same depth. A split gets an age only if its tips end together, where most tips of
    the tree end. Some files have a mistake there: in the tree of Ringelberg and others 2023, one line is 55 million years too long."""
    depth = np.array(depth)
    if early:
        return depth.max() - depth
    first, last = np.full(len(depth), np.inf), np.full(len(depth), -np.inf)        # where the first and the last tip inside a point ends
    tip = np.ones(len(depth), bool)
    tip[parent[1:]] = False
    first[tip] = last[tip] = depth[tip]
    for v in range(len(depth) - 1, 0, -1):
        p = parent[v]
        first[p], last[p] = min(first[p], first[v]), max(last[p], last[v])
    end, high = (first + last) / 2, depth.max()
    together = last - first <= np.maximum(.01 * (end - depth), .001 * high)
    return np.where(together & (np.abs(end - np.median(depth[tip])) <= .01 * high), end - depth, np.nan)


def join(parts, first, shows):
    """One tree from several. parts: id -> Dated. It grows from the part `first`. shows: id -> the groups that this part shows in full."""
    full = {}
    for tree, groups in shows.items():
        for group in groups.split():
            full[group] = tree
    kids = {}
    for tree, t in parts.items():
        kids[tree] = collections.defaultdict(list)
        for v, p in enumerate(t.parent.tolist()):
            kids[tree][p].append(v)

    def start(group, age):
        """Where the part begins to show this group: the split of the same age, or the only species of the group."""
        tree = full[group]
        t = parts[tree]
        alone = [v for v, (name, _) in t.tips.items() if name.startswith(group[:8])]
        if age < .001 and len(alone) == 1:
            return tree, alone[0]
        v = min((v for v in range(len(t.parent)) if v in kids[tree]), key=lambda v: abs(t.age[v] - age))
        if abs(t.age[v] - age) > .0001:
            raise SystemExit(f'{group} is not in {tree}')
        return tree, v

    parent, tips, age = [], {}, []
    stack = [(first, 0, -1)]
    while stack:
        tree, v, up = stack.pop()
        name = parts[tree].tips.get(v, ('', 0))
        if name[0] in full:
            tree, v = start(name[0], parts[tree].age[v])
            name = parts[tree].tips.get(v)
        here = len(parent)
        parent.append(up)
        age.append(float(parts[tree].age[v]))
        if v not in kids[tree]:
            tips[here] = name
        stack += [(tree, c, here) for c in reversed(kids[tree].get(v, ()))]
    return Dated(parent, tips, age)


class Living:
    """Our tree of living species, numbered like a dated tree. uncertain: a branch that no study has placed. Its group is known, but not its place in there."""

    def __init__(self):
        living = load('living')
        up = np.array(living['parent'])
        size = sizes(up)
        place = in_order(up, size)
        order = np.argsort(place)
        self.n, self.parent, self.size = len(up), place[up[order]], size[order]
        self.parent[0] = -1
        self.kids = np.bincount(self.parent[1:], minlength=self.n)
        self.label = [living['label'][v] for v in order]
        self.at = {ott(name): v for v, name in enumerate(self.label) if ott(name)}
        self.same, self.also = living['same'], living['also']
        studied = placed_by_studies(self.same)
        before = np.concatenate([[0], np.cumsum([ott(name) in studied for name in self.label])])
        inside = before[np.arange(self.n) + self.size] - before[:-1]
        self.uncertain = ((inside == 0) & (inside[self.parent] > 0)).astype(int)
        self.uncertain[0] = 0

    def around(self, points):
        """The smallest group with all these points, as a tree of its own, and its number."""
        a, last = min(points), max(points)
        while last >= a + self.size[a]:
            a = int(self.parent[a])
        part = slice(a, a + int(self.size[a]))
        parent = self.parent[part] - a
        parent[0] = -1
        return a, SimpleNamespace(n=len(parent), parent=parent, size=self.size[part], kids=self.kids[part], uncertain=self.uncertain[part])


def plain(name):
    """Species names to look for: as the study has it, and without what follows the second word. "Poales Mayacaceae Mayaca fluviatilis" is a Mayaca."""
    words = re.sub(r'\s+\d+$', '', name.replace('_', ' ').strip(" '")).split()
    if len(words) > 3 and words[0].endswith('ales') and words[1].endswith('aceae'):
        words = words[2:]
    return list(dict.fromkeys([' '.join(words), ' '.join(words[:2])])) if len(words) > 1 else []


class Names:
    """Finds the species of a tip in our tree: by the Open Tree id that the curators of the study gave it, else by its name, if only one species has it."""

    def __init__(self, tree, tax, wanted):
        """wanted: the names to look for."""
        self.at, self.same, self.tax, self.named = tree.at, tree.same, tax, collections.defaultdict(set)
        for o, v in tree.at.items():
            if tax[o][0] in wanted:
                self.named[tax[o][0]].add(v)
        for o, v in tree.at.items():
            for name in tree.also.get(tax[o][0], ()):
                if name in wanted and name not in self.named:
                    self.named['also ' + name].add(v)
        with open(raw('ott', 'synonyms.tsv'), encoding='utf8') as f:
            next(f)
            for line in f:
                name, no = line.split('\t|\t', 2)[:2]
                if name in wanted and name not in self.named and (no := self.same.get(int(no), int(no))) in tree.at:
                    self.named['also ' + name].add(tree.at[no])

    def find(self, name, no):
        """The species, and how it was found: 0 by its own number, 1 by its own name, 2 by a number or a name that it had before or that is part of it."""
        if no in self.at:
            return self.at[no], 0
        now = lambda no: self.same.get(no, no)
        no = now(no)
        while no and no not in self.at and no in self.tax and self.tax[no][1] in BELOW_SPECIES:
            no = now(self.tax[no][4])
        if no in self.at:
            return self.at[no], 2
        for x in plain(name):
            for how, some in ((1, self.named.get(x)), (2, self.named.get('also ' + x))):
                if some:
                    return (next(iter(some)), how) if len(some) == 1 else (None, 3)
        return None, 3


def links_of(names, tips):
    """Tip -> species of our tree. A study can have two tips that are one species for us, because one of them has an older name of the other. They can stand far
    apart in the study. Then the tip with the species' own number or name counts, and not the one that comes first."""
    links, taken, found = {}, set(), {t: names.find(*tip) for t, tip in tips.items()}
    for t in sorted(found, key=lambda t: found[t][1]):
        v = found[t][0]
        if v is not None and v not in taken:
            links[t] = v
            taken.add(v)
    return links


def main():
    rows, trees = curated('dated_trees.csv'), {}
    for r in rows:
        with open(raw('studies', r['study'] + '.json'), encoding='utf8') as f:
            study = json.load(f)['data']['nexml']
        if r['tree'] == 'joined':
            trees[r['study'], 'joined'] = join({t: read(study, t, True) for t in [WHOLE, *PARTS]}, WHOLE, PARTS)
        else:
            trees[r['study'], r['tree']] = read(study, r['tree'], bool(r['extinct']))
    log('dated trees', len(trees), 'tips', sum(len(t.tips) for t in trees.values()))
    tree = Living()
    names = Names(tree, load('taxonomy'), {x for t in trees.values() for name, _ in t.tips.values() for x in plain(name)})
    out = collections.defaultdict(list)
    for (study, no), times in trees.items():
        links = links_of(names, times.tips)
        start, part = tree.around(links.values())
        same = match(part, times, {t: v - start for t, v in links.items()}, study)
        for v, t in same.items():
            if tree.label[start + v] and times.age[t] > 0:
                out[tree.label[start + v]].append((f'{study}@{no}', float(times.age[t])))
    log('splits with a date from these trees', len(out))
    save('dated_trees', dict(out))


if __name__ == '__main__':
    main()
