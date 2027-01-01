"""Step 1d. Living species that the Catalogue of Life accepts and the tree does not have.

Each one hangs from its genus. Which species of the genus are its closest relatives is not known here, so its place is marked as uncertain. If the tree
does not have the genus either, the genus is added to the smallest group around it that the tree does have, in most cases its family.

Nothing may be on the tree twice. So these are left out:
- a species that the tree has under another name. The accepted name becomes another name of what is there, so that the search finds it;
- a species that the tree may have under another name, because the lists do not tell for sure (see doubles.py);
- names that the Catalogue accepts only provisionally. Most come from one old list of weevils, with many names for the same species;
- larvae of worms that were named before anyone knew the adult, such as Cercaria: the adult may be on the tree;
- crosses, viruses, and what died out. The Paleobiology Database places the extinct species.
Of the species that a list does not call living or extinct, those in groups that are mostly known as fossils are left out as well.
"""
import collections
import os

import pandas as pd

import doubles
import split_groups
import status
from common import CATALOGUE, LEVEL, SAME, WORK, catalogue_number, curated, load, log, ott, raw, read_taxonomy, save
from doubles import MAYBE, OTHER, sound, stem
from hang import BROAD_GROUP, SPLIT_GROUP, Hang, home, in_order
from lists import Catalogue, open_tree_links, other_lists
from living import ExtinctGroups
from match import BROAD
from once import BINOMIAL
from status import CROSS, plain, shown

KINGDOMS = {'Metazoa', 'Archaeplastida', 'Fungi', 'Bacteria', 'Archaea'}       # the rest of life has none that all lists agree about
LARVAE = {'Agamomermis', 'Cercaria', 'Diplostomulum', 'Metacercaria', 'Neascus', 'Sparganum', 'Tetracotyle'}
KNOWN = {'IUCN', 'checked by hand', 'seen alive'}           # reasons of status.Judge: another list or a study says whether a species is alive


class OnTree:
    """Which species the tree has, and at which points: now, as a species. only_part: as strains or subspecies. other: under another name."""

    def __init__(self, living, ranked, tax, fossils):
        self.now, self.only_part, self.parts, self.other = (collections.defaultdict(list) for _ in range(4))
        for names in living['also'].values():
            for x in names:
                self.other[plain(x)]
        for v, l in enumerate(living['label']):
            o = ott(l)
            if not o:
                continue
            for x in living['also'].get(ranked[o][0], ()):
                self.other[plain(x)].append(v)
            name, rank = plain(ranked[o][0]), ranked[o][1]
            if rank == 'species':
                self.now[name].append(v)
                continue
            words = name.split(' ')
            if len(words) > 2 and words[1].islower() and words[-1].islower():       # a subspecies that others may count as a species
                self.parts[words[0] + ' ' + stem(words[-1])].append(v)
            while o and tax[o][1] not in ('species', 'genus', 'family'):
                o = tax[o][4]
            if o and tax[o][1] == 'species':
                self.only_part[plain(tax[o][0])].append(v)
        kingdom, self.extinct = Kingdoms(fossils['groups']), collections.defaultdict(set)       # name of an extinct species -> kingdoms of those with this name
        for t, (name, group, *_) in fossils['species'].items():
            if t not in fossils['namesakes']:
                self.extinct[plain(name)].add(kingdom[group])


class Kingdoms(dict):
    """Group of the fossil database -> its kingdom, '' if it has none."""

    def __init__(self, groups):
        self.groups = groups

    def __missing__(self, g):
        if g not in self.groups:
            return ''
        name, up = SAME.get(self.groups[g][0], self.groups[g][0]), self.groups[g][2]
        self[g] = ''            # so that a circle comes to an end
        self[g] = name if name in KINGDOMS else self[up]
        return self[g]


def middle(rank):
    """Is it a group from tribe to class?"""
    return LEVEL['tribe'] <= LEVEL.get(rank, 0) <= LEVEL['class']


class Kin:
    """Tells whether something in the Catalogue and something in Open Tree can be the same organism. A name alone is not enough: Ficus is a fig tree and a
    sea snail. Both lists must also give the same larger group around it."""

    def __init__(self, cat, tax):
        self.cat, self.tax, self.levels, self.answers = cat, tax, {}, {}
        self.phyla = {x[0] for x in tax.values() if x[1] == 'phylum'} & {x[0] for x in cat.groups.values() if x[1] == 'phylum'}
        self.in_open_tree = {x[0] for x in tax.values() if middle(x[1])}
        self.in_catalogue = {SAME.get(x[0], x[0]) for x in cat.groups.values() if middle(x[1])}

    def around(self, i):
        """Names and ranks of the groups around something in the Catalogue, as Open Tree writes them."""
        return [(SAME.get(name, name), rank) for name, rank in (self.cat.groups[a][:2] for a in self.cat.above(i))]

    def around_here(self, o):
        out, o = [], self.tax[o][4]
        while o:
            out.append(self.tax[o][:2])
            o = self.tax[o][4]
        return out

    def level(self, i, o):
        """The smallest group around it that both lists give, as a level of common.py. 99 if there is none, None if it cannot be the same organism."""
        key = self.cat.group_of(i), self.tax[o][4]
        if key not in self.levels:
            self.levels[key] = self.compare(i, o)
        return self.levels[key]

    def compare(self, i, o):
        mine, theirs = self.around(i), {name for name, _ in self.around_here(o)}
        names = {name for name, _ in mine}
        for some in (KINGDOMS, self.phyla):
            if some & names and some & theirs and not some & names & theirs:
                return None
        level = 0
        for name, rank in mine:
            level = max(level, LEVEL.get(rank, 0))      # a rank without a level counts as the one below it
            if level >= LEVEL['tribe'] and name in theirs and name not in BROAD:        # a genus can share its name with another one
                return level
        return 99

    def close(self, i, o):
        """Yes, if both lists give the same class or a smaller group. If not, it can be that the lists have different names for their groups. But it is
        another organism if each list names a group, from tribe to class, that the other one has as well."""
        key = self.cat.group_of(i), self.tax[o][4]
        if key not in self.answers:
            level = self.level(i, o)
            self.answers[key] = level is not None and (level <= LEVEL['class'] or not (
                any(middle(rank) and name in self.in_open_tree for name, rank in self.around(i)) and any(middle(rank) and name in self.in_catalogue for name, rank in self.around_here(o))))
        return self.answers[key]

    def kingdom(self, groups):
        return next((name for name, _ in groups if name in KINGDOMS), '')

    def strangers(self, i, o):
        """Are they in different kingdoms?"""
        mine, theirs = self.kingdom(self.around(i)), self.kingdom(self.around_here(o))
        return bool(mine and theirs and mine != theirs)


class Groups:
    """Finds on the tree what the Catalogue calls a genus, a family and so on."""

    def __init__(self, cat, kin, hang, tree, another, first_words, families):
        self.cat, self.kin, self.hang, self.same, self.homes, self.families = cat, kin, hang, {}, {}, families
        self.named, self.inner = collections.defaultdict(list), collections.defaultdict(list)
        wanted = {SAME.get(x[0], x[0]) for x in cat.groups.values()} | first_words | set(families.values())
        for o, x in hang.tax.items():
            if x[0] in wanted:
                self.named[x[0]].append(o)
        self.genera = collections.defaultdict(list)
        for i, x in cat.groups.items():
            self.inner[x[2]].append(i)
            if x[1] == 'genus':
                self.genera[x[0]].append(i)
        self.points = collections.defaultdict(list)         # genus of the Catalogue -> points of its species that the tree has, perhaps under other names
        for i, name in [*cat.name.items(), *((i, old) for i, old, _ in another)]:
            for v in tree.now.get(name) or tree.other.get(name, ()):
                if kin.close(i, ott(hang.label[v])):
                    self.points[cat.genus(cat.group_of(i))].append(v)
                    break

    def home(self, a):
        """The smallest branch with most of the species of a group that the tree has. None if it has fewer than three."""
        if a not in self.homes:
            points, todo = [], [a]
            while todo:
                points += self.points.get(todo[-1], ())
                todo += self.inner.get(todo.pop(), ())
            self.homes[a] = self.hang.outside(home(self.hang.parent, points)) if len(points) > 2 else None
        return self.homes[a]

    def genus(self, g):
        """The genus of Open Tree that is this genus of the Catalogue, or 0. There can be others with the same name."""
        name, found = self.cat.groups[g][0], []
        for o in self.named.get(name, ()):
            level = self.kin.level(g, o)
            if level is not None and self.hang.rank(o) in ('genus', 'no rank', 'no rank - terminal') and self.same_genus(g, o, level):
                found.append((not (o in self.hang.here or o in self.hang.split), level, o))
        return min(found)[2] if found else 0

    def same_genus(self, g, o, level):
        """Is it one genus? level: that of the smallest group around it that both lists give."""
        if level <= LEVEL['order']:
            return True
        if any((self.kin.level(x, o) or 99) < level for x in self.genera[self.cat.groups[g][0]] if x != g):
            return False                    # another genus with this name fits better
        names, theirs = self.kin.around(g), self.kin.kingdom(self.kin.around_here(o))
        mine = self.kin.kingdom(names)
        if mine != theirs:
            return False
        if mine != 'Metazoa':
            return level < 99               # only one genus of plants, algae and fungi can have this name, and one of bacteria. The lists put it in different orders
        if level <= LEVEL['class'] and ('Insecta', 'class') not in names:
            return True                     # in one class, only insects have so many genera that some share their name
        if level <= LEVEL['subclass'] or sum(self.holds(o, v) for v in self.points.get(g, ())) * 2 >= max(len(self.points.get(g, ())), 1):
            return True
        # Only a large group is the same in both lists. But does Open Tree have the family that the Catalogue gives in the same order, or is the genus where the
        # relatives are?
        around, place = self.around(g), self.hang.group(o) or self.hang.around(o)
        if around and self.orders(around[2]) & self.orders(o):
            return True
        near = next((h for h in map(self.home, self.cat.above(g)) if h is not None), None)
        return near is not None and place is not None and self.hang.below(place[0], near)

    def orders(self, o):
        """Open Tree's groups from tribe to order around a group, and the group itself."""
        out = set()
        while o:
            if LEVEL['tribe'] <= LEVEL.get(self.hang.rank(o), 0) <= LEVEL['order']:
                out.add(o)
            o = self.hang.tax[o][4]
        return out

    def by_first_word(self, i):
        """The genus of Open Tree that a species is named after, if it fits. For species that have no genus in the Catalogue."""
        level = {o: self.kin.level(i, o) for o in self.named.get(self.cat.name[i].split(' ')[0], ()) if self.hang.group(o)}
        fit = [(x, o) for o, x in level.items() if x is not None and x <= LEVEL['class']]
        return min(fit)[1] if fit else 0

    def holds(self, o, v):
        """Does Open Tree list the species at point v under o?"""
        u = ott(self.hang.label[v])
        while u and u != o:
            u = self.hang.tax[u][4]
        return bool(u)

    def larger(self, a):
        """(point, why a place inside it is uncertain, id) for a family or larger group of the Catalogue, or None."""
        if a not in self.same:
            name, rank = self.cat.groups[a][:2]
            found = []
            for o in self.named.get(SAME.get(name, name), ()):
                level, place = self.kin.level(a, o), self.hang.group(o)
                if place and not self.hang.is_low(o) and level is not None and level <= LEVEL['phylum']:
                    found.append((level, place[1], o, *place))
            self.same[a] = (*min(found)[3:], min(found)[2]) if found else None
            if not found and LEVEL.get(rank, 0) >= LEVEL['class'] and self.home(a):      # the lists have different names for some large groups
                self.same[a] = self.home(a), BROAD_GROUP, self.hang.named(self.home(a))
        return self.same[a]

    def around(self, g):
        """The same for the smallest group around a genus that the tree has."""
        found = next(filter(None, map(self.larger, self.cat.above(g))), None)
        for o in self.named[self.families[g]] if g in self.families else ():
            place = self.hang.rank(o) == 'family' and self.hang.group(o)
            if place:
                found = self.hang.smaller(found, (*place, o))
        return found


def drop_wrong_names(cat, kin, living, ranked):
    """The other names of species on the tree come from a list without groups. Takes off those that belong to another organism."""
    wanted, count = {x for names in living['also'].values() for x in names}, 0
    species, point = collections.defaultdict(list), {}
    for i, name in cat.name.items():
        if name in wanted:
            species[name].append(i)
    for o in filter(None, map(ott, living['label'])):
        if ranked[o][0] in living['also']:
            point[ranked[o][0]] = o
    for here, names in list(living['also'].items()):
        fit = [x for x in names if here not in point or not species[x] or any(kin.level(i, point[here]) is not None for i in species[x])]
        count += len(names) - len(fit)
        living['also'][here] = fit
    log('names of another organism, taken off', count)


def find_missing(cat, tree, kin, living, known=lambda name: False):
    """Accepted species that the tree does not have by name: id -> name. Without those that the Catalogue calls extinct, unless another list knows what became
    of them (known: says so for a name). Also those that the tree has under an older name: (id, name on the tree, why)."""
    count, missing, another = collections.Counter(), {}, []
    label = living['label']
    points = lambda name: tree.now.get(name) or tree.only_part.get(name, ())
    akin = lambda i, name: [v for v in points(name) if kin.close(i, ott(label[v]))]
    possible = lambda i, name: any(kin.level(i, ott(label[v])) is not None for v in points(name))
    wrong = {r['name'] for r in curated('wrong_group.csv') if r['what'] in ('twice', 'old')}         # not to be added again
    settled = {plain(here): {plain(x) for x in names} & cat.accepted for here, names in living['also'].items()}        # see meaning() in once.py
    absent, far = [], []
    for i, name in cat.name.items():
        if name in tree.now:
            if not akin(i, name):
                far.append(i)
        elif not (name in tree.only_part or name in tree.other or name in wrong):
            absent.append(i)
    # The tree has the name, but in a group that does not fit. This is another organism if the kingdom differs. Otherwise it is most likely the same one, in a
    # place that the two lists do not agree about.
    twins = {i for i in far if all(kin.strangers(i, ott(label[v])) for v in tree.now[cat.name[i]])}
    absent += twins
    count['on the tree'] = len(cat.name) - len(absent)
    count['of them in another group there'] = len(far) - len(twins)
    cat.details(absent)
    for i in absent:
        name, x = cat.name[i], cat.about[i]
        # An older name of the species itself, or else of a part of it, such as a subspecies.
        sure = next(filter(None, ([old for old in dict.fromkeys(some[i]) if old not in cat.accepted and akin(i, old)] for some in (cat.older, cat.within))), ())
        kingdom = kin.kingdom(kin.around(i)) if name in tree.extinct else ''
        if x.kind == 'viruses':
            count['virus'] += 1
        elif name in tree.extinct and (not kingdom or tree.extinct[name] & {'', kingdom}):
            count['on the tree as an extinct species'] += 1
        elif sure:
            another += [(i, old, 'synonym') for old in sure]
            count['on the tree under another name'] += 1
        elif any(old not in cat.accepted and possible(i, old) for old in [*cat.older[i], *cat.within[i], *(x for x in cat.unclear[i] if not settled.get(x))]):
            count['perhaps on the tree under another name'] += 1
        elif x.status != 'accepted' or 'doubtful' in x.note:
            count['only provisionally accepted'] += 1
        elif x.cross or CROSS.search(x.written):
            count['cross'] += 1
        elif x.extinct == 'true' and not known(name):
            count['extinct'] += 1
        elif not BINOMIAL.fullmatch(name):
            count['not a full name'] += 1
        elif name.split(' ')[0] in LARVAE:
            count['larva'] += 1
        else:
            missing[i] = name
    log('accepted species', dict(count), 'missing by name', len(missing), 'of them with the name of another organism', len(twins & set(missing)))
    return missing, another


def sort_out(missing, cat, tree, kin, living, ranked, tax, judge):
    """Which missing species are really new? Returns their ids, those that are on the tree under another name, notes about what is left out, what other lists
    know about the new ones (id -> living, or extinct for what died out lately), and families for genera that have none in the Catalogue."""
    label, parent = living['label'], living['parent']
    unknown = {name for name in tree.now if name not in cat.names and name.count(' ') == 1}       # on the tree, but the Catalogue does not know the name
    authors, links, gone, families = other_lists(missing, unknown, cat)
    open_tree_links(missing, unknown, cat, tax, links)

    # The names that only the tree has: by family or order together with the second word, and by genus together with the sound of the second word.
    near, sounds, cache = collections.defaultdict(set), collections.defaultdict(set), {}
    for name in unknown:
        genus, second = name.split(' ')
        sounds[genus, sound(second)].add(name)
        for v in tree.now[name]:
            up = parent[v]
            if up not in cache:
                cache[up], u = [], up
                while u > 0:
                    if ott(label[u]) and ranked[ott(label[u])][1] in ('family', 'order'):
                        cache[up].append(ranked[ott(label[u])][0])
                    u = parent[u]
            for group in cache[up]:
                near[group, stem(second)].add(name)
    log('names that only the tree has', len(unknown))

    count, new, another, report, known = collections.Counter(), [], [], [], {}
    for i, name in missing.items():
        x, (genus, second) = cat.about[i], name.split(' ')
        ending = stem(second)
        say = lambda old: doubles.verdict(x.author, authors.get(old, ()))
        akin = lambda old: any(kin.close(i, ott(label[v])) for v in tree.now[old])

        def told(why, found):
            another.extend((i, old, why) for old in found)
            count[f'on the tree under another name: {why}'] += bool(found)
            return found
        linked = [old for old in links.get(i, ()) if old != name and akin(old)]
        spelled = {old for own in [name, *cat.older[i], *cat.within[i]] if own.count(' ') == 1 for old in sounds.get((own.split(' ')[0], sound(own.split(' ')[1])), ()) if akin(old)}
        family = near.get((x.family, ending), ()) if x.family else ()
        if told('another list says so', [old for old in linked if stem(old.split(' ')[1]) == ending and say(old) != OTHER]):
            continue
        if told('a subspecies or variety', [ranked[ott(label[v])][0] for v in tree.parts.get(genus + ' ' + ending, ()) if kin.close(i, ott(label[v]))]):
            continue
        if told('spelled differently', [old for old in spelled if say(old) != OTHER]):
            continue
        if told('same author and year', [old for old in family if say(old) == doubles.SAME]):
            continue
        order = [old for old in near.get((x.order, ending), ()) if authors.get(old) and say(old) != OTHER] if x.order else []
        perhaps = [*linked, *spelled, *(old for old in family if say(old) == MAYBE), *order]
        word, why = judge(name)
        if perhaps:
            note = 'perhaps on the tree under another name', '; '.join(dict.fromkeys(perhaps))
        elif why == 'IUCN' or word == 'living' and why in KNOWN:            # what the Red List calls extinct died out lately, such as many snails of Hawaii
            known[i] = word
            new.append(i)
            continue
        elif word == 'extinct' and name not in tree.extinct or i in gone or any(cat.groups[a][3] for a in cat.above(i)):
            note = 'extinct', why
        elif not x.extinct and x.source in cat.fossil_lists:
            note = 'not known to be alive', ''
        else:
            new.append(i)
            continue
        count[note[0]] += 1
        report.append((i, name, x.author, *note))
    log('new species', len(new), 'of them died out lately', sum(x == 'extinct' for x in known.values()), dict(count))
    return new, another, report, known, families


def hang_new(new, known, cat, groups, hang, living, extinct_groups):
    """Adds the new species, and the genera that the tree does not have. Returns notes about what was done."""
    count, by_genus = collections.Counter(), collections.defaultdict(list)
    for i in new:
        by_genus[cat.genus(cat.about[i].up)].append(i)
    note = lambda i, how, name: (i, cat.name[i], cat.about[i].author, how, name)
    report, where, taken, fresh, tax = [], collections.Counter(), set(), {}, hang.tax

    def add(i, o, place, how):
        v = hang.add(catalogue_number(i), (cat.name[i], 'species', False, False, o), *place)
        if known.get(i) == 'extinct':
            living['gone'][v] = (cat.name[i], 'IUCN')
        where[how] += 1
        report.append(note(i, how, hang.ranked[o][0] if o in hang.ranked else tax[o][0]))
    for i in by_genus.pop(None, ()):
        o = groups.by_first_word(i)
        if o:
            add(i, o, hang.group(o), 'genus on the tree')
        else:
            count['no genus given'] += 1
            report.append(note(i, 'no genus given', ''))
    for g, some in sorted(by_genus.items()):
        name, o = cat.groups[g][0], groups.genus(g)
        mine = groups.points.get(g)
        if o in hang.here:
            found, how = hang.group(o), 'genus on the tree'
        elif o in hang.split:
            found, how = hang.group(o), 'genus is not one branch'
        else:
            if not mine and extinct_groups.match(name, True, {name for name, _ in groups.kin.around(g)}):
                sure = [i for i in some if cat.about[i].extinct == 'false' or i in known]           # a genus that is known for its fossils
                left = [i for i in some if i not in sure]
                count['genus is extinct'] += len(left)
                report += [note(i, 'genus is extinct', name) for i in left]
                some = sure
                if not some:
                    continue
            around = hang.smaller(groups.around(g), hang.around(o) if o else None)      # the smallest group around it that the tree has, in either list
            if not around:
                count['no group around it on the tree'] += len(some)
                report += [note(i, 'no group around it on the tree', name) for i in some]
                continue
            if mine:            # the tree has some of its species in other genera: the new ones belong near them
                v, how = hang.outside(home(hang.parent, mine), name), 'its species are in other genera'
                found, o = (around[0] if hang.below(around[0], v) else v, SPLIT_GROUP), o or around[2]
            else:
                same = name, cat.about[some[0]].family, around[0]           # the Catalogue has some genera twice
                if same not in fresh:
                    o, up = o or catalogue_number(g), tax[o][4] if o else around[2]
                    fresh[same] = o, hang.add(o, (name, 'genus', False, False, up), *around[:2])
                o, v = fresh[same]
                found, how = (v, BROAD_GROUP), 'genus is new'
        for i in some:
            if (cat.name[i], found[0]) in taken:
                count['a second species with this name'] += 1
                report.append(note(i, 'a second species with this name', name))
                continue
            taken.add((cat.name[i], found[0]))
            add(i, o, found, how)
    log('added', dict(hang.count), dict(where), 'left out', dict(count))
    return report


def main():
    living, split, fossils = load('completed'), load('open_tree_split'), load('fossils')
    tax = read_taxonomy(living['same'])
    ranked = {o: x for o, x in load('taxonomy').items() if o < CATALOGUE or o in tax}          # without what an earlier run of this step has added
    cat = Catalogue()
    kin = Kin(cat, tax)
    drop_wrong_names(cat, kin, living, ranked)
    tree = OnTree(living, ranked, tax, fossils)
    judge = status.Judge(status.pbdb_species(pd.read_csv(raw('pbdb_taxa.csv'), low_memory=False)))
    missing, another = find_missing(cat, tree, kin, living, lambda name: judge(name)[1] in KNOWN)
    new, more, report, known, families = sort_out(missing, cat, tree, kin, living, ranked, tax, judge)
    another += more
    hang = Hang(living, ranked, split, tax)
    groups = Groups(cat, kin, hang, tree, another, {cat.name[i].split(' ')[0] for i in new}, families)
    report += hang_new(new, known, cat, groups, hang, living, ExtinctGroups(fossils))
    for i, old, why in another:             # the accepted name becomes another name of what is there, so that the search finds it
        names = living['also'].setdefault(old, [])
        if plain(old) != cat.name[i] not in map(plain, names):
            names.append(shown(cat.about[i].written))
        report.append((i, cat.name[i], cat.about[i].author, f'here under another name: {why}', old))
    with open(os.path.join(WORK, 'catalogue.tsv'), 'w', encoding='utf8') as f:
        for r in report:
            print(*r, sep='\t', file=f)

    place, order = in_order(living['parent'])
    living = dict(
        parent=[place[living['parent'][v]] if v else -1 for v in order],
        label=[living['label'][v] for v in order],
        also=living['also'],
        same=living['same'],
        **{key: {place[v]: x for v, x in living[key].items()} for key in ('unsure', 'gone')},
        **{key: {place[v] for v in living[key]} for key in ('added', 'crosses', 'unlisted')})
    save('living', living)
    save('taxonomy', ranked)
    log('points', len(order), 'new ones around a genus or species', len(hang.wrapped))
    tax.update((o, ranked[o]) for o in map(ott, living['label']) if o >= CATALOGUE)
    save('split_groups', split_groups.find(living['parent'], living['label'], tax))


if __name__ == '__main__':
    main()
