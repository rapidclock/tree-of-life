"""Step 8b. Groups that have only fossils here although some of their members are alive, because those stand elsewhere on the tree.

Rutaceae, the family of the oranges, is not one branch in Open Tree's tree. So the fossils that the Paleobiology Database has in it cannot join the oranges.
They hang from the nearest larger group that is known, under the name of their family, and the website must not call it an extinct family.

Three lists tell which living species belong to a group: the Paleobiology Database itself, Open Tree's list, and the Catalogue of Life. A name alone is not enough:
Parkinsonia is an ammonite and also a tree. So the lists must agree on a larger group around it too. For Open Tree that is done in match.py.
"""
import collections
import re

import pyarrow as pa
import pyarrow.compute as pc

from common import LEVEL, SAME, curated, load, log, read_taxonomy, save
from lists import ACCEPTED, SPECIES_RANKS, rows, usages
from match import BROAD, KINGDOMS, PROTISTS, Groups
from status import plain

SUBGENUS = re.compile(r' \([^)]*\)')


def own(name):
    """The name of a subgenus without its genus: "Globularia (Globularia)"."""
    return name.split('(')[-1].rstrip(')')


def around(up, i):
    """The groups around something, from small to large. up: group -> the group around it."""
    out = []
    while i in up and len(out) < 150:
        out.append(i)
        i = up[i]
    return out


def same_group(groups, t, rank, above):
    """Does a list mean the same group as the fossil database? above: names of the groups around it in the list. Nearly the same rule as in match.py."""
    _, mine, _, extant, _ = groups.g[t]
    small = mine in ('genus', 'subgenus')
    if small != (rank in ('genus', 'subgenus')):
        return False
    wide = [(SAME.get(groups.g[a][0], groups.g[a][0]), groups.level(a)) for a in groups.above(t)]
    names, theirs = {name for name, _ in wide}, {SAME.get(name, name) for name in above}
    if KINGDOMS & names != KINGDOMS & theirs and (KINGDOMS & names or PROTISTS & names):
        return False
    level = next((min(level, LEVEL['phylum']) for name, level in wide if name in theirs and name not in BROAD), 99)
    if small and extant == 'extinct':
        return level <= LEVEL['superfamily']
    # The lists often have nothing but the phylum in common for algae, foraminifers and bacteria. A name is used only once in such a phylum.
    return level <= LEVEL['class' if KINGDOMS & names and groups.level(t) <= LEVEL['superfamily'] else 'phylum']


def same_organism(line, above, name):
    """Two organisms can have the very same name, such as a fungus and an ostracod that are both Cyathus striatus. So the lists must agree on the kingdom and on
    a smaller group. In animals the genus alone is not enough for that. line, above: names of the groups around it in the two lists."""
    line, above = {SAME.get(x, x) for x in line}, set(above)
    if KINGDOMS & line != KINGDOMS & above and (KINGDOMS & line or PROTISTS & line):
        return False                # the Paleobiology Database has Ludwigia alternifolia, a plant, in an ammonite genus called Ludwigia
    return bool((line & above) - BROAD - ({name.partition(' ')[0]} if 'Metazoa' in line | above else set()))


def main():
    P, living, fossils, g, found = load('placed'), load('living'), load('fossils'), load('graft'), load('match')['found']
    tax = read_taxonomy(living['same'])
    tax.update(load('taxonomy'))
    parent, source, groups = P['parent'], P['source'], Groups(fossils['groups'])
    n = len(parent)
    kids, alive, here = bytearray(n), bytearray(n), {}          # here: name of a living organism -> its id in Open Tree
    for p in parent[1:]:
        kids[p] = 1
    for v in range(n - 1, 0, -1):
        s = source[v]
        if not kids[v] and s[0] == 'ott' and P['living'][v] not in g['ages'] and P['living'][v] not in living['gone']:
            alive[v] = 1
            here[plain(tax[s[1]][0])] = s[1]
        if alive[v]:
            alive[parent[v]] = 1
    for o in list(here.values()):
        for name in living['also'].get(tax[o][0], ()):
            here.setdefault(plain(name), o)
    only = {s[1] for v in range(1, n) if not alive[v] for s in [source[v], *P['also'].get(v, ())]
            if s and s[0] == 'pbdb' and s[1] in groups.g and groups.g[s[1]][1] not in ('species', 'subspecies')}
    log('names of living organisms', len(here), 'groups with only fossils', len(only))

    lines = {}

    def lineage(o):
        """Names of the groups around something in Open Tree's list."""
        up = tax[o][4]
        if up not in lines:
            out, a = set(), up
            while a in tax:
                out.add(tax[a][0])
                a = tax[a][4]
            lines[up] = out
        return lines[up]

    def count(wanted, up, name_of, species):
        """Group -> how many of its species are alive and on the tree. species: (group that it hangs from, its id in Open Tree). See same_organism()."""
        out = collections.Counter()
        for i, o in species:
            line = around(up, i)
            some = wanted.intersection(line)
            if some and same_organism([name_of(a) for a in line], lineage(o), tax[o][0]):
                out.update(some)
        return out

    # What the Paleobiology Database says itself.
    at = lambda name: here.get(name) or here.get(SUBGENUS.sub('', name))
    its_own = count(only, {t: x[2] for t, x in groups.g.items()}, groups.name, [(groups.real(up), at(name)) for name, up in fossils['living'].values() if at(name)])

    # Open Tree's list and the Catalogue of Life.
    wanted = collections.defaultdict(list)
    for t in only:
        wanted[own(groups.name(t))].append(t)

    def ask(lines, species, known={}):
        """Group of the fossil database -> number of its living species in a list. lines: (id, name, rank, id of the group around it) of its groups.
        species: see count(). known: groups that are surely the same."""
        up, name_of, equal = {i: x for i, _, _, x in lines}, {i: own(name) for i, name, *_ in lines}, collections.defaultdict(list)
        for i, _, rank, x in lines:
            for t in wanted.get(name_of[i], ()):
                if known.get(t) == i or same_group(groups, t, rank, [name_of[a] for a in around(up, x)]):
                    equal[t].append(i)
        for t, i in known.items():
            equal[t].append(i)
        living = count({i for x in equal.values() for i in x}, up, name_of.get, species)
        return {t: max(living[i] for i in x) for t, x in equal.items()}

    # match.py also finds a group by an older name that Open Tree gives for another one. Then it can be a part of that one which has died out: the dire wolf's
    # genus Aenocyon among the dogs, Canis.
    same = {t: found[t][2] for t in only if t in found and (groups.g[t][3] != 'extinct' or tax[found[t][2]][0] == groups.name(t))}
    low = {*SPECIES_RANKS, 'varietas', 'forma', 'no rank - terminal', 'infraspecificname'}
    open_tree = ask([(o, *x[:2], x[4]) for o, x in tax.items() if x[1] not in low], [(tax[o][4], o) for o in set(here.values())], same)
    t = usages('col.zip', ['ID', 'parentID', 'status', 'scientificName', 'rank'])
    t = t.filter(pc.is_in(t['status'], pa.array(sorted(ACCEPTED))))
    catalogue = ask(list(rows(t.filter(pc.invert(pc.is_in(t['rank'], pa.array(SPECIES_RANKS)))), 'ID', 'scientificName', 'rank', 'parentID')),
                    [(up, here[plain(name)]) for name, up in rows(t.filter(pc.equal(t['rank'], 'species')), 'scientificName', 'parentID') if plain(name) in here])

    by_hand = {}
    for r in curated('living_groups.csv'):
        if groups.name(int(r['number'])) != r['name']:
            raise SystemExit(f"living_groups.csv: {r['number']} is not {r['name']}")
        by_hand[int(r['number'])] = r['alive'] == 'yes'
    out = {}
    for t in only:
        said = {'pbdb': its_own[t], 'ott': open_tree.get(t, 0), 'col': catalogue.get(t, 0)}
        if by_hand.get(t, any(said.values())):
            out[t] = said
    log('living members stand elsewhere', len(out), {k: sum(1 for x in out.values() if x[k]) for k in ('pbdb', 'ott', 'col')})
    save('apart', out)


if __name__ == '__main__':
    main()
